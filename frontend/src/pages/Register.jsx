import { useEffect, useState } from 'react';
import { Link, Navigate, useParams } from 'react-router-dom';
import { useFetch, useDocumentTitle } from '../lib/hooks.js';
import { useAuth } from '../lib/auth.jsx';
import { api } from '../lib/api.js';
import { fmtDateLong, fmtTime, FIELD_LABELS, REGISTRATION_STATUS } from '../lib/format.js';
import { BackLink, ErrorBox, Field, Loading } from '../components/ui.jsx';

/** UI-03 : formulaire d'inscription configurable par tournoi. */
export default function Register() {
  useDocumentTitle('Inscription');
  const { slug } = useParams();
  const { user, refresh } = useAuth();
  const { data, loading, error } = useFetch(`/tournaments/${slug}`, [user?.id]);
  const t = data?.tournament;
  const [form, setForm] = useState(null);
  const [fieldErrors, setFieldErrors] = useState({});
  const [submitError, setSubmitError] = useState(null);
  const [submitting, setSubmitting] = useState(false);
  const [done, setDone] = useState(null);

  useEffect(() => {
    if (user && !form) setForm({ gamertag: user.gamertag, display_name: user.display_name || '', discord: user.discord || '', phone: user.phone || '', note: '', rules_accepted: false });
  }, [user, form]);

  if (!user) return <Navigate to={`/connexion?suite=/tournois/${slug}/inscription`} replace />;
  if (loading || !form) return <main className="main narrow"><Loading /></main>;
  if (error) return <main className="main narrow"><ErrorBox error={error} /></main>;

  const fields = Object.keys(FIELD_LABELS)
    .map((k) => [k, t.registration_fields?.[k] || 'hidden'])
    .filter(([, mode]) => mode !== 'hidden');
  const myReg = t.my_registration && t.my_registration.status !== 'cancelled' ? t.my_registration : null;

  const submit = async (e) => {
    e.preventDefault();
    const errs = {};
    if (!form.gamertag.trim()) errs.gamertag = 'Le gamertag est obligatoire.';
    for (const [k, mode] of fields) if (mode === 'required' && !String(form[k] || '').trim()) errs[k] = 'Ce champ est obligatoire.';
    if (!form.rules_accepted) errs.rules_accepted = 'Tu dois accepter le règlement.';
    setFieldErrors(errs);
    if (Object.keys(errs).length) return;
    setSubmitting(true);
    setSubmitError(null);
    try {
      const { registration } = await api.post(`/me/tournaments/${t.slug}/registration`, form);
      setDone(registration);
      refresh();
    } catch (err) {
      setSubmitError(err);
      setFieldErrors(err.fields || {});
    } finally {
      setSubmitting(false);
    }
  };

  if (done) {
    const s = REGISTRATION_STATUS[done.status];
    return (
      <main className="main narrow">
        <div className="eyebrow">Inscription enregistrée</div>
        <h1 className="h1" style={{ fontSize: 30 }}>{done.status === 'waitlisted' ? "Tu es sur liste d'attente." : "C'est validé !"}</h1>
        <div className={`statusbox ${s.tone}`} style={{ marginTop: 16 }} role="status">
          Statut : <b>{s.label}</b> pour <b>{t.title}</b> — {fmtDateLong(t.starts_at)} à {fmtTime(t.starts_at)}.
          {done.status === 'waitlisted' && <div className="small" style={{ marginTop: 6 }}>Tu seras confirmé automatiquement si une place se libère.</div>}
        </div>
        <p className="sub" style={{ marginTop: 14 }}>
          Ton inscription ne vaut pas présence : le jour J, l'organisation validera ta présence au check-in. Active les notifications dans ton
          profil pour recevoir les rappels.
        </p>
        <div className="row" style={{ marginTop: 18 }}>
          <Link to="/profil?onglet=inscriptions" className="btn btn-primary">Voir mes inscriptions</Link>
          <Link to={`/tournois/${t.slug}`} className="btn btn-ghost">Retour au tournoi</Link>
        </div>
      </main>
    );
  }

  const set = (k) => (e) => setForm({ ...form, [k]: e.target.type === 'checkbox' ? e.target.checked : e.target.value });
  const open = ['open', 'waitlist'].includes(t.registration_state);

  return (
    <main className="main narrow">
      <BackLink to={`/tournois/${t.slug}`} label="Détail du tournoi" />
      <div className="eyebrow">Inscription au tournoi</div>
      <h1 className="h1" style={{ fontSize: 30 }}>Confirme ta<br />participation.</h1>
      <p className="sub">Vérifie tes informations avant de valider ton inscription.</p>

      <div className="panel" style={{ marginTop: 18 }}>
        <div className="eyebrow">Événement sélectionné</div>
        <div className="paneltitle" style={{ fontSize: 17, marginTop: 8 }}>{t.title}</div>
        <p>{fmtDateLong(t.starts_at)} · {fmtTime(t.starts_at)}{t.venue ? ` · ${t.venue}` : ''}</p>
      </div>

      {myReg && <div className="alert info">Tu es déjà inscrit à ce tournoi (statut : {REGISTRATION_STATUS[myReg.status].label}).</div>}
      {!open && !myReg && <div className="alert warn">Les inscriptions à ce tournoi ne sont pas ouvertes.</div>}
      {t.registration_state === 'waitlist' && !myReg && <div className="alert warn">Le tournoi est complet : ta demande sera placée sur liste d'attente.</div>}

      {open && !myReg && (
        <form onSubmit={submit} noValidate>
          <Field label="Gamertag / pseudo *" id="gamertag" error={fieldErrors.gamertag} help="Il sera mis à jour dans ton profil.">
            <input id="gamertag" className="input" value={form.gamertag} onChange={set('gamertag')} aria-invalid={Boolean(fieldErrors.gamertag)} autoComplete="nickname" required maxLength={40} />
          </Field>
          {fields.map(([k, mode]) => (
            <Field key={k} id={k} label={`${FIELD_LABELS[k]}${mode === 'required' ? ' *' : ' (facultatif)'}`} error={fieldErrors[k]}>
              {k === 'note' ? (
                <textarea id={k} className="input" value={form[k]} onChange={set(k)} maxLength={300} aria-invalid={Boolean(fieldErrors[k])} />
              ) : (
                <input
                  id={k}
                  className="input"
                  value={form[k]}
                  onChange={set(k)}
                  aria-invalid={Boolean(fieldErrors[k])}
                  type={k === 'phone' ? 'tel' : 'text'}
                  placeholder={k === 'discord' ? 'Ex. joueur#0000' : k === 'phone' ? 'Ex. +225 07 00 00 00 00' : undefined}
                  maxLength={k === 'display_name' ? 80 : 60}
                />
              )}
            </Field>
          ))}
          <label className="checkrow">
            <input type="checkbox" checked={form.rules_accepted} onChange={set('rules_accepted')} aria-invalid={Boolean(fieldErrors.rules_accepted)} />
            <span>Je confirme avoir lu le règlement et les conditions de participation de ce tournoi.</span>
          </label>
          {fieldErrors.rules_accepted && <div className="field-error" role="alert">{fieldErrors.rules_accepted}</div>}
          <ErrorBox error={submitError} />
          <button className="btn btn-primary btn-block" disabled={submitting}>
            {submitting ? 'Validation…' : 'Confirmer mon inscription'}
          </button>
          <p className="note">Après validation, ton statut d'inscription sera visible dans ton profil. Tes coordonnées ne sont jamais affichées publiquement.</p>
        </form>
      )}
    </main>
  );
}
