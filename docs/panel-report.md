> Informe histórico de la rama panel. Para la versión actual consulta [panel-real](panel-real-report.md).

# CRM de empresa · Informe de entrega

**Alcance.** El panel funciona en local con datos ficticios. El precio del paquete es US$349 por instalación y US$69 al mes por empresa. La aplicación muestra el plan y aplica el cupo. La contratación y el cobro de la suscripción quedan fuera del panel.

## Qué funciona

- Un directorio y un proceso por empresa. PostgreSQL integrado mediante PGlite, dos migraciones y un adaptador de CrmAdapter que reutiliza TableCrm. Los importes del trato, la factura y el pago se guardan en centavos enteros. La interfaz del motor conserva su contrato en unidades de moneda.
- Invitación con caducidad de 48 horas, contraseña derivada con scrypt, límite de intentos y sesión de una hora. El dueño administra la empresa. Cada empleado opera con registros asignados bajo su propio rol de PostgreSQL y políticas de fila. Todos ven las etapas y el contador de la empresa. El dueño puede reasignar la ficha y desactivar accesos.
- Inicio, contactos, tablero de tratos, tareas, citas, conversaciones y reportes en español e inglés. El dueño también ve automatizaciones y ajustes, importa CSV o XLSX, revisa los PDF y registra pagos. Cada usuario exporta su propia vista en CSV. La deduplicación usa coincidencia de correo o teléfono normalizado, sin fusionar nombres parecidos.
- El panel reutiliza los 15 módulos del motor. Los interruptores, el idioma del negocio, los horarios y los días de seguimiento se editan en pantalla. Las opciones específicas se editan como JSON. El historial muestra los últimos 50 eventos por módulo con hora UTC, resultado y, en las ejecuciones programadas, cambios y salidas. Los estados técnicos y algunos textos generados por los módulos conservan el idioma original.
- Desde Conversaciones el dueño simula entradas. Se pueden corregir y aprobar borradores, responder a mano, suspender la automatización y respetar bajas. La facturación produce PDF para revisión. El resumen semanal se consulta en Reportes. Los envíos y los pagos son registros locales.
- Cada salida simulada única consume una unidad del cupo mensual compartido. El aviso aparece desde 400, el límite es 500 y el periodo cambia el primer día del mes UTC. Los mensajes entrantes, propuestas y tareas internas no cuentan. El registro, la clave de envío y el consumo se confirman en la misma transacción. Un reintento debe conservar su clave. Una nueva acción deliberada tiene una clave nueva.

## Evidencia y revisión

- `npm run check` ejecuta TypeScript, ESLint y Vitest. La primera fase pasó 1 514 pruebas. La segunda incluye pruebas del contrato PostgreSQL, intentos de acceso y escritura entre empleados, invitaciones caducadas, baja de una cuenta con sesión abierta, reasignación, archivos inválidos, doble envío simultáneo, respuestas sobre conversaciones desactualizadas, bajas y límites de consumo. La demo general y las 15 demos individuales se ejecutaron en local.
- `python tests/business_browser.py` usa Playwright, Chromium y openpyxl. Probado en Linux a 320, 375, 768 y 1 366 píxeles en ambos idiomas. Recorre nueve pantallas, revisa desbordamientos y prueba invitación, importación repetida del mismo Excel, conversación, venta, PDF enlazado, registro del pago, tarea, cita, acceso denegado a Ajustes y exportación de empleado. El manual se imprimió en una página tamaño carta con Chromium.
- La revisión corrigió la reutilización de la copia matinal al pedir una manual, la permanencia de notas después de reasignar una ficha, la exposición de la ruta temporal del PDF en tareas y la aprobación de borradores de un módulo apagado. Hay pruebas de regresión en `tests/business.test.ts`. Se restauraron copias en directorios nuevos y se comprobaron credenciales, datos y aislamiento entre empleados.

## Qué necesita cada cliente

1. Un equipo con Node 24, disco privado cifrado y espacio para la base y las copias. Un responsable debe mantener activo el proceso para ejecutar trabajos y copias. Hace falta un origen HTTPS privado para otros dispositivos.
2. Nombre, color, logo PNG opcional, correo del dueño, lista de empleados, asignaciones, zona horaria, días, datos de prueba y textos aprobados. La interfaz de tratos usa USD. Las citas se ingresan en UTC y duran una hora.
3. Una política de acceso, bajas, conservación y eliminación. La copia diaria se crea al arrancar y se revisa cada hora. Para resistir la pérdida del disco hay que mantener una copia cifrada fuera del equipo. Al recuperar se deben conciliar los cambios posteriores al respaldo, incluidos envíos, bajas y pagos. La base por sí sola no puede deducir lo ocurrido después de la copia.
4. Seguir la [guía de instalación y recuperación](business.es.md) y entregar el [manual de una página](manual-cliente.html).

## Límites de las pruebas

Se usaron datos sintéticos, IA simulada y canales locales. No se solicitaron credenciales ni se gastó dinero. Quedan pendientes de verificación los contratos, costes, consentimiento, webhooks, reintentos y entregas de cualquier proveedor externo. No hubo publicación de reseñas, envío de documentos, correo o WhatsApp reales, conciliación bancaria ni cobro de dinero. No se evaluó Supabase remoto.

Se probaron tamaños de pantalla en Chromium, sin teléfonos físicos, Safari ni Windows para este arranque. No se simuló un corte eléctrico físico ni un disco dañado. No se midió la carga máxima, la alta disponibilidad ni la recuperación ante la pérdida completa del equipo. Las copias son locales y no tienen rotación automática. Hay que validar el despliegue HTTPS, la protección del equipo, los permisos del sistema y la recuperación antes de introducir datos reales. La instalación está pensada para un proceso por empresa.

## Presupuesto mensual por empresa

Estimación para tomar decisiones, sin cotizaciones de proveedores. El coste de uso local de servicios externos durante estas pruebas fue US$0.

| Partida | Supuesto de planificación | US$ al mes |
| --- | --- | ---: |
| Equipo o alojamiento | Presupuesto asignado por empresa | 10 |
| Copias | Presupuesto de almacenamiento externo | 3 |
| Soporte | Media hora a US$30/h | 15 |
| Mensajes e IA | 500 salidas a US$0,02 de coste combinado supuesto | 10 |
| **Total estimado a cupo completo** | | **38** |

Con esos supuestos quedan US$31 de los US$69 antes de impuestos, comisiones, incidencias y desarrollo. Una hora adicional de soporte dejaría US$1. El cálculo general es US$13 de infraestructura y copias más horas de soporte por tarifa más consumo de mensajería e IA. Si la IA también factura entradas, tokens o tareas internas hay que sumarlos por separado. Los US$349 de instalación se cobran una sola vez y no forman parte de este margen mensual. Confirmar precios, soporte y requisitos de cada negocio antes de ofrecer el servicio con canales reales.
