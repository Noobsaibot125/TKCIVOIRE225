import { useMemo, useState } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import { useFetch, useDocumentTitle } from '../lib/hooks.js';
import { useAuth } from '../lib/auth.jsx';
import { dayKey, TZ } from '../lib/format.js';
import TournamentCard from '../components/TournamentCard.jsx';
import Icon from '../components/Icon.jsx';
import { Empty, ErrorBox, Loading } from '../components/ui.jsx';

const FILTERS = [
  { key: 'upcoming', label: 'À venir' },
  { key: 'open', label: 'Inscriptions ouvertes' },
  { key: 'closed', label: 'Clos' },
  { key: 'completed', label: 'Terminés' },
  { key: 'cancelled', label: 'Annulés' },
];

export default function Tournaments() {
  useDocumentTitle('Tournois');
  const { user } = useAuth();
  const [params, setParams] = useSearchParams();
  // Organisateur : volet « Mes tournois » (tous ses tournois, privés compris)
  const isOrg = user?.role === 'organizer';
  const filters = isOrg ? [...FILTERS, { key: 'mine', label: 'Mes tournois' }] : FILTERS;
  const asked = params.get('statut') || 'upcoming';
  const status = filters.some((f) => f.key === asked) ? asked : 'upcoming';
  const mine = status === 'mine';
  const view = params.get('vue') || 'liste';
  const [from, setFrom] = useState(params.get('du') || '');
  const [to, setTo] = useState(params.get('au') || '');
  const [q, setQ] = useState('');

  const query = new URLSearchParams({ status: view === 'calendrier' || mine ? 'all' : status });
  if (mine && view !== 'calendrier') query.set('mine', '1');
  if (from) query.set('from', from);
  if (to) query.set('to', to);
  if (q.trim().length >= 2) query.set('q', q.trim());
  const { data, loading, error, reload } = useFetch(user === undefined ? null : `/tournaments?${query}`, [user?.id]);
  const set = (k, v) => {
    const p = new URLSearchParams(params);
    if (v) p.set(k, v);
    else p.delete(k);
    setParams(p, { replace: true });
  };

  return (
    <main className="main">
      <div className="eyebrow">Calendrier compétitif</div>
      <h1 className="h1">Les tournois.</h1>
      <p className="sub">Consulte les événements, filtre par statut ou par date, et inscris-toi.</p>

      <div className="between" style={{ marginTop: 18, flexWrap: 'wrap' }}>
        <div className="tabs" style={{ margin: 0 }} role="tablist" aria-label="Filtrer par statut">
          {view === 'liste' &&
            filters.map((f) => (
              <button key={f.key} role="tab" aria-selected={status === f.key} className={`tab ${status === f.key ? 'on' : ''}`} onClick={() => set('statut', f.key === 'upcoming' ? '' : f.key)}>
                {f.label}
              </button>
            ))}
        </div>
        <div className="seg" role="group" aria-label="Affichage">
          <button className={view === 'liste' ? 'on' : ''} onClick={() => set('vue', '')}>
            <Icon name="list" size={14} /> Liste
          </button>
          <button className={view === 'calendrier' ? 'on' : ''} onClick={() => set('vue', 'calendrier')}>
            <Icon name="calendar" size={14} /> Calendrier
          </button>
        </div>
      </div>

      {view === 'liste' && (
        <div className="filters">
          <input className="input" type="search" placeholder="Rechercher un tournoi ou un lieu" value={q} onChange={(e) => setQ(e.target.value)} aria-label="Rechercher" />
          <label className="small">
            Du{' '}
            <input className="input" type="date" value={from} onChange={(e) => { setFrom(e.target.value); set('du', e.target.value); }} aria-label="Date de début" />
          </label>
          <label className="small">
            Au{' '}
            <input className="input" type="date" value={to} onChange={(e) => { setTo(e.target.value); set('au', e.target.value); }} aria-label="Date de fin" />
          </label>
          {(from || to || q) && (
            <button className="btn btn-sm btn-ghost" onClick={() => { setFrom(''); setTo(''); setQ(''); set('du', ''); set('au', ''); }}>
              Effacer
            </button>
          )}
        </div>
      )}

      <ErrorBox error={error} onRetry={reload} />
      {loading && <Loading />}
      {!loading && data && view === 'liste' && (
        data.tournaments.length ? (
          <div className="tlist">
            {data.tournaments.map((t) => (
              <TournamentCard key={t.id} t={t} />
            ))}
          </div>
        ) : (
          mine ? (
            <Empty title="Aucun tournoi organisé" action={<Link to="/admin/tournois/nouveau" className="btn btn-primary btn-sm">Créer un tournoi</Link>}>
              Les tournois que tu crées ou importes apparaîtront ici.
            </Empty>
          ) : (
            <Empty title="Aucun tournoi ne correspond">Modifie les filtres ou reviens bientôt.</Empty>
          )
        )
      )}
      {!loading && data && view === 'calendrier' && <Calendar tournaments={data.tournaments} />}
    </main>
  );
}

function Calendar({ tournaments }) {
  const today = dayKey(new Date());
  const [cursor, setCursor] = useState(() => today.slice(0, 7)); // "YYYY-MM"
  const byDay = useMemo(() => {
    const m = {};
    for (const t of tournaments) (m[dayKey(t.starts_at)] ||= []).push(t);
    return m;
  }, [tournaments]);

  const [y, mo] = cursor.split('-').map(Number);
  const first = new Date(Date.UTC(y, mo - 1, 1));
  const startOffset = (first.getUTCDay() + 6) % 7; // lundi = 0
  const cells = Array.from({ length: 42 }, (_, i) => {
    const d = new Date(Date.UTC(y, mo - 1, 1 - startOffset + i));
    return d.toISOString().slice(0, 10);
  });
  const label = new Intl.DateTimeFormat('fr-FR', { month: 'long', year: 'numeric', timeZone: 'UTC' }).format(first);
  const shift = (n) => {
    const d = new Date(Date.UTC(y, mo - 1 + n, 1));
    setCursor(d.toISOString().slice(0, 7));
  };

  return (
    <div className="cal" style={{ marginTop: 16 }}>
      <div className="between" style={{ marginBottom: 10 }}>
        <button className="circlebtn" onClick={() => shift(-1)} aria-label="Mois précédent">
          <Icon name="chevronLeft" size={16} />
        </button>
        <strong style={{ textTransform: 'capitalize' }}>{label}</strong>
        <button className="circlebtn" onClick={() => shift(1)} aria-label="Mois suivant">
          <Icon name="chevronRight" size={16} />
        </button>
      </div>
      <div className="cal-grid">
        {['Lun', 'Mar', 'Mer', 'Jeu', 'Ven', 'Sam', 'Dim'].map((d) => (
          <div className="cal-dow" key={d}>
            {d}
          </div>
        ))}
        {cells.map((d) => (
          <div key={d} className={`cal-day ${d.slice(0, 7) !== cursor ? 'out' : ''} ${d === today ? 'today' : ''}`}>
            <span>{Number(d.slice(8))}</span>
            {(byDay[d] || []).map((t) => (
              <Link key={t.id} to={`/tournois/${t.slug}`} className={`cal-ev ${['completed', 'cancelled'].includes(t.status) ? 'done' : ''}`} title={t.title}>
                {t.status === 'cancelled' ? '✕ ' : ''}
                {t.title}
              </Link>
            ))}
          </div>
        ))}
      </div>
      <p className="note">Heures affichées en {TZ.replace('_', ' ')} (UTC+0).</p>
    </div>
  );
}
