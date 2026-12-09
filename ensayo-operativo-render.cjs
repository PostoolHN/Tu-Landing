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
      if (process.env.TULANDING_QA_ARTIFACTS) {
        const destination = join(__dirname, '.qa-render');
        const { mkdir } = require('node:fs/promises');
        await mkdir(destination, { recursive: true });
        const prepared = new DatabaseSync(join(copiedData, 'orders.sqlite'), { readOnly: true });
        try { await backup(prepared, join(destination, 'orders.sqlite')); } finally { prepared.close(); }
      }
      t.diagnostic('Prueba: ' + simulated.folio + ' · Operativo: ' + operational.folio);
    } finally {
      if (child) { child.kill(); await childExited; }
      await rm(copiedData, { recursive: true, force: true });
    }
  });
});
