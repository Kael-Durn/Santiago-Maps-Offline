SANTIAGO MAPS OFFLINE — EDICIÓN SIN CLOUDFLARE
============================================

ESTADO DE ESTA ENTREGA
- La aplicación ya no pide dirección de Cloudflare ni llama a /api/data.
- La descarga consulta un manifest.json publicado en GitHub.
- El archivo cartográfico se verifica mediante SHA-256 antes de descomprimirlo.
- El paquete descargado se valida y se guarda en IndexedDB; si la descarga, validación, preparación de rutas o escritura falla, el mapa anterior se conserva.
- El GPS, historial local, lugares privados y motor A* se mantienen.
- Esta entrega NO incluye todavía el mapa provincial real. El agente debe generarlo con el pipeline de scripts y publicarlo antes de que la descarga de mapa funcione.

CONFIGURACIÓN DE GITHUB
1. Crear un repositorio público Santiago-Maps-Offline.
2. Publicar manifest.json en la rama main, ruta data/manifest.json.
3. Configurar app-config.js con la URL raw.githubusercontent.com del manifest.
4. Generar el archivo santiago-cuba.json.gz a partir de un PBF recortado exactamente a los límites provinciales de Santiago de Cuba.
5. Publicar el .json.gz como asset de GitHub Release.
6. Copiar la URL HTTPS del asset al manifest y su SHA-256 calculado sobre el archivo comprimido.
7. Probar CORS desde el WebView real. Si el asset de Releases no permite fetch CORS, alojar el mismo archivo estático en GitHub Pages (si cabe en el límite de tamaño) o implementar una solución de distribución compatible dentro de GitHub. No usar Cloudflare ni otro servidor propio.

FORMATO DEL MANIFEST
{
  "schemaVersion": 1,
  "dataset": {
    "version": "identificador-version",
    "format": "santiago-osm-json-v1",
    "compression": "gzip",
    "url": "URL_HTTPS_DEL_ARCHIVO",
    "sha256": "SHA256_HEX_DEL_ARCHIVO_GZ"
  },
  "osmTimestamp": "fecha-de-extracto-o-null",
  "attribution": "© OpenStreetMap contributors, ODbL"
}

PIPELINE CARTOGRÁFICO
- Descargar el PBF de Cuba desde Geofabrik.
- Obtener una geometría de límite provincial de Santiago de Cuba procedente de OSM y verificar nombre, relación y nivel administrativo. No usar un bbox de la ciudad ni asumir que un área de Overpass es el límite correcto sin validarlo.
- Recortar el PBF con osmium-tool usando el polígono provincial y una estrategia que conserve ways completos y sus nodos.
- Instalar pyosmium: pip install osmium.
- Ejecutar: python scripts/build_dataset.py santiago-cuba.osm.pbf data/santiago-cuba.json.gz --osm-timestamp "FECHA_DEL_EXTRACTO"
- El script imprime cantidad de vías/lugares, bytes y SHA-256. Si no hay vías válidas, falla en vez de producir un archivo vacío.
- Crear manifest.json con la versión, URL final del asset y hash impreso.

IMPORTANTE SOBRE EL MOTOR DE RUTAS
El motor A* actual conecta segmentos cuando comparten IDs de nodo OSM. Respeta oneway=yes/1/true, oneway=-1/reverse y rotondas. No implementa restricciones complejas de giro, accesos condicionales, carriles ni todos los perfiles de vehículos. Las rutas dependen de la cobertura OSM.

PRUEBAS
- node --test tests/routing.test.cjs
- node --check app.js
- Verificar manifest y archivo con hash independiente (sha256sum).
- Probar fetch CORS del manifest y del asset en un WebView Android real.
- Descargar el mapa, cerrar la APK, activar modo avión y reabrirla.
- Calcular rutas reales en varios municipios de la provincia; comprobar vías de sentido único existentes.
- Añadir un lugar privado, actualizar el mapa y comprobar que sigue presente.
- Probar que una URL/hash/archivo corrupto no sustituye el mapa instalado.

PRIVACIDAD Y DATOS
Los lugares privados y el historial permanecen en almacenamiento local. No se suben a GitHub. Los datos OSM deben llevar atribución y respetar ODbL: https://www.openstreetmap.org/copyright.

NOTA SOBRE GPS
El contador mide posiciones GPS recibidas por el WebView. El seguimiento con pantalla apagada no está garantizado por esta aplicación web y depende de capacidades nativas de la APK.
