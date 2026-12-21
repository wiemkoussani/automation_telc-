// Test de bout en bout sur la copie fidèle du site (mock/), construite d'après le code réel de tedo.app.
process.env.NO_OPEN = '1';
process.env.PORT = process.env.PORT || '3799';
const fs = require('fs');
const os = require('os');
const path = require('path');
const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'tedo-test-'));
process.env.TEDO_DATA_DIR = tmp;
const { server, mock, PORT } = require('../server');
const { TedoBot, normalizePhone } = require('../src/bot');

// Faux serveur ntfy : capture les notifications téléphone.
const pushes = [];
const ntfySrv = require('http').createServer((req, res) => {
  let b = ''; req.on('data', (c) => (b += c)); req.on('end', () => { try { pushes.push({ auth: req.headers.authorization, ...JSON.parse(b) }); } catch {} res.end('{}'); });
}).listen(0, '127.0.0.1', () => { process.env.NTFY_SERVER = `http://127.0.0.1:${ntfySrv.address().port}`; });
process.env.NTFY_TOPIC = 'test-topic';
process.env.NTFY_TOKEN = 'tk_test';
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const pdf = path.join(tmp, 'passeport.pdf');
fs.writeFileSync(pdf, '%PDF-1.4\n% test\n');
let failed = 0;
const expect = (c, m) => { if (c) console.log('  ✅ ' + m); else { failed++; console.error('  ❌ ' + m); } };

const person = { firstName: 'Amira', lastName: 'Ben Salah', email: 'amira@example.com', gender: 'F', phone: '22 123 456', birthDate: '1999-04-12', birthPlace: 'Sfax', city: 'Tunis', country: 'Tunisie', birthCountry: 'Tunisie' };

let fBot = null;
async function scenario(name, cfg, { mode, openInMs, loggedIn, manualClick, onBot }) {
  console.log(`\n=== ${name} ===`);
  mock.openAt = Date.now() + openInMs;
  const profileDir = path.join(tmp, 'profile-' + Math.random().toString(36).slice(2));
  const bot = new TedoBot(cfg, { siteBase: `http://127.0.0.1:${PORT}/mock/`, apiBase: `http://127.0.0.1:${PORT}/mock-api`, profileDir, headless: true, docPath: () => pdf });
  const alarms = [];
  bot.on('log', (e) => console.log(`  [${e.level}] ${e.msg}`));
  bot.on('alarm', (a) => alarms.push(a.message));
  if (loggedIn) bot.on('state', () => {});
  if (onBot) onBot(bot);
  const run = bot.run(mode);
  while (!bot.page) await sleep(50);
  if (loggedIn) { await sleep(300); await bot.page.evaluate(() => localStorage.setItem('demoLogged', '1')); await bot.page.reload(); }
  if (manualClick) {
    // l'utilisatrice voit la session et clique elle-même (le robot ne surveille pas)
    await bot.page.goto(`http://127.0.0.1:${PORT}/mock/`);
    await bot.page.getByText('Choisir cette session').click();
  }
  const t0 = Date.now();
  let typed = false, openedAt = null;
  while (bot.state !== 'recap' && bot.state !== 'done') {
    if (Date.now() - t0 > 60000) throw new Error('délai dépassé, état = ' + bot.state);
    if (bot.state === 'error') throw new Error('robot en erreur');
    if (!openedAt && bot.page && /registration/.test(bot.page.url())) openedAt = Date.now();
    if (!typed && bot.state === 'code') {
      const code = await bot.page.evaluate(() => window.__demoCode).catch(() => null);
      if (code) {
        await sleep(1500); // temps "humain" pour lire l'e-mail
        await bot.page.locator('input[autocomplete="one-time-code"]').fill(code);
        await bot.page.locator('[data-testid="otp-submit"]').click();
        typed = Date.now();
        console.log('  (utilisatrice) code tapé : ' + code);
      }
    }
    await sleep(100);
  }
  const doneAt = Date.now();
  const st = await bot.page.evaluate(() => window.__state);
  await sleep(300);
  const finalClicked = await bot.page.evaluate(() => !!window.__submittedFinal).catch(() => false);
  const finalUrl = bot.page.url(); const finalState = bot.state;
  const detectDelay = openedAt ? (openedAt - mock.openAt) / 1000 : null;
  await bot.close(); await run;
  return { st, finalClicked, finalUrl, finalState, alarms, detectDelay, botSeconds: (doneAt - (openedAt || t0) - (typed ? 1500 + 700 : 0)) / 1000 };
}

(async () => {
  await new Promise((r) => (server.listening ? r() : server.once('listening', r)));
  expect(normalizePhone('22 123 456') === '+21622123456' && normalizePhone('0021622123456') === '+21622123456' && normalizePhone('+33 6 12 34 56 78') === '+33612345678', 'normalisation du téléphone');

  // A : pas connectée → étape e-mail + code ; surveillance via l'API ; passeport ; complet
  const a = await scenario('A : non connectée, B2 complet, passeport, surveillance auto', {
    level: 'B2', examType: 'FULL', intervalSec: 3, person, autoAcceptTerms: false,
    document: { type: 'passport', passportNumber: 'Z1234567', passportExpiry: '2031-05-01' }, gmail: {},
  }, { mode: 'watch', openInMs: 4000 });
  const s = a.st;
  expect(s.level === 'B2' && s.type === 'FULL', 'niveau B2 + complet (pré-sélectionnés par le lien)');
  expect(s.verified && s.firstName === 'Amira' && s.lastName === 'Ben Salah' && s.email === person.email, 'e-mail vérifié, nom correct');
  expect(s.gender === 'F' && s.phoneNumber === '+21622123456' && s.birthDate === '1999-04-12', 'genre, téléphone (+216), date de naissance');
  expect(s.city === 'Tunis' && s.country === 'Tunisie' && s.placeOfBirth === 'Sfax' && s.birthCountry === 'Tunisie', 'ville, pays (liste), lieu, pays de naissance');
  expect(s.documentType === 'PASSPORT' && s.passportNumber === 'Z1234567' && s.passportExpDate === '2031-05-01' && s.document === 'passeport.pdf', 'passeport + fichier téléversé');
  expect(!s.acceptConditions, 'cases NON cochées (option désactivée)');
  expect(!a.finalClicked, 'bouton « Payer … et m’inscrire » NON cliqué');
  expect(a.detectDelay !== null && a.detectDelay <= 4, `détection de l’ouverture en ${a.detectDelay?.toFixed(1)} s (≤ 4 s)`);
  expect(a.botSeconds < 12, `temps du robot (hors code) : ${a.botSeconds.toFixed(1)} s`);

  // B : connectée → pas de code ; oral seul ; acte de naissance ; cases cochées auto ; « Remplir maintenant »
  const b = await scenario('B : connectée, B1 oral seul, acte de naissance, « Remplir maintenant »', {
    level: 'B1', examType: 'ORAL', intervalSec: 5, person: { ...person, gender: 'M', birthCountry: 'Algérie' }, autoAcceptTerms: true,
    previousExam: { date: '2026-05-05', number: 'TN-00001' },
    document: { type: 'birth', birthCertIssueDate: '2026-11-02' }, gmail: {},
  }, { mode: 'now', openInMs: 0, loggedIn: true });
  const t = b.st;
  expect(t.level === 'B1' && t.type === 'ORAL' && t.previousExamDate === '2026-05-05' && t.previousExamId === 'TN-00001' && t.slip === 'passeport.pdf', 'oral seul + examen précédent + relevé');
  expect(!t.otpSent && t.firstName === 'Amira', 'aucun code demandé (connectée), nom rempli à l’étape infos');
  expect(t.gender === 'M' && t.birthCountry === 'Algérie', 'genre M. + pays de naissance différent');
  expect(t.documentType === 'BIRTHCERT' && t.birthCertIssueDate === '2026-11-02' && t.document === 'passeport.pdf', 'acte de naissance + date + fichier');
  expect(t.acceptConditions && t.acceptConditions1 && t.acceptConditions2 && t.acceptConditions3, '4 cases cochées (option activée)');
  expect(!b.finalClicked, 'bouton final NON cliqué');
  expect(b.botSeconds < 10, `formulaire complet en ${b.botSeconds.toFixed(1)} s, sans intervention`);

  // C : elle clique elle-même sur la session → le robot prend le relais
  const c = await scenario('C : clic manuel sur la session', {
    level: 'B1', examType: 'FULL', intervalSec: 5, person, autoAcceptTerms: true,
    document: { type: 'passport', passportNumber: 'X999', passportExpiry: '2030-01-01' }, gmail: {},
  }, { mode: 'login', openInMs: 0, loggedIn: true, manualClick: true });
  expect(c.st.type === 'FULL' && c.st.passportNumber === 'X999' && c.st.acceptConditions3, 'formulaire rempli après clic manuel');
  expect(!c.finalClicked, 'bouton final NON cliqué');

  // D : option « cliquer aussi le bouton final » activée
  const d = await scenario('D : connectée, clic final automatique activé', {
    level: 'B2', examType: 'FULL', intervalSec: 3, person, autoAcceptTerms: true, autoSubmit: true,
    document: { type: 'passport', passportNumber: 'P777', passportExpiry: '2031-01-01' }, gmail: {},
  }, { mode: 'watch', openInMs: 3000, loggedIn: true });
  expect(d.finalClicked, 'bouton « Payer … et m’inscrire » cliqué par l’assistant (option activée)');
  expect(/\/payment/.test(d.finalUrl) && d.finalState === 'done', 'page de paiement atteinte, état « envoyée »');
  expect(d.alarms.some((m) => /PAYEZ MAINTENANT/.test(m)), 'alarme « payez maintenant »');
  await sleep(500);
  const pu = pushes.find((x) => x.title === 'INSCRIPTION FAITE');
  expect(pu && pu.topic === 'test-topic' && pu.auth === 'Bearer tk_test', 'notification iPhone « INSCRIPTION FAITE » envoyée (sujet + jeton)');
  expect(pu && /\/payment/.test(pu.click || ''), `la notification contient le lien de paiement (${pu && pu.click})`);
  expect(d.botSeconds < 10, `de l’ouverture à la page de paiement : ${d.botSeconds.toFixed(1)} s`);

  // E : option clic final cochée MAIS cases d’acceptation non autorisées → pas de clic
  const e = await scenario('E : clic final demandé sans accord des conditions', {
    level: 'B1', examType: 'FULL', intervalSec: 3, person, autoAcceptTerms: false, autoSubmit: true,
    document: { type: 'passport', passportNumber: 'P888', passportExpiry: '2031-01-01' }, gmail: {},
  }, { mode: 'now', openInMs: 0, loggedIn: true });
  expect(!e.finalClicked, 'sans accord des conditions : bouton final NON cliqué');
  expect(pushes.filter((x) => x.title === 'INSCRIPTION FAITE').length === 1, 'aucune notification « INSCRIPTION FAITE » sans clic final');

  // F : B2 complet au début, une place se libère ensuite → ne pas ouvrir tant que c’est complet, puis foncer
  mock.avail = { b2FullAvailable: false };
  let wrongOpen = false;
  setTimeout(() => { mock.avail = {}; }, 9000); // la place se libère 9 s plus tard
  const fTimer = setInterval(() => { if (mock.avail.b2FullAvailable === false && fBot?.page && /registration/.test(fBot.page.url())) wrongOpen = true; }, 200);
  const f = await scenario('F : B2 complet puis place libérée', {
    level: 'B2', examType: 'FULL', intervalSec: 3, person, autoAcceptTerms: true,
    document: { type: 'passport', passportNumber: 'B2B2', passportExpiry: '2031-01-01' }, gmail: {},
  }, { mode: 'watch', openInMs: 0, loggedIn: true, onBot: (b) => { fBot = b; } });
  clearInterval(fTimer);
  expect(!wrongOpen, 'session ouverte mais B2 complet : formulaire NON ouvert');
  expect(f.st.level === 'B2' && f.st.passportNumber === 'B2B2', 'place B2 libérée : formulaire rempli aussitôt');
  expect(!f.finalClicked, 'bouton final NON cliqué');

  // G : la session est annoncée ouverte, mais TEDO affiche « Inscriptions fermées » (places parties entre-temps)
  mock.avail = {}; mock.pageClosed = true;
  setTimeout(() => { mock.pageClosed = false; }, 7000); // une place se libère 7 s plus tard
  const gLogs = [];
  const g = await scenario('G : « Inscriptions fermées » puis place libérée', {
    level: 'B2', examType: 'FULL', intervalSec: 3, person, autoAcceptTerms: true,
    document: { type: 'passport', passportNumber: 'G777', passportExpiry: '2031-01-01' }, gmail: {},
  }, { mode: 'watch', openInMs: 0, loggedIn: true, onBot: (bt) => bt.on('log', (e) => gLogs.push(e.msg)) });
  mock.pageClosed = false;
  expect(gLogs.some((m) => /Inscriptions fermées.*reprends la surveillance/.test(m)), 'page « Inscriptions fermées » : surveillance reprise automatiquement');
  expect(g.st.passportNumber === 'G777', 'place libérée : formulaire rempli ensuite');

  server.close();
  fs.rmSync(tmp, { recursive: true, force: true });
  console.log(failed ? `\n❌ ${failed} ÉCHEC(S)` : '\n✅ TOUS LES TESTS PASSENT');
  ntfySrv.close();
  process.exit(failed ? 1 : 0);
})().catch((e) => { console.error(e); process.exit(1); });
