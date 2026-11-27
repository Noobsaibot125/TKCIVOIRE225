import { useEffect, useState } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import { api } from '../lib/api.js';
import { useAuth } from '../lib/auth.jsx';
import { useFetch } from '../lib/hooks.js';
import { fmtDateShort } from '../lib/format.js';
import { ErrorBox, Field, Loading, Modal, PasswordInput, Pill, useToast } from './ui.jsx';
import OtpInput from './OtpInput.jsx';
import Icon from './Icon.jsx';

/** Recherche le profil start.gg pendant la saisie et affiche le gamertag trouvé. */
function ProfilePreview({ reference, onStatus }) {
  const [state, setState] = useState(null);
  const [popup, setPopup] = useState(null);
  useEffect(() => {
    const ref = reference.trim();
    if (ref.length < 6) return setState(null);
    setState({ loading: true });
    const t = setTimeout(() => {
      api
        .get(`/integrations/startgg/profile?ref=${encodeURIComponent(ref)}`)
        .then((p) => {
          setState({ profile: p });
          // Profil déjà lié dans la base : on le signale tout de suite par une fenêtre
          if (p.status === 'taken' || p.status === 'mine') setPopup(p);
        })
        .catch((e) => setState({ error: e.message }));
    }, 500);
    return () => clearTimeout(t);
  }, [reference]);
  useEffect(() => {
    onStatus?.(state?.profile?.status || (state?.loading ? 'loading' : null));
  }, [state, onStatus]);
  if (!state) return null;
  if (state.loading) return <p className="small">Recherche du profil…</p>;
  if (state.error) return <p className="field-error">{state.error}</p>;
  const p = state.profile;
  const label = {
    free: 'Profil trouvé',
    imported: 'Profil trouvé · des résultats importés seront rattachés à ton compte',
    mine: 'Ce profil est déjà lié à ton compte',
    taken: 'Ce profil est déjà lié à un autre compte',
  }[p.status];
  const blocked = p.status === 'taken' || p.status === 'mine';
  return (
    <>
      <div className={`alert ${blocked ? 'error' : 'success'}`}>
        {blocked ? '✖' : '✔'} {label} : <b>{p.gamertag}</b>{' '}
        <a href={p.url} target="_blank" rel="noreferrer" className="linkbtn">vérifier</a>
      </div>
      {popup && (
        <Modal title={popup.status === 'mine' ? 'Profil déjà lié' : 'Profil déjà utilisé'} onClose={() => setPopup(null)}>
          <p>
            {popup.status === 'mine' ? (
              <>Le profil start.gg <b>{popup.gamertag}</b> est déjà lié à ton compte.</>
            ) : (
              <>
                Le profil start.gg <b>{popup.gamertag}</b> est déjà lié à un autre compte du site : il ne peut pas être lié une deuxième fois. Vérifie
                que c'est bien le lien de <b>ton</b> profil. Si c'est le tien et que tu n'as rien lié, contacte l'organisation.
              </>
            )}
          </p>
          <button type="button" className="btn btn-primary" style={{ marginTop: 14 }} onClick={() => setPopup(null)}>J'ai compris</button>
        </Modal>
      )}
    </>
  );
}

const CLAIM_STATUS = { pending: ['En attente', 'amber'], approved: ['Liée', 'green'], rejected: ['Refusée / annulée', 'grey'] };

/** Étapes de la liaison instantanée : code à coller dans la bio start.gg, puis vérification. */
function VerifyClaim({ claim, onDone, onSwitch }) {
  const toast = useToast();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState(null);
  const copy = async () => {
    try {
      await navigator.clipboard.writeText(claim.verify_code);
      toast('Code copié.');
    } catch {
      toast(`Copie impossible : recopie le code ${claim.verify_code} à la main.`, 'error');
    }
  };
  const verify = async () => {
    setBusy(true);
    setError(null);
    try {
      const r = await api.post(`/integrations/claims/${claim.id}/verify`);
      toast(
        `Profil start.gg ${r.gamertag || ''} lié !${r.registrations ? ` ${r.registrations} inscription(s) start.gg retrouvée(s).` : ''}${r.discovered ? ` ${r.discovered} de tes tournois ont été publiés sur le site.` : ''} Tu peux retirer le code de ta bio.`,
      );
      onDone();
    } catch (e) {
      setError(e);
    } finally {
      setBusy(false);
    }
  };
  const cancel = async () => {
    await api.del(`/integrations/claims/${claim.id}`);
    onDone();
  };
  return (
    <div className="panel" style={{ borderColor: 'var(--brand-border)' }}>
      <div className="paneltitle">Dernière étape : prouve que ce profil start.gg est à toi</div>
      <p className="small" style={{ marginBottom: 12 }}>
        Profil : <a className="linkbtn" href={claim.profile_ref} target="_blank" rel="noreferrer">{claim.profile_ref}</a>
      </p>
      <ol className="steps">
        <li>
          <b>Copie ce code :</b>
          <div className="row" style={{ marginTop: 6 }}>
            <code className="verify-code">{claim.verify_code}</code>
            <button type="button" className="btn btn-sm" onClick={copy}>Copier</button>
          </div>
        </li>
        <li>
          <b>Colle-le dans ta bio start.gg</b> : ouvre ton profil, clique sur <i>Edit Profile</i>, ajoute le code dans <i>Bio</i> puis enregistre (<i>Save</i>).
          <div style={{ marginTop: 6 }}>
            <a className="btn btn-sm" href={claim.profile_ref} target="_blank" rel="noreferrer">
              Ouvrir mon profil start.gg <Icon name="external" size={12} />
            </a>
          </div>
        </li>
        <li>
          <b>Reviens ici et clique sur « Vérifier »</b>. La liaison est immédiate ; tu pourras ensuite retirer le code de ta bio.
        </li>
      </ol>
      <ErrorBox error={error} />
      <div className="row" style={{ marginTop: 12 }}>
        <button type="button" className="btn btn-primary" onClick={verify} disabled={busy}>{busy ? 'Vérification…' : 'Vérifier'}</button>
        <button type="button" className="btn btn-ghost" onClick={cancel}>Annuler</button>
      </div>
      {onSwitch && (
        <button type="button" className="linkbtn" style={{ marginTop: 14 }} onClick={onSwitch}>
          Plus simple : confirmer avec mon mot de passe et un code e-mail
        </button>
      )}
    </div>
  );
}

/**
 * Gamers : le profil start.gg trouvé est confirmé avec le mot de passe du compte,
 * puis avec un code à 6 chiffres reçu par e-mail. L'étape « code » est gardée côté serveur :
 * revenir de l'application mail ne fait rien perdre.
 */
function PasswordOtpClaim({ claim, emailHint, onDone, onSwitch }) {
  const toast = useToast();
  const [step, setStep] = useState(claim.otp_pending ? 'code' : 'password');
  const [password, setPassword] = useState('');
  const [certify, setCertify] = useState(false);
  const [code, setCode] = useState('');
  const [sent, setSent] = useState({ email: emailHint, dev: null });
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState(null);

  const run = async (fn) => {
    setBusy(true);
    setError(null);
    try {
      await fn();
    } catch (e) {
      setError(e);
    } finally {
      setBusy(false);
    }
  };
  const sendCode = (e) => {
    e.preventDefault();
    if (!certify) return setError({ message: 'Coche la case pour confirmer que ce profil est le tien.' });
    if (!password) return setError({ message: 'Entre ton mot de passe.' });
    run(async () => {
      const r = await api.post(`/integrations/claims/${claim.id}/password`, { password, certify: true });
      setSent({ email: r.email_hint, dev: r.dev_code || null });
      setPassword('');
      setCode('');
      setStep('code');
    });
  };
  const confirm = (c = code) => {
    if (c.length !== 6) return setError({ message: 'Saisis les 6 chiffres du code.' });
    run(async () => {
      try {
        const r = await api.post(`/integrations/claims/${claim.id}/otp`, { code: c });
        toast(`Profil start.gg ${r.gamertag || ''} lié !${r.discovered ? ` ${r.discovered} tournoi(s) publié(s) sur le site.` : ''}${r.registrations ? ` ${r.registrations} inscription(s) start.gg retrouvée(s).` : ''}`);
        onDone();
      } catch (e) {
        setCode('');
        if (e.status === 409) setStep('password');
        throw e;
      }
    });
  };
  const cancel = async () => {
    await api.del(`/integrations/claims/${claim.id}`);
    onDone();
  };

  return (
    <div className="panel" style={{ borderColor: 'var(--brand-border)' }}>
      <div className="paneltitle">{step === 'password' ? 'Confirme que ce profil est le tien' : 'Vérifie ta boîte mail'}</div>
      <p className="small" style={{ marginBottom: 12 }}>
        Profil start.gg : <a className="linkbtn" href={claim.profile_ref} target="_blank" rel="noreferrer">{claim.profile_ref}</a>
      </p>
      {step === 'password' ? (
        <form onSubmit={sendCode} noValidate>
          <label className="check" style={{ display: 'flex', gap: 10, alignItems: 'flex-start', marginBottom: 12 }}>
            <input type="checkbox" checked={certify} onChange={(e) => setCertify(e.target.checked)} style={{ marginTop: 3 }} />
            <span className="small">
              Je confirme que ce profil start.gg est <b>le mien</b>. Lier le profil d'un autre joueur pour récupérer ses résultats entraîne la suspension du
              compte.
            </span>
          </label>
          <Field label="Mot de passe de ton compte" id="cl-pw" error={error?.fields?.password}>
            <PasswordInput id="cl-pw" autoComplete="current-password" value={password} onChange={(e) => setPassword(e.target.value)} />
          </Field>
          <ErrorBox error={error && !error.fields?.password ? error : null} />
          <div className="row" style={{ marginTop: 12 }}>
            <button className="btn btn-primary" disabled={busy}>{busy ? 'Envoi…' : 'Recevoir le code par e-mail'}</button>
            <button type="button" className="btn btn-ghost" onClick={cancel}>Annuler</button>
          </div>
          <button type="button" className="linkbtn" style={{ marginTop: 14 }} onClick={onSwitch}>
            Je préfère l'ancienne méthode : code dans ma bio start.gg
          </button>
        </form>
      ) : (
        <form
          onSubmit={(e) => {
            e.preventDefault();
            confirm();
          }}
        >
          <p className="small" style={{ marginBottom: 10 }}>
            Un code à 6 chiffres a été envoyé à <b>{sent.email || 'ton adresse e-mail'}</b>. Il est valable 15 minutes. Pense à regarder dans les spams.
          </p>
          <OtpInput value={code} onChange={setCode} onComplete={confirm} disabled={busy} invalid={Boolean(error)} />
          {sent.dev && (
            <div className="alert info dev-code">
              Mode développement (aucun serveur e-mail configuré) : ton code est <b>{sent.dev}</b>.
            </div>
          )}
          <ErrorBox error={error} />
          <div className="row" style={{ marginTop: 12 }}>
            <button className="btn btn-primary" disabled={busy || code.length !== 6}>{busy ? 'Vérification…' : 'Lier mon profil'}</button>
            <button type="button" className="btn btn-ghost" onClick={cancel}>Annuler</button>
          </div>
          <button type="button" className="linkbtn" style={{ marginTop: 12 }} onClick={() => { setError(null); setStep('password'); }}>
            Pas reçu de code ? En demander un nouveau
          </button>
        </form>
      )}
    </div>
  );
}

/**
 * Lien entre le compte joueur et ses profils start.gg / Challonge :
 * les résultats importés automatiquement sont rattachés à son compte et comptent pour son classement.
 */
export default function LinkedAccounts() {
  const toast = useToast();
  const { refresh, user } = useAuth();
  const isOrga = user?.role === 'organizer';
  const [params, setParams] = useSearchParams();
  const { data, loading, error, reload } = useFetch('/integrations/status');
  const [claim, setClaim] = useState({ provider: 'startgg', reference: '' });
  const [claimError, setClaimError] = useState(null);
  const [busy, setBusy] = useState(false);
  const [profileStatus, setProfileStatus] = useState(null);
  // Méthode simple (mot de passe + code e-mail) proposée à tous (mot de passe + code e-mail) proposée, code dans la bio en alternative
  const [method, setMethod] = useState('simple');

  useEffect(() => {
    const r = params.get('startgg');
    if (!r) return;
    if (r === 'ok') toast(params.get('recupere') ? 'Compte start.gg lié : tes résultats ont été rattachés à ton profil !' : 'Compte start.gg lié.');
    else toast(params.get('message') || 'Connexion start.gg impossible.', 'error');
    setParams({ onglet: 'comptes' }, { replace: true });
    refresh();
  }, [params, setParams, toast, refresh]);

  if (loading) return <Loading />;
  if (error) return <ErrorBox error={error} onRetry={reload} />;
  const sgg = data.accounts.find((a) => a.provider === 'startgg');
  const pendingSgg = !sgg && data.claims.find((c) => c.provider === 'startgg' && c.status === 'pending' && c.verify_code);

  const sendClaim = async (e) => {
    e.preventDefault();
    setBusy(true);
    setClaimError(null);
    try {
      const r = await api.post('/integrations/claims', claim);
      toast(r.message);
      setClaim({ ...claim, reference: '' });
      reload();
    } catch (err) {
      setClaimError(err);
    } finally {
      setBusy(false);
    }
  };
  const unlink = async () => {
    await api.del('/integrations/accounts/startgg');
    toast('Compte start.gg délié.');
    reload();
    refresh();
  };

  return (
    <div className="stack">
      <div className="panel">
        <div className="paneltitle">Pourquoi lier mes comptes ?</div>
        {isOrga ? (
          <p>
            Relie ton compte start.gg pour publier automatiquement sur le site <b>tous les tournois Tekken que tu organises</b> : ceux déjà passés et
            tous ceux que tu créeras à l'avenir (vérification toutes les 15 minutes). Ton compte organisateur ne reçoit aucun résultat ni point de
            joueur.
          </p>
        ) : (
          <p>
            Les résultats des tournois start.gg et Challonge sont récupérés automatiquement après chaque tournoi. Si tu as déjà joué, un profil a
            peut-être été créé à ton nom : lie ton compte pour récupérer tes résultats et tes points dans le classement.
          </p>
        )}
        <Link to="/guide/start-gg" className="linkbtn" style={{ display: 'inline-block', marginTop: 8 }}>
          Besoin d'aide ? Voir le guide pas à pas →
        </Link>
      </div>

      <div className="panel">
        <div className="between">
          <div className="paneltitle" style={{ margin: 0 }}>start.gg</div>
          {sgg && <Pill tone="green">Lié · {sgg.display_name || sgg.slug}</Pill>}
        </div>
        {sgg ? (
          <>
            <p style={{ marginTop: 8 }}>
              {isOrga
                ? 'Tes tournois Tekken start.gg, passés et à venir, sont publiés automatiquement sur le site et sur ta page organisateur.'
                : 'Tes inscriptions et résultats start.gg sont automatiquement associés à ton compte.'}
            </p>
            <div className="row" style={{ marginTop: 10 }}>
              {sgg.slug && (
                <a className="btn btn-sm" href={`https://www.start.gg/${sgg.slug}`} target="_blank" rel="noreferrer">
                  Voir mon profil start.gg <Icon name="external" size={12} />
                </a>
              )}
              <button className="btn btn-sm btn-danger" onClick={unlink}>Délier</button>
            </div>
          </>
        ) : data.startgg.oauth ? (
          <>
            <p style={{ marginTop: 8 }}>Connexion sécurisée via start.gg : tes résultats passés sont rattachés immédiatement, sans validation.</p>
            <a className="btn btn-primary" style={{ marginTop: 10 }} href="/api/integrations/startgg/connect?back=/profil?onglet=comptes">
              Connecter mon compte start.gg
            </a>
          </>
        ) : (
          <p style={{ marginTop: 8 }}>
            Pas encore lié. Colle le lien de ton profil ci-dessous, puis confirme avec ton mot de passe et le code reçu par e-mail.
          </p>
        )}
      </div>

      {pendingSgg &&
        (method === 'simple' ? (
          <PasswordOtpClaim
            key={pendingSgg.id}
            claim={pendingSgg}
            emailHint={data.email_hint}
            onDone={() => { reload(); refresh(); }}
            onSwitch={() => setMethod('bio')}
          />
        ) : (
          <VerifyClaim claim={pendingSgg} onDone={() => { reload(); refresh(); }} onSwitch={() => setMethod('simple')} />
        ))}

      {!sgg && !pendingSgg && (
      <form className="panel" onSubmit={sendClaim} noValidate>
        <div className="paneltitle">Lier mon profil {claim.provider === 'startgg' ? 'start.gg' : 'Challonge'}</div>
        <p>
          {isOrga
            ? 'Une fois ton profil lié, tes tournois start.gg sont retrouvés et publiés tout seuls. '
            : 'Une fois ton profil lié, tes inscriptions aux tournois start.gg importés apparaissent automatiquement dans « Mes inscriptions » et tes résultats comptent pour ton classement. '}
          Pour start.gg : colle le lien de ton profil, vérifie que c’est bien toi, puis confirme avec ton mot de passe et le code reçu par e-mail.
        </p>
        <Field label="Plateforme" id="cl-p">
          <select id="cl-p" className="input" value={claim.provider} onChange={(e) => setClaim({ provider: e.target.value, reference: '' })}>
            <option value="startgg">start.gg</option>
            <option value="challonge">Challonge</option>
          </select>
        </Field>
        {claim.provider === 'startgg' && (
          <div className="alert info" style={{ marginBottom: 0 }}>
            <b>Comment trouver le lien de mon profil ?</b> Ouvre start.gg, clique sur ta photo en haut à droite puis sur ton nom (« Profile »),
            et copie l'adresse de la page (elle ressemble à <code>start.gg/user/1a2b3c4d</code>).
            <div className="row" style={{ marginTop: 10 }}>
              <a className="btn btn-sm" href="https://www.start.gg/" target="_blank" rel="noreferrer">
                Ouvrir start.gg <Icon name="external" size={12} />
              </a>
            </div>
          </div>
        )}
        <Field
          label={claim.provider === 'startgg' ? 'Lien de ton profil start.gg' : 'Ton pseudo Challonge ou ton nom dans le tableau'}
          id="cl-ref"
          error={claimError?.fields?.reference}
          help={claim.provider === 'startgg' ? 'Ex. https://www.start.gg/user/1a2b3c4d' : 'Exactement comme affiché dans les résultats.'}
        >
          <input
            id="cl-ref"
            className="input"
            value={claim.reference}
            onChange={(e) => setClaim({ ...claim, reference: e.target.value })}
            maxLength={255}
            placeholder={claim.provider === 'startgg' ? 'https://www.start.gg/user/…' : ''}
          />
        </Field>
        {claim.provider === 'startgg' && <ProfilePreview reference={claim.reference} onStatus={setProfileStatus} />}
        <ErrorBox error={claimError && !claimError.fields?.reference ? claimError : null} />
        <button className="btn btn-primary" style={{ marginTop: 12 }} disabled={busy || claim.reference.length < 2 || (claim.provider === 'startgg' && ['taken', 'mine', 'loading'].includes(profileStatus))}>
          {busy ? 'Envoi…' : claim.provider === 'startgg' ? "C'est bien moi : continuer" : 'Lier ce profil'}
        </button>
      </form>
      )}

      {data.claims.some((c) => c !== pendingSgg) && (
        <div className="panel">
          <div className="paneltitle">Historique de mes demandes</div>
          {data.claims.filter((c) => c !== pendingSgg).map((c) => (
            <div className="mini" key={c.id}>
              <div>
                <b>{c.provider === 'startgg' ? 'start.gg' : 'Challonge'} · {c.profile_ref}</b>
                <span className="small">Envoyée le {fmtDateShort(c.created_at)}</span>
              </div>
              <Pill tone={CLAIM_STATUS[c.status][1]}>{CLAIM_STATUS[c.status][0]}</Pill>
            </div>
          ))}
        </div>
      )}
    </div>
  );
}
