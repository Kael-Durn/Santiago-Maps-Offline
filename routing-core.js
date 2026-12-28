(function (root, factory) {
  const api = factory();
  if (typeof module !== "undefined" && module.exports) module.exports = api;
  root.SantiagoRouting = api;
})(typeof self !== "undefined" ? self : globalThis, function () {
  "use strict";

  const ROUTABLE = new Set([
    "motorway", "motorway_link", "trunk", "trunk_link", "primary", "primary_link",
    "secondary", "secondary_link", "tertiary", "tertiary_link", "unclassified",
    "residential", "living_street", "service", "road", "track"
  ]);

  function haversineMeters(a, b) {
    const rad = value => value * Math.PI / 180;
    const dLat = rad(b[1] - a[1]);
    const dLon = rad(b[0] - a[0]);
    const lat1 = rad(a[1]);
    const lat2 = rad(b[1]);
    const h = Math.sin(dLat / 2) ** 2
      + Math.cos(lat1) * Math.cos(lat2) * Math.sin(dLon / 2) ** 2;
    return 6371000 * 2 * Math.asin(Math.min(1, Math.sqrt(h)));
  }

  function accessAllowed(tags) {
    const values = [tags.motor_vehicle, tags.vehicle, tags.access]
      .filter(value => typeof value === "string")
      .map(value => value.toLowerCase());
    if (values[0] === "yes" || values[0] === "designated") return true;
    if (values.some(value => value === "no" || value === "private")) return false;
    return true;
  }

  function directionFor(tags) {
    const value = String(tags.oneway || "").toLowerCase();
    if (["yes", "true", "1"].includes(value)) return 1;
    if (["-1", "reverse"].includes(value)) return -1;
    if (["no", "false", "0"].includes(value)) return 0;
    if (value && !["yes", "true", "1", "-1", "reverse", "no", "false", "0"].includes(value)) return null;
    if (!value && tags.junction === "roundabout") return 1;
    return 0;
  }

  function buildGraph(roads) {
    if (!Array.isArray(roads)) throw new Error("Los datos de carreteras no tienen un formato válido.");

    const nodeIndex = new Map();
    const coordinates = [];
    const adjacency = [];
    const names = [];
    let keptRoads = 0;
    let edgeCount = 0;

    function getNode(key, lon, lat) {
      let index = nodeIndex.get(key);
      if (index !== undefined) return index;
      index = coordinates.length;
      nodeIndex.set(key, index);
      coordinates.push([lon, lat]);
      adjacency.push([]);
      return index;
    }

    roads.forEach((way, wayIndex) => {
      const tags = way.tags || {};
      if (!ROUTABLE.has(tags.highway) || !accessAllowed(tags)) return;
      const direction = directionFor(tags);
      if (direction === null) return;

      const geometry = way.geometry;
      if (!Array.isArray(geometry) || geometry.length < 2) return;
      if (Array.isArray(way.nodes) && way.nodes.length !== geometry.length) return;

      const indexes = [];
      for (let i = 0; i < geometry.length; i++) {
        const point = geometry[i];
        if (!Number.isFinite(point.lon) || !Number.isFinite(point.lat)) {
          indexes.length = 0;
          break;
        }
        const key = Array.isArray(way.nodes) ? `n:${way.nodes[i]}` :
          `c:${point.lon.toFixed(6)}:${point.lat.toFixed(6)}`;
        indexes.push(getNode(key, point.lon, point.lat));
      }
      if (indexes.length < 2) return;

      const roadName = tags.name || tags.ref || tags.highway || "Vía sin nombre";
      names[wayIndex] = roadName;
      let added = false;

      for (let i = 0; i < indexes.length - 1; i++) {
        const a = indexes[i], b = indexes[i + 1];
        if (a === b) continue;
        const meters = haversineMeters(coordinates[a], coordinates[b]);
        if (!Number.isFinite(meters) || meters <= 0 || meters > 5000) continue;
        if (direction >= 0) {
          adjacency[a].push({ to: b, meters, wayIndex });
          edgeCount++;
          added = true;
        }
        if (direction <= 0) {
          adjacency[b].push({ to: a, meters, wayIndex });
          edgeCount++;
          added = true;
        }
      }
      if (added) keptRoads++;
    });

    if (!coordinates.length || !edgeCount) {
      throw new Error("El mapa descargado no contiene una red vial utilizable.");
    }
    return { coordinates, adjacency, names, nodeCount: coordinates.length, edgeCount, keptRoads };
  }

  class MinHeap {
    constructor() { this.items = []; }
    get size() { return this.items.length; }
    push(node, score) {
      const item = { node, score };
      this.items.push(item);
      let index = this.items.length - 1;
      while (index > 0) {
        const parent = (index - 1) >> 1;
        if (this.items[parent].score <= score) break;
        this.items[index] = this.items[parent];
        index = parent;
      }
      this.items[index] = item;
    }
    pop() {
      const items = this.items;
      if (!items.length) return null;
      const first = items[0];
      const last = items.pop();
      if (items.length && last) {
        let index = 0;
        while (true) {
          const left = index * 2 + 1;
          const right = left + 1;
          if (left >= items.length) break;
          let child = left;
          if (right < items.length && items[right].score < items[left].score) child = right;
          if (items[child].score >= last.score) break;
          items[index] = items[child];
          index = child;
        }
        items[index] = last;
      }
      return first;
    }
  }

  function nearestNode(graph, point, maxMeters) {
    let bestIndex = -1;
    let bestDistance = Infinity;
    for (let i = 0; i < graph.coordinates.length; i++) {
      const distance = haversineMeters(point, graph.coordinates[i]);
      if (distance < bestDistance) {
        bestDistance = distance;
        bestIndex = i;
      }
    }
    return bestIndex >= 0 && bestDistance <= maxMeters
      ? { index: bestIndex, distance: bestDistance } : null;
  }

  function findRoute(graph, fromPoint, toPoint, maxSnapMeters = 350) {
    if (!Array.isArray(fromPoint) || !Array.isArray(toPoint)
      || fromPoint.length !== 2 || toPoint.length !== 2
      || !fromPoint.every(Number.isFinite) || !toPoint.every(Number.isFinite)) {
      throw new Error("Selecciona un origen y un destino válidos.");
    }

    const start = nearestNode(graph, fromPoint, maxSnapMeters);
    const goal = nearestNode(graph, toPoint, maxSnapMeters);
    if (!start) throw new Error("No se encontró una calle cerca del origen. Acércalo a una vía.");
    if (!goal) throw new Error("No se encontró una calle cerca del destino. Acércalo a una vía.");
    if (start.index === goal.index) throw new Error("Los puntos están demasiado cerca para calcular una ruta.");

    const count = graph.coordinates.length;
    const costs = new Float64Array(count);
    costs.fill(Infinity);
    const parents = new Int32Array(count);
    parents.fill(-1);
    const parentWays = new Int32Array(count);
    parentWays.fill(-1);
    const closed = new Uint8Array(count);
    const heap = new MinHeap();

    costs[start.index] = 0;
    heap.push(start.index, haversineMeters(graph.coordinates[start.index], graph.coordinates[goal.index]));

    let found = false;
    while (heap.size) {
      const current = heap.pop();
      const node = current.node;
      if (closed[node]) continue;
      if (node === goal.index) { found = true; break; }
      closed[node] = 1;

      for (const edge of graph.adjacency[node]) {
        if (closed[edge.to]) continue;
        const candidate = costs[node] + edge.meters;
        if (candidate >= costs[edge.to]) continue;
        costs[edge.to] = candidate;
        parents[edge.to] = node;
        parentWays[edge.to] = edge.wayIndex;
        const estimate = candidate + haversineMeters(graph.coordinates[edge.to], graph.coordinates[goal.index]);
        heap.push(edge.to, estimate);
      }
    }

    if (!found) throw new Error("No hay una ruta conectada entre esos puntos en los datos disponibles.");

    const pathIndexes = [];
    const roadIndexes = [];
    let cursor = goal.index;
    pathIndexes.push(cursor);
    while (cursor !== start.index) {
      const parent = parents[cursor];
      if (parent < 0) throw new Error("No se pudo reconstruir la ruta.");
      roadIndexes.push(parentWays[cursor]);
      cursor = parent;
      pathIndexes.push(cursor);
    }
    pathIndexes.reverse();
    roadIndexes.reverse();

    const routeCoordinates = [fromPoint, ...pathIndexes.map(index => graph.coordinates[index]), toPoint];
    const routeNames = [];
    for (const index of roadIndexes) {
      const name = graph.names[index] || "Vía sin nombre";
      if (routeNames[routeNames.length - 1] !== name) routeNames.push(name);
    }
    const distanceMeters = costs[goal.index] + start.distance + goal.distance;

    return {
      coordinates: routeCoordinates,
      distanceMeters,
      networkMeters: costs[goal.index],
      snapStartMeters: start.distance,
      snapEndMeters: goal.distance,
      roadNames: routeNames.slice(0, 20)
    };
  }

  return { haversineMeters, buildGraph, findRoute, directionFor };
});
