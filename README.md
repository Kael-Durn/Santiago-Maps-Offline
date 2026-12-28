# Santiago Maps Offline

Mapa de calles de toda la provincia de Santiago de Cuba que funciona sin Internet, con rutas, contador GPS e historial. Los datos vienen de OpenStreetMap a través de un Cloudflare Worker de solo lectura.

## Qué incluye

- Mapa provincial con carreteras y puntos de interés de OpenStreetMap.
- Almacenamiento local (IndexedDB): después de la primera descarga funciona sin conexión.
- Motor de rutas A* que respeta sentidos únicos (`oneway`) y rotondas.
- Contador GPS (distancia, velocidad, tiempo) e historial de recorridos.
- Lugares privados del usuario que se conservan al actualizar el mapa.

## Estructura

```
index.html            Interfaz
styles.css            Estilos
app.js                Lógica de la app, descarga y almacenamiento
routing-core.js       Grafo y algoritmo de rutas
routing-worker.js     Web Worker que calcula rutas sin bloquear la interfaz
cloudflare/worker.js  Cloudflare Worker (proxy + caché de Overpass)
tests/                Pruebas del motor de rutas
```

## Fuente de datos (ya configurada)

La app usa por defecto este Worker:

```
https://santiago-maps-api.erikmustelier1.workers.dev
```

- `GET /api/health` → `{"ok": true, ...}`
- `GET /api/data` → datos OSM de la provincia (caché de 24 h en Cloudflare)

No hace falta pegar la dirección en la app. Si quieres usar otro Worker, escríbelo en "Dirección de tu Cloudflare Worker" y pulsa Guardar.

### Desplegar tu propio Worker (opcional)

1. Entra en https://dash.cloudflare.com → Workers & Pages → Create → Worker.
2. Reemplaza el código de ejemplo por el contenido de `cloudflare/worker.js`.
3. Pulsa Deploy y comprueba `https://TU-WORKER.workers.dev/api/health`.
4. Cambia `DEFAULT_WORKER_URL` en `app.js` o guarda la dirección dentro de la app.

No necesita R2, KV, secretos ni tokens.

## Instalación

### APK (Android)

1. Descarga el `.apk` desde la sección [Releases](../../releases).
2. Permite "Instalar apps desconocidas" para tu navegador o gestor de archivos.
3. Instala y concede permiso de ubicación precisa.
4. Con Internet, pulsa **Descargar / actualizar mapa** y espera a "Offline listo".
5. Desde ese momento el mapa y las rutas funcionan sin conexión.

### Probar en el navegador

Es una web estática, sin compilación:

```bash
python3 -m http.server 8080
# abre http://localhost:8080
```

### Generar la APK tú mismo

1. Comprime en un ZIP el contenido del repositorio con `index.html` en la raíz.
2. Sube el ZIP en https://freewebtoapk.com (opción ZIP).
3. Activa el permiso de ubicación si el generador lo ofrece y construye.

## Pruebas

```bash
node --test tests/routing.test.cjs
```

## Limitaciones

- Respeta sentidos únicos etiquetados, pero no restricciones de giro complejas ni todos los tags de acceso. No es navegación certificada.
- Si una vía no está en OSM, la ruta puede ser más larga o no encontrarse.
- El GPS con pantalla apagada depende del contenedor de la APK.
- La primera descarga depende de los servidores públicos de Overpass; si fallan, se conserva el mapa anterior.

## Licencia de datos

Datos © OpenStreetMap contributors, bajo licencia ODbL. Más información: https://www.openstreetmap.org/copyright
