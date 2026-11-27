import { useState } from 'react';
import { Link } from 'react-router-dom';
import { api } from '../lib/api.js';
import { useFetch } from '../lib/hooks.js';
import { fmtDateShort, fmtRelative, fmtTime, tournamentPhase } from '../lib/format.js';
import { Empty, ErrorBox, Loading, useToast } from './ui.jsx';
import { PhaseTag } from './TournamentCard.jsx';
import Icon from './Icon.jsx';

const PROVIDER = { startgg: 'start.gg', challonge: 'Challonge', manual: 'Créé sur le site' };

/** Tournois de l'organisateur : publiés automatiquement depuis start.gg / Challonge. */
export default function OrganizedTournaments({ onLink }) {
  const toast = useToast();
  const { data, loading, error, reload } = useFetch('/me/organized');
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState(null);

  if (loading && !data) return <Loading label="Chargement de tes tournois…" />;
  if (error) return <ErrorBox error={error} onRetry={reload} />;
  if (!data?.organizer) return null;

  const search = async () => {
    setBusy(true);
    setErr(null);
    try {
      const r = await api.post('/me/organized/discover');
      toast(r.imported.length ? `${r.imported.length} nouveau(x) tournoi(s) ajouté(s) sur le site.` : 'Aucun nouveau tournoi trouvé : tout est déjà à jour.');
      reload();
    } catch (e) {
      setErr(e);
    } finally {
      setBusy(false);
    }
  };

  const sgg = data.accounts.find((a) => a.provider === 'startgg');
  const chl = data.accounts.find((a) => a.provider === 'challonge');
  const now = new Date();
  const upcoming = data.tournaments.filter((t) => ['live', 'upcoming'].includes(tournamentPhase(t, now)) && t.status !== 'draft').reverse();
  const drafts = data.tournaments.filter((t) => t.status === 'draft');
  const past = data.tournaments.filter((t) => !upcoming.includes(t) && !drafts.includes(t));

  return (
    <div className="stack">
      <div className="panel">
        <div className="between" style={{ alignItems: 'flex-start', gap: 12, flexWrap: 'wrap' }}>
          <div>
            <div className="paneltitle" style={{ marginBottom: 4 }}>Publication automatique</div>
            {data.accounts.length ? (
              <p className="small" style={{ margin: 0 }}>
                Tes tournois Tekken créés sur {[sgg && 'start.gg', chl && 'Challonge'].filter(Boolean).join(' et ')} sont ajoutés au site tout seuls (vérification toutes les 15 minutes),
                puis annoncés aux gamers à 8 h, 14 h et 20 h.
                {data.accounts.map((a) => (
                  <span key={a.provider} style={{ display: 'block', marginTop: 4 }}>
                    {PROVIDER[a.provider]}{a.display_name ? ` (${a.display_name})` : ''} : {a.discovered_at ? `dernière recherche ${fmtRelative(a.discovered_at)}` : 'première recherche en attente'}
                    {a.discovery_error && <b style={{ color: '#ff8a8e' }}> · erreur : {a.discovery_error}</b>}
                  </span>
                ))}
              </p>
            ) : (
              <p className="small" style={{ margin: 0 }}>
                Lie ton profil start.gg (ou ta clé Challonge) : tous tes tournois Tekken, passés et à venir, seront publiés ici automatiquement, sans import manuel.
              </p>
            )}
          </div>
          {data.accounts.length ? (
            <button className="btn btn-sm" onClick={search} disabled={busy}>
              <Icon name="history" size={14} /> {busy ? 'Recherche…' : 'Rechercher maintenant'}
            </button>
          ) : (
            <button className="btn btn-sm btn-primary" onClick={onLink}>Lier mon profil start.gg</button>
          )}
        </div>
        <ErrorBox error={err} />
        {sgg && (
          <p className="note" style={{ marginBottom: 0 }}>
            Un tournoi non répertorié dans la recherche start.gg n'est pas trouvé automatiquement : ajoute-le avec son lien dans{' '}
            <Link to="/admin/import" className="linkbtn">Importer un tournoi</Link>.
          </p>
        )}
      </div>

      {!data.tournaments.length && <Empty title="Aucun tournoi pour l'instant">Tes tournois apparaîtront ici dès qu'ils seront publiés.</Empty>}
      <OrgList title="À venir / en cours" items={upcoming} />
      <OrgList title="Brouillons (non visibles)" items={drafts} />
      <OrgList title="Passés" items={past} />
    </div>
  );
}

function OrgList({ title, items }) {
  if (!items.length) return null;
  return (
    <>
      <div className="sectionrow" style={{ marginTop: 6 }}>
        <strong>{title}</strong>
        <span className="small">{items.length}</span>
      </div>
      <div className="stack" style={{ gap: 8 }}>
        {items.map((t) => (
          <Link key={t.id} to={t.status === 'draft' ? `/admin/tournois/${t.id}` : `/tournois/${t.slug}`} className="org-row">
            <div className="org-thumb" style={t.poster_url ? { backgroundImage: `url(${t.poster_url})` } : undefined} />
            <div className="org-body">
              <div className="row" style={{ gap: 6 }}>
                {t.status === 'draft' ? <span className="tag tag-soft">Brouillon</span> : <PhaseTag t={t} />}
                <span className="source-badge">{PROVIDER[t.source] || t.source}</span>
                {Boolean(t.auto_imported) && <span className="small">ajouté automatiquement</span>}
              </div>
              <b>{t.title}</b>
              <span className="small">
                {fmtDateShort(t.starts_at)} · {fmtTime(t.starts_at)}
                {t.venue ? ` · ${t.venue}` : ''}
                {t.external_entrants != null ? ` · ${t.external_entrants} inscrit${t.external_entrants > 1 ? 's' : ''}` : ''}
              </span>
            </div>
          </Link>
        ))}
      </div>
    </>
  );
}
