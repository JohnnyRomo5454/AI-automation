# Cola 25: Material de venta para Upwork
**Fase 6** · Modelo: Sonnet 5.6 · Esfuerzo: Medio

Lee `CLAUDE.md` antes de empezar. Todo es demo: CRM mock, IA mock y datos inventados. No pidas cuentas, llaves ni pruebas.

## 0. Candado y revisión
- Si `ESTADO.md` dice `en_progreso` con otra cola, **no empieces**: avisa y termina.
- Pon `ESTADO.md` en `en_progreso` (cola 25 y la hora), haz commit y push.

Antes de empezar, revisa la **Cola 24** como crítico exigente:
1. Corre `npm run check` y solo las demos de la Cola 24 (`npm ci` solo si cambió package.json).
2. Lee **solo lo que cambió** en la Cola 24 (`git log` y `git diff` de sus commits) y su `REPORTE.md`. No releas todo el repo.
3. Escribe `REVISIONES/cola-24.md` con el veredicto APROBADA o CORREGIR, los problemas por gravedad y qué falta para venderlo.
4. **Si el veredicto es CORREGIR, arregla todo primero** y vuelve a correr `npm run check`. Recién ahí sigue con esta cola.

## 1. Tareas
- [ ] `venta/upwork-perfil.md`:
  - 3 opciones de título
  - Resumen del perfil (en inglés, con versión en español)
  - Skills sugeridas
- [ ] `venta/servicios.md`: 6 servicios de precio fijo, basados en los módulos estrella, con alcance, entregables, tiempo y precio sugerido en 3 niveles
- [ ] `venta/portafolio.md`: 5 piezas de portafolio (título, descripción y qué mostrar en la imagen o el video)
- [ ] `venta/propuestas.md`: 3 propuestas modelo (leads/CRM, bot de WhatsApp y automatización n8n), cortas y que citen el módulo y la demo
- [ ] `venta/guiones-video.md`: los guiones de 1 minuto de los 15 módulos en un solo archivo
- [ ] `venta/filtro-ofertas.md`: checklist para elegir ofertas (pago verificado, % de contratación, gasto, propuestas y antigüedad)

## 2. Cierre (obligatorio)
1. `npm run check` en verde, y las demos de esta cola funcionando.
2. Escribe `REPORTE.md`: cola 25, qué se hizo, qué falló o quedó BLOQUEADO y por qué, y los avisos EN MAYÚSCULAS si algo afecta a otros módulos.
3. Marca esta cola como hecha en `TAREAS.md` y su avance en `PLAN.md`.
4. Pon `ESTADO.md` en `libre` (última cola 25), haz commit y push.
5. Responde con un resumen de 4 líneas en español: qué hiciste, el veredicto de la revisión y lo que sigue (`tareas/COLA-26.md`).
