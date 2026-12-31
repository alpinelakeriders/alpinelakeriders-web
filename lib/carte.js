// Carte d'adhérent dans Apple Wallet et Google Wallet (functions/api/carte/*).
//
// Secrets à régler dans Cloudflare Pages (Réglages > Variables et secrets) :
//   CARTE_SECRET           texte au hasard (40 caractères ou plus) qui signe les liens personnels des cartes
//   APPLE_PASS_TYPE_ID     identifiant créé chez Apple, par ex. pass.com.alpinelakeriders.membre
//   APPLE_TEAM_ID          identifiant d'équipe Apple (10 caractères)
//   APPLE_PASS_CERT        certificat « Pass Type ID » au format PEM (-----BEGIN CERTIFICATE-----)
//   APPLE_PASS_KEY         clé privée au format PEM (-----BEGIN PRIVATE KEY----- ou BEGIN RSA PRIVATE KEY), sans mot de passe
//   GOOGLE_WALLET_ISSUER_ID  numéro d'émetteur Google Wallet (Google Pay & Wallet Console)
//   GOOGLE_WALLET_SA         contenu complet du fichier JSON de la clé du compte de service Google Cloud
//
// Rien n'est stocké côté serveur : le lien personnel contient prénom, nom, numéro, formule et saison,
// signés avec CARTE_SECRET. Le QR code de la carte renvoie vers /carte?t=… qui affiche « Adhérent 2027 valide ».

export const SITE = 'https://alpinelakeriders.com';

// Couleurs de la carte, tirées des coloris du badge rond 2027. Choix : variable CARTE_COULEUR dans Cloudflare (sinon COULEUR_DEFAUT = bleu glacier, choix de Damien pour 2027).
// bg = fond, fg = texte, label = intitulés, logo = 'blanc' ou 'noir' (symbole sur la carte)
export const THEMES = {
  'orange':       { nom: 'Orange coucher de soleil', bg: '#F26B1D', fg: '#FFFFFF', label: '#0D1111', logo: 'blanc' },
  'rouge':        { nom: 'Rouge alpin',              bg: '#D7262E', fg: '#FFFFFF', label: '#FFD5D2', logo: 'blanc' },
  'jaune':        { nom: 'Jaune soleil',             bg: '#FFC20E', fg: '#0D1111', label: '#6A4B00', logo: 'noir' },
  'bleu-glacier': { nom: 'Bleu glacier',             bg: '#3FA9F5', fg: '#0D1111', label: '#0B3A5C', logo: 'noir' },
  'bleu-nuit':    { nom: 'Bleu nuit',                bg: '#14284B', fg: '#FFFFFF', label: '#FFC20E', logo: 'blanc' },
  'violet':       { nom: 'Violet',                   bg: '#6B3FA0', fg: '#FFFFFF', label: '#FFC20E', logo: 'blanc' },
  'rose':         { nom: 'Rose fluo',                bg: '#FF3E8A', fg: '#FFFFFF', label: '#0D1111', logo: 'blanc' },
  'vert-sapin':   { nom: 'Vert sapin',               bg: '#1F5D3A', fg: '#FFFFFF', label: '#FFC20E', logo: 'blanc' },
  'blanc-orange': { nom: 'Blanc + orange',           bg: '#FFFFFF', fg: '#0D1111', label: '#F26B1D', logo: 'noir' },
  'noir':         { nom: 'Noir ALR',                 bg: '#0D1111', fg: '#FFFFFF', label: '#4FB3B0', logo: 'blanc' },
};
export const COULEUR_DEFAUT = 'bleu-glacier';
export const theme = env => THEMES[String(env.CARTE_COULEUR || '').trim()] || THEMES[COULEUR_DEFAUT];
const rgb = h => 'rgb(' + [1, 3, 5].map(i => parseInt(h.slice(i, i + 2), 16)).join(',') + ')';
export const json = (d, status = 200) => new Response(JSON.stringify(d), { status, headers: { 'content-type': 'application/json; charset=utf-8', 'cache-control': 'no-store' } });

const enc = new TextEncoder();
const b64u = bytes => btoa(String.fromCharCode(...new Uint8Array(bytes))).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
const b64uText = s => b64u(enc.encode(s));
const unb64u = s => Uint8Array.from(atob(s.replace(/-/g, '+').replace(/_/g, '/') + '==='.slice((s.length + 3) % 4)), c => c.charCodeAt(0));

export const appleReady = env => !!(env.APPLE_PASS_TYPE_ID && env.APPLE_TEAM_ID && env.APPLE_PASS_CERT && env.APPLE_PASS_KEY);
export const googleReady = env => !!(env.GOOGLE_WALLET_ISSUER_ID && env.GOOGLE_WALLET_SA);

// ---------- Lien personnel signé ----------
async function hmacKey(env) {
  if (!env.CARTE_SECRET) throw new Error('CARTE_SECRET n\'est pas encore réglé dans Cloudflare.');
  return crypto.subtle.importKey('raw', enc.encode(env.CARTE_SECRET), { name: 'HMAC', hash: 'SHA-256' }, false, ['sign', 'verify']);
}
export async function signToken(env, d) {
  const body = b64uText(JSON.stringify(d));
  const sig = await crypto.subtle.sign('HMAC', await hmacKey(env), enc.encode(body));
  return body + '.' + b64u(sig).slice(0, 32);
}
export async function readToken(env, t) {
  const m = /^([A-Za-z0-9_-]{10,1500})\.([A-Za-z0-9_-]{32})$/.exec(String(t || ''));
  if (!m) return null;
  const sig = b64u(await crypto.subtle.sign('HMAC', await hmacKey(env), enc.encode(m[1]))).slice(0, 32);
  if (sig !== m[2]) return null;
  try { return JSON.parse(new TextDecoder().decode(unb64u(m[1]))); } catch (e) { return null; }
}
// Données d'une carte : prénom (p), nom (n), numéro (no), formule (f), saison (s)
export function clean(d) {
  const txt = (v, n) => String(v || '').replace(/[\u0000-\u001f<>]/g, '').replace(/\s+/g, ' ').trim().slice(0, n);
  const s = Number(d.s) || 2027;
  return { p: txt(d.p, 40), n: txt(d.n, 50), no: Math.max(1, Math.min(99999, parseInt(d.no, 10) || 1)), f: /famille/i.test(d.f) ? 'Famille' : 'Rider', s };
}
export const numero = c => String(c.no).padStart(3, '0');
export const nomComplet = c => [c.p, c.n.toUpperCase()].filter(Boolean).join(' ');
export const verifUrl = t => SITE + '/carte?t=' + t;
export const finSaison = c => c.s + '-12-31T23:59:59+01:00';

// ---------- Apple Wallet : pass.json ----------
export function passJson(env, c, t) {
  return {
    formatVersion: 1,
    passTypeIdentifier: env.APPLE_PASS_TYPE_ID,
    teamIdentifier: env.APPLE_TEAM_ID,
    serialNumber: 'alr-' + c.s + '-' + numero(c),
    organizationName: 'Alpine Lake Riders',
    description: 'Carte adhérent ' + c.s + ' Alpine Lake Riders',
    logoText: 'Alpine Lake Riders',
    foregroundColor: rgb(theme(env).fg),
    labelColor: rgb(theme(env).label),
    backgroundColor: rgb(theme(env).bg),
    expirationDate: finSaison(c),
    sharingProhibited: true,
    barcodes: [{ format: 'PKBarcodeFormatQR', message: verifUrl(t), messageEncoding: 'iso-8859-1', altText: 'N° ' + numero(c) }],
    locations: [{ latitude: 45.319731, longitude: 5.947815, relevantText: 'Bonne session au lac de la Terrasse !' }],
    storeCard: {
      headerFields: [{ key: 'saison', label: 'ADHÉRENT', value: String(c.s) }],
      primaryFields: [],
      secondaryFields: [
        { key: 'nom', label: 'MEMBRE', value: nomComplet(c) },
        { key: 'numero', label: 'N°', value: numero(c), textAlignment: 'PKTextAlignmentRight' },
      ],
      auxiliaryFields: [
        { key: 'acces', label: 'AUTORISÉ', value: 'Pumpfoil · Lac de la Terrasse' },
        { key: 'validite', label: 'VALABLE JUSQU\'AU', value: '31/12/' + c.s, textAlignment: 'PKTextAlignmentRight' },
      ],
      backFields: [
        { key: 'controle', label: 'Pour le personnel du site', value: 'Cette personne est membre de l\'association Alpine Lake Riders, à jour de sa cotisation ' + c.s + '. Les membres de l\'association sont autorisés à pratiquer le pumpfoil au lac de la Terrasse. Scannez le QR code pour vérifier la carte en ligne.' },
        { key: 'formule', label: 'Formule', value: c.f },
        { key: 'asso', label: 'Alpine Lake Riders', value: 'Association de pumpfoil du lac de la Terrasse (Isère). Montre cette carte si on te la demande sur le site.' },
        { key: 'regles', label: 'Au ponton', value: 'Gilet ou combinaison conseillés, casque pour les débutants. On partage le plan d\'eau avec les baigneurs et les autres activités du lac : on reste dans la zone pumpfoil.' },
        { key: 'site', label: 'Site et agenda des sorties', value: SITE, attributedValue: '<a href="' + SITE + '">alpinelakeriders.com</a>' },
        { key: 'whatsapp', label: 'Groupe WhatsApp', value: 'https://chat.whatsapp.com/D0wUPuh0QP87qtSMwNR3xT', attributedValue: '<a href="https://chat.whatsapp.com/D0wUPuh0QP87qtSMwNR3xT">Rejoindre le groupe</a>' },
        { key: 'partenaire', label: 'Partenaire', value: 'Matériel d\'initiation prêté par Alpinefoil.' },
      ],
    },
  };
}

// ---------- Apple Wallet : fichier .pkpass (zip signé) ----------
export const PASS_IMAGES = ['icon.png', 'icon@2x.png', 'icon@3x.png', 'logo.png', 'logo@2x.png', 'logo@3x.png', 'strip.png', 'strip@2x.png'];
// Fichier à lire pour une image de la carte (logo noir sur les fonds clairs)
export const imageFile = (env, name) => theme(env).logo === 'noir' && name.startsWith('logo') ? name.replace('logo', 'logo-noir') : name;

export async function buildPkpass(env, files) {
  // files : { nom: Uint8Array } ; on ajoute manifest.json et signature
  const manifest = {};
  for (const [name, data] of Object.entries(files)) manifest[name] = hex(await crypto.subtle.digest('SHA-1', data));
  const man = enc.encode(JSON.stringify(manifest));
  const sig = await pkcs7Sign(env, man);
  return zip({ ...files, 'manifest.json': man, signature: sig });
}
const hex = b => [...new Uint8Array(b)].map(x => x.toString(16).padStart(2, '0')).join('');

// --- DER minimal ---
const cat = (...a) => { const n = a.reduce((s, x) => s + x.length, 0); const o = new Uint8Array(n); let i = 0; for (const x of a) { o.set(x, i); i += x.length; } return o; };
function len(n) { if (n < 128) return Uint8Array.of(n); const b = []; while (n) { b.unshift(n & 255); n >>= 8; } return Uint8Array.of(0x80 | b.length, ...b); }
const tlv = (tag, ...c) => { const v = cat(...c); return cat(Uint8Array.of(tag), len(v.length), v); };
const seq = (...c) => tlv(0x30, ...c);
const set = (...c) => tlv(0x31, ...c);
const ctx = (n, ...c) => tlv(0xa0 + n, ...c);
const int = n => tlv(0x02, Uint8Array.of(n));
const nul = () => Uint8Array.of(5, 0);
const oct = b => tlv(0x04, b);
function oid(s) {
  const p = s.split('.').map(Number); const out = [40 * p[0] + p[1]];
  for (const v of p.slice(2)) { const t = []; let x = v; do { t.unshift(x & 127); x = Math.floor(x / 128); } while (x); for (let i = 0; i < t.length - 1; i++) t[i] |= 128; out.push(...t); }
  return tlv(0x06, Uint8Array.from(out));
}
function utc(d) { const z = n => String(n).padStart(2, '0'); return tlv(0x17, enc.encode(z(d.getUTCFullYear() % 100) + z(d.getUTCMonth() + 1) + z(d.getUTCDate()) + z(d.getUTCHours()) + z(d.getUTCMinutes()) + z(d.getUTCSeconds()) + 'Z')); }
// Lecture : renvoie { tag, start (début de l'élément), hs (début du contenu), end }
function rd(b, i) {
  const tag = b[i]; let l = b[i + 1], hs = i + 2;
  if (l & 128) { const k = l & 127; l = 0; for (let j = 0; j < k; j++) l = l * 256 + b[hs + j]; hs += k; }
  return { tag, start: i, hs, end: hs + l };
}
function kids(b, el) { const out = []; let i = el.hs; while (i < el.end) { const k = rd(b, i); out.push(k); i = k.end; } return out; }
// Lit un bloc PEM. Tolérant aux collages imparfaits dans Cloudflare : \n littéraux, guillemets,
// espaces, ligne BEGIN ou END manquante, ou base64 seul sans en-tête.
function pem(text, label) {
  const t = String(text || '').replace(/\\n/g, '\n').replace(/\r/g, '');
  const dec = b => { try { const d = Uint8Array.from(atob(b.replace(/[^A-Za-z0-9+/=]/g, '')), c => c.charCodeAt(0)); return d.length > 64 && d[0] === 0x30 ? d : null; } catch (e) { return null; } };
  const m = t.match(new RegExp('-----BEGIN ' + label + '-----([\\s\\S]+?)(-----END ' + label + '-----|$)'));
  if (m) return dec(m[1]);
  if (/-----BEGIN /.test(t)) return null; // un autre type de bloc (par ex. une clé à la place du certificat)
  return dec(t.replace(/-----END [A-Z ]+-----[\s\S]*$/, ''));
}
// Cherche le certificat et la clé dans les deux secrets (au cas où ils auraient été inversés ou collés ensemble)
const isCert = d => { try { const k = kids(d, rd(d, 0)); return k.length === 3 && d[k[0].start] === 0x30; } catch (e) { return false; } };
const pemAny = (env, label) => [env.APPLE_PASS_CERT, env.APPLE_PASS_KEY].map(v => pem(v, label)).find(d => d && isCert(d)) || null;

// Certificat intermédiaire Apple WWDR G4 (public, valable jusqu'au 10/12/2030)
// Source : https://www.apple.com/certificateauthority/AppleWWDRCAG4.cer — SHA-256 EA:47:57:88:55:38:DD:8C:B5:9F:F4:55:6F:67:60:87:D8:3C:85:E7:09:02:C1:22:E4:2C:08:08:B5:BC:E1:4C
const WWDR_G4 = `-----BEGIN CERTIFICATE-----
MIIEVTCCAz2gAwIBAgIUE9x3lVJx5T3GMujM/+Uh88zFztIwDQYJKoZIhvcNAQEL
BQAwYjELMAkGA1UEBhMCVVMxEzARBgNVBAoTCkFwcGxlIEluYy4xJjAkBgNVBAsT
HUFwcGxlIENlcnRpZmljYXRpb24gQXV0aG9yaXR5MRYwFAYDVQQDEw1BcHBsZSBS
b290IENBMB4XDTIwMTIxNjE5MzYwNFoXDTMwMTIxMDAwMDAwMFowdTFEMEIGA1UE
Aww7QXBwbGUgV29ybGR3aWRlIERldmVsb3BlciBSZWxhdGlvbnMgQ2VydGlmaWNh
dGlvbiBBdXRob3JpdHkxCzAJBgNVBAsMAkc0MRMwEQYDVQQKDApBcHBsZSBJbmMu
MQswCQYDVQQGEwJVUzCCASIwDQYJKoZIhvcNAQEBBQADggEPADCCAQoCggEBANAf
eKp6JzKwRl/nF3bYoJ0OKY6tPTKlxGs3yeRBkWq3eXFdDDQEYHX3rkOPR8SGHgjo
v9Y5Ui8eZ/xx8YJtPH4GUnadLLzVQ+mxtLxAOnhRXVGhJeG+bJGdayFZGEHVD41t
QSo5SiHgkJ9OE0/QjJoyuNdqkh4laqQyziIZhQVg3AJK8lrrd3kCfcCXVGySjnYB
5kaP5eYq+6KwrRitbTOFOCOL6oqW7Z+uZk+jDEAnbZXQYojZQykn/e2kv1MukBVl
PNkuYmQzHWxq3Y4hqqRfFcYw7V/mjDaSlLfcOQIA+2SM1AyB8j/VNJeHdSbCb64D
YyEMe9QbsWLFApy9/a8CAwEAAaOB7zCB7DASBgNVHRMBAf8ECDAGAQH/AgEAMB8G
A1UdIwQYMBaAFCvQaUeUdgn+9GuNLkCm90dNfwheMEQGCCsGAQUFBwEBBDgwNjA0
BggrBgEFBQcwAYYoaHR0cDovL29jc3AuYXBwbGUuY29tL29jc3AwMy1hcHBsZXJv
b3RjYTAuBgNVHR8EJzAlMCOgIaAfhh1odHRwOi8vY3JsLmFwcGxlLmNvbS9yb290
LmNybDAdBgNVHQ4EFgQUW9n6HeeaGgujmXYiUIY+kchbd6gwDgYDVR0PAQH/BAQD
AgEGMBAGCiqGSIb3Y2QGAgEEAgUAMA0GCSqGSIb3DQEBCwUAA4IBAQA/Vj2e5bbD
eeZFIGi9v3OLLBKeAuOugCKMBB7DUshwgKj7zqew1UJEggOCTwb8O0kU+9h0UoWv
p50h5wESA5/NQFjQAde/MoMrU1goPO6cn1R2PWQnxn6NHThNLa6B5rmluJyJlPef
x4elUWY0GzlxOSTjh2fvpbFoe4zuPfeutnvi0v/fYcZqdUmVIkSoBPyUuAsuORFJ
EtHlgepZAE9bPFo22noicwkJac3AfOriJP6YRLj477JxPxpd1F1+M02cHSS+APCQ
A1iZQT0xWmJArzmoUUOSqwSonMJNsUvSq3xKX+udO7xPiEAGE/+QF4oIRynoYpgp
pU8RBWk6z/Kf
-----END CERTIFICATE-----`;

// Clé privée RSA : PKCS#8 tel quel, PKCS#1 (« RSA PRIVATE KEY ») enveloppé en PKCS#8
export async function importRsaKey(text, hash, alt) {
  const find = l => pem(text, l) || (alt ? pem(alt, l) : null);
  let der = /BEGIN (RSA )?PRIVATE KEY/.test(String(text) + String(alt || '')) ? find('PRIVATE KEY') : pem(text, 'PRIVATE KEY');
  if (!der) { const p1 = find('RSA PRIVATE KEY'); if (p1) der = seq(int(0), seq(oid('1.2.840.113549.1.1.1'), nul()), oct(p1)); }
  if (!der) throw new Error('clé privée illisible (format PEM attendu, sans mot de passe)');
  return crypto.subtle.importKey('pkcs8', der, { name: 'RSASSA-PKCS1-v1_5', hash }, false, ['sign']);
}

// Signature PKCS#7 détachée (SignedData) du manifeste, comme l'exige Apple Wallet
export async function pkcs7Sign(env, content, now = new Date()) {
  const cert = pemAny(env, 'CERTIFICATE');
  if (!cert) throw new Error('certificat Apple illisible (format PEM attendu)');
  const wwdr = pem(env.APPLE_WWDR_PEM || WWDR_G4, 'CERTIFICATE');
  const key = await importRsaKey(env.APPLE_PASS_KEY, 'SHA-256', env.APPLE_PASS_CERT);
  // émetteur + numéro de série du certificat (tbsCertificate)
  const tbs = kids(cert, rd(cert, 0))[0];
  let f = kids(cert, tbs); if (f[0].tag === 0xa0) f = f.slice(1);
  const serial = cert.slice(f[0].start, f[0].end), issuer = cert.slice(f[2].start, f[2].end);
  const digest = new Uint8Array(await crypto.subtle.digest('SHA-256', content));
  const attrs = [
    seq(oid('1.2.840.113549.1.9.3'), set(oid('1.2.840.113549.1.7.1'))),
    seq(oid('1.2.840.113549.1.9.5'), set(utc(now))),
    seq(oid('1.2.840.113549.1.9.4'), set(oct(digest))),
  ];
  const signed = new Uint8Array(await crypto.subtle.sign('RSASSA-PKCS1-v1_5', key, set(...attrs)));
  const sha256 = seq(oid('2.16.840.1.101.3.4.2.1'), nul());
  const signerInfo = seq(int(1), seq(issuer, serial), sha256, ctx(0, ...attrs), seq(oid('1.2.840.113549.1.1.1'), nul()), oct(signed));
  const sd = seq(int(1), set(sha256), seq(oid('1.2.840.113549.1.7.1')), ctx(0, cert, wwdr), set(signerInfo));
  return seq(oid('1.2.840.113549.1.7.2'), ctx(0, sd));
}

// --- zip sans compression ---
const CRC = (() => { const t = new Uint32Array(256); for (let n = 0; n < 256; n++) { let c = n; for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1; t[n] = c >>> 0; } return t; })();
const crc32 = b => { let c = 0xffffffff; for (let i = 0; i < b.length; i++) c = CRC[(c ^ b[i]) & 255] ^ (c >>> 8); return (c ^ 0xffffffff) >>> 0; };
export function zip(files) {
  const loc = [], cen = []; let off = 0;
  const u16 = n => Uint8Array.of(n & 255, (n >> 8) & 255), u32 = n => Uint8Array.of(n & 255, (n >> 8) & 255, (n >> 16) & 255, (n >>> 24) & 255);
  for (const [name, data] of Object.entries(files)) {
    const nm = enc.encode(name), c = crc32(data);
    const common = cat(u16(20), u16(0), u16(0), u16(0), u16(0x21), u32(c), u32(data.length), u32(data.length), u16(nm.length), u16(0));
    const lh = cat(u32(0x04034b50), common, nm, data);
    cen.push(cat(u32(0x02014b50), u16(20), common, u16(0), u16(0), u16(0), u32(0), u32(off), nm));
    loc.push(lh); off += lh.length;
  }
  const cd = cat(...cen);
  return cat(...loc, cd, u32(0x06054b50), u16(0), u16(0), u16(cen.length), u16(cen.length), u32(cd.length), u32(off), u16(0));
}

// ---------- Google Wallet : lien « Ajouter à Google Wallet » ----------
export async function googleSaveUrl(env, c, t) {
  const sa = JSON.parse(env.GOOGLE_WALLET_SA);
  const iss = String(env.GOOGLE_WALLET_ISSUER_ID).trim();
  const classId = iss + '.alr_adherent_' + c.s;
  const objectId = iss + '.alr_' + c.s + '_' + numero(c);
  const txt = (_, value) => ({ defaultValue: { language: 'fr-FR', value } });
  const genericClass = { id: classId };
  const genericObject = {
    id: objectId,
    classId,
    state: 'ACTIVE',
    cardTitle: txt('fr', 'Alpine Lake Riders'),
    subheader: txt('fr', 'Membre de l\'association · ' + c.s),
    header: txt('fr', nomComplet(c)),
    hexBackgroundColor: theme(env).bg.toLowerCase(),
    logo: { sourceUri: { uri: SITE + '/media/wallet/google-logo.png' }, contentDescription: txt('fr', 'Logo Alpine Lake Riders') },
    heroImage: { sourceUri: { uri: SITE + '/media/wallet/google-hero.jpg' }, contentDescription: txt('fr', 'Ponton du lac de la Terrasse') },
    textModulesData: [
      { id: 'numero', header: 'N°', body: numero(c) },
      { id: 'validite', header: 'Valable jusqu\'au', body: '31/12/' + c.s },
      { id: 'acces', header: 'Autorisé', body: 'Pumpfoil · Lac de la Terrasse' },
      { id: 'controle', header: 'Pour le personnel du site', body: 'Membre de l\'association Alpine Lake Riders, à jour de sa cotisation ' + c.s + '. Les membres sont autorisés à pratiquer le pumpfoil au lac de la Terrasse. Scannez le QR code pour vérifier.' },
      { id: 'formule', header: 'Formule', body: c.f },
    ],
    barcode: { type: 'QR_CODE', value: verifUrl(t), alternateText: 'N° ' + numero(c) },
    validTimeInterval: { end: { date: finSaison(c) } },
    linksModuleData: { uris: [
      { uri: SITE, description: 'Site et agenda des sorties', id: 'site' },
      { uri: 'https://chat.whatsapp.com/D0wUPuh0QP87qtSMwNR3xT', description: 'Groupe WhatsApp', id: 'whatsapp' },
    ] },
  };
  const claims = { iss: sa.client_email, aud: 'google', typ: 'savetowallet', iat: Math.floor(Date.now() / 1000), origins: [SITE], payload: { genericClasses: [genericClass], genericObjects: [genericObject] } };
  const head = b64uText(JSON.stringify({ alg: 'RS256', typ: 'JWT' }));
  const body = b64uText(JSON.stringify(claims));
  const key = await importRsaKey(sa.private_key, 'SHA-256');
  const sig = await crypto.subtle.sign('RSASSA-PKCS1-v1_5', key, enc.encode(head + '.' + body));
  return 'https://pay.google.com/gp/v/save/' + head + '.' + body + '.' + b64u(sig);
}

// Vérifie que la requête vient d'un administrateur connecté (même contrôle que les fonctions Instagram)
export { admin } from './ig.js';
