const paymentStatus = document.querySelector('#payment-status');
const projectLink = document.querySelector('#payment-project');
const refreshPayment = document.querySelector('#payment-refresh');
const receipt = new URLSearchParams(location.search).get('pedido') || '';
let checksRemaining = 8;

async function checkPayment() {
  refreshPayment.disabled = true;
  try {
    const response = await fetch('/api/stripe-test/status?' + new URLSearchParams({ pedido: receipt }));
    if (!response.ok) throw new Error('No pudimos consultar el pago de prueba.');
    const payment = await response.json();
    if (payment.status === 'paid') {
      paymentStatus.textContent = 'Pago confirmado · ' + payment.folio + ' · ' + payment.total + ' MXN';
      projectLink.href = '/proyecto-local#' + new URLSearchParams({ access: payment.access });
      projectLink.hidden = false;
      refreshPayment.hidden = true;
      return;
    }
    paymentStatus.textContent = 'Stripe todavía no confirma el pago. El pedido aparecerá cuando llegue la confirmación.';
    if (--checksRemaining > 0) setTimeout(checkPayment, 2500);
  } catch (error) {
    paymentStatus.textContent = error.message;
  } finally {
    refreshPayment.disabled = false;
  }
}

refreshPayment.addEventListener('click', checkPayment);
checkPayment();
