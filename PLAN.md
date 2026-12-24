# Plan

## Fase 0: Base
- [x] Estructura, configs, CI y README principal con el catálogo
- [x] core/crm: modelo, interfaz y adaptador mock
- [x] core/ai: interfaz y adaptador mock
- [x] core/utils: logger, retry, cola y alertas
- [x] Demo del core (`npm run demo`)

## Fase 1: Módulos estrella (cada uno con su paso de IA)
- [x] 1. Captura de leads (formulario web y Facebook Lead Ads): sin duplicados, round-robin y calificación con IA
- [x] 2. Respuesta en menos de 1 minuto por email o WhatsApp, redactada con IA
- [x] 3. Seguimiento automático con alerta de lead olvidado
- [x] 4. Citas con Cal.com o Calendly: recordatorios y no-show
- [x] 5. Reporte semanal al dueño, resumido por IA

## Fase 2: Plata
- [x] 6. Verificación de pagos por transferencia (la IA lee comprobantes)
- [x] 7. Trato ganado → factura o contrato en PDF
- [x] 8. Cobranza de facturas vencidas
- [x] 9. Horas y pagos de personal

## Fase 3: Agentes de IA y datos
- [x] 10. Agente de IA que califica leads y escribe notas en el CRM
- [x] 11. Bot de WhatsApp con IA que responde, califica y agenda
- [x] 12. Limpieza del CRM con IA (duplicados, teléfonos y campos)
- [x] 13. Reactivación de leads fríos con mensajes personalizados por IA
- [x] 14. Pedido de reseñas de Google y respuesta a reseñas con IA
- [x] 15. Resumen de llamadas y correos en el CRM

## Fase 4: Adaptadores reales (solo con respuestas grabadas, sin cuentas)
- [x] HubSpot y GoHighLevel
- [x] Pipedrive, Zoho, Salesforce y Airtable/Sheets
- [x] Claude, OpenAI y Gemini

## Fase 5: Formatos
- [x] Cada módulo como flujo de n8n (con nodos de IA), escenario de Make y guía de workflow de GoHighLevel

## Fase 6: Vender
- [x] Página del portafolio en `docs/` (GitHub Pages)
- [x] Textos para el perfil de Upwork:
  - [x] Título y resumen
  - [x] Servicios con precio sugerido
  - [x] 5 piezas de portafolio
- [x] 3 propuestas modelo y guiones de video
- [x] FINAL.md (Cola 15)
- [x] Errores de la revisión y demo en vivo del CRM (Cola 16)

**Plan completo.** Lo que sigue depende de Johnny: ver [FINAL.md](FINAL.md), sección 1.
