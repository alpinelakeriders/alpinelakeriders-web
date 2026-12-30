import { json, admin, clean, signToken } from '../../../lib/carte.js';
import { mailReady, mailHtml, envoyerMail } from '../../../lib/carte-mail.js';
// Envoie la carte d'adhérent par e-mail (réservé aux administrateurs connectés).
// Corps : { cartes: [{ email, p, n, no, f, s }] } (50 au plus par appel)
const EMAIL = /^[^@\s<>,;]+@[^@\s<>,;]+\.[^@\s<>,;]+$/;
const pause = ms => new Promise(r => setTimeout(r, ms));
export async function onRequestPost({ request, env }) {
  if (!(await admin(request))) return json({ error: 'réservé aux administrateurs' }, 401);
  if (!mailReady(env)) return json({ error: 'L\'envoi de mails n\'est pas encore activé (clé RESEND_API_KEY à poser dans Cloudflare).' }, 503);
  const d = await request.json().catch(() => ({}));
  const list = Array.isArray(d.cartes) ? d.cartes.slice(0, 50) : [];
  if (!list.length) return json({ error: 'aucune carte à envoyer' }, 400);
  const res = [];
  for (const x of list) {
    const email = String(x.email || '').trim();
    if (!EMAIL.test(email)) { res.push({ email, ok: false, error: 'e-mail invalide' }); continue; }
    try {
      const c = clean(x);
      const t = await signToken(env, c);
      const id = await envoyerMail(env, email, c, t);
      res.push({ email, no: c.no, ok: true, id });
    } catch (e) { res.push({ email, ok: false, error: String(e.message || e) }); }
    if (list.length > 1) await pause(600); // Resend gratuit : 2 envois par seconde
  }
  return json({ ok: res.every(r => r.ok), res });
}
// GET ?apercu : aperçu du mail avec un adhérent fictif (public). Sinon : état de la configuration (admin).
export async function onRequestGet({ request, env }) {
  const url = new URL(request.url);
  if (url.searchParams.has('apercu')) {
    return new Response(mailHtml(env, { p: 'Camille', n: 'Martin', no: 42, f: 'Rider', s: 2027 }, 'demo'), { headers: { 'content-type': 'text/html; charset=utf-8', 'cache-control': 'no-store', 'x-robots-tag': 'noindex' } });
  }
  if (!(await admin(request))) return json({ error: 'réservé aux administrateurs' }, 401);
  return json({ mail: mailReady(env) });
}
