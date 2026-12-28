(() => {
  "use strict";

  const $ = id => document.getElementById(id);
  const DB_NAME = "santiago-maps-offline";
  const DB_VERSION = 1;
  const LOCAL_PLACES_KEY = "santiago-maps-local-places-v2";
  const TRIPS_KEY = "santiago-maps-trips-v2";
  const DEFAULT_CENTER = { lon: -75.80, lat: 20.05 };

  const ui = {
    mapStatus: $("map-status"), datasetStatus: $("dataset-status"), downloadMap: $("download-map"),
    progressArea: $("progress-area"), progressText: $("progress-text"),
    progressPercent: $("progress-percent"), progressBar: $("progress-bar"),
    canvas: $("map-canvas"), mapEmpty: $("map-empty"), mapHelp: $("map-help"),
    centerMap: $("center-map"), zoomIn: $("zoom-in"), zoomOut: $("zoom-out"),
    selectionHint: $("selection-hint"), originLabel: $("origin-label"),
    destinationLabel: $("destination-label"), destinationSearch: $("destination-search"),
    poiOptions: $("poi-options"), pickOrigin: $("pick-origin"), pickDestination: $("pick-destination"),
    useLocation: $("use-location"), calculateRoute: $("calculate-route"),
    routeResult: $("route-result"), routeDistance: $("route-distance"), routeDetail: $("route-detail"),
    clearRoute: $("clear-route"), gpsStatus: $("gps-status"), distance: $("distance"),
    elapsed: $("elapsed"), currentSpeed: $("current-speed"), averageSpeed: $("average-speed"),
    accuracy: $("accuracy"), startTrack: $("start-track"), pauseTrack: $("pause-track"),
    finishTrack: $("finish-track"), addPlace: $("add-place"), placesEmpty: $("places-empty"),
    placesList: $("places-list"), historyEmpty: $("history-empty"), historyList: $("history-list"),
    clearHistory: $("clear-history"), placeModal: $("place-modal"), placeForm: $("place-form"),
    placeName: $("place-name"), placeCategory: $("place-category"),
    placeCoordinate: $("place-coordinate"), placeCancel: $("place-cancel"), toast: $("toast")
  };

  let dbPromise = null;
  let dataset = null;
  let roads = [];
  let osmPlaces = [];
  let localPlaces = readLocalPlaces();
  let routeWorker = null;
  let graphReady = false;
  let pendingRouteId = 0;
  let origin = null;
  let destination = null;
  let routeLine = null;
  let selectionMode = null;
  let pendingPlaceCoordinate = null;
  let currentPosition = null;
  let mapCenter = { ...DEFAULT_CENTER };
  let zoom = 0;
  let mapScale = 150;
  let canvasDpr = 1;
  let drag = null;
  let toastTimer = null;
  let resizeTimer = null;

  let gpsMode = "idle";
  let gpsWatchId = null;
  let gpsStartedAt = null;
  let gpsElapsedBeforePause = 0;
  let gpsLastPoint = null;
  let gpsTotalMeters = 0;
  let gpsCurrentSpeed = 0;
  let gpsAccuracy = null;
  let gpsTick = null;

  function showToast(message, duration = 3800) {
    ui.toast.textContent = message;
    ui.toast.classList.add("show");
    clearTimeout(toastTimer);
    toastTimer = setTimeout(() => ui.toast.classList.remove("show"), duration);
  }

  function formatNumber(value, digits = 1) {
    return Number(value).toLocaleString("es-ES", { minimumFractionDigits: digits, maximumFractionDigits: digits });
  }

  function formatKm(meters) {
    return `${formatNumber(meters / 1000, 2)} km`;
  }

  function formatTime(milliseconds) {
    const total = Math.max(0, Math.floor(milliseconds / 1000));
    const h = String(Math.floor(total / 3600)).padStart(2, "0");
    const m = String(Math.floor((total % 3600) / 60)).padStart(2, "0");
    const s = String(total % 60).padStart(2, "0");
    return `${h}:${m}:${s}`;
  }

  function gpsElapsed() {
    return gpsElapsedBeforePause + (gpsMode === "tracking" && gpsStartedAt ? Date.now() - gpsStartedAt : 0);
  }

  function setGpsStatus(message, active = false) {
    ui.gpsStatus.lastChild.textContent = ` ${message}`;
    ui.gpsStatus.classList.toggle("active", active);
  }

  function updateGpsUI() {
    const elapsed = gpsElapsed();
    ui.distance.textContent = formatNumber(gpsTotalMeters / 1000, 2);
    ui.elapsed.textContent = formatTime(elapsed);
    ui.currentSpeed.innerHTML = `${formatNumber(gpsCurrentSpeed, 1)} <small>km/h</small>`;
    const hours = elapsed / 3600000;
    const average = hours > 0 ? (gpsTotalMeters / 1000) / hours : 0;
    ui.averageSpeed.innerHTML = `${formatNumber(average, 1)} <small>km/h</small>`;
    ui.accuracy.textContent = gpsAccuracy == null ? "—" : `±${Math.round(gpsAccuracy)} m`;
    ui.startTrack.disabled = gpsMode === "tracking";
    ui.startTrack.textContent = gpsMode === "paused" ? "▶ Reanudar" : "▶ Iniciar";
    ui.pauseTrack.disabled = gpsMode !== "tracking";
    ui.finishTrack.disabled = gpsMode === "idle";
  }

  function distanceBetween(a, b) {
    if (window.SantiagoRouting) return SantiagoRouting.haversineMeters([a.lon, a.lat], [b.lon, b.lat]);
    const rad = d => d * Math.PI / 180;
    const dLat = rad(b.lat - a.lat), dLon = rad(b.lon - a.lon);
    const lat1 = rad(a.lat), lat2 = rad(b.lat);
    const h = Math.sin(dLat / 2) ** 2 + Math.cos(lat1) * Math.cos(lat2) * Math.sin(dLon / 2) ** 2;
    return 6371000 * 2 * Math.asin(Math.min(1, Math.sqrt(h)));
  }

  function startGPS() {
    if (!navigator.geolocation) {
      showToast("Este contenedor no ofrece acceso GPS. Comprueba los permisos de ubicación de la APK.");
      return false;
    }
    try {
      gpsWatchId = navigator.geolocation.watchPosition(onGPSPosition, onGPSError, {
        enableHighAccuracy: true, maximumAge: 1000, timeout: 20000
      });
      return true;
    } catch (error) {
      showToast(`No se pudo iniciar el GPS: ${error.message || "error desconocido"}`);
      return false;
    }
  }

  function onGPSPosition(position) {
    if (gpsMode !== "tracking") return;
    const c = position.coords;
    if (!Number.isFinite(c.latitude) || !Number.isFinite(c.longitude)) return;
    gpsAccuracy = c.accuracy;
    if (Number.isFinite(c.accuracy) && c.accuracy > 60) {
      setGpsStatus("Señal GPS débil; esperando una posición mejor", true);
      updateGpsUI();
      return;
    }

    const point = {
      lat: c.latitude, lon: c.longitude,
      timestamp: Number.isFinite(position.timestamp) ? position.timestamp : Date.now()
    };
    if (gpsLastPoint) {
      const meters = distanceBetween(gpsLastPoint, point);
      const seconds = Math.max(0.001, (point.timestamp - gpsLastPoint.timestamp) / 1000);
      const impliedSpeed = meters / seconds;
      if (impliedSpeed > 45) {
        setGpsStatus("Salto GPS descartado; comprobando señal", true);
        updateGpsUI();
        return;
      }
      if (meters >= 3) {
        gpsTotalMeters += meters;
        gpsCurrentSpeed = Number.isFinite(c.speed) && c.speed >= 0
          ? c.speed * 3.6 : meters / seconds * 3.6;
      } else {
        gpsCurrentSpeed = 0;
      }
    }
    gpsLastPoint = point;
    currentPosition = [point.lon, point.lat];
    setGpsStatus("Registrando recorrido", true);
    updateGpsUI();
    drawMap();
  }

  function onGPSError(error) {
    let message = "No se pudo obtener la ubicación.";
    if (error.code === 1) {
      message = "Permiso de ubicación denegado. Actívalo en los ajustes de la APK.";
      if (gpsMode === "tracking") {
        gpsElapsedBeforePause += Date.now() - gpsStartedAt;
        gpsStartedAt = null;
        gpsMode = "paused";
        stopGPS();
        clearInterval(gpsTick);
        gpsCurrentSpeed = 0;
        updateGpsUI();
      }
    } else if (error.code === 2) {
      message = "Ubicación no disponible. Comprueba que el GPS esté activado.";
    } else if (error.code === 3) {
      message = "El GPS tardó demasiado. Buscando señal de nuevo…";
    }
    setGpsStatus(message);
    showToast(message);
  }

  function stopGPS() {
    if (gpsWatchId !== null && navigator.geolocation) navigator.geolocation.clearWatch(gpsWatchId);
    gpsWatchId = null;
  }

  function startOrResumeGPS() {
    if (gpsMode === "tracking") return;
    if (gpsMode === "idle") {
      gpsTotalMeters = 0;
      gpsElapsedBeforePause = 0;
      gpsLastPoint = null;
      gpsCurrentSpeed = 0;
    }
    gpsStartedAt = Date.now();
    gpsMode = "tracking";
    if (!startGPS()) {
      gpsMode = "idle";
      gpsStartedAt = null;
      updateGpsUI();
      return;
    }
    clearInterval(gpsTick);
    gpsTick = setInterval(updateGpsUI, 500);
    setGpsStatus("Buscando señal GPS…", true);
    updateGpsUI();
  }

  function pauseGPS() {
    if (gpsMode !== "tracking") return;
    gpsElapsedBeforePause += Date.now() - gpsStartedAt;
    gpsStartedAt = null;
    gpsMode = "paused";
    gpsCurrentSpeed = 0;
    gpsLastPoint = null;
    stopGPS();
    clearInterval(gpsTick);
    setGpsStatus("Recorrido pausado");
    updateGpsUI();
  }

  function readTrips() {
    try {
      const value = JSON.parse(localStorage.getItem(TRIPS_KEY) || "[]");
      return Array.isArray(value) ? value.filter(t => t && Number.isFinite(t.distanceMeters) && Number.isFinite(t.durationMs)) : [];
    } catch { return []; }
  }

  function writeTrips(trips) {
    try {
      localStorage.setItem(TRIPS_KEY, JSON.stringify(trips.slice(0, 50)));
      renderTrips();
    } catch { showToast("No se pudo guardar el historial GPS en el dispositivo."); }
  }

  function finishGPS() {
    if (gpsMode === "idle") return;
    if (gpsMode === "tracking") gpsElapsedBeforePause += Date.now() - gpsStartedAt;
    stopGPS();
    clearInterval(gpsTick);
    const record = {
      distanceMeters: gpsTotalMeters,
      durationMs: gpsElapsedBeforePause,
      finishedAt: new Date().toISOString()
    };
    gpsMode = "idle";
    gpsStartedAt = null;
    gpsElapsedBeforePause = 0;
    gpsLastPoint = null;
    gpsTotalMeters = 0;
    gpsCurrentSpeed = 0;
    if (record.distanceMeters > 0 || record.durationMs > 0) {
      writeTrips([record, ...readTrips()]);
      showToast("Recorrido finalizado y guardado.");
    } else showToast("Recorrido finalizado. No se registró distancia.");
    setGpsStatus("Listo para comenzar");
    updateGpsUI();
  }

  function renderTrips() {
    const trips = readTrips();
    ui.historyList.replaceChildren();
    ui.historyEmpty.hidden = trips.length > 0;
    for (const trip of trips) {
      const item = document.createElement("div");
      item.className = "history-item";
      const info = document.createElement("div");
      info.className = "history-info";
      const title = document.createElement("strong");
      const date = new Date(trip.finishedAt);
      title.textContent = Number.isNaN(date.valueOf()) ? "Recorrido guardado" :
        date.toLocaleString("es-ES", { dateStyle: "medium", timeStyle: "short" });
      const detail = document.createElement("span");
      detail.textContent = `Duración: ${formatTime(trip.durationMs)}`;
      info.append(title, detail);
      const distance = document.createElement("span");
      distance.className = "history-distance";
      distance.textContent = formatKm(trip.distanceMeters);
      item.append(info, distance);
      ui.historyList.append(item);
    }
  }

  function openDB() {
    if (dbPromise) return dbPromise;
    dbPromise = new Promise((resolve, reject) => {
      if (!("indexedDB" in window)) {
        reject(new Error("Este WebView no ofrece IndexedDB, necesario para guardar el mapa offline."));
        return;
      }
      const request = indexedDB.open(DB_NAME, DB_VERSION);
      request.onupgradeneeded = () => {
        if (!request.result.objectStoreNames.contains("maps")) request.result.createObjectStore("maps");
      };
      request.onsuccess = () => resolve(request.result);
      request.onerror = () => reject(request.error || new Error("No se pudo abrir el almacenamiento local."));
    });
    return dbPromise;
  }

  async function readDataset() {
    const db = await openDB();
    try {
      return await new Promise((resolve, reject) => {
        const tx = db.transaction("maps", "readonly");
        const request = tx.objectStore("maps").get("province");
        request.onsuccess = () => resolve(request.result || null);
        request.onerror = () => reject(request.error || new Error("No se pudo leer el mapa guardado."));
      });
    } finally { db.close(); dbPromise = null; }
  }

  async function writeDataset(value) {
    const db = await openDB();
    try {
      await new Promise((resolve, reject) => {
        const tx = db.transaction("maps", "readwrite");
        tx.objectStore("maps").put(value, "province");
        tx.oncomplete = resolve;
        tx.onerror = () => reject(tx.error || new Error("No se pudo guardar el mapa."));
        tx.onabort = () => reject(tx.error || new Error("No hay espacio suficiente para guardar el mapa."));
      });
    } finally { db.close(); dbPromise = null; }
  }

  function readLocalPlaces() {
    try {
      const value = JSON.parse(localStorage.getItem(LOCAL_PLACES_KEY) || "[]");
      return Array.isArray(value) ? value.filter(p => p && typeof p.id === "string" &&
        typeof p.name === "string" && Number.isFinite(p.lon) && Number.isFinite(p.lat)) : [];
    } catch { return []; }
  }

  function saveLocalPlaces() {
    try { localStorage.setItem(LOCAL_PLACES_KEY, JSON.stringify(localPlaces)); }
    catch { showToast("No se pudo guardar el lugar. Comprueba el espacio disponible."); }
    renderLocalPlaces();
    drawMap();
    populatePlaceSearch();
  }

  function getMapConfig() {
    const config = window.SANTIAGO_MAP_CONFIG || {};
    const manifestUrl = typeof config.manifestUrl === "string" ? config.manifestUrl.trim() : "";
    if (!manifestUrl) throw new Error("El catálogo de mapas todavía no está configurado. Contacta con quien preparó la APK.");
    let parsed;
    try { parsed = new URL(manifestUrl); }
    catch { throw new Error("La dirección del catálogo de GitHub no es válida."); }
    if (parsed.protocol !== "https:") throw new Error("El catálogo debe utilizar una dirección HTTPS.");
    return { manifestUrl: parsed.toString() };
  }

  function validateManifest(manifest, manifestUrl) {
    if (!manifest || manifest.schemaVersion !== 1 || !manifest.dataset || typeof manifest.dataset.url !== "string") {
      throw new Error("El catálogo de GitHub tiene un formato no compatible.");
    }
    if (manifest.dataset.format !== "santiago-osm-json-v1" || manifest.dataset.compression !== "gzip") {
      throw new Error("El formato cartográfico publicado no es compatible con esta versión de la aplicación.");
    }
    if (!/^[a-f0-9]{64}$/i.test(manifest.dataset.sha256 || "")) {
      throw new Error("El catálogo no contiene una huella SHA-256 válida.");
    }
    const datasetUrl = new URL(manifest.dataset.url, manifestUrl);
    if (datasetUrl.protocol !== "https:") throw new Error("El archivo cartográfico debe descargarse mediante HTTPS.");
    return { ...manifest, dataset: { ...manifest.dataset, url: datasetUrl.toString() } };
  }

  async function sha256Hex(bytes) {
    if (!window.crypto || !window.crypto.subtle) {
      throw new Error("Este navegador Android no ofrece verificación SHA-256 segura. Actualiza Android System WebView.");
    }
    const digest = await window.crypto.subtle.digest("SHA-256", bytes);
    return Array.from(new Uint8Array(digest), byte => byte.toString(16).padStart(2, "0")).join("");
  }

  async function gunzip(bytes) {
    if (typeof DecompressionStream !== "function") {
      throw new Error("Este WebView no admite descompresión GZIP. Es necesario actualizar Android System WebView.");
    }
    const stream = new Blob([bytes]).stream().pipeThrough(new DecompressionStream("gzip"));
    return await new Response(stream).arrayBuffer();
  }

  async function downloadDataset() {
    ui.downloadMap.disabled = true;
    ui.calculateRoute.disabled = true;
    setProgress(3, "Consultando el catálogo de GitHub…");
    try {
      const config = getMapConfig();
      const controller = new AbortController();
      const timeout = setTimeout(() => controller.abort(), 240000);
      let manifestResponse;
      try {
        manifestResponse = await fetch(config.manifestUrl, {
          method: "GET", cache: "no-store", signal: controller.signal,
          headers: { "Accept": "application/json" }
        });
        if (!manifestResponse.ok) throw new Error(`No se pudo leer el catálogo de GitHub (HTTP ${manifestResponse.status}).`);
        const manifest = validateManifest(await manifestResponse.json(), config.manifestUrl);
        setProgress(10, `Descargando mapa ${manifest.dataset.version || manifest.version || "publicado"} desde GitHub…`);
        const response = await fetch(manifest.dataset.url, {
          method: "GET", cache: "no-store", signal: controller.signal
        });
        if (!response.ok) throw new Error(`GitHub no pudo entregar el archivo cartográfico (HTTP ${response.status}).`);
        const compressed = await response.arrayBuffer();
        if (!compressed.byteLength) throw new Error("GitHub entregó un archivo vacío.");
        setProgress(55, "Verificando integridad SHA-256…");
        const actualHash = await sha256Hex(compressed);
        if (actualHash.toLowerCase() !== manifest.dataset.sha256.toLowerCase()) {
          throw new Error("La huella SHA-256 no coincide. El archivo puede estar incompleto o alterado; se conserva el mapa anterior.");
        }
        setProgress(65, "Descomprimiendo datos cartográficos…");
        const unpacked = await gunzip(compressed);
        const raw = JSON.parse(new TextDecoder("utf-8", { fatal: true }).decode(unpacked));
        if (!raw || !Array.isArray(raw.elements) || raw.elements.length === 0) {
          throw new Error("El paquete no contiene elementos cartográficos válidos.");
        }
        setProgress(76, "Validando calles y puntos de interés…");
        const newRoads = raw.elements.filter(e => e && e.type === "way" && e.tags && e.tags.highway
          && Array.isArray(e.nodes) && Array.isArray(e.geometry) && e.geometry.length >= 2);
        const newPlaces = raw.elements.filter(e => e && e.type === "node" && e.tags
          && Object.keys(e.tags).some(k => ["amenity","shop","tourism","healthcare","office","leisure","public_transport","historic"].includes(k))
          && Number.isFinite(e.lon) && Number.isFinite(e.lat));
        if (!newRoads.length) throw new Error("El paquete no contiene carreteras completas. No se reemplazó el mapa anterior.");
        const newDataset = {
          version: 3,
          datasetVersion: String(manifest.dataset.version || manifest.version || "sin-versión"),
          downloadedAt: new Date().toISOString(),
          osmTimestamp: manifest.osmTimestamp || raw.osm3s && raw.osm3s.timestamp_osm_base || null,
          roads: newRoads,
          places: newPlaces
        };
        setProgress(82, "Preparando y comprobando la red de rutas…");
        const previousDataset = dataset;
        const previousRoads = roads;
        const previousPlaces = osmPlaces;
        try {
          await prepareRouting(newRoads);
        } catch (buildError) {
          if (previousDataset && previousRoads.length) await prepareRouting(previousRoads).catch(() => {});
          throw buildError;
        }
        setProgress(93, "Guardando el mapa en este teléfono…");
        try {
          await writeDataset(newDataset);
        } catch (storageError) {
          if (previousDataset && previousRoads.length) {
            await prepareRouting(previousRoads).catch(() => {});
            dataset = previousDataset; roads = previousRoads; osmPlaces = previousPlaces;
          }
          throw storageError;
        }
        dataset = newDataset;
        roads = newRoads;
        osmPlaces = newPlaces;
        setProgress(100, "Mapa descargado y guardado sin conexión.");
        await new Promise(resolve => setTimeout(resolve, 250));
        ui.progressArea.hidden = true;
        renderReadyState();
        showToast(`Mapa ${newDataset.datasetVersion} guardado: ${roads.length.toLocaleString("es-ES")} vías y ${osmPlaces.length.toLocaleString("es-ES")} lugares.`);
      } finally {
        clearTimeout(timeout);
      }
    } catch (error) {
      ui.progressArea.hidden = true;
      const message = error.name === "AbortError"
        ? "La descarga tardó demasiado. El mapa anterior se conserva."
        : (error.message || "No se pudo descargar el mapa. El mapa anterior se conserva.");
      showToast(message, 6500);
      if (!dataset) setDatasetStatus("No se pudo descargar el mapa de GitHub. Comprueba la conexión o contacta con quien publicó la APK.");
    } finally {
      ui.downloadMap.disabled = false;
      enableRouteControls();
    }
  }

  function setProgress(percent, text) {
    ui.progressArea.hidden = false;
    ui.progressBar.value = percent;
    ui.progressPercent.textContent = `${Math.round(percent)}%`;
    ui.progressText.textContent = text;
  }

  function prepareRouting(roadData) {
    if (!Array.isArray(roadData) || !roadData.length) {
      return Promise.reject(new Error("No hay carreteras para preparar las rutas."));
    }
    if (routeWorker) routeWorker.terminate();
    graphReady = false;
    enableRouteControls();

    return new Promise((resolve, reject) => {
      let buildFinished = false;
      let settled = false;
      let worker;
      try {
        worker = new Worker("routing-worker.js");
      } catch (error) {
        reject(new Error(`No se pudo iniciar el motor de rutas en este WebView: ${error.message || "error desconocido"}`));
        return;
      }
      routeWorker = worker;

      worker.onmessage = event => {
        const data = event.data || {};
        if (data.type === "ready") {
          buildFinished = true;
          graphReady = true;
          if (!settled) { settled = true; resolve(data); }
          enableRouteControls();
          return;
        }
        if (data.type === "route") {
          if (data.requestId === pendingRouteId) {
            routeLine = data.result.coordinates;
            ui.routeDistance.textContent = formatKm(data.result.distanceMeters);
            const names = data.result.roadNames.length
              ? data.result.roadNames.join(" · ")
              : "No hay nombres de vía en los datos de este tramo.";
            ui.routeDetail.textContent = `${names} Ajuste hasta la red vial: ${Math.round(data.result.snapStartMeters + data.result.snapEndMeters)} m.`;
            ui.routeResult.hidden = false;
            ui.calculateRoute.disabled = false;
            ui.calculateRoute.textContent = "Calcular ruta";
            drawMap();
          }
          return;
        }
        if (data.type === "error") {
          if (!buildFinished && !settled) {
            settled = true;
            reject(new Error(data.message || "No se pudo construir la red vial."));
          } else if (!data.requestId || data.requestId === pendingRouteId) {
            ui.calculateRoute.disabled = false;
            ui.calculateRoute.textContent = "Calcular ruta";
            showToast(data.message || "No se pudo calcular la ruta.");
          }
        }
      };

      worker.onerror = event => {
        graphReady = false;
        const message = event && event.message ? event.message : "Error al cargar routing-worker.js.";
        if (!settled) { settled = true; reject(new Error(message)); }
        else showToast(message);
        enableRouteControls();
      };

      try {
        worker.postMessage({ type: "build", roads: roadData });
      } catch (error) {
        settled = true;
        reject(new Error(`No se pudieron enviar los datos al motor de rutas: ${error.message || "error desconocido"}`));
      }
    });
  }

  function setDatasetStatus(text) { ui.datasetStatus.textContent = text; }

  function setStatusPill(text, ready) {
    ui.mapStatus.textContent = text;
    ui.mapStatus.classList.toggle("ready", Boolean(ready));
  }

  function renderReadyState() {
    ui.mapEmpty.hidden = true;
    ui.canvas.hidden = false;
    ui.centerMap.disabled = false;
    ui.zoomIn.disabled = false;
    ui.zoomOut.disabled = false;
    ui.pickOrigin.disabled = false;
    ui.pickDestination.disabled = false;
    ui.useLocation.disabled = false;
    ui.addPlace.disabled = false;
    ui.destinationSearch.disabled = false;
    enableRouteControls();
    setStatusPill("Mapa guardado", true);
    ui.mapHelp.textContent = `${roads.length.toLocaleString("es-ES")} vías disponibles en la provincia.`;
    renderLocalPlaces();
    populatePlaceSearch();
    drawMap();
  }

  function enableRouteControls() {
    const ready = Boolean(dataset && roads.length && graphReady);
    ui.calculateRoute.disabled = !ready || !origin || !destination;
    ui.pickOrigin.disabled = !ready;
    ui.pickDestination.disabled = !ready;
    ui.useLocation.disabled = !ready;
    ui.destinationSearch.disabled = !ready;
    ui.addPlace.disabled = !ready;
  }

  function mercatorY(lat) {
    const bounded = Math.max(-85, Math.min(85, lat));
    const rad = bounded * Math.PI / 180;
    return Math.log(Math.tan(Math.PI / 4 + rad / 2)) * 180 / Math.PI;
  }

  function inverseMercatorY(y) {
    return (2 * Math.atan(Math.exp(y * Math.PI / 180)) - Math.PI / 2) * 180 / Math.PI;
  }

  function project(point, width, height) {
    const lonFactor = Math.cos(mapCenter.lat * Math.PI / 180);
    return {
      x: width / 2 + (point[0] - mapCenter.lon) * lonFactor * mapScale,
      y: height / 2 - (mercatorY(point[1]) - mercatorY(mapCenter.lat)) * mapScale
    };
  }

  function unproject(x, y, width, height) {
    const lonFactor = Math.max(0.1, Math.cos(mapCenter.lat * Math.PI / 180));
    const lon = mapCenter.lon + (x - width / 2) / (mapScale * lonFactor);
    const lat = inverseMercatorY(mercatorY(mapCenter.lat) - (y - height / 2) / mapScale);
    return [lon, lat];
  }

  function roadStyle(highway) {
    if (["motorway","motorway_link","trunk","trunk_link"].includes(highway)) return { color: "#e1a45a", width: 2.6 };
    if (["primary","primary_link"].includes(highway)) return { color: "#e2c27a", width: 2.1 };
    if (["secondary","secondary_link"].includes(highway)) return { color: "#b7c5cb", width: 1.55 };
    if (["tertiary","tertiary_link","unclassified"].includes(highway)) return { color: "#8da5b5", width: 1.15 };
    if (["residential","living_street"].includes(highway)) return { color: "#61798a", width: 0.8 };
    return { color: "#4c6375", width: 0.65 };
  }

  function drawPath(ctx, coordinates, width, height, color, lineWidth) {
    if (!Array.isArray(coordinates) || coordinates.length < 2) return;
    ctx.beginPath();
    let started = false;
    for (const point of coordinates) {
      if (!point || !Number.isFinite(point[0]) || !Number.isFinite(point[1])) continue;
      const pos = project(point, width, height);
      if (!started) { ctx.moveTo(pos.x, pos.y); started = true; }
      else ctx.lineTo(pos.x, pos.y);
    }
    if (started) {
      ctx.strokeStyle = color;
      ctx.lineWidth = lineWidth;
      ctx.lineCap = "round";
      ctx.lineJoin = "round";
      ctx.stroke();
    }
  }

  function drawMap() {
    const canvas = ui.canvas;
    if (!dataset || !canvas || canvas.hidden) return;
    const rect = canvas.getBoundingClientRect();
    if (!rect.width || !rect.height) return;
    canvasDpr = Math.min(2, window.devicePixelRatio || 1);
    const width = Math.floor(rect.width * canvasDpr);
    const height = Math.floor(rect.height * canvasDpr);
    if (canvas.width !== width || canvas.height !== height) {
      canvas.width = width;
      canvas.height = height;
    }
    mapScale = 150 * Math.pow(1.32, zoom) * canvasDpr;
    const ctx = canvas.getContext("2d");
    if (!ctx) return;
    ctx.clearRect(0, 0, width, height);
    ctx.fillStyle = "#0a1722";
    ctx.fillRect(0, 0, width, height);

    // Low-contrast geographic grid for orientation.
    const centerX = width / 2, centerY = height / 2;
    ctx.strokeStyle = "#192d3c";
    ctx.lineWidth = 1;
    for (let i = -6; i <= 6; i++) {
      ctx.beginPath(); ctx.moveTo(centerX + i * 90 * canvasDpr, 0);
      ctx.lineTo(centerX + i * 90 * canvasDpr, height); ctx.stroke();
      ctx.beginPath(); ctx.moveTo(0, centerY + i * 90 * canvasDpr);
      ctx.lineTo(width, centerY + i * 90 * canvasDpr); ctx.stroke();
    }

    for (const road of roads) {
      if (!Array.isArray(road.geometry) || road.geometry.length < 2) continue;
      const style = roadStyle(road.tags && road.tags.highway);
      const coordinates = road.geometry.map(p => [p.lon, p.lat]);
      drawPath(ctx, coordinates, width, height, style.color, style.width * canvasDpr);
    }

    if (routeLine) drawPath(ctx, routeLine, width, height, "#61d6a5", 4 * canvasDpr);

    for (const place of osmPlaces) {
      if (!place.tags || !place.tags.name || !Number.isFinite(place.lon) || !Number.isFinite(place.lat)) continue;
      const p = project([place.lon, place.lat], width, height);
      if (p.x < -8 || p.x > width + 8 || p.y < -8 || p.y > height + 8) continue;
      ctx.beginPath(); ctx.arc(p.x, p.y, 2.2 * canvasDpr, 0, Math.PI * 2);
      ctx.fillStyle = "#8dc7d6"; ctx.fill();
    }

    for (const place of localPlaces) drawMarker(ctx, [place.lon, place.lat], width, height, "#f6c66c", 5);
    if (origin) drawMarker(ctx, origin.coordinates, width, height, "#69b8ff", 6);
    if (destination) drawMarker(ctx, destination.coordinates, width, height, "#ff9eaa", 6);
    if (currentPosition) drawMarker(ctx, currentPosition, width, height, "#ffffff", 4);
  }

  function drawMarker(ctx, coordinate, width, height, color, radius) {
    const p = project(coordinate, width, height);
    ctx.beginPath(); ctx.arc(p.x, p.y, radius * canvasDpr, 0, Math.PI * 2);
    ctx.fillStyle = color; ctx.fill();
    ctx.lineWidth = 1.5 * canvasDpr; ctx.strokeStyle = "#07111b"; ctx.stroke();
  }

  function setSelectionHint(text) {
    ui.selectionHint.textContent = text;
    ui.selectionHint.hidden = !text;
  }

  function enterMapSelection(mode) {
    selectionMode = mode;
    const prompts = {
      origin: "Toca el mapa para elegir el origen.",
      destination: "Toca el mapa para elegir el destino.",
      place: "Toca el mapa para marcar el lugar que quieres guardar."
    };
    setSelectionHint(prompts[mode] || "");
  }

  function onMapPointerDown(event) {
    if (!dataset) return;
    drag = { x: event.clientX, y: event.clientY, moved: false, center: { ...mapCenter } };
    ui.canvas.setPointerCapture(event.pointerId);
  }

  function onMapPointerMove(event) {
    if (!drag || !dataset) return;
    const dx = event.clientX - drag.x;
    const dy = event.clientY - drag.y;
    if (Math.abs(dx) + Math.abs(dy) > 5) drag.moved = true;
    if (!drag.moved) return;
    const rect = ui.canvas.getBoundingClientRect();
    const factor = canvasDpr || 1;
    const lonFactor = Math.max(0.1, Math.cos(drag.center.lat * Math.PI / 180));
    mapCenter.lon = drag.center.lon - dx * factor / (mapScale * lonFactor);
    mapCenter.lat = inverseMercatorY(mercatorY(drag.center.lat) + dy * factor / mapScale);
    drawMap();
  }

  function onMapPointerUp(event) {
    if (!drag || !dataset) { drag = null; return; }
    const moved = drag.moved;
    drag = null;
    if (moved) return;
    const rect = ui.canvas.getBoundingClientRect();
    const scale = canvasDpr || 1;
    const point = unproject((event.clientX - rect.left) * scale, (event.clientY - rect.top) * scale,
      rect.width * scale, rect.height * scale);
    if (selectionMode === "origin") {
      origin = { coordinates: point, name: "Punto elegido en el mapa" };
      ui.originLabel.value = origin.name;
      selectionMode = null; setSelectionHint("");
      enableRouteControls(); drawMap();
    } else if (selectionMode === "destination") {
      destination = { coordinates: point, name: "Punto elegido en el mapa" };
      ui.destinationLabel.value = destination.name;
      ui.destinationSearch.value = "";
      selectionMode = null; setSelectionHint("");
      enableRouteControls(); drawMap();
    } else if (selectionMode === "place") {
      pendingPlaceCoordinate = point;
      ui.placeCoordinate.textContent = `Coordenadas: ${point[1].toFixed(5)}, ${point[0].toFixed(5)}`;
      ui.placeName.value = "";
      ui.placeModal.hidden = false;
      ui.placeName.focus();
      selectionMode = null; setSelectionHint("");
    }
  }

  function findNamedPlace(name) {
    const normalized = name.trim().toLocaleLowerCase("es");
    if (!normalized) return null;
    const custom = localPlaces.find(p => p.name.toLocaleLowerCase("es") === normalized);
    if (custom) return { coordinates: [custom.lon, custom.lat], name: custom.name };
    const osm = osmPlaces.find(p => p.tags && p.tags.name &&
      p.tags.name.toLocaleLowerCase("es") === normalized);
    if (osm) return { coordinates: [osm.lon, osm.lat], name: osm.tags.name };
    return null;
  }

  function populatePlaceSearch() {
    ui.poiOptions.replaceChildren();
    const seen = new Set();
    const names = [];
    for (const place of osmPlaces) {
      const name = place.tags && place.tags.name;
      if (name && !seen.has(name.toLocaleLowerCase("es"))) {
        seen.add(name.toLocaleLowerCase("es")); names.push(name);
      }
    }
    for (const place of localPlaces) {
      if (!seen.has(place.name.toLocaleLowerCase("es"))) {
        seen.add(place.name.toLocaleLowerCase("es")); names.push(place.name);
      }
    }
    names.sort((a,b) => a.localeCompare(b, "es"));
    const fragment = document.createDocumentFragment();
    for (const name of names.slice(0, 5000)) {
      const option = document.createElement("option");
      option.value = name; fragment.append(option);
    }
    ui.poiOptions.append(fragment);
  }

  function renderLocalPlaces() {
    ui.placesList.replaceChildren();
    ui.placesEmpty.hidden = localPlaces.length > 0;
    for (const place of localPlaces) {
      const item = document.createElement("div");
      item.className = "place-item";
      const info = document.createElement("div"); info.className = "place-info";
      const title = document.createElement("strong"); title.textContent = place.name;
      const detail = document.createElement("span"); detail.textContent = `${place.category} · ${place.lat.toFixed(4)}, ${place.lon.toFixed(4)}`;
      info.append(title, detail);
      const actions = document.createElement("div"); actions.className = "place-actions";
      const go = document.createElement("button"); go.type = "button"; go.textContent = "Destino";
      go.addEventListener("click", () => {
        destination = { coordinates: [place.lon, place.lat], name: place.name };
        ui.destinationLabel.value = place.name; ui.destinationSearch.value = place.name;
        mapCenter = { lon: place.lon, lat: place.lat }; zoom = Math.max(zoom, 2);
        enableRouteControls(); drawMap();
      });
      const remove = document.createElement("button"); remove.type = "button"; remove.textContent = "Eliminar";
      remove.addEventListener("click", () => {
        localPlaces = localPlaces.filter(p => p.id !== place.id);
        if (destination && destination.name === place.name) { destination = null; ui.destinationLabel.value = "Sin seleccionar"; }
        saveLocalPlaces(); enableRouteControls();
      });
      actions.append(go, remove); item.append(info, actions); ui.placesList.append(item);
    }
  }

  function saveLocalPlace(event) {
    event.preventDefault();
    if (!pendingPlaceCoordinate) { showToast("Primero marca un punto en el mapa."); return; }
    const name = ui.placeName.value.trim();
    if (!name) { ui.placeName.focus(); return; }
    localPlaces.unshift({
      id: `${Date.now()}-${Math.random().toString(36).slice(2,8)}`,
      name, category: ui.placeCategory.value,
      lon: pendingPlaceCoordinate[0], lat: pendingPlaceCoordinate[1]
    });
    pendingPlaceCoordinate = null;
    ui.placeModal.hidden = true;
    ui.placeForm.reset();
    saveLocalPlaces();
    showToast("Lugar guardado solo en este teléfono.");
  }

  function calculateRoute() {
    if (!graphReady || !origin || !destination) {
      showToast("Selecciona origen y destino antes de calcular.");
      return;
    }
    pendingRouteId++;
    ui.calculateRoute.disabled = true;
    ui.calculateRoute.textContent = "Calculando…";
    ui.routeResult.hidden = true;
    try {
      routeWorker.postMessage({
        type: "route", requestId: pendingRouteId,
        from: origin.coordinates, to: destination.coordinates
      });
    } catch (error) {
      ui.calculateRoute.disabled = false;
      ui.calculateRoute.textContent = "Calcular ruta";
      showToast(`No se pudo enviar la ruta al motor: ${error.message || "error desconocido"}`);
    }
  }

  function clearRoute() {
    routeLine = null;
    ui.routeResult.hidden = true;
    drawMap();
  }

  function setOriginFromGPS() {
    if (!navigator.geolocation) { showToast("El GPS no está disponible en este WebView."); return; }
    showToast("Obteniendo tu ubicación…");
    navigator.geolocation.getCurrentPosition(position => {
      const point = [position.coords.longitude, position.coords.latitude];
      currentPosition = point;
      origin = { coordinates: point, name: "Mi ubicación" };
      ui.originLabel.value = "Mi ubicación";
      mapCenter = { lon: point[0], lat: point[1] };
      zoom = Math.max(zoom, 2);
      enableRouteControls(); drawMap();
    }, error => {
      const message = error.code === 1 ? "Permiso de ubicación denegado." :
        error.code === 2 ? "No se pudo determinar la ubicación." : "El GPS tardó demasiado.";
      showToast(message);
    }, { enableHighAccuracy: true, timeout: 20000, maximumAge: 3000 });
  }

  async function initialize() {
    ui.canvas.hidden = true;
    ui.mapEmpty.hidden = false;
    updateGpsUI();
    renderTrips();
    renderLocalPlaces();

    ui.downloadMap.addEventListener("click", downloadDataset);
    ui.centerMap.addEventListener("click", () => { mapCenter = { ...DEFAULT_CENTER }; zoom = 0; drawMap(); });
    ui.zoomIn.addEventListener("click", () => { zoom = Math.min(8, zoom + 1); drawMap(); });
    ui.zoomOut.addEventListener("click", () => { zoom = Math.max(-2, zoom - 1); drawMap(); });
    ui.pickOrigin.addEventListener("click", () => enterMapSelection("origin"));
    ui.pickDestination.addEventListener("click", () => enterMapSelection("destination"));
    ui.useLocation.addEventListener("click", setOriginFromGPS);
    ui.calculateRoute.addEventListener("click", calculateRoute);
    ui.clearRoute.addEventListener("click", clearRoute);
    ui.destinationSearch.addEventListener("change", () => {
      const place = findNamedPlace(ui.destinationSearch.value);
      if (!place) { showToast("No se encontró ese lugar en los datos descargados."); return; }
      destination = place;
      ui.destinationLabel.value = place.name;
      mapCenter = { lon: place.coordinates[0], lat: place.coordinates[1] };
      zoom = Math.max(zoom, 2);
      enableRouteControls(); drawMap();
    });
    ui.addPlace.addEventListener("click", () => enterMapSelection("place"));
    ui.placeCancel.addEventListener("click", () => { ui.placeModal.hidden = true; pendingPlaceCoordinate = null; });
    ui.placeForm.addEventListener("submit", saveLocalPlace);
    ui.canvas.addEventListener("pointerdown", onMapPointerDown);
    ui.canvas.addEventListener("pointermove", onMapPointerMove);
    ui.canvas.addEventListener("pointerup", onMapPointerUp);
    ui.canvas.addEventListener("pointercancel", () => { drag = null; });
    ui.startTrack.addEventListener("click", startOrResumeGPS);
    ui.pauseTrack.addEventListener("click", pauseGPS);
    ui.finishTrack.addEventListener("click", finishGPS);
    ui.clearHistory.addEventListener("click", () => {
      if (!window.confirm("¿Borrar todos los recorridos guardados?")) return;
      try { localStorage.removeItem(TRIPS_KEY); renderTrips(); showToast("Historial borrado."); }
      catch { showToast("No se pudo borrar el historial."); }
    });
    window.addEventListener("resize", () => {
      clearTimeout(resizeTimer); resizeTimer = setTimeout(drawMap, 120);
    });
    document.addEventListener("visibilitychange", () => {
      if (document.hidden && gpsMode === "tracking") setGpsStatus("En segundo plano; la APK puede suspender el GPS", true);
    });

    try {
      setDatasetStatus("Comprobando si hay un mapa guardado…");
      dataset = await readDataset();
      if (dataset && Array.isArray(dataset.roads) && dataset.roads.length) {
        roads = dataset.roads;
        osmPlaces = Array.isArray(dataset.places) ? dataset.places : [];
        setDatasetStatus("Mapa guardado encontrado. Preparando las rutas…");
        await prepareRouting(roads);
        renderReadyState();
      } else {
        setDatasetStatus("No hay mapa guardado. Conéctate a Internet y descarga el mapa publicado en GitHub.");
        setStatusPill("Sin mapa", false);
      }
    } catch (error) {
      setDatasetStatus(error.message || "No se pudo abrir el mapa guardado.");
      setStatusPill("Error", false);
    }
  }

  initialize();
})();