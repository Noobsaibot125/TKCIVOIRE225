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
  const missing = items.filter((i) => !i.site && !i.excluded);
  const missingDone = missing.filter((i) => i.completed);
  const exclusions = useFetch('/admin/imports/exclusions');

  const excludeItem = async (i) => {
    const reason = window.prompt(`Exclure « ${i.title} » ? Il ne sera plus jamais ajouté automatiquement.\n\nMotif (facultatif) :`, 'Pas un tournoi ivoirien');
    if (reason === null) return;
    try {
      await api.post('/admin/imports/exclusions', { source: 'startgg', external_id: i.event_id, title: i.title, url: i.url, reason: reason || null });
      toast('Tournoi exclu.');
      reload({ silent: true });
      exclusions.reload({ silent: true });
    } catch (e) {
      toast(e.message, 'error');
    }
  };
  const restore = async (e) => {
    if (!window.confirm(`Réautoriser « ${e.title || e.external_id} » ? S'il est à venir, il sera de nouveau ajouté automatiquement.`)) return;
    try {
      await api.del(`/admin/imports/exclusions/${e.id}`);
      toast('Tournoi réautorisé.');
      reload({ silent: true });
      exclusions.reload({ silent: true });
    } catch (err) {
      toast(err.message, 'error');
    }
  };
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
        Les tournois <b>à venir</b> (en Côte d'Ivoire ou d'organisateurs ivoiriens) sont ajoutés automatiquement 15 minutes après leur publication sur start.gg (le temps que l'organisateur finisse sa fiche), puis annoncés aux gamers.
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
                  {i.excluded ? (
                    <Icon name="x" size={16} />
                  ) : !i.site ? (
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
                {i.excluded ? (
                  <span className="pill grey">Exclu</span>
                ) : i.site ? (
                  <Link to={`/tournois/${i.site.slug}`} className={`pill ${i.site.results ? 'green' : 'amber'}`}>
                    {i.site.results ? 'Résultats publiés' : 'Sur le site'}
                  </Link>
                ) : (
                  <span className="row" style={{ gap: 6, flexWrap: 'nowrap' }}>
                    <a href={i.url} target="_blank" rel="noreferrer" className="pill grey">Manquant</a>
                    <button
                      type="button"
                      className="linkbtn small"
                      onClick={(ev) => {
                        ev.preventDefault();
                        excludeItem(i);
                      }}
                    >
                      Exclure
                    </button>
                  </span>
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

      <details className="panel" style={{ marginTop: 16 }}>
        <summary>Liste d'exclusion ({exclusions.data?.exclusions?.length ?? 0})</summary>
        <p className="small" style={{ marginTop: 8 }}>
          Tournois mal détectés (pas ivoiriens, doublon, test…) : l'ajout automatique ne les reprend jamais. Pour retirer un tournoi déjà ajouté, ouvre-le dans
          Tournois puis « Retirer et exclure ».
        </p>
        {!exclusions.data?.exclusions?.length && <p className="small">Aucun tournoi exclu.</p>}
        {exclusions.data?.exclusions?.map((e) => (
          <div className="mini" key={e.id}>
            <div style={{ minWidth: 0 }}>
              <b>{e.url ? <a href={e.url} target="_blank" rel="noreferrer">{e.title || e.external_id}</a> : e.title || e.external_id}</b>
              <span className="small">
                {e.reason || 'Sans motif'} · {e.author || 'Admin'} · {fmtDateShort(e.created_at)}
              </span>
            </div>
            <button type="button" className="btn btn-sm" onClick={() => restore(e)}>
              Réautoriser
            </button>
          </div>
        ))}
      </details>
    </section>
  );
}
