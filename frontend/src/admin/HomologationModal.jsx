import { useState } from 'react';
import { api } from '../lib/api.js';
import { useFetch } from '../lib/hooks.js';
import { fmtDateShort, HOMOLOGATION } from '../lib/format.js';
import { Empty, ErrorBox, Loading, Modal, useToast } from '../components/ui.jsx';

/** Homologation des tournois : la catégorie choisie décide des points du Ranking Ivoire. */
export default function HomologationModal({ onClose }) {
  const toast = useToast();
  const { data, loading, error, reload } = useFetch('/admin/rankings/homologation');
  const [filter, setFilter] = useState('all');
  const [busy, setBusy] = useState(null);

  const save = async (t, homologation) => {
    setBusy(t.id);
    try {
      await api.patch(`/admin/rankings/homologation/${t.id}`, { homologation });
      toast(`${t.title} : ${HOMOLOGATION[homologation].label}.`);
      await reload({ silent: true });
    } catch (e) {
      toast(e.message, 'error');
    } finally {
      setBusy(null);
    }
  };

  const all = data?.tournaments || [];
  const pending = all.filter((t) => t.homologation === 'pending').length;
  const list = filter === 'pending' ? all.filter((t) => t.homologation === 'pending') : all;

  return (
    <Modal title="Homologation · Ranking Ivoire" onClose={onClose}>
      <p className="small" style={{ marginTop: 0 }}>
        Seuls les tournois homologués rapportent des points au Ranking Ivoire. Repères de la charte : <b>Mineur</b> 8 joueurs minimum, lots
        jusqu'à 50 000 FCFA · <b>Standard</b> 16 joueurs, plus de 50 000 FCFA · <b>Majeur</b> 32 joueurs, 200 000 FCFA minimum ou sponsor
        identifié. Le classement Saison n'est pas modifié.
      </p>
      <ErrorBox error={error} onRetry={reload} />
      {loading && !data && <Loading />}
      {data && (
        <div className="tabs" role="tablist" aria-label="Filtrer les tournois">
          <button role="tab" aria-selected={filter === 'all'} className={`tab ${filter === 'all' ? 'on' : ''}`} onClick={() => setFilter('all')}>Tous ({all.length})</button>
          <button role="tab" aria-selected={filter === 'pending'} className={`tab ${filter === 'pending' ? 'on' : ''}`} onClick={() => setFilter('pending')}>À décider ({pending})</button>
        </div>
      )}
      {data && !list.length && <Empty title="Aucun tournoi">{filter === 'pending' ? 'Tous les tournois ont été traités.' : 'Les tournois publiés apparaîtront ici.'}</Empty>}
      {list.map((t) => {
        const min = data.categories[t.homologation]?.min_players || 0;
        return (
          <div className="homolog-row" key={t.id}>
            <div>
              <b>{t.title}</b>
              <span className="small">
                {fmtDateShort(t.starts_at)} · {t.players} {t.played ? 'ont joué' : `inscrit${t.players > 1 ? 's' : ''}`}
                {t.has_results ? '' : ' · résultats à venir'}
              </span>
              {t.has_results && min > t.players && (
                <span className="small" style={{ color: '#f1c77d' }}>Sous le minimum de la charte ({min} joueurs).</span>
              )}
            </div>
            <select className="input" value={t.homologation} disabled={busy === t.id} onChange={(e) => save(t, e.target.value)} aria-label={`Homologation de ${t.title}`}>
              {Object.entries(HOMOLOGATION).map(([k, v]) => <option key={k} value={k}>{v.label}</option>)}
            </select>
          </div>
        );
      })}
    </Modal>
  );
}
