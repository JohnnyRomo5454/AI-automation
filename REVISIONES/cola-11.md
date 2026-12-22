# Revisión de la Cola 11 (conectores de HubSpot y GoHighLevel)

**Veredicto: CORREGIR.** Ya está corregido. `npm run check` y las demos corrían antes de revisar.

Cómo se revisó: además de leer el código, las 15 demos corrieron sobre HubSpot y GoHighLevel simulados y se compararon con el CRM mock.

## Problemas, por gravedad
1. **Grave: la limpieza del CRM no arreglaba teléfonos ni correos mal escritos en HubSpot y GoHighLevel.** El conector los leía ya formateados y la limpieza creía que estaban bien. Ahora el contacto trae también el valor guardado (`asStored`).
2. **Medio: el README decía que los módulos corrían sin cambios, pero la suite solo probaba dos.** Ahora prueba tres y el texto dice exactamente eso.
3. **Menor: el contacto "inbox" de GoHighLevel sale en listas y conteos** y no estaba avisado. Documentado.
4. **Menor: un teléfono podía aparecer en un mensaje de error del CRM.** Ahora se tapa.
5. **Menor: faltaba avisar que la búsqueda de HubSpot tarda unos segundos** y podría duplicar un lead que solo trae teléfono. Documentado `[VERIFICAR]`.

Los dos primeros y el cuarto tienen test.

## Qué falta para venderlo
- Probar con una cuenta real de cada CRM. Lo primero: la lista `[VERIFICAR]` de cada guía.
- GoHighLevel no tiene moneda por trato: un cliente con varias monedas necesita otro CRM o convertir antes.
