// Cloudflare Pages Function: /api/profile
// Stores one player's progress per Google account (keyed by Google's stable "sub" id, no email stored).
// Needs two settings on the Pages project:
//   - KV namespace binding named PROFILES
//   - environment variable GOOGLE_CLIENT_ID (the same OAuth client ID used in index.html)
// Until both exist this returns 503 and the site quietly keeps progress on the device only.

const json = (body, status = 200) =>
  new Response(JSON.stringify(body), {
    status,
    headers: { "content-type": "application/json", "cache-control": "no-store" }
  });

export async function onRequest({ request, env }) {
  if (!env.PROFILES || !env.GOOGLE_CLIENT_ID) return json({ error: "sync not configured" }, 503);

  const auth = request.headers.get("Authorization") || "";
  const token = auth.startsWith("Bearer ") ? auth.slice(7) : "";
  if (!token) return json({ error: "missing token" }, 401);

  // Let Google verify the signature; we then check audience, issuer and expiry ourselves.
  const verify = await fetch("https://oauth2.googleapis.com/tokeninfo?id_token=" + encodeURIComponent(token));
  if (!verify.ok) return json({ error: "invalid token" }, 401);
  const claims = await verify.json();
  const issuerOk = claims.iss === "accounts.google.com" || claims.iss === "https://accounts.google.com";
  if (claims.aud !== env.GOOGLE_CLIENT_ID || !issuerOk || !claims.sub || Number(claims.exp) * 1000 < Date.now()) {
    return json({ error: "invalid token" }, 401);
  }

  const key = "u:" + claims.sub;

  if (request.method === "GET") {
    const saved = await env.PROFILES.get(key);
    return json({ data: saved ? JSON.parse(saved) : null });
  }

  if (request.method === "PUT") {
    const text = await request.text();
    if (text.length > 20000) return json({ error: "too large" }, 413);
    let body;
    try { body = JSON.parse(text); } catch (e) { return json({ error: "bad json" }, 400); }
    if (!body || typeof body.stats !== "object" || body.stats === null) return json({ error: "bad body" }, 400);
    await env.PROFILES.put(key, JSON.stringify({ stats: body.stats, prefs: body.prefs || {}, updated: Date.now() }));
    return json({ ok: true });
  }

  return json({ error: "method not allowed" }, 405);
}
