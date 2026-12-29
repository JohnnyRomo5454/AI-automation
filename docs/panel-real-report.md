# Panel de empresa · Entrega y operación

La rama `panel-real` parte de `panel` con `origin/main` ya incluido. La instalación de prueba sigue en [la guía local](business.es.md). No se publicó el servicio. Se usaron empresas ficticias, números 555-01XX y respuestas de prueba sin llamadas de pago.

## Qué se puede hacer

- El bloqueo de proceso se libera incluso con terminación forzada. Hay invitación, cambio de contraseña, recuperación y reactivación. Recuperar o desactivar invalida las sesiones anteriores. El dueño puede restablecer empleados. Para recuperar al dueño hace falta acceso al servidor.
- El panel permite editar y archivar contactos, tratos, citas y tareas. Archivar oculta la ficha y sus referencias directas. Se conserva el historial, incluidas las bajas. Si llega un correo o WhatsApp de un contacto archivado, se recupera la ficha original, con su responsable, y se marca para revisión humana sin generar respuesta. Una baja sigue bloqueando los envíos. En ese caso se puede marcar el mensaje como revisado sin cambiar el consentimiento. No hay papelera con restauración individual. Un empleado puede ganar su propio trato y el módulo genera la factura. El dueño consulta el PDF y registra el pago. El panel no ejecuta cargos bancarios.
- Las citas se introducen en la zona IANA del negocio. Se guardan como instantes y la duración son minutos transcurridos. Se rechazan horas locales ambiguas o inexistentes y citas superpuestas del mismo contacto. El dinero se guarda en centavos. Se admite `1,500` como mil quinientos y `1,500.25` con fracción.
- Vista previa de Excel y CSV con errores por fila, confirmación de filas válidas, formularios de configuración, menú móvil y etiquetas en español e inglés. Los formularios recuperan valores al corregir errores. Se excluyen contraseñas y archivos que haya que volver a seleccionar.
- En simulación se aceptan formatos internacionales y solo se registran mensajes locales. En vivo desaparece el simulador y se rechazan sus acciones. Cada aviso se valida antes de procesar el evento. La aprobación de respuestas y seguimientos es manual por defecto. Solo el dueño puede activar el envío automático en Ajustes. Tomar el control detiene las respuestas automáticas.
- Se conservan los adaptadores existentes de OpenAI, Resend y WhatsApp Cloud. La aplicación envía texto. Los PDF quedan para revisión. Audio, HTML sin texto y mensajes largos necesitan intervención. Fuera de la ventana de 24 horas de WhatsApp el panel bloquea texto libre. No se envían plantillas de pago para intentar sortear ese límite.

## Preparación para HTTPS

Una instalación por negocio, con cuenta de sistema, dominio, puerto, carpeta privada y proyecto PostgreSQL exclusivos. La arquitectura usa un proceso activo por negocio. Evita réplicas concurrentes del servidor. El diario de IA, las invitaciones y los bloqueos necesitan volumen persistente local incluso con PostgreSQL alojado.

1. Instala Node 24 y ejecuta `npm ci` en una copia privada del repositorio. Trabaja siempre desde la misma raíz con permisos restringidos. Prueba primero una empresa desechable sin variables de producción. No cambies esa instalación a modo real.
2. Para usar la base local deja sin definir `PANEL_DATABASE_URL`. Para alojamiento crea un proyecto PostgreSQL 17 limpio. Usa conexión directa con TLS validado y usuario dedicado con propiedad de la base o permiso CREATE, CREATEROLE y capacidad de otorgar y asumir los roles creados. No expongas el esquema `ioni` por API. No compartas los roles de clúster con otro cliente ni uses pool de transacciones. La conexión mantiene un bloqueo de sesión y comprueba la empresa. Cada operación cambia de rol dentro de una transacción y PostgreSQL aplica RLS.
3. Inyecta las variables de la tabla desde el gestor de secretos del servidor. Monta antes un directorio privado de almacenamiento remoto, con permisos de escritura y borrado. Usa una subcarpeta que solo exista cuando el volumen esté montado. Asegura que el servicio depende del montaje y vigila su disponibilidad. Conserva la clave de copia en un lugar independiente.
4. Configura el origen HTTPS exacto, por ejemplo `https://crm.olivo.test`, sin barra final. Sustituye el dominio ficticio por el propio y apunta DNS al proxy. En el servidor solo deben ser públicos los puertos del proxy. El proceso de Node escucha en 127.0.0.1. Un ejemplo de Caddy en el mismo equipo es

   ```caddyfile
   crm.olivo.test {
       header Strict-Transport-Security "max-age=31536000"
       reverse_proxy 127.0.0.1:4380 {
           header_up X-Real-IP {remote_host}
       }
   }
   ```

   Conserva Host y Origin. Reemplaza siempre X-Real-IP con la dirección del cliente. No registres consultas de URL, cuerpos, cookies, cabeceras de autorización ni parámetros del desafío de Meta. Verifica el certificado y la redirección HTTP antes de habilitar accesos externos. Las cookies usan Secure en HTTPS, HttpOnly y SameSite Strict.
5. Para una empresa nueva asigna todas las variables antes de instalar. Con datos ficticios la forma del comando es `npm run business -- install olivo "Taller Olivo" owner@olivo.test "#175249"`. Puedes añadir la ruta de un PNG. El instalador solicita la zona horaria IANA del negocio. Para automatizarlo añade `--zone America/Chicago` con la zona correspondiente. Inicia con `npm run business -- start olivo`. Configura un supervisor con reinicio ante fallos, el mismo usuario, directorio, variables y volumen. Verifica que la cabecera indique el modo esperado. Entrega la invitación de `.panel/companies/olivo/invitation.txt` por canal privado y elimina el archivo tras la activación.
6. Confirma horario, zona, módulos, presupuesto y permisos con el dueño. Configura el dominio de envío y recepción de Resend y el aviso `email.received` a `/hooks/resend`. En Meta registra `/hooks/whatsapp`, completa el desafío y suscribe mensajes del número configurado. Usa la URL HTTPS completa en ambos casos. Verifica primero con buzones y números de prueba bajo control del negocio. No actives respuestas automáticas hasta validar contenido, bajas y tratamiento de datos con el dueño.

### Variables por empresa

| Variables | Uso |
| --- | --- |
| `PANEL_MODE` | Solo `live` con todas las credenciales de canal e IA habilita la conexión. Una instalación nueva sin ellas queda en prueba. Si una instalación real pierde claves, cambia de identidad de canal o se intenta reutilizar una demo, se bloquea el arranque para impedir mezcla de datos. |
| `PANEL_ORIGIN`, `PANEL_PORT` | Origen público HTTPS y puerto local, 4380 por defecto. |
| `PANEL_DATABASE_URL`, `PANEL_DATABASE_CA` | URI PostgreSQL directa, usuario y contraseña codificados en la URI, sin parámetros de consulta. CA opcional en archivo PEM. TLS obligatorio fuera del entorno local. |
| `OPENAI_API_KEY` | Proyecto con permiso para Responses y los dos modelos. No se requiere webhook de OpenAI. |
| `RESEND_API_KEY`, `RESEND_FROM`, `RESEND_WEBHOOK_SECRET` | Lectura de correo entrante y envío, dirección verificada de la empresa, firma Svix del endpoint. |
| `WA_ACCESS_TOKEN`, `WA_PHONE_ID`, `WA_APP_SECRET`, `WA_VERIFY_TOKEN` | Acceso de WhatsApp Cloud, identificador numérico del teléfono, firma de la aplicación y token privado del desafío. |
| `PANEL_BACKUP_DIR`, `PANEL_BACKUP_KEY` | Ruta absoluta ya montada y clave aleatoria de 32 bytes en Base64. Obligatorias en vivo o con PostgreSQL alojado. |

### Gasto y repetición

En Ajustes el dueño fija límites en USD. Valores iniciales de US$5 por día y US$50 por mes, con corte UTC. Cero impide llamadas. En Reportes se muestran tokens de entrada y salida, modelo, función, fecha, costo estimado y operaciones sin confirmar. Al 80 % aparece un aviso. Si la siguiente reserva no cabe, se evita la llamada y el mensaje entrante queda para una persona. El cupo independiente de 500 salidas al mes cuenta intentos encolados, incluso si su entrega resulta incierta.

La clasificación, extracción, resumen y pasos internos usan gpt-6-luna. La redacción para clientes usa gpt-6.2-sol. Se solicita caché implícita de 30 minutos con clave por empresa, modelo e instrucciones. Máximo de cuatro llamadas por evento, cero reintentos automáticos de IA, 800 tokens de salida por llamada, 32 000 bytes de petición, 6 000 caracteres finales para resúmenes y diez mensajes recientes más el objetivo inicial en el agente. No se envían imágenes ni documentos a la IA desde este panel.

El diario SQLite independiente confirma la reserva antes de llamar, aunque luego se revierta la transacción del CRM. Calcula una cota con bytes de entrada, margen de 2 048 y escritura de caché. Al recibir el uso, el diario acumula milmillonésimas de dólar enteras, sin redondear cada llamada al centavo. Los límites siguen configurándose en USD con dos decimales. La actualización y la restauración convierten los registros antiguos conservando los importes ya anotados, incluso las reservas pendientes. Los límites guardados por cada negocio se mantienen. Estas son las [tarifas oficiales](https://developers.openai.com/api/docs/pricing) para contexto corto y servicio estándar en USD por millón de tokens.

| Modelo | Entrada | Lectura de caché | Escritura 30 min | Salida |
| --- | ---: | ---: | ---: | ---: |
| gpt-6-luna | 0,10 | 0,01 | 0,125 | 0,50 |
| gpt-6.2-sol | 2 | 0,10 | 2,50 | 10 |

Con los máximos del panel, cada clasificación reserva hasta US$0,004656 y cada respuesta hasta US$0,09312. El presupuesto mensual inicial cubre 500 pares de clasificación y respuesta incluso con esas reservas máximas (US$48,888). El tope diario cubre al menos 50 pares de ese tamaño. El gasto real depende de los tokens utilizados. Los resúmenes, otras funciones y reservas sin confirmar también consumen presupuesto y pueden reducir la capacidad disponible.

Sin desglose se presupone escritura de caché. Sin confirmación se conserva la reserva y hay que conciliarla con el proveedor. El importe del panel es una estimación conservadora. Revisa las tarifas antes de contratar y configura también límites en el proveedor cuando estén disponibles. El límite interno excluye alojamiento, correo, WhatsApp e impuestos.

Cada aviso tiene una identidad estable, cada acción una clave y cada salida un registro único. El envío se reclama en una transacción antes de la llamada externa. Se vuelve a consultar la baja, el destino, el control humano y la ventana de WhatsApp. Una respuesta aceptada por el proveedor no garantiza recepción. Si el proceso cae durante una llamada o se pierde la respuesta, consulta el historial del proveedor antes de intervenir. El panel evita repetir el envío y puede quedar una entrega pendiente de aclarar. Las sesiones y los contadores de intentos residen en memoria y se reinician con el proceso.

## Copias y recuperación

El proceso genera la copia diaria al arrancar y revisa cada hora el día UTC. El destino externo recibe archivos `.crm` comprimidos y cifrados con AES-256-GCM. Se conservan las últimas 30 copias diarias y 30 manuales por negocio. Supervisa los errores de copia, el espacio y la fecha de la última copia en el destino. En local sin directorio externo se conserva el formato anterior de PGlite, sin cifrado propio. Usa disco cifrado.

1. Para una copia manual detén el proceso y ejecuta `npm run business -- backup olivo`. Guarda el archivo indicado y reinicia. Prueba restauraciones periódicas en un equipo aislado.
2. En una instalación limpia con el mismo identificador, versión y clave, configura una base nueva. Ejecuta `npm run business -- restore olivo /mnt/copias/olivo.2026-12-01.crm` con la ruta real. Nunca sobrescribas la base activa. Para una copia física local sigue la guía local.
3. El archivo externo incluye cuentas, historial, PDF, permisos, acciones y reservas. Las entregas en tránsito quedan como inciertas. La copia diaria puede perder cambios posteriores a su fecha. Con el servicio detenido, reconcilia bajas, envíos, permisos, pagos y gasto posteriores con las fuentes disponibles. Si faltan datos, mantén aislada la instalación.
4. Tras la revisión, retira el marcador privado `review-restore` del directorio de la empresa y arranca con las mismas credenciales y canal. El arranque en vivo se bloquea mientras exista. Si hace falta, recupera al dueño con `npm run business -- recover olivo` y elimina el código de un solo uso tras activarlo.

## Evidencia y límites

- Las diez regresiones se reprodujeron antes de corregirse. Se probó el reinicio tras forzar el cierre. `npm run check` incluye TypeScript, ESLint y Vitest. `npm run test:hosted` requiere initdb y pg_ctl de PostgreSQL 17 en PATH y un usuario de sistema sin privilegios. Levanta dos clústeres efímeros locales con usuario de aplicación sin superusuario ni BYPASSRLS. Se probaron lectura y escritura cruzadas, asignaciones, permisos, bloqueo de segunda conexión y rechazo de otro negocio. Las pruebas de copia física solo corren con PGlite.
- `python tests/business_browser.py` usa Playwright, Chromium y openpyxl. Se probaron dueño y empleado, anchos de 320 y 1366 px, y además vistas del dueño a 375 y 768 px en ambos idiomas. Se revisaron recortes, errores, importación, propuestas, cobro registrado y acceso denegado a ajustes.
- Las respuestas HTTP reproducidas son ejemplos sintéticos basados en los contratos documentados. Se probaron firmas inválidas, destinatario equivocado, avisos repetidos, dos aprobaciones, reintentos, bucles, techo de gasto, baja durante la cola, fallo de red, restauración hacia una instalación limpia con el mismo motor, clave incorrecta y rotación.
- [Verificar] Antes de entregar a un cliente, probar la conexión TLS y los permisos del proyecto Supabase concreto, recuperación hacia ese alojamiento, montaje físico externo, corte eléctrico de hardware, Windows, DNS, Caddy, certificados y supervisión en el servidor definitivo.
- [Verificar] Con autorización del cliente, validar disponibilidad y tarifas de modelos, aciertos de caché, calidad de las respuestas, dominio y entrega de correo, suscripciones, firmas emitidas por los proveedores, permisos del número y ventana de WhatsApp. No se usaron cuentas reales ni se facturó consumo. El panel no concilia automáticamente cargos externos ni confirma lectura de mensajes.

## Documentación oficial consultada

- OpenAI · [Responses](https://developers.openai.com/api/reference/resources/responses/methods/create), [caché](https://developers.openai.com/api/docs/guides/prompt-caching), [precios](https://developers.openai.com/api/docs/pricing), [Luna](https://developers.openai.com/api/docs/models/gpt-6-luna) y [Sol](https://developers.openai.com/api/docs/models/gpt-6.2-sol).
- Resend · [enviar](https://resend.com/docs/api-reference/emails/send-email), [firmas](https://resend.com/docs/webhooks/verify-webhooks-requests), [correo recibido](https://resend.com/docs/webhooks/emails/received) y [contenido](https://resend.com/docs/api-reference/emails/retrieve-received-email).
- Meta · [mensajes](https://developers.facebook.com/documentation/business-messaging/whatsapp/messages/send-messages), [firmas](https://developers.facebook.com/docs/graph-api/webhooks/getting-started) y [texto entrante](https://developers.facebook.com/documentation/business-messaging/whatsapp/webhooks/reference/messages/text).
- [PostgreSQL en Supabase](https://supabase.com/docs/guides/database/connecting-to-postgres) y [HTTPS automático de Caddy](https://caddyserver.com/docs/automatic-https).
