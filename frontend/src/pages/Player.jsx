import { Link, useParams } from 'react-router-dom';
import { useFetch, useDocumentTitle } from '../lib/hooks.js';
import { useAuth } from '../lib/auth.jsx';
import { fmtDateShort, tournamentPhase } from '../lib/format.js';
import TournamentCard from '../components/TournamentCard.jsx';
import { Avatar, BackLink, Empty, ErrorBox, Loading } from '../components/ui.jsx';

/** Profil public : uniquement gamertag, nom d'affichage et résultats (aucune coordonnée privée). */
export default function Player() {
  const { gamertag } = useParams();
  const { user } = useAuth();
  useDocumentTitle(gamertag);
  const { data, loading, error } = useFetch(`/players/${encodeURIComponent(gamertag)}`);
  return (
    <main className="main narrow">
      <BackLink to="/classements" label="Classements" />
      {loading && <Loading />}
      <ErrorBox error={error} />
      {data && (
        <>
          <div className="row" style={{ gap: 14 }}>
            <Avatar src={data.player.avatar_url} name={data.player.gamertag} className="lg" />
            <div>
              {data.player.role === 'organizer' && <div className="eyebrow">Organisateur{data.player.organization_name ? ` · ${data.player.organization_name}` : ''}</div>}
              <h1 className="h2" style={{ margin: 0 }}>{data.player.gamertag}</h1>
              <div className="small">
                {[data.player.display_name, data.player.main_character && `Main : ${data.player.main_character}`, data.player.city].filter(Boolean).join(' · ')}
              </div>
            </div>
          </div>
          {Boolean(data.player.is_unclaimed) && user?.role !== 'admin' && (
            <div className="alert info" style={{ marginTop: 16 }}>
              Ce profil a été créé automatiquement à partir des résultats start.gg / Challonge. C'est toi ?{' '}
              <Link to="/profil?onglet=comptes" className="linkbtn">Récupère tes résultats</Link>
            </div>
          )}
          {data.organized && <Organized list={data.organized} />}
          {(data.player.role !== 'organizer' || data.results.length > 0) && (
            <div className="sectionrow">
              <strong>Historique des résultats</strong>
            </div>
          )}
          {!data.results.length && data.player.role !== 'organizer' && <Empty title="Aucun résultat publié" />}
          {data.results.map((r) => (
            <Link to={`/tournois/${r.slug}`} className="rankrow" key={r.slug}>
              <div className={`ranknum ${['gold', 'silver', 'bronze'][r.position - 1] || ''}`}>{r.position}</div>
              <div className="rankinfo">
                <b>{r.title}</b>
                <span>{fmtDateShort(r.starts_at)}</span>
              </div>
            </Link>
          ))}
        </>
      )}
    </main>
  );
}

/** Page organisateur : ses tournois à venir puis passés. */
function Organized({ list }) {
  const upcoming = list.filter((t) => ['live', 'upcoming'].includes(tournamentPhase(t))).reverse();
  const past = list.filter((t) => !upcoming.includes(t));
  return (
    <>
      <div className="sectionrow">
        <strong>Tournois à venir</strong>
        <span className="small">{upcoming.length}</span>
      </div>
      {!upcoming.length && <p className="small">Aucun tournoi programmé pour l'instant.</p>}
      <div className="tlist">{upcoming.map((t) => <TournamentCard key={t.id} t={t} />)}</div>
      {past.length > 0 && (
        <>
          <div className="sectionrow">
            <strong>Tournois passés</strong>
            <span className="small">{past.length}</span>
          </div>
          <div className="tlist">{past.map((t) => <TournamentCard key={t.id} t={t} />)}</div>
        </>
      )}
    </>
  );
}
