import { readToken, appleReady, passJson, buildPkpass, PASS_IMAGES, imageFile, numero } from '../../../lib/carte.js';
// Télécharge la carte au format Apple Wallet (.pkpass)
export async function onRequestGet({ request, env }) {
  const url = new URL(request.url);
  const t = url.searchParams.get('t');
  if (!appleReady(env)) return new Response('La carte Apple Wallet n\'est pas encore activée.', { status: 503, headers: { 'content-type': 'text/plain; charset=utf-8' } });
  const c = await readToken(env, t).catch(() => null);
  if (!c) return new Response('Lien de carte invalide.', { status: 404, headers: { 'content-type': 'text/plain; charset=utf-8' } });
  try {
    const files = { 'pass.json': new TextEncoder().encode(JSON.stringify(passJson(env, c, t))) };
    for (const name of PASS_IMAGES) {
      const r = await env.ASSETS.fetch(new URL('/media/wallet/' + imageFile(env, name), url.origin));
      if (r.ok) files[name] = new Uint8Array(await r.arrayBuffer());
    }
    const body = await buildPkpass(env, files);
    return new Response(body, { headers: {
      'content-type': 'application/vnd.apple.pkpass',
      'content-disposition': 'attachment; filename="alpine-lake-riders-' + c.s + '-' + numero(c) + '.pkpass"',
      'cache-control': 'no-store',
    } });
  } catch (e) {
    return new Response('Carte impossible à créer : ' + (e.message || e), { status: 500, headers: { 'content-type': 'text/plain; charset=utf-8' } });
  }
}
