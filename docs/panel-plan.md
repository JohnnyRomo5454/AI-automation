# CRM para pequeñas empresas · rama panel

Un paquete de US$349 por instalación y US$69 al mes, hasta 500 mensajes salientes. Un proceso y una base por empresa. El nuevo arranque utiliza PostgreSQL local (PGlite). El arranque anterior y las demos conservan SQLite y los demás adaptadores.

## Fase 1 · Instalación, datos y acceso

- Adaptar TableCrm, migraciones y pruebas del contrato. Transacciones con un rol PostgreSQL por usuario, políticas de fila y verificación de referencias. Los empleados solo operan con registros asignados. El dueño ve toda su empresa.
- Instalación en un comando con nombre, colores y logo. Invitación inicial privada, alta de empleados por invitación de un uso, contraseñas derivadas con sal, sesiones y límite de intentos. Sin registro público.
- Copias locales y restauración a un destino nuevo. Probar permisos con dos empleados, intentos de escritura cruzada, errores y recuperación.

## Fase 2 · Operación, auditoría y entrega

- Inicio, contactos, tratos por etapa, tareas, citas, conversaciones, reportes y ajustes bilingües adaptados al móvil. Importar XLSX o CSV con normalización y deduplicación. Exportar CSV según permisos.
- Reutilizar módulos y canales simulados. El dueño administra configuración e historial. Revisar respuestas, respetar bajas y control humano. Registrar la clave de operación y el consumo mensual junto con cada salida. Avisar desde 400 y bloquear en 500.
- Probar casos límite, demos y recorridos de Chromium en móvil y escritorio. Revisar fugas de datos, repeticiones, errores, restauración y textos. Guía de instalación, manual de una página e informe de alcance y costes.

Cada fase cierra con npm run check, pruebas negativas y de permisos, commit y publicación únicamente en panel. Solo datos ficticios y servicios simulados. El despliegue remoto queda fuera de las pruebas locales.
