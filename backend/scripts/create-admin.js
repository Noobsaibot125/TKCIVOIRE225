// Création sécurisée du compte administrateur initial (aucun mot de passe codé en dur).
//
//   npm run create-admin                       → mode interactif (mot de passe masqué)
//   npm run create-admin -- --promote <email>  → promeut un compte existant en administrateur
//
// Variables facultatives pour un usage non interactif (CI/serveur) :
//   ADMIN_EMAIL, ADMIN_GAMERTAG, ADMIN_PASSWORD
import readline from 'node:readline';
import bcrypt from 'bcryptjs';
import { pool, one, query } from '../src/db.js';

function ask(question, { hidden = false } = {}) {
  return new Promise((resolve) => {
    const rl = readline.createInterface({ input: process.stdin, output: process.stdout, terminal: true });
    if (hidden) {
      rl._writeToOutput = (s) => {
        if (s.includes(question)) rl.output.write(s);
        else if (s.length === 1 && s !== '\n' && s !== '\r') rl.output.write('*');
      };
    }
    rl.question(question, (answer) => {
      rl.close();
      if (hidden) process.stdout.write('\n');
      resolve(answer.trim());
    });
  });
}

const PERMS = { create_tournaments: true, enter_results: true, send_notifications: true };

async function main() {
  const args = process.argv.slice(2);
  const promoteIdx = args.indexOf('--promote');
  if (promoteIdx >= 0) {
    const email = (args[promoteIdx + 1] || '').toLowerCase();
    const u = await one('SELECT id FROM users WHERE email = ?', [email]);
    if (!u) throw new Error(`Aucun compte avec l'e-mail ${email}.`);
    await query("UPDATE users SET role = 'admin', permissions = ?, status = 'active' WHERE id = ?", [JSON.stringify(PERMS), u.id]);
    await query("INSERT INTO audit_logs (actor_id, action, entity_type, entity_id, details) VALUES (NULL, 'user.promoted_admin_cli', 'user', ?, NULL)", [String(u.id)]);
    console.info(`✔ ${email} est maintenant administrateur.`);
    return;
  }

  // Nouveau mot de passe pour un administrateur existant (saisie masquée, rien n'est affiché ni enregistré en clair)
  const resetIdx = args.indexOf('--reset-password');
  if (resetIdx >= 0) {
    const email = (args[resetIdx + 1] || (await ask('E-mail de l’administrateur : '))).toLowerCase();
    const u = await one("SELECT id FROM users WHERE email = ? AND role = 'admin'", [email]);
    if (!u) throw new Error(`Aucun administrateur avec l'e-mail ${email}.`);
    const password = await ask('Nouveau mot de passe (12 caractères min.) : ', { hidden: true });
    const confirm = await ask('Confirmation : ', { hidden: true });
    if (password !== confirm) throw new Error('Les mots de passe ne correspondent pas.');
    if (password.length < 12) throw new Error('Le mot de passe administrateur doit contenir au moins 12 caractères.');
    await query("UPDATE users SET password_hash = ?, status = 'active' WHERE id = ?", [await bcrypt.hash(password, 12), u.id]);
    await query('DELETE FROM sessions WHERE user_id = ?', [u.id]).catch(() => {});
    await query("INSERT INTO audit_logs (actor_id, action, entity_type, entity_id) VALUES (NULL, 'user.admin_password_reset_cli', 'user', ?)", [String(u.id)]);
    console.info(`✔ Mot de passe de ${email} modifié. Connecte-toi avec le nouveau mot de passe.`);
    return;
  }

  const email = (process.env.ADMIN_EMAIL || (await ask('E-mail de l’administrateur : '))).toLowerCase();
  const gamertag = process.env.ADMIN_GAMERTAG || (await ask('Gamertag : '));
  let password = process.env.ADMIN_PASSWORD;
  if (!password) {
    password = await ask('Mot de passe (12 caractères min.) : ', { hidden: true });
    const confirm = await ask('Confirmation : ', { hidden: true });
    if (password !== confirm) throw new Error('Les mots de passe ne correspondent pas.');
  }
  if (!/^\S+@\S+\.\S+$/.test(email)) throw new Error('E-mail invalide.');
  if (!gamertag || gamertag.length < 2) throw new Error('Gamertag invalide.');
  if (password.length < 12) throw new Error('Le mot de passe administrateur doit contenir au moins 12 caractères.');
  if (await one('SELECT id FROM users WHERE email = ?', [email])) throw new Error('Un compte existe déjà avec cet e-mail (utilise --promote).');
  if (await one('SELECT user_id FROM profiles WHERE gamertag = ?', [gamertag])) throw new Error('Ce gamertag est déjà utilisé.');

  const hash = await bcrypt.hash(password, 12);
  const r = await query("INSERT INTO users (email, password_hash, role, permissions) VALUES (?,?,'admin',?)", [email, hash, JSON.stringify(PERMS)]);
  await query('INSERT INTO profiles (user_id, gamertag, notification_prefs) VALUES (?,?,?)', [
    r.insertId,
    gamertag,
    JSON.stringify({ reminders: true, announcements: true, changes: true }),
  ]);
  await query("INSERT INTO audit_logs (actor_id, action, entity_type, entity_id) VALUES (NULL, 'user.admin_created_cli', 'user', ?)", [String(r.insertId)]);
  console.info(`✔ Administrateur ${email} créé.`);
}

main()
  .catch((err) => {
    console.error('✖', err.message);
    process.exitCode = 1;
  })
  .finally(() => pool.end());
