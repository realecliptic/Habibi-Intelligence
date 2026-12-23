/** Where the connection seems to be, as Cloudflare already knows it from the address. Nothing is looked up or kept. */
export function approximateLocation(request: Request) {
  const { latitude, longitude, city, region } = (request as Request & { cf?: Record<string, unknown> }).cf ?? {};
  const [lat, lon] = [Number(latitude ?? NaN), Number(longitude ?? NaN)];
  const headers = { 'Cache-Control': 'no-store' };
  if (!Number.isFinite(lat) || !Number.isFinite(lon)) return Response.json({ error: 'location_unavailable' }, { status: 404, headers });
  const text = (value: unknown) => typeof value === 'string' ? value.slice(0, 80) : '';
  return Response.json({ latitude: Math.round(lat * 10) / 10, longitude: Math.round(lon * 10) / 10, name: text(city), detail: text(region) }, { headers });
}

/** The frame around the Google map. It holds no data: the workspace hands it the places to draw. */
export function placesMapPage(head: boolean) {
  const google = 'https://*.googleapis.com https://*.gstatic.com';
  return new Response(head ? null : '<!doctype html><html lang="en"><head><meta charset="utf-8"><title>Map</title><meta name="viewport" content="width=device-width">' +
    '<style>html,body,#map{height:100%;margin:0}body{background:transparent}</style></head><body><div id="map"></div><script src="/places-map.js"></script></body></html>', {
    headers: {
      'Content-Type': 'text/html; charset=utf-8', 'Cache-Control': 'no-cache', 'X-Content-Type-Options': 'nosniff',
      'Permissions-Policy': 'geolocation=(), camera=(), microphone=()',
      // The key for the map only works on this site, and Google learns that from the address of the site alone.
      'Referrer-Policy': 'strict-origin-when-cross-origin',
      'Content-Security-Policy': [
        "default-src 'none'", `script-src 'self' ${google} blob:`, `style-src 'unsafe-inline' https://fonts.googleapis.com`, 'font-src https://fonts.gstatic.com',
        `img-src data: blob: ${google} https://*.google.com https://*.ggpht.com`, `connect-src data: blob: ${google} https://*.google.com`, 'worker-src blob:',
        "base-uri 'none'", "form-action 'none'", "frame-ancestors 'self'", 'sandbox allow-scripts allow-popups allow-popups-to-escape-sandbox',
      ].join('; '),
    },
  });
}
