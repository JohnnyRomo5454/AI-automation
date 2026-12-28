# De la primera llamada a un cliente funcionando

[Instalar el CRM local y el panel en español e inglés](panel.es.md)

[English](client-guide.md) · **Español**

Cada cliente es una carpeta: sus ajustes, sus llaves y, si le hace falta, su propio código. Los módulos son los mismos para todos, así que lo que pide un cliente nunca obliga a tocarlos.

| Archivo de `clients/<nombre>` | Qué lleva |
|---|---|
| `client.json` | Empresa, horario, canales y módulos encendidos |
| `.env` | Las llaves |
| `extensions.ts` | Solo lo que pidió ese cliente |

Pruébalo ya, sin cuentas:

```bash
npm run client -- start example --demo
```

## 1. Qué preguntar

Estas respuestas deciden todo lo demás. Anótalas antes de tocar nada.

| Pregunta | Qué decide |
|---|---|
| ¿Qué CRM usas? ¿Quién puede crear una llave de API? | `CRM_PROVIDER` y la [guía de ese CRM](../README.md#supported-crms) |
| ¿Por dónde te escriben: formularios, Facebook, WhatsApp, teléfono? | Módulos y webhooks |
| ¿Qué se hace a mano hoy, quién lo hace y cada cuánto? | Qué módulo va primero. **Empieza con uno o dos** |
| ¿Qué no debe salir nunca sin que lo vea una persona? | `send: "review"`, `reviewTones`, `mode` |
| Horario, zona horaria, feriados, idiomas | `businessHours`, `language` |
| ¿Quién debe enterarse si algo sale mal? | `roles`, `alertEmails`, `ALERT_WEBHOOK_URL` |
| ¿Tus clientes aceptaron recibir WhatsApp? ¿Dónde? | `whatsapp.optInSources` |
| Impuestos, numeración de facturas, plazo de pago | `deal-to-invoice` |
| ¿Cómo sabrás que funcionó? | El número a comparar, escrito antes de empezar |

## 2. De lo que pide a dónde va

Baja por la lista y quédate con el primero que encaje.

| El cliente pide | Es | Dónde |
|---|---|---|
| Algo que un módulo ya hace | Un ajuste | `client.json`. El README de cada módulo tiene sus opciones |
| Otros textos, días, horas o límites | Un ajuste | `templates`, `sequences`, `schedule`… |
| Una regla suya, un webhook de su sistema, un reporte a otra hora | Código suyo | [`extensions.ts`](#5-código-para-un-solo-cliente) |
| Otro proveedor de email, WhatsApp o avisos | Un adaptador | [`adapters`](#otro-proveedor) en `extensions.ts` |
| Otro CRM u otro modelo de IA | Un adaptador para todos | `src/core/crm/adapters`, con las [pruebas comunes](../tests/core) que ya pasan los demás |
| Un proceso que ningún módulo cubre y que otros querrán | Un módulo nuevo | `modulos/<nombre>`, como los que ya hay |

**No copies un módulo para cambiarlo.** Si dos clientes lo necesitan distinto, es una opción nueva que por defecto hace lo de hoy.

## 3. Crear el cliente

```bash
npm run client -- new blue-sky --modules lead-capture,instant-reply,follow-up
```

Crea `clients/blue-sky` con los ejemplos de esos módulos. Después:

1. **`client.json`**: la empresa, su horario y sus módulos. Lo compartido se escribe una vez y llega a todos; lo que pongas dentro de un módulo manda.
2. **`.env`**: el CRM, la IA y un bloque por cada canal. Solo lo que se use.
3. **Revísalo.** Dice todos los problemas de una vez y qué valores siguen siendo los del ejemplo. Con `--connect` también lee las personas y las etapas del CRM. No escribe nada.

```bash
npm run client -- check blue-sky --connect
```

La [guía en inglés](client-guide.md#3-create-the-client) tiene un `client.json` comentado, y [`clients/example`](../clients/example/client.json) uno completo.

**La carpeta de un cliente es privada.** Git ignora todo lo que hay en `clients/`, menos el ejemplo. Guarda cada una en su propio repositorio privado, sin su `.env`.

## 4. Conectar los webhooks

`check` muestra las direcciones exactas. Todas necesitan HTTPS: pon el servidor detrás del proxy de tu hosting.

| Dirección | Quién la llama | Cómo demuestra quién es |
|---|---|---|
| `/hooks/forms?source=contact_page` | La página web | Token |
| `/hooks/whatsapp` | Meta | Firma |
| `/hooks/facebook` | Facebook Lead Ads | Firma |
| `/hooks/calcom`, `/hooks/calendly` | El calendario | Firma |
| `/hooks/replies` | Tu correo: `{ channel, text, email }` | Token |
| `/hooks/crm` | Una automatización del CRM: `{ event: "lead.created" \| "deal.won", id }` | Token |
| `/hooks/payments`, `/hooks/hours`, `/hooks/conversations` | Cualquier app | Token |
| `/status` | Tú: cuándo corrió cada tarea y cuánto costó la IA | Token |
| `/health` | El monitor de tu hosting | Abierta, no dice nada más |

- **El token** es `HOOK_TOKEN`, en la cabecera `x-hook-token`. Es secreto: la página llama a su propio servidor, y ese servidor llama a esta dirección.
- **`/hooks/crm` importa.** Lo que alguien hace a mano dentro del CRM no llega solo a la automatización. Las ventas ganadas también se buscan cada 15 minutos.
- **`/hooks/replies` también.** Sin ella, nadie sabe que un cliente contestó por correo y los seguimientos continúan.
- **Repetir o fallar es seguro.** El mismo mensaje se atiende una vez, y un error responde 500 para que lo manden de nuevo.
- **Cada mensaje de WhatsApp va a un solo lugar**: las horas de un trabajador, la respuesta a una reseña, el bot o la conversación del lead.

## 5. Código para un solo cliente

`extensions.ts` agrega webhooks, tareas y reglas. Recibe el CRM, la IA, los canales, los avisos y los módulos encendidos. El [ejemplo](../clients/example/extensions.ts) tiene tres casos completos: una regla cuando llega un lead, un webhook de un proveedor y una tarea diaria.

### Otro proveedor

Un canal es un solo método, `send`. El [ejemplo en inglés](client-guide.md#another-provider) manda email por otro servicio. `crm`, `ai`, `whatsapp`, `alerts` y `reviews` se cambian igual. **Las reseñas de Google** necesitan `reviews` para leerlas y contestarlas: sin eso, el módulo solo las pide.

## 6. Salir en vivo

Deja `testMode` encendido los primeros días. Los clientes no reciben nada y tú ves en tu correo lo que habría recibido cada uno.

- [ ] `check --connect` dice que está listo, sin valores del ejemplo.
- [ ] Un formulario tuyo llega al CRM, con el responsable correcto.
- [ ] Contestas un mensaje y los seguimientos se detienen.
- [ ] `BAJA` marca el contacto para no escribirle más.
- [ ] Alguien del equipo recibió un aviso.
- [ ] Meta aprobó las plantillas de WhatsApp, con los nombres de la configuración.
- [ ] El cliente leyó los textos y los aprobó por escrito.
- [ ] Hay un límite de gasto (`AI_MAX_COST_USD`, por día) y otro en el panel del proveedor de IA.

Después borra `testMode`. Lo que el CRM marcó como enviado en la prueba no se manda otra vez: haz la prueba con contactos tuyos.

## 7. Tenerlo funcionando

```bash
npm run client -- start blue-sky --port 3000
```

Con Docker, una sola imagen sirve para todos los clientes, y [`compose.example.yml`](../compose.example.yml) muestra dos en el mismo servidor.

- **Algo falla**: el equipo recibe un aviso, no uno por minuto. `/status` dice qué tarea y el registro dice por qué. Las llaves nunca aparecen ahí.
- **Copia de seguridad**: casi todo está en el CRM. Guarda también la carpeta de datos: números de factura, PDF, a quién le toca y cuándo corrió cada tarea.
- **Actualizar**: cambia el código, corre `npm run check` y vuelve a iniciar. Al detenerse, espera lo que esté corriendo.
- **Una tarea diaria o semanal que se perdió** corre cuando vuelve el servidor, si es el mismo día.

## 8. Hasta dónde crece

| | |
|---|---|
| Más clientes | Un proceso para cada uno. No comparten llaves, datos ni problemas |
| Más leads | Cada vuelta lee el CRM en listas, no lead por lead. En las [pruebas](../tests/client.test.ts), una vuelta de seguimientos sobre 300 leads hace menos de 15 llamadas. Buscar duplicados entre 50 000 contactos toma 3 segundos |
| Muchos a la vez | Se atiende a cinco personas al mismo tiempo, y los mensajes de cada una van en orden. Se cambia con `concurrency` en la captura de leads y en la respuesta inmediata |
| Más mensajes | Esperan su turno dentro del proceso. Un error responde 500 y se mandan de nuevo |

**Un anuncio que funciona**, medido con `npm run load`: todos escriben en el mismo segundo, el CRM tarda 200 ms y no acepta más de 100 llamadas en 10 segundos (el límite de HubSpot), la IA tarda 2.5 segundos y el correo medio segundo. No se perdió nadie ni se contestó dos veces.

| Personas a la vez | La mitad recibe respuesta en | La última en |
|---|---|---|
| 20 | 25 s | 30 s |
| 100 | 1 min 40 s | 2 min 30 s |
| 300 | 5 min | 7 min 30 s |

Desde 100, el ritmo lo marca el límite del CRM: cada cliente nuevo ocupa 14 llamadas. Los tiempos cambian un poco en cada vuelta.

**Los límites de hoy:**

- **Un proceso por cliente.** Dos a la vez mandarían todo doble. Alcanza para miles de leads, no para millones.
- **La revisión semanal del CRM lee a fondo 500 contactos**, los que cambiaron último (`suggestions.maxContacts` en `crm-cleanup`). Cada uno cuesta pedidos y a veces IA.
- Un CRM que da páginas de 100 necesita 100 pedidos para leer 10 000 contactos, y cada tipo de registro se lee una vez por vuelta. Con más, corre las tareas menos seguido con `schedule`.
- Un lead sin actividad en horas necesita sus notas, un pedido por cada lugar. Se leen una vez, no en cada vuelta.
- Lo que espera en memoria se pierde si se apaga el servidor. Lo cubre el reintento de quien lo envía: comprueba que el tuyo reintente.

## 9. Qué entregar

La dirección del servidor, quién es dueño de cada cuenta, una página con lo que hace cada módulo y cómo pausarlo (`"enabled": false`), y a quién llamar. Las cuentas y sus llaves son del cliente desde el primer día.
