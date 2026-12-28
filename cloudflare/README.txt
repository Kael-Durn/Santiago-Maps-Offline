Cloudflare Worker:
- Copia worker.js completo en un Worker nuevo desde el panel de Cloudflare.
- No requiere R2, KV, Durable Objects ni secretos.
- Endpoints:
  GET /api/health
  GET /api/data
- /api/data usa Overpass API para consultar la provincia, y cachea la respuesta hasta 24 horas.
- El Worker es público y de solo lectura.
