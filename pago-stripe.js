const paymentStatus = document.querySelector('#payment-status');
const projectLink = document.querySelector('#payment-project');
const refreshPayment = document.querySelector('#payment-refresh');
const receipt = new URLSearchParams(location.search).get('pedido') || '';
const paymentForm = document.querySelector('#payment-form');
const money = new Intl.NumberFormat('es-MX', { style: 'currency', currency: 'MXN', currencyDisplay: 'code' });
let checkout;
let confirming = false;
let checksRemaining = 8;

async function paymentRequest(endpoint) {
  const response = await fetch('/api/stripe-test/' + endpoint + '?' + new URLSearchParams({ pedido: receipt }));
  const payment = await response.json();
  if (!response.ok) throw new Error(payment.error || 'No pudimos consultar el pago de prueba.');
  return payment;
}

async function checkPayment() {
  confirming = true;
  refreshPayment.disabled = true;
  try {
    const payment = await paymentRequest('status');
    if (payment.status === 'paid') {
      document.querySelector('#payment-heading').textContent = 'Pago confirmado';
      document.querySelector('#payment-description').textContent = 'Tu pedido quedó registrado. En Mi proyecto puedes consultar su avance.';
      document.querySelector('#payment-title').textContent = 'Confirmación del pedido';
      document.querySelector('.payment-note').hidden = true;
      paymentStatus.textContent = payment.folio + ' · ' + payment.total + ' MXN';
      projectLink.href = '/proyecto-local#' + new URLSearchParams({ access: payment.access });
      projectLink.hidden = false;
      refreshPayment.hidden = true;
      return;
    }
    paymentStatus.textContent = 'Stripe todavía no confirma el pago. El pedido aparecerá cuando llegue la confirmación.';
    if (--checksRemaining > 0) setTimeout(checkPayment, 2500);
    else showRetry('Actualizar estado');
  } catch (error) {
    paymentStatus.textContent = error.message;
    showRetry('Actualizar estado');
  } finally {
    refreshPayment.disabled = false;
  }
}

function showRetry(label) {
  refreshPayment.textContent = label;
  refreshPayment.hidden = false;
}

function showOrderSections(sections) {
  const panel = document.querySelector('#payment-details');
  if (!sections?.length) return;
  document.querySelector('#payment-detail-sections').replaceChildren(...sections.map(([title, rows]) => {
    const group = document.createElement('details');
    const heading = document.createElement('summary');
    const list = document.createElement('dl');
    heading.textContent = title;
    for (const [label, value] of rows) {
      const row = document.createElement('div');
      const term = document.createElement('dt');
      const description = document.createElement('dd');
      term.textContent = label;
      description.textContent = value;
      row.append(term, description);
      list.append(row);
    }
    group.append(heading, list);
    return group;
  }));
  panel.hidden = false;
}

async function openPayment() {
  refreshPayment.hidden = true;
  paymentStatus.hidden = false;
  paymentStatus.textContent = 'Cargando el formulario de pago…';
  try {
    const session = await paymentRequest('session');
    document.querySelector('#payment-plan').textContent = session.plan;
    document.querySelector('#payment-subtotal').textContent = money.format(session.subtotal / 100);
    document.querySelector('#payment-tax').textContent = money.format(session.tax / 100);
    document.querySelector('#payment-total').textContent = money.format((session.subtotal + session.tax) / 100);
    showOrderSections(session.sections);
    document.querySelector('#payment-summary').hidden = false;
    if (session.plan === 'Shopify Inicial') document.querySelector('#payment-back').href = '/cotizar-shopify.html';
    if (session.status === 'confirmation') return checkPayment();
    if (typeof window.Stripe !== 'function') throw new Error('No pudimos cargar el formulario de tarjeta. Intenta de nuevo.');
    checkout = await window.Stripe(session.key, { locale: 'es' }).createEmbeddedCheckoutPage({
      clientSecret: session.clientSecret,
      onComplete: () => {
        checkout?.destroy();
        paymentForm.hidden = true;
        paymentStatus.hidden = false;
        paymentStatus.textContent = 'Confirmando tu pago…';
        checkPayment();
      },
    });
    checkout.mount(paymentForm);
    paymentStatus.hidden = true;
  } catch (error) {
    checkout?.destroy();
    checkout = undefined;
    paymentStatus.textContent = error.message;
    showRetry('Reintentar');
  }
}

refreshPayment.addEventListener('click', () => confirming ? checkPayment() : openPayment());
openPayment();
