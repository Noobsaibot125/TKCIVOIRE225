import { useEffect, useState } from 'react';
import { api } from '../lib/api.js';
import { useAuth } from '../lib/auth.jsx';
import { useFetch, useDocumentTitle } from '../lib/hooks.js';
import { fmtDateShort, ROLE_LABELS } from '../lib/format.js';
import { AdminHead } from './AdminLayout.jsx';
import { DemoBadge, ErrorBox, Loading, Modal, Pagination, Switch, useToast } from '../components/ui.jsx';

const PER_PAGE = 30;
const PERM_LABELS = {
  create_tournaments: 'Créer / modifier ses tournois',
  enter_results: 'Saisir et publier les résultats',
  send_notifications: 'Envoyer des notifications',
};

const CLAIM = { pending: ['En attente', 'amber'], approved: ['Validée', 'green'], rejected: ['Refusée', 'red'] };

function Claims() {
  const toast = useToast();
  const { data, loading, error, reload } = useFetch('/admin/imports/claims');
  const decide = async (c, d) => {
    const question = c.target_gamertag
      ? `Rattacher les résultats de « ${c.target_gamertag} » au compte de ${c.claimant} ? Cette fusion est définitive.`
      : `Lier ce profil au compte de ${c.claimant} ? Ses inscriptions et résultats futurs lui seront attribués.`;
    if (d === 'approve' && !window.confirm(question)) return;
    try {
      await api.post(`/admin/imports/claims/${c.id}/${d}`);
      toast(d === 'approve' ? 'Profil rattaché, résultats et points transférés.' : 'Demande refusée.');
      reload();
    } catch (e) {
      toast(e.message, 'error');
    }
  };
  if (loading) return <Loading />;
  if (error) return <ErrorBox error={error} onRetry={reload} />;
  if (!data.claims.length) return <p className="small">Aucune demande de rattachement.</p>;
  return (
    <div className="card table-wrap">
      <table className="table responsive">
        <thead><tr><th>Demandeur</th><th>Profil importé</th><th>Preuve fournie</th><th>Statut</th><th /></tr></thead>
        <tbody>
          {data.claims.map((c) => (
            <tr key={c.id}>
              <td data-label="Demandeur"><b>{c.claimant}</b><div className="small">{c.claimant_email}</div></td>
              <td data-label="Profil importé">
                {c.target_gamertag ? (
                  <>{c.target_gamertag} <span className="small">· {c.target_results} résultat(s) à rattacher</span></>
                ) : (
                  <span className="small">Nouveau lien (aucun résultat importé pour l'instant)</span>
                )}
              </td>
              <td data-label="Preuve" className="small">
                {c.provider === 'startgg' ? 'start.gg' : 'Challonge'} ·{' '}
                {/^https?:/.test(c.profile_ref) ? <a className="linkbtn" href={c.profile_ref} target="_blank" rel="noreferrer">{c.profile_ref}</a> : c.profile_ref}
              </td>
              <td data-label="Statut"><span className={`pill ${CLAIM[c.status][1]}`}>{CLAIM[c.status][0]}</span></td>
              <td className="actions">
                {c.status === 'pending' && (
                  <div className="row" style={{ gap: 4, justifyContent: 'flex-end' }}>
                    <button className="btn btn-sm btn-success" onClick={() => decide(c, 'approve')}>Valider</button>
                    <button className="btn btn-sm btn-danger" onClick={() => decide(c, 'reject')}>Refuser</button>
                  </div>
                )}
              </td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

/** Gestion des joueurs et des rôles (administrateurs uniquement). */
export default function Users() {
  useDocumentTitle('Joueurs & rôles');
  const { user: me } = useAuth();
  const toast = useToast();
  const [q, setQ] = useState('');
  const [role, setRole] = useState('all');
  const [sgFilter, setSgFilter] = useState('all');
  const [view, setView] = useState('comptes');
  const { data, loading, error, reload } = useFetch(
    view === 'reclamations' ? null : `/admin/users?role=${role}&startgg=${view === 'importes' ? 'all' : sgFilter}&imported=${view === 'importes' ? 1 : 0}${q.length > 1 ? `&q=${encodeURIComponent(q)}` : ''}`,
  );
  const [edit, setEdit] = useState(null);
  const [link, setLink] = useState(null);
  // 30 comptes par page ; retour à la page 1 quand l'onglet, la recherche ou le rôle change
  const [page, setPage] = useState(1);
  useEffect(() => setPage(1), [view, q, role, sgFilter]);
  const all = data?.users || [];
  const pages = Math.max(1, Math.ceil(all.length / PER_PAGE));
  const current = Math.min(page, pages);
  const shown = all.slice((current - 1) * PER_PAGE, current * PER_PAGE);

  const save = async () => {
    try {
      await api.patch(`/admin/users/${edit.id}`, { role: edit.role, status: edit.status, permissions: edit.permissions });
      toast('Utilisateur mis à jour (journalisé).');
      setEdit(null);
      reload();
    } catch (e) {
      toast(e.message, 'error');
    }
  };
  const resetLink = async (u) => {
    try {
      setLink({ u, ...(await api.post(`/admin/users/${u.id}/reset-link`)) });
    } catch (e) {
      toast(e.message, 'error');
    }
  };

  return (
    <>
      <AdminHead title="Joueurs & rôles" sub="Comptes gamers et organisateurs, joueurs importés depuis start.gg / Challonge et demandes de rattachement. Seul un administrateur attribue le rôle Administrateur." />
      <div className="tabbar" role="tablist">
        {[['comptes', 'Comptes'], ['importes', 'Joueurs importés'], ['reclamations', 'Réclamations']].map(([k, l]) => (
          <button key={k} role="tab" aria-selected={view === k} className={view === k ? 'on' : ''} onClick={() => setView(k)}>{l}</button>
        ))}
      </div>
      {view === 'reclamations' && <Claims />}
      {view === 'importes' && <p className="small">Profils créés automatiquement à partir des résultats importés. Ils ne peuvent pas se connecter ; un joueur peut les rattacher à son compte (onglet Réclamations).</p>}
      {view !== 'reclamations' && <>
      <div className="filters">
        <input className="input" type="search" placeholder="Gamertag, e-mail…" value={q} onChange={(e) => setQ(e.target.value)} aria-label="Rechercher" />
        <select className="input" style={{ flex: '0 1 200px' }} value={role} onChange={(e) => setRole(e.target.value)} aria-label="Filtrer par rôle">
          <option value="all">Tous les rôles</option>
          {Object.entries(ROLE_LABELS).map(([k, v]) => <option key={k} value={k}>{v}</option>)}
        </select>
        {view === 'comptes' && (
          <select className="input" style={{ flex: '0 1 200px' }} value={sgFilter} onChange={(e) => setSgFilter(e.target.value)} aria-label="Filtrer par liaison start.gg">
            <option value="all">start.gg : tous</option>
            <option value="1">start.gg relié</option>
            <option value="0">start.gg non relié</option>
          </select>
        )}
      </div>
      {view === 'comptes' && data?.users && (
        <p className="small">
          {data.users.length} compte{data.users.length > 1 ? 's' : ''} · <b>{data.users.filter((u) => u.startgg).length}</b> relié{data.users.filter((u) => u.startgg).length > 1 ? 's' : ''} à start.gg
        </p>
      )}
      <ErrorBox error={error} onRetry={reload} />
      {loading && <Loading />}
      {data && (
        <div className="card table-wrap">
          <table className="table responsive">
            <thead><tr><th>Joueur</th><th>E-mail</th><th>Rôle</th><th>start.gg</th><th>Inscriptions</th><th>Appareils</th><th>Dernière connexion</th><th /></tr></thead>
            <tbody>
              {shown.map((u) => (
                <tr key={u.id}>
                  <td data-label="Joueur"><b>{u.gamertag}</b> <DemoBadge show={u.is_demo} />{u.status === 'suspended' && <span className="pill red" style={{ marginLeft: 6 }}>Suspendu</span>}{u.status === 'unclaimed' && <span className="pill grey" style={{ marginLeft: 6 }}>Importé</span>}</td>
                  <td data-label="E-mail" className="small">{u.email}</td>
                  <td data-label="Rôle"><span className={`pill ${u.role === 'admin' ? 'red' : u.role === 'organizer' ? 'amber' : 'grey'}`}>{ROLE_LABELS[u.role]}</span></td>
                  <td data-label="start.gg">
                    {u.startgg ? (
                      u.startgg.url ? (
                        <a className="pill green" href={u.startgg.url} target="_blank" rel="noopener noreferrer" title={u.startgg.name || ''}>✓ Relié{u.startgg.name ? ` · ${u.startgg.name}` : ''}</a>
                      ) : (
                        <span className="pill green">✓ Relié{u.startgg.name ? ` · ${u.startgg.name}` : ''}</span>
                      )
                    ) : (
                      <span className="small">Non relié</span>
                    )}
                  </td>
                  <td data-label="Inscriptions" className="mono">{u.registrations}</td>
                  <td data-label="Appareils" className="mono">{u.devices}</td>
                  <td data-label="Connexion" className="small">{u.last_login_at ? fmtDateShort(u.last_login_at) : '—'}</td>
                  <td className="actions">
                    <div className="row" style={{ gap: 4, justifyContent: 'flex-end' }}>
                      {u.status !== 'unclaimed' && <button className="btn btn-sm" onClick={() => setEdit({ ...u })}>Modifier</button>}
                      {!u.is_demo && u.status !== 'unclaimed' && <button className="btn btn-sm btn-ghost" onClick={() => resetLink(u)}>Lien mot de passe</button>}
                    </div>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
      {data && (
        <p className="small" style={{ marginTop: 8 }}>{all.length} compte{all.length > 1 ? 's' : ''}</p>
      )}
      <Pagination page={current} pages={pages} onChange={setPage} label="Pages des comptes" />
      </>}
      {edit && (
        <Modal title={`Modifier · ${edit.gamertag}`} onClose={() => setEdit(null)}>
          <div className="field">
            <label htmlFor="u-role">Rôle</label>
            <select id="u-role" className="input" value={edit.role} onChange={(e) => setEdit({ ...edit, role: e.target.value })} disabled={edit.id === me.id}>
              {Object.entries(ROLE_LABELS).map(([k, v]) => <option key={k} value={k}>{v}</option>)}
            </select>
          </div>
          {edit.role === 'organizer' && (
            <div className="panel" style={{ marginTop: 14 }}>
              <div className="paneltitle">Périmètre de l'organisateur</div>
              <p className="small">L'accès se limite aux tournois dont il fait partie de l'équipe (onglet « Équipe » du tournoi).</p>
              {Object.entries(PERM_LABELS).map(([k, v]) => (
                <Switch key={k} label={v} checked={Boolean(edit.permissions?.[k])} onChange={(val) => setEdit({ ...edit, permissions: { ...edit.permissions, [k]: val } })} />
              ))}
            </div>
          )}
          <Switch label="Compte suspendu" help="Déconnecte immédiatement toutes ses sessions." checked={edit.status === 'suspended'} disabled={edit.id === me.id} onChange={(v) => setEdit({ ...edit, status: v ? 'suspended' : 'active' })} />
          <div className="row" style={{ marginTop: 16 }}>
            <button className="btn btn-primary" onClick={save}>Enregistrer</button>
            <button className="btn btn-ghost" onClick={() => setEdit(null)}>Annuler</button>
          </div>
        </Modal>
      )}
      {link && (
        <Modal title="Lien de réinitialisation" onClose={() => setLink(null)}>
          <p className="small">Transmets ce lien à {link.u.gamertag} par un canal sûr. Il est valable {link.expires_in_minutes} minutes et utilisable une seule fois.</p>
          <pre className="code">{link.link}</pre>
          <button className="btn btn-sm" onClick={() => navigator.clipboard?.writeText(link.link).then(() => toast('Lien copié.'))}>Copier</button>
        </Modal>
      )}
    </>
  );
}
