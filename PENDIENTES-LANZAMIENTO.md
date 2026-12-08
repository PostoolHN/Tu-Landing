# Pendientes de lanzamiento de Tu Landing

Usa esta lista para registrar avances. Marca cada tarea cuando pase su prueba de aceptación y anota el folio o entorno en el que se verificó. Los servicios de la segunda parte son candidatos sujetos a confirmación antes de contratar.

## Orden de implementación

| Orden | Etapa | Qué debe quedar listo |
|---|---|---|
| 1 | Preparar el código | Revisar los archivos y abrir un repositorio privado de GitHub para Tu Landing. Excluir bases locales, secretos y materiales de clientes. |
| 2 | Terminar el backend local | Persistir Seguimiento, Control de calidad, solicitudes de archivos, versiones, entrega y soporte. Vincular cada registro al folio y al usuario autorizado. |
| 3 | Probar el flujo completo | Recorrer Esencial en línea, Esencial manual, Completa y Shopify. Probar errores, recargas, reintentos y vencimientos. En Esencial manual, Seguimiento empieza al registrar el pedido y el plazo al confirmar materiales. |
| 4 | Cerrar diseño, textos y correos | Revisar móvil y escritorio. Homologar paquetes, términos, preguntas frecuentes, correos y estados del administrador. Mantener las reseñas de ejemplo identificadas durante las pruebas. |
| 5 | Elegir infraestructura y abrir un entorno de ensayo | Confirmar dominio, DNS, servidor, base de datos, almacenamiento y respaldos. Vincular GitHub al despliegue. Evaluar Tailscale si se necesita entrar a infraestructura privada. |
| 6 | Conectar servicios en prueba | Configurar correo, Stripe, tareas de vencimiento y transferencias de Shopify. Probar facturación con el proveedor elegido. |
| 7 | Validar el lanzamiento | Probar desde cuentas y dispositivos distintos. Verificar acceso por folio, cobros, correos, recuperación de datos y retiro de permisos temporales. Cerrar los datos legales y fiscales y sustituir los ejemplos por contenido real. |
| 8 | Activar producción | Publicar con dominio definitivo y activar las integraciones reales. Verificar el primer pedido real completo y su conciliación. |

**Estado actual.** El backend local conserva los pedidos y el seguimiento operativo en SQLite. Los escenarios históricos del administrador también usan almacenamiento del navegador. El alojamiento público y las integraciones externas siguen pendientes.

## Ensayo del backend en navegador · 4 de diciembre de 2026

### Regresión adicional

- **Correos por folio.** Se revisaron las 15 plantillas de correo en el navegador con seis pedidos ficticios. Se comprobó destinatario, folio, firma y destino. Se abrieron los destinos de facturación, propuesta corregida, materiales, reenvío de Shopify, entrega y acceso temporal. Una liga de carga inválida, un folio inexistente y una liga fiscal inválida quedaron bloqueados sin mostrar otro pedido. No se enviaron mensajes ni se emitió una factura.
- **Edición de importes históricos.** En la vista previa aislada se editó el nombre y la nota de un pedido Completa anterior. Antes, después y tras recargar conservó $2,999.00 de subtotal, $479.84 de IVA y $3,478.84 de total. La prueba automatizada comprueba precios históricos distintos en los tres paquetes, rechazo de intentos de cambiar importes y conservación del total manual sin inventar un desglose.
- **Separación de folios.** La regresión aislada completó dos pedidos con nombres, propuestas, versiones, guías y ZIP distintos. En el navegador, TL-L0004 y TL-L0007 mostraron sus propios nombres y enlaces en las vistas previas del correo. Estos pedidos sustituyen el ejemplo cruzado histórico de TL-0015 como evidencia de aceptación.
- **Siguiente acción en Seguimiento.** La vista indica qué hacer durante preparación, revisión, entrega y soporte. Se comprobó en navegador con TL-L0005 después de confirmar los materiales y TL-L0007 después de aprobar. La regresión automatizada verifica la fecha límite exacta de los tres paquetes y el inicio diferido de Esencial manual, además de la revisión, las correcciones, la entrega y el cierre del ajuste.
- **TL-L0005 · Taller Olivo QA, Esencial por cotización directa.** Se creó el pedido en el administrador con datos ficticios. Seguimiento mostró la fecha pendiente, se habilitó la liga privada, se adjuntaron dos archivos desde Mi proyecto y la liga quedó cerrada. La fecha se mantuvo pendiente hasta pulsar **Confirmar materiales completos**. El plazo activó el límite del viernes 11 de diciembre de 2026 a las 3:25 p. m., hora del centro de México. También se verificó que el botón se reemplaza por el estado de materiales confirmados.
- **Shopify · Catálogo.** El selector normal rechazó el formato vacío y aceptó el ejemplo con dos productos, dos colecciones y tres filas. Se comprobó el aviso al indicar 11 productos y cuatro colecciones. Se guardó un Excel generado para una variante personalizada y se comprobó que su hoja incluye la columna correspondiente.
- **Regresión aislada de servidor.** `node --test pruebas-servidor-local.cjs` verifica importe e idempotencia, autenticación, separación entre folios, material de Esencial manual, borradores, revisión, elección anticipada de entrega, ZIP de la versión aprobada, soporte, publicación asistida y pausa, reenvío y entrega de Shopify simulados.
- **Diseño adaptable y teclado.** Se comprobó ausencia de desbordamiento horizontal en las vistas principales a 390 px y en escritorio. En el administrador y Mi proyecto se comprobó la selección de pedidos, búsqueda y filtros, salto a Control de calidad, carga de una liga, acciones de propuesta y entrega, retorno al botón con Escape y ciclo de Tab y Mayús+Tab en el diálogo. Portada, portafolio, paquetes, Contacto, preguntas frecuentes y correo de propuesta también se revisaron en el navegador. Los folios TL-L0006 y TL-L0007 documentan los ensayos de entrega y aprobación.
- **Mi proyecto.** Se verificó el acceso desde el menú móvil y desde los enlaces transaccionales por folio. La vista de preparación de TL-L0005 explica cuándo aparecerá la propuesta; TL-L0006 muestra la guía de revisión y entrega tras publicarla. El cierre de cargas de soporte y la conservación de envíos previos se verifican en la regresión sin navegador.
- **Teclado y foco de los cotizadores.** Esencial, Completa y Shopify Inicial llegaron al resumen en vistas de celular y escritorio. Se usaron Tab, Mayús+Tab, Espacio y Enter; los cambios de paso llevaron el foco al encabezado y los errores, al control que requería atención. Se probaron el logo y el Excel por el selector normal, la conservación del logo al regresar, enlaces sociales, mapa, referencia, «No lo compartiré», términos y los totales con IVA. Se corrigió la pérdida de validación de redes sociales al volver a Contacto y el texto obligatorio compuesto solo por espacios en Shopify.
- **Secciones definidas por el cliente.** Antes de continuar, el cliente elige todas las secciones adicionales a la portada o agrega nombres propios con «Otra sección». En Tu negocio aparecen numeradas y con su nombre. Se comprobó en el navegador el bloqueo por una sección faltante, la conservación del nombre personalizado hasta el resumen, los límites de 100 a 500 caracteres por sección y el mínimo de 150 para la idea general. Los importes permanecieron iguales.
- **Errores de vista previa.** Se verificó que una URL HTTP externa se rechaza, que un folio inexistente muestra una indicación de recuperación y que un folio del servidor sin propuesta de trabajo abre su Seguimiento. Las vistas externas avisan cómo abrir la página en otra pestaña si falla el marco incrustado.
- **Vencimientos sin navegador.** La regresión del servidor comprueba directamente en SQLite el recordatorio, la aprobación al quinto día hábil, la entrega por ZIP al séptimo día hábil cuando el paquete está verificado y el cierre a nuevas cargas de soporte. Un ajuste o reporte pendiente suspende la aprobación. Publicar la corrección abre un nuevo plazo. También se verifica el aviso interno cuando falta revisar el paquete. Los avisos locales quedan registrados como pendientes; no se envían correos.
- **Ligas de carga.** Se verificó por API que una liga usada se cierra, que la siguiente liga tiene una clave distinta y que la anterior sigue revocada. La solicitud adicional acepta instrucciones para un archivo específico.
- **Shopify simulado.** El servidor registra el aviso pendiente al vencer la invitación, permite pedir el reenvío, registra la nueva invitación y activa soporte después de confirmar la entrega. La invitación, la aceptación y el retiro de permisos reales se validan posteriormente en Shopify.
- **Pendientes de integración.** Entrega y reintentos de avisos mediante un proveedor de correo, ejecución y recuperación de tareas en el alojamiento definitivo, autenticación y almacenamiento privados en el servidor público, transferencia real de Shopify, pagos y facturación. El documento legal y los canales de contacto finales necesitan datos operativos y verificación real.

### Regresión desde los cotizadores

- **Recorrido completo en navegador desde formularios vacíos.** Esencial (Estudio Olivo QA, TL-L0001) validó el logo SVG y Shopify (Óptica Olivo QA, TL-L0002) validó el Excel de dos productos y dos colecciones. Seguimiento recibió el logo y, para Shopify, el Excel original y el CSV. Ambos pasaron pago simulado, propuesta, aprobación, Control de calidad, entrega, carga de soporte, registro de acceso temporal y cierre. Mi proyecto mostró «Incorporado» en ambos folios. En Shopify también se probó vencimiento controlado, solicitud de reenvío, nueva invitación y aceptación registrada.
- **Selector de Windows.** El controlador del navegador volvió a interrumpirse antes de adjuntar. La prueba se completó usando botones temporales de un servidor aislado que asignan archivos ficticios al mismo campo y disparan los eventos que usa el formulario. Esto verifica validación, envío y recepción en el navegador, y deja pendiente el diagnóstico del selector nativo automatizado. Los botones de ensayo no forman parte del sitio.

- Ambos pedidos se generaron en el navegador con los cotizadores en modo de prueba. Esencial registró $3,478.84 MXN y Shopify Inicial $5,798.84 MXN, con IVA incluido. No se usaron cobros reales.
- Se agregó actualización automática de Seguimiento y Mi proyecto cuando no hay campos en edición, y se ocultó el título de archivos si no hay adjuntos.
- El backend ahora exige guardar Control de calidad para la versión y la modalidad aprobadas antes de confirmar una entrega. Soporte permite registrar la solicitud de acceso temporal y exige confirmar su retiro al cerrar ese envío.
- El selector de archivos del navegador se interrumpió al continuar desde los pagos. Se completó la regresión de esos mismos dos folios por la API local. Ambos pasaron aprobación, control de calidad, entrega y cierre de soporte. Shopify también pasó vencimiento simulado, solicitud de reenvío y aceptación registrada. Queda pendiente repetir estos cambios enteramente en pantalla desde formularios vacíos y conectar las operaciones reales de terceros.

- **Landing Esencial · Estudio Brújula (TL-L0001).** Desde el folio recién creado con pago simulado se guardó y envió la propuesta, se aprobó como cliente, se eligió ZIP y se confirmó la entrega desde Seguimiento. Mi proyecto mostró el ZIP y la guía. El cliente subió un archivo con indicaciones de soporte, Seguimiento mostró el enlace del archivo y la nota, y al cerrar el ajuste Mi proyecto cambió a «Incorporado». Se reintentó la selección del archivo porque el controlador de navegador se interrumpió antes de enviar. La primera tentativa no creó un envío.
- **Shopify Inicial · Tienda Lumbre (TL-L0002).** Desde un folio recién creado con pago simulado se guardó y envió la propuesta, se aprobó y se registró la invitación. Se adelantó el vencimiento en la base aislada del ensayo. Mi proyecto mostró la pausa y permitió solicitar reenvío. Seguimiento mostró la solicitud, permitió registrar la nueva invitación y, tras registrar la aceptación simulada, confirmó la entrega. La guía y el plazo de soporte aparecieron en Mi proyecto.
- **Pendiente de integración.** El reenvío y la aceptación se registran en Tu Landing. Falta enviar y conciliar la invitación real de Shopify, y enviar avisos de vencimiento, entrega y cierre de soporte por correo.
- **Pendiente de interfaz.** Los cambios entre ambas vistas aparecen al pulsar «Actualizar seguimiento». Falta refresco de estado sin recargar campos en edición. El listado «Archivos del proyecto» deja un encabezado vacío en folios sin archivos.
- **Pendiente de flujo.** El backend de soporte registra incorporación y cierre, pero aún no registra en ese mismo flujo la solicitud y el retiro de accesos temporales. La vista en servidor también necesita integrar Control de calidad antes de confirmar la entrega.
- **Cobertura del ensayo.** Los dos folios se crearon con datos ficticios directamente en el backend de ensayo. Queda pendiente repetir desde los cotizadores públicos con el pago simulado de cada paquete, y probar correos, Shopify real y autenticación de producción.

## 1. Operatividad, contenido y diseño que podemos cerrar ahora

### A1. Propuestas independientes por folio

- [x] Sustituir la prueba cruzada de TL-0015 por dos pedidos ficticios coherentes. Cada cotización, vista inicial, revisión y guía debe usar el nombre y contenido de su propio cliente. Se verificó con el par de la regresión aislada y los correos de TL-L0004 y TL-L0007.
- [x] Verificar que el administrador abre la versión de trabajo y que el cliente solo ve la última versión enviada. Mantener **Enviar propuesta** y **Enviar versión revisada** como acciones explícitas. Verificado con TL-L0004.
- [x] Probar dos folios en paralelo. Vincular y enviar A, comprobar que B sigue en preparación. Vincular una revisión de A, comprobar que el cliente conserva la versión anterior y luego probar el envío de la revisión. Verificado en la regresión aislada.
- [x] Revisar recargas y errores de URL. Mostrar una instrucción clara cuando falte una versión o el alojamiento no permita mostrarla dentro del panel. Verificado localmente con un folio inexistente, TL-L0005 y una vista de trabajo vinculada.

### A2. Cotizadores y entrega de información

- [x] Mantener los precios base de $2,999, $3,999 y $4,999 en portada. Calcular el IVA del 16 % internamente y mostrar el total con IVA incluido en el resumen previo al pago y en la confirmación.
- [x] Verificar que el resumen y el correo de pago simulado coincidan en los tres paquetes. Folios TL-0019 (Completa), TL-0020 (Esencial) y TL-0021 (Shopify).
- [x] Verificar el desglose interno y la coincidencia entre resumen y correo en TL-0022 (Esencial), TL-0023 (Completa) y TL-0024 (Shopify). En los tres se comprobó que el archivo de muestra quedó disponible para descargar en su folio.
- [x] Verificar que los importes registrados en pedidos anteriores se conservan al consultar y editar sus fichas. Verificado en navegador y en las pruebas automatizadas de los tres paquetes y pago externo.
- [x] Probar Esencial y Completa con validaciones normales, en celular y escritorio. Verificar hasta cinco u ocho secciones, requisitos de identidad, cambio automático de paquete, textos, datos de contacto, mapa, redes, referencias, avisos y adjuntos. Verificado en el navegador con datos de prueba desde formularios vacíos y sin avanzar al cobro.
- [x] Probar tienda nueva Shopify con un Excel válido y uno inválido. Confirmar límites del paquete, hasta 10 productos y tres colecciones, variantes personalizadas, vista de errores y CSV interno. Verificar que el registro conserva el archivo original y su catálogo. Se complementó el pedido QA previo con la prueba del selector normal, los límites y la plantilla personalizada.
- [x] Probar cotización en línea y pedido manual. Revisar archivos, vistas previas, indicaciones y descargas por folio. Probar solicitudes de un archivo y de carga adicional, cierre de la liga tras el envío y generación de una nueva. Evidencia en TL-L0004, TL-L0005 y la regresión de ligas de un solo uso.
- [x] Probar compra simulada desde formularios vacíos con validaciones activas. TL-0025 (Esencial), TL-0026 (Completa) y TL-0027 (Shopify) conservaron sus datos y archivos por folio, mostraron el mismo total en resumen, correo y administrador y abrieron su vista de trabajo. Shopify guardó el Excel y el CSV interno.

### A3. Seguimiento, acceso y entrega

- [x] Revisar cada etapa junto a su acción principal. Comprobar desde el pago hasta la primera propuesta, ajustes, corrección, aprobación, entrega, soporte y cierre. Confirmar los plazos de primera propuesta por paquete y su inicio en pedidos manuales según corresponda. Verificado con la regresión aislada y los folios TL-L0004, TL-L0005 y TL-L0007.
- [x] Enviar y aprobar propuestas distintas y confirmar la entrega de TL-0025 por ZIP, TL-0026 por enlace provisional con ZIP y TL-0027 por transferencia simulada de Shopify. Verificar el cambio a Entrega completada y el enlace de soporte en los tres correos.
- [x] Probar revisión de cinco días hábiles, recordatorio al tercero y aprobación por vencimiento. Verificar que un reporte o ajuste pendiente detiene el plazo y que la versión actualizada abre el siguiente periodo de revisión. Verificado con el servidor funcionando y sin peticiones del navegador durante los vencimientos.
- [x] Probar elección anticipada, publicación por el cliente, publicación asistida y enlace provisional. Simular siete días hábiles desde la aprobación, entrega por ZIP y guía si procede y aviso interno si el paquete todavía falta. Se combinaron los ensayos locales previos de enlace provisional y los casos aislados de elección anticipada, publicación asistida y entrega por vencimiento. La publicación externa queda en la prueba de infraestructura.
- [x] Probar Shopify en invitación pendiente, vencimiento, pausa, solicitud recibida, reenvío, aceptación y entrega. Revisar retiro de accesos si corresponde y confirmar que soporte empieza con la entrega efectiva. Cobertura local simulada; la comprobación real de permisos y transferencia queda en la integración de Shopify.
- [x] Probar Mi proyecto desde el correo y desde la portada. Revisar la tarjeta de preparación, la guía que aparece con la primera propuesta, el cierre de la liga de soporte a los siete días hábiles y la atención de solicitudes recibidas a tiempo. Verificado con TL-L0004, TL-L0005, TL-L0006 y la regresión del servidor.
- [x] Verificar en código devoluciones de 100 %, 50 % y 0 % según la etapa. En navegador, TL-0028 registró el 50 %, detuvo el avance y no movió dinero.
- [x] Probar reemplazo de archivo y desactivación de la liga anterior en TL-0028. En TL-0031, comprobar que el vencimiento cierra nuevas cargas y conserva las acciones para solicitudes recibidas a tiempo.
- [x] Comprobar que el estado del formulario y la agenda bloquea la confirmación de entrega cuando falta el aviso y aún no se ha verificado su desactivación.
- [ ] Verificar el formulario y la agenda en una propuesta alojada real que se entregue sin aviso de privacidad.

### A4. Diseño y contenido final

- [x] Revisar portada, paquetes, portafolio, contacto, preguntas frecuentes, cotizadores, ficha, administrador y correos en celular y escritorio. Revisar teclado, foco, mensajes de error y que las decoraciones no tapen texto ni botones. Revisado en la vista previa local; queda para el lanzamiento la regresión en dispositivos y cuentas reales.
- [ ] Confirmar recepción de consultas en los buzones de contacto y equipo. El formulario actual abre un borrador de correo. Si se quiere envío desde la página, conectar el formulario y verificar su confirmación y manejo de errores al integrar el correo.
- [x] Aclarar el envío por correo en Contacto, ocultar el botón de WhatsApp hasta que haya un número operativo y retirar los textos de enlace pendiente del portafolio.
- [x] Registrar la entrega con funciones de contacto inactivas mientras falte el aviso, exigir una vista de Shopify vinculada antes de enviar la propuesta e incluir la publicación provisional pendiente en el plazo de entrega.
- [ ] Mantener visible el diseño completo de las reseñas con ejemplos identificados como ficticios durante la revisión. Sustituir los ejemplos por reseñas reales conservando el diseño antes de publicar. Asociar URLs verificadas a los proyectos de portafolio y mostrar **Ver sitio** cuando haya un destino. Definir si se muestra WhatsApp cuando exista un número operativo.
- [x] Homologar todos los correos con el nombre, folio, acción, fecha cuando aplique y firma **Equipo de tu landing.** Revisar pago, propuesta, ajustes, corrección, recordatorios, aprobación, publicación, Shopify en pausa, entrega, soporte y facturación. Validación de plantillas y ligas en vista local; envío y emisión de CFDI permanecen en integraciones.
- [ ] Revisar que términos, aviso de privacidad, preguntas frecuentes y textos antes del pago coincidan en alcance, plazos, revisiones, soporte, cancelaciones, tratamiento de materiales, sitio provisional y facturación. Cerrar los textos legales y fiscales con los datos reales de la operación antes de publicar.

## 2. Contrataciones e integraciones para el final

| Componente | Candidato para cotizar | Qué decidir antes de contratar |
|---|---|---|
| Dominio y DNS | Registro de **tulanding.mx**. Registrador y DNS por elegir. | Verificar disponibilidad, titular, renovación y DNS incluidos. Confirmar dominio principal y buzones. |
| Aplicación y tareas programadas | **Render Web Service Starter** como candidato inicial, más tareas programadas según la arquitectura. | Medir tráfico, memoria y cargas concurrentes. Separar pruebas y producción y definir cómo se ejecutarán los vencimientos y reintentos. [Planes de Render](https://render.com/pricing) |
| Base de datos y archivos privados | **Supabase Pro** como candidato para PostgreSQL y almacenamiento privado. | Estimar tamaño máximo de adjuntos y ZIP, retención, transferencia y respaldos de archivos. [Planes de Supabase](https://supabase.com/pricing) · [Almacenamiento privado](https://supabase.com/docs/guides/storage/buckets/fundamentals) |
| Cobros | **Stripe Checkout** para pagos únicos en MXN. | Confirmar cuenta, métodos, comisiones, devoluciones y conciliación. Usar primero el entorno de prueba. [Fulfillment de Stripe Checkout](https://docs.stripe.com/checkout/fulfillment) |
| Correo transaccional | **Resend Free** para pruebas. Evaluar **Pro** si el volumen o los límites del plan lo requieren. | Verificar dominio, remitente, buzón para respuestas y volumen. Cotizar el buzón de equipo por separado si se necesita. [Planes de Resend](https://resend.com/pricing) |
| Facturación | Proveedor de CFDI por definir. | Confirmar con quien gestione la contabilidad el flujo de autofactura, cancelación, timbres, credenciales y costo por volumen. |
| Codex | Evaluar **Codex SDK** para ejecutar encargos por folio desde la aplicación. | Definir credenciales, aislamiento, consumo por proyecto y permisos de lectura y escritura. [Codex SDK](https://developers.openai.com/codex/sdk) |
| Shopify | Cuenta **Shopify Partner** de Tu Landing y tiendas para transferir. | Confirmar permisos del equipo. El cliente elige su plan de Shopify al aceptar la transferencia. [Guía operativa del repositorio](guia-shopify-partner.md) · [Documentación de Shopify](https://shopify.dev/docs/apps/build/stores/client-transfer-stores) |

### B1. Preparar servidor y datos

1. Crear entorno de ensayo y producción, configurar HTTPS, variables de entorno y acceso de administración.
2. Guardar cotizaciones, pedidos, folios, pagos, versiones, materiales, avisos, vencimientos y actividad en base de datos. Definir qué datos de prueba se conservan fuera de producción.
3. Crear almacenamiento privado por folio para materiales, propuestas y entregas. Validar formatos y tamaños, acceso por pedido, respaldos y recuperación.
4. Implementar ligas privadas y revocables. Verificar el acceso desde otro dispositivo, la recuperación por correo y la separación entre versiones de trabajo y versiones enviadas.

**Prueba de aceptación:** el cliente A nunca puede consultar materiales, borradores ni entregas de B. El administrador conserva su acceso y el pedido sigue disponible después de reiniciar el servidor.

### B2. Conectar Stripe y facturación

El código de Stripe Sandbox está preparado para la vista privada de Tu Landing. En el servicio de Render, configura `TULANDING_STRIPE_TEST_KEY` con una clave de prueba y `TULANDING_STRIPE_TEST_WEBHOOK_SECRET` con el secreto del destino de eventos. En Stripe Sandbox, registra `https://tulanding-pruebas.onrender.com/api/stripe-test/webhook` para `checkout.session.completed` y `checkout.session.async_payment_succeeded`. El sistema habilita Checkout cuando ambas variables están presentes. Antes, el cotizador conserva la simulación local. La creación del folio por webhook está probada con eventos ficticios y queda por probar en Stripe Sandbox. Los cobros en vivo requieren una integración de producción separada.

1. Crear Checkout de prueba con importe calculado en el servidor y referencia de cotización.
2. Verificar la firma del webhook y el estado pagado. Procesar reintentos y métodos diferidos sin duplicar el pedido, el folio ni el correo.
3. Registrar y conciliar cancelaciones y reembolsos. Enlazar al flujo de autofactura únicamente después de confirmarse el pago.
4. Probar emisión, descarga de XML y PDF y cancelación con el proveedor elegido antes de activar producción.

**Prueba de aceptación:** pago exitoso, rechazado, abandonado y evento duplicado en pruebas. Un pago confirmado genera exactamente un pedido y un aviso de confirmación.

### B3. Conectar correo y vencimientos

1. Verificar el dominio de envío y configurar el buzón de respuesta. Conectar las plantillas y sus ligas al pedido real.
2. Registrar avisos pendientes, enviados y fallidos. Añadir reintentos y protección contra avisos duplicados.
3. Ejecutar recordatorios y cambios por vencimiento con una tarea de servidor. Confirmar la zona de Ciudad de México y qué calendario de días hábiles se aplicará.
4. Verificar correos, enlaces y fechas desde celular y desde un correo de prueba externo. Cambiar de etapa solo cuando se cumplan sus condiciones.

**Prueba de aceptación:** los recordatorios, entregas y cierres vencen con el navegador apagado. Un fallo de correo se identifica y puede reintentarse.

### B4. Conectar Codex y Shopify

1. Crear un encargo por folio y su espacio privado automáticamente. Si un Esencial manual espera materiales, iniciar el diseño cuando estén confirmados.
2. Entregar a Codex únicamente la ficha y los materiales del folio. Generar el primer diseño en la vista de trabajo, guardar resultado y permitir reintentar un fallo.
3. Vincular la versión de trabajo al pedido. Mantener **Enviar propuesta** y **Enviar versión revisada** como acciones del administrador.
4. Probar una tienda Shopify transferible. Verificar la invitación, la pausa por vencimiento, la solicitud de reenvío, la aceptación y el cierre de accesos. Confirmar qué acciones se registran manualmente y cuáles se automatizan.

**Prueba de aceptación:** dos encargos simultáneos producen dos diseños independientes. Ningún diseño se habilita al cliente antes de enviarlo desde el administrador.

### B5. Ensayo y lanzamiento

1. Completar un pedido de cada paquete, uno manual y un reembolso de prueba de extremo a extremo.
2. Comprobar restauración de datos, monitoreo de errores y revisión de avisos pendientes. Probar contacto, facturación y soporte desde un dispositivo distinto.
3. Retirar los escenarios, pedidos y datos ficticios de la vista de producción. Revisar textos y precios finales.
4. Activar dominio y credenciales de producción. Validar portada y cotizadores, comprobar el primer pedido real y vigilar pagos, entregas de correo y tareas programadas.

### B6. Seguridad y privacidad

La vista de pruebas usa accesos separados para administración y revisión. Cada pedido tiene una liga y una clave propias. En Seguimiento, **Acceso privado del proyecto → Reemplazar liga y clave** invalida las credenciales anteriores. Comparte las nuevas por el canal habitual tras verificar al destinatario.

En Render, los pedidos viven en el servidor y la interfaz solo conserva una copia en memoria mientras está abierta. El cliente puede entrar por liga o por folio y clave. Cada folio usa una sesión independiente de hasta ocho horas con cookie de acceso no disponible para JavaScript. La liga anterior sigue funcionando como entrada y la dirección luego muestra el folio sin la clave. Reemplazar el acceso del proyecto también revoca las sesiones abiertas.

#### Activar el doble factor de administración

1. Conecta el subdominio administrativo al servicio de Render con HTTPS y proxy de Cloudflare. Usa un origen distinto del que sirve el cotizador y Mi proyecto.
2. En Cloudflare Zero Trust crea una aplicación de tipo **Self-hosted** que cubra todo el subdominio administrativo. Autoriza únicamente el correo del administrador y exige **MFA independiente** para esa aplicación. Configura llave de seguridad o app autenticadora y completa el enrolamiento con tu cuenta.
3. Copia el **Application Audience (AUD)** y el dominio de equipo de Cloudflare. En las variables de Render configura los cuatro valores juntos: `TULANDING_ADMIN_ORIGIN` (ejemplo `https://admin.tulanding.mx`), `TULANDING_ACCESS_ISSUER` (origen HTTPS del equipo, terminado en `.cloudflareaccess.com`), `TULANDING_ACCESS_AUDIENCE` y `TULANDING_ADMIN_EMAIL`. Conserva la configuración del origen del cliente. Una vez configurado Access, la contraseña de administración anterior deja de autorizar las rutas.
4. En una ventana nueva confirma que Access pide el segundo factor, abre un pedido, abre su ficha de cliente en el sitio público y usa **Cerrar sesión**. Prueba por separado que `/admin.html`, `/seguimiento-local` y `/api/admin/orders` en la URL directa de Render deniegan el acceso.

Antes de recibir datos de clientes en producción:

1. Sustituir el acceso administrativo de pruebas por cuentas individuales con verificación en dos pasos y registro de acciones. Activar verificación en dos pasos en GitHub, Render, el proveedor de dominio, el correo y Stripe. Guardar las credenciales en los gestores de secretos de cada servicio.
2. Sustituir en producción las ligas reutilizables del correo por enlaces de acceso de un solo uso y vigencia limitada. Revisar la interacción con los escáneres de correo y deshabilitar el seguimiento de clics para las ligas privadas.
3. Usar almacenamiento privado de archivos con límites por pedido, verificación de formatos y revisión de archivos antes de abrirlos. Separar los archivos por folio y preparar respaldos cifrados con una prueba documentada de restauración.
4. Mantener las vistas de propuestas bajo un origen aislado de administración. Verificar con dos pedidos independientes que cada cliente solo vea sus versiones enviadas, archivos, correos y acciones.
5. Definir qué datos se conservan, cuándo se eliminan y quién atiende solicitudes de privacidad. Alinear el aviso, el uso de proveedores y el acceso del equipo a esa política. Evitar datos reales en pruebas y entregar a las herramientas de trabajo solo los archivos del folio correspondiente.
6. Desactivar simulación de pagos, escenarios y credenciales de prueba en producción. Limitar intentos por origen, controlar la generación de PDF y ZIP bajo carga, y activar alertas de errores, accesos fallidos y cambios de credenciales.
7. Probar un incidente de liga compartida, un respaldo perdido y la indisponibilidad del correo. Registrar cómo revocar accesos, recuperar información y avisar a las personas afectadas cuando corresponda.
