const assert = require('node:assert/strict');
const { spawn } = require('node:child_process');
const { randomUUID, createHmac, generateKeyPairSync, sign } = require('node:crypto');
const { mkdtemp, readFile, rm, writeFile } = require('node:fs/promises');
const { tmpdir } = require('node:os');
const { join } = require('node:path');
const { once } = require('node:events');
const { test } = require('node:test');
const { DatabaseSync, backup } = require('node:sqlite');
const { runInNewContext } = require('node:vm');
const { buildDeliveryGuidePdf } = require('./guia-entrega-pdf.cjs');
const { testMailConfig, sendTestEmail } = require('./correo-prueba.cjs');
const { signedStripeEvent, createStripeTestSession, retrieveStripeTestSession } = require('./stripe-pruebas.cjs');
const { validateShopifyQuote } = require('./validar-shopify.cjs');
const { adminAccessConfig, adminAccessVerifier, protectedAdminRoute } = require('./admin-access.cjs');

test('Cloudflare Access exige firma, cuenta, aplicación, vigencia y dominio administrativo', async () => {
  const env = {
    TULANDING_ADMIN_ORIGIN: 'https://admin.example.test',
    TULANDING_ACCESS_ISSUER: 'https://tulanding-qa.cloudflareaccess.com',
    TULANDING_ACCESS_AUDIENCE: 'a'.repeat(64),
    TULANDING_ADMIN_EMAIL: 'admin@example.test',
  };
  const config = adminAccessConfig(env);
  assert.throws(() => adminAccessConfig({ TULANDING_ADMIN_ORIGIN: config.origin }));
  const { privateKey, publicKey } = generateKeyPairSync('rsa', { modulusLength: 2048 });
  const key = { ...publicKey.export({ format: 'jwk' }), kid: 'qa' };
  let requests = 0;
  const verifyAccess = adminAccessVerifier(config, async (url) => {
    assert.equal(url, config.issuer + '/cdn-cgi/access/certs');
    requests += 1;
    return Response.json({ keys: [key] });
  });
  const seconds = Math.floor(Date.now() / 1000);
  const claims = { type: 'app', iss: config.issuer, aud: [config.audience], email: config.email, sub: 'qa-admin', exp: seconds + 600 };
  const encode = object => Buffer.from(JSON.stringify(object)).toString('base64url');
  const token = (overrides = {}) => {
    const data = encode({ alg: 'RS256', kid: 'qa' }) + '.' + encode({ ...claims, ...overrides });
    return data + '.' + sign('RSA-SHA256', Buffer.from(data), privateKey).toString('base64url');
  };
  const request = (jwt, host = config.host) => ({ headers: { host, 'cf-access-jwt-assertion': jwt } });
  assert.equal(await verifyAccess(request(token())), true);
  assert.equal(await verifyAccess(request(token(), 'tulanding-pruebas.onrender.com')), false);
  assert.equal(await verifyAccess({ headers: { host: config.host, authorization: 'Basic YWRtaW46cWE=' } }), false);
  for (const overrides of [{ email: 'otro@example.test' }, { aud: ['incorrecto'] }, { iss: 'https://otro.cloudflareaccess.com' },
    { exp: seconds - 1 }, { nbf: seconds + 600 }]) {
    assert.equal(await verifyAccess(request(token(overrides))), false);
  }
  const original = token();
  const segments = original.split('.');
  segments[1] = encode({ ...claims, sub: 'alterado' });
  assert.equal(await verifyAccess(request(segments.join('.'))), false);
  assert.equal(requests, 1);
  for (const route of ['/admin.html', '/ADMIN.HTML', '/seguimiento-local', '/api/admin/workflow', '/api/admin/orders']) {
    assert.equal(protectedAdminRoute(route), true);
  }
  for (const route of ['/proyecto-local', '/api/project/workflow', '/api/stripe-test/webhook']) {
    assert.equal(protectedAdminRoute(route), false);
  }
});

test('En modo Access el servidor rechaza la contraseña anterior y mantiene Mi proyecto separado', async () => {
  const data = await mkdtemp(join(tmpdir(), 'tulanding-access-'));
  const password = randomUUID();
  const server = spawn(process.execPath, [join(__dirname, 'servidor-local.cjs')], {
    env: { ...process.env, TULANDING_DATA: data, TULANDING_PORT: '0', TULANDING_PREVIEW_ORIGIN: '',
      TULANDING_RESEND_API_KEY: '', TULANDING_ADMIN_PASSWORD: password, TULANDING_ADMIN_ORIGIN: 'https://admin.example.test',
      TULANDING_ACCESS_ISSUER: 'https://qa.cloudflareaccess.com', TULANDING_ACCESS_AUDIENCE: 'a'.repeat(64),
      TULANDING_ADMIN_EMAIL: 'admin@example.test' },
    stdio: ['ignore', 'pipe', 'inherit'],
  });
  const exited = once(server, 'exit');
  try {
    const origin = await new Promise((resolve, reject) => {
      server.stdout.on('data', chunk => {
        const url = String(chunk).match(/http:\/\/127\.0\.0\.1:\d+/);
        if (url) resolve(url[0]);
      });
      exited.then(() => reject(new Error('La prueba de Access no pudo iniciarse.')));
    });
    const headers = { Authorization: 'Basic ' + Buffer.from('admin:' + password).toString('base64') };
    for (const route of ['/admin.html', '/ADMIN.HTML', '/seguimiento-local', '/api/admin/orders']) {
      const response = await fetch(origin + route, { headers });
      assert.equal(response.status, 401, route);
      assert.equal(response.headers.has('www-authenticate'), false);
    }
    assert.equal((await fetch(origin + '/mi-proyecto.html')).status, 200);
  } finally {
    server.kill();
    await exited;
    await rm(join(data, 'orders.sqlite'), { force: true });
  }
});

test('Mi proyecto exige un código de correo de un solo uso cuando se activa la verificación', async () => {
  const data = await mkdtemp(join(tmpdir(), 'tulanding-otp-'));
  const childScript = `
    const http = require('node:http');
    const listen = http.Server.prototype.listen;
    http.Server.prototype.listen = function (...args) {
      this.once('listening', () => console.log('PORT:' + this.address().port));
      return listen.apply(this, args);
    };
    global.fetch = async (_, init) => {
      const mail = JSON.parse(init.body);
      if (mail.subject.includes('Código para Mi proyecto')) {
        console.log('OTP:' + mail.text.match(/ es ([0-9]{6})/)[1]);
      }
      return Response.json({ id: 'ficticio' });
    };
    require(process.argv[1]);
  `;
  const host = 'preview.example.test';
  const password = randomUUID();
  const server = spawn(process.execPath, ['-e', childScript, join(__dirname, 'servidor-local.cjs')], {
    env: { ...process.env, TULANDING_DATA: data, TULANDING_PORT: '0', TULANDING_PREVIEW_ORIGIN: 'https://' + host,
      TULANDING_ADMIN_ORIGIN: '', TULANDING_ADMIN_PASSWORD: randomUUID(), TULANDING_PREVIEW_PASSWORD: password,
      TULANDING_PROJECT_OTP_SECRET: randomUUID(), TULANDING_RESEND_API_KEY: 'prueba',
      TULANDING_TEST_MAIL_FROM: 'pruebas@example.test', TULANDING_TEST_MAIL_TO: 'qa@example.test' },
    stdio: ['ignore', 'pipe', 'inherit'],
  });
  const exited = once(server, 'exit');
  let output = '';
  function readOutput(pattern) {
    return new Promise((resolve, reject) => {
      function check() {
        const match = output.match(pattern);
        if (match) {
          server.stdout.off('data', check);
          resolve(match[1]);
        }
      }
      server.stdout.on('data', check);
      check();
      exited.then(() => reject(new Error('El servidor terminó antes de completar la prueba.')));
    });
  }
  server.stdout.on('data', chunk => { output += chunk; });
  try {
    const port = await readOutput(/PORT:(\d+)/);
    const authorization = 'Basic ' + Buffer.from('pruebas:' + password).toString('base64');
    const request = (path, body, cookie) => new Promise((resolve, reject) => {
      const outbound = require('node:http').request({ hostname: '127.0.0.1', port, path,
        method: body ? 'POST' : 'GET', headers: { Host: host, Origin: 'https://' + host,
          Authorization: authorization, 'Content-Type': 'application/json', ...(cookie ? { Cookie: cookie } : {}) },
      }, async incoming => {
        try {
          const chunks = [];
          for await (const chunk of incoming) chunks.push(chunk);
          resolve(new Response(Buffer.concat(chunks), { status: incoming.statusCode, headers: incoming.headers }));
        } catch (error) { reject(error); }
      });
      outbound.on('error', reject);
      outbound.end(body ? JSON.stringify(body) : undefined);
    });
    const created = await request('/api/demo/payments', { paymentKey: randomUUID(), client: 'Acceso QA',
      email: 'cliente@example.test', plan: 'Esencial' });
    assert.equal(created.status, 201);
    const { folio, customerAccessKey: access } = await created.json();
    const url = '/api/project/workflow?folio=' + folio;
    const link = await request('/proyecto-local?access=' + access);
    assert.equal(link.status, 303);
    assert.equal(link.headers.has('set-cookie'), false);
    assert.equal((await request(url)).status, 404);
    const requested = await request('/api/project/session', { access });
    assert.equal(requested.status, 200);
    assert.equal(requested.headers.has('set-cookie'), false);
    const { challenge } = await requested.json();
    const code = await readOutput(/OTP:(\d{6})/);
    const verify = code => request('/api/project/verify', { challenge, code });
    assert.equal((await verify(code === '000000' ? '000001' : '000000')).status, 401);
    const verified = await verify(code);
    assert.equal(verified.status, 200);
    const cookie = verified.headers.get('set-cookie').split(';')[0];
    assert.equal((await (await request(url, null, cookie)).json()).folio, folio);
    assert.equal((await verify(code)).status, 401);
    assert.deepEqual(await (await request('/api/project/session', { access }, cookie)).json(),
      { url: '/proyecto-local?folio=' + folio });
  } finally {
    server.kill();
    await exited;
    await rm(join(data, 'orders.sqlite'), { force: true });
  }
});

test('Shopify concilia el catálogo procesado y bloquea el pago cuando el alcance no es válido', async () => {
  const workbook = await require('node:fs/promises').readFile(join(__dirname, 'ejemplo-catalogo-shopify.xlsx'));
  const csv = '"Title","URL handle","Description","Collection","Price"\n"Taza","taza","Descripción con \"\"comillas\"\"\ny un salto","Cocina","100.00"\n';
  const quote = {
    shopifyScope: { products: 1, collections: 1, type: 'fisicos', market: 'mexico', shipping: 'nacional',
      payments: ['tarjeta'], integration: 'ninguna', acceptPending: false },
    shopifyOwnerEmail: 'persona@example.com',
    shopifyProductMedia: [['taza.png']],
    files: [{ name: 'catalogo.xlsx', label: 'Excel de catálogo Shopify', content: workbook.toString('base64') },
      { name: 'catalogo-para-shopify.csv', label: 'CSV interno de Shopify', content: Buffer.from(csv).toString('base64') }],
  };
  assert.throws(() => validateShopifyQuote(quote), /contenido pendiente/);
  quote.shopifyScope.acceptPending = true;
  assert.doesNotThrow(() => validateShopifyQuote(quote));
  quote.shopifyScope.products = 2;
  assert.throws(() => validateShopifyQuote(quote), /coincidir con el Excel/);
  quote.shopifyScope.products = 1;
  quote.shopifyScope.shipping = 'digital';
  assert.throws(() => validateShopifyQuote(quote), /envío fuera del alcance/);
  quote.shopifyScope.shipping = 'nacional';
  quote.shopifyScope.integration = 'integracion';
  quote.shopifyScope.integrationTiming = 'indispensable';
  assert.throws(() => validateShopifyQuote(quote), /antes de la transferencia/);
  quote.shopifyScope.integrationTiming = 'despues';
  assert.throws(() => validateShopifyQuote(quote), /Indica la app/);
  quote.shopifyScope.integrationName = 'Reseñas QA';
  quote.shopifyScope.integrationDetails = 'Mostrar reseñas en las fichas';
  assert.doesNotThrow(() => validateShopifyQuote(quote));
  assert.throws(() => validateShopifyQuote({ ...quote, files: quote.files.slice(1) }), /Adjunta el Excel válido/);
});

test('Stripe Sandbox conserva el importe y rechaza avisos alterados o vencidos', async () => {
  const raw = Buffer.from('{"livemode":false,"type":"checkout.session.completed"}');
  const timestamp = 1800000000;
  const secret = 'whsec_ejemplo';
  const signature = createHmac('sha256', secret).update(timestamp + '.').update(raw).digest('hex');
  const header = 't=' + timestamp + ',v1=' + signature;
  assert.equal(signedStripeEvent(raw, header, secret, timestamp * 1000).livemode, false);
  assert.equal(signedStripeEvent(Buffer.concat([raw, Buffer.from(' ')]), header, secret, timestamp * 1000), null);
  assert.equal(signedStripeEvent(raw, header, secret, (timestamp + 301) * 1000), null);
  const session = await createStripeTestSession({
    key: 'sk_test_ejemplo', intent: 'pedido-qa', origin: 'https://qa.example.test',
    quote: { email: 'qa@example.test', plan: 'Completa' }, totalCents: 463884,
  }, async (url, request) => {
    assert.equal(url, 'https://api.stripe.com/v1/checkout/sessions');
    assert.equal(request.headers['Idempotency-Key'], 'tulanding-embedded-qa/pedido-qa');
    assert.equal(request.body.get('ui_mode'), 'embedded_page');
    assert.equal(request.body.get('redirect_on_completion'), 'never');
    assert.equal(request.body.get('payment_method_types[0]'), 'card');
    assert.equal(request.body.has('success_url'), false);
    assert.equal(request.body.get('line_items[0][price_data][unit_amount]'), '463884');
    assert.equal(request.body.get('line_items[0][price_data][currency]'), 'mxn');
    return Response.json({ id: 'cs_test_ejemplo', client_secret: 'cs_test_ejemplo_secret_ficticio' });
  });
  assert.equal(session.id, 'cs_test_ejemplo');
  const retrieved = await retrieveStripeTestSession('sk_test_ejemplo', session.id, async (url, request) => {
    assert.equal(new URL(url).pathname, '/v1/checkout/sessions/cs_test_ejemplo');
    assert.equal(new URL(url).searchParams.get('expand[]'), 'payment_intent');
    assert.equal(request.headers['Stripe-Version'], '2026-03-25.dahlia');
    return Response.json({ ...session, livemode: false, ui_mode: 'embedded_page', status: 'open' });
  });
  assert.equal(retrieved.client_secret, session.client_secret);
});

test('El aviso de prueba apunta solo al buzón de prueba y usa una clave estable', async () => {
  assert.equal(testMailConfig({ TULANDING_TEST_MAIL_TO: 'qa@example.com' }), null);
  const config = testMailConfig({
    TULANDING_RESEND_API_KEY: 'simulada', TULANDING_TEST_MAIL_FROM: 'QA <onboarding@resend.dev>',
    TULANDING_TEST_MAIL_TO: 'qa@example.com', TULANDING_TEST_MAIL_PREVIEW_ORIGIN: 'http://127.0.0.1:8766',
  });
  const entry = { template: 'entrega', subject: 'Entrega final de tu landing', recipient: 'cliente@example.com',
    delivery: { id: 'prueba-unica', to: config.to } };
  const fakeTransport = async (url, request) => {
    assert.equal(url, 'https://api.resend.com/emails');
    assert.equal(request.headers['Idempotency-Key'], 'tulanding-test/prueba-unica');
    const content = JSON.parse(request.body);
    assert.deepEqual(content.to, ['qa@example.com']);
    assert.match(content.subject, /\[Prueba Tu Landing\] TL-L0001/);
    assert.match(content.text, /correo-entrega\.html\?folio=TL-L0001/);
    assert.doesNotMatch(request.body, /cliente@example\.com/);
    return Response.json({ id: 'aceptado-qa' });
  };
  assert.equal(await sendTestEmail(config, 'TL-L0001', entry, fakeTransport), 'aceptado-qa');
  const hostedConfig = { ...config, previewOrigin: new URL('https://pruebas.example.test') };
  await sendTestEmail(hostedConfig, 'TL-L0001', { ...entry, template: 'propuesta', projectAccess: 'token', projectCode: 'R7KM-3X9D' }, async (_, request) => {
    assert.match(JSON.parse(request.body).text, /Folio: TL-L0001\nClave privada: R7KM-3X9D/);
    return Response.json({ id: 'aceptado-qa' });
  });
  await sendTestEmail(hostedConfig, 'TL-L0001', { ...entry, projectAccess: 'clave-de-ejemplo' }, async (url, request) => {
    const content = JSON.parse(request.body);
    assert.deepEqual(content.to, ['qa@example.com']);
    assert.match(content.text, /https:\/\/pruebas\.example\.test\/proyecto-local#access=clave-de-ejemplo/);
    assert.doesNotMatch(content.text, /correo-entrega|admin/);
    assert.doesNotMatch(content.text, /workflow\/zip/);
    assert.match(content.text, /#access=clave-de-ejemplo&anchor=descarga-guia/);
    assert.match(content.text, /guia-contenido-entrega\.html/);
    return Response.json({ id: 'aceptado-qa' });
  });
  await sendTestEmail(hostedConfig, 'TL-L0001', { ...entry, projectAccess: 'clave-de-ejemplo', includeZipLink: true }, async (url, request) => {
    const content = JSON.parse(request.body);
    assert.match(content.text, /\/proyecto-local#access=clave-de-ejemplo&anchor=descarga-zip/);
    assert.match(content.text, /\/proyecto-local#access=clave-de-ejemplo/);
    return Response.json({ id: 'aceptado-qa' });
  });
  await sendTestEmail(hostedConfig, 'TL-L0001', { ...entry, projectAccessUntil: '2027-01-05T22:00:00Z' }, async (_, request) => {
    const content = JSON.parse(request.body);
    assert.match(content.text, /5 de enero de 2027/);
    assert.match(content.text, /equipo@tulanding\.mx con tu folio/);
    return Response.json({ id: 'aceptado-qa' });
  });
  await assert.rejects(() => sendTestEmail(config, 'TL-L0001', entry, async () => new Response(null, { status: 403 })),
    { retryable: false });
});

test('Regresión de pedidos en un servidor local aislado', async t => {
  const data = await mkdtemp(join(tmpdir(), 'tulanding-qa-'));
  const password = randomUUID();
  const termsFile = join(data, 'legal-qa.html');
  const preload = join(data, 'legal-fixture.cjs');
  const originalLegal = await readFile(join(__dirname, 'legal.html'), 'utf8');
  await writeFile(termsFile, originalLegal);
  await writeFile(preload, `const fs = require('node:fs');
const read = fs.readFileSync;
fs.readFileSync = (file, ...options) => read(
  file === ${JSON.stringify(join(__dirname, 'legal.html'))} ? ${JSON.stringify(termsFile)} : file, ...options
);
const guides = require(${JSON.stringify(join(__dirname, 'guia-entrega-pdf.cjs'))});
const render = guides.buildDeliveryGuidePdf;
let failedOnce = false;
guides.buildDeliveryGuidePdf = async options => {
  if (options.client === 'Fallo manual QA' || (options.client === 'Fallo transitorio QA' && !failedOnce)) {
    failedOnce = true;
    throw new Error('Fallo controlado de generación');
  }
  return render(options);
};`);
  const server = spawn(process.execPath, ['--require', preload, join(__dirname, 'servidor-local.cjs')], {
    env: { ...process.env, TULANDING_DATA: data, TULANDING_PORT: '0', TULANDING_ADMIN_PASSWORD: password,
      TULANDING_DEADLINE_INTERVAL_MS: '40', TULANDING_RESEND_API_KEY: '', TULANDING_PREVIEW_ORIGIN: '' },
    stdio: ['ignore', 'pipe', 'inherit'],
  });
  const exited = once(server, 'exit');
  t.after(async () => {
    server.kill();
    await exited;
    await rm(data, { recursive: true, force: true });
  });
  let startup = '';
  const origin = await new Promise((resolve, reject) => {
    server.stdout.setEncoding('utf8').on('data', chunk => {
      startup += chunk;
      const url = startup.match(/http:\/\/127\.0\.0\.1:\d+(?=\s)/);
      if (url) resolve(url[0]);
    });
    exited.then(() => reject(new Error('El servidor local no inició.')));
  });
  const authorization = 'Basic ' + Buffer.from('admin:' + password).toString('base64');
  const sessions = new Map();
  async function sessionFor(access) {
    if (sessions.has(access)) return sessions.get(access);
    const response = await fetch(origin + '/api/project/session', {
      method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ access }),
    });
    if (!response.ok) return { response };
    const session = {
      folio: new URL((await response.json()).url, origin).searchParams.get('folio'),
      cookie: response.headers.get('set-cookie').split(';')[0],
    };
    sessions.set(access, session);
    return session;
  }
  async function request(path, { admin = false, body, status = 200, cookie } = {}) {
    const headers = admin ? { Authorization: authorization } : {};
    if (body) headers['Content-Type'] = 'application/json';
    const url = new URL(path, origin);
    const access = url.searchParams.get('access');
    if (!admin && access) {
      const session = await sessionFor(access);
      if (session.response) {
        assert.equal(session.response.status, status, path);
        return session.response;
      }
      headers.Cookie = session.cookie;
      url.searchParams.delete('access');
      url.searchParams.set('folio', session.folio);
    }
    if (cookie) headers.Cookie = cookie;
    const response = await fetch(url, { headers, method: body ? 'POST' : 'GET', body: JSON.stringify(body) });
    assert.equal(response.status, status, path);
    return response;
  }
  const materials = [{ name: 'material-qa.txt', label: 'Contenido', content: Buffer.from('Contenido QA').toString('base64') }];
  const fixture = (plan, client) => ({ paymentKey: randomUUID(), plan, client, email: 'qa@example.com', files: materials });
  const first = '<h1>Primera versión QA</h1>';
  const second = '<h1>Versión revisada QA</h1>';
  assert.deepEqual(await (await request('/healthz')).json(), { status: 'ok' });
  for (const variant of ['enfasis', 'invertido']) {
    const logo = await request('/tu-landing-branding/logos/tu-landing-' + variant + '.svg');
    assert.match(logo.headers.get('content-type'), /^image\/svg\+xml/);
  }
  await request('/tu-landing-branding/Manual-de-marca.pdf', { status: 404 });
  const adminPath = order => '/api/admin/workflow?folio=' + order.folio;
  const clientPath = (order, suffix = '') => '/api/project/workflow' + suffix + '?access=' + order.customerAccessKey;
  async function checkGuidePdf(order) {
    const response = await request(clientPath(order, '/guide.pdf'));
    assert.equal(response.headers.get('content-type'), 'application/pdf');
    assert.ok(response.headers.get('content-disposition').includes(order.folio + '-Guia-de-entrega.pdf'));
    assert.match(Buffer.from(await response.arrayBuffer()).toString('ascii', 0, 8), /^%PDF-1\./);
  }
  async function adminAction(order, action, details = {}, status = 200) {
    return (await request(adminPath(order), { admin: true, body: { action, ...details }, status })).json();
  }
  async function clientAction(order, action, details = {}, status = 200, ticket) {
    const path = clientPath(order) + (ticket ? '&carga=' + encodeURIComponent(ticket) : '');
    return (await request(path, { body: { action, ...details }, status })).json();
  }
  async function publish(order, html) {
    const draft = await adminAction(order, 'draft', { html });
    return adminAction(order, 'publish', { version: draft.draft, referencesChecked: true });
  }
  await t.test('Fallo de guía mantiene la entrega pendiente y permite reintentar o adjuntar sin duplicar avisos', async () => {
    const script = await readFile(join(__dirname, 'flujo-local.js'), 'utf8');
    const renderer = script.slice(script.indexOf('function renderNextAction'), script.indexOf('function renderShopify'));
    function card(data, adminView) {
      const nodes = new Map();
      const byId = id => {
        if (!nodes.has(id)) nodes.set(id, { classList: { toggle() {} }, querySelector: () => ({}) });
        return nodes.get(id);
      };
      runInNewContext(renderer + '\nrenderNextAction(data);', { data, adminView, byId });
      return { title: byId('next-action-title').textContent, detail: byId('next-action-detail').textContent, href: byId('next-action-link').href };
    }
    for (const manual of [false, true]) {
      const client = manual ? 'Fallo manual QA' : 'Fallo transitorio QA';
      const input = { ...fixture('Completa', client), demoWithoutMail: true };
      const order = await (await request('/api/demo/payments', { body: input, status: 201 })).json();
      const { published: version } = await publish(order, '<h1>' + client + '</h1>');
      await clientAction(order, 'approve', { version, route: 'self' });
      const quality = { version, route: 'self', contentChecked: true, handoffChecked: true };
      await adminAction(order, 'confirm-quality', quality);
      const failure = await adminAction(order, 'confirm-delivery', { version }, 503);
      assert.equal(failure.deliveryFailure, order.folio + '-Guia-de-entrega.pdf');
      const currentAdmin = await (await request(adminPath(order), { admin: true })).json();
      const currentClient = await (await request(clientPath(order))).json();
      assert.equal(currentAdmin.stage, 'approved');
      assert.equal(currentClient.stage, 'approved');
      assert.equal(currentClient.deliveryFailure, undefined);
      assert.ok(!currentAdmin.testEmails.some(mail => mail.key === 'delivery'));
      assert.deepEqual(card(currentAdmin, true), { title: 'No se pudo generar un archivo',
        detail: 'Falló ' + failure.deliveryFailure + '. La entrega sigue pendiente. Reintenta la confirmación o adjunta la guía manual.',
        href: '#manual-delivery-guide' });
      assert.equal(card(currentClient, false).title, 'Preparando la entrega');
      await request(clientPath(order, '/zip'), { status: 404 });
      await request(clientPath(order, '/guide.pdf'), { status: 404 });
      let manualPdf;
      if (manual) {
        const name = order.folio + '-Guia-manual.pdf';
        const document = { name: 'Nota-de-entrega.txt', content: Buffer.from('Nota de entrega ficticia').toString('base64') };
        await adminAction(order, 'final-delivery-files', { version, logos: [], documents: [document] });
        await adminAction(order, 'save-delivery-guide', { version, guide: { name, content: 'YWJj' } }, 400);
        manualPdf = await buildDeliveryGuidePdf({ folio: order.folio, client, route: 'self' });
        const saved = await adminAction(order, 'save-delivery-guide', { version, guide: { name, content: manualPdf.toString('base64') } });
        assert.equal(saved.manualGuideName, name);
        assert.equal(card(saved, true).href, '#delivery-quality');
        await adminAction(order, 'confirm-delivery', { version }, 409);
        await adminAction(order, 'confirm-quality', quality);
      }
      const delivered = await adminAction(order, 'confirm-delivery', { version });
      assert.equal(delivered.stage, 'delivered');
      assert.equal(delivered.deliveryFailure, undefined);
      assert.equal(delivered.testEmails.filter(mail => mail.key === 'delivery').length, 1);
      assert.ok(delivered.testEmails.every(mail => !mail.delivery));
      const deliveryPdf = Buffer.from(await (await request(clientPath(order, '/guide.pdf'))).arrayBuffer());
      assert.equal(deliveryPdf.subarray(0, 5).toString(), '%PDF-');
      if (manualPdf) assert.deepEqual(deliveryPdf, manualPdf);
      const zip = Buffer.from(await (await request(clientPath(order, '/zip'))).arrayBuffer());
      assert.ok(zip.includes(deliveryPdf));
      if (manual) {
        assert.ok(zip.includes(Buffer.from('Documentacion/Nota-de-entrega.txt')));
        assert.ok(zip.includes(Buffer.from('Nota de entrega ficticia')));
      }
      await adminAction(order, 'confirm-delivery', { version }, 409);
      assert.equal((await (await request('/api/demo/payments', { body: input })).json()).folio, order.folio);
      const repeated = await (await request(adminPath(order), { admin: true })).json();
      assert.equal(repeated.testEmails.filter(mail => mail.key === 'delivery').length, 1);
    }
  });
  await t.test('Completa conserva el alcance y la copia aceptada aunque se publiquen otros términos', async () => {
    const activeVersion = async () => (await (await request('/index.html')).text())
      .match(/name="tulanding-terms-version" content="([a-f\d]+)"/)[1];
    const quote = {
      ...fixture('Completa', 'Estudio de identidad QA'),
      termsAcceptedAt: new Date().toISOString(), termsVersion: await activeVersion(),
      quoteDetails: [['Secciones', '5'], ['Secciones elegidas', 'Portada · Servicios · Equipo · Clientes · Galería'],
        ['Propuestas solicitadas', 'Diseño de la landing · Un concepto para mi logo · Una paleta de colores']],
    };
    const order = await (await request('/api/demo/payments', { body: quote, status: 201 })).json();
    const customer = async () => (await (await request(clientPath(order))).json()).acceptedScope;
    const admin = async () => (await (await request(adminPath(order), { admin: true })).json()).acceptedScope;
    const scope = await customer();
    assert.deepEqual(await admin(), scope);
    assert.equal(scope.totalCents, 463884);
    assert.equal(scope.terms.version, quote.termsVersion);
    assert.match(scope.deliverables.join(' · '), /PNG transparente y SVG.*paleta con códigos HEX/);
    assert.doesNotMatch(scope.deliverables.join(' · '), /ideas de dominio/);
    const revision = 'Términos de la segunda publicación de prueba';
    try {
      await writeFile(termsFile, originalLegal.replace('Alcance de los paquetes', revision));
      const version = await activeVersion();
      assert.notEqual(version, quote.termsVersion);
      await request('/api/demo/payments', { body: { ...quote, paymentKey: randomUUID() }, status: 409 });
      const newer = await (await request('/api/demo/payments', {
        body: { ...quote, paymentKey: randomUUID(), termsVersion: version }, status: 201,
      })).json();
      assert.match((await (await request(clientPath(newer))).json()).acceptedScope.terms.html, new RegExp(revision));
      assert.deepEqual(await customer(), scope);
      assert.deepEqual(await admin(), scope);
      assert.doesNotMatch(scope.terms.html, new RegExp(revision));
    } finally {
      await writeFile(termsFile, originalLegal);
    }
  });
  await t.test('La revisión de referencias protege la propuesta y el ZIP', async () => {
    const order = await (await request('/api/demo/payments', { body: fixture('Esencial', 'Control de archivos QA'), status: 201 })).json();
    const dirty = await adminAction(order, 'draft', { html: '<!doctype html><html><p>ChatGPT</p></html>' });
    await adminAction(order, 'publish', { version: dirty.draft }, 422);
    const clean = await adminAction(order, 'draft', { html: '<!doctype html><html><!-- Chat&#71;PT --><meta name="generator" content="Codex"><style>a{cursor:pointer}</style><p>Propuesta</p></html>' });
    await adminAction(order, 'publish', { version: clean.draft });
    const publishedPage = await (await request(clientPath(order, '/preview'))).text();
    assert.doesNotMatch(publishedPage, /Chat|Codex/i);
    assert.match(publishedPage, /cursor:pointer/);
    await clientAction(order, 'approve', { version: clean.draft, route: 'self' });
    const checklist = { version: clean.draft, route: 'self', contentChecked: true, handoffChecked: true };
    const svg = text => Buffer.from('<svg xmlns="http://www.w3.org/2000/svg">' + text + '</svg>').toString('base64');
    await adminAction(order, 'final-delivery-files', { version: clean.draft, logos: [{ name: 'Logo.svg', content: svg('<text>OpenAI</text>') }] });
    await adminAction(order, 'confirm-quality', checklist, 422);
    await adminAction(order, 'confirm-delivery', { version: clean.draft }, 409);
    await adminAction(order, 'final-delivery-files', { version: clean.draft, logos: [{ name: 'Logo-OpenAI.svg', content: svg('<metadata>OpenAI</metadata><circle r="4"/>') }] });
    await request(clientPath(order, '/zip'), { status: 404 });
    const adminZip = '/api/admin/workflow/zip?folio=' + order.folio;
    await request(adminZip, { status: 401 });
    const zip = Buffer.from(await (await request(adminZip, { admin: true })).arrayBuffer());
    assert.equal(zip.subarray(0, 2).toString(), 'PK');
    assert.ok(zip.includes(Buffer.from('Logo/Logo-1.svg')));
    assert.doesNotMatch(zip.toString('latin1'), /Skia\/PDF|Chromium|ChatGPT|OpenAI|Codex/i);
    await adminAction(order, 'confirm-quality', checklist);
    await adminAction(order, 'confirm-delivery', { version: clean.draft });
    const [customerZip, customerPdf] = await Promise.all([
      request(clientPath(order, '/zip')), request(clientPath(order, '/guide.pdf')),
    ]);
    for (const response of [customerZip, customerPdf]) {
      assert.doesNotMatch(Buffer.from(await response.arrayBuffer()).toString('latin1'), /Skia\/PDF|Chromium|ChatGPT|OpenAI|Codex/i);
    }
  });
  await t.test('La clave de Mi proyecto abre el folio correcto y limita intentos', async () => {
    const order = await (await request('/api/demo/payments', { body: fixture('Esencial', 'Acceso QA'), status: 201 })).json();
    const { projectCode } = await (await request(adminPath(order), { admin: true })).json();
    assert.match(projectCode, /^[2-9A-HJ-NP-Z]{4}-[2-9A-HJ-NP-Z]{4}$/);
    assert.equal((await (await request(clientPath(order))).json()).projectCode, undefined);
    const login = code => ({ body: { folio: order.folio, code } });
    const opened = await request('/api/project/login', login(projectCode.toLowerCase().replace('-', '')));
    const result = await opened.json();
    assert.equal(result.url, '/proyecto-local?folio=' + order.folio);
    assert.match(opened.headers.get('set-cookie'), /HttpOnly; SameSite=Lax; Max-Age=28800/);
    const wrong = (projectCode[0] === 'A' ? 'B' : 'A') + projectCode.slice(1);
    for (let attempt = 0; attempt < 8; attempt++) await request('/api/project/login', { ...login(wrong), status: 401 });
    await request('/api/project/login', { ...login(projectCode), status: 429 });
  });
  await t.test('Cada pedido conserva su acceso privado y admite reemplazar liga y clave', async () => {
    const create = async client => (await request('/api/demo/payments', { body: fixture('Esencial', client), status: 201 })).json();
    const a = await create('Privacidad A');
    const b = await create('Privacidad B');
    const packagePath = '/api/admin/work-package?folio=' + a.folio;
    await request(packagePath, { status: 401 });
    const workPackage = await request(packagePath, { admin: true });
    assert.match(workPackage.headers.get('content-disposition'), new RegExp(a.folio));
    const workZip = Buffer.from(await workPackage.arrayBuffer());
    assert.ok(workZip.includes(a.folio + '/Cotizacion.json'));
    assert.ok(workZip.includes(a.folio + '/Materiales/01-material-qa.txt'));
    assert.ok(!workZip.includes(b.folio));
    assert.ok(!workZip.includes(a.customerAccessKey));
    await publish(a, first);
    await publish(b, second);
    const original = await (await request(adminPath(a), { admin: true })).json();
    await request(clientPath(a), { body: { action: 'rotate-project-access', confirmed: true }, status: 400 });
    await request(adminPath(a), { body: { action: 'rotate-project-access', confirmed: true }, status: 401 });
    await adminAction(a, 'rotate-project-access', {}, 400);
    const rotated = await adminAction(a, 'rotate-project-access', { confirmed: true });
    assert.notEqual(rotated.access, original.access);
    assert.notEqual(rotated.projectCode, original.projectCode);
    assert.ok(rotated.accessRotatedAt);
    await request(clientPath(a), { status: 404 });
    await request(clientPath(a, '/preview'), { status: 404 });
    await request('/api/project/login', { body: { folio: a.folio, code: original.projectCode }, status: 401 });
    await request(adminPath(a).replace('/workflow?', '/workflow/file?') + '&index=0', { status: 401 });
    const updated = { ...a, customerAccessKey: rotated.access };
    const preview = await request(clientPath(updated, '/preview'));
    assert.equal(await preview.text(), first);
    assert.equal(preview.headers.get('referrer-policy'), 'no-referrer');
    assert.match(preview.headers.get('content-security-policy'), /sandbox allow-scripts;.*connect-src 'none'/);
    const client = await (await request(clientPath(updated))).json();
    assert.equal(client.accessRotatedAt, undefined);
    assert.equal(client.projectCode, undefined);
    const sessionB = await sessionFor(b.customerAccessKey);
    await request('/api/project/workflow?folio=' + a.folio, { cookie: sessionB.cookie, status: 404 });
    assert.equal(await (await request(clientPath(b, '/preview'))).text(), second);
    const restored = await (await request('/api/project/login', { body: { folio: a.folio, code: rotated.projectCode } })).json();
    assert.equal(restored.url, '/proyecto-local?folio=' + a.folio);
    const sessionA = await sessionFor(updated.customerAccessKey);
    const foreign = await fetch(origin + '/api/project/workflow?folio=' + a.folio, {
      method: 'POST', headers: { 'Content-Type': 'application/json', Origin: 'https://otro.example', Cookie: sessionA.cookie },
      body: JSON.stringify({ action: 'adjustments', version: 1, notes: 'Solicitud de otro origen' }),
    });
    assert.equal(foreign.status, 403);
  });
  await t.test('La liga anterior abre una sesión limpia, que puede cerrarse y vence', async () => {
    const order = await (await request('/api/demo/payments', { body: fixture('Esencial', 'Sesión QA'), status: 201 })).json();
    const oldLink = origin + '/proyecto-local?access=' + order.customerAccessKey;
    const redirect = await fetch(oldLink, { redirect: 'manual' });
    assert.equal(redirect.status, 303);
    assert.equal(redirect.headers.get('location'), '/proyecto-local?folio=' + order.folio);
    const cookie = redirect.headers.get('set-cookie').split(';')[0];
    const route = '/api/project/workflow?folio=' + order.folio;
    await request(route, { status: 404 });
    assert.equal((await (await request(route, { cookie })).json()).folio, order.folio);
    await request('/api/project/logout', { body: { folio: order.folio }, cookie });
    await request(route, { cookie, status: 404 });
    const secondLogin = await sessionFor(order.customerAccessKey);
    const database = new DatabaseSync(join(data, 'orders.sqlite'));
    try {
      database.exec('PRAGMA busy_timeout = 1500');
      database.prepare('UPDATE project_sessions SET expires_at = 0 WHERE order_id = ?').run(Number(order.folio.slice(4)));
    } finally {
      database.close();
    }
    await request(route, { cookie: secondLogin.cookie, status: 404 });
  });
  function editRecord(order, edit) {
    const db = new DatabaseSync(join(data, 'orders.sqlite'));
    try {
      db.exec('PRAGMA busy_timeout = 1500; BEGIN IMMEDIATE');
      const id = Number(order.folio.slice(4));
      const row = db.prepare('SELECT payload FROM orders WHERE id = ?').get(id);
      const payload = JSON.parse(row.payload);
      edit(payload);
      db.prepare('UPDATE orders SET payload = ? WHERE id = ?').run(JSON.stringify(payload), id);
      db.exec('COMMIT');
    } finally { db.close(); }
  }
  function expire(order, field) {
    editRecord(order, payload => {
      if (field === 'shopify') payload.shopifyTransfer.expiresAt = '2000-01-01T00:00:00Z';
      else payload.supportUntil = '2000-01-01T00:00:00Z';
    });
  }

  async function waitForSaved(order, predicate, attempts = 50) {
    const db = new DatabaseSync(join(data, 'orders.sqlite'), { readOnly: true });
    try {
      db.exec('PRAGMA busy_timeout = 1500');
      const read = db.prepare('SELECT payload FROM orders WHERE id = ?');
      for (let attempt = 0; attempt < attempts; attempt += 1) {
        const record = JSON.parse(read.get(Number(order.folio.slice(4))).payload);
        if (predicate(record)) return record;
        await new Promise(resolve => setTimeout(resolve, 40));
      }
      assert.fail('El vencimiento no cambió el pedido en SQLite sin peticiones HTTP.');
    } finally { db.close(); }
  }

  function businessDaysAgo(days) {
    const date = new Date();
    const weekday = new Intl.DateTimeFormat('en-US', { timeZone: 'America/Mexico_City', weekday: 'short' });
    while (['Sat', 'Sun'].includes(weekday.format(date))) date.setUTCDate(date.getUTCDate() - 1);
    for (let remaining = days; remaining > 0;) {
      date.setUTCDate(date.getUTCDate() - 1);
      if (!['Sat', 'Sun'].includes(weekday.format(date))) remaining -= 1;
    }
    return new Date(date.getTime() - 2000).toISOString();
  }

  await t.test('Archivar conserva archivos y deja visibles los pedidos con pendientes o menos de 30 días', async () => {
    const create = async client => (await request('/api/demo/payments', {
      body: fixture('Esencial', client), status: 201,
    })).json();
    const [eligible, support, refund, recent, active] = await Promise.all(
      ['Archivable QA', 'Soporte pendiente QA', 'Reembolso pendiente QA', 'Entrega reciente QA', 'En preparación QA'].map(create));
    const old = new Date(Date.now() - 31 * 86400000).toISOString();
    for (const order of [eligible, support, recent]) {
      editRecord(order, record => {
        record.stage = 'delivered';
        record.deliveredAt = order === recent ? new Date().toISOString() : old;
        record.supportUntil = old;
        if (order === support) record.supportSubmissions = [{ id: 'qa', notes: 'Pendiente', files: [] }];
      });
    }
    editRecord(refund, record => { record.cancellation = { approvedAt: old, submittedAt: old, amountCents: 1000 }; });
    const archived = await waitForSaved(eligible, record => Boolean(record.archivedAt));
    assert.deepEqual(archived.files, materials);
    const orders = await (await request('/api/admin/orders', { admin: true })).json();
    for (const order of [support, refund, recent, active]) {
      assert.equal(orders.find(item => item.folio === order.folio).archivedAt, undefined);
    }
    editRecord(support, record => { record.supportSubmissions[0].closedAt = new Date().toISOString(); });
    assert.ok((await waitForSaved(support, record => Boolean(record.archivedAt))).archivedAt);
  });

  await t.test('Cancelar calcula el porcentaje y solo avisa al aprobar e iniciar el trámite', async () => {
    const paidSecond = Math.floor((Date.now() - 60000) / 1000) * 1000;
    const paidAt = new Date(paidSecond + 600).toISOString();
    const manual = await (await request('/api/admin/manual-orders', {
      admin: true, status: 201, body: { ...fixture('Esencial', 'Cancelación directa QA'), files: [], paidAt, totalCents: 347884 },
    })).json();
    const checkout = await (await request('/api/demo/payments', {
      status: 201, body: fixture('Esencial', 'Cancelación cotizador QA'),
    })).json();
    editRecord(checkout, record => { record.paidAt = paidAt; });
    await adminAction(manual, 'register-cancellation', { receivedAt: new Date(paidSecond - 1000).toISOString(), reason: '' }, 400);
    for (const [order, percent, amount] of [[manual, 100, 347884], [checkout, 50, 173942]]) {
      const requestDetails = { receivedAt: new Date(paidSecond).toISOString(), reason: 'QA' };
      const cancellation = await adminAction(order, 'register-cancellation', requestDetails);
      assert.equal(cancellation.cancellation.percent, percent);
      assert.equal(cancellation.cancellation.amountCents, amount);
      await adminAction(order, 'register-cancellation', requestDetails, 409);
      assert.deepEqual(cancellation.testEmails.map(mail => mail.key), ['payment', 'cancellation-received']);
      assert.match(cancellation.testEmails[1].message, /Revisaremos la etapa/);
      assert.match(cancellation.testEmails[0].paymentStartNote, percent === 100
        ? /cuando registremos la recepción de tus materiales completos/
        : /Tu pago está confirmado y ya empezamos/);
      await adminAction(order, 'record-refund-submitted', { reference: 'QA' }, 400);
      const decision = await adminAction(order, 'approve-cancellation');
      assert.equal(decision.testEmails.find(mail => mail.key === 'refund-approved').refund.amountCents, amount);
      assert.match(decision.testEmails.find(mail => mail.key === 'refund-approved').refund.message, percent === 100
        ? /todavía no había iniciado la preparación/ : /El equipo inició el trabajo/);
      await adminAction(order, 'approve-cancellation', {}, 409);
      await adminAction(order, 'draft', { html: first }, 409);
      const submitted = await adminAction(order, 'record-refund-submitted', { reference: 'REF-QA' });
      assert.equal(submitted.testEmails.find(mail => mail.key === 'refund-submitted').refund.reference, 'REF-QA');
      await adminAction(order, 'record-refund-submitted', { reference: 'REF-QA' }, 400);
      const client = await (await request(clientPath(order))).json();
      assert.equal(client.cancellationStatus, 'Reembolso tramitado');
      assert.equal(client.cancellation, undefined);
      await adminAction(order, 'confirm-refund-completed', { verified: false }, 409);
      const completed = await adminAction(order, 'confirm-refund-completed', { verified: true });
      assert.equal(completed.cancellationStatus, 'Cancelado y reembolsado');
      assert.equal(completed.cancelled, true);
      assert.ok(completed.cancellation.refundedAt);
      await adminAction(order, 'confirm-refund-completed', { verified: true }, 409);
    }
    const sent = await (await request('/api/demo/payments', { status: 201, body: fixture('Completa', 'Propuesta enviada QA') })).json();
    await publish(sent, first);
    const sentSecond = paidSecond + 1000;
    editRecord(sent, record => {
      record.paidAt = paidAt;
      record.firstProposalSentAt = new Date(sentSecond + 600).toISOString();
    });
    const after = await adminAction(sent, 'register-cancellation', { receivedAt: new Date(sentSecond).toISOString(), reason: '' });
    assert.equal(after.cancellation.percent, 0);
    const decision = await adminAction(sent, 'approve-cancellation');
    assert.match(decision.testEmails.find(mail => mail.key === 'refund-approved').subject, /cancelación/);
    assert.ok(decision.cancellation.rejectedAt);
    assert.equal(decision.cancellation.approvedAt, undefined);
    assert.equal(decision.cancelled, false);
    assert.equal(decision.canApprove, true);
    assert.match(decision.testEmails.find(mail => mail.key === 'refund-approved').refund.message,
      /^Según nuestras políticas de cancelación y reembolsos, no corresponde un reembolso.*primera propuesta/);
  });

  await t.test('Esencial manual espera confirmación, cierra la liga y conserva el plazo al reintentar', async () => {
    const order = await (await request('/api/admin/manual-orders', { admin: true, status: 201,
      body: { ...fixture('Esencial', 'Esencial manual QA'), files: [], paidAt: '2026-12-01T18:00:00Z', totalCents: 347884 } })).json();
    const start = await (await request(adminPath(order), { admin: true })).json();
    assert.equal(start.firstProposalDueAt, null);
    assert.equal(start.awaitingManualMaterials, true);
    const waitingCustomer = await (await request(clientPath(order))).json();
    assert.equal(waitingCustomer.awaitingManualMaterials, true);
    assert.equal(waitingCustomer.firstProposalDueAt, null);
    await adminAction(order, 'confirm-files', {}, 409);
    const draft = await adminAction(order, 'draft', { html: first });
    await adminAction(order, 'publish', { version: draft.draft, referencesChecked: true }, 409);
    const { uploadTicket } = await adminAction(order, 'request-files');
    assert.ok(uploadTicket);
    assert.equal((await adminAction(order, 'request-files')).uploadTicket, uploadTicket);
    await clientAction(order, 'files', { files: materials }, 409);
    await clientAction(order, 'files', { files: [] }, 400, uploadTicket);
    const uploaded = await clientAction(order, 'files', { files: materials }, 200, uploadTicket);
    assert.equal(uploaded.uploadOpen, false);
    await clientAction(order, 'files', { files: materials }, 409, uploadTicket);
    assert.equal((await (await request(adminPath(order), { admin: true })).json()).firstProposalDueAt, null);
    const confirmed = await adminAction(order, 'confirm-files');
    assert.ok(Date.parse(confirmed.firstProposalDueAt) > Date.parse(confirmed.materialsRegisteredAt));
    assert.equal(confirmed.awaitingManualMaterials, false);
    assert.equal((await (await request(clientPath(order))).json()).firstProposalDueAt, confirmed.firstProposalDueAt);
    assert.equal((await adminAction(order, 'confirm-files')).firstProposalDueAt, confirmed.firstProposalDueAt);
    const replacement = await adminAction(order, 'request-files', { description: 'Adjunta el logo corregido.' });
    assert.notEqual(replacement.uploadTicket, uploadTicket);
    const requestView = await (await request(clientPath(order) + '&carga=' + replacement.uploadTicket)).json();
    assert.equal(requestView.uploadRequest.description, 'Adjunta el logo corregido.');
    assert.equal((await (await request(clientPath(order) + '&carga=' + uploadTicket)).json()).uploadRequest, undefined);
    await clientAction(order, 'files', { files: materials }, 409, uploadTicket);
    const newer = await clientAction(order, 'files', { files: [{ ...materials[0], name: 'reemplazo.txt' }] }, 200, replacement.uploadTicket);
    assert.equal(newer.uploadOpen, false);
    const current = await (await request(adminPath(order), { admin: true })).json();
    assert.equal(current.files.length, 2);
    assert.equal(current.firstProposalDueAt, confirmed.firstProposalDueAt);
    await publish(order, first);
    const review = await (await request(clientPath(order))).json();
    assert.equal(review.canApprove, true);
    assert.ok(Date.parse(review.reviewDueAt) > Date.parse(review.proposalSentAt));
    assert.equal(review.awaitingManualMaterials, false);
    await clientAction(order, 'approve', { version: review.published, route: 'self' });
    await adminAction(order, 'confirm-quality', { version: review.published, route: 'self', contentChecked: true, handoffChecked: true, referencesChecked: true });
    await adminAction(order, 'confirm-delivery', { version: review.published });
    const delivered = await (await request(clientPath(order))).json();
    assert.equal(delivered.stage, 'delivered');
    assert.equal(delivered.route, 'self');
    await request(clientPath(order, '/zip'));
    await checkGuidePdf(order);
  });

  await t.test('Tres importes, reintento idempotente y control de acceso por folio', async () => {
    const amounts = [
      ['Esencial', '$3,478.84', '2026-12-11'],
      ['Completa', '$4,638.84', '2026-12-15'],
      ['Shopify Inicial', '$5,798.84', '2026-12-24'],
    ];
    for (const [plan, total, date] of amounts) {
      const body = fixture(plan, plan + ' QA');
      const order = await (await request('/api/demo/payments', { body, status: 201 })).json();
      assert.equal(order.total, total);
      assert.equal((await (await request('/api/demo/payments', { body })).json()).folio, order.folio);
      await request('/api/demo/payments', { body: { ...body, client: 'Otro cliente' }, status: 409 });
      await request(adminPath(order), { status: 401 });
      await request('/api/project/workflow?access=invalid', { status: 404 });
      await request(clientPath(order, '/preview'), { status: 404 });
      editRecord(order, record => { record.paidAt = '2026-12-04T18:00:00Z'; });
      const { firstProposalDueAt } = await (await request(adminPath(order), { admin: true })).json();
      assert.equal(firstProposalDueAt, date + 'T18:00:00.000Z');
    }
  });

  await t.test('Entrega de Completa exige PNG y SVG y conserva ambos con el PDF en las descargas y el ZIP', async () => {
    const order = await (await request('/api/demo/payments', { body: {
      ...fixture('Completa', 'Proyecto con logo QA'),
      quoteDetails: [['Propuestas solicitadas', 'Un concepto visual para tu logo · Una propuesta de colores para tu marca · Ideas de nombres para tu dominio']],
    }, status: 201 })).json();
    const logo = Buffer.from('<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 10 10"><circle cx="5" cy="5" r="4"/></svg>');
    const png = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNgYAAAAAMAASsJTYQAAAAASUVORK5CYII=', 'base64');
    const svgFile = { name: 'Logo.svg', content: logo.toString('base64') };
    const pngFile = { name: 'Logo.png', content: png.toString('base64') };
    const checklist = { version: 1, route: 'self', contentChecked: true, handoffChecked: true, referencesChecked: true };
    await publish(order, first);
    await clientAction(order, 'approve', { version: 1 }, 409);
    assert.equal((await clientAction(order, 'approve', { version: 1, route: 'self' })).route, 'self');
    await adminAction(order, 'confirm-quality', checklist, 409);
    await adminAction(order, 'generate-proposals-pdf', { version: 1, proposals: { logo: 'Brújula' } }, 400);
    const proposals = { logo: 'Brújula', palette: 'Ultramar #3C26C4', domain: 'brujula.example' };
    await adminAction(order, 'generate-proposals-pdf', { version: 1, proposals }, 400);
    await adminAction(order, 'final-delivery-files', { version: 1, logos: [svgFile] });
    const generated = await adminAction(order, 'generate-proposals-pdf', { version: 1, proposals });
    assert.deepEqual(generated.deliveryProposals, proposals);
    const pdf = Buffer.from(await (await request(
      '/api/admin/workflow/delivery-file?folio=' + order.folio + '&index=0', { admin: true },
    )).arrayBuffer());
    assert.match(pdf.toString('ascii', 0, 8), /^%PDF-1\./);
    const filename = order.folio + '-Propuestas.pdf';
    assert.deepEqual(generated.finalDeliveryFiles.map(file => file.name), [filename, 'Logo.svg']);
    assert.match(JSON.stringify(await adminAction(order, 'confirm-quality', checklist, 409)), /logo en PNG antes/);
    editRecord(order, record => {
      record.deliveryQuality = { automaticReferenceCheck: true, version: 1, route: 'self' };
    });
    await adminAction(order, 'confirm-delivery', { version: 1 }, 409);
    const savedPdf = { name: filename, content: pdf.toString('base64') };
    await adminAction(order, 'final-delivery-files', { version: 1, pdf: savedPdf, logos: [pngFile] });
    assert.match(JSON.stringify(await adminAction(order, 'confirm-quality', checklist, 409)), /logo en SVG antes/);
    await adminAction(order, 'confirm-delivery', { version: 1 }, 409);
    await adminAction(order, 'final-delivery-files', { version: 1, pdf: savedPdf, logos: [svgFile, pngFile] });
    const getFile = index => clientPath(order, '/delivery-file') + '&index=' + index;
    await request(getFile(0), { status: 404 });
    const beforeDelivery = await (await request(clientPath(order))).json();
    assert.deepEqual(beforeDelivery.finalDeliveryFiles, []);
    assert.equal(beforeDelivery.deliveryProposals, undefined);
    await adminAction(order, 'confirm-quality', checklist);
    await adminAction(order, 'confirm-delivery', { version: 1 });
    const client = await (await request(clientPath(order))).json();
    assert.equal(client.finalDeliveryFiles.length, 3);
    assert.deepEqual(Buffer.from(await (await request(getFile(0))).arrayBuffer()), pdf);
    assert.deepEqual(Buffer.from(await (await request(getFile(1))).arrayBuffer()), logo);
    assert.deepEqual(Buffer.from(await (await request(getFile(2))).arrayBuffer()), png);
    const zip = Buffer.from(await (await request(clientPath(order, '/zip'))).arrayBuffer());
    assert.ok(zip.includes(Buffer.from(order.folio + '-Guia-de-entrega.pdf')));
    assert.ok(zip.includes(Buffer.from('Documentacion/' + filename)) && zip.includes(pdf));
    assert.ok(zip.includes(Buffer.from('Logo/Logo.svg')) && zip.includes(logo));
    assert.ok(zip.includes(Buffer.from('Logo/Logo.png')) && zip.includes(png));
    assert.equal(Date.parse(client.projectAccessUntil) - Date.parse(client.deliveredAt), 30 * 86400000);
    editRecord(order, record => { record.projectAccessUntil = '2000-01-01T00:00:00Z'; });
    const expired = await (await request(clientPath(order), { status: 410 })).json();
    assert.equal(expired.folio, order.folio);
    for (const suffix of ['/preview', '/zip', '/guide.pdf', '/delivery-file']) {
      await request(clientPath(order, suffix), { status: 410 });
    }
    const adminView = await (await request(adminPath(order), { admin: true })).json();
    assert.equal(adminView.finalDeliveryFiles.length, 3);
    await request('/api/project/login', { body: { folio: order.folio, code: adminView.projectCode }, status: 410 });
  });

  await t.test('Completa aísla borradores, conserva entrega anticipada y genera ZIP de versión 2', async () => {
    const create = async (client, privacyChoice) => (await request('/api/demo/payments', {
      body: { ...fixture('Completa', client), termsAcceptedAt: new Date().toISOString(),
        privacyDisclosureVersion: 'entrega-privacidad-2026-12', quoteDetails: [['Aviso de privacidad', privacyChoice]] },
      status: 201,
    })).json();
    const a = await create('Proyecto A', 'No lo compartiré');
    const b = await create('Proyecto B', 'Pendiente para los 7 días hábiles de soporte');
    assert.equal(a.privacyDeliveryDisclosure.choice, 'No lo compartiré');
    assert.equal(b.privacyDeliveryDisclosure.version, 'entrega-privacidad-2026-12');
    await publish(a, first);
    await request(clientPath(b, '/preview'), { status: 404 });
    await clientAction(a, 'delivery-route', { route: 'self' });
    const pending = await clientAction(a, 'adjustments', { version: 1, notes: 'Usar el título revisado.' });
    assert.equal(pending.adjustmentsPending, true);
    assert.equal(pending.canRequestChanges, false);
    await clientAction(a, 'approve', { version: 1 }, 409);
    const draft = await adminAction(a, 'draft', { html: second });
    assert.equal((await (await request(clientPath(a))).json()).adjustmentsPending, true);
    assert.equal(await (await request(clientPath(a, '/preview'))).text(), first);
    await adminAction(a, 'publish', { version: draft.draft, referencesChecked: true });
    assert.equal((await (await request(clientPath(a))).json()).adjustmentsPending, false);
    assert.equal(await (await request(clientPath(a, '/preview'))).text(), second);
    const approved = await clientAction(a, 'approve', { version: 2 });
    assert.equal(approved.route, 'self');
    await adminAction(a, 'confirm-delivery', { version: 2 }, 409);
    await request(clientPath(a, '/zip'), { status: 404 });
    const qualityA = { version: 2, route: 'self', contentChecked: true, handoffChecked: true };
    await adminAction(a, 'confirm-quality', qualityA);
    const deliveryA = await adminAction(a, 'confirm-delivery', { version: 2 });
    assert.match(deliveryA.testEmails.find(mail => mail.key === 'delivery').message, /publica y enlaza tu aviso/);
    const guide = await (await request(clientPath(a, '/guide'))).text();
    assert.match(guide, /Versión aprobada 2/);
    const zip = Buffer.from(await (await request(clientPath(a, '/zip'))).arrayBuffer());
    assert.equal(zip.readUInt32LE(0), 0x04034b50);
    assert.ok(zip.includes(Buffer.from(second)));
    assert.ok(zip.includes(Buffer.from(guide)));
    await clientAction(a, 'support-files', { files: materials, notes: 'Archivo de soporte QA' });
    const workflow = await (await request(adminPath(a), { admin: true })).json();
    const [{ id }] = workflow.supportSubmissions;
    await adminAction(a, 'support-access', { id });
    await adminAction(a, 'close-support', { id, incorporated: true, accessRemoved: false }, 409);
    expire(a, 'support');
    await clientAction(a, 'support-files', { files: materials, notes: '' }, 409);
    const closed = await adminAction(a, 'close-support', { id, incorporated: true, accessRemoved: true });
    assert.ok(closed.supportSubmissions[0].closedAt);
    assert.ok(closed.supportSubmissions[0].accessRemovedAt);
    assert.deepEqual((await (await request(clientPath(b))).json()).supportSubmissions, []);
    const independent = '<h1>Catálogo de Proyecto B</h1>';
    await publish(b, independent);
    const viewB = await (await request(clientPath(b))).json();
    assert.equal(viewB.client, 'Proyecto B');
    assert.equal(await (await request(clientPath(b, '/preview'))).text(), independent);
    assert.equal(await (await request(clientPath(a, '/preview'))).text(), second);
    await clientAction(b, 'approve', { version: 1, route: 'self' });
    const qualityB = { version: 1, route: 'self', contentChecked: true, handoffChecked: true };
    await adminAction(b, 'confirm-quality', qualityB);
    await adminAction(b, 'confirm-delivery', { version: 1 });
    const guideB = await (await request(clientPath(b, '/guide'))).text();
    assert.ok(guideB.includes(b.folio));
    assert.ok(guideB.includes('Versión aprobada 1'));
    assert.ok(!guideB.includes(a.folio));
    const zipB = Buffer.from(await (await request(clientPath(b, '/zip'))).arrayBuffer());
    assert.ok(zipB.includes(Buffer.from(independent)));
    assert.ok(!zipB.includes(Buffer.from(second)));
  });

  await t.test('Shopify avisa en la primera propuesta qué queda fuera de alcance', async () => {
    const order = await (await request('/api/demo/payments', {
      body: { ...fixture('Shopify Inicial', 'Shopify Integración QA'), shopifyScope: {
        integration: 'integracion', integrationName: 'Inventario QA', integrationDetails: 'Sincronizar el catálogo',
      } }, status: 201,
    })).json();
    const draft = await adminAction(order, 'draft', { html: first });
    assert.equal(draft.shopifyIntegrationRequest.name, 'Inventario QA');
    assert.equal((await request(clientPath(order)).then(res => res.json())).shopifyIntegrationRequest, undefined);
    await adminAction(order, 'publish', { version: draft.draft }, 400);
    const note = 'La tienda incluye su catálogo inicial. La sincronización de inventario requiere una cotización adicional.';
    const published = await adminAction(order, 'publish', { version: draft.draft, shopifyScopeNote: note });
    assert.equal(published.testEmails.find(mail => mail.template === 'propuesta').shopifyScopeNote, note);
    assert.equal((await request(clientPath(order)).then(res => res.json())).shopifyScopeNote, note);
    const mail = published.testEmails.find(item => item.template === 'propuesta');
    const config = { apiKey: 'qa', from: 'qa@example.com' };
    await sendTestEmail(config, order.folio, { ...mail, delivery: { id: 'qa', to: 'qa@example.com' } }, async (_, req) => {
      const outgoing = JSON.parse(req.body);
      assert.ok(outgoing.text.includes(note));
      assert.ok(outgoing.subject.includes('Shopify'));
      return Response.json({ id: 'qa' });
    });
  });

  await t.test('Shopify pausa por vencimiento, registra reenvío y entrega tras aceptación', async () => {
    const order = await (await request('/api/demo/payments', {
      body: fixture('Shopify Inicial', 'Shopify QA'), status: 201,
    })).json();
    await publish(order, first);
    await clientAction(order, 'approve', { version: 1 });
    assert.equal((await adminAction(order, 'shopify-invite')).shopify.status, 'pending');
    expire(order, 'shopify');
    const paused = await (await request(clientPath(order))).json();
    assert.equal(paused.shopify.status, 'expired');
    await waitForSaved(order, r => Object.keys(r.deadlineNotices || {}).some(k => k.startsWith('shopify:')));
    assert.equal(paused.supportOpen, false);
    assert.ok((await clientAction(order, 'shopify-resume')).shopify.requestedAt);
    assert.equal((await adminAction(order, 'shopify-invite')).shopify.status, 'pending');
    await adminAction(order, 'shopify-accept', { verified: true });
    await adminAction(order, 'confirm-quality', { version: 1, route: 'shopify', contentChecked: true, handoffChecked: true, referencesChecked: true });
    const delivered = await adminAction(order, 'shopify-deliver', { verified: true });
    assert.equal(delivered.stage, 'delivered');
    assert.equal(delivered.supportOpen, true);
    await checkGuidePdf(order);
  });

  await t.test('Publicación asistida exige dominio, revisión y HTTPS del mismo dominio', async () => {
    const order = await (await request('/api/demo/payments', {
      body: fixture('Esencial', 'Publicación asistida QA'), status: 201,
    })).json();
    await publish(order, first);
    assert.equal((await clientAction(order, 'delivery-route', { route: 'assisted' })).route, 'assisted');
    await clientAction(order, 'approve', { version: 1 });
    await clientAction(order, 'publication-domain', { domain: 'https://ejemplo.example' }, 400);
    await clientAction(order, 'publication-domain', { domain: 'ejemplo.example' });
    await adminAction(order, 'confirm-publication', { version: 1, url: 'https://ejemplo.example', verified: true }, 409);
    await adminAction(order, 'confirm-quality', { version: 1, route: 'assisted', contentChecked: true, handoffChecked: true, referencesChecked: true });
    await adminAction(order, 'confirm-publication', { version: 1, url: 'https://otro.example', verified: true }, 400);
    const delivered = await adminAction(order, 'confirm-publication', { version: 1, url: 'https://ejemplo.example', verified: true });
    assert.equal(delivered.stage, 'delivered');
    assert.equal((await (await request(clientPath(order))).json()).publicationUrl, 'https://ejemplo.example/');
    await checkGuidePdf(order);
  });

  await t.test('El servidor persiste recordatorios y vencimientos sin peticiones del navegador', async () => {
    const order = await (await request('/api/demo/payments', {
      body: { ...fixture('Completa', 'Vencimientos QA'), quoteDetails: [
        ['Objetivo', 'Recibir solicitudes de cotización'], ['Correo del formulario', 'Lo indicaré después'],
      ] }, status: 201,
    })).json();
    await publish(order, first);
    editRecord(order, record => { record.published.sentAt = businessDaysAgo(3); });
    const reminded = await waitForSaved(order, r => Object.keys(r.deadlineNotices || {}).some(k => k.startsWith('review:')));
    assert.equal(reminded.stage, 'review');
    const reviewNotices = Object.keys(reminded.deadlineNotices).filter(k => k.startsWith('review:'));
    await clientAction(order, 'adjustments', { version: 1, notes: 'Ajuste simulado que detiene la aprobación.' });
    editRecord(order, record => { record.published.sentAt = businessDaysAgo(6); });
    await new Promise(resolve => setTimeout(resolve, 120));
    const paused = await waitForSaved(order, r => r.adjustments?.length === 1);
    assert.equal(paused.stage, 'review');
    assert.deepEqual(Object.keys(paused.deadlineNotices).filter(k => k.startsWith('review:')), reviewNotices);
    await publish(order, second);
    const restarted = await (await request(clientPath(order))).json();
    assert.ok(Date.parse(restarted.reviewDueAt) > Date.now());
    editRecord(order, record => { record.published.sentAt = businessDaysAgo(5); });
    const approved = await waitForSaved(order, r => r.stage === 'approved');
    assert.equal(approved.approvalMethod, 'expired');
    assert.equal(approved.published.number, 2);
    assert.equal(approved.route, '');
    assert.equal((await (await request(clientPath(order))).json()).publicationForm.email, '');
    await clientAction(order, 'delivery-route', { route: 'assisted' });
    await request(clientPath(order, '/zip'), { status: 404 });
    editRecord(order, record => { record.approvedAt = businessDaysAgo(5); });
    await waitForSaved(order, r => Object.keys(r.deadlineNotices || {}).some(k => k.startsWith('delivery:')));
    editRecord(order, record => { record.approvedAt = businessDaysAgo(7); });
    const blocked = await waitForSaved(order, r => Object.keys(r.deadlineNotices || {}).some(k => k.startsWith('delivery-blocked:')));
    assert.equal(blocked.stage, 'approved');
    await adminAction(order, 'confirm-quality', { version: 2, route: 'assisted', contentChecked: true, handoffChecked: true, referencesChecked: true, fallbackReady: true });
    const delivered = await waitForSaved(order, r => r.stage === 'delivered', 750);
    assert.equal(delivered.route, 'self');
    assert.ok(delivered.deliveryFallbackAt);
    const storedGuide = Buffer.from(delivered.deliveryGuidePdf, 'base64');
    assert.equal(storedGuide.subarray(0, 5).toString(), '%PDF-');
    assert.deepEqual(Buffer.from(await (await request(clientPath(order, '/guide.pdf'))).arrayBuffer()), storedGuide);
    assert.ok(Date.parse(delivered.supportUntil) > Date.parse(delivered.deliveredAt));
    assert.match(await (await request(clientPath(order, '/guide'))).text(), /Versión aprobada 2/);
    await clientAction(order, 'support-files', { files: materials, notes: 'Recibido antes del cierre de soporte.' });
    expire(order, 'support');
    const closed = await waitForSaved(order, r => Object.keys(r.deadlineNotices || {}).some(k => k.startsWith('support:')));
    assert.equal(closed.supportSubmissions.length, 1);
    await clientAction(order, 'support-files', { files: materials, notes: '' }, 409);
    const customerAfterSupport = await (await request(clientPath(order))).json();
    assert.equal(customerAfterSupport.supportOpen, false);
    assert.ok(Date.parse(customerAfterSupport.projectAccessUntil) > Date.now());
    assert.equal(customerAfterSupport.supportSubmissions.length, 1);
    const adminAfterSupport = await (await request(adminPath(order), { admin: true })).json();
    assert.equal(adminAfterSupport.supportSubmissions[0].closedAt, undefined);
    const zipAfterSupport = await request(clientPath(order, '/zip'));
    assert.match(zipAfterSupport.headers.get('content-type'), /^application\/zip/);
  });

  await t.test('Un reporte técnico suspende la revisión y la corrección reinicia el plazo', async () => {
    const order = await (await request('/api/demo/payments', {
      body: { ...fixture('Esencial', 'Reporte QA'), quoteDetails: [
        ['Objetivo', 'Agendar citas'],
        ['Correo del formulario', 'Lo indicaré después'],
      ] }, status: 201,
    })).json();
    await publish(order, first);
    await clientAction(order, 'report-issue', { version: 1, notes: 'Todavía hay una ronda disponible.' }, 409);
    const adjustments = await clientAction(order, 'adjustments', { version: 1, notes: 'Usar el título revisado.' });
    assert.equal(adjustments.adjustmentsPending, true);
    assert.equal(adjustments.reviewIssuePending, false);
    const adminAdjustments = await (await request(adminPath(order), { admin: true })).json();
    assert.equal(adminAdjustments.adjustment.notes, 'Usar el título revisado.');
    await publish(order, second);
    const reported = await clientAction(order, 'report-issue', { version: 2, notes: 'El enlace de contacto no abre.' });
    assert.equal(reported.reviewIssuePending, true);
    assert.equal(reported.adjustmentsPending, false);
    const adminReport = await (await request(adminPath(order), { admin: true })).json();
    assert.equal(adminReport.reviewIssue.notes, 'El enlace de contacto no abre.');
    assert.equal(reported.reviewRoundsUsed, 1);
    assert.equal(reported.reviewDueAt, undefined);
    await clientAction(order, 'approve', { version: 2 }, 409);
    editRecord(order, record => { record.published.sentAt = businessDaysAgo(6); });
    await new Promise(resolve => setTimeout(resolve, 120));
    assert.equal((await waitForSaved(order, r => Boolean(r.reviewIssue))).stage, 'review');
    await publish(order, '<h1>Versión corregida QA</h1>');
    const corrected = await (await request(clientPath(order))).json();
    assert.equal(corrected.published, 3);
    assert.equal(corrected.reviewIssuePending, false);
    assert.equal(corrected.canRequestChanges, false);
    assert.ok(Date.parse(corrected.reviewDueAt) > Date.now());
    const accepted = await clientAction(order, 'approve', { version: 3, route: 'assisted' });
    assert.equal(accepted.stage, 'approved');
    assert.equal(accepted.publicationForm.email, '');
    await clientAction(order, 'publication-domain', { domain: 'publicacion.example.test' });
    await adminAction(order, 'confirm-quality', { version: 3, route: 'assisted', contentChecked: true, handoffChecked: true, referencesChecked: true });
    const url = 'https://publicacion.example.test/';
    const publication = { version: 3, url, verified: true };
    await adminAction(order, 'confirm-publication', publication, 409);
    const formCheck = { version: 3, url, type: 'Cita', email: 'citas@example.test', received: true };
    await adminAction(order, 'request-publication-form-test', formCheck, 400);
    await clientAction(order, 'set-publication-form-email', { email: 'citas@example.test' });
    await adminAction(order, 'request-publication-form-test', { ...formCheck, email: 'otro@example.test' }, 400);
    const firstTest = await adminAction(order, 'request-publication-form-test', formCheck);
    assert.equal(firstTest.publicationForm.email, 'citas@example.test');
    const clientTest = (await (await request(clientPath(order))).json()).publicationFormPendingTest;
    assert.equal(clientTest.id, firstTest.publicationFormTest.id);
    await clientAction(order, 'respond-publication-form-test', { testId: clientTest.id, received: false });
    await adminAction(order, 'confirm-publication', publication, 409);
    const retry = await adminAction(order, 'request-publication-form-test', formCheck);
    await clientAction(order, 'respond-publication-form-test', { testId: clientTest.id, received: true }, 409);
    await clientAction(order, 'respond-publication-form-test', { testId: retry.publicationFormTest.id, received: true });
    const checked = await (await request(adminPath(order), { admin: true })).json();
    assert.equal(checked.publicationFormCheck.email, 'citas@example.test');
    assert.equal(checked.publicationFormCheck.confirmedBy, 'client');
    assert.ok(checked.publicationFormCheck.receivedAt);
    await adminAction(order, 'confirm-publication', { ...publication, url: url + 'otra-pagina' }, 409);
    assert.equal((await adminAction(order, 'confirm-publication', publication)).stage, 'delivered');
  });

  await t.test('Editar un pedido anterior conserva su desglose y total cobrados', async () => {
    const cases = [
      ['Esencial', { baseCents: 249900, taxCents: 39984, totalCents: 289884 }],
      ['Completa', { baseCents: 299900, taxCents: 47984, totalCents: 347884 }],
      ['Shopify Inicial', { baseCents: 479900, taxCents: 76784, totalCents: 556684 }],
      ['Esencial', undefined],
    ];
    for (const [plan, historicalPricing] of cases) {
      const body = fixture(plan, 'Pedido anterior');
      const order = await (await request('/api/demo/payments', { body, status: 201 })).json();
      editRecord(order, record => {
        record.paidAt = '2025-09-02T18:00:00Z';
        record.pricing = historicalPricing;
        record.totalCents = historicalPricing?.totalCents ?? 123456;
      });
      const editPath = '/api/admin/orders/details?folio=' + order.folio;
      await request(editPath, { body: { client: 'Edición sin autorización' }, status: 401 });
      await request(editPath, { admin: true, body: { client: 'Pedido actualizado', totalCents: 100 }, status: 400 });
      const edited = await (await request(editPath, {
        admin: true, body: { client: 'Pedido anterior actualizado', internalNote: 'Solo para administración.' },
      })).json();
      const persisted = await (await request('/api/admin/orders', { admin: true })).json();
      const current = persisted.find(item => item.folio === order.folio);
      assert.equal(current.client, 'Pedido anterior actualizado');
      assert.deepEqual(edited.pricing, historicalPricing);
      assert.deepEqual(current.pricing, historicalPricing);
      assert.equal(current.total, '$' + ((historicalPricing?.totalCents ?? 123456) / 100).toLocaleString('en-US', {
        minimumFractionDigits: 2, maximumFractionDigits: 2,
      }));
      assert.equal(current.paidAt, '2025-09-02T18:00:00Z');
      assert.equal(current.internalNote, 'Solo para administración.');
      const customer = await (await request(clientPath(order))).json();
      assert.equal(customer.internalNote, undefined);
      await request('/api/project/billing?access=invalid', { status: 404 });
      const invoice = await (await request('/api/project/billing?access=' + order.customerAccessKey)).json();
      assert.deepEqual(invoice, { folio: order.folio, client: current.client, plan, total: current.total });
      const repeated = await (await request('/api/demo/payments', { body })).json();
      assert.equal(repeated.internalNote, undefined);
    }
    const external = await (await request('/api/admin/manual-orders', {
      admin: true, status: 201, body: { ...fixture('Completa', 'Pago externo anterior'),
        paidAt: '2025-08-15T13:15:00.000Z', totalCents: 376800, paymentReference: 'QA-3768' },
    })).json();
    const updated = await (await request('/api/admin/orders/details?folio=' + external.folio, {
      admin: true, body: { client: 'Pago externo actualizado', internalNote: 'Sin desglose histórico' },
    })).json();
    assert.equal(updated.total, '$3,768.00');
    assert.equal(updated.pricing, undefined);
    assert.equal(updated.paymentReference, 'QA-3768');
    assert.equal(updated.paidAt, external.paidAt);
    await request('/api/project/billing?access=' + external.customerAccessKey, { status: 404 });
  });

  await t.test('La bandeja de prueba genera avisos por acción sin duplicar el pago ni avisar al guardar borradores', async () => {
    const body = { paymentKey: randomUUID() };
    await request('/api/admin/demo-orders', { body, status: 401 });
    const order = await (await request('/api/admin/demo-orders', { admin: true, body, status: 201 })).json();
    const retry = await (await request('/api/admin/demo-orders', { admin: true, body })).json();
    assert.equal(retry.folio, order.folio);
    const orderView = async () => (await request(adminPath(order), { admin: true })).json();
    const outbox = async () => (await orderView()).testEmails;
    const receipt = await orderView();
    assert.equal(receipt.quoteDetails.find(([name]) => name === 'Secciones')[1], '3');
    assert.equal(receipt.sectionCopy.length, 3);
    assert.deepEqual(receipt.files.map(file => file.name), ['logo-brujula-qa.svg', 'notas-del-cliente-qa.txt']);
    const fileLink = '/api/admin/workflow/file?folio=' + order.folio + '&index=1';
    await request(fileLink, { status: 401 });
    assert.match(await (await request(fileLink, { admin: true })).text(), /Estudio Brújula/);
    const initial = await outbox();
    assert.deepEqual(initial.map(email => email.template), ['pago']);
    assert.equal(initial[0].recipient, 'brujula@example.com');
    const privateView = await (await request(clientPath(order))).json();
    assert.equal(privateView.testEmails, undefined);
    assert.equal(privateView.quoteDetails, undefined);
    const draft = await adminAction(order, 'draft', { html: first });
    assert.equal((await outbox()).length, 1);
    await adminAction(order, 'publish', { version: draft.draft, referencesChecked: true });
    await clientAction(order, 'adjustments', { version: draft.draft, notes: 'Ajuste de prueba.' });
    const revised = await publish(order, second);
    await clientAction(order, 'approve', { version: revised.published, route: 'self' });
    await adminAction(order, 'confirm-quality', { version: revised.published, route: 'self', contentChecked: true, handoffChecked: true, referencesChecked: true });
    await adminAction(order, 'confirm-delivery', { version: revised.published });
    await clientAction(order, 'support-files', { files: materials, notes: 'Soporte QA' });
    const support = (await (await request(adminPath(order), { admin: true })).json()).supportSubmissions[0];
    await adminAction(order, 'close-support', { id: support.id, incorporated: true });
    const entries = await outbox();
    assert.deepEqual(entries.map(email => email.template), ['pago', 'propuesta', 'ajustes', 'final', 'aprobacion', 'entrega', 'material-incorporado']);
    assert.deepEqual(entries.at(-1).params, { envio: 1 });
    assert.equal(new Set(entries.map(email => email.key)).size, entries.length);
  });
  await t.test('El modo operativo aísla simulaciones y conserva el ZIP y PDF del pedido operativo', async () => {
    const simulated = await (await request('/api/demo/payments', { status: 201,
      body: fixture('Completa', 'Pedido simulado QA') })).json();
    const operational = await (await request('/api/admin/manual-orders', { admin: true, status: 201,
      body: { ...fixture('Completa', 'Pedido operativo QA'), paidAt: new Date().toISOString(), totalCents: 463884 } })).json();
    const { published: version } = await publish(operational, '<h1>Pedido operativo QA</h1>');
    await clientAction(operational, 'approve', { version, route: 'self' });
    await adminAction(operational, 'confirm-quality', { version, route: 'self', contentChecked: true, handoffChecked: true });
    await adminAction(operational, 'confirm-delivery', { version });
    const download = async (order, extension) => Buffer.from(await (await request(clientPath(order, extension))).arrayBuffer());
    const [originalZip, originalGuide] = await Promise.all([download(operational, '/zip'), download(operational, '/guide.pdf')]);
    assert.equal(originalZip.subarray(0, 2).toString(), 'PK');
    assert.equal(originalGuide.subarray(0, 5).toString(), '%PDF-');
    const copiedData = await mkdtemp(join(tmpdir(), 'tulanding-operativo-'));
    let child, childExited;
    try {
      const source = new DatabaseSync(join(data, 'orders.sqlite'), { readOnly: true });
      try { await backup(source, join(copiedData, 'orders.sqlite')); } finally { source.close(); }
      child = spawn(process.execPath, [join(__dirname, 'servidor-local.cjs')], {
        env: { ...process.env, TULANDING_DATA: copiedData, TULANDING_PORT: '0', TULANDING_ADMIN_PASSWORD: password,
          TULANDING_MODE: 'operativo', TULANDING_OFFLINE_PREVIEW: 'true', TULANDING_PREVIEW_ORIGIN: '',
          TULANDING_RESEND_API_KEY: '' },
        stdio: ['ignore', 'pipe', 'inherit'],
      });
      childExited = once(child, 'exit');
      const copiedOrigin = await Promise.race([childExited.then(() => { throw new Error('No inició el modo operativo'); }),
        new Promise(resolve => {
          let output = '';
          child.stdout.setEncoding('utf8').on('data', chunk => {
            output += chunk;
            const url = output.match(/http:\/\/127\.0\.0\.1:\d+(?=\s)/);
            if (url) resolve(url[0]);
          });
        })]);
      const get = (path, headers) => fetch(copiedOrigin + path, { headers });
      const post = (path, payload, headers) => fetch(copiedOrigin + path, {
        method: 'POST', headers: { 'Content-Type': 'application/json', ...headers }, body: JSON.stringify(payload),
      });
      const credentials = { Authorization: authorization };
      for (const path of ['/index.html?demo=resumen', '/cotizar-shopify.html?demo=resumen', '/admin.html?demo=atencion']) {
        const page = await get(path, credentials);
        assert.equal(page.status, 200);
        const html = await page.text();
        assert.match(html, /name="tulanding-mode" content="operativo"/);
        assert.doesNotMatch(html, /name="tulanding-stripe-test"/);
      }
      for (const [path, body] of [
        ['/api/demo/payments', fixture('Completa', 'No debe crearse')],
        ['/api/admin/demo-orders', { paymentKey: randomUUID(), scenario: 'payment' }],
        ['/api/stripe-test/checkout', fixture('Esencial', 'No debe cobrarse')],
      ]) assert.equal((await post(path, body, credentials)).status, 404, path);
      assert.equal((await get('/pago-stripe.html')).status, 404);
      assert.equal((await get(adminPath(operational) + '&vistaEntrega=vencimiento', credentials)).status, 404);
      const list = await (await get('/api/admin/orders', credentials)).json();
      assert.ok(list.some(order => order.folio === operational.folio));
      assert.ok(!list.some(order => order.folio === simulated.folio));
      assert.equal((await get(adminPath(simulated), credentials)).status, 404);
      assert.equal((await get(adminPath(operational), credentials).then(response => response.json())).stage, 'delivered');
      const removedLogin = await post('/api/project/session', { access: simulated.customerAccessKey });
      assert.equal(removedLogin.status, 404);
      const login = await post('/api/project/session', { access: operational.customerAccessKey });
      assert.equal(login.status, 200);
      const cookie = login.headers.get('set-cookie').split(';')[0];
      const copy = async extension => {
        const response = await get('/api/project/workflow' + extension + '?folio=' + operational.folio, { Cookie: cookie });
        assert.equal(response.status, 200);
        return Buffer.from(await response.arrayBuffer());
      };
      assert.deepEqual(await copy('/zip'), originalZip);
      assert.deepEqual(await copy('/guide.pdf'), originalGuide);
      const database = new DatabaseSync(join(copiedData, 'orders.sqlite'), { readOnly: true });
      try {
        assert.equal(database.prepare('SELECT count(*) AS total FROM orders WHERE id IN (?, ?)').get(
          Number(simulated.folio.slice(4)), Number(operational.folio.slice(4))).total, 2);
      } finally { database.close(); }
      t.diagnostic('Prueba: ' + simulated.folio + ' · Operativo: ' + operational.folio);
    } finally {
      if (child) { child.kill(); await childExited; }
      await rm(copiedData, { recursive: true, force: true });
    }
  });
});

test('Reiniciar y reintentar dos veces un aviso de entrega fallido conserva un aviso y su ZIP', async t => {
  const data = await mkdtemp(join(tmpdir(), 'tulanding-aviso-'));
  const preload = join(data, 'correo-simulado.cjs');
  const requests = join(data, 'intentos.jsonl');
  await writeFile(preload, `
const { appendFileSync } = require('node:fs');
global.fetch = async (url, request) => {
  if (url !== 'https://api.resend.com/emails') throw new Error('Red desactivada en este ensayo');
  const email = JSON.parse(request.body);
  if (!email.subject.includes('Entrega final')) return Response.json({id: 'qa-otro-aviso'});
  appendFileSync(${JSON.stringify(requests)}, JSON.stringify(request.headers['Idempotency-Key']) + '\\n');
  return process.env.QA_MAIL_FAIL === '1'
    ? Response.json({message: 'Fallo simulado'}, {status: 400})
    : Response.json({id: 'qa-aviso-entrega'});
};`);
  const password = randomUUID();
  const authorization = 'Basic ' + Buffer.from('admin:' + password).toString('base64');
  let server, exited, origin;
  async function stop() {
    if (!server) return;
    server.kill();
    await exited;
    server = null;
  }
  t.after(async () => {
    await stop();
    await rm(data, { recursive: true, force: true });
  });
  async function start(fail) {
    server = spawn(process.execPath, ['--require', preload, join(__dirname, 'servidor-local.cjs')], {
      env: { ...process.env, QA_MAIL_FAIL: fail ? '1' : '', TULANDING_DATA: data, TULANDING_PORT: '0',
        TULANDING_ADMIN_PASSWORD: password, TULANDING_PREVIEW_ORIGIN: '', TULANDING_RESEND_API_KEY: 'qa-sin-red',
        TULANDING_TEST_MAIL_FROM: 'Tu Landing <aviso@example.test>', TULANDING_TEST_MAIL_TO: 'qa@example.test' },
      stdio: ['ignore', 'pipe', 'inherit'],
    });
    exited = once(server, 'exit');
    let startup = '';
    origin = await Promise.race([exited.then(() => { throw new Error('El servidor de prueba se detuvo'); }),
      new Promise(resolve => server.stdout.setEncoding('utf8').on('data', chunk => {
        startup += chunk;
        const url = startup.match(/http:\/\/127\.0\.0\.1:\d+(?=\s)/);
        if (url) resolve(url[0]);
      }))]);
  }
  async function request(path, { body, admin = false, cookie, status = 200 } = {}) {
    const headers = body ? { 'Content-Type': 'application/json' } : {};
    if (admin) headers.Authorization = authorization;
    if (cookie) headers.Cookie = cookie;
    const response = await fetch(origin + path, { headers, method: body ? 'POST' : 'GET', body: JSON.stringify(body) });
    assert.equal(response.status, status, path);
    return response;
  }
  await start(true);
  const order = await (await request('/api/demo/payments', { status: 201, body: {
    paymentKey: randomUUID(), plan: 'Esencial', client: 'Estudio Aviso QA', email: 'cliente@example.test', files: [],
  } })).json();
  const suffix = '?folio=' + order.folio;
  const adminPath = '/api/admin/workflow' + suffix;
  const clientPath = '/api/project/workflow';
  const action = async (type, fields) => (await request(adminPath, { admin: true, body: { action: type, ...fields } })).json();
  const adminView = async () => (await request(adminPath, { admin: true })).json();
  const draft = await action('draft', { html: '<!doctype html><title>Estudio Aviso QA</title><h1>Estudio Aviso QA</h1>' });
  const version = draft.draft;
  await action('publish', { version, referencesChecked: true });
  const login = await request('/api/project/session', { body: { access: order.customerAccessKey } });
  const cookie = login.headers.get('set-cookie').split(';')[0];
  await request(clientPath + suffix, { cookie, body: { action: 'approve', version, route: 'self' } });
  await action('confirm-quality', { version, route: 'self', contentChecked: true, handoffChecked: true });
  await action('confirm-delivery', { version });
  async function findNotice(status) {
    for (let attempt = 0; attempt < 80; attempt += 1) {
      const view = await adminView();
      const notices = view.testEmails.filter(notice => notice.key === 'delivery');
      assert.equal(notices.length, 1);
      assert.equal(view.stage, 'delivered');
      if (notices[0].delivery.status === status) return view;
      await new Promise(resolve => setTimeout(resolve, 150));
    }
    assert.fail('El aviso no alcanzó el estado ' + status);
  }
  const failedView = await findNotice('failed');
  const failed = failedView.testEmails.find(notice => notice.key === 'delivery').delivery;
  assert.equal(failed.attempts, 1);
  assert.ok(failed.lastFailedAt);
  assert.equal(failed.providerId, undefined);
  const js = await readFile(join(__dirname, 'flujo-local.js'), 'utf8');
  const renderer = js.slice(js.indexOf('function renderTestEmails'), js.indexOf('function renderNextAction'));
  const elements = new Map();
  const element = () => ({ dataset: {}, children: [], append(...items) { this.children.push(...items); },
    replaceChildren(...items) { this.children = items; } });
  const byId = id => {
    if (!elements.has(id)) elements.set(id, element());
    return elements.get(id);
  };
  runInNewContext(renderer + '\nrenderTestEmails(data);', {
    data: failedView, byId, URLSearchParams, document: { createElement: element },
  });
  const displayed = byId('test-email-list').children.find(item => item.children[0].textContent === 'Entrega final de tu landing');
  assert.match(displayed.children[1].textContent, /No se pudo enviar.*Intentos: 1/);
  assert.equal(displayed.children[2].textContent, 'Reintentar aviso de entrega');
  const download = async () => Buffer.from(await (await request(clientPath + '/zip' + suffix, { cookie })).arrayBuffer());
  const before = await download();
  assert.equal(before.subarray(0, 2).toString(), 'PK');
  await stop();
  await start(false);
  const saved = (await findNotice('failed')).testEmails.find(notice => notice.key === 'delivery').delivery;
  assert.deepEqual(saved, failed);
  assert.equal((await action('retry-delivery-notice')).testEmails.find(mail => mail.key === 'delivery').delivery.status, 'pending');
  const accepted = (await findNotice('accepted')).testEmails.find(notice => notice.key === 'delivery').delivery;
  const repeated = (await action('retry-delivery-notice')).testEmails.find(mail => mail.key === 'delivery').delivery;
  assert.deepEqual(repeated, accepted);
  assert.equal(accepted.providerId, 'qa-aviso-entrega');
  assert.equal(accepted.attempts, 2);
  assert.equal(accepted.lastFailedAt, failed.lastFailedAt);
  assert.equal(accepted.id, failed.id);
  const keys = (await readFile(requests, 'utf8')).trim().split('\n').map(JSON.parse);
  assert.deepEqual(keys, ['tulanding-test/' + failed.id, 'tulanding-test/' + failed.id]);
  assert.deepEqual(await download(), before);
  const orders = await (await request('/api/admin/orders', { admin: true })).json();
  assert.deepEqual(orders.map(item => item.folio), [order.folio]);
});
