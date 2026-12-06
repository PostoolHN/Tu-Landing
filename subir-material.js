const upload = document.querySelector('#material-upload');
const uploadStatus = document.querySelector('#material-upload-status');
const uploadButton = upload.querySelector('button');
const requestId = new URLSearchParams(location.search).get('solicitud');
const generalId = new URLSearchParams(location.search).get('carga');
const supportId = new URLSearchParams(location.search).get('soporte');
const multipleFiles = Boolean(generalId || supportId);
const materialProject = demoProject();
const input = upload.elements.replacement;
const acceptedExtensions = ['svg', 'png', 'jpg', 'jpeg', 'webp', 'pdf', 'doc', 'docx', 'txt', 'xlsx', 'csv', 'zip'];
input.accept = acceptedExtensions.map(extension => '.' + extension).join(',');
const notes = upload.elements.notes;
if (multipleFiles) {
  input.multiple = true;
  notes.disabled = false;
  document.querySelector('#material-notes-field').hidden = false;
  document.querySelector('#material-upload-title').textContent = supportId ? 'Sube el contenido pendiente de tu entrega' : 'Comparte el contenido de tu proyecto';
  document.querySelector('#material-file-label').textContent = 'Archivos del proyecto';
  uploadButton.textContent = 'Enviar mis materiales';
}

function renderUpload(project) {
  const request = supportId ? project?.supportMaterials : generalId ? project?.generalMaterials : project?.materialRequest;
  const available = request && request.id === (supportId || generalId || requestId);
  const withinSupport = supportId && projectSupportIsOpen(project);
  upload.hidden = !available || Boolean(project?.cancellation) || (supportId ? !withinSupport : project.delivered || (generalId ? !hasPendingGeneralMaterials(project) : request.status !== 'pending'));
  if (!available) {
    uploadStatus.textContent = 'Abre el enlace de la solicitud vigente desde el correo de tu pedido.';
    return;
  }
  document.querySelector('#material-order').textContent = project.folio + ' · ' + (multipleFiles ? project.client : request.description);
  document.querySelector('#material-reason').textContent = supportId
    ? 'Comparte los documentos o el contenido pendiente que ya estaba incluido en tu pedido. Indica dónde debe ir cada archivo para que podamos incorporarlo.'
    : generalId
    ? 'Sube aquí tu logo, fotos, textos, documentos o cualquier otro material que quieras que usemos. Puedes seleccionar varios archivos y dejarnos indicaciones en el mismo envío.'
    : request.reason;
  const review = document.querySelector('#material-return-review');
  review.hidden = project.stage === 'new';
  if (!review.hidden) review.href = demoProjectLink('revision-demo.html', project.folio);
  uploadStatus.textContent = project.cancellation ? 'Este pedido tiene una cancelación registrada.' : supportId
    ? (!withinSupport ? 'Terminó el plazo de soporte. Puedes incorporar tus archivos siguiendo la guía de entrega.' : request.submissions?.length ? 'Recibimos tus archivos. Puedes enviar más mientras el plazo siga abierto.' : '')
    : request.status === 'received' ? (generalId ? 'Recibimos tus materiales. Ya están disponibles en tu pedido.' : 'Archivo recibido: ' + request.receivedName)
    : generalId && !hasPendingGeneralMaterials(project) ? 'Tu Landing ya confirmó que tiene los materiales completos para este pedido.'
    : request.status === 'cancelled' ? 'Tu Landing canceló esta solicitud. Si recibiste otra, usa el enlace del correo más reciente.'
    : project.delivered ? 'Este pedido ya se cerró.' : '';
}

upload.addEventListener('submit', async event => {
  event.preventDefault();
  const files = [...input.files];
  const validFiles = files.length && files.every(file => file.size > 0);
  if (uploadButton.disabled || !validFiles) {
    if (!validFiles) uploadStatus.textContent = 'Selecciona archivos con contenido y quita cualquier archivo vacío.';
    return;
  }
  const unsupported = files.filter(file => !acceptedExtensions.includes(file.name.split('.').pop().toLowerCase()) || !file.name.includes('.'));
  if (unsupported.length) {
    uploadStatus.textContent = 'Formato no aceptado: ' + unsupported.map(file => file.name).join(', ') + '. Selecciona una nueva lista con los formatos indicados.';
    return;
  }
  uploadButton.disabled = true;
  try {
    const project = await writeDemoProjects(async data => {
      const order = data.projects.find(item => item.folio === demoFolio && hasProjectWorkflow(item));
      const request = supportId ? order?.supportMaterials : generalId ? order?.generalMaterials : order?.materialRequest;
      if (!request || order.cancellation || request.id !== (supportId || generalId || requestId)) throw new Error('Solicitud no disponible');
      if (supportId ? !projectSupportIsOpen(order) : (order.delivered || (generalId ? !hasPendingGeneralMaterials(order) : request.status !== 'pending'))) throw new Error('Solicitud no disponible');
      const entries = order.materialKey ? await demoMaterialFiles(order.materialKey)
        : [...demoMaterialList(order)];
      if (!entries) throw new Error('Materiales no disponibles');
      if (multipleFiles) {
        entries.push(...files.map(file => ({ file, label: supportId ? 'Contenido pendiente · soporte' : 'Material del cliente' })));
      }
      if (supportId) {
        (request.submissions ??= []).push({ files: files.map(file => file.name), notes: notes.value.trim() });
      } else if (generalId) {
        request.receivedCount = files.length;
        request.notes = notes.value.trim();
      } else {
        if (request.index !== null && !entries[request.index]) throw new Error('Archivo no disponible');
        const replacement = { file: files[0], label: request.index === null ? 'Material solicitado' : entries[request.index].label };
        if (request.index === null) entries.push(replacement);
        else entries[request.index] = replacement;
        request.receivedName = files[0].name;
      }
      const materialKey = crypto.randomUUID();
      await demoMaterialFiles(materialKey, entries);
      order.materialKey = materialKey;
      order.materials = entries.map(entry => ({ name: entry.file?.name || entry.name, label: entry.label }));
      if (!supportId) request.status = 'received';
      recordProjectEvent(order, 'Cliente', supportId ? 'Contenido pendiente recibido durante soporte: ' + files.length + ' archivos'
        : generalId ? 'Materiales recibidos: ' + files.length + ' archivos' : 'Archivo de reemplazo recibido: ' + files[0].name);
      return order;
    });
    upload.reset();
    renderUpload(project);
  } catch {
    uploadStatus.textContent = 'No se pudo guardar el archivo. Verifica que la solicitud siga vigente y vuelve a intentar.';
  } finally {
    uploadButton.disabled = false;
  }
});
renderUpload(materialProject);
