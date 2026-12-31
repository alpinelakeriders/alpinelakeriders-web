// Liaison HelloAsso → administration du site.
// HelloAsso appelle cette adresse à chaque commande (notification « Order ») :
//   https://alpinelakeriders.com/api/helloasso?k=<HELLOASSO_WEBHOOK_KEY>
// (à inscrire dans HelloAsso › Mon compte › Intégrations et API › URL de notification).
// Chaque adhésion payée est enregistrée dans la collection « adhesions » (une fiche par adhérent de la commande) ;
// l'administration › Membres coche alors « Adhérent 2027 » sur la bonne personne (même nom + prénom), ou l'ajoute.
//
// Variables Cloudflare Pages nécessaires (Settings › Variables and Secrets, type Secret) :
//   HELLOASSO_WEBHOOK_KEY : un mot de passe long au choix, recopié à la fin de l'URL de notification
//   SUPABASE_SERVICE_KEY  : clé secrète Supabase : « sb_secret_… » (Project Settings › API Keys) ou ancienne « service_role », jamais dans le code
// Carte d'adhérent : envoyée automatiquement par e-mail à chaque nouvelle adhésion (si RESEND_API_KEY et CARTE_SECRET
// sont réglés ; CARTE_AUTO=0 pour couper). Numéro = le plus grand numero2027 existant + 1 ; jamais envoyée deux fois
// (carteEnvoyee sur la fiche, ou sur une fiche du même nom + prénom).
// Sécurité : clé dans l'URL + adresse IP officielle des notifications HelloAsso (51.138.206.200).
import { clean, signToken } from '../../lib/carte.js';
import { mailReady, envoyerMail } from '../../lib/carte-mail.js';
const SB = 'https://lhnwxbgaemphzmceieht.supabase.co';
const HA_IP = '51.138.206.200';

const ok = (msg) => new Response(JSON.stringify({ ok: true, msg }), { status: 200, headers: { 'content-type': 'application/json' } });
const no = (status, msg) => new Response(JSON.stringify({ ok: false, msg }), { status, headers: { 'content-type': 'application/json' } });

function champ(item, re) {
  const f = (item.customFields || []).find(c => re.test(c.name || ''));
  return f ? String(f.answer || '').trim() : '';
}

// Transforme une notification HelloAsso « Order » en fiches d'adhésion (exportée pour les tests)
export function fichesAdhesion(body) {
  if (!body || body.eventType !== 'Order') return [];
  const o = body.data || {};
  if (o.formType && o.formType !== 'Membership') return [];
  const payer = o.payer || {};
  return (o.items || [])
    .filter(it => (!it.type || it.type === 'Membership') && !/cancel|refund|contest/i.test(it.state || ''))
    .map(it => {
      const u = it.user || {};
      const nomItem = String(it.name || '');
      return {
        id: 'ha-' + (it.id || (o.id + '-' + (u.lastName || ''))),
        data: {
          prenom: u.firstName || payer.firstName || '',
          nom: u.lastName || payer.lastName || '',
          email: String(payer.email || '').toLowerCase(),
          tel: champ(it, /t[ée]l[ée]phone/i),
          foyer: champ(it, /foyer/i),
          niveau: champ(it, /niveau/i).replace(/\s*\(.*\)\s*$/, ''),
          formule: /famille/i.test(nomItem) ? 'Famille' : 'Rider',
          activite: nomItem,
          montant: typeof it.amount === 'number' ? it.amount / 100 : null,
          paiement: 'helloasso',
          reference: 'HelloAsso n°' + (o.id || ''),
          statut: 'payé',
          adhesion2027: true,
          campagne: o.formSlug || '',
          date: o.date || new Date().toISOString(),
        },
      };
    });
}

export async function onRequestPost({ request, env }) {
  const url = new URL(request.url);
  if (!env.HELLOASSO_WEBHOOK_KEY || !env.SUPABASE_SERVICE_KEY) return no(503, 'liaison non configurée');
  if (url.searchParams.get('k') !== env.HELLOASSO_WEBHOOK_KEY) return no(403, 'clé invalide');
  const ip = request.headers.get('cf-connecting-ip') || '';
  if (ip !== HA_IP && env.HELLOASSO_TOUTE_IP !== '1') return no(403, 'adresse non reconnue');

  let body;
  try { body = await request.json(); } catch (e) { return ok('ignoré (illisible)'); }
  const fiches = fichesAdhesion(body);
  if (!fiches.length) return ok('ignoré');

  const H = sbHeaders(env);
  // Fiches existantes : numéros déjà attribués, cartes déjà envoyées (HelloAsso peut renvoyer la même notification)
  let docs = [];
  try {
    const q = await fetch(SB + '/rest/v1/docs?select=collection,id,data&collection=in.(adhesions,inscriptions,membres)', { headers: H });
    if (q.ok) docs = await q.json();
  } catch (e) {}
  const prev = id => (docs.find(d => d.collection === 'adhesions' && d.id === id) || {}).data || {};
  const rows = fiches.map(f => {
    const p = prev(f.id), keep = {};
    if (p.numero2027) keep.numero2027 = p.numero2027;
    if (p.carteEnvoyee) keep.carteEnvoyee = p.carteEnvoyee;
    return { collection: 'adhesions', id: f.id, data: Object.assign({}, f.data, keep), updated_at: new Date().toISOString() };
  });
  const r = await fetch(SB + '/rest/v1/docs?on_conflict=collection,id', {
    method: 'POST',
    headers: { ...H, 'content-type': 'application/json', prefer: 'resolution=merge-duplicates,return=minimal' },
    body: JSON.stringify(rows),
  });
  // Erreur côté base : HelloAsso réessaiera plus tard
  if (!r.ok) return no(502, 'enregistrement impossible (' + r.status + ')');

  let envoyees = 0;
  if (env.CARTE_AUTO !== '0' && mailReady(env) && env.CARTE_SECRET) {
    let max = Math.max(0, ...docs.map(d => Number((d.data || {}).numero2027) || 0));
    for (const row of rows) {
      const d = row.data;
      if (!d.email || d.carteEnvoyee) continue;
      const memes = docs.filter(x => x.collection !== 'adhesions' && cle((x.data || {}).nom, (x.data || {}).prenom) === cle(d.nom, d.prenom)).map(x => x.data || {});
      if (memes.some(x => x.carteEnvoyee)) continue;
      const no = Number(d.numero2027) || Number((memes.find(x => Number(x.numero2027)) || {}).numero2027) || ++max;
      try {
        const c = clean({ p: cap(d.prenom), n: cap(d.nom), no, f: d.formule, s: 2027 });
        await envoyerMail(env, d.email, c, await signToken(env, c));
        envoyees++;
        await fetch(SB + '/rest/v1/docs?collection=eq.adhesions&id=eq.' + encodeURIComponent(row.id), {
          method: 'PATCH', headers: { ...H, 'content-type': 'application/json', prefer: 'return=minimal' },
          body: JSON.stringify({ data: Object.assign({}, d, { numero2027: no, carteEnvoyee: new Date().toISOString() }), updated_at: new Date().toISOString() }),
        });
      } catch (e) { /* l'adhésion est enregistrée ; la carte pourra être envoyée depuis l'admin */ }
    }
  }
  return ok(fiches.length + ' adhésion(s) enregistrée(s)' + (envoyees ? ', ' + envoyees + ' carte(s) envoyée(s)' : ''));
}

function sbHeaders(env) {
  return {
    apikey: env.SUPABASE_SERVICE_KEY,
    // Ancienne clé service_role (JWT « eyJ… ») : aussi en Bearer. Nouvelle clé secrète « sb_secret_… » : apikey seul suffit.
    ...(env.SUPABASE_SERVICE_KEY.startsWith('eyJ') ? { authorization: 'Bearer ' + env.SUPABASE_SERVICE_KEY } : {}),
  };
}
const norm = t => String(t || '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase().trim().replace(/\s+/g, ' ');
const cle = (nom, prenom) => norm(nom) + '|' + norm(prenom);
const cap = t => String(t || '').trim().replace(/\s+/g, ' ').toLowerCase().replace(/(^|[\s\-'’])(\p{L})/gu, (m, a, b) => a + b.toUpperCase());

export function onRequestGet() {
  return new Response('Liaison HelloAsso active : HelloAsso envoie ici ses notifications.', { headers: { 'content-type': 'text/plain; charset=utf-8' } });
}
