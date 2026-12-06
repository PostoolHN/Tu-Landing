const checkoutPreview = document.querySelector('#checkout-preview');

const billingPage = document.querySelector('#billing-page-form');
const billingMount = billingPage || checkoutPreview.querySelector('form[method="dialog"]');
billingMount.insertAdjacentHTML(billingPage ? 'beforeend' : 'beforebegin', `
  <details class="billing-demo" ${billingPage ? 'open' : ''}>
    <summary>Probar la solicitud de factura</summary>
    <p class="help">Simulación posterior al pago. Usa solo datos de ejemplo.</p>
    <form id="billing-demo-form">
      <label class="field">RFC<input name="rfc" required minlength="12" maxlength="13" autocapitalize="characters"></label>
      <label class="field">Nombre o razón social<input name="name" required maxlength="254"></label>
      <label class="field">Código postal fiscal<input name="postalCode" required inputmode="numeric" pattern="[0-9]{5}" maxlength="5"></label>
      <label class="field">Régimen fiscal<input name="regime" required maxlength="80"></label>
      <label class="field">Uso del CFDI<input name="usage" required maxlength="80"></label>
      <label class="field">Correo para recibir la factura (opcional)<input name="email" type="email"></label>
      <button type="submit">Solicitar factura de prueba</button>
    </form>
    <p class="help" id="billing-demo-result" role="status"></p>
  </details>
`);

const billingForm = document.querySelector('#billing-demo-form');
const billingResult = document.querySelector('#billing-demo-result');
billingForm.addEventListener('submit', event => {
  event.preventDefault();
  billingForm.reset();
  billingResult.textContent = 'Solicitud simulada. En producción, tu factura se asociará al pedido y podrás descargar el XML y el PDF desde el enlace de confirmación.';
});

checkoutPreview?.addEventListener('close', () => {
  billingForm.reset();
  billingResult.textContent = '';
  checkoutPreview.querySelector('.billing-demo').open = false;
});
