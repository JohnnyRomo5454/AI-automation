# Instalar el panel de un negocio

## Verlo antes de instalar

Usa Node.js 24 LTS y una copia de la rama `panel`. En Windows, abre la carpeta del proyecto y ejecuta en PowerShell

```powershell
.\demo-panel.cmd
```

La primera vez descarga las dependencias. En cualquier sistema con dependencias instaladas, `npm run panel` abre el navegador. Si el sistema impide abrirlo, entra en http://127.0.0.1:4310. Detén el proceso con Ctrl+C.

Elige **Dueño → Entrar → Prueba**. Usa solo datos inventados. Envía la consulta, edita y aprueba la propuesta y adelanta el seguimiento. En la ficha agenda la visita, abre Nueva factura, indica el concepto y el precio, abre el PDF y registra el pago. Verifica el resumen semanal. Para probar la baja vuelve a Prueba y usa el mismo correo con el texto BAJA. Para otra visita usa un correo nuevo.

Esta demo solo escucha en la máquina local, admite ambos perfiles sin contraseña y conserva datos en `.panel/demo.sqlite`. No lee las claves del negocio, no expone webhooks ni usa proveedores reales. El avance simula que llegó el primer día de seguimiento y ejecuta el módulo sobre los registros de la demo. No publiques la demo en Internet.

## Instalación privada

1. Prepara un equipo con disco local persistente y cifrado, una cuenta de sistema exclusiva y respaldo fuera del equipo. Usa un directorio privado por negocio. Instala Node 24 y Git. Desde una terminal en la carpeta del proyecto ejecuta

   ```sh
   npm ci
   npm run client -- new olivo --modules lead-capture,instant-reply,follow-up,appointments,deal-to-invoice,weekly-report,collections
   ```

2. En `clients/olivo/client.json` sustituye los ejemplos. Para empezar puedes usar este archivo de prueba. La dirección de prueba solo activa el aislamiento. El panel descarta los envíos en este modo.

   ```json
   {
     "company": "Taller Olivo",
     "language": "es",
     "channels": ["email"],
     "businessHours": {"timezone":"America/Mexico_City","days":[1,2,3,4,5],"start":"09:00","end":"18:00"},
     "testMode": {"email":"pruebas@olivo.test"},
     "modules": {
       "lead-capture": {}, "instant-reply": {}, "follow-up": {},
       "appointments": {}, "deal-to-invoice": {}, "weekly-report": {}, "collections": {}
     }
   }
   ```

3. En `clients/olivo/.env` define `PANEL_OWNER` y, si hace falta, `PANEL_STAFF` con contraseñas aleatorias distintas, mínimo 14 caracteres cada una. Genera aparte `HOOK_TOKEN` de al menos 24 caracteres aleatorios. Usa un gestor de contraseñas. Restringe permisos de lectura y nunca guardes esa carpeta en Git. Para este arranque usa `AI_PROVIDER=mock`. El panel siempre abre SQLite en `clients/olivo/data/crm.sqlite` o en `DATA_DIR/crm.sqlite` si defines esa variable de sistema.
4. Ejecuta `npm run panel -- olivo`. Entra en http://127.0.0.1:4310. Este comando inicia los módulos y el panel en **un solo proceso**. No arranques otro servidor para la misma base. El comando anterior `npm run client -- start` sigue disponible para instalaciones sin interfaz y admite `CRM_PROVIDER=local` con `CRM_FILE` apuntando a una ruta privada. No comparte el control de revisión del panel.
5. Para usar el teléfono configura un proxy privado HTTPS en el mismo servidor. Define `PANEL_ORIGIN` con el origen HTTPS exacto, sin barra final, conserva Host y Origin y reenvía a 127.0.0.1 en `PANEL_PORT` (4310 por defecto). No registres cuerpos, cabeceras, parámetros ni cookies. Mantén el puerto siguiente reservado para webhooks. La sesión dura una hora. Cinco fallos bloquean las entradas durante la ventana de un minuto para toda la instalación.
6. Comprueba con datos ficticios los dos roles. El empleado puede atender mensajes, gestionar fichas, citas, tareas y seguimientos. Solo el dueño tiene acceso a facturas, PDF, pagos, resumen y ajustes. La ficha admite alta manual por correo con seguimiento inicialmente en pausa. En Ajustes se guardan horarios, días, textos de seguimiento y módulos en la base. Los días de semana van de 0 (domingo) a 6. Los de seguimiento son días desde el cambio de etapa y deben ir en orden creciente. Al desactivar una dependencia desactiva también los módulos que la necesitan.
7. Para operar con datos reales, prepara una base limpia, revisa con el negocio los textos, permisos, condiciones de contacto, impuestos y numeración. Configura los canales autorizados, quita `testMode` y reinicia. Para email se requieren `RESEND_API_KEY` y `EMAIL_FROM`. Para WhatsApp añade `whatsapp` a los canales y configura `WHATSAPP_ACCESS_TOKEN`, `WHATSAPP_PHONE_NUMBER_ID`, `WHATSAPP_APP_SECRET` y `WHATSAPP_VERIFY_TOKEN`. El bot necesita captura y citas. Verifica consentimiento, plantillas y versión de API. Antes de activar IA externa acuerda el tratamiento de datos y el límite de gasto. No se requiere IA externa para usar el panel.

## Entrada y operación

El servidor de webhooks escucha en 127.0.0.1, puerto del panel más uno. Publica solo las rutas necesarias con HTTPS. El token viaja entre servidores en la cabecera `x-hook-token`. Nunca lo pongas en un formulario público.

- `POST /hooks/replies` y `/hooks/forms` reciben JSON como `{"id":"correo-123","email":"ana@olivo.test","name":"Ana","text":"Quiero una visita"}`. Usa un identificador único estable por mensaje, incluso cuando reintentes. Los dos endpoints comparten identificadores.
- `POST /hooks/payments`, `/hooks/conversations` y `/hooks/hours` delegan en los módulos habilitados. Además del token exigen la cabecera `Idempotency-Key` con un identificador estable del evento. Consulta los formatos de los módulos. La respuesta HTTP confirma recepción.
- `/hooks/whatsapp` usa la verificación y firma del motor cuando está configurado. En la bandeja se revisan los borradores. La respuesta manual toma el control. En una baja se bloquean los envíos. Si figura **Verificar entrega**, comprueba el estado con el proveedor antes de hacer nada. Un fallo entre el registro y el envío puede dejar un mensaje sin entregar.
- Las citas manuales usan UTC y duran una hora. Las facturas son en USD. Indica el importe en unidades con dos decimales como máximo. Marcar pagada registra el pago completo ya recibido, sin mover dinero. El PDF es comercial y requiere revisión fiscal local. El resumen incluye los siete días recientes y las métricas de los días completos anteriores.

## Copia y recuperación

SQLite usa WAL y sincronización completa. Al iniciar y cada hora se comprueba si toca crear la copia del día UTC en `data/backups/crm.sqlite/AAAA-MM-DD.sqlite`. La copia incluye los PDF del panel, los controles, las operaciones y sus ajustes. Mantén también una copia cifrada y separada del directorio del cliente, incluidas sus claves. Vigila espacio y antigüedad de las copias. No hay borrado automático. Copiar solo el archivo principal mientras el servidor está activo puede perder datos.

1. Detén el panel. Conserva toda la carpeta de datos original, incluidos los archivos auxiliares. Crea una carpeta privada vacía para la recuperación.
2. Desde la raíz, adapta la fecha y las rutas. El destino debe ser nuevo.

   ```sh
   npm run panel -- restore clients/olivo/data/backups/crm.sqlite/2026-07-01.sqlite clients/olivo/recuperado/crm.sqlite
   ```

3. La herramienta comprueba integridad antes y después. Con el servidor parado, cambia el nombre de la carpeta de datos original y pon la recuperada en su lugar. Arranca aislado en modo de prueba. Comprueba fichas, facturas, PDF y bajas. Concilia los mensajes, pagos y bajas posteriores a la copia antes de reactivar los canales. La restauración no puede conocer esas operaciones.

## Alcance comprobado

Se probó en Linux con Node 24, Chromium, datos inventados y canales simulados. Ejecuta `npm run check`. Para repetir la prueba visual con la demo en marcha instala Python Playwright y Chromium y ejecuta `python tests/panel_browser.py`. La prueba modifica únicamente registros de la demo.

Quedan pendientes de verificación Windows y la apertura automática allí, dispositivos físicos, proxy y certificados del negocio, entrada y entrega reales, modelos externos, validez fiscal, fallos del disco y corte eléctrico físico. El cierre abrupto probado es de proceso. La protección contra duplicados usa identificadores estables. No puede reconocer dos operaciones independientes con claves distintas como un único hecho. Las sesiones son por perfil y la limitación de intentos reside en memoria. La base local requiere protección del sistema operativo. El navegador autorizado muestra datos necesarios durante la sesión, sin almacenamiento web, y un PDF descargado queda bajo control del usuario.

El panel no carga los adaptadores personalizados de las extensiones ni expone todos los webhooks del comando anterior. Revisa por separado cualquier integración adicional. Los textos operativos que aportan los módulos y los registros previos pueden conservar su idioma original.
