const { launch } = require('puppeteer-core');
const { cleanPdfMetadata } = require('./revision-entrega.cjs');

// The Starter instance shares Chromium's temporary files and memory across requests.
let printQueue = Promise.resolve();

function printPdf(html, prepare) {
  const job = printQueue.then(() => renderPdf(html, prepare));
  printQueue = job.catch(() => {});
  return job;
}

async function renderPdf(html, prepare) {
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
    return cleanPdfMetadata(pdf);
  } finally {
    await browser.close();
  }
}

module.exports = { printPdf };
