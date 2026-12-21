// Lecture (en option) du code de vérification TEDO dans Gmail, via IMAP
// et un « mot de passe d'application » Google. Lecture seule : rien n'est
// supprimé, déplacé ni envoyé.
const { ImapFlow } = require('imapflow');
const { simpleParser } = require('mailparser');

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

function client(user, pass) {
  return new ImapFlow({
    host: 'imap.gmail.com', port: 993, secure: true,
    auth: { user, pass: String(pass).replace(/\s+/g, '') },
    logger: false,
  });
}

/** Vérifie juste que l'adresse + le mot de passe d'application fonctionnent. */
async function testGmail(user, pass) {
  const c = client(user, pass);
  await c.connect();
  await c.logout();
  return true;
}

/** Cherche le code à 6 chiffres dans un e-mail TEDO (expéditeur, objet ou texte). */
function extractCode(mail) {
  const from = (mail.from?.text || '').toLowerCase();
  const subject = mail.subject || '';
  const body = (mail.text || '') + ' ' + (mail.html ? String(mail.html).replace(/<[^>]+>/g, ' ') : '');
  const looksTedo = /tedo|spraachen/i.test(from + ' ' + subject + ' ' + body);
  if (!looksTedo) return null;
  const m = body.match(/code[^0-9]{0,120}?(\d{6})\b/i) || (subject + ' ' + body).match(/\b(\d{6})\b/);
  return m ? m[1] : null;
}

/**
 * Attend un e-mail TEDO arrivé après `since` et renvoie son code.
 * Regarde la boîte de réception ET les spams.
 */
async function waitForCode({ user, pass, since, timeoutMs = 90000, log = () => {}, shouldStop = () => false }) {
  const c = client(user, pass);
  await c.connect();
  log('Connecté à Gmail, j’attends l’e-mail de TEDO…');
  try {
    const boxes = ['INBOX'];
    try {
      const list = await c.list();
      const junk = list.find((b) => b.specialUse === '\\Junk');
      if (junk) boxes.push(junk.path);
    } catch {}
    const seen = new Set();
    const deadline = Date.now() + timeoutMs;
    while (Date.now() < deadline) {
      if (shouldStop()) return null;
      for (const box of boxes) {
        const lock = await c.getMailboxLock(box);
        try {
          const uids = await c.search({ since: new Date(since - 24 * 3600 * 1000) }, { uid: true });
          const recent = (uids || []).slice(-15).filter((u) => !seen.has(box + u));
          if (!recent.length) continue;
          for await (const msg of c.fetch(recent, { uid: true, internalDate: true, source: true }, { uid: true })) {
            seen.add(box + msg.uid);
            if (new Date(msg.internalDate).getTime() < since - 60 * 1000) continue; // ancien e-mail : ignoré
            const mail = await simpleParser(msg.source);
            const code = extractCode(mail);
            if (code) return code;
          }
        } finally {
          lock.release();
        }
      }
      await sleep(2500);
    }
    throw new Error('aucun e-mail de TEDO reçu dans le délai');
  } finally {
    await c.logout().catch(() => {});
  }
}

module.exports = { waitForCode, testGmail, extractCode };
