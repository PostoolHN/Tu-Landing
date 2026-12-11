const storageKey = 'tulanding:admin-projects';
const form = document.querySelector('#project-form');
const fields = form.elements;
const list = document.querySelector('#project-list');
const search = document.querySelector('#project-search');
const filter = document.querySelector('#project-filter');
document.querySelector('#admin-sign-out').hidden = !document.querySelector('meta[name="tulanding-admin-access"]');
const paidOrder = document.querySelector('#paid-order');
const paidDetails = document.querySelector('#paid-order-details');
const followup = document.querySelector('#post-proposal-followup');
const projectViews = document.querySelector('#project-views');
const sampleButton = document.querySelector('#sample-project');
const sendProposal = document.querySelector('#send-proposal');
const clientReview = document.querySelector('#client-review');
const workspace = document.querySelector('#project-workspace');
const workLink = document.querySelector('#project-work-link');
const proposalUrlForm = document.querySelector('#proposal-url-form');
const proposalUrlStatus = document.querySelector('#proposal-url-status');
const title = document.querySelector('#project-title');
const next = document.querySelector('#project-next');
const nextPanel = document.querySelector('#project-next-panel');
const preparationControls = document.querySelector('#followup-preparation-controls');
const reviewControls = document.querySelector('#followup-review-controls');
const deliveryControls = document.querySelector('#followup-delivery');
const advanceDeliveryDemo = document.querySelector('#advance-delivery-demo');
const result = document.querySelector('#project-result');
const preview = document.querySelector('#delivery-preview');
const saveButton = form.querySelector('[type="submit"]');
const orderEditForm = document.querySelector('#order-edit-form');
const stages = { new: 'En preparación', review: 'En revisión del cliente', approved: 'Propuesta aprobada' };
const checks = ['packageReady', 'published', 'accessUsed', 'accessRemoved', 'delivered'];
const materialRequestForm = document.querySelector('#material-request-form');
const cancellationForm = document.querySelector('#order-cancellation-form');
const cancellationResult = document.querySelector('#order-cancellation-result');
const proposalDateFormat = new Intl.DateTimeFormat('es-MX', {
  timeZone: projectTimeZone, dateStyle: 'full', timeStyle: 'short',
});
let selected = '';
let activeProject;
let materialUrls = [];
let manualOrderRequest;

function readProjects() {
  return readDemoProjects();
}

function deliveryBlock(project) {
  if (project.cancellation) return 'La operación del pedido está detenida por cancelación.';
  if (project.stage !== 'approved') return 'Registra la aprobación de la propuesta.';
  if (!project.route) return 'Esperando que el cliente elija la forma de entrega.';
  if (hasProjectWorkflow(project) && project.route === 'assisted' && !project.publication) return 'Esperando que el cliente registre su dominio o elija un enlace provisional.';
  if (hasProjectWorkflow(project) && project.route !== 'shopify' && !project.archiveKey && !project.archiveReady) return 'Adjunta el ZIP de la versión aprobada. La guía se agrega al guardar.';
  if (!project.packageReady) return project.route === 'shopify' ? 'Confirma la transferencia de la tienda.' : 'Prepara el ZIP y la guía.';
  if (project.route === 'assisted' && (!project.published || !project.url)) return 'Verifica la publicación y registra su enlace.';
  if (project.accessUsed && !project.accessRemoved) return 'Verifica el retiro de todos los permisos temporales.';
  return '';
}

function publicationDeadline(project) {
  if (project?.cancellation || project?.route === 'self' || project?.published) return null;
  return projectDeliverySchedule(project);
}

function publicationFallbackAvailable(project) {
  return Boolean(project.archiveKey && project.packageReady && (!project.accessUsed || project.accessRemoved));
}

function applyPublicationDeadline(project) {
  const schedule = publicationDeadline(project);
  if (!schedule || project.delivered) return;
  const now = projectWorkflowNow(project);
  const due = Date.parse(schedule.due);
  if (now >= due && publicationFallbackAvailable(project)) {
    project.deliveryFallbackAt = new Date(now).toISOString();
    project.deliveredAt = project.deliveryFallbackAt;
    project.route = 'self';
    project.delivered = true;
    project.supportMaterials = { id: crypto.randomUUID(), until: addProjectBusinessDays(new Date(now), 7) };
    recordProjectEvent(project, 'Sistema', 'Venció el plazo de publicación. Entrega por ZIP y guía registrada (prueba)');
  } else if (now < due && now >= Date.parse(schedule.reminder) && !project.publicationReminderAt) {
    project.publicationReminderAt = new Date(now).toISOString();
    recordProjectEvent(project, 'Sistema', 'Recordatorio de publicación preparado (prueba)');
  }
}

function applyReviewDeadline(project) {
  const schedule = projectReviewSchedule(project);
  if (!schedule || project.cancellation) return;
  const now = projectWorkflowNow(project);
  if (now >= Date.parse(schedule.due)) {
    project.stage = 'approved';
    project.approvedAt = new Date(now).toISOString();
    project.approvalMethod = 'expired';
    if (project.plan === 'Shopify Inicial') project.route = 'shopify';
    else if (project.deliveryPreference) project.route = project.deliveryPreference;
    recordProjectEvent(project, 'Sistema', 'Propuesta aprobada por vencimiento. Aviso de entrega preparado (prueba)');
  } else if (now >= Date.parse(schedule.reminder) && project.reviewReminderFor !== schedule.due) {
    project.reviewReminderFor = schedule.due;
    recordProjectEvent(project, 'Sistema', 'Recordatorio de revisión preparado (prueba)');
  }
}

function renderPublicationDeadline(project) {
  const schedule = publicationDeadline(project);
  const panel = document.querySelector('#delivery-deadline-panel');
  const message = document.querySelector('#delivery-deadline-status');
  const email = document.querySelector('#delivery-automatic-email');
  const due = schedule && Date.parse(schedule.due);
  const expired = due && projectWorkflowNow(project) >= due;
  panel.hidden = !project.deliveryFallbackAt && (!due || project.delivered);
  message.textContent = project.deliveryFallbackAt
    ? 'Entregado con archivos · dominio pendiente. ' + (projectSupportIsOpen(project)
      ? 'Soporte abierto hasta el ' + proposalDateFormat.format(new Date(project.supportMaterials.until)) + '.'
      : 'Soporte cerrado. La descarga del ZIP y la guía siguen disponibles.')
    : expired ? 'Venció el plazo. Verifica el ZIP con la guía, el retiro de accesos temporales y el estado de privacidad que corresponda.'
    : due ? 'Fecha límite de entrega y dominio · ' + workflowDate(due) + ' Si sigue pendiente, se entregará el ZIP con la guía cuando estén listos.'
      + (project.publicationReminderAt ? ' Recordatorio preparado (prueba).' : '') : '';
  email.hidden = !project.deliveryFallbackAt;
  email.href = demoProjectLink('correo-entrega.html', project.folio);
  advanceDeliveryDemo.hidden = !project.deliveryDeadlineDemo
    || (project.delivered ? !projectSupportIsOpen(project) : !schedule);
  advanceDeliveryDemo.textContent = project.delivered ? 'Simular cierre del soporte' : 'Simular vencimiento de 7 días hábiles';
  const tracking = document.querySelector('#shopify-transfer-tracking');
  tracking.hidden = project.plan !== 'Shopify Inicial' || project.stage !== 'approved' || Boolean(project.delivered || project.cancellation);
  const invite = document.querySelector('#record-shopify-invite');
  const demoInvite = document.querySelector('#shopify-demo-invite');
  demoInvite.hidden = !project.paidDemo || project.paymentSource === 'external' || !project.shopifyInviteAt || shopifyTransferPaused(project);
  demoInvite.href = demoProjectLink('correo-shopify-invitacion-demo.html', project.folio);
  const pauseEmail = document.querySelector('#shopify-pause-email');
  pauseEmail.hidden = !shopifyTransferPaused(project);
  pauseEmail.href = demoProjectLink('correo-shopify-pausa.html', project.folio);
  const inviteExpires = shopifyInviteExpiresAt(project);
  const invitePending = projectWorkflowNow(project) < inviteExpires;
  invite.hidden = invitePending || Boolean(project.shopifyInviteAcceptedAt);
  invite.textContent = project.shopifyInviteAt ? 'Registrar nueva invitación' : 'Registrar invitación enviada';
  document.querySelector('#shopify-transfer-status').textContent = project.shopifyInviteAcceptedAt
    ? 'Invitación aceptada. Verifica la transferencia y los accesos en Shopify. Después, confirma la entrega para iniciar el soporte.'
    : invitePending
    ? 'Transferencia pendiente de aceptación. Vencimiento estimado · ' + workflowDate(inviteExpires)
    : project.shopifyResumeRequestedAt ? 'Solicitud de reenvío recibida · ' + workflowDate(project.shopifyResumeRequestedAt) + '. Reenvía la invitación desde Shopify y regístrala aquí.'
    : project.shopifyInviteAt ? 'Transferencia en pausa. La invitación venció el ' + workflowDate(inviteExpires) + '. Espera la solicitud del cliente.'
      : 'Inicia la transferencia en el Dev Dashboard y registra aquí que enviaste la invitación.';
  const transferHistory = document.querySelector('#shopify-transfer-history');
  transferHistory.textContent = [
    project.shopifyPreviousInviteExpiredAt && 'Invitación anterior vencida · ' + workflowDate(project.shopifyPreviousInviteExpiredAt),
    project.shopifyPreviousResumeRequestedAt && 'Solicitud atendida · ' + workflowDate(project.shopifyPreviousResumeRequestedAt),
    shopifyTransferPaused(project) && 'Vencimiento · ' + workflowDate(inviteExpires),
  ].filter(Boolean).join(' | ');
  transferHistory.hidden = !transferHistory.textContent;
}

document.querySelector('#record-shopify-invite').addEventListener('click', async () => {
  const folio = selected;
  try {
    const project = await writeDemoProjects(data => {
      const order = data.projects.find(item => item.folio === folio);
      if (order?.plan !== 'Shopify Inicial' || order.stage !== 'approved' || order.delivered || order.cancellation || order.shopifyInviteAcceptedAt) return;
      if (Date.now() < shopifyInviteExpiresAt(order)) return;
      if (order.shopifyInviteAt) {
        order.shopifyPreviousInviteExpiredAt = new Date(shopifyInviteExpiresAt(order)).toISOString();
        order.shopifyPreviousResumeRequestedAt = order.shopifyResumeRequestedAt || null;
        delete order.shopifyResumeRequestedAt;
      }
      order.shopifyInviteAt = new Date().toISOString();
      recordProjectEvent(order, 'Tu Landing', 'Envío de invitación de Shopify registrado');
      return order;
    });
    if (project && selected === folio) selectProject(project);
  } catch {
    result.textContent = 'No se pudo registrar la invitación.';
  }
});

function status(project) {
  if (project.archivedAt) return 'Archivado · ' + (project.cancellation?.refundedAt ? 'Cancelado y reembolsado' : project.cancellation?.approvedAt ? 'Cancelado' : 'Entregado');
  if (project.cancellation?.refundedAt) return 'Cancelado y reembolsado';
  if (project.cancellation?.approvedAt) return project.cancellation.amountCents ? 'Cancelado · Reembolso pendiente' : 'Cancelado';
  if (project.cancellation?.rejectedAt) return 'Solicitud rechazada';
  if (project.cancellation) return 'Cancelación registrada';
  if (project.delivered) return 'Entregado';
  if (shopifyTransferPaused(project)) return 'Transferencia Shopify en pausa';
  if (project.reviewIssue && !project.reviewIssue.resolved) return 'Aviso pendiente de revisar';
  if (!project.proposalSentAt && (project.materialRequest?.status === 'pending' || hasPendingGeneralMaterials(project)
    || (project.stage === 'new' && requiresManualMaterials(project) && !project.materialsRegisteredAt))) return 'Esperando materiales';
  if (project.stage === 'review' && project.feedback && !project.revisedReady) return 'Ajustes recibidos';
  if (project.stage !== 'approved') return stages[project.stage];
  if (project.accessUsed && !project.accessRemoved && (project.published || project.route === 'shopify' && project.packageReady)) return 'Retiro de accesos pendiente';
  return deliveryBlock(project) ? 'Preparando entrega' : 'Listo para entregar';
}

function draft() {
  const { client, plan, route, stage, url } = fields;
  return {
    client: client.value.trim(), plan: plan.value, route: route.value, stage: stage.value,
    paymentSource: activeProject?.paymentSource, paidDemo: activeProject?.paidDemo, publication: activeProject?.publication,
    quoteDetails: activeProject?.quoteDetails,
    cancellation: activeProject?.cancellation,
    archiveReady: Boolean(activeProject?.archiveKey || fields.deliveryArchive.files.length),
    url: url.disabled ? '' : url.value.trim(),
    ...Object.fromEntries(checks.map(key => [key, !fields[key].disabled && fields[key].checked])),
  };
}

function renderForm() {
  const shopify = fields.plan.value === 'Shopify Inicial';
  const showShopifyOwner = !selected && shopify;
  document.querySelector('#external-shopify-owner').hidden = !showShopifyOwner;
  fields.externalShopifyOwner.disabled = !showShopifyOwner;
  for (const option of fields.route.options) {
    option.disabled = Boolean(option.value) && (option.value === 'shopify') !== shopify;
  }
  if (shopify && (!hasProjectWorkflow(activeProject) || fields.stage.value === 'approved')) fields.route.value = 'shopify';
  else if (fields.route.value === 'shopify') fields.route.value = '';

  const assisted = fields.route.value === 'assisted';
  const canPrepare = fields.stage.value === 'approved' && Boolean(fields.route.value)
    && (!assisted || !hasProjectWorkflow(activeProject) || Boolean(activeProject.publication));
  const archive = Boolean(hasProjectWorkflow(activeProject) && fields.stage.value === 'approved' && !shopify);
  document.querySelector('#delivery-handoff-guide').textContent = shopify
    ? 'Transfiere la tienda en Shopify y entrega la guía de administración por el canal acordado. Shopify envía su propia invitación de transferencia.'
    : 'Adjunta el ZIP de la versión aprobada con todos los recursos del sitio. Al guardar, Tu Landing agrega la guía de publicación dentro del ZIP. Cuando confirmes la entrega, el correo de prueba mostrará los enlaces de descarga.';
  document.querySelector('#delivery-package-label').textContent = shopify
    ? 'El cliente aceptó la transferencia y tiene la guía de administración'
    : 'Revisé que el ZIP incluye los archivos y recursos de la versión aprobada';
  document.querySelector('#delivery-archive-field').hidden = !archive;
  fields.deliveryArchive.disabled = !archive;
  const archiveStatus = document.querySelector('#delivery-archive-status');
  archiveStatus.hidden = !archive || !activeProject?.archiveName;
  archiveStatus.textContent = activeProject?.archiveName ? 'ZIP guardado: ' + activeProject.archiveName : '';
  document.querySelector('#delivery-checks').hidden = !canPrepare && !archive;
  fields.packageReady.disabled = !canPrepare && !archive;
  document.querySelector('#publication-check').hidden = !assisted;
  document.querySelector('#access-check').hidden = !assisted && !shopify;
  document.querySelector('#access-confirmation').hidden = (!assisted && !shopify) || !fields.accessUsed.checked;
  fields.published.disabled = !assisted;
  fields.url.disabled = !assisted;
  fields.accessUsed.disabled = !assisted && !shopify;
  fields.accessRemoved.disabled = fields.accessUsed.disabled || !fields.accessUsed.checked;
  const block = deliveryBlock(draft());
  fields.delivered.disabled = Boolean(block);
  if (block) fields.delivered.checked = false;
  saveButton.textContent = fields.delivered.checked ? 'Guardar y confirmar entrega' : 'Guardar proyecto';
  next.textContent = !selected ? 'Registra el pago externo y lo acordado para abrir la ficha de seguimiento.'
    : activeProject?.delivered ? 'Entrega confirmada.'
    : hasProjectWorkflow(activeProject) && activeProject.stage !== 'approved'
    ? ({ new: 'Pago confirmado. Abre el enlace de trabajo para revisar la propuesta y envíala cuando esté lista.', review: !activeProject.proposalSentAt && !activeProject.feedback ? 'Enlace asignado. Revisa la propuesta antes de enviarla al cliente.' : activeProject.feedback && !activeProject.revisedReady ? 'Aplica la ronda de ajustes y marca la versión revisada lista.' : 'El cliente ya puede revisar la propuesta. La aprobación se registra desde su vista.' })[activeProject.stage]
    : block || (fields.delivered.checked ? 'Guarda el proyecto para registrar la entrega.' : 'Marca la confirmación cuando el paquete esté listo para el cliente.');
  const pendingIssue = activeProject?.reviewIssue && !activeProject.reviewIssue.resolved;
  const materialRequest = activeProject?.materialRequest;
  const materialFollowup = document.querySelector('#project-material-followup');
  materialFollowup.hidden = !['pending', 'received'].includes(materialRequest?.status) || Boolean(activeProject?.delivered);
  if (!materialFollowup.hidden) {
    materialFollowup.querySelector('a').textContent = materialRequest.status === 'pending'
      ? 'Archivo pendiente: ' + materialRequest.description + '. Motivo: ' + materialRequest.reason
      : 'Ver archivo de reemplazo: ' + materialRequest.receivedName;
  }
  document.querySelector('#project-report-link').hidden = !pendingIssue;
  const awaitingMaterial = hasPendingGeneralMaterials(activeProject) && !activeProject.proposalSentAt && !activeProject.delivered;
  if (pendingIssue) next.textContent = 'Revisa el aviso del cliente y comprueba el ajuste señalado antes de marcarlo como revisado.';
  else if (awaitingMaterial) next.textContent = 'Carga inicial pendiente: logo, textos, fotos y demás archivos acordados para el pedido.';
  else if (requiresManualMaterials(activeProject) && !activeProject.materialsRegisteredAt && !activeProject.proposalSentAt) next.textContent = 'Registra los materiales completos para iniciar el plazo de la primera propuesta.';
  preview.hidden = Boolean(block) || !assisted;
  const owner = document.querySelector('#project-owner');
  owner.hidden = !hasProjectWorkflow(activeProject);
  if (!owner.hidden) {
    const project = activeProject;
    const clientReviewPending = project.stage === 'review' && project.proposalSentAt && (!project.feedback || project.revisedReady);
    owner.textContent = project.delivered ? 'Entrega completada'
      : !pendingIssue && (awaitingMaterial || clientReviewPending || (project.stage === 'approved'
        && (!project.route || (project.route === 'assisted' && !project.publication)))) ? 'Le toca al cliente' : 'Te toca a ti';
  }
}

function localAttention(project) {
  if (project.cancellation) return project.cancellation.percent === 0 ? null
    : ['Cancelación por revisar', 'Ver cancelación', 'order-cancellation'];
  if (project.reviewIssue && !project.reviewIssue.resolved) return ['Reporte del cliente pendiente', 'Abrir reporte', 'paid-order-issue'];
  if (project.delivered) return project.supportMaterials?.submissions?.some(entry => !entry.incorporatedAt)
    ? ['Contenido recibido en soporte', 'Revisar contenido', 'support-material-details', project.supportMaterials.until] : null;
  if (project.shopifyResumeRequestedAt && shopifyTransferPaused(project)) return ['El cliente pidió reenviar la invitación', 'Abrir transferencia', 'followup-delivery'];
  if (project.feedback && !project.revisedReady && project.stage === 'review') return ['Ajustes solicitados por el cliente', 'Revisar ajustes', 'followup-review'];
  if (project.stage === 'approved' && (project.route === 'self' || project.publication || project.shopifyInviteAcceptedAt)) return ['Entrega por confirmar', 'Abrir entrega', 'followup-delivery'];
  if (project.stage !== 'new') return null;
  if (requiresManualMaterials(project) && !project.materialsRegisteredAt) {
    if (project.generalMaterials?.status === 'received') return ['Materiales recibidos por verificar', 'Abrir preparación', 'followup-preparation'];
    if (project.generalMaterials?.status === 'pending') return null;
    return ['Materiales del pedido manual pendientes', 'Abrir preparación', 'followup-preparation'];
  }
  return ['Primera propuesta pendiente', 'Abrir preparación', 'followup-preparation', project.firstProposalSchedule?.dueAt];
}

function renderAttention(projects) {
  const queue = document.querySelector('#attention-list');
  const demo = new URLSearchParams(location.search).get('demo') === 'atencion';
  document.querySelector('#attention-demo-note').hidden = !demo;
  queue.replaceChildren();
  for (const project of projects) {
    if (demo && !project.attentionExample) continue;
    const hosted = localOrderBackend && /^TL-L\d+$/.test(project.folio);
    const attention = hosted ? project.attention : localAttention(project);
    if (!attention) continue;
    const [reason, label, target, deadline] = attention;
    const item = document.createElement('li');
    const detail = document.createElement('div');
    const name = document.createElement('strong');
    const meta = document.createElement('p');
    const action = document.createElement('a');
    name.textContent = project.folio + ' · ' + project.client;
    meta.textContent = reason + (Number.isFinite(Date.parse(deadline))
      ? ' · Límite ' + proposalDateFormat.format(new Date(deadline)) : '');
    action.className = 'secondary';
    action.textContent = label;
    action.href = hosted ? '/seguimiento-local?' + new URLSearchParams({ folio: project.folio }) + '#' + target : '#' + target;
    if (!hosted) action.addEventListener('click', event => {
      event.preventDefault();
      history.replaceState(null, '', '#' + target);
      selectProject(project);
      const destination = document.getElementById(target);
      if (destination instanceof HTMLDetailsElement) destination.open = true;
      destination?.scrollIntoView({ block: 'start' });
    });
    detail.append(name, meta);
    item.append(detail, action);
    queue.append(item);
  }
  document.querySelector('#attention-count').textContent = String(queue.children.length);
  document.querySelector('#attention-empty').hidden = queue.children.length > 0;
}

function renderList() {
  const focusedFolio = document.activeElement?.dataset.orderFolio;
  let focusReplacement;
  const term = search.value.trim().toLowerCase();
  const connectedDemo = new URLSearchParams(location.search).get('vista') === 'conexion' && Boolean(activeProject?.connectedDemo);
  document.querySelector('#connected-demo-banner').hidden = !connectedDemo;
  const available = readProjects().projects.filter(project => !connectedDemo || project.folio === selected);
  renderAttention(available);
  const projects = available.filter(project =>
    (filter.value === 'archived' ? Boolean(project.archivedAt) : !project.archivedAt &&
    (!filter.value || (filter.value === 'materials' ? status(project) === 'Esperando materiales' : filter.value === 'reports'
      ? project.reviewIssue && !project.reviewIssue.resolved
      : filter.value === (project.delivered ? 'delivered' : project.stage)))) &&
    [project.folio, project.client].some(value => value.toLowerCase().includes(term)));
  list.replaceChildren();
  document.querySelector('#project-list-count').textContent = String(projects.length);
  if (!projects.length) {
    const empty = document.createElement('li');
    empty.textContent = term ? 'No hay coincidencias.' : 'Aún no hay proyectos.';
    list.append(empty);
  }
  for (const project of projects) {
    const item = document.createElement('li');
    const button = document.createElement('button');
    const detail = document.createElement('small');
    button.type = 'button';
    button.className = 'secondary';
    button.dataset.orderFolio = project.folio;
    if (selected === project.folio) button.setAttribute('aria-current', 'true');
    if (focusedFolio === project.folio) focusReplacement = button;
    button.textContent = project.folio + ' · ' + project.client;
    detail.textContent = project.plan + ' · ' + status(project);
    button.append(detail);
    button.addEventListener('click', () => {
      if (location.protocol !== 'file:') history.replaceState(null, '', demoProjectLink('admin.html', project.folio) + location.hash);
      selectProject(project);
      title.focus();
    });
    item.append(button);
    list.append(item);
  }
  if (focusedFolio && document.activeElement === document.body) (focusReplacement || search).focus({ preventScroll: true });
}

function renderProjectView() {
  const managed = hasProjectWorkflow(activeProject);
  const anchor = document.getElementById(location.hash.slice(1));
  const tracking = Boolean(anchor && followup.contains(anchor));
  const serverEntry = document.querySelector('#server-followup-entry');
  const hosted = localOrderBackend && /^TL-L\d+$/.test(activeProject?.folio || '');
  const cancelled = Boolean(activeProject?.cancellation?.approvedAt);
  serverEntry.hidden = !hosted || cancelled;
  const trackingLink = document.querySelector('#post-proposal-link');
  const serverFollowup = hosted ? '/seguimiento-local?' + new URLSearchParams({ folio: activeProject.folio }) : '';
  trackingLink.href = '#post-proposal-followup';
  followup.toggleAttribute('data-server-order', hosted);
  document.querySelector('#server-guide-tools').hidden = !hosted;
  if (hosted) {
    serverEntry.querySelector('a').href = serverFollowup + '#work-version';
    workLink.href = serverFollowup + '#work-version';
    workLink.textContent = 'Abrir ventana de trabajo ↗';
    if (tracking) renderServerGuide(activeProject.folio, serverFollowup);
  }
  const quality = document.querySelector('#quality-control');
  const reviewingQuality = !cancelled && Boolean(anchor && quality.contains(anchor));
  followup.toggleAttribute('data-cancelled-order', cancelled);
  projectViews.hidden = !managed;
  paidOrder.hidden = !managed || tracking || reviewingQuality;
  paidDetails.hidden = !managed || tracking || reviewingQuality;
  followup.hidden = !managed || !tracking;
  quality.hidden = !managed || !reviewingQuality || cancelled;
  document.querySelector('#quality-view-link').hidden = cancelled;
  for (const [id, current] of [['order-view-link', !tracking && !reviewingQuality],
    ['post-proposal-link', tracking], ['quality-view-link', reviewingQuality]]) {
    const link = document.getElementById(id);
    if (current && managed) link.setAttribute('aria-current', 'page');
    else link.removeAttribute('aria-current');
  }
}

async function renderServerGuide(folio, workUrl) {
  const status = document.querySelector('#server-guide-status');
  status.textContent = 'Consultando la etapa del pedido…';
  try {
    const data = await localOrderRequest('/api/admin/workflow?' + new URLSearchParams({ folio }));
    if (selected !== folio || followup.hidden) return;
    if (data.cancelled) {
      const label = data.cancellation?.refundedAt ? 'Cancelado y reembolsado' : 'Proyecto cancelado';
      document.querySelector('#followup-current').textContent = label;
      document.querySelector('#followup-customer').textContent = 'Se aprobó la cancelación del pedido.';
      document.querySelector('#followup-next').textContent = data.cancellation?.refundedAt
        ? 'El pedido está cerrado. No hay acciones pendientes.' : 'Completa el seguimiento del reembolso si corresponde.';
      document.querySelector('#followup-deadline').textContent = '';
      document.querySelector('#followup-quality-link').hidden = true;
      document.querySelector('#followup-evidence').hidden = true;
      document.querySelector('#post-proposal-steps').replaceChildren();
      const action = document.querySelector('#followup-action');
      action.hidden = false;
      action.textContent = 'Ver cancelación y reembolso ↗';
      action.href = workUrl + '#order-refund';
      action.target = '_blank';
      action.rel = 'noopener';
      status.textContent = '';
      return;
    }
    const phase = { new: 1, review: 2, approved: 3, delivered: 4 }[data.stage] ?? 1;
    const draftUrl = data.draft ? '/api/admin/workflow/preview?' + new URLSearchParams({ folio, draft: '1' }) : null;
    const steps = [
      ['01 · Pedido y pago', 'Envió el pedido y quedó registrado el pago.', 'Consulta la cotización, los textos y los adjuntos en Pedido.', 'Ver cotización y adjuntos', '#order-quote'],
      ['02 · Preparación', data.awaitingManualMaterials ? 'Está pendiente completar los materiales.' : 'Espera la primera propuesta.',
        data.awaitingManualMaterials ? 'Revisa los adjuntos. Si falta algo, solicita el material antes de preparar la propuesta.'
          : draftUrl ? 'El borrador está guardado. Revísalo y vuelve a la ventana de trabajo cuando quieras enviarlo.' : 'Selecciona el archivo HTML y pulsa «Guardar borrador» para generar la liga privada.',
        data.awaitingManualMaterials ? 'Abrir carga de materiales' : draftUrl ? 'Revisar borrador privado' : 'Cargar propuesta de trabajo',
        data.awaitingManualMaterials ? workUrl + '#request-files-form' : draftUrl ?? workUrl + '#work-version'],
      [data.published > 1 ? '03 · Revisión de la versión ' + data.published : '03 · Revisión',
        data.reviewIssuePending ? 'Reportó un problema en la propuesta.'
          : data.adjustment?.version === data.published && data.adjustment ? 'Envió sus ajustes.'
          : data.published > 1 ? 'Puede abrir la propuesta revisada (versión ' + data.published + ') en Mi proyecto.'
          : 'Revisa la primera propuesta para aprobarla o pedir cambios.',
        data.published > 1 && !data.reviewIssuePending && data.adjustment?.version !== data.published
          ? 'La versión revisada ya se publicó. Espera la respuesta del cliente.'
          : 'Si hay ajustes, carga el HTML corregido. Envía la versión revisada cuando esté lista.',
        'Abrir versión de trabajo', workUrl + '#work-version'],
      ['04 · Entrega', data.route === 'self' ? 'Eligió publicar por su cuenta.'
          : data.route === 'assisted' ? 'Eligió publicación asistida.'
          : data.route === 'shopify' ? 'Debe aceptar la transferencia en Shopify.' : 'Todavía debe elegir la forma de entrega.',
        data.route === 'shopify' ? 'Registra la invitación, verifica la aceptación y confirma la entrega.'
          : data.route === 'assisted' ? 'Cuando el dominio esté listo, registra la URL publicada y confirma la entrega.'
          : 'Revisa la versión aprobada y confirma la entrega. El ZIP y la guía se generan desde esa versión.',
        'Abrir Entrega final', workUrl + (data.route === 'shopify' ? '#shopify-handoff' : '#final-delivery-files')],
      ['05 · Soporte', 'Puede subir contenido pendiente durante el plazo de soporte.',
        'Revisa los envíos y cierra cada ajuste al incorporar el material.',
        'Abrir soporte', workUrl + '#delivery-support'],
    ];
    const [stage, customer, nextAction, button, href] = steps[phase];
    document.querySelector('#followup-current').textContent = stage;
    document.querySelector('#followup-customer').textContent = customer;
    document.querySelector('#followup-next').textContent = nextAction;
    const deadline = phase === 1 ? data.firstProposalDueAt : phase === 2 ? data.reviewDueAt : phase === 3 ? data.deliveryDueAt : data.supportUntil;
    document.querySelector('#followup-deadline').textContent = deadline ? 'Fecha límite · ' + workflowDate(deadline) : '';
    document.querySelector('#followup-quality-link').hidden = true;
    const action = document.querySelector('#followup-action');
    action.hidden = false;
    action.href = href;
    action.textContent = button + ' ↗';
    action.target = '_blank';
    action.rel = 'noopener';
    const evidence = document.querySelector('#followup-evidence');
    evidence.hidden = false;
    evidence.href = '#order-quote';
    evidence.textContent = 'Ver cotización y adjuntos';
    document.querySelector('#post-proposal-steps').replaceChildren(...steps.map(([name, , workStep], index) => {
      const row = document.createElement('tr');
      const heading = document.createElement('th');
      heading.scope = 'row';
      heading.textContent = name;
      const work = document.createElement('td');
      work.textContent = workStep;
      if (index === phase) row.setAttribute('aria-current', 'step');
      row.append(heading, work);
      return row;
    }));
    status.textContent = '';
  } catch {
    if (selected === folio) status.textContent = 'No se pudo consultar la etapa. Usa «Abrir ventana de trabajo» o vuelve a actualizar.';
  }
}

document.querySelector('#refresh-server-guide').addEventListener('click', () => {
  if (selected) renderServerGuide(selected, '/seguimiento-local?' + new URLSearchParams({ folio: selected }));
});

window.addEventListener('focus', () => {
  if (!followup.hidden && followup.hasAttribute('data-server-order') && selected) {
    renderServerGuide(selected, '/seguimiento-local?' + new URLSearchParams({ folio: selected }));
  }
});

window.addEventListener('hashchange', () => {
  renderProjectView();
  const target = document.getElementById(location.hash.slice(1));
  if (!target || target.closest('[hidden]')) return;
  const heading = target.querySelector('h2, h3, h4, summary') || target;
  if (!heading.matches('a, button, input, select, textarea, summary, [tabindex]')) heading.tabIndex = -1;
  heading.focus({ preventScroll: true });
  heading.scrollIntoView({ block: 'nearest' });
});

function selectProject(project) {
  for (const url of materialUrls) URL.revokeObjectURL(url);
  materialUrls = [];
  form.reset();
  activeProject = project;
  selected = project?.folio || '';
  title.textContent = project?.client || 'Nuevo proyecto';
  const folioLabel = document.querySelector('#project-folio');
  folioLabel.textContent = selected;
  folioLabel.hidden = !selected;
  result.textContent = '';
  if (orderEditForm.dataset.folio !== selected || !orderEditForm.matches(':focus-within')) {
    orderEditForm.dataset.folio = selected;
    orderEditForm.elements.client.value = project?.client || '';
    orderEditForm.elements.internalNote.value = project?.internalNote || '';
    document.querySelector('#order-edit-status').textContent = '';
  }
  if (project) {
    for (const option of fields.route.options) option.disabled = false;
    for (const key of ['client', 'plan', 'route', 'stage', 'url']) {
      fields[key].value = project[key];
    }
    for (const key of checks) fields[key].checked = project[key];
  }
  const managed = hasProjectWorkflow(project);
  const hosted = localOrderBackend && /^TL-L\d+$/.test(project?.folio || '');
  if (managed) {
    paidDetails.after(followup);
    const deadline = document.querySelector('#first-proposal-deadline');
    const materials = document.querySelector('#project-materials');
    if (hosted) {
      document.querySelector('#paid-order-meta').after(deadline);
      document.querySelector('#order-quote').after(materials);
      paidOrder.append(nextPanel);
    } else {
      preparationControls.append(deadline, materials, nextPanel);
    }
    deliveryControls.append(form);
  } else {
    paidOrder.after(nextPanel);
    followup.before(form);
  }
  const intake = document.querySelector('#manual-intake');
  intake.hidden = Boolean(project);
  intake.disabled = Boolean(project);
  for (const key of ['route', 'stage', 'url']) {
    fields[key].closest('label').hidden = !project || (key === 'url' && managed && project.route !== 'assisted');
  }
  form.classList.toggle('managed-order', managed);
  document.querySelector('#project-payment').hidden = !managed;
  document.querySelector('#project-payment').textContent = project?.paymentSource === 'external' ? 'Pago externo registrado' : 'Pago de prueba confirmado';
  sendProposal.hidden = !managed;
  clientReview.hidden = true;
  const closed = Boolean(project?.cancellation?.approvedAt);
  workspace.hidden = !managed || closed;
  const banner = document.querySelector('#project-cancellation-banner');
  banner.hidden = !closed;
  banner.textContent = closed ? status(project) + '. No es necesario preparar, enviar ni entregar una propuesta.' : '';
  proposalUrlForm.hidden = true;
  for (const key of ['client', 'plan', 'route', 'stage']) fields[key].disabled = managed;
  form.hidden = managed && (hosted || project.stage !== 'approved' || project.delivered || Boolean(project.cancellation));
  saveButton.hidden = form.hidden;
  if (managed) renderPaidOrder(project);
  if (closed) document.querySelector('#first-proposal-deadline').hidden = true;
  if (hosted) {
    proposalUrlForm.hidden = true;
    sendProposal.hidden = true;
    clientReview.hidden = true;
  }
  renderProjectView();
  renderForm();
  renderList();
}

function fillDefinitionList(id, rows) {
  const definitionList = document.querySelector(id);
  definitionList.replaceChildren();
  for (const [label, value] of rows) {
    if (!value) continue;
    const term = document.createElement('dt');
    const detail = document.createElement('dd');
    term.textContent = label;
    if (value instanceof Node) detail.append(value);
    else detail.textContent = value;
    definitionList.append(term, detail);
  }
}

function renderPaidOrder(project) {
  const external = project.paymentSource === 'external';
  const acceptedScope = document.querySelector('#paid-order-accepted-scope');
  acceptedScope.hidden = !project.acceptedTermsVersion;
  acceptedScope.querySelector('a').href = '/seguimiento-local?folio=' + encodeURIComponent(project.folio) + '#accepted-scope';
  fillDefinitionList('#paid-order-meta', [
    ['Aceptación de términos', project.termsAcceptedAt && proposalDateFormat.format(new Date(project.termsAcceptedAt))],
    ['Paquete', project.plan], ['Correo del pedido', project.email],
    ['Precio base (interno)', Number.isSafeInteger(project.pricing?.baseCents)
      ? projectMoney.format(project.pricing.baseCents / 100) + ' MXN' : 'No registrado'],
    ['IVA del 16 % (interno)', Number.isSafeInteger(project.pricing?.taxCents)
      ? projectMoney.format(project.pricing.taxCents / 100) + ' MXN' : 'No registrado'],
    [external ? 'Total pagado registrado' : 'Total pagado (IVA incluido)', project.total + ' MXN'],
    [external ? 'Fecha del pago externo' : 'Pago de prueba confirmado', project.paidAt && proposalDateFormat.format(new Date(project.paidAt))],
    ['Referencia de pago', project.paymentReference], ['Estado', status(project)],
    ['Plazo de primera propuesta', project.proposalWindow],
    ['Rondas de ajustes utilizadas', reviewRoundsUsed(project) + ' de ' + reviewRoundLimit(project)],
    ['Forma de entrega', { self: 'El cliente publica con el ZIP', assisted: 'Publica Tu Landing', shopify: 'Transferencia de Shopify' }[project.route] || 'El cliente la elige al aprobar']
  ]);
  renderProposalDeadline(project);
  fillDefinitionList('#paid-order-data', [...(project.quoteDetails || []).filter(([label]) => !label.startsWith('Adjuntos · ')),
    ['Dominio para publicar', project.publication?.domain],
    ['Proveedor DNS', project.publication?.otherProvider || project.publication?.provider],
    ['Conexión DNS', { self: 'La realiza el cliente', delegate: 'Acceso delegado a Tu Landing' }[project.publication?.connection]]
  ]);
  renderMaterials(project);
  const shopify = document.querySelector('#admin-shopify');
  shopify.hidden = project.plan !== 'Shopify Inicial';
  const shopifyLink = document.querySelector('#shopify-store-link');
  shopifyLink.hidden = !project.shopifyStoreUrl;
  if (project.shopifyStoreUrl) shopifyLink.href = project.shopifyStoreUrl;
  document.querySelector('#shopify-store-form').elements.storeUrl.value = project.shopifyStoreUrl || '';
  const feedback = document.querySelector('#paid-order-feedback');
  feedback.hidden = !project.feedback;
  feedback.open = Boolean(project.feedback && !project.revisedReady && project.stage === 'review');
  feedback.querySelector('p').textContent = project.feedback || '';
  const issue = document.querySelector('#paid-order-issue');
  reviewControls.append(feedback, issue);
  document.querySelector('#followup-review').hidden = !project.proposalSentAt && !project.feedback && !project.reviewIssue && project.stage !== 'approved';
  issue.hidden = !project.reviewIssue;
  issue.open = Boolean(project.reviewIssue && !project.reviewIssue.resolved);
  issue.querySelector('p').textContent = project.reviewIssue
    ? project.folio + ' · ' + (project.reviewIssue.resolved ? 'Revisado' : 'Pendiente') + '\n' + project.reviewIssue.text : '';
  issue.querySelector('button').hidden = !project.reviewIssue || project.reviewIssue.resolved;
  const correctionEmail = issue.querySelector('#review-issue-email');
  correctionEmail.hidden = !project.reviewIssue?.resolved;
  correctionEmail.href = demoProjectLink('correo-correccion.html', project.folio);
  const firstDraft = !project.proposalSentAt && !project.feedback && ['new', 'review'].includes(project.stage);
  const revisedDraft = project.stage === 'review' && project.feedback && !project.revisedReady;
  const attentionReview = Boolean(project.attentionExample && revisedDraft);
  document.querySelector('#attention-review-work-note').hidden = !attentionReview;
  document.querySelector('#attention-review-work').hidden = !attentionReview;
  const needsShopifyLink = project.plan === 'Shopify Inicial' && !project.workingVersionUrl;
  document.querySelector('#shopify-link-required').hidden = !needsShopifyLink || (!firstDraft && !revisedDraft);
  document.querySelector('#privacy-preparation-note').hidden = !privacyActivationPending(project);
  proposalUrlForm.hidden = (project.plan === 'Shopify Inicial' && (!project.paidDemo || project.paymentSource === 'external'))
    || (!firstDraft && !revisedDraft) || Boolean(project.cancellation);
  proposalUrlForm.elements.proposalUrl.value = project.workingVersionUrl || '';
  proposalUrlStatus.textContent = project.workingVersionUrl
    ? 'Vista de trabajo vinculada a ' + project.folio + '. El cliente sigue viendo únicamente la versión enviada.'
    : needsShopifyLink ? 'Vincula una vista de la tienda para habilitar el envío.'
      : 'Vincula la URL de este diseño. Se mostrará al cliente cuando pulses Enviar propuesta.';
  const design = project.firstDesignRequest || firstDesignRequest(project);
  const codexPreview = document.querySelector('#connected-codex-preview');
  codexPreview.hidden = !project.connectedDemo;
  if (project.connectedDemo) {
    fillDefinitionList('#connected-codex-details', [
      ['Encargo', project.folio + ' · ' + project.client],
      ['Entrada', 'Cotización, instrucciones y materiales del pedido'],
      ['Carpeta simulada', design.folder],
      ['Resultado de prueba', 'Primer diseño listo para revisión interna'],
    ]);
    document.querySelector('#connected-codex-work').href = project.workLink;
    document.querySelector('#connected-customer-view').href = demoCustomerProjectLink(project);
  }
  document.querySelector('#first-design-workflow').hidden = !firstDraft;
  document.querySelector('#first-design-folder').textContent = design.folder;
  document.querySelector('#first-design-status').textContent = project.connectedDemo
    ? 'Pago confirmado. Carpeta asignada y primer diseño listo para revisión interna (simulación).'
    : requiresManualMaterials(project) && !project.materialsRegisteredAt
    ? 'Espera a confirmar los materiales completos antes de iniciar el diseño.'
    : 'Encargo identificado por folio. La creación de la carpeta y del primer diseño queda pendiente de conectar con el servidor y Codex.';
  document.querySelector('#first-design-command').textContent = 'Prepara la primera propuesta del folio ' + project.folio
    + ' con su cotización y materiales. Déjala en la vista de trabajo para que pueda revisarla antes de enviarla.';
  document.querySelector('#copy-first-design-status').textContent = '';
  const linkedWorkUrl = project.workingVersionUrl || project.draftUrl;
  workLink.href = linkedWorkUrl || project.workLink || demoWorkLink(project.folio);
  workLink.textContent = linkedWorkUrl ? 'Abrir propuesta de trabajo ↗' : 'Abrir vista interna ↗';
  document.querySelector('#project-work-url').textContent = linkedWorkUrl ? workLink.href : '';
  document.querySelector('#project-work-note').textContent = linkedWorkUrl
    ? 'El cliente verá la versión que le envíes desde este folio.'
    : 'La URL de la propuesta aparecerá aquí cuando quede vinculada.';
  sendProposal.hidden = Boolean(project.cancellation) || (!firstDraft && !revisedDraft) || needsShopifyLink
    || (firstDraft && requiresManualMaterials(project) && !project.materialsRegisteredAt);
  sendProposal.textContent = revisedDraft ? 'Enviar versión revisada' : 'Enviar propuesta al cliente';
  deliveryControls.hidden = project.stage !== 'approved';
  if (project.stage === 'approved') deliveryControls.insertBefore(nextPanel, form);
  else if (project.proposalSentAt || project.feedback) reviewControls.prepend(nextPanel);
  clientReview.hidden = !project.proposalSentAt && (project.stage !== 'approved' && !project.feedback);
  clientReview.href = demoProjectLink(project.revisedReady ? 'correo-final.html' : 'correo-propuesta.html', project.folio);
  renderNotices(project);
  renderActivity(project);
  renderCancellation(project);
  renderPostProposalFollowup(project);
  renderProjectQuality(project);
  renderPublicationDeadline(project);
  const reviewSchedule = projectReviewSchedule(project);
  const deadline = document.querySelector('#followup-review-deadline');
  deadline.hidden = !reviewSchedule && project.approvalMethod !== 'expired';
  deadline.textContent = reviewSchedule ? 'Fecha límite de revisión · ' + workflowDate(reviewSchedule.due)
    + ' Si vence sin respuesta, se registra la aprobación por vencimiento.'
    + (project.reviewReminderFor === reviewSchedule.due ? ' Recordatorio preparado (prueba).' : '')
    : 'Aprobado por vencimiento. El plazo de entrega comienza con el aviso de aprobación.';
  document.querySelector('#advance-review-demo').hidden = !project.deliveryDeadlineDemo || !reviewSchedule;
  const current = { new: 1, review: 2, approved: 3 }[project.stage];
  document.querySelectorAll('.admin-timeline li').forEach((item, index) => {
    item.dataset.done = String(index < current || Boolean(project.delivered));
    if (index === current && !project.delivered) item.setAttribute('aria-current', 'step');
    else item.removeAttribute('aria-current');
  });
}

const qualityForm = document.querySelector('#project-quality');
const qualityStates = {
  pending: 'Por revisar', passed: 'Correcto', issue: 'Por corregir', skipped: 'No aplica',
};

function projectQualityChecklist(project) {
  if (project.cancellation || project.delivered) return null;
  const delivery = project.stage === 'approved';
  const proposal = project.stage === 'new' || (project.stage === 'review'
    && (!project.proposalSentAt || (project.feedback && !project.revisedReady)));
  if (!delivery && !proposal) return null;

  const quote = new Map(project.quoteDetails || []);
  const shopify = project.plan === 'Shopify Inicial';
  const context = (labels, fallback) => labels.flatMap(label =>
    quote.get(label) ? [label + ' · ' + quote.get(label)] : []).join(' / ') || fallback;
  const content = shopify ? [
    ['catalog', 'Catálogo, colecciones y variantes', context(['Catálogo', 'Configuración solicitada', 'Tipos de variantes'], 'Compara precios, fotos, variantes y categorías con el Excel del pedido.')],
    ['checkout', 'Navegación y compra', context(['Mercado', 'Integración', 'Formas de pago', 'Envíos'], 'Revisa navegación, carrito, métodos de pago y envíos acordados.')],
  ] : [
    ['scope', 'Secciones y contenido', context(['Secciones', 'Estructura', 'Propuestas solicitadas'], 'Compara portada, secciones, textos e imágenes con el pedido.')],
    ['contact', 'Contacto, enlaces y privacidad', privacyActivationPending(project)
      ? 'Incluye la guía para que el cliente publique y enlace su aviso antes de recopilar datos.'
      : 'Prueba los enlaces y la acción de contacto acordada del pedido.'],
  ];
  const items = [...content, ['responsive', 'Celular y escritorio', 'Revisa lectura, navegación e imágenes en ambos tamaños.']];
  if (project.feedback) items.push(['revisions', 'Ajustes acordados', 'Comprueba los puntos de la ronda de ajustes en esta versión.']);
  if (delivery) {
    items.push(shopify
      ? ['handoff', 'Transferencia, accesos y guía', 'Verifica la aceptación de la tienda, los accesos del cliente y su guía de administración.']
      : ['handoff', 'Versión aprobada y guía', project.route === 'assisted'
        ? 'Revisa la publicación acordada y que la copia y la guía correspondan a la versión aprobada.'
        : 'Abre el ZIP para revisar la página, sus recursos y la guía de publicación.']);
  }
  const phase = delivery ? 'delivery' : 'proposal';
  const revision = delivery ? project.proposalUrl || project.proposalSentAt || ''
    : project.workingVersionUrl || project.draftUrl || '';
  const key = JSON.stringify([phase, revision, delivery ? project.route || '' : reviewRoundsUsed(project)]);
  return { key, delivery, items };
}

function renderProjectQuality(project) {
  renderQualityHistory(project);
  const checklist = projectQualityChecklist(project);
  qualityForm.hidden = !checklist;
  document.querySelector('#followup-quality-link').hidden = !checklist;
  const waiting = document.querySelector('#quality-waiting');
  waiting.hidden = Boolean(checklist);
  waiting.textContent = project.cancellation ? 'El pedido está cancelado.'
    : project.delivered ? 'La entrega quedó confirmada. Aquí puedes consultar las revisiones guardadas.'
    : 'La lista de entrega se habilita al aprobarse la propuesta. Si llegan ajustes, podrás revisar la nueva versión antes de enviarla.';
  if (!checklist) return;
  const saved = project.qualityReviews?.[checklist.key];
  document.querySelector('#quality-title').textContent = checklist.delivery
    ? 'Antes de confirmar la entrega' : 'Antes de enviar la propuesta';
  document.querySelector('#quality-phase').textContent = project.plan + ' · ' + project.folio;
  const prerequisite = document.querySelector('#quality-prerequisite');
  prerequisite.textContent = checklist.delivery
    ? deliveryBlock({ ...project, archiveReady: Boolean(project.archiveKey) }) || ''
    : '';
  prerequisite.hidden = !prerequisite.textContent;
  document.querySelector('#automatic-reference-review').textContent = checklist.delivery
    ? 'Tu Landing limpia y verifica las referencias internas al guardar el control de calidad en Seguimiento y antes de habilitar las descargas.'
    : 'Tu Landing limpia y verifica las referencias internas automáticamente cuando envías la propuesta desde Seguimiento.';
  document.querySelector('#quality-items').replaceChildren(...checklist.items.map(([id, title, description]) => {
    const row = document.createElement('fieldset');
    const legend = document.createElement('legend');
    const hint = document.createElement('small');
    const select = document.createElement('select');
    legend.textContent = title;
    hint.textContent = description;
    hint.id = 'quality-hint-' + id;
    select.name = id;
    select.setAttribute('aria-label', title);
    select.setAttribute('aria-describedby', hint.id);
    for (const [value, label] of Object.entries(qualityStates)) select.add(new Option(label, value));
    select.value = saved?.checks?.[id] || 'pending';
    row.append(legend, hint, select);
    return row;
  }));
  qualityForm.elements.notes.value = saved?.notes || '';
  document.querySelector('#quality-status').textContent = saved ? 'Guardada · ' + workflowDate(saved.at) : '';
  renderQualityProgress();
}

function renderQualityHistory(project) {
  const reviews = Object.values(project.qualityReviews || {}).sort((a, b) => b.at.localeCompare(a.at));
  document.querySelector('#quality-history').hidden = !reviews.length;
  document.querySelector('#quality-history-entries').replaceChildren(...reviews.map(review => {
    const entry = document.createElement('li');
    const title = document.createElement('strong');
    const checks = document.createElement('p');
    title.textContent = review.phase + ' · ' + workflowDate(review.at);
    checks.textContent = review.items.map(([label, value]) => label + ' · ' + qualityStates[value]).join(' / ');
    entry.append(title, checks);
    if (review.notes) {
      const notes = document.createElement('p');
      notes.textContent = review.notes;
      entry.append(notes);
    }
    return entry;
  }));
}

function renderQualityProgress() {
  const values = [...qualityForm.querySelectorAll('select')].map(select => select.value);
  const done = values.filter(value => value === 'passed' || value === 'skipped').length;
  const issues = values.filter(value => value === 'issue').length;
  document.querySelector('#quality-progress').textContent = done + ' de ' + values.length + ' resueltos'
    + (issues ? ' · ' + issues + ' por corregir' : '');
}

qualityForm.addEventListener('input', () => {
  renderQualityProgress();
  document.querySelector('#quality-status').textContent = 'Cambios sin guardar.';
});

qualityForm.addEventListener('submit', async event => {
  event.preventDefault();
  const folio = selected;
  const checklist = projectQualityChecklist(activeProject);
  const button = qualityForm.querySelector('button[type="submit"]');
  if (!checklist || button.disabled) return;
  const inputs = new FormData(qualityForm);
  const checks = Object.fromEntries(checklist.items.map(([id]) => [id, inputs.get(id)]));
  const changedControls = [...qualityForm.querySelectorAll('select, textarea, button')];
  changedControls.forEach(control => { control.disabled = true; });
  try {
    const updated = await writeDemoProjects(data => {
      const project = data.projects.find(item => item.folio === folio);
      if (!project || projectQualityChecklist(project)?.key !== checklist.key) throw new Error('Etapa modificada');
      project.qualityReviews ||= {};
      project.qualityReviews[checklist.key] = {
        phase: checklist.delivery ? 'Entrega' : 'Propuesta',
        items: checklist.items.map(([id, label]) => [label, checks[id]]),
        checks, notes: inputs.get('notes').trim(), at: new Date().toISOString(),
      };
      recordProjectEvent(project, 'Tu Landing', checklist.delivery ? 'Revisión de calidad de entrega guardada' : 'Revisión de calidad de propuesta guardada');
      return project;
    });
    if (selected === folio) {
      activeProject.qualityReviews = updated.qualityReviews;
      activeProject.activity = updated.activity;
      renderActivity(activeProject);
      renderQualityHistory(activeProject);
      document.querySelector('#quality-status').textContent = 'Revisión guardada para ' + folio + '.';
    }
  } catch {
    if (selected === folio) document.querySelector('#quality-status').textContent = 'No se guardó. Comprueba la etapa del pedido y vuelve a intentar.';
  } finally {
    changedControls.forEach(control => { control.disabled = false; });
  }
});

function renderPostProposalFollowup(project) {
  const guideAction = document.querySelector('#followup-action');
  guideAction.removeAttribute('target');
  guideAction.removeAttribute('rel');
  const stopped = document.querySelector('#followup-cancellation');
  stopped.hidden = !project.cancellation;
  stopped.textContent = project.cancellation ? 'Cancelación registrada. Consulta el cálculo de devolución en Pedido.' : '';
  const reviewed = project.stage === 'approved';
  const sent = Boolean(project.proposalSentAt || reviewed || project.feedback);
  const waitingMaterials = requiresManualMaterials(project) && !project.materialsRegisteredAt;
  const general = project.generalMaterials;
  const intakeStep = general?.status === 'received'
    ? ['Subió sus archivos. Ya están guardados en el pedido.', waitingMaterials
      ? 'Revisa los archivos y confirma que están completos para iniciar el plazo.'
      : 'Revisa los archivos recibidos y continúa con la propuesta.']
    : hasPendingGeneralMaterials(project) && general.sentAt
    ? ['Tiene pendiente subir sus archivos desde la liga.', 'Correo enviado (prueba). Espera los archivos del cliente.']
    : hasPendingGeneralMaterials(project)
    ? ['Todavía tiene pendiente recibir la solicitud.', 'Correo preparado. Abre la vista previa y marca el envío de prueba.']
    : null;
  const issuePending = project.reviewIssue && !project.reviewIssue.resolved;
  const pending = project.supportMaterials?.submissions?.filter(entry => !entry.incorporatedAt).length || 0;
  const publication = project.publication;
  const withinSupport = projectSupportIsOpen(project);
  const reviewStep = reviewed ? ['Completado', 'El cliente aprobó la propuesta.']
    : issuePending ? ['Tu Landing', 'El cliente reportó un ajuste pendiente. Comprueba el punto y confirma la corrección.']
    : project.feedback && !project.revisedReady ? ['Tu Landing', 'El cliente envió sus ajustes. Aplica los cambios y habilita la versión revisada.']
    : project.revisedReady ? ['Cliente', 'La versión revisada está lista. El cliente puede responder desde su enlace.']
    : project.proposalSentAt ? ['Cliente', 'Ya puede abrir la propuesta y aprobarla o pedir ajustes.']
    : ['En espera', 'La revisión se habilita al enviar la primera propuesta.'];
  const deliveryStep = !reviewed ? ['En espera', 'Se habilita al aprobar la propuesta.']
    : project.deliveryFallbackAt ? ['Completado', 'Entregado con ZIP y guía. La configuración del dominio quedó pendiente.']
    : project.delivered ? ['Completado', 'La entrega quedó confirmada.']
    : !project.route ? ['Cliente', 'Elige quién publicará su landing.']
    : project.route === 'self' ? ['Tu Landing', 'El cliente eligió publicar por su cuenta. Prepara el ZIP y la guía.']
    : shopifyTransferPaused(project) ? ['En pausa', project.shopifyResumeRequestedAt
      ? 'Solicitud recibida. Reenvía desde Shopify y registra el reenvío.' : 'Espera la solicitud de reenvío del cliente.']
    : project.shopifyInviteAcceptedAt ? ['Tu Landing', 'Verifica la transferencia en Shopify y confirma la entrega.']
    : project.route === 'shopify' ? ['Tu Landing y cliente', 'Prepara la transferencia y confirma que el cliente la aceptó.']
    : !publication ? ['Cliente', 'Eligió que Tu Landing publique. Falta registrar los datos del dominio o pedir un enlace provisional.']
    : publication.domainStatus === 'pending' ? ['Tu Landing', 'El cliente pidió un enlace provisional. Prepara esa entrega.']
    : publication.connection === 'self' && !project.published ? ['Tu Landing y cliente', 'El cliente registró su dominio y eligió configurar el DNS. Comparte los registros y verifica la publicación.']
    : ['Tu Landing', 'Verifica la publicación y completa las confirmaciones de entrega que correspondan.'];
  const supportStep = !project.delivered ? ['En espera', 'Se habilita al confirmar la entrega.']
    : pending ? ['Tu Landing', pending + (pending === 1 ? ' envío del cliente por incorporar y cerrar.' : ' envíos del cliente por incorporar y cerrar.')]
    : withinSupport ? ['Disponible', 'El cliente puede subir contenido pendiente desde el correo de entrega.']
    : ['Cerrado', 'La ventana para recibir nuevos archivos ya terminó.'];
  const reviewClient = reviewed ? (project.approvalMethod === 'expired' ? 'No respondió antes del vencimiento.' : 'Aprobó la propuesta.')
    : issuePending ? 'Reportó un problema en la versión final.'
    : project.feedback && !project.revisedReady ? 'Envió sus ajustes.'
    : project.proposalSentAt ? 'Puede abrir la propuesta y responder desde su correo.'
    : 'Recibirá el enlace cuando se prepare el envío.';
  const deliveryClient = !reviewed ? 'Primero aprueba la propuesta.'
    : project.delivered ? 'Recibió la entrega.'
    : !project.route ? 'Elige quién publica la landing.'
    : project.route === 'self' ? 'Eligió publicar con el ZIP y la guía.'
    : shopifyTransferPaused(project) ? (project.shopifyResumeRequestedAt
      ? 'Solicitó retomar la transferencia.' : 'La invitación venció. Puede solicitar el reenvío desde su panel.')
    : project.shopifyInviteAcceptedAt ? 'Aceptó la invitación de Shopify.'
    : project.route === 'shopify' ? 'Acepta la transferencia de propiedad en Shopify.'
    : publication?.domainStatus === 'pending' ? 'Pidió un enlace provisional.'
    : publication?.connection === 'self' ? 'Registró su dominio y configura los DNS.'
    : publication ? 'Registró su dominio. Comparte acceso delegado si hace falta.'
    : 'Eligió publicación asistida. Falta registrar el dominio o pedir el enlace provisional.';
  const steps = [
    ['01 · Pedido y pago', 'Completado', project.paymentSource === 'external'
      ? 'Pagó por fuera del cotizador.' : 'Completó el pedido y el pago de prueba.',
      'El pedido ya tiene folio. Consulta la cotización y los materiales para comenzar.', ['Ver datos de la cotización', '#order-quote']],
    ['02 · Preparación', sent ? 'Completado' : waitingMaterials ? 'Cliente y Tu Landing' : 'Tu Landing',
      intakeStep?.[0] ?? (sent ? 'Ya puede consultar la propuesta.' : waitingMaterials ? 'Está pendiente entregar el material completo.' : 'Espera la primera propuesta.'),
      intakeStep?.[1] ?? (sent ? 'La primera propuesta ya se registró.' : waitingMaterials ? 'Solicita el material y confirma que está completo para iniciar el plazo.' : 'Abre el enlace de trabajo y envía la propuesta cuando esté lista.'),
      sent ? null : ['Abrir preparación y envío', '#followup-preparation']],
    ['03 · Revisión', project.approvalMethod === 'expired' ? 'Aprobado por vencimiento' : reviewStep[0], reviewClient,
      project.approvalMethod === 'expired' ? 'La etapa de entrega quedó habilitada.' : reviewStep[1],
      issuePending ? ['Abrir reporte y confirmar corrección', '#paid-order-issue']
        : project.feedback && !project.revisedReady ? ['Ver ajustes del cliente', '#paid-order-feedback']
        : project.proposalSentAt ? ['Ver correo de revisión', demoProjectLink(project.revisedReady ? 'correo-final.html' : 'correo-propuesta.html', project.folio)]
        : null],
    ['04 · Entrega', deliveryStep[0], deliveryClient, deliveryStep[1],
      project.delivered ? ['Ver correo de entrega', demoProjectLink('correo-entrega.html', project.folio)]
        : reviewed
        ? ['Abrir confirmaciones de entrega', '#delivery-checks'] : null],
    ['05 · Soporte', supportStep[0], !project.delivered ? 'Recibe la liga junto con la entrega.'
      : pending ? 'Subió material para incorporar.'
      : withinSupport ? 'Puede subir material durante los 7 días hábiles de soporte.'
      : 'Terminó el plazo para subir material.', supportStep[1],
      pending ? ['Gestionar materiales y cerrar ajuste', '#support-material-details']
        : project.delivered ? ['Ver liga en el correo de entrega', demoProjectLink('correo-entrega.html', project.folio)] : null],
  ];
  const current = project.delivered ? 4 : reviewed ? 3 : sent ? 2 : 1;
  const [stage, owner, customerStep, nextStep, stageAction] = steps[current];
  let action = stageAction;
  let customer = customerStep;
  let nextAction = nextStep;
  let evidence = null;
  let deadline = '';
  if (current === 1) {
    const due = (project.firstProposalSchedule || firstProposalSchedule(project))?.dueAt;
    deadline = waitingMaterials ? 'Plazo aún sin iniciar' : due ? 'Primera propuesta · ' + workflowDate(due) : '';
    if (waitingMaterials) {
      action = general?.status === 'received' ? ['Revisar archivos y confirmar materiales', '#first-proposal-deadline']
        : hasPendingGeneralMaterials(project) ? general.sentAt ? ['Ver solicitud enviada', '#general-material-controls']
          : ['Ir al correo de carga', '#general-material-email']
        : ['Ir a preparar correo de carga', '#request-general-materials'];
      if (general?.status === 'received') evidence = ['Ver archivos e indicaciones', '#project-materials'];
    } else {
      customer = project.paymentSource === 'external' ? 'Confirmó el pedido fuera del cotizador.'
        : 'Completó el cotizador, entregó los materiales que declaró y se confirmó el pago.';
      evidence = ['Ver cotización y materiales', '#project-materials'];
      action = sendProposal.hidden || (!project.workingVersionUrl && !project.adminSample)
        ? ['Abrir preparación', '#followup-preparation'] : ['Ir a enviar propuesta', '#send-proposal'];
    }
  } else if (current === 2) {
    const due = projectReviewSchedule(project)?.due;
    if (due) deadline = 'Respuesta del cliente · ' + workflowDate(due);
    if (issuePending) evidence = ['Leer reporte del cliente', '#paid-order-issue'];
    else if (project.feedback && !project.revisedReady) evidence = ['Leer ajustes del cliente', '#paid-order-feedback'];
  } else if (current === 3 && project.route === 'shopify') {
    if (project.shopifyInviteAcceptedAt) action = ['Ir a confirmar entrega', '#delivery-checks'];
    else if (shopifyTransferPaused(project)) {
      action = project.shopifyResumeRequestedAt ? ['Ir a registrar nueva invitación', '#record-shopify-invite']
        : ['Ver aviso de pausa', '#shopify-transfer-tracking'];
      if (project.shopifyResumeRequestedAt) deadline = 'Reenvío solicitado · ' + workflowDate(project.shopifyResumeRequestedAt);
    } else if (project.shopifyInviteAt) {
      action = ['Ver estado de la invitación', '#shopify-transfer-tracking'];
      deadline = 'Vencimiento estimado · ' + workflowDate(shopifyInviteExpiresAt(project));
      nextAction = 'Espera a que el cliente acepte la transferencia.';
    } else action = ['Abrir transferencia de Shopify', '#shopify-transfer-tracking'];
  } else if (current === 3) {
    const due = projectDeliverySchedule(project)?.due;
    if (due) deadline = 'Elección de entrega · ' + workflowDate(due);
    if (!project.route || (project.route === 'assisted' && !publication)) action = null;
  } else if (project.supportMaterials?.until && withinSupport) {
    deadline = 'Soporte disponible hasta · ' + workflowDate(project.supportMaterials.until);
  }
  document.querySelector('#followup-current').textContent = project.cancellation ? 'Pedido cancelado' : stage + ' · ' + owner;
  document.querySelector('#followup-deadline').textContent = project.cancellation ? '' : deadline;
  document.querySelector('#followup-customer').textContent = project.cancellation
    ? 'Solicitó cancelar el pedido.' : customer;
  document.querySelector('#followup-next').textContent = project.cancellation
    ? 'Consulta el registro y el porcentaje de devolución en Pedido.' : nextAction;
  for (const [id, link] of [['followup-action', project.cancellation ? ['Ver cancelación', '#order-cancellation'] : action],
    ['followup-evidence', project.cancellation ? null : evidence]]) {
    const element = document.getElementById(id);
    element.hidden = !link;
    element.textContent = link?.[0] || '';
    if (link) element.href = link[1];
    else element.removeAttribute('href');
  }
  const list = document.querySelector('#post-proposal-steps');
  list.replaceChildren(...steps.map(([stage, owner, , description, action]) => {
    const item = document.createElement('tr');
    const name = document.createElement('th');
    name.scope = 'row';
    const status = document.createElement('span');
    const detail = document.createElement('td');
    name.textContent = stage;
    status.className = 'post-proposal-owner';
    status.textContent = owner;
    detail.textContent = description;
    name.append(status);
    if (action) {
      const [label, href] = action;
      const link = document.createElement('a');
      link.className = 'post-proposal-action';
      link.textContent = label;
      link.href = href;
      if (href.startsWith('#')) {
        link.addEventListener('click', () => {
          const target = document.querySelector(href);
          if (target instanceof HTMLDetailsElement) target.open = true;
        });
      }
      detail.append(link);
    }
    if (stage === '03 · Revisión' && !reviewed && project.feedback && !project.revisedReady && !issuePending) {
      const revision = document.createElement('a');
      revision.className = 'post-proposal-action';
      revision.href = '#send-proposal';
      revision.textContent = 'Ir a publicación de la versión revisada';
      detail.append(revision);
    }
    item.append(name, detail);
    return item;
  }));
}

for (const id of ['followup-action', 'followup-evidence']) {
  document.getElementById(id).addEventListener('click', event => {
    const targetId = event.currentTarget.getAttribute('href');
    if (!targetId?.startsWith('#')) return;
    const target = document.getElementById(targetId.slice(1));
    if (!target) return;
    if (target instanceof HTMLDetailsElement) target.open = true;
    if (target instanceof HTMLButtonElement) target.focus();
    target.scrollIntoView({ block: 'center' });
  });
}

function renderCancellation(project) {
  cancellationForm.reset();
  const cancellation = project.cancellation;
  const hosted = localOrderBackend && /^TL-L\d+$/.test(project.folio);
  const serverCancellation = document.querySelector('#server-cancellation-entry');
  serverCancellation.hidden = !hosted;
  if (hosted) {
    const link = serverCancellation.querySelector('a');
    link.href = '/seguimiento-local?' + new URLSearchParams({ folio: project.folio }) + '#order-refund';
    link.textContent = cancellation ? 'Revisar solicitud registrada ↗' : 'Registrar solicitud de cancelación ↗';
  }
  cancellationForm.hidden = hosted || Boolean(cancellation);
  document.querySelector('#order-cancellation').open = Boolean(cancellation);
  cancellationResult.textContent = cancellation
    ? (cancellation.percent === null ? 'Revisión necesaria' : 'Devolución según política: ' + cancellation.percent + ' %') +
      ' · ' + proposalDateFormat.format(new Date(cancellation.receivedAt)) + '\n' + (cancellation.basis || cancellation.explanation) +
      (cancellation.reason ? '\nMotivo o referencia: ' + cancellation.reason : '')
    : '';
}

cancellationForm.addEventListener('submit', async event => {
  event.preventDefault();
  const folio = selected;
  const button = cancellationForm.querySelector('button');
  if (button.disabled) return;
  const { receivedAt, reason } = cancellationForm.elements;
  const wallTime = Date.parse(receivedAt.value + 'Z');
  if (!Number.isFinite(wallTime)) return;
  const timestamp = projectInstantFromWallTime(wallTime).toISOString();
  const note = reason.value.trim();
  button.disabled = true;
  try {
    const project = await writeDemoProjects(data => {
      const order = data.projects.find(item => item.folio === folio && hasProjectWorkflow(item));
      if (!order || order.cancellation) throw new Error('Registro no disponible');
      if (Date.parse(timestamp) < Date.parse(order.paidAt) || Date.parse(timestamp) > Date.now()) {
        throw new Error('La fecha del correo debe estar entre la confirmación del pago y el momento actual.');
      }
      order.cancellation = { receivedAt: timestamp, reason: note, ...voluntaryCancellationRefund(order, timestamp) };
      recordProjectEvent(order, 'Tu Landing', 'Solicitud de cancelación recibida por correo');
      return order;
    });
    if (selected === folio) selectProject(project);
  } catch (error) {
    cancellationResult.textContent = error.message.startsWith('La fecha del correo') ? error.message : 'No pudimos registrar la solicitud. Consulta el estado del pedido.';
  } finally {
    button.disabled = false;
  }
});

function renderProposalDeadline(project) {
  const manualEssential = requiresManualMaterials(project);
  const waiting = manualEssential && !project.materialsRegisteredAt;
  const schedule = manualEssential ? firstProposalSchedule(project) : project.firstProposalSchedule || firstProposalSchedule(project);
  const box = document.querySelector('#first-proposal-deadline');
  const dueLabel = document.querySelector('#first-proposal-due');
  const windowLabel = document.querySelector('#first-proposal-window');
  const progress = document.querySelector('#first-proposal-progress');
  document.querySelector('#register-complete-materials').hidden = !waiting || Boolean(project.delivered || project.cancellation);
  box.hidden = !schedule && !waiting;
  if (waiting) {
    dueLabel.textContent = 'Pendiente de materiales completos';
    windowLabel.textContent = 'Los archivos que suba el cliente se guardan automáticamente. Confirma que tienes todo lo acordado para iniciar el plazo.';
    progress.textContent = '';
    box.dataset.overdue = 'false';
  }
  if (!schedule) return;
  const due = new Date(schedule.dueAt);
  const sentAt = project.firstProposalSentAt || (!project.revisedReady && !project.publishedReviewRound ? project.proposalSentAt : null);
  dueLabel.textContent = proposalDateFormat.format(due);
  windowLabel.textContent = 'Ventana de entrega desde el ' + proposalDateFormat.format(new Date(schedule.expectedFrom));
  if (sentAt) {
    const sent = new Date(sentAt);
    progress.textContent = (sent <= due ? 'Primera propuesta registrada dentro del plazo' : 'Primera propuesta registrada fuera del plazo')
      + ' · ' + proposalDateFormat.format(sent);
    box.dataset.overdue = String(sent > due);
  } else if (project.stage === 'approved' || project.feedback) {
    progress.textContent = 'La primera propuesta ya se revisó. Este pedido no tiene guardada la hora del primer envío.';
    box.dataset.overdue = 'false';
  } else {
    const late = Date.now() > due.getTime();
    progress.textContent = late ? 'Plazo vencido · Primera propuesta pendiente' : 'Primera propuesta pendiente';
    box.dataset.overdue = String(late);
  }
}

document.querySelector('#register-complete-materials').addEventListener('click', async () => {
  const folio = selected;
  if (!window.confirm('¿Ya tienes todos los materiales acordados? Esta acción registra el inicio del plazo.')) return;
  try {
    const project = await writeDemoProjects(data => {
      const order = data.projects.find(item => item.folio === folio);
      if (!requiresManualMaterials(order) || order.materialsRegisteredAt || order.delivered || order.cancellation) throw new Error('Registro no disponible');
      order.materialsRegisteredAt = new Date().toISOString();
      order.firstProposalSchedule = firstProposalSchedule(order);
      recordProjectEvent(order, 'Tu Landing', 'Materiales completos registrados');
      return order;
    });
    if (selected === folio) selectProject(project);
  } catch {
    result.textContent = 'No pudimos registrar los materiales. Consulta el estado del pedido.';
  }
});

function renderActivity(project) {
  const list = document.querySelector('#order-activity');
  list.replaceChildren();
  const events = project.activity || [
    ...(project.paidAt ? [{ at: project.paidAt, actor: 'Sistema', label: 'Pago de prueba confirmado' }] : []),
    ...(project.proposalSentAt ? [{ at: project.proposalSentAt, actor: 'Tu Landing', label: 'Propuesta habilitada para revisión' }] : []),
  ];
  if (!events.length) {
    const item = document.createElement('li');
    item.textContent = 'Aún no hay actividad registrada.';
    list.append(item);
    return;
  }
  for (const event of [...events].reverse()) {
    const item = document.createElement('li');
    const title = document.createElement('strong');
    const timestamp = document.createElement('time');
    title.textContent = event.label;
    timestamp.dateTime = event.at;
    timestamp.textContent = event.actor + ' · ' + new Date(event.at).toLocaleString('es-MX', { dateStyle: 'medium', timeStyle: 'short' });
    item.append(title, timestamp);
    list.append(item);
  }
}

document.querySelector('#resolve-review-issue').addEventListener('click', async () => {
  const folio = selected;
  if (!window.confirm('¿Confirmas que ya comprobaste la corrección? Se habilitará el correo de prueba para este pedido.')) return;
  try {
    const project = await writeDemoProjects(data => {
      const order = data.projects.find(item => item.folio === folio && hasProjectWorkflow(item));
      if (order?.stage !== 'review' || !order.reviewIssue || order.reviewIssue.resolved) throw new Error('Aviso no disponible');
      order.reviewIssue.resolved = true;
      order.reviewIssue.resolvedAt = new Date().toISOString();
      recordProjectEvent(order, 'Tu Landing', 'Corrección confirmada');
      if (order.workingVersionUrl) order.proposalUrl = order.workingVersionUrl;
      return order;
    });
    if (selected === folio) {
      selectProject(project);
      result.textContent = 'Corrección confirmada. Se habilitó el correo de prueba y el cliente puede volver a revisar y aprobar.';
    }
  } catch {
    result.textContent = 'No pudimos actualizar el aviso.';
  }
});

document.querySelector('#shopify-store-form').addEventListener('submit', async event => {
  event.preventDefault();
  const input = event.currentTarget.elements.storeUrl;
  const url = URL.canParse(input.value) ? new URL(input.value) : null;
  if (!url || url.protocol !== 'https:' || url.username || url.password || url.port || !/^[a-z0-9-]+\.myshopify\.com$/i.test(url.hostname)) {
    result.textContent = 'Usa la dirección HTTPS de tu tienda en myshopify.com.';
    return;
  }
  const folio = selected;
  try {
    const project = await writeDemoProjects(data => {
      const order = data.projects.find(item => item.folio === folio && hasProjectWorkflow(item));
      if (order?.plan !== 'Shopify Inicial' || order.delivered) throw new Error('Pedido no disponible');
      order.shopifyStoreUrl = url.origin;
      order.workingVersionUrl = url.origin;
      recordProjectEvent(order, 'Tu Landing', 'Tienda Shopify vinculada al pedido');
      return order;
    });
    if (selected === folio) {
      selectProject(project);
      result.textContent = 'Tienda vinculada al folio. Puedes abrirla desde esta ficha.';
    }
  } catch {
    result.textContent = 'No pudimos vincular la tienda.';
  }
});

function renderNotices(project) {
  const sent = Boolean(project.proposalSentAt || project.feedback || project.stage === 'approved');
  const notices = [
    [project.paymentSource === 'external' ? 'Registro de pago externo' : 'Confirmación de pago', true, 'correo-pago.html'],
    ...(project.generalMaterials ? [['Carga general de materiales', true, 'correo-material.html', demoGeneralMaterialLink('correo-material.html', project)]] : []),
    ...(project.materialRequest && project.materialRequest.status !== 'cancelled' ? [['Solicitud de material', true, 'correo-material.html']] : []),
    ['Propuesta lista para revisar', sent, 'correo-propuesta.html'],
    ['Ajustes recibidos', Boolean(project.feedback), 'correo-ajustes.html'],
    [reviewRoundLimit(project) === 2 && reviewRoundsUsed(project) === 1 ? 'Primera versión revisada' : 'Propuesta final revisada', Boolean(project.revisedReady), 'correo-final.html'],
    ...(project.reviewIssue ? [['Corrección de la propuesta', Boolean(project.reviewIssue.resolved), 'correo-correccion.html']] : []),
    ...(projectReviewSchedule(project)
      ? [['Recordatorio de revisión', project.reviewReminderFor === projectReviewSchedule(project).due, 'correo-recordatorio.html']] : []),
    [project.approvalMethod === 'expired' ? 'Propuesta aprobada por vencimiento' : 'Propuesta aprobada', project.stage === 'approved', 'correo-aprobacion.html'],
    ...(shopifyTransferPaused(project) ? [['Transferencia Shopify en pausa (vista previa)', false, 'correo-shopify-pausa.html']] : []),
    ...(project.stage === 'approved' && !project.delivered && (!project.route || project.route === 'assisted' && !project.published)
      ? [['Paso de publicación pendiente', Boolean(project.publicationReminderAt), 'correo-publicacion.html']] : []),
    ['Entrega final', Boolean(project.delivered), 'correo-entrega.html'],
  ];
  const list = document.querySelector('#order-notices');
  list.replaceChildren();
  for (const [label, ready, page, customLink] of notices) {
    const item = document.createElement('li');
    const title = document.createElement('strong');
    title.textContent = label;
    const status = document.createElement('small');
    status.textContent = ready ? 'Registrado en la demo' : 'Pendiente en el flujo';
    item.append(title, status);
    if (page) {
      const link = document.createElement('a');
      link.href = customLink || demoProjectLink(page, project.folio) + (page === 'correo-material.html' ? '&solicitud=' + encodeURIComponent(project.materialRequest.id) : '');
      link.textContent = 'Ver correo';
      link.setAttribute('aria-label', 'Ver correo de ' + label.toLowerCase());
      item.append(link);
    }
    list.append(item);
  }
}

async function renderMaterials(project) {
  const hosted = localOrderBackend && /^TL-L\d+$/.test(project.folio);
  const details = project.quoteDetails || [];
  const support = project.supportMaterials;
  const supportDetails = document.querySelector('#support-material-details');
  supportDetails.hidden = !support;
  supportDetails.open = Boolean(support?.submissions?.length);
  document.querySelector('#support-delivery-email').href = demoProjectLink('correo-entrega.html', project.folio);
  renderSupportAccess(project);
  const supportRows = support ? [
    ['Disponible hasta', proposalDateFormat.format(new Date(support.until))],
    ...(support.submissions || []).flatMap(({ files, notes, incorporatedAt }, index) => [
      ['Archivos del envío ' + (index + 1), files.join('\n')],
      ['Indicaciones del envío ' + (index + 1), notes],
      ['Estado del envío ' + (index + 1), incorporatedAt ? 'Incorporado · ' + proposalDateFormat.format(new Date(incorporatedAt)) : 'Pendiente de incorporar'],
    ]),
  ] : [];
  fillDefinitionList('#support-material-list', [
    ...supportRows.slice(0, 1),
    ...(support?.submissions || []).flatMap((submission, index) => [
      ...supportRows.slice(1 + index * 3, 4 + index * 3),
      ['Acción del envío ' + (index + 1), supportSubmissionAction(project, submission, index)],
    ]),
  ]);
  const general = project.generalMaterials;
  const generalControls = document.querySelector('#general-material-controls');
  const canRequestGeneral = !project.delivered && !project.cancellation;
  const isInitialManualLoad = project.paymentSource === 'external' && !project.materialsRegisteredAt && !general;
  generalControls.hidden = hosted || !general && !canRequestGeneral;
  const requestGeneral = document.querySelector('#request-general-materials');
  requestGeneral.hidden = hasPendingGeneralMaterials(project) || !canRequestGeneral;
  requestGeneral.textContent = general ? 'Generar otra liga de carga'
    : isInitialManualLoad ? 'Preparar correo de carga general' : 'Preparar liga para subir contenido adicional';
  document.querySelector('#mark-general-material-email-sent').hidden = !canRequestGeneral || !hasPendingGeneralMaterials(project) || Boolean(general?.sentAt);
  document.querySelector('#general-material-status').textContent = general?.status === 'received'
    ? 'Materiales recibidos: ' + general.receivedCount + ' archivos.' + (general.notes ? '\n\nIndicaciones del cliente\n' + general.notes : '')
    : general && !hasPendingGeneralMaterials(project) ? 'Carga cerrada. Confirmaste que ya tienes el material completo.'
    : general?.sentAt ? 'Correo enviado (prueba). Esperando los archivos del cliente.'
    : general ? 'Correo preparado. El envío todavía no está registrado.'
    : 'Prepara una liga para que el cliente suba sus archivos en un solo paso.';
  for (const [id, page] of [['general-material-email', 'correo-material.html'], ['general-material-link', 'subir-material.html']]) {
    const link = document.querySelector('#' + id);
    link.hidden = !general || (id === 'general-material-link' && !hasPendingGeneralMaterials(project));
    if (general) link.href = demoGeneralMaterialLink(page, project);
  }
  let materials = demoMaterialList(project);
  const list = document.querySelector('#project-material-files');
  list.replaceChildren();
  list.hidden = true;
  const note = document.querySelector('#project-material-note');
  const copyDownload = document.querySelector('#project-copy-download');
  copyDownload.hidden = true;
  document.querySelector('#material-request-controls').hidden = true;
  let fileLoadFailed = false;
  if (hosted) {
    materials = (project.materials || []).map((file, index) => ({
      ...file, src: '/api/admin/workflow/file?' + new URLSearchParams({ folio: project.folio, index }), preview: false,
    }));
  } else if (project.materialKey) {
    note.textContent = 'Cargando archivos del pedido…';
    try {
      const files = await demoMaterialFiles(project.materialKey);
      if (activeProject !== project) return;
      if (!files) throw new Error('Archivos no disponibles');
      materials = files.map(({ file, label, ...entry }) => {
        if (!file) return { label, ...entry };
        const src = URL.createObjectURL(file);
        materialUrls.push(src);
        return { name: file.name, label, src, preview: file.type.startsWith('image/') };
      });
    } catch {
      if (activeProject !== project) return;
      fileLoadFailed = true;
    }
  }
  for (const [label, files] of Map.groupBy(materials, file => file.label || 'Otros materiales')) {
    const group = document.createElement('li');
    group.className = 'admin-material-group';
    const category = document.createElement('h4');
    category.textContent = label;
    const entries = document.createElement('ul');
    entries.className = 'admin-material-grid';
    for (const { name, src, preview = true } of files) {
      const item = document.createElement('li');
      if (src && preview) {
        const image = document.createElement('img');
        image.src = src;
        image.alt = '';
        image.loading = 'lazy';
        item.append(image);
      }
      const filename = document.createElement(src ? 'a' : 'strong');
      filename.textContent = name;
      if (src) {
        filename.href = src;
        filename.download = name;
      }
      item.append(filename);
      entries.append(item);
    }
    group.append(category, entries);
    list.append(group);
  }
  document.querySelector('#project-material-count').textContent = materials.length + (materials.length === 1 ? ' archivo' : ' archivos');
  list.hidden = !materials.length;
  note.textContent = fileLoadFailed ? 'Los archivos de este pedido no están disponibles en este navegador.'
    : project.adminSample && !project.materialKey ? 'Archivos de ejemplo. Selecciona un nombre para descargarlo.'
    : (hosted && materials.length) || project.materialKey ? 'Selecciona un nombre para descargar el archivo original.'
    : materials.length ? 'Este pedido anterior conserva el listado de archivos.' : 'Este pedido todavía no tiene adjuntos registrados.';
  const copy = project.adminSample ? [
    ['Portada', 'Diseñamos piezas y espacios con intención. Conoce nuestro trabajo y cuéntanos tu próximo proyecto.'],
    ['Servicios', 'Dirección creativa, diseño de objetos y asesoría para marcas que quieren darle forma a una idea.'],
    ['Proyectos', 'Una selección de piezas de cerámica y objetos desarrollados en el estudio.'],
    ['Cómo trabajamos', 'Conversamos sobre tu idea, preparamos una propuesta y acordamos los siguientes pasos.'],
    ['Contacto', 'Escríbenos por WhatsApp para contarnos qué tienes en mente.'],
  ] : project.sectionCopy || [];
  document.querySelector('#project-copy').hidden = !copy.length;
  fillDefinitionList('#project-copy-list', copy);
  const generalNotes = [...(project.generalMaterialsHistory || []), general]
    .filter(request => request?.notes)
    .map(request => ['Indicaciones del cliente', request.notes]);
  const rows = [['Folio', project.folio], ['Cliente', project.client], ['Paquete', project.plan], ...details, ...copy, ...generalNotes, ...supportRows];
  const text = rows.filter(([, value]) => value).map(([label, value]) => label + '\n' + value).join('\n\n');
  const textUrl = URL.createObjectURL(new Blob([text], { type: 'text/plain;charset=utf-8' }));
  materialUrls.push(textUrl);
  copyDownload.href = textUrl;
  copyDownload.download = project.folio + '-informacion.txt';
  copyDownload.hidden = false;
  if (!hosted) renderMaterialRequest(project, materials);
}

const supportAccessForm = document.querySelector('#support-access-form');

function supportAccessForSubmission(project, index) {
  const access = project.supportAccess;
  return access && !access.removedAt && (access.submission === undefined || access.submission === index) ? access : null;
}

function renderSupportAccess(project) {
  const access = project.supportAccess;
  const openWindow = projectSupportIsOpen(project);
  const pending = Boolean(access && !access.removedAt);
  const panel = document.querySelector('#support-access');
  panel.open = Boolean(access);
  supportAccessForm.reset();
  const target = supportAccessForm.elements.submission;
  target.replaceChildren(new Option('Elige el envío', ''));
  (project.supportMaterials?.submissions || []).forEach((submission, index) => {
    if (!submission.incorporatedAt) target.add(new Option('Envío ' + (index + 1) + ' · ' + submission.files.join(', '), String(index)));
  });
  panel.hidden = !project.delivered || (!openWindow && !access && target.options.length === 1);
  supportAccessForm.hidden = Boolean(project.cancellation) || pending || target.options.length === 1;
  const link = document.querySelector('#support-access-email');
  link.hidden = !access;
  link.href = demoProjectLink('correo-acceso-soporte.html', project.folio);
  document.querySelector('#support-access-status').textContent = access
    ? access.service + ' · ' + (access.removedAt ? 'Retiro confirmado el ' + proposalDateFormat.format(new Date(access.removedAt)) : 'Solicitud preparada. Confirma el retiro al cerrar el ajuste.')
    : target.options.length === 1 ? 'La solicitud se habilita cuando haya contenido pendiente de incorporar.' : '';
}

async function updateSupportAccess(input) {
  const folio = selected;
  try {
    const updated = await writeDemoProjects(data => {
      const project = data.projects.find(item => item.folio === folio && item.delivered);
      if (!project) throw new Error('Pedido no disponible');
      const pending = project.supportAccess && !project.supportAccess.removedAt;
      const entry = project.supportMaterials?.submissions?.[input.submission];
      if (project.cancellation || pending || !entry || entry.incorporatedAt) throw new Error('Solicitud no disponible');
      project.supportAccess = { ...input, requestedAt: new Date().toISOString() };
      recordProjectEvent(project, 'Tu Landing', 'Solicitud de acceso temporal preparada para ' + input.service);
      return project;
    });
    if (selected === folio) selectProject(updated);
  } catch {
    document.querySelector('#support-access-status').textContent = 'No pudimos registrar la acción. Revisa el estado del pedido.';
  }
}

supportAccessForm.addEventListener('submit', event => {
  event.preventDefault();
  const input = Object.fromEntries([...new FormData(supportAccessForm)].map(([name, value]) => [name, value.trim()]));
  if (!input.service || !input.permission) {
    document.querySelector('#support-access-status').textContent = 'Indica la cuenta o servicio y el permiso necesario.';
    return;
  }
  input.submission = Number(input.submission);
  updateSupportAccess(input);
});

function supportSubmissionAction(project, submission, index) {
  if (submission.incorporatedAt) {
    const link = document.createElement('a');
    link.href = demoProjectLink('correo-material-incorporado.html', project.folio) + '&envio=' + (index + 1);
    link.textContent = 'Ver correo de confirmación ↗';
    return link;
  }
  const controls = document.createElement('div');
  controls.className = 'support-close-action';
  const access = supportAccessForSubmission(project, index);
  const checkbox = document.createElement('input');
  if (access) {
    const label = document.createElement('label');
    checkbox.type = 'checkbox';
    label.append(checkbox, ' Confirmo que se retiró el acceso temporal');
    controls.append(label);
  }
  const button = document.createElement('button');
  button.type = 'button';
  button.className = 'secondary';
  button.textContent = 'Cerrar ajuste';
  button.setAttribute('aria-label', 'Cerrar ajuste del envío ' + (index + 1));
  button.disabled = Boolean(access);
  checkbox.addEventListener('change', () => { button.disabled = !checkbox.checked; });
  button.addEventListener('click', async () => {
    if (button.disabled) return;
    button.disabled = true;
    try {
      const updated = await writeDemoProjects(data => {
        const order = data.projects.find(item => item.folio === project.folio && item.delivered);
        const entry = order?.supportMaterials?.submissions?.[index];
        if (!entry) throw new Error('Envío no disponible');
        if (!entry.incorporatedAt) {
          entry.incorporatedAt = new Date().toISOString();
          const currentAccess = supportAccessForSubmission(order, index);
          if (currentAccess) {
            if (!checkbox.checked || currentAccess.requestedAt !== access?.requestedAt) throw new Error('Verifica el retiro del acceso');
            currentAccess.removedAt = entry.incorporatedAt;
            entry.accessRemovedAt = entry.incorporatedAt;
            recordProjectEvent(order, 'Tu Landing', 'Retiro de acceso temporal de soporte confirmado');
          }
          recordProjectEvent(order, 'Tu Landing', 'Contenido del envío ' + (index + 1) + ' incorporado');
        }
        return order;
      });
      if (selected === project.folio) {
        selectProject(updated);
        result.textContent = 'Ajuste cerrado. Ya puedes abrir el correo de confirmación de prueba.';
      }
    } catch {
      result.textContent = 'No pudimos confirmar la incorporación. Vuelve a intentar.';
      button.disabled = Boolean(access && !checkbox.checked);
    }
  });
  controls.append(button);
  return controls;
}

document.querySelector('#request-general-materials').addEventListener('click', async event => {
  const button = event.currentTarget;
  if (button.disabled) return;
  button.disabled = true;
  const folio = selected;
  try {
    const project = await writeDemoProjects(data => {
      const order = data.projects.find(item => item.folio === folio && hasProjectWorkflow(item));
      if (!order || order.delivered || order.cancellation) throw new Error('Proyecto no disponible');
      if (!hasPendingGeneralMaterials(order)) {
        if (order.generalMaterials) (order.generalMaterialsHistory ??= []).push(order.generalMaterials);
        order.generalMaterials = {
          id: crypto.randomUUID(), status: 'pending', supplementary: Boolean(order.materialsRegisteredAt),
        };
        recordProjectEvent(order, 'Tu Landing', 'Liga general de materiales preparada');
      }
      return order;
    });
    if (selected === folio) {
      selectProject(project);
      document.querySelector('#general-material-email').focus();
    }
  } catch {
    document.querySelector('#general-material-status').textContent = 'No se pudo preparar la liga. Vuelve a intentar.';
  } finally {
    button.disabled = false;
  }
});

document.querySelector('#mark-general-material-email-sent').addEventListener('click', async () => {
  const folio = selected;
  const requestId = activeProject?.generalMaterials?.id;
  try {
    const project = await writeDemoProjects(data => {
      const order = data.projects.find(item => item.folio === folio && hasProjectWorkflow(item));
      const request = order?.generalMaterials;
      if (!request || request.id !== requestId || !hasPendingGeneralMaterials(order) || order.delivered || order.cancellation) {
        throw new Error('Solicitud no disponible');
      }
      if (!request.sentAt) {
        request.sentAt = new Date().toISOString();
        recordProjectEvent(order, 'Tu Landing', 'Correo de carga general enviado (prueba)');
      }
      return order;
    });
    if (selected === folio) selectProject(project);
  } catch {
    if (selected === folio) document.querySelector('#general-material-status').textContent = 'No se pudo registrar el envío de prueba.';
  }
});

function renderMaterialRequest(project, materials) {
  const controls = document.querySelector('#material-request-controls');
  const request = project.materialRequest;
  controls.hidden = Boolean(project.delivered && !request);
  controls.open = Boolean(request);
  materialRequestForm.reset();
  materialRequestForm.hidden = Boolean(project.delivered || project.cancellation || request?.status === 'pending');
  materialRequestForm.elements.target.replaceChildren(new Option('Un archivo que no aparece en el pedido', ''));
  materials.forEach(({ name }, index) => materialRequestForm.elements.target.add(new Option(name, String(index))));
  const notice = document.querySelector('#material-request-status');
  notice.textContent = request ? (request.status === 'received' ? 'Reemplazo recibido: ' + request.receivedName
    : request.status === 'cancelled' ? 'Se canceló la solicitud: ' + request.description
    : 'Esperando archivo: ' + request.description + '. Motivo: ' + request.reason) : '';
  const email = document.querySelector('#material-request-email');
  email.hidden = !request || request.status === 'cancelled';
  document.querySelector('#cancel-material-request').hidden = request?.status !== 'pending' || Boolean(project.delivered);
  if (request) email.href = demoProjectLink('correo-material.html', project.folio) + '&solicitud=' + encodeURIComponent(request.id);
}

document.querySelector('#cancel-material-request').addEventListener('click', async () => {
  const folio = selected;
  const requestId = activeProject?.materialRequest?.id;
  if (!requestId || !window.confirm('¿Cancelar esta solicitud? El enlace anterior dejará de aceptar archivos.')) return;
  try {
    const project = await writeDemoProjects(data => {
      const order = data.projects.find(item => item.folio === folio && hasProjectWorkflow(item));
      const request = order?.materialRequest;
      if (!request || request.id !== requestId || request.status !== 'pending') throw new Error('La solicitud cambió');
      request.status = 'cancelled';
      recordProjectEvent(order, 'Tu Landing', 'Solicitud de material cancelada: ' + request.description);
      return order;
    });
    if (selected === folio) selectProject(project);
  } catch {
    document.querySelector('#material-request-status').textContent = 'No se pudo cancelar. Consulta el estado actual del pedido.';
  }
});

materialRequestForm.addEventListener('submit', async event => {
  event.preventDefault();
  const folio = selected;
  const { target, description, reason } = materialRequestForm.elements;
  const index = target.value === '' ? null : Number(target.value);
  const name = description.value.trim() || (index === null ? '' : target.selectedOptions[0].textContent);
  const explanation = reason.value.trim();
  const notice = document.querySelector('#material-request-status');
  if (!name || !explanation) {
    notice.textContent = 'Identifica el archivo y explica qué falló.';
    return;
  }
  try {
    const project = await writeDemoProjects(data => {
      const order = data.projects.find(item => item.folio === folio && hasProjectWorkflow(item));
      if (!order || order.delivered || order.cancellation || order.materialRequest?.status === 'pending') throw new Error('Solicitud no disponible');
      order.materialRequest = { id: crypto.randomUUID(), index, description: name, reason: explanation, status: 'pending' };
      recordProjectEvent(order, 'Tu Landing', 'Material solicitado: ' + name);
      return order;
    });
    if (selected === folio) selectProject(project);
  } catch {
    notice.textContent = 'No se pudo preparar la solicitud. Revisa el estado del pedido.';
  }
});

async function markProposalReady(revised = false) {
  const folio = selected;
  if (activeProject?.plan === 'Shopify Inicial' && !activeProject.workingVersionUrl) return;
  if (activeProject?.plan !== 'Shopify Inicial' && !activeProject?.adminSample && !activeProject?.connectedDemo &&
      (!activeProject?.workingVersionUrl || (revised && activeProject.workingVersionUrl === activeProject.proposalUrl))) {
    proposalUrlStatus.textContent = 'Vincula primero una URL para esta versión.';
    proposalUrlForm.elements.proposalUrl.focus();
    return;
  }
  const materialNote = activeProject?.materialRequest?.status === 'pending' ? ' El correo incluirá el enlace para subir el archivo pendiente.' : '';
  if (!window.confirm('¿Habilitar la revisión de esta versión para el cliente?' + materialNote + ' En esta prueba no se enviará un correo real.')) return;
  try {
    const project = await writeDemoProjects(data => {
      const order = data.projects.find(item => item.folio === folio && hasProjectWorkflow(item));
      if (!revised && requiresManualMaterials(order) && !order.materialsRegisteredAt) throw new Error('Materiales pendientes');
      if (!order || order.cancellation || (revised ? order.stage !== 'review' || !order.feedback || order.revisedReady
        : !['new', 'review'].includes(order.stage) || order.proposalSentAt || order.feedback)) throw new Error('Etapa incorrecta');
      if (order.plan !== 'Shopify Inicial' && !order.adminSample && !order.connectedDemo
        && (!order.workingVersionUrl || (revised && order.workingVersionUrl === order.proposalUrl))) throw new Error('Versión sin vincular');
      if (order.plan === 'Shopify Inicial' && !order.workingVersionUrl) throw new Error('Tienda sin vincular');
      order.proposalUrl = order.workingVersionUrl || order.draftUrl || new URL('propuesta-horizonte.html', location.href).href;
      order.proposalSentAt = new Date().toISOString();
      if (!revised) order.firstProposalSentAt = order.proposalSentAt;
      recordProjectEvent(order, 'Tu Landing', revised ? 'Versión revisada habilitada para el cliente' : 'Propuesta habilitada para el cliente');
      if (revised) {
        order.revisedReady = true;
        order.publishedReviewRound = reviewRoundsUsed(order);
      }
      else order.stage = 'review';
      return order;
    });
    if (selected === folio) {
      selectProject(project);
      result.textContent = 'Propuesta lista. Puedes abrir el correo de prueba desde este pedido.';
    }
  } catch {
    result.textContent = 'No pudimos actualizar la propuesta. Revisa la etapa del pedido.';
  }
}

sendProposal.addEventListener('click', () => markProposalReady(Boolean(activeProject?.feedback)));

proposalUrlForm.addEventListener('submit', async event => {
  event.preventDefault();
  const input = proposalUrlForm.elements.proposalUrl;
  const url = URL.canParse(input.value) ? new URL(input.value) : null;
  const local = url?.origin === location.origin && ['localhost', '127.0.0.1'].includes(url.hostname);
  if (!url || (url.protocol !== 'https:' && !local) || url.username || url.password
    || (url.origin === location.origin && /\/(admin|revision-demo|propuesta-horizonte)\.html$/.test(url.pathname))) {
    proposalUrlStatus.textContent = 'Usa una URL HTTPS de la propuesta o una página de prueba local.';
    return;
  }
  const folio = selected;
  try {
    const project = await writeDemoProjects(data => {
      const order = data.projects.find(item => item.folio === folio && hasProjectWorkflow(item));
      if (!order || (order.plan === 'Shopify Inicial' && (!order.paidDemo || order.paymentSource === 'external' || !local)) || order.cancellation ||
        !(['new', 'review'].includes(order.stage) && (!order.proposalSentAt || order.feedback && !order.revisedReady))) {
        throw new Error('Este pedido ya no admite una versión de trabajo.');
      }
      if (data.projects.some(item => item.folio !== folio &&
        [item.workingVersionUrl, item.proposalUrl].includes(url.href))) throw new Error('Esa URL ya está vinculada a otro folio.');
      if (order.proposalUrl === url.href) throw new Error('Usa una URL distinta para la nueva versión.');
      order.workingVersionUrl = url.href;
      recordProjectEvent(order, 'Tu Landing', 'Vista de trabajo vinculada al folio');
      return order;
    });
    if (selected === folio) selectProject(project);
  } catch (error) {
    if (selected === folio) proposalUrlStatus.textContent = error.message;
  }
});

document.querySelector('#new-project').addEventListener('click', () => {
  selectProject();
  fields.client.focus();
});
search.addEventListener('input', renderList);
filter.addEventListener('change', renderList);
form.addEventListener('input', () => {
  fields.client.setCustomValidity('');
  fields.url.setCustomValidity('');
  renderForm();
});
orderEditForm.addEventListener('submit', async event => {
  event.preventDefault();
  const button = orderEditForm.querySelector('button[type=submit]');
  const message = document.querySelector('#order-edit-status');
  const folio = orderEditForm.dataset.folio;
  const details = {
    client: orderEditForm.elements.client.value.trim(),
    internalNote: orderEditForm.elements.internalNote.value.trim(),
  };
  if (!folio || !details.client || button.disabled) return;
  const keepFocus = orderEditForm.contains(document.activeElement);
  button.disabled = true;
  try {
    const persisted = localOrderBackend && /^TL-L\d+$/.test(folio)
      ? await localOrderRequest('/api/admin/orders/details?' + new URLSearchParams({ folio }), details)
      : details;
    const updated = await writeDemoProjects(data => {
      const current = data.projects.find(item => item.folio === folio && hasProjectWorkflow(item));
      if (!current) throw new Error('Pedido no disponible.');
      Object.assign(current, persisted);
      return current;
    });
    if (selected === folio) {
      selectProject(updated);
      message.textContent = 'Datos del pedido guardados.';
    }
  } catch (error) {
    if (selected === folio) message.textContent = error.message || 'No se pudieron guardar los datos.';
  } finally {
    button.disabled = false;
    if (selected === folio && keepFocus && document.activeElement === document.body) button.focus();
  }
});
form.addEventListener('submit', async event => {
  event.preventDefault();
  if (saveButton.disabled) return;
  const project = draft();
  if (!project.client) {
    fields.client.setCustomValidity('Escribe el nombre del cliente.');
    fields.client.reportValidity();
    return;
  }
  const deliveryUrl = project.url && URL.canParse(project.url) ? new URL(project.url) : null;
  const localDemoDelivery = activeProject?.paidDemo && activeProject.paymentSource !== 'external'
    && deliveryUrl?.origin === location.origin && ['localhost', '127.0.0.1'].includes(deliveryUrl.hostname);
  if (project.url && (deliveryUrl?.protocol !== 'https:' && !localDemoDelivery || deliveryUrl?.username || deliveryUrl?.password)) {
    fields.url.setCustomValidity('Escribe un enlace HTTPS.');
    fields.url.reportValidity();
    return;
  }
  const folio = selected;
  if (!folio) {
    const wallTime = Date.parse(fields.externalPaidAt.value + 'Z');
    const scope = fields.externalScope.value.trim();
    if (!Number.isFinite(wallTime) || !scope || !(fields.externalTotal.valueAsNumber > 0)) {
      result.textContent = 'Completa el monto, la fecha del pago y el alcance acordado.';
      return;
    }
    Object.assign(project, {
      paymentSource: 'external',
      paymentReference: fields.externalReference.value.trim(),
      paidAt: projectInstantFromWallTime(wallTime).toISOString(),
      email: fields.externalEmail.value.trim(),
      total: new Intl.NumberFormat('es-MX', { style: 'currency', currency: 'MXN' }).format(fields.externalTotal.valueAsNumber),
      quoteDetails: [
        ['Alcance acordado', scope],
        ['Giro o actividad', fields.externalSector.value.trim()],
        ['Público', fields.externalAudience.value.trim()],
        ['Objetivo', fields.externalGoal.value.trim()],
        ['Dominio previsto', fields.externalDomain.value.trim()],
        ['Estilo, colores y referencias', fields.externalStyle.value.trim()],
        ['Contacto público y enlaces', fields.externalContact.value.trim()],
        ['Correo del futuro propietario en Shopify', fields.externalShopifyOwner.disabled ? '' : fields.externalShopifyOwner.value.trim()]
      ].filter(([, value]) => value),
      sectionCopy: fields.externalContent.value.trim() ? [['Secciones y contenido acordado', fields.externalContent.value.trim()]] : [],
      stage: 'new', route: '', url: '',
    });
    project.firstProposalSchedule = firstProposalSchedule(project);
  }
  const archiveFile = fields.deliveryArchive.disabled ? null : fields.deliveryArchive.files[0];
  if (archiveFile && !/\.zip$/i.test(archiveFile.name)) {
    result.textContent = 'Selecciona un archivo ZIP.';
    return;
  }
  async function save() {
    const data = readProjects();
    if (folio) {
      const index = data.projects.findIndex(item => item.folio === folio);
      if (index < 0) throw new Error('Proyecto no disponible');
      project.folio = folio;
      const current = data.projects[index];
      if (hasProjectWorkflow(current)) {
        if (current.stage !== 'approved' || current.delivered || current.cancellation || current.route !== activeProject?.route) throw new Error('Etapa incorrecta');
        Object.assign(project, {
          ...current, url: project.url,
          ...Object.fromEntries(checks.map(key => [key, project[key]])),
        });
        if (archiveFile) {
          const bundled = await addDeliveryGuideToZip(archiveFile,
            buildDeliveryGuide(folio, current.publishedReviewRound ? current.publishedReviewRound + 1 : undefined));
          project.archiveKey = crypto.randomUUID();
          project.archiveName = archiveFile.name;
          project.archiveGuideIncluded = true;
          if (project.delivered && deliveryBlock({ ...project, archiveReady: false })) throw new Error('Completa las verificaciones de entrega antes de guardar.');
          await demoMaterialFiles(project.archiveKey, [{ file: new File([bundled], archiveFile.name, { type: 'application/zip' }) }]);
          recordProjectEvent(project, 'Tu Landing', 'ZIP de entrega adjuntado');
        }
        if (project.delivered && deliveryBlock({ ...project, archiveReady: false })) throw new Error('Entrega incompleta');
        if (project.published && !current.published) recordProjectEvent(project, 'Tu Landing', 'Publicación verificada');
        if (project.accessRemoved && !current.accessRemoved) recordProjectEvent(project, 'Tu Landing', 'Retiro de accesos confirmado');
        if (project.delivered) {
          project.deliveredAt = new Date().toISOString();
          project.supportMaterials = { id: crypto.randomUUID(), until: addProjectBusinessDays(new Date(project.deliveredAt), 7) };
          recordProjectEvent(project, 'Tu Landing', 'Entrega confirmada · Correo disponible en vista de prueba');
        }
        applyPublicationDeadline(project);
      }
      data.projects[index] = { ...current, ...project };
    } else {
      data.sequence += 1;
      project.folio = 'TL-' + String(data.sequence).padStart(4, '0');
      project.customerAccessKey = crypto.randomUUID();
      project.firstDesignRequest = firstDesignRequest(project);
      project.workLink = demoWorkLink(project.folio);
      recordProjectEvent(project, 'Tu Landing', 'Proyecto manual creado y pago externo registrado');
      data.projects.unshift(project);
    }
    saveDemoProjects(data);
  }
  saveButton.disabled = true;
  try {
    let savedProject = project;
    if (!folio && localOrderBackend) {
      const withoutMail = new URLSearchParams(location.search).get('demo') === 'sin-cobro-ni-correo';
      const input = { ...project, totalCents: Math.round(fields.externalTotal.valueAsNumber * 100),
        ...(project.plan === 'Esencial' && { requiresMaterialReview: true }),
        ...(withoutMail && { demoWithoutMail: true }) };
      const fingerprint = JSON.stringify(input);
      if (manualOrderRequest?.fingerprint !== fingerprint) {
        manualOrderRequest = { fingerprint, key: crypto.randomUUID() };
      }
      savedProject = await importLocalOrder(await localOrderRequest('/api/admin/manual-orders', {
        ...input, paymentKey: manualOrderRequest.key,
      }));
      manualOrderRequest = null;
    } else if (navigator.locks) await navigator.locks.request(storageKey, save);
    else await save();
    if (!folio) {
      const section = localOrderBackend ? '#paid-order' : '#post-proposal-followup';
      history.replaceState(null, '', location.protocol === 'file:' ? section : demoProjectLink('admin.html', savedProject.folio) + section);
    }
    selectProject(savedProject);
    if (!folio) title.focus();
    result.textContent = 'Proyecto guardado: ' + savedProject.folio + ' · ' + status(savedProject);
  } catch (error) {
    result.textContent = error.message || 'No pudimos guardar el proyecto. Revisa el archivo y vuelve a intentarlo.';
  } finally {
    saveButton.disabled = false;
  }
});
window.addEventListener('storage', event => {
  if (localOrderBackend || event.key !== storageKey) return;
  const current = readProjects().projects.find(project => project.folio === selected);
  if (JSON.stringify(current) !== JSON.stringify(activeProject)) selectProject(current);
  else renderList();
});
async function openSampleProject(scenario = 'payment', fresh = false, attentionExample = false) {
  const showSupport = scenario === 'support';
  sampleButton.disabled = true;
  try {
    const project = await writeDemoProjects(async data => {
      const existing = data.projects.find(item => item.adminDemoScenario === scenario && (showSupport
        ? item.adminSupportSample && Date.now() <= Date.parse(item.supportMaterials?.until)
        : !item.adminSupportSample));
      if (existing && !fresh) return existing;
      data.sequence += 1;
      const sample = {
        folio: 'TL-' + String(data.sequence).padStart(4, '0'),
        client: 'Estudio Brújula', email: 'brujula@example.com', plan: 'Esencial',
        total: '$3,478.84', paidDemo: true, paidAt: new Date().toISOString(),
        proposalWindow: '4 a 5 días hábiles desde el pago',
        adminSample: scenario !== 'preparation', adminDemoScenario: scenario, stage: 'new', route: '', url: '',
        quoteDetails: [
          ['Objetivo', 'Presentar los servicios y recibir consultas por WhatsApp'],
          ['Estructura', 'Portada, servicios, proyectos, cómo trabajamos y contacto'],
          ['Dominio', 'estudiobrujula.example'],
          ['Estilo', 'Minimalista, con acentos verdes'],
          ['Página de referencia', 'https://example.com'],
          ['Materiales de ejemplo', 'Logo, paleta, textos y fotos de proyectos']
        ]
      };
      if (fresh) sample.client += ' · Prueba';
      if (scenario === 'connected') {
        Object.assign(sample, {
          connectedDemo: true, adminSample: false, client: 'Consultoría Horizonte · Prueba', email: 'horizonte@example.com',
          plan: 'Completa', total: '$4,638.84', customerAccessKey: crypto.randomUUID(),
          proposalWindow: '6 a 7 días hábiles desde el pago',
          quoteDetails: [['Objetivo', 'Presentar servicios de consultoría y recibir solicitudes'], ['Secciones', 'Portada, diagnóstico y contacto']],
          firstDesignRequest: firstDesignRequest(sample),
        });
      }
      if (scenario === 'preparation') {
        sample.client = 'Estudio Jacaranda · Esencial manual';
        sample.paymentSource = 'external';
        sample.quoteDetails.pop();
      }
      if (scenario === 'shopify-paused' || scenario === 'shopify-resume') {
        const invitedAt = new Date(Date.now() - 8 * 86400000).toISOString();
        Object.assign(sample, {
          client: 'Tienda Lumbre · Shopify', plan: 'Shopify Inicial', total: '$5,798.84', stage: 'approved', route: 'shopify', materials: [],
          paidAt: invitedAt, approvedAt: invitedAt, proposalSentAt: invitedAt, shopifyInviteAt: invitedAt,
          proposalWindow: '7 a 14 días hábiles desde el pago para la primera propuesta',
          quoteDetails: [['Tipo de tienda', 'Tienda nueva'], ['Catálogo', 'Diez productos de ejemplo']],
        });
        if (scenario === 'shopify-resume') sample.shopifyResumeRequestedAt = new Date().toISOString();
      }
      if (scenario === 'shopify-proposal' || scenario === 'shopify-handoff') {
        Object.assign(sample, {
          client: 'Tienda Lumbre · Prueba', email: 'lumbre@example.com', plan: 'Shopify Inicial',
          total: '$5,798.84', materials: [],
          proposalWindow: '7 a 14 días hábiles desde el pago para la primera propuesta',
          quoteDetails: [['Catálogo', '10 productos y 3 colecciones'], ['Tipos de variantes', 'Tamaño y color'],
            ['Mercado', 'México'], ['Formas de pago', 'Tarjeta y PayPal']],
        });
        if (scenario === 'shopify-handoff') Object.assign(sample, {
          stage: 'approved', route: 'shopify', proposalSentAt: sample.paidAt, approvedAt: sample.paidAt,
          shopifyInviteAt: sample.paidAt, shopifyInviteAcceptedAt: sample.paidAt,
        });
      }
      if (scenario === 'review' || scenario === 'delivery') {
        sample.stage = scenario === 'review' ? 'review' : 'approved';
        sample.firstProposalSentAt = sample.paidAt;
        sample.proposalSentAt = sample.paidAt;
        if (scenario === 'review') sample.feedback = 'Ronda 1\nAjuste 1 · Portada · Texto\nCambiar el encabezado a «Diseño y cerámica a medida».\n\nAjuste 2 · Proyectos · Fotos\nUsar la foto de la colección como primera imagen.';
        else sample.route = 'self';
      }
      if (scenario === 'dns-expiry' || scenario === 'review-expiry') {
        // ZIP de prueba con index.html y GUIA-DE-PUBLICACION.txt.
        const archive = Uint8Array.from(atob('UEsDBBQAAAAIAOlzgl2PcjUCpQAAANYAAAAXAAAAR1VJQS1ERS1QVUJMSUNBQ0lPTi50eHRUjkEKwjAURPc9xZwgoN5AWtCNFKobdz/tp/6SNvEnAb1at72YNDtXMzDM4zVLUh4JAyNoZltaE1MexOOs2zplR6Y6GNQcez8HlZnBDs9ra6qjQZctQ5aBP+aVZgeCI/SkgRMhbKt10hdoyiDnJ5qFl+RNdTJ4RILzEcqjxKQ+or51eOcClD3/T/iiKBTPfWaHKEk8yCoheMXlfm878wMAAP//AwBQSwMEFAAAAAgA6XOCXYBW0zx/AAAAmAAAAAoAAABpbmRleC5odG1sbI4xDgIhEAC/stIruc5ibwujD9nAKhgQcizFPeeeYGvLx4za2kwx0wzufHG6VoGgORF+CIkft9lIM4RZlMEFXprobLpe90dDqFGT0KVp97HAaRmve0+M9ucxTH9amAgrnWOT8SywgpNlbDk6BoYsPno+oK2E9jvyBgAA//8DAFBLAQIUABQAAAAIAOlzgl2PcjUCpQAAANYAAAAXAAAAAAAAAAAAAAAAAAAAAABHVUlBLURFLVBVQkxJQ0FDSU9OLnR4dFBLAQIUABQAAAAIAOlzgl2AVtM8fwAAAJgAAAAKAAAAAAAAAAAAAAAAANoAAABpbmRleC5odG1sUEsFBgAAAAACAAIAfQAAAIEBAAAAAA=='), character => character.charCodeAt(0));
        const file = new File([archive], 'entrega-brujula-demo.zip', { type: 'application/zip' });
        Object.assign(sample, {
          deliveryDeadlineDemo: true, stage: 'approved', approvedAt: sample.paidAt, proposalSentAt: sample.paidAt,
          route: 'assisted', publication: { domainStatus: 'existing', domain: 'estudiobrujula.example', connection: 'self' },
          packageReady: true, archiveKey: crypto.randomUUID(), archiveName: file.name,
        });
        await demoMaterialFiles(sample.archiveKey, [{ file }]);
        if (scenario === 'review-expiry') {
          sample.stage = 'review';
          sample.approvedAt = null;
          sample.route = '';
          sample.publication = null;
        }
      }
      if (showSupport) {
        const now = new Date();
        const file = new File(['Documento ficticio para probar la carga de materiales durante soporte.'], 'aviso-de-privacidad-ejemplo.txt', { type: 'text/plain' });
        Object.assign(sample, {
          client: 'Estudio Brújula · Entrega de ejemplo',
          adminSupportSample: true, delivered: true, stage: 'approved', route: 'self', packageReady: true,
          paidAt: new Date(now.getTime() - 10 * 86400000).toISOString(),
          deliveredAt: now.toISOString(),
          materialKey: crypto.randomUUID(),
          materials: [{ name: file.name, label: 'Contenido pendiente · soporte' }],
          supportMaterials: {
            id: crypto.randomUUID(), until: addProjectBusinessDays(now, 7),
            submissions: [{ files: [file.name], notes: 'Agregar el aviso de ejemplo en el pie de la landing.' }],
          },
        });
        sample.firstProposalSentAt = addProjectBusinessDays(new Date(sample.paidAt), 4);
        sample.proposalSentAt = sample.firstProposalSentAt;
        await demoMaterialFiles(sample.materialKey, [{ file, label: 'Contenido pendiente · soporte' }]);
      }
      if (attentionExample) {
        sample.attentionExample = true;
        sample.client = scenario === 'review' ? 'Taller Encino · Prueba' : 'Estudio Jacaranda · Prueba';
        if (scenario === 'review') sample.feedback = 'Actualizar el encabezado de la portada.';
      }
      sample.workLink = demoWorkLink(sample.folio);
      sample.firstProposalSchedule = firstProposalSchedule(sample);
      recordProjectEvent(sample, 'Sistema', 'Pedido pagado de ejemplo creado');
      if (sample.connectedDemo) recordProjectEvent(sample, 'Sistema', 'Encargo asignado y primer diseño preparado para revisión (simulación)');
      if (scenario === 'review' || scenario === 'delivery') recordProjectEvent(sample, 'Tu Landing', 'Propuesta de ejemplo habilitada');
      if (scenario === 'review') recordProjectEvent(sample, 'Cliente', 'Ajustes de ejemplo recibidos');
      if (scenario === 'delivery') recordProjectEvent(sample, 'Cliente', 'Propuesta aprobada y entrega por ZIP elegida');
      if (showSupport) {
        recordProjectEvent(sample, 'Tu Landing', 'Entrega de ejemplo confirmada');
        recordProjectEvent(sample, 'Cliente', 'Contenido pendiente de ejemplo recibido durante soporte');
      }
      data.projects.unshift(sample);
      return sample;
    });
    search.value = '';
    filter.value = '';
    if (attentionExample) {
      selectProject(project);
      return;
    }
    const section = project.connectedDemo ? '#followup-preparation' : showSupport ? '#support-material-details' : '#post-proposal-followup';
    history.replaceState(null, '', location.protocol === 'file:' ? section
      : demoProjectLink('admin.html', project.folio) + (project.connectedDemo ? '&vista=conexion' : '') + section);
    selectProject(project);
    if (showSupport) document.querySelector('#support-material-details').scrollIntoView({ block: 'center' });
    else if (project.connectedDemo) document.querySelector('#followup-preparation').scrollIntoView({ block: 'start' });
    else followup.scrollIntoView({ block: 'nearest' });
  } catch {
    result.textContent = 'No pudimos cargar el pedido de ejemplo en este navegador.';
  } finally {
    sampleButton.disabled = false;
  }
}

let paidSampleKey;
document.querySelector('#stripe-replay-scenario').hidden = !localOrderBackend;
document.querySelector('#identity-expiry-scenario').hidden = !localOrderBackend;
document.querySelector('#full-identity-expiry-scenario').hidden = !localOrderBackend;
document.querySelector('#accepted-scope-scenario').hidden = !localOrderBackend;
document.querySelector('#shopify-identity-scenario').hidden = !localOrderBackend;
document.querySelector('#workflow-demo').addEventListener('submit', async event => {
  event.preventDefault();
  const scenario = event.currentTarget.elements.scenario.value;
  if (!localOrderBackend || !['payment', 'identity-expiry', 'full-identity-expiry', 'accepted-scope', 'shopify-identity', 'stripe-replay', 'guide-failure', 'delivery-notice-failure'].includes(scenario)) {
    openSampleProject(scenario, true);
    return;
  }
  if (sampleButton.disabled) return;
  sampleButton.disabled = true;
  try {
    paidSampleKey ||= Array.from(crypto.getRandomValues(new Uint8Array(16)), byte => byte.toString(16).padStart(2, '0')).join('');
    const order = await localOrderRequest('/api/admin/demo-orders', { paymentKey: paidSampleKey, scenario });
    paidSampleKey = undefined;
    if (scenario === 'stripe-replay') {
      const { attempts } = order;
      const summary = attempts.map(({ orders, notices, deliveries }) =>
        orders + ' folio, ' + notices + ' aviso en bandeja y ' + deliveries + ' envíos').join(' → ');
      const message = document.createElement('p');
      message.setAttribute('role', 'status');
      message.textContent = order.folio + ' · Original y reenvío: ' + summary + '. ';
      const link = document.createElement('a');
      link.href = demoProjectLink('admin.html', order.folio) + '#paid-order';
      link.textContent = 'Abrir pedido de prueba';
      message.append(link);
      document.querySelector('#workflow-demo').querySelector('[role="status"]')?.remove();
      document.querySelector('#workflow-demo').append(message);
      return;
    }
    location.assign(demoProjectLink('admin.html', order.folio) + '#paid-order');
  } catch (error) {
    result.textContent = 'No pudimos crear el pedido pagado de prueba. ' + (error.message || '');
  } finally {
    sampleButton.disabled = false;
  }
});
const initialProject = readProjects().projects.find(project => project.folio === demoFolio);
selectProject(initialProject);
if (localOrderBackend) {
  localOrderRequest('/api/admin/orders').then(async orders => {
    const currentOrders = new Map(orders.map(order => [order.folio, order]));
    await writeDemoProjects(data => {
      data.projects = data.projects.filter(project => {
        if (!/^TL-L\d+$/.test(project.folio)) return true;
        const current = currentOrders.get(project.folio);
        return current && current.customerAccessKey === project.customerAccessKey;
      });
    });
    for (const project of orders) {
      if (readProjects().projects.some(item => item.folio === project.folio)) {
        await writeDemoProjects(data => {
          const local = data.projects.find(item => item.folio === project.folio);
          if (local) Object.assign(local, project, { firstProposalSchedule: firstProposalSchedule(project) });
        });
        continue;
      }
      await importLocalOrder(project);
    }
    const projects = readProjects().projects;
    const loaded = projects.find(project => project.folio === (demoFolio || selected))
      || projects.find(project => currentOrders.has(project.folio));
    if (!form.matches(':focus-within')) selectProject(loaded);
    else renderList();
  }).catch(() => { result.textContent = 'No pudimos consultar los pedidos del servidor local.'; });
}
const sampleMode = new URLSearchParams(location.search).get('demo');
if (sampleMode === 'atencion') {
  openSampleProject('payment', true, true).then(() => openSampleProject('review', true, true));
} else if (sampleMode === 'pagado' || sampleMode === 'soporte') openSampleProject(sampleMode === 'soporte' ? 'support' : 'payment');
else if (sampleMode === 'manual' || sampleMode === 'shopify') openSampleProject(sampleMode === 'manual' ? 'preparation' : 'shopify-resume');
else if (['delivery', 'shopify-proposal', 'shopify-handoff'].includes(sampleMode)) openSampleProject(sampleMode);

advanceDeliveryDemo.addEventListener('click', async () => {
  const folio = selected;
  const project = await writeDemoProjects(data => {
    const order = data.projects.find(item => item.folio === folio && item.deliveryDeadlineDemo);
    if (!order) return;
    order.deliveryDemoNow = order.delivered ? order.supportMaterials.until
      : publicationDeadline(order)?.due;
    applyPublicationDeadline(order);
    return order;
  });
  if (project && selected === folio) selectProject(project);
});

document.querySelector('#advance-review-demo').addEventListener('click', async () => {
  const folio = selected;
  const project = await writeDemoProjects(data => {
    const order = data.projects.find(item => item.folio === folio && item.deliveryDeadlineDemo);
    const schedule = projectReviewSchedule(order);
    if (!schedule) return;
    order.deliveryDemoNow = schedule.due;
    applyReviewDeadline(order);
    return order;
  });
  if (project && selected === folio) selectProject(project);
});

async function processPendingPublications() {
  const needsUpdate = project => {
    if (project.cancellation || project.delivered) return false;
    const now = projectWorkflowNow(project);
    const review = projectReviewSchedule(project);
    if (review) return now >= Date.parse(review.due)
      || (now >= Date.parse(review.reminder) && project.reviewReminderFor !== review.due);
    const delivery = publicationDeadline(project);
    if (!delivery) return false;
    return now >= Date.parse(delivery.due) ? publicationFallbackAvailable(project)
      : now >= Date.parse(delivery.reminder) && !project.publicationReminderAt;
  };
  if (!readProjects().projects.some(needsUpdate)) return;
  try {
    const current = await writeDemoProjects(data => {
      data.projects.filter(needsUpdate).forEach(project => {
        applyReviewDeadline(project);
        applyPublicationDeadline(project);
      });
      return data.projects.find(project => project.folio === selected);
    });
    if (current?.folio === selected && JSON.stringify(current) !== JSON.stringify(activeProject)
      && !form.matches(':focus-within')) selectProject(current);
  } catch {
    result.textContent = 'No se pudo actualizar el plazo de publicación. Vuelve a cargar el pedido.';
  }
}

processPendingPublications();
window.setInterval(processPendingPublications, 60000);

document.querySelector('#copy-first-design-command').addEventListener('click', async () => {
  const status = document.querySelector('#copy-first-design-status');
  try {
    await navigator.clipboard.writeText(document.querySelector('#first-design-command').textContent);
    status.textContent = 'Indicación copiada.';
  } catch {
    status.textContent = 'Selecciona y copia la indicación que aparece arriba.';
  }
});
