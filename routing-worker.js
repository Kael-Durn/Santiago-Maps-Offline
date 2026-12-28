/* Runs graph construction and route searches away from the interface thread. */
importScripts("routing-core.js");

let graph = null;

self.onmessage = event => {
  const message = event.data || {};
  try {
    if (message.type === "build") {
      graph = SantiagoRouting.buildGraph(message.roads || []);
      self.postMessage({
        type: "ready",
        nodeCount: graph.nodeCount,
        edgeCount: graph.edgeCount,
        roadCount: graph.keptRoads
      });
      return;
    }
    if (message.type === "route") {
      if (!graph) throw new Error("La red vial todavía no está preparada.");
      const result = SantiagoRouting.findRoute(graph, message.from, message.to);
      self.postMessage({ type: "route", requestId: message.requestId, result });
      return;
    }
    throw new Error("Acción de navegación desconocida.");
  } catch (error) {
    self.postMessage({
      type: "error",
      requestId: message.requestId || null,
      message: error && error.message ? error.message : "Error interno del motor de rutas."
    });
  }
};
