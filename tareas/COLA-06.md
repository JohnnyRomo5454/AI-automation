# Cola 06: Cobranza + horas de personal
**Fase 2** · Modelo: Sonnet 5.6 · Esfuerzo: Alto

Lee `CLAUDE.md` antes de empezar. Todo es demo: CRM mock, IA mock y datos inventados. No pidas cuentas, llaves ni pruebas.

## 0. Candado y revisión
- Si `ESTADO.md` dice `en_progreso` con otra cola, **no empieces**: avisa y termina.
- Pon `ESTADO.md` en `en_progreso` (cola 06 y la hora), haz commit y push.

Antes de empezar, revisa la **Cola 05** como crítico exigente:
1. Corre `npm run check` y solo las demos de la Cola 05 (`npm ci` solo si cambió package.json).
2. Lee **solo lo que cambió** en la Cola 05 (`git log` y `git diff` de sus commits) y su `REPORTE.md`. No releas todo el repo.
3. Escribe `REVISIONES/cola-05.md` con el veredicto APROBADA o CORREGIR, los problemas por gravedad y qué falta para venderlo.
4. **Si el veredicto es CORREGIR, arregla todo primero** y vuelve a correr `npm run check`. Recién ahí sigue con esta cola.

## 1. Tareas
Haz las partes en orden y cierra cada una (tests en verde y commit) antes de pasar a la siguiente.

### Parte 1: Cobranza de facturas vencidas
Módulo `modulos/collections/`

- Lista de facturas con vencimiento y estado (mock)
- Recordatorios escalonados (antes de vencer, al vencer, +7 y +15 días) con tono creciente
- Se detiene al registrar el pago
- Paso de IA: redactar cada recordatorio, respetuoso y en el idioma del cliente
- Reporte de cuentas por cobrar por antigüedad

Estructura del módulo, según CLAUDE.md:
- `src/` con la lógica, que usa solo `CrmAdapter` y `AiAdapter`
- Tests `*.test.ts`, que cubren casos normales, bordes y errores
- `config.example.json`, donde la IA se apaga con `ai.enabled: false`
- `demo.ts` y el script `npm run demo:collections` en package.json, sin llaves y que se vea bonito en la terminal
- `n8n/collections.json`: el flujo n8n equivalente, importable [VERIFICAR nombres de nodos]
- `README.md` en inglés con: Problem, Solution, AI features, How it adapts to your process, Supported CRMs, Demo, Setup y el guion de video de 1 minuto
- `README.es.md` corto
- Actualizar la fila del módulo en la tabla del README principal: ✅ y link al README del módulo

### Parte 2: Horas y pagos de personal
Módulo `modulos/staff-hours/`

- Registro de horas por empleado y proyecto (entrada por formulario o mensaje)
- Cálculo de pago por tarifa, horas extra configurables y resumen semanal y quincenal
- Paso de IA: entender mensajes libres como "hoy trabajé 8h en la obra de Main St" y convertirlos en registros, con confirmación
- Exportar a CSV y a PDF de resumen
- Alerta de horas faltantes o fuera de lo normal

Estructura del módulo, según CLAUDE.md:
- `src/` con la lógica, que usa solo `CrmAdapter` y `AiAdapter`
- Tests `*.test.ts`, que cubren casos normales, bordes y errores
- `config.example.json`, donde la IA se apaga con `ai.enabled: false`
- `demo.ts` y el script `npm run demo:staff-hours` en package.json, sin llaves y que se vea bonito en la terminal
- `n8n/staff-hours.json`: el flujo n8n equivalente, importable [VERIFICAR nombres de nodos]
- `README.md` en inglés con: Problem, Solution, AI features, How it adapts to your process, Supported CRMs, Demo, Setup y el guion de video de 1 minuto
- `README.es.md` corto
- Actualizar la fila del módulo en la tabla del README principal: ✅ y link al README del módulo

## 2. Cierre (obligatorio)
1. `npm run check` en verde, y las demos de esta cola funcionando.
2. Escribe `REPORTE.md`: cola 06, qué se hizo, qué falló o quedó BLOQUEADO y por qué, y los avisos EN MAYÚSCULAS si algo afecta a otros módulos.
3. Marca esta cola como hecha en `TAREAS.md` y su avance en `PLAN.md`.
4. Pon `ESTADO.md` en `libre` (última cola 06), haz commit y push.
5. Responde con un resumen de 4 líneas en español: qué hiciste, el veredicto de la revisión y lo que sigue (`tareas/COLA-07.md`).
