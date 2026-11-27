// Test de bout en bout : comptes organisateurs, import start.gg / Challonge, synchro et classement annuel.
// À lancer UNIQUEMENT sur une base de test, avec l'API configurée vers le faux serveur :
//   node test/mock-providers.mjs 4555
//   STARTGG_API_URL=http://localhost:4555/gql STARTGG_API_TOKEN=test CHALLONGE_API_URL=http://localhost:4555/challonge \
//   CHALLONGE_API_KEY=test INTEGRATIONS_SECRET=test-secret node src/server.js
//   ADMIN_EMAIL=... ADMIN_PASSWORD=... API_URL=http://localhost:4000 MOCK_URL=http://localhost:4555 node test/integrations-e2e.mjs
const BASE = (process.env.API_URL || 'http://localhost:4000') + '/api';
const MOCK = process.env.MOCK_URL || 'http://localhost:4555';
const jar = {};
async function call(who, method, path, body) {
  const headers = { 'X-Requested-With': 'tci' };
  if (body) headers['Content-Type'] = 'application/json';
  if (jar[who]) headers.Cookie = jar[who];
  const r = await fetch(BASE + path, { method, headers, body: body ? JSON.stringify(body) : undefined, redirect: 'manual' });
  const sc = r.headers.get('set-cookie');
  if (sc) jar[who] = sc.split(';')[0];
  const text = await r.text();
  let data;
  try { data = JSON.parse(text); } catch { data = text; }
  return { status: r.status, data };
}

// Inscription en 2 étapes : formulaire puis code à 6 chiffres (dev_code exposé en développement sans SMTP)
async function register(who, body) {
  const r = await call(who, 'POST', '/auth/register', { password_confirm: body.password, phone: '0707070707', city: 'Abidjan', commune: 'Cocody', ...body });
  if (r.status !== 202) return r;
  return call(who, 'POST', '/auth/register/verify', { email: body.email, code: r.data.dev_code });
}
const ok = (cond, msg, extra) => {
  console.log(`${cond ? 'PASS' : 'FAIL'}  ${msg}`, cond ? '' : JSON.stringify(extra)?.slice(0, 400));
  if (!cond) process.exitCode = 1;
};
const stamp = Date.now() % 1e6;

// 1. Inscription organisateur
const org = await register('o', { account_type: 'organizer', organization_name: 'Asso Test', email: `orga${stamp}@test.local`, password: 'motdepasse1', gamertag: `Orga${stamp}`, privacy_accepted: true });
ok(org.status === 201 && org.data.user.role === 'organizer' && org.data.user.permissions.create_tournaments, 'organisateur : compte créé avec accès immédiat', org.data);
const fake = await register('x', { account_type: 'admin', email: `x${stamp}@test.local`, password: 'motdepasse1', gamertag: `X${stamp}`, privacy_accepted: true });
ok(fake.status === 400, 'impossible de s’inscrire en administrateur');

// 2. Aperçu d'un lien start.gg — contrôle de propriété
// Un organisateur étranger au tournoi (e-mail différent du contact start.gg) est refusé
await fetch(`${MOCK}/__set-contact?email=${encodeURIComponent('quelquun-dautre@test.local')}`, { method: 'POST' });
const pvOther = await call('o', 'POST', '/admin/imports/preview', { url: 'https://www.start.gg/tournament/abidjan-fight-night/details' });
ok(pvOther.status === 200 && pvOther.data.ownership.allowed === false && /q•••@test\.local/.test(pvOther.data.ownership.message), 'aperçu : organisateur étranger signalé (e-mail masqué)', pvOther.data.ownership);
ok(!JSON.stringify(pvOther.data).includes('quelquun-dautre'), "l'e-mail de contact complet n'est jamais envoyé au navigateur");
const impOther = await call('o', 'POST', '/admin/imports/import', { url: 'https://www.start.gg/tournament/abidjan-fight-night', event_id: '9001' });
ok(impOther.status === 403, 'import refusé à un organisateur étranger au tournoi', impOther.data);
// L'e-mail de contact du tournoi correspond au compte de l'organisateur → autorisé
await fetch(`${MOCK}/__set-contact?email=${encodeURIComponent(`ORGA${stamp}@test.local`)}`, { method: 'POST' });
const pv = await call('o', 'POST', '/admin/imports/preview', { url: 'https://www.start.gg/tournament/abidjan-fight-night/details' });
ok(pv.status === 200 && pv.data.tournament.events.length === 2 && pv.data.suggested_event_id === '9001', 'aperçu start.gg : événement Tekken présélectionné', pv.data);
ok(pv.data.ownership.allowed && pv.data.ownership.via === 'email', 'vrai organisateur reconnu par son e-mail (insensible à la casse)', pv.data.ownership);
const bad = await call('o', 'POST', '/admin/imports/preview', { url: 'https://example.com/foo' });
ok(bad.status === 400, 'lien non reconnu refusé');

// 3. Import d'un tournoi terminé → classement importé, publié, points de l'année
const imp = await call('o', 'POST', '/admin/imports/import', { url: 'https://www.start.gg/tournament/abidjan-fight-night', event_id: '9001' });
ok(imp.status === 201 && imp.data.results?.results?.imported === 8, 'import start.gg terminé : 8 joueurs classés', imp.data);
const tid = imp.data.id;
const again = await call('o', 'POST', '/admin/imports/import', { url: 'https://www.start.gg/tournament/abidjan-fight-night', event_id: '9001' });
ok(again.status === 409, 'double import bloqué');
const detail = await call('v', 'GET', `/tournaments/${tid}`);
ok(detail.data.tournament.status === 'completed' && detail.data.tournament.results?.length === 8 && detail.data.tournament.source === 'startgg', 'résultats publics sur la fiche', detail.data.tournament?.status);
ok(detail.data.tournament.rankings.some((r) => r.name === 'Saison 2026'), 'tournoi rattaché automatiquement à la Saison 2026');

const rk = await call('v', 'GET', '/rankings');
const s2026 = rk.data.rankings.find((r) => r.name === 'Saison 2026');
ok(rk.data.rankings[0].type === 'season' && s2026, 'classement annuel listé en premier', rk.data.rankings.map((r) => r.name));
let st = await call('v', 'GET', `/rankings/${s2026.id}`);
const f1 = st.data.standings.find((p) => p.gamertag === 'SGG Fighter 1');
ok(f1 && f1.points === 100 && f1.is_unclaimed, 'vainqueur : 100 pts, profil importé', st.data.standings.slice(0, 3));

// 4. Tournoi à venir importé → visible, inscription interne bloquée
const up = await call('o', 'POST', '/admin/imports/import', { url: 'https://start.gg/tournament/ci-weekly-upcoming/event/tekken-8' });
ok(up.status === 201, 'import d’un tournoi à venir', up.data);
const list = await call('v', 'GET', '/tournaments');
const upT = list.data.tournaments.find((t) => t.id === up.data.id);
ok(upT && upT.status === 'open' && upT.is_external && upT.external_entrants === 5, 'affiché dans « Tournois à venir » avec 5 inscrits start.gg', upT);
await register('p0', { email: `p0${stamp}@test.local`, password: 'motdepasse1', gamertag: `P0${stamp}`, privacy_accepted: true });
const intReg = await call('p0', 'POST', `/me/tournaments/${upT.slug}/registration`, { gamertag: `P0${stamp}`, rules_accepted: true });
ok(intReg.status === 409, 'inscription interne refusée (se fait sur start.gg)', intReg.data);
const rem = await call('o', 'GET', `/admin/tournaments/${up.data.id}/reminders`);
ok(rem.data.jobs.filter((j) => j.status === 'pending').length >= 3, 'rappels programmés pour le tournoi importé');

// 5. Fin du tournoi sur start.gg → synchronisation → classement importé
let sync = await call('o', 'POST', `/admin/imports/tournaments/${up.data.id}/sync`);
ok(sync.status === 200 && !sync.data.results, 'synchro avant la fin : pas encore de résultats', sync.data);
await fetch(`${MOCK}/__complete-upcoming`, { method: 'POST' });
sync = await call('o', 'POST', `/admin/imports/tournaments/${up.data.id}/sync`);
ok(sync.data.results?.imported === 5 && sync.data.results.published, 'tournoi terminé : 5 résultats importés et publiés', sync.data);
const remAfter = await call('o', 'GET', `/admin/tournaments/${up.data.id}/reminders`);
ok(!remAfter.data.jobs.some((j) => j.status === 'pending'), 'rappels restants annulés après la fin');

// 6. Challonge par lien : sans preuve de propriété → refusé ; avec la clé du compte Challonge → autorisé
const chNo = await call('o', 'POST', '/admin/imports/import', { url: 'https://challonge.com/fr/yop_clash' });
ok(chNo.status === 403, 'Challonge : import refusé sans preuve de propriété', chNo.data);
const key = await call('o', 'PUT', '/integrations/challonge/key', { api_key: 'cle-challonge-de-test-0123456789' });
ok(key.status === 200, 'Challonge : clé du compte reliée', key.data);
const ch = await call('o', 'POST', '/admin/imports/import', { url: 'https://challonge.com/fr/yop_clash' });
ok(ch.status === 201 && ch.data.results?.results?.imported === 4, 'import Challonge terminé : 4 joueurs', ch.data);

// Classement annuel cumulé (tous les tournois de l'année)
st = await call('v', 'GET', `/rankings/${s2026.id}`);
const f3 = st.data.standings.find((p) => p.gamertag === 'SGG Fighter 3');
ok(f3 && f3.tournaments === 2 && f3.points === 65 + 100, 'cumul annuel : 65 + 100 pts sur 2 tournois', f3);

// 7. Périmètre : un autre organisateur ne voit pas ce tournoi
await register('o2', { account_type: 'organizer', email: `orgb${stamp}@test.local`, password: 'motdepasse1', gamertag: `OrgB${stamp}`, privacy_accepted: true });
const other = await call('o2', 'GET', `/admin/tournaments/${tid}`);
ok(other.status === 403, 'organisateur B : tournoi de A inaccessible');
const otherSync = await call('o2', 'POST', `/admin/imports/tournaments/${tid}/sync`);
ok(otherSync.status === 403, 'organisateur B : synchro du tournoi de A refusée');

// 8. Un joueur réclame son profil importé, un admin valide → résultats rattachés
await register('p', { email: `real${stamp}@test.local`, password: 'motdepasse1', gamertag: `Real${stamp}`, privacy_accepted: true });
const claim = await call('p', 'POST', '/integrations/claims', { provider: 'startgg', reference: 'https://www.start.gg/user/u503' });
ok(claim.status === 201, 'réclamation start.gg envoyée', claim.data);
const dup = await call('p', 'POST', '/integrations/claims', { provider: 'startgg', reference: 'https://www.start.gg/user/u503' });
ok(dup.status === 409, 'réclamation en double refusée');
await call('a', 'POST', '/auth/login', { email: process.env.ADMIN_EMAIL, password: process.env.ADMIN_PASSWORD });
const claims = await call('a', 'GET', '/admin/imports/claims');
const c = claims.data.claims.find((x) => x.claimant === `Real${stamp}` && x.status === 'pending');
ok(c && c.target_gamertag === 'SGG Fighter 3', 'admin : réclamation visible avec le profil ciblé', claims.data.claims?.slice(0, 2));
const appr = await call('a', 'POST', `/admin/imports/claims/${c.id}/approve`);
ok(appr.status === 200, 'admin : réclamation validée');
st = await call('v', 'GET', `/rankings/${s2026.id}`);
const real = st.data.standings.find((p) => p.gamertag === `Real${stamp}`);
ok(real && real.points === 165 && !real.is_unclaimed && !st.data.standings.some((p) => p.gamertag === 'SGG Fighter 3'), 'points transférés au compte du joueur', real);

// 9. Le prochain import reconnaît directement le joueur (identité mémorisée)
const imported = await call('a', 'GET', '/admin/users?imported=1');
ok(imported.data.users.every((u) => u.gamertag !== 'SGG Fighter 3'), 'profil importé supprimé après fusion');

// 10. Inscriptions closes sur start.gg + inscrits rapprochés des comptes liés
// Le joueur « Real » (lié à SGG Fighter 3) et un nouveau joueur qui lie son profil SANS résultat importé (SGG Fighter 9)
await register('p4', { email: `p4${stamp}@test.local`, password: 'motdepasse1', gamertag: `Quatre${stamp}`, privacy_accepted: true });
const look = await call('p4', 'GET', '/integrations/startgg/profile?ref=' + encodeURIComponent('https://www.start.gg/user/u509'));
ok(look.status === 200 && look.data.gamertag === 'SGG Fighter 9' && look.data.status === 'free', 'aperçu du profil start.gg avant liaison', look.data);
const c4 = await call('p4', 'POST', '/integrations/claims', { provider: 'startgg', reference: 'start.gg/user/u509' });
ok(c4.status === 201, 'liaison possible même sans résultat importé', c4.data);
const claims2 = await call('a', 'GET', '/admin/imports/claims');
const c4row = claims2.data.claims.find((x) => x.claimant === `Quatre${stamp}` && x.status === 'pending');
ok(c4row && !c4row.target_gamertag, 'admin : demande « nouveau lien » visible', c4row);
const ap4 = await call('a', 'POST', `/admin/imports/claims/${c4row.id}/approve`);
ok(ap4.status === 200, 'admin : liaison validée');

const cl = await call('o', 'POST', '/admin/imports/import', { url: 'https://www.start.gg/tournament/ci-closed-soon' });
ok(cl.status === 201, 'import d’un tournoi aux inscriptions déjà closes', cl.data);
const clT = (await call('v', 'GET', `/tournaments/${cl.data.id}`)).data.tournament;
ok(clT.status === 'closed' && clT.registration_state === 'closed' && clT.registration_deadline, 'statut « inscriptions closes » + date de clôture importée', { status: clT.status, rs: clT.registration_state, dl: clT.registration_deadline });
const myRegs = await call('p4', 'GET', '/me/registrations');
ok(myRegs.data.registrations.some((r) => r.tournament_id === cl.data.id && r.status === 'confirmed'), 'joueur lié : inscription start.gg visible dans son profil', myRegs.data);
const realRegs = await call('p', 'GET', '/me/registrations');
ok(realRegs.data.registrations.some((r) => r.tournament_id === cl.data.id), 'joueur lié par fusion : inscription visible aussi');
const p4detail = (await call('p4', 'GET', `/tournaments/${cl.data.id}`)).data.tournament;
ok(p4detail.my_registration?.status === 'confirmed' && p4detail.my_registration.form_gamertag === 'SGG Fighter 9', 'fiche : « tu es inscrit » avec le gamertag start.gg', p4detail.my_registration);

// 11. Liaison instantanée par code dans la bio start.gg (sans administrateur)
await register('p5', { email: `p5${stamp}@test.local`, password: 'motdepasse1', gamertag: `Cinq${stamp}`, privacy_accepted: true });
const c5 = await call('p5', 'POST', '/integrations/claims', { provider: 'startgg', reference: 'https://www.start.gg/user/u508' });
ok(c5.status === 201 && /^TCI-[A-Z2-9]{6}$/.test(c5.data.verify_code), 'demande créée avec un code à coller dans la bio', c5.data);
const v0 = await call('p5', 'POST', `/integrations/claims/${c5.data.id}/verify`);
ok(v0.status === 400 && /n'apparaît pas/.test(v0.data.error), 'vérification refusée tant que le code n’est pas dans la bio', v0.data);
const other5 = await call('p4', 'POST', `/integrations/claims/${c5.data.id}/verify`);
ok(other5.status === 404, 'un autre joueur ne peut pas vérifier cette demande');
await fetch(`${MOCK}/__set-bio?slug=user/u508&bio=${encodeURIComponent(`Main Jin · ${c5.data.verify_code.toLowerCase()} · CI`)}`, { method: 'POST' });
const v1 = await call('p5', 'POST', `/integrations/claims/${c5.data.id}/verify`);
ok(v1.status === 200 && v1.data.gamertag === 'SGG Fighter 8', 'code trouvé dans la bio : profil lié instantanément', v1.data);
const st5 = await call('p5', 'GET', '/integrations/status');
ok(st5.data.accounts.some((a) => a.provider === 'startgg') && st5.data.claims[0].status === 'approved' && st5.data.claims[0].method === 'bio_code', 'compte start.gg affiché comme lié (méthode : code bio)', st5.data);
st = await call('v', 'GET', `/rankings/${s2026.id}`);
ok(st.data.standings.some((p) => p.gamertag === `Cinq${stamp}`) && !st.data.standings.some((p) => p.gamertag === 'SGG Fighter 8'), 'résultats importés de SGG Fighter 8 rattachés au joueur');
