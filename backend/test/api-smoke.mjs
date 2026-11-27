// Test de bout en bout de l'API (critères d'acceptation du cahier des charges).
// À lancer UNIQUEMENT sur une base de test : il crée des comptes et des tournois.
// Prérequis : API démarrée, données de démo (npm run seed:demo), compte admin.
//   ADMIN_EMAIL=... ADMIN_PASSWORD=... npm run test:api
const BASE = (process.env.API_URL || 'http://localhost:4000') + '/api';
const ADMIN_EMAIL = process.env.ADMIN_EMAIL;
const ADMIN_PASSWORD = process.env.ADMIN_PASSWORD;
if (!ADMIN_EMAIL || !ADMIN_PASSWORD) { console.error('Définis ADMIN_EMAIL et ADMIN_PASSWORD (compte admin de la base de TEST).'); process.exit(1); }
const jar = {};
async function call(who, method, path, body) {
  const headers = { 'X-Requested-With': 'tci' };
  if (body) headers['Content-Type'] = 'application/json';
  if (jar[who]) headers.Cookie = jar[who];
  const r = await fetch(BASE + path, { method, headers, body: body ? JSON.stringify(body) : undefined });
  const sc = r.headers.get('set-cookie');
  if (sc) jar[who] = sc.split(';')[0];
  const text = await r.text();
  let data; try { data = JSON.parse(text); } catch { data = text; }
  return { status: r.status, data };
}

// Inscription en 2 étapes : formulaire puis code à 6 chiffres (dev_code exposé en développement sans SMTP)
async function register(who, body) {
  const r = await call(who, 'POST', '/auth/register', { password_confirm: body.password, phone: '0707070707', city: 'Abidjan', commune: 'Cocody', ...body });
  if (r.status !== 202) return r;
  return call(who, 'POST', '/auth/register/verify', { email: body.email, code: r.data.dev_code });
}
const ok = (cond, msg, extra) => { console.log(`${cond ? 'PASS' : 'FAIL'}  ${msg}`, cond ? '' : JSON.stringify(extra)?.slice(0, 300)); if (!cond) process.exitCode = 1; };

const pub = await call('v', 'GET', '/tournaments');
ok(pub.status === 200 && pub.data.tournaments.length >= 2, '1. visiteur : liste des tournois publiés', pub.data);
ok(!pub.data.tournaments.some((t) => t.status === 'draft'), '   brouillon jamais visible');
const open = pub.data.tournaments.find((t) => t.registration_state === 'open');
const det = await call('v', 'GET', `/tournaments/${open.slug}`);
ok(det.status === 200 && det.data.tournament.title, '2. visiteur : détail sans compte');
const draft = await call('v', 'GET', '/tournaments/evenement-demo-03');
ok(draft.status === 404, '   détail d’un brouillon = 404');

const csrf = await fetch(BASE + '/auth/register', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: '{}' });
ok(csrf.status === 403, '   CSRF : POST sans en-tête refusé');

const email = `p${Date.now()}@test.local`;
const reg = await register('p', { email, password: 'motdepasse1', gamertag: `Tester${Date.now() % 100000}`, privacy_accepted: true, role: 'admin' });
ok(reg.status === 201 && reg.data.user.role === 'player', '3. création de compte (rôle forcé à player)', reg.data);
const prof = await call('p', 'PUT', '/me/profile', { gamertag: reg.data.user.gamertag, display_name: 'Testeur', discord: 'test#1', notification_prefs: { announcements: false } });
ok(prof.status === 200 && prof.data.user.display_name === 'Testeur', '   profil complété', prof.data);
const dupTag = await call('p', 'PUT', '/me/profile', { gamertag: 'Joueur Démo 01' });
ok(dupTag.status === 400, '   gamertag en double refusé');

const r1 = await call('p', 'POST', `/me/tournaments/${open.slug}/registration`, { gamertag: reg.data.user.gamertag, display_name: 'Testeur', rules_accepted: true });
ok(r1.status === 201 && r1.data.registration.status === 'confirmed', '4. inscription à un tournoi ouvert', r1.data);
const r2 = await call('p', 'POST', `/me/tournaments/${open.slug}/registration`, { gamertag: reg.data.user.gamertag, rules_accepted: true });
ok(r2.status === 409, '5. seconde inscription bloquée', r2.data);
const noRules = await call('p', 'POST', `/me/tournaments/evenement-demo-02/registration`, { gamertag: reg.data.user.gamertag, rules_accepted: true });
ok(noRules.status === 409, '   inscription refusée sur tournoi clos', noRules.data);

const forbidden = await call('p', 'GET', '/admin/dashboard');
ok(forbidden.status === 403, '   joueur : administration interdite');

const login = await call('a', 'POST', '/auth/login', { email: ADMIN_EMAIL, password: ADMIN_PASSWORD });
ok(login.status === 200 && login.data.user.role === 'admin', 'admin : connexion');
const create = await call('a', 'POST', '/admin/tournaments', { title: 'Test smoke', starts_at: '2027-02-10T10:00', capacity: 1, waitlist_enabled: true, venue: 'Lieu A' });
ok(create.status === 201 && create.data.tournament.status === 'draft', '6. création (brouillon)', create.data);
const tid = create.data.tournament.id;
const pubT = await call('a', 'POST', `/admin/tournaments/${tid}/status`, { status: 'open' });
ok(pubT.status === 200 && pubT.data.reminders.created === 4, '   publication + 4 rappels programmés', pubT.data);
const upd = await call('a', 'PUT', `/admin/tournaments/${tid}`, { title: 'Test smoke', starts_at: '2027-02-17T10:00', capacity: 1, waitlist_enabled: true, venue: 'Lieu B', notify_change: true });
ok(upd.status === 200 && upd.data.reminders.cancelled === 4 && upd.data.reminders.created === 4 && upd.data.notified, '13. date modifiée → anciens rappels annulés, nouveaux créés', upd.data);
const rem = await call('a', 'GET', `/admin/tournaments/${tid}/reminders`);
ok(rem.data.jobs.filter((j) => j.status === 'pending' && j.kind === 'reminder').length === 4, '   4 rappels en attente seulement', rem.data.jobs.map((j) => j.status));

const slug = create.data.tournament.slug;
const pr = await call('p', 'POST', `/me/tournaments/${slug}/registration`, { gamertag: reg.data.user.gamertag, rules_accepted: true });
ok(pr.data.registration?.status === 'confirmed', '   capacité 1 : premier confirmé');
const reg2 = await register('q', { email: `q${Date.now()}@test.local`, password: 'motdepasse1', gamertag: `Second${Date.now() % 100000}`, privacy_accepted: true });
const wq = await call('q', 'POST', `/me/tournaments/${slug}/registration`, { gamertag: reg2.data.user.gamertag, rules_accepted: true });
ok(wq.data.registration?.status === 'waitlisted', '   capacité atteinte → liste d’attente', wq.data);
const un = await call('p', 'DELETE', `/me/tournaments/${slug}/registration`);
ok(un.status === 200, '   désinscription');
const regs = await call('a', 'GET', `/admin/tournaments/${tid}/registrations`);
ok(regs.data.registrations.find((r) => r.user_id === reg2.data.user.id)?.status === 'confirmed', '   promotion automatique de la liste d’attente');

// Check-in & résultats sur ce tournoi
const close = await call('a', 'POST', `/admin/tournaments/${tid}/status`, { status: 'closed' });
ok(close.status === 200, '6. clôture');
const att = await call('a', 'PUT', `/admin/tournaments/${tid}/attendance/${reg2.data.user.id}`, { status: 'present' });
ok(att.status === 200, '7. présence réelle marquée séparément');
const regs2 = await call('a', 'GET', `/admin/tournaments/${tid}/registrations`);
const row = regs2.data.registrations.find((r) => r.user_id === reg2.data.user.id);
ok(row.attendance_status === 'present' && row.validated_by_gamertag === login.data.user.gamertag, '   validateur + horodatage enregistrés', row);
const csv = await fetch(`${BASE}/admin/tournaments/${tid}/registrations.csv`, { headers: { Cookie: jar.a } });
ok(csv.status === 200 && (await csv.text()).includes('Gamertag'), '   export CSV des inscrits');

const res = await call('a', 'PUT', `/admin/tournaments/${tid}/results`, { results: [{ user_id: reg2.data.user.id, position: 1 }] });
ok(res.status === 200, '9. saisie des résultats', res.data);
const pubBefore = await call('a', 'POST', `/admin/tournaments/${tid}/results/publish`);
ok(pubBefore.status === 409, '   publication refusée tant que non terminé');
await call('a', 'POST', `/admin/tournaments/${tid}/status`, { status: 'completed' });
const pubR = await call('a', 'POST', `/admin/tournaments/${tid}/results/publish`);
ok(pubR.status === 200, '9. publication des résultats', pubR.data);
const results = await call('v', 'GET', '/results');
ok(results.data.results.some((r) => r.id === tid), '   résultats visibles publiquement');

const rk = await call('v', 'GET', '/rankings');
const gen = rk.data.rankings.find((r) => r.type === 'general') || rk.data.rankings[0];
const st = await call('v', 'GET', `/rankings/${gen.id}`);
ok(st.status === 200 && st.data.standings.length >= 6 && st.data.rule, '10. classement calculé depuis le barème', st.data.standings.slice(0, 3));
const leader = st.data.standings[0];
const exp = await call('v', 'GET', `/rankings/${gen.id}/players/${leader.user_id}`);
ok(exp.data.entries[0]?.detail?.rule, '   détail explicable des points', exp.data);
ok(!JSON.stringify(st.data).includes('@'), '   aucune donnée privée dans le classement public');

// Organisateur hors périmètre
await call('a', 'PATCH', `/admin/users/${reg.data.user.id}`, { role: 'organizer', permissions: { create_tournaments: true } });
const orgLogin = await call('o', 'POST', '/auth/login', { email, password: 'motdepasse1' });
const orgT = await call('o', 'GET', `/admin/tournaments/${tid}`);
ok(orgT.status === 403, '8. organisateur : tournoi hors périmètre refusé', orgT.data);
const orgUsers = await call('o', 'GET', '/admin/users');
ok(orgUsers.status === 403, '8. organisateur : gestion des rôles refusée');
const orgList = await call('o', 'GET', '/admin/tournaments');
ok(orgList.data.tournaments.length === 0, '   organisateur : ne voit que ses tournois');
const orgNotif = await call('o', 'POST', '/admin/notifications', { title: 'x', body: 'y', target: 'all_members' });
ok(orgNotif.status === 403, '   organisateur sans permission : envoi de notification refusé');

// Notifications : envoi immédiat & push subscription
const sub = await call('q', 'POST', '/me/push-subscriptions', { endpoint: 'https://push.invalid/endpoint-' + Date.now(), keys: { p256dh: 'BNcRdreALRFXTkOOUHK1EtK2wtaz5Ry4YfYCA_0QTpQtUbVlUls0VJXg7A8u-Ts1XbjhazAkj7I99e8QcYP7DkM', auth: 'tBHItJI5svbpez7KI4CCXg' } });
ok(sub.status === 201, '11. abonnement push enregistré');
const n = await call('a', 'POST', '/admin/notifications', { title: 'Test', body: 'Message test', target: 'all_members' });
ok(n.status === 201 && n.data.job.status === 'sent', '   notification immédiate envoyée', n.data);
const again = await call('a', 'POST', `/admin/notifications/${n.data.job.id}/send-now`);
ok(again.status === 409, '12. une notification envoyée ne peut pas repartir (une seule fois)');
const logs = await call('a', 'GET', `/admin/notifications/${n.data.job.id}/logs`);
ok(logs.data.logs.length >= 1, '12. statut d’envoi journalisé', logs.data);
const inbox = await call('q', 'GET', '/me/notifications');
ok(inbox.data.notifications.some((x) => x.title === 'Test'), '   message visible dans la boîte in-app');
const revoke = await call('q', 'POST', '/me/push-subscriptions/revoke', { endpoint: 'x' });
ok(revoke.status === 200, '11. révocation (appel)');

// Annulation → rappels annulés
const c2 = await call('a', 'POST', '/admin/tournaments', { title: 'Test annulation', starts_at: '2027-03-10T10:00' });
await call('a', 'POST', `/admin/tournaments/${c2.data.tournament.id}/status`, { status: 'open' });
const cancel = await call('a', 'POST', `/admin/tournaments/${c2.data.tournament.id}/status`, { status: 'cancelled', reason: 'Test' });
ok(cancel.data.reminders.cancelled === 4, '13. annulation → rappels obsolètes annulés', cancel.data.reminders);

const dash = await call('a', 'GET', '/admin/dashboard');
ok(dash.status === 200 && dash.data.kpis.accounts_total > 0, 'tableau de bord : indicateurs', dash.data.kpis);
const audit = await call('a', 'GET', '/admin/audit');
ok(audit.data.logs.length > 5, 'journal d’audit alimenté');
const cfg = await call('v', 'GET', '/config');
ok(cfg.data.vapid_public_key && !JSON.stringify(cfg.data).includes('PRIVATE'), '15. seule la clé publique VAPID est exposée');
