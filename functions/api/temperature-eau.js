// Température de l'eau mesurée par un rider pendant sa session (montre).
// La mesure est rattachée au lac le plus proche (rayon lakes.rider_radius_m) ; la plus récente,
// sonde ou rider, est celle affichée sur le site.
//
// POST /api/temperature-eau
//   Authorization: Bearer <clé d'API du site>        (créée par public.create_api_key)
//   Content-Type: application/json
//   { "session_id": "…", "measured_at": "2026-12-05T14:05:00Z", "temp_c": 11.4,
//     "lat": 45.3197, "lon": 5.9478, "rider": "facultatif" }
// Réponses : 200 { ok, doublon, lac, nom, distance_m, affichee }
//            400 données invalides · 401 clé absente ou invalide · 502 base indisponible
const SB = 'https://lhnwxbgaemphzmceieht.supabase.co';
const ANON = 'eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.eyJpc3MiOiJzdXBhYmFzZSIsInJlZiI6Imxobnd4YmdhZW1waHptY2VpZWh0Iiwicm9sZSI6ImFub24iLCJpYXQiOjE3OTMwMzc1MDksImV4cCI6MjEwODYxMzUwOX0.uxcxlf3eJAKxi3z3NxVeY5P5ipqO3yvTk--WvkrrrYE'; // clé publique, déjà dans js/config.js

const json = (b, s = 200) => new Response(JSON.stringify(b), { status: s, headers: { 'content-type': 'application/json; charset=utf-8', 'cache-control': 'no-store' } });
const num = v => (typeof v === 'number' ? v : typeof v === 'string' && v.trim() ? Number(v) : NaN);

export async function onRequestPost({ request }) {
  const key = (request.headers.get('authorization') || '').replace(/^Bearer\s+/i, '').trim();
  if (!key) return json({ ok: false, erreur: 'clé manquante' }, 401);
  let b;
  try { b = await request.json(); } catch (e) { return json({ ok: false, erreur: 'JSON attendu' }, 400); }
  if (!b || typeof b !== 'object') return json({ ok: false, erreur: 'JSON attendu' }, 400);

  const temp = num(b.temp_c), lat = num(b.lat), lon = num(b.lon);
  const when = new Date(b.measured_at);
  const sid = String(b.session_id || '').trim();
  if (!sid || sid.length > 100) return json({ ok: false, erreur: 'session_id manquant' }, 400);
  if (!isFinite(temp)) return json({ ok: false, erreur: 'temp_c manquant' }, 400);
  if (!isFinite(lat) || !isFinite(lon)) return json({ ok: false, erreur: 'lat/lon manquants' }, 400);
  if (isNaN(when)) return json({ ok: false, erreur: 'measured_at invalide (ISO 8601 attendu)' }, 400);

  let r;
  try {
    r = await fetch(SB + '/rest/v1/rpc/rider_water_temp', {
      method: 'POST',
      headers: { apikey: ANON, authorization: 'Bearer ' + ANON, 'content-type': 'application/json' },
      body: JSON.stringify({
        p_key: key, p_session_id: sid, p_measured_at: when.toISOString(), p_temp_c: temp,
        p_lat: lat, p_lon: lon, p_rider: b.rider ? String(b.rider).slice(0, 60) : null,
      }),
    });
  } catch (e) { return json({ ok: false, erreur: 'base indisponible' }, 502); }
  const d = await r.json().catch(() => null);
  if (r.ok) return json(d);
  const msg = (d && d.message) || 'erreur ' + r.status;
  if (d && d.code === '28000') return json({ ok: false, erreur: msg }, 401);
  if (d && d.code === '22023') return json({ ok: false, erreur: msg }, 400);
  return json({ ok: false, erreur: msg }, 502);
}

export function onRequest() {
  return json({ ok: false, erreur: 'POST attendu' }, 405);
}
