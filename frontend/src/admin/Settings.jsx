import { useEffect, useState } from 'react';
import { api } from '../lib/api.js';
import { useFetch, useDocumentTitle } from '../lib/hooks.js';
import { FIELD_LABELS, fmtDateTime } from '../lib/format.js';
import { AdminHead } from './AdminLayout.jsx';
import { actionLabel } from './Dashboard.jsx';
import Icon from '../components/Icon.jsx';
import { DemoBadge, ErrorBox, Field, Loading, Modal, Switch, useToast } from '../components/ui.jsx';

/** Paramètres de la plateforme + annonces. */
export default function Settings() {
  useDocumentTitle('Paramètres');
  const toast = useToast();
  const { data, loading, error, reload } = useFetch('/admin/settings');
  const [s, setS] = useState(null);
  const [saving, setSaving] = useState(false);
  useEffect(() => {
    if (data) setS(data.settings);
  }, [data]);

  if (loading || !s) return error ? <ErrorBox error={error} onRetry={reload} /> : <Loading />;

  const save = async () => {
    setSaving(true);
    try {
      await api.put('/admin/settings', {
        default_reminders: s.default_reminders.map((r) => ({ ...r, offset_days: Number(r.offset_days), enabled: Boolean(r.enabled) })),
        default_registration_fields: s.default_registration_fields,
        rankings: s.rankings,
        privacy_text: s.privacy_text,
        home: s.home,
      });
      toast('Paramètres enregistrés.');
      reload();
    } catch (e) {
      toast(e.message, 'error');
    } finally {
      setSaving(false);
    }
  };
  const updRem = (i, k, v) => setS({ ...s, default_reminders: s.default_reminders.map((r, j) => (j === i ? { ...r, [k]: v } : r)) });

  return (
    <>
      <AdminHead title="Paramètres" sub="Valeurs par défaut appliquées aux nouveaux tournois et contenus de la plateforme." actions={<button className="btn btn-primary" onClick={save} disabled={saving}>{saving ? 'Enregistrement…' : 'Enregistrer'}</button>} />
      <div className="stack">
        <section className="card">
          <h3>État des services</h3>
          <div className="row">
            <span className={`pill ${data.services.push ? 'green' : 'amber'}`}>Web Push : {data.services.push ? 'configuré' : 'clés VAPID manquantes'}</span>
            <span className={`pill ${data.services.mail ? 'green' : 'grey'}`}>E-mail (récupération) : {data.services.mail ? 'configuré' : 'non configuré'}</span>
          </div>
        </section>

        <section className="card">
          <h3>Accueil</h3>
          <div className="form-grid">
            <Field label="Sur-titre" id="h-e"><input id="h-e" className="input" value={s.home.eyebrow} onChange={(e) => setS({ ...s, home: { ...s.home, eyebrow: e.target.value } })} maxLength={80} /></Field>
            <Field label="Titre" id="h-t"><input id="h-t" className="input" value={s.home.title} onChange={(e) => setS({ ...s, home: { ...s.home, title: e.target.value } })} maxLength={80} /></Field>
            <Field label="Texte" id="h-s" className="full"><input id="h-s" className="input" value={s.home.subtitle} onChange={(e) => setS({ ...s, home: { ...s.home, subtitle: e.target.value } })} maxLength={300} /></Field>
          </div>
        </section>

        <section className="card">
          <h3>Rappels par défaut des nouveaux tournois</h3>
          {s.default_reminders.map((r, i) => (
            <div className="row" key={i} style={{ marginTop: 10, alignItems: 'flex-end' }}>
              <Field label="Libellé" id={`d-l-${i}`}><input id={`d-l-${i}`} className="input" style={{ width: 100 }} value={r.label} onChange={(e) => updRem(i, 'label', e.target.value)} /></Field>
              <Field label="J-" id={`d-o-${i}`}><input id={`d-o-${i}`} className="input" style={{ width: 70 }} type="number" min={0} value={r.offset_days} onChange={(e) => updRem(i, 'offset_days', e.target.value)} /></Field>
              <Field label="Heure" id={`d-t-${i}`}><input id={`d-t-${i}`} className="input" type="time" value={r.send_time} onChange={(e) => updRem(i, 'send_time', e.target.value)} /></Field>
              <Field label="Titre" id={`d-ti-${i}`}><input id={`d-ti-${i}`} className="input" value={r.title} onChange={(e) => updRem(i, 'title', e.target.value)} /></Field>
              <Field label="Message" id={`d-b-${i}`} className="full"><input id={`d-b-${i}`} className="input" style={{ minWidth: 260 }} value={r.body} onChange={(e) => updRem(i, 'body', e.target.value)} /></Field>
              <label className="checkrow" style={{ margin: '0 0 12px' }}><input type="checkbox" checked={Boolean(r.enabled)} onChange={(e) => updRem(i, 'enabled', e.target.checked)} /> Actif</label>
              <button className="btn btn-sm btn-danger" style={{ marginBottom: 8 }} onClick={() => setS({ ...s, default_reminders: s.default_reminders.filter((_, j) => j !== i) })} aria-label="Supprimer"><Icon name="x" size={12} /></button>
            </div>
          ))}
          <button className="btn btn-sm" style={{ marginTop: 10 }} onClick={() => setS({ ...s, default_reminders: [...s.default_reminders, { label: 'J-2', offset_days: 2, send_time: '10:00', target: 'tournament_registrants', title: 'Rappel', body: 'Le tournoi approche.', enabled: true }] })}>
            <Icon name="plus" size={12} /> Ajouter
          </button>
        </section>

        <section className="card">
          <h3>Formulaire d'inscription par défaut</h3>
          <p className="small">Les champs obligatoires restent à arbitrer par l'organisation. Ils sont ajustables tournoi par tournoi.</p>
          <div className="form-grid">
            {Object.keys(FIELD_LABELS).map((k) => (
              <Field key={k} label={FIELD_LABELS[k]} id={`df-${k}`}>
                <select id={`df-${k}`} className="input" value={s.default_registration_fields[k]} onChange={(e) => setS({ ...s, default_registration_fields: { ...s.default_registration_fields, [k]: e.target.value } })}>
                  <option value="required">Obligatoire</option>
                  <option value="optional">Facultatif</option>
                  <option value="hidden">Non demandé</option>
                </select>
              </Field>
            ))}
          </div>
        </section>

        <section className="card">
          <h3>Classements</h3>
          <Switch label="Afficher le classement général" checked={s.rankings.general_enabled} onChange={(v) => setS({ ...s, rankings: { ...s.rankings, general_enabled: v } })} />
          <Field label="Mention sous les classements" id="rk-d"><input id="rk-d" className="input" value={s.rankings.disclaimer} onChange={(e) => setS({ ...s, rankings: { ...s.rankings, disclaimer: e.target.value } })} maxLength={300} /></Field>
        </section>

        <section className="card">
          <h3>Politique de confidentialité</h3>
          <textarea className="input" rows={8} value={s.privacy_text} onChange={(e) => setS({ ...s, privacy_text: e.target.value })} aria-label="Texte de confidentialité" />
        </section>

        <Announcements />
      </div>
    </>
  );
}

function Announcements() {
  const toast = useToast();
  const { data, reload } = useFetch('/admin/announcements');
  const [edit, setEdit] = useState(null);
  const save = async () => {
    try {
      const body = { title: edit.title, body: edit.body, link: edit.link || null, is_published: edit.is_published, is_pinned: edit.is_pinned };
      if (edit.id) await api.put(`/admin/announcements/${edit.id}`, body);
      else await api.post('/admin/announcements', body);
      toast('Annonce enregistrée.');
      setEdit(null);
      reload();
    } catch (e) {
      toast(e.message, 'error');
    }
  };
  const del = async (a) => {
    if (!window.confirm('Supprimer cette annonce ?')) return;
    await api.del(`/admin/announcements/${a.id}`);
    reload();
  };
  return (
    <section className="card">
      <div className="between">
        <h3>Annonces de l'accueil</h3>
        <button className="btn btn-sm btn-primary" onClick={() => setEdit({ title: '', body: '', link: '', is_published: true, is_pinned: false })}><Icon name="plus" size={12} /> Nouvelle annonce</button>
      </div>
      {data?.announcements.map((a) => (
        <div className="mini" key={a.id}>
          <div>
            <b>{a.title}</b> <DemoBadge show={a.is_demo} />
            <span className="small">{a.is_published ? `Publiée ${fmtDateTime(a.published_at)}` : 'Brouillon'}{a.is_pinned ? ' · épinglée' : ''}</span>
          </div>
          <div className="row" style={{ gap: 4 }}>
            <button className="btn btn-sm" onClick={() => setEdit({ ...a, link: a.link || '' })}>Modifier</button>
            <button className="btn btn-sm btn-danger" onClick={() => del(a)}>Supprimer</button>
          </div>
        </div>
      ))}
      {edit && (
        <Modal title={edit.id ? "Modifier l'annonce" : 'Nouvelle annonce'} onClose={() => setEdit(null)}>
          <Field label="Titre" id="a-t"><input id="a-t" className="input" value={edit.title} onChange={(e) => setEdit({ ...edit, title: e.target.value })} maxLength={160} /></Field>
          <Field label="Texte" id="a-b"><textarea id="a-b" className="input" rows={5} value={edit.body} onChange={(e) => setEdit({ ...edit, body: e.target.value })} /></Field>
          <Field label="Lien (facultatif)" id="a-l" help="Chemin interne (/tournois/...) ou URL complète."><input id="a-l" className="input" value={edit.link} onChange={(e) => setEdit({ ...edit, link: e.target.value })} /></Field>
          <Switch label="Publiée" checked={edit.is_published} onChange={(v) => setEdit({ ...edit, is_published: v })} />
          <Switch label="Épinglée en haut" checked={edit.is_pinned} onChange={(v) => setEdit({ ...edit, is_pinned: v })} />
          <button className="btn btn-primary" style={{ marginTop: 14 }} onClick={save}>Enregistrer</button>
        </Modal>
      )}
    </section>
  );
}

/** Journal d'audit des actions sensibles. */
export function Audit() {
  useDocumentTitle("Journal d'audit");
  const [page, setPage] = useState(1);
  const [action, setAction] = useState('');
  const { data, loading, error, reload } = useFetch(`/admin/audit?page=${page}${action ? `&action=${action}` : ''}`);
  const [detail, setDetail] = useState(null);
  return (
    <>
      <AdminHead title="Journal d'audit" sub="Résultats, points, rôles, présences, notifications et autres opérations sensibles." />
      <div className="filters">
        <select className="input" style={{ flex: '0 1 260px' }} value={action} onChange={(e) => { setAction(e.target.value); setPage(1); }} aria-label="Filtrer">
          <option value="">Toutes les actions</option>
          <option value="tournament">Tournois</option>
          <option value="registration">Inscriptions</option>
          <option value="attendance">Présences</option>
          <option value="results">Résultats</option>
          <option value="ranking">Classements & points</option>
          <option value="notification">Notifications</option>
          <option value="user">Utilisateurs & rôles</option>
          <option value="settings">Paramètres</option>
        </select>
      </div>
      <ErrorBox error={error} onRetry={reload} />
      {loading && <Loading />}
      {data && (
        <div className="card table-wrap">
          <table className="table responsive">
            <thead><tr><th>Date</th><th>Acteur</th><th>Action</th><th>Objet</th><th /></tr></thead>
            <tbody>
              {data.logs.map((l) => (
                <tr key={l.id}>
                  <td data-label="Date" className="small">{fmtDateTime(l.created_at)}</td>
                  <td data-label="Acteur">{l.actor_gamertag || 'Système / CLI'}</td>
                  <td data-label="Action">{actionLabel(l.action)}</td>
                  <td data-label="Objet" className="small">{l.entity_type} #{l.entity_id}</td>
                  <td className="actions">{l.details && <button className="btn btn-sm btn-ghost" onClick={() => setDetail(l)}>Détails</button>}</td>
                </tr>
              ))}
            </tbody>
          </table>
          <div className="row" style={{ marginTop: 12 }}>
            <button className="btn btn-sm" disabled={page === 1} onClick={() => setPage(page - 1)}>Précédent</button>
            <span className="small">Page {page}</span>
            <button className="btn btn-sm" disabled={data.logs.length < 100} onClick={() => setPage(page + 1)}>Suivant</button>
          </div>
        </div>
      )}
      {detail && (
        <Modal title={actionLabel(detail.action)} onClose={() => setDetail(null)}>
          <pre className="code">{JSON.stringify(detail.details, null, 2)}</pre>
        </Modal>
      )}
    </>
  );
}
