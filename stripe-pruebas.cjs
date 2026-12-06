const { createHmac, timingSafeEqual } = require('node:crypto');

function signedStripeEvent(raw, header, secret, now = Date.now()) {
  const parts = (header || '').split(',').map(value => value.trim());
  const timestamp = parts.find(value => /^t=\d+$/.test(value))?.slice(2);
  if (!timestamp || Math.abs(now / 1000 - Number(timestamp)) > 300) return null;
  const digest = createHmac('sha256', secret).update(timestamp + '.').update(raw).digest();
  if (!parts.some(value => /^v1=[a-f0-9]{64}$/i.test(value) &&
      timingSafeEqual(Buffer.from(value.slice(3), 'hex'), digest))) return null;
  try { return JSON.parse(raw.toString('utf8')); }
  catch { return null; }
}

async function createStripeTestSession({ key, intent, origin, quote, totalCents }, transport = fetch) {
  const params = new URLSearchParams({
    mode: 'payment',
    client_reference_id: intent,
    customer_email: quote.email,
    success_url: origin + '/pago-stripe.html?pedido=' + encodeURIComponent(intent),
    cancel_url: origin + (quote.plan === 'Shopify Inicial' ? '/cotizar-shopify.html' : '/index.html'),
    'line_items[0][price_data][currency]': 'mxn',
    'line_items[0][price_data][product_data][name]': 'Tu Landing · ' + quote.plan + ' (IVA incluido)',
    'line_items[0][price_data][unit_amount]': String(totalCents),
    'line_items[0][quantity]': '1',
  });
  const response = await transport('https://api.stripe.com/v1/checkout/sessions', {
    method: 'POST',
    headers: { Authorization: 'Bearer ' + key, 'Idempotency-Key': 'tulanding-qa/' + intent },
    body: params,
    signal: AbortSignal.timeout(12000),
  });
  const session = response.ok ? await response.json() : null;
  if (!session?.id?.startsWith('cs_test_') || !session.url ||
      !session.url.startsWith('https://checkout.stripe.com/')) {
    throw Object.assign(new Error('No se pudo abrir Stripe en modo de prueba.'), { status: 502 });
  }
  return session;
}

module.exports = { signedStripeEvent, createStripeTestSession };
