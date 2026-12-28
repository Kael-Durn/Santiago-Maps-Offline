# Santiago Maps Offline

Mapa sin conexión de **toda la provincia de Santiago de Cuba**, con cálculo de rutas, contador GPS, historial y lugares privados. Todo el mapa se dibuja con datos de OpenStreetMap guardados en el teléfono; no usa mosaicos remotos ni servidores propios.

## Descargar la app

La APK está en la sección **[Releases](../../releases)**. Al abrirla por primera vez, con Internet, pulsa **Descargar / actualizar mapa**. Después funciona sin conexión.

## Datos cartográficos

| Dato | Valor |
|---|---|
| Fuente | Geofabrik, `cuba-latest.osm.pbf` (extracto OSM del 2026-12-27 21:21 UTC) |
| Límite provincial | Relación OSM [1854638](https://www.openstreetmap.org/relation/1854638): *Santiago de Cuba*, `boundary=administrative`, `admin_level=4`, `ISO3166-2=CU-13` (guardado en `data/santiago-cuba-boundary.geojson`) |
| Recorte | `osmium extract --polygon=… --strategy=complete_ways` (osmium-tool 1.18.0) |
| Municipios cubiertos | Contramaestre, Guamá, Mella, Palma Soriano, San Luis, Santiago de Cuba, Segundo Frente, Songo-La Maya, Tercer Frente |
| Contenido | 17 048 vías y 2 961 puntos de interés |
| Archivo | `data/santiago-cuba.json.gz` (2,2 MB comprimido) |
| Versión | `2026.12.27` |

La app lee `data/manifest.json` desde `raw.githubusercontent.com`, descarga el `.json.gz`, comprueba su SHA-256, lo descomprime, valida calles y lugares, prepara las rutas y solo entonces sustituye el mapa guardado. Si algo falla, conserva el mapa anterior.

### Regenerar el mapa

```bash
curl -LO https://download.geofabrik.de/central-america/cuba-latest.osm.pbf
osmium getid -r cuba-latest.osm.pbf r1854638 -o boundary.osm.pbf
osmium export boundary.osm.pbf --geometry-types=polygon -o santiago-cuba-boundary.geojson
osmium extract --polygon=santiago-cuba-boundary.geojson --strategy=complete_ways cuba-latest.osm.pbf -o santiago-cuba.osm.pbf
pip install osmium
python scripts/build_dataset.py santiago-cuba.osm.pbf data/santiago-cuba.json.gz --osm-timestamp "FECHA"
python scripts/create_manifest.py data/santiago-cuba.json.gz Kael-Durn Santiago-Maps-Offline VERSION --osm-timestamp "FECHA" --output data/manifest.json
```

## Estructura

```
index.html, styles.css   Interfaz
app-config.js            URL del manifiesto publicado
app.js                   Descarga, verificación, almacenamiento (IndexedDB), mapa y GPS
routing-core.js          Grafo y A*
routing-worker.js        Cálculo de rutas fuera del hilo principal
scripts/                 Generación del dataset y del manifiesto
tests/                   Pruebas del motor de rutas (node --test tests/routing.test.cjs)
```

## Limitaciones

- El A* respeta `oneway` y rotondas, pero no `turn:restriction`, accesos condicionales, carriles ni todos los perfiles de vehículo.
- La calidad depende de OpenStreetMap: un tramo que falte puede dar una ruta más larga o ninguna.
- El GPS dentro de un WebView no garantiza seguimiento con la pantalla apagada.

## Atribución

Datos © [OpenStreetMap contributors](https://www.openstreetmap.org/copyright), licencia ODbL.
