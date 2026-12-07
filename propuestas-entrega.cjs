const sections = {
  logo: 'Concepto de logo',
  palette: 'Paleta de colores',
  domain: 'Ideas de dominio',
};

function wrap(text, limit = 48) {
  const segments = new RegExp(`.{1,${limit}}(?:\\s|$)|.{1,${limit}}`, 'gu');
  return text.split(/\r?\n/).flatMap(line =>
    line.trim().match(segments)?.map(part => part.trim()) || ['']);
}

function pdfText(text) {
  const friendly = text.replace(/[‘’]/g, "'").replace(/[“”]/g, '"').replace(/[–—]/g, '-');
  return Buffer.from(friendly.replace(/[^\x20-\x7e\xa0-\xff]/gu, '?'), 'latin1').toString('hex');
}

function buildProposalsPdf({ folio, client, version, proposals }) {
  const lines = [
    ...wrap(client, 35).map(text => ({ text, size: 15, bold: true })),
    { text: folio + '  |  Versión aprobada ' + version, size: 11 },
  ];
  for (const [key, title] of Object.entries(sections)) {
    if (!proposals[key]) continue;
    lines.push({ text: '', size: 11 }, { text: title, size: 14, bold: true },
      ...wrap(proposals[key]).map(text => ({ text, size: 11 })));
  }
  if (proposals.logo) {
    lines.push({ text: '', size: 11 },
      ...wrap('Los archivos del logo se entregan aparte en Mi proyecto y dentro del ZIP cuando corresponda.')
        .map(text => ({ text, size: 11 })));
  }
  const objects = [
    '<< /Type /Catalog /Pages 2 0 R >>', '',
    '<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica /Encoding /WinAnsiEncoding >>',
    '<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica-Bold /Encoding /WinAnsiEncoding >>',
  ];
  const pages = [];
  const draw = (text, x, y, size, bold = false) =>
    `BT /${bold ? 'F2' : 'F1'} ${size} Tf ${x} ${y} Td <${pdfText(text)}> Tj ET\n`;
  const linesPerPage = 31;
  for (let start = 0; start < lines.length; start += linesPerPage) {
    const number = pages.length + 1;
    const pageId = objects.length + 1;
    pages.push(pageId + ' 0 R');
    const stream = '0.22 0.15 0.77 rg\n' + draw('tu landing.', 48, 790, 21, true) +
      '0.10 0.13 0.23 rg\n' + draw('Propuestas de entrega', 48, 744, 25, true) +
      lines.slice(start, start + linesPerPage).map(({ text, size, bold }, index) =>
        draw(text, 48, 702 - index * 20, size, bold)).join('') +
      '0.22 0.15 0.77 rg\n' + draw('Equipo de tu landing.   |   ' + number, 48, 44, 10, true);
    objects.push(`<< /Type /Page /Parent 2 0 R /MediaBox [0 0 595 842] /Resources << /Font << /F1 3 0 R /F2 4 0 R >> >> /Contents ${pageId + 1} 0 R >>`,
      `<< /Length ${Buffer.byteLength(stream)} >>\nstream\n${stream}endstream`);
  }
  objects[1] = `<< /Type /Pages /Count ${pages.length} /Kids [${pages.join(' ')}] >>`;
  let document = '%PDF-1.4\n';
  const offsets = objects.map((object, index) => {
    const offset = Buffer.byteLength(document);
    document += `${index + 1} 0 obj\n${object}\nendobj\n`;
    return String(offset).padStart(10, '0') + ' 00000 n \n';
  });
  const xref = Buffer.byteLength(document);
  document += `xref\n0 ${objects.length + 1}\n0000000000 65535 f \n${offsets.join('')}trailer\n<< /Size ${objects.length + 1} /Root 1 0 R >>\nstartxref\n${xref}\n%%EOF\n`;
  return Buffer.from(document);
}

module.exports = { buildProposalsPdf, sections };
