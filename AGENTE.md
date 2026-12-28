# Encargo técnico — Santiago Maps Offline sin Cloudflare

## Objetivo y responsabilidades
Trabaja sobre este proyecto, no lo reescribas desde cero. El usuario no hará tareas técnicas: tú debes encargarte de preparar el conjunto cartográfico provincial, publicar los datos y el código en GitHub, generar/probar la APK y publicar la APK en GitHub Releases. No solicites al usuario que copie código, cree archivos, use terminal o configure servicios.

## Qué ya está modificado en este ZIP
- `index.html` ya no muestra el campo de Cloudflare.
- `app.js` ya no guarda una URL de Worker ni consulta `/api/data`.
- La aplicación consulta el manifiesto configurado en `app-config.js`.
- Descarga el archivo gzip definido en el manifiesto, verifica SHA-256 sobre los bytes comprimidos, descomprime JSON y valida calles/POI.
- Solo después de validar y construir el motor de rutas guarda el nuevo conjunto en IndexedDB. Si algo falla conserva el conjunto anterior.
- El historial GPS, los lugares privados locales y el motor A* existente se mantienen.
- `scripts/build_dataset.py` convierte un PBF ya recortado en el formato JSON esperado.
- `scripts/create_manifest.py` crea el manifiesto y calcula el hash real del gzip.

## Restricción importante de distribución / CORS
NO uses como URL de descarga de la aplicación un asset de GitHub Releases. Los assets de Releases redirigen a un CDN que puede no enviar `Access-Control-Allow-Origin`; por eso el `fetch()` desde WebView falla por CORS. Véase el reporte técnico de julio de 2026: https://github.com/CivicTechTO/toronto-bids-frontend/issues/2 y la guía https://corsfix.com/blog/fetch-github-release.

Para el mapa usa `raw.githubusercontent.com` con el archivo dentro del repositorio público, por ejemplo:
`https://raw.githubusercontent.com/OWNER/Santiago-Maps-Offline/main/data/santiago-cuba.json.gz`
El endpoint raw es accesible desde fetch CORS según pruebas publicadas: https://github.com/QuantEcon/data-lectures/issues/46. Antes de publicar, prueba realmente desde un navegador/WebView Android. Si el archivo comprimido supera el límite Git de 100 MB por archivo, no fuerces un push: divide el dataset en partes compatibles y modifica el cargador para verificar cada parte y reconstruir el gzip, o presenta una alternativa que no use Cloudflare/servidor propio y explica la limitación. No cambies a Releases como origen del fetch sin probar CORS.

GitHub Releases se utiliza para publicar el APK instalable para el usuario. El usuario puede descargar manualmente el APK desde la página Releases; esa descarga no depende de CORS.

## Datos provinciales: proceso obligatorio
1. Descarga el PBF de Cuba desde Geofabrik: https://download.geofabrik.de/central-america/cuba.html.
2. Obtén un polígono de límite administrativo provincial de Santiago de Cuba procedente de OpenStreetMap. La relación que usaba el Worker anterior era `1854638`, pero NO la des por válida sin comprobar nombre, tipo de límite y que representa toda la provincia (no el municipio Santiago de Cuba). Guarda el polígono como GeoJSON y registra la fuente/fecha.
3. Recorta el PBF nacional con `osmium-tool`, usando el polígono provincial y una estrategia que conserve ways completos y sus nodos. Ejemplo orientativo:
   `osmium extract --polygon=santiago-cuba.geojson --strategy=complete_ways -o santiago-cuba.osm.pbf cuba-latest.osm.pbf`
   Comprueba la sintaxis de la versión instalada de osmium-tool; no afirmes que el extracto es provincial hasta inspeccionar bbox, límites y municipios incluidos.
4. Instala `pyosmium` (`python -m pip install osmium`) y ejecuta:
   `python scripts/build_dataset.py santiago-cuba.osm.pbf data/santiago-cuba.json.gz --osm-timestamp "FECHA_REAL_DEL_EXTRACTO"`
5. Revisa la salida: número de vías, POI, ways descartadas, bytes y SHA-256. Si no hay carreteras, falla. No inventes datos ni añadas vías manuales.
6. El script produce `data/santiago-cuba.json.gz`, un JSON comprimido cuyo `elements` mantiene el formato que ya consume `app.js`: ways con `id`, `nodes`, `geometry[{lon,lat}]`, `tags`; POI node con `id`, `lon`, `lat`, `tags`.
7. Genera el manifiesto:
   `python scripts/create_manifest.py data/santiago-cuba.json.gz OWNER Santiago-Maps-Offline VERSION --osm-timestamp "FECHA_REAL" --output data/manifest.json`
8. Reemplaza `OWNER` en `app-config.js` por el usuario/organización real de GitHub. No dejes el placeholder `USUARIO`.
9. Sube el dataset y manifest a la rama `main` del repo público. Mantén el archivo por debajo de 100 MB. Publica una Release con el APK y código fuente si corresponde; la URL del mapa en manifest debe ser raw.githubusercontent.com, no el asset de Release.

## GitHub y APK
- Repo público: `Santiago-Maps-Offline`.
- Incluir código fuente, scripts, README, atribución OSM, versión y fecha del extracto.
- GitHub Releases: adjuntar el APK real construido con FreeWebToApk. No subir APK sin instalarla y probarla.
- Configurar la app para que su manifest URL sea el `raw.githubusercontent.com/.../data/manifest.json` real.
- Verificar que el WebView permite fetch HTTPS, `crypto.subtle`, `DecompressionStream('gzip')`, `TextDecoder` y `IndexedDB`. Si falta alguno, implementa fallback local compatible y pruébalo; no ocultes el error.

## Pruebas que debes ejecutar y documentar
1. `node --check app.js`
2. `node --test tests/routing.test.cjs` (las cinco pruebas actuales deben pasar).
3. Verificar SHA256 del gzip con `sha256sum` y comparar con manifest.
4. Probar desde WebView Android el fetch CORS del manifest y del gzip raw.
5. Instalar APK en Android, descargar mapa por Wi-Fi y comprobar cantidad de vías/POI.
6. Cerrar aplicación, activar modo avión y volver a abrirla. Comprobar que mapa, búsqueda y cálculo de rutas siguen disponibles.
7. Calcular rutas de prueba entre ubicaciones de distintos municipios de la provincia; verificar rutas sobre calles y sentidos únicos existentes. Documentar puntos exactos usados.
8. Crear lugar privado, actualizar dataset y comprobar que el lugar privado sigue guardado.
9. Simular manifest 404, hash incorrecto, gzip corrupto y falta de espacio: el mapa anterior debe conservarse y la app debe mostrar un error claro.
10. Probar el contador GPS al aire libre con permiso de ubicación precisa. Indicar expresamente que el seguimiento con pantalla apagada no está garantizado si FreeWebToApk no proporciona servicio nativo.

## Límites que no debes ocultar
- A* actual no implementa restricciones complejas `turn:restriction`, accesos condicionales, restricciones por carril ni todos los perfiles.
- La calidad depende de OSM. Un tramo ausente puede producir una ruta no disponible o incompleta.
- GPS WebView no garantiza seguimiento en segundo plano.
- La aplicación dibuja geometrías OSM propias; no carga mosaicos remotos. Todo lo que aparezca como mapa debe proceder del dataset local.

## Entrega al usuario
Entrega enlaces directos al repositorio y a la Release APK. Adjunta un informe breve con pruebas ejecutadas, resultados reales, limitaciones y tamaño de descarga. Si no consigues producir el extracto provincial o validar CORS/Android, dilo con claridad y no declares el proyecto terminado.
