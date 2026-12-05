// Température de l'eau mesurée par un rider pendant sa session (montre).
// La mesure est rattachée au lac le plus proche (rayon lakes.rider_radius_m) ; la plus récente,
// sonde ou rider, est celle affichée sur le site.
//
// POST /api/temperature-eau
//   Authorization: Bearer <clé d'API du site>        (créée par public.create_api_key)
//   Content-Type: application/json
//   { "session_id": "…", "measured_at": "2026-12-05T14:05:00Z", "temp_c": 11.4,
//     "lat": 45.3197, "lon": 5.9478, "rider": "facultatif" }
// Envoi groupé (historique) : { "mesures": [ { session_id, measured_at, temp_c, lat, lon }, … ] }, 500 au plus
//   → 200 { ok, resultats: [ { session_id, ok, doublon, lac, nom, distance_m, affichee } ou { session_id, ok:false, erreur } ] }
// Mesures acceptées jusqu'à 2 ans en arrière. Plusieurs points par session possibles (courbe, 1 par minute au plus) :
// l'anti-doublon porte sur le couple session_id + measured_at.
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

  if (Array.isArray(b.mesures)) {
    if (!b.mesures.length) return json({ ok: true, resultats: [] });
    if (b.mesures.length > 500) return json({ ok: false, erreur: '500 mesures au plus par envoi' }, 400);
    const items = b.mesures.map(m => ({
      session_id: String((m && m.session_id) || '').trim().slice(0, 100),
      measured_at: m && m.measured_at, temp_c: num(m && m.temp_c), lat: num(m && m.lat), lon: num(m && m.lon),
      rider: m && m.rider ? String(m.rider).slice(0, 60) : null,
    })).map(m => ({ ...m, temp_c: isFinite(m.temp_c) ? m.temp_c : null, lat: isFinite(m.lat) ? m.lat : null, lon: isFinite(m.lon) ? m.lon : null }));
    return rpc('rider_water_temp_batch', { p_key: key, p_items: items });
  }

  const temp = num(b.temp_c), lat = num(b.lat), lon = num(b.lon);
  const when = new Date(b.measured_at);
  const sid = String(b.session_id || '').trim();
  if (!sid || sid.length > 100) return json({ ok: false, erreur: 'session_id manquant' }, 400);
  if (!isFinite(temp)) return json({ ok: false, erreur: 'temp_c manquant' }, 400);
  if (!isFinite(lat) || !isFinite(lon)) return json({ ok: false, erreur: 'lat/lon manquants' }, 400);
  if (isNaN(when)) return json({ ok: false, erreur: 'measured_at invalide (ISO 8601 attendu)' }, 400);

  return rpc('rider_water_temp', {
    p_key: key, p_session_id: sid, p_measured_at: when.toISOString(), p_temp_c: temp,
    p_lat: lat, p_lon: lon, p_rider: b.rider ? String(b.rider).slice(0, 60) : null,
  });
}

async function rpc(name, args) {
  let r;
  try {
    r = await fetch(SB + '/rest/v1/rpc/' + name, {
      method: 'POST',
      headers: { apikey: ANON, authorization: 'Bearer ' + ANON, 'content-type': 'application/json' },
      body: JSON.stringify(args),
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
