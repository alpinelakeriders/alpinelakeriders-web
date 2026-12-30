import { json, admin, clean, signToken, appleReady, googleReady, SITE } from '../../../lib/carte.js';
// Crée le lien personnel d'une carte d'adhérent (réservé aux administrateurs connectés).
// Corps : { p: prénom, n: nom, no: numéro, f: 'Rider' | 'Famille', s: saison }
export async function onRequestPost({ request, env }) {
  if (!(await admin(request))) return json({ error: 'réservé aux administrateurs' }, 401);
  const d = await request.json().catch(() => ({}));
  const c = clean(d);
  if (!c.p && !c.n) return json({ error: 'prénom ou nom manquant' }, 400);
  try {
    const t = await signToken(env, c);
    return json({ ok: true, url: SITE + '/carte?t=' + t, apple: appleReady(env), google: googleReady(env) });
  } catch (e) { return json({ error: String(e.message || e) }, 400); }
}
// État de la configuration (pour l'admin)
export async function onRequestGet({ request, env }) {
  if (!(await admin(request))) return json({ error: 'réservé aux administrateurs' }, 401);
  return json({ secret: !!env.CARTE_SECRET, apple: appleReady(env), google: googleReady(env) });
}
