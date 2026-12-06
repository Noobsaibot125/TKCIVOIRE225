import { useEffect, useMemo, useState } from 'react';
import { Link, useParams, useSearchParams } from 'react-router-dom';
import { api } from '../lib/api.js';
import { useAuth } from '../lib/auth.jsx';
import { useFetch, useDocumentTitle } from '../lib/hooks.js';
import { ATTENDANCE_STATUS, fmtDateTime, JOB_STATUS, REGISTRATION_STATUS, TOURNAMENT_STATUS } from '../lib/format.js';
import { AdminHead } from './AdminLayout.jsx';
import BracketManager from './BracketManager.jsx';
import Icon from '../components/Icon.jsx';
import { BackLink, DemoBadge, Empty, ErrorBox, Field, Loading, Modal, StatusPill, Switch, useToast } from '../components/ui.jsx';

const TABS = [
  { key: 'apercu', label: 'Aperçu' },
  { key: 'inscrits', label: 'Inscrits' },
  { key: 'checkin', label: 'Check-in' },
  { key: 'bracket', label: 'Bracket' },
  { key: 'resultats', label: 'Résultats' },
  { key: 'rappels', label: 'Rappels' },
  { key: 'equipe', label: 'Équipe' },
];

const TRANSITION_LABELS = {
  open: 'Publier / ouvrir les inscriptions',
  closed: 'Clôturer les inscriptions',
  completed: 'Marquer comme terminé',
  cancelled: 'Annuler le tournoi',
  draft: 'Repasser en brouillon',
};

export default function TournamentManage() {
  const { id } = useParams();
  const [params, setParams] = useSearchParams();
  const tab = params.get('onglet') || 'apercu';
  const { data, loading, error, reload } = useFetch(`/admin/tournaments/${id}`);
  const t = data?.tournament;
  useDocumentTitle(t?.title || 'Tournoi');

  if (loading && !t) return <Loading />;
  if (error) return <ErrorBox error={error} onRetry={reload} />;

  return (
    <>
      <BackLink to="/admin/tournois" label="Tournois" />
      <AdminHead
        title={
          <>
            {t.title} <DemoBadge show={t.is_demo} />
          </>
        }
        sub={`${fmtDateTime(t.starts_at)} (Abidjan)${t.venue ? ` · ${t.venue}` : ''}`}
        actions={
          <>
            <StatusPill map={TOURNAMENT_STATUS} value={t.status} />
            {t.status !== 'draft' && (
              <Link to={`/tournois/${t.slug}`} className="btn btn-sm btn-ghost" target="_blank">
                Fiche publique <Icon name="external" size={12} />
              </Link>
            )}
          </>
        }
      />
      <div className="tabbar" role="tablist">
        {TABS.filter((x) => x.key !== 'bracket' || !t.is_external).map((x) => (
          <button key={x.key} role="tab" aria-selected={tab === x.key} className={tab === x.key ? 'on' : ''} onClick={() => setParams({ onglet: x.key }, { replace: true })}>
            {x.label}
            {x.key === 'inscrits' && ` (${t.counts.confirmed + t.counts.waitlisted + t.counts.pending})`}
          </button>
        ))}
      </div>
      {tab === 'apercu' && <Overview t={t} reload={reload} />}
      {tab === 'inscrits' && <Registrations t={t} onChange={reload} />}
      {tab === 'checkin' && <CheckIn t={t} onChange={reload} />}
      {tab === 'bracket' && <BracketManager t={t} onChange={reload} />}
      {tab === 'resultats' && <Results t={t} onChange={reload} />}
      {tab === 'rappels' && <Reminders t={t} />}
      {tab === 'equipe' && <Staff t={t} reload={reload} />}
    </>
  );
}

// ---------------------------------------------------------------------------
function Overview({ t, reload }) {
  const { can, isAdmin } = useAuth();
  const [blast, setBlast] = useState(false);
  const toast = useToast();
  const [confirm, setConfirm] = useState(null);
  const [reason, setReason] = useState('');
  const [notify, setNotify] = useState(true);
  const [error, setError] = useState(null);
  const [busy, setBusy] = useState(false);

  const change = async () => {
    setBusy(true);
    setError(null);
    try {
      const r = await api.post(`/admin/tournaments/${t.id}/status`, { status: confirm, reason: reason || null, notify });
      toast(`Statut mis à jour${r.reminders.cancelled ? ` · ${r.reminders.cancelled} rappel(s) annulé(s)` : ''}${r.reminders.created ? ` · ${r.reminders.created} rappel(s) programmé(s)` : ''}${r.notified ? ' · inscrits notifiés' : ''}${r.announced ? ' · nouveau tournoi annoncé à tous les gamers' : ''}.`);
      setConfirm(null);
      setReason('');
      reload();
    } catch (e) {
      setError(e);
    } finally {
      setBusy(false);
    }
  };
  const del = async () => {
    if (!window.confirm('Supprimer définitivement ce brouillon ?')) return;
    try {
      await api.del(`/admin/tournaments/${t.id}`);
      window.location.assign('/admin/tournois');
    } catch (e) {
      toast(e.message, 'error');
    }
  };

  // Tournoi importé qui n'aurait pas dû l'être (pas ivoirien, doublon, test…) : retiré et jamais repris
  const exclude = async () => {
    const reason = window.prompt(
      `Retirer « ${t.title} » du site et ne plus jamais l'ajouter automatiquement ?\nSes inscriptions et notifications sur le site seront supprimées.\n\nMotif (facultatif) :`,
      'Pas un tournoi ivoirien',
    );
    if (reason === null) return;
    try {
      await api.post('/admin/imports/exclusions', { tournament_id: t.id, reason: reason || null });
      window.location.assign('/admin/tournois');
    } catch (e) {
      toast(e.message, 'error');
    }
  };

  const effects = {
    open: 'Le tournoi devient visible publiquement et les rappels activés sont programmés.',
    closed: 'Plus aucune nouvelle inscription. Les rappels restent actifs pour les inscrits.',
    completed: 'Le tournoi est terminé : les rappels restants sont annulés. Tu pourras publier les résultats.',
    cancelled: 'Les rappels en attente sont annulés. Les inscrits peuvent être prévenus immédiatement.',
    draft: "Le tournoi n'est plus visible publiquement et ses rappels sont annulés.",
  };

  return (
    <div className="adminrow">
      <section className="card">
        <h3>Synthèse</h3>
        <div className="stats" style={{ gridTemplateColumns: 'repeat(2, 1fr)' }}>
          <div className="stat"><span className="label">Confirmés</span><b>{t.counts.confirmed}{t.capacity ? `/${t.capacity}` : ''}</b><small>Inscriptions confirmées</small></div>
          <div className="stat"><span className="label">Liste d'attente</span><b>{t.counts.waitlisted}</b><small>{t.waitlist_enabled ? 'Activée' : 'Désactivée'}</small></div>
          <div className="stat"><span className="label">Présents</span><b>{t.attendance_counts.present}</b><small>{t.attendance_counts.absent} absent(s) · {t.attendance_counts.to_verify} à vérifier</small></div>
          <div className="stat"><span className="label">Résultats</span><b>{t.results_published_at ? 'Publiés' : '—'}</b><small>{t.results_published_at ? fmtDateTime(t.results_published_at) : 'Non publiés'}</small></div>
        </div>
        <hr className="divider" />
        <div className="small">
          Date limite : {t.registration_deadline ? fmtDateTime(t.registration_deadline) : 'aucune'} · Désinscription : {t.allow_unregister ? 'autorisée' : 'non autorisée'}
          {t.entry_fee && ` · Frais : ${t.entry_fee}`}
        </div>
        {t.cancelled_reason && <div className="alert error">Motif d'annulation : {t.cancelled_reason}</div>}
        {t.is_external && <ExternalSync t={t} reload={reload} />}
      </section>
      <section className="card">
        <h3>Actions</h3>
        <div className="stack">
          {can('create_tournaments') && (
            <Link to={`/admin/tournois/${t.id}/modifier`} className="btn">
              Modifier les informations
            </Link>
          )}
          {can('create_tournaments') &&
            t.allowed_transitions.map((s) => (
              <button key={s} className={`btn ${s === 'cancelled' ? 'btn-danger' : s === 'open' ? 'btn-primary' : ''}`} onClick={() => setConfirm(s)}>
                {TRANSITION_LABELS[s]}
              </button>
            ))}
          {isAdmin && ['open', 'closed'].includes(t.status) && t.visibility !== 'private' && (
            <button className="btn btn-primary" onClick={() => setBlast(true)}>
              <Icon name="bell" size={15} /> Notifier tous les gamers
            </button>
          )}
          {t.status === 'draft' && <button className="btn btn-danger" onClick={del}>Supprimer le brouillon</button>}
          {isAdmin && t.is_external && !t.results_published_at && (
            <button className="btn btn-danger" onClick={exclude}>
              Retirer et exclure (mal détecté)
            </button>
          )}
          {!can('create_tournaments') && <p className="small">Ton rôle ne permet pas de modifier ce tournoi.</p>}
        </div>
      </section>
      {blast && <AnnounceModal t={t} onClose={() => setBlast(false)} />}
      {confirm && (
        <Modal title={TRANSITION_LABELS[confirm]} onClose={() => setConfirm(null)}>
          <p className="sub">{effects[confirm]}</p>
          {confirm === 'cancelled' && (
            <>
              <Field label="Motif (affiché publiquement)" id="c-reason">
                <input id="c-reason" className="input" value={reason} onChange={(e) => setReason(e.target.value)} maxLength={255} />
              </Field>
              {['open', 'closed'].includes(t.status) && <Switch label="Prévenir immédiatement les inscrits" checked={notify} onChange={setNotify} />}
            </>
          )}
          <ErrorBox error={error} />
          <div className="row" style={{ marginTop: 16 }}>
            <button className={`btn ${confirm === 'cancelled' ? 'btn-danger' : 'btn-primary'}`} onClick={change} disabled={busy}>
              Confirmer
            </button>
            <button className="btn btn-ghost" onClick={() => setConfirm(null)}>Retour</button>
          </div>
        </Modal>
      )}
    </div>
  );
}

// ---------------------------------------------------------------------------
/** Administrateur : annonce immédiate du tournoi à tous les gamers du site qui n'y sont pas encore inscrits. */
function AnnounceModal({ t, onClose }) {
  const toast = useToast();
  const { data, loading, error } = useFetch(`/admin/tournaments/${t.id}/announce`);
  const [msg, setMsg] = useState(null);
  const [busy, setBusy] = useState(false);
  const [sendError, setSendError] = useState(null);
  useEffect(() => {
    if (data && !msg) setMsg({ title: data.title, body: data.body });
  }, [data, msg]);
  const send = async () => {
    setBusy(true);
    setSendError(null);
    try {
      const r = await api.post(`/admin/tournaments/${t.id}/announce`, msg);
      const delivered = r.stats?.recipients ?? r.recipients;
      toast(`Envoyée à ${delivered} gamer(s) non inscrit(s) · ${r.stats?.push_sent ?? 0} notification(s) reçue(s) sur mobile, les autres dans la cloche du site.`);
      onClose();
    } catch (e) {
      setSendError(e);
    } finally {
      setBusy(false);
    }
  };
  return (
    <Modal title="Notifier tous les gamers" onClose={onClose}>
      {loading || (!error && !msg) ? (
        <Loading />
      ) : error ? (
        <ErrorBox error={error} />
      ) : (
        <>
          <p className="sub">
            Envoi immédiat (notification sur mobile et dans le site) à <b>{data.recipients}</b> gamer(s) du site qui ne sont <b>pas encore inscrits</b> à ce
            tournoi. Les inscrits ne la reçoivent pas.
          </p>
          <div className={`alert ${data.with_push ? 'info' : 'error'}`}>
            {data.with_push
              ? `${data.with_push} d'entre eux ont activé les notifications sur leur téléphone : ils la recevront sur mobile. Les autres la verront dans la cloche du site.`
              : "Aucun de ces gamers n'a encore activé les notifications sur son téléphone : le message n'apparaîtra que dans la cloche du site. Ils peuvent les activer depuis l'accueil ou Profil → Notifications."}
          </div>
          {data.last_sent_at && <div className="alert info">Dernière annonce manuelle : {fmtDateTime(data.last_sent_at)}.</div>}
          <Field label="Titre" id="bl-title">
            <input id="bl-title" className="input" value={msg.title} maxLength={120} onChange={(e) => setMsg({ ...msg, title: e.target.value })} />
          </Field>
          <Field label="Message" id="bl-body">
            <textarea id="bl-body" className="input" rows={3} value={msg.body} maxLength={500} onChange={(e) => setMsg({ ...msg, body: e.target.value })} />
          </Field>
          <ErrorBox error={sendError} />
          <div className="row" style={{ marginTop: 16 }}>
            <button className="btn btn-primary" onClick={send} disabled={busy || !data.recipients || !msg.title.trim() || !msg.body.trim()}>
              {busy ? 'Envoi…' : `Envoyer à ${data.recipients} gamer(s)`}
            </button>
            <button className="btn btn-ghost" onClick={onClose}>Retour</button>
          </div>
        </>
      )}
    </Modal>
  );
}

// ---------------------------------------------------------------------------
const PROVIDER_NAMES = { startgg: 'start.gg', challonge: 'Challonge' };

function ExternalSync({ t, reload }) {
  const toast = useToast();
  const [busy, setBusy] = useState(false);
  const sync = async () => {
    setBusy(true);
    try {
      const r = await api.post(`/admin/imports/tournaments/${t.id}/sync`);
      toast(
        r.results?.imported
          ? `Classement importé : ${r.results.imported} joueurs${r.results.published ? ', points ajoutés au classement' : ''}.`
          : r.completed
            ? 'Synchronisé.'
            : `Synchronisé : tournoi pas encore terminé${r.entrants != null ? ` (${r.entrants} inscrits)` : ''}.`,
      );
      reload();
    } catch (e) {
      toast(e.message, 'error');
      reload();
    } finally {
      setBusy(false);
    }
  };
  const toggle = async (v) => {
    await api.patch(`/admin/imports/tournaments/${t.id}/auto-sync`, { auto_sync: v });
    reload();
  };
  return (
    <div className="panel" style={{ marginTop: 14 }}>
      <div className="between">
        <div className="paneltitle" style={{ margin: 0 }}>Lié à {PROVIDER_NAMES[t.source]}</div>
        <a href={t.external_url} target="_blank" rel="noreferrer" className="linkbtn" style={{ display: 'inline-flex', gap: 4 }}>
          Ouvrir <Icon name="external" size={12} />
        </a>
      </div>
      <p className="small" style={{ marginTop: 6 }}>
        {t.external_entrants != null && `${t.external_entrants} inscrit(s) sur ${PROVIDER_NAMES[t.source]} · `}
        Dernière synchro : {t.last_synced_at ? fmtDateTime(t.last_synced_at) : 'jamais'}
        {t.results_imported_at && ` · classement importé le ${fmtDateTime(t.results_imported_at)}`}
      </p>
      {t.sync_error && <div className="alert error">Dernière erreur : {t.sync_error}</div>}
      <Switch label="Synchronisation automatique" help="Toutes les 15 min jusqu'à l'import du classement final" checked={t.auto_sync} onChange={toggle} />
      <button className="btn btn-sm" onClick={sync} disabled={busy}>{busy ? 'Synchronisation…' : 'Synchroniser maintenant'}</button>
    </div>
  );
}

function useRegistrations(t) {
  const r = useFetch(`/admin/tournaments/${t.id}/registrations`);
  return r;
}

function Registrations({ t, onChange }) {
  const toast = useToast();
  const { data, loading, error, reload } = useRegistrations(t);
  const [filter, setFilter] = useState('active');
  const [history, setHistory] = useState(null);
  const rows = (data?.registrations || []).filter((r) => (filter === 'all' ? true : filter === 'active' ? r.status !== 'cancelled' : r.status === filter));

  const setStatus = async (r, status) => {
    try {
      await api.patch(`/admin/tournaments/${t.id}/registrations/${r.id}`, { status });
      toast('Inscription mise à jour.');
      reload();
      onChange();
    } catch (e) {
      toast(e.message, 'error');
    }
  };
  const showHistory = async (r) => {
    const d = await api.get(`/admin/tournaments/${t.id}/registrations/${r.id}/history`);
    setHistory({ r, rows: d.history });
  };

  return (
    <section className="card">
      <div className="between" style={{ marginBottom: 12, flexWrap: 'wrap' }}>
        <select className="input" style={{ width: 'auto' }} value={filter} onChange={(e) => setFilter(e.target.value)} aria-label="Filtrer">
          <option value="active">Inscriptions actives</option>
          <option value="confirmed">Confirmées</option>
          <option value="waitlisted">Liste d'attente</option>
          <option value="pending">En attente</option>
          <option value="cancelled">Annulées</option>
          <option value="all">Toutes</option>
        </select>
        <button className="btn btn-sm" onClick={() => api.download(`/admin/tournaments/${t.id}/registrations.csv`, `inscrits-${t.slug}.csv`).catch((e) => toast(e.message, 'error'))}>
          <Icon name="download" size={14} /> Exporter (CSV)
        </button>
      </div>
      <ErrorBox error={error} onRetry={reload} />
      {loading && <Loading />}
      {data && !rows.length && <Empty title="Aucune inscription" />}
      {rows.length > 0 && (
        <div className="table-wrap">
          <table className="table responsive">
            <thead>
              <tr><th>Joueur</th><th>Contact (privé)</th><th>Inscrit le</th><th>Statut</th><th>Présence</th><th /></tr>
            </thead>
            <tbody>
              {rows.map((r) => (
                <tr key={r.id}>
                  <td data-label="Joueur">
                    <b>{r.gamertag}</b>
                    {(r.form_data.display_name || r.display_name) && <div className="small">{r.form_data.display_name || r.display_name}</div>}
                    {r.form_data.note && <div className="small">« {r.form_data.note} »</div>}
                  </td>
                  <td data-label="Contact" className="small">
                    {[r.email, r.form_data.discord, r.form_data.phone].filter(Boolean).join(' · ')}
                  </td>
                  <td data-label="Inscrit le" className="small">{fmtDateTime(r.created_at)}</td>
                  <td data-label="Statut">
                    <select className="input" style={{ padding: '6px 8px', fontSize: 13, width: 'auto' }} value={r.status} onChange={(e) => setStatus(r, e.target.value)} aria-label={`Statut de ${r.gamertag}`}>
                      {Object.entries(REGISTRATION_STATUS).map(([k, v]) => <option key={k} value={k}>{v.label}</option>)}
                    </select>
                  </td>
                  <td data-label="Présence">{r.attendance_status ? <StatusPill map={ATTENDANCE_STATUS} value={r.attendance_status} /> : <span className="small">Non pointé</span>}</td>
                  <td className="actions"><button className="btn btn-sm btn-ghost" onClick={() => showHistory(r)}>Historique</button></td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
      {history && (
        <Modal title={`Historique · ${history.r.gamertag}`} onClose={() => setHistory(null)}>
          {history.rows.map((h) => (
            <div className="mini" key={h.id}>
              <div>
                <b>{h.action.replace(/_/g, ' ')}</b>
                <span className="small">{fmtDateTime(h.created_at)} · par {h.actor_gamertag || 'système'}</span>
              </div>
              <span className="small">{h.from_status ? `${REGISTRATION_STATUS[h.from_status]?.label} → ` : ''}{REGISTRATION_STATUS[h.to_status]?.label}</span>
            </div>
          ))}
        </Modal>
      )}
    </section>
  );
}

// ---------------------------------------------------------------------------
function CheckIn({ t, onChange }) {
  const toast = useToast();
  const { data, loading, error, reload } = useRegistrations(t);
  const [q, setQ] = useState('');
  const rows = (data?.registrations || []).filter((r) => r.status !== 'cancelled' && r.gamertag.toLowerCase().includes(q.toLowerCase()));
  const locked = Boolean(t.results_published_at);

  const mark = async (r, status) => {
    try {
      await api.put(`/admin/tournaments/${t.id}/attendance/${r.user_id}`, { status: r.attendance_status === status ? 'clear' : status });
      reload();
      onChange();
    } catch (e) {
      toast(e.message, 'error');
    }
  };
  const present = rows.filter((r) => r.attendance_status === 'present').length;

  return (
    <section className="card">
      <div className="alert info">
        La présence réelle est distincte de l'inscription et n'est jamais déduite automatiquement. Chaque pointage enregistre qui l'a validé et quand.
      </div>
      {locked && <div className="alert warn">Résultats publiés : les présences sont verrouillées.</div>}
      <div className="between" style={{ margin: '8px 0 12px', flexWrap: 'wrap' }}>
        <input className="input" style={{ maxWidth: 280 }} type="search" placeholder="Rechercher un joueur…" value={q} onChange={(e) => setQ(e.target.value)} aria-label="Rechercher un joueur" />
        <span className="pill green">{present} présent{present > 1 ? 's' : ''} / {rows.length} inscrit{rows.length > 1 ? 's' : ''}</span>
      </div>
      <ErrorBox error={error} onRetry={reload} />
      {loading && <Loading />}
      {data && !rows.length && <Empty title="Aucun joueur inscrit" />}
      {rows.length > 0 && (
        <div className="table-wrap">
          <table className="table responsive">
            <thead><tr><th>Joueur</th><th>Inscription</th><th>Présence</th><th>Validé par</th></tr></thead>
            <tbody>
              {rows.map((r) => (
                <tr key={r.id}>
                  <td data-label="Joueur"><b>{r.gamertag}</b></td>
                  <td data-label="Inscription"><StatusPill map={REGISTRATION_STATUS} value={r.status} /></td>
                  <td data-label="Présence">
                    <div className="att-btns" role="group" aria-label={`Présence de ${r.gamertag}`}>
                      {Object.entries(ATTENDANCE_STATUS).map(([k, v]) => (
                        <button key={k} disabled={locked} className={`${r.attendance_status === k ? 'on' : ''} ${k}`} aria-pressed={r.attendance_status === k} onClick={() => mark(r, k)}>
                          {v.label}
                        </button>
                      ))}
                    </div>
                  </td>
                  <td data-label="Validé par" className="small">{r.attendance_status ? `${r.validated_by_gamertag || '—'} · ${fmtDateTime(r.validated_at)}` : '—'}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </section>
  );
}

// ---------------------------------------------------------------------------
function Results({ t, onChange }) {
  const { can, isAdmin } = useAuth();
  const toast = useToast();
  const regs = useRegistrations(t);
  const res = useFetch(`/admin/tournaments/${t.id}/results`);
  const [positions, setPositions] = useState({});
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState(null);

  useEffect(() => {
    if (res.data) setPositions(Object.fromEntries(res.data.results.map((r) => [r.user_id, String(r.position)])));
  }, [res.data]);

  const players = useMemo(
    () =>
      (regs.data?.registrations || [])
        .filter((r) => r.status !== 'cancelled')
        .sort((a, b) => (Number(positions[a.user_id]) || 9999) - (Number(positions[b.user_id]) || 9999) || a.gamertag.localeCompare(b.gamertag)),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [regs.data],
  );
  const editable = can('enter_results') && ['closed', 'completed'].includes(t.status);

  const save = async () => {
    setBusy(true);
    setError(null);
    try {
      const results = Object.entries(positions)
        .filter(([, p]) => p && Number(p) > 0)
        .map(([user_id, p]) => ({ user_id: Number(user_id), position: Number(p) }));
      const r = await api.put(`/admin/tournaments/${t.id}/results`, { results });
      toast(r.points ? 'Résultats corrigés et points recalculés (journalisé).' : 'Résultats enregistrés (non publiés).');
      res.reload();
    } catch (e) {
      setError(e);
    } finally {
      setBusy(false);
    }
  };
  const action = async (path, msg, confirmMsg) => {
    if (confirmMsg && !window.confirm(confirmMsg)) return;
    setBusy(true);
    setError(null);
    try {
      const r = await api.post(`/admin/tournaments/${t.id}/results/${path}`);
      const warn = (r.points || []).filter((p) => p.error || p.reason).map((p) => `${p.season} : ${p.error || p.reason}`);
      toast(msg + (warn.length ? ` — ${warn.join(' / ')}` : ''), warn.length ? 'error' : 'success');
      res.reload();
      onChange();
    } catch (e) {
      setError(e);
    } finally {
      setBusy(false);
    }
  };

  if (regs.loading || res.loading) return <Loading />;
  const published = Boolean(t.results_published_at);

  return (
    <div className="stack">
      {!['closed', 'completed'].includes(t.status) && <div className="alert warn">Clôture les inscriptions pour saisir les résultats.</div>}
      {t.status === 'closed' && <div className="alert info">Passe le tournoi au statut « Terminé » (onglet Aperçu) pour pouvoir publier les résultats.</div>}
      {published && <div className="alert success">Résultats publiés le {fmtDateTime(t.results_published_at)}. Toute correction recalcule les points et est journalisée.</div>}
      <ErrorBox error={error || regs.error || res.error} />
      <section className="card">
        <h3>Positions finales</h3>
        <p className="small">Saisis la position de chaque joueur classé (laisse vide sinon). Les points ne sont attribués qu'aux joueurs dont la présence est vérifiée, selon le barème du classement.</p>
        {!players.length && <Empty title="Aucun inscrit" />}
        {players.length > 0 && (
          <div className="table-wrap">
            <table className="table responsive">
              <thead><tr><th>Joueur</th><th>Présence</th><th>Position</th></tr></thead>
              <tbody>
                {players.map((p) => (
                  <tr key={p.user_id}>
                    <td data-label="Joueur"><b>{p.gamertag}</b></td>
                    <td data-label="Présence">
                      {p.attendance_status ? <StatusPill map={ATTENDANCE_STATUS} value={p.attendance_status} /> : <span className="pill grey">Non pointé</span>}
                      {positions[p.user_id] && p.attendance_status !== 'present' && <div className="small" style={{ color: '#f1c77d' }}>Sans présence vérifiée : aucun point</div>}
                    </td>
                    <td data-label="Position">
                      <input
                        className="input"
                        style={{ width: 90, padding: '7px 10px' }}
                        type="number"
                        min={1}
                        value={positions[p.user_id] || ''}
                        disabled={!editable}
                        onChange={(e) => setPositions({ ...positions, [p.user_id]: e.target.value })}
                        aria-label={`Position de ${p.gamertag}`}
                      />
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
        <div className="row" style={{ marginTop: 16 }}>
          {editable && <button className="btn btn-primary" onClick={save} disabled={busy}>{published ? 'Enregistrer la correction' : 'Enregistrer'}</button>}
          {can('enter_results') && t.status === 'completed' && !published && (
            <button className="btn btn-success" onClick={() => action('publish', 'Résultats publiés et points calculés.', 'Publier les résultats ? Ils deviendront publics et les points seront attribués.')} disabled={busy}>
              Publier les résultats
            </button>
          )}
          {isAdmin && published && (
            <>
              <button className="btn" onClick={() => action('recompute', 'Points recalculés.')} disabled={busy}>Recalculer les points</button>
              <button className="btn btn-danger" onClick={() => action('unpublish', 'Résultats dépubliés, points retirés.', 'Dépublier les résultats et retirer les points ?')} disabled={busy}>Dépublier</button>
            </>
          )}
        </div>
      </section>
      {res.data?.points?.length > 0 && (
        <section className="card">
          <h3>Points attribués (détail auditable)</h3>
          <div className="table-wrap">
            <table className="table responsive">
              <thead><tr><th>Classement</th><th>Joueur</th><th>Règle appliquée</th><th>Points</th></tr></thead>
              <tbody>
                {res.data.points.map((p, i) => (
                  <tr key={i}>
                    <td data-label="Classement">{p.season_name}</td>
                    <td data-label="Joueur">{p.gamertag}</td>
                    <td data-label="Règle" className="small">{p.detail.rule}{p.detail.present_players ? ` · ${p.detail.present_players} présents` : ''}{p.detail.reason ? ` · ${p.detail.reason}` : ''}</td>
                    <td data-label="Points" className="mono"><b>{p.points}</b></td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </section>
      )}
    </div>
  );
}

// ---------------------------------------------------------------------------
function Reminders({ t }) {
  const { can } = useAuth();
  const toast = useToast();
  const { data, loading, error, reload } = useFetch(`/admin/tournaments/${t.id}/reminders`);
  const [items, setItems] = useState(null);
  const [saving, setSaving] = useState(false);
  const [saveError, setSaveError] = useState(null);
  useEffect(() => {
    if (data) setItems(data.reminders);
  }, [data]);

  if (loading || !items) return error ? <ErrorBox error={error} onRetry={reload} /> : <Loading />;
  const editable = can('send_notifications');
  const upd = (i, k, v) => setItems(items.map((r, j) => (j === i ? { ...r, [k]: v } : r)));

  const save = async () => {
    setSaving(true);
    setSaveError(null);
    try {
      const r = await api.put(`/admin/tournaments/${t.id}/reminders`, {
        reminders: items.map(({ id, label, offset_days, send_time, target, title, body, enabled }) => ({ id, label, offset_days: Number(offset_days), send_time, target, title, body, enabled: Boolean(enabled) })),
      });
      toast(`Rappels enregistrés · ${r.sync.created} programmé(s), ${r.sync.cancelled} annulé(s).`);
      reload();
    } catch (e) {
      setSaveError(e);
    } finally {
      setSaving(false);
    }
  };

  return (
    <div className="stack">
      {!['open', 'closed'].includes(t.status) && <div className="alert info">Les rappels ne sont programmés que lorsque le tournoi est publié (inscriptions ouvertes ou closes).</div>}
      <section className="card">
        <h3>Rappels de ce tournoi</h3>
        <p className="small">Heure d'envoi en heure d'Abidjan, X jours avant la date du tournoi. Modifier la date du tournoi recalcule automatiquement les rappels.</p>
        {items.map((r, i) => (
          <div className="panel" key={r.id || `n${i}`} style={{ marginTop: 10 }}>
            <div className="form-grid">
              <Field label="Libellé" id={`rl-${i}`}><input id={`rl-${i}`} className="input" value={r.label} onChange={(e) => upd(i, 'label', e.target.value)} disabled={!editable} maxLength={20} /></Field>
              <div className="row" style={{ alignItems: 'flex-end' }}>
                <Field label="Jours avant" id={`ro-${i}`}><input id={`ro-${i}`} className="input" type="number" min={0} max={60} value={r.offset_days} onChange={(e) => upd(i, 'offset_days', e.target.value)} disabled={!editable} style={{ width: 100 }} /></Field>
                <Field label="Heure" id={`rt-${i}`}><input id={`rt-${i}`} className="input" type="time" value={r.send_time} onChange={(e) => upd(i, 'send_time', e.target.value)} disabled={!editable} /></Field>
              </div>
              <Field label="Titre" id={`rti-${i}`}><input id={`rti-${i}`} className="input" value={r.title} onChange={(e) => upd(i, 'title', e.target.value)} disabled={!editable} maxLength={120} /></Field>
              <Field label="Destinataires" id={`rd-${i}`}>
                <select id={`rd-${i}`} className="input" value={r.target} onChange={(e) => upd(i, 'target', e.target.value)} disabled={!editable}>
                  <option value="tournament_registrants">Joueurs inscrits à ce tournoi</option>
                  <option value="all_subscribers">Tous les abonnés push</option>
                </select>
              </Field>
              <Field label="Message" id={`rb-${i}`} className="full"><textarea id={`rb-${i}`} className="input" rows={2} value={r.body} onChange={(e) => upd(i, 'body', e.target.value)} disabled={!editable} maxLength={400} /></Field>
            </div>
            <div className="between" style={{ marginTop: 6 }}>
              <Switch label="Activé" checked={Boolean(r.enabled)} onChange={(v) => upd(i, 'enabled', v)} disabled={!editable} />
              {editable && <button className="btn btn-sm btn-danger" onClick={() => setItems(items.filter((_, j) => j !== i))}>Supprimer</button>}
            </div>
          </div>
        ))}
        <ErrorBox error={saveError} />
        {editable && (
          <div className="row" style={{ marginTop: 14 }}>
            <button className="btn" onClick={() => setItems([...items, { label: 'Rappel', offset_days: 2, send_time: '10:00', target: 'tournament_registrants', title: 'Rappel', body: 'Le tournoi approche.', enabled: true }])}>
              <Icon name="plus" size={14} /> Ajouter un rappel
            </button>
            <button className="btn btn-primary" onClick={save} disabled={saving}>{saving ? 'Enregistrement…' : 'Enregistrer les rappels'}</button>
          </div>
        )}
      </section>
      <section className="card">
        <h3>Notifications liées à ce tournoi</h3>
        {!data.jobs.length && <p className="small">Aucune notification programmée ou envoyée.</p>}
        {data.jobs.map((j) => (
          <div className="mini" key={j.id}>
            <div>
              <b>{j.title}</b>
              <span className="small">
                {fmtDateTime(j.send_at)} · {j.kind === 'reminder' ? 'Rappel' : j.kind === 'change' ? 'Modification' : 'Manuel'}
                {j.stats ? ` · ${j.stats.recipients} destinataire(s), ${j.stats.push_sent} push` : ''}
                {j.cancelled_reason ? ` · ${j.cancelled_reason}` : ''}
              </span>
            </div>
            <StatusPill map={JOB_STATUS} value={j.status} />
          </div>
        ))}
      </section>
    </div>
  );
}

// ---------------------------------------------------------------------------
function Staff({ t, reload }) {
  const { isAdmin } = useAuth();
  const toast = useToast();
  const candidates = useFetch(isAdmin ? '/admin/staff-candidates' : null);
  const [sel, setSel] = useState('');
  const add = async () => {
    try {
      await api.post(`/admin/tournaments/${t.id}/staff`, { user_id: Number(sel) });
      setSel('');
      reload();
    } catch (e) {
      toast(e.message, 'error');
    }
  };
  const remove = async (uid) => {
    await api.del(`/admin/tournaments/${t.id}/staff/${uid}`);
    reload();
  };
  const available = (candidates.data?.users || []).filter((u) => !t.staff.some((s) => s.id === u.id));
  return (
    <section className="card">
      <h3>Équipe d'organisation</h3>
      <p className="small">Un organisateur n'a accès qu'aux tournois dont il fait partie de l'équipe. Les administrateurs ont accès à tout.</p>
      {t.staff.map((s) => (
        <div className="mini" key={s.id}>
          <div>
            <b>{s.gamertag}</b>
            <span className="small">{s.email} · {s.role === 'admin' ? 'Administrateur' : 'Organisateur'}</span>
          </div>
          {isAdmin && <button className="btn btn-sm btn-danger" onClick={() => remove(s.id)}>Retirer</button>}
        </div>
      ))}
      {isAdmin && (
        <div className="row" style={{ marginTop: 14 }}>
          <select className="input" style={{ maxWidth: 320 }} value={sel} onChange={(e) => setSel(e.target.value)} aria-label="Ajouter un organisateur">
            <option value="">Ajouter un organisateur…</option>
            {available.map((u) => <option key={u.id} value={u.id}>{u.gamertag} ({u.email})</option>)}
          </select>
          <button className="btn" disabled={!sel} onClick={add}>Ajouter</button>
        </div>
      )}
      {isAdmin && !available.length && <p className="small" style={{ marginTop: 8 }}>Pour ajouter quelqu'un, attribue-lui d'abord le rôle Organisateur dans « Joueurs & rôles ».</p>}
    </section>
  );
}
