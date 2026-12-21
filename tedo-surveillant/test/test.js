// Test local du surveillant : simule l'API TEDO, le stockage KV et ntfy/Telegram.
import worker, { check } from '../worker.js';

let failed = 0;
const expect = (c, m) => { if (c) console.log('  OK  ' + m); else { failed++; console.error('  ÉCHEC  ' + m); } };

const kv = new Map();
const STATE = {
  async get(k) { const v = kv.get(k); return v && v.exp > clock ? v.val : null; },
  async put(k, val, { expirationTtl } = {}) { kv.set(k, { val, exp: clock + (expirationTtl || 1e9) * 1000 }); },
};
let clock = Date.parse('2027-01-04T08:00:00Z'); // un lundi
let api = { open: [], upcoming: [] };
let apiDown = false;
let pushDown = false;
const sent = [];
globalThis.fetch = async (url, opts = {}) => {
  url = String(url);
  if (url.startsWith('https://api.tedo.app/web-api/')) {
    if (apiDown) return new Response('down', { status: 503 });
    return Response.json(url.endsWith('/open-sessions') ? api.open : api.upcoming);
  }
  if (url.startsWith('https://ntfy.sh/') || url.includes('api.telegram.org')) {
    if (pushDown) return new Response('rate limited', { status: 429 });
    const b = JSON.parse(opts.body);
    sent.push({ via: url.includes('telegram') ? 'telegram' : 'ntfy', ...b });
    return new Response('{}');
  }
  throw new Error('URL inattendue ' + url);
};
const env = { STATE, NTFY_TOPIC: 'tedo-test-topic', TELEGRAM_TOKEN: 'T', TELEGRAM_CHAT_ID: '42' };
const tick = async (min = 1) => { clock += min * 60000; return check(env, { now: clock }); };
const take = () => sent.splice(0);
const titles = (arr) => arr.filter((s) => s.via === 'ntfy').map((s) => s.title);

const openAt = new Date(clock + 3 * 24 * 3600e3).toISOString(); // annoncée pour dans 3 jours
const session = { id: 53, name: 'Session Février', sessionBeginIn: '2027-02-20', registrationAvailable: false, registrationOpenAt: openAt, b1FullAvailable: true, b2FullAvailable: true, b2OralAvailable: true };

console.log('\n1) Rien d’annoncé : seulement le message hebdomadaire');
let r = await tick();
let n = take();
expect(titles(n).join() === 'Surveillant TEDO : actif', 'signe de vie hebdomadaire envoyé une fois');
await tick(); expect(take().length === 0, 'rien de plus la minute suivante');

console.log('\n2) TEDO annonce une date d’ouverture');
api.upcoming = [session];
await tick(); n = take();
expect(titles(n).length === 1 && /date d’ouverture annoncée/.test(n[0].title), 'notification « date annoncée »');
expect(/ouvrent le/.test(n[0].message) && /heure de Tunis/.test(n[0].message), 'message avec date et heure (Tunis) : ' + n[0].message.slice(0, 110) + '…');
expect(n.some((s) => s.via === 'telegram'), 'envoyée aussi sur Telegram');
await tick(30); expect(take().length === 0, 'pas de doublon dans la demi-heure qui suit');

console.log('\n3) Rappels avant l’ouverture');
clock = Date.parse(openAt) - 24 * 3600e3 - 30e3; await tick(); n = take();
expect(titles(n).length === 1 && /demain/.test(n[0].title), 'rappel la veille : ' + titles(n));
clock = Date.parse(openAt) - 60 * 60e3 - 30e3; await tick(); n = take();
expect(titles(n).length === 1 && /1 heure/.test(n[0].title), 'rappel 1 h avant : ' + titles(n));
clock = Date.parse(openAt) - 15 * 60e3 - 30e3; await tick(); n = take();
expect(titles(n).length === 1 && /15 minutes/.test(n[0].title) && n[0].priority === 5, 'rappel 15 min avant (priorité max) : ' + titles(n));
await tick(); expect(take().length === 0, 'pas de doublon');
clock = Date.parse(openAt) - 5 * 60e3 - 30e3; await tick(); n = take();
expect(titles(n).length === 1 && /5 minutes/.test(n[0].title), 'rappel 5 min avant : ' + titles(n));

console.log('\n4) Les inscriptions ouvrent');
clock = Date.parse(openAt); api.upcoming = []; api.open = [{ ...session, registrationAvailable: true }];
await tick(); n = take();
expect(titles(n).join() === 'TEDO : INSCRIPTIONS OUVERTES' && n[0].priority === 5, 'alerte « INSCRIPTIONS OUVERTES » (priorité max)');
expect(/B1 : complet \| B2 : complet, oral/.test(n[0].message), 'niveaux disponibles indiqués : ' + n[0].message);
await tick(); expect(take().length === 0, 'pas de doublon la minute suivante');
await tick(); n = take(); expect(titles(n).join() === 'TEDO : toujours ouvert', 'second rappel environ 2 min après');
await tick(10); expect(take().length === 0, 'puis plus rien (pas de spam)');

console.log('\n5) Annonce tardive (moins de 15 min avant) : pas de rappels en rafale');
const late = { ...session, id: 54, registrationOpenAt: new Date(clock + 10 * 60e3).toISOString() };
api.open = []; api.upcoming = [late];
await tick(); n = take();
expect(titles(n).length === 1 && /annoncée/.test(n[0].title), 'une seule notification « annoncée »');
await tick(); expect(take().length === 0, 'pas de rappel 15/60 min en double');
clock = Date.parse(late.registrationOpenAt) - 5 * 60e3 + 1000; await tick(0); n = take();
expect(titles(n).length === 1 && /5 minutes/.test(n[0].title), 'mais le rappel 5 min arrive');

console.log('\n6) TEDO injoignable');
apiDown = true;
await tick(); n = take(); expect(titles(n).length === 1 && /injoignable/.test(n[0].title), 'une alerte « site injoignable »');
await tick(60); expect(take().length === 0, 'pas répétée avant 6 h');
apiDown = false;

console.log('\n7) Envoi refusé par ntfy/Telegram : on réessaie la minute suivante');
pushDown = true;
api.upcoming = [{ ...session, id: 77, registrationOpenAt: new Date(clock + 5 * 24 * 3600e3).toISOString() }];
await tick(); expect(take().length === 0, 'premier essai refusé (rien reçu)');
pushDown = false;
await tick(); n = take(); expect(titles(n).length === 1 && /annoncée/.test(n[0].title), 'renvoyée à la minute suivante');
await tick(); expect(take().length === 0, 'puis pas de doublon');
api.upcoming = [];

console.log('\n8) Niveau voulu B2 : session ouverte mais B2 complet, puis place libérée');
const envB2 = { ...env, WANT: 'B2' };
const s99 = { ...session, id: 99, registrationAvailable: true, b1OralAvailable: true, b1FullAvailable: false, b2FullAvailable: false, b2OralAvailable: false };
api.open = [s99]; api.upcoming = [];
await check(envB2, { now: (clock += 60000) }); n = take();
expect(titles(n).join() === 'TEDO : session ouverte, B2 complet' && n[0].priority === 3, 'session ouverte sans B2 : alerte douce « B2 complet »');
clock += 3 * 60000; await check(envB2, { now: clock }); expect(take().length === 0, 'pas de rappel « toujours ouvert » (pas de place B2)');
api.open = [{ ...s99, b2FullAvailable: true }];
await check(envB2, { now: (clock += 60000) }); n = take();
expect(titles(n).join() === 'TEDO : PLACE B2 LIBÉRÉE' && n[0].priority === 5 && /B2 complet/.test(n[0].message), 'place B2 libérée : alerte maximale');
await check(envB2, { now: (clock += 60000) }); expect(take().length === 0, 'pas de doublon');
api.open = [{ ...s99, b2FullAvailable: false }]; await check(envB2, { now: (clock += 60000) }); expect(take().length === 0, 'place reprise : silence');
api.open = [{ ...s99, b2FullAvailable: true }]; await check(envB2, { now: (clock += 60000) }); n = take();
expect(titles(n).join() === 'TEDO : PLACE B2 LIBÉRÉE', 'nouvelle place libérée : nouvelle alerte');
api.open = [];

console.log('\n7) Page /status et /test');
r = await worker.fetch(new Request('https://x.workers.dev/status'), env);
const st = await r.json();
expect(r.status === 200 && Array.isArray(st.upcoming) && take().length === 0, '/status répond sans envoyer de notification');
r = await worker.fetch(new Request('https://x.workers.dev/test?key=mauvaise'), env);
expect(r.status === 403 && take().length === 0, '/test refuse une mauvaise clé');
r = await worker.fetch(new Request('https://x.workers.dev/test?key=tedo-test-topic'), env);
expect(r.status === 200 && titles(take()).join() === 'Surveillant TEDO : test', '/test envoie la notification de test');

r = await worker.fetch(new Request('https://x.workers.dev/tedo-assistant.user.js'), env);
const js = await r.text();
expect(r.status === 200 && /==UserScript==/.test(js) && /@match\s+https:\/\/tedo\.app/.test(js) && /javascript/.test(r.headers.get('content-type')), 'le script téléphone est servi à /tedo-assistant.user.js');

console.log(failed ? `\n${failed} ÉCHEC(S)` : '\nTOUS LES TESTS PASSENT');
process.exit(failed ? 1 : 0);
