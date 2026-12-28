SANTIAGO MAPS OFFLINE — INTEGRACIÓN CON CLOUDFLARE
=================================================

QUÉ HAY EN ESTA ENTREGA
- Mapa de calles de toda la provincia de Santiago de Cuba, generado desde datos OpenStreetMap.
- Descarga inicial/actualización de carreteras y puntos de interés.
- Almacenamiento local mediante IndexedDB; tras descargar, el mapa funciona sin Internet.
- Motor de rutas A* sobre las calles descargadas.
- Respeta los tags OSM oneway=yes/1/true, oneway=-1/reverse y las rotondas.
- Perfil vial único, sin separar bicicleta y vehículo.
- Contador GPS, velocidad, tiempo, historial.
- Lugares privados añadidos por el usuario, conservados aunque se actualice la cartografía.
- Worker de Cloudflare como intermediario y caché de la consulta Overpass.

ARQUITECTURA
Aplicación web estática, adecuada para empaquetar con FreeWebToApk. La interfaz y el almacenamiento son locales; el cálculo de rutas está aislado en routing-worker.js; routing-core.js contiene la lógica de grafo; cloudflare/worker.js entrega los datos de OSM y los cachea en la red de Cloudflare. No hay cuentas, sincronización ni base de datos remota de tus lugares privados.

POR QUÉ CLOUDFLARE WORKER Y NO EL PBF DE CUBA
El archivo nacional de Cuba ronda 60 MB y debe procesarse en memoria. Esta versión consulta directamente el área administrativa de Santiago de Cuba en Overpass y evita descargar el resto de la isla. Cloudflare actúa como proxy con caché; los datos descargados se guardan en el teléfono. No hace falta R2 para esta vía.

CONFIGURAR CLOUDFLARE (UNA SOLA VEZ)
1. Entra en https://dash.cloudflare.com/ y abre Workers & Pages.
2. Pulsa Create, elige Worker y crea uno nuevo.
3. En el editor del Worker, reemplaza el ejemplo por el contenido completo de cloudflare/worker.js.
4. Pulsa Deploy.
5. Copia la dirección pública que termina en workers.dev.

CONECTAR LA APK
1. Abre Santiago Maps en la APK.
2. Pega la dirección workers.dev en “Dirección de tu Cloudflare Worker”.
3. Pulsa Guardar.
4. Pulsa “Descargar / actualizar mapa”.
5. Espera a que aparezca “Offline listo”. La primera descarga requiere Internet.
6. Desactiva los datos móviles/Wi-Fi y vuelve a abrir la app para comprobar el mapa offline.

No compartas tokens de Cloudflare. Este Worker es de solo lectura, no necesita claves secretas y no permite subir ni borrar archivos. La dirección pública del Worker no es una contraseña.

CONVERTIR A APK
1. Este ZIP ya es un proyecto estático y conserva index.html en la raíz. No hace falta compilar ni instalar paquetes.
2. Importa el ZIP en FreeWebToApk.
3. Habilita el permiso de ubicación/localización en las opciones del constructor si está disponible.
4. Instala la APK y concede a Android permiso de ubicación precisa.

DATOS Y LICENCIA
Los datos proceden de OpenStreetMap contributors y se distribuyen bajo ODbL. La aplicación muestra atribución. Los datos de OSM pueden estar incompletos o desactualizados; la app no completa carreteras ni sentidos únicos que no estén registrados. Consulta https://www.openstreetmap.org/copyright.

LIMITACIONES IMPORTANTES
- El motor de rutas respeta los sentidos únicos etiquetados, pero no aplica restricciones complejas de giro (por ejemplo, relaciones turn:restriction), reglas condicionales, restricciones por carril ni todos los tags de acceso. No debe tratarse como navegación profesional certificada.
- Si una vía no está mapeada, una ruta puede ser más larga, incompleta o no encontrarse.
- La selección de origen/destino se ajusta al nodo de carretera más cercano (hasta 350 m); la distancia de ajuste se muestra como dato. Si no hay una calle suficientemente cerca, no se inventa una ruta.
- El contador GPS calcula el recorrido registrado por satélite; la precisión depende del teléfono y la señal. Se ignoran movimientos menores de 3 m y se descartan saltos GPS improbables.
- El registro GPS con pantalla apagada depende de que FreeWebToApk implemente geolocalización en segundo plano. Esta versión no lo garantiza.
- Si el teléfono borra los datos de la APK o se desinstala, el mapa y el historial local pueden perderse.
- El Worker consulta servidores públicos de Overpass. La primera descarga puede fallar si estos servidores están saturados o limitan peticiones. La app conserva el mapa anterior cuando una actualización falla.

PRUEBA RECOMENDADA
- Despliega el Worker y conecta la dirección en la app.
- Descarga el mapa con Wi-Fi.
- Comprueba que se activa “Offline listo”.
- Cierra la APK, desactiva Internet y vuelve a abrirla.
- Elige dos puntos de calles cercanas y calcula una ruta; verifica que siga calles y no una línea recta.
- Prueba un tramo marcado como sentido único si existe en OSM.
- Añade un lugar privado, actualiza el mapa y confirma que el lugar sigue ahí.
- Prueba el GPS al aire libre y concede ubicación precisa.

SOPORTE / ERRORES
Si no descarga, revisa https://TU-WORKER.workers.dev/api/health en el navegador. Debe responder un JSON con "ok": true. Si el endpoint responde pero /api/data falla, puede estar saturado Overpass; reintenta más tarde. No borres los datos de la app para resolver un error de descarga, porque podrías perder el mapa guardado.
