// Robot Playwright pour tedo.app, écrit d'après le code réel du site (application Angular) :
//  - détection : API publique  GET https://api.tedo.app/web-api/open-sessions  (rapide, sans recharger la page)
//  - ouverture directe : https://tedo.app/registration/<id>?level=B1&type=FULL (épreuve pré-sélectionnée)
//  - étapes : exam → email (sautée si connectée) → info → documents → review
//  - champs repérés par leurs identifiants réels (#phoneNumber, #birthDate, #country, #passportNumber, …)
// Le robot NE clique JAMAIS sur « Payer … et m'inscrire » / « Confirmer mon inscription ».
const { chromium } = require('playwright');
const EventEmitter = require('events');
const path = require('path');
const fs = require('fs');
const { waitForCode } = require('./gmail');

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const esc = (s) => String(s).replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
const TYPE_KEY = { FULL: 'Full', ORAL: 'Oral', WRITTEN: 'Written' };
const TYPE_LABEL = { FULL: 'examen complet', ORAL: 'oral seul', WRITTEN: 'écrit seul' };
const STEP_LABEL = { exam: 'Examen', email: 'Vérification e-mail', info: 'Informations personnelles', documents: 'Documents', review: 'Récapitulatif' };

class StopError extends Error {}

class TedoBot extends EventEmitter {
  /**
   * @param cfg       configuration (voir server.js DEFAULT_CONFIG)
   * @param opts.siteBase  ex. https://tedo.app/
   * @param opts.apiBase   ex. https://api.tedo.app
   * @param opts.profileDir dossier du profil navigateur (garde la connexion TEDO)
   * @param opts.docPath   (clé) => chemin du fichier ou null
   */
  constructor(cfg, { siteBase, apiBase, profileDir, headless = false, docPath }) {
    super();
    this.cfg = cfg;
    this.siteBase = siteBase.endsWith('/') ? siteBase : siteBase + '/';
    this.apiBase = apiBase.replace(/\/$/, '');
    this.profileDir = profileDir;
    this.headless = headless;
    this.docPath = docPath;
    this.stopRequested = false;
    this.fillRequested = false;
    this.watching = false;
    this.state = 'idle';
    this.nextOpen = null;
  }

  // ---------- journal / état / alarmes ----------
  log(msg, level = 'info') { this.emit('log', { t: new Date().toISOString(), level, msg }); }
  setState(state, message) { this.state = state; this.emit('state', { state, message }); }
  async alarm(message) {
    this.emit('alarm', { message });
    this.log(message, 'alert');
    await this.banner(message);
    try { await this.page.bringToFront(); } catch {}
  }
  // Notification iPhone (ntfy). Variables d'environnement : NTFY_TOPIC, NTFY_TOKEN (facultatif), NTFY_SERVER.
  // Ne bloque jamais l'assistant : 3 essais en arrière-plan.
  push(title, message, { priority = 5, click } = {}) {
    const topic = process.env.NTFY_TOPIC;
    if (!topic) return Promise.resolve(false);
    const server = process.env.NTFY_SERVER || 'https://ntfy.sh';
    const headers = { 'Content-Type': 'application/json' };
    if (process.env.NTFY_TOKEN) headers.Authorization = `Bearer ${process.env.NTFY_TOKEN}`;
    const body = JSON.stringify({ topic, title, message, priority, tags: ['white_check_mark'], ...(click ? { click, actions: [{ action: 'view', label: 'Ouvrir', url: click }] } : {}) });
    return (async () => {
      for (let i = 0; i < 3; i++) {
        try {
          const r = await fetch(server, { method: 'POST', headers, body });
          if (r.ok) { this.log('Notification envoyée sur le téléphone.'); return true; }
          this.log(`Notification refusée (${r.status}), nouvel essai…`, 'warn');
        } catch (e) { this.log(`Notification impossible (${e.message}), nouvel essai…`, 'warn'); }
        await sleep(2000);
      }
      return false;
    })();
  }
  // Option « autoSubmit » : clique le bouton final « Payer … et m'inscrire » / « Confirmer mon inscription ».
  // Le paiement (carte bancaire) reste toujours fait par elle. Renvoie true si l'envoi est confirmé.
  async submitFinal() {
    const p = this.page;
    const boxes = p.locator('#consent-regulations, input[type="checkbox"][formcontrolname^="acceptConditions"]');
    const n = await boxes.count();
    for (let i = 0; i < n; i++) {
      if (!(await boxes.nth(i).isChecked().catch(() => false))) { this.log('Une case des conditions n’est pas cochée : clic final laissé à vous.', 'warn'); return false; }
    }
    const btn = p.getByRole('button', { name: /Payer .*inscrire|Confirmer mon inscription/i }).last();
    if (!(await btn.isVisible().catch(() => false)) || (await btn.isDisabled().catch(() => true))) {
      this.log('Bouton final introuvable ou désactivé : clic final laissé à vous.', 'warn'); return false;
    }
    const pagesBefore = this.context.pages().length;
    this.log('Clic sur le bouton final (option activée)…');
    await btn.click();
    this.submitted = true;
    const t = Date.now();
    while (Date.now() - t < 20000) {
      const pages = this.context.pages();
      if (pages.length > pagesBefore) { this.page = pages[pages.length - 1]; try { await this.page.bringToFront(); } catch {} }
      if (!this.onRegistrationPage() || /payment|paiement|checkout|stripe/i.test(this.page.url())) {
        const sec = ((Date.now() - this.t0) / 1000).toFixed(1);
        this.log(`Inscription envoyée en ${sec} s. Page de paiement ouverte.`);
        this.setState('done', 'Inscription envoyée : payez maintenant.');
        this.push('INSCRIPTION FAITE', `Inscription TEDO envoyée en ${sec} s. Ouvrez le lien pour payer.`, { click: this.page.url() });
        await this.alarm('Inscription envoyée. PAYEZ MAINTENANT sur la page de paiement qui vient de s’ouvrir (carte bancaire).');
        return true;
      }
      if (await this.page.getByText(/inscription (a été |est )?(bien )?(confirmée|enregistrée)|merci pour votre inscription/i).first().isVisible().catch(() => false)) {
        this.log('Inscription confirmée par TEDO.');
        this.setState('done', 'Inscription confirmée.');
        this.push('INSCRIPTION FAITE', 'Inscription confirmée par TEDO. Vérifiez vos e-mails pour le paiement.', { click: this.page.url() });
        await this.alarm('Inscription confirmée par TEDO. Vérifiez vos e-mails pour la suite (paiement éventuel).');
        return true;
      }
      const err = await this.pageError().catch(() => null);
      if (err) {
        this.submitted = false;
        this.push('TEDO a refusé l’envoi', `Message de TEDO : « ${err} ». Prévenez Wiem tout de suite.`);
        await this.alarm(`TEDO a refusé l’envoi : « ${err} ». Corrigez dans la fenêtre puis cliquez vous-même sur le bouton final.`);
        this.setState('error', err);
        return true;
      }
      await sleep(200);
    }
    this.push('Bouton final cliqué', 'La page de paiement n’apparaît pas encore. Vérifiez vos e-mails TEDO et prévenez Wiem.', { click: this.page.url() });
    await this.alarm('J’ai cliqué sur le bouton final, mais la page de paiement n’apparaît pas encore. Regardez la fenêtre TEDO tout de suite.');
    this.setState('recap', 'Bouton final cliqué : regardez la fenêtre TEDO.');
    return true;
  }

  // Montre le bouton final (défilement + cadre vert). Ne clique JAMAIS dessus.
  async showFinalButton() {
    try {
      const btn = this.page.getByRole('button', { name: /Payer .*inscrire|Confirmer mon inscription/i }).last();
      await btn.scrollIntoViewIfNeeded({ timeout: 2000 });
      await btn.evaluate((el) => { el.style.outline = '4px solid #16a34a'; el.style.outlineOffset = '4px'; el.style.boxShadow = '0 0 0 10px rgba(22,163,74,.25)'; });
    } catch {}
  }
  async banner(message, color = '#d92d20') {
    if (!this.page || this.page.isClosed()) return;
    await this.page.evaluate(({ message, color }) => {
      let b = document.getElementById('__tedo_bot_banner');
      if (!b) {
        b = document.createElement('div');
        b.id = '__tedo_bot_banner';
        b.style.cssText = 'position:fixed;bottom:0;left:0;right:0;z-index:2147483647;padding:12px 20px;' +
          'font:600 17px system-ui,sans-serif;color:#fff;text-align:center;pointer-events:none;box-shadow:0 -2px 10px rgba(0,0,0,.3)';
        document.documentElement.appendChild(b);
      }
      b.style.background = color;
      b.textContent = 'Assistant TEDO : ' + message;
    }, { message, color }).catch(() => {});
  }
  check() {
    if (this.stopRequested) throw new StopError('arrêt demandé');
    if (!this.page || this.page.isClosed()) throw new StopError('navigateur fermé');
  }

  // ---------- navigateur ----------
  async launch() {
    fs.mkdirSync(this.profileDir, { recursive: true });
    const opts = {
      headless: this.headless, locale: 'fr-FR',
      viewport: this.headless ? { width: 1280, height: 900 } : null,
      args: this.headless ? [] : ['--start-maximized'],
    };
    try {
      this.context = await chromium.launchPersistentContext(this.profileDir, { ...opts, channel: 'chrome' });
      this.log('Google Chrome ouvert.');
    } catch (e) {
      if (/already|in use|SingletonLock/i.test(e.message)) throw new Error('Le navigateur de l’assistant est déjà ouvert ailleurs. Fermez-le puis réessayez.');
      this.context = await chromium.launchPersistentContext(this.profileDir, opts);
      this.log('Chromium ouvert.');
    }
    this.page = this.context.pages()[0] || (await this.context.newPage());
    this.context.on('page', (p) => { this.log('Nouvel onglet ouvert : ' + p.url()); });
  }
  async close() {
    this.stopRequested = true;
    try { await this.context?.close(); } catch {}
  }
  onRegistrationPage() {
    return this.page && !this.page.isClosed() && /\/registration\/[^/?#]+/.test(this.page.url()) && !/\/registration\/payment/.test(this.page.url());
  }
  async isLoggedIn() {
    const login = this.page.locator('a[href*="/auth/login"]').filter({ hasText: /Connexion/i });
    const acct = this.page.getByText(/Mon espace/i).first();
    if (await acct.isVisible().catch(() => false)) return true;
    if (await login.first().isVisible().catch(() => false)) return false;
    return null;
  }

  // ---------- API TEDO (détection) ----------
  async api(pathname) {
    const ctrl = new AbortController();
    const t = setTimeout(() => ctrl.abort(), 6000);
    try {
      const r = await fetch(this.apiBase + '/web-api' + pathname, { headers: { Accept: 'application/json' }, signal: ctrl.signal });
      if (!r.ok) throw new Error('HTTP ' + r.status);
      return await r.json();
    } finally { clearTimeout(t); }
  }
  pickSession(list) {
    const lvl = this.cfg.level;
    const typ = this.cfg.examType;
    const open = (Array.isArray(list) ? list : []).filter((s) => s && s.registrationAvailable === true);
    if (!open.length) return null;
    const pref = (this.cfg.sessionPreference || '').trim().toLowerCase();
    const flag = (s) => s[`${lvl.toLowerCase()}${TYPE_KEY[typ]}Available`] !== false;
    const ranked = open
      .map((s) => ({ s, ok: flag(s), pref: pref && JSON.stringify([s.name, s.sessionBeginIn]).toLowerCase().includes(pref) }))
      .sort((a, b) => (b.pref - a.pref) || (b.ok - a.ok) || String(a.s.sessionBeginIn).localeCompare(String(b.s.sessionBeginIn)));
    return ranked[0];
  }
  async refreshUpcoming() {
    try {
      const up = await this.api('/upcoming-sessions');
      const now = Date.now();
      const next = (Array.isArray(up) ? up : [])
        .filter((s) => s.registrationOpenAt && Date.parse(s.registrationOpenAt) > now - 30 * 60000)
        .sort((a, b) => Date.parse(a.registrationOpenAt) - Date.parse(b.registrationOpenAt))[0];
      const prev = this.nextOpen?.at;
      this.nextOpen = next ? { at: next.registrationOpenAt, name: next.name || '' } : null;
      if (this.nextOpen && this.nextOpen.at !== prev) {
        this.log(`Ouverture annoncée : ${next.name || 'session'} le ${new Date(next.registrationOpenAt).toLocaleString('fr-FR')}`);
      }
      this.emit('info', { nextOpen: this.nextOpen });
    } catch (e) { this.log('Prochaines sessions : ' + e.message, 'warn'); }
  }
  pollDelay() {
    const base = Math.max(3, Number(this.cfg.intervalSec) || 5) * 1000;
    if (this.nextOpen) {
      const dt = Date.parse(this.nextOpen.at) - Date.now();
      if (dt < 3 * 60000 && dt > -20 * 60000) return 1500; // rythme rapide autour de l'ouverture
    }
    return base;
  }

  registrationUrl(session) {
    const q = new URLSearchParams({ level: this.cfg.level, type: this.cfg.examType });
    return `${this.siteBase}registration/${encodeURIComponent(session.id)}?${q}`;
  }

  // ---------- boucle principale ----------
  async run(mode = 'watch') {
    try {
      await this.launch();
      await this.page.goto(mode === 'login' ? this.siteBase + 'auth/login' : this.siteBase, { waitUntil: 'domcontentloaded' });
      this.watching = mode === 'watch';
      if (mode === 'now') this.fillRequested = true;
      if (mode === 'login') {
        this.setState('ready', 'Connectez-vous à votre compte TEDO dans la fenêtre, puis cliquez « Démarrer la surveillance ».');
      } else {
        await sleep(1500);
        const logged = await this.isLoggedIn();
        if (logged === false) this.log('Vous n’êtes PAS connectée à TEDO : il faudra taper un code e-mail pendant l’inscription. Conseil : connectez-vous avant (bouton « Me connecter à TEDO »).', 'warn');
        if (logged === true) this.log('Connectée à votre compte TEDO (pas de code e-mail à taper).');
      }
      let lastUpcoming = 0;
      let nextPoll = 0;
      let filledUrl = null;
      let announcedWatch = false;

      while (true) {
        this.check();

        if (this.fillRequested) {
          this.fillRequested = false;
          if (this.onRegistrationPage()) { await this.fill(); filledUrl = this.page.url(); continue; }
          const pick = this.pickSession(await this.api('/open-sessions').catch(() => []));
          if (pick) { await this.openRegistration(pick); await this.fill(); filledUrl = this.page.url(); continue; }
          await this.alarm("Aucune session ouverte trouvée. Si vous en voyez une, cliquez vous-même sur la session : je remplis aussitôt.");
          this.setState('waiting', 'En attente : cliquez vous-même sur une session');
          continue;
        }

        if (!this.submitted && this.onRegistrationPage() && this.page.url() !== filledUrl) {
          this.log('Formulaire d’inscription détecté.');
          await this.fill(); filledUrl = this.page.url();
          continue;
        }

        if (this.watching) {
          if (!announcedWatch) { announcedWatch = true; this.setState('watching', 'Surveillance en cours…'); }
          if (Date.now() - lastUpcoming > 5 * 60000) { lastUpcoming = Date.now(); await this.refreshUpcoming(); }
          if (Date.now() >= nextPoll) {
            nextPoll = Date.now() + this.pollDelay();
            let list = null;
            try { list = await this.api('/open-sessions'); } catch (e) { this.log('API TEDO injoignable : ' + e.message, 'warn'); }
            let pick = list && this.pickSession(list);
            if (pick && !pick.ok) {
              // session ouverte mais son niveau est complet : on continue (une place peut se libérer)
              const k = `${pick.s.id}`;
              if (this.fullNoticeFor !== k) {
                this.fullNoticeFor = k;
                this.log(`Session ouverte (${pick.s.name || pick.s.id}) mais ${this.cfg.level} ${TYPE_LABEL[this.cfg.examType] || this.cfg.examType} : plus de place. Je continue à surveiller : si une place se libère, je fonce.`, 'warn');
              }
              pick = null;
            }
            if (pick) {
              this.watching = false;
              await this.openRegistration(pick);
              await this.fill(); filledUrl = this.page.url();
              continue;
            }
          }
        }
        await sleep(250);
      }
    } catch (e) {
      if (e instanceof StopError) { this.setState('stopped', 'Arrêté.'); return; }
      this.log('Erreur : ' + e.message, 'error');
      this.setState('error', e.message);
      await this.alarm('Erreur inattendue. Continuez à la main dans la fenêtre du navigateur.').catch(() => {});
    }
  }

  async openRegistration(pick) {
    const s = pick.s;
    this.log(`Session ouverte : ${s.name || s.id} (${s.sessionBeginIn || ''})`);
    if (!pick.ok) this.log(`Attention : ${this.cfg.level} ${this.cfg.examType} n’est pas indiqué comme disponible dans cette session. Je l’ouvre quand même.`, 'warn');
    this.t0 = Date.now();
    this.emit('alarm', { message: 'Inscriptions OUVERTES ! Remplissage en cours…', soft: true });
    await this.page.goto(this.registrationUrl(s), { waitUntil: 'domcontentloaded' });
  }

  // ---------- détection de l'étape ----------
  async vis(selector) { return this.page.locator(selector).first().isVisible().catch(() => false); }
  async detectStep() {
    const p = this.page;
    if (!this.onRegistrationPage()) {
      if (/payment|checkout|stripe/i.test(p.url())) return 'left';
    }
    if (await this.vis('#consent-regulations')) return 'review';
    if (await p.getByText(/^\s*Type de document/).first().isVisible().catch(() => false)) return 'documents';
    if (await this.vis('#phoneNumber')) return 'info';
    if (await this.vis('#es-email, input[autocomplete="one-time-code"]')) return 'email';
    if (await p.getByText(/Niveau d['’]examen/).first().isVisible().catch(() => false)) return 'exam';
    return null;
  }
  async pageError() {
    const t = await this.page.getByText(/Session complète|Inscriptions fermées|Lien invalide|E-mail déjà utilisé|Téléphone déjà utilisé|Pays non disponible|Informations manquantes/).first();
    if (await t.isVisible().catch(() => false)) return (await t.innerText().catch(() => '')).trim();
    return null;
  }

  async fill() {
    this.setState('filling', 'Remplissage du formulaire…');
    await this.banner('Remplissage automatique… ne touchez à rien.', '#1d4ed8');
    if (!this.t0) this.t0 = Date.now();
    const done = new Set();
    let stuckAt = null, stuckWarned = null, lastErr = null;
    try {
      while (true) {
        this.check();
        const err = await this.pageError();
        const s = await this.detectStep();
        if (err && !s && /Inscriptions fermées|Session complète/i.test(err)) {
          // les places sont parties entre la détection et l'ouverture du formulaire : on reprend la surveillance
          this.log(`TEDO affiche « ${err} ». Je reprends la surveillance : si une place se libère, je fonce.`, 'warn');
          this.emit('alarm', { message: `TEDO affiche « ${err} ». Je continue à surveiller.`, soft: true });
          this.watching = true;
          await this.page.goto(this.siteBase, { waitUntil: 'domcontentloaded' }).catch(() => {});
          this.setState('watching', 'Surveillance en cours…');
          return;
        }
        if (err && err !== lastErr) { lastErr = err; await this.alarm('Le site affiche : « ' + err + ' ». Lisez le message dans la fenêtre.'); }
        if (s === 'left') { this.setState('done', 'Vous êtes sur la page de paiement.'); return; }
        if (s === 'review' && !done.has('review')) {
          done.add('review');
          await this.step_review();
          const sec = ((Date.now() - this.t0) / 1000).toFixed(1);
          this.log(`Formulaire prêt en ${sec} s.`);
          if (this.cfg.autoSubmit && this.cfg.autoAcceptTerms && (await this.submitFinal())) return;
          this.setState('recap', 'Rempli ! Vérifiez puis cliquez vous-même sur le bouton final.');
          const ticks = this.cfg.autoAcceptTerms ? 'C' : 'Cochez les 4 cases, puis c';
          await this.alarm(`Tout est rempli. ${ticks}liquez VOUS-MÊME sur « Payer … et m'inscrire » / « Confirmer mon inscription ».`);
          await this.banner(`Tout est rempli. ${ticks}liquez vous-même sur le bouton final en bas de page.`, '#15803d');
          await this.showFinalButton();
          return;
        }
        if (s === 'review') return;
        if (s && !done.has(s)) {
          done.add(s); stuckAt = null;
          const t = Date.now();
          this.log(`Étape : ${STEP_LABEL[s]}`);
          await this[`step_${s}`]();
          this.log(`  OK ${STEP_LABEL[s]} (${((Date.now() - t) / 1000).toFixed(1)} s)`);
          continue;
        }
        if (s && done.has(s)) {
          if (stuckAt === null || stuckAt.s !== s) stuckAt = { s, t: Date.now() };
          else if (Date.now() - stuckAt.t > 3000 && stuckWarned !== s) {
            stuckWarned = s;
            await this.alarm(`Étape « ${STEP_LABEL[s]} » : un champ manque ou est refusé (voir en rouge). Corrigez-le puis cliquez « Suivant » : je continue ensuite.`);
          }
        }
        await sleep(200);
      }
    } finally {
      this.t0 = null;
    }
  }

  // ---------- outils ----------
  async next(fromStep, timeout = 8000) {
    const p = this.page;
    const btn = p.getByRole('button', { name: /^\s*(Suivant|Retour au récapitulatif)/ }).last();
    await btn.waitFor({ state: 'visible', timeout: 5000 }).catch(() => {});
    await btn.click({ timeout: 5000 }).catch((e) => this.log('Clic « Suivant » : ' + e.message, 'warn'));
    const t = Date.now();
    while (Date.now() - t < timeout) {
      this.check();
      const s = await this.detectStep();
      if (s && s !== fromStep) return true;
      await sleep(120);
    }
    return false;
  }
  async fillIf(selector, value) {
    if (value === undefined || value === null || value === '') return;
    const loc = this.page.locator(selector).first();
    await loc.waitFor({ state: 'visible', timeout: 4000 });
    await loc.fill(String(value));
  }
  async pickCountry(selector, name) {
    if (!name) return;
    const inp = this.page.locator(selector).first();
    if (!(await inp.isVisible().catch(() => false))) return;
    const cur = (await inp.inputValue().catch(() => '')).trim();
    if (cur.toLowerCase() === name.trim().toLowerCase()) return;
    await inp.click();
    await inp.fill(name);
    const opt = this.page.locator('[role="option"]').filter({ hasText: new RegExp('^\\s*' + esc(name.trim()), 'i') }).first();
    try {
      await opt.waitFor({ state: 'visible', timeout: 3000 });
      await opt.click();
    } catch {
      await inp.press('Enter').catch(() => {});
    }
    await inp.press('Tab').catch(() => {});
    const v = (await inp.inputValue().catch(() => '')).trim();
    if (!v.toLowerCase().startsWith(name.trim().toLowerCase().slice(0, 4))) this.log(`Pays « ${name} » non reconnu dans la liste : à choisir à la main.`, 'warn');
  }
  async upload(key, scopeText) {
    const file = this.docPath(key);
    if (!file) { this.log(`Fichier « ${key} » non fourni : à joindre à la main.`, 'warn'); return false; }
    const p = this.page;
    const inputs = p.locator('input[type="file"]:not([accept="image/jpeg,image/png"])');
    const n = await inputs.count();
    if (!n) throw new Error('Zone de fichier introuvable');
    await inputs.nth(n - 1).setInputFiles(file);
    this.log('  Fichier envoyé : ' + path.basename(file));
    const t = Date.now();
    while (Date.now() - t < 90000) {
      this.check();
      if (await p.getByText(/Échec du téléversement|dépasse \d+ ?Mo|Format non accepté/).first().isVisible().catch(() => false)) {
        await this.alarm('Le site a refusé le fichier (taille ou format). Joignez-le à la main.');
        return false;
      }
      const uploading = await p.locator('[role="progressbar"]').first().isVisible().catch(() => false);
      const ok = await p.getByText(/téléversé avec succès|Document téléversé/).first().isVisible().catch(() => false)
        || await p.getByText(path.basename(file), { exact: false }).first().isVisible().catch(() => false);
      if (!uploading && ok) return true;
      await sleep(150);
    }
    this.log('Téléversement long… je continue.', 'warn');
    return false;
  }

  // ---------- étapes ----------
  async step_exam() {
    const c = this.cfg;
    const partial = c.examType === 'ORAL' || c.examType === 'WRITTEN';
    const p = this.page;
    const fillPrevious = async () => {
      if (!partial) return;
      await p.locator('#previous-exam-date').waitFor({ state: 'visible', timeout: 3000 }).catch(() => {});
      if (!(await this.vis('#previous-exam-date'))) return;
      await this.fillIf('#previous-exam-date', c.previousExam?.date);
      await this.fillIf('#previous-exam-id', c.previousExam?.number);
      await this.upload('releve');
    };
    await fillPrevious();
    if (await this.next('exam', 2500)) return;
    // la pré-sélection par le lien n'a pas suffi : on clique nous-mêmes
    this.log('  Sélection manuelle du niveau et de l’épreuve.');
    await p.getByRole('button', { name: new RegExp('^\\s*' + c.level + '\\b') }).first().click({ timeout: 3000 }).catch(() => {});
    const typeRe = { FULL: /complet|[ée]crit \+ oral/i, ORAL: /^\s*oral/i, WRITTEN: /^\s*[ée]crit(?! \+)/i }[c.examType];
    await p.getByRole('button', { name: typeRe }).first().click({ timeout: 3000 }).catch(() => {});
    await fillPrevious();
    await this.next('exam');
  }

  async step_email() {
    const p = this.page;
    const per = this.cfg.person;
    const otp = p.locator('input[autocomplete="one-time-code"]').first();
    let since = Date.now();
    if (!(await otp.isVisible().catch(() => false))) {
      await this.fillIf('#es-firstName', per.firstName);
      await this.fillIf('#es-lastName', per.lastName);
      await this.fillIf('#es-email', per.email);
      since = Date.now();
      await p.getByRole('button', { name: /Recevoir mon code/i }).first().click();
      this.log('  Code demandé pour ' + per.email);
      await Promise.race([
        otp.waitFor({ state: 'visible', timeout: 10000 }),
        p.locator('#phoneNumber').waitFor({ state: 'visible', timeout: 10000 }),
      ]).catch(() => {});
    }
    if (await otp.isVisible().catch(() => false)) {
      const g = this.cfg.gmail || {};
      this.onCode = true;
      if (g.enabled && g.appPassword) {
        this.setState('code', 'Lecture du code dans Gmail…');
        await this.banner('Je lis le code dans votre Gmail… (vous pouvez aussi le taper vous-même)', '#1d4ed8');
        waitForCode({ user: g.address || per.email, pass: g.appPassword, since, timeoutMs: 90000,
          log: (m, l) => this.log('  ' + m, l), shouldStop: () => this.stopRequested || !this.onCode })
          .then(async (code) => { if (code && this.onCode) { this.log('  Code trouvé : ' + code); await this.typeCode(code); } })
          .catch(async (e) => { this.log('  Gmail : ' + e.message, 'warn'); if (this.onCode) await this.alarm('Code introuvable dans Gmail : tapez-le vous-même puis cliquez « Vérifier ».'); });
      } else {
        this.setState('code', 'Tapez le code reçu par e-mail');
        await this.alarm('Tapez le code à 6 chiffres reçu par e-mail, puis cliquez « Vérifier ».');
      }
    }
    // attendre la fin de l'étape e-mail
    try {
      while (true) {
        this.check();
        if (await this.vis('#phoneNumber')) break;
        const s = await this.detectStep();
        if (s && s !== 'email') break;
        const otpVisible = await otp.isVisible().catch(() => false);
        const next = p.getByRole('button', { name: /^\s*Suivant/ }).last();
        if (!otpVisible && !(await this.vis('#es-email')) && (await next.isVisible().catch(() => false))) {
          await next.click().catch(() => {});
          await sleep(500);
        }
        await sleep(200);
      }
    } finally { this.onCode = false; }
    this.setState('filling', 'Remplissage du formulaire…');
    await this.banner('E-mail vérifié, je continue…', '#1d4ed8');
  }
  async typeCode(code) {
    const p = this.page;
    const otp = p.locator('input[autocomplete="one-time-code"]').first();
    await otp.fill(code);
    const remember = p.locator('input[type="checkbox"][formcontrolname="rememberMe"]').first();
    if (await remember.isVisible().catch(() => false)) await remember.check().catch(() => {});
    const submit = p.locator('[data-testid="otp-submit"]').first();
    if (await submit.isVisible().catch(() => false)) await submit.click();
    else await otp.press('Enter');
  }

  async step_info() {
    const per = this.cfg.person;
    const p = this.page;
    if (await this.vis('#firstName')) {
      if (!(await p.locator('#firstName').inputValue())) await this.fillIf('#firstName', per.firstName);
      if (!(await p.locator('#lastName').inputValue().catch(() => 'x'))) await this.fillIf('#lastName', per.lastName);
    }
    await p.locator('#gender').selectOption(per.gender === 'M' ? 'M' : 'F');
    await this.fillIf('#phoneNumber', normalizePhone(per.phone));
    await this.fillIf('#birthDate', per.birthDate);
    await this.fillIf('#city', per.city);
    await this.pickCountry('#country', per.country);
    await this.fillIf('#placeOfBirth', per.birthPlace);
    await this.pickCountry('#birthCountry', per.birthCountry || per.country);
    await this.next('info');
  }

  async step_documents() {
    const d = this.cfg.document;
    const p = this.page;
    const uploadNew = p.getByRole('button', { name: /Téléverser un nouveau document/ }).first();
    if (await uploadNew.isVisible().catch(() => false)) await uploadNew.click();
    const isPass = d.type !== 'birth';
    await p.getByRole('button', { name: isPass ? /^\s*Passeport/ : /^\s*Acte de naissance/ }).first().click();
    if (isPass) {
      await this.fillIf('#passportNumber', d.passportNumber);
      await this.fillIf('#passportExpDate', d.passportExpiry);
    } else {
      await this.fillIf('#birthCertIssueDate', d.birthCertIssueDate);
    }
    await this.upload('identity');
    await this.next('documents', 10000);
  }

  async step_review() {
    if (!this.cfg.autoAcceptTerms) return;
    const boxes = this.page.locator('#consent-regulations, input[type="checkbox"][formcontrolname^="acceptConditions"]');
    const n = await boxes.count();
    for (let i = 0; i < n; i++) await boxes.nth(i).check().catch(() => {});
    this.log(`  ${n} case(s) des conditions cochée(s) (option activée).`);
  }
}

function normalizePhone(raw) {
  let s = String(raw || '').trim().replace(/[\s.-]/g, '');
  if (!s) return '';
  if (s.startsWith('00')) s = '+' + s.slice(2);
  if (/^\d{8}$/.test(s)) s = '+216' + s; // numéro tunisien sans indicatif
  if (/^216\d{8}$/.test(s)) s = '+' + s;
  return s;
}

module.exports = { TedoBot, normalizePhone };
