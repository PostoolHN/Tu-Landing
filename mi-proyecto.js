const accessForm = document.querySelector('#open-project');
const accessStatus = document.querySelector('#project-access-status');
const projectPages = new Set(['revision-demo.html', 'propuesta-horizonte.html', 'correo-entrega.html', 'subir-material.html']);
const accessInput = accessForm.elements.accessLink;
const codeForm = document.querySelector('#project-code-form');
const codeInput = codeForm.elements.code;
const codeToggle = document.querySelector('#toggle-project-code');
const recoveryEmail = document.querySelector('#project-recovery-email');

codeForm.hidden = !localOrderBackend;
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
  const status = document.querySelector('#project-code-status');
  const button = codeForm.querySelector('button');
  button.disabled = true;
  status.textContent = 'Verificando el acceso…';
  try {
    const { url } = await localOrderRequest('/api/project/login', Object.fromEntries(new FormData(codeForm)));
    location.assign(url);
  } catch (error) {
    status.textContent = error.message || 'No pudimos verificar tu acceso. Intenta de nuevo.';
    const folio = codeForm.elements.folio.value.trim().toUpperCase();
    recoveryEmail.href = 'mailto:equipo@tulanding.mx?subject=' +
      encodeURIComponent('Ayuda con mi proyecto' + (/^TL-L\d{4,12}$/.test(folio) ? ' ' + folio : ''));
    button.disabled = false;
  }
});

function showAccessError(message) {
  accessStatus.textContent = message;
  accessInput.setAttribute('aria-invalid', 'true');
  accessInput.focus();
}

accessInput.addEventListener('input', () => {
  accessInput.removeAttribute('aria-invalid');
  accessStatus.textContent = '';
});

accessForm.addEventListener('submit', event => {
  event.preventDefault();
  const input = accessForm.elements.accessLink;
  try {
    const link = new URL(input.value.trim());
    const directory = new URL('./', location.href);
    const page = link.pathname.slice(directory.pathname.length);
    const isProjectLink = link.pathname === '/proyecto-local';
    const isPublishedPreview = link.pathname === '/api/project/workflow/preview';
    const entry = new URLSearchParams(link.hash.slice(1));
    if (localOrderBackend && link.origin === directory.origin && (isProjectLink || isPublishedPreview)
      && (link.searchParams.get('access') || (isProjectLink && (entry.get('access') || link.searchParams.get('folio'))))
      && !link.username && !link.password) {
      location.assign(isPublishedPreview
        ? projectEntryLink(link.searchParams.get('access'))
        : link.href);
      return;
    }
    if (link.origin !== directory.origin || !link.pathname.startsWith(directory.pathname) || !projectPages.has(page)
      || !link.searchParams.get('folio') || link.searchParams.has('vista') || link.username || link.password) {
      throw new Error('Liga de proyecto inválida');
    }
    const project = readDemoProjects().projects.find(item => item.folio === link.searchParams.get('folio') && hasProjectWorkflow(item));
    if (!project) {
      showAccessError('Ese pedido de prueba no está disponible en este navegador. Si necesitas recuperar tu liga, escríbenos con tu folio.');
      return;
    }
    if (project.customerAccessKey && link.searchParams.get('acceso') !== project.customerAccessKey) {
      throw new Error('Falta la clave de la liga');
    }
    location.assign(demoCustomerProjectLink(project));
  } catch {
    showAccessError('Pega la liga completa del botón que recibiste en el correo de tu proyecto.');
  }
});
