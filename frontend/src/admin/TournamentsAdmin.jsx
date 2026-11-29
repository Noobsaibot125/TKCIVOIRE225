import { useEffect, useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { useAuth } from '../lib/auth.jsx';
import { useFetch, useDocumentTitle } from '../lib/hooks.js';
import { fmtDateTime, TOURNAMENT_STATUS } from '../lib/format.js';
import { AdminHead } from './AdminLayout.jsx';
import Icon from '../components/Icon.jsx';
import { DemoBadge, Empty, ErrorBox, Loading, Pagination, StatusPill } from '../components/ui.jsx';

const FILTERS = ['all', 'draft', 'open', 'closed', 'completed', 'cancelled'];
const PER_PAGE = 30;

/** Liste des tournois du périmètre. `pick` = mode sélection pour Inscriptions / Check-in / Résultats. */
export default function TournamentsAdmin({ pick }) {
  const titles = { inscriptions: 'Inscriptions', 'check-in': 'Check-in / Présences', resultats: 'Résultats & rankings' };
  const tabFor = { inscriptions: 'inscrits', 'check-in': 'checkin', resultats: 'resultats' };
  useDocumentTitle(pick ? titles[pick] : 'Tournois');
  const { can } = useAuth();
  const navigate = useNavigate();
  const [status, setStatus] = useState(pick === 'resultats' ? 'all' : 'all');
  const [q, setQ] = useState('');
  const { data, loading, error, reload } = useFetch(`/admin/tournaments?status=${status}${q.length > 1 ? `&q=${encodeURIComponent(q)}` : ''}`);
  // 30 tournois par page ; retour à la page 1 quand le filtre ou la recherche change
  const [page, setPage] = useState(1);
  useEffect(() => setPage(1), [status, q]);
  const all = data?.tournaments || [];
  const pages = Math.max(1, Math.ceil(all.length / PER_PAGE));
  const current = Math.min(page, pages);
  const shown = all.slice((current - 1) * PER_PAGE, current * PER_PAGE);
  const go = (t) => navigate(`/admin/tournois/${t.id}${pick ? `?onglet=${tabFor[pick]}` : ''}`);

  return (
    <>
      <AdminHead
        title={pick ? titles[pick] : 'Tournois'}
        sub={pick ? 'Choisis le tournoi concerné.' : 'Créer, publier, clôturer, annuler et suivre les événements.'}
        actions={
          !pick &&
          can('create_tournaments') && (
            <Link to="/admin/tournois/nouveau" className="btn btn-primary">
              <Icon name="plus" size={14} /> Créer un tournoi
            </Link>
          )
        }
      />
      <div className="filters">
        <select className="input" value={status} onChange={(e) => setStatus(e.target.value)} aria-label="Filtrer par statut" style={{ flex: '0 1 220px' }}>
          {FILTERS.map((f) => (
            <option key={f} value={f}>
              {f === 'all' ? 'Tous les statuts' : TOURNAMENT_STATUS[f].label}
            </option>
          ))}
        </select>
        <input className="input" type="search" placeholder="Rechercher…" value={q} onChange={(e) => setQ(e.target.value)} aria-label="Rechercher" />
      </div>
      <ErrorBox error={error} onRetry={reload} />
      {loading && <Loading />}
      {data && !data.tournaments.length && (
        <Empty title="Aucun tournoi" action={can('create_tournaments') && <Link to="/admin/tournois/nouveau" className="btn btn-primary btn-sm">Créer un tournoi</Link>}>
          {can('create_tournaments') ? '' : "Aucun tournoi ne t'a encore été attribué."}
        </Empty>
      )}
      {data?.tournaments.length > 0 && (
        <div className="card table-wrap">
          <table className="table responsive">
            <thead>
              <tr>
                <th>Événement</th>
                <th>Date (Abidjan)</th>
                <th>Inscrits</th>
                <th>Attente</th>
                <th>Présents</th>
                <th>Statut</th>
                <th />
              </tr>
            </thead>
            <tbody>
              {shown.map((t) => (
                <tr key={t.id} className="clickable" onClick={() => go(t)}>
                  <td data-label="Événement">
                    <b>{t.title}</b> <DemoBadge show={t.is_demo} />{t.visibility === 'private' && <span className="tag tag-soft" style={{ marginLeft: 6 }}>🔒 Privé</span>}
                    {t.results_published_at && <div className="small">Résultats publiés</div>}
                  </td>
                  <td data-label="Date">{fmtDateTime(t.starts_at)}</td>
                  <td data-label="Inscrits" className="mono">{t.counts.confirmed}{t.capacity ? `/${t.capacity}` : ''}</td>
                  <td data-label="Attente" className="mono">{t.counts.waitlisted || '—'}</td>
                  <td data-label="Présents" className="mono">{t.present_count || '—'}</td>
                  <td data-label="Statut"><StatusPill map={TOURNAMENT_STATUS} value={t.status} /></td>
                  <td className="actions">
                    <button className="btn btn-sm" onClick={(e) => { e.stopPropagation(); go(t); }}>
                      {pick ? 'Ouvrir' : 'Gérer'}
                    </button>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
      <Pagination page={current} pages={pages} onChange={setPage} label="Pages des tournois" />
    </>
  );
}
