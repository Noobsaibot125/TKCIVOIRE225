import { useRef, useState } from 'react';
import { api } from '../lib/api.js';
import { useFetch, useDocumentTitle } from '../lib/hooks.js';
import { useAuth } from '../lib/auth.jsx';
import { fmtDateTime } from '../lib/format.js';
import { AdminHead } from './AdminLayout.jsx';
import Icon from '../components/Icon.jsx';
import { DemoBadge, Empty, ErrorBox, Field, Loading, Modal, Switch, useToast } from '../components/ui.jsx';

const BLANK_RANKING = {
  kind: 'ranking',
  circuit_name: '',
  title: '',
  body: '',
  link: '',
  image_url: '',
  is_published: true,
  is_pinned: false,
};

const BLANK_GENERAL = {
  kind: 'general',
  circuit_name: '',
  title: '',
  body: '',
  link: '',
  image_url: '',
  is_published: true,
  is_pinned: false,
};

export function AnnouncementsSection({ compact = false }) {
  const toast = useToast();
  const { isAdmin } = useAuth();
  const { data, loading, error, reload } = useFetch('/admin/announcements');
  const [edit, setEdit] = useState(null);
  const [filter, setFilter] = useState('all');
  const [uploading, setUploading] = useState(false);
  const [saving, setSaving] = useState(false);
  const [formErr, setFormErr] = useState(null);
  const [preview, setPreview] = useState(null);
  const fileRef = useRef(null);

  const canPin = Boolean(data?.can_pin ?? isAdmin);
  const items = (data?.announcements || []).filter((a) => filter === 'all' || a.kind === filter);

  const openEditor = (item) => {
    setFormErr(null);
    setPreview(null);
    setEdit({
      ...item,
      kind: item.kind || 'general',
      circuit_name: item.circuit_name || '',
      body: item.body || '',
      link: item.link || '',
      image_url: item.image_url || '',
      // Déjà en ligne : l'enregistrer envoie une notification « Mise à jour »
      was_published: Boolean(item.id && item.is_published),
    });
  };

  const closeEditor = () => {
    if (preview) URL.revokeObjectURL(preview);
    setPreview(null);
    setFormErr(null);
    setEdit(null);
  };

  const onFile = async (e) => {
    const file = e.target.files?.[0];
    if (!file) return;
    setFormErr(null);
    if (!['image/jpeg', 'image/png', 'image/webp'].includes(file.type)) {
      setFormErr(new Error('Format non accepté : utilise JPG, PNG ou WebP.'));
      return;
    }
    if (file.size > 8 * 1024 * 1024) {
      setFormErr(new Error("L'image dépasse 8 Mo."));
      return;
    }
    const localUrl = URL.createObjectURL(file);
    if (preview) URL.revokeObjectURL(preview);
    setPreview(localUrl);
    setUploading(true);
    try {
      const fd = new FormData();
      fd.append('image', file);
      const r = await api.upload('/admin/announcements/upload', fd);
      setEdit((cur) => (cur ? { ...cur, image_url: r.url } : cur));
      toast('Image importée.');
    } catch (err) {
      setFormErr(err);
      setPreview(null);
    } finally {
      setUploading(false);
      if (fileRef.current) fileRef.current.value = '';
    }
  };

  const save = async () => {
    if (!edit || uploading) return;
    setFormErr(null);
    setSaving(true);
    try {
      const payload = {
        kind: edit.kind,
        title: edit.title,
        circuit_name: edit.circuit_name || null,
        body: edit.body || '',
        link: edit.link || null,
        image_url: edit.image_url || null,
        is_published: Boolean(edit.is_published),
        is_pinned: canPin ? Boolean(edit.is_pinned) : false,
      };
      const r = edit.id ? await api.put(`/admin/announcements/${edit.id}`, payload) : await api.post('/admin/announcements', payload);
      toast(
        `${edit.kind === 'ranking' ? 'Classement visuel enregistré.' : 'Annonce enregistrée.'}${r?.notified ? ' Notification envoyée à tous les membres.' : ''}`,
      );
      closeEditor();
      reload();
    } catch (err) {
      setFormErr(err);
    } finally {
      setSaving(false);
    }
  };

  const del = async (a) => {
    if (!window.confirm(`Supprimer « ${a.title} » ?`)) return;
    try {
      await api.del(`/admin/announcements/${a.id}`);
      toast('Publication supprimée.');
      reload();
    } catch (err) {
      toast(err.message, 'error');
    }
  };

  const currentImg = preview || edit?.image_url || '';

  return (
    <section className="card">
      <div className="between" style={{ gap: 10, flexWrap: 'wrap' }}>
        <div>
          <h3 style={{ margin: 0 }}>{compact ? "Annonces & classements de l'accueil" : 'Publications'}</h3>
          <p className="small" style={{ margin: '4px 0 0' }}>
            Publie un classement visuel (image importée) pour ton circuit ou une annonce : visible sur l'accueil et dans Classements.
          </p>
        </div>
        <div className="row" style={{ gap: 8 }}>
          <button className="btn btn-sm btn-primary" onClick={() => openEditor(BLANK_RANKING)}>
            <Icon name="crown" size={13} /> Publier un ranking (image)
          </button>
          <button className="btn btn-sm" onClick={() => openEditor(BLANK_GENERAL)}>
            <Icon name="plus" size={13} /> Nouvelle annonce
          </button>
        </div>
      </div>

      {!compact && (
        <div className="tabs" style={{ marginTop: 14, marginBottom: 10 }}>
          <button type="button" className={`tab ${filter === 'all' ? 'on' : ''}`} onClick={() => setFilter('all')}>
            Tout ({data?.announcements?.length || 0})
          </button>
          <button type="button" className={`tab ${filter === 'ranking' ? 'on' : ''}`} onClick={() => setFilter('ranking')}>
            Rankings visuels ({(data?.announcements || []).filter((a) => a.kind === 'ranking').length})
          </button>
          <button type="button" className={`tab ${filter === 'general' ? 'on' : ''}`} onClick={() => setFilter('general')}>
            Annonces ({(data?.announcements || []).filter((a) => a.kind !== 'ranking').length})
          </button>
        </div>
      )}

      <ErrorBox error={error} onRetry={reload} />
      {loading && !data && <Loading />}
      {data && items.length === 0 && (
        <div style={{ marginTop: 14 }}>
          <Empty title="Aucune publication pour l'instant">
            Clique sur « Publier un ranking (image) » pour importer le classement de ton circuit (ex. Road to Singapore) et le mettre à jour après chaque tournoi.
          </Empty>
        </div>
      )}

      <div className="stack" style={{ gap: 10, marginTop: 12 }}>
        {items.map((a) => (
          <div className="ann-admin-row" key={a.id}>
            {a.image_url ? (
              <img src={a.image_url} alt={a.title} className="ann-admin-thumb" />
            ) : (
              <div className="ann-admin-thumb empty">
                <Icon name={a.kind === 'ranking' ? 'crown' : 'megaphone'} size={20} />
              </div>
            )}
            <div className="ann-admin-info">
              <div className="row" style={{ gap: 6, flexWrap: 'wrap' }}>
                <span className={`pill ${a.kind === 'ranking' ? 'amber' : 'grey'}`}>
                  {a.kind === 'ranking' ? 'Classement visuel' : 'Annonce'}
                </span>
                {a.circuit_name && <span className="pill green">{a.circuit_name}</span>}
                {a.is_pinned && <span className="pill grey">Épinglée</span>}
                <DemoBadge show={a.is_demo} />
              </div>
              <b style={{ display: 'block', marginTop: 4 }}>{a.title}</b>
              <span className="small">
                {a.is_published ? `Publiée ${fmtDateTime(a.published_at)}` : 'Brouillon'}
                {a.image_updated_at ? ` · Visuel maj ${fmtDateTime(a.image_updated_at)}` : ''}
                {a.author_name ? ` · par ${a.author_name}` : ''}
              </span>
            </div>
            <div className="row" style={{ gap: 6, flexShrink: 0 }}>
              <button className="btn btn-sm" onClick={() => openEditor(a)}>
                {a.kind === 'ranking' ? 'Mettre à jour' : 'Modifier'}
              </button>
              <button className="btn btn-sm btn-danger" onClick={() => del(a)}>
                Supprimer
              </button>
            </div>
          </div>
        ))}
      </div>

      {edit && (
        <Modal
          title={
            edit.id
              ? edit.kind === 'ranking'
                ? 'Mettre à jour le classement visuel'
                : "Modifier l'annonce"
              : edit.kind === 'ranking'
                ? 'Publier un classement de circuit (image)'
                : 'Nouvelle annonce'
          }
          onClose={closeEditor}
        >
          <ErrorBox error={formErr} />

          <div className="seg" style={{ marginBottom: 14 }}>
            <button type="button" className={edit.kind === 'ranking' ? 'on' : ''} onClick={() => setEdit({ ...edit, kind: 'ranking' })}>
              Classement / Ranking (image)
            </button>
            <button type="button" className={edit.kind === 'general' ? 'on' : ''} onClick={() => setEdit({ ...edit, kind: 'general' })}>
              Annonce classique
            </button>
          </div>

          {edit.kind === 'ranking' && (
            <Field label="Nom du circuit / saison (facultatif)" id="a-c" help="Ex. : Road to Singapore, Tekken World Tour Dojo CI…">
              <input
                id="a-c"
                className="input"
                placeholder="Road to Singapore"
                value={edit.circuit_name}
                onChange={(e) => setEdit({ ...edit, circuit_name: e.target.value })}
                maxLength={120}
              />
            </Field>
          )}

          <Field
            label={edit.kind === 'ranking' ? 'Titre du classement' : 'Titre'}
            id="a-t"
            required
          >
            <input
              id="a-t"
              className="input"
              placeholder={edit.kind === 'ranking' ? 'Classement Tekken 8 — Après Affrontements #2' : 'Titre de ton annonce'}
              value={edit.title}
              onChange={(e) => setEdit({ ...edit, title: e.target.value })}
              maxLength={160}
            />
          </Field>

          <Field
            label={edit.kind === 'ranking' ? 'Visuel du classement (JPG, PNG ou WebP · 8 Mo max)' : 'Image (facultatif · JPG, PNG ou WebP)'}
            id="a-img"
            required={edit.kind === 'ranking'}
            help={edit.id && edit.kind === 'ranking' ? 'Importe une nouvelle image pour remplacer le classement actuel : la date de mise à jour sera actualisée.' : undefined}
          >
            <div className="ann-upload-box">
              {currentImg && (
                <div className="ann-upload-preview">
                  <img src={currentImg} alt="Aperçu du visuel" />
                </div>
              )}
              <div className="row" style={{ gap: 8, flexWrap: 'wrap' }}>
                <input ref={fileRef} id="a-img" type="file" accept="image/jpeg,image/png,image/webp" onChange={onFile} style={{ display: 'none' }} />
                <button type="button" className="btn btn-sm" onClick={() => fileRef.current?.click()} disabled={uploading}>
                  <Icon name="download" size={13} /> {uploading ? 'Import en cours…' : currentImg ? "Remplacer l'image" : 'Importer une image'}
                </button>
                {currentImg && !uploading && (
                  <button
                    type="button"
                    className="btn btn-sm btn-ghost"
                    onClick={() => {
                      if (preview) URL.revokeObjectURL(preview);
                      setPreview(null);
                      setEdit({ ...edit, image_url: '' });
                    }}
                  >
                    Retirer
                  </button>
                )}
              </div>
            </div>
          </Field>

          <Field
            label={edit.kind === 'ranking' ? 'Commentaire / résumé (facultatif)' : 'Texte'}
            id="a-b"
            required={edit.kind === 'general' && !currentImg}
          >
            <textarea
              id="a-b"
              className="input"
              rows={edit.kind === 'ranking' ? 3 : 5}
              placeholder={edit.kind === 'ranking' ? 'Ex. : Classement mis à jour après le tournoi Nightwolf. Prochaine étape le 6 décembre !' : ''}
              value={edit.body}
              onChange={(e) => setEdit({ ...edit, body: e.target.value })}
            />
          </Field>

          <Field label="Lien (facultatif)" id="a-l" help="Chemin interne (/tournois/...) ou URL complète (https://...).">
            <input id="a-l" className="input" value={edit.link} onChange={(e) => setEdit({ ...edit, link: e.target.value })} />
          </Field>

          <Switch label="Publier sur le site (page d'accueil)" checked={edit.is_published} onChange={(v) => setEdit({ ...edit, is_published: v })} />
          {canPin && edit.is_published && (
            <p className="small" style={{ margin: '4px 0 8px' }}>
              <Icon name="bell" size={12} />{' '}
              {edit.notified || edit.was_published
                ? 'En enregistrant, tous les membres reçoivent une notification « Mise à jour » (une seule toutes les 10 minutes).'
                : 'À la publication, tous les membres reçoivent une notification avec l’image en miniature.'}
            </p>
          )}
          {canPin && <Switch label="Épingler en haut des annonces" checked={edit.is_pinned} onChange={(v) => setEdit({ ...edit, is_pinned: v })} />}

          <div className="row" style={{ marginTop: 14, justifyContent: 'flex-end' }}>
            <button type="button" className="btn" onClick={closeEditor}>
              Annuler
            </button>
            <button type="button" className="btn btn-primary" onClick={save} disabled={saving || uploading}>
              {saving ? 'Enregistrement…' : edit.id ? 'Enregistrer la mise à jour' : 'Publier'}
            </button>
          </div>
        </Modal>
      )}
    </section>
  );
}

export default function AnnouncementsAdmin() {
  useDocumentTitle('Annonces & Rankings');
  return (
    <>
      <AdminHead
        title="Annonces & Rankings visuels"
        sub="Publie et mets à jour les visuels de classement de tes circuits (affichés dans les Annonces sur l'accueil et dans Classements)."
      />
      <AnnouncementsSection />
    </>
  );
}
