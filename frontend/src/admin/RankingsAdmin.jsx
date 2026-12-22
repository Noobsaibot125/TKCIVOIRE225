import { useState } from 'react';
import { api } from '../lib/api.js';
import { useFetch, useDocumentTitle } from '../lib/hooks.js';
import { fmtDateTime, HOMOLOGATION, RANKING_TYPES } from '../lib/format.js';
import { AdminHead } from './AdminLayout.jsx';
import HomologationModal from './HomologationModal.jsx';
import Icon from '../components/Icon.jsx';
import { DemoBadge, Empty, ErrorBox, Field, Loading, Modal, Switch, useToast } from '../components/ui.jsx';

const STATUS = { draft: 'Brouillon (non visible)', active: 'Actif', closed: 'Clos (figé)' };
const EMPTY_RULE = { points_by_position: [], default_points: 0, participation_points: 0, require_verified_attendance: true, min_present_players: 0 };

/** Saisons, circuits, classement général et barèmes configurables. */
export default function RankingsAdmin() {
  useDocumentTitle('Saisons & barèmes');
  const toast = useToast();
  const { data, loading, error, reload } = useFetch('/admin/rankings');
  const [season, setSeason] = useState(null);
  const [rule, setRule] = useState(null);
  const [entries, setEntries] = useState(null);
  const [countriesOpen, setCountriesOpen] = useState(false);
  const [homologOpen, setHomologOpen] = useState(false);

  const saveSeason = async () => {
    try {
      if (season.id) await api.put(`/admin/rankings/${season.id}`, season);
      else await api.post('/admin/rankings', season);
      toast('Classement enregistré.');
      setSeason(null);
      reload();
    } catch (e) {
      toast(e.message, 'error');
    }
  };
  const saveRule = async () => {
    try {
      const r = await api.put(`/admin/rankings/${rule.season.id}/rule`, { name: rule.name, config: rule.config, recompute: rule.recompute });
      toast(`Barème enregistré${r.recomputed ? ` · ${r.recomputed} tournoi(s) recalculé(s)` : ''}.`);
      setRule(null);
      reload();
    } catch (e) {
      toast(e.message, 'error');
    }
  };
  const openEntries = async (s) => setEntries({ s, ...(await api.get(`/admin/rankings/${s.id}/entries`)) });

  return (
    <>
      <AdminHead
        title="Saisons & barèmes"
        sub="Aucun barème chiffré n'est imposé : chaque classement a sa propre règle, modifiable et historisée."
        actions={
          <div className="row" style={{ gap: 8, flexWrap: 'wrap' }}>
            <button className="btn btn-sm" onClick={() => setHomologOpen(true)}>Homologation (Ranking Ivoire)</button>
            <button className="btn btn-sm" onClick={() => setCountriesOpen(true)}>Pays (Côte d'Ivoire)</button>
            <button className="btn btn-primary" onClick={() => setSeason({ name: '', type: 'season', description: '', starts_on: '', ends_on: '', status: 'draft' })}><Icon name="plus" size={14} /> Nouveau classement</button>
          </div>
        }
      />
      <ErrorBox error={error} onRetry={reload} />
      {loading && <Loading />}
      {data && !data.rankings.length && <Empty title="Aucun classement">Crée un classement général, une saison ou un circuit.</Empty>}
      <div className="stack">
        {data?.rankings.map((s) => (
          <section className="card" key={s.id}>
            <div className="between" style={{ flexWrap: 'wrap' }}>
              <div>
                <b style={{ fontSize: 16 }}>{s.name}</b> <DemoBadge show={s.is_demo} />
                <div className="small">{RANKING_TYPES[s.type]} · {STATUS[s.status]} · {s.tournaments} tournoi(s) · {s.players} joueur(s) classé(s)</div>
              </div>
              <div className="row" style={{ gap: 6 }}>
                <button className="btn btn-sm" onClick={() => setSeason({ ...s, starts_on: s.starts_on?.slice?.(0, 10) || '', ends_on: s.ends_on?.slice?.(0, 10) || '' })}>Modifier</button>
                <button className="btn btn-sm" onClick={() => setRule({ season: s, name: s.rule?.name || `Barème ${s.name}`, config: s.rule?.config || EMPTY_RULE, recompute: s.type === 'ivoire', cat: s.type === 'ivoire' ? 'mineur' : null })}>Barème</button>
                <button className="btn btn-sm btn-ghost" onClick={() => openEntries(s)}>Points & ajustements</button>
              </div>
            </div>
            <div className="small" style={{ marginTop: 10 }}>
              {s.rule ? (
                <>
                  Barème actif : <b>{s.rule.name}</b> —{' '}
                  {s.rule.config.categories
                    ? ['mineur', 'standard', 'majeur'].map((k) => `${HOMOLOGATION[k].label} (${(s.rule.config.categories[k] || []).map((p) => p.points).join('/')})`).join(' · ')
                    : tiersText(s.rule.config.points_by_position)} · autres classés : {s.rule.config.default_points} · participation : {s.rule.config.participation_points}
                  {s.rule.config.require_verified_attendance ? ' · présence vérifiée requise' : ''}
                  {s.rule.config.min_present_players ? ` · min. ${s.rule.config.min_present_players} présents` : ''}
                </>
              ) : (
                <span style={{ color: '#f1c77d' }}>Aucun barème : les points de ce classement ne seront pas calculés (décision de l'organisation requise).</span>
              )}
            </div>
          </section>
        ))}
      </div>

      {season && (
        <Modal title={season.id ? 'Modifier le classement' : 'Nouveau classement'} onClose={() => setSeason(null)}>
          <Field label="Nom" id="s-name"><input id="s-name" className="input" value={season.name} onChange={(e) => setSeason({ ...season, name: e.target.value })} /></Field>
          <Field label="Type" id="s-type">
            <select id="s-type" className="input" value={season.type} disabled={season.type === 'ivoire'} onChange={(e) => setSeason({ ...season, type: e.target.value })}>
              {Object.entries(RANKING_TYPES).filter(([k]) => k !== 'ivoire' || season.type === 'ivoire').map(([k, v]) => <option key={k} value={k}>{v}</option>)}
            </select>
          </Field>
          <Field label="Statut" id="s-status">
            <select id="s-status" className="input" value={season.status} onChange={(e) => setSeason({ ...season, status: e.target.value })}>
              {Object.entries(STATUS).map(([k, v]) => <option key={k} value={k}>{v}</option>)}
            </select>
          </Field>
          <div className="form-grid">
            <Field label="Début" id="s-from"><input id="s-from" type="date" className="input" value={season.starts_on || ''} onChange={(e) => setSeason({ ...season, starts_on: e.target.value })} /></Field>
            <Field label="Fin" id="s-to"><input id="s-to" type="date" className="input" value={season.ends_on || ''} onChange={(e) => setSeason({ ...season, ends_on: e.target.value })} /></Field>
          </div>
          <Field label="Description" id="s-desc"><textarea id="s-desc" className="input" rows={3} value={season.description || ''} onChange={(e) => setSeason({ ...season, description: e.target.value })} /></Field>
          <div className="row" style={{ marginTop: 16 }}>
            <button className="btn btn-primary" onClick={saveSeason}>Enregistrer</button>
          </div>
        </Modal>
      )}

      {rule && (
        <Modal title={`Barème · ${rule.season.name}`} onClose={() => setRule(null)}>
          <Field label="Nom du barème" id="r-name"><input id="r-name" className="input" value={rule.name} onChange={(e) => setRule({ ...rule, name: e.target.value })} /></Field>
          <div className="label-strong" style={{ marginTop: 14 }}>Points par position finale</div>
          {rule.cat && (
            <div className="tabs" role="tablist" aria-label="Catégorie de tournoi">
              {['mineur', 'standard', 'majeur'].map((k) => (
                <button key={k} type="button" role="tab" aria-selected={rule.cat === k} className={`tab ${rule.cat === k ? 'on' : ''}`} onClick={() => setRule({ ...rule, cat: k })}>{HOMOLOGATION[k].label}</button>
              ))}
            </div>
          )}
          {tiersOf(rule).map((p, i) => (
            <div className="row" key={i} style={{ marginTop: 8 }}>
              <span className="small">De</span>
              <input className="input" style={{ width: 70 }} type="number" min={1} value={p.from} onChange={(e) => setTier(rule, setRule, i, 'from', e.target.value)} aria-label="Position de" />
              <span className="small">à</span>
              <input className="input" style={{ width: 70 }} type="number" min={1} value={p.to} onChange={(e) => setTier(rule, setRule, i, 'to', e.target.value)} aria-label="Position à" />
              <input className="input" style={{ width: 90 }} type="number" value={p.points} onChange={(e) => setTier(rule, setRule, i, 'points', e.target.value)} aria-label="Points" />
              <span className="small">pts</span>
              <button className="btn btn-sm btn-danger" onClick={() => setRule(withTiers(rule, tiersOf(rule).filter((_, j) => j !== i)))} aria-label="Supprimer la tranche"><Icon name="x" size={12} /></button>
            </div>
          ))}
          <button className="btn btn-sm" style={{ marginTop: 8 }} onClick={() => {
            const last = tiersOf(rule).at(-1);
            const from = last ? last.to + 1 : 1;
            setRule(withTiers(rule, [...tiersOf(rule), { from, to: from, points: 0 }]));
          }}><Icon name="plus" size={12} /> Ajouter une tranche</button>
          <div className="form-grid">
            <Field label="Autres positions classées" id="r-def"><input id="r-def" className="input" type="number" value={rule.config.default_points} onChange={(e) => setRule({ ...rule, config: { ...rule.config, default_points: Number(e.target.value) } })} /></Field>
            <Field label="Participation (présent non classé)" id="r-part"><input id="r-part" className="input" type="number" value={rule.config.participation_points} onChange={(e) => setRule({ ...rule, config: { ...rule.config, participation_points: Number(e.target.value) } })} /></Field>
            <Field label="Minimum de joueurs présents" id="r-min" help="En dessous, le tournoi ne rapporte aucun point."><input id="r-min" className="input" type="number" min={0} value={rule.config.min_present_players} onChange={(e) => setRule({ ...rule, config: { ...rule.config, min_present_players: Number(e.target.value) } })} /></Field>
          </div>
          <Switch label="Présence vérifiée obligatoire" help="Recommandé : un joueur non pointé présent ne marque aucun point." checked={rule.config.require_verified_attendance} onChange={(v) => setRule({ ...rule, config: { ...rule.config, require_verified_attendance: v } })} />
          <Switch label="Recalculer les tournois déjà publiés" checked={rule.recompute} onChange={(v) => setRule({ ...rule, recompute: v })} />
          <div className="row" style={{ marginTop: 16 }}>
            <button className="btn btn-primary" onClick={saveRule}>Enregistrer le barème</button>
          </div>
        </Modal>
      )}

      {entries && <EntriesModal data={entries} onClose={() => setEntries(null)} reload={() => openEntries(entries.s)} />}
      {countriesOpen && <CountriesModal onClose={() => setCountriesOpen(false)} />}
      {homologOpen && <HomologationModal onClose={() => { setHomologOpen(false); reload(); }} />}
    </>
  );
}

const tiersText = (l) => l.map((p) => `${p.from === p.to ? p.from : `${p.from}-${p.to}`}e : ${p.points}`).join(' · ') || 'aucune tranche';

// Ranking Ivoire : on modifie le barème de la catégorie choisie ; sinon le barème unique du classement
const tiersOf = (rule) => (rule.cat ? rule.config.categories?.[rule.cat] || [] : rule.config.points_by_position);
const withTiers = (rule, list) => ({
  ...rule,
  config: rule.cat ? { ...rule.config, categories: { ...rule.config.categories, [rule.cat]: list } } : { ...rule.config, points_by_position: list },
});

function setTier(rule, setRule, i, k, v) {
  setRule(withTiers(rule, tiersOf(rule).map((p, j) => (j === i ? { ...p, [k]: Number(v) } : p))));
}

function EntriesModal({ data, onClose, reload }) {
  const toast = useToast();
  const [adj, setAdj] = useState({ q: '', player: null, points: '', reason: '' });
  const [players, setPlayers] = useState([]);
  const search = async (q) => {
    setAdj({ ...adj, q, player: null });
    if (q.length > 1) setPlayers((await api.get(`/admin/players?q=${encodeURIComponent(q)}`)).players);
  };
  const add = async () => {
    try {
      await api.post(`/admin/rankings/${data.s.id}/adjustments`, { user_id: adj.player.id, points: Number(adj.points), reason: adj.reason });
      toast('Ajustement enregistré (journalisé).');
      setAdj({ q: '', player: null, points: '', reason: '' });
      reload();
    } catch (e) {
      toast(e.message, 'error');
    }
  };
  const remove = async (e) => {
    if (!window.confirm('Supprimer cet ajustement ?')) return;
    await api.del(`/admin/rankings/${data.s.id}/adjustments/${e.id}`);
    reload();
  };
  return (
    <Modal title={`Points · ${data.s.name}`} onClose={onClose}>
      <div className="panel">
        <div className="paneltitle">Ajustement manuel (correction)</div>
        <input className="input" placeholder="Rechercher un joueur…" value={adj.player ? adj.player.gamertag : adj.q} onChange={(e) => search(e.target.value)} aria-label="Joueur" />
        {!adj.player && players.length > 0 && adj.q.length > 1 && (
          <div className="stack" style={{ gap: 4, marginTop: 6 }}>
            {players.map((p) => <button key={p.id} className="btn btn-sm btn-ghost" onClick={() => setAdj({ ...adj, player: p })}>{p.gamertag}</button>)}
          </div>
        )}
        <div className="row" style={{ marginTop: 8 }}>
          <input className="input" style={{ width: 110 }} type="number" placeholder="± points" value={adj.points} onChange={(e) => setAdj({ ...adj, points: e.target.value })} aria-label="Points" />
          <input className="input" style={{ flex: 1 }} placeholder="Motif (obligatoire)" value={adj.reason} onChange={(e) => setAdj({ ...adj, reason: e.target.value })} aria-label="Motif" />
        </div>
        <button className="btn btn-sm btn-primary" style={{ marginTop: 8 }} disabled={!adj.player || !Number(adj.points) || adj.reason.length < 3} onClick={add}>Ajouter</button>
      </div>
      <div style={{ marginTop: 12 }}>
        {!data.entries.length && <p className="small">Aucun point attribué.</p>}
        {data.entries.map((e) => (
          <div className="mini" key={e.id}>
            <div>
              <b>{e.gamertag} · {e.points > 0 ? '+' : ''}{e.points} pts</b>
              <span className="small">{e.tournament_title || e.detail.title || 'Hors tournoi'} · {e.detail.rule}{e.detail.reason ? ` · ${e.detail.reason}` : ''} · {fmtDateTime(e.created_at)}{e.created_by_gamertag ? ` · ${e.created_by_gamertag}` : ''}</span>
            </div>
            {e.source === 'manual_adjustment' && <button className="btn btn-sm btn-danger" onClick={() => remove(e)}>Supprimer</button>}
          </div>
        ))}
      </div>
    </Modal>
  );
}

const NAT_LABELS = { auto: 'Auto', include: 'Inclus', exclude: 'Exclu' };

function CountriesModal({ onClose }) {
  const toast = useToast();
  const { data, loading, error, reload } = useFetch('/admin/rankings/countries');
  const [refreshing, setRefreshing] = useState(false);

  const refresh = async () => {
    setRefreshing(true);
    try {
      const r = await api.post('/admin/rankings/countries/refresh');
      toast(`Pays mis à jour : ${r.ivorian} Côte d'Ivoire, ${r.other} autres pays, ${r.unknown} non renseignés.`);
      reload();
    } catch (e) {
      toast(e.message, 'error');
    } finally {
      setRefreshing(false);
    }
  };

  const toggleUnknown = async (v) => {
    try {
      await api.put('/admin/rankings/countries/options', { include_unknown_country: v });
      toast('Réglage enregistré.');
      reload();
    } catch (e) {
      toast(e.message, 'error');
    }
  };

  const setDecision = async (p, national_ranking) => {
    try {
      await api.patch(`/admin/rankings/countries/${p.user_id}`, { national_ranking });
      toast(`${p.gamertag} : ${NAT_LABELS[national_ranking]}.`);
      reload();
    } catch (e) {
      toast(e.message, 'error');
    }
  };

  const st = data?.stats;
  return (
    <Modal title="Éligibilité au classement (Côte d'Ivoire)" onClose={onClose}>
      <p className="small" style={{ marginTop: 0 }}>
        Seuls les joueurs de Côte d'Ivoire (pays start.gg « Ivory Coast » ou membres inscrits) apparaissent dans les classements.
        Les résultats individuels des tournois restent visibles pour tous.
      </p>
      <ErrorBox error={error} onRetry={reload} />
      {loading && <Loading />}
      {st && (
        <>
          <div className="panel" style={{ marginBottom: 12 }}>
            <div className="between" style={{ flexWrap: 'wrap', gap: 8 }}>
              <div className="small">
                <b>{st.eligible}</b> classé(s) sur {st.ranked} · {st.ivorian} Côte d'Ivoire · {st.foreign_players} autre(s) pays · {st.unknown} sans pays
              </div>
              <button className="btn btn-sm btn-primary" disabled={refreshing} onClick={refresh}>
                {refreshing ? 'Vérification start.gg…' : 'Actualiser depuis start.gg'}
              </button>
            </div>
            <div style={{ marginTop: 10 }}>
              <Switch
                label="Inclure les profils importés sans pays"
                help="Si activé, un joueur importé dont le pays n'est pas renseigné sur start.gg apparaît dans le classement."
                checked={Boolean(data.include_unknown_country)}
                onChange={toggleUnknown}
              />
            </div>
          </div>
          <div className="small" style={{ marginBottom: 6 }}>
            Joueurs hors Côte d'Ivoire, sans pays ou forcés ({data.players.length})
          </div>
          {!data.players.length && <p className="small">Aucun joueur à vérifier.</p>}
          {data.players.map((p) => (
            <div className="mini" key={p.user_id}>
              <div>
                <b>{p.gamertag}</b>{' '}
                <span className={`pill ${p.eligible ? 'green' : 'grey'}`}>{p.eligible ? 'Classé' : 'Exclu'}</span>
                <span className="small">
                  {p.country || 'Pays non renseigné'} · {p.points} pts{p.is_unclaimed ? ' · importé' : ' · membre'}
                </span>
              </div>
              <select
                className="input"
                style={{ width: 110, padding: '4px 8px' }}
                value={p.national_ranking}
                onChange={(e) => setDecision(p, e.target.value)}
                aria-label={`Décision pour ${p.gamertag}`}
              >
                <option value="auto">Auto</option>
                <option value="include">Inclure</option>
                <option value="exclude">Exclure</option>
              </select>
            </div>
          ))}
        </>
      )}
    </Modal>
  );
}
