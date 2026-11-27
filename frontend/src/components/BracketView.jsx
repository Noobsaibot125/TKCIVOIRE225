import { useEffect, useMemo, useState } from 'react';
import { api } from '../lib/api.js';
import { Link } from 'react-router-dom';
import { Avatar } from './ui.jsx';

const ordinal = (n) => (n === 1 ? '1er' : `${n}e`);

/** Groupe les matchs d'un côté du tableau par tour (colonnes). */
function columns(matches, side) {
  const byRound = new Map();
  for (const m of matches.filter((x) => x.side === side && x.state !== 'skipped' && !(x.key === 'GF2' && x.state === 'pending'))) {
    if (!byRound.has(m.round)) byRound.set(m.round, []);
    byRound.get(m.round).push(m);
  }
  return [...byRound.entries()].sort((a, b) => a[0] - b[0]).map(([round, list]) => ({ round, label: list[0].label, list: list.sort((a, b) => a.index - b.index) }));
}

function Slot({ id, score, won, people, done }) {
  const p = id != null ? people.get(id) : null;
  return (
    <div className={`bm-slot ${won ? 'won' : ''} ${done && !won && p ? 'lost' : ''}`}>
      <span className="bm-seed">{p?.seed ?? ''}</span>
      <span className="bm-name">{p ? p.gamertag : <i>À déterminer</i>}</span>
      <span className="bm-score">{score ?? (done && p ? (won ? 'V' : 'D') : '')}</span>
    </div>
  );
}

function MatchCard({ m, people, onClick }) {
  const clickable = onClick && (m.state === 'open' || (m.state === 'complete' && !m.bye));
  const Tag = clickable ? 'button' : 'div';
  return (
    <Tag
      type={clickable ? 'button' : undefined}
      className={`bm-match ${m.state} ${m.bye ? 'bye' : ''} ${clickable ? 'clickable' : ''}`}
      onClick={clickable ? () => onClick(m) : undefined}
      aria-label={clickable ? `Saisir le score du match ${m.key}` : undefined}
    >
      <Slot id={m.p1} score={m.score1} won={m.winner != null && m.winner === m.p1 && !m.bye} people={people} done={m.state === 'complete' && !m.bye} />
      <Slot id={m.p2} score={m.score2} won={m.winner != null && m.winner === m.p2 && !m.bye} people={people} done={m.state === 'complete' && !m.bye} />
      {m.state === 'open' && <span className="bm-live">{onClick ? 'Saisir' : 'À jouer'}</span>}
    </Tag>
  );
}

function Section({ title, cols, people, onMatch }) {
  if (!cols.length) return null;
  return (
    <div className="bm-section">
      {title && <div className="bm-section-title">{title}</div>}
      <div className="bm-scroll">
        <div className="bm-cols">
          {cols.map((c) => (
            <div className="bm-col" key={c.round}>
              <div className="bm-col-head">{c.label}</div>
              <div className="bm-col-body">
                {c.list.map((m) =>
                  m.bye ? <div key={m.key} className="bm-match ghost" aria-hidden="true" /> : <MatchCard key={m.key} m={m} people={people} onClick={onMatch} />,
                )}
              </div>
            </div>
          ))}
        </div>
      </div>
    </div>
  );
}

/** Classement (final ou provisoire). */
export function Standings({ state, people }) {
  const rr = state.bracket.type === 'round_robin';
  const list = state.standings.filter((s) => rr || s.rank);
  if (!list.length) return null;
  return (
    <div className="bm-standings">
      <div className="bm-section-title">{state.complete ? 'Classement final' : 'Classement provisoire'}</div>
      <div className="table-wrap">
        <table className="table">
          <thead>
            <tr>
              <th>Place</th>
              <th>Joueur</th>
              <th>V</th>
              <th>D</th>
              {rr && <th>Manches</th>}
            </tr>
          </thead>
          <tbody>
            {list.map((s) => {
              const p = people.get(s.id);
              return (
                <tr key={s.id}>
                  <td>
                    <b className={`ranknum sm ${['gold', 'silver', 'bronze'][s.rank - 1] || ''}`}>{ordinal(s.rank)}</b>
                  </td>
                  <td>
                    {p?.is_guest ? (
                      p.gamertag
                    ) : (
                      <Link to={`/joueurs/${encodeURIComponent(p?.gamertag || '')}`} className="row" style={{ gap: 8 }}>
                        <Avatar src={p?.avatar_url} name={p?.gamertag} /> {p?.gamertag}
                      </Link>
                    )}
                  </td>
                  <td>{s.wins}</td>
                  <td>{s.losses}</td>
                  {rr && <td>{s.gamesWon != null ? `${s.gamesWon}-${s.gamesLost}` : '—'}</td>}
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>
    </div>
  );
}

/** Affichage d'un bracket (élimination simple / double, ou poule). onMatch : saisie des scores. */
export default function BracketView({ state, onMatch }) {
  const people = useMemo(() => new Map(state.participants.map((p) => [p.id, p])), [state.participants]);
  if (state.bracket.type === 'round_robin') {
    return (
      <div className="bm">
        <Standings state={state} people={people} />
        <Section title="Matchs de la poule" cols={columns(state.matches, 'RR')} people={people} onMatch={onMatch} />
      </div>
    );
  }
  const double = state.bracket.type === 'double';
  return (
    <div className="bm">
      <Section title={double ? 'Tableau principal (winners)' : null} cols={columns(state.matches, 'W')} people={people} onMatch={onMatch} />
      {double && <Section title="Tableau des perdants (losers)" cols={columns(state.matches, 'L')} people={people} onMatch={onMatch} />}
      {double && <Section title="Grande finale" cols={columns(state.matches, 'GF')} people={people} onMatch={onMatch} />}
      <Standings state={state} people={people} />
    </div>
  );
}

/** Bracket public d'un tournoi (actualisé toutes les 30 s pendant le tournoi). */
export function PublicBracket({ slug, status }) {
  const [state, setState] = useState(null);
  useEffect(() => {
    let stop = false;
    const load = () =>
      api
        .get(`/tournaments/${slug}/bracket`)
        .then((d) => !stop && setState(d))
        .catch(() => {});
    load();
    const timer = status === 'underway' ? setInterval(load, 30000) : null;
    return () => {
      stop = true;
      if (timer) clearInterval(timer);
    };
  }, [slug, status]);
  if (!state) return null;
  if (state.bracket.status === 'setup') {
    return (
      <div className="panel">
        <div className="paneltitle">Participants ({state.participants.length})</div>
        <p className="small" style={{ marginTop: 0 }}>Le bracket ({state.bracket.type_label.toLowerCase()}) sera publié au lancement du tournoi.</p>
        <div className="row" style={{ gap: 6 }}>
          {state.participants.map((p) => (
            <span key={p.id} className="pill grey">{p.gamertag}</span>
          ))}
        </div>
      </div>
    );
  }
  return (
    <div className="panel bm-public">
      <div className="between" style={{ marginBottom: 10 }}>
        <div className="paneltitle" style={{ margin: 0 }}>
          Bracket · {state.bracket.type_label}
        </div>
        {state.bracket.status === 'underway' ? <span className="tag tag-live"><span className="live-dot">En direct</span></span> : <span className="tag tag-completed">Terminé</span>}
      </div>
      <BracketView state={state} />
    </div>
  );
}
