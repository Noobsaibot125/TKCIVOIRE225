import { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { api } from '../lib/api.js';
import { useFetch } from '../lib/hooks.js';
import { fmtDateShort } from '../lib/format.js';
import Icon from '../components/Icon.jsx';
import { ErrorBox, Loading, useToast } from '../components/ui.jsx';

const thisYear = new Date().getUTCFullYear();
const YEARS = [thisYear, thisYear - 1];

/**
 * Admin : tous les tournois TEKKEN 8 de Côte d'Ivoire publiés sur start.gg, avec leur état sur le site.
 * Un classement n'est juste que si TOUS les tournois de l'année y figurent : cette liste montre ceux qui manquent.
 */
export default function SceneImport() {
  const toast = useToast();
  const [year, setYear] = useState(thisYear);
  const { data, loading, error, reload } = useFetch(`/admin/imports/scene?year=${year}`, [year]);
  const [picked, setPicked] = useState([]);
  const [job, setJob] = useState(null);

  // Suivi de la tâche de fond en cours (import ou revérification)
  useEffect(() => {
    if (data?.job) setJob(data.job);
  }, [data]);
  useEffect(() => {
    if (!job?.running) return undefined;
    const t = setInterval(async () => {
      try {
        const r = await api.get('/admin/imports/scene/job');
        setJob(r.job);
        if (!r.job?.running) reload({ silent: true });
      } catch {
        /* nouvel essai au prochain tour */
      }
    }, 2500);
    return () => clearInterval(t);
  }, [job?.running, reload]);

  const items = data?.items || [];
  const missing = items.filter((i) => !i.site);
  const missingDone = missing.filter((i) => i.completed);
  useEffect(() => setPicked(missingDone.map((i) => i.event_id)), [data]); // eslint-disable-line react-hooks/exhaustive-deps

  const toggle = (id) => setPicked((p) => (p.includes(id) ? p.filter((x) => x !== id) : [...p, id]));
  const run = async (fn, okMsg) => {
    try {
      const r = await fn();
      setJob(r.job);
      toast(okMsg);
    } catch (e) {
      toast(e.message, 'error');
    }
  };

  return (
    <section className="card">
      <div className="between" style={{ flexWrap: 'wrap', gap: 10 }}>
        <h3 style={{ margin: 0 }}>Scène ivoirienne sur start.gg</h3>
        <div className="tabs" style={{ margin: 0 }} role="tablist" aria-label="Année">
          {YEARS.map((y) => (
            <button key={y} role="tab" aria-selected={y === year} className={`tab ${y === year ? 'on' : ''}`} onClick={() => setYear(y)}>
              {y}
            </button>
          ))}
        </div>
      </div>
      <p className="small" style={{ marginTop: 8 }}>
        Tous les tournois TEKKEN 8 de Côte d'Ivoire publiés sur start.gg. Le classement n'est juste que si tous les tournois de l'année sont sur le site :
        importe ceux qui manquent. Seuls les joueurs ayant réellement joué (au moins un match, hors DQ) reçoivent des points.
      </p>
      <p className="small" style={{ marginTop: 4 }}>
        Les tournois <b>à venir</b> (en Côte d'Ivoire ou d'organisateurs ivoiriens) sont ajoutés automatiquement toutes les 3 minutes et annoncés aux gamers.
      </p>

      {job && (
        <div className={`alert ${job.running ? 'info' : 'success'}`} style={{ marginTop: 10 }}>
          <b>{job.label}</b> · {job.done}/{job.total} {job.running ? '· en cours…' : '· terminé'}
          <div className="metricbar" style={{ marginTop: 8 }}>
            <i style={{ width: `${job.total ? Math.round((job.done / job.total) * 100) : 0}%` }} />
          </div>
          <div style={{ marginTop: 8 }}>
            {job.items.map((it, i) => (
              <div className="small" key={i}>
                {it.status === 'ok' ? '✔' : it.status === 'error' ? '✖' : it.status === 'running' ? '…' : '·'} {it.label}
                {it.message ? ` : ${it.message}` : ''}
              </div>
            ))}
          </div>
        </div>
      )}

      <ErrorBox error={error} onRetry={reload} />
      {loading && !data && <Loading label="Recherche des tournois sur start.gg…" />}
      {data && (
        <>
          <div className="row" style={{ marginTop: 12 }}>
            <span className="pill green">{items.length - missing.length} sur le site</span>
            <span className={`pill ${missing.length ? 'amber' : 'green'}`}>{missing.length} manquant{missing.length > 1 ? 's' : ''}</span>
          </div>
          <div style={{ marginTop: 10 }}>
            {items.map((i) => (
              <label className="mini scene-row" key={i.event_id}>
                <div className="row" style={{ gap: 10, flexWrap: 'nowrap', minWidth: 0 }}>
                  {!i.site ? (
                    <input type="checkbox" checked={picked.includes(i.event_id)} onChange={() => toggle(i.event_id)} disabled={job?.running} aria-label={`Importer ${i.title}`} />
                  ) : (
                    <Icon name="check" size={16} />
                  )}
                  <div style={{ minWidth: 0 }}>
                    <b>{i.title}</b>
                    <span className="small">
                      {fmtDateShort(i.starts_at)} · {i.entrants ?? '?'} inscrits{i.organizer ? ` · ${i.organizer}` : ''}
                      {!i.completed ? ' · à venir' : ''}
                    </span>
                  </div>
                </div>
                {i.site ? (
                  <Link to={`/tournois/${i.site.slug}`} className={`pill ${i.site.results ? 'green' : 'amber'}`}>
                    {i.site.results ? 'Résultats publiés' : 'Sur le site'}
                  </Link>
                ) : (
                  <a href={i.url} target="_blank" rel="noreferrer" className="pill grey">Manquant</a>
                )}
              </label>
            ))}
            {!items.length && <p className="small">Aucun tournoi TEKKEN 8 trouvé en Côte d'Ivoire sur start.gg pour {year}.</p>}
          </div>
          <div className="row" style={{ marginTop: 12 }}>
            <button
              className="btn btn-primary btn-sm"
              disabled={!picked.length || job?.running}
              onClick={() => run(() => api.post('/admin/imports/scene/import', { year, event_ids: picked }), 'Import lancé : suis l’avancement ci-dessus.')}
            >
              <Icon name="download" size={13} /> Importer la sélection ({picked.length})
            </button>
            <button
              className="btn btn-sm"
              disabled={job?.running}
              onClick={() => {
                if (window.confirm('Revérifier tous les tournois start.gg déjà importés ? Les joueurs DQ sans avoir joué perdront les points de ces tournois.')) {
                  run(() => api.post('/admin/imports/scene/recheck'), 'Revérification lancée.');
                }
              }}
            >
              Revérifier les DQ des tournois déjà importés
            </button>
          </div>
        </>
      )}
    </section>
  );
}
