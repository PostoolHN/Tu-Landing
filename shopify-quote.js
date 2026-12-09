const form = document.querySelector('#shop-quote');
const demoParam = operationalMode ? null : new URLSearchParams(location.search).get('demo');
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
const objectiveFeedback = document.querySelector('#shop-objective-feedback');
const price = document.querySelector('#shop-price');
const summary = document.querySelector('#shop-summary');
const shopCheckoutActions = document.querySelector('#shop-checkout-actions');
const shopCheckout = document.querySelector('#checkout-preview');
const shopOptions = {
  categoria: { moda: 'Ropa y accesorios', optica: 'Óptica y armazones', belleza: 'Belleza y cuidado personal', hogar: 'Hogar y decoración', alimentos: 'Alimentos y bebidas', otra: 'Otra categoría' },
  variantes: { talla: 'Talla', color: 'Color', material: 'Material', medida: 'Medida o capacidad', modelo: 'Modelo o acabado' },
  pagos: { tarjeta: 'Tarjeta', transferencia: 'Transferencia', paypal: 'PayPal' },
  envios: { nacional: 'Envío nacional', recoger: 'Recogida local', ambos: 'Envío nacional y recogida' },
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
    const optionNames = general ? [] : selectedVariantNames();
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
      const file = await makeShopifyTemplate(optionNames);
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
const operationMessage = document.querySelector('#shop-operation-error');
const shippingSettings = document.querySelector('#shop-shipping-settings');
const pickupSettings = document.querySelector('#shop-pickup-settings');
const policyFiles = document.querySelector('#shop-policy-files');

function updateOperationOptions() {
  shippingSettings.disabled = shippingSettings.hidden = !['nacional', 'ambos'].includes(fields.envios.value);
  pickupSettings.disabled = pickupSettings.hidden = !['recoger', 'ambos'].includes(fields.envios.value);
  fields.tarifaFija.disabled = document.querySelector('#shop-flat-fee').hidden = fields.tipoTarifa.value !== 'flat';
  fields.tarifasZonas.disabled = document.querySelector('#shop-zone-fees').hidden = fields.tipoTarifa.value !== 'zones';
}

function updatePolicyFiles() {
  fields.politicas.disabled = policyFiles.hidden = fields.entregaPoliticas.value !== 'adjunto';
}

function deliveryDetails() {
  const mode = fields.envios.value;
  const feeType = fields.tipoTarifa.value;
  return [
    ...(['nacional', 'ambos'].includes(mode) ? [
      ['Origen del envío', [fields.origenEnvio.value.trim(), fields.estadoEnvio.value.trim(),
        fields.cpEnvio.value.trim()].filter(Boolean).join(' · ')],
      ['Zonas de entrega', fields.zonasEnvio.value.trim()],
      ['Tarifa de envío', feeType === 'free' ? 'Gratis' : feeType === 'flat'
        ? projectMoney.format(Number(fields.tarifaFija.value)) + ' MXN' : fields.tarifasZonas.value.trim()],
      ['Tiempo estimado de entrega', fields.plazoEnvio.value.trim()],
    ] : []),
    ...(['recoger', 'ambos'].includes(mode) ? [
      ['Domicilio de recogida', fields.domicilioRecogida.value.trim()],
      ['Horario e instrucciones de recogida', fields.instruccionesRecogida.value.trim()],
    ] : []),
  ];
}

const brandContainer = document.querySelector('#shop-brand-fields');
brandContainer.innerHTML = brandFields();
const shopifyDelivery = 'De 7 a 14 días hábiles a partir de la confirmación del pago, según el catálogo y la configuración.';
const shopifyPricing = projectPricing(4999);
const shopifyTotal = projectMoney.format(shopifyPricing.totalCents / 100);
const catalogStatus = document.querySelector('#catalog-status');
const productPhotoSection = document.querySelector('#shop-product-photos');
const productPhotoList = document.querySelector('#shop-product-photo-list');
const productPhotoFormats = /\.(jpe?g|png|webp)$/i;
const csvDownload = document.querySelector('#download-shopify-csv');
let catalog;
let catalogRevision = 0;
let current = 0;

function shopifyScope() {
  return {
    products: Number(fields.productosPrevistos.value), collections: Number(fields.coleccionesPrevistas.value),
    type: 'fisicos', market: 'mexico', shipping: fields.envios.value,
    payments: paymentChoices.filter(input => input.checked).map(input => input.value),
    integration: 'ninguna',
    acceptPending: fields.acceptPending.checked,
  };
}

function scopeReasons() {
  return current === steps.length - 1
    ? shopifyQuoteIssues(shopifyScope(), catalog && { ...catalog, pendingContent: pendingProducts().length > 0 })
    : shopifyScopeReasons(shopifyScope(), catalog);
}

function shopifyUploads() {
  const otherFiles = [...form.querySelectorAll('input[type="file"]:not([data-product-photo])')].flatMap(input =>
    [...(input === fields.politicas && input.disabled ? [] : input.files)].map(file => ({
      file, label: input.name === 'logo-detalle' ? 'Logo'
        : input.name === 'catalogo' ? 'Excel de catálogo Shopify'
        : input.name === 'politicas' ? 'Aviso y políticas de la tienda' : 'Material de la tienda',
    })));
  return [...otherFiles, ...(catalog?.content || []).flatMap((product, index) =>
    productPhotos(index).map(({ file }) => ({ file, label: 'Fotos de producto · ' + product.title })))];
}

function productPhotos(index) {
  const input = productPhotoList.querySelector('[data-product-photo="' + index + '"]');
  return [...(input?.files || [])].filter(file => productPhotoFormats.test(file.name)).map((original, photoIndex) => {
    const extension = original.name.match(productPhotoFormats)[0].toLowerCase();
    const stem = original.name.slice(0, -extension.length).replace(/[\\/\x00-\x1f\x7f]/g, '-').slice(0, 100);
    const storedName = 'producto-' + (index + 1) + '-foto-' + (photoIndex + 1) + '-' + stem + extension;
    return { original, file: new File([original], storedName, { type: original.type }) };
  });
}

function renderProductPhotos() {
  productPhotoSection.hidden = !catalog;
  productPhotoList.replaceChildren(...(catalog?.content || []).map((product, index) => {
    const row = document.createElement('section');
    row.className = 'form-guidance';
    const title = document.createElement('h3');
    title.textContent = product.title;
    const label = document.createElement('label');
    label.className = 'field';
    label.textContent = 'Adjuntar fotos de ' + product.title;
    const input = document.createElement('input');
    input.type = 'file';
    input.accept = '.jpg,.jpeg,.png,.webp';
    input.multiple = true;
    input.dataset.productPhoto = index;
    label.append(input);
    const preview = document.createElement('div');
    const remove = document.createElement('button');
    remove.type = 'button';
    remove.className = 'secondary';
    remove.textContent = 'Quitar todas las fotos';
    remove.hidden = true;
    const update = () => {
      input.setCustomValidity([...input.files].some(file => !productPhotoFormats.test(file.name))
        ? 'Adjunta únicamente fotos JPG, PNG o WebP.' : '');
      preview.replaceChildren(attachmentPreviews(productPhotos(index).map(({ original }) => original)));
      remove.hidden = !input.files.length;
      fields.acceptPending.checked = false;
      syncShopifyChecklist();
      updatePrice();
    };
    input.addEventListener('change', update);
    remove.addEventListener('click', () => {
      input.value = '';
      update();
      input.focus();
    });
    row.append(title, label, preview, remove);
    return row;
  }));
}

function pendingProducts() {
  const names = new Set([...fields.archivos.files].filter(file => file.type.startsWith('image/') ||
    /\.(png|jpe?g|webp|gif|avif|svg|heic)$/i.test(file.name)).map(file => file.name.toLowerCase()));
  return (catalog?.content || []).flatMap((product, index) => {
    const missing = [];
    if (!product.description) missing.push('descripción');
    if (!productPhotos(index).length) {
      const unmatched = product.photoNames.filter(name => !names.has(name.toLowerCase()));
      if (unmatched.length) missing.push('fotos ' + unmatched.join(', '));
      else if (!product.image && !product.photoNames.length) missing.push('foto');
    }
    return missing.length ? [product.title + ' (' + missing.join(', ') + ')'] : [];
  });
}

function syncShopifyChecklist() {
  const useCounts = document.querySelector('#use-catalog-count');
  useCounts.hidden = !catalog || catalog.products > shopifyLimits.products || catalog.collections > shopifyLimits.collections ||
    (Number(fields.productosPrevistos.value) === catalog.products && Number(fields.coleccionesPrevistas.value) === catalog.collections);
  const pending = pendingProducts();
  document.querySelector('#shop-pending-content').hidden = !pending.length;
  document.querySelector('#shop-pending-products').textContent = pending.length ? 'Material pendiente por producto: ' + pending.join(' · ') : '';
  fields.acceptPending.required = Boolean(pending.length);
  if (!pending.length) fields.acceptPending.checked = false;
  const files = shopifyUploads();
  const bytes = files.reduce((total, { file }) => total + file.size, 0) + (catalog ? new Blob([catalog.csv]).size : 0);
  const count = files.length + Number(Boolean(catalog));
  const tooLarge = count > shopifyLimits.attachments || bytes > shopifyLimits.bytes;
  document.querySelector('#shop-material-size').textContent =
    `${(bytes / 1024 / 1024).toFixed(1)} de 20 MiB · ${count} de 50 archivos. Incluye el catálogo procesado.` +
    (tooLarge ? ' Reduce el peso o el número de archivos para continuar.' : '');
  fields.archivos.setCustomValidity(tooLarge ? 'Reduce los adjuntos a 20 MiB y 50 archivos en total.' : '');
  return tooLarge;
}

function updatePrice() {
  const special = shopifyScopeReasons(shopifyScope(), catalog);
  document.querySelector('#shop-special-quote').hidden = !special.length;
  const reasons = scopeReasons();
  if (reasons.length) {
    price.innerHTML = '<p class="quote-status">' + (special.length ? 'Fuera de alcance' : 'Revisa tu pedido') +
      '</p><p>' + reasons.join(' · ') + '</p>';
    return;
  }
  const confirmedScope = catalog && fields.productosPrevistos.value && fields.coleccionesPrevistas.value;
  price.innerHTML = '<p class="quote-status">' + (confirmedScope ? 'Shopify Inicial' : 'Precio de referencia') +
    '</p><p class="price">' + (current === steps.length - 1 ? shopifyTotal : '$4,999') + ' <small>MXN</small></p>' +
    '<p>' + (current === steps.length - 1 ? 'Total a pagar · IVA incluido' : '<small>Subtotal antes de IVA</small>') + '</p>' +
    '<p><strong>Primera propuesta</strong> · ' + shopifyDelivery + '</p>';
}

const shopifyBrandProposals = {
  dominio: 'Hasta tres ideas de dominio sujetas a disponibilidad',
  logo: 'Un concepto visual de logo',
  paleta: 'Una paleta de colores con códigos HEX',
};

function requestedShopifyBrandProposals() {
  return Object.entries(shopifyBrandProposals).filter(([key]) => fields[key].value === 'No').map(([, proposal]) => proposal);
}

function renderSummary() {
  const reasons = scopeReasons();
  const variantLabels = catalog?.optionNames || [];
  const paymentLabels = paymentChoices.filter(input => input.checked).map(input => shopOptions.pagos[input.value]);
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
    ['Catálogo y operación', [['Catálogo', catalog ? catalog.products + ' productos físicos · ' + catalog.collections + ' colecciones' : 'Pendiente de validar'],
      ['Archivo de catálogo', fileNames(fields.catalogo.files) || (previewMode && catalog ? 'Catálogo de demostración' : '')], ['Configuración solicitada', fields.productosPrevistos.value + ' productos · ' + fields.coleccionesPrevistas.value + ' colecciones'], ['Categorías en el Excel', catalog?.collectionNames.join(', ') || 'Pendiente de validar'], ['Tipos de variantes', variantLabels.join(', ') || 'Sin indicar'], ['Mercado', 'México'],
      ['Pagos', paymentLabels.join(', ')], ['Envíos', shopOptions.envios[fields.envios.value]], ...deliveryDetails(),
      ['Fuera del paquete', 'Apps de terceros, conexiones por API y automatizaciones'],
      ['Detalles de operación', fields.operacionDetalle.value || 'Sin detalle adicional'], ['Costos externos', 'El cliente cubre licencias, suscripciones y cargos de uso de los servicios que contrate']]],
    ['Fotos por producto', (catalog?.content || []).map((product, index) => {
      const photos = productPhotos(index);
      return [product.title + (photos.length ? ' · ' + photos.length + (photos.length === 1 ? ' foto' : ' fotos') : ''),
        photos.length ? attachmentPreviews(photos.map(({ original }) => original))
          : product.image ? 'Imagen del catálogo' : product.photoNames.join(', ') || 'Fotos pendientes'];
    })],
    ['Diseño y materiales', [['Primera propuesta', 'Tema gratuito adaptado a tu marca con colores, tipografía y organización de la portada'], ['Estilo', shopOptions.estilo[fields.estilo.value]], ...brandQuestions.map(([name, title]) =>
      [title, fields[name].value !== 'Sí' ? (fields[name].value === 'No' ? shopifyBrandProposals[name] + ' · Incluido' : 'Por indicar') : {
        dominio: () => fields['dominio-detalle'].value,
        logo: () => attachmentPreviews(fields['logo-detalle'].files),
        paleta: () => palettePreview(fields['paleta-detalle'].value, fields['paleta-secundario'].value, fields['paleta-otros'].value),
      }[name]()]),
      ['Archivos adjuntos', attachmentPreviews(fields.archivos.files)],
      ['Correo público de atención', fields.correoPublico.value.trim()],
      ['Aviso y políticas', fields.entregaPoliticas.selectedOptions[0]?.textContent],
      ...(fields.entregaPoliticas.value === 'adjunto' ? [['Documentos de la tienda', attachmentPreviews(fields.politicas.files)]] : []),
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
  objectiveFeedback.hidden = true;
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
  syncShopifyChecklist();
  updatePrice();
  if (next.hidden) renderSummary();
  if (focus) steps[current].querySelector('legend').focus();
}

form.addEventListener('input', event => {
  if (current === 0) objectiveFeedback.hidden = true;
  if (event.target.matches('input:not([type]), textarea')) {
    event.target.setCustomValidity(event.target.required && !event.target.value.trim() ? 'Completa este campo.' : '');
  }
  if (event.target.name === 'templateMode') updateTemplateMode();
  if (event.target.name === 'variantes' || extraVariants.contains(event.target)) clearTemplateStatus();
  if (current === 2) {
    operationMessage.hidden = true;
    paymentChoices[0].removeAttribute('aria-describedby');
    updateOperationOptions();
  }
  if (event.target.name === 'entregaPoliticas') updatePolicyFiles();
  if (brandContainer.contains(event.target)) {
    if (handlePaletteInput(event.target)) return;
    updateBrandFields(brandContainer);
  }
  if (event.target.name === 'archivos' || event.target.name === 'catalogo') fields.acceptPending.checked = false;
  syncShopifyChecklist();
  updatePrice();
});
fields.catalogo.addEventListener('change', async () => {
  const revision = ++catalogRevision;
  const file = fields.catalogo.files[0];
  catalog = undefined;
  renderProductPhotos();
  csvDownload.hidden = true;
  catalogStatus.textContent = file ? 'Validando catálogo…' : '';
  fields.catalogo.setCustomValidity(file ? 'Espera a que termine la validación del catálogo.' : '');
  updatePrice();
  if (!file) return;
  try {
    const result = convertCatalog(await workbookRows(file));
    if (revision !== catalogRevision) return;
    catalog = result;
    renderProductPhotos();
    fields.catalogo.setCustomValidity('');
    catalogStatus.textContent = `Catálogo válido: ${catalog.products} productos, ${catalog.collections} colecciones y ${catalog.variants} filas de producto o variante. Categorías: ${catalog.collectionNames.join(', ')}.` +
      (catalog.pendingMedia ? '\nPuedes asociar las fotos aquí, debajo del producto correspondiente.' : '') +
      (catalog.manualDetails ? '\nLas notas y las medidas de empaque incompletas se conservan en el Excel para revisión.' : '');
    csvDownload.hidden = !previewMode;
  } catch (error) {
    if (revision !== catalogRevision) return;
    const message = error instanceof RangeError ? 'No se pudo leer el archivo Excel. Descarga el formato e inténtalo de nuevo.' : error.message;
    fields.catalogo.setCustomValidity('Corrige el catálogo para continuar.');
    catalogStatus.textContent = message;
  }
  syncShopifyChecklist();
  updatePrice();
});
document.querySelector('#use-catalog-count').addEventListener('click', () => {
  if (!catalog) return;
  fields.productosPrevistos.value = catalog.products;
  fields.coleccionesPrevistas.value = catalog.collections;
  syncShopifyChecklist();
  updatePrice();
  catalogStatus.textContent = `Cantidades actualizadas con los datos del Excel: ${catalog.products} productos y ${catalog.collections} colecciones.`;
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
form.addEventListener('invalid', event => {
  if (current !== 0) return;
  const missing = [
    !fields.categoria.value && 'Selecciona el tipo de tienda.',
    !fields.giro.value.trim() && 'Describe los productos que quieres vender.',
  ].filter(Boolean);
  if (missing.length) {
    objectiveFeedback.textContent = missing.join(' ');
    objectiveFeedback.hidden = false;
  }
}, true);

form.addEventListener('submit', event => {
  event.preventDefault();
  if (current === 0 && !fields.giro.value.trim()) {
    objectiveFeedback.textContent = 'Describe los productos que quieres vender.';
    objectiveFeedback.hidden = false;
    fields.giro.focus();
    return;
  }
  if (current <= 2 && shopifyScopeReasons(shopifyScope(), catalog).length) {
    document.querySelector('#shop-out-of-scope').focus();
    return;
  }
  if (current === 1) {
    if (!catalog) return;
    if (Number(fields.productosPrevistos.value) !== catalog.products || Number(fields.coleccionesPrevistas.value) !== catalog.collections) {
      catalogStatus.textContent = 'Las cantidades del formulario y del Excel son distintas. Usa las cantidades del Excel o corrige el archivo.';
      document.querySelector('#use-catalog-count').focus();
      return;
    }
  }
  if (!previewMode && current === 2 && !paymentChoices.some(input => input.checked)) {
    operationMessage.textContent = 'Elige al menos una forma de pago que quieras ofrecer en tu tienda.';
    operationMessage.hidden = false;
    paymentChoices[0].setAttribute('aria-describedby', operationMessage.id);
    paymentChoices[0].focus();
    return;
  }
  if (current === 3 && syncShopifyChecklist()) {
    fields.archivos.reportValidity();
    return;
  }
  if (current === 3 && !fields.acceptPending.reportValidity()) return;
  if (current < steps.length - 1) show(current + 1);
  else if (!scopeReasons().length && fields.acceptTerms.reportValidity()) {
    if (syncShopifyChecklist()) {
      shopCheckoutActions.querySelector('[data-payment-status]').textContent =
        'Los adjuntos superan el límite. Regresa a Tu negocio para reducirlos.';
      return;
    }
    if (operationalMode) {
      shopCheckoutActions.querySelector('[data-payment-status]').textContent = 'El pago en línea aún no está disponible.';
      return;
    }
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
    productosPrevistos: '2',
    coleccionesPrevistas: '2',
    envios: 'nacional',
    origenEnvio: 'Cuauhtémoc',
    estadoEnvio: 'Ciudad de México',
    cpEnvio: '06000',
    zonasEnvio: 'Todo México',
    tipoTarifa: 'flat',
    tarifaFija: '95',
    plazoEnvio: '3 a 5 días hábiles',
    marca: 'Óptica Horizonte',
    correo: 'contacto@example.com',
    correoPropietario: 'tienda@example.com',
    correoPublico: 'atencion@example.com',
    entregaPoliticas: 'despues',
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
  renderProductPhotos();
  fields.acceptPending.checked = true;
  catalogStatus.textContent = 'Catálogo de demostración: 2 productos y 2 colecciones.';
  csvDownload.hidden = false;
}

updateTemplateMode();
updateOperationOptions();
updatePolicyFiles();
show(demoParam === 'resumen' ? steps.length - 1 : 0, false);

const shopifyPaymentOrder = () => ({
  termsAcceptedAt: new Date().toISOString(),
  termsVersion: document.querySelector('meta[name="tulanding-terms-version"]')?.content,
  client: fields.marca.value, email: fields.correo.value, plan: 'Shopify Inicial', total: shopifyTotal, pricing: shopifyPricing,
  proposalWindow: shopifyDelivery,
  shopifyOwnerEmail: fields.correoPropietario.value.trim(),
  shopifyPublicEmail: fields.correoPublico.value.trim(),
  shopifyPolicyChoice: fields.entregaPoliticas.value,
  shopifyScope: shopifyScope(),
  shopifyProductsDescription: fields.giro.value.trim(),
  ...(['nacional', 'ambos'].includes(fields.envios.value) && {
    shopifyShippingOrigin: {
      city: fields.origenEnvio.value.trim(), state: fields.estadoEnvio.value.trim(), postalCode: fields.cpEnvio.value.trim(),
    },
  }),
  shopifyProductMedia: catalog?.content.map((product, index) => {
    const photos = productPhotos(index);
    return photos.length ? photos.map(({ file }) => file.name) : product.photoNames;
  }) || [],
  materialFiles: [
    ...shopifyUploads(),
    ...(catalog ? [{ file: new File([catalog.csv], 'catalogo-para-shopify.csv', { type: 'text/csv;charset=utf-8' }), label: 'CSV interno de Shopify' }] : []),
  ],
  quoteDetails: [
    ...(catalog?.content || []).flatMap((product, index) => {
      const files = productPhotos(index);
      return files.length ? [['Fotos · ' + product.title, files.map(({ file }) => file.name).join(', ')]] : [];
    }),
    ...deliveryDetails(),
    ['Correo público de atención', fields.correoPublico.value.trim()],
    ['Aviso y políticas', fields.entregaPoliticas.selectedOptions[0]?.textContent || ''],
    ['Propuestas de identidad incluidas', requestedShopifyBrandProposals().join(' · ')],
    ...(catalog ? [
      ['Productos validados', String(catalog.products)],
      ['Colecciones validadas', String(catalog.collections)],
      ['Categorías del catálogo', catalog.collectionNames.join(', ')],
      ['Variantes del catálogo', catalog.optionNames.join(', ')],
      ['Material pendiente al confirmar el alcance', pendingProducts().join(' · ')],
    ] : []),
    ...[...form.querySelectorAll('input[name],select[name],textarea[name]')].flatMap(field => {
      if (field.disabled || field.closest('#shop-custom-variants[disabled], #shop-pending-content[hidden]')) return [];
      if (['marca', 'correo', 'origenEnvio', 'estadoEnvio', 'cpEnvio', 'zonasEnvio', 'tipoTarifa', 'tarifaFija', 'tarifasZonas',
        'plazoEnvio', 'domicilioRecogida', 'instruccionesRecogida', 'correoPublico', 'entregaPoliticas'].includes(field.name)) return [];
    if (['checkbox', 'radio'].includes(field.type) && !field.checked) return [];
    const value = field.type === 'file' ? Array.from(field.files, file => file.name).join(', ') : field.value;
    const label = field.labels?.[0]?.textContent.trim() || field.name;
    return value.trim() ? [[label, value.trim()]] : [];
    }),
  ],
});
const directShopifyPayment = stripeTestCheckoutAvailable()
  ? createDirectStripePayment(shopCheckoutActions, shopifyPaymentOrder) : null;
if (operationalMode) {
  shopCheckoutActions.querySelector('[data-demo-payment-note]').hidden = true;
  shopCheckoutActions.querySelector('button[type="submit"]').disabled = true;
  shopCheckoutActions.querySelector('[data-payment-status]').textContent = 'El pago en línea aún no está disponible.';
} else if (directShopifyPayment) shopCheckoutActions.querySelector('[data-demo-payment-note]').hidden = true;
else if (localOrderBackend || previewMode || demoParam === 'pago') enableDemoPayment(shopCheckout, shopifyPaymentOrder);
