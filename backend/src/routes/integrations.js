// Comptes start.gg / Challonge liés (joueurs et organisateurs) + réclamation des profils importés.
import { Router } from 'express';
import { z } from 'zod';
import { config } from '../config.js';
import { query, one } from '../db.js';
import { ah, badRequest, conflict, notFound } from '../utils/errors.js';
import { audit, randomToken } from '../utils/misc.js';
import { encrypt } from '../utils/crypto.js';
import { requireAuth } from '../middleware/auth.js';
import * as startgg from '../integrations/startgg.js';
import * as challonge from '../integrations/challonge.js';
import crypto from 'node:crypto';
import bcrypt from 'bcryptjs';
import rateLimit from 'express-rate-limit';
import { OTP_MAX_ATTEMPTS, OTP_RESEND_SECONDS, OTP_TTL_MINUTES, codeMatches, generateCode, hashCode, newSalt } from '../services/otp.js';
import { devCodesExposed, sendStartggLinkCode } from '../services/mailer.js';
import { approveClaim, claimByStartggPlayer, getAccount, redirectUri, saveStartggAccount, syncAll } from '../services/importer.js';
import { discoverForUser } from '../services/discovery.js';

const router = Router();
// Liaison start.gg des gamers : mot de passe puis code reçu par e-mail
const confirmLimiter = rateLimit({
  windowMs: 15 * 60 * 1000,
  limit: 20,
  standardHeaders: 'draft-7',
  legacyHeaders: false,
  message: { error: 'Trop de tentatives. Réessaie dans quelques minutes.' },
});
/** j***@gmail.com : indique où chercher le code sans afficher l'adresse complète. */
function maskEmail(email) {
  const [u, d] = String(email || '').split('@');
  if (!d) return '';
  return `${u.slice(0, 1)}${'*'.repeat(Math.max(2, Math.min(u.length - 1, 6)))}@${d}`;
}
const STATE_COOKIE = 'tci_oauth_state';

// Code court, facile à recopier, sans caractères ambigus (0/O, 1/I)
const CODE_CHARS = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
function newVerifyCode() {
  let s = '';
  for (let i = 0; i < 6; i++) s += CODE_CHARS[crypto.randomInt(0, CODE_CHARS.length)];
  return `TCI-${s}`;
}

// ---------- État des intégrations et comptes liés ----------

router.get(
  '/status',
  requireAuth,
  ah(async (req, res) => {
    const accounts = await query('SELECT provider, slug, display_name, external_player_id, created_at FROM external_accounts WHERE user_id = ?', [req.user.id]);
    // Chaque demande start.gg en attente reçoit un code à coller dans la bio start.gg
    const missing = await query("SELECT id FROM identity_claims WHERE user_id = ? AND provider = 'startgg' AND status = 'pending' AND verify_code IS NULL", [
      req.user.id,
    ]);
    for (const m of missing) await query('UPDATE identity_claims SET verify_code = ? WHERE id = ?', [newVerifyCode(), m.id]);
    const claims = await query(
      `SELECT id, provider, profile_ref, status, method, created_at, reviewed_at,
              IF(status = 'pending', verify_code, NULL) AS verify_code,
              (status = 'pending' AND otp_hash IS NOT NULL AND otp_expires_at > UTC_TIMESTAMP()) AS otp_pending
         FROM identity_claims WHERE user_id = ? ORDER BY id DESC LIMIT 20`,
      [req.user.id],
    );
    res.json({
      startgg: { oauth: startgg.startggOAuthEnabled(), link_import: startgg.startggTokenAvailable() },
      challonge: { link_import: challonge.challongeKeyAvailable() },
      storage_ready: Boolean(config.integrations.secret),
      accounts: accounts.map((a) => ({ ...a, connected: true })),
      claims: claims.map((c) => ({ ...c, otp_pending: Boolean(c.otp_pending) })),
      email_hint: maskEmail(req.user.email),
    });
  }),
);

// ---------- OAuth start.gg ----------

router.get(
  '/startgg/connect',
  requireAuth,
  ah(async (req, res) => {
    if (!startgg.startggOAuthEnabled()) throw badRequest("La connexion start.gg n'est pas configurée sur le serveur (STARTGG_CLIENT_ID / STARTGG_CLIENT_SECRET).");
    const back = /^\/[a-z0-9/_?=&-]*$/i.test(String(req.query.back || '')) ? String(req.query.back) : '/profil?onglet=comptes';
    const state = randomToken(24);
    res.cookie(STATE_COOKIE, JSON.stringify({ state, back, uid: req.user.id }), {
      httpOnly: true, secure: config.isProd, sameSite: 'lax', maxAge: 10 * 60 * 1000, path: '/api/integrations',
    });
    res.redirect(startgg.authorizeUrl(state, redirectUri()));
  }),
);

router.get(
  '/startgg/callback',
  ah(async (req, res) => {
    let saved = {};
    try {
      saved = JSON.parse(req.cookies?.[STATE_COOKIE] || '{}');
    } catch {
      /* état invalide */
    }
    res.clearCookie(STATE_COOKIE, { path: '/api/integrations' });
    const back = saved.back || '/profil?onglet=comptes';
    const fail = (msg) => res.redirect(`${config.appUrl}${back}${back.includes('?') ? '&' : '?'}startgg=erreur&message=${encodeURIComponent(msg)}`);
    if (!req.user || req.user.id !== saved.uid) return fail('Session expirée, reconnecte-toi puis réessaie.');
    if (!req.query.code || !saved.state || req.query.state !== saved.state) return fail('Connexion start.gg annulée ou invalide.');
    try {
      const tokens = await startgg.exchangeCode(String(req.query.code), redirectUri());
      const me = await startgg.getCurrentUser(tokens.accessToken);
      const other = me.playerId && (await one("SELECT user_id FROM external_accounts WHERE provider = 'startgg' AND external_player_id = ? AND user_id <> ?", [me.playerId, req.user.id]));
      if (other) return fail('Ce compte start.gg est déjà lié à un autre compte Tekken CI.');
      await saveStartggAccount(req.user.id, tokens, me);
      // Organisateur : la liaison sert uniquement à publier ses tournois, jamais à lui rattacher des résultats de joueur
      const merged = req.user.role === 'organizer' ? 0 : await claimByStartggPlayer(req.user.id, me.playerId, req);
      if (req.user.role === 'organizer') await discoverForUser(req.user.id).catch(() => {});
      await audit(req, 'account.startgg_linked', 'user', req.user.id, { slug: me.slug, merged });
      res.redirect(`${config.appUrl}${back}${back.includes('?') ? '&' : '?'}startgg=ok${merged ? '&recupere=1' : ''}`);
    } catch (e) {
      fail(e.message);
    }
  }),
);

router.delete(
  '/accounts/:provider',
  requireAuth,
  ah(async (req, res) => {
    const provider = z.enum(['startgg', 'challonge']).parse(req.params.provider);
    await query('DELETE FROM external_accounts WHERE user_id = ? AND provider = ?', [req.user.id, provider]);
    await audit(req, `account.${provider}_unlinked`, 'user', req.user.id);
    res.json({ ok: true });
  }),
);

// ---------- Clé API Challonge personnelle (organisateurs) ----------

router.put(
  '/challonge/key',
  requireAuth,
  ah(async (req, res) => {
    const { api_key } = z.object({ api_key: z.string().trim().min(20, 'Clé API invalide.').max(80) }).parse(req.body);
    // Vérifie la clé en listant les tournois du compte
    const list = await challonge.listMyTournaments(api_key);
    await query(
      `INSERT INTO external_accounts (user_id, provider, api_key, display_name) VALUES (?, 'challonge', ?, ?)
       ON DUPLICATE KEY UPDATE api_key = VALUES(api_key), display_name = VALUES(display_name)`,
      [req.user.id, encrypt(api_key), 'Compte Challonge'],
    );
    await audit(req, 'account.challonge_linked', 'user', req.user.id);
    // Ses tournois Tekken Challonge sont publiés automatiquement
    const found = ['organizer', 'admin'].includes(req.user.role) ? (await discoverForUser(req.user.id).catch(() => ({ imported: [] }))).imported : [];
    res.json({ ok: true, tournaments: list.length, discovered: found.filter((d) => !d.error).length });
  }),
);

// ---------- Réclamer / lier un profil start.gg ou Challonge (joueur) ----------

/** Accepte « https://www.start.gg/user/abc123 », « start.gg/user/abc123 » ou « abc123 ». */
async function lookupStartggProfile(reference) {
  const raw = String(reference || '').trim();
  const slug = startgg.parseStartggUserUrl(raw) || (/^[a-z0-9]{6,12}$/i.test(raw) ? `user/${raw.toLowerCase()}` : null);
  if (!slug) {
    throw badRequest('Colle le lien de ton profil start.gg (ex. https://www.start.gg/user/1a2b3c4d).', { reference: 'Lien de profil invalide' });
  }
  let u;
  try {
    u = await startgg.getUserBySlug(slug);
  } catch (e) {
    if (e.status === 404) throw badRequest("Ce profil start.gg n'existe pas. Vérifie le lien.", { reference: 'Profil introuvable' });
    throw e;
  }
  if (!u.playerId) throw badRequest("Ce profil start.gg n'a pas de joueur associé.", { reference: 'Profil sans joueur' });
  return { ...u, slug };
}

// Aperçu : affiche le gamertag trouvé avant d'envoyer la demande
router.get(
  '/startgg/profile',
  requireAuth,
  ah(async (req, res) => {
    const u = await lookupStartggProfile(req.query.ref);
    if (req.user.role === 'organizer') {
      const acc = await one("SELECT user_id FROM external_accounts WHERE provider = 'startgg' AND external_player_id = ? ORDER BY user_id = ? DESC LIMIT 1", [
        String(u.playerId),
        req.user.id,
      ]);
      return res.json({ gamertag: u.gamerTag, slug: u.slug, url: `https://www.start.gg/${u.slug}`, status: !acc ? 'free' : acc.user_id === req.user.id ? 'mine' : 'taken' });
    }
    const linked = await one(
      "SELECT i.user_id, u.status FROM external_identities i JOIN users u ON u.id = i.user_id WHERE i.provider = 'startgg' AND i.external_key = ?",
      [`player:${u.playerId}`],
    );
    res.json({
      gamertag: u.gamerTag,
      slug: u.slug,
      url: `https://www.start.gg/${u.slug}`,
      status: !linked ? 'free' : linked.user_id === req.user.id ? 'mine' : linked.status === 'unclaimed' ? 'imported' : 'taken',
    });
  }),
);

router.post(
  '/claims',
  requireAuth,
  ah(async (req, res) => {
    const { provider, reference } = z
      .object({ provider: z.enum(['startgg', 'challonge']), reference: z.string().trim().min(2, 'Renseigne ton profil ou ton pseudo.').max(255) })
      .parse(req.body);
    let keys;
    let found = null;
    if (provider === 'startgg') {
      found = await lookupStartggProfile(reference);
      keys = [`player:${found.playerId}`];
    } else {
      // pseudo Challonge ou nom affiché dans le tableau
      keys = [`user:${reference.toLowerCase()}`, `name:${reference.toLowerCase()}`];
    }
    const target = await one(
      `SELECT i.user_id, i.external_key, u.status FROM external_identities i JOIN users u ON u.id = i.user_id
        WHERE i.provider = ? AND i.external_key IN (?) ORDER BY i.external_key LIMIT 1`,
      [provider, keys],
    );
    if (req.user.role === 'organizer' && provider === 'startgg') {
      // Organisateur : seul un autre compte relié au même profil start.gg bloque (les résultats de joueur ne le concernent pas)
      const acc = await one("SELECT user_id FROM external_accounts WHERE provider = 'startgg' AND external_player_id = ?", [String(found.playerId)]);
      if (acc?.user_id === req.user.id) throw conflict('Ce profil est déjà lié à ton compte.');
      if (acc) throw conflict('Ce profil start.gg est déjà relié à un autre compte. Contacte un administrateur.');
    } else {
    if (target?.user_id === req.user.id) throw conflict('Ce profil est déjà lié à ton compte.');
    if (target && target.status !== 'unclaimed') throw conflict('Ce profil est déjà lié à un autre compte. Contacte un administrateur.');
    }
    if (!target && provider === 'challonge') {
      throw notFound("Aucun résultat Challonge importé ne correspond à ce nom pour l'instant. Réessaie après ton premier tournoi Challonge.");
    }
    // Liaison possible même sans résultat importé : les inscriptions et résultats futurs seront reconnus
    const key = target?.external_key || keys[0];
    if (await one("SELECT id FROM identity_claims WHERE user_id = ? AND provider = ? AND external_key = ? AND status = 'pending'", [req.user.id, provider, key])) {
      throw conflict('Ta demande est déjà en attente de validation.');
    }
    const code = provider === 'startgg' ? newVerifyCode() : null;
    const r = await query('INSERT INTO identity_claims (user_id, provider, external_key, profile_ref, verify_code, target_user_id) VALUES (?,?,?,?,?,?)', [
      req.user.id, provider, key, found ? `https://www.start.gg/${found.slug}` : reference, code, req.user.role === 'organizer' ? null : target?.user_id || null,
    ]);
    await audit(req, 'player.claim_requested', 'identity_claim', r.insertId, { provider, reference, gamertag: found?.gamerTag });
    res.status(201).json({
      ok: true,
      id: r.insertId,
      verify_code: code,
      gamertag: found?.gamerTag,
      method: provider === 'startgg' ? 'password_otp' : 'admin',
      message: !code
        ? "Demande envoyée : un administrateur va vérifier qu'il s'agit bien de toi."
        : `Profil ${found.gamerTag} trouvé. Confirme avec ton mot de passe puis le code reçu par e-mail.`,
    });
  }),
);

// ---------- Vérification instantanée : le code est-il dans la bio du profil start.gg ? ----------
router.post(
  '/claims/:id/verify',
  requireAuth,
  ah(async (req, res) => {
    const c = await one("SELECT * FROM identity_claims WHERE id = ? AND user_id = ? AND provider = 'startgg'", [req.params.id, req.user.id]);
    if (!c) throw notFound('Demande introuvable.');
    if (c.status === 'approved') return res.json({ ok: true, already: true });
    if (c.status !== 'pending' || !c.verify_code) throw conflict('Cette demande ne peut plus être vérifiée. Refais une demande de liaison.');
    const slug = /start\.gg\/(user\/[a-z0-9]+)/i.exec(c.profile_ref || '')?.[1];
    if (!slug) throw badRequest('Lien de profil start.gg invalide. Refais une demande de liaison.');
    const { bio, playerId } = await startgg.getUserBio(slug);
    if (!playerId || `player:${playerId}` !== c.external_key) throw conflict('Ce profil start.gg ne correspond plus à la demande. Refais une demande.');
    if (!bio.toUpperCase().includes(c.verify_code.toUpperCase())) {
      throw badRequest(
        `Le code ${c.verify_code} n'apparaît pas encore dans ta bio start.gg. Vérifie que tu as bien enregistré ton profil sur start.gg, puis réessaie (la mise à jour peut prendre quelques secondes).`,
        { verify: 'Code introuvable' },
      );
    }
    const { gamerTag, userId: startggUserId, country } = await startgg.getUserBySlug(slug).catch(() => ({}));
    await approveClaim({ ...c, gamertag: gamerTag, startgg_user_id: startggUserId, country }, req, 'bio_code');
    // Organisateur : ses tournois start.gg sont recherchés et publiés tout de suite
    let discovered = [];
    if (['organizer', 'admin'].includes(req.user.role)) {
      discovered = (await discoverForUser(req.user.id).catch((e) => ({ imported: [], error: e.message }))).imported;
    }
    // Inscriptions et résultats des tournois importés mis à jour immédiatement
    await syncAll().catch((e) => console.error('[synchro après liaison]', e.message));
    const regs = await one(
      "SELECT COUNT(*) AS n FROM registrations r JOIN tournaments t ON t.id = r.tournament_id WHERE r.user_id = ? AND r.status = 'confirmed' AND t.source = 'startgg'",
      [req.user.id],
    );
    res.json({ ok: true, gamertag: gamerTag, registrations: Number(regs.n), discovered: discovered.filter((d) => !d.error).length });
  }),
);

// ---------- Gamers et organisateurs : confirmation par mot de passe + code e-mail ----------
async function playerClaim(req) {
  const c = await one("SELECT * FROM identity_claims WHERE id = ? AND user_id = ? AND provider = 'startgg'", [req.params.id, req.user.id]);
  if (!c) throw notFound('Demande introuvable.');
  if (c.status !== 'pending') throw conflict('Cette demande est terminée. Refais une demande de liaison.');
  return c;
}

// Étape 1 : mot de passe du compte (+ engagement) → envoi d'un code à 6 chiffres par e-mail
router.post(
  '/claims/:id/password',
  requireAuth,
  confirmLimiter,
  ah(async (req, res) => {
    const c = await playerClaim(req);
    const d = z
      .object({ password: z.string().min(1, 'Entre ton mot de passe.').max(200), certify: z.literal(true, { errorMap: () => ({ message: 'Coche la case pour confirmer que ce profil est le tien.' }) }) })
      .parse(req.body);
    const u = await one('SELECT email, password_hash FROM users WHERE id = ?', [req.user.id]);
    if (!(await bcrypt.compare(d.password, u.password_hash))) {
      await audit(req, 'player.claim_password_failed', 'identity_claim', c.id);
      throw badRequest('Mot de passe incorrect.', { password: 'Mot de passe incorrect' });
    }
    const recent = await one('SELECT TIMESTAMPDIFF(SECOND, otp_sent_at, UTC_TIMESTAMP()) AS s FROM identity_claims WHERE id = ? AND otp_sent_at IS NOT NULL', [c.id]);
    if (recent && recent.s < OTP_RESEND_SECONDS) throw conflict(`Un code vient d'être envoyé. Attends ${OTP_RESEND_SECONDS - recent.s} s avant d'en redemander un.`);
    const slug = /start\.gg\/(user\/[a-z0-9]+)/i.exec(c.profile_ref || '')?.[1];
    const { gamerTag } = slug ? await startgg.getUserBySlug(slug).catch(() => ({})) : {};
    const code = generateCode();
    const salt = newSalt();
    await query(
      `UPDATE identity_claims SET otp_hash = ?, otp_salt = ?, otp_attempts = 0, otp_sent_at = UTC_TIMESTAMP(),
          otp_expires_at = UTC_TIMESTAMP() + INTERVAL ? MINUTE WHERE id = ?`,
      [hashCode(code, salt), salt, OTP_TTL_MINUTES, c.id],
    );
    await sendStartggLinkCode(u.email, code, gamerTag || slug);
    await audit(req, 'player.claim_code_sent', 'identity_claim', c.id, { certified: true });
    res.json({ ok: true, email_hint: maskEmail(u.email), ...(devCodesExposed() ? { dev_code: code } : {}) });
  }),
);

// Étape 2 : code reçu par e-mail → liaison immédiate
router.post(
  '/claims/:id/otp',
  requireAuth,
  confirmLimiter,
  ah(async (req, res) => {
    const c = await playerClaim(req);
    const { code } = z.object({ code: z.string().trim().min(1, 'Entre le code reçu par e-mail.').max(12) }).parse(req.body);
    const live = await one('SELECT otp_expires_at > UTC_TIMESTAMP() AS ok FROM identity_claims WHERE id = ?', [c.id]);
    if (!c.otp_hash) throw conflict("Entre d'abord ton mot de passe pour recevoir un code par e-mail.");
    if (!live?.ok) throw conflict('Ce code a expiré. Entre à nouveau ton mot de passe pour en recevoir un nouveau.');
    if (c.otp_attempts >= OTP_MAX_ATTEMPTS) throw conflict('Trop de codes erronés. Entre à nouveau ton mot de passe pour recevoir un nouveau code.');
    if (!codeMatches(code, c.otp_salt, c.otp_hash)) {
      await query('UPDATE identity_claims SET otp_attempts = otp_attempts + 1 WHERE id = ?', [c.id]);
      const left = OTP_MAX_ATTEMPTS - c.otp_attempts - 1;
      throw badRequest(left > 0 ? `Code incorrect. Il te reste ${left} essai(s).` : 'Code incorrect. Entre à nouveau ton mot de passe pour recevoir un nouveau code.', { code: 'Code incorrect' });
    }
    const slug = /start\.gg\/(user\/[a-z0-9]+)/i.exec(c.profile_ref || '')?.[1];
    const { gamerTag, userId: startggUserId, country } = slug ? await startgg.getUserBySlug(slug).catch(() => ({})) : {};
    await query('UPDATE identity_claims SET otp_hash = NULL, otp_salt = NULL WHERE id = ?', [c.id]);
    await approveClaim({ ...c, gamertag: gamerTag, startgg_user_id: startggUserId, country }, req, 'password_otp');
    // Organisateur : ses tournois start.gg sont recherchés et publiés tout de suite
    let discovered = [];
    if (['organizer', 'admin'].includes(req.user.role)) {
      discovered = (await discoverForUser(req.user.id).catch((e) => ({ imported: [], error: e.message }))).imported;
    }
    await syncAll().catch((e) => console.error('[synchro après liaison]', e.message));
    const regs = await one(
      "SELECT COUNT(*) AS n FROM registrations r JOIN tournaments t ON t.id = r.tournament_id WHERE r.user_id = ? AND r.status = 'confirmed' AND t.source = 'startgg'",
      [req.user.id],
    );
    res.json({ ok: true, gamertag: gamerTag, registrations: Number(regs.n), discovered: discovered.filter((d) => !d.error).length });
  }),
);

// Annuler sa propre demande en attente
router.delete(
  '/claims/:id',
  requireAuth,
  ah(async (req, res) => {
    await query("DELETE FROM identity_claims WHERE id = ? AND user_id = ? AND status = 'pending'", [req.params.id, req.user.id]);
    res.json({ ok: true });
  }),
);

export default router;
