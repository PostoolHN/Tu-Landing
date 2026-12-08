const { shopifyLimits, shopifyQuoteIssues } = require('./alcance-shopify.js');

function readCatalogCsv(content) {
  // The converter emits quoted cells and may preserve line breaks inside descriptions.
  const cell = /"((?:[^"]|"")*)"(,|\r?\n|$)/gy;
  const rows = [];
  let row = [];
  while (cell.lastIndex < content.length) {
    const match = cell.exec(content);
    if (!match) throw new Error('El catálogo procesado no tiene un formato válido. Vuelve a subir el Excel.');
    row.push(match[1].replaceAll('""', '"'));
    if (match[2] !== ',') {
      rows.push(row);
      row = [];
    }
  }
  if (row.length) throw new Error('El catálogo procesado quedó incompleto. Vuelve a subir el Excel.');
  return rows;
}

function validateShopifyQuote(quote) {
  const files = quote.files || [];
  const bytes = files.reduce((total, file) => total + Buffer.byteLength(file.content, 'base64'), 0);
  if (bytes > shopifyLimits.bytes || files.length > shopifyLimits.attachments) {
    throw new Error('Los adjuntos de Shopify deben sumar hasta 20 MiB y 50 archivos.');
  }
  const workbook = files.filter(file => file.label === 'Excel de catálogo Shopify' && /\.xlsx$/i.test(file.name));
  const csv = files.filter(file => file.label === 'CSV interno de Shopify' && file.name === 'catalogo-para-shopify.csv');
  if (workbook.length !== 1 || csv.length !== 1 ||
      !Buffer.from(workbook[0].content, 'base64').subarray(0, 4).equals(Buffer.from([0x50, 0x4b, 3, 4]))) {
    throw new Error('Adjunta el Excel válido del catálogo antes de pagar.');
  }
  const scope = quote.shopifyScope;
  if (!scope || typeof scope !== 'object') throw new Error('Vuelve al cotizador y verifica el alcance de tu tienda.');
  const recipient = quote.shopifyOwnerEmail;
  if (typeof recipient !== 'string' || recipient.length > 160 || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(recipient)) {
    throw new Error('Indica un correo válido para la futura persona propietaria en Shopify.');
  }
  const [headers = [], ...rows] = readCatalogCsv(Buffer.from(csv[0].content, 'base64').toString('utf8'));
  const col = name => headers.indexOf(name);
  if (['Title', 'URL handle', 'Price', 'Collection'].some(name => col(name) < 0)) {
    throw new Error('El catálogo procesado no tiene las columnas necesarias.');
  }
  const handles = new Map();
  const collections = new Set();
  for (const row of rows) {
    const handle = row[col('URL handle')];
    const title = row[col('Title')];
    const collection = row[col('Collection')];
    if (row.length !== headers.length || !/^[a-z0-9-]+$/.test(handle) || !/^\d+(?:\.\d{2})$/.test(row[col('Price')])) {
      throw new Error('El catálogo contiene filas incompletas. Revisa el Excel.');
    }
    if (title) {
      if (handles.has(handle) || !collection) throw new Error('Revisa los productos y las colecciones del catálogo.');
      handles.set(handle, { description: Boolean(row[col('Description')]), image: false });
      collections.add(collection);
    }
    const product = handles.get(handle);
    if (!product) throw new Error('Se recibió una variante sin producto principal.');
    product.image ||= Boolean(row[col('Product image URL')]);
  }
  if (!handles.size) throw new Error('Agrega al menos un producto al catálogo.');
  const attachmentNames = new Set(files.filter(file => (file.label === 'Material de la tienda' ||
    (typeof file.label === 'string' && file.label.startsWith('Fotos de producto · '))) &&
    (String(file.type || '').startsWith('image/') || /\.(png|jpe?g|webp|gif|avif|svg|heic)$/i.test(file.name)))
    .map(file => file.name.toLowerCase()));
  const media = Array.isArray(quote.shopifyProductMedia) ? quote.shopifyProductMedia : [];
  const pendingContent = [...handles.values()].some((product, index) => {
    const names = Array.isArray(media[index]) ? media[index] : [];
    const missingPhoto = names.length
      ? names.some(name => typeof name !== 'string' || !attachmentNames.has(name.toLowerCase())) : !product.image;
    return !product.description || missingPhoto;
  });
  const issues = shopifyQuoteIssues(scope, { products: handles.size, collections: collections.size, pendingContent });
  if (issues.length) throw new Error(issues.join('. ') + '.');
}

module.exports = { validateShopifyQuote };
