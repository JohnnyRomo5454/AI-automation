# Cola activa: Cola 2 (módulo 1: Captura de leads)

- [ ] **1. Revisión de la Cola 1** en `REVISIONES/cola-1.md`, con veredicto. Si es CORREGIR, se corrige antes de seguir.
- [ ] **2. Módulo `modulos/captura-leads/`**
  - Entradas: formulario web y Facebook Lead Ads (aviso del webhook + datos del lead), con la forma de la documentación oficial.
  - Valida, limpia y descarta spam (campo trampa).
  - Sin duplicados: ni por reenvíos del webhook, ni por contactos que ya existen, ni por dos envíos al mismo tiempo.
  - Asigna en round-robin. Un contacto que ya tiene dueño se queda con su dueño.
  - Califica con IA (opcional). Si la IA falla, el lead entra igual.
  - Nota en el CRM y alerta al vendedor si el lead es hot.
- [ ] **3. Flujo de n8n** que corra sin llaves, y un test que lo ejecute.
- [ ] **4. `config.example.json`, `demo.ts`, `README.md` y `README.es.md`.**
- [ ] **5. Cierre**: `npm run check`, demos, `REPORTE.md`, `PLAN.md`, tabla del README y la Cola 3.
