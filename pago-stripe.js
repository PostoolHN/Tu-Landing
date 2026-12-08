const paymentStatus = document.querySelector('#payment-status');
const projectLink = document.querySelector('#payment-project');
const refreshPayment = document.querySelector('#payment-refresh');
const receipt = new URLSearchParams(location.search).get('pedido') || '';
const paymentForm = document.querySelector('#payment-form');
const instructions = document.querySelector('#payment-instructions');
const money = new Intl.NumberFormat('es-MX', { style: 'currency', currency: 'MXN', currencyDisplay: 'code' });
const landingBenefits = 'Diseño adaptable a celular y computadora, bloque de contacto y una ronda de ajustes.';
const planSummary = new Map([
  ['Esencial', {
    name: 'Tu Landing Esencial', proposalWindow: '4 a 5 días hábiles',
    benefits: ['Hasta 5 secciones, incluida la portada.', 'Diseño con tu dominio, logo y paleta ya definidos.', landingBenefits],
  }],
  ['Completa', {
    name: 'Tu Landing Completa', proposalWindow: '6 a 7 días hábiles',
    benefits: ['Hasta 8 secciones, incluida la portada.', 'Ideas de dominio, concepto de logo o propuesta de paleta, según lo que necesites.', landingBenefits],
  }],
  ['Shopify Inicial', {
    name: 'Shopify Inicial', proposalWindow: '7 a 14 días hábiles',
    benefits: ['Tienda nueva con un tema adaptado a tu marca.', 'Hasta 10 productos y 3 colecciones, pagos estándar y envíos nacionales o recogida local. Podemos considerar una integración compatible y te avisaremos en la primera propuesta si queda fuera del alcance.', 'Dos rondas de ajustes, accesos y guía de catálogo.'],
  }],
]);
let checkout;
let confirming = false;
let speiPending = false;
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
      document.querySelector('#payment-description').textContent = 'Tu pedido quedó registrado. Con la confirmación del pago iniciamos la preparación de tu primera propuesta y empieza a correr el plazo de entrega indicado. Consulta el avance en Mi proyecto.';
      document.querySelector('#payment-title').textContent = 'Confirmación del pedido';
      document.querySelector('.payment-note').hidden = true;
      paymentStatus.textContent = payment.folio + ' · ' + payment.total + ' MXN';
      projectLink.href = '/proyecto-local#' + new URLSearchParams({ access: payment.access });
      projectLink.hidden = false;
      instructions.hidden = true;
      refreshPayment.hidden = true;
      return;
    }
    if (speiPending) {
      document.querySelector('.payment-note').textContent = 'Esta transferencia se simula en Stripe Sandbox. No envíes dinero.';
      document.querySelector('#payment-heading').textContent = 'Transferencia pendiente';
      document.querySelector('#payment-title').textContent = 'Esperamos la confirmación de tu pago';
      document.querySelector('#payment-description').textContent = 'Cuando Stripe confirme el abono completo, te enviaremos el folio y el acceso a Mi proyecto por correo.';
      paymentStatus.textContent = 'Puedes cerrar esta ventana. El plazo de tu primera propuesta comienza al confirmarse el pago.';
    } else {
      paymentStatus.textContent = 'Stripe todavía no confirma el pago. El pedido aparecerá cuando llegue la confirmación.';
    }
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

function showPackage(plan) {
  const summary = planSummary.get(plan);
  document.querySelector('#payment-summary-title').textContent = summary?.name || plan;
  document.querySelector('#payment-proposal-window').textContent = summary
    ? 'Primera propuesta en ' + summary.proposalWindow : '';
  document.querySelector('#payment-benefits').replaceChildren(...(summary?.benefits || []).map(benefit => {
    const item = document.createElement('li');
    item.textContent = benefit;
    return item;
  }));
}

async function openPayment() {
  refreshPayment.hidden = true;
  paymentStatus.hidden = false;
  paymentStatus.textContent = 'Cargando el formulario de pago…';
  try {
    const session = await paymentRequest('session');
    showPackage(session.plan);
    document.querySelector('#payment-subtotal').textContent = money.format(session.subtotal / 100);
    document.querySelector('#payment-tax').textContent = money.format(session.tax / 100);
    document.querySelector('#payment-total').textContent = money.format((session.subtotal + session.tax) / 100);
    document.querySelector('#payment-summary').hidden = false;
    if (session.plan === 'Shopify Inicial') document.querySelector('#payment-back').href = '/cotizar-shopify.html';
    if (session.status === 'confirmation') {
      speiPending = session.speiPending === true;
      if (session.instructionsUrl) {
        instructions.href = session.instructionsUrl;
        instructions.hidden = false;
      }
      return checkPayment();
    }
    if (session.speiAvailable) {
      document.querySelector('#payment-title').textContent = 'Tarjeta o transferencia SPEI';
      document.querySelector('#payment-description').textContent = 'Revisa el total y elige cómo pagar. Tu pedido se registra cuando se confirma el pago.';
      document.querySelector('.payment-note').textContent = 'Usa datos de prueba. Esta sesión no mueve dinero real.';
    }
    if (typeof window.Stripe !== 'function') throw new Error('No pudimos cargar el formulario de tarjeta. Intenta de nuevo.');
    checkout = await window.Stripe(session.key, { locale: 'es' }).createEmbeddedCheckoutPage({
      clientSecret: session.clientSecret,
      onComplete: () => {
        checkout?.destroy();
        paymentForm.hidden = true;
        paymentStatus.hidden = false;
        openPayment();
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
