import { readToken, googleReady, googleSaveUrl } from '../../../lib/carte.js';
// Renvoie vers « Ajouter à Google Wallet »
export async function onRequestGet({ request, env }) {
  const t = new URL(request.url).searchParams.get('t');
  if (!googleReady(env)) return new Response('La carte Google Wallet n\'est pas encore activée.', { status: 503, headers: { 'content-type': 'text/plain; charset=utf-8' } });
  const c = await readToken(env, t).catch(() => null);
  if (!c) return new Response('Lien de carte invalide.', { status: 404, headers: { 'content-type': 'text/plain; charset=utf-8' } });
  try {
    return Response.redirect(await googleSaveUrl(env, c, t), 302);
  } catch (e) {
    return new Response('Carte impossible à créer : ' + (e.message || e), { status: 500, headers: { 'content-type': 'text/plain; charset=utf-8' } });
  }
}
