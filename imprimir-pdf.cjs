const { launch } = require('puppeteer-core');

async function printPdf(html, prepare) {
  const chromium = process.platform === 'linux' ? (await import('@sparticuz/chromium')).default : null;
  const executablePath = process.env.TULANDING_CHROME_PATH || (chromium
    ? await chromium.executablePath()
    : 'C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe');
  const browser = await launch({ executablePath, args: chromium?.args || [], headless: true, timeout: 15000 });
  try {
    const page = await browser.newPage();
    await page.setRequestInterception(true);
    page.on('request', request => request.url().startsWith('data:') ? request.continue() : request.abort());
    await page.setContent(html, { waitUntil: 'load', timeout: 10000 });
    await prepare(page);
    const pdf = Buffer.from(await page.pdf({ printBackground: true, preferCSSPageSize: true, timeout: 10000 }));
    // Preserve byte offsets in the PDF cross-reference table.
    return Buffer.from(pdf.toString('latin1').replace(
      /(\/(?:Producer|Creator)\s*\()(Skia\/PDF[^()\r\n]*|Chromium)(\))/g,
      (_, prefix, value, suffix) => prefix + (value.length < 'Tu Landing'.length
        ? ' '.repeat(value.length) : 'Tu Landing'.padEnd(value.length)) + suffix,
    ), 'latin1');
  } finally {
    await browser.close();
  }
}

module.exports = { printPdf };
