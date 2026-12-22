# Cola 26: Auditoría final y FINAL.md
**Fase 6** · Modelo: Opus 5.6 · Esfuerzo: Alto

Lee `CLAUDE.md` antes de empezar. Todo es demo: CRM mock, IA mock y datos inventados. No pidas cuentas, llaves ni pruebas.

## 0. Candado y revisión
- Si `ESTADO.md` dice `en_progreso` con otra cola, **no empieces**: avisa y termina.
- Pon `ESTADO.md` en `en_progreso` (cola 26 y la hora), haz commit y push.

Antes de empezar, revisa la **Cola 25** como crítico exigente:
1. Corre `npm run check` y solo las demos de la Cola 25 (`npm ci` solo si cambió package.json).
2. Lee **solo lo que cambió** en la Cola 25 (`git log` y `git diff` de sus commits) y su `REPORTE.md`. No releas todo el repo.
3. Escribe `REVISIONES/cola-25.md` con el veredicto APROBADA o CORREGIR, los problemas por gravedad y qué falta para venderlo.
4. **Si el veredicto es CORREGIR, arregla todo primero** y vuelve a correr `npm run check`. Recién ahí sigue con esta cola.

## 1. Tareas
- [ ] Auditoría completa como cliente exigente:
  - `npm ci`, `npm run check` y **todas** las demos
  - CI en verde
  - Ninguna llave ni dato real en el repo (buscar patrones de llaves)
  - Todos los README completos y sin enlaces rotos
- [ ] Corregir todo lo que encuentre
- [ ] `FINAL.md` con:
  - Qué hay
  - Cómo correr cada demo
  - Lista de pendientes `[VERIFICAR]`
  - Qué hacer cuando llegue un cliente (llaves, adaptador y config)
  - Lo que Johnny tiene que hacer: grabar los videos y poner `[UPWORK_LINK]` y `[VIDEO_LINK]`
- [ ] Marcar `PLAN.md` completo

## 2. Cierre (obligatorio)
1. `npm run check` en verde, y las demos de esta cola funcionando.
2. Escribe `REPORTE.md`: cola 26, qué se hizo, qué falló o quedó BLOQUEADO y por qué, y los avisos EN MAYÚSCULAS si algo afecta a otros módulos.
3. Marca esta cola como hecha en `TAREAS.md` y su avance en `PLAN.md`.
4. Pon `ESTADO.md` en `libre` (última cola 26), haz commit y push.
5. Responde con un resumen de 4 líneas en español: qué hiciste, el veredicto de la revisión y lo que sigue (nada: es la última).
