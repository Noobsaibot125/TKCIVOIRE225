import nodemailer from 'nodemailer';
import { config } from '../config.js';
import { HttpError } from '../utils/errors.js';

let transporter = null;
// Activé seulement si le serveur ET les identifiants sont renseignés
if (config.smtp.host && config.smtp.user && config.smtp.password) {
  transporter = nodemailer.createTransport({
    host: config.smtp.host,
    port: config.smtp.port,
    secure: config.smtp.port === 465,
    connectionTimeout: 10000,
    greetingTimeout: 10000,
    socketTimeout: 15000,
    auth: config.smtp.user ? { user: config.smtp.user, pass: config.smtp.password } : undefined,
  });
}

const hasHttpProvider = () => Boolean(config.smtp.brevoApiKey || config.smtp.resendApiKey);
export const mailEnabled = () => Boolean(hasHttpProvider() || transporter);

function parseSender(raw) {
  const m = String(raw || '').match(/^\s*"?([^"<]*?)"?\s*<([^>]+)>\s*$/);
  if (m) return { name: m[1].trim() || "Tekken Côte d'Ivoire", email: m[2].trim() };
  return { name: "Tekken Côte d'Ivoire", email: String(raw || '').trim() };
}

async function sendViaBrevo(to, subject, text, html) {
  const res = await fetch('https://api.brevo.com/v3/smtp/email', {
    method: 'POST',
    headers: {
      'api-key': config.smtp.brevoApiKey,
      'content-type': 'application/json',
      accept: 'application/json',
    },
    body: JSON.stringify({
      sender: parseSender(config.smtp.from),
      to: [{ email: to }],
      subject,
      textContent: text,
      htmlContent: html,
    }),
    signal: AbortSignal.timeout(15000),
  });
  if (!res.ok) {
    const body = await res.text().catch(() => '');
    throw new Error(`Brevo HTTP ${res.status}: ${body.slice(0, 300)}`);
  }
}

async function sendViaResend(to, subject, text, html) {
  const res = await fetch('https://api.resend.com/emails', {
    method: 'POST',
    headers: {
      authorization: `Bearer ${config.smtp.resendApiKey}`,
      'content-type': 'application/json',
    },
    body: JSON.stringify({
      from: config.smtp.from,
      to: [to],
      subject,
      text,
      html,
    }),
    signal: AbortSignal.timeout(15000),
  });
  if (!res.ok) {
    const body = await res.text().catch(() => '');
    throw new Error(`Resend HTTP ${res.status}: ${body.slice(0, 300)}`);
  }
}

/** Vérifie la connexion e-mail configurée. */
export async function verifySmtp() {
  if (hasHttpProvider()) return;
  if (!transporter) throw new Error('E-mail non configuré : renseigne BREVO_API_KEY, RESEND_API_KEY ou SMTP_* dans backend/.env.');
  await transporter.verify();
}

export function sendTestEmail(to) {
  const text = "Si tu lis ce message, l'envoi des codes de confirmation fonctionne.";
  return send(to, "Test d'envoi - Tekken Côte d'Ivoire", text, codeHtml('Test réussi ✔', text, '000000', 'Ce code est un exemple, il ne sert à rien.'));
}

/**
 * En développement sans fournisseur e-mail, les codes sont affichés dans la console du serveur
 * (et renvoyés à l'écran pour pouvoir tester). En production, un fournisseur est obligatoire.
 */
export const devCodesExposed = () => !mailEnabled() && !config.isProd;

async function send(to, subject, text, html) {
  if (!mailEnabled()) {
    if (config.isProd) throw new HttpError(503, "L'envoi d'e-mails n'est pas configuré sur le serveur. Contacte l'organisation.");
    console.info(`[e-mail non envoyé - SMTP absent] À : ${to} | ${subject}\n${text}\n`);
    return false;
  }
  try {
    if (config.smtp.brevoApiKey) {
      await sendViaBrevo(to, subject, text, html);
    } else if (config.smtp.resendApiKey) {
      await sendViaResend(to, subject, text, html);
    } else {
      await transporter.sendMail({ from: config.smtp.from, to, subject, text, html });
    }
  } catch (e) {
    console.error('[mail]', e.message);
    throw new HttpError(502, "L'e-mail n'a pas pu être envoyé. Vérifie l'adresse ou réessaie dans un instant.");
  }
  return true;
}

function codeHtml(title, intro, code, outro) {
  return `<div style="font-family:Arial,sans-serif;background:#090a0e;color:#f4f5f7;padding:28px">
  <div style="max-width:480px;margin:auto;background:#14161d;border:1px solid #2a2e39;border-radius:14px;padding:26px">
    <p style="color:#f0902a;font-size:12px;font-weight:bold;letter-spacing:.15em;margin:0">TEKKEN CÔTE D'IVOIRE</p>
    <h1 style="font-size:22px;margin:10px 0">${title}</h1>
    <p style="color:#c3c8d0">${intro}</p>
    <p style="font-size:34px;font-weight:bold;letter-spacing:10px;background:#12280e;border:1px solid #2f6a1f;color:#7de05c;text-align:center;border-radius:10px;padding:14px;margin:20px 0">${code}</p>
    <p style="color:#989eaa;font-size:13px">${outro}</p>
  </div></div>`;
}

export function sendSignupCode(to, code) {
  const intro = 'Voici ton code pour confirmer ton adresse e-mail et terminer ton inscription :';
  const outro = "Ce code est valable 15 minutes. Si tu n'es pas à l'origine de cette inscription, ignore ce message.";
  return send(
    to,
    `${code} est ton code de confirmation - Tekken Côte d'Ivoire`,
    `${intro}\n\n${code}\n\n${outro}`,
    codeHtml('Confirme ton inscription', intro, code, outro),
  );
}

export function sendResetCode(to, code) {
  const intro = 'Voici ton code pour choisir un nouveau mot de passe :';
  const outro = "Ce code est valable 15 minutes. Si tu n'as rien demandé, ignore ce message : ton mot de passe reste inchangé.";
  return send(
    to,
    `${code} est ton code de réinitialisation - Tekken Côte d'Ivoire`,
    `${intro}\n\n${code}\n\n${outro}`,
    codeHtml('Réinitialisation du mot de passe', intro, code, outro),
  );
}

export function sendStartggLinkCode(to, code, gamertag) {
  const intro = `Voici ton code pour confirmer la liaison du profil start.gg <b>${String(gamertag || '').replace(/[<>&"]/g, '')}</b> à ton compte :`;
  const outro = "Ce code est valable 15 minutes. Si tu n'es pas à l'origine de cette demande, change ton mot de passe et préviens l'organisation.";
  return send(
    to,
    `${code} est ton code de liaison start.gg - Tekken Côte d'Ivoire`,
    `${intro.replace(/<\/?b>/g, '')}\n\n${code}\n\n${outro}`,
    codeHtml('Liaison de ton profil start.gg', intro, code, outro),
  );
}
