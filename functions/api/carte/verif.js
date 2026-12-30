import { json, readToken, appleReady, googleReady, theme } from '../../../lib/carte.js';
// Vérifie un lien de carte : renvoie les infos affichées sur la page /carte
export async function onRequestGet({ request, env }) {
  const t = new URL(request.url).searchParams.get('t');
  let c = null;
  try { c = await readToken(env, t); } catch (e) { return json({ ok: false, error: 'service' }, 503); }
  if (!c) return json({ ok: false, error: 'invalide' }, 404);
  const valide = new Date() <= new Date(c.s + '-12-31T23:59:59+01:00');
  return json({ ok: true, valide, carte: c, apple: appleReady(env), google: googleReady(env), theme: theme(env) });
}
