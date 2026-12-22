# Cola 07: Módulo 6: Verificación de pagos por transferencia
**Fase 2** · Modelo: Sonnet 5.6 · Esfuerzo: Alto

Lee `CLAUDE.md` antes de empezar. Todo es demo: CRM mock, IA mock y datos inventados. No pidas cuentas, llaves ni pruebas.

## 0. Candado y revisión
- Si `ESTADO.md` dice `en_progreso` con otra cola, **no empieces**: avisa y termina.
- Pon `ESTADO.md` en `en_progreso` (cola 07 y la hora), haz commit y push.

Antes de empezar, revisa la **Cola 6** como crítico exigente:
1. Corre `npm run check` y solo las demos de la Cola 6 (`npm ci` solo si cambió package.json).
2. Lee **solo lo que cambió** en la Cola 6 (`git log` y `git diff` de sus commits) y su `REPORTE.md`. No releas todo el repo.
3. Escribe `REVISIONES/cola-06.md` con el veredicto APROBADA o CORREGIR, los problemas por gravedad y qué falta para venderlo.
4. **Si el veredicto es CORREGIR, arregla todo primero** y vuelve a correr `npm run check`. Recién ahí sigue con esta cola.

## 1. Tareas
Módulo `modulos/payment-verification/`

- Entrada: comprobante (texto o imagen) y factura o pedido pendiente
- Paso de IA: extraer el monto, la fecha, el banco, la referencia y el titular
- Reglas en código (no en la IA): monto exacto o con tolerancia, fecha válida y referencia no usada antes, para detectar duplicados
- Resultado: aprobado, rechazado o revisión humana. **Nunca se aprueba solo por la IA si algo no cuadra**
- Nota en el CRM y alerta si hay sospecha

Estructura del módulo, según CLAUDE.md:
- `src/` con la lógica, que usa solo `CrmAdapter` y `AiAdapter`
- Tests `*.test.ts`, que cubren casos normales, bordes y errores
- `config.example.json`, donde la IA se apaga con `ai.enabled: false`
- `demo.ts` y el script `npm run demo:payment-verification` en package.json, sin llaves y que se vea bonito en la terminal
- `n8n/payment-verification.json`: el flujo n8n equivalente, importable [VERIFICAR nombres de nodos]
- `README.md` en inglés con: Problem, Solution, AI features, How it adapts to your process, Supported CRMs, Demo, Setup y el guion de video de 1 minuto
- `README.es.md` corto
- Actualizar la fila del módulo en la tabla del README principal: ✅ y link al README del módulo

## 2. Cierre (obligatorio)
1. `npm run check` en verde, y las demos de esta cola funcionando.
2. Escribe `REPORTE.md`: cola 07, qué se hizo, qué falló o quedó BLOQUEADO y por qué, y los avisos EN MAYÚSCULAS si algo afecta a otros módulos.
3. Marca esta cola como hecha en `TAREAS.md` y su avance en `PLAN.md`.
4. Pon `ESTADO.md` en `libre` (última cola 07), haz commit y push.
5. Responde con un resumen de 4 líneas en español: qué hiciste, el veredicto de la revisión y lo que sigue (`tareas/COLA-08.md`).
