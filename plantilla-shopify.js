function excelZip(entries) {
  const encoder = new TextEncoder();
  const local = [];
  const directory = [];
  let offset = 0;
  let directorySize = 0;

  for (const [path, data] of entries) {
    const name = encoder.encode(path);
    let crc = 0xffffffff;
    for (const byte of data) {
      crc ^= byte;
      for (let bit = 0; bit < 8; bit++) crc = (crc >>> 1) ^ ((crc & 1) ? 0xedb88320 : 0);
    }
    crc = (crc ^ 0xffffffff) >>> 0;

    const header = new DataView(new ArrayBuffer(30));
    header.setUint32(0, 0x04034b50, true);
    header.setUint16(4, 20, true);
    header.setUint16(12, 33, true);
    header.setUint32(14, crc, true);
    header.setUint32(18, data.length, true);
    header.setUint32(22, data.length, true);
    header.setUint16(26, name.length, true);
    local.push(header.buffer, name, data);

    const record = new DataView(new ArrayBuffer(46));
    record.setUint32(0, 0x02014b50, true);
    record.setUint16(4, 20, true);
    record.setUint16(6, 20, true);
    record.setUint16(14, 33, true);
    record.setUint32(16, crc, true);
    record.setUint32(20, data.length, true);
    record.setUint32(24, data.length, true);
    record.setUint16(28, name.length, true);
    record.setUint32(42, offset, true);
    directory.push(record.buffer, name);
    offset += 30 + name.length + data.length;
    directorySize += 46 + name.length;
  }

  const end = new DataView(new ArrayBuffer(22));
  end.setUint32(0, 0x06054b50, true);
  end.setUint16(8, entries.length, true);
  end.setUint16(10, entries.length, true);
  end.setUint32(12, directorySize, true);
  end.setUint32(16, offset, true);
  return new Blob([...local, ...directory, end.buffer], {
    type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
  });
}

async function makeShopifyTemplate(optionNames, general = false) {
  const response = await fetch('formato-catalogo-shopify.xlsx');
  if (!response.ok) throw new Error('No pudimos cargar el formato base.');
  const file = new File([await response.blob()], 'formato-catalogo-shopify.xlsx');
  const archive = await readExcelArchive(file);
  const decoder = new TextDecoder();
  const encoder = new TextEncoder();
  const parser = new DOMParser();
  const serializer = new XMLSerializer();
  const entries = new Map(await Promise.all(archive.names.map(async name =>
    [name, new Uint8Array(await archive.read(name))])));
  const catalogPath = 'xl/worksheets/sheet1.xml';
  const guidePath = 'xl/worksheets/sheet2.xml';
  const catalog = parser.parseFromString(decoder.decode(entries.get(catalogPath)), 'application/xml');
  const guide = parser.parseFromString(decoder.decode(entries.get(guidePath)), 'application/xml');

  function columnLetter(index) {
    let letters = '';
    for (let column = index + 1; column > 0; column = Math.floor((column - 1) / 26)) {
      letters = String.fromCharCode(65 + (column - 1) % 26) + letters;
    }
    return letters;
  }
  const columns = catalogHeaders.flatMap((label, index) => {
    if (label === 'Nombre de opción') return [];
    if (label === 'Variante') return optionNames.map(name => ({ index, label: 'Variante: ' + name }));
    return [{ index, label }];
  });
  columns.push({ index: catalogHeaders.indexOf('Notas'), label: 'ID de producto', blank: true });
  const widths = catalog.querySelector('cols');
  const originalWidths = [...widths.children];
  widths.replaceChildren(...columns.map(({ index }, target) => {
    const column = originalWidths[index].cloneNode();
    column.setAttribute('min', target + 1);
    column.setAttribute('max', target + 1);
    return column;
  }));
  for (const row of catalog.querySelectorAll('sheetData row')) {
    const number = Number(row.getAttribute('r'));
    if (number < 5) continue;
    const originals = new Map([...row.children].map(cell => [cell.getAttribute('r'), cell]));
    row.replaceChildren(...columns.map(({ index, label, blank }, target) => {
      const cell = originals.get(columnLetter(index) + number).cloneNode(true);
      cell.setAttribute('r', columnLetter(target) + number);
      if (number === 5) cell.querySelector('t').textContent = label;
      else if (blank) {
        cell.removeAttribute('t');
        cell.replaceChildren();
      }
      return cell;
    }));
  }

  const lastColumn = columnLetter(columns.length - 1);
  const dimension = catalog.querySelector('dimension');
  dimension.setAttribute('ref', dimension.getAttribute('ref').replace(/:[A-Z]+/, ':' + lastColumn));
  for (const cell of catalog.querySelectorAll('mergeCell')) {
    cell.setAttribute('ref', cell.getAttribute('ref').replace(/:[A-Z]+/, ':' + lastColumn));
  }
  catalog.querySelector('c[r="A2"] t').textContent =
    'Indica producto, colección y precio. Repite el mismo ID de producto en sus variantes y usa otro ID si dos productos se llaman igual.';
  catalog.querySelector('c[r="A3"] t').textContent =
    'Completa hasta 10 productos y 3 colecciones para Shopify Inicial. Guarda el Excel y súbelo en Catálogo.';
  guide.querySelector('c[r="A5"] t').textContent = 'Columnas de variantes';
  guide.querySelector('c[r="B5"] t').textContent = general
    ? 'Renombra Opción 1, 2 o 3, conservando el prefijo «Variante:». Usa una fila por combinación y deja vacías las opciones que no apliquen.'
    : optionNames.length
    ? 'Escribe una combinación por fila. Completa las opciones que correspondan al producto (máximo tres por producto).'
    : 'La plantilla se preparó sin variantes. Si las necesitas, elígelas en el cotizador y vuelve a descargarla.';
  entries.set(catalogPath, encoder.encode(serializer.serializeToString(catalog)));
  entries.set(guidePath, encoder.encode(serializer.serializeToString(guide)));
  return excelZip([...entries]);
}
