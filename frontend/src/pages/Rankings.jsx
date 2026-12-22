import { useEffect, useState } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import { api } from '../lib/api.js';
import { useFetch, useDocumentTitle } from '../lib/hooks.js';
import { useAuth } from '../lib/auth.jsx';
import { fmtDateShort, HOMOLOGATION, RANKING_TYPES } from '../lib/format.js';
import { Avatar, DemoBadge, Empty, ErrorBox, Loading, Modal, Pagination } from '../components/ui.jsx';
import Icon from '../components/Icon.jsx';

const PER_PAGE = 30;
import AnnouncementCard from '../components/AnnouncementCard.jsx';

/** UI-04 : classement général / saison / circuit, détail explicable des points. */
export default function Rankings() {
  useDocumentTitle('Classements');
  const [params, setParams] = useSearchParams();
  const { user } = useAuth();
  // Organisateur : volet « Mes évènements » (classement final de chacun de ses tournois), sélectionné par défaut
  const isOrg = user?.role === 'organizer';
  const eventsMode = isOrg && !params.get('id');
  const list = useFetch('/rankings');
  const visualList = useFetch('/announcements?kind=ranking');
  const visuals = visualList.data?.announcements || [];
  const rankings = list.data?.rankings || [];
  const types = ['general', 'season', 'ivoire', 'circuit'].filter((t) => rankings.some((r) => r.type === t));
  const selectedId = Number(params.get('id')) || null;
  const selected = rankings.find((r) => r.id === selectedId) || rankings[0];
  const type = selected?.type;
  const ivoire = type === 'ivoire';
  const detail = useFetch(selected && !eventsMode ? `/rankings/${selected.id}` : null);
  const [explain, setExplain] = useState(null);

  const choose = (id) => setParams({ id: String(id) }, { replace: true });

  const standings = detail.data?.standings || [];
  // 30 joueurs par page ; le leader reste mis en avant en tête de la première page
  const pages = Math.max(1, Math.ceil(standings.length / PER_PAGE));
  const page = Math.min(pages, Math.max(1, Number(params.get('page')) || 1));
  const setPage = (p) => setParams({ ...(selected ? { id: String(selected.id) } : {}), ...(p > 1 ? { page: String(p) } : {}) }, { replace: true });
  const pageRows = standings.slice((page - 1) * PER_PAGE, page * PER_PAGE);
  const leader = page === 1 ? pageRows[0] : null;
  const rest = page === 1 ? pageRows.slice(1) : pageRows;

  return (
    <main className="main narrow">
      <div className="eyebrow">Performances communautaires</div>
      <h1 className="h1">Le classement.</h1>
      <p className="sub">
        {ivoire && !eventsMode
          ? 'Classement national officiel : seuls les tournois homologués comptent, avec des points selon leur catégorie.'
          : 'Retrouve les joueurs et leurs résultats sur les événements comptabilisés.'}
      </p>

      <ErrorBox error={list.error} onRetry={list.reload} />
      {list.loading && <Loading />}
      {list.data && !rankings.length && !visuals.length && !isOrg && (
        <div style={{ marginTop: 18 }}>
          <Empty title="Classement non encore publié">Le classement apparaîtra dès que l'organisation l'aura ouvert.</Empty>
        </div>
      )}

      {(isOrg || types.length > 0) && list.data && (
        <div className="tabs" role="tablist" aria-label="Type de classement">
          {isOrg && (
            <button role="tab" aria-selected={eventsMode} className={`tab ${eventsMode ? 'on' : ''}`} onClick={() => setParams({}, { replace: true })}>
              Mes évènements
            </button>
          )}
          {types.map((t) => (
            <button
              key={t}
              role="tab"
              aria-selected={!eventsMode && type === t}
              className={`tab ${!eventsMode && type === t ? 'on' : ''}`}
              onClick={() => choose(rankings.find((r) => r.type === t).id)}
            >
              {RANKING_TYPES[t]}
            </button>
          ))}
        </div>
      )}

      {eventsMode && <MyEvents />}

      {selected && !eventsMode && (
        <>
          {rankings.filter((r) => r.type === type).length > 1 && (
            <select className="input" value={selected.id} onChange={(e) => choose(e.target.value)} aria-label="Choisir le classement" style={{ marginBottom: 14 }}>
              {rankings
                .filter((r) => r.type === type)
                .map((r) => (
                  <option key={r.id} value={r.id}>
                    {r.name} {r.status === 'closed' ? '(clos)' : ''}
                  </option>
                ))}
            </select>
          )}

          <ErrorBox error={detail.error} onRetry={detail.reload} />
          {detail.loading && <Loading />}
          {detail.data && !standings.length && <Empty title="Aucun point attribué pour l'instant">{ivoire ? "Les points apparaîtront dès qu'un tournoi homologué aura ses résultats." : 'Les points apparaîtront après publication des premiers résultats.'}</Empty>}

          {leader && (
            <button className="leader" style={{ width: '100%', textAlign: 'left', cursor: 'pointer', color: 'inherit' }} onClick={() => setExplain(leader)}>
              <div className="eyebrow">
                Leader actuel {selected.is_demo && '· démo'}
              </div>
              <div style={{ display: 'flex', alignItems: 'center', gap: 14, marginTop: 12 }}>
                <div className="avatar lg" style={{ background: 'linear-gradient(140deg,#d5a84b,#75511e)', color: '#251b0c', borderColor: '#8a6a2a' }}>
                  01
                </div>
                <div style={{ flex: 1, minWidth: 0 }}>
                  <b style={{ fontSize: 17, textTransform: 'uppercase' }}>{leader.gamertag}</b>
                  <div className="small" style={{ color: '#c9b88f' }}>
                    {ivoire ? <IvoireLine p={leader} /> : <>{leader.tournaments} tournoi{leader.tournaments > 1 ? 's' : ''} · présence vérifiée</>}
                  </div>
                </div>
                {ivoire && <Evolution p={leader} />}
                <b style={{ fontSize: 22 }} className="mono">
                  {leader.points.toLocaleString('fr-FR')} <small style={{ fontSize: 10, color: '#c9b88f' }}>PTS</small>
                </b>
              </div>
            </button>
          )}

          {rest.length > 0 && (
            <>
              <div className="sectionrow">
                <strong>{selected.name}</strong>
                <span className="linkbtn" style={{ cursor: 'default' }}>
                  {RANKING_TYPES[selected.type]}
                  {selected.status === 'closed' ? ' · clos' : ''}
                </span>
              </div>
              {rest.map((p) => (
                <button className="rankrow" key={p.user_id} onClick={() => setExplain(p)} aria-label={`Détail des points de ${p.gamertag}`}>
                  <div className={`ranknum ${p.rank === 2 ? 'silver' : p.rank === 3 ? 'bronze' : ''}`}>{p.rank}</div>
                  <Avatar src={p.avatar_url} name={p.gamertag} />
                  <div className="rankinfo">
                    <b>{p.gamertag}</b>
                    <span>
                      {ivoire ? (
                        <IvoireLine p={p} />
                      ) : (
                        <>
                          {p.tournaments} tournoi{p.tournaments > 1 ? 's' : ''}
                          {p.is_unclaimed ? ' · profil importé' : ' · présence vérifiée'}
                        </>
                      )}
                    </span>
                  </div>
                  {ivoire && <Evolution p={p} />}
                  <div className="points mono">
                    {p.points.toLocaleString('fr-FR')}
                    <small>PTS</small>
                  </div>
                </button>
              ))}
              <Pagination page={page} pages={pages} onChange={setPage} label="Pages du classement" />
            </>
          )}
          {detail.data && <RankingBasis rule={detail.data.rule} tournaments={detail.data.tournaments || []} />}
          <p className="note" style={{ marginTop: 20 }}>
            {selected.is_demo && <><DemoBadge /> Données fictives. </>}
            {detail.data?.rule ? `Barème : ${detail.data.rule.name}. ` : 'Barème de points à définir par l’organisation. '}
            {list.data?.disclaimer}
          </p>
        </>
      )}
      {visuals.length > 0 && (
        <section style={{ marginTop: 28 }}>
          <div className="sectionrow">
            <strong>Rankings des circuits</strong>
            <span className="small">{visuals.length}</span>
          </div>
          <div className="ann-grid">
            {visuals.map((v) => (
              <AnnouncementCard key={v.id} item={v} />
            ))}
          </div>
        </section>
      )}
      {explain && <ExplainModal ranking={selected} player={explain} onClose={() => setExplain(null)} />}
    </main>
  );
}

const nb = (n) => n.toLocaleString('fr-FR');

/** Ranking Ivoire : participations et moyenne de points par tournoi homologué. */
function IvoireLine({ p }) {
  return (
    <>
      {p.tournaments} participation{p.tournaments > 1 ? 's' : ''}
      {p.average != null && ` · moy. ${nb(p.average)}`}
    </>
  );
}

/** Évolution depuis le classement précédent (avant le dernier tournoi homologué). */
function Evolution({ p }) {
  if (p.is_new) return <span className="evo new" title="Nouveau dans le classement">NEW</span>;
  if (!p.previous_rank) return null;
  const d = p.previous_rank - p.rank;
  const label = d > 0 ? `Gagne ${d} place${d > 1 ? 's' : ''}` : d < 0 ? `Perd ${-d} place${d < -1 ? 's' : ''}` : 'Rang inchangé';
  return (
    <span className={`evo mono ${d > 0 ? 'up' : d < 0 ? 'down' : ''}`} title={`${label} (rang précédent : ${p.previous_rank})`} aria-label={label}>
      {d > 0 ? `▲ ${d}` : d < 0 ? `▼ ${-d}` : '='}
    </span>
  );
}

const ord = (n) => (n === 1 ? '1re' : `${n}e`);
const plural = (n, one, many) => (n > 1 ? many : one);

const Tiers = ({ list }) =>
  list.map((r) => (
    <div key={r.from}>
      <span>{r.from === r.to ? ord(r.from) : `${ord(r.from)} – ${ord(r.to)}`}</span>
      <b className="mono">{r.points} pts</b>
    </div>
  ));

/**
 * « Sur quoi reposent les points ? » : la règle de présence, le barème complet et la liste des
 * tournois comptabilisés. Chaque point du classement peut ainsi être justifié publiquement.
 */
function RankingBasis({ rule, tournaments }) {
  const c = rule?.config;
  const n = tournaments.length;
  return (
    <details className="panel ranking-basis" style={{ marginTop: 18 }}>
      <summary>
        <b>Sur quoi reposent les points ?</b>
        <span className="small">
          {' '}· barème et {n} {plural(n, 'tournoi comptabilisé', 'tournois comptabilisés')}
        </span>
      </summary>
      <ul className="basis-rules">
        {c?.categories && (
          <>
            <li>
              <b>Seuls les tournois homologués comptent.</b> L'organisation classe chaque tournoi en Mineur, Standard ou Majeur selon la charte
              Tekken CI ; un tournoi non homologué ne rapporte rien ici.
            </li>
            <li>Les points se cumulent toute la saison et le classement est mis à jour après chaque tournoi homologué.</li>
            <li>À égalité de points : le meilleur résultat récent, puis le plus de participations. Si l'égalité persiste, les joueurs partagent le même rang.</li>
          </>
        )}
        <li>
          <b>Classement réservé aux joueurs de Côte d'Ivoire</b> : seuls les joueurs dont le pays est la Côte d'Ivoire sur start.gg (ou membres
          inscrits sur la plateforme) figurent dans ce classement. Les résultats de chaque tournoi restent ouverts à tous les participants.
        </li>
        <li>
          <b>Seuls les joueurs qui ont réellement joué marquent des points</b> : présence pointée par l'organisateur, ou au moins un match
          joué sur start.gg. Un joueur inscrit puis disqualifié (DQ) sans avoir joué ne marque rien.
        </li>
        <li>Les points dépendent de la place finale officielle dans chaque tournoi, selon le barème ci-dessous.</li>
        <li>Touche un joueur du classement pour voir le détail de ses points, tournoi par tournoi.</li>
      </ul>
      {c ? (
        <>
          <div className="small" style={{ margin: '12px 0 6px' }}>
            Barème : <b>{rule.name}</b>
          </div>
          {c.categories && (
            <div className="basis-cats">
              {['mineur', 'standard', 'majeur'].map((k) => (
                <div key={k}>
                  <span className={`pill ${HOMOLOGATION[k].tone}`}>Tournoi {HOMOLOGATION[k].label}</span>
                  <div className="basis-table one">
                    <Tiers list={c.categories[k] || []} />
                  </div>
                </div>
              ))}
            </div>
          )}
          <div className="basis-table">
            <Tiers list={c.points_by_position} />
            {c.default_points > 0 && (
              <div>
                <span>Autres places</span>
                <b className="mono">{c.default_points} pts</b>
              </div>
            )}
            {c.participation_points > 0 && (
              <div>
                <span>Participation sans classement</span>
                <b className="mono">{c.participation_points} pts</b>
              </div>
            )}
          </div>
          {c.min_present_players > 0 && <p className="small">Un tournoi ne rapporte des points qu'à partir de {c.min_present_players} joueurs présents.</p>}
        </>
      ) : (
        <p className="small">Barème en cours de définition par l'organisation.</p>
      )}
      <div className="small" style={{ margin: '14px 0 6px' }}>
        Tournois comptabilisés ({n})
      </div>
      {n ? (
        tournaments.map((t) => t.source === 'official' ? (
          <div className="mini basis-t" key={t.id}>
            <div>
              <b>{t.title}</b>
              <span className="small">{HOMOLOGATION[t.homologation]?.label} · points repris du {t.source_label}</span>
            </div>
          </div>
        ) : (
          <Link className="mini basis-t" key={t.id} to={`/tournois/${t.slug}`}>
            <div>
              <b>{t.title}</b>
              <span className="small">
                {c?.categories && `${HOMOLOGATION[t.homologation]?.label} · `}
                {fmtDateShort(t.starts_at)} · {t.played} {plural(t.played, 'joueur a joué', 'joueurs ont joué')}
                {t.absent ? ` · ${t.absent} ${plural(t.absent, 'DQ sans jouer exclu', 'DQ sans jouer exclus')}` : ''}
                {t.source === 'startgg' ? ' · résultats start.gg' : ''}
              </span>
            </div>
            <span className="linkbtn">Voir</span>
          </Link>
        ))
      ) : (
        <p className="small">Aucun tournoi comptabilisé pour l'instant.</p>
      )}
    </details>
  );
}

/** Organisateur : classement final de chacun de ses tournois (résultats publiés). */
function MyEvents() {
  const [params, setParams] = useSearchParams();
  const list = useFetch('/results?mine=1');
  const events = list.data?.results || [];
  const current = events.find((e) => e.slug === params.get('ev')) || events[0];
  const detail = useFetch(current ? `/tournaments/${current.slug}` : null);
  const results = detail.data?.tournament?.results || [];

  if (list.loading) return <Loading />;
  if (list.error) return <ErrorBox error={list.error} onRetry={list.reload} />;
  if (!events.length) {
    return (
      <Empty title="Aucun classement pour tes évènements" action={<Link to="/tournois?statut=mine" className="btn btn-primary btn-sm">Voir mes tournois</Link>}>
        Le classement final de tes tournois apparaîtra ici dès la publication des résultats.
      </Empty>
    );
  }
  return (
    <>
      {events.length > 1 && (
        <select className="input" value={current.slug} onChange={(e) => setParams({ ev: e.target.value }, { replace: true })} aria-label="Choisir l'évènement" style={{ marginBottom: 14 }}>
          {events.map((e) => (
            <option key={e.id} value={e.slug}>
              {e.title} · {fmtDateShort(e.starts_at)}
            </option>
          ))}
        </select>
      )}
      <div className="sectionrow">
        <strong>{current.title}</strong>
        <Link to={`/tournois/${current.slug}`} className="linkbtn">Voir le tournoi</Link>
      </div>
      <p className="small" style={{ marginTop: 0 }}>
        {fmtDateShort(current.starts_at)} · {current.present_count} joueur{current.present_count > 1 ? 's' : ''} présent{current.present_count > 1 ? 's' : ''}
      </p>
      <ErrorBox error={detail.error} onRetry={detail.reload} />
      {detail.loading && <Loading />}
      {detail.data && !results.length && <Empty title="Classement non renseigné">Aucune position enregistrée pour ce tournoi.</Empty>}
      {results.map((r) => (
        <Link className="rankrow" key={r.user_id} to={`/joueurs/${encodeURIComponent(r.gamertag)}`}>
          <div className={`ranknum ${['gold', 'silver', 'bronze'][r.position - 1] || ''}`}>{r.position}</div>
          <Avatar src={r.avatar_url} name={r.gamertag} />
          <div className="rankinfo">
            <b>{r.gamertag}</b>
            <span>{r.is_unclaimed ? 'Profil importé · non réclamé' : "Membre Tekken Côte d'Ivoire"}</span>
          </div>
        </Link>
      ))}
    </>
  );
}

function ExplainModal({ ranking, player, onClose }) {
  const [state, setState] = useState({ loading: true });
  useEffect(() => {
    api
      .get(`/rankings/${ranking.id}/players/${player.user_id}`)
      .then((d) => setState({ entries: d.entries }))
      .catch((error) => setState({ error }));
  }, [ranking.id, player.user_id]);
  return (
    <Modal title={`Points de ${player.gamertag}`} onClose={onClose}>
      <p className="small">
        {ranking.name} · total <b>{player.points} pts</b> · rang {player.rank}
      </p>
      {state.loading && <Loading />}
      <ErrorBox error={state.error} />
      {state.entries?.map((e, i) => (
        <div className="mini" key={i}>
          <div>
            <b>{e.tournament_title || e.detail.title || 'Ajustement manuel'}</b>
            <span className="small">
              {e.detail.category ? `${HOMOLOGATION[e.detail.category]?.label} · ` : ''}
              {e.detail.position ? `Position ${e.detail.position} · ` : ''}
              {e.detail.present_players ? `${e.detail.present_players} présents · ` : ''}
              {e.detail.rule}
              {e.detail.reason ? ` · ${e.detail.reason}` : ''}
              {!e.detail.official_event && ` · ${fmtDateShort(e.starts_at || e.created_at)}`}
            </span>
          </div>
          <b className="mono">{e.points > 0 ? `+${e.points}` : e.points}</b>
        </div>
      ))}
      <div className="row" style={{ marginTop: 14, flexWrap: 'wrap' }}>
        <Link to={`/joueurs/${encodeURIComponent(player.gamertag)}`} className="btn btn-sm" onClick={onClose}>
          Profil du joueur
        </Link>
        {player.startgg_url && (
          <a href={player.startgg_url} target="_blank" rel="noreferrer" className="btn btn-sm btn-ghost">
            Profil start.gg <Icon name="external" size={13} />
          </a>
        )}
      </div>
    </Modal>
  );
}
