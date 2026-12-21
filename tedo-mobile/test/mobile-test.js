// Test du script téléphone sur la copie de démonstration du site TEDO, en émulation mobile.
// Lancer : node test/mobile-test.js   (utilise Playwright et le serveur de démo de tedo-assistant)
const path = require('path');
const fs = require('fs');
const os = require('os');
const A = path.join(__dirname, '..', '..', 'tedo-assistant');
process.env.TEDO_DATA_DIR = fs.mkdtempSync(path.join(os.tmpdir(), 'tedo-mobile-'));
process.env.NO_OPEN = '1';
process.env.PORT = '3811';
const { chromium, webkit, devices } = require(path.join(A, 'node_modules', 'playwright'));
const { server, mock } = require(path.join(A, 'server.js'));
const SCRIPT = fs.readFileSync(path.join(__dirname, '..', 'tedo-assistant.user.js'), 'utf8');
const BASE = 'http://127.0.0.1:3811';
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
let failed = 0;
const expect = (c, m) => { if (c) console.log('  OK  ' + m); else { failed++; console.error('  ÉCHEC  ' + m); } };

const person = { firstName: 'Amira', lastName: 'Ben Salah', email: 'amira@example.com', gender: 'F', phone: '22 123 456', birthDate: '1999-04-12', birthPlace: 'Sfax', city: 'Tunis', country: 'Tunisie', birthCountry: 'Tunisie' };
const PDF = Buffer.from('%PDF-1.4\n%demo\n');

async function scenario(name, { browserType = chromium, device, cfg, loggedIn, mode, avail, freeAfterMs, expectSubmit, pageClosedMs }) {
  console.log(`\n=== ${name} ===`);
  const browser = await browserType.launch();
  const ctx = await browser.newContext({ ...devices[device] });
  await ctx.addInitScript(SCRIPT);
  const page = await ctx.newPage();
  const logs = [];
  page.on('console', (m) => { if (m.text().startsWith('[Assistant TEDO]')) { logs.push(m.text()); console.log('   ' + m.text()); } });
  page.on('pageerror', (e) => { logs.push('ERREUR ' + e.message); console.log('   ERREUR PAGE ' + e.message); });
  mock.openAt = Infinity; mock.avail = avail || {}; mock.pageClosed = !!pageClosedMs;
  await page.goto(BASE + '/mock/');
  if (loggedIn) await page.evaluate(() => localStorage.setItem('demoLogged', '1'));
  await page.waitForFunction(() => window.__tedoAssistantApi);
  await page.evaluate(async ([c, pdf]) => {
    await window.__tedoAssistantApi.save(c);
    await window.__tedoAssistantApi.storeFile('identity', 'passeport.pdf', 'application/pdf', new Uint8Array(pdf));
    await window.__tedoAssistantApi.storeFile('releve', 'releve.pdf', 'application/pdf', new Uint8Array(pdf));
  }, [cfg, [...PDF]]);
  // l'utilisatrice ouvre le panneau et démarre (vrais appuis tactiles)
  await page.tap('#ta-fab');
  expect(await page.isVisible('#ta-panel'), 'panneau de réglages ouvert au toucher');
  let t0;
  if (mode === 'watch') {
    await page.tap('#ta-watch');
    await page.tap('#ta-close');
    await sleep(1500);
    expect(/registration/.test(page.url()) === false, 'rien d’ouvert tant que les inscriptions sont fermées');
    mock.openAt = Date.now() + 1000; t0 = mock.openAt;
    if (freeAfterMs) setTimeout(() => { mock.avail = {}; }, freeAfterMs);
    if (pageClosedMs) setTimeout(() => { mock.pageClosed = false; }, pageClosedMs);
  } else {
    mock.openAt = Date.now(); t0 = Date.now();
    await page.tap('#ta-now');
  }
  // si une session est « complète », vérifier qu'on n'ouvre pas le formulaire
  if (avail && freeAfterMs) {
    await sleep(Math.max(0, freeAfterMs - 1500));
    expect(!/registration/.test(page.url()), 'niveau complet : formulaire NON ouvert, surveillance continue');
  }
  let codeTyped = false;
  const deadline = Date.now() + 60000;
  let state = null;
  while (Date.now() < deadline) {
    const url = page.url();
    if (/\/payment/.test(url)) { state = 'payment'; break; }
    const r = await page.evaluate(() => ({ alarm: document.querySelector('#ta-alarm.show #ta-alarm-t')?.textContent || '', code: window.__demoCode, otp: !!document.querySelector('input[autocomplete="one-time-code"]') })).catch(() => ({}));
    if (r.otp && r.code && !codeTyped) {
      await sleep(1500); // temps humain
      await page.tap('#ta-alarm-ok').catch(() => {});
      await page.fill('input[autocomplete="one-time-code"]', r.code);
      await page.tap('[data-testid="otp-submit"]');
      codeTyped = true; console.log('   (utilisatrice) code tapé');
    }
    if (/Tout est rempli/.test(r.alarm || '')) { state = 'recap'; break; }
    await sleep(100);
  }
  const secs = (Date.now() - t0) / 1000 - (codeTyped ? 2 : 0) - (freeAfterMs ? freeAfterMs / 1000 : 0) - (pageClosedMs ? pageClosedMs / 1000 : 0);
  await sleep(400);
  const S = await page.evaluate(() => window.__state).catch(() => null);
  const submitted = await page.evaluate(() => !!window.__submittedFinal).catch(() => false);
  await page.screenshot({ path: path.join(__dirname, `capture-${name[0]}.png`) });
  await browser.close();
  return { state, S, submitted, secs, logs };
}

(async () => {
  await new Promise((r) => (server.listening ? r() : server.once('listening', r)));
  const base = { level: 'B2', examType: 'FULL', person, document: { type: 'passport', passportNumber: 'Z1234567', passportExpiry: '2031-05-01' } };

  const a = await scenario('A : Android, connectée, surveillance, B2 complet', { device: 'Pixel 7', mode: 'watch', loggedIn: true, cfg: { ...base, autoAcceptTerms: true, autoSubmit: false } });
  expect(a.state === 'recap', 'alarme « Tout est rempli »');
  const s = a.S || {};
  expect(s.level === 'B2' && s.type === 'FULL', 'B2 + examen complet');
  expect(s.gender === 'F' && s.phoneNumber === '+21622123456' && s.birthDate === '1999-04-12', 'genre, téléphone +216, date de naissance');
  expect(s.city === 'Tunis' && s.country === 'Tunisie' && s.placeOfBirth === 'Sfax' && s.birthCountry === 'Tunisie', 'ville, pays (liste), lieu et pays de naissance');
  expect(s.documentType === 'PASSPORT' && s.passportNumber === 'Z1234567' && s.passportExpDate === '2031-05-01' && s.document === 'passeport.pdf', 'passeport + fichier téléversé depuis le téléphone');
  expect(s.acceptConditions && s.acceptConditions3, '4 cases cochées');
  expect(!a.submitted, 'bouton final NON cliqué (option désactivée)');
  expect(a.secs < 10, `de l’ouverture au formulaire rempli : ${a.secs.toFixed(1)} s`);

  const b = await scenario('B : iPhone (écran iPhone), clic final automatique', { device: 'iPhone 14', mode: 'watch', loggedIn: true, cfg: { ...base, autoAcceptTerms: true, autoSubmit: true } });
  expect(b.state === 'payment' && b.submitted, 'bouton « Payer … et m’inscrire » cliqué, page de paiement atteinte');
  expect(b.secs < 12, `de l’ouverture à la page de paiement : ${b.secs.toFixed(1)} s`);

  const c = await scenario('C : Android, non connectée (code e-mail), oral seul, « Remplir maintenant »', { device: 'Pixel 7', mode: 'now', loggedIn: false, cfg: { ...base, level: 'B1', examType: 'ORAL', previousExam: { date: '2026-05-05', number: 'TN-1' }, autoAcceptTerms: false } });
  expect(c.state === 'recap', 'alarme « Tout est rempli »');
  const u = c.S || {};
  expect(u.verified && u.email === person.email, 'e-mail vérifié après le code tapé');
  expect(u.type === 'ORAL' && u.previousExamId === 'TN-1' && u.slip === 'releve.pdf', 'oral seul + examen précédent + relevé');
  expect(!u.acceptConditions && !c.submitted, 'cases et bouton final laissés à elle');

  const d = await scenario('D : Android, B2 complet puis place libérée', { device: 'Pixel 7', mode: 'watch', loggedIn: true, avail: { b2FullAvailable: false }, freeAfterMs: 6000, cfg: { ...base, autoAcceptTerms: true } });
  expect(d.state === 'recap' && (d.S || {}).passportNumber === 'Z1234567', 'place libérée : formulaire rempli aussitôt');
  expect(d.logs.some((l) => /plus de place/.test(l)), 'message « plus de place, je continue »');

  const e = await scenario('E : Android, « Inscriptions fermées » puis place libérée', { device: 'Pixel 7', mode: 'watch', loggedIn: true, pageClosedMs: 7000, cfg: { ...base, autoAcceptTerms: true } });
  expect(e.logs.some((l) => /Inscriptions fermées.*reprends la surveillance/.test(l)), 'page « Inscriptions fermées » : surveillance reprise automatiquement');
  expect(e.state === 'recap' && (e.S || {}).passportNumber === 'Z1234567', 'place libérée : formulaire rempli ensuite');

  for (const r of [a, b, c, d, e]) expect(!r.logs.some((l) => /^ERREUR/.test(l)), 'aucune erreur JavaScript');
  server.close();
  console.log(failed ? `\n${failed} ÉCHEC(S)` : '\nTOUS LES TESTS PASSENT');
  process.exit(failed ? 1 : 0);
})().catch((e) => { console.error(e); process.exit(1); });
