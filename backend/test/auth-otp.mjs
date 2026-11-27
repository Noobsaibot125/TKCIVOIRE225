// Test de bout en bout : inscription avec photo + confirmation + code e-mail, e-mail unique,
// réinitialisation du mot de passe par code. À lancer sur une base de TEST, API en développement
// SANS SMTP (les codes sont alors renvoyés dans la réponse sous « dev_code »).
//   API_URL=http://localhost:4000 node test/auth-otp.mjs
const BASE = (process.env.API_URL || 'http://localhost:4000') + '/api';
const jar = {};
async function call(who, method, path, body, { form } = {}) {
  const headers = { 'X-Requested-With': 'tci' };
  if (jar[who]) headers.Cookie = jar[who];
  let payload;
  if (form) payload = form;
  else if (body) {
    headers['Content-Type'] = 'application/json';
    payload = JSON.stringify(body);
  }
  const r = await fetch(BASE + path, { method, headers, body: payload });
  const sc = r.headers.get('set-cookie');
  if (sc) jar[who] = sc.split(';')[0];
  const data = await r.json().catch(() => null);
  return { status: r.status, data };
}
const ok = (cond, msg, extra) => {
  console.log(`${cond ? 'PASS' : 'FAIL'}  ${msg}`, cond ? '' : JSON.stringify(extra)?.slice(0, 300));
  if (!cond) process.exitCode = 1;
};
const stamp = Date.now() % 1e7;
const email = `otp${stamp}@test.local`;

// PNG 1x1 valide
const png = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==', 'base64');
const formFor = (fields, file) => {
  const fd = new FormData();
  for (const [k, v] of Object.entries(fields)) fd.append(k, v);
  if (file) fd.append('avatar', file.blob, file.name);
  return fd;
};
const base = { account_type: 'organizer', organization_name: 'Asso OTP', email, gamertag: `Otp${stamp}`, password: 'motdepasse1', privacy_accepted: 'true', phone: '+225 05 05 05 05 05', city: 'Abidjan', commune: 'Yopougon' };

// 1. Confirmation du mot de passe
let r = await call('a', 'POST', '/auth/register', null, { form: formFor({ ...base, password_confirm: 'autrechose' }) });
ok(r.status === 400 && r.data.fields?.password_confirm, 'mots de passe différents refusés', r.data);

// 2. Photo trop lourde (> 5 Mo)
r = await call('a', 'POST', '/auth/register', null, {
  form: formFor({ ...base, password_confirm: 'motdepasse1' }, { blob: new Blob([Buffer.alloc(5 * 1024 * 1024 + 10)], { type: 'image/png' }), name: 'grosse.png' }),
});
ok(r.status === 400 && /5 Mo/.test(r.data.error), 'photo de plus de 5 Mo refusée', r.data);

// 3. Inscription avec photo → en attente, aucun compte créé
r = await call('a', 'POST', '/auth/register', null, {
  form: formFor({ ...base, password_confirm: 'motdepasse1' }, { blob: new Blob([png], { type: 'image/png' }), name: 'photo.png' }),
});
ok(r.status === 202 && r.data.pending && /^\d{6}$/.test(r.data.dev_code), 'inscription en attente, code à 6 chiffres envoyé', r.data);
const code1 = r.data.dev_code;
const login0 = await call('x', 'POST', '/auth/login', { email, password: 'motdepasse1' });
ok(login0.status === 401, 'pas de connexion possible avant la saisie du code');

const resendTooSoon = await call('a', 'POST', '/auth/register/resend', { email });
ok(resendTooSoon.status === 429, 'renvoi du code limité (1 par minute)');

// 4. Mauvais code puis bon code
const wrong = String((Number(code1) + 1) % 1e6).padStart(6, '0');
r = await call('a', 'POST', '/auth/register/verify', { email, code: wrong });
ok(r.status === 400 && /Encore 4 essai/.test(r.data.error), 'code incorrect : essais restants indiqués', r.data);
r = await call('a', 'POST', '/auth/register/verify', { email, code: code1 });
ok(r.status === 201 && r.data.user.role === 'organizer' && r.data.user.avatar_url?.startsWith('/uploads/avatars/'), 'bon code : compte organisateur créé avec sa photo', r.data);
const photo = await fetch(BASE.replace('/api', '') + r.data.user.avatar_url);
ok(photo.status === 200, 'photo accessible');
r = await call('a', 'POST', '/auth/register/verify', { email, code: code1 });
ok(r.status === 400, 'code déjà utilisé refusé');

// 5. Une adresse = un seul compte, même en changeant de type
r = await call('b', 'POST', '/auth/register', { ...base, account_type: 'player', gamertag: `Autre${stamp}`, password_confirm: 'motdepasse1' });
ok(r.status === 409 && /existe déjà/.test(r.data.error), 'même e-mail refusé pour un compte gamer', r.data);
r = await call('b', 'POST', '/auth/register', { ...base, email: `OTP${stamp}@TEST.LOCAL`, gamertag: `Autre${stamp}`, password_confirm: 'motdepasse1' });
ok(r.status === 409, 'même e-mail en majuscules refusé');

// 6. Mot de passe oublié : code + nouveau mot de passe confirmé
r = await call('c', 'POST', '/auth/forgot', { email });
ok(r.status === 200 && /^\d{6}$/.test(r.data.dev_code), 'code de réinitialisation envoyé', r.data);
const resetCode = r.data.dev_code;
const unknown = await call('c', 'POST', '/auth/forgot', { email: `inconnu${stamp}@test.local` });
ok(unknown.status === 200 && !unknown.data.dev_code, 'adresse inconnue : même réponse, aucun code');
r = await call('c', 'POST', '/auth/reset', { email, code: resetCode, password: 'nouveaumdp1', password_confirm: 'different1' });
ok(r.status === 400 && r.data.fields?.password_confirm, 'réinitialisation : confirmation différente refusée');
r = await call('c', 'POST', '/auth/reset', { email, code: '000000' === resetCode ? '111111' : '000000', password: 'nouveaumdp1', password_confirm: 'nouveaumdp1' });
ok(r.status === 400, 'réinitialisation : mauvais code refusé');
r = await call('c', 'POST', '/auth/reset', { email, code: resetCode, password: 'nouveaumdp1', password_confirm: 'nouveaumdp1' });
ok(r.status === 200, 'réinitialisation avec le bon code');
const me = await call('a', 'GET', '/auth/me');
ok(me.data.user === null, 'anciennes sessions déconnectées après réinitialisation');
const oldPw = await call('d', 'POST', '/auth/login', { email, password: 'motdepasse1' });
const newPw = await call('d', 'POST', '/auth/login', { email, password: 'nouveaumdp1' });
ok(oldPw.status === 401 && newPw.status === 200, 'ancien mot de passe refusé, nouveau accepté');
r = await call('c', 'POST', '/auth/reset', { email, code: resetCode, password: 'encoreun1', password_confirm: 'encoreun1' });
ok(r.status === 400, 'code de réinitialisation à usage unique');

// 7. Changement de photo depuis le profil
const fd = new FormData();
fd.append('avatar', new Blob([png], { type: 'image/png' }), 'nouvelle.png');
r = await call('d', 'POST', '/me/avatar', null, { form: fd });
ok(r.status === 200 && r.data.user.avatar_url, 'photo modifiée depuis le profil');
