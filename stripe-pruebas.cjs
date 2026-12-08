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

async function createStripeTestSession({ key, intent, quote, totalCents, spei = false, origin }, transport = fetch) {
  if (!/^sk_test_/.test(key || '')) throw new Error('Se requiere una clave de Stripe Sandbox.');
  const params = new URLSearchParams({
    mode: 'payment',
    ui_mode: 'embedded_page',
    redirect_on_completion: 'never',
    'payment_method_types[0]': 'card',
    'branding_settings[display_name]': 'Tu Landing',
    'branding_settings[button_color]': '#4637F0',
    client_reference_id: intent,
    customer_email: quote.email,
    'line_items[0][price_data][currency]': 'mxn',
    'line_items[0][price_data][product_data][name]': 'Tu Landing · ' + quote.plan + ' (IVA incluido)',
    'line_items[0][price_data][unit_amount]': String(totalCents),
    'line_items[0][quantity]': '1',
  });
  if (spei) {
    const customerResponse = await transport('https://api.stripe.com/v1/customers', {
      method: 'POST',
      headers: { Authorization: 'Bearer ' + key, 'Idempotency-Key': 'tulanding-spei-customer/' + intent },
      body: new URLSearchParams({ email: quote.email, name: quote.client || quote.email, 'address[country]': 'MX' }),
      signal: AbortSignal.timeout(12000),
    });
    const customer = customerResponse.ok ? await customerResponse.json() : null;
    if (!customer?.id?.startsWith('cus_') || customer.livemode !== false) {
      throw Object.assign(new Error('No se pudo preparar la transferencia en Stripe Sandbox.'), { status: 502 });
    }
    params.delete('customer_email');
    params.set('customer', customer.id);
    params.set('payment_method_types[1]', 'customer_balance');
    params.set('payment_method_options[customer_balance][funding_type]', 'bank_transfer');
    params.set('payment_method_options[customer_balance][bank_transfer][type]', 'mx_bank_transfer');
    params.set('redirect_on_completion', 'if_required');
    params.set('return_url', new URL('/pago-stripe.html?pedido=' + encodeURIComponent(intent), origin).href);
    params.set('metadata[tulanding_payment_options]', 'spei');
  }
  const response = await transport('https://api.stripe.com/v1/checkout/sessions', {
    method: 'POST',
    headers: { Authorization: 'Bearer ' + key, 'Stripe-Version': '2026-03-25.dahlia', 'Idempotency-Key': 'tulanding-embedded-qa/' + intent + (spei ? '/spei' : '') },
    body: params,
    signal: AbortSignal.timeout(12000),
  });
  const session = response.ok ? await response.json() : null;
  if (!session?.id?.startsWith('cs_test_') || !session.client_secret?.startsWith(session.id + '_secret_')) {
    throw Object.assign(new Error('No se pudo abrir Stripe en modo de prueba.'), { status: 502 });
  }
  return session;
}

async function retrieveStripeTestSession(key, id, transport = fetch) {
  const url = new URL('https://api.stripe.com/v1/checkout/sessions/' + encodeURIComponent(id));
  url.searchParams.append('expand[]', 'payment_intent');
  const response = await transport(url.href, {
    headers: { Authorization: 'Bearer ' + key, 'Stripe-Version': '2026-03-25.dahlia' },
    signal: AbortSignal.timeout(12000),
  });
  const session = response.ok ? await response.json() : null;
  if (!session || session.id !== id || session.livemode !== false || session.ui_mode !== 'embedded_page') {
    throw Object.assign(new Error('No se pudo cargar el formulario de pago. Intenta de nuevo.'), { status: 502 });
  }
  return session;
}

module.exports = { signedStripeEvent, createStripeTestSession, retrieveStripeTestSession };
