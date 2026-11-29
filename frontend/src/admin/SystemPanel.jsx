import { useState } from 'react';
import { api } from '../lib/api.js';
import { useFetch } from '../lib/hooks.js';
import { fmtDateTime, fmtRelative } from '../lib/format.js';
import Icon from '../components/Icon.jsx';
import { ErrorBox, Loading, useToast } from '../components/ui.jsx';

const size = (n) => (n >= 1048576 ? `${(n / 1048576).toFixed(1)} Mo` : `${Math.max(1, Math.round(n / 1024))} Ko`);

/** Admin → Paramètres : santé de la plateforme, stockage des fichiers et sauvegardes de la base. */
export default function SystemPanel() {
  const toast = useToast();
  const { data: s, loading, error, reload } = useFetch('/admin/system');
  const [busy, setBusy] = useState(false);

  const backupNow = async () => {
    setBusy(true);
    try {
      const r = await api.post('/admin/backups');
      toast(`Sauvegarde créée (${size(r.backup.size)}, ${r.backup.rows} lignes).`);
      reload({ silent: true });
    } catch (e) {
      toast(e.message, 'error');
    } finally {
      setBusy(false);
    }
  };
  const download = async (name) => {
    try {
      await api.download(`/admin/backups/${name}`, name);
    } catch (e) {
      toast(e.message, 'error');
    }
  };

  if (loading && !s) return <section className="card"><h3>État du système</h3><Loading /></section>;
  if (error) return <section className="card"><h3>État du système</h3><ErrorBox error={error} onRetry={reload} /></section>;
  const last = s.backups.last;

  return (
    <section className="card">
      <div className="between">
        <h3 style={{ margin: 0 }}>État du système</h3>
        <button className="btn btn-sm btn-ghost" onClick={() => reload({ silent: true })}>
          <Icon name="history" size={13} /> Actualiser
        </button>
      </div>

      <div className="row" style={{ marginTop: 12 }}>
        <span className={`pill ${s.db ? 'green' : 'red'}`}>Base de données : {s.db ? 'OK' : 'injoignable'}</span>
        <span className={`pill ${s.migrations.pending.length ? 'amber' : 'green'}`}>
          Migrations : {s.migrations.applied}/{s.migrations.total}
        </span>
        <span className={`pill ${s.services.push ? 'green' : 'amber'}`}>Web Push : {s.services.push ? 'configuré' : 'clés VAPID manquantes'}</span>
        <span className={`pill ${s.services.mail ? 'green' : 'grey'}`}>E-mail : {s.services.mail ? 'configuré' : 'non configuré'}</span>
        <span className={`pill ${s.errors.last_24h ? 'amber' : 'green'}`}>Erreurs serveur (24 h) : {s.errors.last_24h}</span>
      </div>

      {!s.storage.persistent && (
        <div className="alert error" style={{ marginTop: 12 }}>
          <b>Fichiers non conservés.</b> {s.storage.reason} Sur Railway : service → <i>Settings → Volumes</i> → attacher un volume monté sur <code>/data</code>.
        </div>
      )}
      {s.migrations.pending.length > 0 && (
        <div className="alert warn" style={{ marginTop: 12 }}>Migrations en attente : {s.migrations.pending.join(', ')}. Elles s'appliquent au prochain démarrage.</div>
      )}

      <div className="sysgrid" style={{ marginTop: 14 }}>
        <div className="mini">
          <div>
            <b>Fichiers (photos, affiches, visuels)</b>
            <span className="small">{s.storage.reason}</span>
          </div>
          <span className={`pill ${s.storage.persistent && s.storage.writable ? 'green' : 'red'}`}>{s.storage.persistent && s.storage.writable ? 'Conservés' : 'À corriger'}</span>
        </div>
        <div className="mini">
          <div>
            <b>Sauvegarde de la base</b>
            <span className="small">
              {last ? `Dernière : ${fmtDateTime(last.created_at)} (${fmtRelative(last.created_at)}) · ${size(last.size)}` : 'Aucune sauvegarde pour le moment.'}
              {' · '}automatique chaque jour à 3 h, conservée {s.backups.keep_days} jours ({s.backups.count} fichier{s.backups.count > 1 ? 's' : ''}, {size(s.backups.total_size)})
            </span>
          </div>
          <span className={`pill ${s.backups.ok ? 'green' : 'amber'}`}>{s.backups.ok ? 'À jour' : 'À faire'}</span>
        </div>
      </div>

      <div className="row" style={{ marginTop: 12 }}>
        <button className="btn btn-sm btn-primary" onClick={backupNow} disabled={busy}>
          <Icon name="download" size={13} /> {busy ? 'Sauvegarde en cours…' : 'Sauvegarder maintenant'}
        </button>
        {last && (
          <button className="btn btn-sm" onClick={() => download(last.name)}>
            Télécharger la dernière
          </button>
        )}
      </div>
      <p className="note" style={{ marginBottom: 0 }}>
        Conseil : télécharge une sauvegarde chaque semaine et garde-la hors du serveur (ordinateur, Google Drive). Restauration :{' '}
        <code>npm run restore -- fichier.sql.gz --confirm</code>.
      </p>

      {s.backups.list.length > 1 && (
        <details style={{ marginTop: 10 }}>
          <summary className="small" style={{ cursor: 'pointer' }}>Toutes les sauvegardes ({s.backups.list.length})</summary>
          {s.backups.list.map((b) => (
            <div className="mini" key={b.name}>
              <div>
                <b className="mono" style={{ fontSize: 12 }}>{b.name}</b>
                <span className="small">{fmtDateTime(b.created_at)} · {size(b.size)}</span>
              </div>
              <button className="btn btn-sm btn-ghost" onClick={() => download(b.name)}>Télécharger</button>
            </div>
          ))}
        </details>
      )}

      {s.errors.recent.length > 0 && (
        <details style={{ marginTop: 10 }}>
          <summary className="small" style={{ cursor: 'pointer' }}>Dernières erreurs serveur ({s.errors.recent.length})</summary>
          {s.errors.recent.map((e, i) => (
            <div className="mini" key={i}>
              <div>
                <b style={{ fontSize: 12 }}>{e.context || 'Serveur'}</b>
                <span className="small">{fmtDateTime(e.at)} · {e.message}</span>
              </div>
            </div>
          ))}
        </details>
      )}
    </section>
  );
}
