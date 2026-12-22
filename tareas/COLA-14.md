# Cola 14: Formatos (n8n, Make, GHL) + portafolio web + material Upwork
**Fase 5-6** · Modelo: Sonnet 5.6 · Esfuerzo: Medio

Lee `CLAUDE.md` antes de empezar. Todo es demo: CRM mock, IA mock y datos inventados. No pidas cuentas, llaves ni pruebas.

## 0. Candado y revisión
- Si `ESTADO.md` dice `en_progreso` con otra cola, **no empieces**: avisa y termina.
- Pon `ESTADO.md` en `en_progreso` (cola 14 y la hora), haz commit y push.

Antes de empezar, revisa la **Cola 13** como crítico exigente:
1. Corre `npm run check` y solo las demos de la Cola 13 (`npm ci` solo si cambió package.json).
2. Lee **solo lo que cambió** en la Cola 13 (`git log` y `git diff` de sus commits) y su `REPORTE.md`. No releas todo el repo.
3. Escribe `REVISIONES/cola-13.md` con el veredicto APROBADA o CORREGIR, los problemas por gravedad y qué falta para venderlo.
4. **Si el veredicto es CORREGIR, arregla todo primero** y vuelve a correr `npm run check`. Recién ahí sigue con esta cola.

## 1. Tareas
Haz las partes en orden y cierra cada una (tests en verde y commit) antes de pasar a la siguiente.

### Parte 1: n8n completo
- [ ] Revisar y completar `n8n/*.json` de los 15 módulos: que sean JSON válido de n8n, con nodos de IA donde aplique [VERIFICAR la versión de nodos]
- [ ] Script `npm run validate:n8n` que valide estructura (nodos, conexiones, sin llaves pegadas) y que corra en CI
- [ ] `docs/n8n.md`: cómo importar cada flujo y qué credenciales pide

### Parte 2: Make y GoHighLevel
- [ ] Por módulo, `make/<slug>.md`: el escenario equivalente en Make, paso a paso (módulos, filtros, routers y el paso de IA). Si se puede exportar un blueprint JSON confiable, incluirlo [VERIFICAR el formato]
- [ ] Por módulo, `gohighlevel/<slug>.md`: la guía del workflow equivalente en GoHighLevel (trigger, acciones e IA)
- [ ] Tabla en el README principal: Code / n8n / Make / GHL por módulo

### Parte 3: Página del portafolio (GitHub Pages)
- [ ] Sitio estático en `docs/site/` o `docs/` (HTML y CSS sin framework pesado), en inglés con selector de español
  - Hero "AI Automation for CRM & Business Processes"
  - Problemas que resuelve
  - Catálogo de los 15 módulos con tarjetas
  - Espacio para el video de cada módulo (`[VIDEO_LINK]`)
  - Cómo trabajo (proceso en 4 pasos)
  - CRMs e IAs soportadas
  - Botón "Hire me on Upwork" (`[UPWORK_LINK]`)
- [ ] Diseño profesional y moderno, responsive, rápido y accesible
- [ ] Workflow de GitHub Pages (`.github/workflows/pages.yml`) [VERIFICAR la config actual de Pages]
- [ ] Link al sitio en el README

### Parte 4: Material de venta para Upwork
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
2. Escribe `REPORTE.md`: cola 14, qué se hizo, qué falló o quedó BLOQUEADO y por qué, y los avisos EN MAYÚSCULAS si algo afecta a otros módulos.
3. Marca esta cola como hecha en `TAREAS.md` y su avance en `PLAN.md`.
4. Pon `ESTADO.md` en `libre` (última cola 14), haz commit y push.
5. Responde con un resumen de 4 líneas en español: qué hiciste, el veredicto de la revisión y lo que sigue (`tareas/COLA-15.md`).
