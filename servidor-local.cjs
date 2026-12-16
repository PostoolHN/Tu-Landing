const { createServer } = require('node:http');
const { randomBytes, createHash, createHmac, timingSafeEqual } = require('node:crypto');
const { readFile } = require('node:fs/promises');
const { mkdirSync, readFileSync } = require('node:fs');
const path = require('node:path');
const { DatabaseSync } = require('node:sqlite');
const { crc32 } = require('node:zlib');
const { flaggedDeliveryAssets, cleanProjectHtml, cleanDeliveryFile, cleanDeliveryFilename } = require('./revision-entrega.cjs');
const { buildDeliveryGuide, deliveryGuideFilename } = require('./entrega-zip.js');
const { buildProposalsPdf } = require('./propuestas-entrega.cjs');
const { buildDeliveryGuidePdf } = require('./guia-entrega-pdf.cjs');
const { testMailConfig, sendTestEmail, refundMessage } = require('./correo-prueba.cjs');
const { signedStripeEvent, createStripeTestSession, retrieveStripeTestSession } = require('./stripe-pruebas.cjs');
const { validateShopifyQuote } = require('./validar-shopify.cjs');
const { adminAccessConfig, adminAccessVerifier, protectedAdminRoute } = require('./admin-access.cjs');
const testMail = testMailConfig(process.env);
const accessConfig = adminAccessConfig(process.env);
const verifyAdminAccess = accessConfig && adminAccessVerifier(accessConfig);

const root = __dirname;
const brandLogos = new Map(['enfasis', 'invertido'].map(variant => [
  variant, readFileSync(path.join(root, 'tu-landing-branding', 'logos', 'tu-landing-' + variant + '.svg')).toString('base64'),
]));

function inlineBrandLogos(html) {
  return html.replace(/(\bsrc=["'])\/?tu-landing-branding\/logos\/tu-landing-(enfasis|invertido)\.svg(?=["'])/g,
    (_, prefix, variant) => prefix + 'data:image/svg+xml;base64,' + brandLogos.get(variant));
}
const previewOriginValue = process.env.TULANDING_PREVIEW_ORIGIN ||
  (process.env.RENDER === 'true' ? process.env.RENDER_EXTERNAL_URL : null);
const previewOrigin = previewOriginValue ? new URL(previewOriginValue) : null;
if (accessConfig && accessConfig.origin === previewOrigin?.origin) {
  throw new Error('Usa un subdominio de administración distinto del sitio del cliente.');
}
if (process.env.RENDER === 'true' && !previewOrigin) {
  throw new Error('Configura TULANDING_PREVIEW_ORIGIN para iniciar la vista privada en Render.');
}
if (previewOrigin && (previewOrigin.protocol !== 'https:' || previewOrigin.href !== previewOrigin.origin + '/' ||
    !process.env.TULANDING_DATA || (!accessConfig && !process.env.TULANDING_ADMIN_PASSWORD?.trim()) ||
    !process.env.TULANDING_PREVIEW_PASSWORD?.trim() ||
    process.env.TULANDING_PREVIEW_PASSWORD === process.env.TULANDING_ADMIN_PASSWORD)) {
  throw new Error('La vista alojada requiere un origen HTTPS, un directorio de datos y contraseñas distintas para pruebas y administración.');
}
const port = Number(process.env.TULANDING_PORT || (previewOrigin && process.env.PORT) || 8766);
const listenHost = previewOrigin ? '0.0.0.0' : '127.0.0.1';
const directory = process.env.TULANDING_DATA || path.join(root, '.local-preview-data');
mkdirSync(directory, { recursive: true });
const db = new DatabaseSync(path.join(directory, 'orders.sqlite'));
db.exec('PRAGMA busy_timeout = 1500');
db.exec(`CREATE TABLE IF NOT EXISTS orders (
  id INTEGER PRIMARY KEY, payment_key TEXT UNIQUE NOT NULL,
  fingerprint TEXT NOT NULL, access_key TEXT UNIQUE NOT NULL, payload TEXT NOT NULL
)`);
db.exec(`CREATE TABLE IF NOT EXISTS project_login_attempts (
  order_id INTEGER PRIMARY KEY, window_start INTEGER NOT NULL, failures INTEGER NOT NULL
)`);
db.exec(`CREATE TABLE IF NOT EXISTS project_sessions (
  token_hash TEXT PRIMARY KEY, order_id INTEGER NOT NULL, expires_at INTEGER NOT NULL
)`);
db.exec('CREATE INDEX IF NOT EXISTS project_sessions_order ON project_sessions(order_id, expires_at)');
db.exec(`CREATE TABLE IF NOT EXISTS stripe_test_checkouts (
  receipt TEXT PRIMARY KEY, payment_key TEXT UNIQUE NOT NULL, payload TEXT NOT NULL,
  base_cents INTEGER NOT NULL, tax_cents INTEGER NOT NULL, session_id TEXT, checkout_url TEXT, order_id INTEGER,
  created_at INTEGER
)`);
if (!db.prepare('PRAGMA table_info(stripe_test_checkouts)').all().some(column => column.name === 'created_at')) {
  db.exec('ALTER TABLE stripe_test_checkouts ADD COLUMN created_at INTEGER');
}
if (!db.prepare('PRAGMA table_info(stripe_test_checkouts)').all().some(column => column.name === 'pending_notice')) {
  db.exec('ALTER TABLE stripe_test_checkouts ADD COLUMN pending_notice TEXT');
}
db.prepare('UPDATE stripe_test_checkouts SET created_at = ? WHERE created_at IS NULL').run(Date.now());
db.exec('CREATE INDEX IF NOT EXISTS stripe_unpaid_created ON stripe_test_checkouts(created_at) WHERE order_id IS NULL');
const stripeTestKey = process.env.TULANDING_STRIPE_TEST_KEY?.trim();
const stripeTestSecret = process.env.TULANDING_STRIPE_TEST_WEBHOOK_SECRET?.trim();
const stripeTestPublicKey = process.env.TULANDING_STRIPE_TEST_PUBLISHABLE_KEY?.trim();
const stripeTestSpei = process.env.TULANDING_STRIPE_TEST_SPEI === '1';
const stripeTestEnabled = Boolean(previewOrigin && /^sk_test_/.test(stripeTestKey || '') && /^whsec_/.test(stripeTestSecret || ''));
const password = process.env.TULANDING_ADMIN_PASSWORD || randomBytes(18).toString('base64url');
const auth = Buffer.from('Basic ' + Buffer.from('admin:' + password).toString('base64'));
const previewAuth = previewOrigin
  ? Buffer.from('Basic ' + Buffer.from('pruebas:' + process.env.TULANDING_PREVIEW_PASSWORD).toString('base64')) : null;
const prices = { Esencial: 299900, Completa: 399900, 'Shopify Inicial': 499900 };
const mime = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8', '.svg': 'image/svg+xml', '.png': 'image/png',
  '.jpg': 'image/jpeg', '.xlsx': 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet', '.csv': 'text/csv' };
const MiB = 1024 * 1024;

function matchesAuthorization(request, expected) {
  const supplied = Buffer.from(request.headers.authorization || '');
  return supplied.length === expected.length && timingSafeEqual(supplied, expected);
}

function isAdmin(request) {
  return verifyAdminAccess ? verifyAdminAccess(request) : matchesAuthorization(request, auth);
}

function permitsRequestOrigin(request) {
  const expectedOrigin = accessConfig?.host === request.headers.host ? accessConfig.origin :
    previewOrigin?.origin || 'http://' + request.headers.host;
  return request.headers.origin ? request.headers.origin === expectedOrigin : !previewOrigin;
}

function json(response, status, content) {
  response.writeHead(status, { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store' });
  response.end(JSON.stringify(content));
}

async function readRequestBytes(request, maximumBytes = 30 * 1024 * 1024) {
  const chunks = [];
  let length = 0;
  for await (const chunk of request) {
    length += chunk.length;
    if (length > maximumBytes) throw Object.assign(new Error('La carga supera el límite local de prueba.'), { status: 413 });
    chunks.push(chunk);
  }
  return Buffer.concat(chunks);
}

async function body(request, maximumBytes) {
  const raw = await readRequestBytes(request, maximumBytes);
  try { return JSON.parse(raw.toString('utf8')); }
  catch { throw Object.assign(new Error('Solicitud inválida.'), { status: 400 }); }
}

function queueTestEmail(record, key, template, subject, { at = new Date().toISOString(), params = {} } = {}) {
  const outbox = record.testEmailOutbox ||= {};
  if (outbox[key]) return;
  const delivery = testMail && !record.demoWithoutMail ? {
    id: randomBytes(16).toString('hex'), to: testMail.to, status: 'pending', attempts: 0,
  } : undefined;
  outbox[key] = { key, template, subject, recipient: record.email, projectName: record.client, plan: record.plan, at, params, delivery };
  if (template === 'entrega' && record.route === 'self') outbox[key].includeZipLink = true;
}

let sendingTestEmails = false;
async function dispatchTestEmails() {
  if (!testMail || sendingTestEmails) return;
  sendingTestEmails = true;
  try {
    const pending = db.prepare(`
      SELECT * FROM (
        SELECT NULL AS receipt, orders.id AS order_id, orders.access_key AS project_access, mail.value AS entry,
          json_extract(orders.payload, '$.client') AS project_name, json_extract(orders.payload, '$.plan') AS plan
        FROM orders, json_each(orders.payload, '$.testEmailOutbox') AS mail
        UNION ALL
        SELECT receipt, NULL, NULL, pending_notice, json_extract(payload, '$.client'), json_extract(payload, '$.plan')
        FROM stripe_test_checkouts WHERE pending_notice IS NOT NULL
      )
      WHERE json_extract(entry, '$.delivery.status') = 'pending'
        AND COALESCE(json_extract(entry, '$.delivery.simulated'), 0) = 0
        AND json_extract(entry, '$.delivery.to') = ?
        AND (json_extract(entry, '$.delivery.nextAttemptAt') IS NULL
          OR json_extract(entry, '$.delivery.nextAttemptAt') <= ?)
      ORDER BY json_extract(entry, '$.at')
      LIMIT 10`).all(testMail.to, new Date().toISOString());
    const load = db.prepare('SELECT payload FROM orders WHERE id = ?');
    const save = db.prepare('UPDATE orders SET payload = ? WHERE id = ?');
    for (const row of pending) {
      const email = JSON.parse(row.entry);
      const folio = row.receipt ? null : 'TL-L' + String(row.order_id).padStart(4, '0');
      const delivery = { ...email.delivery, attempts: email.delivery.attempts + 1 };
      try {
        if (Date.now() - Date.parse(email.at) >= 20 * 60 * 60 * 1000) {
          throw Object.assign(new Error('Venció la ventana de envío seguro de este aviso.'), { retryable: false });
        }
        delivery.providerId = await sendTestEmail(testMail, folio, { ...email, projectName: row.project_name, plan: row.plan, projectAccess: row.project_access,
          projectCode: row.project_access ? shortProjectCode(row.project_access) : null });
        delivery.status = 'accepted';
        delivery.acceptedAt = new Date().toISOString();
        delete delivery.error;
        delete delivery.nextAttemptAt;
      } catch (error) {
        delivery.error = error.retryable === undefined ? 'No se pudo conectar con el proveedor.' : error.message;
        delivery.lastFailedAt = new Date().toISOString();
        if (delivery.attempts >= 3 || error.retryable === false) delivery.status = 'failed';
        else delivery.nextAttemptAt = new Date(Date.now() + 60000 * delivery.attempts).toISOString();
      }
      if (row.receipt) {
        db.prepare('UPDATE stripe_test_checkouts SET pending_notice = ? WHERE receipt = ? AND pending_notice = ?')
          .run(JSON.stringify({ ...email, delivery }), row.receipt, row.entry);
        continue;
      }
      const current = JSON.parse(load.get(row.order_id).payload);
      const entry = current.testEmailOutbox?.[email.key];
      if (entry?.delivery?.id === delivery.id && entry.delivery.status === 'pending') {
        entry.delivery = delivery;
        save.run(JSON.stringify(current), row.order_id);
      }
    }
  } finally {
    sendingTestEmails = false;
  }
}

function orderBaseCents(input) {
  if (input.plan !== 'Shopify Inicial' && input.landingScope?.identityProposal === true) return prices[input.plan] + 99500;
  return prices[input.plan] + (input.plan === 'Completa' && input.landingScope?.logoProposal === true ? 50000 : 0);
}

function validateOrder(input) {
  const { paymentKey, client, email, plan } = input;
  if (typeof paymentKey !== 'string' || !/^[a-zA-Z0-9-]{16,80}$/.test(paymentKey) ||
      typeof client !== 'string' || !client.trim() || client.length > 200 ||
      typeof email !== 'string' || email.length > 200 || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email) ||
      !Object.hasOwn(prices, plan)) throw Object.assign(new Error('Revisa nombre, correo y paquete.'), { status: 400 });
  const files = input.files || [];
  if (!Array.isArray(files) || (files.length && !validUpload(files, []))) {
    throw Object.assign(new Error('Revisa los archivos del pedido.'), { status: 400 });
  }
  if (input.landingScope && plan !== 'Shopify Inicial') {
    const { sections, separateSections = [], extraActionPage, logoProposal, identityProposal, domainIdeas } = input.landingScope;
    const identityScope = identityProposal !== undefined || domainIdeas !== undefined;
    const currentScope = extraActionPage !== undefined || logoProposal !== undefined || identityScope;
    if (!Array.isArray(sections) || sections[0] !== 'Portada' || sections.length > 8 ||
      !Array.isArray(separateSections) || separateSections.length > (currentScope ? 0 : 5) ||
      (currentScope && (typeof extraActionPage !== 'boolean' || (identityScope
        ? typeof identityProposal !== 'boolean' || typeof domainIdeas !== 'boolean' || logoProposal !== undefined ||
          plan !== (sections.length > 5 ? 'Completa' : 'Esencial')
        : typeof logoProposal !== 'boolean' || (plan === 'Esencial' && logoProposal)))) ||
      new Set(separateSections).size !== separateSections.length ||
      separateSections.some(section => !sections.slice(1).includes(section)) ||
      (plan === 'Esencial' && (sections.length > 5 || separateSections.length > 0))) {
      throw Object.assign(new Error('Revisa las secciones y páginas que corresponden a tu paquete.'), { status: 400 });
    }
  }
  if (plan !== 'Shopify Inicial' && input.landingScope?.identityProposal === false) {
    const logo = files.some(file => file.label === 'Logo' && /\.(?:svg|png|jpe?g|webp)$/i.test(file.name));
    const folder = Array.isArray(input.quoteDetails) && input.quoteDetails.find(row =>
      Array.isArray(row) && row[0] === 'Carpeta de Google Drive')?.[1];
    const validFolder = typeof folder === 'string' && /^https:\/\/drive\.google\.com\/drive\/(?:u\/\d+\/)?folders\/[\w-]+(?:\?[^#]*)?$/i.test(folder.trim());
    if (!logo && !validFolder) {
      throw Object.assign(new Error('Adjunta tu logo o comparte la carpeta de Drive que lo contiene.'), { status: 400 });
    }
  }
  return files;
}

function currentTerms() {
  const legal = readFileSync(path.join(root, 'legal.html'), 'utf8');
  const sections = [...legal.matchAll(/<section\b[^>]*\bid="(?:terminos|exclusiones)"[^>]*>([\s\S]*?)<\/section>/g)];
  if (sections.length !== 2) throw new Error('No se encontraron los términos vigentes.');
  const html = sections.map(section => section[1].trim()).join('\n');
  return { version: createHash('sha256').update(html).digest('hex'), html };
}

function acceptedScope(quote, terms, totalCents) {
  const details = new Map((Array.isArray(quote.quoteDetails) ? quote.quoteDetails : [])
    .filter(entry => Array.isArray(entry) && typeof entry[0] === 'string' && typeof entry[1] === 'string'));
  const shopify = quote.plan === 'Shopify Inicial';
  const proposals = details.get('Propuestas solicitadas') || '';
  const deliverables = shopify ? ['Propuesta visual con un tema gratuito adaptado a tu marca', 'Tienda nueva con catálogo, pagos y envíos', 'Transferencia de la tienda y guía de catálogo']
    : ['Landing diseñada y estructurada', 'ZIP de la página y guía de entrega'];
  if (/\blogo\b/i.test(proposals)) deliverables.push('Un concepto de logo en PNG transparente y SVG');
  if (/tipografía/i.test(proposals)) deliverables.push('Propuesta de tipografía aplicada al diseño');
  if (/paleta|colores/i.test(proposals)) deliverables.push('Una paleta con códigos HEX aplicada al diseño');
  if (/dominio/i.test(proposals)) deliverables.push('Hasta tres ideas de dominio sujetas a disponibilidad');
  if (deliverables.length > 2 && !shopify) deliverables.push('PDF con las propuestas de identidad solicitadas');
  return {
    plan: quote.plan, totalCents, acceptedAt: quote.termsAcceptedAt, terms,
    selections: ['Secciones', 'Secciones elegidas', 'Propuestas solicitadas', 'Objetivo', 'Ubicación de la acción',
      'Productos validados', 'Colecciones validadas', 'Propuestas de identidad incluidas',
      'Origen del envío', 'Zonas de entrega', 'Tarifa de envío', 'Tiempo estimado de entrega',
      'Domicilio de recogida', 'Horario e instrucciones de recogida', 'Correo público de atención', 'Aviso y políticas']
      .flatMap(label => details.get(label) ? [[label, details.get(label)]] : []),
    deliverables,
  };
}

function createOrder(input, manual, stripePayment, demoWithoutMail = false) {
  const files = validateOrder(input);
  const { paymentKey, client, email, plan } = input;
  const key = (manual ? 'manual:' : stripePayment ? 'stripe-test:' : 'demo:') + paymentKey;
  const fingerprint = createHash('sha256').update(JSON.stringify(input)).digest('hex');
  const previous = db.prepare('SELECT * FROM orders WHERE payment_key = ?').get(key);
  if (previous) {
    if (previous.fingerprint !== fingerprint) throw Object.assign(new Error('El identificador ya corresponde a otro pedido.'), { status: 409 });
    return { row: previous, created: false };
  }
  const baseCents = stripePayment?.baseCents ?? orderBaseCents(input);
  const taxCents = stripePayment?.taxCents ?? Math.round(baseCents * .16);
  const hasIdentityScope = typeof input.landingScope?.identityProposal === 'boolean';
  const requiresMaterialReview = hasIdentityScope ? !input.landingScope.identityProposal : plan === 'Esencial' && input.requiresMaterialReview === true;
  const registeredAt = new Date().toISOString();
  const paidAt = manual ? input.paidAt : stripePayment?.paidAt || registeredAt;
  if (typeof paidAt !== 'string' || !Number.isFinite(Date.parse(paidAt)) ||
    (manual && (!Number.isSafeInteger(input.totalCents) || input.totalCents < 1))) {
    throw Object.assign(new Error('Revisa el importe y la fecha del pago externo.'), { status: 400 });
  }
  const payload = {
    client: client.trim(), email, plan, registeredAt, paidAt, stage: 'new', route: '', url: '',
    proposalWindow: hasIdentityScope
      ? (plan === 'Esencial' ? '4 a 5' : '6 a 7') + ' días hábiles desde la confirmación ' + (requiresMaterialReview ? 'del material completo' : 'del pago')
      : plan === 'Esencial' ? (manual ? '4 a 5 días hábiles desde la confirmación de materiales' : '4 a 5 días hábiles desde el pago')
      : plan === 'Completa' ? '6 a 7 días hábiles desde el pago' : '7 a 14 días hábiles desde el pago',
    ...(manual ? { paymentSource: 'external', paymentReference: String(input.paymentReference || ''), totalCents: input.totalCents }
      : { paidDemo: true, termsAcceptedAt: input.termsAcceptedAt, pricing: { baseCents, taxCents, totalCents: baseCents + taxCents }, totalCents: baseCents + taxCents }),
    ...(stripePayment && { paymentSource: 'stripe-test', paymentReference: stripePayment.reference, ...(stripePayment.spei && { paymentMethod: 'spei' }) }),
    quoteDetails: Array.isArray(input.quoteDetails) ? input.quoteDetails : [],
    ...(requiresMaterialReview && { requiresMaterialReview: true }),
    ...(hasIdentityScope && { identityProposal: input.landingScope.identityProposal }),
    sectionCopy: Array.isArray(input.sectionCopy) ? input.sectionCopy : [],
    files,
    ...(demoWithoutMail && { demoWithoutMail: true }),
    ...(plan === 'Shopify Inicial' && input.shopifyScope?.integration === 'integracion' && {
      shopifyIntegrationRequest: {
        name: String(input.shopifyScope.integrationName || '').trim().slice(0, 120),
        details: String(input.shopifyScope.integrationDetails || '').trim().slice(0, 600),
      },
    }),
  };
  if (!manual && Number.isFinite(Date.parse(input.termsAcceptedAt))) {
    const terms = stripePayment?.acceptedTerms || (!stripePayment && currentTerms());
    if (terms) {
      if (!stripePayment && input.termsVersion && input.termsVersion !== terms.version) {
        throw Object.assign(new Error('Los términos cambiaron. Recarga la cotización y vuelve a aceptarlos.'), { status: 409 });
      }
      payload.acceptedScope = acceptedScope(input, terms, payload.totalCents);
    }
  }
  if (!manual && input.privacyDisclosureVersion === 'entrega-privacidad-2026-12' &&
      privacyNoticePending(payload) && Number.isFinite(Date.parse(payload.termsAcceptedAt))) {
    payload.privacyDeliveryDisclosure = {
      version: 'entrega-privacidad-2026-12', acceptedAt: payload.termsAcceptedAt,
      choice: payload.quoteDetails.find(entry => Array.isArray(entry) && entry[0] === 'Aviso de privacidad')[1],
    };
  }
  queueTestEmail(payload, 'payment', 'pago', manual ? 'Registramos tu pago' : 'Confirmamos tu pago', { at: registeredAt });
  payload.testEmailOutbox.payment.paymentStartNote = waitsForMaterials(payload)
    ? (hasIdentityScope
      ? 'Tu pago está confirmado. Revisaremos tus materiales y te avisaremos si falta algo. El plazo de la primera propuesta empieza cuando confirmemos que el material está completo.'
      : 'Registramos tu pago. Empezaremos a preparar tu primera propuesta cuando confirmemos el material completo o venza el plazo que te comuniquemos para completarlo.')
    : 'Tu pago está confirmado y ya empezamos a preparar tu primera propuesta. El plazo indicado en tu pedido ya está en curso.';
  const accessKey = randomBytes(24).toString('base64url');
  const insert = db.prepare('INSERT INTO orders(payment_key, fingerprint, access_key, payload) VALUES (?, ?, ?, ?)')
    .run(key, fingerprint, accessKey, JSON.stringify(payload));
  return { row: db.prepare('SELECT * FROM orders WHERE id = ?').get(insert.lastInsertRowid), created: true };
}

function orderAttention(record) {
  if (record.archivedAt) return null;
  const { stage, published, draft } = record;
  if (record.cancellation && !record.cancellation.rejectedAt) {
    const { approvedAt, submittedAt, refundedAt, amountCents } = record.cancellation;
    return refundedAt || (approvedAt && amountCents === 0) ? null :
      [submittedAt ? 'Reembolso pendiente de confirmar' : approvedAt ? 'Reembolso aprobado por tramitar' : 'Solicitud de cancelación por revisar', 'Revisar solicitud registrada', 'order-refund'];
  }
  if (reviewIssueOpen(record)) return ['Reporte del cliente pendiente', 'Abrir reporte', 'issue-for-admin'];
  if (stage === 'delivered') {
    return record.supportSubmissions?.some(item => !item.closedAt)
      ? ['Contenido recibido en soporte', 'Abrir soporte', 'delivery-support', record.supportUntil] : null;
  }
  const shopify = shopifyTransfer(record);
  if (shopify) {
    if (shopify.status === 'expired' && shopify.requestedAt) return ['El cliente pidió reenviar la invitación', 'Abrir transferencia', 'shopify-handoff'];
    if (shopify.status === 'not-sent') return ['Invitación de Shopify por enviar', 'Abrir transferencia', 'shopify-handoff'];
    if (shopify.status === 'accepted') return ['Entrega de Shopify por confirmar', 'Abrir transferencia', 'shopify-handoff'];
    return null;
  }
  if (stage === 'approved' && (record.route === 'self' || record.publicationDomain)) {
    return ['Entrega por preparar o confirmar', 'Abrir entrega', 'delivery-quality', deliverySchedule(record)?.dueAt];
  }
  if (stage === 'review' && record.adjustments?.some(item => item.version === published?.number)) {
    return ['Ajustes solicitados por el cliente', 'Revisar ajustes', 'adjustments'];
  }
  if (stage === 'review' && draft && published) return ['Versión revisada guardada', 'Abrir borrador', 'work-version'];
  if (published) return null;
  if (waitsForMaterials(record) && !record.materialsRegisteredAt) {
    if (record.requiresMaterialReview) return ['Revisión de materiales pendiente', 'Revisar materiales', 'request-files-heading', record.materialsDueAt];
    if (record.files.length) return ['Materiales recibidos por verificar', 'Revisar archivos', 'confirm-files'];
    if (!record.uploadOpen) return ['Falta solicitar los materiales del pedido manual', 'Abrir solicitud de archivos', 'request-files-heading'];
    return null;
  }
  return [draft ? 'Primer borrador guardado' : 'Primera propuesta pendiente',
    draft ? 'Abrir borrador' : 'Abrir preparación', 'work-version', firstProposalDueAt(record)];
}

function project(row, includeInternalNote = false) {
  const record = JSON.parse(row.payload);
  const { files, totalCents, draft, published, adjustments, internalNote, testEmailOutbox, finalDelivery, deliveryProposals, generatedDeliveryPdf, acceptedScope, ...details } = record;
  return {
    ...details, folio: 'TL-L' + String(row.id).padStart(4, '0'),
    total: new Intl.NumberFormat('es-MX', { style: 'currency', currency: 'MXN' }).format(totalCents / 100),
    customerAccessKey: row.access_key,
    materials: files.map(({name, label}) => ({name, label})),
    ...(includeInternalNote ? { internalNote, attention: orderAttention(record), acceptedTermsVersion: acceptedScope?.terms.version } : {}),
  };
}

function editOrderDetails(row, input) {
  const allowed = new Set(['client', 'internalNote']);
  const client = typeof input?.client === 'string' ? input.client.trim() : '';
  const internalNote = typeof input?.internalNote === 'string' ? input.internalNote.trim() : '';
  if (!client || client.length > 200 || internalNote.length > 1000 ||
      (input.internalNote !== undefined && typeof input.internalNote !== 'string') ||
      Object.keys(input).some(key => !allowed.has(key))) {
    throw Object.assign(new Error('Solo puedes editar el nombre y la nota interna del pedido.'), { status: 400 });
  }
  const record = JSON.parse(row.payload);
  record.client = client;
  record.internalNote = internalNote;
  const payload = JSON.stringify(record);
  db.prepare('UPDATE orders SET payload = ? WHERE id = ?').run(payload, row.id);
  return project({ ...row, payload }, true);
}

const projectSessionSeconds = 8 * 60 * 60;

function orderFolio(id) {
  return 'TL-L' + String(id).padStart(4, '0');
}

function projectCookieName(id) {
  return (previewOrigin ? '__Host-' : '') + 'tl_proyecto_' + id;
}

function projectSessionHash(token) {
  return createHash('sha256').update(token).digest('hex');
}

function projectCookie(request, id) {
  const prefix = projectCookieName(id) + '=';
  const pair = (request.headers.cookie || '').split(';').map(value => value.trim()).find(value => value.startsWith(prefix));
  const token = pair?.slice(prefix.length);
  return /^[\w-]{43}$/.test(token || '') ? token : '';
}

function setProjectCookie(response, id, token, seconds) {
  response.setHeader('Set-Cookie', projectCookieName(id) + '=' + token + '; Path=/; HttpOnly; SameSite=Lax; Max-Age=' +
    seconds + (previewOrigin ? '; Secure' : ''));
}

function mintProjectSession(request, response, row) {
  const now = Date.now();
  const token = randomBytes(32).toString('base64url');
  const previous = projectCookie(request, row.id);
  db.prepare('DELETE FROM project_sessions WHERE expires_at <= ?').run(now);
  if (previous) db.prepare('DELETE FROM project_sessions WHERE order_id = ? AND token_hash = ?').run(row.id, projectSessionHash(previous));
  db.prepare('INSERT INTO project_sessions VALUES (?, ?, ?)').run(projectSessionHash(token), row.id, now + projectSessionSeconds * 1000);
  db.prepare(`DELETE FROM project_sessions WHERE order_id = ? AND token_hash NOT IN
    (SELECT token_hash FROM project_sessions WHERE order_id = ? ORDER BY rowid DESC LIMIT 16)`).run(row.id, row.id);
  setProjectCookie(response, row.id, token, projectSessionSeconds);
}

function projectSessionUrl(id, ticket) {
  const query = new URLSearchParams({ folio: orderFolio(id) });
  if (/^[\w-]{16,80}$/.test(ticket || '')) query.set('carga', ticket);
  return '/proyecto-local?' + query;
}

function projectEntryOrder(access) {
  return typeof access === 'string' && /^[\w-]{32}$/.test(access)
    ? db.prepare('SELECT id FROM orders WHERE access_key = ?').get(access) : null;
}

function lookupWorkflow(url, admin, request) {
  const folio = /^TL-L(\d{4,12})$/.exec(url.searchParams.get('folio') || '');
  if (!folio) return null;
  const id = Number(folio[1]);
  if (admin) {
    return db.prepare('SELECT * FROM orders WHERE id = ?').get(id);
  }
  const token = projectCookie(request, id);
  return token && db.prepare(`SELECT orders.* FROM project_sessions JOIN orders ON orders.id = project_sessions.order_id
    WHERE orders.id = ? AND token_hash = ? AND expires_at > ?`).get(id, projectSessionHash(token), Date.now());
}

function clientAccessExpired(row) {
  const expires = db.prepare("SELECT json_extract(payload, '$.projectAccessUntil') AS expires FROM orders WHERE id = ?")
    .get(row.id)?.expires;
  return Date.parse(expires) <= Date.now();
}

function unavailableProject(response, row, recovery = '') {
  if (recovery) {
    response.writeHead(303, { Location: recovery, 'Cache-Control': 'no-store' });
    return response.end();
  }
  return json(response, row ? 410 : 404, row
    ? { error: 'El acceso a este proyecto terminó.', folio: 'TL-L' + String(row.id).padStart(4, '0') }
    : { error: 'No encontramos tu proyecto. Revisa la liga del correo o escríbenos con tu folio.' });
}

function acceptLegacyProjectLink(request, response, url) {
  const row = projectEntryOrder(url.searchParams.get('access'));
  if (!row || clientAccessExpired(row)) {
    const query = new URLSearchParams({ estado: row ? 'expirado' : 'no-encontrado' });
    if (row) query.set('folio', orderFolio(row.id));
    const recovery = (url.pathname === '/proyecto-local' || request.headers['sec-fetch-mode'] === 'navigate')
      ? '/proyecto-local?' + query : '';
    return unavailableProject(response, row, recovery);
  }
  mintProjectSession(request, response, row);
  url.searchParams.delete('access');
  url.searchParams.set('folio', orderFolio(row.id));
  response.writeHead(303, { Location: url.pathname + url.search, 'Cache-Control': 'no-store' });
  return response.end();
}

function shortProjectCode(accessKey) {
  const alphabet = '23456789ABCDEFGHJKLMNPQRSTUVWXYZ';
  const digest = createHmac('sha256', accessKey).update('Tu Landing project code v1').digest();
  const code = Array.from(digest.subarray(0, 8), byte => alphabet[byte & 31]).join('');
  return code.slice(0, 4) + '-' + code.slice(4);
}

function openProjectWithCode(request, response, input) {
  const folio = /^TL-L(\d{4,12})$/.exec(String(input?.folio ?? '').trim().toUpperCase());
  const code = String(input?.code ?? '').trim().toUpperCase().replace(/-/g, '');
  const row = folio && db.prepare('SELECT id, access_key FROM orders WHERE id = ?').get(Number(folio[1]));
  const invalid = { error: 'Revisa el folio y la clave privada de tu proyecto.' };
  if (!row || !/^[2-9A-HJ-NP-Z]{8}$/.test(code)) return json(response, 401, invalid);
  const now = Date.now();
  const windowMs = 15 * 60 * 1000;
  const previous = db.prepare('SELECT * FROM project_login_attempts WHERE order_id = ?').get(row.id);
  const current = previous && now - previous.window_start < windowMs ? previous : null;
  if (current?.failures >= 8) {
    response.setHeader('Retry-After', String(Math.ceil((current.window_start + windowMs - now) / 1000)));
    return json(response, 429, { error: 'Demasiados intentos. Espera unos minutos o usa la liga de tu correo.' });
  }
  const expected = shortProjectCode(row.access_key).replace('-', '');
  if (!timingSafeEqual(Buffer.from(code), Buffer.from(expected))) {
    db.prepare('INSERT OR REPLACE INTO project_login_attempts VALUES (?, ?, ?)')
      .run(row.id, current?.window_start ?? now, (current?.failures ?? 0) + 1);
    return json(response, 401, invalid);
  }
  db.prepare('DELETE FROM project_login_attempts WHERE order_id = ?').run(row.id);
  if (clientAccessExpired(row)) return unavailableProject(response, row);
  mintProjectSession(request, response, row);
  return json(response, 200, { url: projectSessionUrl(row.id) });
}

function canUploadMaterials(record, ticket) {
  return record.uploadOpen && (record.uploadTicket ? record.uploadTicket === ticket : !ticket);
}

function finalDeliveryRequirements(record) {
  const selection = record.quoteDetails?.find(entry => Array.isArray(entry) && entry[0] === 'Propuestas solicitadas')?.[1];
  const proposals = record.plan !== 'Shopify Inicial' && typeof selection === 'string' ? selection : '';
  const logo = /\blogo\b/i.test(proposals);
  const palette = /paleta|colores/i.test(proposals);
  const domain = /dominio/i.test(proposals);
  return { pdf: logo || palette || domain, logo, palette, domain };
}

function finalDeliveryFiles(record) {
  return [record.finalDelivery?.pdf, ...(record.finalDelivery?.logos || []), ...(record.finalDelivery?.documents || [])].filter(Boolean);
}

function missingDeliveryLogoFormats(record) {
  if (!finalDeliveryRequirements(record).logo) return [];
  const extensions = (record.finalDelivery?.logos || []).map(file => path.extname(file.name).toUpperCase());
  return ['PNG', 'SVG'].filter(format => !extensions.includes('.' + format));
}

function privacyNoticePending(record) {
  return record.plan !== 'Shopify Inicial' && Boolean(record.quoteDetails?.some(entry =>
    Array.isArray(entry) && entry[0] === 'Aviso de privacidad' &&
    ['Después', 'No lo compartiré', 'Pendiente para los 7 días hábiles de soporte'].includes(entry[1])));
}

function deliveryQualityCurrent(record) {
  return Boolean(record.deliveryQuality?.automaticReferenceCheck && record.deliveryQuality.version === record.published?.number
    && record.deliveryQuality.route === record.route && missingDeliveryLogoFormats(record).length === 0);
}

function workflowView(row, admin, uploadTicket = '', supportClosedPreview = false) {
  const record = JSON.parse(row.payload);
  const { files, client, plan, stage, route, published, draft, adjustments, uploadOpen, approvedAt, deliveredAt, publicationDomain, publicationUrl, supportSubmissions = [] } = record;
  const { folio } = project(row);
  const supportUntil = record.supportUntil || (deliveredAt && supportDeadline(new Date(deliveredAt)));
  const form = publicationForm(record);
  const setupNotice = stage === 'delivered' && route === 'self' ? deliverySetupNotice(record, form) : '';
  const adjustmentsPending = Boolean(published && stage === 'review' &&
    adjustments?.some(item => item.version === published.number));
  const canApprove = Boolean(!record.cancellation?.approvedAt && published && stage === 'review' && !adjustmentsPending && !reviewIssueOpen(record));
  const canRequestChanges = canApprove && (adjustments?.length || 0) < (plan === 'Shopify Inicial' ? 2 : 1);
  const links = admin ? { access: row.access_key, projectCode: shortProjectCode(row.access_key), draft: draft?.number, adjustment: adjustments?.at(-1),
    uploadTicket: uploadOpen ? record.uploadTicket : undefined,
    materialsRegisteredAt: record.materialsRegisteredAt,
    payment: { total: project(row).total, paymentSource: record.paymentSource, proposalWindow: record.proposalWindow,
      paidAt: record.paidAt, reference: record.paymentReference },
    quoteDetails: record.quoteDetails,
    shopifyIntegrationRequest: record.shopifyIntegrationRequest,
    sectionCopy: record.sectionCopy,
    deliveryQuality: deliveryQualityCurrent(record),
    deliveryFailure: record.deliveryFailure,
    canSimulateGuideFailure: record.demoWithoutMail === true && /@example\.test$/i.test(record.email),
    manualGuideName: record.manualDeliveryGuide?.route === record.route ? record.manualDeliveryGuide?.name : undefined,
    publicationFormCheck: record.publicationFormCheck,
    publicationFormTest: record.publicationFormTest,
    deadlineNotices: Object.values(record.deadlineNotices || {}),
    testEmails: Object.values(record.testEmailOutbox || {}).map(mail =>
      mail.refund && typeof mail.refund.basis === 'string'
        ? { ...mail, refund: { ...mail.refund, message: refundMessage(mail.refund) } }
        : mail),
    testMailTo: testMail?.to,
    accessRotatedAt: record.accessRotatedAt,
    deliveryProposals: record.deliveryProposals,
    reviewIssue: record.reviewIssue, cancellation: record.cancellation }
    : {};
  return { folio, client, plan, stage, route, approvedAt, deliveredAt, projectAccessUntil: record.projectAccessUntil,
    firstProposalDueAt: firstProposalDueAt(record),
    requiresMaterialReview: Boolean(record.requiresMaterialReview),
    awaitingManualMaterials: waitsForMaterials(record) && !record.materialsRegisteredAt,
    materialsDueAt: record.materialsDueAt, materialsExpiredAt: record.materialsExpiredAt,
    acceptedScope: record.acceptedScope,
    publicationDomain, publicationUrl, publicationForm: form, deliverySetupNotice: setupNotice,
    deliveryFallbackReason: record.deliveryFallbackAt ? fallbackDeliveryReason(record, form) : '',
    publicationFormPendingTest: record.publicationFormTest ? {
      id: record.publicationFormTest.id, response: record.publicationFormTest.response,
    } : undefined,
    published: published?.number, proposalComment: published?.comment,
    canUploadReviewMaterials: plan === 'Completa' && stage === 'review' && !record.cancellation?.approvedAt && Boolean(published),
    shopifyScopeNote: record.shopifyScopeNote,
    cancelled: Boolean(record.cancellation?.approvedAt), privacyNoticePending: privacyNoticePending(record),
    ...(record.cancellation?.rejectedAt && { cancellationStatus: 'Solicitud rechazada · El proyecto sigue activo' }),
    ...(record.cancellation?.approvedAt && { cancellationStatus: record.cancellation.refundedAt ? 'Cancelado y reembolsado' :
      record.cancellation.submittedAt ? 'Reembolso tramitado' :
      record.cancellation.amountCents ? 'Reembolso aprobado · Pendiente de tramitar' : 'Cancelación confirmada' }),
    uploadOpen: !record.cancellation?.approvedAt && Boolean(admin ? uploadOpen : canUploadMaterials(record, uploadTicket)),
    uploadRequest: (admin ? uploadOpen : canUploadMaterials(record, uploadTicket)) ? record.uploadRequest : undefined,
    approvalMethod: record.approvalMethod, deliveryFallbackAt: record.deliveryFallbackAt,
    proposalSentAt: record.proposalSentAt, reviewRoundsUsed: adjustments?.length || 0,
    reviewDueAt: reviewSchedule(record)?.dueAt, deliveryDueAt: deliverySchedule(record)?.dueAt,
    canApprove, canRequestChanges, adjustmentsPending, canReportIssue: canApprove && !canRequestChanges,
    reviewIssuePending: reviewIssueOpen(record),
    supportUntil, supportOpen: !supportClosedPreview && !record.cancellation?.approvedAt && supportAvailable(stage, supportUntil), supportSubmissions, shopify: shopifyTransfer(record),
    finalDeliveryRequirements: admin ? finalDeliveryRequirements(record) : undefined,
    finalDeliveryFiles: admin || stage === 'delivered'
      ? finalDeliveryFiles(record).map((file, index) => ({
        name: admin ? file.name : cleanDeliveryFilename(file.name, index), index,
      })) : [],
    files: files.map(({ name, label }, index) => ({ index, name, label })), ...links };
}

function publicationForm(record) {
  if (record.plan === 'Shopify Inicial') return null;
  const quote = new Map(record.quoteDetails || []);
  const types = new Map([['Agendar citas', 'Cita'], ['Recibir solicitudes de cita', 'Cita'],
    ['Recibir solicitudes de cotización', 'Cotización']]);
  const email = record.publicationFormEmail || quote.get('Correo privado donde recibirás los mensajes del formulario') || '';
  const type = types.get(quote.get('Objetivo')) || record.publicationFormTest?.type ||
    ((email || quote.has('Correo del formulario') || quote.get('Medios de contacto')?.includes('Formulario con envío por correo')) ? 'Contacto' : '');
  return type ? { type, email: email || record.publicationFormTest?.email || '' } : null;
}

function validPublicationEmail(email) {
  return email.length <= 200 && /^[^\s@,;<>]+@[^\s@,;<>]+\.[^\s@,;<>]+$/.test(email);
}

function finalPublicationUrl(record, value, reject) {
  const url = typeof value === 'string' && URL.canParse(value) ? new URL(value) : null;
  const host = url?.hostname.replace(/^www\./, '');
  if (!url || url.protocol !== 'https:' || url.username || url.password || url.port ||
      host !== record.publicationDomain?.replace(/^www\./, '')) reject('Ingresa una URL HTTPS del dominio solicitado.', 400);
  return url.href;
}

const supportWeekday = new Intl.DateTimeFormat('en-US', { timeZone: 'America/Mexico_City', weekday: 'short' });

function addBusinessDays(start, remaining) {
  const deadline = new Date(start);
  for (; remaining > 0;) {
    deadline.setUTCDate(deadline.getUTCDate() + 1);
    if (!['Sat', 'Sun'].includes(supportWeekday.format(deadline))) remaining -= 1;
  }
  return deadline.toISOString();
}

function supportDeadline(delivered) {
  return addBusinessDays(delivered, 7);
}

function waitsForMaterials(record) {
  if (typeof record.identityProposal === 'boolean') return !record.identityProposal;
  return record.requiresMaterialReview === true || (record.plan === 'Esencial' && record.paymentSource === 'external');
}

function startAfterMaterials(record, date, expired = false) {
  if (record.materialsRegisteredAt) return;
  record.materialsRegisteredAt = date.toISOString();
  if (expired) record.materialsExpiredAt = record.materialsRegisteredAt;
  record.uploadOpen = false;
  if (!record.requiresMaterialReview) return;
  queueTestEmail(record, 'project-start', 'inicio', 'Hemos comenzado con la preparación de tu proyecto', { at: record.materialsRegisteredAt });
  const startNotice = record.testEmailOutbox['project-start'];
  startNotice.proposalDueAt = firstProposalDueAt(record);
  startNotice.message = expired
    ? 'Terminó el plazo para compartir: ' + record.uploadRequest.description + '. Prepararemos tu propuesta con los materiales recibidos.'
    : 'Confirmamos que tu material está completo. Estamos preparando tu primera propuesta.';
}

function firstProposalDueAt(record) {
  const maximumDays = { Esencial: 5, Completa: 7, 'Shopify Inicial': 14 }[record.plan];
  const payment = Date.parse(record.paidAt);
  const start = waitsForMaterials(record)
    ? Math.max(payment, Date.parse(record.materialsRegisteredAt))
    : payment;
  return maximumDays && Number.isFinite(start) ? addBusinessDays(start, maximumDays) : null;
}

async function deliveryGuidePdf(folio, record, route = record.route, simulateFailure = false) {
  if (record.manualDeliveryGuide?.route === route && record.manualDeliveryGuide?.content) {
    return Buffer.from(record.manualDeliveryGuide.content, 'base64');
  }
  try {
    if (simulateFailure) throw new Error("Fallo simulado para un pedido de prueba");
    return await buildDeliveryGuidePdf({
      folio, client: record.client, route, domain: record.publicationDomain,
      supportUntil: record.supportUntil || (record.deliveredAt && supportDeadline(new Date(record.deliveredAt))),
    });
  } catch (error) {
    console.error('No se pudo generar la guía de entrega:', error.name, error.code || '');
    const filename = folio + '-Guia-de-entrega.pdf';
    throw Object.assign(new Error('No se pudo generar ' + filename + '. Reintenta la confirmación o adjunta una guía PDF manual.'),
      { status: 503, deliveryFailure: filename });
  }
}

async function startDelivery(folio, record, delivered = new Date(), simulateFailure = false) {
  record.stage = 'delivered';
  record.deliveredAt = delivered.toISOString();
  record.supportUntil = supportDeadline(delivered);
  record.projectAccessUntil = new Date(delivered.getTime() + 30 * 86400000).toISOString();
  const guide = await deliveryGuidePdf(folio, record, record.route, simulateFailure);
  if (flaggedDeliveryAssets('', [{ name: folio + '-Guia-de-entrega.pdf', content: guide.toString('base64') }]).length) {
    throw Object.assign(new Error('La guía generada está pendiente de verificación.'), { status: 409 });
  }
  record.deliveryGuidePdf = guide.toString('base64');
  delete record.deliveryFailure;
  queueTestEmail(record, 'delivery', 'entrega',
    record.plan === 'Shopify Inicial' ? 'Entrega final de tu tienda Shopify' : 'Entrega final de tu landing',
    { at: record.deliveredAt });
  const deliveryNotice = record.testEmailOutbox.delivery;
  deliveryNotice.projectAccessUntil = record.projectAccessUntil;
  if (record.demoWithoutMail === true && record.demoDeliveryNotice === true) {
    deliveryNotice.delivery = { id: randomBytes(16).toString('hex'), to: record.email, status: 'failed', attempts: 1,
      lastFailedAt: delivered.toISOString(), error: 'Fallo simulado del proveedor', simulated: true };
  }
  const form = publicationForm(record);
  const setupNotice = record.route === 'self' ? deliverySetupNotice(record, form) : '';
  if (setupNotice) record.testEmailOutbox.delivery.message = setupNotice;
  else if (privacyNoticePending(record)) {
    record.testEmailOutbox.delivery.message = 'Dejaste pendiente tu aviso de privacidad. Tu landing se entrega con las funciones acordadas habilitadas. Revisa tus legales y publica y enlaza tu aviso antes de usar el formulario o la agenda para recopilar datos. En la guía de entrega te explicamos cómo hacerlo.';
  }
  if (record.deliveryFallbackAt) {
    const notice = record.testEmailOutbox.delivery;
    notice.message = ['Venció el plazo para completar la publicación. ' + fallbackDeliveryReason(record, form),
      'Tu landing se entregó por ZIP para que la publiques en tu dominio.', notice.message].filter(Boolean).join('\n\n');
  }
}

function deliverySetupNotice(record, form) {
  const missingPrivacy = privacyNoticePending(record);
  if (!form || (form.email && !missingPrivacy)) return '';
  const steps = [
    ...(!form.email ? ['configura el correo de destino'] : []),
    ...(missingPrivacy ? ['publica y enlaza tu aviso de privacidad'] : []),
    'envía una solicitud de prueba desde tu dominio',
  ];
  return 'Antes de recibir solicitudes, ' + steps.slice(0, -1).join(', ') + ' y ' + steps.at(-1) + '. Consulta la guía de publicación.';
}

function fallbackDeliveryReason(record, form) {
  if (record.deliveryRouteBeforeFallback === 'self') return 'Elegiste publicar por tu cuenta.';
  if (record.deliveryRouteBeforeFallback === '') return 'No se registró una forma de entrega dentro del plazo.';
  if (!record.publicationDomain && !form) return 'La publicación en tu dominio quedó pendiente.';
  if (!record.publicationDomain && !form?.email) return 'Quedaron pendientes el dominio y el correo del formulario.';
  if (!record.publicationDomain) return 'Faltó indicar el dominio.';
  if (form && !form.email) return 'Faltó indicar el correo del formulario.';
  if (form && !record.publicationFormCheck) return 'Quedó pendiente confirmar la recepción del correo de prueba.';
  return 'No se completó la publicación en tu dominio.';
}

function previewExpiredDelivery(row) {
  const record = JSON.parse(row.payload);
  const schedule = deliverySchedule(record);
  if (!schedule || !record.published || !publicationForm(record) || record.cancellation?.approvedAt) return null;
  const delivered = new Date(schedule.dueAt);
  record.stage = 'delivered';
  record.deliveryRouteBeforeFallback = record.route;
  record.route = 'self';
  record.deliveredAt = record.deliveryFallbackAt = delivered.toISOString();
  record.supportUntil = supportDeadline(delivered);
  record.projectAccessUntil = new Date(delivered.getTime() + 30 * 86400000).toISOString();
  delete record.publicationUrl;
  delete record.publicationFormTest;
  delete record.publicationFormCheck;
  delete record.publicationFormEmail;
  record.quoteDetails = (record.quoteDetails || []).filter(([label]) =>
    !['Correo privado donde recibirás los mensajes del formulario', 'Aviso de privacidad', 'Correo del formulario'].includes(label));
  record.quoteDetails.push(['Correo del formulario', 'Lo indicaré después'], ['Aviso de privacidad', 'Después']);
  return { ...row, payload: JSON.stringify(record) };
}

function reviewIssueOpen(record) {
  return Boolean(record.reviewIssue && !record.reviewIssue.resolvedAt);
}

function reviewSchedule(record) {
  const sentAt = Date.parse(record.published?.sentAt);
  if (record.stage !== 'review' || !Number.isFinite(sentAt) ||
      record.adjustments?.some(item => item.version === record.published.number) ||
      reviewIssueOpen(record)) return null;
  const start = Math.max(sentAt, Date.parse(record.reviewIssue?.resolvedAt) || 0);
  return { reminderAt: addBusinessDays(start, 3), dueAt: addBusinessDays(start, 5) };
}

function deliverySchedule(record) {
  const approvedAt = Date.parse(record.approvedAt);
  if (record.stage !== 'approved' || record.plan === 'Shopify Inicial' || !Number.isFinite(approvedAt)) return null;
  return { reminderAt: addBusinessDays(approvedAt, 5), dueAt: addBusinessDays(approvedAt, 7) };
}

function approveVersion(record, method, at = new Date()) {
  record.stage = 'approved';
  record.approvedAt = at.toISOString();
  record.approvalMethod = method;
  if (record.plan === 'Shopify Inicial') record.route = 'shopify';
  record.uploadOpen = false;
  delete record.draft;
  queueTestEmail(record, 'approval:' + record.published.number, 'aprobacion', 'Confirmamos la aprobación de tu propuesta', { at: record.approvedAt });
}

function setLandingDeliveryRoute(record, route) {
  if (record.route !== route) {
    delete record.publicationDomain;
    delete record.deliveryQuality;
    delete record.publicationFormTest;
    delete record.publicationFormCheck;
  }
  record.route = route;
}

async function processOrderDeadlines(folio, record, now) {
  if (record.cancellation?.approvedAt) return false;
  let changed = false;
  const reached = value => now.getTime() >= Date.parse(value);
  function notice(key, label) {
    const notices = record.deadlineNotices ||= {};
    if (notices[key]) return;
    notices[key] = { label, at: now.toISOString() };
    changed = true;
  }
  if (record.requiresMaterialReview && !record.materialsRegisteredAt && reached(record.materialsDueAt)) {
    startAfterMaterials(record, new Date(record.materialsDueAt), true);
    notice('materials-expired', 'Venció el plazo de materiales. Preparar la propuesta con lo recibido.');
  }
  const review = reviewSchedule(record);
  if (review && reached(review.dueAt)) {
    approveVersion(record, 'expired', now);
    notice('approval:' + record.published.number, 'Propuesta aprobada por vencimiento · Aviso de entrega pendiente');
  } else if (review && reached(review.reminderAt)) {
    notice('review:' + review.dueAt, 'Recordatorio de revisión pendiente');
    if (changed) queueTestEmail(record, 'review:' + review.dueAt, 'recordatorio', 'Tu propuesta está pendiente de revisión', { at: now.toISOString() });
  }
  const delivery = deliverySchedule(record);
  if (delivery && reached(delivery.dueAt)) {
    const ready = record.published && deliveryQualityCurrent(record) &&
      (record.route === 'self' || record.deliveryQuality.fallbackReady) &&
      (!record.accessUsed || record.accessRemoved);
    if (ready) {
      record.deliveryRouteBeforeFallback = record.route || '';
      record.route = 'self';
      record.deliveryFallbackAt = now.toISOString();
      await startDelivery(folio, record, now);
      notice('fallback:' + delivery.dueAt, 'Entrega por ZIP y guía confirmada por vencimiento · Aviso pendiente');
    } else notice('delivery-blocked:' + delivery.dueAt, 'Venció el plazo de entrega · Falta verificar el ZIP, la guía o el retiro de accesos');
  } else if (delivery && reached(delivery.reminderAt)) {
    notice('delivery:' + delivery.dueAt, 'Recordatorio de entrega pendiente');
    if (changed) queueTestEmail(record, 'delivery-reminder:' + delivery.dueAt, 'publicacion', 'Falta un paso para publicar tu landing', { at: now.toISOString() });
  }
  const transfer = shopifyTransfer(record);
  if (record.stage === 'approved' && transfer?.status === 'expired') {
    notice('shopify:' + transfer.expiresAt, 'Invitación de Shopify vencida · Transferencia en pausa · Aviso pendiente');
    if (changed) queueTestEmail(record, 'shopify-expired:' + transfer.expiresAt, 'shopify-pausa',
      'La transferencia de tu tienda Shopify quedó en pausa', { at: now.toISOString() });
  }
  if (record.stage === 'delivered' && reached(record.supportUntil)) {
    record.supportClosedAt ||= now.toISOString();
    notice('support:' + record.supportUntil, 'Cerró el plazo de nuevas cargas de soporte');
  }
  return changed;
}

async function runDeadlineSweep() {
  const orders = db.prepare(`SELECT id, payload FROM orders
    WHERE json_extract(payload, '$.stage') IN ('review', 'approved')
       OR (json_extract(payload, '$.stage') = 'delivered' AND json_extract(payload, '$.supportClosedAt') IS NULL)
       OR (json_extract(payload, '$.materialsDueAt') IS NOT NULL AND json_extract(payload, '$.materialsRegisteredAt') IS NULL)`);
  const now = new Date();
  for (const row of orders.all()) {
    try {
      await settleDeadlines(row, now);
    } catch (error) {
      console.error('No se pudo procesar el vencimiento de ' + orderFolio(row.id) + ':', error.message);
    }
  }
  archiveClosedOrders(now);
}

function archiveClosedOrders(now) {
  const candidates = db.prepare(`SELECT id, payload FROM orders
    WHERE json_extract(payload, '$.archivedAt') IS NULL
      AND (json_extract(payload, '$.stage') = 'delivered' OR json_extract(payload, '$.cancellation.approvedAt') IS NOT NULL)`);
  const save = db.prepare('UPDATE orders SET payload = ? WHERE id = ? AND payload = ?');
  const archivedAt = now.toISOString();
  for (const row of candidates.iterate()) {
    const record = JSON.parse(row.payload);
    const cancellation = record.cancellation;
    const closedAt = cancellation?.approvedAt
      ? (cancellation.amountCents === 0 ? cancellation.approvedAt : cancellation.refundedAt)
      : record.deliveredAt;
    if (!Number.isFinite(Date.parse(closedAt)) || now - Date.parse(closedAt) < 30 * 86400000 ||
        (cancellation && !cancellation.approvedAt && !cancellation.rejectedAt) ||
        record.uploadOpen || reviewIssueOpen(record) || (record.accessUsed && !record.accessRemoved) ||
        record.supportSubmissions?.some(item => !item.closedAt) ||
        (record.supportUntil && now < Date.parse(record.supportUntil)) ||
        Object.values(record.testEmailOutbox || {}).some(mail => ['pending', 'failed'].includes(mail.delivery?.status))) continue;
    record.archivedAt = archivedAt;
    save.run(JSON.stringify(record), row.id, row.payload);
  }
}

async function settleDeadlines(row, now = new Date()) {
  const record = JSON.parse(row.payload);
  try {
    if (!(await processOrderDeadlines(orderFolio(row.id), record, now))) return row;
  } catch (error) {
    if (!error.deliveryFailure) throw error;
    return rememberDeliveryFailure(row, error.deliveryFailure);
  }
  const payload = JSON.stringify(record);
  const saved = db.prepare('UPDATE orders SET payload = ? WHERE id = ? AND payload = ?').run(payload, row.id, row.payload);
  if (!saved.changes) return db.prepare('SELECT * FROM orders WHERE id = ?').get(row.id);
  return { ...row, payload };
}

function rememberDeliveryFailure(row, filename) {
  const record = JSON.parse(row.payload);
  if (record.stage !== 'approved' || record.deliveryFailure === filename) return row;
  record.deliveryFailure = filename;
  const payload = JSON.stringify(record);
  const saved = db.prepare('UPDATE orders SET payload = ? WHERE id = ? AND payload = ?').run(payload, row.id, row.payload);
  return saved.changes ? { ...row, payload } : db.prepare('SELECT * FROM orders WHERE id = ?').get(row.id);
}

function supportAvailable(stage, until) {
  return stage === 'delivered' && Date.now() < Date.parse(until);
}

function shopifyTransfer(record) {
  if (record.plan !== 'Shopify Inicial' || !['approved', 'delivered'].includes(record.stage)) return null;
  const shop = record.shopifyTransfer || {};
  const expired = !shop.acceptedAt && Boolean(shop.expiresAt) && Date.now() >= Date.parse(shop.expiresAt);
  return { ...shop, status: shop.acceptedAt ? 'accepted' : expired ? 'expired' : shop.sentAt ? 'pending' : 'not-sent' };
}

function validUpload(files, existing) {
  if (!Array.isArray(files) || !files.length || existing.length + files.length > 50) return false;
  const permitted = files.every(file => file && typeof file.name === 'string' && file.name.isWellFormed() &&
    file.name.trim() && file.name.length <= 255 && !/[\\/\x00-\x1f\x7f]/.test(file.name) &&
    typeof file.content === 'string' && file.content.length > 0 && file.content.length % 4 === 0 &&
    file.content.length <= Math.ceil(20 * MiB / 3) * 4 && /^[A-Za-z0-9+/]+={0,2}$/.test(file.content) &&
    Buffer.byteLength(file.content, 'base64') <= 20 * MiB);
  return permitted && [...existing, ...files].reduce((total, file) =>
    total + Buffer.byteLength(file.content, 'base64'), 0) <= 60 * MiB;
}

function workMaterialName(name) {
  return String(name).replace(/[<>:"/\\|?*\x00-\x1f]/g, '_').replace(/[. ]+$/g, '').slice(0, 120) || 'archivo';
}

function deliveryZip(entries) {
  const local = [];
  const central = [];
  let offset = 0;
  let directorySize = 0;
  for (const [filename, text] of entries) {
    const name = Buffer.from(filename);
    const bytes = Buffer.from(text);
    const checksum = crc32(bytes);
    const header = Buffer.alloc(30);
    header.writeUInt32LE(0x04034b50);
    header.writeUInt16LE(20, 4);
    header.writeUInt16LE(0x21, 12);
    header.writeUInt32LE(checksum, 14);
    header.writeUInt32LE(bytes.length, 18);
    header.writeUInt32LE(bytes.length, 22);
    header.writeUInt16LE(name.length, 26);
    const directory = Buffer.alloc(46);
    directory.writeUInt32LE(0x02014b50);
    directory.writeUInt16LE(20, 4);
    directory.writeUInt16LE(20, 6);
    directory.writeUInt16LE(0x21, 14);
    directory.writeUInt32LE(checksum, 16);
    directory.writeUInt32LE(bytes.length, 20);
    directory.writeUInt32LE(bytes.length, 24);
    directory.writeUInt16LE(name.length, 28);
    directory.writeUInt32LE(offset, 42);
    local.push(header, name, bytes);
    central.push(directory, name);
    offset += header.length + name.length + bytes.length;
    directorySize += directory.length + name.length;
  }
  const end = Buffer.alloc(22);
  end.writeUInt32LE(0x06054b50);
  end.writeUInt16LE(entries.length, 8);
  end.writeUInt16LE(entries.length, 10);
  end.writeUInt32LE(directorySize, 12);
  end.writeUInt32LE(offset, 16);
  return Buffer.concat([...local, ...central, end]);
}

async function updateWorkflow(row, input, admin, uploadTicket) {
  const record = JSON.parse(row.payload);
  const reject = (message, status = 409) => { throw Object.assign(new Error(message), { status }); };
  if (typeof input?.action !== 'string') reject('Acción no disponible.', 400);
  let accessKey = row.access_key;
  const open = ['new', 'review'].includes(record.stage);
  const reviewReferences = (html, files = []) => {
    const flagged = flaggedDeliveryAssets(html, files);
    if (flagged.length) reject('Se detectaron referencias internas en: ' + flagged.join(', ') + '. Reemplaza el contenido y vuelve a revisar.', 422);
  };
  if (admin && ['confirm-delivery', 'confirm-publication', 'shopify-deliver'].includes(input.action) && !deliveryQualityCurrent(record)) {
    reject('Guarda primero el control de calidad de esta entrega.');
  }
  if (record.cancellation?.approvedAt && !['record-refund-submitted', 'confirm-refund-completed', 'rotate-project-access'].includes(input.action)) {
    reject('El proyecto está cancelado. Consulta el estado del reembolso.');
  }
  if (admin && input.action === 'retry-delivery-notice') {
    const notice = record.testEmailOutbox?.delivery;
    const delivery = notice?.delivery;
    const simulated = record.demoWithoutMail === true && record.demoDeliveryNotice === true && delivery?.simulated === true;
    if (!delivery || (!simulated && (!testMail || testMail.to !== delivery.to))) reject('La bandeja de correo de este aviso no está disponible.');
    if (delivery.status !== 'failed') return workflowView(row, true, uploadTicket);
    if (Date.now() - Date.parse(notice.at) >= 20 * 60 * 60 * 1000) reject('Venció la ventana de reintento seguro de este aviso.');
    if (simulated) {
      delivery.status = 'accepted';
      delivery.attempts += 1;
      delivery.acceptedAt = new Date().toISOString();
      delete delivery.error;
    } else {
      delivery.status = 'pending';
      delete delivery.nextAttemptAt;
    }
  } else if (admin && input.action === 'register-cancellation') {
    const receivedAt = Date.parse(input.receivedAt);
    if (record.cancellation) reject('La solicitud ya está registrada. Consulta la decisión en Seguimiento.', 409);
    if (!Number.isFinite(receivedAt) || receivedAt > Date.now()) reject('Indica una fecha de recepción válida que no esté en el futuro.', 400);
    const recordedTime = value => {
      const time = Date.parse(value);
      // The administrative form records the receipt to the second.
      return receivedAt % 1000 === 0 ? Math.floor(time / 1000) * 1000 : time;
    };
    if (receivedAt < recordedTime(record.paidAt)) reject('La recepción debe ser igual o posterior a la confirmación del pago.', 400);
    if (typeof input.reason !== 'string' || input.reason.trim().length > 1000) reject('El motivo o referencia admite hasta 1,000 caracteres.', 400);
    if (input.refundMethod !== undefined && (record.paymentSource !== 'external' || !['bank-transfer', 'external'].includes(input.refundMethod))) {
      reject('Selecciona el medio de pago original.', 400);
    }
    const refundMethod = record.paymentSource === 'stripe-test'
      ? (record.paymentMethod === 'spei' ? 'stripe-spei' : 'stripe-card') : input.refundMethod || 'external';
    const firstSent = recordedTime(record.firstProposalSentAt);
    const beforeMaterials = record.paymentSource === 'external' && record.plan === 'Esencial' &&
      (!record.materialsRegisteredAt || receivedAt < recordedTime(record.materialsRegisteredAt));
    const noVerifiedProposal = !Number.isFinite(firstSent) && Boolean(record.proposalSentAt || record.published || record.stage === 'approved' || record.stage === 'delivered');
    const percent = noVerifiedProposal ? null : receivedAt >= firstSent ? 0 : beforeMaterials ? 100 : 50;
    const basis = {
      100: 'La solicitud llegó antes de registrar los materiales completos de Esencial por cotización directa.',
      50: 'La solicitud llegó después de iniciar el proyecto y antes de enviar la primera propuesta.',
      0: 'La solicitud llegó al momento de enviar la primera propuesta o después.',
      null: 'Falta una fecha verificable del primer envío. Revisa el historial antes de decidir.',
    }[percent];
    record.cancellation = {
      receivedAt: new Date(receivedAt).toISOString(), reason: input.reason.trim(), percent, basis, refundMethod,
      amountCents: percent === null ? null : Math.round(record.totalCents * percent / 100),
      startedAt: record.paymentSource === 'external' && record.plan === 'Esencial'
        ? record.materialsRegisteredAt || null : record.paidAt,
      firstSentAt: record.firstProposalSentAt || null,
    };
    queueTestEmail(record, 'cancellation-received', 'reembolso', 'Recibimos tu solicitud de cancelación',
      { params: { aviso: 'cancellation-received' } });
    record.testEmailOutbox['cancellation-received'].message =
      'Registramos tu solicitud. Revisaremos la etapa de tu proyecto y te enviaremos por correo la decisión y el importe del reembolso, si corresponde.';
  } else if (admin && input.action === 'approve-cancellation') {
    const cancellation = record.cancellation;
    if (!cancellation || cancellation.approvedAt || cancellation.rejectedAt || cancellation.percent === null) reject('Revisa la solicitud y confirma primero el porcentaje aplicable.');
    const decidedAt = new Date().toISOString();
    const rejected = cancellation.percent === 0;
    cancellation[rejected ? 'rejectedAt' : 'approvedAt'] = decidedAt;
    const subject = rejected ? 'No procede tu solicitud de cancelación' : 'Aprobamos tu cancelación y reembolso';
    queueTestEmail(record, 'refund-approved', 'reembolso', subject, { at: decidedAt, params: { aviso: 'refund-approved' } });
    const { amountCents, percent, basis, receivedAt, startedAt, firstSentAt, refundMethod } = cancellation;
    const refund = { amountCents, percent, basis, receivedAt, startedAt, firstSentAt, method: refundMethod };
    record.testEmailOutbox['refund-approved'].refund = { ...refund, message: refundMessage(refund) };
  } else if (admin && input.action === 'record-refund-submitted') {
    const cancellation = record.cancellation;
    const reference = typeof input.reference === 'string' ? input.reference.trim() : '';
    if (!cancellation?.approvedAt || !cancellation.amountCents || cancellation.submittedAt ||
      !reference || reference.length > 160) reject('Registra una referencia válida del reembolso ya iniciado.', 400);
    cancellation.submittedAt = new Date().toISOString();
    cancellation.reference = reference;
    queueTestEmail(record, 'refund-submitted', 'reembolso', 'Iniciamos tu reembolso',
      { at: cancellation.submittedAt, params: { aviso: 'refund-submitted' } });
    const refund = { amountCents: cancellation.amountCents, reference, method: cancellation.refundMethod || (record.paymentSource === 'stripe-test' ? 'stripe-card' : 'external') };
    record.testEmailOutbox['refund-submitted'].refund = { ...refund, message: refundMessage(refund) };
  } else if (admin && input.action === 'confirm-refund-completed') {
    const cancellation = record.cancellation;
    if (!cancellation?.approvedAt || !cancellation.amountCents || !cancellation.submittedAt ||
        cancellation.refundedAt || input.verified !== true) reject('Verifica primero que el reembolso registrado esté completado.');
    cancellation.refundedAt = new Date().toISOString();
  } else if (admin && input.action === 'rotate-project-access') {
    if (input.confirmed !== true) reject('Confirma que quieres reemplazar los accesos del proyecto.', 400);
    accessKey = randomBytes(24).toString('base64url');
    record.accessRotatedAt = new Date().toISOString();
  } else if (admin && input.action === 'generate-proposals-pdf') {
    if (record.stage !== 'approved' || record.plan === 'Shopify Inicial' || input.version !== record.published?.number) {
      reject('Genera el PDF desde una landing aprobada.');
    }
    const requirements = finalDeliveryRequirements(record);
    const expected = ['logo', 'palette', 'domain'].filter(key => requirements[key]);
    const proposals = Object.fromEntries(expected.map(key => [key,
      typeof input.proposals?.[key] === 'string' ? input.proposals[key].trim() : '',
    ]));
    if (!expected.length || Object.values(proposals).some(value => !value || value.length > 1000)) {
      reject('Completa cada propuesta solicitada con hasta 1,000 caracteres.', 400);
    }
    reviewReferences(Object.values(proposals).join('\n'));
    const { folio } = project(row);
    const logos = record.finalDelivery?.logos || [];
    if (requirements.logo && !logos.length) reject('Guarda los archivos del logo antes de generar el PDF.', 400);
    let pdf;
    try {
      pdf = await buildProposalsPdf({ folio, client: record.client, version: input.version, proposals,
        logos: logos.map(cleanDeliveryFile) });
    } catch (error) {
      console.error('No se pudo generar el PDF de propuestas:', error.name);
      reject('No se pudo generar ' + folio + '-Propuestas.pdf. Revisa que el logo abra correctamente o adjunta un PDF propio.', 422);
    }
    if (pdf.length > 3 * 1024 * 1024) reject('El PDF supera 3 MiB. Usa una imagen más ligera.', 400);
    record.deliveryProposals = proposals;
    record.finalDelivery = { ...record.finalDelivery, pdf: { name: folio + '-Propuestas.pdf', content: pdf.toString('base64') } };
    record.generatedDeliveryPdf = true;
    delete record.deliveryQuality;
  } else if (admin && input.action === 'save-delivery-guide') {
    if (record.stage !== 'approved' || !record.route || input.version !== record.published?.number) {
      reject('Adjunta la guía a la versión aprobada y confirma primero la modalidad de entrega.');
    }
    const file = input.guide;
    if (!validUpload([file], []) || !/\.pdf$/i.test(file.name) || Buffer.byteLength(file.content, 'base64') > 3 * 1024 * 1024 ||
        Buffer.from(file.content, 'base64').subarray(0, 5).toString('ascii') !== '%PDF-') {
      reject('Adjunta una guía PDF válida de hasta 3 MiB.', 400);
    }
    const guide = cleanDeliveryFile(file, 0);
    reviewReferences('', [guide]);
    record.manualDeliveryGuide = { ...guide, route: record.route };
    delete record.deliveryQuality;
  } else if (admin && input.action === 'final-delivery-files') {
    if (record.stage !== 'approved' || record.plan === 'Shopify Inicial' || input.version !== record.published?.number) {
      reject('Los archivos se guardan en una landing aprobada antes de confirmar la entrega.');
    }
    function validate(file, extensions) {
      if (typeof file?.name !== 'string' || !/^[^\\/:*?"<>|\x00-\x1f]{1,120}$/.test(file.name) ||
          !extensions.test(file.name) || typeof file.content !== 'string' ||
          !/^[A-Za-z0-9+/]+={0,2}$/.test(file.content) || Buffer.byteLength(file.content, 'base64') > 3 * 1024 * 1024) {
        reject('Revisa el formato y el límite de 3 MiB por archivo.', 400);
      }
      const bytes = Buffer.from(file.content, 'base64');
      if (!bytes.length || (/\.pdf$/i.test(file.name) && !bytes.subarray(0, 5).equals(Buffer.from('%PDF-')))) {
        reject('El PDF o el archivo del logo no contiene datos válidos.', 400);
      }
      return { name: file.name, content: file.content };
    }
    const replacesLogo = Array.isArray(input.logos) && input.logos.length > 0;
    const pdf = input.pdf ? validate(input.pdf, /\.pdf$/i)
      : replacesLogo && record.generatedDeliveryPdf ? undefined : record.finalDelivery?.pdf;
    if (!Array.isArray(input.logos) || input.logos.length > 3) reject('Puedes adjuntar hasta tres archivos del logo.', 400);
    const logos = input.logos.length ? input.logos.map(file => validate(file, /\.(svg|png|jpe?g|webp)$/i)) : record.finalDelivery?.logos || [];
    if (input.documents !== undefined && (!Array.isArray(input.documents) || input.documents.length > 3)) {
      reject('Puedes adjuntar hasta tres documentos adicionales.', 400);
    }
    const documentsByName = new Map((record.finalDelivery?.documents || []).map(file => [file.name.toLowerCase(), file]));
    for (const uploaded of input.documents || []) {
      const document = validate(uploaded, /\.(pdf|txt)$/i);
      documentsByName.set(document.name.toLowerCase(), { ...document, kind: 'document' });
    }
    const documents = [...documentsByName.values()];
    if (documents.length > 3) reject('Puedes guardar hasta tres documentos adicionales por entrega.', 400);
    if (!pdf && !logos.length && !documents.length) reject('Adjunta al menos un archivo de entrega.', 400);
    if (new Set(logos.map(file => file.name.toLowerCase())).size !== logos.length) reject('Usa nombres distintos para los archivos del logo.', 400);
    const documentNames = [pdf, ...documents].filter(Boolean).map(file => cleanDeliveryFile(file, 0).name.toLowerCase());
    if (new Set(documentNames).size !== documentNames.length) reject('Usa nombres distintos para los documentos.', 400);
    record.finalDelivery = { pdf, logos, documents };
    if (input.pdf || replacesLogo) delete record.generatedDeliveryPdf;
    delete record.deliveryQuality;
  } else if (admin && input.action === 'confirm-quality') {
    if (record.stage !== 'approved' || (!record.route && input.fallbackReady !== true) || record.published?.number !== input.version ||
      input.route !== record.route || input.contentChecked !== true || input.handoffChecked !== true) {
      reject('Revisa la versión aprobada y los materiales de entrega antes de guardar.');
    }
    const missingFormats = missingDeliveryLogoFormats(record);
    if (missingFormats.length) {
      reject('Guarda el logo en ' + missingFormats.join(' y ') + ' antes del control de calidad.');
    }
    if (finalDeliveryRequirements(record).pdf && !record.finalDelivery?.pdf) {
      reject('Genera o adjunta el PDF de propuestas antes del control de calidad.');
    }
    const html = cleanProjectHtml(record.published.html);
    const files = finalDeliveryFiles(record).map(cleanDeliveryFile);
    reviewReferences(html, files);
    if (new Set(files.map(file => file.name.toLowerCase())).size !== files.length) {
      reject('Dos archivos de entrega tienen el mismo nombre. Guarda archivos con nombres distintos.');
    }
    record.published.html = html;
    if (record.finalDelivery) {
      record.finalDelivery = {
        pdf: record.finalDelivery.pdf ? files[0] : undefined,
        logos: files.slice(record.finalDelivery.pdf ? 1 : 0),
      };
    }
    record.deliveryQuality = { version: input.version, route: input.route, at: new Date().toISOString(), automaticReferenceCheck: true,
      fallbackReady: record.plan !== 'Shopify Inicial' && input.fallbackReady === true };
  } else if (['shopify-invite', 'shopify-resume', 'shopify-accept', 'shopify-deliver'].includes(input.action)) {
    const shop = shopifyTransfer(record);
    if (record.stage !== 'approved' || !shop) reject('La transferencia de Shopify no está disponible.');
    if (admin && input.action === 'shopify-invite' && ['not-sent', 'expired'].includes(shop.status)) {
      const now = new Date();
      const { status, ...previous } = shop;
      record.shopifyTransfer = { ...previous, sentAt: now.toISOString(),
        expiresAt: new Date(now.getTime() + 7 * 86400000).toISOString(), requestedAt: null };
      queueTestEmail(record, 'shopify-invite:' + record.shopifyTransfer.sentAt, 'shopify-invitacion-demo',
        'Tu tienda está lista para transferirse', { at: record.shopifyTransfer.sentAt });
    } else if (!admin && input.action === 'shopify-resume' && shop.status === 'expired') {
      record.shopifyTransfer.requestedAt ||= new Date().toISOString();
    } else if (admin && input.action === 'shopify-accept' && ['pending', 'expired'].includes(shop.status) && input.verified === true) {
      record.shopifyTransfer.acceptedAt = new Date().toISOString();
    } else if (admin && input.action === 'shopify-deliver' && shop.status === 'accepted' && input.verified === true) {
      await startDelivery(orderFolio(row.id), record);
    } else reject('La acción de Shopify no corresponde al estado de la transferencia.');
  } else if (!admin && input.action === 'support-files') {
    if (!supportAvailable(record.stage, record.supportUntil || (record.deliveredAt && supportDeadline(new Date(record.deliveredAt))))) {
      reject('El plazo para subir contenido ya terminó.');
    }
    if (!validUpload(input.files, record.files) || typeof input.notes !== 'string' || input.notes.length > 4000) {
      reject('Revisa los archivos y las indicaciones del envío.', 400);
    }
    const firstIndex = record.files.length;
    record.files.push(...input.files.map(({ name, content }) => ({ name, content, label: 'Contenido de soporte' })));
    (record.supportSubmissions ||= []).push({ id: randomBytes(12).toString('hex'),
      files: input.files.map((file, index) => firstIndex + index), notes: input.notes.trim(), receivedAt: new Date().toISOString() });
  } else if (admin && input.action === 'support-access') {
    const submission = record.supportSubmissions?.find(item => item.id === input.id);
    if (record.stage !== 'delivered' || !submission || submission.closedAt || submission.accessRequestedAt) {
      reject('El envío no admite otra solicitud de acceso.');
    }
    submission.accessRequestedAt = new Date().toISOString();
    queueTestEmail(record, 'support-access:' + submission.id, 'acceso-soporte', 'Invitación temporal para tu ajuste de soporte',
      { at: submission.accessRequestedAt, params: { envio: record.supportSubmissions.indexOf(submission) + 1 } });
  } else if (admin && input.action === 'close-support') {
    const submission = record.supportSubmissions?.find(item => item.id === input.id);
    if (record.stage !== 'delivered' || !submission || submission.closedAt || input.incorporated !== true) {
      reject('El envío no está pendiente o falta confirmar que fue incorporado.');
    }
    if (submission.accessRequestedAt && input.accessRemoved !== true) reject('Confirma el retiro del acceso temporal antes de cerrar.');
    submission.closedAt = new Date().toISOString();
    if (submission.accessRequestedAt) submission.accessRemovedAt = submission.closedAt;
    queueTestEmail(record, 'support-closed:' + submission.id, 'material-incorporado', 'Ya incorporamos tu contenido pendiente',
      { at: submission.closedAt, params: { envio: record.supportSubmissions.indexOf(submission) + 1 } });
  } else if (!admin && input.action === 'publication-domain') {
    if (record.stage !== 'approved' || record.route !== 'assisted') reject('La publicación asistida no está disponible.');
    const domain = typeof input.domain === 'string' ? input.domain.trim().toLowerCase() : '';
    if (domain.length > 253 || !/^(?:[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?\.)+[a-z]{2,63}$/.test(domain)) {
      reject('Escribe un dominio válido, por ejemplo minegocio.mx.', 400);
    }
    if (record.publicationDomain !== domain) {
      delete record.publicationFormTest;
      delete record.publicationFormCheck;
    }
    record.publicationDomain = domain;
  } else if (!admin && input.action === 'set-publication-form-email') {
    const expected = publicationForm(record);
    if (!expected || !['new', 'review', 'approved'].includes(record.stage)) reject('Este pedido no admite cambios al correo del formulario.');
    const email = typeof input.email === 'string' ? input.email.trim() : '';
    if (!validPublicationEmail(email)) reject('Escribe un correo válido para tu formulario.', 400);
    if (email.toLowerCase() !== expected.email.toLowerCase()) {
      record.publicationFormEmail = email;
      delete record.publicationFormTest;
      delete record.publicationFormCheck;
    }
  } else if (!admin && input.action === 'respond-publication-form-test') {
    const test = record.publicationFormTest;
    if (record.stage !== 'approved' || record.route !== 'assisted' || !test || test.response ||
        test.id !== input.testId || test.version !== record.published?.number) reject('Esta prueba ya no está pendiente de respuesta.');
    if (typeof input.received !== 'boolean') reject('Indica si recibiste el correo de prueba.', 400);
    test.response = input.received ? 'received' : 'missing';
    test.respondedAt = new Date().toISOString();
    if (input.received) {
      record.publicationFormCheck = { version: test.version, url: test.url, type: test.type, email: test.email,
        receivedAt: test.respondedAt, confirmedBy: 'client' };
    }
  } else if (admin && ['record-publication-form', 'request-publication-form-test'].includes(input.action)) {
    if (record.stage !== 'approved' || record.route !== 'assisted' || !record.publicationDomain ||
        record.published?.number !== input.version) reject('La prueba requiere una versión aprobada y un dominio registrado.');
    const expected = publicationForm(record);
    const email = typeof input.email === 'string' ? input.email.trim() : '';
    if (!['Contacto', 'Cotización', 'Cita'].includes(input.type) || (expected && expected.type !== input.type) ||
        !validPublicationEmail(email) ||
        (expected && expected.email.toLowerCase() !== email.toLowerCase()) || input.received !== true) {
      reject('Comprueba el tipo y el correo del formulario. Si falta el correo, pídele al cliente que lo guarde en Mi proyecto.', 400);
    }
    const proof = { version: input.version, url: finalPublicationUrl(record, input.url, reject), type: input.type, email };
    if (input.action === 'request-publication-form-test') {
      delete record.publicationFormCheck;
      record.publicationFormTest = { ...proof, id: randomBytes(16).toString('hex'), sentAt: new Date().toISOString() };
    } else {
      delete record.publicationFormTest;
      record.publicationFormCheck = { ...proof, receivedAt: new Date().toISOString() };
    }
  } else if (admin && input.action === 'confirm-publication') {
    if (record.stage !== 'approved' || record.route !== 'assisted' || !record.publicationDomain
        || record.published?.number !== input.version || input.verified !== true) {
      reject('Confirma el dominio, la versión aprobada y que la página ya abre.');
    }
    const url = finalPublicationUrl(record, input.url, reject);
    const expected = publicationForm(record);
    const check = record.publicationFormCheck;
    if ((expected || check || record.publicationFormTest) && (!check || check.version !== input.version || check.url !== url ||
        (expected && (check.type !== expected.type || (expected.email && check.email.toLowerCase() !== expected.email.toLowerCase()))))) {
      reject('Registra la recepción de la prueba del formulario en esta URL antes de confirmar la publicación.');
    }
    record.publicationUrl = url;
    await startDelivery(orderFolio(row.id), record);
  } else if (admin && input.action === 'confirm-delivery') {
    if (record.stage !== 'approved' || record.route !== 'self' || !record.published || record.published.number !== input.version) {
      reject('La entrega por ZIP requiere una versión aprobada y que el cliente elija publicar por su cuenta.');
    }
    const simulateFailure = input.simulateGuideFailure === true && record.demoWithoutMail === true && /@example\.test$/i.test(record.email);
    await startDelivery(orderFolio(row.id), record, new Date(), simulateFailure);
  } else if (!admin && input.action === 'delivery-route') {
    if (!(record.stage === 'approved' || (open && record.published)) ||
        record.plan === 'Shopify Inicial' || !['self', 'assisted'].includes(input.route)) {
      reject('Esta modalidad de entrega no está disponible.');
    }
    setLandingDeliveryRoute(record, input.route);
  } else if (!open) reject('Este pedido ya no admite cambios de preparación o revisión.');
  else if (!admin && input.action === 'approve') {
    if (!workflowView(row, false).canApprove || record.published.number !== input.version) {
      reject('La versión cambió o tiene ajustes pendientes. Actualiza Mi proyecto antes de aprobar.');
    }
    if (record.plan !== 'Shopify Inicial') {
      const route = input.route ?? record.route;
      if (!['self', 'assisted'].includes(route)) reject('Elige cómo quieres recibir tu landing antes de aprobar.');
      setLandingDeliveryRoute(record, route);
    }
    approveVersion(record, 'explicit');
  } else if (admin && input.action === 'draft') {
    if (typeof input.html !== 'string' || !input.html.trim() || Buffer.byteLength(input.html) > 1024 * 1024) {
      reject('Selecciona un archivo HTML de hasta 1 MiB.', 400);
    }
    record.versionSequence = (record.versionSequence || 0) + 1;
    record.draft = { number: record.versionSequence, html: input.html };
  } else if (admin && input.action === 'publish') {
    if (!record.draft || record.draft.number !== input.version) reject('El borrador cambió. Recarga y revisa la versión actual.');
    if (waitsForMaterials(record) && !record.materialsRegisteredAt) {
      reject('Confirma primero los materiales completos.');
    }
    const firstShopifyProposal = record.plan === 'Shopify Inicial' && !record.published;
    const shopifyScopeNote = firstShopifyProposal && typeof input.shopifyScopeNote === 'string' ? input.shopifyScopeNote.trim() : '';
    if ((firstShopifyProposal && record.shopifyIntegrationRequest && !shopifyScopeNote) || shopifyScopeNote.length > 600) {
      reject('Indica qué se incluye o qué queda fuera de la integración solicitada, en hasta 600 caracteres.', 400);
    }
    if (shopifyScopeNote) reviewReferences(shopifyScopeNote);
    const comment = !record.published && typeof input.proposalComment === 'string' ? input.proposalComment.trim() : '';
    if (comment.length > 1200) reject('Usa hasta 1,200 caracteres para tus comentarios.', 400);
    if (comment) reviewReferences(comment);
    const html = cleanProjectHtml(record.draft.html);
    reviewReferences(html);
    const correction = reviewIssueOpen(record);
    const revised = Boolean(record.published);
    record.published = { ...record.draft, html, sentAt: new Date().toISOString(), ...(comment && { comment }) };
    if (shopifyScopeNote) record.shopifyScopeNote = shopifyScopeNote;
    record.firstProposalSentAt ||= record.published.sentAt;
    record.proposalSentAt = record.published.sentAt;
    if (correction) {
      record.reviewIssue.resolvedAt = record.published.sentAt;
      record.reviewIssue.resolvedVersion = record.published.number;
    }
    delete record.draft;
    record.stage = 'review';
    const template = correction ? 'correccion' : revised ? 'final' : 'propuesta';
    const subject = correction ? 'Ya corregimos tu propuesta final' : revised
      ? (record.plan === 'Shopify Inicial' && (record.adjustments?.length || 0) < 2
        ? 'Tu tienda revisada está lista' : 'Tu propuesta final revisada está lista')
      : record.plan === 'Shopify Inicial' ? 'Tu propuesta de tienda Shopify ya está lista' : 'Tu propuesta de landing ya está lista';
    const key = 'proposal:' + record.published.number;
    queueTestEmail(record, key, template, subject, { at: record.published.sentAt });
    if (shopifyScopeNote) record.testEmailOutbox[key].shopifyScopeNote = shopifyScopeNote;
    if (comment) record.testEmailOutbox[key].proposalComment = comment;
  } else if (admin && input.action === 'request-files') {
    if (record.uploadOpen && record.uploadTicket) return workflowView(row, admin);
    const description = typeof input.description === 'string' ? input.description.trim() : '';
    if (description.length > 500) reject('Describe el archivo solicitado en hasta 500 caracteres.', 400);
    record.uploadTicket = randomBytes(18).toString('base64url');
    if (record.requiresMaterialReview && !record.materialsRegisteredAt) {
      if (!description) reject('Indica el material que falta.', 400);
      if (record.identityProposal === undefined) record.materialsDueAt ||= addBusinessDays(new Date(), 7);
    }
    record.uploadRequest = { description, dueAt: record.materialsDueAt };
    record.uploadOpen = true;
    queueTestEmail(record, 'materials:' + record.uploadTicket, 'material',
      description ? 'Vuelve a adjuntar tu archivo' : 'Sube tus materiales', { params: { carga: record.uploadTicket } });
  } else if (admin && input.action === 'confirm-files') {
    if (!waitsForMaterials(record)) {
      reject('Este pedido no requiere confirmación manual de materiales.');
    }
    if (!record.requiresMaterialReview && !record.files.length) reject('Todavía no se han recibido materiales.');
    startAfterMaterials(record, new Date());
  } else if (!admin && input.action === 'files') {
    if (!canUploadMaterials(record, uploadTicket)) reject('Esta liga de carga ya no está disponible.');
    const files = input.files;
    if (!validUpload(files, record.files)) reject('Revisa los archivos seleccionados.', 400);
    record.files.push(...files.map(({ name, content }) => ({ name, content, label: 'Material enviado por el cliente' })));
    record.uploadOpen = false;
  } else if (!admin && input.action === 'review-materials') {
    if (record.plan !== 'Completa' || record.stage !== 'review' || record.published?.number !== input.version) {
      reject('Esta versión ya no admite archivos de revisión.');
    }
    if (!validUpload(input.files, record.files)) reject('Revisa los archivos seleccionados.', 400);
    record.files.push(...input.files.map(({ name, content }) => ({ name, content, label: 'Material complementario de revisión' })));
  } else if (!admin && input.action === 'adjustments') {
    if (!workflowView(row, false).canRequestChanges || record.published.number !== input.version) {
      reject('La revisión cambió o ya se registró tu ronda de ajustes. Recarga Mi proyecto.');
    }
    if (typeof input.notes !== 'string' || !input.notes.trim() || input.notes.length > 4000) reject('Escribe los ajustes del proyecto.', 400);
    (record.adjustments ||= []).push({ version: input.version, notes: input.notes.trim(), at: new Date().toISOString() });
    queueTestEmail(record, 'adjustments:' + input.version, 'ajustes', 'Recibimos tus ajustes');
  } else if (!admin && input.action === 'report-issue') {
    if (!workflowView(row, false).canReportIssue || record.published.number !== input.version) {
      reject('El reporte no está disponible para esta versión.');
    }
    if (typeof input.notes !== 'string' || !input.notes.trim() || input.notes.length > 4000) reject('Describe el problema encontrado.', 400);
    record.reviewIssue = { version: input.version, notes: input.notes.trim(), at: new Date().toISOString() };
  } else reject('Acción no disponible.', 400);
  const payload = JSON.stringify(record);
  const saved = db.prepare('UPDATE orders SET payload = ?, access_key = ? WHERE id = ? AND payload = ? AND access_key = ?')
    .run(payload, accessKey, row.id, row.payload, row.access_key);
  if (!saved.changes) reject('El pedido cambió mientras se guardaba. Actualiza Seguimiento e intenta de nuevo.');
  if (accessKey !== row.access_key) {
    db.prepare('DELETE FROM project_login_attempts WHERE order_id = ?').run(row.id);
    db.prepare('DELETE FROM project_sessions WHERE order_id = ?').run(row.id);
  }
  return workflowView({ ...row, access_key: accessKey, payload }, admin, uploadTicket);
}

async function startStripeCheckout(request, response) {
  if (!permitsRequestOrigin(request) || !request.headers['content-type']?.startsWith('application/json')) {
    return json(response, 403, { error: 'Solicitud no autorizada.' });
  }
  const quote = await body(request);
  validateOrder(quote);
  if (quote.demoWithoutMail === true && !/@example\.test$/i.test(quote.email)) {
    return json(response, 400, { error: 'Usa un correo ficticio terminado en @example.test para la prueba sin envíos.' });
  }
  if (quote.plan === 'Shopify Inicial') {
    if (quote.shopifyScope?.integration === 'integracion') {
      return json(response, 400, { error: 'Shopify Inicial no incluye apps de terceros, conexiones por API ni automatizaciones. Inicia una cotización actualizada.' });
    }
    if (typeof quote.shopifyProductsDescription !== 'string' || !quote.shopifyProductsDescription.trim() ||
        quote.shopifyProductsDescription.length > 500) {
      return json(response, 400, { error: 'Describe los productos que quieres vender en hasta 500 caracteres.' });
    }
    if (!Array.isArray(quote.shopifyScope?.payments) || !quote.shopifyScope.payments.length ||
        quote.shopifyScope.payments.some(method => !['tarjeta', 'transferencia', 'paypal'].includes(method))) {
      return json(response, 400, { error: 'Selecciona los medios de pago estándar que quieres ofrecer.' });
    }
    if (typeof quote.shopifyPublicEmail !== 'string' || quote.shopifyPublicEmail.length > 160 ||
        !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(quote.shopifyPublicEmail)) {
      return json(response, 400, { error: 'Indica un correo público de atención válido.' });
    }
    if (!['adjunto', 'despues'].includes(quote.shopifyPolicyChoice) ||
        (quote.shopifyPolicyChoice === 'adjunto' && !quote.files?.some(file =>
          file.label === 'Aviso y políticas de la tienda' && /\.(pdf|docx|txt)$/i.test(file.name)))) {
      return json(response, 400, { error: 'Adjunta tus avisos y políticas o confirma que los agregarás directamente en Shopify.' });
    }
    const mode = quote.shopifyScope?.shipping;
    if (['nacional', 'ambos'].includes(mode)) {
      const { city, state, postalCode } = quote.shopifyShippingOrigin || {};
      if (typeof city !== 'string' || !city.trim() || city.length > 100 ||
          typeof state !== 'string' || !state.trim() || state.length > 80 ||
          typeof postalCode !== 'string' || !/^\d{5}$/.test(postalCode)) {
        return json(response, 400, { error: 'Indica municipio o alcaldía, estado y código postal de origen.' });
      }
    }
    const requiredDetails = [
      ...(['nacional', 'ambos'].includes(mode) ? ['Origen del envío', 'Zonas de entrega', 'Tarifa de envío', 'Tiempo estimado de entrega'] : []),
      ...(['recoger', 'ambos'].includes(mode) ? ['Domicilio de recogida', 'Horario e instrucciones de recogida'] : []),
    ];
    const details = new Map((Array.isArray(quote.quoteDetails) ? quote.quoteDetails : [])
      .filter(row => Array.isArray(row) && typeof row[0] === 'string' && typeof row[1] === 'string'));
    if (!requiredDetails.length || requiredDetails.some(label => !details.get(label)?.trim())) {
      return json(response, 400, { error: 'Completa los datos de envío o recogida local en Operación antes de pagar.' });
    }
    try { validateShopifyQuote(quote); }
    catch (error) { return json(response, 400, { error: error.message }); }
  }
  if (!Number.isFinite(Date.parse(quote.termsAcceptedAt))) {
    return json(response, 400, { error: 'Confirma los términos antes de iniciar el pago.' });
  }
  const terms = currentTerms();
  if (quote.termsVersion !== terms.version) {
    return json(response, 409, { error: 'Los términos cambiaron. Recarga la cotización y vuelve a aceptarlos.' });
  }
  const payload = JSON.stringify({ ...quote, acceptedTerms: terms });
  const baseCents = orderBaseCents(quote);
  db.prepare(`INSERT INTO stripe_test_checkouts (receipt, payment_key, payload, base_cents, tax_cents, created_at)
    VALUES (?, ?, ?, ?, ?, ?) ON CONFLICT(payment_key) DO NOTHING`)
    .run(randomBytes(24).toString('base64url'), quote.paymentKey, payload, baseCents, Math.round(baseCents * .16), Date.now());
  const pending = db.prepare('SELECT * FROM stripe_test_checkouts WHERE payment_key = ?').get(quote.paymentKey);
  if (pending.payload !== payload) return json(response, 409, { error: 'La cotización de este intento cambió.' });
  const url = '/pago-stripe.html?pedido=' + pending.receipt;
  if (pending.order_id || (pending.session_id && !pending.checkout_url)) return json(response, 200, { url });
  if (pending.checkout_url) return json(response, 409, { error: 'Este intento de pago corresponde a una sesión previa. Inicia una cotización nueva.' });
  if (!/^pk_test_/.test(stripeTestPublicKey || '')) return json(response, 503, { error: 'El formulario de pago de prueba aún no está configurado.' });
  const session = await createStripeTestSession({ key: stripeTestKey,
    intent: pending.receipt, quote, totalCents: pending.base_cents + pending.tax_cents, spei: stripeTestSpei, origin: previewOrigin });
  db.prepare('UPDATE stripe_test_checkouts SET session_id = ? WHERE receipt = ?').run(session.id, pending.receipt);
  return json(response, 201, { url });
}

function reconcileStripeRefund(event) {
  const refund = event.data?.object;
  const status = refund?.status;
  if (refund?.object !== 'refund' || refund.currency !== 'mxn' ||
      !/^(?:re|pyr)_[a-z0-9]+$/i.test(refund.id || '') ||
      !/^pi_[a-z0-9]+$/i.test(refund.payment_intent || '') ||
      !Number.isSafeInteger(refund.amount) || refund.amount <= 0 ||
      !['pending', 'requires_action', 'succeeded', 'failed', 'canceled'].includes(status) ||
      !Number.isSafeInteger(event.created) || !Number.isFinite(new Date(event.created * 1000).getTime())) return;
  const rows = db.prepare(`SELECT * FROM orders
    WHERE json_extract(payload, '$.paymentSource') = 'stripe-test'
      AND json_extract(payload, '$.paymentReference') = ? LIMIT 2`).all(refund.payment_intent);
  if (rows.length !== 1) return;
  const [row] = rows;
  const record = JSON.parse(row.payload);
  const cancellation = record.cancellation;
  if (!cancellation?.approvedAt || cancellation.amountCents !== refund.amount ||
      cancellation.refundedAt || (cancellation.reference && cancellation.reference !== refund.id &&
        !['failed', 'canceled'].includes(cancellation.stripeRefundStatus)) ||
      (cancellation.stripeRefundEventAt > event.created) ||
      (cancellation.reference === refund.id && cancellation.stripeRefundStatus === status)) return;
  const at = new Date(event.created * 1000).toISOString();
  cancellation.reference = refund.id;
  cancellation.submittedAt ||= at;
  cancellation.stripeRefundStatus = status;
  cancellation.stripeRefundEventAt = event.created;
  if (status === 'succeeded') cancellation.refundedAt = at;
  db.prepare('UPDATE orders SET payload = ? WHERE id = ? AND payload = ?')
    .run(JSON.stringify(record), row.id, row.payload);
}

async function receiveStripeTestWebhook(request, response) {
  const raw = await readRequestBytes(request, 1024 * 1024);
  return applyStripeTestEvent(signedStripeEvent(raw, request.headers['stripe-signature'], stripeTestSecret), response);
}

function applyStripeTestEvent(event, response, withoutMail = false) {
  if (!event || event.livemode !== false) return json(response, 400, { error: 'Evento de prueba no autorizado.' });
  if (['refund.created', 'refund.updated', 'refund.failed'].includes(event.type)) {
    reconcileStripeRefund(event);
    return json(response, 200, { received: true });
  }
  const session = event.data?.object;
  const pendingSpei = event.type === 'checkout.session.completed' && session?.payment_status === 'unpaid' &&
    session.payment_method_types?.includes('customer_balance');
  if (!pendingSpei && (!['checkout.session.completed', 'checkout.session.async_payment_succeeded'].includes(event.type) ||
      session?.payment_status !== 'paid')) return json(response, 200, { received: true });
  const pending = typeof session.client_reference_id === 'string' &&
    db.prepare('SELECT * FROM stripe_test_checkouts WHERE receipt = ?').get(session.client_reference_id);
  if (!pending) return json(response, 200, { received: true });
  if (!session.id?.startsWith('cs_test_') || (pending.session_id && pending.session_id !== session.id) ||
      session.currency !== 'mxn' || session.amount_total !== pending.base_cents + pending.tax_cents ||
      typeof session.payment_intent !== 'string' || !session.payment_intent.startsWith('pi_') ||
      !Number.isSafeInteger(event.created) || !Number.isFinite(new Date(event.created * 1000).getTime())) {
    return json(response, 409, { error: 'El pago no coincide con el pedido.' });
  }
  if (pendingSpei) {
    const notice = { ...JSON.parse(pending.payload), testEmailOutbox: {} };
    queueTestEmail(notice, 'spei-pending', 'spei-pending', 'Recibimos tu pedido. Tu transferencia está pendiente');
    const email = notice.testEmailOutbox['spei-pending'];
    email.checkoutReceipt = pending.receipt;
    email.checkoutReference = 'SPEI-' + createHash('sha256').update(pending.receipt).digest('hex').slice(0, 10).toUpperCase();
    email.checkoutTotalCents = pending.base_cents + pending.tax_cents;
    db.prepare('UPDATE stripe_test_checkouts SET pending_notice = ? WHERE receipt = ? AND pending_notice IS NULL AND order_id IS NULL')
      .run(JSON.stringify(email), pending.receipt);
    return json(response, 200, { received: true });
  }
  if (!pending.order_id) {
    db.exec('BEGIN IMMEDIATE');
    try {
      const quote = JSON.parse(pending.payload);
      const { row } = createOrder(quote, false, {
        acceptedTerms: quote.acceptedTerms,
        baseCents: pending.base_cents, taxCents: pending.tax_cents, reference: session.payment_intent,
        spei: event.type === 'checkout.session.async_payment_succeeded' && session.payment_method_types?.includes('customer_balance'),
        paidAt: new Date(event.created * 1000).toISOString(),
      }, withoutMail || (quote.demoWithoutMail === true && /@example\.test$/i.test(quote.email)));
      db.prepare('UPDATE stripe_test_checkouts SET order_id = ?, session_id = ? WHERE receipt = ?')
        .run(row.id, session.id, pending.receipt);
      db.exec('COMMIT');
    } catch (error) {
      db.exec('ROLLBACK');
      throw error;
    }
  }
  return json(response, 200, { received: true });
}

const server = createServer(async (request, response) => {
  try {
    response.setHeader('Referrer-Policy', 'no-referrer');
    response.setHeader('X-Content-Type-Options', 'nosniff');
    response.setHeader('X-Frame-Options', 'SAMEORIGIN');
    response.setHeader('Permissions-Policy', 'camera=(), microphone=(), geolocation=()');
    response.setHeader('Content-Security-Policy', "frame-ancestors 'self'; object-src 'none'; base-uri 'self'; form-action 'self'");
    if (previewOrigin) response.setHeader('Strict-Transport-Security', 'max-age=15552000');
    const port = server.address().port;
    const url = new URL(request.url, 'http://localhost');
    const route = url.pathname;
    if (request.method === 'GET' && route === '/healthz') {
      db.prepare('SELECT 1 FROM orders LIMIT 1').get();
      return json(response, 200, { status: 'ok' });
    }
    const allowedHosts = previewOrigin ? [previewOrigin.host] : ['127.0.0.1:' + port, 'localhost:' + port];
    if (accessConfig) allowedHosts.push(accessConfig.host);
    if (!allowedHosts.includes(request.headers.host)) {
      return json(response, 403, { error: 'Usa la dirección autorizada de Tu Landing.' });
    }
    if (request.method === 'POST' && route === '/api/stripe-test/webhook' && stripeTestEnabled) {
      return await receiveStripeTestWebhook(request, response);
    }
    const admin = protectedAdminRoute(route);
    const authenticatedAdmin = await isAdmin(request);
    const onAdminOrigin = accessConfig?.host === request.headers.host;
    if ((admin || onAdminOrigin) && !authenticatedAdmin) {
      if (!accessConfig) response.setHeader('WWW-Authenticate', 'Basic realm="Tu Landing local"');
      return json(response, 401, { error: 'Acceso de administración requerido.' });
    }
    const pageMetadata = '<meta name="tulanding-local-backend" content="enabled">' +
      (['/index.html', '/', '/cotizar-shopify.html'].includes(route) ? '<meta name="tulanding-terms-version" content="' + currentTerms().version + '">' : '') +
      (onAdminOrigin && previewOrigin ? '<meta name="tulanding-project-origin" content="' + previewOrigin.origin + '">' : '') +
      (onAdminOrigin ? '<meta name="tulanding-admin-access" content="enabled">' : '');
    if (previewAuth && !authenticatedAdmin && !matchesAuthorization(request, previewAuth)) {
      response.setHeader('WWW-Authenticate', 'Basic realm="Tu Landing pruebas"');
      return json(response, 401, { error: 'Acceso a la vista de pruebas requerido.' });
    }
    if (request.method === 'GET' && url.searchParams.has('access') &&
        (route === '/proyecto-local' || /^\/api\/project(?:\/billing|\/workflow(?:\/(?:preview|zip|guide(?:\.pdf)?|delivery-file))?)?$/.test(route))) {
      return acceptLegacyProjectLink(request, response, url);
    }
    if (stripeTestEnabled && request.method === 'POST' && route === '/api/stripe-test/checkout') {
      return await startStripeCheckout(request, response);
    }
    if (stripeTestEnabled && request.method === 'GET' && route === '/api/stripe-test/session') {
      const pending = db.prepare('SELECT * FROM stripe_test_checkouts WHERE receipt = ?').get(url.searchParams.get('pedido') || '');
      if (!pending) return json(response, 404, { error: 'Pedido de prueba no encontrado.' });
      const quote = JSON.parse(pending.payload);
      const details = { plan: quote.plan, subtotal: pending.base_cents, tax: pending.tax_cents };
      if (pending.order_id || pending.checkout_url) return json(response, 200, { ...details, status: 'confirmation' });
      if (!pending.session_id || !/^pk_test_/.test(stripeTestPublicKey || '')) {
        return json(response, 503, { error: 'El formulario de pago de prueba no está disponible.' });
      }
      const session = await retrieveStripeTestSession(stripeTestKey, pending.session_id);
      if (session.status === 'expired') return json(response, 410, { error: 'Esta sesión venció. Regresa al cotizador para iniciar un nuevo intento.' });
      const speiAvailable = session.payment_method_types?.includes('customer_balance') === true;
      if (session.status === 'complete') {
        const speiPending = speiAvailable && session.payment_status === 'unpaid';
        const instructions = session.payment_intent?.next_action?.display_bank_transfer_instructions?.hosted_instructions_url;
        const link = typeof instructions === 'string' && URL.canParse(instructions) ? new URL(instructions) : null;
        const instructionsUrl = speiPending && link?.protocol === 'https:' && !link.username && !link.password &&
          link.hostname.endsWith('.stripe.com') ? link.href : null;
        return json(response, 200, { ...details, status: 'confirmation', speiPending, instructionsUrl });
      }
      if (session.status !== 'open' || !session.client_secret?.startsWith(pending.session_id + '_secret_')) {
        return json(response, 502, { error: 'No se pudo cargar el formulario de pago. Intenta de nuevo.' });
      }
      return json(response, 200, { ...details, status: 'open', key: stripeTestPublicKey, clientSecret: session.client_secret, speiAvailable });
    }
    if (request.method === 'GET' && route === '/api/stripe-test/status') {
      const pending = db.prepare('SELECT order_id FROM stripe_test_checkouts WHERE receipt = ?').get(url.searchParams.get('pedido') || '');
      if (!pending) return json(response, 404, { error: 'Pedido de prueba no encontrado.' });
      if (!pending.order_id) return json(response, 200, { status: 'pending' });
      const item = project(db.prepare('SELECT * FROM orders WHERE id = ?').get(pending.order_id));
      return json(response, 200, { status: 'paid', folio: item.folio, access: item.customerAccessKey, total: item.total });
    }
    if (request.method === 'POST' && ['/api/demo/payments', '/api/admin/manual-orders'].includes(route)) {
      const approvedOrigin = permitsRequestOrigin(request);
      const sameOriginSimulation = route === '/api/demo/payments' &&
        request.headers['sec-fetch-site'] === 'same-origin' &&
        (!request.headers.origin || request.headers.origin === 'null');
      if (!approvedOrigin && !sameOriginSimulation) {
        return json(response, 403, { error: 'Origen no autorizado.' });
      }
      if (!request.headers['content-type']?.startsWith('application/json')) return json(response, 415, { error: 'Se requiere JSON.' });
      const input = await body(request);
      const withoutMail = route === '/api/demo/payments' && ['Shopify Inicial', 'Completa', 'Esencial'].includes(input.plan) && input.demoWithoutMail === true;
      if (!approvedOrigin && !withoutMail) return json(response, 403, { error: 'Origen no autorizado.' });
      const { row, created } = createOrder(input, admin, undefined, withoutMail || (admin && input.demoWithoutMail === true));
      return json(response, created ? 201 : 200, project(row));
    }
    if (request.method === 'POST' && route === '/api/admin/demo-orders') {
      if (!permitsRequestOrigin(request)) {
        return json(response, 403, { error: 'Origen no autorizado.' });
      }
      if (!request.headers['content-type']?.startsWith('application/json')) return json(response, 415, { error: 'Se requiere JSON.' });
      const { paymentKey, scenario } = await body(request);
      if (scenario === 'stripe-replay') {
        const terms = currentTerms();
        const quote = { paymentKey, client: 'Estudio Delta · Reenvío Stripe QA', email: 'delta@example.test',
          plan: 'Esencial', acceptedTerms: terms, termsVersion: terms.version, termsAcceptedAt: new Date().toISOString() };
        validateOrder(quote);
        const base = prices.Esencial;
        const tax = Math.round(base * .16);
        const receipt = randomBytes(24).toString('base64url');
        const sessionId = 'cs_test_qa_' + receipt;
        db.prepare(`INSERT INTO stripe_test_checkouts (receipt, payment_key, payload, base_cents, tax_cents, created_at, session_id)
          VALUES (?, ?, ?, ?, ?, ?, ?)`).run(receipt, paymentKey, JSON.stringify(quote), base, tax, Date.now(), sessionId);
        const created = Math.floor(Date.now() / 1000);
        const raw = Buffer.from(JSON.stringify({ id: 'evt_qa_' + receipt, livemode: false,
          type: 'checkout.session.completed', created, data: { object: {
            id: sessionId, client_reference_id: receipt, payment_status: 'paid', currency: 'mxn',
            amount_total: base + tax, payment_intent: 'pi_qa_' + receipt,
          } } }));
        const secret = randomBytes(32);
        const signature = 't=' + created + ',v1=' + createHmac('sha256', secret).update(created + '.').update(raw).digest('hex');
        const lookup = () => db.prepare('SELECT * FROM orders WHERE payment_key = ?').all('stripe-test:' + paymentKey);
        let status;
        const sink = { writeHead(code) { status = code; }, end() {} };
        const attempts = [];
        for (let attempt = 0; attempt < 2; attempt += 1) {
          applyStripeTestEvent(signedStripeEvent(raw, signature, secret), sink, true);
          const rows = lookup();
          const record = rows[0] && JSON.parse(rows[0].payload);
          const notices = Object.values(record?.testEmailOutbox || {});
          attempts.push({ status, orders: rows.length, folio: rows[0] && project(rows[0]).folio,
            notices: notices.length, deliveries: notices.filter(item => item.delivery).length });
        }
        const [first, replay] = attempts;
        const passed = first.status === 200 && first.orders === 1 && first.notices === 1 && first.deliveries === 0 &&
          JSON.stringify(first) === JSON.stringify(replay);
        return json(response, passed ? 200 : 500, { ...project(lookup()[0]), attempts });
      }
      if (['cancellation-100', 'cancellation-50', 'cancellation-0'].includes(scenario)) {
        const percent = Number(scenario.split('-')[1]);
        const manual = percent === 100;
        const second = Math.floor(Date.now() / 1000) * 1000 - 60000;
        const { row, created } = createOrder({
          paymentKey, client: 'Cancelación ' + percent + ' % · Prueba', email: 'cancelacion@example.com',
          plan: 'Esencial', paidAt: new Date(second + 600).toISOString(), totalCents: 347884, files: [],
          quoteDetails: [['Origen', 'Pedido ficticio para simular cancelación sin pago ni correo']],
        }, manual, undefined, true);
        return json(response, created ? 201 : 200, project(row));
      }
      if (scenario === 'shopify-identity' || scenario === 'shopify-shipping') {
        const shippingSample = scenario === 'shopify-shipping';
        const { row, created } = createOrder({
          paymentKey, client: shippingSample ? 'Óptica Horizonte · Envío y recogida QA' : 'Óptica Horizonte · Prueba',
          email: 'optica@example.com', plan: 'Shopify Inicial',
          termsAcceptedAt: new Date().toISOString(), termsVersion: currentTerms().version,
          quoteDetails: [
            ['Origen', 'Pedido ficticio · Pago simulado sin envío de correo'],
            ['Productos validados', '2'], ['Colecciones validadas', '2'],
            ...(shippingSample ? [
              ['¿Cómo entregarás tus productos?', 'Envío nacional y recogida local'],
              ['Origen del envío', 'Calle de Ejemplo 10, Cuauhtémoc, CDMX, 06000'],
              ['Zonas de entrega', 'Ciudad de México y resto de México'],
              ['Tarifa de envío', 'CDMX $85 MXN · Resto de México $120 MXN'],
              ['Tiempo estimado de entrega', '3 a 5 días hábiles'],
              ['Domicilio de recogida', 'Calle de Ejemplo 20, Cuauhtémoc, CDMX, 06000'],
              ['Horario e instrucciones de recogida', 'Lunes a viernes de 10:00 a 18:00. Presenta tu número de pedido.'],
            ] : [['Propuestas de identidad incluidas', 'Hasta tres ideas de dominio sujetas a disponibilidad · Un concepto visual de logo · Una paleta de colores con códigos HEX']]),
          ],
          files: [],
        }, false, undefined, true);
        return json(response, created ? 201 : 200, project(row));
      }
      const noticeFailureSample = scenario === 'delivery-notice-failure';
      const guideFailureSample = scenario === 'guide-failure';
      const zipSample = guideFailureSample || noticeFailureSample;
      const acceptedScopeSample = scenario === 'accepted-scope';
      const fullIdentitySample = scenario === 'full-identity-expiry';
      const identitySample = scenario === 'identity-expiry' || fullIdentitySample;
      let { row, created } = createOrder({
        ...(acceptedScopeSample && { termsAcceptedAt: new Date().toISOString(), termsVersion: currentTerms().version }),
        paymentKey, client: noticeFailureSample ? 'Estudio Aviso QA' : acceptedScopeSample ? 'Estudio de Identidad QA' : identitySample ? 'Estudio Brújula · Identidad QA' : 'Estudio Brújula QA',
        email: noticeFailureSample ? 'aviso-qa@example.test' : guideFailureSample ? 'guia-qa@example.test' : 'brujula@example.com', plan: identitySample || acceptedScopeSample ? 'Completa' : 'Esencial',
        quoteDetails: [['Origen', 'Cotización de ejemplo · Pago simulado desde el administrador'], ['Secciones', '3'],
          ['Secciones elegidas', 'Portada · Servicios · Proyectos'], ['Objetivo', 'Agendar citas'],
          ['Correo del formulario', 'Lo indicaré después'],
          ...(acceptedScopeSample ? [['Propuestas solicitadas', 'Diseño de la landing · Concepto de logo · Paleta de colores']] : []),
          ...(identitySample ? [['Propuestas solicitadas', fullIdentitySample
            ? 'Concepto de logo · Paleta de colores · Ideas de dominio' : 'Concepto de logo']] : []),
          ['Giro', 'Diseño y producción de cerámica'], ['Público', 'Marcas, comercios y personas que buscan piezas de cerámica a medida'],
          ['Estilo', 'Minimalista'], ['Dominio actual', 'estudio-brujula.example'], ['Color principal', '#4637F0'],
          ['Medios de contacto', 'Enlace al correo'], ['Correo que quieres publicar', 'brujula@example.com'],
          ['Idea general', 'Presentar el trabajo de un estudio ficticio de cerámica, explicar cómo se encargan las piezas a medida y permitir que los clientes consulten por correo.']],
        sectionCopy: [
          ['Sección 1 (Portada)', 'Estudio Brújula diseña y produce piezas de cerámica para el hogar, comercios y proyectos especiales. Cuéntanos por correo qué pieza buscas y cómo piensas utilizarla.'],
          ['Sección 2 (Servicios)', 'Diseñamos piezas de cerámica por encargo, preparamos series pequeñas y asesoramos a marcas que necesitan definir un estilo, un acabado o una combinación de colores.'],
          ['Sección 3 (Proyectos)', 'En nuestro portafolio de ejemplo mostramos series de tazas, platos y objetos decorativos. Cada colección explica el uso de las piezas y los materiales elegidos.'],
        ],
        files: [
          { name: 'logo-brujula-qa.svg', label: 'Logo',
            content: Buffer.from('<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 80 80"><rect width="80" height="80" rx="16" fill="#4637f0"/><path fill="white" d="m51 24-7 20-20 7 7-20z"/></svg>').toString('base64') },
          { name: 'notas-del-cliente-qa.txt', label: 'Contenido del cliente',
            content: Buffer.from('Folleto ficticio de Estudio Brújula. Destacar cerámica a medida, series pequeñas y contacto por correo.').toString('base64') },
        ],
      }, false, undefined, identitySample || acceptedScopeSample || zipSample);
      if ((identitySample || zipSample) && created) {
        const record = JSON.parse(row.payload);
        const approvedAt = new Date(Date.now() - (zipSample ? 0 : 14 * 86400000)).toISOString();
        Object.assign(record, {
          stage: 'approved', route: zipSample ? 'self' : 'assisted', approvedAt,
          ...(noticeFailureSample && { demoDeliveryNotice: true }), approvalMethod: 'client',
          proposalSentAt: approvedAt, firstProposalSentAt: approvedAt,
          published: { number: 1, sentAt: approvedAt, html: '<!doctype html><html lang="es"><meta charset="utf-8"><title>Estudio Brújula QA</title><main><h1>Estudio Brújula</h1><p>Landing ficticia para probar la entrega de identidad.</p></main></html>' },
        });
        const payload = JSON.stringify(record);
        db.prepare('UPDATE orders SET payload = ? WHERE id = ?').run(payload, row.id);
        row = { ...row, payload };
      }
      return json(response, created ? 201 : 200, project(row));
    }
    if (request.method === 'GET' && route === '/api/admin/orders') {
      return json(response, 200, db.prepare('SELECT * FROM orders ORDER BY id DESC').all().map(row => project(row, true)));
    }
    if (request.method === 'POST' && route === '/api/admin/orders/details') {
      if (!permitsRequestOrigin(request)) {
        return json(response, 403, { error: 'Origen no autorizado.' });
      }
      if (!request.headers['content-type']?.startsWith('application/json')) return json(response, 415, { error: 'Se requiere JSON.' });
      const input = await body(request);
      const row = lookupWorkflow(url, true);
      if (!row) return json(response, 404, { error: 'Proyecto no encontrado.' });
      return json(response, 200, editOrderDetails(row, input));
    }
    if (request.method === 'POST' && ['/api/project/login', '/api/project/session', '/api/project/logout'].includes(route)) {
      if (!permitsRequestOrigin(request)) return json(response, 403, { error: 'Origen no autorizado.' });
      if (!request.headers['content-type']?.startsWith('application/json')) return json(response, 415, { error: 'Se requiere JSON.' });
      const input = await body(request, 2048);
      if (route.endsWith('/login')) return openProjectWithCode(request, response, input);
      if (route.endsWith('/logout')) {
        const folio = /^TL-L(\d{4,12})$/.exec(String(input?.folio ?? ''));
        if (!folio) return json(response, 400, { error: 'Folio no válido.' });
        const id = Number(folio[1]);
        const token = projectCookie(request, id);
        if (token) db.prepare('DELETE FROM project_sessions WHERE order_id = ? AND token_hash = ?').run(id, projectSessionHash(token));
        setProjectCookie(response, id, '', 0);
        return json(response, 200, { closed: true });
      }
      const row = projectEntryOrder(input?.access);
      if (!row || clientAccessExpired(row)) return unavailableProject(response, row);
      mintProjectSession(request, response, row);
      return json(response, 200, { url: projectSessionUrl(row.id, input.carga) });
    }
    if (request.method === 'GET' && route === '/api/project/billing') {
      const row = lookupWorkflow(url, false, request);
      if (!row) return json(response, 404, { error: 'Pedido no disponible para facturación.' });
      if (clientAccessExpired(row)) return unavailableProject(response, row);
      const { folio, client, plan, total, paidDemo } = project(row);
      if (!paidDemo) return json(response, 404, { error: 'Pedido no disponible para facturación.' });
      return json(response, 200, { folio, client, plan, total });
    }
    if (['/api/admin/workflow', '/api/project/workflow', '/api/admin/workflow/preview', '/api/project/workflow/preview',
      '/api/admin/workflow/file', '/api/admin/workflow/delivery-file', '/api/admin/workflow/zip', '/api/admin/workflow/guide.pdf',
      '/api/project/workflow/zip', '/api/project/workflow/guide',
      '/api/project/workflow/guide.pdf', '/api/project/workflow/delivery-file'].includes(route)) {
      let row = lookupWorkflow(url, admin, request);
      if (!row || (!admin && clientAccessExpired(row))) {
        const recovery = !admin && request.method === 'GET' && !route.endsWith('/workflow') &&
          request.headers['sec-fetch-mode'] === 'navigate'
          ? '/proyecto-local?' + new URLSearchParams({ folio: url.searchParams.get('folio') || '' }) : '';
        return unavailableProject(response, row, recovery);
      }
      const previewMode = url.searchParams.get('vistaEntrega');
      const supportClosedPreview = previewMode === 'soporte-cerrado';
      if (previewMode !== null) {
        if (!admin || request.method !== 'GET' || !['vencimiento', 'soporte-cerrado'].includes(previewMode)) {
          return json(response, 403, { error: 'Vista previa de solo lectura.' });
        }
        if (supportClosedPreview) {
          const record = JSON.parse(row.payload);
          if (record.stage !== 'delivered' || record.cancellation?.approvedAt) {
            return json(response, 409, { error: 'La simulación requiere una entrega confirmada.' });
          }
        } else {
          row = previewExpiredDelivery(row);
          if (!row) return json(response, 409, { error: 'La simulación requiere una landing aprobada con formulario.' });
        }
      }
      if (request.method === 'POST' && route.endsWith('/workflow')) {
        if (!request.headers['content-type']?.startsWith('application/json') ||
            !permitsRequestOrigin(request)) {
          return json(response, 403, { error: 'Solicitud no autorizada.' });
        }
        const input = await body(request);
        const current = lookupWorkflow(url, admin, request);
        if (!current || (!admin && clientAccessExpired(current))) return unavailableProject(response, current);
        const settled = await settleDeadlines(current);
        try {
          return json(response, 200, await updateWorkflow(settled, input, admin, url.searchParams.get('carga') || ''));
        } catch (error) {
          if (error.deliveryFailure) rememberDeliveryFailure(settled, error.deliveryFailure);
          throw error;
        }
      }
      if (request.method === 'GET' && route.endsWith('/workflow')) {
        return json(response, 200, workflowView(row, admin && !supportClosedPreview, url.searchParams.get('carga') || '', supportClosedPreview));
      }
      const record = JSON.parse(row.payload);
      if (request.method === 'GET' && route.endsWith('/delivery-file')) {
        const index = url.searchParams.get('index');
        let file = (admin || record.stage === 'delivered') && /^\d+$/.test(index || '') && finalDeliveryFiles(record)[Number(index)];
        if (!file) return json(response, 404, { error: 'Archivo de entrega no disponible.' });
        if (!admin) {
          file = cleanDeliveryFile(file, Number(index));
          if (flaggedDeliveryAssets('', [file]).length) return json(response, 409, { error: 'Archivo pendiente de verificación. Contacta a Tu Landing.' });
        }
        response.writeHead(200, { 'Content-Type': 'application/octet-stream',
          'Content-Disposition': "attachment; filename*=UTF-8''" + encodeURIComponent(file.name),
          'Cache-Control': 'no-store', 'X-Content-Type-Options': 'nosniff' });
        return response.end(Buffer.from(file.content, 'base64'));
      }
      if (request.method === 'GET' && ['/api/admin/workflow/zip', '/api/admin/workflow/guide.pdf', '/api/project/workflow/zip',
        '/api/project/workflow/guide', '/api/project/workflow/guide.pdf'].includes(route)) {
        const pdfOnly = route.endsWith('.pdf');
        const previewZip = admin && record.stage === 'approved' && record.plan !== 'Shopify Inicial';
        if (!record.published || (!previewZip && (record.stage !== 'delivered' ||
            (pdfOnly ? !['self', 'assisted', 'shopify'].includes(record.route) : record.route !== 'self')))) {
          return json(response, 404, { error: 'La entrega todavía no está disponible.' });
        }
        const { folio } = project(row);
        const guide = buildDeliveryGuide(folio, record.published.number);
        const zip = route.endsWith('/zip');
        const pdfName = folio + '-Guia-de-entrega.pdf';
        const pdf = (zip || pdfOnly) && (record.deliveryGuidePdf && !previewZip
          ? Buffer.from(record.deliveryGuidePdf, 'base64')
          : await deliveryGuidePdf(folio, record, previewZip ? 'self' : record.route));
        const html = cleanProjectHtml(record.published.html);
        const deliveryFiles = zip ? finalDeliveryFiles(record).map(cleanDeliveryFile) : [];
        const reviewFiles = pdf ? [...deliveryFiles, { name: pdfName, content: pdf.toString('base64') }] : deliveryFiles;
        if (flaggedDeliveryAssets(zip ? html : '', reviewFiles).length) {
          return json(response, 409, { error: admin ? 'El paquete contiene referencias internas pendientes de corregir.'
            : 'Archivo pendiente de verificación. Contacta a Tu Landing.' });
        }
        response.writeHead(200, { 'Content-Type': zip ? 'application/zip' : pdfOnly ? 'application/pdf' : 'text/plain; charset=utf-8',
            'Content-Disposition': 'attachment; filename="' + (zip ? folio + '-Tu-Landing.zip' : pdfOnly ? pdfName : deliveryGuideFilename) + '"',
          'Cache-Control': 'no-store', 'X-Content-Type-Options': 'nosniff' });
        const files = deliveryFiles.map(file => [
          (file.kind === 'document' || /\.pdf$/i.test(file.name) ? 'Documentacion/' : 'Logo/') + file.name, Buffer.from(file.content, 'base64'),
        ]);
        return response.end(zip ? deliveryZip([['index.html', html], [pdfName, pdf], [deliveryGuideFilename, guide], ...files])
          : pdfOnly ? pdf : guide);
      }
      if (request.method === 'GET' && route.endsWith('/preview')) {
        const version = admin && url.searchParams.get('draft') === '1' ? record.draft : record.published;
        if (!version) return json(response, 404, { error: 'Aún no hay propuesta disponible.' });
        const html = admin ? version.html : cleanProjectHtml(version.html);
        if (!admin && flaggedDeliveryAssets(html, []).length) {
          return json(response, 409, { error: 'La propuesta está pendiente de verificación. Contacta a Tu Landing.' });
        }
        response.writeHead(200, { 'Content-Type': mime['.html'], 'Cache-Control': 'no-store',
          'Content-Security-Policy': [
            'sandbox allow-scripts', "default-src 'none'", "script-src 'unsafe-inline' data:",
            "style-src 'unsafe-inline' data:", 'img-src data: blob:', 'font-src data:',
            'media-src data: blob:', "connect-src 'none'", "form-action 'none'", "base-uri 'none'",
            "frame-ancestors 'self'",
          ].join('; '),
          'Referrer-Policy': 'no-referrer' });
        return response.end(html);
      }
      if (request.method === 'GET' && route.endsWith('/file')) {
        const index = url.searchParams.get('index');
        const file = /^\d+$/.test(index || '') && record.files[Number(index)];
        if (!file) return json(response, 404, { error: 'Archivo no encontrado.' });
        response.writeHead(200, { 'Content-Type': 'application/octet-stream', 'Cache-Control': 'no-store',
          'Content-Disposition': "attachment; filename*=UTF-8''" + encodeURIComponent(file.name),
          'X-Content-Type-Options': 'nosniff' });
        return response.end(Buffer.from(file.content, 'base64'));
      }
      return json(response, 405, { error: 'Acción no disponible.' });
    }
    if (request.method === 'GET' && ['/api/project', '/proyecto-local', '/seguimiento-local'].includes(route)) {
      if (route !== '/api/project') {
        response.writeHead(200, { 'Content-Type': mime['.html'], 'Cache-Control': 'no-store', 'Referrer-Policy': 'no-referrer' });
        const html = await readFile(path.join(root, 'flujo-local.html'), 'utf8');
        return response.end(inlineBrandLogos(html).replace('<head>', '<head>' + pageMetadata));
      }
      const row = lookupWorkflow(url, false, request);
      if (!row || clientAccessExpired(row)) return unavailableProject(response, row);
      const { folio, client, plan, stage, paidAt } = project(row);
      return json(response, 200, { folio, client, plan, stage, paidAt });
    }
    const file = route === '/' ? 'landing.html' : route.slice(1);
    const type = mime[path.extname(file)];
    const approvedLogo = /^tu-landing-branding\/logos\/tu-landing-(?:enfasis|invertido)\.svg$/.test(file);
    if (request.method !== 'GET' || !type || (!approvedLogo && !/^[a-z\d][a-z\d._-]*$/i.test(file))) {
      return json(response, 404, { error: 'Página no encontrada.' });
    }
    let content = await readFile(path.join(root,file));
    if (file === 'encuentratuhogar-borrador.html' && url.searchParams.get('descargar') === '1') {
      response.writeHead(200, { 'Content-Type': type, 'Cache-Control': 'no-store',
        'Content-Disposition': 'attachment; filename="encuentratuhogar-borrador.html"' });
      return response.end(content);
    }
    if (file.endsWith('.html')) content = inlineBrandLogos(content.toString('utf8')).replace('<head>', '<head>' + pageMetadata +
      (stripeTestEnabled ? '<meta name="tulanding-stripe-test" content="enabled">' : ''));
    response.writeHead(200, { 'Content-Type': type, 'Cache-Control': 'no-store' });
    response.end(content);
  } catch (error) {
    json(response, error.status || (error.code === 'ENOENT' ? 404 : 500), {
      error: error.status ? error.message : 'No se pudo completar la solicitud.',
      ...(error.deliveryFailure && { deliveryFailure: error.deliveryFailure }),
    });
  }
});
server.listen(port, listenHost, () => {
  const interval = Math.max(20, Number(process.env.TULANDING_DEADLINE_INTERVAL_MS) || 60000);
  let nextCheckoutCleanup = 0;
  let sweeping = false;
  const sweep = async () => {
    if (sweeping) return;
    sweeping = true;
    try {
      await runDeadlineSweep();
      const now = Date.now();
      if (now >= nextCheckoutCleanup) {
        db.prepare('DELETE FROM stripe_test_checkouts WHERE order_id IS NULL AND created_at < ?').run(now - 30 * 86400000);
        nextCheckoutCleanup = now + 3600000;
      }
    }
    catch (error) { console.error('No se pudieron procesar los vencimientos:', error.message); }
    finally { sweeping = false; }
  };
  sweep();
  const timer = setInterval(sweep, interval);
  timer.unref();
  server.once('close', () => clearInterval(timer));
  if (testMail) {
    const mailTimer = setInterval(() => dispatchTestEmails().catch(() => {
      console.error('No se pudo actualizar la bandeja de correo de prueba.');
    }), 5000);
    mailTimer.unref();
    server.once('close', () => clearInterval(mailTimer));
  }
  console.log('Vista de Tu Landing: ' + (previewOrigin?.origin || 'http://127.0.0.1:' + server.address().port));
  if (!accessConfig && !process.env.TULANDING_ADMIN_PASSWORD) console.log('Administración local: usuario admin, contraseña ' + password);
});
