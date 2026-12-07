const { inflateSync } = require('node:zlib');

const toolReference = /\b(?:chat[\s_-]*gpt|codex|open[\s_-]*ai|dall[\s·_-]*e|anthropic|midjourney|copilot|figma|canva|puppeteer|chromium|skia\/pdf)\b/i;
const generationCredit = /\b(?:generated|created|built|powered|generad[oa]|cread[oa]|hech[oa])\s+(?:by|with|con|por)\s+(?:an?\s+|una?\s+)?(?:ai|ia|inteligencia artificial|artificial intelligence)\b/i;

function hasReference(text) {
  const decoded = text.normalize('NFKC')
    .replace(/&#(x[\da-f]+|\d+);/gi, (_, value) =>
      String.fromCharCode(value[0].toLowerCase() === 'x' ? parseInt(value.slice(1), 16) : Number(value)))
    .replace(/%([\da-f]{2})/gi, (_, value) => String.fromCharCode(parseInt(value, 16)))
    .replace(/\u0000/g, '');
  return toolReference.test(decoded) || generationCredit.test(decoded);
}

function compressedTextHasReference(bytes) {
  try {
    return hasReference(inflateSync(bytes, { maxOutputLength: 4 * 1024 * 1024 }).toString('utf8'));
  } catch {
    return false;
  }
}

function fileHasReference({ name, content }) {
  const bytes = Buffer.from(content, 'base64');
  const raw = bytes.toString('utf8');
  if (hasReference(name) || hasReference(raw)) return true;
  if (/\.pdf$/i.test(name)) {
    const binary = bytes.toString('latin1');
    const streams = binary.matchAll(/\/FlateDecode[^>]{0,256}>>\s*stream\r?\n([\s\S]*?)\r?\nendstream/g);
    for (const [, stream] of streams) {
      if (compressedTextHasReference(Buffer.from(stream, 'latin1'))) return true;
    }
  }
  if (/\.png$/i.test(name)) {
    for (let offset = 8; offset + 12 <= bytes.length;) {
      const size = bytes.readUInt32BE(offset);
      const end = offset + 12 + size;
      if (end > bytes.length) break;
      const chunk = bytes.subarray(offset + 8, end - 4);
      const type = bytes.toString('ascii', offset + 4, offset + 8);
      const keyEnd = chunk.indexOf(0);
      if (type === 'zTXt' && keyEnd >= 0 && compressedTextHasReference(chunk.subarray(keyEnd + 2))) return true;
      if (type === 'iTXt' && keyEnd >= 0 && chunk[keyEnd + 1] === 1) {
        const languageEnd = chunk.indexOf(0, keyEnd + 3);
        const translationEnd = languageEnd < 0 ? -1 : chunk.indexOf(0, languageEnd + 1);
        if (translationEnd >= 0 && compressedTextHasReference(chunk.subarray(translationEnd + 1))) return true;
      }
      offset = end;
    }
  }
  return false;
}

function flaggedDeliveryAssets(html, files) {
  const source = html || '';
  const embeddedFiles = source.matchAll(/data:image\/(svg\+xml|png|jpeg|webp);base64,([a-z\d+/]+={0,2})/gi);
  const extensions = { 'svg+xml': 'svg', png: 'png', jpeg: 'jpg', webp: 'webp' };
  const flaggedHtml = hasReference(source) || Array.from(embeddedFiles).some(([, format, content]) =>
    fileHasReference({ name: 'imagen.' + extensions[format.toLowerCase()], content }));
  return [...(flaggedHtml ? ['HTML de la página'] : []),
    ...files.filter(fileHasReference).map(file => file.name)];
}

function cleanProjectHtml(html) {
  // Consume raw-text elements and quoted attributes whole so strings in scripts
  // and attributes are never rewritten as if they were HTML comments.
  return html.replace(/<(script|style|textarea|title)\b(?:[^"'<>]|"[^"]*"|'[^']*')*>[\s\S]*?(?:<\/\1\s*>|$)|<!--[\s\S]*?-->|<(?:[^"'<>]|"[^"]*"|'[^']*')*>/gi,
    (token, rawText) => {
      if (rawText || !hasReference(token)) return token;
      if (token.startsWith('<!--')) return '';
      if (/^<meta\b/i.test(token)
          && /\sname\s*=\s*(?:"(?:generator|author|creator|producer)"|'(?:generator|author|creator|producer)'|(?:generator|author|creator|producer)(?=[\s/>]))/i.test(token)) return '';
      return token;
    });
}

function cleanPdfMetadata(bytes) {
  return Buffer.from(bytes.toString('latin1').replace(
    /(\/(?:Producer|Creator|Author)\s*)(\((?:\\.|[^()\\])*\)|<[\da-f\s]+>)/gi,
    (entry, key, value) => {
      const inner = value.slice(1, -1);
      const text = value[0] === '<' ? Buffer.from(inner.replace(/\s/g, ''), 'hex').toString('latin1') : inner;
      if (!hasReference(text)) return entry;
      // Keep the original byte offsets and use a valid empty literal string.
      const brand = key.trim() === '/Producer' && inner.length >= 10 ? 'Tu Landing' : '';
      return key + '(' + brand.padEnd(inner.length) + ')';
    },
  ), 'latin1');
}

function cleanDeliveryFilename(name, index) {
  if (!hasReference(name)) return name;
  const extension = /\.[a-z]+$/i.exec(name)?.[0] || '';
  return /\.pdf$/i.test(extension) ? 'Propuestas.pdf' : 'Logo-' + (index + 1) + extension;
}

function cleanDeliveryFile(file, index) {
  const name = cleanDeliveryFilename(file.name, index);
  let bytes = Buffer.from(file.content, 'base64');
  if (/\.pdf$/i.test(name)) bytes = cleanPdfMetadata(bytes);
  if (/\.svg$/i.test(name)) {
    bytes = Buffer.from(bytes.toString('utf8').replace(/<!--[\s\S]*?-->|<metadata\b[^>]*>[\s\S]*?<\/metadata\s*>/gi,
      value => hasReference(value) ? '' : value));
  }
  return { ...file, name, content: bytes.toString('base64') };
}

module.exports = { flaggedDeliveryAssets, cleanProjectHtml, cleanDeliveryFile, cleanDeliveryFilename, cleanPdfMetadata };
