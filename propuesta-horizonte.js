const project = demoProject();
const requestedWorkView = new URLSearchParams(location.search).get('vista') === 'trabajo';
const workView = Boolean(project && requestedWorkView);
const unavailableFolio = demoFolio && !project;
if (unavailableFolio) {
  const title = document.createElement('h1');
  title.textContent = 'No encontramos la propuesta de este folio';
  const guidance = document.createElement('p');
  guidance.textContent = requestedWorkView
    ? 'Abre el pedido desde el administrador y revisa si ya tiene un borrador guardado.'
    : 'Abre Mi proyecto con la liga de tu correo de confirmación para consultar la versión disponible.';
  document.querySelector('main').replaceChildren(title, guidance);
  const back = document.querySelector('.proposal-toolbar a');
  back.href = requestedWorkView ? 'admin.html' : 'mi-proyecto.html';
  back.textContent = requestedWorkView ? '← Abrir administrador' : '← Abrir Mi proyecto';
} else if (workView && /^TL-L\d+$/.test(project.folio)) {
  document.querySelector('main').hidden = true;
  location.replace('/seguimiento-local?' + new URLSearchParams({ folio: project.folio }) + '#draft-form');
} else if (project && !workView && (project.cancellation || !project.proposalSentAt && project.stage !== 'approved')) {
  document.querySelector('main').hidden = true;
  location.replace(demoCustomerProjectLink(project));
}
const proposal = JSON.parse(sessionStorage.getItem('tulanding:proposal-flow' + (project ? ':' + project.folio : '')) || '{}');
if (project) {
  document.querySelector('.proposal-toolbar a').href = demoProjectLink('revision-demo.html', project.folio);
}
if (workView) {
  const toolbar = document.querySelector('.proposal-toolbar');
  const back = toolbar.querySelector('a');
  back.href = demoProjectLink('admin.html', project.folio);
  back.textContent = '← Volver al pedido';
  toolbar.querySelector('span').textContent = project.folio + ' · ' + project.client + ' · Vista de trabajo de prueba';
}
const sampleUrl = new URL('propuesta-horizonte.html', location.href).href;
const versionUrl = workView ? project.workingVersionUrl || project.draftUrl || project.proposalUrl : project?.proposalUrl;
if (versionUrl && versionUrl !== sampleUrl) {
  const main = document.querySelector('main');
  const frame = document.createElement('iframe');
  frame.src = versionUrl;
  frame.title = 'Propuesta de ' + project.client;
  frame.className = 'hosted-proposal-frame';
  const direct = document.createElement('a');
  direct.href = versionUrl;
  direct.target = '_blank';
  direct.rel = 'noopener';
  direct.textContent = 'Abrir página en otra pestaña ↗';
  document.querySelector('.proposal-toolbar').append(direct);
  const guidance = document.createElement('p');
  guidance.className = 'help';
  guidance.textContent = 'Si la vista previa no carga aquí, usa «Abrir página en otra pestaña».';
  main.replaceChildren(guidance, frame);
}
if ((proposal.revised || project?.revisedReady || project?.publishedReviewRound) && document.querySelector('#proposal-headline')) {
  document.querySelector('#proposal-headline').textContent = 'Organiza tus procesos y trabaja mejor.';
}
