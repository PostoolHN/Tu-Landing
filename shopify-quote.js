const form = document.querySelector('#shop-quote');
const demoParam = new URLSearchParams(location.search).get('demo');
const previewMode = demoParam === '1' || demoParam === 'resumen';
const steps = [...form.querySelectorAll(':scope > fieldset')];
const labels = [...document.querySelectorAll('#shop-steps li')];
const markers = labels.map((label, index) => {
  const marker = document.createElement('span');
  marker.className = 'quote-step-mark';
  marker.setAttribute('aria-hidden', 'true');
  const text = document.createElement('span');
  text.textContent = label.textContent;
  if (previewMode) {
    const jump = document.createElement('button');
    jump.type = 'button';
    jump.className = 'quote-step-jump';
    jump.append(marker, text);
    jump.addEventListener('click', () => show(index));
    label.replaceChildren(jump);
  } else {
    label.replaceChildren(marker, text);
  }
  return marker;
});
const back = document.querySelector('#shop-back');
const next = document.querySelector('#shop-next');
const price = document.querySelector('#shop-price');
const summary = document.querySelector('#shop-summary');
const shopCheckoutActions = document.querySelector('#shop-checkout-actions');
const shopCheckout = document.querySelector('#checkout-preview');
const shopOptions = {
  categoria: { moda: 'Ropa y accesorios', optica: 'Óptica y armazones', belleza: 'Belleza y cuidado personal', hogar: 'Hogar y decoración', alimentos: 'Alimentos y bebidas', otra: 'Otra categoría' },
  tipo: { fisicos: 'Físicos', digitales: 'Digitales', mixtos: 'Físicos y digitales' },
  variantes: { talla: 'Talla', color: 'Color', material: 'Material', medida: 'Medida o capacidad', modelo: 'Modelo o acabado' },
  mercado: { mexico: 'Solo en México', internacional: 'También fuera de México' },
  pagos: { tarjeta: 'Tarjeta', transferencia: 'Transferencia', paypal: 'PayPal', otro: 'Otro medio', pendiente: 'Por definir' },
  envios: { nacional: 'Envío a todo México', internacional: 'Envío internacional', nacionalInternacional: 'Envío a México e internacional', recoger: 'Recogida local', ambos: 'Envío nacional y recogida', digital: 'Entrega digital', otro: 'Otro método', pendiente: 'Por definir' },
  extra: { ninguna: 'Sin integración adicional', integracion: 'Sí, configurar una app' },
  estilo: { minimalista: 'Minimalista', elegante: 'Elegante', moderno: 'Moderno', calido: 'Cálido', editorial: 'Editorial', sugerencia: 'Quiero una sugerencia' },
};
for (const group of form.querySelectorAll('[data-shop-options]')) {
  const name = group.dataset.shopOptions;
  const multi = name === 'variantes' || name === 'pagos';
  group.innerHTML = Object.entries(shopOptions[name]).map(([value, label]) =>
    `<label class="choice"><input type="${multi ? 'checkbox' : 'radio'}" name="${name}" value="${value}" ${multi ? '' : 'required'}><span>${label}</span></label>`).join('');
}
const customVariants = form.querySelector('#shop-custom-variants');
const generalTemplate = form.querySelector('#shop-general-template');
const extraVariants = form.querySelector('#shop-other-variants');

function selectedVariantNames() {
  return [
    ...[...customVariants.querySelectorAll('[name=variantes]:checked')].map(option => shopOptions.variantes[option.value]),
    ...[...extraVariants.querySelectorAll('input')].map(input => input.value.trim()),
  ];
}

function clearTemplateStatus() {
  for (const status of document.querySelectorAll('[data-shop-template-status]')) status.textContent = '';
}

function updateTemplateMode() {
  const isCustom = form.elements.templateMode.value === 'custom';
  customVariants.hidden = !isCustom;
  customVariants.disabled = !isCustom;
  generalTemplate.hidden = isCustom;
}

const addVariant = form.querySelector('#shop-add-variant');
addVariant.addEventListener('click', () => {
  const row = document.createElement('div');
  row.className = 'shop-added-variant';
  row.innerHTML = '<label class="field">Nombre de la variante<input maxlength="60" required placeholder="Por ejemplo, tipo de puente"></label>' +
    '<button type="button" class="secondary">Quitar</button>';
  const remove = row.querySelector('button');
  remove.addEventListener('click', () => {
    row.remove();
    clearTemplateStatus();
    addVariant.focus();
  });
  extraVariants.append(row);
  clearTemplateStatus();
  row.querySelector('input').focus();
});

for (const templateButton of document.querySelectorAll('[data-shop-template]')) {
  const templateStatus = document.getElementById(templateButton.getAttribute('aria-describedby'));
  templateButton.addEventListener('click', async () => {
    const general = templateButton.dataset.shopTemplate === 'general';
    const optionNames = general ? ['Opción 1', 'Opción 2', 'Opción 3'] : selectedVariantNames();
    if (optionNames.some(name => !name)) {
      templateStatus.textContent = 'Escribe el nombre de cada variante que añadiste o quita la que no usarás.';
      extraVariants.querySelector('input:placeholder-shown')?.focus();
      return;
    }
    if (new Set(optionNames.map(name => name.toLowerCase())).size !== optionNames.length) {
      templateStatus.textContent = 'Usa un nombre diferente para cada opción de variante.';
      extraVariants.querySelector('input:placeholder-shown')?.focus();
      return;
    }
    templateButton.disabled = true;
    templateStatus.textContent = 'Preparando el Excel…';
    try {
      const file = await makeShopifyTemplate(optionNames, general);
      const url = URL.createObjectURL(file);
      const link = document.createElement('a');
      link.href = url;
      link.download = 'catalogo-shopify.xlsx';
      link.click();
      setTimeout(() => URL.revokeObjectURL(url), 1000);
      templateStatus.textContent = 'Excel descargado. Consulta las instrucciones dentro del archivo.';
    } catch {
      templateStatus.textContent = 'No pudimos generar tu Excel. Vuelve a intentarlo.';
    } finally {
      templateButton.disabled = false;
    }
  });
}

const fields = form.elements;
const paymentChoices = [...form.querySelectorAll('[name=pagos]')];
const otherPayment = form.querySelector('#shop-other-payment');
const internationalHelp = form.querySelector('#shop-international-help');
const integrationDetails = form.querySelector('#shop-integration-details');
const internationalShipping = [...form.querySelectorAll('[name=envios][value=internacional], [name=envios][value=nacionalInternacional]')];
const operationMessage = document.querySelector('#shop-operation-error');

function updateOperationOptions(changed) {
  if (changed?.name === 'pagos' && changed.checked) {
    for (const option of paymentChoices) {
      if ((changed.value === 'pendiente' && option !== changed) ||
          (changed.value !== 'pendiente' && option.value === 'pendiente')) option.checked = false;
    }
  }

  const hasInternationalMarket = fields.mercado.value === 'internacional';
  for (const option of internationalShipping) {
    option.closest('label').hidden = !hasInternationalMarket;
    option.disabled = !hasInternationalMarket;
    if (option.disabled) option.checked = false;
  }
  internationalHelp.hidden = !hasInternationalMarket;

  otherPayment.hidden = !paymentChoices.some(input => input.value === 'otro' && input.checked);
  fields.pagoOtro.disabled = otherPayment.hidden;
  fields.pagoOtro.required = !otherPayment.hidden;

  integrationDetails.hidden = fields.extra.value !== 'integracion';
  for (const input of integrationDetails.querySelectorAll('input, textarea')) input.disabled = integrationDetails.hidden;
}

const brandContainer = document.querySelector('#shop-brand-fields');
brandContainer.innerHTML = brandFields();
const shopifyDelivery = 'De 7 a 14 días hábiles a partir de la confirmación del pago, según el catálogo y la configuración.';
const shopifyPricing = projectPricing(4999);
const shopifyTotal = projectMoney.format(shopifyPricing.totalCents / 100);
const catalogStatus = document.querySelector('#catalog-status');
const csvDownload = document.querySelector('#download-shopify-csv');
let catalog;
let catalogRevision = 0;
let current = 0;

function scopeReasons() {
  const reasons = [];
  if (previewMode && !catalog) reasons.push('Catálogo pendiente de validar');
  if (Number(fields.productosPrevistos.value) > 10 || catalog?.products > 10) reasons.push('Más de 10 productos');
  if (Number(fields.coleccionesPrevistas.value) > 3 || catalog?.collections > 3) reasons.push('Más de 3 colecciones');
  if (fields.tipo.value && fields.tipo.value !== 'fisicos') reasons.push('Entrega de productos digitales');
  if (fields.mercado.value === 'internacional') reasons.push('Ventas internacionales');
  return reasons;
}

function updatePrice() {
  const reasons = scopeReasons();
  if (reasons.length) {
    price.innerHTML = '<p class="quote-status">Cotización por confirmar</p><p>' + reasons.join(' · ') +
      '</p><p>El precio y el plazo se confirman según el alcance.</p>';
    return;
  }
  const confirmedScope = catalog && fields.tipo.value && fields.mercado.value && fields.extra.value &&
    fields.productosPrevistos.value && fields.coleccionesPrevistas.value;
  price.innerHTML = '<p class="quote-status">' + (confirmedScope ? 'Shopify Inicial' : 'Precio de referencia') +
    '</p><p class="price">' + (current === steps.length - 1 ? shopifyTotal : '$4,999') + ' <small>MXN</small></p>' +
    '<p>' + (current === steps.length - 1 ? 'Total a pagar · IVA incluido' : '<small>Subtotal antes de IVA</small>') + '</p>' +
    '<p><strong>Primera propuesta</strong> · ' + shopifyDelivery + '</p>';
}

function renderSummary() {
  const reasons = scopeReasons();
  const variantLabels = catalog?.optionNames || [];
  const paymentLabels = paymentChoices.filter(input => input.checked).map(input =>
    input.value === 'otro' ? fields.pagoOtro.value.trim() : shopOptions.pagos[input.value]);
  summary.replaceChildren();
  summaryCards(summary, [
    ['Cotización y entrega', [
      ['Paquete', 'Shopify Inicial'],
      ...(reasons.length ? [['Precio', 'Por confirmar · ' + reasons.join(' · ')]] : [
        ['Total a pagar (IVA incluido)', shopifyTotal + ' MXN'],
      ]),
      ['Plazo de primera propuesta', reasons.length ? 'Por confirmar según el alcance y los materiales' : shopifyDelivery],
      ['Entrega', 'En línea, con la tienda configurada, accesos y guía de catálogo'],
    ]],
  ]);
  summaryCards(summary, [
    ['Negocio', [['Marca', fields.marca.value], ['Correo de contacto', fields.correo.value], ['Tipo de tienda', shopOptions.categoria[fields.categoria.value]], ['Qué vendes', fields.giro.value || 'Sin detalle adicional'],
      ['Correo de la futura persona propietaria', fields.correoPropietario.value], ['Alcance', 'Creación de una tienda nueva']]],
    ['Catálogo y operación', [['Catálogo', catalog ? catalog.products + ' productos · ' + catalog.collections + ' colecciones · ' + (shopOptions.tipo[fields.tipo.value] || 'Tipo por definir') : 'Pendiente de validar'],
      ['Archivo de catálogo', fileNames(fields.catalogo.files) || (previewMode && catalog ? 'Catálogo de demostración' : '')], ['Configuración solicitada', fields.productosPrevistos.value + ' productos · ' + fields.coleccionesPrevistas.value + ' colecciones'], ['Categorías en el Excel', catalog?.collectionNames.join(', ') || 'Pendiente de validar'], ['Tipos de variantes', variantLabels.join(', ') || 'Sin indicar'], ['Mercado', shopOptions.mercado[fields.mercado.value]],
      ['Pagos', paymentLabels.join(', ')], ['Envíos', shopOptions.envios[fields.envios.value]],
      ...(fields.proveedorEnvios.value.trim() ? [['Proveedor de envíos', fields.proveedorEnvios.value.trim()]] : []),
      ['Integración', shopOptions.extra[fields.extra.value]],
      ...(fields.extra.value === 'integracion' ? [['App', fields.integracionNombre.value.trim()], ['Qué necesitas que haga', fields.integracionDetalle.value.trim()]] : []),
      ['Detalles de operación', fields.operacionDetalle.value || 'Sin detalle adicional'], ['Costos externos', 'El cliente cubre licencias, suscripciones y cargos de uso de los servicios que contrate']]],
    ['Marca y materiales', [['Estilo', shopOptions.estilo[fields.estilo.value]], ...brandQuestions.map(([name, title]) =>
      [title, fields[name].value !== 'Sí' ? 'No · podemos proponerte ideas' : {
        dominio: () => fields['dominio-detalle'].value,
        logo: () => attachmentPreviews(fields['logo-detalle'].files),
        paleta: () => palettePreview(fields['paleta-detalle'].value, fields['paleta-secundario'].value, fields['paleta-otros'].value),
      }[name]()]),
      ['Archivos adjuntos', attachmentPreviews(fields.archivos.files)],
      ['Idea general', fields.materiales.value],
      ...(fields.referencia.value.trim() ? [['Página de referencia', fields.referencia.value.trim()]] : [])]],
  ], true);
  const commitments = document.createElement('div');
  commitments.className = 'quote-commitments';
  commitments.append(document.querySelector('#shop-promise-template').content.cloneNode(true));
  appendConfidentiality(commitments, true);
  summary.append(commitments);
}

function show(index, focus = true) {
  current = index;
  operationMessage.hidden = true;
  paymentChoices[0].removeAttribute('aria-describedby');
  steps.forEach((fieldset, i) => {
    fieldset.hidden = i !== current;
    fieldset.disabled = i !== current;
    labels[i].classList.toggle('done', i < current);
    markers[i].textContent = i < current ? '✓' : String(i + 1);
    if (i === current) labels[i].setAttribute('aria-current', 'step');
    else labels[i].removeAttribute('aria-current');
  });
  back.hidden = current === 0;
  next.hidden = current === steps.length - 1;
  shopCheckoutActions.hidden = !next.hidden || scopeReasons().length > 0;
  fields.acceptTerms.disabled = shopCheckoutActions.hidden;
  if (shopCheckoutActions.hidden) fields.acceptTerms.checked = false;
  next.textContent = current === steps.length - 2 ? 'Ver resumen' : 'Continuar';
  if (current === 2) updateOperationOptions();
  updatePrice();
  if (next.hidden) renderSummary();
  if (focus) steps[current].querySelector('legend').focus();
}

form.addEventListener('input', event => {
  if (event.target.matches('input:not([type]), textarea')) {
    event.target.setCustomValidity(event.target.required && !event.target.value.trim() ? 'Completa este campo.' : '');
  }
  if (event.target.name === 'templateMode') updateTemplateMode();
  if (event.target.name === 'variantes' || extraVariants.contains(event.target)) clearTemplateStatus();
  if (current === 2) {
    operationMessage.hidden = true;
    paymentChoices[0].removeAttribute('aria-describedby');
    updateOperationOptions(event.target);
  }
  if (brandContainer.contains(event.target)) {
    if (handlePaletteInput(event.target)) return;
    updateBrandFields(brandContainer);
  }
  updatePrice();
});
fields.catalogo.addEventListener('change', async () => {
  const revision = ++catalogRevision;
  const file = fields.catalogo.files[0];
  catalog = undefined;
  csvDownload.hidden = true;
  catalogStatus.textContent = file ? 'Validando catálogo…' : '';
  fields.catalogo.setCustomValidity(file ? 'Espera a que termine la validación del catálogo.' : '');
  updatePrice();
  if (!file) return;
  try {
    const result = convertCatalog(await workbookRows(file));
    if (revision !== catalogRevision) return;
    catalog = result;
    fields.catalogo.setCustomValidity('');
    catalogStatus.textContent = `Catálogo válido: ${catalog.products} productos, ${catalog.collections} colecciones y ${catalog.variants} filas de producto o variante. Categorías: ${catalog.collectionNames.join(', ')}.` +
      (catalog.pendingMedia ? '\nLas fotos indicadas por nombre se adjuntan en Materiales y se enlazan en Shopify después.' : '') +
      (catalog.manualDetails ? '\nLas notas y las medidas de empaque incompletas se conservan en el Excel para revisión.' : '');
    csvDownload.hidden = !previewMode;
  } catch (error) {
    if (revision !== catalogRevision) return;
    const message = error instanceof RangeError ? 'No se pudo leer el archivo Excel. Descarga el formato e inténtalo de nuevo.' : error.message;
    fields.catalogo.setCustomValidity('Corrige el catálogo para continuar.');
    catalogStatus.textContent = message;
  }
  updatePrice();
});
csvDownload.addEventListener('click', () => {
  if (!previewMode || !catalog) return;
  const url = URL.createObjectURL(new Blob([catalog.csv], { type: 'text/csv;charset=utf-8' }));
  const link = document.createElement('a');
  link.href = url;
  link.download = 'catalogo-para-shopify.csv';
  link.click();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
});
form.addEventListener('submit', event => {
  event.preventDefault();
  if (!previewMode && current === 1 && !catalog) return;
  if (!previewMode && current === 2 && !paymentChoices.some(input => input.checked)) {
    operationMessage.textContent = 'Elige al menos una forma de pago o marca «Por definir».';
    operationMessage.hidden = false;
    paymentChoices[0].setAttribute('aria-describedby', operationMessage.id);
    paymentChoices[0].focus();
    return;
  }
  if (current < steps.length - 1) show(current + 1);
  else if (!scopeReasons().length && fields.acceptTerms.reportValidity()) {
    if (directShopifyPayment) directShopifyPayment();
    else shopCheckout.showModal();
  }
});
back.addEventListener('click', () => show(current - 1));
if (previewMode) {
  form.noValidate = true;
  document.querySelector('#shop-demo-note').hidden = false;
  document.querySelector('#shop-csv-demo-note').hidden = false;
  for (const [name, value] of Object.entries({
    categoria: 'optica',
    giro: 'Armazones y accesorios ópticos',
    tipo: 'fisicos',
    productosPrevistos: '2',
    coleccionesPrevistas: '2',
    mercado: 'mexico',
    envios: 'nacional',
    extra: 'integracion',
    integracionNombre: 'App de reseñas (ejemplo)',
    integracionDetalle: 'Mostrar reseñas en las fichas de producto.',
    marca: 'Óptica Horizonte',
    correo: 'contacto@example.com',
    correoPropietario: 'tienda@example.com',
    estilo: 'minimalista',
    materiales: 'Tienda de armazones con colecciones por estilo y fotografías de los productos.',
  })) fields[name].value = value;
  fields.templateMode.value = 'custom';
  form.querySelector('[name=variantes][value=color]').checked = true;
  for (const option of paymentChoices) option.checked = ['tarjeta', 'paypal'].includes(option.value);
  for (const name of ['dominio', 'logo', 'paleta']) fields[name].value = 'No';
  updateBrandFields(brandContainer);

  const exampleRows = [
    catalogHeaders,
    ['Armazón Centro', 'Armazón ligero', 'Armazones', '890'],
    ['Estuche Horizonte', 'Estuche rígido', 'Accesorios', '190'],
  ].map((values, index) => ({
    number: index + 5,
    cells: new Map(values.map((value, column) => [String.fromCharCode(65 + column), { value }])),
  }));
  catalog = convertCatalog(exampleRows);
  catalogStatus.textContent = 'Catálogo de demostración: 2 productos y 2 colecciones.';
  csvDownload.hidden = false;
}

updateTemplateMode();
updateOperationOptions();
show(demoParam === 'resumen' ? steps.length - 1 : 0, false);

const shopifyPaymentOrder = () => ({
  termsAcceptedAt: new Date().toISOString(),
  reviewSummary: paymentSummarySections(summary),
  client: fields.marca.value, email: fields.correo.value, plan: 'Shopify Inicial', total: shopifyTotal, pricing: shopifyPricing,
  proposalWindow: shopifyDelivery,
  materialFiles: [
    ...[...form.querySelectorAll('input[type="file"]')].flatMap(input =>
      Array.from(input.files, file => ({ file, label: input.name === 'logo-detalle' ? 'Logo' : 'Material de la tienda' }))),
    ...(catalog ? [{ file: new File([catalog.csv], 'catalogo-para-shopify.csv', { type: 'text/csv;charset=utf-8' }), label: 'CSV interno de Shopify' }] : []),
  ],
  quoteDetails: [
    ...(catalog ? [
      ['Productos validados', String(catalog.products)],
      ['Colecciones validadas', String(catalog.collections)],
      ['Categorías del catálogo', catalog.collectionNames.join(', ')],
      ['Variantes del catálogo', catalog.optionNames.join(', ')],
    ] : []),
    ...[...form.querySelectorAll('input[name],select[name],textarea[name]')].flatMap(field => {
    if (['marca', 'correo'].includes(field.name)) return [];
    if (['checkbox', 'radio'].includes(field.type) && !field.checked) return [];
    const value = field.type === 'file' ? Array.from(field.files, file => file.name).join(', ') : field.value;
    const label = field.labels?.[0]?.textContent.trim() || field.name;
    return value.trim() ? [[label, value.trim()]] : [];
    }),
  ],
});
const directShopifyPayment = stripeTestCheckoutAvailable()
  ? createDirectStripePayment(shopCheckoutActions, shopifyPaymentOrder) : null;
if (directShopifyPayment) shopCheckoutActions.querySelector('[data-demo-payment-note]').hidden = true;
else if (localOrderBackend || previewMode || demoParam === 'pago') enableDemoPayment(shopCheckout, shopifyPaymentOrder);
