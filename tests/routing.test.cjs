const test = require("node:test");
const assert = require("node:assert/strict");
const { buildGraph, findRoute, haversineMeters, directionFor } = require("../routing-core.js");

const road = (id, nodes, coordinates, tags = {}) => ({
  id, nodes, geometry: coordinates.map(([lon, lat]) => ({ lon, lat })),
  tags: { highway: "residential", ...tags }
});

test("haversine calculates a plausible distance for a small latitude difference", () => {
  const meters = haversineMeters([0, 0], [0, 0.001]);
  assert.ok(meters > 110 && meters < 112);
});

test("oneway tags normalize direction", () => {
  assert.equal(directionFor({ oneway: "yes" }), 1);
  assert.equal(directionFor({ oneway: "-1" }), -1);
  assert.equal(directionFor({ oneway: "no" }), 0);
  assert.equal(directionFor({ junction: "roundabout" }), 1);
  assert.equal(directionFor({ oneway: "reversible" }), null);
});

test("route follows a one-way road in its allowed direction", () => {
  const roads = [
    road(1, [1, 2, 3], [[-75.8, 20], [-75.799, 20], [-75.798, 20]], { oneway: "yes" })
  ];
  const graph = buildGraph(roads);
  const forward = findRoute(graph, [-75.8, 20], [-75.798, 20], 100);
  assert.ok(forward.distanceMeters > 200 && forward.distanceMeters < 230);
  assert.throws(() => findRoute(graph, [-75.798, 20], [-75.8, 20], 100), /No hay una ruta conectada/);
});

test("two-way road can be routed in either direction", () => {
  const roads = [
    road(1, [1, 2], [[-75.8, 20], [-75.799, 20]], { oneway: "no" })
  ];
  const graph = buildGraph(roads);
  assert.ok(findRoute(graph, [-75.8, 20], [-75.799, 20], 100).distanceMeters > 100);
  assert.ok(findRoute(graph, [-75.799, 20], [-75.8, 20], 100).distanceMeters > 100);
});

test("private roads are excluded from the graph", () => {
  const roads = [
    road(1, [1, 2], [[-75.8, 20], [-75.799, 20]], { access: "private" })
  ];
  assert.throws(() => buildGraph(roads), /red vial utilizable/);
});
