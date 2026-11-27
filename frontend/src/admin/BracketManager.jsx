import { useEffect, useState } from 'react';
import { api } from '../lib/api.js';
import Icon from '../components/Icon.jsx';
import BracketView from '../components/BracketView.jsx';
import { Empty, ErrorBox, Field, Loading, Modal, Switch, useToast } from '../components/ui.jsx';

const FORMATS = [
  { v: 'double', t: 'Double élimination', d: 'Le format des tournois Tekken : il faut perdre deux fois pour être éliminé. Tableau winners + losers + grande finale.' },
  { v: 'single', t: 'Élimination simple', d: 'Une défaite et c’est fini. Rapide, idéal pour beaucoup de joueurs ou peu de temps.' },
  { v: 'round_robin', t: 'Poule (round robin)', d: 'Chaque joueur affronte tous les autres. Classement aux victoires puis à la différence de manches.' },
];

/** Bracket d'un tournoi créé sur la plateforme : format, participants, scores, résultats. */
export default function BracketManager({ t, onChange }) {
  const toast = useToast();
  const [state, setState] = useState(null);
  const [error, setError] = useState(null);
  const [busy, setBusy] = useState(false);
  const [match, setMatch] = useState(null);

  const load = () =>
    api
      .get(`/admin/tournaments/${t.id}/bracket`)
      .then(setState)
      .catch(setError);
  useEffect(() => {
    load();
  }, [t.id]); // eslint-disable-line react-hooks/exhaustive-deps

  const act = async (fn, okMsg) => {
    setBusy(true);
    setError(null);
    try {
      const r = await fn();
      if (r) setState(r);
      if (okMsg) toast(okMsg);
      return r;
    } catch (e) {
      setError(e);
      return null;
    } finally {
      setBusy(false);
    }
  };

  if (!state && !error) return <Loading />;
  if (!state) return <ErrorBox error={error} onRetry={load} />;
  if (state.source !== 'manual') {
    return <div className="alert info">Ce tournoi est géré sur {state.source === 'startgg' ? 'start.gg' : 'Challonge'} : le bracket et les scores se font là-bas, puis les résultats sont récupérés automatiquement.</div>;
  }
  const base = `/admin/tournaments/${t.id}/bracket`;

  if (!state.bracket) return <CreateBracket t={t} state={state} busy={busy} error={error} onCreate={(body) => act(() => api.post(base, body), 'Bracket créé.')} />;

  const b = state.bracket;
  return (
    <div className="stack">
      <div className="card bm-head">
        <div>
          <div className="eyebrow">{b.type_label}</div>
          <h3 style={{ margin: '4px 0' }}>
            {b.status === 'setup' ? 'Préparation du bracket' : b.status === 'underway' ? 'Tournoi en cours' : 'Bracket terminé'}
          </h3>
          <p className="small" style={{ margin: 0 }}>
            {b.status === 'setup' && 'Ajoute les joueurs, règle les têtes de série puis lance le tournoi. Le bracket est visible publiquement dès le lancement.'}
            {b.status === 'underway' && 'Clique sur un match pour saisir le score. Un score peut être corrigé : les matchs qui en dépendaient sont alors rejoués.'}
            {b.status === 'complete' && (state.results_published_at ? 'Résultats publiés : les points du classement sont attribués.' : 'Tous les matchs sont joués. Publie les résultats pour attribuer les points du classement.')}
          </p>
        </div>
        <div className="row">
          {b.status === 'setup' && (
            <button className="btn btn-primary" disabled={busy || state.participants.length < 2} onClick={() => act(() => api.post(`${base}/start`), 'Tournoi lancé : le bracket est en ligne.').then(onChange)}>
              <Icon name="swords" size={14} /> Lancer le tournoi
            </button>
          )}
          {b.status === 'complete' && !state.results_published_at && (
            <button className="btn btn-primary" disabled={busy} onClick={() => act(() => api.post(`${base}/publish`), 'Résultats publiés.').then(onChange)}>
              <Icon name="crown" size={14} /> Publier les résultats
            </button>
          )}
          {b.status !== 'setup' && !state.results_published_at && (
            <button
              className="btn btn-sm btn-ghost"
              disabled={busy}
              onClick={() => window.confirm('Réinitialiser le bracket ? Tous les scores saisis seront effacés.') && act(() => api.post(`${base}/reset`, {}), 'Bracket réinitialisé.')}
            >
              Réinitialiser
            </button>
          )}
          {b.status === 'setup' && (
            <button
              className="btn btn-sm btn-ghost"
              disabled={busy}
              onClick={() => window.confirm('Supprimer ce bracket ?') && act(() => api.post(`${base}/reset`, { remove: true }), 'Bracket supprimé.')}
            >
              Supprimer
            </button>
          )}
        </div>
      </div>
      <ErrorBox error={error} />

      {b.status === 'setup' && <Setup state={state} base={base} act={act} busy={busy} />}

      {state.matches.length > 0 && (
        <div className="card">
          <h3>{b.status === 'setup' ? 'Aperçu du bracket' : 'Bracket'}</h3>
          <BracketView state={state} onMatch={b.status === 'setup' || state.results_published_at ? undefined : setMatch} />
        </div>
      )}

      {match && (
        <ScoreModal
          m={match}
          people={new Map(state.participants.map((p) => [p.id, p]))}
          onClose={() => setMatch(null)}
          onSave={async (body) => {
            const r = await act(() => api.put(`${base}/matches/${match.key}`, body), 'Score enregistré.');
            if (r) setMatch(null);
          }}
          onClear={async () => {
            const r = await act(() => api.del(`${base}/matches/${match.key}`), 'Score effacé.');
            if (r) setMatch(null);
          }}
          busy={busy}
        />
      )}
    </div>
  );
}

function FormatChoice({ value, onChange }) {
  return (
    <div className="vis-choice bm-formats" role="radiogroup" aria-label="Format du bracket">
      {FORMATS.map((o) => (
        <label key={o.v} className={`vis-option ${value === o.v ? 'on' : ''}`}>
          <input type="radio" name="bracket-type" value={o.v} checked={value === o.v} onChange={() => onChange(o.v)} />
          <b>{o.t}</b>
          <span>{o.d}</span>
        </label>
      ))}
    </div>
  );
}

function CreateBracket({ t, state, busy, error, onCreate }) {
  const [type, setType] = useState('double');
  const [reset, setReset] = useState(true);
  const [onlyPresent, setOnlyPresent] = useState(false);
  const blocked = ['draft', 'cancelled', 'completed'].includes(t.status);
  const present = state.candidates.filter((c) => c.attendance === 'present').length;
  return (
    <div className="card stack">
      <div>
        <h3 style={{ marginBottom: 4 }}>Créer le bracket</h3>
        <p className="small" style={{ margin: 0 }}>
          Gère tout le tournoi ici, sans start.gg ni Challonge : participants, têtes de série, scores en direct, classement final et points du ranking.
        </p>
      </div>
      {blocked && <div className="alert warn">Publie d'abord le tournoi (onglet Aperçu → « Publier / ouvrir les inscriptions »).</div>}
      <FormatChoice value={type} onChange={setType} />
      {type === 'double' && <Switch label="Revanche possible en grande finale" help="Si le joueur venu du tableau des perdants gagne la finale, un 2e match décide du titre." checked={reset} onChange={setReset} />}
      <Switch
        label="Seulement les joueurs présents au check-in"
        help={`${state.candidates.length} inscrit(s) confirmé(s), dont ${present} présent(s). Tu pourras ajouter ou retirer des joueurs ensuite.`}
        checked={onlyPresent}
        onChange={setOnlyPresent}
      />
      <ErrorBox error={error} />
      <div>
        <button className="btn btn-primary" disabled={busy || blocked} onClick={() => onCreate({ type, grand_final_reset: reset, only_present: onlyPresent })}>
          Créer le bracket
        </button>
        <p className="note">Têtes de série proposées selon les points de la saison en cours, puis l'ordre d'inscription.</p>
      </div>
    </div>
  );
}

function Setup({ state, base, act, busy }) {
  const ids = state.participants.map((p) => p.id);
  const move = (i, d) => {
    const next = [...ids];
    [next[i], next[i + d]] = [next[i + d], next[i]];
    act(() => api.put(`${base}/participants`, { user_ids: next }));
  };
  const shuffle = () => {
    const next = [...ids];
    for (let i = next.length - 1; i > 0; i--) {
      const j = Math.floor(Math.random() * (i + 1));
      [next[i], next[j]] = [next[j], next[i]];
    }
    act(() => api.put(`${base}/participants`, { user_ids: next }), 'Têtes de série mélangées.');
  };
  return (
    <div className="bm-setup">
      <div className="card">
        <h3>Format</h3>
        <FormatChoice value={state.bracket.type} onChange={(v) => act(() => api.put(`${base}/settings`, { type: v, grand_final_reset: state.bracket.grand_final_reset }))} />
        {state.bracket.type === 'double' && (
          <Switch
            label="Revanche possible en grande finale"
            checked={state.bracket.grand_final_reset}
            onChange={(v) => act(() => api.put(`${base}/settings`, { type: 'double', grand_final_reset: v }))}
          />
        )}
      </div>

      <div className="card">
        <div className="between" style={{ marginBottom: 8 }}>
          <h3 style={{ margin: 0 }}>Participants ({state.participants.length})</h3>
          <button className="btn btn-sm" onClick={shuffle} disabled={busy || ids.length < 2}>
            Mélanger
          </button>
        </div>
        {!state.participants.length && <Empty title="Aucun participant">Ajoute des joueurs inscrits ou des invités ci-dessous.</Empty>}
        <ol className="bm-seeds">
          {state.participants.map((p, i) => (
            <li key={p.id}>
              <span className="bm-seed-num">{p.seed}</span>
              <span className="bm-seed-name">
                {p.gamertag} {p.is_guest && <span className="tag tag-soft">invité</span>}
              </span>
              <span className="row" style={{ gap: 4 }}>
                <button className="iconbtn" onClick={() => move(i, -1)} disabled={busy || i === 0} aria-label={`Monter ${p.gamertag}`}>
                  ▲
                </button>
                <button className="iconbtn" onClick={() => move(i, 1)} disabled={busy || i === ids.length - 1} aria-label={`Descendre ${p.gamertag}`}>
                  ▼
                </button>
                <button className="iconbtn danger" onClick={() => act(() => api.del(`${base}/participants/${p.id}`))} disabled={busy} aria-label={`Retirer ${p.gamertag}`}>
                  <Icon name="x" size={14} />
                </button>
              </span>
            </li>
          ))}
        </ol>

        <AddParticipants state={state} base={base} act={act} busy={busy} />
      </div>
    </div>
  );
}

/** Ajout de participants : tous les inscrits d'un coup, une sélection, un membre du site, ou un joueur sans compte. */
function AddParticipants({ state, base, act, busy }) {
  const [picked, setPicked] = useState(() => new Set());
  const [q, setQ] = useState('');
  const [found, setFound] = useState([]);
  const [guest, setGuest] = useState('');
  const regs = state.candidates;

  // Recherche de membres (pseudo), avec un petit délai pendant la saisie
  useEffect(() => {
    const term = q.trim();
    if (!term) return setFound([]);
    const timer = setTimeout(() => {
      api.get(`${base}/members?q=${encodeURIComponent(term)}`).then((d) => setFound(d.members)).catch(() => setFound([]));
    }, 250);
    return () => clearTimeout(timer);
  }, [q, base]);

  const addIds = async (ids, msg) => {
    const r = await act(() => api.post(`${base}/participants`, { user_ids: ids }), msg);
    if (r) setPicked(new Set());
    return r;
  };
  const toggle = (id) =>
    setPicked((s) => {
      const n = new Set(s);
      if (n.has(id)) n.delete(id);
      else n.add(id);
      return n;
    });
  const allPicked = regs.length > 0 && regs.every((r) => picked.has(r.user_id));

  return (
    <div className="bm-add">
      <div className="paneltitle" style={{ marginTop: 16 }}>Ajouter des participants</div>

      <div className="bm-add-block">
        <div className="between">
          <b>Inscrits au tournoi ({regs.length})</b>
          {regs.length > 0 && (
            <button className="btn btn-sm btn-primary" disabled={busy} onClick={() => addIds(regs.map((r) => r.user_id), `${regs.length} inscrit(s) ajouté(s).`)}>
              <Icon name="users" size={13} /> Ajouter tous les inscrits
            </button>
          )}
        </div>
        {regs.length === 0 ? (
          <p className="small" style={{ margin: '6px 0 0' }}>Tous les inscrits sont déjà dans le bracket.</p>
        ) : (
          <>
            <label className="checkrow" style={{ margin: '10px 0 6px' }}>
              <input type="checkbox" checked={allPicked} onChange={() => setPicked(allPicked ? new Set() : new Set(regs.map((r) => r.user_id)))} />
              <span>Tout sélectionner</span>
            </label>
            <div className="bm-pick-list">
              {regs.map((r) => (
                <label key={r.user_id} className={`bm-pick-item ${picked.has(r.user_id) ? 'on' : ''}`}>
                  <input type="checkbox" checked={picked.has(r.user_id)} onChange={() => toggle(r.user_id)} />
                  <span>{r.gamertag}</span>
                  {r.attendance === 'present' && <span className="tag tag-soft">présent</span>}
                </label>
              ))}
            </div>
            <button className="btn btn-sm" style={{ marginTop: 8 }} disabled={busy || !picked.size} onClick={() => addIds([...picked], `${picked.size} joueur(s) ajouté(s).`)}>
              Ajouter la sélection ({picked.size})
            </button>
          </>
        )}
      </div>

      <div className="bm-add-block">
        <b>Membre du site</b>
        <p className="small" style={{ margin: '4px 0 8px' }}>Un joueur qui a un compte mais ne s'est pas inscrit : cherche son pseudo, il sera inscrit au tournoi.</p>
        <input className="input" value={q} onChange={(e) => setQ(e.target.value)} placeholder="Rechercher un pseudo…" aria-label="Rechercher un membre" maxLength={40} />
        {found.length > 0 && (
          <div className="bm-found">
            {found.map((m) => (
              <button
                key={m.user_id}
                type="button"
                className="bm-found-item"
                disabled={busy}
                onClick={async () => {
                  const r = await addIds([m.user_id], `${m.gamertag} ajouté.`);
                  if (r) setQ('');
                }}
              >
                <span>{m.gamertag}</span>
                {m.city && <span className="small">{m.city}</span>}
                <Icon name="plus" size={13} />
              </button>
            ))}
          </div>
        )}
        {q.trim() && !found.length && <p className="small" style={{ margin: '6px 0 0' }}>Aucun membre trouvé avec ce pseudo.</p>}
      </div>

      <form
        className="bm-add-block"
        onSubmit={async (e) => {
          e.preventDefault();
          const r = await act(() => api.post(`${base}/participants`, { gamertag: guest.trim() }), `${guest.trim()} ajouté.`);
          if (r) setGuest('');
        }}
      >
        <b>Joueur sans compte</b>
        <p className="small" style={{ margin: '4px 0 8px' }}>Il est ajouté comme invité ; il pourra récupérer ses résultats plus tard en créant son compte.</p>
        <div className="row" style={{ flexWrap: 'nowrap' }}>
          <input className="input" value={guest} onChange={(e) => setGuest(e.target.value)} placeholder="Pseudo du joueur" aria-label="Pseudo du joueur sans compte" maxLength={40} />
          <button className="btn" disabled={busy || guest.trim().length < 2}>Ajouter</button>
        </div>
      </form>
    </div>
  );
}

function ScoreModal({ m, people, onClose, onSave, onClear, busy }) {
  const p1 = people.get(m.p1);
  const p2 = people.get(m.p2);
  const [s1, setS1] = useState(m.score1 ?? '');
  const [s2, setS2] = useState(m.score2 ?? '');
  const [winner, setWinner] = useState(m.winner ?? null);
  const num = (v) => (v === '' ? null : Math.max(0, Math.min(99, Number(v))));
  // Le vainqueur suit le score dès qu'il est différent
  useEffect(() => {
    const a = num(s1);
    const b = num(s2);
    if (a != null && b != null && a !== b) setWinner(a > b ? m.p1 : m.p2);
  }, [s1, s2]); // eslint-disable-line react-hooks/exhaustive-deps

  return (
    <Modal title={`${m.label} · match ${m.key}`} onClose={onClose}>
      <div className="bm-score-grid">
        {[
          { p: p1, id: m.p1, v: s1, set: setS1 },
          { p: p2, id: m.p2, v: s2, set: setS2 },
        ].map((x) => (
          <div key={x.id} className={`bm-score-row ${winner === x.id ? 'on' : ''}`}>
            <button type="button" className="bm-pick" onClick={() => setWinner(x.id)} aria-pressed={winner === x.id}>
              <span className="bm-seed">{x.p?.seed}</span> {x.p?.gamertag}
              {winner === x.id && <span className="tag tag-live">Vainqueur</span>}
            </button>
            <input className="input bm-score-input" type="number" inputMode="numeric" min={0} max={99} value={x.v} onChange={(e) => x.set(e.target.value)} aria-label={`Score de ${x.p?.gamertag}`} />
          </div>
        ))}
      </div>
      <p className="note">Score en manches (ex. 3-1). Sans score (forfait), choisis simplement le vainqueur.</p>
      <div className="row" style={{ marginTop: 12 }}>
        <button className="btn btn-primary" disabled={busy || winner == null} onClick={() => onSave({ winner_id: winner, score1: num(s1), score2: num(s2) })}>
          Enregistrer
        </button>
        {m.state === 'complete' && (
          <button className="btn btn-ghost" disabled={busy} onClick={onClear}>
            Effacer le score
          </button>
        )}
      </div>
    </Modal>
  );
}
