const brandQuestions = [
  ['dominio', '¿Ya cuentas con dominio?', 'Dominio actual', 'Ej. minegocio.mx'],
  ['logo', '¿Ya cuentas con logo?', 'Adjunta tu logo (SVG, PNG, JPG o WEBP)', ''],
  ['paleta', '¿Ya cuentas con paleta de colores?', 'Colores de tu marca', 'Ej. #4637F0 y blanco'],
];

function brandFields(part = 'all') {
  return brandQuestions.map(([name, title, label, placeholder]) => `
    ${part === 'details' ? '' : `<fieldset class="binary"><legend>${title}</legend><div class="choices">
      <label class="choice"><input type="radio" name="${name}" value="Sí" required> Sí</label>
      <label class="choice"><input type="radio" name="${name}" value="No"> No</label>
    </div>`}${part === 'answers' ? '' : name === 'paleta' ? paletteFields() : `<label class="field" data-brand-detail="${name}" hidden>${label}
      ${name === 'logo'
        ? '<input name="logo-detalle" type="file" accept=".svg,.png,.jpg,.jpeg,.webp" disabled>'
        : `<input name="${name}-detalle" maxlength="180" placeholder="${placeholder}" disabled>`}
    </label>`}${part === 'details' ? '' : '</fieldset>'}`).join('');
}

function paletteFields() {
  return `<div class="palette-fields" data-brand-detail="paleta" hidden>
    <p class="help">Elige un tono con el selector o escribe su código HEX.</p>
    ${[['paleta-detalle', 'Color principal'], ['paleta-secundario', 'Color secundario (opcional)']].map(([name, label]) => `
      <div class="palette-row">
        <label class="field">${label}<input name="${name}" data-hex pattern="#[A-Fa-f0-9]{6}" maxlength="7" placeholder="#4637F0" disabled></label>
        <label class="field">Selector<input type="color" aria-label="Selector de ${label.toLowerCase()}" value="#ffffff" disabled></label>
      </div>`).join('')}
    <label class="field">Otros colores o referencias (opcional)<input name="paleta-otros" maxlength="160" placeholder="Ej. #192348 o Pantone 286 C" disabled></label>
  </div>`;
}

function updateBrandFields(container, answers) {
  for (const [name] of brandQuestions) {
    const answer = answers ? answers[name] : container.querySelector(`[name="${name}"]:checked`)?.value;
    const detail = container.querySelector(`[data-brand-detail="${name}"]`);
    if (!detail) continue;
    detail.hidden = answer !== 'Sí';
    for (const input of detail.querySelectorAll('input')) input.disabled = detail.hidden;
    detail.querySelector('input').required = !detail.hidden;
    if (name === 'paleta') {
      for (const hex of detail.querySelectorAll('[data-hex]')) syncPalettePicker(hex);
    }
  }
}

function syncPalettePicker(hex) {
  hex.closest('.palette-row').querySelector('[type=color]').value =
    /^#[a-f\d]{6}$/i.test(hex.value) ? hex.value : '#ffffff';
}

function handlePaletteInput(input) {
  if (input.matches('[data-hex]')) syncPalettePicker(input);
  if (input.type !== 'color' || !input.closest('.palette-row')) return false;
  const hex = input.closest('.palette-row').querySelector('[data-hex]');
  hex.value = input.value.toUpperCase();
  hex.dispatchEvent(new Event('input', { bubbles: true }));
  return true;
}

function palettePreview(primary, secondary, extra) {
  const list = document.createElement('ul');
  list.className = 'attachment-previews';
  for (const value of [primary, secondary, extra].filter(Boolean)) {
    const item = document.createElement('li');
    if (/^#[a-f\d]{6}$/i.test(value)) {
      const swatch = document.createElement('span');
      swatch.className = 'palette-swatch';
      swatch.style.backgroundColor = value;
      swatch.setAttribute('aria-hidden', 'true');
      item.append(swatch);
    }
    item.append(document.createTextNode(value));
    list.append(item);
  }
  return list;
}

function fileNames(files) {
  return [...(files || [])].map(file => file.name).join(', ');
}

function appendConfidentiality(container, fixed = false) {
  const containerTag = fixed ? 'section' : 'details';
  const titleTag = fixed ? 'h3' : 'summary';
  const className = fixed ? 'quote-confidentiality' : 'summary-detail';
  container.insertAdjacentHTML('beforeend', `
    <${containerTag} class="${className}">
      <${titleTag}>Compromiso de confidencialidad de <span class="brand-word brand-emphasis brand-inline">tu <b>landing</b><i>.</i></span></${titleTag}>
      <p>Tu idea, tus materiales y la información que nos compartas se tratarán como confidenciales antes, durante y después del proyecto, incluso si decides no contratar. Los usaremos únicamente para cotizar, preparar y entregar tu proyecto. No los compartiremos sin tu autorización ni los aprovecharemos para otros proyectos, publicidad, portafolio o entrenamiento de modelos. Solo publicaremos el contenido que autorices para tu página.</p>
      <p><span class="brand-word brand-emphasis brand-inline">tu <b>landing</b><i>.</i></span> · Borrador del compromiso para esta vista previa.</p>
    </${containerTag}>`);
}

function attachmentPreviews(files) {
  if (!files?.length) return 'Sin archivos adjuntos';
  const list = document.createElement('ul');
  list.className = 'attachment-previews';
  for (const file of files) {
    const item = document.createElement('li');
    if (file.type.startsWith('image/') || /\.(svg|png|jpe?g|webp|gif|avif)$/i.test(file.name)) {
      const image = document.createElement('img');
      const url = URL.createObjectURL(file);
      image.alt = '';
      image.addEventListener('load', () => URL.revokeObjectURL(url), { once: true });
      image.addEventListener('error', () => {
        URL.revokeObjectURL(url);
        image.remove();
      }, { once: true });
      image.src = url;
      item.append(image);
    }
    const name = document.createElement('span');
    name.textContent = file.name;
    item.append(name);
    list.append(item);
  }
  return list;
}

function summaryCards(container, groups, collapsible = false) {
  const grid = document.createElement('div');
  grid.className = collapsible ? 'summary-grid summary-accordion' : 'summary-grid';
  for (const [title, rows] of groups) {
    const card = document.createElement(collapsible ? 'details' : 'section');
    const heading = document.createElement(collapsible ? 'summary' : 'h3');
    heading.textContent = title;
    const list = document.createElement('dl');
    for (const [label, value] of rows) {
      const row = document.createElement('div');
      const term = document.createElement('dt');
      const description = document.createElement('dd');
      term.textContent = label;
      if (value instanceof Node) description.append(value);
      else description.textContent = value || 'Pendiente';
      row.append(term, description);
      list.append(row);
    }
    card.append(heading, list);
    grid.append(card);
  }
  container.append(grid);
}

function paymentSummarySections(container) {
  return [...container.querySelectorAll('.summary-grid > :is(section,details)')].map(card => [
    card.querySelector('h3, summary').textContent,
    [...card.querySelectorAll('dl > div')].map(row => {
      const value = row.querySelector('dd');
      const items = value.querySelectorAll('li');
      return [row.querySelector('dt').textContent, items.length
        ? [...items].map(item => item.textContent.trim()).join(', ')
        : value.textContent.trim()];
    }),
  ]);
}
