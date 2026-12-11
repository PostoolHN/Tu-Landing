const steps = ['Objetivo', 'Alcance', 'Contacto', 'Tu negocio', 'Resumen'];
const sectionTextLimit = 500;
const sectionItemLimit = 5;
const presentationGoal = 'Presentación visual de tu negocio';
const quotationGoal = 'Recibir solicitudes de cotización';
const appointmentGoal = 'Agendar citas';
const contactPageTypes = { [quotationGoal]: 'Página para solicitar cotizaciones', [appointmentGoal]: 'Página de solicitud de cita' };
const goals = [
  ['', 'Solo presentar mi negocio', 'presentation'],
  ['Recibir contactos directos', 'Recibir contactos directos', 'contact'],
  [quotationGoal, quotationGoal, 'request'],
  [appointmentGoal, 'Recibir solicitudes de cita', 'calendar'],
];
const sections = ['Servicios', 'Presentación', 'Beneficios', 'Proyectos', 'Testimonios', 'Preguntas frecuentes', 'Equipo', 'Clientes', 'Galería', 'Cómo trabajamos / Cómo funciona', 'Productos destacados', 'Precios o paquetes', 'Ubicación y horarios'];
const channels = ['WhatsApp', 'Teléfono', 'Enlace al correo', 'Formulario con envío por correo'];
const channelFields = [
  ['whatsapp', 'Número de WhatsApp con lada', 'tel'],
  ['phone', 'Teléfono que quieres publicar', 'tel'],
  ['publicEmail', 'Correo que quieres publicar', 'email'],
  ['formEmail', 'Correo privado donde recibirás los mensajes del formulario', 'email'],
];
const styles = ['Minimalista', 'Elegante o de lujo', 'Corporativo', 'Cálido', 'Moderno', 'Llamativo', 'Quiero una sugerencia'];
const state = { goal: null, count: 0, selected: [], extraSectionPages: [], sectionContent: new Map(), sectionImages: new Map(),
  channels: [], extraContactPage: false, details: {}, files: {} };
const form = document.querySelector('#wizard');
const question = document.querySelector('#question');
const error = document.querySelector('#error');
const next = document.querySelector('#next');
const back = document.querySelector('#back');
const checkoutActions = document.querySelector('#checkout-actions');
const checkout = document.querySelector('#checkout-preview');
let step = 0;
const quoteParams = new URLSearchParams(location.search);
const demoParam = quoteParams.get('demo');
const landingPaymentDemo = localOrderBackend && demoParam === 'sin-cobro-ni-correo';
const previewSummary = demoParam === 'resumen' || (landingPaymentDemo && quoteParams.get('vista') === 'resumen');
const previewMode = demoParam === '1' || previewSummary;
if (previewMode) {
  Object.assign(state, {
    goal: appointmentGoal,
    count: 3,
    selected: ['Servicios', 'Beneficios'],
    channels: ['WhatsApp'],
    extraContactPage: true,
    details: {
      whatsapp: '4770000000',
      privacyNotice: 'Después',
      dataPolicy: 'Mismo aviso',
      privacyUsage: 'Nombre y correo para confirmar una cita.',
      business: 'Consultoría Horizonte',
      sector: 'Consultoría',
      audience: 'Pequeñas empresas',
      email: landingPaymentDemo ? 'firma-qa@example.test' : 'horizonte@example.com',
      style: 'Corporativo',
      dominio: 'No',
      logo: 'No',
      paleta: 'No',
      materials: 'Presentar los servicios de consultoría, explicar cómo ayudamos a pequeñas empresas y facilitar que los visitantes agenden una primera cita.',
    },
    sectionContent: new Map([
      ['Portada', 'Mejora los procesos de tu negocio con Consultoría Horizonte. Presentamos un servicio de diagnóstico y seguimiento para pequeñas empresas.'],
      ['Servicios', 'Ofrecemos diagnóstico, asesoría y acompañamiento. Revisamos los procesos actuales y preparamos un plan de trabajo con el equipo.'],
      ['Beneficios', 'Identifica prioridades, organiza las tareas y mide tus avances con indicadores sencillos para el equipo.'],
    ]),
  });
  form.noValidate = true;
  document.querySelector('#quote-demo-note').hidden = false;
  if (previewSummary) step = steps.length - 1;
}

const landingPlans = {
  esencial: { name: 'Esencial', amount: 2999, maxSections: 5, delivery: 'De 4 a 5 días hábiles' },
  completa: { name: 'Completa', amount: 3999, maxSections: 8, delivery: 'De 6 a 7 días hábiles' },
};
const entryPlan = new URLSearchParams(location.search).get('paquete');
if (entryPlan === 'esencial' || entryPlan === 'completa') {
  const entryNote = document.querySelector('#quote-entry-note');
  entryNote.textContent = `Llegaste desde ${landingPlans[entryPlan].name}. Te confirmaremos el paquete y el total según tus respuestas.`;
  entryNote.hidden = false;
}
const quotePanel = document.querySelector('#quote');

function proposalWindowText(plan, delivery) {
  return delivery + (plan === 'Esencial' ? ' desde la confirmación de materiales o el vencimiento de su plazo' : ' desde la confirmación del pago');
}

function quote() {
  if (!state.count) return null;
  const reasons = [];
  if (state.count > landingPlans.esencial.maxSections) reasons.push('De 6 a 8 secciones');
  if (state.extraSectionPages.length) reasons.push('Páginas propias para secciones');
  if (missingBrandItems().length) reasons.push('Propuestas para los materiales que te faltan');

  const hasAllMaterials = brandQuestions.every(([key]) => state.details[key] === 'Sí');
  const plan = reasons.length ? landingPlans.completa : hasAllMaterials ? landingPlans.esencial : null;
  if (!plan) return null;

  const pricing = projectPricing(plan.amount);
  return { ...plan, reasons, pricing, price: projectMoney.format(pricing.totalCents / 100) };
}

function updateQuote() {
  const estimate = quote();
  const scopeQuote = question.querySelector('#scope-quote');
  if (scopeQuote) {
    scopeQuote.textContent = estimate
      ? `${estimate.name} · ${projectMoney.format(estimate.amount)} MXN antes de IVA`
      : 'Selecciona cuántas secciones quieres y qué propuestas necesitas.';
  }
  if (!estimate) {
    quotePanel.innerHTML = `
      <p class="quote-status">Paquete por definir</p>
      <p>El precio depende del número de secciones y de si necesitas ideas de dominio, concepto de logo o paleta.</p>
      <p><small>Subtotales antes de IVA</small></p>
      <dl class="quote-rates">
        <div><dt>Esencial</dt><dd>${landingPlans.esencial.amount.toLocaleString('es-MX', {useGrouping: 'always'})} MXN</dd></div>
        <div><dt>Completa</dt><dd>${landingPlans.completa.amount.toLocaleString('es-MX', {useGrouping: 'always'})} MXN</dd></div>
      </dl>`;
    return;
  }

  const { name, price, delivery, reasons, amount } = estimate;
  const showTotal = step === 4;
  quotePanel.innerHTML = `
    <p class="quote-status">${name}</p>
    <p class="price">${showTotal ? price : '$' + amount.toLocaleString('es-MX', {useGrouping: 'always'})} <small>MXN</small></p>
    <p>${showTotal ? 'Total a pagar · IVA incluido' : '<small>Subtotal antes de IVA</small>'}</p>
    ${reasons.length ? `<p>${reasons.join(' · ')}</p>` : ''}
    <p><strong>Primera propuesta</strong> · ${proposalWindowText(name, delivery)}.</p>`;
}

function choice(name, value, checked = false, type = 'checkbox', symbol = '') {
  const icon = symbol ? `<span class="goal-symbol goal-symbol--${symbol}" aria-hidden="true"></span>` : '';
  return `<label class="choice${symbol ? ' choice-with-symbol' : ''}"><input type="${type}" name="${name}" value="${value}" ${checked ? 'checked' : ''}>${icon}<span>${value}</span></label>`;
}

function heading(title, help) {
  return `<h2 tabindex="-1">${title}</h2><p class="help">${help}</p>`;
}

function field(label, name, required = true) {
  return `<label class="field">${label}<input name="${name}" maxlength="160" ${required ? 'required' : ''}></label>`;
}

function sectionCopyFields() {
  return ['Portada', ...state.selected];
}

function sectionLabel(name, index) {
  return 'Sección ' + (index + 1) + ' (' + name + ')';
}

function sectionImageGroups() {
  return sectionCopyFields().flatMap((name, index) => {
    const files = state.sectionImages.get(name);
    return files?.length ? [[sectionLabel(name, index), files]] : [];
  });
}

function materialGroups() {
  const labels = { 'logo-detalle': 'Logo', archivos: 'Material adicional', contenido: 'Documentos generales',
    imagenesGenerales: 'Imágenes generales', privacyNotice: 'Aviso de privacidad', dataPolicy: 'Política de uso de datos' };
  return [...Object.entries(state.files).filter(([, files]) => files.length).map(([key, files]) => [labels[key] || key, files]),
    ...sectionImageGroups()];
}

function sectionCopy() {
  return sectionCopyFields().map((name, index) => [
    sectionLabel(name, index), state.sectionContent.get(name),
  ]).filter(([, value]) => value?.trim());
}

function sectionStructure() {
  return sectionCopyFields().join(' · ');
}

const privacyDocuments = [
  { key: 'privacyNotice', label: 'Aviso de privacidad', question: '¿Nos compartirás el aviso de privacidad?' },
  { key: 'dataPolicy', label: 'Política de uso de datos', question: '¿Nos compartirás la política de uso de datos?' },
];

function needsPrivacyMaterials() {
  return state.goal === appointmentGoal || state.goal === quotationGoal ||
    state.channels.includes('Formulario con envío por correo');
}

function renderPrivacyFields() {
  const privacy = question.querySelector('#privacy-materials');
  privacy.hidden = !needsPrivacyMaterials();
  privacy.disabled = privacy.hidden;

  for (const { key } of privacyDocuments) {
    const attachments = privacy.querySelector('[data-privacy-file="' + key + '"]');
    const input = attachments.querySelector('input');
    attachments.hidden = state.details[key] !== 'Ahora';
    input.disabled = privacy.hidden || attachments.hidden;
    if (attachments.hidden) {
      input.value = '';
      delete state.files[key];
    }
  }
}

function contactFieldEnabled(key, index) {
  return state.channels.includes(channels[index]) ||
    ([appointmentGoal, quotationGoal].includes(state.goal) && key === 'formEmail');
}

function actionLocation() {
  return state.extraContactPage ? (contactPageTypes[state.goal] || 'Página de contacto') : 'En la misma landing';
}

function updateGoalGuidance() {
  question.querySelector('#appointment-page-note').hidden = state.goal !== appointmentGoal;
  question.querySelector('#quotation-form-note').hidden = state.goal !== quotationGoal;
}

function renderContactFields() {
  channelFields.forEach(([key], index) => {
    const label = question.querySelector(`[data-contact="${key}"]`);
    const input = label.querySelector('input');
    label.hidden = !contactFieldEnabled(key, index);
    const defer = key === 'formEmail' && question.querySelector('[name=deferFormEmail]').checked;
    input.disabled = label.hidden || defer;
    input.required = !input.disabled;
  });
  const map = question.querySelector('[data-contact-map]');
  map.hidden = state.details.includeMap !== 'Sí';
  for (const input of map.querySelectorAll('input')) input.disabled = map.hidden;
  map.querySelector('[name=mapAddress]').required = !map.hidden;
}

function contactFieldValue(key) {
  return key === 'formEmail' && state.details.deferFormEmail ? '' : state.details[key];
}

function contactMapDetails() {
  if (state.details.includeMap !== 'Sí') return [];
  return [
    ['Dirección para el mapa', state.details.mapAddress],
    ...(state.details.mapLink ? [['Enlace de ubicación', state.details.mapLink]] : []),
  ];
}

function socialLinks(value = state.details.socialLinks) {
  return (value || '').split('\n').map(line => line.trim()).filter(Boolean);
}

function validateSocialLinks(input) {
  const invalid = socialLinks(input.value).some(url => !/^https?:\/\//i.test(url) || !URL.canParse(url));
  input.setCustomValidity(invalid ? 'Escribe un enlace completo que empiece con https:// o http:// en cada línea.' : '');
}

function validateBusinessInput(input) {
  const { name, value } = input;
  const isSection = name.startsWith('section-');
  const tooLong = isSection && value.length > sectionTextLimit;
  input.setCustomValidity(tooLong ? 'Usa hasta ' + sectionTextLimit + ' caracteres en esta sección.'
    : input.required && !value.trim() && input.type !== 'file' ? 'Completa este campo.' : '');
}

function showQuoteError(message, input) {
  error.textContent = message;
  error.hidden = false;
  input.setAttribute('aria-describedby', error.id);
  input.focus();
}

function summary() {
  const { name, price, delivery } = quote();
  question.innerHTML = heading('Resumen del pedido', 'Revisa los textos, archivos y datos de contacto antes de continuar al pago.');
  const reviewNote = document.createElement('p');
  reviewNote.className = 'form-guidance';
  reviewNote.textContent = 'Los ajustes incluidos se solicitan al revisar tu propuesta. Corregir un error de lo acordado no consume tu ronda.';
  question.append(reviewNote);
  summaryCards(question, [
    ['Cotización', [['Paquete', name], ['Total a pagar (IVA incluido)', `${price} MXN`], ['Secciones', String(state.count)], ['Páginas adicionales', extraPagesLabel()], ['Primera propuesta', proposalWindowText(name, delivery)]]],
  ]);
  summaryCards(question, [
    ['Negocio', [['Nombre y giro', `${state.details.business} · ${state.details.sector}`], ['Correo privado del pedido', state.details.email], ['Público', state.details.audience]]],
    ['Diseño y materiales', [['Estilo', state.details.style], ['Tipografía preferida', state.details.typography], ...brandQuestions.map(([key, title]) =>
      [title, state.details[key] !== 'Sí' ? 'No' : {
        dominio: () => state.details['dominio-detalle'],
        logo: () => attachmentPreviews(state.files['logo-detalle']),
        paleta: () => palettePreview(state.details['paleta-detalle'], state.details['paleta-secundario'], state.details['paleta-otros']),
      }[key]()]),
      ['Imágenes generales', attachmentPreviews(state.files.imagenesGenerales)],
      ['Documentos generales', attachmentPreviews(state.files.contenido)],
      ...(state.details.driveFolder ? [['Carpeta de Google Drive', state.details.driveFolder]] : []),
      ['Propuestas adicionales', missingBrandItems().map(([, text]) => text).join(' · ') || 'Dominio, logo y paleta listos']]],
    ['Objetivo y contacto', [['Objetivo', [presentationGoal, goals.find(([value]) => value && value === state.goal)?.[1]].filter(Boolean).join(' · ')], ['Contacto incluido', 'Datos y enlaces al final de la landing'], ['Ubicación de la acción', actionLocation()],
      ...([appointmentGoal, quotationGoal].includes(state.goal) ? [['Cómo se recibe', 'Formulario con envío por correo. Tu negocio responde directamente.']] : []),
      ['Medios', state.channels.join(', ')],
      ...channelFields.flatMap(([key, label], index) => contactFieldEnabled(key, index) ? [[label, contactFieldValue(key) || 'Lo indicaré después']] : []),
      ...contactMapDetails(),
      ...socialLinks().map((url, index) => ['Red social ' + (index + 1), url]),
      ...(state.details.publicDetails ? [['Otros datos públicos', state.details.publicDetails]] : [])]],
    ...(needsPrivacyMaterials() ? [['Privacidad y uso de datos', [
      ...privacyDocuments.map(({key, label}) => [label, state.details[key] === 'Ahora' ? fileNames(state.files[key]) : ({
        'Mismo aviso': 'Incluida en el aviso de privacidad',
        'Después': 'Pendiente para los 7 días hábiles de soporte',
        'No lo compartiré': 'No lo compartiré',
      })[state.details[key]] || 'Sin indicar']),
      ...(state.details.privacyUsage ? [['Datos y finalidades', state.details.privacyUsage]] : []),
      ...(['Después', 'No lo compartiré'].includes(state.details.privacyNotice)
        ? [['Aviso pendiente en la entrega', 'Las funciones de contacto acordadas se entregan habilitadas. Publica tu aviso antes de usarlas para recopilar datos. La guía explica cómo enlazarlo.']] : []),
    ]]] : []),
    ['Contenido de las secciones', [['Secciones elegidas', sectionStructure()], ['Idea general', state.details.materials],
      ...(state.details.referencia ? [['Página de referencia', state.details.referencia]] : []),
      ...sectionCopy(),
      ...sectionImageGroups().map(([label, files]) => ['Imágenes · ' + label, attachmentPreviews(files)])]],
  ], true);
  const commitments = document.createElement('div');
  commitments.className = 'quote-commitments';
  commitments.append(document.querySelector('#quote-promise-template').content.cloneNode(true));
  appendConfidentiality(commitments, true);
  question.append(commitments);
}

function extraPagesLabel() {
  return [...(state.extraContactPage ? [actionLocation()] : []), ...state.extraSectionPages].join(' · ') || 'Ninguna';
}

function renderSectionPages() {
  const fieldset = question.querySelector('#section-pages');
  state.extraSectionPages = state.extraSectionPages.filter(section => state.selected.includes(section));
  fieldset.hidden = !state.selected.length;
  fieldset.disabled = fieldset.hidden;
  fieldset.querySelector('p').textContent = state.extraContactPage
    ? 'Ya elegiste una página para la acción principal.' : 'Tu acción principal está en la landing.';
  const choices = fieldset.querySelector('.choices');
  choices.replaceChildren(...state.selected.map(section => {
    const label = document.createElement('label');
    label.className = 'choice';
    const input = document.createElement('input');
    input.type = 'checkbox';
    input.name = 'sectionPage';
    input.value = section;
    input.checked = state.extraSectionPages.includes(section);
    input.disabled = !input.checked && state.extraSectionPages.length >= 5;
    label.append(input, ' ' + section);
    return label;
  }));
}

function renderSectionChoices() {
  renderSectionPages();
  const scopeQuestions = question.querySelector('#scope-questions');
  scopeQuestions.hidden = !state.count;
  scopeQuestions.querySelectorAll('[name="scopeProposal"]').forEach(input => {
    input.disabled = scopeQuestions.hidden;
    input.checked = input.value === 'ready' ? brandQuestions.every(([key]) => state.details[key] === 'Sí')
      : state.details[input.value] === 'No';
  });
  const group = question.querySelector('#section-options');
  group.hidden = state.count < 2;
  group.disabled = group.hidden;
  group.querySelectorAll('[name=section]').forEach(input => { input.checked = state.selected.includes(input.value); });
  group.querySelector('#section-selected-count').textContent = state.selected.length + ' de ' + Math.max(0, state.count - 1) + ' secciones adicionales elegidas.';
  const custom = group.querySelector('#custom-section-list');
  custom.replaceChildren();
  for (const name of state.selected.filter(section => !sections.includes(section))) {
    const item = document.createElement('li');
    const label = document.createElement('span');
    label.textContent = name;
    const button = document.createElement('button');
    button.type = 'button';
    button.className = 'secondary';
    button.textContent = 'Quitar';
    button.setAttribute('aria-label', 'Quitar sección ' + name);
    button.addEventListener('click', () => {
      state.selected = state.selected.filter(section => section !== name);
      error.hidden = true;
      renderSectionChoices();
      updateQuote();
      group.querySelector('[name=customSection]').focus();
    });
    item.append(label, ' ', button);
    custom.append(item);
  }
  custom.hidden = !custom.children.length;
  question.querySelector('#section-upgrade-tip').hidden = !canAddSectionsWithProposals();
}

function addCustomSection() {
  const input = question.querySelector('[name=customSection]');
  const name = input.value.trim().replace(/\s+/g, ' ');
  if (!name) return showQuoteError('Escribe el nombre de la sección que quieres agregar.', input);
  if (name.length > 80) return showQuoteError('Usa hasta 80 caracteres para el nombre de la sección.', input);
  if (state.selected.length >= state.count - 1) {
    return showQuoteError('Alcanzaste el número de secciones que elegiste, incluida la portada.', input);
  }
  const normalize = value => value.normalize('NFD').replace(/\p{M}/gu, '').toLowerCase();
  if (['Portada', ...sections, ...state.selected].some(section => normalize(section) === normalize(name))) {
    return showQuoteError('Usa un nombre distinto o selecciona esa sección de la lista.', input);
  }
  const nextSlot = state.selected.length + 2;
  state.selected.push(name);
  input.value = '';
  error.hidden = true;
  input.removeAttribute('aria-describedby');
  renderSectionChoices();
  const progress = question.querySelector('#section-selected-count');
  progress.textContent = 'Sección ' + nextSlot + ' agregada. ' + progress.textContent;
  input.focus();
}

function missingBrandItems() {
  return [
    ['dominio', 'Ideas de nombres para tu dominio'],
    ['logo', 'Un concepto visual para tu logo'],
    ['paleta', 'Una propuesta de colores para tu marca'],
  ].filter(([name]) => state.details[name] === 'No');
}

function canAddSectionsWithProposals() {
  return state.count > 0 && state.count < landingPlans.completa.maxSections
    && missingBrandItems().length > 0;
}

const sectionUpgradeTip = `Tu solicitud de propuestas ya se cotiza como <strong>Tu Landing Completa</strong>. Puedes aprovechar el mismo precio y elegir hasta ${landingPlans.completa.maxSections} secciones, incluida la portada.`;

function render() {
  document.querySelector('#steps').innerHTML = steps.map((label, i) => {
    const marker = `<span class="quote-step-mark" aria-hidden="true">${i < step ? '✓' : i + 1}</span><span>${label}</span>`;
    return `<li ${i === step ? 'aria-current="step"' : i < step ? 'class="done"' : ''}>${
      previewMode ? `<button type="button" class="quote-step-jump" data-step="${i}">${marker}</button>` : marker
    }</li>`;
  }).join('');
  back.hidden = step === 0;
  next.hidden = step === 4;
  checkoutActions.hidden = step !== 4;
  form.elements.acceptTerms.disabled = checkoutActions.hidden;
  document.querySelector('#checkout-start-note').textContent = step !== 4 ? '' : quote().name === 'Esencial'
    ? 'Si falta material, tendrás siete días hábiles desde nuestro aviso. El plazo de la propuesta empieza al confirmar el material o al vencer ese periodo.'
    : 'El plazo empieza al confirmarse el pago. Si falta material de identidad, avanzaremos con lo recibido.';
  document.querySelector('#checkout-privacy-notice').hidden = !needsPrivacyMaterials() ||
    !['Después', 'No lo compartiré'].includes(state.details.privacyNotice);
  if (checkoutActions.hidden) form.elements.acceptTerms.checked = false;
  next.textContent = step === 3 ? 'Ver resumen' : 'Continuar';
  error.hidden = true;
  if (step === 0) {
    question.innerHTML = heading('¿Qué quieres que hagan tus visitantes?', 'Tu landing incluye una presentación y un bloque de contacto.') +
      `<fieldset>
        <legend class="sr-only">Acción principal</legend>
        <div class="goal-options">
          ${goals.map(([value, label, symbol]) => `
            <label class="goal-card">
              <span class="goal-symbol goal-symbol--${symbol}" aria-hidden="true"></span>
              <strong>${label}</strong>
              <input type="radio" name="goal" value="${value}" ${state.goal === value ? 'checked' : ''}>
            </label>`).join('')}
        </div>
      </fieldset>
      <p id="appointment-page-note" class="form-guidance" hidden>Recibe solicitudes de cita por correo y confirma el horario directamente.</p>
      <p id="quotation-form-note" class="form-guidance" hidden>Recibe solicitudes por correo y prepara la cotización por tu cuenta.</p>
      <fieldset class="action-placement">
        <legend>¿Dónde quieres que esté esta acción?</legend>
        <div class="placement-options">
          <label class="placement-card">
            <input type="radio" name="actionPlacement" value="landing" ${state.extraContactPage ? '' : 'checked'}>
            <span class="placement-preview" aria-hidden="true"><span class="placement-window"><span></span></span></span>
            <span class="placement-copy"><strong>En la misma landing</strong><small>La acción queda junto al contenido de tu página.</small></span>
          </label>
          <label class="placement-card">
            <input type="radio" name="actionPlacement" value="extra" ${state.extraContactPage ? 'checked' : ''}>
            <span class="placement-preview" aria-hidden="true"><span class="placement-window placement-window-extra"><span></span></span></span>
            <span class="placement-copy"><strong>En una página adicional</strong><small>Un botón de tu landing abre una página dedicada.</small></span>
          </label>
        </div>
        <p class="help">Si eliges «Solo presentar mi negocio», esta selección aplica al contacto.</p>
      </fieldset>`;
    updateGoalGuidance();
  }
  if (step === 1) {
    question.innerHTML = heading('Define el alcance de tu landing', 'Elige tus secciones y páginas. Aquí verás qué paquete corresponde.') +
      `<label class="field section-count-field"><span class="quote-field-label"><span class="goal-symbol goal-symbol--presentation" aria-hidden="true"></span> ¿Cuántas secciones necesitas? (Incluyendo la portada)</span><select name="count" required><option value="" disabled ${state.count ? '' : 'selected'}>Elige una cantidad</option>${Array.from({ length: landingPlans.completa.maxSections }, (_, i) => i + 1).map(count => `<option value="${count}" ${count === state.count ? 'selected' : ''}>${count}</option>`).join('')}</select></label>
      <p id="section-upgrade-tip" class="form-guidance" hidden>${sectionUpgradeTip}</p>
      <div id="scope-questions" hidden>
        <fieldset><legend>¿Necesitas alguna propuesta adicional?</legend><div class="choices">
          ${[['dominio', 'Ideas para mi dominio'], ['logo', 'Un concepto para mi logo'], ['paleta', 'Una paleta de colores'], ['ready', 'Ya tengo dominio, logo y paleta']].map(([value, label]) =>
            `<label class="choice"><input type="checkbox" name="scopeProposal" value="${value}"> ${label}</label>`).join('')}
        </div></fieldset>
        <p class="help">Completa incluye las propuestas que marques. Consulta el <a href="legal.html#exclusiones" target="_blank" rel="noopener">alcance</a>.</p>
        <fieldset id="section-options"><legend>¿Qué secciones quieres incluir?</legend><p class="help">La portada ya está incluida. Elige las demás secciones o agrega las tuyas en «Otra sección».</p>
        <p id="section-selected-count" class="help" role="status"></p>
        <p class="help">Hasta <strong>${sectionItemLimit} elementos por lista</strong>.</p>
        <div class="choices section-options-grid">${sections.map(section => choice('section', section)).join('')}</div>
        <label class="field">Otra sección<input name="customSection" maxlength="80" placeholder="Por ejemplo, Certificaciones"></label>
        <button type="button" id="add-custom-section" class="secondary">Agregar otra sección</button>
        <ul id="custom-section-list" hidden></ul></fieldset>
      </div>
      <fieldset id="section-pages" hidden><legend>¿Necesitas una página propia para alguna sección?</legend><p class="help"></p><div class="choices"></div><small>Hasta cinco páginas de contenido. Elegir alguna cambia el paquete a Completa.</small></fieldset>
      <p class="help">¿Necesitas más páginas o funciones especiales? <a href="mailto:cotizacion@tulanding.mx?subject=Cotizaci%C3%B3n%20de%20landing%20personalizada">Cotiza tu landing personalizada</a> antes de pagar.</p>
      <p id="scope-quote" class="form-guidance" role="status"></p>`;
    const sectionOptions = question.querySelector('#section-options');
    question.querySelector('#scope-questions').prepend(sectionOptions, question.querySelector('#section-pages'));
    renderSectionChoices();
    question.querySelector('#add-custom-section').addEventListener('click', addCustomSection);
    question.querySelector('[name=customSection]').addEventListener('keydown', event => {
      if (event.key === 'Enter' && !event.isComposing) {
        event.preventDefault();
        addCustomSection();
      }
    });
  }
  if (step === 2) {
    question.innerHTML = heading('¿Cómo quieres que te contacten?', state.goal === appointmentGoal
      ? 'Indica el correo donde recibirás las solicitudes de cita. Puedes añadir otros medios de contacto.'
      : state.goal === quotationGoal
        ? 'Indica el correo donde recibirás las solicitudes de cotización. Puedes añadir otros medios de contacto.'
        : 'Selecciona los medios que quieras incluir.') +
      `<fieldset><legend>Medios de contacto</legend><div class="choices">
        ${channels.map((channel, index) =>
          choice('channel', channel, state.channels.includes(channel), 'checkbox', ['contact', 'phone', 'mail', 'request'][index])).join('')}
      </div></fieldset>
      ${channelFields.map(([key, label, type]) =>
        `<div data-contact="${key}"><label class="field">${key === 'formEmail' && state.goal === appointmentGoal ? 'Correo privado para recibir solicitudes de cita' : key === 'formEmail' && state.goal === quotationGoal ? 'Correo privado para recibir solicitudes de cotización' : label}<input name="${key}" type="${type}" maxlength="200"></label>${key === 'formEmail' ? '<label class="choice"><input type="checkbox" name="deferFormEmail"> Lo indicaré después</label><p class="help">Puedes guardar un correo en Mi proyecto. Si eliges publicación asistida, lo necesitaremos para comprobar que recibes las solicitudes antes de confirmar la publicación.</p>' : ''}</div>`).join('')}
      <details class="quote-extra"><summary>Más datos de contacto (opcional)</summary>
      <label class="field">Redes sociales (opcional)
        <small>Escribe un enlace por línea. Incluye el enlace completo de cada perfil que quieras publicar.</small>
        <textarea name="socialLinks" rows="3" maxlength="1800" placeholder="https://www.instagram.com/tumarca/"></textarea>
      </label>
      <label class="field">Otros datos que quieres publicar (opcional)<textarea name="publicDetails" rows="3" maxlength="1000" placeholder="Por ejemplo, dirección u horarios"></textarea></label>
      <label class="field">¿Quieres mostrar una ubicación en el mapa?
        <small>Agregamos una ubicación fija al bloque de contacto. No cuenta como sección adicional.</small>
        <select name="includeMap"><option value="">Sin mapa</option><option value="Sí">Sí, agregar una ubicación</option></select>
      </label>
      <div data-contact-map hidden>
        <label class="field">Dirección completa para el mapa<input name="mapAddress" maxlength="300" disabled></label>
        <label class="field">Enlace de ubicación (opcional)<input name="mapLink" type="url" pattern="https?://.+" maxlength="500" placeholder="https://…" disabled></label>
      </div>
      </details>
      <fieldset class="privacy-materials" id="privacy-materials" hidden disabled>
        <legend>Aviso de privacidad y uso de datos</legend>
        <p class="help">Si eliges «Después», puedes enviar tu aviso durante los siete días hábiles de soporte. Publícalo antes de recopilar datos.</p>
        ${privacyDocuments.map(({ key, label, question: documentQuestion }) => `
          <label class="field">${documentQuestion}
            <select name="${key}" required>
              <option value="">Elige una opción</option>
              <option value="Ahora">Sí, lo adjunto ahora</option>
              <option value="Después">Lo enviaré después</option>
              <option value="No lo compartiré">No lo compartiré</option>
              ${key === 'dataPolicy' ? '<option value="Mismo aviso">Está incluida en el aviso de privacidad</option>' : ''}
            </select>
          </label>
          <label class="field quote-upload" data-privacy-file="${key}" hidden>
            <span class="quote-field-label"><span class="goal-symbol goal-symbol--upload" aria-hidden="true"></span> ${label}</span>
            <input type="file" name="${key}File" accept=".pdf,.doc,.docx,.txt" required disabled>
          </label>`).join('')}
        <label class="field">¿Qué datos se pedirán y para qué se usarán? (Opcional por ahora)<textarea name="privacyUsage" rows="2" maxlength="1600" placeholder="Por ejemplo, nombre y teléfono para confirmar una cita."></textarea></label>
      </fieldset>`;
    for (const input of question.querySelectorAll('[data-contact] input:not([type=checkbox]), [name=publicDetails], [name=socialLinks], [name=includeMap], [data-contact-map] input, #privacy-materials select, [name=privacyUsage]')) {
      input.value = state.details[input.name] || '';
    }
    for (const { key } of privacyDocuments) {
      const transfer = new DataTransfer();
      for (const file of state.files[key] || []) transfer.items.add(file);
      question.querySelector('[name="' + key + 'File"]').files = transfer.files;
    }
    question.querySelector('[name=deferFormEmail]').checked = Boolean(state.details.deferFormEmail);
    renderContactFields();
    renderPrivacyFields();
    validateSocialLinks(question.querySelector('[name=socialLinks]'));
  }
  if (step === 3) {
    question.innerHTML = heading('Cuéntanos sobre tu negocio', 'Escribe el contenido y adjunta los materiales que ya tienes listos para tu landing.') +
      field('Nombre del negocio', 'business') + field('Giro o actividad', 'sector') + field('¿A quién te diriges? (opcional)', 'audience', false) +
      '<label class="field">Correo para comunicarnos contigo (privado)<input type="email" name="email" required maxlength="160"></label>' +
      `<details class="quote-extra"><summary>Preferencias de diseño (opcional)</summary>
      <label class="field">Estilo visual<select name="style"><option value="">Sin preferencia</option>${styles.map(style => `<option>${style}</option>`).join('')}</select></label>
      <label class="field">¿Tienes una tipografía preferida? (Opcional)<input name="typography" maxlength="120" placeholder="Por ejemplo, Inter"></label>
      <label class="field">Página de referencia<input name="referencia" type="text" maxlength="500" placeholder="https://ejemplo.mx"></label>
      </details>
      ${brandFields('details')}
      <label class="field">Idea general (opcional)
        <small class="quote-idea-hint">Explícanos de qué trata tu proyecto, qué quieres destacar y cómo te imaginas el diseño.</small>
        <textarea name="materials" rows="4" maxlength="1600"
          placeholder="Cuéntanos qué quieres destacar y cómo imaginas la página."></textarea>
        <span class="section-character-count" aria-hidden="true">${(state.details.materials || '').length}/1600</span>
      </label>
      <fieldset class="quote-extra"><legend>Materiales</legend><p class="help">Adjunta archivos o comparte una carpeta de Drive. Identifica el contenido en cada nombre, como Productos-SKU-123.png.</p>
      <label class="field quote-upload"><span class="quote-field-label"><span class="goal-symbol goal-symbol--upload" aria-hidden="true"></span> Imágenes generales (opcional)</span><small>Sube aquí las fotos que pueden usarse en varias secciones o que todavía no tienen un lugar definido.</small><input type="file" name="imagenesGenerales" accept="image/*" multiple></label>
      <label class="field">Carpeta de Google Drive (opcional)<small>Comparte una liga de carpeta con permiso de lectura para equipo@tulanding.mx. Incluye un documento identificado si tus textos están en la carpeta.</small><input name="driveFolder" type="url" maxlength="500" placeholder="https://drive.google.com/drive/folders/…"></label>
      <label class="field quote-upload">Documentos generales (opcional)<small>Adjunta tu manual de marca en PDF u otros documentos que quieras compartir.</small><input type="file" name="contenido" accept=".pdf,.doc,.docx,.txt" multiple></label>
      </fieldset>
      <p class="help section-copy-note">Escribe aquí tus textos o inclúyelos en tu carpeta. Máximo ${sectionTextLimit} caracteres por sección.</p>` +
      sectionCopyFields().map((section, index) =>
        `<fieldset class="quote-section-material">
          <legend data-section-title></legend>
          <label class="field section-content-field">Texto de la sección
            <textarea rows="3" maxlength="${sectionTextLimit}" name="section-${index}" data-section-index="${index}" placeholder="Escribe el texto que quieres publicar en esta sección."></textarea>
            <span class="section-character-count" aria-hidden="true">${(state.sectionContent.get(section) || '').length}/${sectionTextLimit}</span>
          </label>
          <label class="field quote-section-images">Agregar imágenes a esta sección (opcional)
            <input type="file" name="section-images-${index}" data-section-images="${index}" accept="image/*" multiple>
          </label>
          <button type="button" class="secondary quote-clear-images" data-clear-section-images="${index}" hidden>Quitar todas las imágenes de esta sección</button>
        </fieldset>`).join('');
    for (const input of question.querySelectorAll('[name]')) {
      if (input.type === 'radio') input.checked = state.details[input.name] === input.value;
      else if (input.type === 'file') {
        const transfer = new DataTransfer();
        const imageIndex = input.dataset.sectionImages;
        const files = imageIndex === undefined ? state.files[input.name] :
          state.sectionImages.get(sectionCopyFields()[Number(imageIndex)]);
        for (const file of files || []) transfer.items.add(file);
        input.files = transfer.files;
        if (imageIndex !== undefined) input.closest('fieldset').querySelector('[data-clear-section-images]').hidden = !files?.length;
      } else if (input.hasAttribute('data-section-index')) {
        const index = Number(input.dataset.sectionIndex);
        const name = sectionCopyFields()[index];
        input.closest('fieldset').querySelector('[data-section-title]').textContent = sectionLabel(name, index);
        input.value = state.sectionContent.get(name) || '';
      } else if (input.type !== 'checkbox') input.value = state.details[input.name] || '';
    }
    for (const button of question.querySelectorAll('[data-clear-section-images]')) {
      button.addEventListener('click', () => {
        const input = button.closest('fieldset').querySelector('[data-section-images]');
        input.value = '';
        input.dispatchEvent(new Event('input', { bubbles: true }));
        input.focus();
      });
    }
    updateBrandFields(question, state.details);
    for (const input of question.querySelectorAll('textarea, input:not([type=file], [type=color]), select')) {
      validateBusinessInput(input);
    }
  }
  if (step === 4) summary();
  updateQuote();
}

form.addEventListener('input', event => {
  const { name, value, checked } = event.target;
  error.hidden = true;
  question.querySelector('[aria-describedby="error"]')?.removeAttribute('aria-describedby');
  if (step === 0 && name === 'goal') {
    state.goal = value;
    updateGoalGuidance();
  }
  if (step === 0 && name === 'actionPlacement') state.extraContactPage = value === 'extra';
  if (step === 1) {
    if (name === 'scopeProposal') {
      const proposals = [...question.querySelectorAll('[name="scopeProposal"]:checked')].map(input => input.value);
      const selectedProposals = value === 'ready' ? [] : proposals.filter(item => item !== 'ready');
      const answered = selectedProposals.length || (value === 'ready' && checked);
      for (const [key] of brandQuestions) state.details[key] = !answered ? '' : selectedProposals.includes(key) ? 'No' : 'Sí';
      renderSectionChoices();
    }
    if (name === 'count') {
      state.count = Number(value);
      state.selected = state.selected.slice(0, state.count - 1);
      renderSectionChoices();
    }
    if (name === 'section' && checked && state.selected.length >= state.count - 1) {
      event.target.checked = false;
      showQuoteError('Alcanzaste el número de secciones que elegiste, incluida la portada.', event.target);
      return;
    }
    if (name === 'sectionPage') {
      state.extraSectionPages = [...question.querySelectorAll('[name=sectionPage]:checked')].map(input => input.value);
      renderSectionPages();
      const input = [...question.querySelectorAll('[name=sectionPage]')].find(item => item.value === value);
      input?.focus();
    }
    if (name === 'section') {
      state.selected = checked ? [...state.selected, value] : state.selected.filter(section => section !== value);
      renderSectionChoices();
    }
    updateQuote();
  }
  if (step === 2) {
    if (name === 'deferFormEmail') state.details.deferFormEmail = checked;
    if (event.target.type === 'file') state.files[name.slice(0, -4)] = [...event.target.files];
    else if (event.target.matches('input:not([type=checkbox]), textarea, select')) state.details[name] = value.trim();
    if (name === 'socialLinks') validateSocialLinks(event.target);
    state.channels = [...question.querySelectorAll('[name=channel]:checked')].map(input => input.value);
    renderContactFields();
    renderPrivacyFields();
    updateQuote();
  }
  if (step === 3) {
    if (handlePaletteInput(event.target)) return;
    if (event.target.type === 'file') {
      const files = [...event.target.files];
      const index = event.target.dataset.sectionImages;
      if (index === undefined) state.files[name] = files;
      else {
        state.sectionImages.set(sectionCopyFields()[Number(index)], files);
        event.target.closest('fieldset').querySelector('[data-clear-section-images]').hidden = !files.length;
      }
      return;
    }
    const isSectionText = name.startsWith('section-');
    if (isSectionText) state.sectionContent.set(sectionCopyFields()[Number(event.target.dataset.sectionIndex)], value);
    else state.details[name] = value.trim();
    if (isSectionText) event.target.nextElementSibling.textContent = value.length + '/' + sectionTextLimit;
    if (name === 'materials') event.target.nextElementSibling.textContent = value.trim().length + '/1600';
    validateBusinessInput(event.target);
  }
});

form.addEventListener('invalid', event => {
  const details = event.target.closest('details');
  if (details) details.open = true;
}, true);

function moveTo(newStep) {
  step = newStep;
  render();
  question.querySelector('h2').focus();
}

form.addEventListener('submit', event => {
  event.preventDefault();
  if (step === 4) {
    if (!form.elements.acceptTerms.reportValidity()) return;
    if (directLandingPayment) {
      directLandingPayment();
      return;
    }
    const { name, price, delivery } = quote();
    checkout.querySelector('#checkout-total').textContent = `${name} · ${price} MXN (IVA incluido) · Primera propuesta: ${delivery} a partir de la confirmación del pago.`;
    checkout.showModal();
    return;
  }
  if (step === 0 && state.goal === null) {
    showQuoteError('Elige qué quieres que hagan tus visitantes para continuar.', question.querySelector('[name=goal]'));
    return;
  }
  if (!previewMode && step === 2 && ![appointmentGoal, quotationGoal].includes(state.goal) && !state.channels.length) {
    showQuoteError('Elige al menos un medio de contacto.', question.querySelector('[name=channel]'));
    return;
  }
  if (step === 1 && !brandQuestions.every(([key]) => state.details[key])) {
    showQuoteError('Elige qué propuestas necesitas o marca «Ya tengo dominio, logo y paleta».',
      question.querySelector('[name="scopeProposal"]'));
    return;
  }
  const customSection = step === 1 && question.querySelector('[name=customSection]');
  if (customSection && !customSection.closest('fieldset').disabled && customSection.value.trim()) {
    showQuoteError('Agrega la sección que escribiste o borra su nombre para continuar.', customSection);
    return;
  }
  if (step === 1 && state.selected.length !== state.count - 1) {
    showQuoteError('Elige o agrega todas las secciones adicionales antes de continuar.',
      question.querySelector('[name=section]:not(:checked)') || question.querySelector('[name=customSection]'));
    return;
  }
  if (step === 3) {
    const drive = question.querySelector('[name=driveFolder]');
    if (drive.value && !/^https:\/\/drive\.google\.com\/drive\/(?:u\/\d+\/)?folders\/[\w-]+(?:\?[^#]*)?$/i.test(drive.value.trim())) {
      showQuoteError('Pega una liga HTTPS de una carpeta de Google Drive.', drive);
      return;
    }
    const files = materialGroups().flatMap(([, attached]) => attached);
    if (files.length > 50 || files.reduce((sum, file) => sum + file.size, 0) > 20 * 1024 * 1024) {
      showQuoteError('Puedes adjuntar hasta 50 archivos y 20 MiB en total. Quita o comprime algunos archivos para continuar.',
        question.querySelector('[name=imagenesGenerales]'));
      return;
    }
  }
  moveTo(step + 1);
});

if (previewMode) {
  document.querySelector('#steps').addEventListener('click', event => {
    const jump = event.target.closest('button[data-step]');
    if (jump) moveTo(Number(jump.dataset.step));
  });
}
back.addEventListener('click', () => moveTo(step - 1));
render();

const preview = document.querySelector('#logos');
const showLogoPreview = () => {
  preview.hidden = !new URLSearchParams(location.search).has('logos') && location.hash !== '#logos';
};
showLogoPreview();
window.addEventListener('hashchange', showLogoPreview);
{
  const brand = document.querySelector('.top .brand');
  const official = brand.querySelector('.brand-logo');
  const mark = brand.querySelector('.brand-mark');
  const options = [...preview.querySelectorAll('[data-logo]')];
  for (const option of options) {
    option.addEventListener('click', () => {
      const sample = option.querySelector('.brand-word').cloneNode(true);
      brand.querySelector('.brand-word').replaceWith(sample);
      const logo = option.dataset.logo;
      official.hidden = logo !== 'enfasis';
      sample.hidden = logo === 'enfasis';
      const usesTu = logo.startsWith('tu-');
      const usesDesignedMark = logo === 'compacta-azul' || usesTu;
      mark.classList.toggle('brand-mark-compact', usesDesignedMark);
      mark.classList.toggle('brand-mark-tu', usesTu);
      mark.dataset.design = logo;
      mark.querySelector('.mark-letters').textContent = usesTu ? 'tu' : 'tl';
      mark.querySelector('.mark-dot').hidden = usesTu;
      mark.hidden = !usesDesignedMark;
      for (const item of options) item.setAttribute('aria-pressed', String(item === option));
    });
  }
}

const landingPaymentOrder = () => ({
  termsAcceptedAt: new Date().toISOString(),
  termsVersion: document.querySelector('meta[name="tulanding-terms-version"]')?.content,
  privacyDisclosureVersion: document.querySelector('#checkout-privacy-notice:not([hidden])')?.dataset.version,
  client: state.details.business, email: state.details.email, plan: quote().name, total: quote().price,
  pricing: quote().pricing,
  requiresMaterialReview: quote().name === 'Esencial',
  proposalWindow: proposalWindowText(quote().name, quote().delivery),
  sectionCopy: sectionCopy(),
  landingScope: { sections: sectionCopyFields(), separateSections: [...state.extraSectionPages] },
  materialFiles: materialGroups().flatMap(([label, files]) => files.map(file => ({ file, label }))),
  quoteDetails: [
    ['Objetivo', state.goal || presentationGoal], ['Secciones', String(state.count)],
    ['Ubicación de la acción', actionLocation()],
    ['Páginas adicionales', extraPagesLabel()],
    ['Firma al pie de página', form.elements.authorizeFooterCredit.checked ? 'Autorizada · Powered by tu landing.' : 'No autorizada'],
    ['Secciones elegidas', sectionStructure()],
    ['Propuestas solicitadas', ['Diseño de la landing con las secciones elegidas', ...missingBrandItems().map(([, label]) => label)].join(' · ')],
    ['Medios de contacto', state.channels.join(', ')],
    ['Giro', state.details.sector], ['Público', state.details.audience],
    ['Estilo', state.details.style], ['Tipografía preferida', state.details.typography], ['Idea general', state.details.materials],
    ['Página de referencia', state.details.referencia],
    ...((state.details.driveFolder || '').trim() ? [['Carpeta de Google Drive', state.details.driveFolder.trim()]] : []),
    ...brandQuestions.map(([name, label]) => [label, [state.details[name], state.details[name + '-detalle']].filter(Boolean).join(' · ')]),
    ...channelFields.flatMap(([name, label], index) => contactFieldEnabled(name, index) ? [[label, contactFieldValue(name)]] : []),
    ...(contactFieldEnabled('formEmail', channels.indexOf('Formulario con envío por correo'))
      ? [['Correo del formulario', state.details.deferFormEmail ? 'Lo indicaré después' : 'Indicado al cotizar']] : []),
    ...contactMapDetails(),
    ...socialLinks().map((url, index) => ['Red social ' + (index + 1), url]),
    ['Otros datos públicos', state.details.publicDetails],
    ['Colores secundarios', state.details.paleta === 'Sí' ? [state.details['paleta-secundario'], state.details['paleta-otros']].filter(Boolean).join(' · ') : ''],
    ...(needsPrivacyMaterials() ? [
      ...privacyDocuments.map(({ key, label }) => [label, state.details[key]]),
      ['Datos y finalidades', state.details.privacyUsage],
    ] : []),
    ...sectionCopy(),
    ...materialGroups().map(([label, files]) => ['Adjuntos · ' + label, files.map(file => file.name).join(', ')])
  ]
});
const directLandingPayment = !landingPaymentDemo && stripeTestCheckoutAvailable()
  ? createDirectStripePayment(checkoutActions, landingPaymentOrder, demoParam === 'stripe-sin-correo') : null;
if (directLandingPayment) checkoutActions.querySelector('[data-demo-payment-note]').hidden = true;
else if (localOrderBackend || previewMode || demoParam === 'pago') enableDemoPayment(checkout, landingPaymentOrder, landingPaymentDemo);
