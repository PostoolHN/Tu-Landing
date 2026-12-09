const params = new URLSearchParams(location.search);
const deliveryPreview = location.pathname === '/seguimiento-local' && params.get('vistaEntrega') === 'vencimiento';
const adminView = location.pathname === '/seguimiento-local' && !deliveryPreview;
const query = new URLSearchParams({ folio: params.get('folio') || '' });
if (deliveryPreview) query.set('vistaEntrega', 'vencimiento');
if (!adminView && params.has('carga')) query.set('carga', params.get('carga'));
const endpoint = adminView || deliveryPreview ? '/api/admin/workflow' : '/api/project/workflow';
const byId = id => document.getElementById(id);
const deliveryZipLink = byId('delivery-zip');
deliveryZipLink.addEventListener('click', async event => {
  event.preventDefault();
  if (deliveryZipLink.getAttribute('aria-disabled') === 'true') return;
  const status = byId('delivery-zip-status');
  status.hidden = false;
  status.textContent = 'Preparando la descarga…';
  deliveryZipLink.setAttribute('aria-disabled', 'true');
  try {
    const response = await fetch(deliveryZipLink.href, { cache: 'no-store' });
    if (!response.ok || !response.headers.get('content-type')?.startsWith('application/zip')) {
      throw new Error('No se pudo descargar el ZIP.');
    }
    const url = URL.createObjectURL(await response.blob());
    const download = document.createElement('a');
    download.href = url;
    download.download = query.get('folio') + '-Tu-Landing.zip';
    document.body.append(download);
    download.click();
    download.remove();
    setTimeout(() => URL.revokeObjectURL(url), 30000);
    status.textContent = 'Descarga iniciada. Busca el ZIP en Descargas de tu navegador.';
  } catch {
    status.textContent = 'No pudimos descargar el ZIP. Actualiza Mi proyecto e inténtalo de nuevo.';
  } finally {
    deliveryZipLink.removeAttribute('aria-disabled');
  }
});
const statusLine = byId('status');
const confirmDialog = byId('workflow-confirm');
byId('project-access-back').hidden = adminView || deliveryPreview;
byId('admin-panel-back').hidden = !adminView && !deliveryPreview;
if (deliveryPreview) {
  const note = document.createElement('p');
  note.className = 'form-guidance';
  note.textContent = 'Vista previa de vencimiento · El pedido y los correos siguen sin cambios.';
  statusLine.after(note);
}
document.body.classList.toggle('admin-workspace-page', adminView);
if (!adminView) {
  document.body.classList.add('client-workspace-page');
  byId('client-current-stage').append(byId('version'), byId('preparation-guidance'));
  byId('client-material-request').append(byId('upload-closed'), byId('upload-form'));
  byId('client-delivery').append(byId('delivery-status'), byId('publication-domain'), byId('shopify-handoff'),
    byId('publication-link-row'), byId('delivery-downloads'), byId('final-delivery-downloads'), byId('project-access-deadline'));
  byId('client-original-materials').append(byId('files'));
  byId('client-delivery').before(byId('client-review-actions'));
  byId('client-delivery').before(byId('client-form-destination'));
  byId('client-original-materials').before(byId('delivery-support'));
  byId('client-session-footer').before(byId('delivery-content-guide-row'));
  byId('client-session-footer').prepend(byId('refresh'));
  byId('support-upload-panel').append(byId('support-upload'));
  byId('client-review-buttons').prepend(byId('published'));
  byId('client-review-buttons').after(byId('delivery-route'), byId('approve'));
  byId('approve').before(byId('revised-review-note'));
  byId('approve').after(byId('adjust-form'));
  byId('client-review-actions').append(byId('issue-panel'), byId('issue-pending'), byId('client-start-guide'));
  byId('published-row').hidden = true;
  const published = byId('published');
  const preview = byId('client-proposal-preview');
  const frame = byId('client-proposal-frame');
  published.textContent = 'Ver propuesta';
  published.removeAttribute('target');
  published.setAttribute('aria-haspopup', 'dialog');
  published.addEventListener('click', event => {
    event.preventDefault();
    frame.src = published.href;
    preview.showModal();
  });
  preview.addEventListener('close', () => {
    frame.removeAttribute('src');
    published.focus();
  });
}
let workflow;
let working = false;
let backgroundRefresh;
let pendingConfirmation;
const editedForms = new Set();

function confirmWorkflow(message, payload, success) {
  if (confirmDialog.open || working) return;
  pendingConfirmation = { opener: document.activeElement, payload, success };
  byId('workflow-confirm-message').textContent = message;
  confirmDialog.returnValue = '';
  confirmDialog.showModal();
}

confirmDialog.addEventListener('close', () => {
  const confirmation = pendingConfirmation;
  pendingConfirmation = undefined;
  if (!confirmation) return;
  if (confirmation.opener?.isConnected) confirmation.opener.focus();
  if (confirmDialog.returnValue === 'confirm') {
    perform(() => confirmation.payload, confirmation.success).then(saved => {
      if (saved && confirmation.payload.action === 'approve') editedForms.delete(byId('delivery-route'));
    });
  }
});

confirmDialog.addEventListener('keydown', event => {
  if (event.key !== 'Tab') return;
  const [cancel, confirm] = confirmDialog.querySelectorAll('button');
  const edge = event.shiftKey ? cancel : confirm;
  if (document.activeElement === edge) {
    event.preventDefault();
    (event.shiftKey ? confirm : cancel).focus();
  }
});

function workflowUrl(suffix = '', extra = {}) {
  const search = new URLSearchParams(query);
  for (const [name, value] of Object.entries(extra)) search.set(name, value);
  return endpoint + suffix + '?' + search;
}

function showProjectRecovery(status, folio = '') {
  byId('workflow').hidden = true;
  byId('project-access-back').hidden = false;
  byId('project-session-close').hidden = true;
  byId('project-recovery').hidden = false;
  byId('project-recovery-title').textContent = status === 410 ? 'El acceso a tu proyecto terminó'
    : folio ? 'Vuelve a ingresar a tu proyecto' : 'No encontramos tu proyecto';
  byId('project-recovery-contact').href = 'mailto:equipo@tulanding.mx?subject=' +
    encodeURIComponent('Ayuda con mi proyecto' + (/^TL-L\d{4,12}$/.test(folio) ? ' ' + folio : ''));
  statusLine.textContent = '';
}

async function openClientWorkspace() {
  const entry = new URLSearchParams(location.hash.slice(1));
  const otp = document.querySelector('meta[name="tulanding-project-otp"]');
  if (otp && (entry.has('access') || entry.has('challenge'))) {
    renderEmailVerification(entry);
    return;
  }
  if (entry.has('access')) {
    history.replaceState(null, '', location.pathname + location.search);
    try {
      const { url } = await localOrderRequest('/api/project/session', { access: entry.get('access'), carga: entry.get('carga') });
      const anchor = entry.get('anchor');
      const allowed = ['client-review-actions', 'client-start-guide', 'delivery-status', 'delivery-support',
        'shopify-handoff', 'upload-form', 'descarga-zip', 'descarga-guia'];
      location.replace(url + (allowed.includes(anchor) ? '#' + anchor : ''));
    } catch (error) {
      if ([404, 410].includes(error.status)) showProjectRecovery(error.status, error.folio);
      else statusLine.textContent = error.message || 'No se pudo iniciar el acceso. Vuelve a abrir la liga de tu correo.';
    }
    return;
  }
  if (params.has('estado')) {
    showProjectRecovery(params.get('estado') === 'expirado' ? 410 : 404, params.get('folio'));
    return;
  }
  const loaded = await perform(null, '');
  const download = { '#descarga-zip': 'delivery-zip', '#descarga-guia': 'delivery-guide' }[location.hash];
  if (loaded && download) {
    history.replaceState(null, '', location.pathname + location.search);
    const link = byId(download);
    if (link.hasAttribute('href')) link.click();
  }
}

function renderEmailVerification(entry) {
  history.replaceState(null, '', location.pathname + location.search);
  statusLine.textContent = '';
  byId('project-email-verification').hidden = false;
  const requestButton = byId('project-otp-request');
  const form = byId('project-otp-form');
  const status = byId('project-otp-status');
  let challenge = entry.get('challenge');
  const allowed = ['client-review-actions', 'client-start-guide', 'delivery-status', 'delivery-support',
    'shopify-handoff', 'upload-form', 'descarga-zip', 'descarga-guia'];
  const anchor = entry.get('anchor');
  const open = url => {
    if (anchor === 'facturacion') {
      const folio = new URL(url, location.href).searchParams.get('folio');
      location.replace('/facturar-pedido.html?' + new URLSearchParams({ folio }));
      return;
    }
    location.replace(url + (allowed.includes(anchor) ? '#' + anchor : ''));
  };
  requestButton.hidden = !entry.has('access');
  form.hidden = !challenge;
  if (challenge) form.elements.code.focus();
  requestButton.onclick = async () => {
    requestButton.disabled = true;
    status.textContent = 'Enviando el código…';
    try {
      const result = await localOrderRequest('/api/project/session', { access: entry.get('access'), carga: entry.get('carga') });
      if (result.url) return open(result.url);
      challenge = result.challenge;
      form.hidden = false;
      form.elements.code.focus();
      status.textContent = 'Código enviado. Revisa tu correo.';
    } catch (error) {
      if ([404, 410].includes(error.status)) {
        byId('project-email-verification').hidden = true;
        showProjectRecovery(error.status, error.folio);
      } else status.textContent = error.message || 'No pudimos enviar el código.';
    } finally {
      requestButton.disabled = false;
    }
  };
  form.onsubmit = async event => {
    event.preventDefault();
    const button = form.querySelector('button');
    button.disabled = true;
    try {
      const { url } = await localOrderRequest('/api/project/verify', { challenge, code: form.elements.code.value });
      open(url);
    } catch (error) {
      status.textContent = error.message || 'No pudimos verificar el código.';
      form.elements.code.focus();
    } finally {
      button.disabled = false;
    }
  };
}

function render(data) {
  const firstRender = !workflow;
  workflow = data;
  document.body.toggleAttribute('data-cancelled-order', data.cancelled);
  byId('heading').textContent = adminView ? 'Ventana de trabajo' : 'Mi proyecto';
  byId('order').textContent = data.folio + ' · ' + data.client + ' · ' + data.plan;
  byId('workflow').hidden = false;
  renderAcceptedScope(data.acceptedScope);
  byId('project-session-close').hidden = adminView || deliveryPreview;
  if (!adminView) byId('project-access-back').hidden = true;
  const delivered = data.stage === 'delivered';
  const approved = delivered || data.stage === 'approved';
  const awaitingMaterials = data.awaitingManualMaterials === true;
  byId('version').textContent = data.cancelled
    ? (data.cancellationStatus === 'Cancelado y reembolsado' ? data.cancellationStatus : 'Proyecto cancelado')
    : data.published
    ? (data.approvalMethod === 'expired' ? 'Propuesta aprobada por vencimiento · Versión '
      : approved ? 'Propuesta aprobada · Versión '
      : data.published > 1 ? 'Propuesta revisada disponible · Versión ' : 'Primera propuesta disponible para revisión · Versión ') + data.published
    : awaitingMaterials ? 'Esperando materiales completos' : 'Primera propuesta en preparación';
  byId('preparation-guidance').hidden = adminView || data.cancelled || Boolean(data.published);
  byId('client-start-guide').hidden = adminView || !data.canApprove;
  byId('client-guide-delivery').textContent = data.plan === 'Shopify Inicial'
    ? 'Entrega. Después de aprobar, acepta la invitación de transferencia de Shopify para recibir la tienda.'
    : 'Entrega. Elige si prefieres recibir el ZIP con la guía o pedir que Tu Landing publique la página en tu dominio.';
  const deliveryStatus = byId('delivery-status');
  deliveryStatus.hidden = !approved;
  deliveryStatus.textContent = delivered
    ? (data.deliveryFallbackAt ? 'Entregada por ZIP al vencer el plazo · '
      : data.route === 'self' ? 'Entregada por ZIP · '
        : data.publicationUrl ? 'Publicada en tu dominio · ' : 'Entrega confirmada · ')
      + new Intl.DateTimeFormat('es-MX', { timeZone: 'America/Mexico_City', dateStyle: 'medium', timeStyle: 'short' }).format(new Date(data.deliveredAt))
    : {
    self: adminView ? 'El cliente eligió recibir el ZIP con su guía de publicación.' : 'Recibirás el ZIP con la guía para publicar tu landing.',
    assisted: data.publicationDomain ? 'Dominio para publicar · ' + data.publicationDomain
      : adminView ? 'El cliente eligió publicación asistida. Falta que indique su dominio.' : 'Indícanos el dominio donde quieres publicar.',
    shopify: 'Siguiente paso: preparar la transferencia de propiedad en Shopify.',
  }[data.route] || (adminView
    ? 'Pendiente de entrega. El cliente aún no elige cómo recibirla. Puedes guardar los archivos mientras esperas.'
    : 'La propuesta fue aprobada. Elige cómo quieres recibir tu landing.');
  const deliveryForm = byId('delivery-route');
  deliveryForm.hidden = adminView || data.cancelled || (!approved && !data.published) || delivered || data.plan === 'Shopify Inicial';
  if (!adminView) renderClientOrder(data, approved, delivered, awaitingMaterials);
  byId('delivery-downloads').hidden = adminView || !delivered || data.route !== 'self';
  const fallbackReason = byId('delivery-fallback-reason');
  fallbackReason.hidden = !data.deliveryFallbackReason;
  fallbackReason.textContent = data.deliveryFallbackReason || '';
  const deliverySetupNotice = byId('delivery-setup-notice');
  deliverySetupNotice.hidden = !data.deliverySetupNotice;
  deliverySetupNotice.textContent = data.deliverySetupNotice || '';
  if (!adminView && delivered && data.route === 'self') {
    byId('delivery-zip').href = workflowUrl('/zip');
  }
  byId('delivery-content-guide-row').hidden = adminView;
  byId('delivery-guide').hidden = adminView || !delivered;
  const shopifyDelivery = !adminView && delivered && data.route === 'shopify';
  byId('delivery-guide-title').textContent = shopifyDelivery ? 'Acceso y guía de tu tienda Shopify' : 'Guías para tu entrega';
  byId('shopify-first-access').hidden = !shopifyDelivery;
  byId('shopify-admin-entry').hidden = !shopifyDelivery;
  byId('delivery-guide').textContent = shopifyDelivery ? 'Descargar guía de mi tienda (PDF)' : 'Descargar mi guía (PDF)';
  byId('delivery-content-guide').textContent = shopifyDelivery ? 'Consultar ayuda adicional' : 'Consultar la guía general';
  const accessDeadline = byId('project-access-deadline');
  accessDeadline.hidden = adminView || !delivered || !data.projectAccessUntil;
  if (!accessDeadline.hidden) {
    accessDeadline.textContent = 'Podrás entrar y descargar tus archivos hasta el ' + new Intl.DateTimeFormat('es-MX', {
      dateStyle: 'long', timeStyle: 'short', timeZone: 'America/Mexico_City',
    }).format(new Date(data.projectAccessUntil)) + ' (hora del centro de México). Guarda una copia antes del cierre.';
  }
  if (!adminView && delivered) byId('delivery-guide').href = workflowUrl('/guide.pdf');
  const guideSection = { self: 'zip', assisted: 'publicacion-asistida', shopify: 'shopify' }[data.route];
  byId('delivery-content-guide').href = 'guia-contenido-entrega.html' + (guideSection ? '#' + guideSection : '');
  const finalFiles = data.finalDeliveryFiles || [];
  byId('admin-delivery-receipt').hidden = !adminView || !delivered;
  if (adminView && delivered) {
    const deliveryMethod = { self: 'ZIP y guía de publicación', assisted: 'Publicación asistida', shopify: 'Transferencia de Shopify' }[data.route];
    byId('admin-delivery-receipt-summary').textContent = [deliveryMethod, data.published && 'Versión aprobada ' + data.published].filter(Boolean).join(' · ');
    byId('admin-delivery-client-link').href = projectEntryLink(data.access);
    byId('admin-delivery-receipt-files').replaceChildren(...finalFiles.map(({ name }) => {
      const item = document.createElement('li');
      item.textContent = name;
      return item;
    }));
  }
  byId('final-delivery-downloads').hidden = adminView || !delivered || !finalFiles.length;
  byId('final-delivery-download-list').replaceChildren(...finalFiles.map(({ name, index }) => {
    const item = document.createElement('li');
    const link = document.createElement('a');
    link.href = workflowUrl('/delivery-file', { index });
    link.textContent = 'Descargar ' + name;
    item.append(link);
    return item;
  }));
  deliveryForm.elements.route.value = data.route || '';
  if (firstRender && data.route && !deliveryForm.hidden) {
    byId('delivery-route-feedback').textContent = 'Forma de entrega guardada.';
  }
  const domainForm = byId('publication-domain');
  domainForm.hidden = adminView || delivered || !approved || data.route !== 'assisted';
  domainForm.elements.domain.value = data.publicationDomain || '';
  const destination = byId('client-form-destination');
  destination.hidden = adminView || data.cancelled || !data.publicationForm || delivered;
  if (!destination.hidden) {
    const emailForm = byId('client-form-email');
    const test = data.publicationFormPendingTest;
    const waitingForReply = Boolean(test && !test.response);
    if (!editedForms.has(emailForm)) emailForm.elements.email.value = data.publicationForm.email;
    byId('client-form-destination-guidance').textContent = 'Usaremos este correo para las solicitudes de ' +
      data.publicationForm.type.toLowerCase() +
      '. Si elegiste publicación asistida, lo necesitaremos para verificar el formulario en el dominio final antes de confirmar la entrega.';
    byId('client-form-test-actions').hidden = !waitingForReply;
    byId('client-form-test-status').textContent = waitingForReply
      ? 'Enviamos una solicitud de prueba. Busca el mensaje en ' + data.publicationForm.email + ' y confirma si te llegó.'
      : test?.response === 'received' ? 'Recepción confirmada. Tu Landing puede continuar con la entrega.'
        : test?.response === 'missing' ? 'Registramos que el correo no llegó. Revisaremos el envío.'
          : data.publicationForm.email ? 'Correo guardado para tu formulario.' : 'Pendiente de indicar.';
  }
  byId('publication-link-row').hidden = !delivered || !data.publicationUrl;
  if (delivered && data.publicationUrl) byId('publication-link').href = data.publicationUrl;
  byId('approve').hidden = adminView || !data.canApprove;
  byId('published').hidden = !data.published;
  byId('published').href = workflowUrl('/preview');
  byId('client-review-actions').hidden = adminView || !data.published;
  if (firstRender && /^#[a-z-]+$/.test(location.hash)) {
    const target = byId(location.hash.slice(1));
    if (target) requestAnimationFrame(() => {
      if (target.getClientRects().length) target.scrollIntoView();
    });
  }
  byId('client-adjustments').hidden = adminView || !data.canRequestChanges;
  const pendingAdjustments = !adminView && data.adjustmentsPending;
  byId('client-adjustments-pending').hidden = !pendingAdjustments;
  byId('client-review-title').textContent = approved ? 'Tu propuesta aprobada'
    : pendingAdjustments ? 'Tu propuesta se está actualizando' : 'Revisa tu propuesta';
  if (!adminView) byId('published').textContent = pendingAdjustments ? 'Ver versión actual' : 'Ver propuesta';
  if (!data.canRequestChanges) byId('client-adjustments').setAttribute('aria-expanded', 'false');
  const supportFiles = adminView ? new Set() : new Set(data.supportSubmissions.flatMap(submission => submission.files));
  const fileItems = data.files.filter(({ index }) => !supportFiles.has(index)).map(({ name, label, index }) => {
    const item = document.createElement('li');
    if (adminView) {
      const link = document.createElement('a');
      link.dataset.workflowFocus = 'file:' + index;
      link.textContent = name;
      link.href = workflowUrl('/file', { index });
      if (label) item.append(label + ' · ');
      item.append(link);
    } else item.textContent = name;
    return item;
  });
  byId('files').replaceChildren(...fileItems);
  byId('files-heading').hidden = !adminView || !fileItems.length;
  byId('client-original-materials').hidden = adminView || !fileItems.length;
  renderSupport(data);
  renderShopify(data);
  byId('upload-form').hidden = adminView || !data.uploadOpen;
  byId('upload-closed').hidden = adminView || !params.has('carga') || data.uploadOpen;
  byId('client-material-request').hidden = adminView || (!data.uploadOpen && !params.has('carga'));
  byId('upload-request-description').textContent = data.uploadRequest?.description || '';
  byId('upload-request-description').hidden = !data.uploadRequest?.description;
  byId('adjust-form').hidden = adminView || !data.canRequestChanges ||
    byId('client-adjustments').getAttribute('aria-expanded') !== 'true';
  byId('issue-panel').hidden = adminView || !data.canReportIssue;
  byId('revised-review-note').hidden = adminView || !data.canReportIssue || !data.reviewRoundsUsed;
  byId('issue-pending').hidden = adminView || !data.reviewIssuePending;
  renderNextAction(data);
  if (!adminView) return;
  byId('workflow-work-package').href = '/api/admin/work-package?' + new URLSearchParams({ folio: data.folio });
  byId('work-version').hidden = data.cancelled;
  byId('admin-production-actions').hidden = data.cancelled;
  if (data.cancelled) byId('shopify-handoff').hidden = true;
  byId('work-version-note').textContent = approved
    ? 'La propuesta ya fue aprobada. Usa las acciones de entrega y soporte de esta ventana.'
    : 'Sube un solo HTML con los recursos integrados. «Guardar borrador» lo deja privado hasta que pulses «Enviar propuesta».';
  const quote = new Map(data.quoteDetails || []);
  const requestType = {
    'Agendar citas': 'solicitudes de cita',
    'Recibir solicitudes de cotización': 'solicitudes de cotización',
  }[quote.get('Objetivo')];
  const pendingPrivacy = data.privacyNoticePending;
  const privacyNote = byId('work-contact-privacy');
  privacyNote.hidden = !requestType && !data.publicationForm && !pendingPrivacy;
  privacyNote.textContent = [
    ...(data.publicationForm ? ['Formulario de ' + data.publicationForm.type.toLowerCase() + ' · ' +
      (data.publicationForm.email ? 'Correo de destino: ' + data.publicationForm.email : 'El cliente debe guardar el correo en Mi proyecto.')] :
      requestType ? ['Incluye un formulario para recibir ' + requestType + ' por correo.'] : []),
    ...(pendingPrivacy ? ['El aviso de privacidad queda a cargo del cliente. Entrega las funciones acordadas listas para usar e incluye la guía para enlazar el aviso antes de recopilar datos.'] : []),
  ].join(' ');
  byId('saved-draft-version').hidden = !data.draft;
  byId('saved-draft-version').textContent = data.draft ? 'Borrador privado guardado · Versión ' + data.draft : '';
  byId('admin-actions').hidden = false;
  renderReceivedQuote(data);
  renderTestEmails(data);
  const cancellation = data.cancellation;
  const refundSection = byId('order-refund');
  refundSection.querySelector('summary').textContent = cancellation
    ? 'Cancelación y reembolso · Solicitud registrada' : 'Cancelación y reembolso';
  const money = new Intl.NumberFormat('es-MX', { style: 'currency', currency: 'MXN' });
  const date = new Intl.DateTimeFormat('es-MX', { timeZone: 'America/Mexico_City', dateStyle: 'medium', timeStyle: 'short' });
  const dateLabel = value => value ? date.format(new Date(value)) : 'Sin registro';
  byId('refund-request-form').hidden = Boolean(cancellation);
  const methodField = byId('refund-original-method');
  methodField.hidden = data.payment?.paymentSource !== 'external';
  methodField.querySelector('select').required = !methodField.hidden;
  methodField.querySelector('select').disabled = methodField.hidden;
  byId('refund-summary').hidden = !cancellation;
  if (cancellation) {
    byId('refund-summary').textContent = [
      'Solicitud recibida: ' + dateLabel(cancellation.receivedAt),
      'Inicio del proyecto: ' + dateLabel(cancellation.startedAt),
      'Primer envío: ' + dateLabel(cancellation.firstSentAt),
      'Total pagado: ' + data.payment.total + ' MXN',
      cancellation.percent === null ? 'Requiere revisión' :
        'Resultado: ' + cancellation.percent + ' % · ' + money.format(cancellation.amountCents / 100) + ' MXN',
      cancellation.basis,
      ...(cancellation.amountCents && cancellation.refundMethod === 'bank-transfer' ? ['Transferencia directa: enviar dentro de 2 días hábiles desde la aprobación.'] : []),
      ...(cancellation.amountCents && cancellation.refundMethod === 'stripe-card' ? ['Tarjeta por Stripe: el abono suele verse entre 5 y 10 días hábiles desde que se inicia el reembolso.'] : []),
      ...(cancellation.stripeRefundStatus ? ['Estado informado por Stripe: ' + {
        pending: 'Pendiente', requires_action: 'Requiere acción', succeeded: 'Exitoso',
        failed: 'Fallido', canceled: 'Cancelado',
      }[cancellation.stripeRefundStatus]] : []),
      ...(cancellation.submittedAt ? ['Trámite registrado: ' + dateLabel(cancellation.submittedAt), 'Referencia: ' + cancellation.reference,
        cancellation.refundedAt ? 'Cancelado y reembolsado · ' + dateLabel(cancellation.refundedAt) : 'Pendiente de confirmar el reembolso'] :
        cancellation.approvedAt && cancellation.amountCents ? ['Aprobado · Pendiente de tramitar'] :
        cancellation.approvedAt ? ['Cancelación confirmada'] :
        cancellation.rejectedAt ? ['Cancelación rechazada · Sin reembolso'] : ['Pendiente de decisión']),
    ].join('\n');
  }
  const approveRefund = byId('approve-refund');
  approveRefund.hidden = !cancellation || cancellation.percent === null || Boolean(cancellation.approvedAt || cancellation.rejectedAt);
  approveRefund.textContent = cancellation?.percent === 0 ? 'Rechazar solicitud y avisar' : 'Aprobar cancelación y avisar';
  byId('refund-submitted-form').hidden = !cancellation?.approvedAt || !cancellation.amountCents || Boolean(cancellation.submittedAt);
  byId('refund-completed').hidden = !cancellation?.submittedAt || Boolean(cancellation.refundedAt);
  byId('refund-method').textContent = data.payment?.paymentSource === 'stripe-test'
    ? 'Inicia la devolución desde el pago original en Stripe Sandbox.' +
      (data.payment.reference ? ' Referencia del pago: ' + data.payment.reference + '.' : '') +
      ' Stripe actualizará la referencia y el estado cuando confirme la devolución. Puedes registrarla manualmente si lo necesitas.'
    : cancellation?.refundMethod === 'bank-transfer'
      ? 'Envía la devolución desde tu banco dentro de 2 días hábiles desde la aprobación y registra la clave de rastreo SPEI.'
      : 'Tramita la devolución con el medio de pago original. Luego registra su referencia aquí.';
  if (firstRender && location.hash === '#order-refund') {
    refundSection.open = true;
    requestAnimationFrame(() => {
      if (cancellation) byId('refund-summary').focus({ preventScroll: true });
      refundSection.scrollIntoView({ block: 'start' });
    });
  }
  byId('deadline-notices').hidden = !data.deadlineNotices?.length;
  byId('deadline-notice-list').replaceChildren(...(data.deadlineNotices || []).map(notice => {
    const item = document.createElement('li');
    item.textContent = notice.label;
    return item;
  }));
  byId('final-delivery-files').hidden = data.stage !== 'approved' || data.plan === 'Shopify Inicial';
  byId('manual-delivery-guide').hidden = data.stage !== 'approved' || !data.route || data.cancelled;
  byId('manual-delivery-guide-saved').hidden = !data.manualGuideName;
  byId('manual-delivery-guide-saved').textContent = data.manualGuideName ? 'Guía guardada: ' + data.manualGuideName : '';
  const proposalFields = [...byId('delivery-proposals').querySelectorAll('[data-proposal]')];
  for (const field of proposalFields) {
    const key = field.dataset.proposal;
    field.hidden = !data.finalDeliveryRequirements?.[key];
    const input = field.querySelector('textarea');
    input.disabled = field.hidden;
    input.required = !field.hidden;
    input.defaultValue = data.deliveryProposals?.[key] || '';
  }
  byId('delivery-proposals').hidden = data.stage !== 'approved' || data.plan === 'Shopify Inicial' ||
    proposalFields.every(field => field.hidden);
  byId('final-logo-field').hidden = data.plan !== 'Completa' && !data.finalDeliveryRequirements?.logo;
  byId('final-delivery-saved').replaceChildren(...finalFiles.map(({ name, index }) => {
    const item = document.createElement('li');
    const link = document.createElement('a');
    link.href = workflowUrl('/delivery-file', { index });
    link.dataset.workflowFocus = 'delivery-file:' + index;
    link.textContent = name;
    item.append(link);
    return item;
  }));
  byId('delivery-quality').hidden = data.stage !== 'approved';
  const reviewZip = byId('review-delivery-zip');
  reviewZip.hidden = data.stage !== 'approved' || data.plan === 'Shopify Inicial';
  reviewZip.querySelector('a').href = workflowUrl('/zip');
  byId('fallback-quality').hidden = ['shopify', 'self'].includes(data.route);
  byId('delivery-quality-status').textContent = data.deliveryQuality
    ? 'Control de calidad guardado para esta entrega.'
    : 'Guarda el control de calidad para habilitar la confirmación de entrega.';
  byId('confirm-delivery').disabled = !data.deliveryQuality;
  byId('shopify-deliver').disabled = !data.deliveryQuality;
  const assisted = data.stage === 'approved' && data.route === 'assisted' && Boolean(data.publicationDomain);
  const check = data.publicationFormCheck;
  const currentCheck = check && check.version === data.published &&
    new URL(check.url).hostname.replace(/^www\./, '') === data.publicationDomain?.replace(/^www\./, '') &&
    (!data.publicationForm || (check.type === data.publicationForm.type &&
      (!data.publicationForm.email || check.email.toLowerCase() === data.publicationForm.email.toLowerCase())));
  const checkForm = byId('publication-form-test');
  const missingEmail = Boolean(data.publicationForm && !data.publicationForm.email);
  byId('publication-form-check').hidden = !assisted && !(data.stage === 'delivered' && check);
  checkForm.hidden = !assisted;
  checkForm.querySelector('button').disabled = missingEmail || Boolean(data.publicationFormTest && !data.publicationFormTest.response);
  if (assisted && !editedForms.has(checkForm)) {
    checkForm.elements.type.value = data.publicationForm?.type || check?.type || '';
    checkForm.elements.email.value = data.publicationForm?.email || check?.email || '';
  }
  byId('publication-form-result').textContent = currentCheck
    ? 'Recepción confirmada · ' + check.type + ' · ' + check.email + ' · ' + new Date(check.receivedAt).toLocaleString('es-MX', { timeZone: 'America/Mexico_City' }) + ' · ' + check.url
    : missingEmail ? 'El cliente aún debe guardar el correo del formulario en Mi proyecto.'
      : data.publicationFormTest?.response === 'missing' ? 'El cliente indicó que no recibió la prueba. Revisa el envío y registra una nueva prueba.'
        : data.publicationFormTest ? 'La prueba se envió a ' + data.publicationFormTest.email + '. Esperando confirmación en Mi proyecto.'
          : data.publicationForm || check ? 'Recepción pendiente en el dominio final.' : 'Registra esta prueba si el proyecto acordó un formulario.';
  const handoff = byId('assisted-handoff');
  if (assisted && currentCheck && !handoff.elements.url.value) handoff.elements.url.value = check.url;
  handoff.querySelector('button').disabled = !data.deliveryQuality || Boolean((data.publicationForm || check || data.publicationFormTest) && !currentCheck);
  byId('zip-handoff').hidden = data.stage !== 'approved' || data.route !== 'self';
  handoff.hidden = !assisted;
  byId('back-to-order').href = '/admin.html?' + new URLSearchParams({ folio: data.folio }) + '#paid-order';
  byId('client-link').href = projectEntryLink(data.access);
  byId('admin-project-code').textContent = data.projectCode || '';
  const adminAccessDeadline = byId('admin-project-access-deadline');
  adminAccessDeadline.hidden = !data.projectAccessUntil;
  if (data.projectAccessUntil) {
    adminAccessDeadline.textContent = 'Vencimiento informado al cliente: ' + new Intl.DateTimeFormat('es-MX', {
      dateStyle: 'long', timeStyle: 'short', timeZone: 'America/Mexico_City',
    }).format(new Date(data.projectAccessUntil)) + ' (hora del centro de México).';
  }
  byId('access-rotation-status').hidden = !data.accessRotatedAt;
  if (data.accessRotatedAt) {
    byId('access-rotation-status').textContent = 'Acceso reemplazado. Comparte el nuevo enlace con el cliente por el canal acordado.';
  }
  byId('proposal-email-row').hidden = !data.published;
  const lastProposalEmail = data.testEmails?.findLast(email => email.key === 'proposal:' + data.published);
  const proposalMail = lastProposalEmail ? 'correo-' + lastProposalEmail.template + '.html'
    : data.reviewIssue?.resolvedVersion === data.published ? 'correo-correccion.html'
    : data.published > 1 ? 'correo-final.html' : 'correo-propuesta.html';
  byId('proposal-email').href = '/' + proposalMail + '?' + new URLSearchParams({ folio: data.folio });
  byId('delivery-email-row').hidden = !delivered;
  byId('delivery-email').href = '/correo-entrega.html?' + new URLSearchParams({ folio: data.folio });
  byId('request-files-form').hidden = approved || data.uploadOpen;
  byId('request-files-heading').hidden = approved && !data.uploadOpen;
  byId('request-files').disabled = data.uploadOpen;
  byId('request-files').textContent = data.uploadOpen ? 'Liga de carga habilitada' : 'Habilitar liga de carga';
  byId('material-request-actions').hidden = !data.uploadOpen;
  if (data.uploadOpen) {
    const uploadOptions = { anchor: 'upload-form', ...(data.uploadTicket ? { carga: data.uploadTicket } : {}) };
    byId('material-request-link').href = projectEntryLink(data.access, uploadOptions);
    const emailLink = new URLSearchParams({ folio: data.folio });
    if (data.uploadTicket) emailLink.set('carga', data.uploadTicket);
    byId('material-request-email').href = '/correo-material.html?' + emailLink;
  }
  byId('confirm-files').hidden = approved || !awaitingMaterials || !data.files.length;
  byId('confirmed-materials').hidden = !data.materialsRegisteredAt;
  byId('draft-form').hidden = approved || Boolean(data.cancellation?.approvedAt);
  byId('adjustments').textContent = data.adjustment
    ? 'Versión ' + data.adjustment.version + '\n' + data.adjustment.notes : 'Aún no hay ajustes recibidos.';
  byId('adjustments-work-link').hidden = approved || !(data.adjustment || data.reviewIssuePending);
  byId('issue-for-admin').hidden = !data.reviewIssue;
  if (data.reviewIssue) byId('issue-for-admin').textContent =
    (data.reviewIssuePending ? 'Reporte pendiente ' : 'Reporte corregido ') + '· Versión ' + data.reviewIssue.version + ' · ' + data.reviewIssue.notes;
  byId('draft-preview').hidden = !data.draft;
  byId('draft-preview').href = workflowUrl('/preview', { draft: 1 });
  byId('publish').hidden = approved || Boolean(data.cancellation?.approvedAt) || !data.draft;
  byId('shopify-scope-review').hidden = data.plan !== 'Shopify Inicial' || Boolean(data.published) || byId('publish').hidden;
  byId('shopify-scope-request').textContent = data.shopifyIntegrationRequest
    ? 'Solicitud del cliente · ' + data.shopifyIntegrationRequest.name + ' — ' + data.shopifyIntegrationRequest.details
    : 'Consulta el pedido antes de enviar si el cliente pidió alguna función adicional.';
  byId('proposal-reference-check').hidden = byId('publish').hidden;
  byId('publish').textContent = data.published ? 'Enviar versión revisada' : 'Enviar propuesta';
}

function renderClientOrder(data, approved, delivered, awaitingMaterials) {
  byId('client-workspace').hidden = false;
  byId('client-cancellation-status').hidden = !data.cancellationStatus;
  byId('client-cancellation-status').textContent = data.cancellationStatus || '';
  byId('client-cancellation-contact').href = 'mailto:equipo@tulanding.mx?subject=' + encodeURIComponent('Solicitud de cancelación · ' + data.folio);
  byId('client-shopify-scope-note').hidden = !data.shopifyScopeNote;
  byId('client-shopify-scope-note').textContent = data.shopifyScopeNote ? 'Alcance de tu tienda · ' + data.shopifyScopeNote : '';
  const stage = byId('client-current-stage');
  stage.classList.toggle('client-stage-complete', delivered);
  byId('client-stage-title').textContent = data.cancelled ? 'Proyecto cancelado' : delivered ? 'Proyecto entregado'
    : approved ? 'Preparando tu entrega'
    : data.adjustmentsPending ? 'Ajustes recibidos'
    : data.published ? 'Propuesta disponible'
    : awaitingMaterials || data.uploadOpen ? 'Esperamos tus materiales' : 'Estamos preparando tu propuesta';
  const review = byId('client-review-actions');
  const delivery = byId('client-delivery');
  const route = byId('delivery-route');
  delivery.hidden = !approved;
  byId('client-delivery-title').textContent = delivered ? 'Tu entrega'
    : data.plan === 'Shopify Inicial' ? 'Entrega de tu tienda' : 'Forma de entrega';
  if (approved && delivery.nextElementSibling !== review) {
    delivery.after(review);
    byId('delivery-status').after(route);
  }
  if (!approved && review.nextElementSibling !== delivery) {
    delivery.before(review);
    byId('approve').before(route);
  }
}

function renderAcceptedScope(scope) {
  byId('accepted-scope').hidden = !scope;
  if (!scope || byId('accepted-scope-fields').childElementCount) return;
  if (location.hash === '#accepted-scope') byId('accepted-scope').open = true;
  const rows = [
    ['Paquete', scope.plan],
    ['Total aceptado', new Intl.NumberFormat('es-MX', { style: 'currency', currency: 'MXN' }).format(scope.totalCents / 100) + ' MXN'],
    ...scope.selections,
    ['Entregables', scope.deliverables.join(' · ')],
    ['Aceptación', new Intl.DateTimeFormat('es-MX', {
      dateStyle: 'long', timeStyle: 'short', timeZone: 'America/Mexico_City',
    }).format(new Date(scope.acceptedAt)) + ' (hora del centro de México)'],
    ['Versión de términos', scope.terms.version.slice(0, 12)],
  ];
  byId('accepted-scope-fields').replaceChildren(...rows.flatMap(([label, value]) => {
    const term = document.createElement('dt');
    const description = document.createElement('dd');
    term.textContent = label;
    description.textContent = value;
    return [term, description];
  }));
  const archive = new DOMParser().parseFromString(scope.terms.html, 'text/html');
  byId('accepted-terms-copy').replaceChildren(...[...archive.querySelectorAll('h2,h3,h4,p,li')].map(source => {
    const block = document.createElement(source.matches('h2,h3,h4') ? 'h3' : 'p');
    block.textContent = source.textContent;
    return block;
  }));
}

function renderReceivedQuote(data) {
  byId('received-quote').hidden = false;
  const copy = (data.sectionCopy || []).filter(row => Array.isArray(row) && row[1]);
  const sectionLabels = new Set(copy.map(([label]) => label));
  const details = (data.quoteDetails || []).filter(row => Array.isArray(row) &&
    row[1] && typeof row[0] === 'string' && !row[0].startsWith('Adjuntos · ') && !sectionLabels.has(row[0]));
  const rows = [
    ['Paquete', data.plan],
    ['Total pagado', data.payment?.total && data.payment.total + ' MXN'],
    ...details,
  ];
  function renderRows(id, entries) {
    byId(id).replaceChildren(...entries.filter(([, value]) => value).flatMap(([label, value]) => {
      const title = document.createElement('dt');
      const detail = document.createElement('dd');
      title.textContent = label;
      detail.textContent = value;
      return [title, detail];
    }));
  }
  renderRows('received-quote-fields', rows);
  byId('received-copy-heading').hidden = !copy.length;
  renderRows('received-copy-fields', copy);
}

function renderTestEmails(data) {
  const emails = data.testEmails || [];
  byId('test-email-outbox').hidden = !emails.length;
  byId('test-email-mode').textContent = data.testMailTo
    ? 'Los avisos nuevos de prueba se envían únicamente a ' + data.testMailTo + '.'
    : 'Los avisos se guardan en esta bandeja. El envío por correo está desactivado.';
  byId('test-email-list').replaceChildren(...[...emails].reverse().map(email => {
    const item = document.createElement('li');
    const link = document.createElement('a');
    const metadata = document.createElement('p');
    link.href = '/correo-' + email.template + '.html?' + new URLSearchParams({ folio: data.folio, ...email.params });
    link.textContent = email.subject;
    link.target = '_blank';
    link.rel = 'noopener';
    link.dataset.workflowFocus = 'test-email:' + email.key;
    metadata.className = 'help';
    const date = new Intl.DateTimeFormat('es-MX', {
      timeZone: 'America/Mexico_City', dateStyle: 'medium', timeStyle: 'short',
    }).format(new Date(email.at));
    const destination = email.delivery?.to;
    const deliveryStatus = { pending: 'Pendiente de envío', accepted: 'Aceptado por el proveedor', failed: 'No se pudo enviar' };
    metadata.textContent = destination ? destination + ' · ' + deliveryStatus[email.delivery.status] + ' · ' + date
      : 'Destinatario simulado: ' + email.recipient + ' · ' + date;
    if (email.delivery) metadata.textContent += ' · Intentos: ' + email.delivery.attempts;
    if (email.delivery?.status === 'failed' && email.delivery.error) metadata.textContent += ' · ' + email.delivery.error;
    item.append(link, metadata);
    if (email.key === 'delivery' && email.delivery?.status === 'failed' && email.delivery.to === data.testMailTo) {
      const retry = document.createElement('button');
      retry.type = 'button';
      retry.textContent = 'Reintentar aviso de entrega';
      retry.onclick = () => perform(() => ({ action: 'retry-delivery-notice' }), 'Solicitud de reintento registrada en la bandeja.');
      item.append(retry);
    }
    return item;
  }));
}

function renderNextAction(data) {
  const delivered = data.stage === 'delivered';
  let title, detail, target, label;
  if (data.cancelled) {
    title = data.cancellationStatus || 'Proyecto cancelado';
    detail = adminView ? adminNextAction(data) : 'Consulta el estado de tu solicitud en este pedido.';
    if (adminView) { target = 'order-refund'; label = 'Ver cancelación y reembolso'; }
  } else if (delivered) {
    title = 'La entrega está lista';
    if (adminView) {
      const pendingIndex = data.supportSubmissions.findIndex(item => !item.closedAt);
      detail = adminNextAction(data) || 'El cliente ya puede acceder a la entrega desde Mi proyecto.';
      if (pendingIndex >= 0) title = 'Ajuste de soporte pendiente';
      target = pendingIndex >= 0 ? 'support-submission-' + (pendingIndex + 1) : 'admin-delivery-receipt';
      label = pendingIndex >= 0 ? 'Ir al ajuste pendiente' : 'Ver entrega confirmada';
    } else if (data.route === 'self') {
      detail = 'Descarga el ZIP y usa la guía incluida para abrir tu landing por primera vez.';
      target = 'delivery-downloads';
      label = 'Ir a las descargas';
    } else if (data.publicationUrl) {
      detail = 'Abre la página publicada y consulta la guía de tu pedido.';
      target = 'publication-link-row';
      label = 'Ir al enlace de tu landing';
    } else {
      detail = 'Consulta el acceso a tu tienda y descarga la guía en esta ficha.';
      target = 'delivery-content-guide-row';
      label = 'Ver acceso y guía';
    }
    if (!adminView && data.supportUntil && !data.supportOpen) {
      title = 'Soporte cerrado';
      if (data.route === 'self') detail = 'Terminó el plazo para enviar contenido. El ZIP y la guía siguen disponibles hasta la fecha indicada.';
    }
  } else if (data.uploadOpen && !adminView) {
    title = 'Sube tus materiales';
    detail = data.uploadRequest?.description || 'Adjunta los archivos acordados para que podamos comenzar.';
    target = 'upload-form';
    label = 'Ir a la carga de archivos';
  } else if (data.awaitingManualMaterials) {
    title = data.files.length ? 'Materiales recibidos' : 'Faltan materiales';
    detail = adminView ? adminNextAction(data) : data.files.length
      ? 'Tu Landing revisará los archivos. El plazo empieza al confirmar que están completos.'
      : 'Usa la liga de carga que te comparta Tu Landing. El plazo empieza cuando confirmemos los materiales.';
    if (adminView && (!data.uploadOpen || data.files.length)) {
      target = data.files.length ? 'confirm-files' : 'request-files-heading';
      label = data.files.length ? 'Ir a confirmar materiales' : 'Ir a solicitud de archivos';
    }
  } else if (data.canApprove) {
    title = adminView ? 'El cliente revisa la propuesta' : 'Revisa y aprueba tu propuesta';
    detail = adminView ? 'La versión ' + data.published + ' está disponible en Mi proyecto.'
      : 'Abre la versión ' + data.published + ' y apruébala cuando esté lista. Si hace falta un cambio, usa las opciones de revisión.';
    if (!adminView) { target = 'client-review-actions'; label = 'Ir a la revisión'; }
  } else if (data.stage === 'approved') {
    title = 'Preparando la entrega';
    detail = adminView ? adminNextAction(data) : data.shopify?.status === 'pending'
      ? 'Acepta la invitación en Shopify para recibir la tienda.'
      : data.route === 'assisted' && !data.publicationDomain ? 'Indica el dominio donde quieres publicar.'
        : !data.route ? 'Elige cómo quieres recibir tu landing.' : 'Tu Landing te mostrará aquí el acceso cuando confirme la entrega.';
    if (adminView && data.route === 'self') {
      title = data.deliveryQuality ? 'Entrega lista para confirmar' : 'Control de calidad pendiente';
      target = data.deliveryQuality ? 'confirm-delivery' : 'delivery-quality';
      label = data.deliveryQuality ? 'Confirmar entrega' : 'Ir a Control de calidad';
    }
    if (!adminView && (!data.route || (data.route === 'assisted' && !data.publicationDomain))) {
      target = data.route ? 'publication-domain' : 'delivery-route';
      label = data.route ? 'Ir a registrar el dominio' : 'Ir a elegir la entrega';
    }
    if (data.shopify) {
      target = 'shopify-handoff';
      label = 'Ver transferencia de Shopify';
      if (data.shopify.status === 'expired') {
        title = 'Transferencia en pausa';
        if (!adminView) detail = data.shopify.requestedAt ? 'Recibimos tu solicitud de reenvío.' : 'Solicita una nueva invitación para continuar con la entrega.';
      }
    }
    if (adminView && data.deliveryFailure && !data.manualGuideName) {
      title = 'No se pudo generar un archivo';
      detail = 'Falló ' + data.deliveryFailure + '. La entrega sigue pendiente. Reintenta la confirmación o adjunta la guía manual.';
      target = 'manual-delivery-guide';
      label = 'Adjuntar guía PDF';
    }
  } else if (data.reviewIssuePending) {
    title = 'Reporte técnico recibido';
    detail = adminView ? 'Revisa el problema que escribió el cliente y prepara la corrección.'
      : 'Tu Landing revisará el problema que reportaste. El plazo de revisión se reanudará al publicar la corrección.';
    if (adminView) { target = 'issue-for-admin'; label = 'Leer reporte técnico'; }
  } else if (data.adjustmentsPending) {
    title = 'Ajustes solicitados';
    detail = adminView ? 'Lee los cambios que pidió el cliente y prepara la versión revisada.'
      : 'Tu Landing está preparando la versión con tus ajustes. Mientras tanto, puedes consultar la propuesta enviada.';
    if (adminView) { target = 'adjustments'; label = 'Leer ajustes del cliente'; }
  } else {
    title = 'Propuesta en preparación';
    detail = adminView ? adminNextAction(data) : 'Tu Landing publicará la propuesta en esta ficha cuando esté lista.';
    if (adminView) { target = 'work-version'; label = 'Ir a la versión de trabajo'; }
  }
  const link = byId('next-action-link');
  byId('next-action-card').classList.toggle('client-stage-complete', delivered && !data.cancelled);
  byId('next-action-title').textContent = title;
  byId('next-action-detail').textContent = detail;
  const deadline = byId('next-action-deadline');
  const [deadlineLabel, deadlineValue] = nextActionDeadline(data);
  const milliseconds = Date.parse(deadlineValue);
  deadline.hidden = !Number.isFinite(milliseconds);
  if (!deadline.hidden) {
    deadline.querySelector('strong').textContent = deadlineLabel;
    const time = deadline.querySelector('time');
    time.dateTime = deadlineValue;
    time.textContent = new Intl.DateTimeFormat('es-MX', {
      timeZone: 'America/Mexico_City', dateStyle: 'medium', timeStyle: 'short',
    }).format(milliseconds) + ' (hora del centro de México)';
  }
  link.hidden = !target || !byId(target);
  if (!link.hidden) {
    link.href = '#' + target;
    link.textContent = label;
    link.onclick = () => {
      const destination = byId(target);
      if (destination instanceof HTMLDetailsElement) destination.open = true;
      if (destination?.matches('button, [tabindex]')) destination.focus({ preventScroll: true });
    };
  }
}

function nextActionDeadline(data) {
  if (data.cancelled) return [];
  if (data.stage === 'delivered') return ['Acceso a Mi proyecto hasta', data.projectAccessUntil];
  if (data.canApprove) return ['Fecha límite para responder', data.reviewDueAt];
  if (data.shopify) return data.shopify.status === 'pending' ? ['La invitación de Shopify vence el', data.shopify.expiresAt] : [];
  if (data.stage === 'approved') return ['Plazo para completar la entrega', data.deliveryDueAt];
  if (!data.published && !data.awaitingManualMaterials) return ['Fecha límite de la primera propuesta', data.firstProposalDueAt];
  return [];
}

function adminNextAction(data) {
  if (data.cancelled) {
    const cancellation = data.cancellation;
    if (!cancellation?.amountCents || cancellation.refundedAt) return 'Pedido cerrado. No hay acciones pendientes.';
    return cancellation.submittedAt ? 'Verifica la devolución y confirma que se completó.' : 'Tramita el reembolso aprobado y guarda su referencia.';
  }
  if (data.stage === 'delivered') {
    return data.supportSubmissions.some(item => !item.closedAt) ? 'Revisa el documento de soporte y cierra el ajuste cuando esté incorporado.' : '';
  }
  if (data.shopify) {
    return {
      'not-sent': 'Prepara la transferencia y registra la invitación enviada.',
      pending: 'Espera a que el cliente acepte la invitación.',
      expired: data.shopify.requestedAt ? 'Reenvía la invitación y regístrala en Seguimiento.' : 'La transferencia está en pausa hasta que el cliente solicite el reenvío.',
      accepted: data.deliveryQuality ? 'Confirma la entrega de Shopify.' : 'Guarda el control de calidad para confirmar la entrega.',
    }[data.shopify.status];
  }
  if (data.stage === 'approved') {
    if (!data.route) return 'Espera a que el cliente elija la entrega. Puedes preparar el ZIP y la guía para el vencimiento.';
    if (data.route === 'assisted' && !data.publicationDomain) return 'Espera a que el cliente registre su dominio.';
    if (!data.deliveryQuality) return 'Guarda el control de calidad para confirmar la entrega.';
    return data.route === 'self' ? 'Confirma la entrega y habilita las descargas.' : 'Verifica la publicación y confirma la entrega.';
  }
  if (data.awaitingManualMaterials) {
    if (data.files.length) return 'Revisa los archivos y confirma si los materiales están completos para iniciar el plazo.';
    return data.uploadOpen ? 'Espera a que el cliente suba sus materiales.' : 'Habilita la liga de carga para solicitar los materiales al cliente.';
  }
  if (data.draft) return data.published ? 'Revisa el borrador y usa «Enviar versión revisada».' : 'Revisa el borrador y usa «Enviar propuesta».';
  if (data.reviewIssuePending || (data.adjustment && data.adjustment.version === data.published)) {
    return 'Prepara la corrección y guárdala como borrador.';
  }
  return data.published ? 'Espera la aprobación o los comentarios del cliente.' : 'Prepara y guarda el borrador de la primera propuesta.';
}

function renderShopify({ shopify, stage }) {
  byId('shopify-handoff').hidden = !shopify;
  if (!shopify) return;
  const done = stage === 'delivered';
  byId('shopify-status').textContent = done ? 'Transferencia y entrega confirmadas.' : {
    'not-sent': 'Está pendiente enviar la invitación de transferencia desde Shopify.',
    pending: 'Invitación enviada. Está pendiente que el cliente la acepte en Shopify.',
    expired: shopify.requestedAt ? 'Se recibió la solicitud de reenvío.' : 'La invitación venció. La transferencia está en pausa.',
    accepted: 'La aceptación quedó verificada. Falta confirmar la entrega.',
  }[shopify.status];
  byId('shopify-dashboard-row').hidden = !adminView || done;
  byId('shopify-invite').hidden = !adminView || done || !['not-sent', 'expired'].includes(shopify.status);
  byId('shopify-invite').textContent = shopify.status === 'expired' ? 'Registrar nueva invitación' : 'Registrar invitación enviada';
  byId('shopify-resume').hidden = adminView || done || shopify.status !== 'expired' || Boolean(shopify.requestedAt);
  byId('shopify-accept').hidden = !adminView || done || !['pending', 'expired'].includes(shopify.status);
  byId('shopify-deliver').hidden = !adminView || done || shopify.status !== 'accepted';
  byId('shopify-guide-row').hidden = !adminView || !done;
}

function renderSupport(data) {
  byId('delivery-support').hidden = !data.supportUntil;
  byId('support-upload-panel').hidden = adminView || deliveryPreview || !data.supportOpen;
  byId('support-upload').hidden = adminView || deliveryPreview || !data.supportOpen;
  if (!data.supportUntil) return;
  const deadline = new Intl.DateTimeFormat('es-MX', { timeZone: 'America/Mexico_City', dateStyle: 'medium', timeStyle: 'short' }).format(new Date(data.supportUntil));
  byId('support-status').textContent = data.supportOpen ? 'Carga de contenido disponible hasta el ' + deadline
    : 'La carga de contenido cerró el ' + deadline;
  if (!adminView) {
    byId('delivery-support-heading').textContent = data.supportOpen ? 'Ayuda después de la entrega' : 'Soporte cerrado';
    byId('support-explanation').hidden = false;
    byId('support-explanation').textContent = data.supportOpen
      ? 'Tienes 7 días hábiles desde la entrega para resolver dudas de puesta en marcha o reportar fallas. Si quedó pendiente un aviso, una imagen o un texto acordado, puedes subirlo aquí para que lo incorporemos.'
      : 'El soporte incluido terminó. Puedes consultar tus envíos y usar las guías al final para actualizar el contenido por tu cuenta.';
    byId('support-contact').hidden = !data.supportOpen;
    byId('support-contact-link').href = 'mailto:equipo@tulanding.mx?subject=' +
      encodeURIComponent('Soporte de entrega · ' + data.folio);
  }
  byId('support-submissions-heading').hidden = adminView || !data.supportSubmissions.length;
  byId('support-submissions').hidden = !data.supportSubmissions.length;
  byId('support-submissions').replaceChildren(...data.supportSubmissions.map((submission, index) => {
    const item = document.createElement('li');
    item.id = 'support-submission-' + (index + 1);
    item.tabIndex = -1;
    const names = submission.files.map(index => data.files.find(file => file.index === index)?.name).filter(Boolean);
    const description = document.createElement('p');
    description.textContent = (submission.closedAt ? 'Incorporado' : 'Recibido · Pendiente de incorporar') + ' · ' + names.join(', ');
    item.append(description);
    if (submission.notes) {
      const notes = document.createElement('p');
      notes.textContent = submission.notes;
      item.append(notes);
    }
    if (adminView && submission.closedAt) {
      const preview = document.createElement('a');
      preview.href = '/correo-material-incorporado.html?' + new URLSearchParams({ folio: data.folio, envio: index + 1 });
      preview.textContent = 'Ver correo de cierre de prueba ↗';
      preview.target = '_blank';
      preview.rel = 'noopener';
      preview.dataset.workflowFocus = 'support-email:' + submission.id;
      item.append(preview);
    }
    if (adminView && !submission.closedAt) {
      if (!submission.accessRequestedAt) {
        const requestAccess = document.createElement('button');
        requestAccess.type = 'button';
        requestAccess.className = 'secondary';
        requestAccess.textContent = 'Registrar solicitud de acceso temporal';
        requestAccess.dataset.workflowFocus = 'support-access:' + submission.id;
        requestAccess.onclick = () => perform(() => ({ action: 'support-access', id: submission.id }), 'Solicitud registrada. Comparte la petición por el canal acordado.');
        item.append(requestAccess);
      } else {
        const access = document.createElement('p');
        access.textContent = 'Acceso temporal solicitado. Confirma su retiro al cerrar.';
        item.append(access);
        const preview = document.createElement('a');
        preview.href = '/correo-acceso-soporte.html?' + new URLSearchParams({ folio: data.folio, envio: index + 1 });
        preview.textContent = 'Ver correo de acceso temporal de prueba ↗';
        preview.target = '_blank';
        preview.rel = 'noopener';
        preview.dataset.workflowFocus = 'support-access-email:' + submission.id;
        item.append(preview);
      }
      const button = document.createElement('button');
      button.type = 'button';
      button.className = 'secondary';
      button.textContent = 'Cerrar ajuste';
      button.dataset.workflowFocus = 'support-close:' + submission.id;
      button.onclick = () => {
        const message = submission.accessRequestedAt
          ? '¿Confirmas que incorporaste los documentos y que ya se retiró el acceso temporal?'
          : '¿Confirmas que incorporaste los documentos de este envío?';
        confirmWorkflow(message, { action: 'close-support', id: submission.id, incorporated: true,
          accessRemoved: Boolean(submission.accessRequestedAt) }, 'Ajuste cerrado.');
      };
      item.append(button);
    }
    return item;
  }));
}

async function perform(makePayload, success, quiet = false, feedback = statusLine) {
  if (deliveryPreview && makePayload) return false;
  if (working || (quiet && backgroundRefresh)) return false;
  const controller = quiet ? new AbortController() : null;
  if (quiet) backgroundRefresh = controller;
  else {
    backgroundRefresh?.abort();
    working = true;
  }
  if (!quiet) feedback.textContent = 'Consultando el servidor…';
  try {
    const payload = makePayload ? await makePayload() : null;
    const response = await fetch(workflowUrl(), payload ? {
      method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(payload),
    } : { signal: controller?.signal });
    const data = await response.json();
    if (!adminView && [404, 410].includes(response.status)) {
      if (controller?.signal.aborted) return false;
      showProjectRecovery(response.status, data.folio || params.get('folio'));
      return false;
    }
    if (!response.ok) {
      if (adminView && data.deliveryFailure && workflow?.stage === 'approved') {
        workflow.deliveryFailure = data.deliveryFailure;
        renderNextAction(workflow);
      }
      throw new Error(data.error);
    }
    if (adminView && !data.published && !Object.hasOwn(data, 'firstProposalDueAt')) {
      // Keep the local preview usable while an older server process is still running.
      if (workflow && payload?.action !== 'confirm-files') {
        data.firstProposalDueAt = workflow.firstProposalDueAt;
        data.awaitingManualMaterials = workflow.awaitingManualMaterials;
        data.materialsRegisteredAt = workflow.materialsRegisteredAt;
      } else {
        try {
          const orders = await localOrderRequest('/api/admin/orders');
          const order = orders.find(item => item.folio === data.folio);
          if (order) {
            data.firstProposalDueAt = firstProposalSchedule(order)?.dueAt ?? null;
            data.awaitingManualMaterials = requiresManualMaterials(order) && !order.materialsRegisteredAt;
            data.materialsRegisteredAt = order.materialsRegisteredAt;
          }
        } catch {
          // The rest of Seguimiento is usable even if the date cannot be loaded.
        }
      }
    }
    if (controller?.signal.aborted) return false;
    const active = document.activeElement;
    if (!quiet || (!confirmDialog.open && !editedForms.size && JSON.stringify(data) !== JSON.stringify(workflow))) {
      render(data);
      if (!quiet) feedback.textContent = success;
      restoreWorkflowFocus(active, quiet ? byId('version') : feedback, payload?.action);
    }
    return true;
  } catch (error) {
    if (!quiet) feedback.textContent = error.message || 'No se pudo completar la acción.';
    return false;
  } finally {
    if (quiet) {
      if (backgroundRefresh === controller) backgroundRefresh = null;
    } else working = false;
  }
}

function restoreWorkflowFocus(previous, fallback, action) {
  if (action === 'adjustments' && !byId('client-adjustments-pending').hidden) {
    byId('client-adjustments-pending').focus();
    return;
  }
  if (action === 'approve' && !adminView && !byId('client-delivery').hidden) {
    byId('client-delivery-title').focus();
    return;
  }
  if (!previous || previous === document.body) return;
  const usable = element => element?.isConnected && !element.disabled && element.getClientRects().length > 0;
  if (usable(previous)) return;
  const key = previous.dataset.workflowFocus;
  const replacement = key && [...document.querySelectorAll('[data-workflow-focus]')]
    .find(element => element.dataset.workflowFocus === key && usable(element));
  const deliveryChoice = action === 'approve' && byId('delivery-route').elements.route;
  (replacement || (usable(deliveryChoice) && deliveryChoice) || fallback).focus();
}

function encode(file) {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onerror = () => reject(reader.error);
    reader.onload = () => resolve({ name: file.name, content: reader.result.split(',')[1] });
    reader.readAsDataURL(file);
  });
}

function bindForm(id, makePayload, message, feedback) {
  byId(id).addEventListener('submit', async event => {
    event.preventDefault();
    if (await perform(() => makePayload(event.target), message, false, feedback)) {
      event.target.reset();
      editedForms.delete(event.target);
    }
  });
}

byId('refresh').onclick = () => {
  if (!editedForms.size) perform(null, 'Seguimiento actualizado.');
  else statusLine.textContent = 'Guarda o limpia los cambios del formulario antes de actualizar.';
};
byId('rotate-project-access').onclick = () => {
  confirmWorkflow('¿Reemplazar el acceso? Las ligas y la clave enviadas anteriormente dejarán de funcionar.',
    { action: 'rotate-project-access', confirmed: true }, 'Acceso reemplazado. La nueva liga está en Seguimiento.');
};
document.addEventListener('input', event => {
  if (event.target.form) editedForms.add(event.target.form);
});
document.addEventListener('reset', event => editedForms.delete(event.target));
function refreshVisibleWorkflow() {
  if (params.has('folio') && !document.hidden && !confirmDialog.open && !editedForms.size &&
      byId('project-recovery').hidden) perform(null, '', true);
}
window.setInterval(refreshVisibleWorkflow, 5000);
window.addEventListener('focus', refreshVisibleWorkflow);
document.addEventListener('visibilitychange', refreshVisibleWorkflow);
byId('shopify-invite').onclick = () => perform(() => ({ action: 'shopify-invite' }), 'Invitación registrada en Seguimiento.');
byId('shopify-resume').onclick = () => perform(() => ({ action: 'shopify-resume' }), 'Solicitud de reenvío registrada.');
byId('shopify-accept').onclick = () => {
  confirmWorkflow('¿Comprobaste en Shopify que el cliente aceptó la transferencia?',
    { action: 'shopify-accept', verified: true }, 'Aceptación registrada.');
};
byId('shopify-deliver').onclick = () => {
  confirmWorkflow('¿El cliente ya tiene acceso de propietario y verificaste los permisos temporales?',
    { action: 'shopify-deliver', verified: true }, 'Entrega de Shopify confirmada.');
};
bindForm('refund-request-form', form => ({
  action: 'register-cancellation',
  receivedAt: projectInstantFromWallTime(Date.parse(form.elements.receivedAt.value + 'Z')).toISOString(),
  reason: form.elements.reason.value,
  ...(!form.elements.refundMethod.disabled && { refundMethod: form.elements.refundMethod.value }),
}), 'Solicitud registrada. Revisa el cálculo antes de aprobar.', byId('refund-feedback'));
byId('approve-refund').onclick = () => confirmWorkflow('¿Confirmas la decisión y autorizas el aviso al cliente?',
  { action: 'approve-cancellation' }, 'Decisión registrada y aviso preparado.');
bindForm('refund-submitted-form', form => ({ action: 'record-refund-submitted', reference: form.elements.reference.value }),
  'Trámite registrado y aviso preparado.', byId('refund-feedback'));
byId('refund-completed').onclick = () => confirmWorkflow('¿Verificaste en Stripe o en tu banco que la devolución se completó?',
  { action: 'confirm-refund-completed', verified: true }, 'Pedido cerrado: cancelado y reembolsado.');

bindForm('request-files-form', form => ({ action: 'request-files', description: form.elements.description.value }),
  'Liga de carga habilitada. Ya puedes revisar el correo de prueba.');
byId('confirm-files').onclick = () => perform(() => ({ action: 'confirm-files' }), 'Materiales completos registrados.');
byId('publish').onclick = () => {
  const note = byId('shopify-scope-note');
  const firstShopifyProposal = workflow.plan === 'Shopify Inicial' && !workflow.published;
  note.required = firstShopifyProposal && Boolean(workflow.shopifyIntegrationRequest);
  if (note.required && !note.value.trim()) {
    note.value = '';
    note.reportValidity();
    return;
  }
  perform(() => ({ action: 'publish', version: workflow.draft,
    ...(firstShopifyProposal && { shopifyScopeNote: note.value.trim() }),
  }), 'Archivos verificados. Versión habilitada en Mi proyecto.');
};
byId('confirm-delivery').onclick = () => {
  confirmWorkflow('¿Habilitar el ZIP y la guía de la versión aprobada en Mi proyecto?',
    { action: 'confirm-delivery', version: workflow.published }, 'Entrega confirmada. El cliente ya puede descargar sus archivos.');
};
byId('approve').onclick = () => {
  const form = byId('delivery-route');
  const route = form.elements.route.value;
  if (!form.hidden && !route) {
    byId('delivery-route-feedback').textContent = 'Elige cómo quieres recibir tu landing antes de aprobar.';
    form.elements.route.focus();
    form.elements.route.reportValidity();
    return;
  }
  confirmWorkflow('Confirmo que revisé y apruebo la versión ' + workflow.published +
    ' de la propuesta para continuar con la entrega. Si detecto un error en algo acordado, puedo reportarlo por el canal de soporte.',
    { action: 'approve', version: workflow.published, ...(route && { route }) },
    route ? 'Propuesta aprobada y forma de entrega guardada.' : 'Propuesta aprobada.');
};
byId('delivery-route').onsubmit = event => {
  event.preventDefault();
  const form = event.currentTarget;
  perform(() => ({ action: 'delivery-route', route: form.elements.route.value }), 'Forma de entrega guardada.', false,
    byId('delivery-route-feedback'))
    .then(saved => { if (saved) editedForms.delete(form); });
};
const draftFeedback = byId('draft-feedback');
const draftInput = byId('draft-form').elements.draft;
draftInput.addEventListener('change', () => {
  const file = draftInput.files[0];
  draftFeedback.textContent = !file ? 'Selecciona un HTML de hasta 1 MiB.'
    : file.size > 1024 * 1024 ? 'El archivo supera 1 MiB. Selecciona un HTML más ligero.'
    : file.name + ' seleccionado. Pulsa «Guardar borrador» para generar la liga privada.';
});
bindForm('draft-form', async form => {
  const file = form.elements.draft.files[0];
  const pastedHtml = form.elements.draftHtml.value.trim();
  if (Boolean(file) === Boolean(pastedHtml)) {
    throw new Error('Adjunta un archivo HTML o pega el contenido del borrador.');
  }
  if (file && !/\.html?$/i.test(file.name)) throw new Error('Selecciona un archivo HTML (.html o .htm).');
  if (file?.size > 1024 * 1024) throw new Error('El archivo supera 1 MiB. Selecciona un HTML más ligero.');
  return { action: 'draft', html: file ? await file.text() : pastedHtml };
}, 'Borrador guardado. Abre «Revisar borrador privado» debajo de este formulario.', draftFeedback);
bindForm('upload-form', async form => ({ action: 'files', files: await Promise.all([...form.elements.attachments.files].map(encode)) }), 'Archivos recibidos por Tu Landing.');
bindForm('support-upload', async form => ({ action: 'support-files', notes: form.elements.notes.value,
  files: await Promise.all([...form.elements.attachments.files].map(encode)) }),
'Recibimos tu contenido. Puedes ver el estado del envío en esta sección.', byId('support-upload-feedback'));
byId('client-adjustments').addEventListener('click', event => {
  const button = event.currentTarget;
  const form = byId('adjust-form');
  const expand = form.hidden;
  button.setAttribute('aria-expanded', String(expand));
  form.hidden = !expand;
  if (expand) form.elements.notes.focus();
});
bindForm('adjust-form', form => ({ action: 'adjustments', version: workflow.published, notes: form.elements.notes.value }), 'Ajustes recibidos por Tu Landing.');
bindForm('issue-form', form => ({ action: 'report-issue', version: workflow.published, notes: form.elements.notes.value }), 'Reporte recibido por Tu Landing.');
byId('publication-domain').onsubmit = event => {
  event.preventDefault();
  const form = event.currentTarget;
  perform(() => ({ action: 'publication-domain', domain: form.elements.domain.value }), 'Dominio guardado en Seguimiento.')
    .then(saved => { if (saved) editedForms.delete(form); });
};
bindForm('delivery-proposals', form => ({ action: 'generate-proposals-pdf', version: workflow.published,
  proposals: Object.fromEntries(new FormData(form)) }), 'PDF generado. Ábrelo desde la lista de archivos guardados para revisarlo.', byId('delivery-proposals-feedback'));
bindForm('final-delivery-files', async form => {
  const pdf = form.elements.pdf.files[0];
  const logos = [...form.elements.logos.files];
  const documents = [...form.elements.documents.files];
  if (!pdf && !logos.length && !documents.length) throw new Error('Selecciona un archivo para guardar.');
  if (logos.length > 3 || documents.length > 3 || [pdf, ...logos, ...documents].some(file => file?.size > 3 * 1024 * 1024)) {
    throw new Error('Adjunta hasta tres archivos por tipo, con un máximo de 3 MiB por archivo.');
  }
  return { action: 'final-delivery-files', version: workflow.published,
    pdf: pdf ? await encode(pdf) : undefined, logos: await Promise.all(logos.map(encode)), documents: await Promise.all(documents.map(encode)) };
}, 'Archivos guardados. La entrega aún no está confirmada. Revisa la modalidad y completa el control de calidad.', byId('final-delivery-feedback'));
bindForm('delivery-quality', form => ({ action: 'confirm-quality', version: workflow.published, route: workflow.route,
  contentChecked: form.elements.contentChecked.checked, handoffChecked: form.elements.handoffChecked.checked,
  fallbackReady: !byId('fallback-quality').hidden && form.elements.fallbackReady.checked }), 'Control de calidad guardado y referencias verificadas.');
bindForm('manual-delivery-guide', async form => {
  const file = form.elements.guide.files[0];
  if (!file || file.size > 3 * 1024 * 1024) throw new Error('Selecciona una guía PDF de hasta 3 MiB.');
  return { action: 'save-delivery-guide', version: workflow.published, guide: await encode(file) };
}, 'Guía guardada. Revisa el control de calidad antes de confirmar la entrega.', byId('manual-delivery-guide-feedback'));
byId('publication-form-test').addEventListener('submit', async event => {
  event.preventDefault();
  const form = event.currentTarget;
  const { url, type, email, received } = form.elements;
  if (await perform(() => ({ action: 'request-publication-form-test', version: workflow.published,
    url: url.value, type: type.value, email: email.value, received: received.checked }), 'La confirmación ya aparece en Mi proyecto.')) {
    received.checked = false;
    editedForms.delete(form);
  }
});
byId('client-form-email').addEventListener('submit', async event => {
  event.preventDefault();
  const form = event.currentTarget;
  if (await perform(() => ({ action: 'set-publication-form-email', email: form.elements.email.value }),
    'Correo del formulario guardado.')) editedForms.delete(form);
});
for (const [button, received] of [['client-form-received', true], ['client-form-missing', false]]) {
  byId(button).onclick = () => perform(() => ({ action: 'respond-publication-form-test',
    testId: workflow.publicationFormPendingTest.id, received }),
  received ? 'Recepción confirmada.' : 'Avisamos a Tu Landing que no recibiste la prueba.');
}
bindForm('assisted-handoff', form => ({ action: 'confirm-publication', version: workflow.published,
  url: form.elements.url.value, verified: form.elements.verified.checked }), 'Publicación y entrega confirmadas.');
byId('project-session-close').onclick = async () => {
  const button = byId('project-session-close');
  button.disabled = true;
  try {
    await localOrderRequest('/api/project/logout', { folio: workflow.folio });
    location.replace('/mi-proyecto.html');
  } catch (error) {
    statusLine.textContent = error.message || 'No se pudo cerrar el acceso. Intenta de nuevo.';
    button.disabled = false;
  }
};
if (adminView) perform(null, '');
else openClientWorkspace();
