import { Link, useNavigate } from 'react-router-dom';
import { useAuth } from '../lib/auth.jsx';
import { useFetch, useDocumentTitle } from '../lib/hooks.js';
import { fmtDateShort, fmtDateTime, fmtRelative, JOB_STATUS, TOURNAMENT_STATUS } from '../lib/format.js';
import { AdminHead } from './AdminLayout.jsx';
import Icon from '../components/Icon.jsx';
import { DemoBadge, ErrorBox, Loading, StatusPill } from '../components/ui.jsx';

const ACTION_LABELS = {
  'tournament.created': 'Tournoi créé',
  'tournament.updated': 'Tournoi modifié',
  'tournament.status_changed': 'Statut de tournoi modifié',
  'tournament.reminders_updated': 'Rappels modifiés',
  'attendance.set': 'Présence pointée',
  'results.saved': 'Résultats enregistrés',
  'results.published': 'Résultats publiés',
  'results.corrected': 'Résultats corrigés',
  'notification.sent_now': 'Notification envoyée',
  'notification.scheduled': 'Notification programmée',
  'user.updated': 'Rôle / statut modifié',
  'registration.status_changed': 'Inscription modifiée',
  'ranking.rule_changed': 'Barème modifié',
  'ranking.adjustment': 'Ajustement de points',
  'ranking.adjustment_removed': 'Ajustement de points retiré',
  'ranking.created': 'Classement créé',
  'ranking.updated': 'Classement modifié',
  'tournament.deleted': 'Tournoi supprimé',
  'tournament.announced': 'Tournoi annoncé aux gamers',
  'tournament.synced': 'Tournoi synchronisé',
  'tournament.staff_added': "Membre ajouté à l'équipe",
  'tournament.staff_removed': "Membre retiré de l'équipe",
  'results.imported': 'Résultats importés',
  'results.unpublished': 'Résultats dépubliés',
  'results.recomputed': 'Points recalculés',
  'registrations.exported': 'Inscriptions exportées',
  'notification.cancelled': 'Notification annulée',
  'notification.forced': 'Notification forcée',
  'announcement.created': 'Annonce créée',
  'announcement.updated': 'Annonce modifiée',
  'announcement.deleted': 'Annonce supprimée',
  'announcement.notified': 'Annonce notifiée aux membres',
  'bracket.created': 'Bracket créé',
  'bracket.started': 'Bracket lancé',
  'bracket.participant_added': 'Joueur ajouté au bracket',
  'bracket.participants_added': 'Joueurs ajoutés au bracket',
  'settings.updated': 'Paramètres modifiés',
  'backup.created': 'Sauvegarde de la base créée',
  'scene.import_started': 'Import de tournois de la scène lancé',
  'scene.recheck_started': 'Revérification des DQ lancée',
  'tournament.imported': 'Tournoi importé',
  'tournament.auto_imported': 'Tournoi importé automatiquement',
  'tournament.excluded': 'Tournoi exclu (mal détecté)',
  'tournament.homologated': 'Tournoi homologué (Ranking Ivoire)',
  'tournament.bracket_published': 'Bracket start.gg publié (gamers notifiés)',
  'tournament.exclusion_removed': 'Tournoi réautorisé',
  'backup.downloaded': 'Sauvegarde téléchargée',
  'user.signup': 'Nouveau compte',
  'user.login': 'Connexion',
  'user.password_changed': 'Mot de passe changé',
  'user.password_reset': 'Mot de passe réinitialisé',
  'user.reset_link_created': 'Lien de réinitialisation créé',
  'account.startgg_linked': 'Compte start.gg lié',
  'account.challonge_linked': 'Compte Challonge lié',
  'player.claim_requested': 'Liaison start.gg demandée',
  'player.claim_code_sent': 'Code de liaison envoyé',
  'player.claim_password_failed': 'Liaison : mot de passe erroné',
  'player.claim_rejected': 'Liaison refusée',
  'player.merged': 'Profil importé rattaché',
};
// Codes à suffixe variable (méthode, fournisseur…)
const ACTION_PREFIXES = [
  ['player.claim_approved_', 'Profil start.gg lié'],
  ['organizer.startgg_linked_', 'Organisateur lié à start.gg'],
  ['account.', 'Compte externe délié'],
];
export const actionLabel = (a) => ACTION_LABELS[a] || ACTION_PREFIXES.find(([p]) => a?.startsWith(p))?.[1] || a;

/** UI-05 : tableau de bord d'administration. */
export default function Dashboard() {
  useDocumentTitle('Administration');
  const { can } = useAuth();
  const navigate = useNavigate();
  const { data, loading, error, reload } = useFetch('/admin/dashboard');
  if (loading) return <Loading />;
  if (error) return <ErrorBox error={error} onRetry={reload} />;
  const k = data.kpis;
  const n = k.notifications;

  return (
    <>
      <AdminHead
        title="Tableau de bord"
        sub={`Vue d'ensemble de l'activité de la communauté${data.scope === 'own' ? ' · tes tournois' : ''}`}
        actions={
          can('create_tournaments') && (
            <Link to="/admin/tournois/nouveau" className="btn btn-primary">
              <Icon name="plus" size={14} /> Créer un tournoi
            </Link>
          )
        }
      />
      {!data.push_configured && (
        <div className="alert warn">Clés VAPID non configurées : les notifications sont visibles dans l'application mais aucun push n'est envoyé.</div>
      )}
      <div className="stats">
        <Stat label="Comptes joueurs" value={k.accounts_total} hint={`${k.accounts_active_90d} actifs (90 j)`} />
        <Stat label="Tournois à venir" value={k.tournaments_upcoming} hint={`${k.tournaments_open} inscription${k.tournaments_open > 1 ? 's' : ''} ouverte${k.tournaments_open > 1 ? 's' : ''}`} />
        <Stat label="Inscriptions" value={k.registrations_active} hint="Confirmées sur les événements actifs" />
        <Stat label="Présences validées" value={k.attendance_present} hint="Check-in organisateur" />
      </div>

      <div className="adminrow">
        <section className="card">
          <h3>Tournois récents et à venir</h3>
          {!data.tournaments.length && <p className="small">Aucun tournoi pour le moment.</p>}
          {data.tournaments.length > 0 && (
            <div className="table-wrap">
              <table className="table responsive">
                <thead>
                  <tr>
                    <th>Événement</th>
                    <th>Date</th>
                    <th>Inscrits</th>
                    <th>Présents</th>
                    <th>Statut</th>
                  </tr>
                </thead>
                <tbody>
                  {data.tournaments.map((t) => (
                    <tr key={t.id} className="clickable" onClick={() => navigate(`/admin/tournois/${t.id}`)}>
                      <td data-label="Événement">
                        <Link to={`/admin/tournois/${t.id}`}>{t.title}</Link> <DemoBadge show={t.is_demo} />
                      </td>
                      <td data-label="Date">{fmtDateShort(t.starts_at)}</td>
                      <td data-label="Inscrits" className="mono">
                        {t.counts.confirmed}
                        {t.capacity ? `/${t.capacity}` : ''}
                      </td>
                      <td data-label="Présents" className="mono">{t.present_count || '—'}</td>
                      <td data-label="Statut">
                        <StatusPill map={TOURNAMENT_STATUS} value={t.status} />
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </section>

        <section className="card">
          <h3>Suivi de la mobilisation</h3>
          <div className="small" style={{ margin: '-6px 0 16px' }}>Inscriptions confirmées vs présences validées</div>
          <Metric label="Taux de présence" value={k.attendance_rate} />
          <Metric label="Envois push réussis" value={k.push_delivery_rate} />
          <div className="small" style={{ marginTop: 14 }}>
            {k.push_active} abonnement{k.push_active > 1 ? 's' : ''} push actif{k.push_active > 1 ? 's' : ''} · {k.tournaments_published} tournois publiés ·{' '}
            {k.tournaments_completed} terminés
          </div>
          <div className="small" style={{ marginTop: 4 }}>
            Notifications : {n.sent} envoyée{n.sent > 1 ? 's' : ''} · {n.failed} échouée{n.failed > 1 ? 's' : ''} · {n.expired} expirée{n.expired > 1 ? 's' : ''} · {n.pending} en attente
          </div>
          <div className="panel" style={{ marginTop: 18 }}>
            <div className="paneltitle">À faire</div>
            <p>
              • Vérifier les inscriptions{'\n'}• Préparer le check-in{'\n'}• Programmer les rappels{'\n'}• Publier les résultats après l'événement
            </p>
          </div>
        </section>
      </div>

      <div className="adminrow even">
        <section className="card">
          <h3>Dernières actions</h3>
          {!data.actions.length && <p className="small">Aucune action enregistrée.</p>}
          {data.actions.map((a) => (
            <div className="mini" key={a.id}>
              <div>
                <b>{actionLabel(a.action)}</b>
                <span className="small">
                  {a.actor || 'Système'} · {fmtRelative(a.created_at)}
                </span>
              </div>
              <span className="pill green">{a.entity_type || '—'}</span>
            </div>
          ))}
        </section>
        <section className="card">
          <div className="between">
            <h3>Notifications à venir</h3>
            <Link to="/admin/programmation" className="linkbtn">Tout voir →</Link>
          </div>
          {!data.upcoming_jobs.length && <p className="small">Aucune notification programmée.</p>}
          {data.upcoming_jobs.map((j) => (
            <div className="mini" key={j.id}>
              <div>
                <b>{j.title}</b>
                <span className="small">
                  {fmtDateTime(j.send_at)} · {j.tournament_title || 'Communauté'}
                </span>
              </div>
              <StatusPill map={JOB_STATUS} value={j.status} />
            </div>
          ))}
        </section>
      </div>
    </>
  );
}

function Stat({ label, value, hint }) {
  return (
    <div className="stat">
      <span className="label">{label}</span>
      <b>{String(value).padStart(2, '0')}</b>
      <small>{hint}</small>
    </div>
  );
}

function Metric({ label, value }) {
  return (
    <div style={{ marginBottom: 16 }}>
      <div className="between" style={{ fontSize: 13 }}>
        <span>{label}</span>
        <b>{value == null ? '—' : `${value}%`}</b>
      </div>
      <div className="metricbar" role="progressbar" aria-valuenow={value ?? 0} aria-valuemin={0} aria-valuemax={100} aria-label={label}>
        <i style={{ width: `${value ?? 0}%` }} />
      </div>
    </div>
  );
}
