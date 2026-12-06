const form = document.querySelector('#application-form');
const summary = document.querySelector('#application-summary');
const summaryText = summary.querySelector('pre');

form.addEventListener('input', () => { summary.hidden = true; });
form.addEventListener('submit', event => {
  event.preventDefault();
  const fields = new FormData(form);
  const values = [
    ['Nombre o empresa', fields.get('nombre')],
    ['Correo de contacto', fields.get('correo')],
    ['Objetivo', fields.get('objetivo')],
    ['Usuarios y funciones', fields.get('funciones')],
    ['Datos adicionales', fields.get('datos')]
  ];
  summaryText.textContent = values
    .filter(([, value]) => value.trim())
    .map(([label, value]) => label + '\n' + value.trim())
    .join('\n\n');
  summary.hidden = false;
  summary.querySelector('h2').focus();
});

document.querySelector('#application-download').addEventListener('click', () => {
  const file = new Blob([summaryText.textContent], { type: 'text/plain;charset=utf-8' });
  const link = document.createElement('a');
  link.href = URL.createObjectURL(file);
  link.download = 'solicitud-aplicacion-tu-landing.txt';
  link.click();
  URL.revokeObjectURL(link.href);
});
