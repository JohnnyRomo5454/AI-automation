# Cola activa: Cola 3 (módulos 2 y 3)

- [ ] **1. Revisión de la Cola 2** en `REVISIONES/cola-2.md`, con veredicto.
- [ ] **2. `core/messaging`**: interfaz `MessageChannel` (email, WhatsApp, SMS) y canal mock.
- [ ] **3. Módulo 2, `modulos/respuesta-rapida/`**: primera respuesta en menos de 1 minuto.
  - Redactada con IA en el idioma del lead, solo con datos aprobados. Plantilla fija si la IA falla.
  - Regla clara de cuándo sale sola y cuándo espera aprobación. Horario de atención. Nunca dos respuestas al mismo lead.
  - Mide el tiempo de respuesta y avisa si se pasa.
- [ ] **4. Módulo 3, `modulos/seguimiento/`**: secuencia de mensajes y alerta de lead olvidado.
  - Se detiene cuando el lead contesta, compra o pide la baja. Respeta el horario.
  - Alerta al vendedor, y al jefe si nadie hace nada.
- [ ] **5. Cada módulo** con tests, flujo de n8n ejecutado, config, demo y README en inglés y español.
- [ ] **6. Cierre**: `npm run check`, demos, `REPORTE.md`, `PLAN.md`, tabla del README y la Cola 4.
