// Jeu de données de DÉMONSTRATION, entièrement FICTIF.
// Aucun tournoi, joueur, résultat ou barème réel. Toutes les lignes sont marquées is_demo = 1
// et les libellés contiennent « démo ».
//
//   npm run seed:demo            → crée les données de démonstration
//   npm run seed:demo -- --reset → supprime toutes les données de démonstration
import bcrypt from 'bcryptjs';
import { pool, query, one } from '../src/db.js';
import { randomToken } from '../src/utils/misc.js';
import { localToUtc, utcToLocalParts, addDaysToDateString, toSqlDate } from '../src/utils/time.js';
import { ensureDefaultReminders, syncReminderJobs } from '../src/services/reminders.js';
import { applyTournamentPoints } from '../src/services/ranking.js';

async function reset() {
  await query('DELETE FROM tournaments WHERE is_demo = 1');
  await query('DELETE FROM ranking_seasons WHERE is_demo = 1');
  await query('DELETE FROM announcements WHERE is_demo = 1');
  await query('DELETE FROM users WHERE is_demo = 1');
  console.info('✔ Données de démonstration supprimées.');
}

const day = (n, time) => {
  const today = utcToLocalParts(new Date()).date;
  return toSqlDate(localToUtc(`${addDaysToDateString(today, n)}T${time}`));
};

async function seed() {
  if (await one('SELECT id FROM tournaments WHERE is_demo = 1 LIMIT 1')) {
    console.info('Des données de démonstration existent déjà (utilise --reset pour les supprimer).');
    return;
  }
  // Joueurs fictifs : mot de passe aléatoire non communiqué (comptes non utilisables)
  const players = [];
  for (let i = 1; i <= 12; i++) {
    const tag = `Joueur Démo ${String(i).padStart(2, '0')}`;
    const hash = await bcrypt.hash(randomToken(24), 8);
    const r = await query('INSERT INTO users (email, password_hash, role, is_demo) VALUES (?,?,?,1)', [`demo${i}@demo.invalid`, hash, 'player']);
    await query('INSERT INTO profiles (user_id, gamertag, display_name, notification_prefs) VALUES (?,?,?,?)', [
      r.insertId, tag, `Profil fictif ${i}`, JSON.stringify({ reminders: true, announcements: true, changes: true }),
    ]);
    players.push(r.insertId);
  }

  // Classements fictifs + barème de démonstration (à remplacer par le barème officiel)
  const general = await query("INSERT INTO ranking_seasons (name, type, description, status, is_demo) VALUES ('Classement général (démo)','general','Classement fictif de démonstration.','active',1)");
  const season = await query("INSERT INTO ranking_seasons (name, type, description, status, is_demo) VALUES ('Saison démo','season','Saison fictive de démonstration.','active',1)");
  const demoRule = {
    points_by_position: [
      { from: 1, to: 1, points: 100 },
      { from: 2, to: 2, points: 70 },
      { from: 3, to: 4, points: 50 },
      { from: 5, to: 8, points: 25 },
    ],
    default_points: 10,
    participation_points: 5,
    require_verified_attendance: true,
    min_present_players: 4,
  };
  for (const sid of [general.insertId, season.insertId]) {
    await query('INSERT INTO ranking_rules (season_id, name, config, is_active) VALUES (?,?,?,1)', [sid, 'Barème fictif de démonstration', JSON.stringify(demoRule)]);
  }

  const base = {
    game_version: 'Tekken (édition à préciser)',
    venue: 'Abidjan · lieu à confirmer',
    address: 'Adresse à confirmer par l’organisation',
    organizer_name: "Communauté Tekken Côte d'Ivoire (démo)",
    format: 'Format à définir par l’organisation',
    entry_fee: 'À définir',
    practical_info: "Le lieu exact, les conditions d'accès et les consignes seront confirmés par l'organisation.",
    rules_text: "Règlement de démonstration. Le règlement officiel sera publié par l'organisation.",
  };
  const mk = async (t) => {
    const f = { ...base, ...t, is_demo: 1 };
    const cols = Object.keys(f);
    const r = await query(`INSERT INTO tournaments (${cols.join(',')}) VALUES (${cols.map(() => '?').join(',')})`, Object.values(f));
    await ensureDefaultReminders(r.insertId);
    return r.insertId;
  };

  const open = await mk({
    slug: 'tournoi-exemple-demo', title: 'Tournoi exemple (démo)', subtitle: 'Compétition communautaire · Démonstration',
    description: "Événement fictif de démonstration. Consulte les informations de l'organisateur avant de t'inscrire.",
    starts_at: day(8, '10:00'), registration_deadline: day(7, '23:00'), capacity: 32, waitlist_enabled: 1, status: 'open', is_featured: 1,
  });
  const closed = await mk({
    slug: 'evenement-demo-02', title: 'Événement démo 02', subtitle: 'Un autre rendez-vous communautaire (fictif)',
    description: 'Événement fictif de démonstration.', starts_at: day(2, '14:00'), status: 'closed',
  });
  await mk({ slug: 'evenement-demo-03', title: 'Événement démo 03', subtitle: 'Brouillon fictif', starts_at: day(20, '10:00'), status: 'draft' });
  const done = await mk({
    slug: 'tournoi-passe-demo', title: 'Tournoi passé (démo)', subtitle: 'Résultats fictifs de démonstration',
    description: 'Événement fictif terminé.', starts_at: day(-10, '10:00'), status: 'completed',
  });
  for (const id of [open, closed, done]) {
    await query('INSERT INTO tournament_rankings (tournament_id, season_id) VALUES (?,?),(?,?)', [id, general.insertId, id, season.insertId]);
  }

  const reg = async (tid, uid) => query("INSERT INTO registrations (tournament_id, user_id, status, form_data, rules_accepted_at) VALUES (?,?,'confirmed','{}',UTC_TIMESTAMP())", [tid, uid]);
  for (const uid of players.slice(0, 7)) await reg(open, uid);
  for (const uid of players.slice(2, 9)) await reg(closed, uid);
  for (const uid of players.slice(0, 10)) await reg(done, uid);

  // Tournoi passé : présence vérifiée (8 présents, 2 absents) puis résultats publiés
  for (const [i, uid] of players.slice(0, 10).entries()) {
    await query('INSERT INTO attendance (tournament_id, user_id, status) VALUES (?,?,?)', [done, uid, i < 8 ? 'present' : 'absent']);
  }
  for (const [i, uid] of players.slice(0, 6).entries()) {
    await query('INSERT INTO tournament_results (tournament_id, user_id, position) VALUES (?,?,?)', [done, uid, i + 1]);
  }
  await query('UPDATE tournaments SET results_published_at = UTC_TIMESTAMP() WHERE id = ?', [done]);
  await applyTournamentPoints(done, null);

  for (const id of [open, closed]) await syncReminderJobs(id);

  await query(
    "INSERT INTO announcements (title, body, is_published, is_pinned, is_demo, published_at) VALUES (?,?,1,1,1,UTC_TIMESTAMP())",
    ['Annonce de démonstration', "Ceci est une annonce fictive. Les annonces officielles de l'organisation apparaîtront ici."],
  );
  console.info('✔ Données de démonstration fictives créées (12 joueurs, 4 tournois, 2 classements).');
}

const run = process.argv.includes('--reset') ? reset : seed;
run()
  .catch((err) => {
    console.error('✖', err.message);
    process.exitCode = 1;
  })
  .finally(() => pool.end());
