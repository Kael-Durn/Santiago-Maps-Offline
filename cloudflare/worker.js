/*
 * Santiago Maps Offline - Cloudflare Worker
 * Public read-only proxy with edge cache for the OpenStreetMap Overpass query.
 * No API token, password, or user data is stored here.
 */
const AREA_ID = 3601854638; // OSM relation 1854638 + Overpass relation-area offset 3600000000.
const CACHE_SECONDS = 86400;

const OVERPASS_QUERY = `
[out:json][timeout:180];
area(${AREA_ID})->.santiago;
(
  way["highway"~"^(motorway|motorway_link|trunk|trunk_link|primary|primary_link|secondary|secondary_link|tertiary|tertiary_link|unclassified|residential|living_street|service|road|track)$"](area.santiago);
  node[~"^(amenity|shop|tourism|healthcare|office|leisure|public_transport|historic)$"~"."](area.santiago);
);
out body geom;
`;

const OVERPASS_SERVERS = [
  "https://overpass-api.de/api/interpreter",
  "https://overpass.kumi.systems/api/interpreter",
  "https://overpass.private.coffee/api/interpreter"
];

function corsHeaders() {
  return {
    "Access-Control-Allow-Origin": "*",
    "Access-Control-Allow-Methods": "GET, OPTIONS",
    "Access-Control-Allow-Headers": "Content-Type",
    "Access-Control-Max-Age": "86400"
  };
}

function jsonResponse(data, status = 200, extraHeaders = {}) {
  return new Response(JSON.stringify(data), {
    status,
    headers: {
      "Content-Type": "application/json; charset=utf-8",
      "Cache-Control": "no-store",
      ...corsHeaders(),
      ...extraHeaders
    }
  });
}

export default {
  async fetch(request, env, ctx) {
    const url = new URL(request.url);

    if (request.method === "OPTIONS") {
      return new Response(null, { status: 204, headers: corsHeaders() });
    }

    if (request.method !== "GET") {
      return jsonResponse({ error: "Método no permitido." }, 405, { "Allow": "GET, OPTIONS" });
    }

    if (url.pathname === "/api/health") {
      return jsonResponse({
        ok: true,
        service: "Santiago Maps Offline data gateway",
        provinceRelation: 1854638,
        cacheSeconds: CACHE_SECONDS
      });
    }

    if (url.pathname !== "/api/data") {
      return jsonResponse({ error: "Ruta no encontrada. Usa /api/health o /api/data." }, 404);
    }

    const cacheKey = new Request(`${url.origin}/_cache/santiago-province-v2`, { method: "GET" });
    const cache = caches.default;
    const cached = await cache.match(cacheKey);
    if (cached) {
      const headers = new Headers(cached.headers);
      Object.entries(corsHeaders()).forEach(([key, value]) => headers.set(key, value));
      headers.set("X-Santiago-Cache", "HIT");
      return new Response(cached.body, { status: cached.status, headers });
    }

    const body = new URLSearchParams({ data: OVERPASS_QUERY }).toString();
    let lastError = "No se pudo contactar con los servidores de OpenStreetMap.";

    for (const endpoint of OVERPASS_SERVERS) {
      try {
        const upstream = await fetch(endpoint, {
          method: "POST",
          headers: {
            "Content-Type": "application/x-www-form-urlencoded; charset=UTF-8",
            "Accept": "application/json",
            "User-Agent": "SantiagoMapsOffline/2.0 (OpenStreetMap data client)"
          },
          body
        });

        if (!upstream.ok) {
          lastError = `Overpass respondió HTTP ${upstream.status}.`;
          if (upstream.status === 429 || upstream.status >= 500) continue;
          return jsonResponse({ error: lastError }, 502);
        }

        const headers = new Headers(upstream.headers);
        headers.set("Content-Type", "application/json; charset=utf-8");
        headers.set("Cache-Control", `public, max-age=${CACHE_SECONDS}`);
        headers.set("Access-Control-Allow-Origin", "*");
        headers.set("Access-Control-Allow-Methods", "GET, OPTIONS");
        headers.set("Access-Control-Allow-Headers", "Content-Type");
        headers.set("X-Santiago-Cache", "MISS");

        const response = new Response(upstream.body, { status: 200, headers });
        ctx.waitUntil(cache.put(cacheKey, response.clone()));
        return response;
      } catch (error) {
        lastError = error && error.message ? error.message : lastError;
      }
    }

    return jsonResponse({
      error: `No se pudieron obtener los datos de Overpass. ${lastError}`,
      hint: "Comprueba Internet e inténtalo más tarde. Los datos que ya tengas guardados en el teléfono no se borran."
    }, 503);
  }
};
