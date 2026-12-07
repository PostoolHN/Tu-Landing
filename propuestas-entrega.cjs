const { readFile } = require('node:fs/promises');
const { join } = require('node:path');
const { launch } = require('puppeteer-core');

const logoTypes = { png: 'image/png', svg: 'image/svg+xml', jpg: 'image/jpeg', jpeg: 'image/jpeg', webp: 'image/webp' };

async function buildProposalsPdf({ folio, client, version, proposals, logos = [] }) {
  const template = await readFile(join(__dirname, 'plantilla-editable-entrega-tu-landing.html'), 'utf8');
  const chromium = process.platform === 'linux' ? (await import('@sparticuz/chromium')).default : null;
  const executablePath = process.env.TULANDING_CHROME_PATH || (chromium
    ? await chromium.executablePath()
    : 'C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe');
  const browser = await launch({ executablePath, args: chromium?.args || [], headless: true, timeout: 15000 });
  try {
    const page = await browser.newPage();
    await page.setRequestInterception(true);
    page.on('request', request => request.url().startsWith('data:') ? request.continue() : request.abort());
    await page.setContent(template, { waitUntil: 'load', timeout: 10000 });
    const isInverse = ({ name }) => /invert|negativ|dark|oscuro/i.test(name);
    const primary = logos.find(file => !isInverse(file)) || logos[0];
    const inverse = logos.find(file => file !== primary && isInverse(file));
    const images = [primary, inverse].filter(Boolean).map(({ name, content }) =>
      'data:' + logoTypes[name.split('.').at(-1).toLowerCase()] + ';base64,' + content);
    const palette = (proposals.palette || '').split('\n').flatMap(line => {
      const color = line.match(/#[\da-f]{6}\b/i)?.[0];
      if (!color) return [];
      const [name, use] = line.split(color).map(part => part.trim().replace(/^[\s:·–—-]+|[\s:·–—-]+$/g, ''));
      return [{ name, color: color.toUpperCase(), use }];
    });
    await page.addStyleTag({ content: '.desc{white-space:pre-wrap;overflow-wrap:anywhere}.address{overflow-wrap:anywhere}.swatch small{overflow-wrap:anywhere}' });
    await page.evaluate(async ({ folio, client, version, proposals, images, palette }) => {
      const sections = { logo: proposals.logo, paleta: proposals.palette, dominio: proposals.domain };
      for (const checkbox of document.querySelectorAll('#editor input[type=checkbox]')) {
        checkbox.checked = Boolean(sections[checkbox.value]);
        checkbox.dispatchEvent(new Event('change'));
      }
      document.querySelector('[aria-label="Nombre del proyecto"]').textContent = client;
      document.querySelector('footer span:last-child').textContent = folio + ' · Versión aprobada ' + version;
      if (proposals.logo) {
        const primary = document.getElementById('primary-logo');
        primary.src = images[0];
        await primary.decode();
        primary.hidden = false;
        document.querySelector('.upload-note').hidden = true;
        if (images[1]) {
          const inverse = document.getElementById('inverse-logo');
          inverse.src = images[1];
          await inverse.decode();
          document.getElementById('inverse-card').hidden = false;
          document.querySelector('.logos').classList.add('has-inverse');
        }
        document.querySelector('#logo .desc').textContent = proposals.logo;
      }
      if (proposals.palette) {
        const swatches = [...document.querySelectorAll('#paleta .swatch')];
        swatches.forEach((swatch, index) => {
          const item = palette[index];
          swatch.hidden = !item;
          if (!item) return;
          swatch.style.setProperty('--fill', item.color);
          swatch.querySelector('b').textContent = item.name || 'Color ' + (index + 1);
          swatch.querySelector('.hex').textContent = item.color;
          swatch.querySelector('small').textContent = item.use;
        });
        if (palette.length > swatches.length || palette.length !== proposals.palette.split('\n').filter(line => line.trim()).length) {
          const notes = document.createElement('p');
          notes.className = 'desc';
          notes.textContent = proposals.palette;
          document.getElementById('paleta').append(notes);
        }
      }
      if (proposals.domain) {
        const [domain, ...notes] = proposals.domain.split('\n').map(line => line.trim()).filter(Boolean);
        document.querySelector('#dominio .address b').textContent = domain;
        document.querySelector('#dominio .desc').textContent = notes.join('\n');
        document.querySelectorAll('#dominio .desc')[1].textContent =
          'Confirma la disponibilidad y el precio de renovación con tu proveedor antes de registrar el dominio.';
      }
      document.querySelectorAll('[contenteditable]').forEach(field => field.removeAttribute('contenteditable'));
    }, { folio, client, version, proposals, images, palette });
    return Buffer.from(await page.pdf({ printBackground: true, preferCSSPageSize: true, timeout: 10000 }));
  } finally {
    await browser.close();
  }
}

module.exports = { buildProposalsPdf };
