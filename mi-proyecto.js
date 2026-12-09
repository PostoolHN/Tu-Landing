const codeForm = document.querySelector('#project-code-form');
const codeInput = codeForm.elements.code;
const codeToggle = document.querySelector('#toggle-project-code');
const recoveryEmail = document.querySelector('#project-recovery-email');

const incomingFolio = new URLSearchParams(location.search).get('folio')?.trim().toUpperCase();
if (/^TL-L\d{4,12}$/.test(incomingFolio || '')) codeForm.elements.folio.value = incomingFolio;
const submitButton = codeForm.querySelector('button[type="submit"]');
submitButton.disabled = !localOrderBackend;
if (!localOrderBackend) {
  document.querySelector('#project-code-status').textContent = 'El acceso está disponible en la vista conectada al servidor.';
}
codeToggle.addEventListener('click', () => {
  const showCode = codeInput.type === 'password';
  codeInput.type = showCode ? 'text' : 'password';
  const label = showCode ? 'Ocultar clave privada' : 'Mostrar clave privada';
  codeToggle.setAttribute('aria-label', label);
  codeToggle.title = label;
  document.querySelector('#project-code-eye-strike').setAttribute('visibility', showCode ? 'visible' : 'hidden');
});
codeForm.addEventListener('submit', async event => {
  event.preventDefault();
  if (!localOrderBackend) return;
  const status = document.querySelector('#project-code-status');
  const button = submitButton;
  button.disabled = true;
  status.textContent = 'Verificando el acceso…';
  try {
    const { url, challenge } = await localOrderRequest('/api/project/login', Object.fromEntries(new FormData(codeForm)));
    location.assign(url || '/proyecto-local#' + new URLSearchParams({ challenge }));
  } catch (error) {
    status.textContent = error.message || 'No pudimos verificar tu acceso. Intenta de nuevo.';
    const folio = codeForm.elements.folio.value.trim().toUpperCase();
    recoveryEmail.href = 'mailto:equipo@tulanding.mx?subject=' +
      encodeURIComponent('Ayuda con mi proyecto' + (/^TL-L\d{4,12}$/.test(folio) ? ' ' + folio : ''));
    button.disabled = false;
  }
});
