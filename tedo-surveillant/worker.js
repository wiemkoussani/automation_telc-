// Surveillant TEDO 24h/24 (Cloudflare Workers, gratuit).
// Toutes les minutes : lit la liste PUBLIQUE des sessions TEDO et envoie une notification
// sur le téléphone (ntfy et/ou Telegram) quand une ouverture est annoncée, approche, ou a lieu.
// Aucune donnée personnelle n'est stockée ici.

import USERSCRIPT, { MOCK_HTML } from './userscript.js'; // généré par : npm run build

const API = 'https://api.tedo.app/web-api';
const GO = 'https://tedo.app/?assistant=go'; // ouvre TEDO et lance l'assistant téléphone
const TZ = 'Africa/Tunis';
const REMINDERS_MIN = [5, 15, 60, 24 * 60]; // rappels avant l'ouverture annoncée
const DAY = 24 * 3600;

export default {
  async scheduled(_event, env, ctx) {
    ctx.waitUntil(check(env));
  },
  async fetch(req, env) {
    const url = new URL(req.url);
    if (url.pathname === '/test') {
      if (!env.NTFY_TOPIC || url.searchParams.get('key') !== env.NTFY_TOPIC) return new Response('Clé invalide.', { status: 403 });
      await notify(env, { title: 'Surveillant TEDO : test', message: 'Les notifications fonctionnent. Vous serez prévenue dès qu’une session TEDO est annoncée ou ouverte.', priority: 4 });
      return new Response('Notification de test envoyée.');
    }
    if (url.pathname === '/tedo-assistant.user.js') {
      return new Response(USERSCRIPT, { headers: { 'content-type': 'text/javascript; charset=utf-8', 'cache-control': 'no-cache' } });
    }
    // site d'entraînement (copie du formulaire, rien n'est envoyé à TEDO)
    if (url.pathname === '/mock' || url.pathname.startsWith('/mock/')) {
      return new Response(MOCK_HTML, { headers: { 'content-type': 'text/html; charset=utf-8', 'cache-control': 'no-cache' } });
    }
    if (url.pathname === '/mock-api/web-api/open-sessions') {
      return Response.json([{ id: '53', name: 'Session d’entraînement', sessionBeginIn: '2027-01-18', registrationAvailable: true, registrationFee: 210, paymentRequired: true, onlinePaymentEnabled: true,
        b1FullAvailable: true, b1OralAvailable: true, b1WrittenAvailable: true, b2FullAvailable: true, b2OralAvailable: true, b2WrittenAvailable: true }]);
    }
    if (url.pathname === '/mock-api/web-api/upcoming-sessions') return Response.json([]);
    if (url.pathname === '/status') {
      const r = await check(env, { dry: true });
      return Response.json(r);
    }
    return new Response('Surveillant TEDO actif. /status pour l’état actuel.');
  },
};

async function getJson(path) {
  const res = await fetch(API + path, { headers: { accept: 'application/json', 'user-agent': 'tedo-surveillant/1.0' }, cf: { cacheTtl: 0 } });
  if (!res.ok) throw new Error(`${path} : HTTP ${res.status}`);
  const j = await res.json();
  if (!Array.isArray(j)) throw new Error(`${path} : réponse inattendue`);
  return j;
}

function fmt(iso) {
  return new Date(iso).toLocaleString('fr-FR', { timeZone: TZ, weekday: 'long', day: 'numeric', month: 'long', hour: '2-digit', minute: '2-digit' });
}
function sessionName(s) {
  const d = s.sessionBeginIn ? new Date(s.sessionBeginIn).toLocaleDateString('fr-FR', { timeZone: TZ, day: 'numeric', month: 'long', year: 'numeric' }) : '';
  return [s.name, d && `examen du ${d}`].filter(Boolean).join(', ') || `session ${s.id}`;
}
function availability(s) {
  const parts = [];
  for (const lvl of ['b1', 'b2']) {
    const t = [['Full', 'complet'], ['Oral', 'oral'], ['Written', 'écrit']].filter(([k]) => s[`${lvl}${k}Available`] === true).map(([, l]) => l);
    if (t.length) parts.push(`${lvl.toUpperCase()} : ${t.join(', ')}`);
  }
  return parts.length ? 'Places : ' + parts.join(' | ') + '.' : '';
}
function weekKey(now) {
  const d = new Date(now); const day = (d.getUTCDay() + 6) % 7; d.setUTCDate(d.getUTCDate() - day);
  return d.toISOString().slice(0, 10);
}

// KV : on n'écrit que lorsqu'une notification est bien partie (quota gratuit : 1000 écritures/jour).
// Si l'envoi échoue, rien n'est noté : on réessaie à la minute suivante.
async function once(env, key) { return !(await env.STATE.get(key)); }
async function mark(env, key, ttl, val = '1') { await env.STATE.put(key, val, { expirationTtl: Math.max(60, ttl) }); }

export async function check(env, { dry = false, now = Date.now() } = {}) {
  const out = { checkedAt: new Date(now).toISOString(), open: [], upcoming: [], sent: [], error: null };
  let open, upcoming;
  try {
    [open, upcoming] = await Promise.all([getJson('/open-sessions'), getJson('/upcoming-sessions')]);
  } catch (e) {
    out.error = e.message;
    // prévenir au plus une fois toutes les 6 h si TEDO est injoignable
    if (await once(env, 'err')) {
      out.sent.push('erreur');
      if (!dry && (await notify(env, { title: 'Surveillant TEDO : site injoignable', message: `Impossible de lire les sessions TEDO (${e.message}). Je réessaie chaque minute. Si ce message revient souvent, laissez l’assistant tourner sur le PC.`, priority: 3 }))) await mark(env, 'err', 6 * 3600);
    }
    return out;
  }

  // 1) inscriptions OUVERTES maintenant
  // WANT (facultatif, ex. "B2" ou "B2FULL") : le niveau voulu. Alerte forte seulement s'il reste de la place,
  // et alerte « place libérée » si une place de ce niveau se libère plus tard.
  const want = String(env.WANT || '').toLowerCase().replace(/[^a-z0-9]/g, '');
  const wantLabel = String(env.WANT || '').toUpperCase();
  const wanted = (s) => Object.keys(s).filter((k) => /^b[12](Full|Oral|Written)Available$/.test(k) && s[k] === true && (!want || k.toLowerCase().startsWith(want))).sort();
  const flagLabel = (k) => { const m = k.match(/^b([12])(Full|Oral|Written)/); return `B${m[1]} ${{ Full: 'complet', Oral: 'oral', Written: 'écrit' }[m[2]]}`; };
  for (const s of open) {
    if (s.registrationAvailable === false) continue;
    const w = wanted(s);
    const hasPlace = !want || w.length > 0;
    out.open.push({ id: s.id, name: sessionName(s), ...(want ? { placesVoulues: w.map(flagLabel) } : {}) });
    const msg = hasPlace
      ? `Inscriptions OUVERTES : ${sessionName(s)}. ${availability(s)} Touchez cette notification : l’assistant du téléphone remplit tout de suite (ou lancez celui du PC).`
      : `Session ouverte : ${sessionName(s)}. ${availability(s)} Plus de place en ${wantLabel}. Je vous préviens tout de suite si une place ${wantLabel} se libère. Vous pouvez aussi laisser l’assistant surveiller sur le PC.`;
    const first = await env.STATE.get(`open:${s.id}`); // valeur = heure de la première notification
    if (!first) {
      out.sent.push(`ouverte:${s.id}`);
      if (!dry && (await notify(env, { title: hasPlace ? 'TEDO : INSCRIPTIONS OUVERTES' : `TEDO : session ouverte, ${wantLabel} complet`, message: msg, priority: hasPlace ? 5 : 3, click: hasPlace ? GO : 'https://tedo.app/' }))) await mark(env, `open:${s.id}`, 30 * DAY, String(now) + (hasPlace ? '' : '|complet'));
    } else if (hasPlace && !first.includes('|complet') && now - parseInt(first, 10) >= 2 * 60000 && (await once(env, `open2:${s.id}`))) {
      // second rappel environ 2 minutes après, au cas où la première notification est passée inaperçue
      out.sent.push(`ouverte-rappel:${s.id}`);
      if (!dry && (await notify(env, { title: 'TEDO : toujours ouvert', message: msg, priority: 5, click: GO }))) await mark(env, `open2:${s.id}`, 30 * DAY);
    }
    // place libérée (annulation, nouvelles places) pour le niveau voulu
    if (want) {
      const sig = w.join(',');
      const prev = await env.STATE.get(`av:${s.id}`);
      if (prev === null) { if (!dry) await mark(env, `av:${s.id}`, 30 * DAY, sig); }
      else if (prev !== sig) {
        const freed = w.filter((k) => !prev.split(',').includes(k));
        if (freed.length) {
          out.sent.push(`libre:${s.id}`);
          if (!dry && (await notify(env, { title: `TEDO : PLACE ${wantLabel} LIBÉRÉE`, message: `Une place vient de se libérer : ${freed.map(flagLabel).join(', ')} (${sessionName(s)}). Touchez cette notification : l’assistant remplit tout de suite. Ces places partent en quelques minutes.`, priority: 5, click: GO }))) await mark(env, `av:${s.id}`, 30 * DAY, sig);
        } else if (!dry) await mark(env, `av:${s.id}`, 30 * DAY, sig);
      }
    }
  }

  // 2) ouvertures ANNONCÉES + rappels avant l'heure
  for (const s of upcoming) {
    if (!s.registrationOpenAt) continue;
    const at = Date.parse(s.registrationOpenAt);
    if (!isFinite(at)) continue;
    out.upcoming.push({ id: s.id, name: sessionName(s), opensAt: s.registrationOpenAt });
    const base = `${s.id}:${s.registrationOpenAt}`;
    const ttl = Math.round((at - now) / 1000) + 2 * DAY;
    if (await once(env, `ann:${base}`)) {
      out.sent.push(`annonce:${s.id}`);
      const ok = !dry && (await notify(env, { title: 'TEDO : date d’ouverture annoncée', message: `Les inscriptions pour ${sessionName(s)} ouvrent le ${fmt(s.registrationOpenAt)} (heure de Tunis). Préparez le PC : lancez l’assistant 10 à 15 minutes avant et vérifiez « Mon espace ».`, priority: 4, click: 'https://tedo.app/' }));
      if (ok) await mark(env, `ann:${base}`, ttl);
      // les rappels déjà dépassés au moment de l'annonce ne sont pas envoyés
      if (ok) for (const m of REMINDERS_MIN) if (at - now <= m * 60000) await env.STATE.put(`rem:${base}:${m}`, '1', { expirationTtl: ttl });
      continue;
    }
    const dt = at - now;
    if (dt <= 0) continue;
    const m = REMINDERS_MIN.find((x) => dt <= x * 60000);
    if (m && (await once(env, `rem:${base}:${m}`))) {
      out.sent.push(`rappel${m}:${s.id}`);
      const when = m >= 60 ? (m === 60 ? 'dans 1 heure' : 'demain à la même heure') : `dans ${m} minutes`;
      if (!dry && (await notify(env, { title: `TEDO : ouverture ${when}`, message: `${sessionName(s)} : ouverture le ${fmt(s.registrationOpenAt)}. ${m <= 15 ? 'Allumez le PC, lancez l’assistant et cliquez sur « Démarrer la surveillance » maintenant.' : 'Pensez à préparer le PC et votre carte bancaire.'}`, priority: m <= 15 ? 5 : 4, click: 'https://tedo.app/' }))) await mark(env, `rem:${base}:${m}`, ttl);
    }
  }

  // 3) signe de vie hebdomadaire (pour savoir que le surveillant tourne toujours)
  if (await once(env, `hb:${weekKey(now)}`)) {
    out.sent.push('hebdo');
    if (!dry && (await notify(env, { title: 'Surveillant TEDO : actif', message: out.upcoming.length ? `Je surveille toujours. Prochaine ouverture annoncée : ${out.upcoming.map((u) => fmt(u.opensAt)).join(', ')}.` : 'Je surveille toujours TEDO chaque minute. Aucune session annoncée pour le moment.', priority: 2 }))) await mark(env, `hb:${weekKey(now)}`, 8 * DAY);
  }
  return out;
}

export async function notify(env, { title, message, priority = 4, click }) {
  const jobs = [];
  if (env.NTFY_TOPIC) {
    jobs.push(fetch((env.NTFY_SERVER || 'https://ntfy.sh').replace(/\/$/, '') + '/', {
      method: 'POST', headers: { 'content-type': 'application/json', ...(env.NTFY_TOKEN ? { authorization: `Bearer ${env.NTFY_TOKEN}` } : {}) },
      body: JSON.stringify({ topic: env.NTFY_TOPIC, title, message, priority, ...(click ? { click } : {}) }),
    }));
  }
  if (env.TELEGRAM_TOKEN && env.TELEGRAM_CHAT_ID) {
    jobs.push(fetch(`https://api.telegram.org/bot${env.TELEGRAM_TOKEN}/sendMessage`, {
      method: 'POST', headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ chat_id: env.TELEGRAM_CHAT_ID, text: `${title}\n\n${message}`, disable_web_page_preview: true }),
    }));
  }
  const res = await Promise.allSettled(jobs);
  let ok = false;
  for (const r of res) {
    if (r.status === 'fulfilled' && r.value.ok) { ok = true; continue; }
    const detail = r.status === 'rejected' ? String(r.reason) : `HTTP ${r.value.status} ${(await r.value.text().catch(() => '')).slice(0, 200)}`;
    console.log('Notification échouée :', detail);
  }
  if (ok) console.log('Notification envoyée :', title);
  return ok;
}
