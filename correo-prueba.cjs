const emailPattern = /^[^\s@,;<>]+@[^\s@,;<>]+\.[^\s@,;<>]+$/;

function testMailConfig(env) {
  const apiKey = env.TULANDING_RESEND_API_KEY?.trim();
  const from = env.TULANDING_TEST_MAIL_FROM?.trim();
  const to = env.TULANDING_TEST_MAIL_TO?.trim();
  if (!apiKey || !from || !emailPattern.test(to || '')) return null;
  const previewOrigin = URL.canParse(env.TULANDING_TEST_MAIL_PREVIEW_ORIGIN)
    ? new URL(env.TULANDING_TEST_MAIL_PREVIEW_ORIGIN) : null;
  return { apiKey, from, to, previewOrigin };
}

function refundMessage(refund) {
  const amount = new Intl.NumberFormat('es-MX', { style: 'currency', currency: 'MXN' }).format(refund.amountCents / 100) + ' MXN';
  if (!refund.reference) {
    const formatDate = value => Number.isFinite(Date.parse(value))
      ? new Intl.DateTimeFormat('es-MX', { dateStyle: 'long', timeStyle: 'short', timeZone: 'America/Mexico_City' }).format(new Date(value)) : null;
    const started = formatDate(refund.startedAt);
    const sent = formatDate(refund.firstSentAt);
    const received = formatDate(refund.receivedAt);
    const sentenceEnd = date => date.endsWith('.') ? '' : '.';
    const context = [
      received && 'Recibimos tu solicitud el ' + received + sentenceEnd(received),
      refund.percent === 100
        ? 'El equipo todavía no había iniciado la preparación porque faltaba registrar los materiales completos del pedido.'
        : started && 'El equipo inició el trabajo el ' + started + ', según el registro de tu proyecto.',
      refund.percent === 0 && sent && 'La primera propuesta se envió el ' + sent + sentenceEnd(sent),
    ].filter(Boolean).join(' ');
    const decision = refund.amountCents
      ? 'Aprobamos devolver ' + amount + ' (' + refund.percent + ' % del importe pagado) al medio de pago original. ' + (refund.method === 'bank-transfer'
        ? 'Enviaremos la transferencia dentro de los 2 días hábiles siguientes a la aprobación. ' : '') + 'Te avisaremos cuando se inicie el trámite.'
      : 'No procede la solicitud de cancelación con reembolso. El importe a devolver es $0.00 MXN (0 %). Tu proyecto sigue disponible en Mi proyecto.';
    const basis = refund.basis.replace(/^./u, letter => letter.toLocaleLowerCase('es-MX'));
    const policy = 'Según nuestras políticas de cancelación y reembolsos, ' +
      (refund.percent === 0 ? 'no corresponde un reembolso porque ' : 'corresponde un reembolso del ' + refund.percent + ' % porque ') + basis;
    return (refund.percent === 0 ? [policy, decision, context] : [decision, context, policy]).filter(Boolean).join('\n\n');
  }
  return 'Iniciamos la devolución de ' + amount + ' al medio de pago original.\nReferencia: ' + refund.reference + '\n' +
    (refund.method === 'stripe-card'
      ? 'Para pagos con tarjeta, el abono suele verse entre 5 y 10 días hábiles desde el inicio del reembolso, según tu banco.'
      : refund.method === 'bank-transfer' ? 'Puedes consultar el comprobante SPEI con la clave de rastreo indicada.'
      : 'El plazo de acreditación depende del banco o del proveedor que procesó el pago.');
}

async function sendTestEmail(config, folio, email, transport = fetch) {
  const pendingSpei = email.template === 'spei-pending';
  const checkoutLink = pendingSpei && config.previewOrigin?.protocol === 'https:'
    ? new URL('/pago-stripe.html?' + new URLSearchParams({ pedido: email.checkoutReceipt }), config.previewOrigin) : null;
  const checkoutTotal = pendingSpei
    ? new Intl.NumberFormat('es-MX', { style: 'currency', currency: 'MXN' }).format(email.checkoutTotalCents / 100) + ' MXN' : null;
  const preview = config.previewOrigin && ['http:', 'https:'].includes(config.previewOrigin.protocol)
    ? new URL('/correo-' + email.template + '.html?' + new URLSearchParams({ folio, ...email.params }), config.previewOrigin) : null;
  const entry = (anchor = '', options = {}) => config.previewOrigin?.protocol === 'https:' && email.projectAccess
    ? new URL('/proyecto-local#' + new URLSearchParams({ access: email.projectAccess,
      ...(anchor ? { anchor } : {}), ...options }), config.previewOrigin) : null;
  const project = email.params?.carga ? entry('upload-form', { carga: email.params.carga })
    : entry(['propuesta', 'final', 'correccion', 'recordatorio'].includes(email.template) ? 'client-review-actions' : '');
  const zip = project && email.template === 'entrega' && email.includeZipLink
    ? entry('descarga-zip') : null;
  const guide = project && email.template === 'entrega'
    ? entry('descarga-guia') : null;
  const accessDeadline = email.template === 'entrega' && Number.isFinite(Date.parse(email.projectAccessUntil))
    ? new Intl.DateTimeFormat('es-MX', { dateStyle: 'long', timeStyle: 'short', timeZone: 'America/Mexico_City' })
      .format(new Date(email.projectAccessUntil)) : null;
  const text = [
    'Aviso de prueba de Tu Landing.',
    email.projectName && email.plan ? 'Tu proyecto: ' + email.projectName + '\nServicio: ' + (email.plan === 'Shopify Inicial' ? email.plan : 'Tu Landing ' + email.plan) : null,
    pendingSpei ? 'Recibimos tu pedido por ' + checkoutTotal + '. El pago por transferencia SPEI está pendiente. Referencia del pedido: ' + email.checkoutReference + '.' : 'Folio ' + folio + ' · ' + email.subject + '.',
    pendingSpei ? 'Cuando Stripe confirme el abono completo, te enviaremos otro correo con tu folio y acceso a Mi proyecto. En ese momento empieza el plazo de tu primera propuesta.' : null,
    checkoutLink ? 'Consulta el estado y las instrucciones SPEI: ' + checkoutLink.href : null,
    email.paymentStartNote || null,
    email.message || null,
    email.refund ? refundMessage(email.refund) : null,
    email.shopifyScopeNote ? 'Alcance de tu tienda: ' + email.shopifyScopeNote : null,
    accessDeadline ? 'Mi proyecto y sus descargas estarán disponibles hasta el ' + accessDeadline +
      ' (hora del centro de México). Guarda tus archivos antes del cierre. Si necesitas ayuda después, escribe a equipo@tulanding.mx con tu folio.' : null,
    project && email.projectCode && ['pago', 'propuesta'].includes(email.template)
      ? 'Para entrar desde Mi proyecto en Tu Landing:\nFolio: ' + folio + '\nClave privada: ' + email.projectCode : null,
    zip ? 'Descarga tu ZIP con la guía y los archivos de entrega: ' + zip.href : null,
    guide ? 'Descarga la guía de tu pedido (PDF): ' + guide.href : null,
    guide ? 'Consulta la guía general: ' + new URL('/guia-contenido-entrega.html', project).href : null,
    project ? 'Abre Mi proyecto: ' + project.href : null,
    !pendingSpei && !project && (preview ? 'Consulta el detalle desde el panel de prueba: ' + preview.href : 'Consulta el detalle en la bandeja de prueba del administrador.'),
  ].filter(Boolean).join('\n\n');
  const response = await transport('https://api.resend.com/emails', {
    method: 'POST',
    headers: {
      Authorization: 'Bearer ' + config.apiKey,
      'Content-Type': 'application/json',
      'Idempotency-Key': 'tulanding-test/' + email.delivery.id,
    },
    body: JSON.stringify({ from: config.from, to: [email.delivery.to], subject: '[Prueba Tu Landing] ' + (folio ? folio + ' · ' : '') + email.subject, text }),
    signal: AbortSignal.timeout(10000),
  });
  if (!response.ok) {
    throw Object.assign(new Error('El proveedor rechazó el envío (HTTP ' + response.status + ').'), {
      retryable: response.status === 429 || response.status >= 500,
    });
  }
  const { id } = await response.json();
  if (typeof id !== 'string' || !id) throw new Error('El proveedor no devolvió una referencia de envío.');
  return id;
}

async function sendProjectAccessCode(config, folio, code, challenge, transport = fetch) {
  const response = await transport('https://api.resend.com/emails', {
    method: 'POST',
    headers: { Authorization: 'Bearer ' + config.apiKey, 'Content-Type': 'application/json',
      'Idempotency-Key': 'tulanding-access/' + challenge },
    body: JSON.stringify({ from: config.from, to: [config.to], subject: '[Prueba Tu Landing] ' + folio + ' · Código para Mi proyecto',
      text: 'Tu código para abrir Mi proyecto · ' + folio + ' es ' + code + '. Vence en 10 minutos y sirve una sola vez.' }),
    signal: AbortSignal.timeout(10000),
  });
  if (!response.ok) throw new Error('El proveedor rechazó el código de acceso.');
}

async function sendContactMessage(config, { name, email, message }, transport = fetch) {
  const response = await transport('https://api.resend.com/emails', {
    method: 'POST',
    headers: { Authorization: 'Bearer ' + config.apiKey, 'Content-Type': 'application/json' },
    body: JSON.stringify({
      from: config.from, to: [config.to], reply_to: email, subject: 'Consulta desde Tu Landing',
      text: 'Nombre: ' + name + '\nCorreo: ' + email + '\n\n' + message,
    }),
    signal: AbortSignal.timeout(10000),
  });
  if (!response.ok) throw new Error('El proveedor rechazó el mensaje de contacto.');
}

module.exports = { testMailConfig, sendTestEmail, sendProjectAccessCode, sendContactMessage, refundMessage };
