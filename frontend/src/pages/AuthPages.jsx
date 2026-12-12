import { useEffect, useState } from 'react';
import { Link, Navigate, useNavigate, useParams, useSearchParams } from 'react-router-dom';
import { api } from '../lib/api.js';
import { useAuth } from '../lib/auth.jsx';
import { useDocumentTitle } from '../lib/hooks.js';
import { BackLink, ErrorBox, Field, PasswordInput } from '../components/ui.jsx';
import Icon from '../components/Icon.jsx';
import OtpInput, { useCooldown } from '../components/OtpInput.jsx';
import LocationFields from '../components/LocationFields.jsx';
import { phoneValid } from '../lib/places.js';

// Redirection uniquement vers un chemin interne (évite les redirections ouvertes)
const safeNext = (v) => (v && v.startsWith('/') && !v.startsWith('//') ? v : '/profil');

// ---------- Inscription en cours (conservée si la page est rechargée) ----------
// Sur mobile, aller lire le code dans la boîte mail peut décharger la page. On garde dans
// l'onglet (sessionStorage) l'étape « code » et les champs sans risque, JAMAIS le mot de
// passe ni la photo. Rien n'est enregistré sur le serveur tant que le code n'est pas validé.
const DRAFT_TTL_MS = 60 * 60 * 1000;
const SAFE_FIELDS = ['email', 'gamertag', 'organization_name', 'phone', 'city', 'commune'];
const draftKey = (type) => `tci-signup-${type}`;
function readDraft(type) {
  try {
    const d = JSON.parse(sessionStorage.getItem(draftKey(type)) || 'null');
    if (!d || Date.now() - d.at > DRAFT_TTL_MS) return null;
    return d;
  } catch {
    return null;
  }
}
function writeDraft(type, data) {
  try {
    sessionStorage.setItem(draftKey(type), JSON.stringify({ ...data, at: Date.now() }));
  } catch {
    /* stockage indisponible : l'inscription fonctionne quand même */
  }
}
function clearDraft(type) {
  try {
    sessionStorage.removeItem(draftKey(type));
  } catch {
    /* rien */
  }
}

function useForm(initial) {
  const [form, setForm] = useState(initial);
  const [errors, setErrors] = useState({});
  const [error, setError] = useState(null);
  const [busy, setBusy] = useState(false);
  const set = (k) => (e) => setForm({ ...form, [k]: e.target.type === 'checkbox' ? e.target.checked : e.target.value });
  const setValue = (k, v) => setForm((f) => ({ ...f, [k]: v }));
  const run = async (fn) => {
    setBusy(true);
    setError(null);
    setErrors({});
    try {
      await fn();
    } catch (err) {
      setError(err);
      setErrors(err.fields || {});
    } finally {
      setBusy(false);
    }
  };
  return { form, set, setValue, errors, setErrors, error, busy, run };
}

export function Login() {
  useDocumentTitle('Connexion');
  const { login, user } = useAuth();
  const [params] = useSearchParams();
  const navigate = useNavigate();
  // Sans page demandée : accueil pour tout le monde, profil (pilotage) pour l'administrateur
  const homeFor = (u) => (params.get('suite') ? safeNext(params.get('suite')) : u?.role === 'admin' ? '/profil' : '/');
  const { form, set, errors, error, busy, run } = useForm({ email: '', password: '' });
  if (user) return <Navigate to={homeFor(user)} replace />;

  return (
    <main className="main narrow">
      <div className="eyebrow">Espace joueur</div>
      <h1 className="h1" style={{ fontSize: 32 }}>Connexion.</h1>
      <p className="sub">Connecte-toi pour t'inscrire aux tournois et gérer ton profil.</p>
      <form noValidate onSubmit={(e) => { e.preventDefault(); run(async () => { const u = await login(form.email, form.password); navigate(homeFor(u), { replace: true }); }); }}>
        <Field label="E-mail" id="l-email" error={errors.email}>
          <input id="l-email" className="input" type="email" autoComplete="email" value={form.email} onChange={set('email')} required />
        </Field>
        <Field label="Mot de passe" id="l-pw" error={errors.password}>
          <PasswordInput id="l-pw" autoComplete="current-password" value={form.password} onChange={set('password')} required />
        </Field>
        <ErrorBox error={error} />
        <button className="btn btn-primary btn-block" style={{ marginTop: 18 }} disabled={busy}>
          {busy ? 'Connexion…' : 'Se connecter'}
        </button>
      </form>
      <div className="between" style={{ marginTop: 16 }}>
        <Link to="/mot-de-passe-oublie" className="linkbtn">Mot de passe oublié ?</Link>
        <Link to={`/inscription${params.get('suite') ? `?suite=${encodeURIComponent(safeNext(params.get('suite')))}` : ''}`} className="linkbtn">Créer un compte</Link>
      </div>
    </main>
  );
}

const ACCOUNT_TYPES = {
  gamer: {
    key: 'player',
    title: 'Je suis un gamer',
    img: '/brand/signup-gamer.webp',
    icon: 'swords',
    text: 'Inscris-toi aux tournois, suis tes résultats et grimpe au classement.',
  },
  organisateur: {
    key: 'organizer',
    title: 'Je suis organisateur',
    img: '/brand/signup-organizer.webp',
    icon: 'calendar',
    text: 'Publie tes tournois et importe-les depuis start.gg ou Challonge.',
  },
};

/** Étape 1 : choix du type de compte (deux grandes cartes illustrées). */
export function Signup() {
  useDocumentTitle('Créer un compte');
  const { user } = useAuth();
  const [params] = useSearchParams();
  const next = safeNext(params.get('suite'));
  if (user) return <Navigate to={next} replace />;
  const suffix = params.get('suite') ? `?suite=${encodeURIComponent(next)}` : '';

  return (
    <main className="main signup">
      <div className="signup-head">
        <div className="eyebrow">Rejoins la communauté</div>
        <h1 className="h1" style={{ fontSize: 32 }}>Créer un compte.</h1>
        <p className="sub">Qui es-tu ? Choisis ton profil pour commencer.</p>
      </div>
      <nav className="account-cards" aria-label="Type de compte">
        {Object.entries(ACCOUNT_TYPES).map(([slug, o]) => (
          <Link key={slug} to={`/inscription/${slug}${suffix}`} className="account-card">
            <img src={o.img} alt="" loading="eager" />
            <span className="account-card-check" aria-hidden="true"><Icon name="chevronRight" size={16} stroke={3} /></span>
            <span className="account-card-body">
              <span className="account-card-icon"><Icon name={o.icon} size={18} /></span>
              <b>{o.title}</b>
              <span>{o.text}</span>
            </span>
          </Link>
        ))}
      </nav>
      <p className="note" style={{ marginTop: 18 }}>
        Déjà inscrit ? <Link to={`/connexion${suffix}`} className="linkbtn">Se connecter</Link>
      </p>
    </main>
  );
}

const MAX_PHOTO = 5 * 1024 * 1024;
const PHOTO_TYPES = ['image/jpeg', 'image/png', 'image/webp'];

/** Choix d'une photo (facultative) avec aperçu et contrôle 5 Mo. */
export function PhotoPicker({ file, onChange, error, label = 'Photo de profil (facultatif)' }) {
  const [preview, setPreview] = useState(null);
  const [localError, setLocalError] = useState(null);
  useEffect(() => {
    if (!file) return setPreview(null);
    const url = URL.createObjectURL(file);
    setPreview(url);
    return () => URL.revokeObjectURL(url);
  }, [file]);
  const pick = (f) => {
    setLocalError(null);
    if (!f) return;
    if (!PHOTO_TYPES.includes(f.type)) return setLocalError('Formats acceptés : JPG, PNG ou WebP.');
    if (f.size > MAX_PHOTO) return setLocalError(`Photo trop lourde (${(f.size / 1048576).toFixed(1)} Mo) : 5 Mo maximum.`);
    onChange(f);
  };
  return (
    <Field label={label} id="s-photo" error={localError || error} help="JPG, PNG ou WebP · 5 Mo maximum. Visible publiquement.">
      <div className="avatar-pick">
        <div className={`avatar-preview ${preview ? 'has' : ''}`}>
          {preview ? <img src={preview} alt="Aperçu de la photo" /> : <Icon name="user" size={28} />}
        </div>
        <div className="row" style={{ gap: 8 }}>
          <label className="btn btn-sm" htmlFor="s-photo" style={{ cursor: 'pointer' }}>
            {file ? 'Changer la photo' : 'Choisir une photo'}
          </label>
          <input id="s-photo" type="file" accept="image/jpeg,image/png,image/webp" className="sr-only" onChange={(e) => pick(e.target.files[0])} />
          {file && <button type="button" className="btn btn-sm btn-ghost" onClick={() => onChange(null)}>Retirer</button>}
        </div>
      </div>
    </Field>
  );
}

/** Étape 2 : formulaire du type choisi (/inscription/gamer ou /inscription/organisateur), puis code e-mail. */
export function SignupForm() {
  const { type } = useParams();
  const conf = ACCOUNT_TYPES[type];
  const organizer = conf?.key === 'organizer';
  useDocumentTitle(organizer ? 'Inscription organisateur' : 'Inscription gamer');
  const { signup, verifySignup, user } = useAuth();
  const [params] = useSearchParams();
  const navigate = useNavigate();
  const next = safeNext(params.get('suite'));
  const suffix = params.get('suite') ? `?suite=${encodeURIComponent(next)}` : '';
  const draftType = conf?.key || 'x';
  const [draft] = useState(() => readDraft(draftType));
  const { form, set, setValue, errors, setErrors, error, busy, run } = useForm({
    email: '',
    password: '',
    password_confirm: '',
    gamertag: '',
    organization_name: '',
    phone: '',
    city: '',
    commune: '',
    ...(draft?.fields || {}),
    photo: null,
    privacy_accepted: false,
  });
  // { email, dev_code } : étape « saisir le code », restaurée après un rechargement
  const [pending, setPendingState] = useState(() => (draft?.pending ? { email: draft.pending.email } : null));
  const safeFields = () => Object.fromEntries(SAFE_FIELDS.map((k) => [k, form[k]]));
  const setPending = (p) => {
    setPendingState(p);
    writeDraft(draftType, { fields: safeFields(), pending: p ? { email: p.email } : null });
  };
  if (!conf) return <Navigate to={`/inscription${suffix}`} replace />;
  if (user) return <Navigate to={next} replace />;

  const submit = (e) => {
    e.preventDefault();
    const errs = {};
    if (!form.gamertag.trim()) errs.gamertag = organizer ? 'Le pseudo est obligatoire.' : 'Le gamertag est obligatoire.';
    if (!/^\S+@\S+\.\S+$/.test(form.email)) errs.email = 'Adresse e-mail invalide.';
    if (!form.phone.trim()) errs.phone = 'Le numéro de téléphone est obligatoire.';
    else if (!phoneValid(form.phone)) errs.phone = 'Numéro invalide : 10 chiffres (ex. 07 07 07 07 07) ou format international +XXX…';
    if (!organizer) {
      if (!form.city.trim()) errs.city = 'Choisis ta ville.';
      if (!form.commune.trim()) errs.commune = 'Indique ta commune.';
    }
    if (form.password.length < 8) errs.password = 'Le mot de passe doit contenir au moins 8 caractères.';
    if (form.password_confirm !== form.password) errs.password_confirm = 'Les mots de passe ne correspondent pas.';
    if (!form.privacy_accepted) errs.privacy_accepted = 'Tu dois accepter la politique de confidentialité.';
    if (Object.keys(errs).length) return setErrors(errs);
    run(async () => {
      const fd = new FormData();
      fd.append('account_type', conf.key);
      for (const k of ['email', 'password', 'password_confirm', 'gamertag', 'organization_name', 'phone', 'city', 'commune']) fd.append(k, form[k]);
      fd.append('privacy_accepted', 'true');
      if (form.photo) fd.append('avatar', form.photo);
      const r = await signup(fd);
      setPending({ email: r.email, dev_code: r.dev_code });
      window.scrollTo({ top: 0, behavior: 'smooth' });
    });
  };

  const done = () => {
    if (organizer) navigate('/admin/import', { replace: true });
    else navigate(next === '/profil' ? '/profil?onglet=comptes' : next, { replace: true });
  };

  if (pending) {
    return (
      <main className="main narrow">
        <VerifyCode
          email={pending.email}
          devCode={pending.dev_code}
          onBack={() => setPending(null)}
          onVerify={async (code) => {
            await verifySignup(pending.email, code);
            clearDraft(draftType);
            done();
          }}
          onResend={async () => {
            const r = await api.post('/auth/register/resend', { email: pending.email });
            setPending({ ...pending, dev_code: r.dev_code });
            return r.message;
          }}
        />
      </main>
    );
  }

  return (
    <main className="main narrow">
      <BackLink to={`/inscription${suffix}`} label="Changer de profil" />
      <div className="signup-banner">
        <img src={conf.img} alt="" />
        <div className="signup-banner-body">
          <div className="eyebrow">{organizer ? 'Compte organisateur' : 'Compte gamer'}</div>
          <h1 className="h2" style={{ margin: '6px 0 4px', textTransform: 'uppercase' }}>{conf.title}</h1>
          <p className="small" style={{ color: '#d3d7de', margin: 0 }}>{conf.text}</p>
        </div>
      </div>
      <form noValidate onSubmit={submit}>
        {organizer && (
          <Field label="Structure / association (facultatif)" id="s-org" help="Affiché comme organisateur sur tes tournois.">
            <input id="s-org" className="input" value={form.organization_name} onChange={set('organization_name')} maxLength={120} />
          </Field>
        )}
        <Field label={organizer ? 'Pseudo *' : 'Gamertag / pseudo *'} id="s-gt" error={errors.gamertag} help="Unique dans la communauté, visible publiquement.">
          <input id="s-gt" className="input" value={form.gamertag} onChange={set('gamertag')} maxLength={40} autoComplete="nickname" aria-invalid={Boolean(errors.gamertag)} />
        </Field>
        <PhotoPicker file={form.photo} onChange={(f) => setValue('photo', f)} error={errors.avatar} label={organizer ? 'Photo ou logo (facultatif)' : 'Photo de profil (facultatif)'} />
        {!organizer && (
          <LocationFields
            idPrefix="s"
            required
            city={form.city}
            commune={form.commune}
            errors={errors}
            onChange={({ city, commune }) => {
              setValue('city', city);
              setValue('commune', commune);
            }}
          />
        )}
        <Field
          label="Numéro de téléphone *"
          id="s-phone"
          error={errors.phone}
          help={organizer ? 'Pour que l’équipe puisse te joindre au sujet de tes tournois. Jamais affiché publiquement.' : 'Pour te joindre le jour du tournoi. Jamais affiché publiquement.'}
        >
          <input id="s-phone" className="input" type="tel" inputMode="tel" autoComplete="tel" placeholder="07 07 07 07 07" value={form.phone} onChange={set('phone')} maxLength={30} aria-invalid={Boolean(errors.phone)} />
        </Field>
        <Field label="E-mail *" id="s-email" error={errors.email} help="Un code de confirmation y sera envoyé. Jamais affiché publiquement.">
          <input id="s-email" className="input" type="email" autoComplete="email" value={form.email} onChange={set('email')} aria-invalid={Boolean(errors.email)} />
        </Field>
        <Field label="Mot de passe *" id="s-pw" error={errors.password} help="8 caractères minimum.">
          <PasswordInput id="s-pw" autoComplete="new-password" value={form.password} onChange={set('password')} aria-invalid={Boolean(errors.password)} />
        </Field>
        <Field label="Confirmer le mot de passe *" id="s-pw2" error={errors.password_confirm}>
          <PasswordInput id="s-pw2" autoComplete="new-password" value={form.password_confirm} onChange={set('password_confirm')} aria-invalid={Boolean(errors.password_confirm)} />
        </Field>
        <label className="checkrow">
          <input type="checkbox" checked={form.privacy_accepted} onChange={set('privacy_accepted')} aria-label="J'accepte la politique de confidentialité" />
          <span>
            J'accepte la <Link to="/confidentialite" className="linkbtn" target="_blank">politique de confidentialité</Link>.
          </span>
        </label>
        {errors.privacy_accepted && <div className="field-error" role="alert">{errors.privacy_accepted}</div>}
        <ErrorBox error={error} />
        <button className="btn btn-primary btn-block" style={{ marginTop: 12 }} disabled={busy}>
          {busy ? 'Envoi du code…' : organizer ? 'Créer mon compte organisateur' : 'Créer mon compte gamer'}
        </button>
      </form>
      <p className="note">
        Déjà inscrit ? <Link to={`/connexion${suffix}`} className="linkbtn">Se connecter</Link>
      </p>
    </main>
  );
}

/** Saisie du code à 6 chiffres reçu par e-mail. */
function VerifyCode({ email, devCode, onVerify, onResend, onBack, title = 'Vérifie ta boîte mail.', submitLabel = 'Confirmer', children }) {
  const [code, setCode] = useState('');
  const [error, setError] = useState(null);
  const [info, setInfo] = useState(null);
  const [busy, setBusy] = useState(false);
  const [left, restart] = useCooldown(60);

  const verify = async (c = code) => {
    if (c.length !== 6) return setError({ message: 'Saisis les 6 chiffres du code.' });
    setBusy(true);
    setError(null);
    try {
      await onVerify(c);
    } catch (e) {
      setError(e);
      setCode('');
    } finally {
      setBusy(false);
    }
  };
  const resend = async () => {
    setError(null);
    try {
      setInfo(await onResend());
      restart();
    } catch (e) {
      setError(e);
    }
  };

  return (
    <div className="panel" style={{ padding: 22 }}>
      <div className="eyebrow">Code de confirmation</div>
      <h1 className="h2" style={{ marginTop: 8 }}>{title}</h1>
      <p className="sub">
        Un code à 6 chiffres a été envoyé à <b style={{ color: 'var(--text)' }}>{email}</b>. Il est valable 15 minutes. Pense à regarder dans les
        spams.
      </p>
      <form
        onSubmit={(e) => {
          e.preventDefault();
          verify();
        }}
      >
        <OtpInput value={code} onChange={setCode} onComplete={children ? undefined : verify} disabled={busy} invalid={Boolean(error)} />
        {children}
        {devCode && (
          <div className="alert info dev-code">
            Mode développement (aucun serveur e-mail configuré) : ton code est <b>{devCode}</b>.
          </div>
        )}
        {info && !error && <div className="alert success">{info}</div>}
        <ErrorBox error={error} />
        <button className="btn btn-primary btn-block" style={{ marginTop: 10 }} disabled={busy || code.length !== 6}>
          {busy ? 'Vérification…' : submitLabel}
        </button>
      </form>
      <div className="between" style={{ marginTop: 14 }}>
        <button type="button" className="linkbtn" onClick={onBack}>Modifier l'adresse</button>
        <button type="button" className="linkbtn" onClick={resend} disabled={left > 0} style={left > 0 ? { opacity: 0.5, cursor: 'default' } : undefined}>
          {left > 0 ? `Renvoyer le code (${left} s)` : 'Renvoyer le code'}
        </button>
      </div>
    </div>
  );
}

/** Mot de passe oublié : e-mail → code à 6 chiffres → page « nouveau mot de passe » (avec confirmation). */
export function Forgot() {
  useDocumentTitle('Mot de passe oublié');
  const navigate = useNavigate();
  const [draft] = useState(() => readDraft('reset'));
  const { form, set, errors, setErrors, error, busy, run } = useForm({ email: draft?.fields?.email || '', password: '', password_confirm: '' });
  // Étape « code » restaurée si la page a été rechargée (seul l'e-mail est conservé)
  const [step, setStepState] = useState(() => (draft?.pending ? {} : null)); // { dev_code }
  const [done, setDone] = useState(false);
  const [verifiedCode, setVerifiedCode] = useState(null); // code validé par le serveur (étape 3)
  const setStep = (v) => {
    setStepState(v);
    setVerifiedCode(null);
    writeDraft('reset', { fields: { email: form.email }, pending: v ? { email: form.email } : null });
  };

  const ask = (e) => {
    e?.preventDefault();
    if (!/^\S+@\S+\.\S+$/.test(form.email)) return setErrors({ email: 'Adresse e-mail invalide.' });
    run(async () => {
      const r = await api.post('/auth/forgot', { email: form.email });
      setStep({ dev_code: r.dev_code });
    });
  };

  if (done) {
    return (
      <main className="main narrow">
        <div className="alert success" role="status">Ton mot de passe a été modifié. Tu peux te connecter avec le nouveau.</div>
        <button className="btn btn-primary" onClick={() => navigate('/connexion')}>Se connecter</button>
      </main>
    );
  }

  // Étape 3 : code validé → choix du nouveau mot de passe (page à part)
  if (step && verifiedCode) {
    const mismatch = form.password_confirm && form.password !== form.password_confirm;
    return (
      <main className="main narrow">
        <div className="panel" style={{ padding: 22 }}>
          <div className="eyebrow">Code validé</div>
          <h1 className="h2" style={{ marginTop: 8 }}>Choisis un nouveau mot de passe.</h1>
          <p className="sub">Pour le compte <b style={{ color: 'var(--text)' }}>{form.email}</b>.</p>
          <form
            noValidate
            onSubmit={(e) => {
              e.preventDefault();
              if (form.password.length < 8) return setErrors({ password: 'Le mot de passe doit contenir au moins 8 caractères.' });
              if (form.password !== form.password_confirm) return setErrors({ password_confirm: 'Les mots de passe ne correspondent pas.' });
              run(async () => {
                try {
                  await api.post('/auth/reset', { email: form.email, code: verifiedCode, password: form.password, password_confirm: form.password_confirm });
                } catch (err) {
                  // Code expiré entre-temps : retour à la saisie du code
                  if (err.fields?.code) setVerifiedCode(null);
                  throw err;
                }
                clearDraft('reset');
                setDone(true);
              });
            }}
          >
            <Field label="Nouveau mot de passe" id="f-pw" error={errors.password} help="8 caractères minimum.">
              <PasswordInput id="f-pw" value={form.password} onChange={set('password')} autoComplete="new-password" autoFocus />
            </Field>
            <Field label="Confirmer le nouveau mot de passe" id="f-pw2" error={errors.password_confirm || (mismatch ? 'Les mots de passe ne correspondent pas.' : null)}>
              <PasswordInput id="f-pw2" value={form.password_confirm} onChange={set('password_confirm')} autoComplete="new-password" />
            </Field>
            <ErrorBox error={error} />
            <button className="btn btn-primary btn-block" style={{ marginTop: 16 }} disabled={busy}>
              {busy ? 'Enregistrement…' : 'Changer mon mot de passe'}
            </button>
          </form>
        </div>
      </main>
    );
  }

  // Étape 2 : saisie du code reçu par e-mail (vérifié dès que les 6 chiffres sont saisis)
  if (step) {
    return (
      <main className="main narrow">
        <VerifyCode
          email={form.email}
          devCode={step.dev_code}
          title="Saisis le code reçu par e-mail."
          submitLabel="Valider le code"
          onBack={() => setStep(null)}
          onResend={async () => {
            const r = await api.post('/auth/forgot', { email: form.email });
            setStep({ dev_code: r.dev_code });
            return 'Un nouveau code a été envoyé.';
          }}
          onVerify={async (code) => {
            await api.post('/auth/reset/verify', { email: form.email, code });
            setVerifiedCode(code);
          }}
        />
      </main>
    );
  }

  return (
    <main className="main narrow">
      <div className="eyebrow">Récupération de compte</div>
      <h1 className="h2">Mot de passe oublié</h1>
      <form noValidate onSubmit={ask}>
        <p className="sub">Saisis l'e-mail de ton compte (gamer ou organisateur) : tu recevras un code à 6 chiffres pour choisir un nouveau mot de passe.</p>
        <Field label="E-mail" id="f-email" error={errors.email}>
          <input id="f-email" className="input" type="email" value={form.email} onChange={set('email')} autoComplete="email" />
        </Field>
        {/* Adresse inconnue : message sous le champ + lien pour créer un compte (pas de doublon dans l'encadré) */}
        {errors.email && error?.status === 400 && /Aucun compte/.test(error.message) ? (
          <p className="small" style={{ marginTop: 6 }}>
            Pas encore de compte ? <Link to="/inscription" className="linkbtn">Crée ton compte</Link>
          </p>
        ) : (
          <ErrorBox error={error} />
        )}
        <button className="btn btn-primary btn-block" style={{ marginTop: 16 }} disabled={busy}>{busy ? 'Envoi…' : 'Recevoir un code'}</button>
      </form>
      <p className="note"><Link to="/connexion" className="linkbtn">Retour à la connexion</Link></p>
    </main>
  );
}

/** Réinitialisation via un lien généré par un administrateur. */
export function Reset() {
  useDocumentTitle('Nouveau mot de passe');
  const [params] = useSearchParams();
  const { form, set, errors, setErrors, error, busy, run } = useForm({ password: '', password_confirm: '' });
  const [done, setDone] = useState(false);
  if (!params.get('token')) return <Navigate to="/mot-de-passe-oublie" replace />;
  return (
    <main className="main narrow">
      <h1 className="h2">Nouveau mot de passe</h1>
      {done ? (
        <div className="alert success">Mot de passe modifié. <Link to="/connexion" className="linkbtn">Se connecter</Link></div>
      ) : (
        <form
          noValidate
          onSubmit={(e) => {
            e.preventDefault();
            if (form.password !== form.password_confirm) return setErrors({ password_confirm: 'Les mots de passe ne correspondent pas.' });
            run(async () => {
              await api.post('/auth/reset', { token: params.get('token'), password: form.password, password_confirm: form.password_confirm });
              setDone(true);
            });
          }}
        >
          <Field label="Nouveau mot de passe" id="r-pw" error={errors.password} help="8 caractères minimum.">
            <PasswordInput id="r-pw" value={form.password} onChange={set('password')} autoComplete="new-password" />
          </Field>
          <Field label="Confirmer le mot de passe" id="r-c" error={errors.password_confirm}>
            <PasswordInput id="r-c" value={form.password_confirm} onChange={set('password_confirm')} autoComplete="new-password" />
          </Field>
          <ErrorBox error={error} />
          <button className="btn btn-primary btn-block" style={{ marginTop: 16 }} disabled={busy}>Valider</button>
        </form>
      )}
    </main>
  );
}
