const { readFile } = require('node:fs/promises');
const { join } = require('node:path');
const { printPdf } = require('./imprimir-pdf.cjs');

async function buildDeliveryGuidePdf({ folio, client, route, domain, supportUntil }) {
  const [html, css, logo] = await Promise.all([
    readFile(join(__dirname, 'guia-contenido-entrega.html'), 'utf8'),
    readFile(join(__dirname, 'guia-entrega.css'), 'utf8'),
    readFile(join(__dirname, 'tu-landing-branding/logos/tu-landing-enfasis.svg'), 'base64'),
  ]);
  const sections = { self: 'zip', assisted: 'publicacion-asistida', shopify: 'shopify' };
  const supportDate = supportUntil && new Intl.DateTimeFormat('es-MX', {
    dateStyle: 'long', timeZone: 'America/Mexico_City',
  }).format(new Date(supportUntil));
  return printPdf(html, async page => {
    await page.addStyleTag({ content: css });
    await page.evaluate(async ({ folio, client, route, domain, supportDate, section, logo }) => {
      const brand = document.querySelector('.guide-brand img');
      brand.src = 'data:image/svg+xml;base64,' + logo;
      await brand.decode();
      document.title = 'Guía de entrega · ' + folio;
      const order = document.getElementById('guide-order');
      order.textContent = [folio, client, domain].filter(Boolean).join(' · ');
      order.hidden = false;
      for (const id of ['zip', 'publicacion-asistida', 'shopify', 'landing']) {
        document.getElementById(id).hidden = id !== section && !(id === 'landing' && route !== 'shopify');
      }
      document.getElementById('antes-de-empezar').hidden = true;
      if (route === 'shopify') {
        document.querySelector('.guide-hero h1').textContent = 'Guía de tu tienda Shopify';
        document.getElementById('avisos-pendientes').hidden = true;
        document.getElementById('shopify').classList.add('shopify-print-guide');
      } else {
        document.querySelector('.guide-hero h1').textContent = 'Guía de tu landing';
        if (route === 'self') {
          const dns = document.getElementById('antes-de-empezar');
          dns.hidden = false;
          dns.querySelector('h2').textContent = 'Ayuda para conectar tu dominio';
          document.getElementById('zip').after(dns);
        }
      }
      if (supportDate) {
        document.querySelector('[aria-labelledby=delivery-guide-support] p').textContent =
          'Tu periodo de soporte termina el ' + supportDate + '. Consulta Mi proyecto para ver el plazo y enviar contenido pendiente.';
      }
      document.querySelector('[aria-labelledby="delivery-guide-support"] a[href^="mailto:"]').href =
        'mailto:equipo@tulanding.mx?subject=' + encodeURIComponent('Soporte de mi proyecto ' + folio);
    }, { folio, client, route, domain, supportDate, section: sections[route], logo });
  });
}

module.exports = { buildDeliveryGuidePdf };
