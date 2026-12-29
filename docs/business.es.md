# Instalar el CRM PostgreSQL local

Usa Node 24 y una copia de la rama `panel-real`. En la raíz instala dependencias una vez con `npm ci`. El equipo debe tener disco local privado y cifrado. El CRM de empresa usa PGlite y funciona sin cuentas. Sin credenciales, los canales y la IA de este arranque están simulados. Para PostgreSQL alojado, copias externas, claves y HTTPS consulta el [informe de operación](panel-real-report.md).

## Crear una empresa

```sh
npm run business -- install olivo "Taller Olivo" owner@olivo.test "#175249" ./logo.png
```

El instalador pide la zona horaria del negocio. Escribe un nombre IANA, por ejemplo `America/Mexico_City`. Para una instalación sin preguntas, añade `--zone America/Mexico_City` al final del comando. Una zona inválida detiene el proceso antes de crear los datos.

El logo es un PNG opcional de hasta 150 000 bytes. El color también es opcional. Usa un identificador único de letras minúsculas, números y guiones. El nombre, logo y color se guardan en PostgreSQL. Para probar sin archivo omite `./logo.png`.

1. Ejecuta `npm run business -- start olivo`. Abre http://127.0.0.1:4380 en el mismo equipo. El instalador deja la invitación del dueño en `.panel/companies/olivo/invitation.txt`. Entrégala en privado y elimina el archivo después de activarla. No subas la carpeta de datos a Git.
2. En el primer acceso usa el correo invitado, el código de un solo uso y una contraseña nueva de 14 a 200 caracteres. La invitación dura 48 horas. Después entra sin código. Desde Ajustes invita al equipo. Entrega a cada persona su código por un canal privado. Si caduca un código de empleado, vuelve a invitarlo. Desactiva accesos al terminar una relación laboral.
3. En Ajustes elige zona horaria, horario, idioma, días y módulos. El bot necesita captura y citas. Usa los campos de cada módulo. Por ejemplo, en Facturación introduce 14 como plazo de pago en días. El panel controla el directorio de salida, el modo de revisión y los canales. Los módulos de reseñas usan un enlace ficticio. Consulta los README de los módulos para conocer sus campos.
4. En Contactos importa una primera hoja XLSX o CSV UTF-8 con encabezados `Name,Email,Phone,Company` o `Nombre,Correo,Teléfono,Empresa`. Se requiere nombre y correo o teléfono. Usa texto para los teléfonos. Máximo 1 000 filas y 2 MB. La coincidencia normalizada de correo o teléfono omite la fila. El dueño asigna el lote, revisa las filas con errores y confirma solo las válidas. Exportar devuelve un CSV de los contactos accesibles.
5. Prueba con dos empleados. Crea una ficha asignada al primero y verifica que el segundo no la ve. Abre Conversaciones para simular un mensaje. Los ejemplos usan dominios .test y teléfonos como +15125550105. Entrega el [manual imprimible en PDF](manual-cliente.pdf).

## Operación y copias

Ejecuta un proceso por empresa. Para otro puerto establece `PANEL_PORT`. Para usar el teléfono coloca un proxy privado HTTPS en el mismo equipo, conserva Host y Origin y establece `PANEL_ORIGIN` con el origen HTTPS exacto sin barra final. No expongas archivos, claves ni registros de los cuerpos de las solicitudes. La sesión dura una hora. El límite por minuto es de 5 fallos por cuenta y origen, 12 por cuenta y 60 por origen. En Mi cuenta cambia la contraseña. En Ajustes el dueño puede recuperar o reactivar empleados con un código de 30 minutos. Para recuperar al dueño, detén el proceso y ejecuta `npm run business -- recover olivo`. Entrega el nuevo archivo invitation.txt en privado y elimínalo después del uso.

El arranque crea una copia diaria UTC en `.panel/companies/olivo/backups` y revisa cada hora si toca la siguiente. Conserva copias cifradas en otro dispositivo, revisa el espacio y define la retención. Para hacer una copia nueva ahora, detén el proceso con Ctrl+C y ejecuta

```sh
npm run business -- backup olivo
npm run business -- restore olivo-recuperado "ruta-al-archivo.tar.gz"
npm run business -- start olivo-recuperado
```

Usa la ruta que imprimió el primer comando y un destino nuevo. Restaura únicamente archivos propios de confianza con la misma versión de PGlite. La copia contiene cuentas, hashes, configuración, PDF, historial y mensajes. Antes de volver a usarla revisa cambios posteriores, bajas, usuarios desactivados, invitaciones y pagos. Después de un apagado brusco vuelve a ejecutar start. El sistema libera el bloqueo del proceso al terminar. No borres archivos de bloqueo con el panel en uso.

`npm run panel` sigue abriendo la demo SQLite anterior. Es independiente del CRM PostgreSQL y no importa automáticamente sus datos.
