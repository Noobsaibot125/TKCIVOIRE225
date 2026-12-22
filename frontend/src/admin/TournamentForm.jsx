import { useEffect, useState } from 'react';
import { useNavigate, useParams } from 'react-router-dom';
import { api } from '../lib/api.js';
import { useAuth } from '../lib/auth.jsx';
import { useDocumentTitle } from '../lib/hooks.js';
import { FIELD_LABELS, RANKING_TYPES } from '../lib/format.js';
import { AdminHead } from './AdminLayout.jsx';
import { BackLink, ErrorBox, Field, Loading, Switch, useToast } from '../components/ui.jsx';

const EMPTY = {
  title: '', subtitle: '', description: '', rules_text: '', game_version: '', poster_url: '',
  starts_at: '', ends_at: '', registration_deadline: '', venue: '', address: '', practical_info: '',
  organizer_name: '', format: '', entry_fee: '', payment_instructions: '', rewards: '', contact: '', external_link: '', stream_url: '', replay_url: '', registration_url: '',
  capacity: '', waitlist_enabled: false, allow_unregister: true, is_featured: false, visibility: 'public',
  registration_fields: { display_name: 'optional', discord: 'optional', phone: 'hidden', note: 'hidden' },
  ranking_ids: [],
};

export default function TournamentForm() {
  const { id } = useParams();
  const editing = Boolean(id);
  useDocumentTitle(editing ? 'Modifier le tournoi' : 'Nouveau tournoi');
  const { isAdmin } = useAuth();
  const navigate = useNavigate();
  const toast = useToast();
  const [form, setForm] = useState(editing ? null : EMPTY);
  const [original, setOriginal] = useState(null);
  const [rankings, setRankings] = useState([]);
  const [errors, setErrors] = useState({});
  const [error, setError] = useState(null);
  const [saving, setSaving] = useState(false);
  const [uploading, setUploading] = useState(false);
  const [notify, setNotify] = useState({ on: false, message: '' });

  useEffect(() => {
    if (isAdmin) api.get('/admin/rankings').then((d) => setRankings(d.rankings.filter((r) => r.type !== 'ivoire'))).catch(() => {});
    if (editing) {
      api
        .get(`/admin/tournaments/${id}`)
        .then(({ tournament: t }) => {
          const f = { ...EMPTY };
          for (const k of Object.keys(EMPTY)) if (t[k] !== undefined && t[k] !== null) f[k] = t[k];
          f.starts_at = t.local.starts_at || '';
          f.ends_at = t.local.ends_at || '';
          f.registration_deadline = t.local.registration_deadline || '';
          f.capacity = t.capacity ?? '';
          setForm(f);
          setOriginal(t);
        })
        .catch(setError);
    } else {
      // Valeurs par défaut des champs du formulaire d'inscription (paramètres plateforme)
      api.get('/admin/settings').then((d) => setForm((f) => ({ ...f, registration_fields: d.settings.default_registration_fields }))).catch(() => {});
    }
  }, [id, editing, isAdmin]);

  if (error && !form) return <ErrorBox error={error} />;
  if (!form) return <Loading />;

  const set = (k) => (e) => setForm({ ...form, [k]: e.target.value });
  const important = original && ['open', 'closed'].includes(original.status) && (form.starts_at !== original.local.starts_at || form.venue !== (original.venue || '') || form.address !== (original.address || ''));

  const uploadPoster = async (file) => {
    if (!file) return;
    setUploading(true);
    try {
      const fd = new FormData();
      fd.append('file', file);
      const { url } = await api.upload('/admin/tournaments/upload/poster', fd);
      setForm((f) => ({ ...f, poster_url: url }));
      setErrors((er) => ({ ...er, poster_url: undefined }));
    } catch (e) {
      toast(e.message, 'error');
    } finally {
      setUploading(false);
    }
  };

  const submit = async (e, { publish = false } = {}) => {
    e?.preventDefault();
    if (!form.poster_url && (!editing || original?.poster_url || !original?.is_external)) {
      setErrors({ poster_url: "L'image du tournoi est obligatoire." });
      setError(null);
      document.getElementById('tf-poster')?.closest('.field')?.scrollIntoView({ behavior: 'smooth', block: 'center' });
      toast('Ajoute une image pour ton tournoi.', 'error');
      return;
    }
    setSaving(true);
    setError(null);
    setErrors({});
    const payload = { ...form, capacity: form.capacity === '' ? null : Number(form.capacity) };
    if (!isAdmin) delete payload.ranking_ids;
    if (important && notify.on) {
      payload.notify_change = true;
      payload.change_message = notify.message || null;
    }
    try {
      const res = editing ? await api.put(`/admin/tournaments/${id}`, payload) : await api.post('/admin/tournaments', payload);
      if (!editing && publish) {
        try {
          await api.post(`/admin/tournaments/${res.tournament.id}/status`, { status: 'open' });
          toast(form.visibility === 'private' ? 'Tournoi privé créé : partage son lien aux joueurs.' : 'Tournoi créé et publié : inscriptions ouvertes.');
        } catch (pubErr) {
          toast(`Tournoi créé en brouillon (publication impossible : ${pubErr.message}).`, 'error');
        }
      } else {
        toast(editing ? `Tournoi enregistré${res.notified ? ' · inscrits notifiés' : ''}.` : 'Tournoi créé en brouillon.');
      }
      navigate(`/admin/tournois/${res.tournament.id}`);
    } catch (err) {
      setError(err);
      setErrors(err.fields || {});
      window.scrollTo({ top: 0, behavior: 'smooth' });
    } finally {
      setSaving(false);
    }
  };

  const T = (k, label, props = {}) => (
    <Field label={label} id={`tf-${k}`} error={errors[k]} className={props.full ? 'full' : ''} help={props.help}>
      {props.area ? (
        <textarea id={`tf-${k}`} className="input" value={form[k]} onChange={set(k)} rows={props.rows || 4} />
      ) : (
        <input id={`tf-${k}`} className="input" value={form[k]} onChange={set(k)} type={props.type || 'text'} aria-invalid={Boolean(errors[k])} required={props.required} min={props.min} placeholder={props.placeholder} />
      )}
    </Field>
  );

  return (
    <>
      <BackLink to={editing ? `/admin/tournois/${id}` : '/admin/tournois'} label={editing ? 'Retour au tournoi' : 'Tournois'} />
      <AdminHead title={editing ? `Modifier : ${original?.title}` : 'Créer un tournoi'} sub={isAdmin ? "Toutes les heures sont saisies en heure d'Abidjan (UTC+0). Les champs non renseignés restent masqués sur la fiche." : "Seuls le nom, l'image et la date sont obligatoires. Heures d'Abidjan."} />
      <ErrorBox error={error} />
      <form onSubmit={submit} noValidate className="stack">
        <section className="card">
          <h3>Visibilité</h3>
          <div className="vis-choice" role="radiogroup" aria-label="Visibilité du tournoi">
            {[
              { v: 'public', t: 'Public', d: "Visible par tous : accueil, liste des tournois, annonces aux gamers et page de l'organisateur." },
              { v: 'private', t: 'Privé', d: "N'apparaît nulle part sur le site : seules les personnes qui ont le lien peuvent le voir et s'inscrire." },
            ].map((o) => (
              <label key={o.v} className={`vis-option ${form.visibility === o.v ? 'on' : ''}`}>
                <input type="radio" name="visibility" value={o.v} checked={form.visibility === o.v} onChange={() => setForm({ ...form, visibility: o.v })} />
                <b>{o.t}</b>
                <span>{o.d}</span>
              </label>
            ))}
          </div>
          <p className="note" style={{ marginBottom: 0 }}>
            Bracket : une fois le tournoi publié, ouvre-le puis l'onglet <b>Bracket</b> pour gérer tout le tournoi ici (élimination simple, double élimination ou
            poule), sans start.gg ni Challonge.
          </p>
        </section>

        <section className="card">
          <h3>Informations principales</h3>
          <div className="form-grid">
            {T('title', 'Nom du tournoi *', { required: true, full: !isAdmin })}
            {isAdmin && T('subtitle', 'Sous-titre')}
            {isAdmin && T('game_version', 'Jeu / édition', { help: 'Ex. Tekken (édition à préciser)' })}
            {isAdmin && T('organizer_name', 'Organisateur / structure')}
            {T('description', 'Description', { area: true, full: true, rows: isAdmin ? 4 : 3 })}
            {T('rules_text', 'Règlement', { area: true, full: true, rows: isAdmin ? 6 : 3 })}
          </div>
          <Field label="Image du tournoi *" id="tf-poster" error={errors.poster_url} help="Affiche ou visuel du tournoi, affiché sur l'accueil et la fiche. JPG, PNG ou WebP · 5 Mo max.">
            <div className={`poster-pick ${form.poster_url ? 'has' : ''} ${errors.poster_url ? 'invalid' : ''}`}>
              {form.poster_url ? (
                <img src={form.poster_url} alt="Image du tournoi" />
              ) : (
                <span className="poster-empty" aria-hidden="true">🖼️</span>
              )}
              <div className="poster-actions">
                <label className={`btn btn-sm ${form.poster_url ? 'btn-ghost' : 'btn-primary'}`} htmlFor="tf-poster">
                  {uploading ? 'Envoi…' : form.poster_url ? "Changer l'image" : 'Choisir une image'}
                </label>
                {form.poster_url && !uploading && (
                  <button type="button" className="btn btn-sm btn-ghost" onClick={() => setForm({ ...form, poster_url: '' })}>Retirer</button>
                )}
              </div>
              <input
                id="tf-poster"
                className="sr-only"
                type="file"
                accept="image/jpeg,image/png,image/webp"
                onChange={(e) => {
                  uploadPoster(e.target.files[0]);
                  e.target.value = '';
                }}
                disabled={uploading}
              />
            </div>
          </Field>
        </section>

        <section className="card">
          <h3>Date et lieu</h3>
          <div className="form-grid">
            {T('starts_at', 'Début *', { type: 'datetime-local', required: true })}
            {isAdmin && T('ends_at', 'Fin (facultatif)', { type: 'datetime-local' })}
            {T('venue', 'Lieu', { placeholder: isAdmin ? undefined : 'Ex. Gaming House, Cocody' })}
            {T('address', 'Adresse')}
            {isAdmin && T('practical_info', 'Informations pratiques', { area: true, full: true })}
          </div>
          {important && (
            <div className="panel" style={{ marginTop: 14, borderColor: '#6a5427' }}>
              <Switch label="Notifier les inscrits de cette modification importante" help="Date ou lieu modifié : un message immédiat sera envoyé aux joueurs inscrits." checked={notify.on} onChange={(v) => setNotify({ ...notify, on: v })} />
              {notify.on && (
                <Field label="Message (facultatif)" id="tf-chg">
                  <input id="tf-chg" className="input" value={notify.message} onChange={(e) => setNotify({ ...notify, message: e.target.value })} maxLength={400} placeholder="Ex. Le tournoi est décalé au samedi suivant, même heure." />
                </Field>
              )}
            </div>
          )}
        </section>

        <section className="card">
          <h3>Inscriptions</h3>
          <div className="form-grid">
            {T('registration_url', "Lien d'inscription externe (start.gg, Challonge…)", {
              type: 'url',
              full: true,
              placeholder: 'https://www.start.gg/tournament/…',
              help: "Facultatif. S'il est rempli, le bouton « S'inscrire » envoie les joueurs vers ce lien au lieu du formulaire du site.",
            })}
            {T('registration_deadline', "Date limite d'inscription", { type: 'datetime-local' })}
            {T('capacity', 'Capacité maximale', { type: 'number', min: 1, help: 'Laisser vide = illimitée.' })}
          </div>
          {isAdmin && (
          <>
          <Switch label="Liste d'attente quand le tournoi est complet" checked={form.waitlist_enabled} onChange={(v) => setForm({ ...form, waitlist_enabled: v })} />
          <Switch label="Autoriser la désinscription en ligne" help="Jusqu'au début du tournoi" checked={form.allow_unregister} onChange={(v) => setForm({ ...form, allow_unregister: v })} />
          <Switch label="Mettre en avant sur l'accueil" checked={form.is_featured} onChange={(v) => setForm({ ...form, is_featured: v })} />
          <div className="label-strong" style={{ marginTop: 16 }}>Champs du formulaire d'inscription</div>
          <p className="small">Le gamertag est toujours demandé. Collecte uniquement le strict nécessaire.</p>
          <div className="form-grid">
            {Object.keys(EMPTY.registration_fields).map((k) => (
              <Field key={k} label={FIELD_LABELS[k]} id={`rf-${k}`}>
                <select id={`rf-${k}`} className="input" value={form.registration_fields?.[k] || 'hidden'} onChange={(e) => setForm({ ...form, registration_fields: { ...form.registration_fields, [k]: e.target.value } })}>
                  <option value="required">Obligatoire</option>
                  <option value="optional">Facultatif</option>
                  <option value="hidden">Non demandé</option>
                </select>
              </Field>
            ))}
          </div>
          </>
          )}
        </section>

        <section className="card">
          <h3>{isAdmin ? 'Format, frais et contact' : 'Participation'}</h3>
          <div className="form-grid">
            {isAdmin && T('format', 'Format / conditions de participation')}
            {T('entry_fee', 'Frais de participation', { help: 'Ex. « 2 000 FCFA » ou « Gratuit ».' })}
            {isAdmin && T('payment_instructions', 'Consignes de paiement', { area: true, help: 'Affichage uniquement : aucun paiement en ligne.' })}
            {T('rewards', 'Récompenses', { area: !!isAdmin, placeholder: isAdmin ? undefined : 'Ex. 50 000 FCFA au vainqueur' })}
            {T('contact', 'Contact', { placeholder: isAdmin ? undefined : 'Ex. 07 07 07 07 07 (WhatsApp)' })}
            {isAdmin && T('external_link', 'Lien externe', { type: 'url' })}
            {T('stream_url', 'Lien du stream', { type: 'url', help: 'Twitch ou YouTube. Les tournois start.gg reprennent automatiquement les chaînes déclarées sur start.gg.' })}
            {T('replay_url', 'Lien de la rediffusion', { type: 'url', help: 'Facultatif : sinon la rediffusion est cherchée automatiquement après le tournoi.' })}
          </div>
        </section>

        {isAdmin && rankings.length > 0 && (
          <section className="card">
            <h3>Classements alimentés par ce tournoi</h3>
            {rankings.map((r) => (
              <label key={r.id} className="checkrow" style={{ margin: '8px 0' }}>
                <input
                  type="checkbox"
                  checked={form.ranking_ids.includes(r.id)}
                  onChange={(e) => setForm({ ...form, ranking_ids: e.target.checked ? [...form.ranking_ids, r.id] : form.ranking_ids.filter((x) => x !== r.id) })}
                />
                <span>{RANKING_TYPES[r.type]} · {r.name} {r.status !== 'active' && `(${r.status === 'draft' ? 'brouillon' : 'clos'})`}</span>
              </label>
            ))}
          </section>
        )}

        <div className="row">
          {editing ? (
            <button className="btn btn-primary" disabled={saving}>{saving ? 'Enregistrement…' : 'Enregistrer'}</button>
          ) : (
            <>
              <button type="button" className="btn btn-primary" disabled={saving} onClick={() => submit(null, { publish: true })}>
                {saving ? 'Création…' : 'Créer et publier'}
              </button>
              <button className="btn" disabled={saving}>Enregistrer en brouillon</button>
            </>
          )}
          <button type="button" className="btn btn-ghost" onClick={() => navigate(-1)}>Annuler</button>
        </div>
      </form>
    </>
  );
}
