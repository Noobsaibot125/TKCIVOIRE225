import { useCallback, useEffect, useRef, useState } from 'react';
import { Link, useNavigate, useParams } from 'react-router-dom';
import { useFetch, useDocumentTitle } from '../lib/hooks.js';
import { useAuth } from '../lib/auth.jsx';
import { api } from '../lib/api.js';
import { dayKey, PHASE, tournamentPhase, fmtDateLong, fmtDateTime, fmtDayMonth, fmtTime, REG_STATE, REGISTRATION_STATUS, ATTENDANCE_STATUS, RANKING_TYPES, HOMOLOGATION } from '../lib/format.js';
import Icon from '../components/Icon.jsx';
import { PhaseTag } from '../components/TournamentCard.jsx';
import { BackLink, DemoBadge, ErrorBox, Loading, Pill, StatusPill, useToast } from '../components/ui.jsx';
import { PublicBracket } from '../components/BracketView.jsx';
import StreamPanel from '../components/StreamPanel.jsx';

export default function TournamentDetail() {
  const { slug } = useParams();
  const { user } = useAuth();
  const navigate = useNavigate();
  const toast = useToast();
  const { data, loading, error, reload } = useFetch(`/tournaments/${slug}`, [user?.id]);
  const [busy, setBusy] = useState(false);
  const [actionError, setActionError] = useState(null);
  const [copied, setCopied] = useState(false);
  const copyTimer = useRef(null);
  const t = data?.tournament;
  useDocumentTitle(t?.title || 'Tournoi');

  useEffect(() => () => window.clearTimeout(copyTimer.current), []);

  // Gamer lié à start.gg pas encore vu comme inscrit : on vérifie tout de suite sur start.gg
  // (à l'ouverture de la page et au retour sur l'onglet après s'être inscrit là-bas).
  const [checking, setChecking] = useState(false);
  const needsCheck = Boolean(
    t && user && t.source === 'startgg' && t.startgg_linked && ['open', 'closed'].includes(t.status) &&
      !(t.my_registration && t.my_registration.status !== 'cancelled'),
  );
  const tSlug = t?.slug;
  const checkStartgg = useCallback(async () => {
    if (!tSlug) return false;
    setChecking(true);
    try {
      const r = await api.post(`/me/tournaments/${tSlug}/startgg-check`, {});
      if (r.my_registration) {
        await reload({ silent: true });
        return true;
      }
    } catch {
      /* vérification facultative */
    } finally {
      setChecking(false);
    }
    return false;
  }, [tSlug, reload]);
  useEffect(() => {
    if (!needsCheck) return undefined;
    checkStartgg();
    const onVisible = () => document.visibilityState === 'visible' && checkStartgg();
    document.addEventListener('visibilitychange', onVisible);
    return () => document.removeEventListener('visibilitychange', onVisible);
  }, [needsCheck, checkStartgg]);

  if (loading) return <main className="main"><Loading /></main>;
  if (error)
    return (
      <main className="main">
        <BackLink to="/tournois" label="Retour aux tournois" />
        <ErrorBox error={error} onRetry={error.status === 404 ? null : reload} />
      </main>
    );

  const state = REG_STATE[t.registration_state];
  const myReg = t.my_registration && t.my_registration.status !== 'cancelled' ? t.my_registration : null;
  const external = t.is_external;
  const providerName = t.source === 'startgg' ? 'start.gg' : 'Challonge';
  // Tournoi créé à la main avec un lien d'inscription externe (start.gg, Challonge…)
  const regLink = !external && t.registration_url ? t.registration_url : null;
  const regLinkOpen = Boolean(regLink) && t.status === 'open' && !(t.registration_deadline && new Date(t.registration_deadline) <= new Date());
  const canRegister = !external && !regLink && ['open', 'waitlist'].includes(t.registration_state) && !myReg && !t.cannot_register;
  const canUnregister = !external && myReg && t.allow_unregister && ['open', 'closed'].includes(t.status) && new Date(t.starts_at) > new Date();

  const unregister = async () => {
    if (!window.confirm('Confirmer ta désinscription de ce tournoi ?')) return;
    setBusy(true);
    setActionError(null);
    try {
      await api.del(`/me/tournaments/${t.slug}/registration`);
      toast('Ta désinscription est enregistrée.');
      reload();
    } catch (e) {
      setActionError(e);
    } finally {
      setBusy(false);
    }
  };

  const phase = tournamentPhase(t);
  const endsOtherDay = t.ends_at && dayKey(t.ends_at) !== dayKey(t.starts_at);
  const deadlinePassed = t.registration_deadline && new Date(t.registration_deadline) <= new Date();
  const meta = [
    { label: 'Date', value: fmtDateLong(t.starts_at) },
    {
      label: 'Heure',
      value: `${fmtTime(t.starts_at)}${t.ends_at ? ` – ${endsOtherDay ? `${fmtDayMonth(t.ends_at).toLowerCase()} ` : ''}${fmtTime(t.ends_at)}` : ''}`,
    },
    { label: 'Lieu', value: t.venue || 'À confirmer' },
    ...(t.registration_deadline
      ? [{ label: 'Clôture des inscriptions', value: fmtDateTime(t.registration_deadline), tone: deadlinePassed ? 'red' : undefined }]
      : []),
    { label: 'Statut', value: PHASE[phase].label, tone: phase === 'live' ? 'red' : phase === 'upcoming' ? 'blue' : undefined },
    { label: 'Inscription', value: state.label, tone: state.tone },
  ];

  const shareTournament = async () => {
    const url = new URL(`/tournois/${t.slug}`, window.location.origin).href;
    const text = `${t.title} · ${fmtDateLong(t.starts_at)}${t.venue ? ` · ${t.venue}` : ''}`;
    if (typeof navigator !== 'undefined' && navigator.share) {
      try {
        await navigator.share({ title: `${t.title} — Tekken Côte d'Ivoire`, text, url });
        return;
      } catch (err) {
        if (err?.name === 'AbortError') return;
      }
    }
    try {
      if (navigator.clipboard?.writeText) {
        await navigator.clipboard.writeText(url);
      } else {
        const ta = document.createElement('textarea');
        ta.value = url;
        ta.setAttribute('readonly', '');
        ta.style.position = 'fixed';
        ta.style.opacity = '0';
        document.body.appendChild(ta);
        ta.select();
        document.execCommand('copy');
        document.body.removeChild(ta);
      }
      setCopied(true);
      toast('Lien du tournoi copié.');
      window.clearTimeout(copyTimer.current);
      copyTimer.current = window.setTimeout(() => setCopied(false), 2500);
    } catch {
      toast('Impossible de copier le lien.', 'error');
    }
  };

  return (
    <main className="main">
      <div className="detail-topbar">
        <BackLink to="/tournois" label="Retour aux tournois" />
        <button
          type="button"
          className={`btn btn-sm share-btn ${copied ? 'btn-success' : 'btn-ghost'}`}
          onClick={shareTournament}
          aria-label="Partager le lien de ce tournoi"
        >
          <Icon name={copied ? 'check' : 'share'} size={14} />
          {copied ? 'Lien copié' : 'Partager'}
        </button>
      </div>
      <div className="detail-layout">
        <div>
          <div className={`poster ${t.poster_url ? 'has-img' : ''}`} style={t.poster_url ? { backgroundImage: `url(${t.poster_url})` } : undefined}>
            <div className="row" style={{ gap: 6 }}>
              <PhaseTag t={t} />
              {t.visibility === 'private' && <span className="tag tag-soft" title="Visible uniquement par lien">🔒 Privé</span>}
              {t.is_demo && <span className="tag">Événement démo</span>}
              {t.game_version && <span className="tag" style={{ background: '#1b1e27', borderColor: '#393e4b', color: '#c9cdd5' }}>{t.game_version}</span>}
            </div>
            <div>
              <div className="posterword">{t.title}</div>
              <div className="postersub">Tekken Côte d'Ivoire</div>
            </div>
          </div>
          <h1 className="detailtitle">
            {t.title} <DemoBadge show={t.is_demo} />
          </h1>
          {t.subtitle && <p className="sub">{t.subtitle}</p>}

          <div className="metagrid">
            {meta.map((m) => (
              <div className="metacard" key={m.label}>
                <span className="label">{m.label}</span>
                <b style={m.tone === 'green' ? { color: '#7cdda3' } : m.tone === 'red' ? { color: '#ff8a8e' } : m.tone === 'amber' ? { color: '#f1c77d' } : m.tone === 'blue' ? { color: '#9cc3f5' } : undefined}>{m.value}</b>
              </div>
            ))}
          </div>

          {t.status === 'cancelled' && (
            <div className="statusbox red" role="alert" style={{ marginBottom: 12 }}>
              <b>Tournoi annulé.</b> {t.cancelled_reason || ''}
            </div>
          )}

          <StreamPanel stream={t.stream} completed={['completed', 'past'].includes(phase)} />

          <div className="panel">
            <div className="paneltitle">À propos du tournoi</div>
            <p>{t.description || "Consulte les informations de l'organisateur avant de t'inscrire. Le règlement, le format, les frais et les éventuelles récompenses seront publiés ici."}</p>
          </div>
          <div className="panel">
            <div className="paneltitle">Informations pratiques</div>
            <p>
              {t.address && <><b>Adresse :</b> {t.address}{'\n'}</>}
              {t.practical_info || "Le lieu exact, les conditions d'accès et les consignes seront confirmés par l'organisation."}
            </p>
          </div>
          {(t.format || t.entry_fee || t.payment_instructions || t.rewards || t.organizer_name) && (
            <div className="panel">
              <div className="paneltitle">Format & participation</div>
              <p>
                {t.organizer_name && (
                  <>
                    <b>Organisation :</b>{' '}
                    {t.organizer_gamertag ? (
                      <Link to={`/joueurs/${encodeURIComponent(t.organizer_gamertag)}`} className="linkbtn">{t.organizer_name}</Link>
                    ) : (
                      t.organizer_name
                    )}
                    {'\n'}
                  </>
                )}
                {t.format && <><b>Format :</b> {t.format}{'\n'}</>}
                {t.entry_fee && <><b>Frais de participation :</b> {t.entry_fee}{'\n'}</>}
                {t.payment_instructions && <><b>Paiement :</b> {t.payment_instructions}{'\n'}</>}
                {t.rewards && <><b>Récompenses :</b> {t.rewards}</>}
              </p>
              {t.payment_instructions && <p className="small" style={{ marginTop: 8 }}>Aucun paiement n'est effectué dans l'application.</p>}
            </div>
          )}
          {t.rules_text && (
            <details className="panel">
              <summary className="paneltitle" style={{ cursor: 'pointer', marginBottom: 0 }}>Règlement</summary>
              <p style={{ marginTop: 10 }}>{t.rules_text}</p>
            </details>
          )}
          {(t.contact || t.external_link) && (
            <div className="panel">
              <div className="paneltitle">Contact</div>
              <p>{t.contact}</p>
              {t.external_link && (
                <a href={t.external_link} target="_blank" rel="noreferrer" className="linkbtn" style={{ display: 'inline-flex', gap: 6, marginTop: 8 }}>
                  Lien externe <Icon name="external" size={13} />
                </a>
              )}
            </div>
          )}

          {t.bracket_status && <PublicBracket slug={t.slug} status={t.bracket_status} />}

          {t.results && (
            <div className="panel">
              <div className="paneltitle">Résultats officiels</div>
              {t.results.map((r) => (
                <Link
                  className={`rankrow ${user && r.user_id === user.id ? 'me-blink' : ''}`}
                  to={`/joueurs/${encodeURIComponent(r.gamertag)}`}
                  key={r.user_id}
                >
                  <div className={`ranknum ${['gold', 'silver', 'bronze'][r.position - 1] || ''}`}>{r.position}</div>
                  <div className="rankinfo">
                    <b>{r.gamertag}</b>
                    {user && r.user_id === user.id && <span className="me-label">C'est toi</span>}
                    {r.note ? <span>{r.note}</span> : null}
                    {Boolean(r.is_unclaimed) && <span>Profil importé · non réclamé</span>}
                  </div>
                </Link>
              ))}
            </div>
          )}
        </div>

        <aside className="detail-aside stack">
          <div className="panel">
            <div className="paneltitle">Inscription</div>
            {external ? (
              <>
                <div className="row" style={{ marginBottom: 10 }}>
                  <span className="source-badge">{providerName}</span>
                  {t.external_entrants != null && <span className="small">{t.external_entrants} inscrit{t.external_entrants > 1 ? 's' : ''} sur {providerName}</span>}
                </div>
                {t.registration_deadline && (
                  <p className="small" style={{ marginBottom: 8 }}>
                    Clôture des inscriptions : <b style={{ color: deadlinePassed ? '#ff8a8e' : 'var(--text)' }}>{fmtDateTime(t.registration_deadline)}</b>
                  </p>
                )}
                {myReg ? (
                  <div className="statusbox green" role="status">
                    ✔ <b>Tu es inscrit</b> à ce tournoi sur {providerName}
                    {myReg.form_gamertag ? ` (${myReg.form_gamertag})` : ''}.
                  </div>
                ) : t.registration_state === 'open' ? (
                  <p className="small">
                    L'inscription et le tableau se font sur {providerName}. Les résultats et les points sont récupérés automatiquement à la fin du tournoi.
                  </p>
                ) : (
                  <div className="statusbox grey" role="status">
                    <b>{t.status === 'completed' ? 'Tournoi terminé' : t.status === 'cancelled' ? 'Tournoi annulé' : 'Inscriptions fermées'}</b>
                    {t.status === 'closed' && t.registration_deadline && deadlinePassed && <> depuis le {fmtDateTime(t.registration_deadline)}</>}.
                  </div>
                )}

                {/* Bouton principal selon la situation */}
                {!myReg && t.registration_state === 'open' && !t.cannot_register && (
                  <a href={t.external_url} target="_blank" rel="noreferrer" className="btn btn-primary btn-block" style={{ marginTop: 12 }}>
                    S'inscrire sur {providerName} <Icon name="external" size={14} />
                  </a>
                )}
                {(myReg || t.registration_state !== 'open' || t.cannot_register) && t.external_url && t.status !== 'cancelled' && (
                  <a
                    href={t.source === 'startgg' ? `${t.external_url}/brackets` : t.external_url}
                    target="_blank"
                    rel="noreferrer"
                    className={`btn btn-block ${myReg ? 'btn-primary' : 'btn-ghost'}`}
                    style={{ marginTop: 12 }}
                  >
                    {t.status === 'completed' ? 'Voir le tableau final' : 'Voir le bracket'} sur {providerName} <Icon name="external" size={14} />
                  </a>
                )}
                {t.external_url && t.status !== 'cancelled' && (
                  <a href={t.external_url} target="_blank" rel="noreferrer" className="linkbtn" style={{ display: 'inline-flex', gap: 4, marginTop: 10 }}>
                    Voir le tournoi sur {providerName} <Icon name="external" size={12} />
                  </a>
                )}
                {!myReg && t.source === 'startgg' && ['open', 'closed'].includes(t.status) && !t.cannot_register && (
                  <div className="alert info" style={{ marginTop: 14, fontSize: 13 }}>
                    {!user ? (
                      <>
                        Tu t'es inscrit sur start.gg ?{' '}
                        <Link to="/connexion?suite=/profil?onglet=comptes" className="linkbtn">Connecte-toi</Link> et lie ton profil start.gg pour suivre ton
                        inscription ici.
                      </>
                    ) : !t.startgg_linked ? (
                      <>
                        Ton profil start.gg n'est pas encore lié à ton compte : on ne peut donc pas savoir si tu es inscrit.{' '}
                        <Link to="/profil?onglet=comptes" className="linkbtn">Lier mon profil start.gg</Link>
                      </>
                    ) : (
                      <>
                        {checking ? (
                          'Vérification de ton inscription sur start.gg…'
                        ) : (
                          <>
                            Tu n'apparais pas encore parmi les inscrits sur start.gg. Tu viens de t'inscrire ?{' '}
                            <button
                              type="button"
                              className="linkbtn"
                              onClick={async () => {
                                if (!(await checkStartgg())) toast("Toujours pas d'inscription trouvée sur start.gg.");
                              }}
                            >
                              Actualiser
                            </button>
                          </>
                        )}
                      </>
                    )}
                  </div>
                )}
              </>
            ) : (
              <>
            <div className="row" style={{ marginBottom: 10 }}>
              <Pill tone={state.tone}>{state.label}</Pill>
              {regLink ? <span className="small">Inscription externe</span> : t.capacity ? <span className="small">{t.counts.confirmed}/{t.capacity} places · {t.spots_left} restante{t.spots_left > 1 ? 's' : ''}</span> : <span className="small">{t.counts.confirmed} inscrit{t.counts.confirmed > 1 ? 's' : ''}</span>}
            </div>
            {t.registration_deadline && <p className="small">Date limite : {fmtDateTime(t.registration_deadline)}</p>}

            {myReg && (
              <div className={`statusbox ${REGISTRATION_STATUS[myReg.status].tone}`} style={{ marginTop: 10 }}>
                Ton inscription : <b>{REGISTRATION_STATUS[myReg.status].label}</b>
                {myReg.status === 'waitlisted' && <div className="small">Tu seras confirmé automatiquement si une place se libère.</div>}
                {t.my_attendance && (
                  <div style={{ marginTop: 6 }}>
                    Présence : <StatusPill map={ATTENDANCE_STATUS} value={t.my_attendance.status} />
                  </div>
                )}
              </div>
            )}
            <ErrorBox error={actionError} />

            {regLink && (
              <>
                {regLinkOpen && !t.cannot_register ? (
                  <a href={regLink} target="_blank" rel="noreferrer" className="btn btn-primary btn-block" style={{ marginTop: 12 }}>
                    S'inscrire sur {t.registration_provider || "le site de l'organisateur"} <Icon name="external" size={14} />
                  </a>
                ) : (
                  <a href={regLink} target="_blank" rel="noreferrer" className="btn btn-ghost btn-block" style={{ marginTop: 12 }}>
                    Voir la page d'inscription <Icon name="external" size={14} />
                  </a>
                )}
                <p className="note">L'inscription se fait sur {t.registration_provider || 'un site externe'} : le lien s'ouvre dans un nouvel onglet.</p>
              </>
            )}
            {canRegister &&
              (user ? (
                <button className="btn btn-primary btn-block" style={{ marginTop: 12 }} onClick={() => navigate(`/tournois/${t.slug}/inscription`)}>
                  {t.registration_state === 'waitlist' ? "Rejoindre la liste d'attente" : "S'inscrire au tournoi"}
                </button>
              ) : (
                <>
                  <Link to={`/connexion?suite=/tournois/${t.slug}/inscription`} className="btn btn-primary btn-block" style={{ marginTop: 12 }}>
                    Se connecter pour s'inscrire
                  </Link>
                  <p className="note">
                    Pas encore de compte ? <Link to={`/inscription?suite=/tournois/${t.slug}/inscription`} className="linkbtn">Créer un compte</Link>
                  </p>
                </>
              ))}
            {canUnregister && (
              <button className="btn btn-danger btn-block" style={{ marginTop: 12 }} onClick={unregister} disabled={busy}>
                {busy ? 'Traitement…' : 'Me désinscrire'}
              </button>
            )}
            {myReg && !t.allow_unregister && <p className="note">La désinscription en ligne n'est pas autorisée pour ce tournoi.</p>}
            {!canRegister && !myReg && t.registration_state === 'full' && <p className="note">Ce tournoi est complet.</p>}
            {t.cannot_register && (
              <div className="alert info" style={{ marginTop: 12 }}>
                {t.i_organize ? (
                  <>
                    Tu organises ce tournoi : tu ne peux pas t'y inscrire comme joueur.{' '}
                    <Link to={`/admin/tournois/${t.id}`} className="linkbtn">Gérer le tournoi</Link>
                  </>
                ) : (
                  `Ton compte est un compte ${user?.role === 'admin' ? 'administrateur' : 'organisateur'} : il ne peut pas s'inscrire aux tournois.`
                )}
              </div>
            )}
            <p className="note">Les champs et conditions peuvent varier selon l'événement.</p>
              </>
            )}
          </div>
          {t.rankings?.length > 0 && (
            <div className="panel">
              <div className="paneltitle">Comptabilisé pour</div>
              <div className="row">
                {t.rankings.map((r) => (
                  <Link key={r.id} to={`/classements?id=${r.id}`} className="pill">
                    {r.type === 'ivoire' ? `${r.name} · tournoi ${HOMOLOGATION[t.homologation]?.label || 'homologué'}` : `${RANKING_TYPES[r.type]} · ${r.name}`}
                  </Link>
                ))}
              </div>
            </div>
          )}
        </aside>
      </div>
    </main>
  );
}
