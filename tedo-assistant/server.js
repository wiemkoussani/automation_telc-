// Serveur local (uniquement sur cet ordinateur : 127.0.0.1) : sert l'interface,
// pilote le robot, et propose un site de démonstration fidèle au vrai TEDO.
const http = require('http');
const fs = require('fs');
const path = require('path');
const { exec } = require('child_process');
const { TedoBot } = require('./src/bot');
const { testGmail } = require('./src/gmail');

const PORT = Number(process.env.PORT) || 3737;
const ROOT = __dirname;
const DATA = process.env.TEDO_DATA_DIR || path.join(ROOT, 'data');
const DOCS = path.join(DATA, 'docs');
const CONFIG = path.join(DATA, 'config.json');
const REAL_SITE = 'https://tedo.app/';
const REAL_API = 'https://api.tedo.app';
const MAX_FILE = 10 * 1024 * 1024; // limite du site : 10 Mo
const DOC_KEYS = ['identity', 'releve'];
const EXT = ['.pdf', '.jpg', '.png'];

fs.mkdirSync(DOCS, { recursive: true });

const DEFAULT_CONFIG = {
  sessionPreference: '',
  level: 'B1',
  examType: 'FULL', // FULL | ORAL | WRITTEN
  previousExam: { date: '', number: '' },
  person: { firstName: '', lastName: '', email: '', gender: 'F', phone: '', birthDate: '', birthPlace: '', city: '', country: 'Tunisie', birthCountry: 'Tunisie' },
  document: { type: 'passport', passportNumber: '', passportExpiry: '', birthCertIssueDate: '' },
  gmail: { enabled: false, address: '', appPassword: '' },
  autoAcceptTerms: false,
  autoSubmit: false,
  intervalSec: 5,
  testMode: false,
  files: {},
};

function loadConfig() {
  try {
    const c = JSON.parse(fs.readFileSync(CONFIG, 'utf8'));
    const out = { ...DEFAULT_CONFIG, ...c };
    for (const k of ['person', 'document', 'gmail', 'previousExam']) out[k] = { ...DEFAULT_CONFIG[k], ...(c[k] || {}) };
    if (!['FULL', 'ORAL', 'WRITTEN'].includes(out.examType)) out.examType = 'FULL';
    return out;
  } catch {
    return JSON.parse(JSON.stringify(DEFAULT_CONFIG));
  }
}
function saveConfig(c) { fs.writeFileSync(CONFIG, JSON.stringify(c, null, 2)); }
function docPath(key) {
  for (const e of EXT) { const p = path.join(DOCS, key + e); if (fs.existsSync(p)) return p; }
  return null;
}
function sniff(buf) {
  if (buf.subarray(0, 5).toString() === '%PDF-') return '.pdf';
  if (buf[0] === 0xff && buf[1] === 0xd8) return '.jpg';
  if (buf.subarray(0, 8).equals(Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]))) return '.png';
  return null;
}

// ---------- événements vers l'interface ----------
const clients = new Set();
const history = [];
let lastInfo = null;
function broadcast(type, data) {
  const payload = { type, ...data };
  if (type === 'log') { history.push(payload); if (history.length > 400) history.shift(); }
  if (type === 'info') lastInfo = payload;
  const line = `data: ${JSON.stringify(payload)}\n\n`;
  for (const res of clients) res.write(line);
}
function beep() {
  if (process.platform === 'win32') exec('powershell -c "[console]::beep(1200,400);[console]::beep(900,400);[console]::beep(1200,600)"');
  else process.stdout.write('\x07');
}

// ---------- robot ----------
let bot = null;
let botState = { state: 'idle', message: 'Arrêté' };
const mock = { openAt: Infinity };

function startBot(mode) {
  if (bot && !bot.stopRequested) {
    bot.cfg = loadConfig(); // dernières informations enregistrées
    if (mode === 'now') { bot.fillRequested = true; return 'Remplissage demandé.'; }
    if (mode === 'watch') { bot.watching = true; return 'Surveillance démarrée.'; }
    return 'Navigateur déjà ouvert.';
  }
  const cfg = loadConfig();
  const demo = !!cfg.testMode;
  if (demo && mode !== 'login') mock.openAt = Date.now() + (mode === 'watch' ? 15000 : 0);
  const b = new TedoBot(cfg, {
    siteBase: demo ? `http://127.0.0.1:${PORT}/mock/` : REAL_SITE,
    apiBase: demo ? `http://127.0.0.1:${PORT}/mock-api` : REAL_API,
    profileDir: path.join(DATA, demo ? 'browser-profile-demo' : 'browser-profile'),
    headless: process.env.HEADLESS === '1',
    docPath,
  });
  bot = b;
  b.on('log', (e) => { broadcast('log', e); console.log(`[${e.level}] ${e.msg}`); });
  b.on('state', (s) => { botState = s; broadcast('state', s); });
  b.on('alarm', (a) => { broadcast('alarm', a); if (!a.soft) beep(); });
  b.on('info', (i) => broadcast('info', i));
  b.log(demo ? 'MODE DÉMO : site d’entraînement local (pas le vrai TEDO).' : 'Site réel : ' + REAL_SITE);
  b.run(mode).finally(() => { if (bot === b && b.stopRequested) bot = null; });
  return 'Démarré.';
}
async function stopBot() {
  if (bot) { const b = bot; bot = null; await b.close(); }
  botState = { state: 'idle', message: 'Arrêté' };
  broadcast('state', botState);
}

// ---------- HTTP ----------
function send(res, code, body, type = 'application/json; charset=utf-8') {
  res.writeHead(code, { 'Content-Type': type, 'Cache-Control': 'no-store' });
  res.end(typeof body === 'string' || Buffer.isBuffer(body) ? body : JSON.stringify(body));
}
function readBody(req, limit = MAX_FILE + 1024) {
  return new Promise((resolve, reject) => {
    const chunks = []; let size = 0;
    req.on('data', (c) => { size += c.length; if (size > limit) { reject(new Error('Fichier trop gros (max 10 Mo)')); req.destroy(); } else chunks.push(c); });
    req.on('end', () => resolve(Buffer.concat(chunks)));
    req.on('error', reject);
  });
}
function publicConfig(c) {
  const out = JSON.parse(JSON.stringify(c));
  out.gmail.hasAppPassword = !!c.gmail.appPassword;
  out.gmail.appPassword = '';
  return out;
}
function mockSession() {
  return {
    id: '53', name: 'Session Démo', sessionBeginIn: '2027-01-18', registrationAvailable: true, registrationFee: 210,
    paymentRequired: true, onlinePaymentEnabled: true,
    b1FullAvailable: true, b1OralAvailable: true, b1WrittenAvailable: true,
    b2FullAvailable: true, b2OralAvailable: true, b2WrittenAvailable: true,
    ...(mock.avail || {}), // tests : simuler un niveau complet
  };
}

const server = http.createServer(async (req, res) => {
  const url = new URL(req.url, `http://${req.headers.host}`);
  const p = url.pathname;
  try {
    if (req.method !== 'GET') {
      const origin = req.headers.origin;
      if (origin && !/^http:\/\/(127\.0\.0\.1|localhost):\d+$/.test(origin)) return send(res, 403, { error: 'origine refusée' });
    }
    if (p === '/' && req.method === 'GET') return send(res, 200, fs.readFileSync(path.join(ROOT, 'ui', 'index.html')), 'text/html; charset=utf-8');

    if (p === '/api/config' && req.method === 'GET') return send(res, 200, publicConfig(loadConfig()));
    if (p === '/api/config' && req.method === 'POST') {
      const inc = JSON.parse((await readBody(req, 100000)).toString('utf8'));
      const cur = loadConfig();
      const next = { ...cur, ...inc, files: cur.files };
      for (const k of ['person', 'document', 'previousExam']) next[k] = { ...cur[k], ...(inc[k] || {}) };
      next.gmail = { ...cur.gmail, ...(inc.gmail || {}) };
      if (!inc.gmail?.appPassword) next.gmail.appPassword = cur.gmail.appPassword;
      delete next.gmail.hasAppPassword;
      saveConfig(next);
      if (bot) bot.cfg = next;
      return send(res, 200, { ok: true, config: publicConfig(next) });
    }
    if (p === '/api/upload' && req.method === 'POST') {
      const key = url.searchParams.get('key');
      if (!DOC_KEYS.includes(key)) return send(res, 400, { error: 'clé inconnue' });
      const buf = await readBody(req);
      const ext = sniff(buf);
      if (!ext) return send(res, 400, { error: 'Format non accepté : PDF, JPEG ou PNG uniquement.' });
      for (const e of EXT) fs.rmSync(path.join(DOCS, key + e), { force: true });
      fs.writeFileSync(path.join(DOCS, key + ext), buf);
      const cur = loadConfig();
      cur.files[key] = { name: url.searchParams.get('name') || key + ext, size: buf.length };
      saveConfig(cur);
      return send(res, 200, { ok: true, files: cur.files });
    }
    if (p === '/api/test-gmail' && req.method === 'POST') {
      const c = loadConfig();
      if (!c.gmail.appPassword) return send(res, 400, { error: 'Mot de passe d’application manquant' });
      try { await testGmail(c.gmail.address || c.person.email, c.gmail.appPassword); return send(res, 200, { ok: true }); }
      catch (e) { return send(res, 400, { error: 'Connexion Gmail refusée : ' + e.message }); }
    }
    if (p === '/api/login' && req.method === 'POST') return send(res, 200, { ok: true, message: startBot('login') });
    if (p === '/api/start' && req.method === 'POST') return send(res, 200, { ok: true, message: startBot('watch') });
    if (p === '/api/fill-now' && req.method === 'POST') return send(res, 200, { ok: true, message: startBot('now') });
    if (p === '/api/stop' && req.method === 'POST') { await stopBot(); return send(res, 200, { ok: true }); }
    if (p === '/api/events') {
      res.writeHead(200, { 'Content-Type': 'text/event-stream', 'Cache-Control': 'no-store', Connection: 'keep-alive' });
      res.write(`data: ${JSON.stringify({ type: 'state', ...botState })}\n\n`);
      if (lastInfo) res.write(`data: ${JSON.stringify(lastInfo)}\n\n`);
      for (const h of history.slice(-100)) res.write(`data: ${JSON.stringify(h)}\n\n`);
      clients.add(res);
      req.on('close', () => clients.delete(res));
      return;
    }

    // ---------- démo : API + site, calqués sur le vrai TEDO ----------
    if (p === '/mock-api/web-api/open-sessions') return send(res, 200, Date.now() >= mock.openAt && !(mock.pageClosed && url.searchParams.get('from') === 'page') ? [mockSession()] : []);
    if (p === '/mock-api/web-api/upcoming-sessions') return send(res, 200, Date.now() >= mock.openAt || !isFinite(mock.openAt) ? [] : [{ ...mockSession(), registrationAvailable: false, registrationOpenAt: new Date(mock.openAt).toISOString() }]);
    if (p === '/mock' || p.startsWith('/mock/')) return send(res, 200, fs.readFileSync(path.join(ROOT, 'mock', 'index.html')), 'text/html; charset=utf-8');

    send(res, 404, { error: 'introuvable' });
  } catch (e) {
    send(res, 500, { error: e.message });
  }
});

server.listen(PORT, '127.0.0.1', () => {
  const u = `http://127.0.0.1:${PORT}/`;
  console.log(`\n  Assistant TEDO prêt : ${u}\n  (Gardez cette fenêtre ouverte. La fermer arrête tout.)\n`);
  if (!process.env.NO_OPEN) {
    const cmd = process.platform === 'win32' ? `start "" "${u}"` : process.platform === 'darwin' ? `open "${u}"` : `xdg-open "${u}"`;
    exec(cmd, () => {});
  }
});
process.on('SIGINT', async () => { await stopBot(); process.exit(0); });

module.exports = { server, mock, PORT, DATA };
