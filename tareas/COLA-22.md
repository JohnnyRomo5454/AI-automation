# Cola 22: Formatos: n8n completo
**Fase 5** · Modelo: Sonnet 5.6 · Esfuerzo: Medio

Lee `CLAUDE.md` antes de empezar. Todo es demo: CRM mock, IA mock y datos inventados. No pidas cuentas, llaves ni pruebas.

## 0. Candado y revisión
- Si `ESTADO.md` dice `en_progreso` con otra cola, **no empieces**: avisa y termina.
- Pon `ESTADO.md` en `en_progreso` (cola 22 y la hora), haz commit y push.

Antes de empezar, revisa la **Cola 21** como crítico exigente:
1. Corre `npm run check` y solo las demos de la Cola 21 (`npm ci` solo si cambió package.json).
2. Lee **solo lo que cambió** en la Cola 21 (`git log` y `git diff` de sus commits) y su `REPORTE.md`. No releas todo el repo.
3. Escribe `REVISIONES/cola-21.md` con el veredicto APROBADA o CORREGIR, los problemas por gravedad y qué falta para venderlo.
4. **Si el veredicto es CORREGIR, arregla todo primero** y vuelve a correr `npm run check`. Recién ahí sigue con esta cola.

## 1. Tareas
- [ ] Revisar y completar `n8n/*.json` de los 15 módulos: que sean JSON válido de n8n, con nodos de IA donde aplique [VERIFICAR la versión de nodos]
- [ ] Script `npm run validate:n8n` que valide estructura (nodos, conexiones, sin llaves pegadas) y que corra en CI
- [ ] `docs/n8n.md`: cómo importar cada flujo y qué credenciales pide

## 2. Cierre (obligatorio)
1. `npm run check` en verde, y las demos de esta cola funcionando.
2. Escribe `REPORTE.md`: cola 22, qué se hizo, qué falló o quedó BLOQUEADO y por qué, y los avisos EN MAYÚSCULAS si algo afecta a otros módulos.
3. Marca esta cola como hecha en `TAREAS.md` y su avance en `PLAN.md`.
4. Pon `ESTADO.md` en `libre` (última cola 22), haz commit y push.
5. Responde con un resumen de 4 líneas en español: qué hiciste, el veredicto de la revisión y lo que sigue (`tareas/COLA-23.md`).
