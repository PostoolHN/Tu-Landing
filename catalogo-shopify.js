async function readExcelArchive(file) {
  if (!/\.xlsx$/i.test(file.name) || file.size > 5 * 1024 * 1024) {
    throw new Error('Selecciona un archivo .xlsx de hasta 5 MB.');
  }
  const bytes = await file.arrayBuffer();
  const view = new DataView(bytes);
  const utf8 = new TextDecoder();
  const entries = new Map();
  let end = bytes.byteLength - 22;
  while (end >= Math.max(0, bytes.byteLength - 65557) && view.getUint32(end, true) !== 0x06054b50) end--;
  if (end < Math.max(0, bytes.byteLength - 65557)) throw new Error('El archivo no es un Excel válido.');
  let offset = view.getUint32(end + 16, true);
  for (let i = 0; i < view.getUint16(end + 10, true); i++) {
    if (view.getUint32(offset, true) !== 0x02014b50) throw new Error('El archivo Excel está dañado.');
    const length = view.getUint16(offset + 28, true);
    const name = utf8.decode(bytes.slice(offset + 46, offset + 46 + length));
    entries.set(name, {
      method: view.getUint16(offset + 10, true),
      size: view.getUint32(offset + 20, true),
      expanded: view.getUint32(offset + 24, true),
      start: view.getUint32(offset + 42, true),
    });
    offset += 46 + length + view.getUint16(offset + 30, true) + view.getUint16(offset + 32, true);
  }
  async function read(name) {
    const entry = entries.get(name);
    if (!entry) return null;
    if (![0, 8].includes(entry.method) || entry.expanded > 4 * 1024 * 1024) throw new Error('Una hoja de Excel supera el límite de lectura.');
    const start = entry.start + 30 + view.getUint16(entry.start + 26, true) + view.getUint16(entry.start + 28, true);
    const data = bytes.slice(start, start + entry.size);
    let decoded = data;
    if (entry.method === 8) {
      const reader = new Blob([data]).stream().pipeThrough(new DecompressionStream('deflate-raw')).getReader();
      const chunks = [];
      let count = 0;
      while (true) {
        const { value, done } = await reader.read();
        if (done) break;
        count += value.byteLength;
        if (count > entry.expanded) {
          await reader.cancel();
          throw new Error('El tamaño interno del Excel no es válido.');
        }
        chunks.push(value);
      }
      decoded = await new Blob(chunks).arrayBuffer();
    }
    return decoded;
  }
  return { names: [...entries.keys()], read };
}

async function workbookRows(file) {
  const archive = await readExcelArchive(file);
  const utf8 = new TextDecoder();
  async function xml(name) {
    const content = await archive.read(name);
    if (!content) return null;
    const doc = new DOMParser().parseFromString(utf8.decode(content), 'application/xml');
    if (doc.querySelector('parsererror')) throw new Error('El contenido del Excel no se pudo leer.');
    return doc;
  }
  const workbook = await xml('xl/workbook.xml');
  const relations = await xml('xl/_rels/workbook.xml.rels');
  const sheet = [...(workbook?.querySelectorAll('sheet') || [])].find(node => node.getAttribute('name') === 'Catálogo');
  const id = sheet?.getAttributeNS('http://schemas.openxmlformats.org/officeDocument/2006/relationships', 'id');
  const target = [...(relations?.querySelectorAll('Relationship') || [])].find(node => node.getAttribute('Id') === id)?.getAttribute('Target');
  const sheetDoc = target && await xml(target.startsWith('/') ? target.slice(1) : 'xl/' + target);
  if (!sheetDoc) throw new Error('Usa el formato de Tu Landing y conserva la hoja «Catálogo».');
  const shared = [...((await xml('xl/sharedStrings.xml'))?.querySelectorAll('si') || [])].map(node =>
    [...node.querySelectorAll('t')].map(part => part.textContent).join(''));
  return [...sheetDoc.querySelectorAll('sheetData row')].map(row => {
    const cells = new Map();
    for (const cell of row.querySelectorAll('c')) {
      const column = cell.getAttribute('r')?.match(/^[A-Z]+/)?.[0];
      const raw = cell.querySelector('v')?.textContent || '';
      const type = cell.getAttribute('t');
      const value = type === 's' ? shared[Number(raw)] : type === 'inlineStr'
        ? [...cell.querySelectorAll('is t')].map(node => node.textContent).join('') : raw;
      cells.set(column, { value: (value || '').trim(), formula: Boolean(cell.querySelector('f')) });
    }
    return { number: Number(row.getAttribute('r')), cells };
  });
}

const catalogHeaders = ['Producto','Descripción','Colección','Precio MXN','SKU','Variante','Inventario','Peso (g)','Largo (cm)','Ancho (cm)','Alto (cm)','Archivos de fotos','Notas','Nombre de opción','Marca','Tipo de producto','Etiquetas','URL pública de imagen'];

function convertCatalog(rows) {
  const header = rows.find(row => row.number === 5);
  const columnsByName = new Map([...(header?.cells || [])].map(([column, cell]) => [cell.value, column]));
  const variantColumns = [...(header?.cells || [])]
    .filter(([, cell]) => cell.value.startsWith('Variante: '))
    .map(([column, cell], index) => ({ name: cell.value.slice('Variante: '.length).trim(), column, index }));
  const requiredHeaders = catalogHeaders.slice(0, 13).filter(name => name !== 'Variante');
  if (requiredHeaders.some(name => !columnsByName.has(name))) {
    throw new Error('Los encabezados de la fila 5 no coinciden con el formato.');
  }
  if (variantColumns.some(({ name }) => !name) ||
      new Set(variantColumns.map(({ name }) => name.toLowerCase())).size !== variantColumns.length ||
      (variantColumns.length && columnsByName.has('Variante'))) {
    throw new Error('Revisa los encabezados de las variantes y conserva los nombres de la plantilla.');
  }
  const products = new Map();
  const usedSkus = new Set();
  const errors = [];
  const number = value => /^\d+(?:[.,]\d+)?$/.test(value) ? Number(value.replace(',', '.')) : NaN;
  for (const row of rows.filter(row => row.number > 5)) {
    const values = catalogHeaders.map(name => row.cells.get(columnsByName.get(name)) || {});
    const optionCells = variantColumns.map(({ column }) => row.cells.get(column) || {});
    const productId = row.cells.get(columnsByName.get('ID de producto')) || {};
    if (![...values, ...optionCells, productId].some(cell => cell.value || cell.formula)) continue;
    const [title, description, collection, price, sku, variant, inventory, weight, length, width, height, photos, notes, option, vendor, type, tags, image] = values.map(cell => cell.value || '');
    const issues = [];
    if ([...values, ...optionCells, productId].some(cell => cell.formula)) issues.push('pega los valores en lugar de usar fórmulas');
    if (!title) issues.push('falta el nombre del producto');
    if (!Number.isSafeInteger(Math.round(number(price) * 100)) || !/^\d+(?:[.,]\d{1,2})?$/.test(price)) issues.push('indica un precio válido en MXN con hasta dos decimales');
    if (inventory && (!/^\d+$/.test(inventory) || !Number.isSafeInteger(Number(inventory)))) issues.push('el inventario debe ser un entero no negativo');
    if (weight && (!/^\d+$/.test(weight) || !Number.isSafeInteger(Number(weight)))) issues.push('el peso debe indicarse en gramos enteros');
    for (const [label, value] of [['largo', length], ['ancho', width], ['alto', height]]) {
      if (value && !Number.isFinite(number(value))) issues.push('revisa el ' + label);
    }
    if (option && !variant) issues.push('falta el valor de la variante');
    if (image && !/^https?:\/\/[^\s/]+\/[^\s]+$/i.test(image)) issues.push('la imagen debe tener una URL pública http o https');
    if (collection.length > 255) issues.push('el nombre de colección supera 255 caracteres');
    const skuKey = sku.toLowerCase();
    if (sku && usedSkus.has(skuKey)) issues.push('el SKU está repetido');
    if (sku) usedSkus.add(skuKey);
    if (issues.length) {
      errors.push('Fila ' + row.number + ': ' + issues.join(', '));
      continue;
    }
    const key = productId.value ? 'id:' + productId.value.toLowerCase() : 'title:' + title.toLowerCase();
    if (!products.has(key)) products.set(key, []);
    products.get(key).push({ row:row.number, title, description, collection, price:number(price).toFixed(2), sku, variant, optionValues: optionCells.map(cell => cell.value || ''), inventory, weight:weight ? String(number(weight)) : '', photos, notes, length, width, height, option, vendor, type, tags, image });
  }
  for (const items of products.values()) {
    const first = items[0];
    if (!first.collection) errors.push('Fila ' + first.row + ': indica la categoría del producto en la columna «Colección».');
    const activeColumns = variantColumns.filter((_, index) => items.some(item => item.optionValues[index]));
    if (activeColumns.length > 3) {
      errors.push('Fila ' + first.row + ': Shopify admite hasta tres opciones de variante por producto.');
      continue;
    }
    const keys = new Set();
    for (const item of items) {
      if (item.title.toLowerCase() !== first.title.toLowerCase()) errors.push('Fila ' + item.row + ': usa el mismo nombre para el mismo ID de producto.');
      if (variantColumns.length) {
        item.options = activeColumns.map(({ name, index }) => ({
          name,
          value: item.optionValues[index],
        }));
      } else {
        item.options = item.variant ? [{ name: first.option || 'Variante', value: item.variant }] : [];
      }
      const key = JSON.stringify(item.options.map(option => option.value.toLowerCase()));
      if ((items.length > 1 && !item.options.length) || item.options.some(option => !option.value) ||
          keys.has(key) || (item.option && item.option.toLowerCase() !== (first.option || 'Variante').toLowerCase()) ||
          (item.collection && item.collection !== first.collection)) {
        errors.push('Fila ' + item.row + ': completa las opciones de la variante y revisa combinaciones repetidas o cambios de colección.');
      }
      keys.add(key);
    }
  }
  if (errors.length) throw new Error(errors.slice(0, 10).join('\n'));
  if (!products.size) throw new Error('Agrega por lo menos un producto antes de subir el archivo.');
  const collections = new Set([...products.values()].map(items => items[0].collection).filter(Boolean));
  const columns = [
    ['Title',(item, first) => first ? item.title : ''], ['URL handle',item => item.handle],
    ['Description',(item, first) => first ? item.description : ''], ['Vendor',(item, first) => first ? item.vendor : ''],
    ['Type',(item, first) => first ? item.type : ''], ['Tags',(item, first) => first ? item.tags : ''],
    ['Collection',(item, first) => first ? item.collection : ''], ['Status',(_, first) => first ? 'draft' : ''],
    ...[0, 1, 2].flatMap(index => [
      ['Option' + (index + 1) + ' name', (item, first) => first ? item.options[index]?.name || (index === 0 ? 'Title' : '') : ''],
      ['Option' + (index + 1) + ' value', item => item.options[index]?.value || (index === 0 ? 'Default Title' : '')],
    ]),
    ['SKU',item => item.sku], ['Price',item => item.price], ['Weight value (grams)',item => item.weight],
    ['Packed product length',item => item.packed ? number(item.length) : ''],
    ['Packed product width',item => item.packed ? number(item.width) : ''],
    ['Packed product height',item => item.packed ? number(item.height) : ''],
    ['Packed product dimension unit',item => item.packed ? 'cm' : ''],
    ['Inventory tracker',item => item.inventory ? 'shopify' : ''], ['Inventory quantity',item => item.inventory],
    ['Continue selling when out of stock',item => item.inventory ? 'deny' : ''],
    ['Fulfillment service',item => item.inventory ? 'manual' : ''], ['Product image URL',item => item.image],
  ];
  const output = [];
  const handles = new Set();
  for (const items of products.values()) {
    const first = items[0];
    const slug = first.title.normalize('NFD').replace(/[\u0300-\u036f]/g,'').toLowerCase().replace(/[^a-z0-9]+/g,'-').replace(/^-|-$/g,'') || 'producto';
    let handle = slug;
    for (let suffix = 2; handles.has(handle); suffix++) handle = slug + '-' + suffix;
    handles.add(handle);
    items.forEach((item, index) => {
      const packed = [item.length, item.width, item.height].every(Boolean);
      output.push(columns.map(([, read]) => read({ ...item, handle, packed }, index === 0)));
    });
  }
  const used = columns.map((_, i) => output.some(row => row[i] !== ''));
  const escape = value => '"' + String(value).replaceAll('"', '""') + '"';
  const csv = [columns.map(([label]) => label), ...output].map(row => row.filter((_, i) => used[i]).map(escape).join(',')).join('\n') + '\n';
  const optionNames = [...new Set([...products.values()].flatMap(items => items[0].options.map(option => option.name)))];
  return { csv, optionNames, products:products.size, collections:collections.size, collectionNames:[...collections], variants:output.length,
    content: [...products.values()].map(items => ({
      title: items[0].title,
      description: Boolean(items[0].description),
      image: items.some(item => Boolean(item.image)),
      photoNames: [...new Set(items.flatMap(item => item.photos.split(/[;,\n]/).map(name => name.trim()).filter(Boolean)))],
    })),
    pendingMedia:[...products.values()].flat().some(item => item.photos && !item.image),
    manualDetails:[...products.values()].flat().some(item => {
      const supplied = [item.length, item.width, item.height].filter(Boolean).length;
      return item.notes || (supplied > 0 && supplied < 3);
    }) };
}
