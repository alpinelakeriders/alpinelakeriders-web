import { json, admin } from '../../lib/carte.js';
// Envoi groupé d'une annonce aux membres via les « Broadcasts » Resend (offre gratuite : jusqu'à 1 000 contacts,
// sans compter dans le quota de 100 mails/jour des cartes). Réservé aux administrateurs connectés.
// Les adresses viennent de l'admin (navigateur de l'administrateur) ; rien n'est stocké ici.
// Clé : RESEND_BROADCAST_KEY (clé Resend « Full access » ; RESEND_API_KEY ne sert qu'à envoyer des mails).
// Corps JSON, une action par appel (Cloudflare limite le nombre de requêtes sortantes par appel) :
//   { action: 'segment', nom }                        → crée un segment, renvoie { id }
//   { action: 'contacts', segment, emails: [...] }    → ajoute 40 adresses au plus au segment
//   { action: 'programmer', segment, sujet, html, quand } → crée la diffusion et la programme (quand : date ISO)
//   { action: 'annuler', id }                         → annule une diffusion programmée
//   { action: 'etat', id }                            → état d'une diffusion
const API = 'https://api.resend.com';
const EMAIL = /^[^@\s<>,;]+@[^@\s<>,;]+\.[^@\s<>,;]+$/;
const pause = ms => new Promise(r => setTimeout(r, ms));

async function rs(env, path, method = 'GET', body) {
  const r = await fetch(API + path, {
    method,
    headers: { authorization: 'Bearer ' + (env.RESEND_BROADCAST_KEY || env.RESEND_API_KEY), 'content-type': 'application/json' },
    body: body ? JSON.stringify(body) : undefined,
  });
  const d = await r.json().catch(() => ({}));
  return { ok: r.ok, status: r.status, d };
}

export async function onRequestPost({ request, env }) {
  if (!(await admin(request))) return json({ error: 'réservé aux administrateurs' }, 401);
  if (!env.RESEND_BROADCAST_KEY) return json({ error: 'Clé RESEND_BROADCAST_KEY absente : créer dans Resend une clé « Full access » et la poser dans Cloudflare.' }, 503);
  const q = await request.json().catch(() => ({}));

  if (q.action === 'segment') {
    const r = await rs(env, '/segments', 'POST', { name: String(q.nom || 'Annonce').slice(0, 80) });
    return r.ok ? json({ id: r.d.id }) : json({ error: r.d.message || ('Resend ' + r.status), status: r.status }, 424);
  }

  if (q.action === 'contacts') {
    const seg = String(q.segment || '');
    const list = [...new Set((q.emails || []).map(e => String(e).trim().toLowerCase()).filter(e => EMAIL.test(e)))].slice(0, 40);
    if (!seg || !list.length) return json({ error: 'segment ou adresses manquants' }, 400);
    const res = [];
    for (const email of list) {
      let r = await rs(env, '/contacts', 'POST', { email, segments: [{ id: seg }] });
      // Contact déjà connu (par exemple déjà désinscrit) : on l'ajoute seulement au segment, sans toucher à son choix
      if (!r.ok) { await pause(120); r = await rs(env, '/contacts/' + encodeURIComponent(email) + '/segments/' + seg, 'POST'); }
      res.push(r.ok);
      await pause(120); // 10 requêtes/seconde au plus
    }
    return json({ ajoutes: res.filter(Boolean).length, echecs: res.filter(x => !x).length });
  }

  if (q.action === 'programmer') {
    const quand = new Date(q.quand);
    if (!q.segment || !q.sujet || !q.html || isNaN(quand) || quand < Date.now() + 5 * 60e3) return json({ error: 'segment, sujet, html ou date invalides' }, 400);
    if (!String(q.html).includes('{{{RESEND_UNSUBSCRIBE_URL}}}')) return json({ error: 'le lien de désinscription manque dans le mail' }, 400);
    const r = await rs(env, '/broadcasts', 'POST', {
      segment_id: q.segment, name: String(q.nom || q.sujet).slice(0, 80),
      from: env.ANNONCE_MAIL_FROM || 'Alpine Lake Riders <contact@alpinelakeriders.com>',
      reply_to: env.CARTE_MAIL_REPLY || 'alpinelakeriders@gmail.com',
      subject: String(q.sujet), html: String(q.html), text: q.texte ? String(q.texte) : undefined,
      send: true, scheduled_at: quand.toISOString(),
    });
    return r.ok ? json({ id: r.d.id, quand: quand.toISOString() }) : json({ error: r.d.message || ('Resend ' + r.status), status: r.status }, 424);
  }

  if (q.action === 'annuler' || q.action === 'etat') {
    const id = String(q.id || '').replace(/[^\w-]/g, '');
    if (!id) return json({ error: 'id manquant' }, 400);
    const r = await rs(env, '/broadcasts/' + id, q.action === 'annuler' ? 'DELETE' : 'GET');
    return r.ok ? json(q.action === 'etat' ? { status: r.d.status, scheduled_at: r.d.scheduled_at, sent_at: r.d.sent_at } : { annule: true }) : json({ error: r.d.message || ('Resend ' + r.status), status: r.status }, 424);
  }

  return json({ error: 'action inconnue' }, 400);
}
