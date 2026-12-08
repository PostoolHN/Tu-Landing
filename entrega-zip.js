const deliveryGuideFilename = 'GUIA-DE-PUBLICACION.txt';

function buildDeliveryGuide(folio, version) {
  return `Guía de publicación — Tu Landing
Pedido ${folio} · Versión aprobada${version ? ' ' + version : ''}

Antes de empezar, identifica quién administra el DNS de tu dominio. Tu alojamiento te da los valores para conectar el sitio. Si el dominio y el alojamiento están en servicios distintos, captura los cambios en el panel que administra los registros DNS.
Busca Administrar DNS, Registros DNS o Editor de zona. Ejemplos: Namecheap → Domain List → Manage → Advanced DNS; GoDaddy → Portafolio de dominios → tu dominio → DNS; Cloudflare → tu dominio → DNS → Records.

1. Guarda una copia del ZIP y descomprímelo. Identifica la carpeta que contiene index.html. Conserva las carpetas de imágenes, estilos y otros recursos junto con los archivos del sitio.
2. Abre index.html para revisar la página. Algunas funciones, como formularios o agendas, pueden necesitar el sitio publicado y la configuración de su proveedor.
3. En tu alojamiento abre la carpeta pública asignada a tu dominio (por ejemplo, public_html). Si ya hay un sitio, respalda sus archivos antes de sustituirlos.
4. Sube los archivos de la landing y sus carpetas de recursos con la misma estructura del ZIP. Coloca index.html en la carpeta pública. Guarda esta guía y cualquier carpeta Documentacion o Logo en tu copia privada.
5. Si tu dominio todavía no apunta al sitio, sigue las instrucciones DNS de tu alojamiento. Usa los registros que te indique el proveedor y conserva los del correo.
6. Activa o verifica HTTPS. Abre el dominio en celular y computadora. Envía una solicitud ficticia desde cada formulario y comprueba que llegue al buzón indicado antes de compartir la página.

Si dejaste pendiente el correo del formulario:
- Elige un buzón activo. En el servicio que recibe los envíos, abre Destinatario o Notificaciones, guarda el correo y verifica el buzón si se solicita.
- Si falta conectar el formulario, consulta las instrucciones del alojamiento o del servicio de formularios. Cuando corresponda, aplica la dirección de envío indicada en los archivos de la landing y vuelve a publicarlos. Guarda las claves solo en el panel del proveedor.
- Envía una prueba desde el dominio final y confirma que llegue a tu bandeja. Si necesitas ayuda, escribe al equipo con tu folio.

Guarda este ZIP para actualizar la landing. Antes de publicar cambios, respalda la versión anterior.
Si tienes documentos pendientes, consulta en Mi proyecto la fecha de cierre de tus siete días hábiles de soporte.

¿Necesitas ayuda con tu proyecto?
Si te atoras con la configuración o al seguir algún paso de esta guía, escribe a equipo@tulanding.mx.
Incluye tu folio (${folio}) y dinos en qué paso te quedaste. El equipo de Tu Landing te ayudará a continuar.
`;
}

function zipCrc32(bytes) {
  let crc = 0xffffffff;
  for (const byte of bytes) {
    crc ^= byte;
    for (let bit = 0; bit < 8; bit += 1) crc = (crc >>> 1) ^ ((crc & 1) ? 0xedb88320 : 0);
  }
  return (crc ^ 0xffffffff) >>> 0;
}

async function addDeliveryGuideToZip(archive, guide) {
  const raw = await archive.arrayBuffer();
  const view = new DataView(raw);
  const invalid = () => new Error('El archivo debe ser un ZIP estándar de un solo volumen. Vuelve a comprimir los archivos de la landing y adjúntalos.');
  let end = raw.byteLength - 22;
  const limit = Math.max(0, end - 65535);
  for (; end >= limit; end -= 1) {
    if (view.getUint32(end, true) === 0x06054b50 && end + 22 + view.getUint16(end + 20, true) === raw.byteLength) break;
  }
  if (end < limit || view.getUint16(end + 4, true) || view.getUint16(end + 6, true)) throw invalid();
  const count = view.getUint16(end + 10, true);
  const offset = view.getUint32(end + 16, true);
  if (count >= 65534 || view.getUint16(end + 8, true) !== count || offset + view.getUint32(end + 12, true) !== end) throw invalid();

  const decoder = new TextDecoder();
  const directory = [];
  let cursor = offset;
  for (let index = 0; index < count; index += 1) {
    if (cursor + 46 > end || view.getUint32(cursor, true) !== 0x02014b50 ||
        view.getUint16(cursor + 34, true) || view.getUint32(cursor + 42, true) >= offset) throw invalid();
    const nameLength = view.getUint16(cursor + 28, true);
    const next = cursor + 46 + nameLength + view.getUint16(cursor + 30, true) + view.getUint16(cursor + 32, true);
    if (next > end) throw invalid();
    const name = decoder.decode(new Uint8Array(raw, cursor + 46, nameLength)).replace(/^\.\//, '');
    if (name.toUpperCase() !== deliveryGuideFilename.toUpperCase()) directory.push(archive.slice(cursor, next));
    cursor = next;
  }
  if (cursor !== end || !directory.length) throw invalid();

  const encoder = new TextEncoder();
  const name = encoder.encode(deliveryGuideFilename);
  const bytes = encoder.encode(guide);
  const crc = zipCrc32(bytes);
  const local = new DataView(new ArrayBuffer(30));
  local.setUint32(0, 0x04034b50, true);
  local.setUint16(4, 20, true);
  local.setUint16(12, 33, true);
  local.setUint32(14, crc, true);
  local.setUint32(18, bytes.length, true);
  local.setUint32(22, bytes.length, true);
  local.setUint16(26, name.length, true);
  const central = new DataView(new ArrayBuffer(46));
  central.setUint32(0, 0x02014b50, true);
  central.setUint16(4, 20, true);
  central.setUint16(6, 20, true);
  central.setUint16(14, 33, true);
  central.setUint32(16, crc, true);
  central.setUint32(20, bytes.length, true);
  central.setUint32(24, bytes.length, true);
  central.setUint16(28, name.length, true);
  central.setUint32(42, offset, true);
  const directoryOffset = offset + local.byteLength + name.length + bytes.length;
  const directorySize = directory.reduce((size, entry) => size + entry.size, central.byteLength + name.length);
  if (directoryOffset + directorySize >= 0xffffffff) throw invalid();
  const footer = new DataView(new ArrayBuffer(22));
  footer.setUint32(0, 0x06054b50, true);
  footer.setUint16(8, directory.length + 1, true);
  footer.setUint16(10, directory.length + 1, true);
  footer.setUint32(12, directorySize, true);
  footer.setUint32(16, directoryOffset, true);
  return new Blob([archive.slice(0, offset), local.buffer, name, bytes, ...directory, central.buffer, name, footer.buffer],
    { type: 'application/zip' });
}

if (typeof module !== 'undefined') module.exports = { buildDeliveryGuide, addDeliveryGuideToZip, deliveryGuideFilename };
