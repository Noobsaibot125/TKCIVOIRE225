import { Router } from 'express';
import bcrypt from 'bcryptjs';
import rateLimit from 'express-rate-limit';
import { z } from 'zod';
import { config } from '../config.js';
import { query, one, tx, json } from '../db.js';
import { ah, badRequest, conflict, unauthorized, HttpError } from '../utils/errors.js';
import { sha256, randomToken, audit } from '../utils/misc.js';
import { createSession, requireAuth, SESSION_COOKIE } from '../middleware/auth.js';
import fs from 'node:fs';
import path from 'node:path';
import multer from 'multer';
import { optimizeUpload } from '../utils/images.js';
import { sendSignupCode, sendResetCode, devCodesExposed } from '../services/mailer.js';
import { generateCode, newSalt, hashCode, codeMatches, OTP_TTL_MINUTES, OTP_MAX_ATTEMPTS, OTP_RESEND_SECONDS } from '../services/otp.js';
import { normalizePhone } from '../utils/phone.js';

const router = Router();

const authLimiter = rateLimit({
  windowMs: 15 * 60 * 1000,
  limit: 30,
  standardHeaders: 'draft-7',
  legacyHeaders: false,
  message: { error: 'Trop de tentatives. Réessaie dans quelques minutes.' },
});

export const gamertagSchema = z
  .string()
  .trim()
  .min(2, 'Le gamertag doit contenir au moins 2 caractères.')
  .max(40, 'Le gamertag est trop long (40 caractères max).')
  .regex(/^[\p{L}\p{N} _.\-]+$/u, 'Caractères autorisés : lettres, chiffres, espace, « _ », « . » et « - ».');

const passwordSchema = z.string().min(8, 'Le mot de passe doit contenir au moins 8 caractères.').max(200);
const emailSchema = z.string().trim().toLowerCase().email('Adresse e-mail invalide.').max(190);
const codeSchema = z.string().trim().regex(/^\d{6}$/, 'Le code contient 6 chiffres.');
const yes = z.preprocess((v) => v === true || v === 'true' || v === 'on', z.boolean());

const registerSchema = z
  .object({
    email: emailSchema,
    password: passwordSchema,
    password_confirm: z.string(),
    gamertag: gamertagSchema,
    // "player" (gamer) ou "organizer" (organisateur de tournois)
    account_type: z.enum(['player', 'organizer']).default('player'),
    organization_name: z.string().trim().max(120).optional().or(z.literal('')),
    phone: z.string().trim().max(30).optional().or(z.literal('')),
    city: z.string().trim().max(80).optional().or(z.literal('')),
    commune: z.string().trim().max(80).optional().or(z.literal('')),
    privacy_accepted: yes.refine((v) => v === true, { message: 'Tu dois accepter la politique de confidentialité.' }),
  })
  .refine((d) => d.password === d.password_confirm, { path: ['password_confirm'], message: 'Les mots de passe ne correspondent pas.' })
  // Téléphone obligatoire pour tous ; ville et commune obligatoires pour les gamers
  .superRefine((d, ctx) => {
    if (!d.phone) ctx.addIssue({ path: ['phone'], code: 'custom', message: 'Le numéro de téléphone est obligatoire.' });
    else if (!normalizePhone(d.phone))
      ctx.addIssue({ path: ['phone'], code: 'custom', message: 'Numéro invalide : 10 chiffres (ex. 07 07 07 07 07) ou format international +XXX…' });
    if (d.account_type === 'player') {
      if (!d.city || d.city.length < 2) ctx.addIssue({ path: ['city'], code: 'custom', message: 'Choisis ta ville.' });
      if (!d.commune || d.commune.length < 2) ctx.addIssue({ path: ['commune'], code: 'custom', message: 'Indique ta commune.' });
    }
  });

/**
 * Pseudo déjà pris par un VRAI compte ? Les profils importés de start.gg (non réclamés) ne bloquent pas :
 * le joueur qui s'inscrit prend le pseudo, le profil importé est renommé (voir releaseImportedGamertag).
 */
export async function gamertagTaken(gamertag, exceptUserId = null) {
  const row = await one(
    "SELECT p.user_id FROM profiles p JOIN users u ON u.id = p.user_id AND u.status <> 'unclaimed' WHERE p.gamertag = ? AND p.user_id <> ?",
    [gamertag, exceptUserId || 0],
  );
  return Boolean(row);
}

/**
 * Libère un pseudo occupé par un profil importé : il devient « Pseudo (start.gg) ».
 * Ses résultats restent intacts ; le joueur les récupère en reliant son compte start.gg (fusion).
 * @returns le profil importé renommé ({ user_id, gamertag, tournaments }) ou null
 */
export async function releaseImportedGamertag(gamertag, conn = null) {
  const run = async (sql, params) => (conn ? (await conn.query(sql, params))[0] : query(sql, params));
  const [ghost] = await run(
    "SELECT p.user_id FROM profiles p JOIN users u ON u.id = p.user_id AND u.status = 'unclaimed' WHERE p.gamertag = ? LIMIT 1",
    [gamertag],
  );
  if (!ghost) return null;
  const base = `${String(gamertag).slice(0, 29)} (start.gg)`;
  let tag = base;
  for (let i = 2; (await run('SELECT user_id FROM profiles WHERE gamertag = ?', [tag])).length; i++) tag = `${String(gamertag).slice(0, 25)} (start.gg ${i})`;
  await run('UPDATE profiles SET gamertag = ? WHERE user_id = ?', [tag, ghost.user_id]);
  const [n] = await run('SELECT COUNT(*) AS n FROM tournament_results WHERE user_id = ?', [ghost.user_id]);
  return { user_id: ghost.user_id, gamertag: tag, tournaments: Number(n.n) };
}

async function meResponse(userId) {
  const u = await one(
    `SELECT u.id, u.email, u.role, u.permissions, u.created_at, p.gamertag, p.display_name, p.avatar_url, p.main_character, p.city, p.commune, p.organization_name,
            p.phone, p.discord, p.notification_prefs
       FROM users u JOIN profiles p ON p.user_id = u.id WHERE u.id = ?`,
    [userId],
  );
  if (!u) return null;
  const unread = await one('SELECT COUNT(*) AS n FROM user_notifications WHERE user_id = ? AND read_at IS NULL', [userId]);
  const sgg = await one(
    "SELECT display_name FROM external_accounts WHERE user_id = ? AND provider = 'startgg' AND (external_player_id IS NOT NULL OR external_user_id IS NOT NULL)",
    [userId],
  );
  return {
    ...u,
    permissions: json(u.permissions, {}) || {},
    notification_prefs: { reminders: true, announcements: true, changes: true, ...(json(u.notification_prefs, {}) || {}) },
    unread_notifications: Number(unread.n),
    startgg_linked: Boolean(sgg),
    startgg_name: sgg?.display_name || null,
  };
}

// ---------- Photo de profil (5 Mo max) ----------

const avatarDir = path.join(config.uploadDir, 'avatars');
fs.mkdirSync(avatarDir, { recursive: true });
const AVATAR_TYPES = { 'image/jpeg': '.jpg', 'image/png': '.png', 'image/webp': '.webp' };
export const avatarUpload = multer({
  storage: multer.diskStorage({
    destination: avatarDir,
    filename: (req, file, cb) => cb(null, `${Date.now()}-${randomToken(10)}${AVATAR_TYPES[file.mimetype] || '.img'}`),
  }),
  limits: { fileSize: 5 * 1024 * 1024, files: 1 },
  fileFilter: (req, file, cb) =>
    AVATAR_TYPES[file.mimetype] ? cb(null, true) : cb(badRequest('Photo : formats acceptés JPG, PNG ou WebP.', { avatar: 'Format non accepté' })),
});

/** Multer avec message d'erreur clair pour une photo trop lourde. */
const withAvatar = (req, res, next) =>
  avatarUpload.single('avatar')(req, res, (err) => {
    if (err?.code === 'LIMIT_FILE_SIZE') return next(badRequest('La photo dépasse 5 Mo.', { avatar: 'Photo trop lourde (5 Mo max)' }));
    next(err);
  });

export function removeUpload(url) {
  if (!url || !url.startsWith('/uploads/')) return;
  fs.unlink(path.join(config.uploadDir, url.slice('/uploads/'.length)), () => {});
}

// ---------- Inscription en 2 étapes : formulaire → code à 6 chiffres par e-mail ----------

async function sendSignup(email, { pendingId } = {}) {
  const code = generateCode();
  const salt = newSalt();
  await query(
    `UPDATE pending_signups SET code_hash = ?, code_salt = ?, attempts = 0, last_sent_at = UTC_TIMESTAMP(),
        expires_at = UTC_TIMESTAMP() + INTERVAL ? MINUTE WHERE id = ?`,
    [hashCode(code, salt), salt, OTP_TTL_MINUTES, pendingId],
  );
  await sendSignupCode(email, code);
  return devCodesExposed() ? code : undefined;
}

router.post(
  '/register',
  authLimiter,
  withAvatar,
  optimizeUpload('avatar'),
  ah(async (req, res) => {
    let data;
    try {
      data = registerSchema.parse(req.body);
      // Une adresse e-mail = un seul compte, quel que soit son type (gamer ou organisateur)
      if (await one('SELECT id FROM users WHERE email = ?', [data.email])) {
        throw conflict('Un compte (gamer ou organisateur) existe déjà avec cette adresse e-mail. Connecte-toi ou réinitialise ton mot de passe.');
      }
      if (await gamertagTaken(data.gamertag)) {
        throw badRequest('Ce pseudo est déjà utilisé.', { gamertag: 'Ce pseudo est déjà utilisé.' });
      }
      const other = await one(
        "SELECT id FROM pending_signups WHERE email <> ? AND expires_at > UTC_TIMESTAMP() AND JSON_UNQUOTE(JSON_EXTRACT(payload, '$.gamertag')) = ?",
        [data.email, data.gamertag],
      );
      if (other) throw badRequest('Ce pseudo est en cours de réservation par une autre inscription.', { gamertag: 'Ce pseudo est déjà pris.' });
    } catch (e) {
      if (req.file) fs.unlink(req.file.path, () => {});
      throw e;
    }
    const previous = await one('SELECT id, payload, last_sent_at FROM pending_signups WHERE email = ?', [data.email]);
    if (previous && Date.now() - new Date(previous.last_sent_at).getTime() < OTP_RESEND_SECONDS * 1000) {
      if (req.file) fs.unlink(req.file.path, () => {});
      throw new HttpError(429, 'Un code vient d’être envoyé à cette adresse. Patiente une minute avant de recommencer.');
    }
    if (previous) removeUpload(json(previous.payload, {}).avatar_url);

    const payload = {
      password_hash: await bcrypt.hash(data.password, 12),
      gamertag: data.gamertag,
      account_type: data.account_type,
      organization_name: data.account_type === 'organizer' ? data.organization_name || null : null,
      avatar_url: req.file ? `/uploads/avatars/${req.file.filename}` : null,
      phone: normalizePhone(data.phone),
      city: data.account_type === 'player' ? data.city : null,
      commune: data.account_type === 'player' ? data.commune : null,
    };
    await query(
      `INSERT INTO pending_signups (email, payload, code_hash, code_salt, expires_at) VALUES (?, ?, '', '', UTC_TIMESTAMP())
       ON DUPLICATE KEY UPDATE payload = VALUES(payload)`,
      [data.email, JSON.stringify(payload)],
    );
    const row = await one('SELECT id FROM pending_signups WHERE email = ?', [data.email]);
    const devCode = await sendSignup(data.email, { pendingId: row.id });
    res.status(202).json({
      pending: true,
      email: data.email,
      expires_in_minutes: OTP_TTL_MINUTES,
      message: `Un code à 6 chiffres a été envoyé à ${data.email}.`,
      ...(devCode ? { dev_code: devCode } : {}),
    });
  }),
);

router.post(
  '/register/resend',
  authLimiter,
  ah(async (req, res) => {
    const { email } = z.object({ email: emailSchema }).parse(req.body);
    const row = await one('SELECT id, last_sent_at FROM pending_signups WHERE email = ?', [email]);
    if (!row) throw badRequest('Aucune inscription en attente pour cette adresse. Recommence l’inscription.');
    const wait = OTP_RESEND_SECONDS - Math.floor((Date.now() - new Date(row.last_sent_at).getTime()) / 1000);
    if (wait > 0) throw new HttpError(429, `Patiente encore ${wait} s avant de redemander un code.`);
    const devCode = await sendSignup(email, { pendingId: row.id });
    res.json({ ok: true, message: 'Nouveau code envoyé.', ...(devCode ? { dev_code: devCode } : {}) });
  }),
);

router.post(
  '/register/verify',
  authLimiter,
  ah(async (req, res) => {
    const { email, code } = z.object({ email: emailSchema, code: codeSchema }).parse(req.body);
    const row = await one('SELECT * FROM pending_signups WHERE email = ?', [email]);
    if (!row || new Date(row.expires_at) < new Date()) {
      throw badRequest('Code expiré. Demande un nouveau code.', { code: 'Code expiré' });
    }
    if (row.attempts >= OTP_MAX_ATTEMPTS) throw badRequest('Trop de tentatives. Demande un nouveau code.', { code: 'Trop de tentatives' });
    if (!codeMatches(code, row.code_salt, row.code_hash)) {
      await query('UPDATE pending_signups SET attempts = attempts + 1 WHERE id = ?', [row.id]);
      const left = OTP_MAX_ATTEMPTS - row.attempts - 1;
      throw badRequest(left > 0 ? `Code incorrect. Encore ${left} essai(s).` : 'Code incorrect. Demande un nouveau code.', { code: 'Code incorrect' });
    }
    const p = json(row.payload, {});
    if (await one('SELECT id FROM users WHERE email = ?', [email])) throw conflict('Un compte existe déjà avec cette adresse e-mail.');
    if (await gamertagTaken(p.gamertag)) throw conflict('Ce pseudo a été pris entre-temps. Recommence l’inscription avec un autre pseudo.');
    const isOrganizer = p.account_type === 'organizer';
    const userId = await tx(async (conn) => {
      // Seuls deux types de compte sont possibles à l'inscription : joueur ou organisateur.
      // Le rôle administrateur n'est JAMAIS attribuable depuis le client.
      const [r] = await conn.query('INSERT INTO users (email, password_hash, role, permissions) VALUES (?,?,?,?)', [
        email,
        p.password_hash,
        isOrganizer ? 'organizer' : 'player',
        isOrganizer ? JSON.stringify({ create_tournaments: true, enter_results: true, send_notifications: true }) : null,
      ]);
      // Pseudo porté par un profil importé de start.gg : il est renommé « Pseudo (start.gg) »
      await releaseImportedGamertag(p.gamertag, conn);
      await conn.query('INSERT INTO profiles (user_id, gamertag, avatar_url, organization_name, phone, city, commune, notification_prefs) VALUES (?,?,?,?,?,?,?,?)', [
        r.insertId,
        p.gamertag,
        p.avatar_url || null,
        p.organization_name || null,
        p.phone || null,
        p.city || null,
        p.commune || null,
        JSON.stringify({ reminders: true, announcements: true, changes: true }),
      ]);
      await conn.query('DELETE FROM pending_signups WHERE id = ?', [row.id]);
      return r.insertId;
    });
    await audit({ ip: req.ip, user: { id: userId } }, isOrganizer ? 'user.organizer_signup' : 'user.signup', 'user', userId);
    await createSession(res, req, userId);
    res.status(201).json({ user: await meResponse(userId) });
  }),
);

router.post(
  '/login',
  authLimiter,
  ah(async (req, res) => {
    const { email, password } = z
      .object({ email: z.string().trim().toLowerCase().min(1, 'E-mail requis.'), password: z.string().min(1, 'Mot de passe requis.') })
      .parse(req.body);
    const user = await one('SELECT id, password_hash, status FROM users WHERE email = ?', [email]);
    const ok = user && (await bcrypt.compare(password, user.password_hash));
    if (!ok) throw unauthorized('E-mail ou mot de passe incorrect.');
    if (user.status !== 'active') throw unauthorized("Ce compte est suspendu. Contacte l'organisation.");
    await createSession(res, req, user.id);
    res.json({ user: await meResponse(user.id) });
  }),
);

router.post(
  '/logout',
  ah(async (req, res) => {
    const token = req.cookies?.[SESSION_COOKIE];
    if (token) await query('UPDATE sessions SET revoked_at = UTC_TIMESTAMP() WHERE token_hash = ?', [sha256(token)]);
    res.clearCookie(SESSION_COOKIE, { path: '/' });
    res.json({ ok: true });
  }),
);

/** Déconnecte toutes les autres sessions (autres appareils). */
router.post(
  '/logout-others',
  requireAuth,
  ah(async (req, res) => {
    const r = await query('UPDATE sessions SET revoked_at = UTC_TIMESTAMP() WHERE user_id = ? AND id <> ? AND revoked_at IS NULL', [
      req.user.id,
      req.user.sessionId,
    ]);
    res.json({ ok: true, revoked: r.affectedRows });
  }),
);

router.get(
  '/sessions',
  requireAuth,
  ah(async (req, res) => {
    const rows = await query(
      'SELECT id, user_agent, created_at, last_seen_at FROM sessions WHERE user_id = ? AND revoked_at IS NULL AND expires_at > UTC_TIMESTAMP() ORDER BY last_seen_at DESC',
      [req.user.id],
    );
    res.json({ sessions: rows.map((s) => ({ ...s, current: s.id === req.user.sessionId })) });
  }),
);

router.get(
  '/me',
  ah(async (req, res) => {
    if (!req.user) return res.json({ user: null });
    res.json({ user: await meResponse(req.user.id) });
  }),
);

router.post(
  '/change-password',
  requireAuth,
  ah(async (req, res) => {
    const { current_password, new_password } = z.object({ current_password: z.string().min(1), new_password: passwordSchema }).parse(req.body);
    const u = await one('SELECT password_hash FROM users WHERE id = ?', [req.user.id]);
    if (!(await bcrypt.compare(current_password, u.password_hash))) {
      throw badRequest('Mot de passe actuel incorrect.', { current_password: 'Mot de passe actuel incorrect.' });
    }
    await query('UPDATE users SET password_hash = ? WHERE id = ?', [await bcrypt.hash(new_password, 12), req.user.id]);
    await query('UPDATE sessions SET revoked_at = UTC_TIMESTAMP() WHERE user_id = ? AND id <> ? AND revoked_at IS NULL', [
      req.user.id,
      req.user.sessionId,
    ]);
    await audit(req, 'user.password_changed', 'user', req.user.id);
    res.json({ ok: true });
  }),
);

export async function createResetLink(userId, createdBy = null) {
  const token = randomToken(32);
  await query("INSERT INTO password_resets (user_id, kind, token_hash, created_by, expires_at) VALUES (?,'link',?,?, UTC_TIMESTAMP() + INTERVAL 1 HOUR)", [
    userId,
    sha256(token),
    createdBy,
  ]);
  return `${config.appUrl}/reinitialiser?token=${token}`;
}

// ---------- Mot de passe oublié : code à 6 chiffres par e-mail ----------

router.post(
  '/forgot',
  authLimiter,
  ah(async (req, res) => {
    const { email } = z.object({ email: emailSchema }).parse(req.body);
    // Adresse inconnue : on le dit clairement (choix de l'organisation, plutôt qu'une réponse neutre)
    const account = await one("SELECT id, status FROM users WHERE email = ? AND status <> 'unclaimed'", [email]);
    if (!account || account.status === 'deleted') {
      throw badRequest("Aucun compte n'existe avec cette adresse e-mail. Vérifie l'adresse ou crée un compte.", {
        email: "Aucun compte n'existe avec cette adresse e-mail.",
      });
    }
    if (account.status !== 'active') throw badRequest('Ce compte est suspendu. Contacte un administrateur.', { email: 'Compte suspendu.' });
    const user = account;
    let devCode;
    if (user) {
      const last = await one("SELECT created_at FROM password_resets WHERE user_id = ? AND kind = 'code' ORDER BY id DESC LIMIT 1", [user.id]);
      if (!last || Date.now() - new Date(last.created_at).getTime() >= OTP_RESEND_SECONDS * 1000) {
        // un seul code valide à la fois
        await query("UPDATE password_resets SET used_at = UTC_TIMESTAMP() WHERE user_id = ? AND kind = 'code' AND used_at IS NULL", [user.id]);
        const code = generateCode();
        const salt = newSalt();
        await query(
          "INSERT INTO password_resets (user_id, kind, token_hash, code_salt, expires_at) VALUES (?, 'code', ?, ?, UTC_TIMESTAMP() + INTERVAL ? MINUTE)",
          [user.id, hashCode(code, salt), salt, OTP_TTL_MINUTES],
        );
        await sendResetCode(email, code);
        if (devCodesExposed()) devCode = code;
      }
    }
    res.json({
      ok: true,
      message: `Un code à 6 chiffres vient d'être envoyé (valable ${OTP_TTL_MINUTES} min).`,
      ...(devCode ? { dev_code: devCode } : {}),
    });
  }),
);

const resetSchema = z
  .object({
    token: z.string().min(10).optional(),
    email: emailSchema.optional(),
    code: codeSchema.optional(),
    password: passwordSchema,
    password_confirm: z.string(),
  })
  .refine((d) => d.password === d.password_confirm, { path: ['password_confirm'], message: 'Les mots de passe ne correspondent pas.' })
  .refine((d) => d.token || (d.email && d.code), { path: ['code'], message: 'Saisis le code reçu par e-mail.' });

/** Vérifie le code de réinitialisation reçu par e-mail (chaque erreur compte comme un essai). */
async function checkResetCode(email, code) {
  const user = await one("SELECT id FROM users WHERE email = ? AND status = 'active'", [email]);
  const row = user
    ? await one("SELECT * FROM password_resets WHERE user_id = ? AND kind = 'code' AND used_at IS NULL AND expires_at > UTC_TIMESTAMP() ORDER BY id DESC LIMIT 1", [user.id])
    : null;
  if (!row) throw badRequest('Code expiré ou invalide. Demande un nouveau code.', { code: 'Code expiré' });
  if (row.attempts >= OTP_MAX_ATTEMPTS) throw badRequest('Trop de tentatives. Demande un nouveau code.', { code: 'Trop de tentatives' });
  if (!codeMatches(code, row.code_salt, row.token_hash)) {
    await query('UPDATE password_resets SET attempts = attempts + 1 WHERE id = ?', [row.id]);
    const left = OTP_MAX_ATTEMPTS - row.attempts - 1;
    throw badRequest(left > 0 ? `Code incorrect. Encore ${left} essai(s).` : 'Code incorrect. Demande un nouveau code.', { code: 'Code incorrect' });
  }
  return row;
}

// Étape 1 : le code est-il bon ? (ne change rien ; le mot de passe est choisi à l'étape 2)
router.post(
  '/reset/verify',
  authLimiter,
  ah(async (req, res) => {
    const d = z.object({ email: emailSchema, code: codeSchema }).parse(req.body);
    await checkResetCode(d.email, d.code);
    res.json({ ok: true });
  }),
);

router.post(
  '/reset',
  authLimiter,
  ah(async (req, res) => {
    const d = resetSchema.parse(req.body);
    let row;
    if (d.token) {
      // lien généré par un administrateur
      row = await one("SELECT * FROM password_resets WHERE kind = 'link' AND token_hash = ? AND used_at IS NULL AND expires_at > UTC_TIMESTAMP()", [sha256(d.token)]);
      if (!row) throw badRequest('Lien invalide ou expiré. Refais une demande de réinitialisation.');
    } else {
      row = await checkResetCode(d.email, d.code);
    }
    await query('UPDATE users SET password_hash = ? WHERE id = ?', [await bcrypt.hash(d.password, 12), row.user_id]);
    await query('UPDATE password_resets SET used_at = UTC_TIMESTAMP() WHERE id = ?', [row.id]);
    await query('UPDATE sessions SET revoked_at = UTC_TIMESTAMP() WHERE user_id = ? AND revoked_at IS NULL', [row.user_id]);
    await audit({ ip: req.ip, user: { id: row.user_id } }, 'user.password_reset', 'user', row.user_id, { method: d.token ? 'lien admin' : 'code e-mail' });
    res.json({ ok: true });
  }),
);

export { meResponse };
export default router;
