# FINAL: qué tienes y cómo usarlo

Todo funciona con datos inventados, un CRM falso y una IA falsa. **Nada se ha conectado todavía a una cuenta real**: dilo así a los clientes.

## 1. Lo que tienes que hacer tú

En este orden. No hace falta programar.

1. **Crea tu perfil de Upwork** con los textos de [venta/upwork-perfil.md](venta/upwork-perfil.md).
2. **Pon tu enlace de Upwork** en lugar de `https://www.upwork.com/`, que abre la página principal de Upwork. Son tres archivos:
   - `scripts/lib/site.ts`, al principio (`UPWORK_LINK`). Tiene que empezar por `https://www.upwork.com/`.
   - `docs/site/app/app.js`, en `HIRE`. Tiene que ser la misma dirección: un test lo comprueba.
   - `README.md`, en la última línea.
3. **Graba los videos** de 1 minuto. Los guiones están en [venta/guiones-video.md](venta/guiones-video.md). Empieza por estos cinco, que son los que más venden: respuesta inmediata, bot de WhatsApp, seguimiento, trato a factura y captura de leads.
4. **Pon cada video** en `scripts/lib/site.ts`, en `VIDEOS`, con el nombre de la carpeta del módulo. Eso reemplaza el `[VIDEO_LINK]` de su tarjeta:

   ```ts
   export const VIDEOS: Readonly<Record<string, string>> = {
     "instant-reply": "https://…",
     "whatsapp-ai-bot": "https://…",
   };
   ```

5. **Regenera la página** y sube los cambios. El comando avisa de lo que falte:

   ```bash
   npm run site
   ```

6. **La página ya está activa** en `https://johnnyromo5454.github.io/AI-automation/`: la portada es la demo en vivo y los 15 módulos están en `modules/`. Se actualiza sola con cada cambio en `main`.
7. **Compara los precios** de [venta/servicios.md](venta/servicios.md) con ofertas reales. Son una sugerencia, no datos de mercado.

También puedes pedírselo a Claude: «pon mi enlace de Upwork: …».

## 2. Qué hay

| Parte | Dónde |
|---|---|
| 15 módulos, cada uno con código, tests, demo, configuración y README en inglés y español | [modulos/](modulos) |
| 15 flujos de n8n que corren al importarlos, con la IA real lista para encender | `modulos/<nombre>/n8n/`, [cómo importarlos](docs/n8n.md) |
| Guías para armar cada módulo en Make y en GoHighLevel | `modulos/<nombre>/make/` y `gohighlevel/` |
| 7 CRM: HubSpot, GoHighLevel, Pipedrive, Zoho, Salesforce, Airtable y Google Sheets | [docs/adapters/](docs/adapters) |
| 3 IA: Claude, OpenAI y Gemini, con límite de gasto | [docs/adapters/ai.md](docs/adapters/ai.md) |
| Demo en vivo del CRM y página de los 15 módulos, en inglés y español | [docs/site/](docs/site) |
| Perfil, servicios, portafolio, propuestas, guiones y filtro de ofertas | [venta/](venta) |
| Revisión crítica de cada cola | [REVISIONES/](REVISIONES) |

## 3. Cómo correr las demos

Una sola vez, con Node.js 20.19 o más nuevo:

```bash
npm ci
```

Después, cualquiera de estas. No piden cuentas ni llaves.

| Módulo | Comando | Qué enseña |
|---|---|---|
| Base común | `npm run demo` | tres leads: se guardan, se califican y se responde |
| 1. Captura de leads | `npm run demo:lead-capture` | formulario y Facebook sin duplicados, y spam rechazado |
| 2. Respuesta inmediata | `npm run demo:instant-reply` | correo o WhatsApp en segundos, también fuera de horario |
| 3. Seguimiento | `npm run demo:follow-up` | mensajes del día 1, 3 y 7, y alerta de lead olvidado |
| 4. Citas | `npm run demo:appointments` | recordatorios, resumen para el vendedor y ausencias |
| 5. Reporte semanal | `npm run demo:weekly-report` | números del dueño y una página para abrir |
| 6. Verificación de pagos | `npm run demo:payment-verification` | comprobante aprobado, repetido y falso |
| 7. Trato a factura | `npm run demo:deal-to-invoice` | tres PDF: dos facturas y un contrato |
| 8. Cobranza | `npm run demo:collections` | recordatorios que paran al pagar |
| 9. Horas de personal | `npm run demo:staff-hours` | horas por mensaje, horas extra y pago |
| 10. Agente de IA | `npm run demo:ai-lead-agent` | un agente con límites que rechaza órdenes tramposas |
| 11. Bot de WhatsApp | `npm run demo:whatsapp-ai-bot` | responde, agenda y pasa a una persona |
| 12. Limpieza del CRM | `npm run demo:crm-cleanup` | duplicados, primero sin tocar nada |
| 13. Leads fríos | `npm run demo:cold-reactivation` | un mensaje según lo que los frenó |
| 14. Reseñas de Google | `npm run demo:google-reviews` | pide la reseña y redacta respuestas para aprobar |
| 15. Resúmenes | `npm run demo:conversation-summaries` | llamada convertida en nota y tareas |

Para comprobar que todo está bien:

```bash
npm run check
```

```bash
npm run validate:n8n
```

## 4. Cuando llegue un cliente

**Primero decide el formato.** Si el flujo reducido de n8n le basta, es lo más rápido de entregar. Si necesita todo (duplicados finos, varios vendedores, límites), usa el módulo en TypeScript, que necesita un servidor. El README de cada módulo dice qué queda fuera de n8n.

1. **Muéstrale la demo** del módulo, con datos inventados.
2. **Pide una cuenta de prueba** de su CRM (sandbox o subcuenta). Nunca empieces en la real.
3. **Llaves:** copia `.env.example` a `.env` y llena solo el bloque de su CRM y de su IA. El archivo `.env` nunca se sube a GitHub ni se manda por chat.
4. **Adaptador:** en `.env`, `CRM_PROVIDER` (por ejemplo `hubspot`) y `AI_PROVIDER` (por ejemplo `claude`). El módulo no cambia. Sigue *Setup* en la guía de su CRM, en [docs/adapters/](docs/adapters): algunos piden crear campos antes.
5. **Configuración:** copia `config.example.json` del módulo a `config.json` y pon su empresa, horario, zona horaria, textos y reglas.
6. **Comprueba los `[VERIFICAR]`** de su CRM y del módulo (sección 5).
7. **Conecta los envíos.** El correo y el WhatsApp reales no vienen hechos: hay que escribir un `MessageChannel` con su proveedor, y un punto de entrada para sus webhooks. **Cuéntalo en el precio y el plazo.**
8. **Prueba con registros de prueba**, pon un límite de gasto de IA (`AI_MAX_COST_USD` y también en la consola del proveedor) y luego enciende.

En n8n: importa el flujo, cambia los nodos `(demo …)` por los del cliente, pon su zona horaria en los nodos que tienen `TIME_ZONE`, enciende los dos nodos de IA con su credencial y activa la autenticación de los webhooks.

**Lo legal lo aprueba el cliente:** permiso para escribir por WhatsApp o SMS, textos de cobranza, impuestos y facturación de su país.

## 5. Pendientes `[VERIFICAR]`

Son cosas que solo se pueden comprobar con una cuenta. No bloquean las demos. Revisa solo las del cliente que tengas.

| Tema | Qué comprobar | Lista completa |
|---|---|---|
| Todos los CRM | que lea y escriba en una cuenta de prueba, permisos y nombres de campos | sección *To check* de cada guía en [docs/adapters/](docs/adapters) |
| Salesforce | **todo**: su documentación no se pudo leer al construirlo. Es el de más riesgo | [salesforce.md](docs/adapters/salesforce.md) |
| IA | una llamada de cada tipo con llave real, modelos y precios vigentes | [ai.md](docs/adapters/ai.md) |
| Facebook Lead Ads | firma del webhook y nombre del campo del teléfono | [captura](modulos/lead-capture/README.md) |
| Citas | campo de notas de Cal.com y aviso de ausencia de Calendly | [citas](modulos/appointments/README.md) |
| WhatsApp | forma de los botones, textos de las fotos y móviles de México (`521…`) | [bot](modulos/whatsapp-ai-bot/README.md) |
| Reseñas de Google | política vigente y acceso a la API de Google Business Profile | [reseñas](modulos/google-reviews/README.md) |
| Leads fríos | que Meta acepte la plantilla como marketing | [reactivación](modulos/cold-reactivation/README.md) |
| n8n | qué operaciones cubre el nodo de cada CRM, y n8n 3 | [n8n.md](docs/n8n.md) |
| Make | nombres de los módulos en la cuenta, y proceso secuencial para numerar facturas. Las guías no se han montado | `modulos/<nombre>/make/` |
| GoHighLevel | nombres de los disparadores, acciones de pago y modelo de *AI Prompt*. Las guías no se han montado | `modulos/<nombre>/gohighlevel/` |
| Upwork | largo del título, número de skills y precios | [perfil](venta/upwork-perfil.md), [servicios](venta/servicios.md) |

Para verlos todos:

```bash
grep -rn "VERIFICAR" docs modulos src venta
```
