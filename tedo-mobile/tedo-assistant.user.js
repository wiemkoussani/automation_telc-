// ==UserScript==
// @name         Assistant inscription TEDO (téléphone)
// @namespace    tedo-assistant-mobile
// @version      1.0.2
// @description  Surveille les inscriptions TEDO et remplit le formulaire en quelques secondes, directement dans le navigateur du téléphone. Les données restent sur le téléphone.
// @match        https://tedo.app/*
// @match        https://www.tedo.app/*
// @match        https://tedo-surveillant.wiemkoussani19.workers.dev/mock/*
// @run-at       document-idle
// @grant        none
// @inject-into  page
// @noframes
// ==/UserScript==

(function () {
  'use strict';
  if (window.__tedoAssistant || !/^https?:$/.test(location.protocol) || window.top !== window) return;
  window.__tedoAssistant = true;

  // ---------- environnement (site réel ou copie de démonstration locale) ----------
  const IS_MOCK = /^\/mock(\/|$)/.test(location.pathname);
  const SITE = IS_MOCK ? location.origin + '/mock/' : location.origin + '/';
  const API = IS_MOCK ? location.origin + '/mock-api/web-api' : 'https://api.tedo.app/web-api';
  const TYPE_KEY = { FULL: 'Full', ORAL: 'Oral', WRITTEN: 'Written' };
  const TYPE_LABEL = { FULL: 'examen complet', ORAL: 'oral seul', WRITTEN: 'écrit seul' };
  const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

  // ---------- stockage local (IndexedDB : config + fichiers, sur le téléphone uniquement) ----------
  const DB = {
    _db: null,
    open() {
      if (this._db) return Promise.resolve(this._db);
      return new Promise((res, rej) => {
        const r = indexedDB.open('tedo-assistant', 1);
        r.onupgradeneeded = () => r.result.createObjectStore('kv');
        r.onsuccess = () => res((this._db = r.result));
        r.onerror = () => rej(r.error);
      });
    },
    async get(k) { const db = await this.open(); return new Promise((res, rej) => { const q = db.transaction('kv').objectStore('kv').get(k); q.onsuccess = () => res(q.result); q.onerror = () => rej(q.error); }); },
    async set(k, v) { const db = await this.open(); return new Promise((res, rej) => { const t = db.transaction('kv', 'readwrite'); t.objectStore('kv').put(v, k); t.oncomplete = () => res(); t.onerror = () => rej(t.error); }); },
  };
  const DEFAULT = {
    level: 'B2', examType: 'FULL', sessionPreference: '',
    previousExam: { date: '', number: '' },
    person: { firstName: '', lastName: '', email: '', gender: 'F', phone: '', birthDate: '', birthPlace: '', city: '', country: 'Tunisie', birthCountry: 'Tunisie' },
    document: { type: 'passport', passportNumber: '', passportExpiry: '', birthCertIssueDate: '' },
    autoAcceptTerms: false, autoSubmit: false, autoFill: true,
  };
  let cfg = JSON.parse(JSON.stringify(DEFAULT));
  let st = { watching: false, goUntil: 0 }; // goUntil : remplir automatiquement le prochain formulaire ouvert avant cette heure
  async function loadAll() {
    const c = await DB.get('config');
    if (c) { cfg = { ...DEFAULT, ...c }; for (const k of ['person', 'document', 'previousExam']) cfg[k] = { ...DEFAULT[k], ...(c[k] || {}) }; }
    st = { ...st, ...((await DB.get('state')) || {}) };
  }
  const saveState = () => DB.set('state', st);

  function normalizePhone(raw) {
    let s = String(raw || '').trim().replace(/[\s.-]/g, '');
    if (!s) return '';
    if (s.startsWith('00')) s = '+' + s.slice(2);
    if (/^\d{8}$/.test(s)) s = '+216' + s;
    if (/^216\d{8}$/.test(s)) s = '+' + s;
    return s;
  }

  // ---------- interface (bouton flottant + panneau plein écran) ----------
  const css = `
  #ta-fab{position:fixed;right:14px;bottom:14px;z-index:2147483000;width:58px;height:58px;border-radius:50%;border:0;background:#2549d6;color:#fff;font:700 14px/1 system-ui,sans-serif;box-shadow:0 6px 20px rgba(0,0,0,.25)}
  #ta-fab.on{background:#16803c;animation:tapulse 1.6s infinite}
  @keyframes tapulse{0%{box-shadow:0 0 0 0 rgba(22,128,60,.5)}70%{box-shadow:0 0 0 14px rgba(22,128,60,0)}100%{box-shadow:0 0 0 0 rgba(22,128,60,0)}}
  #ta-panel{position:fixed;inset:0;z-index:2147483001;background:#f4f6fa;overflow:auto;font:15px/1.45 system-ui,-apple-system,"Segoe UI",Roboto,sans-serif;color:#0f172a;display:none}
  #ta-panel.show{display:block}
  #ta-panel *{box-sizing:border-box;letter-spacing:normal;text-transform:none}
  #ta-panel input[type=radio],#ta-panel input[type=checkbox]{width:18px!important;height:18px!important;min-width:0!important;margin:0!important;padding:0!important;flex:none!important;display:inline-block!important;appearance:auto;-webkit-appearance:auto;position:static!important;opacity:1!important}
  #ta-panel input[type=file]{display:block;width:100%;font-size:14px;margin-top:4px;border:0;padding:0;height:auto}
  #ta-panel label{margin:0}
  #ta-panel .ta-l{display:block;font-size:12.5px;font-weight:600;color:#334155;margin:10px 0 5px}
  .ta-top{position:sticky;top:0;background:#0f172a;color:#fff;padding:14px 16px;display:flex;align-items:center;justify-content:space-between;z-index:2}
  .ta-top b{font-size:16px}.ta-top button{background:transparent;border:1px solid #475569;color:#fff;border-radius:8px;padding:7px 12px;font:inherit}
  .ta-body{padding:14px;max-width:640px;margin:0 auto}
  .ta-card{background:#fff;border:1px solid #e2e8f0;border-radius:14px;padding:16px;margin-bottom:14px}
  .ta-card h3{margin:0 0 12px;font-size:15px}
  .ta-status{padding:12px;border-radius:10px;background:#f1f5f9;font-weight:600;margin-bottom:12px}
  .ta-status.on{background:#ecfdf3;color:#16803c}.ta-status.warn{background:#fff7e6;color:#b45309}
  .ta-btn{display:block;width:100%;border:0;border-radius:11px;padding:14px;font:600 15px system-ui,sans-serif;margin-bottom:10px;color:#fff;background:#2549d6}
  .ta-btn.go{background:#16803c}.ta-btn.warn{background:#f2a20c;color:#1f1300}.ta-btn.ghost{background:#fff;color:#334155;border:1px solid #cbd5e1}
  .ta-l{display:block;font-size:12.5px;font-weight:600;color:#334155;margin:10px 0 5px}
  .ta-i{width:100%;height:44px;border:1px solid #cbd5e1;border-radius:9px;padding:0 11px;font:15px system-ui,sans-serif;background:#fff;color:#0f172a}
  .ta-seg{display:flex;flex-wrap:wrap;gap:8px}
  .ta-seg label{display:flex!important;align-items:center;gap:8px;border:1px solid #cbd5e1;border-radius:9px;padding:10px 12px;font-size:14px;white-space:nowrap;width:auto!important;background:#fff}
  .ta-chk{display:flex;gap:10px;align-items:flex-start;font-size:14px;margin-top:12px}
  .ta-chk input{width:18px;height:18px;margin-top:1px;flex:none}
  .ta-hint{font-size:12.5px;color:#64748b;margin-top:6px}
  .ta-file{border:1.5px dashed #cbd5e1;border-radius:11px;padding:12px;margin-top:6px;font-size:14px}
  .ta-file.ok{border-style:solid;border-color:#9fd8b4;background:#ecfdf3;color:#16803c;font-weight:600}
  #ta-log{font:12px/1.5 ui-monospace,Menlo,monospace;background:#0b1220;color:#cbd5e1;border-radius:10px;padding:10px;max-height:220px;overflow:auto;white-space:pre-wrap}
  #ta-banner{position:fixed;left:0;right:0;top:0;z-index:2147483002;padding:12px 14px;color:#fff;font:600 14px/1.4 system-ui,sans-serif;text-align:center;display:none}
  #ta-alarm{position:fixed;inset:0;z-index:2147483003;background:rgba(15,23,42,.75);display:none;align-items:center;justify-content:center;padding:18px}
  #ta-alarm.show{display:flex}
  #ta-alarm div{background:#fff;border-radius:16px;border-top:8px solid #c62828;padding:24px 20px;text-align:center;max-width:520px;font:16px/1.45 system-ui,sans-serif;color:#0f172a}
  #ta-alarm small{display:inline-block;font-weight:700;letter-spacing:1px;color:#c62828;background:#fdeeee;border-radius:99px;padding:5px 10px;margin-bottom:12px}
  #ta-alarm p{font-size:19px;font-weight:650;margin:0 0 18px}`;
  let ui = {};
  function buildUI() {
    const style = document.createElement('style'); style.textContent = css; document.documentElement.appendChild(style);
    const fab = document.createElement('button'); fab.id = 'ta-fab'; fab.textContent = 'TEDO'; fab.type = 'button';
    const banner = document.createElement('div'); banner.id = 'ta-banner';
    const alarm = document.createElement('div'); alarm.id = 'ta-alarm';
    alarm.innerHTML = '<div><small>ACTION REQUISE</small><p id="ta-alarm-t"></p><button class="ta-btn" id="ta-alarm-ok" type="button">J\'y vais</button></div>';
    const panel = document.createElement('div'); panel.id = 'ta-panel';
    panel.innerHTML = `
      <div class="ta-top"><b>Assistant TEDO</b><button type="button" id="ta-close">Fermer</button></div>
      <div class="ta-body">
        <div class="ta-card">
          <div class="ta-status" id="ta-status">Arrêté</div>
          <div class="ta-hint" id="ta-next" style="margin:-4px 0 10px"></div>
          <button class="ta-btn go" id="ta-watch" type="button">Démarrer la surveillance</button>
          <button class="ta-btn warn" id="ta-now" type="button">Remplir maintenant</button>
          <button class="ta-btn ghost" id="ta-test" type="button">Tester l'alarme</button>
          <div class="ta-hint">Pendant la surveillance, laissez cette page ouverte, l'écran allumé et le téléphone branché. Le remplissage démarre aussi tout seul si vous ouvrez vous-même un formulaire d'inscription.</div>
        </div>
        <div class="ta-card"><h3>1. Mon examen</h3>
          <span class="ta-l">Niveau</span><div class="ta-seg"><label><input type="radio" name="ta-level" value="B1"> B1</label><label><input type="radio" name="ta-level" value="B2"> B2</label></div>
          <span class="ta-l">Type d'examen</span><div class="ta-seg"><label><input type="radio" name="ta-type" value="FULL"> Complet (écrit + oral)</label><label><input type="radio" name="ta-type" value="ORAL"> Oral seul</label><label><input type="radio" name="ta-type" value="WRITTEN"> Écrit seul</label></div>
          <div id="ta-prev" style="display:none">
            <label class="ta-l">Date de l'examen précédent</label><input class="ta-i" type="date" data-k="previousExam.date">
            <label class="ta-l">Numéro de l'examen précédent</label><input class="ta-i" type="text" data-k="previousExam.number">
            <label class="ta-l">Relevé de notes (PDF, JPEG ou PNG, 10 Mo max.)</label><input type="file" accept=".pdf,image/jpeg,image/png" data-file="releve"><div class="ta-file" data-fname="releve">Aucun fichier</div>
          </div>
        </div>
        <div class="ta-card"><h3>2. Mes informations (comme sur le passeport)</h3>
          <label class="ta-l">Prénom</label><input class="ta-i" data-k="person.firstName">
          <label class="ta-l">Nom de famille</label><input class="ta-i" data-k="person.lastName">
          <label class="ta-l">Adresse e-mail</label><input class="ta-i" type="email" data-k="person.email">
          <label class="ta-l">Genre</label><select class="ta-i" data-k="person.gender"><option value="F">Femme (Mme)</option><option value="M">Homme (M.)</option></select>
          <label class="ta-l">Téléphone (8 chiffres suffisent)</label><input class="ta-i" type="tel" data-k="person.phone">
          <label class="ta-l">Date de naissance</label><input class="ta-i" type="date" data-k="person.birthDate">
          <label class="ta-l">Lieu de naissance</label><input class="ta-i" data-k="person.birthPlace">
          <label class="ta-l">Ville de résidence</label><input class="ta-i" data-k="person.city">
          <label class="ta-l">Pays de résidence</label><input class="ta-i" data-k="person.country">
          <label class="ta-l">Pays de naissance</label><input class="ta-i" data-k="person.birthCountry">
        </div>
        <div class="ta-card"><h3>3. Mes documents</h3>
          <div class="ta-seg"><label><input type="radio" name="ta-doc" value="passport"> Passeport</label><label><input type="radio" name="ta-doc" value="birth"> Acte de naissance + CIN</label></div>
          <div id="ta-pass"><label class="ta-l">Numéro de passeport</label><input class="ta-i" data-k="document.passportNumber">
            <label class="ta-l">Date d'expiration (valide encore 6 mois)</label><input class="ta-i" type="date" data-k="document.passportExpiry"></div>
          <div id="ta-birth" style="display:none"><label class="ta-l">Date de délivrance de l'acte</label><input class="ta-i" type="date" data-k="document.birthCertIssueDate"></div>
          <label class="ta-l">Fichier du document (PDF, JPEG ou PNG, 10 Mo max.)</label><input type="file" accept=".pdf,image/jpeg,image/png" data-file="identity"><div class="ta-file" data-fname="identity">Aucun fichier</div>
        </div>
        <div class="ta-card"><h3>4. Options</h3>
          <label class="ta-chk"><input type="checkbox" data-k="autoAcceptTerms"><span>J'ai lu le règlement et les conditions telc / TEDO : cocher automatiquement les 4 cases d'acceptation.</span></label>
          <label class="ta-chk"><input type="checkbox" data-k="autoSubmit"><span><b>Cliquer aussi sur le bouton final</b> « Payer … et m'inscrire ». Je n'aurai plus qu'à payer. (Nécessite la case ci-dessus.)</span></label>
          <label class="ta-chk"><input type="checkbox" data-k="autoFill"><span>Remplir automatiquement dès qu'un formulaire d'inscription s'ouvre.</span></label>
        </div>
        <button class="ta-btn" id="ta-save" type="button">Enregistrer mes informations</button>
        <div class="ta-hint" id="ta-savemsg" style="margin:-4px 0 14px"></div>
        <div class="ta-card"><h3>Journal</h3><div id="ta-log"></div></div>
      </div>`;
    document.body.append(fab, panel, banner, alarm);
    ui = { fab, panel, banner, alarm, q: (s) => panel.querySelector(s), qa: (s) => [...panel.querySelectorAll(s)] };
    fab.onclick = () => { unlockAudio(); render(); panel.classList.add('show'); };
    ui.q('#ta-close').onclick = () => panel.classList.remove('show');
    alarm.querySelector('#ta-alarm-ok').onclick = () => alarm.classList.remove('show');
    ui.q('#ta-save').onclick = () => save().catch((e) => msg(e.message, true));
    ui.q('#ta-watch').onclick = async () => { unlockAudio(); if (st.watching) await stopWatching(); else { await save(); await startWatching(); } render(); };
    ui.q('#ta-now').onclick = async () => { unlockAudio(); await save(); panel.classList.remove('show'); fillNow(); };
    ui.q('#ta-test').onclick = () => { unlockAudio(); beep(); vibrate(); };
    panel.addEventListener('change', (e) => {
      if (e.target.matches('input[type=file]')) return storeFile(e.target);
      toggles();
    });
  }
  const get = (o, p) => p.split('.').reduce((a, k) => (a ? a[k] : undefined), o);
  const set = (o, p, v) => { const ks = p.split('.'); const last = ks.pop(); ks.reduce((a, k) => (a[k] = a[k] || {}), o)[last] = v; };
  function render() {
    ui.qa('[data-k]').forEach((el) => { const v = get(cfg, el.dataset.k); if (el.type === 'checkbox') el.checked = !!v; else el.value = v || ''; });
    ui.qa('input[name=ta-level]').forEach((r) => (r.checked = r.value === cfg.level));
    ui.qa('input[name=ta-type]').forEach((r) => (r.checked = r.value === cfg.examType));
    ui.qa('input[name=ta-doc]').forEach((r) => (r.checked = r.value === cfg.document.type));
    renderFiles(); toggles(); renderStatus();
  }
  async function renderFiles() {
    for (const key of ['identity', 'releve']) {
      const f = await DB.get('file:' + key);
      const box = ui.q(`[data-fname="${key}"]`);
      box.classList.toggle('ok', !!f);
      box.textContent = f ? `${f.name} (${(f.size / 1048576).toFixed(2)} Mo) enregistré` : 'Aucun fichier';
    }
  }
  function toggles() {
    const t = ui.qa('input[name=ta-type]').find((r) => r.checked)?.value;
    ui.q('#ta-prev').style.display = t && t !== 'FULL' ? '' : 'none';
    const d = ui.qa('input[name=ta-doc]').find((r) => r.checked)?.value;
    ui.q('#ta-pass').style.display = d === 'birth' ? 'none' : '';
    ui.q('#ta-birth').style.display = d === 'birth' ? '' : 'none';
    const acc = ui.q('[data-k=autoAcceptTerms]'); const sub = ui.q('[data-k=autoSubmit]');
    sub.disabled = !acc.checked; if (!acc.checked) sub.checked = false;
  }
  function renderStatus(text, kind) {
    if (!ui.q) return;
    const s = ui.q('#ta-status');
    s.textContent = text || (st.watching ? 'Surveillance en cours' : 'Arrêté');
    s.className = 'ta-status ' + (kind || (st.watching ? 'on' : ''));
    ui.q('#ta-watch').textContent = st.watching ? 'Arrêter la surveillance' : 'Démarrer la surveillance';
    ui.fab.classList.toggle('on', !!st.watching);
  }
  function msg(t, err) { const m = ui.q('#ta-savemsg'); m.textContent = t; m.style.color = err ? '#c62828' : '#16803c'; }
  async function save() {
    ui.qa('[data-k]').forEach((el) => set(cfg, el.dataset.k, el.type === 'checkbox' ? el.checked : el.value.trim()));
    cfg.level = ui.qa('input[name=ta-level]').find((r) => r.checked)?.value || cfg.level;
    cfg.examType = ui.qa('input[name=ta-type]').find((r) => r.checked)?.value || cfg.examType;
    cfg.document.type = ui.qa('input[name=ta-doc]').find((r) => r.checked)?.value || cfg.document.type;
    if (!cfg.autoAcceptTerms) cfg.autoSubmit = false;
    await DB.set('config', cfg);
    const miss = [];
    const p = cfg.person;
    for (const [k, l] of [['firstName', 'prénom'], ['lastName', 'nom'], ['email', 'e-mail'], ['phone', 'téléphone'], ['birthDate', 'date de naissance'], ['birthPlace', 'lieu de naissance'], ['city', 'ville']]) if (!p[k]) miss.push(l);
    if (cfg.document.type === 'passport' && (!cfg.document.passportNumber || !cfg.document.passportExpiry)) miss.push('passeport (numéro et expiration)');
    if (!(await DB.get('file:identity'))) miss.push("fichier du document d'identité");
    msg(miss.length ? 'Enregistré, mais il manque : ' + miss.join(', ') + '.' : 'Tout est enregistré et complet.', !!miss.length);
  }
  async function storeFile(input) {
    const f = input.files[0]; if (!f) return;
    if (f.size > 10 * 1048576) { alert('Ce fichier fait plus de 10 Mo : TEDO le refusera. Prenez une photo plus légère.'); input.value = ''; return; }
    await DB.set('file:' + input.dataset.file, { name: f.name, type: f.type || 'application/pdf', size: f.size, blob: f });
    input.value = ''; renderFiles();
  }

  // ---------- journal, bandeau, alarme ----------
  function log(t, level) {
    const line = new Date().toLocaleTimeString('fr-FR') + '  ' + t;
    console.log('[Assistant TEDO]', t);
    const el = ui.q && ui.q('#ta-log'); if (!el) return;
    const d = document.createElement('div'); d.textContent = line; if (level === 'warn') d.style.color = '#fdba74'; if (level === 'alert') d.style.color = '#facc15';
    el.appendChild(d); while (el.childNodes.length > 80) el.firstChild.remove(); el.scrollTop = el.scrollHeight;
  }
  function banner(t, color = '#2549d6') { ui.banner.textContent = 'Assistant TEDO : ' + t; ui.banner.style.background = color; ui.banner.style.display = t ? 'block' : 'none'; }
  let actx = null;
  function unlockAudio() { try { if (!actx) actx = new (window.AudioContext || window.webkitAudioContext)(); actx.resume(); } catch (_) {} }
  function beep() {
    try {
      unlockAudio();
      [0, 0.35, 0.7, 1.2, 1.55, 1.9].forEach((t, i) => {
        const o = actx.createOscillator(), g = actx.createGain();
        o.frequency.value = i % 2 ? 880 : 1320; o.type = 'square'; g.gain.value = 0.2;
        o.connect(g); g.connect(actx.destination); o.start(actx.currentTime + t); o.stop(actx.currentTime + t + 0.25);
      });
    } catch (_) {}
  }
  function vibrate() { try { navigator.vibrate && navigator.vibrate([400, 150, 400, 150, 800]); } catch (_) {} }
  function alarm(t) { log(t, 'alert'); beep(); vibrate(); ui.alarm.querySelector('#ta-alarm-t').textContent = t; ui.alarm.classList.add('show'); }

  // ---------- écran allumé pendant la surveillance ----------
  let wake = null;
  async function keepAwake(on) {
    try {
      if (on && 'wakeLock' in navigator && !wake) { wake = await navigator.wakeLock.request('screen'); wake.addEventListener('release', () => (wake = null)); }
      if (!on && wake) { await wake.release(); wake = null; }
    } catch (_) { /* refusé ou non pris en charge */ }
  }
  document.addEventListener('visibilitychange', () => { if (document.visibilityState === 'visible' && st.watching) keepAwake(true); });

  // ---------- API TEDO et choix de la session ----------
  async function api(path) {
    const ctl = new AbortController(); const to = setTimeout(() => ctl.abort(), 6000);
    try {
      const r = await fetch(API + path, { cache: 'no-store', signal: ctl.signal, credentials: 'omit' });
      if (!r.ok) throw new Error('HTTP ' + r.status);
      return await r.json();
    } finally { clearTimeout(to); }
  }
  function pickSession(list) {
    const open = (Array.isArray(list) ? list : []).filter((s) => s && s.registrationAvailable === true);
    if (!open.length) return null;
    const pref = (cfg.sessionPreference || '').trim().toLowerCase();
    const flag = (s) => s[`${cfg.level.toLowerCase()}${TYPE_KEY[cfg.examType]}Available`] !== false;
    return open
      .map((s) => ({ s, ok: flag(s), pref: pref && JSON.stringify([s.name, s.sessionBeginIn]).toLowerCase().includes(pref) }))
      .sort((a, b) => (b.pref - a.pref) || (b.ok - a.ok) || String(a.s.sessionBeginIn).localeCompare(String(b.s.sessionBeginIn)))[0];
  }
  const regUrl = (s) => `${SITE}registration/${encodeURIComponent(s.id)}?${new URLSearchParams({ level: cfg.level, type: cfg.examType })}`;
  async function go(pick) {
    log(`Session ouverte : ${pick.s.name || pick.s.id}. J'ouvre le formulaire.`);
    st.resumeWatch = !!st.watching || !!st.resumeWatch;
    st.goUntil = Date.now() + 10 * 60000; st.t0 = Date.now(); st.watching = false; await saveState(); keepAwake(false);
    const url = regUrl(pick.s);
    if (IS_MOCK || location.origin === new URL(url).origin) location.href = url;
  }

  // ---------- surveillance ----------
  let watchTimer = null, nextOpen = null, lastUpcoming = 0, fullNotice = null;
  async function startWatching() { st.watching = true; await saveState(); keepAwake(true); log('Surveillance démarrée.'); watchLoop(); renderStatus(); }
  async function stopWatching() { st.watching = false; await saveState(); keepAwake(false); clearTimeout(watchTimer); log('Surveillance arrêtée.'); renderStatus(); }
  function pollDelay() {
    if (nextOpen) { const dt = Date.parse(nextOpen.registrationOpenAt) - Date.now(); if (dt < 3 * 60000 && dt > -20 * 60000) return 1500; }
    return 3000;
  }
  async function watchLoop() {
    clearTimeout(watchTimer);
    if (!st.watching || onRegistration()) return;
    const wait = (st.closedAt || 0) + 3000 - Date.now(); // pause après une page « Inscriptions fermées »
    if (wait > 0) { watchTimer = setTimeout(watchLoop, wait); return; }
    try {
      if (Date.now() - lastUpcoming > 5 * 60000) {
        lastUpcoming = Date.now();
        const up = await api('/upcoming-sessions').catch(() => []);
        nextOpen = (Array.isArray(up) ? up : []).filter((s) => s.registrationOpenAt && Date.parse(s.registrationOpenAt) > Date.now() - 20 * 60000)
          .sort((a, b) => Date.parse(a.registrationOpenAt) - Date.parse(b.registrationOpenAt))[0] || null;
        const n = ui.q && ui.q('#ta-next');
        if (n) n.textContent = nextOpen ? `Prochaine ouverture annoncée : ${new Date(nextOpen.registrationOpenAt).toLocaleString('fr-FR')}` : '';
      }
      const pick = pickSession(await api('/open-sessions'));
      if (pick && !pick.ok) {
        if (fullNotice !== pick.s.id) { fullNotice = pick.s.id; log(`Session ouverte (${pick.s.name || pick.s.id}) mais ${cfg.level} ${TYPE_LABEL[cfg.examType]} : plus de place. Je continue : si une place se libère, je fonce.`, 'warn'); }
      } else if (pick) {
        beep(); vibrate();
        return go(pick);
      }
    } catch (e) { log('TEDO injoignable (' + e.message + '), je réessaie.', 'warn'); }
    watchTimer = setTimeout(watchLoop, pollDelay());
  }
  async function fillNow() {
    if (onRegistration()) return startFill(true);
    try {
      const pick = pickSession(await api('/open-sessions'));
      if (pick) return go(pick);
    } catch (e) { log('TEDO injoignable : ' + e.message, 'warn'); }
    alarm("Aucune session ouverte trouvée. Si vous en voyez une, appuyez vous-même dessus : je remplis aussitôt.");
  }

  // ---------- outils DOM ----------
  const $ = (s) => document.querySelector(s);
  const vis = (el) => !!el && el.isConnected && !!(el.offsetWidth || el.offsetHeight || el.getClientRects().length) && getComputedStyle(el).visibility !== 'hidden';
  const visQ = (s) => [...document.querySelectorAll(s)].find(vis) || null;
  const byText = (sel, re) => [...document.querySelectorAll(sel)].filter((e) => !e.closest('#ta-panel,#ta-alarm,#ta-banner,#ta-fab') && vis(e) && re.test(e.textContent.trim()));
  const btn = (re) => { const l = byText('button, [role=button], a.btn', re); return l[l.length - 1] || null; };
  const textVisible = (re) => byText('body *:not(script):not(style)', re).some((e) => ![...e.children].some((c) => re.test(c.textContent.trim())));
  async function waitFor(fn, timeout = 5000, every = 100) { const t = Date.now(); while (Date.now() - t < timeout) { const v = await fn(); if (v) return v; await sleep(every); } return null; }
  function setNative(el, v) {
    const proto = el instanceof HTMLTextAreaElement ? HTMLTextAreaElement.prototype : el instanceof HTMLSelectElement ? HTMLSelectElement.prototype : HTMLInputElement.prototype;
    Object.getOwnPropertyDescriptor(proto, 'value').set.call(el, v);
  }
  async function fillIf(sel, v) {
    if (v === undefined || v === null || v === '') return;
    const el = await waitFor(() => visQ(sel), 4000); if (!el) return;
    el.focus(); setNative(el, String(v));
    el.dispatchEvent(new Event('input', { bubbles: true })); el.dispatchEvent(new Event('change', { bubbles: true })); el.dispatchEvent(new Event('blur', { bubbles: true }));
    el.blur();
  }
  async function selectVal(sel, v) {
    const el = visQ(sel); if (!el) return;
    setNative(el, v); el.dispatchEvent(new Event('change', { bubbles: true })); el.dispatchEvent(new Event('blur', { bubbles: true }));
  }
  function click(el) { if (!el) return false; el.scrollIntoView({ block: 'center' }); el.click(); return true; }
  async function pickCountry(sel, name) {
    if (!name) return;
    const inp = visQ(sel); if (!inp) return;
    if (inp.value.trim().toLowerCase() === name.trim().toLowerCase()) return;
    inp.focus(); inp.dispatchEvent(new Event('focus'));
    setNative(inp, name); inp.dispatchEvent(new Event('input', { bubbles: true }));
    const re = new RegExp('^\\s*' + name.trim().replace(/[.*+?^${}()|[\]\\]/g, '\\$&'), 'i');
    const opt = await waitFor(() => byText('[role="option"]', re)[0], 3000);
    if (opt) { opt.dispatchEvent(new MouseEvent('mousedown', { bubbles: true, cancelable: true })); opt.click(); }
    else inp.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true }));
    await sleep(50); inp.blur(); inp.dispatchEvent(new Event('blur'));
    if (!inp.value.trim().toLowerCase().startsWith(name.trim().toLowerCase().slice(0, 4))) log(`Pays « ${name} » non reconnu : à choisir à la main.`, 'warn');
  }
  async function upload(key) {
    const f = await DB.get('file:' + key);
    if (!f) { log(`Fichier « ${key === 'identity' ? "document d'identité" : 'relevé'} » non fourni : à joindre à la main.`, 'warn'); return false; }
    const inputs = [...document.querySelectorAll('input[type="file"]')].filter((i) => !i.closest('#ta-panel') && i.getAttribute('accept') !== 'image/jpeg,image/png');
    const input = inputs[inputs.length - 1];
    if (!input) { log('Zone de fichier introuvable.', 'warn'); return false; }
    const file = new File([f.blob], f.name, { type: f.type });
    const dt = new DataTransfer(); dt.items.add(file);
    input.files = dt.files;
    input.dispatchEvent(new Event('input', { bubbles: true })); input.dispatchEvent(new Event('change', { bubbles: true }));
    log('  Fichier envoyé : ' + f.name);
    const ok = await waitFor(() => {
      if (textVisible(/Échec du téléversement|dépasse \d+ ?Mo|Format non accepté/)) return 'err';
      const busy = visQ('[role="progressbar"]');
      return !busy && (textVisible(/téléversé avec succès|Document téléversé/) || textVisible(new RegExp(f.name.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')))) ? 'ok' : null;
    }, 90000, 150);
    if (ok === 'err') { alarm('Le site a refusé le fichier (taille ou format). Joignez-le à la main.'); return false; }
    return ok === 'ok';
  }

  // ---------- détection de l'étape ----------
  const onRegistration = () => /\/registration\//.test(location.pathname);
  function detectStep() {
    if (!onRegistration() && /payment|paiement|checkout|stripe/i.test(location.href)) return 'left';
    if (visQ('#consent-regulations')) return 'review';
    if (textVisible(/^\s*Type de document/)) return 'documents';
    if (visQ('#phoneNumber')) return 'info';
    if (visQ('#es-email, input[autocomplete="one-time-code"]')) return 'email';
    if (textVisible(/Niveau d['’]examen/)) return 'exam';
    return null;
  }
  async function next(from, timeout = 8000) {
    const b = await waitFor(() => btn(/^\s*(Suivant|Retour au récapitulatif)/), 5000);
    click(b);
    return !!(await waitFor(() => { const s = detectStep(); return s && s !== from; }, timeout, 120));
  }

  // ---------- étapes ----------
  async function stepExam() {
    const partial = cfg.examType !== 'FULL';
    const prev = async () => {
      if (!partial) return;
      if (!(await waitFor(() => visQ('#previous-exam-date'), 3000))) return;
      await fillIf('#previous-exam-date', cfg.previousExam.date);
      await fillIf('#previous-exam-id', cfg.previousExam.number);
      await upload('releve');
    };
    await prev();
    if (await next('exam', 2500)) return;
    log('  Sélection manuelle du niveau et de l’épreuve.');
    click(btn(new RegExp('^\\s*' + cfg.level + '\\b')));
    await sleep(100);
    click(btn({ FULL: /complet|[ée]crit \+ oral/i, ORAL: /^\s*oral/i, WRITTEN: /^\s*[ée]crit(?! \+)/i }[cfg.examType]));
    await sleep(100);
    await prev();
    await next('exam');
  }
  async function stepEmail() {
    const p = cfg.person;
    if (!visQ('input[autocomplete="one-time-code"]')) {
      await fillIf('#es-firstName', p.firstName); await fillIf('#es-lastName', p.lastName); await fillIf('#es-email', p.email);
      click(btn(/Recevoir mon code/i));
      await waitFor(() => visQ('input[autocomplete="one-time-code"], #phoneNumber'), 10000);
    }
    if (visQ('input[autocomplete="one-time-code"]')) {
      renderStatus('Code e-mail attendu', 'warn');
      alarm('Tapez le code à 6 chiffres reçu par e-mail, puis appuyez sur « Vérifier ». Je continue ensuite tout seul.');
    }
    while (true) {
      if (visQ('#phoneNumber')) break;
      const s = detectStep(); if (s && s !== 'email') break;
      const n = btn(/^\s*Suivant/);
      if (!visQ('input[autocomplete="one-time-code"]') && !visQ('#es-email') && n) { click(n); await sleep(500); }
      await sleep(200);
    }
    ui.alarm.classList.remove('show');
    banner('E-mail vérifié, je continue…');
  }
  async function stepInfo() {
    const p = cfg.person;
    if (visQ('#firstName') && !visQ('#firstName').value) await fillIf('#firstName', p.firstName);
    if (visQ('#lastName') && !visQ('#lastName').value) await fillIf('#lastName', p.lastName);
    await selectVal('#gender', p.gender === 'M' ? 'M' : 'F');
    await fillIf('#phoneNumber', normalizePhone(p.phone));
    await fillIf('#birthDate', p.birthDate);
    await fillIf('#city', p.city);
    await pickCountry('#country', p.country);
    await fillIf('#placeOfBirth', p.birthPlace);
    await pickCountry('#birthCountry', p.birthCountry || p.country);
    await next('info');
  }
  async function stepDocuments() {
    const d = cfg.document;
    const again = btn(/Téléverser un nouveau document/); if (again) { click(again); await sleep(150); }
    click(btn(d.type === 'birth' ? /^\s*Acte de naissance/ : /^\s*Passeport/));
    await sleep(150);
    if (d.type === 'birth') await fillIf('#birthCertIssueDate', d.birthCertIssueDate);
    else { await fillIf('#passportNumber', d.passportNumber); await fillIf('#passportExpDate', d.passportExpiry); }
    await upload('identity');
    await next('documents', 10000);
  }
  async function stepReview() {
    if (!cfg.autoAcceptTerms) return;
    const boxes = [...document.querySelectorAll('#consent-regulations, input[type="checkbox"][formcontrolname^="acceptConditions"]')];
    for (const b of boxes) if (!b.checked) b.click();
    log(`  ${boxes.length} case(s) des conditions cochée(s).`);
  }
  function finalButton() { return btn(/Payer .*inscrire|Confirmer mon inscription/i); }
  async function submitFinal() {
    const boxes = [...document.querySelectorAll('#consent-regulations, input[type="checkbox"][formcontrolname^="acceptConditions"]')];
    if (boxes.some((b) => !b.checked)) { log('Une case n’est pas cochée : clic final laissé à vous.', 'warn'); return false; }
    const b = finalButton();
    if (!b || b.disabled) { log('Bouton final introuvable ou désactivé : clic final laissé à vous.', 'warn'); return false; }
    log('Clic sur le bouton final (option activée)…');
    st.submittedAt = Date.now(); st.goUntil = 0; await saveState();
    click(b);
    const r = await waitFor(() => {
      if (!onRegistration() || /payment|paiement|checkout|stripe/i.test(location.href)) return 'pay';
      if (textVisible(/inscription (a été |est )?(bien )?(confirmée|enregistrée)|merci pour votre inscription/i)) return 'ok';
      if (textVisible(/Session complète|Inscriptions fermées|Informations manquantes/)) return 'err';
      return null;
    }, 20000, 200);
    if (r === 'err') { alarm('TEDO a refusé l’envoi. Regardez le message à l’écran, corrigez puis appuyez vous-même sur le bouton final.'); return true; }
    alarm(r === 'ok' ? 'Inscription confirmée par TEDO. Vérifiez vos e-mails pour la suite.' : 'Inscription envoyée. PAYEZ MAINTENANT sur la page de paiement (carte bancaire).');
    return true;
  }

  // ---------- moteur de remplissage ----------
  let filling = false;
  async function startFill(force) {
    if (filling) return;
    if (!force && !(cfg.autoFill || Date.now() < (st.goUntil || 0))) return;
    if (!force && st.submittedAt && Date.now() - st.submittedAt < 10 * 60000) return;
    filling = true;
    const t0 = st.t0 && Date.now() - st.t0 < 10 * 60000 ? st.t0 : Date.now();
    renderStatus('Remplissage en cours', 'on');
    banner('remplissage en cours…');
    log('Formulaire d’inscription détecté : je remplis.');
    const done = new Set();
    let lastStep = null, since = Date.now();
    try {
      const CLOSED = /^(Inscriptions fermées|Session complète)$/;
      await waitFor(() => detectStep() || textVisible(CLOSED), 15000);
      while (onRegistration()) {
        const s = detectStep();
        if (!s && textVisible(CLOSED)) {
          // les places sont parties entre la détection et l'ouverture : on reprend la surveillance
          log('TEDO affiche « Inscriptions fermées ». Je reprends la surveillance : si une place se libère, je fonce.', 'warn');
          banner('');
          st.goUntil = 0; st.closedAt = Date.now();
          if (st.resumeWatch) { st.watching = true; await saveState(); location.href = SITE; }
          else { await saveState(); alarm('TEDO affiche « Inscriptions fermées ». Démarrez la surveillance pour être prête si une place se libère.'); }
          break;
        }
        if (s === 'left') break;
        if (s === 'review') {
          if (!done.has('review')) {
            done.add('review');
            await stepReview();
            log(`Formulaire prêt en ${((Date.now() - t0) / 1000).toFixed(1)} s.`);
            st.goUntil = 0; st.resumeWatch = false; await saveState();
            if (cfg.autoSubmit && cfg.autoAcceptTerms && (await submitFinal())) { banner(''); break; }
            const ticks = cfg.autoAcceptTerms ? 'Appuyez' : 'Cochez les 4 cases, puis appuyez';
            alarm(`Tout est rempli. ${ticks} VOUS-MÊME sur « Payer … et m'inscrire ».`);
            banner(`tout est rempli. ${ticks.toLowerCase()} vous-même sur le bouton final en bas.`, '#16803c');
            const fb = finalButton(); if (fb) { fb.scrollIntoView({ block: 'center' }); fb.style.outline = '4px solid #16a34a'; fb.style.outlineOffset = '4px'; }
            renderStatus('Formulaire rempli : vérifiez et confirmez', 'on');
          }
          break;
        }
        if (s && !done.has(s)) {
          done.add(s); lastStep = s; since = Date.now();
          const t = Date.now();
          await { exam: stepExam, email: stepEmail, info: stepInfo, documents: stepDocuments }[s]();
          log(`  OK ${s} (${((Date.now() - t) / 1000).toFixed(1)} s)`);
          continue;
        }
        if (s && done.has(s) && Date.now() - since > 3000 && s === lastStep) {
          since = Date.now() + 60000;
          alarm('Une étape bloque (champ en rouge ?). Corrigez-le et appuyez sur « Suivant » : je reprends ensuite.');
          done.delete(s);
        }
        await sleep(200);
      }
    } catch (e) {
      log('Erreur : ' + e.message, 'warn');
      alarm('Erreur inattendue. Continuez à la main.');
    } finally { filling = false; }
  }

  // ---------- démarrage ----------
  let lastPath = '';
  async function tick() {
    if (location.pathname !== lastPath) {
      lastPath = location.pathname;
      if (onRegistration()) startFill(false);
      else if (st.watching) { keepAwake(true); watchLoop(); }
    }
  }
  async function init() {
    await loadAll();
    buildUI(); render();
    const params = new URLSearchParams(location.search);
    if (params.get('assistant') === 'go') { log('Ouvert depuis une notification : je cherche la session.'); fillNow(); }
    setInterval(tick, 300); tick();
    if (st.watching) log('Surveillance reprise.');
    window.__tedoAssistantApi = { cfg: () => cfg, state: () => st, fillNow, startWatching, stopWatching, save: async (c) => { cfg = { ...cfg, ...c }; await DB.set('config', cfg); render(); }, storeFile: async (key, name, type, bytes) => { const blob = new Blob([bytes], { type }); await DB.set('file:' + key, { name, type, size: blob.size, blob }); } };
  }
  const safeInit = () => init().catch((e) => console.log('[Assistant TEDO] Démarrage impossible : ' + e.message));
  if (document.body) safeInit(); else document.addEventListener('DOMContentLoaded', safeInit);
})();
