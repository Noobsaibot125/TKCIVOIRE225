import { Link, useSearchParams } from 'react-router-dom';
import { useFetch, useDocumentTitle } from '../lib/hooks.js';
import { useAuth } from '../lib/auth.jsx';
import { fmtDateShort } from '../lib/format.js';
import Icon from '../components/Icon.jsx';
import { DemoBadge, Empty, ErrorBox, Loading, Pagination } from '../components/ui.jsx';

const PER_PAGE = 10;

const ordinal = (n) => (n === 1 ? '1er' : `${n}e`);

export default function Results() {
  useDocumentTitle('Résultats');
  const { user } = useAuth();
  const [params, setParams] = useSearchParams();
  // Organisateur : « Mes résultats » (ses tournois, par défaut) ou « Tous les résultats »
  const isOrg = user?.role === 'organizer';
  const mine = isOrg && params.get('vue') !== 'tous';
  const { data, loading, error, reload } = useFetch(user === undefined ? null : `/results${mine ? '?mine=1' : ''}`, [user?.id, mine]);
  const setView = (v) => setParams(v === 'tous' ? { vue: 'tous' } : {}, { replace: true });
  // 10 tournois par page
  const all = data?.results || [];
  const pages = Math.max(1, Math.ceil(all.length / PER_PAGE));
  const page = Math.min(pages, Math.max(1, Number(params.get('page')) || 1));
  const setPage = (p) => {
    const next = new URLSearchParams(params);
    if (p > 1) next.set('page', String(p));
    else next.delete('page');
    setParams(next, { replace: true });
  };
  const shown = all.slice((page - 1) * PER_PAGE, page * PER_PAGE);

  return (
    <main className="main">
      <div className="eyebrow">Historique</div>
      <h1 className="h1">Les résultats.</h1>
      <p className="sub">Résultats officiels publiés par l'organisation après chaque tournoi.</p>
      {isOrg && (
        <div className="tabs" role="tablist" aria-label="Résultats affichés" style={{ marginTop: 16 }}>
          <button role="tab" aria-selected={mine} className={`tab ${mine ? 'on' : ''}`} onClick={() => setView('mes')}>
            Mes résultats
          </button>
          <button role="tab" aria-selected={!mine} className={`tab ${!mine ? 'on' : ''}`} onClick={() => setView('tous')}>
            Tous les résultats
          </button>
        </div>
      )}
      <div style={{ marginTop: 18 }}>
        <ErrorBox error={error} onRetry={reload} />
        {loading && <Loading />}
        {data && !data.results.length &&
          (mine ? (
            <Empty title="Aucun résultat publié pour tes tournois">Les résultats de tes tournois apparaîtront ici dès leur publication.</Empty>
          ) : (
            <Empty title="Aucun résultat publié">Les résultats apparaîtront ici après les premiers tournois.</Empty>
          ))}
        <div className="tlist">
          {shown.map((r) => (
            <Link to={`/tournois/${r.slug}`} className="event" key={r.id}>
              <div className={`eventtop ${r.poster_url ? 'has-img' : ''}`} style={{ minHeight: 96, ...(r.poster_url ? { backgroundImage: `url(${r.poster_url})` } : {}) }}>
                <div className="row" style={{ gap: 6 }}>
                  <span className="tag">Terminé</span>
                  <DemoBadge show={r.is_demo} />
                </div>
                <h3>{r.title}</h3>
                <p>
                  {fmtDateShort(r.starts_at)} · {r.present_count} joueur{r.present_count > 1 ? 's' : ''} présent{r.present_count > 1 ? 's' : ''}
                </p>
              </div>
              <div className="eventbody">
                {r.podium.length ? (
                  r.podium.map((p) => (
                    <div className={`row ${user && p.user_id === user.id ? 'me-row' : ''}`} key={p.user_id} style={{ gap: 10 }}>
                      <span className={`ranknum ${['gold', 'silver', 'bronze'][p.position - 1]}`}>{p.position}</span>
                      <b style={{ fontSize: 14 }}>{p.gamertag}</b>
                    </div>
                  ))
                ) : (
                  <span className="small">Podium non renseigné</span>
                )}
                {/* Gamer connecté : sa place, même hors podium */}
                {r.my_position && (
                  <div className="my-position">
                    <Icon name="user" size={14} /> Ta position : <b>{ordinal(r.my_position)}</b>
                    {r.present_count ? <span> / {r.present_count}</span> : null}
                  </div>
                )}
                <span className="linkbtn" style={{ display: 'inline-flex', gap: 4 }}>
                  Résultats complets <Icon name="chevronRight" size={13} />
                </span>
              </div>
            </Link>
          ))}
        </div>
        <Pagination page={page} pages={pages} onChange={setPage} label="Pages des résultats" />
      </div>
    </main>
  );
}
