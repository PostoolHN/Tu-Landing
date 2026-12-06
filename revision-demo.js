const form = document.querySelector('#review-form');
const approve = document.querySelector('#review-approve');
const revised = document.querySelector('#review-revised');
const reset = document.querySelector('#review-reset');
const statusMessage = document.querySelector('#review-message');
const receipt = document.querySelector('#review-feedback-text');
const actions = document.querySelector('#review-actions');
const checklist = document.querySelector('#review-handoff');
const changes = document.querySelector('#review-changes');
const addChangeButton = document.querySelector('#review-add');
const changeCount = document.querySelector('#review-change-count');
const maxChanges = 5;
const changeTemplate = document.querySelector('#review-change-template');
const adjustOption = document.querySelector('#review-adjust-option');
const toggle = document.querySelector('#review-toggle');
const publicationForm = document.querySelector('#publication-form');
const publicationFields = document.querySelector('#publication-domain-fields');
const publicationSummary = document.querySelector('#publication-summary');
const provisionalField = document.querySelector('#publication-provisional');
const otherProviderField = document.querySelector('#publication-other-provider');
const publicationPreview = document.querySelector('#publication-preview');
const domainSteps = document.querySelector('#publication-domain-steps');
const provisionalSteps = document.querySelector('#publication-provisional-steps');
const linkedProject = demoProject();
const issueForm = document.querySelector('#review-issue-form');
const issueStatus = document.querySelector('#review-issue-status');
const deliveryChoice = document.querySelector('#delivery-choice');
const storageKey = 'tulanding:proposal-flow' + (linkedProject ? ':' + linkedProject.folio : '');
let state = JSON.parse(sessionStorage.getItem(storageKey) || '{"stage":"initial","feedback":"","revised":false}');
if (linkedProject) {
  if (linkedProject.stage === 'approved') state.stage = 'approved';
  else if (linkedProject.revisedReady) Object.assign(state, { stage: 'revised', revised: true, feedback: linkedProject.feedback });
  else if (linkedProject.feedback) Object.assign(state, { stage: 'pending', revised: Boolean(linkedProject.publishedReviewRound), feedback: linkedProject.feedback });
  if (linkedProject.publication) state.publication = linkedProject.publication;
  document.querySelector('.intro p').textContent = linkedProject.client + ' · ' + linkedProject.folio;
  document.querySelectorAll('a[href="propuesta-horizonte.html"]').forEach(link => {
    link.href = demoProjectLink('propuesta-horizonte.html', linkedProject.folio);
  });
}

function render() {
  document.querySelector('#client-privacy-activation').hidden = !privacyActivationPending(linkedProject);
  const cancelled = Boolean(linkedProject?.cancellation);
  const preparing = Boolean(linkedProject && (!linkedProject.proposalSentAt && linkedProject.stage !== 'approved' || cancelled));
  document.querySelector('#client-preparation h2').textContent = cancelled ? 'Tu pedido tiene una cancelación registrada' : 'Tu propuesta se está preparando';
  document.querySelector('#client-preparation .client-preparation-status').textContent = cancelled ? 'Cancelación registrada' : 'En preparación';
  document.querySelector('#client-preparation p').hidden = cancelled;
  document.querySelector('#client-preparation').hidden = !preparing;
  document.querySelector('#client-review-panel').hidden = preparing;
  document.querySelector('.intro h1').textContent = preparing ? 'Mi proyecto' : 'Revisa tu propuesta';
  document.querySelector('.top-label').textContent = preparing ? 'Mi proyecto' : 'Revisión de propuesta';
  const stageLabel = document.querySelector('#project-stage-label');
  stageLabel.hidden = preparing;
  stageLabel.textContent = linkedProject?.delivered ? 'Entregado'
    : state.stage === 'approved' ? 'Propuesta aprobada'
    : state.stage === 'pending' ? 'Ajustes recibidos' : 'En revisión';
  document.querySelector('#delivery-preference').hidden = !linkedProject?.proposalSentAt
    || linkedProject.stage !== 'review' || linkedProject.plan === 'Shopify Inicial';
  document.querySelector('#delivery-preference-choice').value = linkedProject?.deliveryPreference || '';
  const startGuide = document.querySelector('#client-start-guide');
  startGuide.hidden = !linkedProject?.proposalSentAt;
  if (!startGuide.hidden && location.hash === '#client-start-guide') startGuide.open = true;
  if (!startGuide.hidden) {
    const shopify = linkedProject.plan === 'Shopify Inicial';
    document.querySelector('#client-start-guide-intro').textContent = 'Pedido ' + linkedProject.folio + ' · ' + linkedProject.plan
      + '. Guarda la liga del correo de confirmación para volver a esta ficha.';
    document.querySelector('#client-start-guide-delivery').textContent = shopify
      ? 'Después de la aprobación, acepta la invitación de Shopify para recibir la tienda. Si vence, puedes solicitar el reenvío desde esta ficha.'
      : 'Después de la aprobación, tienes 7 días hábiles para elegir cómo recibir tu landing y completar el dominio si corresponde. Si vence el plazo, recibirás el ZIP y la guía de publicación cuando estén listos.';
  }
  const deliveryLink = document.querySelector('#client-delivery-link');
  deliveryLink.hidden = !linkedProject?.delivered;
  if (!deliveryLink.hidden) deliveryLink.querySelector('a').href = demoProjectLink('correo-entrega.html', linkedProject.folio);
  const workflowDeadline = document.querySelector('#client-workflow-deadline');
  const reviewSchedule = projectReviewSchedule(linkedProject);
  const deliverySchedule = projectDeliverySchedule(linkedProject);
  workflowDeadline.textContent = linkedProject?.delivered ? ''
    : reviewSchedule ? 'Revisa antes del ' + workflowDate(reviewSchedule.due) + '. Si no respondes, la propuesta avanzará por vencimiento.'
    : deliverySchedule ? (linkedProject.approvalMethod === 'expired' ? 'Aprobación por vencimiento. ' : '')
      + 'Completa la entrega y el dominio antes del ' + workflowDate(deliverySchedule.due) + '. Al vencer, podemos entregarte el ZIP y la guía.'
    : linkedProject?.stage === 'approved' && linkedProject.plan === 'Shopify Inicial'
      ? shopifyTransferPaused(linkedProject)
        ? 'La transferencia está en pausa. Solicita el reenvío de la invitación con tu folio para retomarla.'
        : 'Acepta la invitación de Shopify para completar la transferencia. Si vence, la entrega quedará en pausa.' : '';
  workflowDeadline.hidden = !workflowDeadline.textContent;
  const resume = document.querySelector('#resume-shopify-transfer');
  const paused = shopifyTransferPaused(linkedProject);
  resume.hidden = !paused || Boolean(linkedProject?.shopifyResumeRequestedAt);
  document.querySelector('#shopify-resume-result').textContent = paused && linkedProject.shopifyResumeRequestedAt
    ? 'Recibimos tu solicitud de reenvío para el folio ' + linkedProject.folio + '.' : '';
  if (linkedProject?.stage !== 'new') renderProposalMaterial(document.querySelector('#proposal-material-notice'), linkedProject, true);
  const initial = state.stage === 'initial';
  const pending = state.stage === 'pending';
  const approved = state.stage === 'approved';
  const remaining = reviewRoundLimit(linkedProject) - reviewRoundsUsed(linkedProject);
  const canRequest = initial || (state.stage === 'revised' && remaining > 0);

  actions.hidden = pending || approved || linkedProject?.stage === 'new';
  adjustOption.hidden = !canRequest;
  form.hidden = !canRequest || toggle.getAttribute('aria-expanded') !== 'true';
  if (reviewRoundLimit(linkedProject) === 2) {
    document.querySelector('#review-round-label').textContent = 'Ronda ' + (reviewRoundsUsed(linkedProject) + 1) + ' de 2. Puedes enviar hasta cinco ajustes por ronda.';
  }
  revised.hidden = !pending || Boolean(linkedProject);
  reset.hidden = initial || Boolean(linkedProject);
  checklist.hidden = !approved;
  receipt.hidden = !state.feedback;
  receipt.textContent = state.feedback;
  document.querySelector('#proposal-title').textContent = state.revised ? (remaining > 0 && linkedProject ? 'Propuesta revisada' : 'Propuesta final revisada') : 'Propuesta inicial';
  document.querySelector('#review-final-help').hidden = state.stage !== 'revised' || !linkedProject || remaining > 0;
  const issue = linkedProject?.reviewIssue;
  issueForm.hidden = Boolean(issue);
  issueStatus.textContent = issue ? (issue.resolved ? 'Tu Landing revisó el aviso. Ya puedes volver a revisar y aprobar.' : 'Aviso registrado con el folio ' + linkedProject.folio + '. Tu Landing revisará el punto señalado.') : '';
  approve.disabled = Boolean(issue && !issue.resolved);
  document.querySelector('#review-thumbnail-headline').textContent = state.revised
    ? 'Organiza tus procesos y trabaja mejor.'
    : 'Mejora los procesos de tu empresa.';
  const publishedUrl = linkedProject?.proposalUrl;
  if (publishedUrl && new URL(publishedUrl, location.href).pathname !== new URL('propuesta-horizonte.html', location.href).pathname) {
    document.querySelector('.review-thumbnail .preview-name').textContent = linkedProject.client;
    document.querySelector('#review-thumbnail-headline').textContent = 'Tu sitio está listo para revisión';
    document.querySelector('.review-thumbnail-caption').textContent = linkedProject.folio;
    document.querySelector('.review-preview-link').setAttribute('aria-label', 'Ver página completa de ' + linkedProject.client);
    document.querySelector('.review-preview-info p').textContent = 'Abre la versión que Tu Landing habilitó para tu pedido.';
  }
  document.querySelector('#feedback-title').textContent = approved ? 'Qué sigue después de aprobar' : 'Revisión de la página';
  statusMessage.textContent = {
    initial: 'Aprueba la página o cuéntanos qué quieres cambiar en tu ronda de ajustes incluida.',
    pending: 'Registramos tus ajustes. Las acciones de revisión vuelven a estar disponibles cuando publiquemos la versión revisada.',
    revised: 'Tu propuesta final incorpora la ronda de ajustes incluida. Apruébala para elegir cómo recibir tu página y confirmar el dominio si corresponde.',
    approved: 'Tu propuesta quedó aprobada. Ahora empieza la preparación para publicarla.'
  }[state.stage];
  if (reviewRoundLimit(linkedProject) === 2 && (initial || state.stage === 'revised' && remaining > 0)) {
    statusMessage.textContent = remaining === 2 ? 'Puedes aprobar la tienda o usar la primera de tus dos rondas de ajustes.' : 'Revisa la tienda. Puedes aprobarla o usar tu segunda ronda de ajustes.';
  }
  if (linkedProject?.stage === 'new') statusMessage.textContent = 'Tu propuesta se está preparando.';
  else if (issue && !issue.resolved) statusMessage.textContent = 'Estamos revisando tu reporte. Podrás aprobar cuando confirmemos la corrección.';
  else if (approved && linkedProject?.deliveryPreference && linkedProject.route === linkedProject.deliveryPreference && !linkedProject.delivered) {
    statusMessage.textContent = 'Tu propuesta quedó aprobada y aplicamos tu preferencia de publicación.';
  }
}

async function advance(stage) {
  if (linkedProject && (stage === 'approved' || stage === 'pending')) {
    try {
      await writeDemoProjects(data => {
        const project = data.projects.find(item => item.folio === linkedProject.folio);
        if (project?.stage !== 'review' || project.cancellation || (project.feedback && !project.revisedReady)) throw new Error('Propuesta pendiente');
        if (stage === 'approved') {
          if (project.reviewIssue && !project.reviewIssue.resolved) throw new Error('Aviso pendiente');
          project.stage = 'approved';
          project.approvedAt = new Date().toISOString();
          recordProjectEvent(project, 'Cliente', 'Propuesta aprobada');
          if (project.plan === 'Shopify Inicial') project.route = 'shopify';
          else if (project.deliveryPreference) project.route = project.deliveryPreference;
        } else {
          const used = reviewRoundsUsed(project);
          if (used >= reviewRoundLimit(project)) throw new Error('Rondas agotadas');
          project.roundsUsed = used + 1;
          project.feedback = [project.feedback, 'Ronda ' + project.roundsUsed + '\n' + state.feedback].filter(Boolean).join('\n\n');
          project.revisedReady = false;
          recordProjectEvent(project, 'Cliente', 'Ronda ' + project.roundsUsed + ' de ajustes enviada');
          state.feedback = project.feedback;
        }
        Object.assign(linkedProject, project);
      });
    } catch {
      statusMessage.textContent = 'No se pudo registrar la acción. Recarga la página para consultar el estado actual.';
      statusMessage.focus();
      return;
    }
  }
  state.stage = stage;
  if (stage === 'pending') {
    form.reset();
    changes.replaceChildren();
    addChange();
    toggle.setAttribute('aria-expanded', 'false');
    toggle.textContent = 'Preparar mis ajustes';
  }
  sessionStorage.setItem(storageKey, JSON.stringify(state));
  render();
  renderPublication();
  statusMessage.focus();
}

issueForm.addEventListener('submit', async event => {
  event.preventDefault();
  const text = issueForm.elements.issue.value.trim();
  if (!text || !linkedProject || state.stage !== 'revised') return;
  try {
    await writeDemoProjects(data => {
      const project = data.projects.find(item => item.folio === linkedProject.folio);
      if (project?.stage !== 'review' || project.cancellation || !project.revisedReady || project.reviewIssue) throw new Error('Aviso no disponible');
      project.reviewIssue = { text, resolved: false, reportedAt: new Date().toISOString() };
      recordProjectEvent(project, 'Cliente', 'Reporte sobre la propuesta final registrado');
      Object.assign(linkedProject, project);
    });
    render();
  } catch {
    issueStatus.textContent = 'No pudimos registrar el aviso. Recarga el pedido para ver su estado.';
  }
});

document.querySelector('#delivery-preference-choice').addEventListener('change', async event => {
  const choice = event.currentTarget;
  const preference = choice.value;
  const status = document.querySelector('#delivery-preference-status');
  choice.disabled = true;
  try {
    await writeDemoProjects(data => {
      const project = data.projects.find(item => item.folio === linkedProject?.folio);
      if (project?.stage !== 'review' || !project.proposalSentAt || project.plan === 'Shopify Inicial'
        || project.cancellation || !['', 'self', 'assisted'].includes(preference)) throw new Error('Preferencia no disponible');
      project.deliveryPreference = preference;
      Object.assign(linkedProject, project);
    });
    status.textContent = preference ? 'Preferencia guardada.' : 'Podrás elegir después de aprobar.';
  } catch {
    choice.value = linkedProject?.deliveryPreference || '';
    status.textContent = 'No se pudo guardar tu preferencia.';
  } finally {
    choice.disabled = false;
  }
});

window.addEventListener('storage', event => {
  if (!linkedProject || event.key !== projectStorageKey) return;
  const current = demoProject();
  if (current?.cancellation) {
    Object.assign(linkedProject, current);
    render();
    return;
  }
  if (current?.plan === 'Shopify Inicial' && current.stage === 'approved') {
    Object.assign(linkedProject, current);
    state.stage = 'approved';
    render();
  }
  if (current) {
    linkedProject.materialRequest = current.materialRequest;
    linkedProject.delivered = current.delivered;
    renderProposalMaterial(document.querySelector('#proposal-material-notice'), current.stage === 'new' ? null : current, true);
  }
  if (!['revised', 'pending'].includes(state.stage)) return;
  if (current?.stage === 'review') {
    Object.assign(linkedProject, current);
    if (state.stage === 'pending' && current.revisedReady) {
      Object.assign(state, { stage: 'revised', revised: true, feedback: current.feedback });
      sessionStorage.setItem(storageKey, JSON.stringify(state));
    }
    render();
  }
});

document.querySelector('#resume-shopify-transfer').addEventListener('click', async event => {
  const button = event.currentTarget;
  button.disabled = true;
  try {
    await writeDemoProjects(data => {
      const project = data.projects.find(item => item.folio === linkedProject?.folio);
      if (!shopifyTransferPaused(project) || project.cancellation) throw new Error('Transferencia no disponible');
      if (!project.shopifyResumeRequestedAt) {
        project.shopifyResumeRequestedAt = new Date().toISOString();
        recordProjectEvent(project, 'Cliente', 'Solicitó el reenvío de la invitación de Shopify');
      }
      Object.assign(linkedProject, project);
    });
    render();
  } catch {
    document.querySelector('#shopify-resume-result').textContent = 'No se pudo registrar la solicitud. Actualiza el panel y vuelve a intentar.';
  } finally {
    button.disabled = false;
  }
});

function updatePublicationFields() {
  const data = publicationForm.elements;
  const hasDomain = data.domainStatus.value === 'owned';
  const pending = data.domainStatus.value === 'pending';
  publicationFields.hidden = !hasDomain;
  for (const field of [data.domain, data.provider, data.connection]) {
    field.disabled = !hasDomain;
    field.required = hasDomain;
  }
  const hasOtherProvider = hasDomain && data.provider.value === 'Otro proveedor';
  otherProviderField.hidden = !hasOtherProvider;
  data.otherProvider.disabled = !hasOtherProvider;
  data.otherProvider.required = hasOtherProvider;
  provisionalField.hidden = !pending;
  data.visibility.disabled = !pending;
  document.querySelector('#publication-self-guide').hidden = !hasDomain || data.connection.value !== 'self';
  document.querySelector('#publication-delegate-guide').hidden = !hasDomain || data.connection.value !== 'delegate';
  const domainFlow = !linkedProject || linkedProject.route === 'assisted';
  domainSteps.hidden = !domainFlow || pending;
  provisionalSteps.hidden = !domainFlow || !pending;
  publicationPreview.hidden = !domainFlow || !pending || state.publication?.domainStatus !== 'pending';
}

function renderPublication() {
  const publication = state.publication;
  deliveryChoice.hidden = !linkedProject || linkedProject.plan === 'Shopify Inicial';
  for (const button of deliveryChoice.querySelectorAll('button')) {
    button.setAttribute('aria-pressed', String(button.dataset.deliveryRoute === linkedProject?.route));
  }
  publicationForm.hidden = Boolean(linkedProject && linkedProject.route !== 'assisted');
  updatePublicationFields();
  if (publicationForm.hidden) {
    publicationSummary.textContent = ({
      self: 'Elegiste publicar con el ZIP. Tu Landing preparará los archivos y la guía.',
      shopify: 'Sigue la transferencia de la tienda a tu cuenta de Shopify.'
    })[linkedProject.route] || 'Elige quién publicará tu landing.';
    return;
  }
  publicationSummary.textContent = 'El siguiente paso es indicar si ya tienes dominio. Si aún lo estás eligiendo, puedes pedir un enlace provisional.';
  if (!publication) return;
  for (const [field, value] of Object.entries(publication)) {
    publicationForm.elements[field].value = value;
  }
  updatePublicationFields();
  if (publication.domainStatus === 'pending') {
    const delivery = publication.visibility === 'public' ? 'público' : 'privado';
    publicationSummary.textContent = `Preferencia guardada: enlace provisional ${delivery}. En esta demo puedes abrir un ejemplo. Cuando tengas dominio, vuelve aquí para registrarlo.`;
    return;
  }
  const next = publication.connection === 'self'
    ? 'El siguiente paso será recibir los registros DNS de tu proyecto.'
    : 'El siguiente paso será recibir instrucciones para compartir acceso desde tu proveedor.';
  const provider = publication.otherProvider || publication.provider;
  const providerLabel = provider && provider !== 'No sé' ? ` Proveedor DNS: ${provider}.` : ' Proveedor DNS por identificar.';
  publicationSummary.textContent = `Dominio registrado: ${publication.domain}.${providerLabel} ${next}`;
}

deliveryChoice.addEventListener('click', async event => {
  const route = event.target.closest('button[data-delivery-route]')?.dataset.deliveryRoute;
  if (!route || !linkedProject || state.stage !== 'approved') return;
  try {
    await writeDemoProjects(data => {
      const project = data.projects.find(item => item.folio === linkedProject.folio);
      if (project.delivered || project.published || project.accessUsed || project.cancellation) throw new Error('Publicación en curso');
      if (project.route !== route) {
        Object.assign(project, { route, published: false, url: '' });
        recordProjectEvent(project, 'Cliente', route === 'self' ? 'Eligió publicar con el ZIP' : 'Eligió publicación por Tu Landing');
      }
      Object.assign(linkedProject, project);
    });
    renderPublication();
  } catch {
    publicationSummary.textContent = 'No se pudo cambiar la forma de entrega.';
  }
});

publicationForm.elements.domainStatus.addEventListener('change', updatePublicationFields);
publicationForm.elements.provider.addEventListener('change', updatePublicationFields);
publicationForm.elements.connection.addEventListener('change', updatePublicationFields);
publicationForm.elements.domain.addEventListener('input', event => event.target.setCustomValidity(''));
publicationForm.addEventListener('submit', async event => {
  event.preventDefault();
  if (state.stage !== 'approved') return;
  const data = publicationForm.elements;
  const domainStatus = data.domainStatus.value;
  const owned = domainStatus === 'owned';
  const domain = owned ? data.domain.value.trim().toLowerCase() : '';
  if (owned && !/^(?:[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?\.)+[a-z](?:[a-z0-9-]{0,61}[a-z0-9])?$/i.test(domain)) {
    data.domain.setCustomValidity('Escribe solo el dominio, por ejemplo, ejemplo.mx.');
    data.domain.reportValidity();
    return;
  }
  const otherProvider = data.otherProvider.value.trim();
  if (owned && data.provider.value === 'Otro proveedor' && !otherProvider) {
    data.otherProvider.setCustomValidity('Escribe el nombre del proveedor de DNS.');
    data.otherProvider.reportValidity();
    return;
  }
  state.publication = {
    domainStatus,
    domain,
    connection: owned ? data.connection.value : '',
    provider: owned ? data.provider.value : '',
    otherProvider: owned && data.provider.value === 'Otro proveedor' ? otherProvider : '',
    visibility: owned ? 'private' : data.visibility.value
  };
  if (linkedProject) {
    try {
      await writeDemoProjects(data => {
        const project = data.projects.find(item => item.folio === linkedProject.folio);
        if (project.route !== 'assisted' || project.delivered || project.published || project.accessUsed || project.cancellation) throw new Error('Publicación en curso');
        project.publication = state.publication;
        recordProjectEvent(project, 'Cliente', state.publication.domain ? 'Datos del dominio guardados' : 'Preferencia de enlace provisional guardada');
      });
    } catch {
      publicationSummary.textContent = 'No se pudieron actualizar los datos de publicación.';
      return;
    }
  }
  sessionStorage.setItem(storageKey, JSON.stringify(state));
  renderPublication();
});
publicationForm.elements.otherProvider.addEventListener('input', event => event.target.setCustomValidity(''));

function numberChanges() {
  const count = changes.childElementCount;
  [...changes.children].forEach((change, index) => {
    change.querySelector('legend').textContent = `Ajuste ${index + 1}`;
    change.querySelector('.review-remove').hidden = count === 1;
  });
  addChangeButton.disabled = count >= maxChanges;
  changeCount.textContent = `${count} de ${maxChanges} fichas de ajustes` + (addChangeButton.disabled ? ' · Límite alcanzado' : '');
}

function addChange() {
  const change = changeTemplate.content.firstElementChild.cloneNode(true);
  change.querySelector('.review-remove').addEventListener('click', () => {
    change.remove();
    numberChanges();
    addChangeButton.focus();
  });
  changes.append(change);
  numberChanges();
  return change;
}

addChange();
toggle.addEventListener('click', () => {
  const opening = form.hidden;
  toggle.setAttribute('aria-expanded', String(opening));
  toggle.textContent = opening ? 'Ocultar formulario' : 'Preparar mis ajustes';
  render();
  if (opening) form.querySelector('select').focus();
});
addChangeButton.addEventListener('click', () => {
  if (changes.childElementCount >= maxChanges) return;
  addChange().querySelector('select').focus();
});
form.addEventListener('input', event => event.target.setCustomValidity(''));
form.addEventListener('submit', event => {
  event.preventDefault();
  if (state.stage !== 'initial' && !(state.stage === 'revised' && reviewRoundsUsed(linkedProject) < reviewRoundLimit(linkedProject))) return;
  const feedback = [];
  for (const [index, change] of [...changes.children].entries()) {
    const detail = change.querySelector('[name="detalle"]');
    if (!detail.value.trim()) {
      detail.setCustomValidity('Describe el cambio que quieres solicitar.');
      detail.reportValidity();
      return;
    }
    const section = change.querySelector('[name="seccion"]').value;
    const type = change.querySelector('[name="tipo"]').value;
    feedback.push(`Ajuste ${index + 1} · ${section} · ${type}\n${detail.value.trim()}`);
  }
  const comments = form.elements.comentarios.value.trim();
  if (comments) feedback.push(`Comentarios generales\n${comments}`);
  state.feedback = feedback.join('\n\n');
  advance('pending');
});
revised.addEventListener('click', () => {
  state.revised = true;
  advance('revised');
});
approve.addEventListener('click', () => advance('approved'));
reset.addEventListener('click', () => {
  sessionStorage.removeItem(storageKey);
  location.href = 'correo-propuesta.html';
});
render();
renderPublication();
