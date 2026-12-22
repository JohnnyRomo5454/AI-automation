# Revisión de la Cola 07 (agente de IA para leads)

**Veredicto: CORREGIR** (corregido antes de empezar la Cola 08).

`npm run check` y la demo pasaban. Los fallos salieron leyendo el código y probando casos que los tests no cubrían.

## Altos (corregidos)
1. **El agente no escuchaba al cliente.** Sus respuestas le llegaban marcadas como "automation": si después escribía "estoy listo para firmar hoy", la calificación no cambiaba. Ahora se marcan como `customer` y cuentan.
2. **Los emails y teléfonos escritos dentro de un mensaje o una nota sí llegaban al modelo**, y el README decía que no. Ahora se ocultan antes de enviarlos. Las direcciones no se ocultan (está dicho en el README).

## Medios (corregidos)
3. **El límite de tokens se podía pasar** con textos en alfabetos no latinos o con emojis: con un máximo de 3000 se gastaron 6422. Ahora se calcula por bytes.
4. Si la IA fallaba y después se recuperaba, la tarea "Review lead" quedaba abierta junto a "Call". Ahora se cierra.
5. El registro de auditoría releía todo el archivo en cada línea: 1500 entradas tardaban 4,7 s. Ahora tardan 0,4 s.

## Bajos
6. En el CRM no se veía por qué cambió la calificación si el modelo no lo escribía. Ahora el código agrega la línea `Score: warm → hot · "frase del cliente"` (corregido).

## Qué falta para venderlo
- Probarlo con un modelo real: la IA falsa sigue reglas y no se equivoca como un modelo.
- Guardar la auditoría en una base de datos si hay varios servidores.
- Una pantalla para que el encargado vea y apruebe lo que hizo el agente.
