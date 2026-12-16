const projectStorageKey = 'tulanding:admin-projects';
const localOrderBackend = Boolean(document.querySelector('meta[name="tulanding-local-backend"]'));
let hostedProjectState = { sequence: 0, projects: [] };
if (localOrderBackend) {
  try { localStorage.removeItem(projectStorageKey); } catch { /* Storage can be unavailable in private contexts. */ }
}
const projectTaxRate = 0.16;
const projectMoney = new Intl.NumberFormat('es-MX', {
  style: 'currency', currency: 'MXN', currencyDisplay: 'narrowSymbol', minimumFractionDigits: 2,
});
function projectPricing(base) {
  const baseCents = Math.round(base * 100);
  const taxCents = Math.round(baseCents * projectTaxRate);
  return { baseCents, taxCents, totalCents: baseCents + taxCents };
}

const demoFolio = new URLSearchParams(location.search).get('folio');
const demoSampleMaterials = [
  { name: 'logo-brujula.svg', label: 'Logo', src: 'logo-demo-brujula.svg' },
  { name: 'proyecto-ceramica.jpg', label: 'Foto de proyecto', src: 'foto-demo-cuenco.jpg' },
  { name: 'coleccion-estudio.jpg', label: 'Foto de proyecto', src: 'foto-demo-taza.jpg' },
];

function readDemoProjects() {
  if (localOrderBackend) return hostedProjectState;
  return JSON.parse(localStorage.getItem(projectStorageKey) || '{"sequence":0,"projects":[]}');
}

function saveDemoProjects(data) {
  if (localOrderBackend) hostedProjectState = data;
  else localStorage.setItem(projectStorageKey, JSON.stringify(data));
}

function hasProjectWorkflow(project) {
  return Boolean(project?.paidDemo || project?.paymentSource === 'external');
}

function projectWorkflowNow(project) {
  return Math.max(Date.now(), Date.parse(project?.deliveryDemoNow) || 0);
}

function projectSupportIsOpen(project) {
  return Boolean(project?.delivered && !project.cancellation && projectWorkflowNow(project) < Date.parse(project.supportMaterials?.until));
}

function privacyActivationPending(project) {
  return project?.plan !== 'Shopify Inicial' && Boolean(project?.quoteDetails?.some(([label, value]) =>
    label === 'Aviso de privacidad' && ['Después', 'No lo compartiré', 'Pendiente para los 7 días hábiles de soporte'].includes(value)));
}

function shopifyInviteExpiresAt(project) {
  return Date.parse(project?.shopifyInviteAt) + 7 * 86400000;
}

function shopifyTransferPaused(project) {
  return project?.plan === 'Shopify Inicial' && project.stage === 'approved' && !project.delivered && !project.shopifyInviteAcceptedAt
    && projectWorkflowNow(project) >= shopifyInviteExpiresAt(project);
}

function shopifyResumeLink(project) {
  return demoProjectLink('revision-demo.html', project.folio) + '#shopify-resume';
}

function projectReviewSchedule(project) {
  if (project?.stage !== 'review' || !project.proposalSentAt || (project.feedback && !project.revisedReady)
    || (project.reviewIssue && !project.reviewIssue.resolved)) return null;
  const start = new Date(Math.max(Date.parse(project.proposalSentAt), Date.parse(project.reviewIssue?.resolvedAt) || 0));
  if (Number.isNaN(start.getTime())) return null;
  return { reminder: addProjectBusinessDays(start, 3), due: addProjectBusinessDays(start, 5) };
}

function projectDeliverySchedule(project) {
  const approval = project?.approvedAt || project?.activity?.find(event => event.label === 'Propuesta aprobada')?.at;
  if (project?.stage !== 'approved' || !approval || project.plan === 'Shopify Inicial') return null;
  const start = new Date(approval);
  if (Number.isNaN(start.getTime())) return null;
  return { reminder: addProjectBusinessDays(start, 5), due: addProjectBusinessDays(start, 7) };
}

function workflowDate(value) {
  return new Intl.DateTimeFormat('es-MX', { timeZone: projectTimeZone, dateStyle: 'long', timeStyle: 'short' }).format(new Date(value));
}

function demoProject() {
  const key = new URLSearchParams(location.search).get('acceso');
  return readDemoProjects().projects.find(project => project.folio === demoFolio && hasProjectWorkflow(project)
    && (key === null || project.customerAccessKey === key));
}

function demoProjectLink(page, folio) {
  return page + '?folio=' + encodeURIComponent(folio);
}

function demoCustomerProjectLink(project) {
  if (/^TL-L\d+$/.test(project.folio)) {
    return projectEntryLink(project.customerAccessKey);
  }
  const link = demoProjectLink('revision-demo.html', project.folio);
  return project.customerAccessKey ? link + '&acceso=' + encodeURIComponent(project.customerAccessKey) : link;
}

function projectEntryLink(access, options = {}) {
  const projectOrigin = document.querySelector('meta[name="tulanding-project-origin"]')?.content || '';
  return projectOrigin + '/proyecto-local#' + new URLSearchParams({ access, ...options });
}

function firstDesignRequest(project) {
  return { folder: 'pedidos-privados/' + project.folio, kind: 'primera-propuesta' };
}

function demoWorkLink(folio) {
  return demoProjectLink('propuesta-horizonte.html', folio) + '&vista=trabajo';
}

function demoMaterialUploadLink(project) {
  return demoProjectLink('subir-material.html', project.folio) + '&solicitud=' + encodeURIComponent(project.materialRequest.id);
}

function hasPendingGeneralMaterials(project) {
  const request = project?.generalMaterials;
  return request?.status === 'pending' && (!project.materialsRegisteredAt || request.supplementary);
}

function demoGeneralMaterialLink(page, project) {
  return demoProjectLink(page, project.folio) + '&carga=' + encodeURIComponent(project.generalMaterials.id);
}

function demoSupportMaterialLink(project) {
  return demoProjectLink('subir-material.html', project.folio) + '&soporte=' + encodeURIComponent(project.supportMaterials.id);
}

function renderProposalMaterial(container, project, showReceived = false) {
  if (!container) return;
  const request = project?.materialRequest;
  const pending = request?.status === 'pending' && !project.delivered;
  const received = showReceived && request?.status === 'received';
  container.hidden = !pending && !received;
  if (container.hidden) return;
  container.querySelector('strong').textContent = pending ? 'Seguimos esperando: ' + request.description : 'Archivo recibido: ' + request.receivedName;
  container.querySelector('[data-pending-reason]').textContent = pending ? request.reason : '';
  container.querySelector('[data-pending-policy]').textContent = pending
    ? 'Puedes revisar la propuesta mientras tanto. Cuando recibamos el archivo, lo incorporaremos donde corresponda como parte del pedido.'
    : 'El archivo queda registrado para incorporarlo donde corresponda como parte del pedido.';
  const link = container.querySelector('a');
  link.hidden = !pending;
  if (pending) link.href = demoMaterialUploadLink(project);
}

function demoMaterialList(project) {
  if (project.materials) return project.materials;
  if (project.adminSample) return demoSampleMaterials;
  return (project.quoteDetails || [])
    .filter(([label, value]) => label.startsWith('Adjuntos · ') && value)
    .flatMap(([label, value]) => value.split(', ').map(name => ({ name, label: label.slice('Adjuntos · '.length) })));
}

function reviewRoundLimit(project) {
  return project?.plan === 'Shopify Inicial' ? 2 : 1;
}

function reviewRoundsUsed(project) {
  return project?.roundsUsed ?? (project?.feedback ? 1 : 0);
}

const firstProposalBusinessDays = {
  Esencial: [4, 5],
  Completa: [6, 7],
  'Shopify Inicial': [7, 14],
};
const projectTimeZone = 'America/Mexico_City';
const projectClock = new Intl.DateTimeFormat('en-CA', {
  timeZone: projectTimeZone, year: 'numeric', month: 'numeric', day: 'numeric',
  hour: 'numeric', minute: 'numeric', second: 'numeric', hourCycle: 'h23',
});

function projectWallClock(date) {
  const parts = Object.fromEntries(projectClock.formatToParts(date).map(({ type, value }) => [type, Number(value)]));
  return Date.UTC(parts.year, parts.month - 1, parts.day, parts.hour, parts.minute, parts.second, date.getUTCMilliseconds());
}

function addProjectBusinessDays(payment, days) {
  const target = new Date(projectWallClock(payment));
  while (days > 0) {
    target.setUTCDate(target.getUTCDate() + 1);
    if (target.getUTCDay() !== 0 && target.getUTCDay() !== 6) days -= 1;
  }
  return projectInstantFromWallTime(target.getTime()).toISOString();
}

function projectInstantFromWallTime(wallTime) {
  let instant = wallTime;
  for (let attempt = 0; attempt < 3; attempt += 1) {
    const difference = wallTime - projectWallClock(new Date(instant));
    if (!difference) break;
    instant += difference;
  }
  return new Date(instant);
}

function firstProposalSchedule(project) {
  const range = firstProposalBusinessDays[project.plan];
  const payment = new Date(project.paidAt || NaN);
  if (!Array.isArray(range) || !Number.isFinite(payment.getTime())) return null;
  let start = payment;
  if (requiresManualMaterials(project)) {
    const registered = new Date(project.materialsRegisteredAt || NaN);
    if (!Number.isFinite(registered.getTime())) return null;
    start = new Date(Math.max(payment.getTime(), registered.getTime()));
  }
  return { expectedFrom: addProjectBusinessDays(start, range[0]), dueAt: addProjectBusinessDays(start, range[1]) };
}

function requiresManualMaterials(project) {
  if (typeof project?.identityProposal === 'boolean') return !project.identityProposal;
  return project?.requiresMaterialReview === true || (project?.plan === 'Esencial' && project.paymentSource === 'external');
}

function voluntaryCancellationRefund(project, receivedAt) {
  const firstSent = project.firstProposalSentAt || (!project.revisedReady && !project.publishedReviewRound ? project.proposalSentAt : null);
  if (!firstSent && (project.revisedReady || project.publishedReviewRound || project.feedback || project.stage === 'approved')) {
    return { percent: null, explanation: 'El pedido no tiene la fecha verificable del primer envío. Revisa el historial antes de decidir.' };
  }
  if (firstSent && Date.parse(receivedAt) >= Date.parse(firstSent)) {
    return { percent: 0, explanation: 'El correo llegó al momento del envío de la primera propuesta o después.' };
  }
  if (requiresManualMaterials(project) && (!project.materialsRegisteredAt || Date.parse(receivedAt) < Date.parse(project.materialsRegisteredAt))) {
    return { percent: 100, explanation: 'Esencial por cotización directa. El correo llegó antes de registrar los materiales completos.' };
  }
  return { percent: 50, explanation: 'El proyecto ya había iniciado y el correo llegó antes del envío de la primera propuesta.' };
}

function recordProjectEvent(project, actor, label) {
  (project.activity ??= project.paidAt && project.paymentSource !== 'external' && actor !== 'Sistema'
    ? [{ at: project.paidAt, actor: 'Sistema', label: 'Pago de prueba confirmado' }] : [])
    .push({ at: new Date().toISOString(), actor, label });
}

async function writeDemoProjects(update) {
  async function save() {
    const data = readDemoProjects();
    const result = await update(data);
    saveDemoProjects(data);
    return result;
  }
  return navigator.locks ? navigator.locks.request(projectStorageKey, save) : save();
}

async function localOrderRequest(path, details) {
  const response = await fetch(path, details ? {
    method: 'POST', referrerPolicy: 'same-origin', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(details),
  } : {});
  const data = await response.json();
  if (!response.ok) throw Object.assign(new Error(data.error), { status: response.status, folio: data.folio });
  return data;
}

async function importLocalOrder(project) {
  return writeDemoProjects(async data => {
    const existing = data.projects.find(item => item.folio === project.folio);
    if (existing) return existing;
    project.firstProposalSchedule = firstProposalSchedule(project);
    project.firstDesignRequest = firstDesignRequest(project);
    project.workLink = demoWorkLink(project.folio);
    recordProjectEvent(project, 'Sistema', project.paymentSource === 'external'
      ? 'Proyecto manual registrado' : 'Pago simulado confirmado y pedido registrado');
    if (project.paidDemo) project.paymentEmail = { recipient: project.email, createdAt: project.paidAt, mode: 'local-demo' };
    data.projects.unshift(project);
    return project;
  });
}

function encodeLocalOrderFile({ file, label }) {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onerror = () => reject(reader.error);
    reader.onload = () => resolve({ name: file.name, type: file.type, label, content: reader.result.split(',')[1] });
    reader.readAsDataURL(file);
  });
}

function demoMaterialFiles(key, files) {
  return new Promise((resolve, reject) => {
    const request = indexedDB.open('tulanding-demo-materials', 1);
    request.onupgradeneeded = () => request.result.createObjectStore('orders');
    request.onerror = () => reject(request.error);
    request.onsuccess = () => {
      const database = request.result;
      const transaction = database.transaction('orders', files ? 'readwrite' : 'readonly');
      const store = transaction.objectStore('orders');
      const operation = files ? store.put(files, key) : store.get(key);
      transaction.oncomplete = () => {
        database.close();
        resolve(operation.result);
      };
      transaction.onabort = () => {
        database.close();
        reject(transaction.error);
      };
    };
  });
}

function stripeTestCheckoutAvailable() {
  return localOrderBackend && Boolean(document.querySelector('meta[name="tulanding-stripe-test"]'));
}

function createDirectStripePayment(actions, order, withoutMail = false) {
  const button = actions.querySelector('button[type="submit"]');
  const status = actions.querySelector('[data-payment-status]');
  let attempt;

  window.addEventListener('pageshow', event => {
    if (!event.persisted) return;
    button.disabled = false;
    status.textContent = '';
  });

  return async () => {
    if (button.disabled) return;
    button.disabled = true;
    status.textContent = 'Abriendo el pago seguro…';
    try {
      const { materialFiles = [], termsAcceptedAt, ...details } = order();
      const files = await Promise.all(materialFiles.map(encodeLocalOrderFile));
      const payload = { ...details, files, ...(withoutMail && { demoWithoutMail: true }) };
      const signature = JSON.stringify(payload);
      if (attempt?.signature !== signature) {
        attempt = { signature, payload: { ...payload, termsAcceptedAt, paymentKey: crypto.randomUUID() } };
      }
      const session = await localOrderRequest('/api/stripe-test/checkout', attempt.payload);
      const url = new URL(session.url, location.origin);
      if (url.origin !== location.origin || url.pathname !== '/pago-stripe.html' || !url.searchParams.has('pedido')) {
        throw new Error('No pudimos abrir la página de pago de Tu Landing.');
      }
      location.assign(url.href);
    } catch (error) {
      status.textContent = error.status ? (error.message || 'No pudimos abrir el pago. Intenta de nuevo.')
        : 'No pudimos abrir el pago. Intenta de nuevo.';
      button.disabled = false;
    }
  };
}

function enableDemoPayment(dialog, order, withoutMail = false) {
  let paidProject;
  let paymentRequest;
  const area = document.createElement('div');
  area.className = 'billing-demo';
  area.innerHTML = '<button type="button">Simular pago confirmado</button><p role="status"></p><p><a hidden>Ver correo en bandeja de prueba ↗</a></p><p><a hidden>Abrir mi proyecto ↗</a></p><p><a hidden>Abrir pedido en administración ↗</a></p>';
  dialog.querySelector('form[method="dialog"]').before(area);
  const button = area.querySelector('button');
  const status = area.querySelector('p');
  const [emailLink, customerLink, link] = area.querySelectorAll('a');
  button.addEventListener('click', async () => {
    button.disabled = true;
    try {
      if (localOrderBackend && !paidProject) {
        if (!paymentRequest) {
          const { materialFiles = [], ...details } = order();
          paymentRequest = { materialFiles, details: { ...details, paymentKey: crypto.randomUUID(),
            ...(withoutMail && { demoWithoutMail: true }),
            files: await Promise.all(materialFiles.map(encodeLocalOrderFile)) } };
        }
        const project = await localOrderRequest('/api/demo/payments', paymentRequest.details);
        paidProject = await importLocalOrder(project);
      }
      paidProject ??= await writeDemoProjects(async data => {
        const { materialFiles = [], ...details } = order();
        const project = { ...details, paidDemo: true, paidAt: new Date().toISOString(), stage: 'new', route: '', url: '' };
        project.firstProposalSchedule = firstProposalSchedule(project);
        if (materialFiles.length) {
          project.materialKey = crypto.randomUUID();
          await demoMaterialFiles(project.materialKey, materialFiles);
          project.materials = materialFiles.map(({ file, label }) => ({ name: file.name, label }));
        }
        data.sequence += 1;
        project.folio = 'TL-' + String(data.sequence).padStart(4, '0');
        project.customerAccessKey = crypto.randomUUID();
        project.firstDesignRequest = firstDesignRequest(project);
        project.workLink = demoWorkLink(project.folio);
        recordProjectEvent(project, 'Sistema', 'Pago de prueba confirmado y pedido creado');
        project.paymentEmail = { recipient: project.email, createdAt: project.paidAt, mode: 'local-demo' };
        recordProjectEvent(project, 'Sistema', 'Correo de pago generado en la bandeja de prueba');
        data.projects.unshift(project);
        return project;
      });
      status.textContent = 'Pago simulado. Pedido ' + paidProject.folio + (withoutMail
        ? ' creado sin enviar correo.' : ' creado y correo generado en la bandeja de prueba.');
      emailLink.href = demoProjectLink('correo-pago.html', paidProject.folio);
      emailLink.hidden = withoutMail;
      link.href = demoProjectLink('admin.html', paidProject.folio);
      link.hidden = false;
      customerLink.href = localOrderBackend ? projectEntryLink(paidProject.customerAccessKey)
        : demoCustomerProjectLink(paidProject);
      customerLink.hidden = false;
    } catch {
      status.textContent = 'No pudimos guardar el pedido de prueba.';
      button.disabled = false;
    }
  });
}

const demoProposalClient = document.querySelector('#demo-proposal-client');
if (demoProposalClient) {
  const project = demoProject();
  if (project && project.stage !== 'new') {
    demoProposalClient.textContent = project.client + ' · ' + project.folio;
    document.querySelector('#demo-proposal-greeting').textContent = project.client;
    document.querySelector('.email-card .preview-action').href = demoProjectLink('propuesta-horizonte.html', project.folio);
  }
}

function setEmailIdentity(card, project) {
  card.querySelectorAll('[data-order-client]').forEach(el => { el.textContent = project.client; });
  const reference = project.folio + ' · ' + project.plan;
  const references = card.querySelectorAll('[data-order-reference]');
  if (references.length) {
    references.forEach(el => { el.textContent = reference; });
  } else {
    const line = document.createElement('p');
    line.className = 'help';
    line.textContent = 'Folio ' + reference;
    card.querySelector('h1').after(line);
  }
}

async function renderServerInvoice() {
  const card = document.querySelector('.email-card');
  const status = document.querySelector('#billing-order-status');
  card.hidden = true;
  try {
    const query = new URLSearchParams({ folio: demoFolio });
    const entry = new URLSearchParams(location.hash.slice(1)).get('access') ||
      new URLSearchParams(location.search).get('acceso');
    if (entry) {
      history.replaceState(null, '', location.pathname + '?' + query);
      await localOrderRequest('/api/project/session', { access: entry });
    }
    const project = await localOrderRequest('/api/project/billing?' + query);
    if (project.folio !== demoFolio) throw new Error('Folio incorrecto.');
    setEmailIdentity(card, project);
    card.querySelector('[data-order-total]').textContent = project.total + ' MXN (IVA incluido)';
    const back = card.querySelector('a[href="correo-pago.html"]');
    back.href = '/proyecto-local?' + query;
    back.textContent = 'Volver a Mi proyecto';
    card.hidden = false;
  } catch {
    status.textContent = 'No encontramos este pedido para facturación. Abre la liga del correo de confirmación.';
  }
}

async function renderServerEmailPreview(type) {
  const card = document.querySelector('.email-card');
  const subject = document.querySelector('.email-subject');
  const status = document.createElement('p');
  status.className = 'help';
  status.setAttribute('role', 'status');
  subject.after(status);
  status.textContent = 'Cargando los datos del pedido…';
  card.hidden = true;
  subject.hidden = true;
  try {
    const query = new URLSearchParams({ folio: demoFolio });
    const deliveryPreview = type === 'entrega' && new URLSearchParams(location.search).get('vistaEntrega') === 'vencimiento';
    if (deliveryPreview) query.set('vistaEntrega', 'vencimiento');
    const project = await localOrderRequest('/api/admin/workflow?' + query);
    if (project.folio !== demoFolio || !project.access) throw new Error('Pedido no disponible.');
    const entryLink = (anchor = '', options = {}) => {
      if (deliveryPreview && anchor === 'descarga-zip') return '/api/admin/workflow/zip?' + query;
      if (deliveryPreview && anchor === 'descarga-guia') return '/api/admin/workflow/guide.pdf?' + query;
      if (deliveryPreview) return '/seguimiento-local?' + query + (anchor ? '#' + anchor : '');
      return projectEntryLink(project.access, { ...(anchor ? { anchor } : {}), ...options });
    };
    const projectUrl = entryLink();
    const action = card.querySelector('.preview-action');
    const review = ['propuesta', 'final', 'correccion', 'recordatorio'].includes(type);
    const set = (selector, text) => card.querySelectorAll(selector).forEach(el => { el.textContent = text; });
    setEmailIdentity(card, project);
    if (type === 'reembolso') {
      const key = new URLSearchParams(location.search).get('aviso');
      const notice = project.testEmails?.find(item => item.template === type && item.key === key);
      const message = notice?.message || notice?.refund?.message;
      if (!message) throw new Error('Aviso de cancelación o reembolso no disponible.');
      subject.querySelector('strong').textContent = notice.subject;
      set('h1', notice.subject);
      set('#refund-email-body', message);
      action.href = projectUrl;
      status.textContent = 'Vista de prueba · ' + project.folio;
      card.hidden = false;
      subject.hidden = false;
      return;
    }
    if (project.projectCode && ['pago', 'propuesta'].includes(type)) {
      const credentials = document.createElement('p');
      credentials.className = 'email-project-access';
      const heading = document.createElement('strong');
      heading.textContent = 'Acceso desde Mi proyecto';
      credentials.append(heading, document.createElement('br'), 'Folio: ' + project.folio,
        document.createElement('br'), 'Clave privada: ' + project.projectCode);
      action.after(credentials);
    }
    status.textContent = 'Vista de prueba · ' + project.folio + ' · ' + project.plan;
    if (review) {
      if (!project.published) {
        status.textContent = 'Este pedido aún no tiene una propuesta disponible para revisión.';
        return;
      }
      if ((type === 'final' && project.published < 2) ||
          (type === 'correccion' && !project.reviewIssue?.resolvedAt) ||
          (type === 'recordatorio' && (project.stage !== 'review' || !project.canApprove))) {
        status.textContent = 'Aún no se ha publicado la versión correspondiente a este aviso.';
        return;
      }
      action.href = entryLink('client-review-actions');
      const shopify = project.plan === 'Shopify Inicial';
      if (type === 'propuesta') {
        const firstEmail = project.testEmails?.find(email => email.template === 'propuesta');
        if (firstEmail) subject.querySelector('strong').textContent = firstEmail.subject;
        if (firstEmail?.proposalComment) {
          const comment = card.querySelector('#proposal-email-comment');
          comment.querySelector('p').textContent = firstEmail.proposalComment;
          comment.hidden = false;
        }
        if (firstEmail?.shopifyScopeNote) {
          const note = card.querySelector('#shopify-email-scope-note');
          note.textContent = 'Alcance de tu tienda · ' + firstEmail.shopifyScopeNote;
          note.hidden = false;
        }
        set('#shopify-intro', shopify
          ? 'La propuesta de tu tienda Shopify ya está disponible. Revísala en Mi proyecto para aprobarla o pedir cambios en una de tus dos rondas incluidas.'
          : 'La propuesta de tu landing ya está disponible. Revísala en Mi proyecto para aprobarla o pedir hasta cinco cambios en tu ronda incluida.');
      }
      if (type === 'final') {
        const moreRounds = shopify && project.reviewRoundsUsed < 2;
        set('#revised-email-next', moreRounds
          ? 'Abre Mi proyecto para aprobar la tienda o usar tu siguiente ronda de ajustes.'
          : 'Abre Mi proyecto para aprobar la propuesta o reportar un error en los cambios acordados.');
        if (moreRounds) {
          card.querySelector('h1').textContent = subject.querySelector('strong').textContent = 'Tu tienda revisada está lista';
          action.textContent = 'Revisar mi tienda ↗';
        }
      }
      const notice = document.createElement('p');
      notice.className = 'help';
      notice.textContent = 'Versión para revisión ' + project.published + (project.reviewDueAt
        ? ' · Fecha límite de revisión: ' + workflowDate(project.reviewDueAt) + '.'
        : project.stage === 'review' ? ' · Tienes 5 días hábiles desde el aviso para revisarla.' : '');
      action.before(notice);
    } else if (['pago', 'pago-directo'].includes(type)) {
      const order = project.payment || (await localOrderRequest('/api/admin/orders')).find(item => item.folio === project.folio);
      if (!order) throw new Error('Pago no disponible.');
      set('[data-order-total]', order.total + (order.paymentSource === 'external' ? ' MXN' : ' MXN (IVA incluido)'));
      set('[data-order-window]', order.proposalWindow);
      if (type === 'pago' && Number.isFinite(Date.parse(order.paidAt))) {
        set('#payment-date dd', workflowDate(order.paidAt));
        card.querySelector('#payment-date').hidden = false;
      }
      if (type === 'pago-directo') {
        if (order.paymentSource !== 'external') {
          status.textContent = 'Esta plantilla corresponde a cotizaciones directas.';
          return;
        }
        set('#direct-payment-scope', project.quoteDetails?.find(([label]) => label === 'Alcance acordado')?.[1] || project.plan);
        set('#direct-payment-intro', 'Estas son las instrucciones para pagar tu cotización.');
      } else if (project.plan === 'Shopify Inicial') {
        set('#shopify-intro', 'Recibimos tu pago y comenzamos a preparar tu tienda Shopify.');
      }
      if (type === 'pago' && action) {
        const paymentNotice = project.testEmails?.find(item => item.key === 'payment');
        const paymentTitle = paymentNotice?.subject || (order.paymentSource === 'external' ? 'Registramos tu pago' : 'Confirmamos tu pago');
        subject.querySelector('strong').textContent = paymentTitle;
        set('h1', paymentTitle);
        if (paymentNotice?.paymentStartNote) set('#shopify-intro', paymentNotice.paymentStartNote);
        action.href = 'facturar-pedido.html?' + new URLSearchParams({ folio: project.folio }) +
          '#' + new URLSearchParams({ access: project.access });
        action.hidden = order.paymentSource === 'external';
        action.previousElementSibling.hidden = action.hidden;
      }
    } else if (type === 'inicio') {
      const notice = project.testEmails?.find(item => item.key === 'project-start');
      if (!notice) {
        status.textContent = 'Este pedido todavía no ha iniciado.';
        return;
      }
      set('#project-start-comment', notice.message);
      if (notice.proposalDueAt) set('#project-start-due', 'Fecha límite de tu primera propuesta: ' + workflowDate(notice.proposalDueAt) + '.');
      if (action) action.href = entryLink('client-start-guide');
    } else if (type === 'ajustes') {
      if (!project.adjustment) {
        status.textContent = 'Este pedido todavía no tiene ajustes recibidos.';
        return;
      }
      action.href = entryLink('client-start-guide');
      action.textContent = 'Consultar mi proyecto ↗';
    } else if (['aprobacion', 'publicacion'].includes(type)) {
      if (!project.approvedAt || (type === 'publicacion' && project.stage !== 'approved')) {
        status.textContent = 'Este pedido aún no tiene una propuesta aprobada.';
        return;
      }
      const shopify = project.plan === 'Shopify Inicial';
      action.href = entryLink(shopify ? 'shopify-handoff' : 'delivery-status');
      if (shopify) {
        set('#shopify-intro', 'Tu tienda Shopify está aprobada. Consulta el estado de la transferencia desde tu pedido.');
        set('#shopify-next', 'La invitación de transferencia se enviará al correo de la cuenta propietaria acordada.');
        action.textContent = 'Ver transferencia y entrega ↗';
      }
      if (project.deliveryDueAt) {
        const notice = document.createElement('p');
        notice.textContent = 'Fecha límite para completar los datos de entrega: ' + workflowDate(project.deliveryDueAt) + '.';
        action.before(notice);
      }
    } else if (['shopify-pausa', 'shopify-invitacion-demo'].includes(type)) {
      if (!project.shopify?.sentAt || (type === 'shopify-pausa' && project.shopify.status !== 'expired')) {
        status.textContent = 'Este pedido no tiene una invitación de Shopify en esa etapa.';
        return;
      }
      set('#shopify-pause-folio', project.folio);
      set('#shopify-invite-deadline', 'Fecha de vencimiento de la invitación: ' + workflowDate(project.shopify.expiresAt) + '.');
      if (type === 'shopify-pausa') action.href = entryLink('shopify-handoff');
    } else if (type === 'acceso-soporte') {
      const index = Number(new URLSearchParams(location.search).get('envio')) - 1;
      const submission = project.supportSubmissions?.[index];
      if (!submission?.accessRequestedAt || submission.closedAt) {
        status.textContent = 'Este envío no tiene una solicitud de acceso pendiente.';
        return;
      }
      set('[data-access-folio]', project.folio);
      set('[data-access-service]', project.plan === 'Shopify Inicial' ? 'Administración de Shopify' : 'Alojamiento de tu landing');
      set('[data-access-permission]', 'Solo el permiso para incorporar el contenido de este envío');
      set('[data-access-collaborator]', 'Pide al equipo que confirme qué correo debes invitar.');
    } else if (type === 'entrega') {
      if (project.stage !== 'delivered') {
        status.textContent = 'Este pedido aún no tiene una entrega confirmada.';
        return;
      }
      const summary = project.route === 'shopify' ? 'Confirmamos la entrega de tu tienda Shopify.'
        : project.publicationUrl ? 'Confirmamos la publicación y entrega de tu landing.'
          : project.deliveryFallbackAt
            ? 'Venció el plazo de entrega. ' + project.deliveryFallbackReason + ' Te entregamos por ZIP la versión aprobada para que la publiques en tu dominio.'
            : 'Te entregamos por ZIP la versión aprobada para que la publiques en tu dominio.';
      set('#delivery-summary', summary);
      card.querySelector('#delivery-publication-details').hidden = project.route !== 'assisted' || !project.publicationUrl;
      card.querySelector('#delivery-privacy-guide').hidden = !project.privacyNoticePending || Boolean(project.deliverySetupNotice);
      const setup = card.querySelector('#delivery-setup-notice');
      setup.textContent = project.deliverySetupNotice || '';
      setup.hidden = !project.deliverySetupNotice;
      if (project.projectAccessUntil) {
        const accessDeadline = card.querySelector('#delivery-project-access');
        accessDeadline.querySelector('strong').textContent = workflowDate(project.projectAccessUntil);
        accessDeadline.hidden = false;
      }
      action.nextElementSibling.hidden = true;
      action.href = project.publicationUrl || projectUrl;
      action.textContent = project.publicationUrl ? 'Ver mi landing publicada ↗' : 'Abrir mi entrega ↗';
      if (project.route === 'self') {
        const archive = card.querySelector('#delivery-download');
        archive.querySelector('a').href = entryLink('descarga-zip');
        archive.hidden = false;
      }
      const guide = card.querySelector('#delivery-guide-download');
      guide.querySelector('a').href = entryLink('descarga-guia');
      guide.hidden = false;
      card.querySelector('#delivery-shopify-guide').hidden = project.route !== 'shopify';
      card.querySelector('#delivery-support-upload').hidden = !project.supportOpen || deliveryPreview;
      if (project.supportOpen) card.querySelector('#delivery-support-upload').href = entryLink('delivery-support');
      if (project.supportUntil) {
        const deadline = card.querySelector('#delivery-support-deadline');
        deadline.hidden = false;
        deadline.textContent = project.supportOpen ? 'Soporte disponible hasta el ' + workflowDate(project.supportUntil) + '.'
          : 'El plazo de nuevas cargas de soporte ya terminó.';
      }
      if (project.route === 'shopify') {
        card.querySelector('h1').textContent = subject.querySelector('strong').textContent = 'Entrega final de tu tienda Shopify';
        card.querySelector('#delivery-provisional-policy').hidden = true;
      }
    } else if (type === 'incorporado') {
      const index = Number(new URLSearchParams(location.search).get('envio')) - 1;
      const submission = project.supportSubmissions?.[index];
      if (!submission?.closedAt) {
        status.textContent = 'La incorporación de este envío aún no está confirmada.';
        return;
      }
      set('#incorporated-summary', 'Ya incorporamos el contenido del envío ' + (index + 1) + ' de tu pedido ' + project.folio + '.');
      const names = new Map(project.files.map(file => [file.index, file.name]));
      const list = card.querySelector('#incorporated-files');
      list.replaceChildren();
      for (const fileIndex of submission.files) {
        const name = names.get(fileIndex);
        if (!name) continue;
        const item = document.createElement('li');
        item.textContent = name;
        list.append(item);
      }
      card.querySelector('#incorporated-access-status').hidden = !submission.accessRemovedAt;
    } else if (type === 'material') {
      const ticket = new URLSearchParams(location.search).get('carga');
      if (!project.uploadOpen || (project.uploadTicket && project.uploadTicket !== ticket)) {
        status.textContent = 'Esta solicitud de materiales ya no está abierta.';
        return;
      }
      set('[data-material-folio]', project.folio);
      set('[data-material-description]', project.uploadRequest?.description || 'Materiales de tu proyecto');
      set('[data-material-reason]', 'Usa esta liga para compartir los archivos solicitados.');
      if (!project.uploadRequest?.description) {
        card.querySelector('h1').textContent = subject.querySelector('strong').textContent = 'Sube tus materiales';
        set('#material-intro', 'Comparte el contenido y los archivos para el pedido ' + project.folio + '.');
        action.textContent = 'Subir mi contenido ↗';
      }
      action.href = entryLink('upload-form', project.uploadTicket ? { carga: project.uploadTicket } : {});
    } else if (action?.tagName === 'A' && type !== 'shopify-pausa') {
      action.href = projectUrl;
    }
    const projectLink = card.querySelector('#payment-customer-project') || document.createElement('a');
    projectLink.href = entryLink(type === 'acceso-soporte' ? 'delivery-support'
      : type === 'shopify-invitacion-demo' ? 'shopify-handoff' : '');
    projectLink.hidden = false;
    if (!projectLink.isConnected && !(type === 'entrega' && project.route === 'self')) {
      projectLink.textContent = 'Abrir Mi proyecto ↗';
      const row = document.createElement('p');
      row.append(projectLink);
      if (action) action.after(row);
      else card.querySelector('.email-signoff').before(row);
    }
    if (deliveryPreview) subject.querySelector('strong').append(' · Vista previa sin envío');
    subject.hidden = false;
    card.hidden = false;
  } catch {
    status.textContent = 'No se pudo cargar el correo de este pedido. Abre la vista de prueba desde el administrador.';
  }
}

function showUnavailableLegacyEmail() {
  document.querySelector('.email-card').hidden = true;
  const status = document.createElement('p');
  status.setAttribute('role', 'status');
  status.textContent = 'No encontramos el folio de esta vista de prueba. Ábrela desde el pedido correspondiente.';
  document.querySelector('.email-preview').append(status);
}

const orderPreviewType = document.body.dataset.orderPreview;
const emailSample = new URLSearchParams(location.search).get('muestra');
const paymentSamples = {
  cotizador: ['TL-L0001', 'Estudio Olivo', 'Confirmamos tu pago',
    'Tu pago está confirmado y ya empezamos a preparar tu primera propuesta. El plazo indicado en tu pedido ya está en curso.',
    '4 a 5 días hábiles desde el pago'],
  manual: ['TL-L0002', 'Estudio Sauzal', 'Registramos tu pago',
    'Registramos tu pago. Empezaremos a preparar tu primera propuesta cuando registremos la recepción de tus materiales completos.',
    '4 a 5 días hábiles desde la confirmación de materiales'],
};
const cancellationSamples = {
  aprobada: ['TL-L0003', 'Estudio Olivo', 'Aprobamos tu cancelación y reembolso',
    'Aprobamos devolver $1,739.42 MXN (50 % del importe pagado) al medio de pago original. Te avisaremos cuando se inicie el trámite.\n\nRecibimos tu solicitud el 7 de diciembre de 2026. El equipo inició el trabajo el 4 de diciembre de 2026.\n\nSegún nuestras políticas de cancelación y reembolsos, corresponde un reembolso del 50 % porque la solicitud llegó después de iniciar el proyecto y antes de enviar la primera propuesta.'],
  rechazada: ['TL-L0004', 'Estudio Sauzal', 'No procede tu solicitud de cancelación',
    'No procede la solicitud de cancelación con reembolso. El importe a devolver es $0.00 MXN (0 %). Tu proyecto sigue disponible en Mi proyecto.\n\nEl equipo inició el trabajo el 30 de noviembre de 2026 y envió la primera propuesta el 4 de diciembre. Recibimos tu solicitud el 7 de diciembre.\n\nSegún nuestras políticas de cancelación y reembolsos, no corresponde un reembolso porque la solicitud llegó al momento de enviar la primera propuesta o después.'],
};
const samples = orderPreviewType === 'pago' ? paymentSamples : orderPreviewType === 'reembolso' ? cancellationSamples : {};
if (Object.hasOwn(samples, emailSample)) {
  const [folio, client, subject, message, window] = samples[emailSample];
  const card = document.querySelector('.email-card');
  const set = (selector, value) => document.querySelectorAll(selector).forEach(el => { el.textContent = value; });
  const notice = document.createElement('p');
  notice.className = 'help';
  notice.textContent = 'Muestra con datos ficticios. El enlace abre el acceso general a Mi proyecto.';
  document.querySelector('main').prepend(notice);
  set('.email-subject strong, .email-card h1', subject);
  set('[data-order-client]', client);
  set('[data-order-reference]', folio + ' · Esencial');
  set('#shopify-intro, #refund-email-body', message);
  const projectLink = card.querySelector('#payment-customer-project') || card.querySelector('.preview-action');
  projectLink.href = 'mi-proyecto.html';
  projectLink.hidden = false;
  if (orderPreviewType === 'pago') {
    set('[data-order-window]', window);
    set('#payment-date dd', '7 de diciembre de 2026');
    card.querySelector('#payment-date').hidden = false;
    const invoice = card.querySelector('.preview-action');
    invoice.removeAttribute('href');
    invoice.hidden = invoice.previousElementSibling.hidden = emailSample === 'manual';
    if (emailSample === 'manual') set('[data-order-total]', '$3,478.84 MXN');
    const login = document.createElement('p');
    login.className = 'email-project-access';
    login.textContent = 'Acceso de ejemplo · Folio: ' + folio + ' · Clave privada: DEMO-1234';
    invoice.after(login);
  }
  document.querySelector('.email-subject').hidden = false;
  card.hidden = false;
} else if (orderPreviewType === 'factura' && /^TL-L\d+$/.test(demoFolio)) {
  renderServerInvoice();
} else if (orderPreviewType && /^TL-L\d+$/.test(demoFolio)) {
  renderServerEmailPreview(orderPreviewType);
} else if (orderPreviewType) {
  const project = demoProject();
  if (project) {
    setEmailIdentity(document.querySelector('.email-card'), project);
    const paymentRecipient = document.querySelector('#payment-email-recipient');
    if (paymentRecipient && project.paymentEmail?.recipient) {
      paymentRecipient.querySelector('span').textContent = project.paymentEmail.recipient;
      paymentRecipient.hidden = false;
    }
    const customerProjectLink = document.querySelector('#payment-customer-project');
    if (customerProjectLink) {
      customerProjectLink.href = demoCustomerProjectLink(project);
      customerProjectLink.hidden = false;
    }
    if (orderPreviewType === 'propuesta' && project.proposalSentAt) {
      const guide = document.createElement('p');
      const link = document.createElement('a');
      const customerUrl = new URL(demoCustomerProjectLink(project), location.href);
      link.href = customerUrl.href + '#client-start-guide';
      link.textContent = 'Consultar la guía de tu proyecto';
      guide.append(link, ' para conocer los pasos de revisión, entrega y soporte.');
      document.querySelector('.email-card .preview-action')?.after(guide);
      const access = document.createElement('p');
      access.className = 'email-project-access';
      const title = document.createElement('strong');
      title.textContent = 'Liga de Mi proyecto · ' + project.folio;
      const url = document.createElement('a');
      url.href = customerUrl.href;
      url.textContent = customerUrl.href;
      access.append(title, url, 'Guarda esta liga o pégala en Mi proyecto desde la página de Tu Landing.');
      guide.after(access);
    }
    if (orderPreviewType === 'shopify-invitacion-demo') {
      const accept = document.querySelector('#accept-shopify-demo');
      const status = document.querySelector('#shopify-demo-status');
      const showState = current => {
        accept.hidden = !current?.paidDemo || current.paymentSource === 'external' || !current.shopifyInviteAt || current.delivered
          || shopifyTransferPaused(current) || Boolean(current.shopifyInviteAcceptedAt);
        status.textContent = current?.shopifyInviteAcceptedAt
          ? 'Invitación aceptada. Tu Landing verificará la transferencia y te avisará cuando confirme la entrega.'
          : shopifyTransferPaused(current) ? 'Esta invitación venció. Solicita otra desde el panel de tu pedido.' : '';
      };
      showState(project);
      accept.addEventListener('click', async () => {
        accept.disabled = true;
        try {
          const current = await writeDemoProjects(data => {
            const order = data.projects.find(item => item.folio === project.folio);
            if (!order?.paidDemo || order.paymentSource === 'external' || order.plan !== 'Shopify Inicial' || order.stage !== 'approved'
              || order.delivered || order.cancellation || !order.shopifyInviteAt || shopifyTransferPaused(order)) {
              throw new Error('Invitación no disponible');
            }
            if (!order.shopifyInviteAcceptedAt) {
              order.shopifyInviteAcceptedAt = new Date().toISOString();
              recordProjectEvent(order, 'Cliente', 'Aceptó la invitación de Shopify (prueba)');
            }
            return order;
          });
          showState(current);
        } catch {
          status.textContent = 'No se pudo registrar la aceptación. Revisa si la invitación sigue vigente.';
        } finally {
          accept.disabled = false;
        }
      });
    }
    if (orderPreviewType === 'shopify-pausa') {
      document.querySelector('#shopify-pause-folio').textContent = project.folio;
      document.querySelector('#shopify-pause-request').href = shopifyResumeLink(project);
    }
    const reviewNotice = ['propuesta', 'final', 'correccion', 'recordatorio'].includes(orderPreviewType);
    const handoffNotice = ['aprobacion', 'publicacion'].includes(orderPreviewType);
    if (reviewNotice || handoffNotice) {
      const schedule = reviewNotice ? projectReviewSchedule(project) : projectDeliverySchedule(project);
      const notice = document.createElement('p');
      notice.className = 'help';
      notice.textContent = reviewNotice
        ? (schedule ? 'Revisa antes del ' + workflowDate(schedule.due) + '. ' : '')
          + 'El plazo es de 5 días hábiles desde el aviso de la versión. Si vence sin respuesta y no hay ajustes pendientes, la propuesta avanza por aprobación por vencimiento.'
        : (project.approvalMethod === 'expired' ? 'Tu propuesta avanzó por vencimiento del plazo de revisión. ' : '')
          + (project.plan === 'Shopify Inicial'
            ? shopifyTransferPaused(project)
              ? 'La transferencia está en pausa porque venció la invitación. Solicita el reenvío con tu folio. El soporte empieza al confirmarse la transferencia.'
              : 'Acepta la invitación de Shopify para completar la entrega. Si vence, la transferencia quedará en pausa hasta que solicites el reenvío.'
            : (schedule ? 'Elige la entrega y completa el dominio antes del ' + workflowDate(schedule.due) + '. ' : '')
              + 'Si pasan 7 días hábiles y falta elegir o configurar el dominio, recibirás el ZIP y la guía cuando estén listos.');
      const action = document.querySelector('.email-card .preview-action');
      action?.before(notice);
      if (handoffNotice && shopifyTransferPaused(project) && action) {
        const resume = document.createElement('a');
        resume.href = shopifyResumeLink(project);
        resume.textContent = 'Solicitar reenvío de la invitación';
        action.after(resume);
      }
    }
    if (orderPreviewType === 'acceso-soporte' && project.supportAccess) {
      const { service, permission, collaborator } = project.supportAccess;
      const details = { folio: project.folio, service, permission, collaborator };
      for (const [key, value] of Object.entries(details)) {
        document.querySelector('[data-access-' + key + ']').textContent = value;
      }
    }
    if (orderPreviewType === 'incorporado') {
      const index = Number(new URLSearchParams(location.search).get('envio')) - 1;
      const submission = project.supportMaterials?.submissions?.[index];
      document.querySelector('#incorporated-access-status').hidden = !submission?.accessRemovedAt;
      const summary = document.querySelector('#incorporated-summary');
      const list = document.querySelector('#incorporated-files');
      list.replaceChildren();
      summary.textContent = submission?.incorporatedAt
        ? 'Ya incorporamos el contenido del envío ' + (index + 1) + ' de tu pedido ' + project.folio + '.'
        : 'La incorporación de este envío aún no está confirmada.';
      list.parentElement.hidden = !submission?.incorporatedAt;
      for (const file of submission?.incorporatedAt ? submission.files : []) {
        const item = document.createElement('li');
        item.textContent = file;
        list.append(item);
      }
    }
    if (['propuesta', 'final'].includes(orderPreviewType)) {
      renderProposalMaterial(document.querySelector('#proposal-material-notice'), project);
    }
    if (orderPreviewType === 'material') {
      const general = project.generalMaterials;
      const generalId = new URLSearchParams(location.search).get('carga');
      if (generalId) {
        const action = document.querySelector('.email-card .preview-action');
        action.hidden = !general || general.id !== generalId;
        if (!action.hidden) {
          document.querySelector('.email-subject strong').textContent = 'Comparte el contenido de tu proyecto';
          document.querySelector('.email-card h1').textContent = 'Sube tus materiales';
          document.querySelector('[data-material-folio]').parentElement.textContent =
            'Comparte tus materiales para el pedido ' + project.folio + '.';
          document.querySelector('.email-options').hidden = true;
          action.textContent = 'Subir mi contenido →';
          action.href = demoGeneralMaterialLink('subir-material.html', project);
        }
      } else {
      const requestId = new URLSearchParams(location.search).get('solicitud');
      const request = project.materialRequest;
      const action = document.querySelector('.email-card .preview-action');
      if (request && request.id === requestId) {
        document.querySelector('[data-material-folio]').textContent = project.folio;
        document.querySelector('[data-material-description]').textContent = request.description;
        document.querySelector('[data-material-reason]').textContent = request.reason;
        action.href = demoMaterialUploadLink(project);
      } else {
        action.hidden = true;
      }
      }
    }
    if (reviewRoundLimit(project) === 2) {
      const copy = {
        pago: ['Recibimos tu pago y comenzamos a preparar tu tienda Shopify. Te avisaremos cuando esté lista para revisión. Tu pedido incluye dos rondas de hasta cinco ajustes cada una.'],
        propuesta: ['Tu tienda Shopify ya está lista para que la revises. Abre la vista previa y usa «Volver a la revisión» para aprobarla o solicitar cambios en una de tus dos rondas incluidas.'],
        aprobacion: ['Tu tienda Shopify ya está aprobada. El siguiente paso es coordinar la transferencia a tu cuenta.', 'En el panel puedes consultar el estado de la entrega. Recibirás la invitación de transferencia de Shopify en el correo acordado.'],
        publicacion: ['Tu tienda ya está aprobada. Abre el panel para consultar el estado de la transferencia y los pasos de entrega.'],
        correccion: ['Revisamos el punto que reportaste sobre tu tienda. Comprueba la corrección desde el mismo enlace y vuelve al panel para aprobar y continuar con la transferencia.'],
      }[orderPreviewType];
      if (copy) {
        document.querySelector('#shopify-intro').textContent = copy[0];
        if (copy[1]) document.querySelector('#shopify-next').textContent = copy[1];
      }
      if (['aprobacion', 'publicacion'].includes(orderPreviewType)) {
        document.querySelector('.email-card .preview-action').textContent = 'Ver transferencia y entrega →';
      }
      if (orderPreviewType === 'final' && reviewRoundsUsed(project) >= 2) {
        document.querySelector('#revised-email-next').textContent = 'Si está lista, aprueba la tienda para continuar con la transferencia. Si falta un ajuste que ya solicitaste, usa «Reportar un ajuste pendiente» desde el panel.';
      }
    }
    if (orderPreviewType === 'final' && reviewRoundLimit(project) === 2 && reviewRoundsUsed(project) === 1) {
      document.querySelector('.email-card h1').textContent = 'Tu tienda revisada está lista';
      document.querySelector('.email-subject strong').textContent = 'Tu tienda revisada está lista';
      document.querySelector('#revised-email-summary').textContent = 'Aplicamos los cambios de la primera ronda. Puedes revisar la tienda desde el mismo enlace.';
      document.querySelector('#revised-email-next').textContent = 'Si está lista, apruébala para continuar con la transferencia. También puedes usar tu segunda ronda de ajustes.';
    }
    const externalPayment = project.paymentSource === 'external';
    const paymentDate = document.querySelector('#payment-date');
    if (paymentDate && Number.isFinite(Date.parse(project.paidAt))) {
      paymentDate.querySelector('dd').textContent = workflowDate(project.paidAt);
      paymentDate.hidden = false;
    }
    const values = {
      client: project.client,
      reference: project.folio + ' · ' + project.plan,
      total: project.total + (externalPayment ? ' MXN' : ' MXN (IVA incluido)'),
      window: project.proposalWindow || (externalPayment && firstProposalBusinessDays[project.plan]
        ? firstProposalBusinessDays[project.plan].join(' a ') + (requiresManualMaterials(project)
          ? ' días hábiles desde que registramos tus materiales completos, con el pago confirmado.'
          : ' días hábiles desde el pago registrado.') : ''),
    };
    for (const [name, value] of Object.entries(values)) {
      if (value) document.querySelectorAll('[data-order-' + name + ']').forEach(element => { element.textContent = value; });
    }
    if (externalPayment && orderPreviewType === 'pago') {
      document.querySelector('.email-card h1').textContent = 'Registramos tu pago';
      document.querySelector('.email-subject strong').textContent = 'Registramos tu pago';
      document.querySelector('#shopify-intro').textContent = 'Registramos tu pago. Te avisaremos cuando tu primera propuesta esté lista.';
      const billingLink = document.querySelector('a[href="facturar-pedido.html"]');
      billingLink.previousElementSibling.hidden = true;
      billingLink.hidden = true;
    }
    for (const page of ['revision-demo.html', 'facturar-pedido.html', 'correo-pago.html', 'propuesta-horizonte.html']) {
      document.querySelectorAll('a[href="' + page + '"]').forEach(link => {
        link.href = page === 'revision-demo.html' ? demoCustomerProjectLink(project)
          : demoProjectLink(page, project.folio) + (project.customerAccessKey ? '&acceso=' + encodeURIComponent(project.customerAccessKey) : '');
      });
    }
    if (['aprobacion', 'publicacion'].includes(orderPreviewType) && project.stage === 'approved') {
      document.querySelector('.email-card .preview-action').hash = 'review-handoff';
    }
    if (orderPreviewType === 'entrega') {
      const shopifyDelivery = project.route === 'shopify';
      document.querySelector('#delivery-shopify-guide').hidden = !shopifyDelivery || !project.delivered;
      document.querySelector('#delivery-general-guide').hidden = shopifyDelivery;
      const supportLink = document.querySelector('#delivery-support-upload');
      const support = project.supportMaterials;
      if (projectSupportIsOpen(project)) {
        supportLink.href = demoSupportMaterialLink(project);
        supportLink.hidden = false;
        const deadline = document.querySelector('#delivery-support-deadline');
        deadline.textContent = 'Liga disponible hasta el ' + new Intl.DateTimeFormat('es-MX', {
          timeZone: projectTimeZone, dateStyle: 'long', timeStyle: 'short'
        }).format(new Date(support.until)) + ' (hora de Ciudad de México).';
        deadline.hidden = false;
      }
      else if (project.delivered && support) {
        const deadline = document.querySelector('#delivery-support-deadline');
        deadline.textContent = 'El periodo de soporte ya terminó. Puedes seguir consultando la descarga y la guía.';
        deadline.hidden = false;
      }
      document.querySelector('#delivery-provisional-policy').hidden = project.route === 'shopify' || project.plan === 'Shopify Inicial';
      document.querySelector('#delivery-privacy-guide').hidden = project.plan === 'Shopify Inicial' ||
        !project.quoteDetails?.some(([label, value]) => ['Aviso de privacidad', 'Política de uso de datos'].includes(label) && value === 'Después');
      const download = document.querySelector('#delivery-download');
      if (project.delivered && project.archiveKey) {
        download.hidden = false;
        const link = download.querySelector('a');
        const status = download.querySelector('span');
        demoMaterialFiles(project.archiveKey).then(async files => {
          if (!files?.[0]?.file) throw new Error('ZIP no disponible');
          const file = files[0].file;
          const guide = buildDeliveryGuide(project.folio, project.publishedReviewRound ? project.publishedReviewRound + 1 : undefined);
          const zip = project.archiveGuideIncluded ? file : await addDeliveryGuideToZip(file, guide);
          const url = URL.createObjectURL(zip);
          link.href = url;
          link.download = file.name;
          const guideRow = document.querySelector('#delivery-guide-download');
          const guideLink = guideRow.querySelector('a');
          guideLink.textContent = 'Descargar guía de publicación (.txt)';
          const guideUrl = URL.createObjectURL(new Blob([guide], { type: 'text/plain;charset=utf-8' }));
          guideLink.href = guideUrl;
          guideLink.download = deliveryGuideFilename;
          guideRow.hidden = false;
          window.addEventListener('unload', () => {
            URL.revokeObjectURL(url);
            URL.revokeObjectURL(guideUrl);
          }, { once: true });
        }).catch(() => {
          link.hidden = true;
          status.textContent = 'No se pudo abrir el ZIP con su guía en este navegador. Revisa el archivo desde el administrador.';
        });
      }
      const deliverySummary = document.querySelector('#delivery-summary');
      const deliveryAction = document.querySelector('.email-card .preview-action');
      const deliveryHelp = deliveryAction.nextElementSibling;
      const title = project.route === 'shopify' ? 'Entrega final de tu tienda Shopify' : 'Entrega final de tu landing';
      document.querySelector('.email-card h1').textContent = title;
      document.querySelector('.email-subject strong').textContent = title;
      deliverySummary.textContent = project.deliveryFallbackAt
        ? 'La publicación en tu dominio quedó pendiente al vencer el plazo. Tu landing se entregó con el ZIP y la guía de publicación.'
        : project.delivered
        ? 'Confirmamos la entrega del pedido ' + project.folio + '.'
        : 'Así se verá el mensaje de entrega del pedido ' + project.folio + ' cuando completes las verificaciones.';
      if (project.route === 'assisted' && project.delivered && project.url) {
        deliveryAction.href = project.url;
        deliveryHelp.hidden = true;
      } else {
        deliveryAction.hidden = true;
        deliveryHelp.hidden = true;
      }
      if (project.route !== 'assisted') {
        document.querySelector('.email-card > ul').replaceChildren();
        const details = document.createElement('li');
        details.textContent = project.route === 'shopify'
          ? 'Recibes la tienda configurada y la guía para ampliar tu catálogo. Los siete días hábiles de soporte comienzan al aceptar la transferencia. El plan de Shopify, el dominio y los servicios de terceros se pagan por separado.'
          : 'Recibes el ZIP de la versión aprobada y la guía para publicar los archivos en tu alojamiento.';
        document.querySelector('.email-card > ul').append(details);
      }
      const control = [...document.querySelectorAll('.email-card > h2')].find(heading => heading.textContent === 'Control de tu página');
      control.nextElementSibling.textContent = project.accessUsed
        ? project.accessRemoved ? 'Se verificó el retiro de todos los permisos temporales registrados.' : 'El retiro de permisos temporales está pendiente de verificación.'
        : 'El pedido no registra permisos temporales de Tu Landing.';
    }
  } else if (demoFolio) showUnavailableLegacyEmail();
}
