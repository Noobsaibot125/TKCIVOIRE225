import { useEffect, useState } from 'react';
import { Link, useNavigate, useSearchParams } from 'react-router-dom';
import { api } from '../lib/api.js';
import { useAuth } from '../lib/auth.jsx';
import { useFetch, useDocumentTitle } from '../lib/hooks.js';
import { fmtDateTime } from '../lib/format.js';
import { AdminHead } from './AdminLayout.jsx';
import Icon from '../components/Icon.jsx';
import SceneImport from './SceneImport.jsx';
import { ErrorBox, Field, Loading, Pill, useToast, PasswordInput } from '../components/ui.jsx';

export const PROVIDERS = { startgg: 'start.gg', challonge: 'Challonge' };

/** Import de tournois start.gg / Challonge (par lien ou depuis le compte de l'organisateur). */
export default function Import() {
  useDocumentTitle('Importer un tournoi');
  const toast = useToast();
  const [params, setParams] = useSearchParams();
  const status = useFetch('/integrations/status');
  const { isAdmin } = useAuth();

  useEffect(() => {
    const r = params.get('startgg');
    if (r === 'ok') toast('Compte start.gg connecté.');
    if (r === 'erreur') toast(params.get('message') || 'Connexion start.gg impossible.', 'error');
    if (r) setParams({}, { replace: true });
  }, [params, setParams, toast]);

  const s = status.data;
  const account = (p) => s?.accounts.find((a) => a.provider === p);

  return (
    <>
      <AdminHead
        title="Importer un tournoi"
        sub="Récupère tes tournois start.gg ou Challonge : ils apparaissent dans « Tournois à venir », et le classement final est importé automatiquement à la fin du tournoi pour alimenter le ranking. Seul l'organisateur d'un tournoi peut l'importer : sur start.gg, l'e-mail de contact du tournoi doit être celui de ton compte."
      />
      <ErrorBox error={status.error} onRetry={status.reload} />
      {status.loading && <Loading />}
      {s && (
        <div className="stack">
          <ByLink status={s} />
          {isAdmin && <SceneImport />}
          {/* Aucune clé ni jeton n'est demandé aux organisateurs : l'import par lien utilise la configuration
              du serveur. Relier un compte est seulement une option pour LISTER ses tournois. */}
          {(s.startgg.oauth || account('startgg')) && <StartggAccount status={s} account={account('startgg')} reload={status.reload} />}
          <details className="card" open={Boolean(account('challonge')) || !s.challonge.link_import}>
            <summary style={{ cursor: 'pointer', fontWeight: 800 }}>
              Option : lister mes tournois Challonge {s.challonge.link_import ? '(facultatif)' : ''}
            </summary>
            <div style={{ marginTop: 12 }}>
              <ChallongeAccount status={s} account={account('challonge')} reload={status.reload} />
            </div>
          </details>
          <div className="panel">
            <div className="paneltitle">Comment ça marche ?</div>
            <p>
              1. Importe le tournoi (lien ou liste de tes tournois) : il est publié sur l'application avec un bouton d'inscription vers start.gg / Challonge.{'\n'}
              2. Toutes les 15 minutes, l'application vérifie la date et le nombre d'inscrits.{'\n'}
              3. Dès que le tournoi est terminé, le classement final est récupéré : les joueurs sont ajoutés (ou reconnus s'ils ont lié leur compte), et leurs points sont ajoutés au classement de l'année.
            </p>
          </div>
        </div>
      )}
    </>
  );
}

function ByLink({ status }) {
  const { isAdmin } = useAuth();
  const toast = useToast();
  const navigate = useNavigate();
  const [url, setUrl] = useState('');
  const [preview, setPreview] = useState(null);
  const [eventId, setEventId] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState(null);

  const load = async (e) => {
    e?.preventDefault();
    setBusy(true);
    setError(null);
    setPreview(null);
    try {
      const p = await api.post('/admin/imports/preview', { url });
      setPreview(p);
      setEventId(p.suggested_event_id || '');
    } catch (err) {
      setError(err);
    } finally {
      setBusy(false);
    }
  };
  const doImport = async () => {
    setBusy(true);
    setError(null);
    try {
      const r = await api.post('/admin/imports/import', { url, event_id: eventId });
      toast(r.results?.results?.imported ? `Tournoi importé avec ${r.results.results.imported} joueurs classés.` : 'Tournoi importé et publié.');
      navigate(`/admin/tournois/${r.id}`);
    } catch (err) {
      setError(err);
    } finally {
      setBusy(false);
    }
  };

  const t = preview?.tournament;
  const imported = (id) => preview?.already_imported.find((a) => a.event_id === id);
  return (
    <section className="card">
      <h3>Importer avec un lien</h3>
      {!status.startgg.link_import &&
        (isAdmin ? (
          <div className="alert warn">
            <b>Import start.gg pas encore activé.</b> Crée un jeton sur start.gg : <i>Profil → Developer Settings → Personal Access Tokens → Create new token</i>,
            copie-le dans <code>backend/.env</code> sur la ligne <code>STARTGG_API_TOKEN=</code>, puis redémarre l'API. Vérification :{' '}
            <code>npm --prefix backend run test:startgg -- &lt;lien du tournoi&gt;</code>
          </div>
        ) : (
          <div className="alert warn">L'import des tournois start.gg n'est pas encore activé sur la plateforme. Contacte l'administrateur de Tekken Côte d'Ivoire.</div>
        ))}
      {!status.challonge.link_import && status.startgg.link_import && (
        <div className="alert info">Pour importer un lien Challonge, relie ta clé API Challonge ci-dessous.</div>
      )}
      <form onSubmit={load} className="row" style={{ alignItems: 'flex-end' }}>
        <Field label="Lien du tournoi" id="imp-url" className="grow" help="Ex. https://www.start.gg/tournament/mon-tournoi/event/tekken-8 ou https://challonge.com/mon_tournoi">
          <input id="imp-url" className="input" value={url} onChange={(e) => setUrl(e.target.value)} placeholder="https://www.start.gg/tournament/…" />
        </Field>
        <button className="btn btn-primary" disabled={busy || url.length < 8} style={{ marginBottom: 2 }}>
          {busy && !preview ? 'Recherche…' : 'Rechercher'}
        </button>
      </form>
      <ErrorBox error={error} />
      {t && (
        <div className="panel" style={{ marginTop: 14 }}>
          <div className="between" style={{ alignItems: 'flex-start' }}>
            <div>
              <span className="source-badge">{PROVIDERS[preview.provider]}</span>
              <div className="paneltitle" style={{ fontSize: 17, margin: '8px 0 4px' }}>{t.name}</div>
              <p>
                {t.startsAt ? fmtDateTime(t.startsAt) : 'Date non précisée'}
                {t.venue ? ` · ${t.venue}` : ''}
                {t.entrants != null ? ` · ${t.entrants} participant(s)` : ''}
              </p>
            </div>
            {t.image && <img src={t.image} alt="" style={{ height: 64, borderRadius: 8 }} />}
          </div>
          {t.events.length > 1 && <div className="label-strong" style={{ marginTop: 14 }}>Choisis le tableau à importer</div>}
          {t.events.map((e) => (
            <label key={e.id} className="checkrow" style={{ margin: '8px 0', opacity: imported(e.id) ? 0.6 : 1 }}>
              <input type="radio" name="event" checked={eventId === e.id} disabled={Boolean(imported(e.id))} onChange={() => setEventId(e.id)} />
              <span>
                <b>{e.name}</b> {e.game && <span className="small">· {e.game}</span>} {e.isTekken && <Pill tone="green">Tekken</Pill>}{' '}
                {e.completed ? <Pill tone="blue">Terminé</Pill> : <Pill tone="amber">À venir / en cours</Pill>}
                {e.entrants != null && <span className="small"> · {e.entrants} inscrits</span>}
                {imported(e.id) && (
                  <> · <Link className="linkbtn" to={`/admin/tournois/${imported(e.id).tournament_id}`}>déjà importé</Link></>
                )}
              </span>
            </label>
          ))}
          {preview.ownership && (
            <div className={`alert ${preview.ownership.allowed ? 'success' : 'error'}`} role={preview.ownership.allowed ? 'status' : 'alert'}>
              {preview.ownership.allowed ? <>✔ {preview.ownership.message}</> : preview.ownership.message}
            </div>
          )}
          <button
            className="btn btn-primary"
            style={{ marginTop: 10 }}
            disabled={busy || !eventId || Boolean(imported(eventId)) || preview.ownership?.allowed === false}
            onClick={doImport}
          >
            {busy ? 'Import…' : 'Importer et publier'}
          </button>
          <p className="note" style={{ textAlign: 'left' }}>
            Un tournoi terminé est importé avec son classement final ; un tournoi à venir est publié et synchronisé jusqu'à sa fin.
          </p>
        </div>
      )}
    </section>
  );
}

function MyTournaments({ provider }) {
  const toast = useToast();
  const navigate = useNavigate();
  const { data, loading, error, reload } = useFetch(`/admin/imports/mine/${provider}`);
  const [busy, setBusy] = useState(null);
  const importOne = async (t, e) => {
    setBusy(e.id);
    try {
      const r = await api.post('/admin/imports/import', { url: t.url, event_id: e.id });
      toast('Tournoi importé.');
      navigate(`/admin/tournois/${r.id}`);
    } catch (err) {
      toast(err.message, 'error');
      reload();
    } finally {
      setBusy(null);
    }
  };
  if (loading) return <Loading label="Chargement de tes tournois…" />;
  if (error) return <ErrorBox error={error} onRetry={reload} />;
  if (!data.tournaments.length) return <p className="small">Aucun tournoi trouvé sur ce compte.</p>;
  return (
    <div style={{ maxHeight: 420, overflowY: 'auto', marginTop: 10 }}>
      {data.tournaments.flatMap((t) =>
        t.events.map((e) => (
          <div className="import-row" key={`${t.id}-${e.id}`}>
            <div style={{ minWidth: 0 }}>
              <b>{t.name}{t.events.length > 1 ? ` – ${e.name}` : ''}</b>
              <div className="small">
                {t.startsAt ? fmtDateTime(t.startsAt) : 'Date non précisée'} · {e.game || 'Jeu non précisé'} · {e.completed ? 'terminé' : 'à venir'}
              </div>
            </div>
            {e.imported_tournament_id ? (
              <Link className="btn btn-sm btn-ghost" to={`/admin/tournois/${e.imported_tournament_id}`}>Déjà importé</Link>
            ) : (
              <button className="btn btn-sm btn-primary" disabled={busy === e.id} onClick={() => importOne(t, e)}>
                {busy === e.id ? 'Import…' : 'Importer'}
              </button>
            )}
          </div>
        )),
      )}
    </div>
  );
}

function StartggAccount({ status, account, reload }) {
  const toast = useToast();
  const [show, setShow] = useState(false);
  const unlink = async () => {
    await api.del('/integrations/accounts/startgg');
    toast('Compte start.gg déconnecté.');
    reload();
  };
  return (
    <section className="card">
      <div className="between">
        <h3 style={{ margin: 0 }}>Mon compte start.gg</h3>
        {account && <Pill tone="green">Connecté · {account.display_name || account.slug}</Pill>}
      </div>
      {!account && (
        <>
          <p className="small" style={{ marginTop: 10 }}>Connecte ton compte pour retrouver automatiquement tous les tournois que tu administres sur start.gg.</p>
          {status.startgg.oauth ? (
            <a className="btn btn-primary" href="/api/integrations/startgg/connect?back=/admin/import">Connecter start.gg</a>
          ) : (
            <div className="alert info">Connexion par compte non configurée sur le serveur (application OAuth start.gg). L'import par lien reste possible.</div>
          )}
        </>
      )}
      {account && (
        <>
          <div className="row" style={{ marginTop: 12 }}>
            <button className="btn btn-sm" onClick={() => setShow(!show)}>{show ? 'Masquer' : 'Voir mes tournois start.gg'}</button>
            <button className="btn btn-sm btn-danger" onClick={unlink}>Déconnecter</button>
          </div>
          {show && <MyTournaments provider="startgg" />}
        </>
      )}
    </section>
  );
}

function ChallongeAccount({ status, account, reload }) {
  const toast = useToast();
  const [key, setKey] = useState('');
  const [show, setShow] = useState(false);
  const [error, setError] = useState(null);
  const save = async (e) => {
    e.preventDefault();
    setError(null);
    try {
      const r = await api.put('/integrations/challonge/key', { api_key: key });
      toast(`Compte Challonge relié (${r.tournaments} tournoi(s) trouvé(s)).`);
      setKey('');
      reload();
    } catch (err) {
      setError(err);
    }
  };
  const unlink = async () => {
    await api.del('/integrations/accounts/challonge');
    toast('Compte Challonge déconnecté.');
    reload();
  };
  return (
    <section className="card">
      <div className="between">
        <h3 style={{ margin: 0 }}>Mon compte Challonge</h3>
        {account && <Pill tone="green">Connecté</Pill>}
      </div>
      {!account && (
        <form onSubmit={save}>
          <p className="small" style={{ marginTop: 10 }}>
            Colle ta clé API Challonge (challonge.com → Paramètres → API développeur). Elle est chiffrée et sert uniquement à lister et synchroniser tes tournois.
          </p>
          {!status.storage_ready && <div className="alert warn">Le serveur n'est pas prêt à stocker des clés (INTEGRATIONS_SECRET manquant).</div>}
          <Field label="Clé API Challonge" id="ch-key">
            <PasswordInput id="ch-key" autoComplete="off" value={key} onChange={(e) => setKey(e.target.value)} />
          </Field>
          <ErrorBox error={error} />
          <button className="btn btn-primary" style={{ marginTop: 10 }} disabled={key.length < 20}>Relier mon compte</button>
        </form>
      )}
      {account && (
        <>
          <div className="row" style={{ marginTop: 12 }}>
            <button className="btn btn-sm" onClick={() => setShow(!show)}>{show ? 'Masquer' : 'Voir mes tournois Challonge'}</button>
            <button className="btn btn-sm btn-danger" onClick={unlink}>Déconnecter</button>
          </div>
          {show && <MyTournaments provider="challonge" />}
        </>
      )}
    </section>
  );
}
