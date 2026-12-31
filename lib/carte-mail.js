// Mail « Ta carte d'adhérent » envoyé depuis l'admin (functions/api/carte/envoyer.js), via Resend.
//
// À régler dans Cloudflare Pages (Réglages > Variables et secrets) :
//   RESEND_API_KEY     clé API Resend (re_…), domaine alpinelakeriders.com vérifié chez Resend
//   CARTE_MAIL_FROM    (facultatif) expéditeur, par défaut « Alpine Lake Riders <carte@alpinelakeriders.com> »
//   CARTE_MAIL_REPLY   (facultatif) adresse de réponse, par défaut alpinelakeriders@gmail.com
import { SITE, theme, numero, nomComplet, verifUrl } from './carte.js';

export const mailReady = env => !!env.RESEND_API_KEY;
const esc = s => String(s == null ? '' : s).replace(/[&<>"']/g, ch => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[ch]));

export function mailSujet(c) { return 'Ta carte d\'adhérent Alpine Lake Riders ' + c.s; }

export function mailTexte(c, t) {
  const u = verifUrl(t);
  return 'Salut ' + (c.p || '') + ' !\n\n'
    + 'Merci pour ton adhésion ' + c.s + ' à Alpine Lake Riders. Voici ta carte d\'adhérent N° ' + numero(c) + '.\n\n'
    + 'Ouvre ce lien sur ton téléphone et touche « Ajouter à Apple Wallet » ou « Ajouter à Google Wallet » :\n' + u + '\n\n'
    + 'Garde-la dans ton téléphone : tu peux la montrer au ponton ou aux gardiens du camping du lac de la Terrasse si on te la demande.\n\n'
    + 'À très vite sur l\'eau !\nAlpine Lake Riders\n' + SITE + '\n';
}

export function mailHtml(env, c, t) {
  const th = theme(env);
  const demo = t === 'demo';
  const u = demo ? SITE + '/carte?demo' : verifUrl(t);
  const ua = demo ? u : u + '&w=apple', ug = demo ? u : u + '&w=google';
  const logo = SITE + '/media/wallet/' + (th.logo === 'noir' ? 'logo-noir@2x.png' : 'logo@2x.png');
  const strip = SITE + '/media/wallet/strip@2x.png';
  const f = 'font-family:-apple-system,BlinkMacSystemFont,\'Segoe UI\',Roboto,Helvetica,Arial,sans-serif;';
  const lab = 'font-size:10px;letter-spacing:.08em;text-transform:uppercase;color:' + th.label + ';font-weight:700;';
  const val = 'font-size:17px;color:' + th.fg + ';font-weight:600;';
  return '<!DOCTYPE html><html lang="fr"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">'
  + '<meta name="color-scheme" content="light"><title>' + esc(mailSujet(c)) + '</title></head>'
  + '<body style="margin:0;padding:0;background:#eef1f2;' + f + '">'
  + '<div style="display:none;max-height:0;overflow:hidden">Ta carte N° ' + numero(c) + ' est prête : ajoute-la à ton téléphone en un geste.</div>'
  + '<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="background:#eef1f2"><tr><td align="center" style="padding:28px 12px">'
  + '<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="max-width:520px;background:#ffffff;border-radius:18px;overflow:hidden">'
  // En-tête
  + '<tr><td style="padding:28px 28px 8px;' + f + '">'
  + '<div style="font-size:13px;letter-spacing:.12em;text-transform:uppercase;color:#16757A;font-weight:700">Alpine Lake Riders · ' + c.s + '</div>'
  + '<h1 style="margin:10px 0 0;font-size:26px;line-height:1.2;color:#0D1111">Salut ' + esc(c.p || '') + ', ta carte d\'adhérent est prête 🤙</h1>'
  + '<p style="margin:12px 0 0;font-size:15px;line-height:1.55;color:#3a4446">Merci pour ton adhésion ' + c.s + '. Ajoute ta carte à ton téléphone : elle se range avec tes cartes et s\'affiche en un geste au ponton.</p>'
  + '</td></tr>'
  // Carte
  + '<tr><td style="padding:20px 28px 4px">'
  + '<a href="' + esc(u) + '" style="text-decoration:none;display:block">'
  + '<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="background:' + th.bg + ';border-radius:16px;overflow:hidden">'
  + '<tr><td style="padding:14px 16px 12px;' + f + '"><table role="presentation" width="100%" cellpadding="0" cellspacing="0"><tr>'
  + '<td valign="middle" width="40" style="width:40px"><img src="' + logo + '" width="36" alt="" style="display:block;border:0;width:36px;height:auto"></td>'
  + '<td valign="middle" style="' + f + 'font-size:16px;font-weight:700;color:' + th.fg + ';padding-left:8px">Alpine Lake Riders</td>'
  + '<td align="right" valign="middle" style="' + f + '"><div style="' + lab + '">Adhérent</div><div style="font-size:20px;font-weight:700;color:' + th.fg + '">' + c.s + '</div></td>'
  + '</tr></table></td></tr>'
  + '<tr><td><img src="' + strip + '" width="464" alt="" style="display:block;border:0;width:100%;height:auto"></td></tr>'
  + '<tr><td style="padding:12px 16px 4px;' + f + '"><table role="presentation" width="100%" cellpadding="0" cellspacing="0"><tr>'
  + '<td valign="top" style="' + f + '"><div style="' + lab + '">Membre</div><div style="' + val + '">' + esc(nomComplet(c)) + '</div></td>'
  + '<td align="right" valign="top" style="' + f + '"><div style="' + lab + '">N°</div><div style="' + val + '">' + numero(c) + '</div></td>'
  + '</tr></table></td></tr>'
  + '<tr><td style="padding:6px 16px 16px;' + f + '"><table role="presentation" width="100%" cellpadding="0" cellspacing="0"><tr>'
  + '<td valign="top" style="' + f + '"><div style="' + lab + '">Autorisé</div><div style="font-size:14px;color:' + th.fg + ';font-weight:600">Pumpfoil · Lac de la Terrasse</div></td>'
  + '<td align="right" valign="top" style="' + f + '"><div style="' + lab + '">Valable jusqu\'au</div><div style="font-size:14px;color:' + th.fg + ';font-weight:600">31/12/' + c.s + '</div></td>'
  + '</tr></table></td></tr>'
  + '</table></a></td></tr>'
  // Boutons
  + '<tr><td style="padding:18px 28px 0;' + f + '">'
  + '<a href="' + esc(ua) + '" style="display:block;background:#000000;color:#ffffff;text-decoration:none;text-align:center;font-size:16px;font-weight:600;padding:14px 18px;border-radius:12px">Ajouter à Apple Wallet</a>'
  + '<div style="height:10px;line-height:10px">&nbsp;</div>'
  + '<a href="' + esc(ug) + '" style="display:block;background:#000000;color:#ffffff;text-decoration:none;text-align:center;font-size:16px;font-weight:600;padding:14px 18px;border-radius:12px">Ajouter à Google Wallet</a>'
  + '<p style="margin:12px 0 0;font-size:13px;line-height:1.5;color:#6b7577;text-align:center">iPhone : Apple Wallet · Android : Google Wallet. Ouvre ce mail sur ton téléphone.<br>'
  + 'Un souci ? <a href="' + esc(u) + '" style="color:#16757A">Affiche ta carte ici</a>, elle marche aussi sans Wallet.</p>'
  + '</td></tr>'
  // À savoir
  + '<tr><td style="padding:22px 28px 6px;' + f + '"><table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="background:#f4f7f7;border-radius:12px"><tr><td style="padding:14px 16px;' + f + 'font-size:14px;line-height:1.55;color:#3a4446">'
  + '<b style="color:#0D1111">À quoi elle sert ?</b><br>Montre-la au ponton ou aux gardiens du camping du lac de la Terrasse si on te la demande : le QR code au dos confirme que tu es adhérent ' + c.s + '.'
  + '</td></tr></table></td></tr>'
  // Pied
  + '<tr><td style="padding:18px 28px 28px;' + f + 'font-size:13px;line-height:1.5;color:#6b7577">À très vite sur l\'eau !<br><b style="color:#0D1111">L\'équipe Alpine Lake Riders</b><br>'
  + '<a href="' + SITE + '" style="color:#16757A">alpinelakeriders.com</a> · Lac de la Terrasse, Isère</td></tr>'
  + '</table>'
  + '<p style="margin:14px 0 0;font-size:11px;color:#8a9496;' + f + '">Tu reçois ce mail parce que tu as adhéré à l\'association Alpine Lake Riders pour ' + c.s + '.</p>'
  + '</td></tr></table></body></html>';
}

export async function envoyerMail(env, to, c, t) {
  const r = await fetch('https://api.resend.com/emails', {
    method: 'POST',
    headers: { authorization: 'Bearer ' + env.RESEND_API_KEY, 'content-type': 'application/json' },
    body: JSON.stringify({
      from: env.CARTE_MAIL_FROM || 'Alpine Lake Riders <carte@alpinelakeriders.com>',
      reply_to: env.CARTE_MAIL_REPLY || 'alpinelakeriders@gmail.com',
      to: [to], subject: mailSujet(c), html: mailHtml(env, c, t), text: mailTexte(c, t),
      tags: [{ name: 'type', value: 'carte-adherent' }],
    }),
  });
  const d = await r.json().catch(() => ({}));
  if (!r.ok) throw new Error(d.message || d.error || ('Resend ' + r.status));
  await retirerDesRelances(env, to);
  return d.id;
}

// Un adhérent qui reçoit sa carte ne doit plus recevoir les relances d'adhésion :
// on le retire du segment Resend « Relances adhésion 2027 » (les relances programmées visent ce segment).
export const SEGMENT_RELANCES = 'Relances adhésion 2027';
let segRelances = null;
export async function retirerDesRelances(env, email) {
  if (!env.RESEND_BROADCAST_KEY) return;
  try {
    const H = { authorization: 'Bearer ' + env.RESEND_BROADCAST_KEY };
    if (segRelances === null) {
      const r = await fetch('https://api.resend.com/segments', { headers: H });
      const l = ((await r.json().catch(() => ({}))).data) || [];
      segRelances = (l.find(x => x.name === SEGMENT_RELANCES) || {}).id || '';
    }
    if (!segRelances) return;
    await fetch('https://api.resend.com/contacts/' + encodeURIComponent(String(email).trim().toLowerCase()) + '/segments/' + segRelances, { method: 'DELETE', headers: H });
  } catch (e) { /* sans gravité : au pire, un adhérent reçoit une relance */ }
}
