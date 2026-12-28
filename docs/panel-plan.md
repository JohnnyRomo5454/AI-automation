# Panel para un negocio

Una instalación y un proceso por negocio. Base SQLite local en disco privado. El servidor genera HTML en español o inglés sin almacenamiento web. Solo muestra los datos necesarios a una sesión autorizada. El modo demostración usa una carpeta aparte, IA simulada y canales locales.

## Pantallas y permisos

- Entrada por contraseña, límite de intentos, caducidad y salida. El servidor comprueba el rol en cada operación.
- Hoy muestra conversaciones pendientes y tareas por atender. Clientes permite buscar, cambiar etapa y consultar mensajes, notas, tareas, citas y facturas.
- Bandeja permite revisar y editar propuestas, tomar el control o responder manualmente. Seguimientos permite pausar, reanudar y cancelar. Ambos roles operan estas pantallas.
- Solo el dueño emite facturas, consulta PDF y vencimientos, registra pagos, ve el resumen semanal y configura textos, días, horarios y módulos.
- Prueba permite simular la entrada y recorrer las mismas operaciones del dueño sin proveedores externos.

## Datos y garantías

TableCrm conserva los contratos de contactos, leads, etapas, ventas, notas, tareas, citas y equipo. Migraciones versionadas, sincronización completa y copia diaria comprobada. Importes en centavos en disco con conversión en el límite del contrato existente. Guardar mensajes, estado de control, configuración y claves de operaciones en la misma base. Serializar operaciones y rechazar repeticiones. Bloquear envíos por baja y automatizaciones en control humano. Ante un envío externo incierto, evitar reenvío automático y pedir revisión.

## Fases

1. Adaptador, contratos, copias, recuperación, entrada y primera vista protegida.
2. Pantallas operativas, módulos, configuración, simulación y arranque en Windows.
3. Auditoría de permisos, repeticiones, recuperación y anchos desde 320 px. Regresiones y guía de instalación con límites comprobados.

Cerrar cada fase con npm run check, prueba en navegador y commit en panel. Sin cuentas reales.
