import { useEffect, useState } from 'react';
import { Link, Navigate, useNavigate, useSearchParams } from 'react-router-dom';
import { api } from '../lib/api.js';
import { useAuth } from '../lib/auth.jsx';
import { useFetch, useDocumentTitle } from '../lib/hooks.js';
import { ATTENDANCE_STATUS, fmtDateShort, fmtDateTime, REGISTRATION_STATUS, ROLE_LABELS, TOURNAMENT_STATUS } from '../lib/format.js';
import PushPanel from '../components/PushPanel.jsx';
import LinkedAccounts from '../components/LinkedAccounts.jsx';
import InstallHelp from '../components/InstallHelp.jsx';
import Icon from '../components/Icon.jsx';
import { Avatar, DemoBadge, Empty, ErrorBox, Field, Loading, StatusPill, useToast, PasswordInput } from '../components/ui.jsx';
import LocationFields from '../components/LocationFields.jsx';
import OrganizedTournaments from '../components/OrganizedTournaments.jsx';
import { actionLabel } from '../admin/Dashboard.jsx';

const TABS = [
  { key: 'inscriptions', label: 'Inscriptions', icon: 'ticket' },
  { key: 'tournois', label: 'Mes tournois', icon: 'crown' },
  { key: 'profil', label: 'Mon profil', icon: 'user' },
  { key: 'comptes', label: 'start.gg / Challonge', icon: 'external' },
  { key: 'notifications', label: 'Notifications', icon: 'bell' },
  { key: 'securite', label: 'Sécurité', icon: 'shield' },
];
// Organisateur : pas d'inscriptions ni de tournois joués, ses tournois en premier
const ORG_TABS = [
  { key: 'tournois', label: 'Mes tournois', icon: 'crown' },
  { key: 'profil', label: 'Mon profil', icon: 'user' },
  { key: 'comptes', label: 'start.gg / Challonge', icon: 'external' },
  { key: 'notifications', label: 'Notifications', icon: 'bell' },
  { key: 'securite', label: 'Sécurité', icon: 'shield' },
];

// Administrateur : ni inscriptions, ni tournois joués, ni liaison start.gg.
// Son profil sert de poste de pilotage de la plateforme.
const ADMIN_TABS = [
  { key: 'pilotage', label: 'Pilotage', icon: 'grid' },
  { key: 'profil', label: 'Mon profil', icon: 'user' },
  { key: 'notifications', label: 'Notifications', icon: 'bell' },
  { key: 'securite', label: 'Sécurité', icon: 'shield' },
];

export default function Profile() {
  useDocumentTitle('Profil');
  const { user, loading, isStaff } = useAuth();
  const [params, setParams] = useSearchParams();
  const isOrg = user?.role === 'organizer';
  const isAdmin = user?.role === 'admin';
  const tabs = isOrg ? ORG_TABS : user?.role === 'admin' ? ADMIN_TABS : TABS;
  const asked = params.get('onglet');
  const tab = tabs.some((t) => t.key === asked) ? asked : tabs[0].key;
  const stats = useFetch(user ? '/me/stats' : null, [user?.id, user?.avatar_url]);

  if (loading) return <main className="main"><Loading /></main>;
  if (!user) return <Navigate to="/connexion?suite=/profil" replace />;
  const s = stats.data;
  const go = (key) => setParams({ onglet: key }, { replace: true });

  return (
    <main className={`main profile-page${isAdmin ? ' is-admin' : ''}`}>
      <section className="profile-hero">
        <div className="profile-cover" aria-hidden="true" />
        <div className="profile-id">
          <div className="profile-avatar">
            <Avatar src={user.avatar_url} name={user.gamertag} className="xl" />
            <button className="profile-avatar-edit" onClick={() => go('profil')} aria-label="Changer ma photo" title="Changer ma photo">
              <Icon name="plus" size={14} stroke={3} />
            </button>
          </div>
          <div className="profile-names">
            <div className="eyebrow">{user.role === 'player' ? 'Gamer' : ROLE_LABELS[user.role]}{user.organization_name ? ` · ${user.organization_name}` : ''}</div>
            <h1 className="profile-title">{user.gamertag}</h1>
            <div className="row" style={{ gap: 6, marginTop: 8 }}>
              {user.main_character && <span className="pill grey">Main : {user.main_character}</span>}
              {user.city && <span className="pill grey">{user.commune ? `${user.commune}, ${user.city}` : user.city}</span>}
              {s?.startgg ? (
                <a href={s.startgg.url || '#'} target="_blank" rel="noreferrer" className="pill green">
                  ✔ start.gg {s.startgg.gamertag ? `· ${s.startgg.gamertag}` : ''}
                </a>
              ) : isAdmin ? (
                <span className="pill amber"><Icon name="shield" size={12} /> Accès complet</span>
              ) : (
                <button className="pill amber" style={{ cursor: 'pointer' }} onClick={() => go('comptes')}>Lier start.gg</button>
              )}
              <span className="pill grey">Membre depuis {fmtDateShort(user.created_at)}</span>
            </div>
          </div>
          <div className="profile-actions">
            <button className="btn btn-sm" onClick={() => go('profil')}><Icon name="settings" size={14} /> Modifier</button>
            {isStaff && (
              <Link to={user.role === 'organizer' ? '/admin/tournois' : '/admin'} className="btn btn-sm btn-primary">
                <Icon name="shield" size={14} /> {user.role === 'organizer' ? 'Espace organisateur' : 'Administration'}
              </Link>
            )}
          </div>
        </div>

        {isAdmin ? (
          <AdminStats a={s?.admin} />
        ) : isOrg ? (
          <div className="profile-stats">
            <Stat icon="crown" label="Tournois organisés" value={s?.organizer?.total} hint={s?.organizer?.private_count ? `dont ${s.organizer.private_count} privé(s)` : 'publiés sur le site'} />
            <Stat icon="calendar" label="À venir" value={s?.organizer?.upcoming} hint={s?.organizer?.drafts ? `+ ${s.organizer.drafts} brouillon(s)` : 'tournoi(s) programmé(s)'} />
            <Stat icon="users" label="Joueurs accueillis" value={s?.organizer?.players} hint={`${s?.organizer?.completed ?? 0} tournoi(s) terminé(s)`} />
            <Stat
              icon="clock"
              label="Prochain tournoi"
              value={s?.organizer?.next ? fmtDateShort(s.organizer.next.starts_at) : '—'}
              hint={s?.organizer?.next ? s.organizer.next.title : 'aucun programmé'}
              to={s?.organizer?.next ? `/tournois/${s.organizer.next.slug}` : '/admin/tournois/nouveau'}
            />
          </div>
        ) : (
        <div className="profile-stats">
          <Stat icon="ticket" label="À venir" value={s?.upcoming} hint="inscription(s)" />
          <Stat icon="swords" label="Tournois joués" value={s?.played} hint={s?.best_position ? `meilleur : ${s.best_position}${s.best_position === 1 ? 'er' : 'e'}` : 'résultats publiés'} />
          <Stat icon="crown" label="Podiums" value={s?.podiums} hint={s?.wins ? `dont ${s.wins} victoire(s)` : 'top 3'} />
          <Stat
            icon="list"
            label={s?.season?.name || 'Saison'}
            value={s?.season?.rank ? `#${s.season.rank}` : '—'}
            hint={s?.season ? `${s.season.points} pts${s.season.ranked ? ` · ${s.season.ranked} classés` : ''}` : 'pas encore de classement'}
            to={s?.season ? `/classements?id=${s.season.id}` : '/classements'}
          />
        </div>
        )}
      </section>

      {s?.imported_match && (
        <div className="alert info" style={{ marginTop: 12 }}>
          <b>Est-ce toi, « {s.imported_match.gamertag} » ?</b> Ce joueur a déjà {s.imported_match.tournaments} tournoi
          {s.imported_match.tournaments > 1 ? 's' : ''} sur start.gg. Relie ton compte start.gg pour récupérer ton palmarès et tes points au classement.{' '}
          <button className="linkbtn" onClick={() => go('comptes')}>Lier mon start.gg →</button>
        </div>
      )}

      <div className="profile-tabs" role="tablist">
        {tabs.map((t) => (
          <button key={t.key} role="tab" aria-selected={tab === t.key} className={tab === t.key ? 'on' : ''} onClick={() => go(t.key)}>
            <Icon name={t.icon} size={15} /> {t.label}
          </button>
        ))}
      </div>

      <div className="profile-content">

      {tab === 'pilotage' && <AdminCockpit a={s?.admin} />}
      {tab === 'inscriptions' && <MyRegistrations />}
      {tab === 'tournois' &&
        (['organizer', 'admin'].includes(user.role) ? (
          <div className="stack">
            <OrganizedTournaments onLink={() => go('comptes')} />
            {user.role === 'admin' && (
              <>
                <div className="sectionrow"><strong>Mes participations start.gg</strong></div>
                <MyParticipations onLink={() => go('comptes')} />
              </>
            )}
          </div>
        ) : (
          <MyParticipations onLink={() => go('comptes')} />
        ))}
      {tab === 'profil' && <ProfileForm />}
      {tab === 'comptes' && <LinkedAccounts />}
      {tab === 'notifications' && (
        <div className="stack">
          <PushPanel />
          <InstallHelp />
        </div>
      )}
      {tab === 'securite' && <Security />}
      </div>
    </main>
  );
}

const ordinal = (n) => (n === 1 ? '1er' : `${n}e`);

/** Tous les tournois start.gg joués dans l'année (profil start.gg lié). */
function MyParticipations({ onLink }) {
  const [year, setYear] = useState(null);
  const [refresh, setRefresh] = useState(0);
  const { data, loading, error, reload } = useFetch(`/me/participations?${year ? `year=${year}` : ''}${refresh ? '&refresh=1' : ''}`, [year, refresh]);

  if (loading && !data) return <Loading label="Récupération de tes tournois sur start.gg…" />;
  if (error) return <ErrorBox error={error} onRetry={reload} />;
  if (!data.linked) {
    return (
      <Empty title="Lie ton profil start.gg" action={<button className="btn btn-primary btn-sm" onClick={onLink}>Lier mon profil start.gg</button>}>
        Une fois ton profil lié, tous les tournois TEKKEN start.gg auxquels tu as participé cette année s'affichent ici, avec ta place finale.
      </Empty>
    );
  }
  const s = data.summary;
  return (
    <div className="stack">
      <div className="between" style={{ flexWrap: 'wrap' }}>
        <div className="tabs" style={{ margin: 0 }} role="tablist" aria-label="Année">
          {(data.years.length ? data.years : [data.year]).map((y) => (
            <button key={y} role="tab" aria-selected={y === data.year} className={`tab ${y === data.year ? 'on' : ''}`} onClick={() => setYear(y)}>
              {y}
            </button>
          ))}
        </div>
        <button className="btn btn-sm btn-ghost" onClick={() => setRefresh((r) => r + 1)} disabled={loading}>
          {loading ? 'Actualisation…' : 'Actualiser'}
        </button>
      </div>

      {data.repairing > 0 && (
        <div className="alert info">
          Récupération de {data.repairing > 1 ? `tes places dans ${data.repairing} tournois` : 'ta place dans 1 tournoi'} du site depuis start.gg… Recharge la page dans une minute : tes points et ton classement seront à jour.
        </div>
      )}

      <div className="part-summary">
        <div><b className="mono">{s.events}</b><span>tournoi{s.events > 1 ? 's' : ''} en {data.year}</span></div>
        <div><b className="mono">{s.best_placement ? ordinal(s.best_placement) : '—'}</b><span>meilleure place</span></div>
        <div><b className="mono">{s.top8}</b><span>top 8</span></div>
        <div><b className="mono">{s.podiums}</b><span>podium{s.podiums > 1 ? 's' : ''}</span></div>
      </div>

      {!data.events.length && <Empty title={`Aucun tournoi start.gg en ${data.year}`}>Tes prochaines participations apparaîtront ici automatiquement.</Empty>}

      {data.events.map((e) => (
        <article className="part-card" key={e.id}>
          <div className={`part-img ${e.tournament.image ? '' : 'empty'}`} style={e.tournament.image ? { backgroundImage: `url(${e.tournament.image})` } : undefined} />
          <div className="part-body">
            <div className="between" style={{ alignItems: 'flex-start' }}>
              <div style={{ minWidth: 0 }}>
                <b className="part-title">{e.tournament.name}</b>
                <div className="small">
                  {e.name !== e.tournament.name ? `${e.name} · ` : ''}
                  {fmtDateShort(e.startsAt)}
                  {e.online ? ' · en ligne' : e.tournament.city ? ` · ${e.tournament.city}` : ''}
                </div>
              </div>
              {e.placement ? (
                <div className={`part-place ${e.placement <= 3 ? `p${e.placement}` : e.placement <= 8 ? 'top8' : ''}`} title="Place finale">
                  <b>{ordinal(e.placement)}</b>
                  {e.entrants ? <small>/ {e.entrants}</small> : null}
                </div>
              ) : (
                <span className="pill grey">{e.completed ? 'Sans classement' : 'À venir / en cours'}</span>
              )}
            </div>
            <div className="row" style={{ marginTop: 10, gap: 6 }}>
              {e.game && <span className={`pill ${e.isTekken ? 'green' : 'grey'}`}>{e.game}</span>}
              {e.site && (
                <Link to={`/tournois/${e.site.slug}`} className="pill amber">
                  Sur Tekken CI{e.site.points ? ` · +${e.site.points} pts` : ''}
                </Link>
              )}
              {e.url && (
                <a href={e.url} target="_blank" rel="noreferrer" className="linkbtn" style={{ display: 'inline-flex', gap: 4, marginLeft: 'auto' }}>
                  start.gg <Icon name="external" size={12} />
                </a>
              )}
            </div>
          </div>
        </article>
      ))}
      <p className="note">
        Données start.gg du profil {data.gamertag || ''} · mises à jour {fmtDateTime(data.updated_at)}. Seuls les tournois importés sur Tekken CI comptent pour le classement.
      </p>
    </div>
  );
}

/** Administrateur : chiffres clés de toute la plateforme, chaque tuile mène à la page de gestion. */
function AdminStats({ a }) {
  const todo = a ? a.claims_pending + a.sync_errors : undefined;
  const todoHint = !a
    ? ''
    : todo
      ? [a.claims_pending && `${a.claims_pending} rattachement(s)`, a.sync_errors && `${a.sync_errors} erreur(s) de synchro`].filter(Boolean).join(' · ')
      : 'tout est en ordre';
  return (
    <div className="profile-stats">
      <Stat icon="users" label="Gamers" value={a?.players} hint={a ? `+${a.players_new} cette semaine · ${a.organizers} orga` : ''} to="/admin/joueurs" />
      <Stat icon="calendar" label="Tournois à venir" value={a?.upcoming} hint={a ? `${a.open} ouvert(s) aux inscriptions` : ''} to="/admin/tournois" />
      <Stat icon="shield" label="À traiter" value={todo} hint={todoHint} to={a?.claims_pending ? '/admin/joueurs' : '/admin/tournois'} alert={Boolean(todo)} />
      <Stat icon="bell" label="Abonnés push" value={a?.push_active} hint={a ? `${a.jobs_pending} notification(s) programmée(s)` : ''} to="/admin/notifications" />
    </div>
  );
}

const ADMIN_SHORTCUTS = [
  { to: '/admin/tournois/nouveau', icon: 'plus', label: 'Créer un tournoi' },
  { to: '/admin/import', icon: 'download', label: 'Importer un tournoi' },
  { to: '/admin/notifications', icon: 'megaphone', label: 'Envoyer une notification' },
  { to: '/admin/joueurs', icon: 'users', label: 'Gérer les comptes' },
  { to: '/admin/classements', icon: 'crown', label: 'Classements' },
  { to: '/admin/parametres', icon: 'settings', label: 'Paramètres' },
];

/** Onglet « Pilotage » : raccourcis d'administration et dernières actions sur la plateforme. */
function AdminCockpit({ a }) {
  return (
    <div className="stack">
      <div className="admin-shortcuts">
        {ADMIN_SHORTCUTS.map((x) => (
          <Link key={x.to} to={x.to} className="admin-shortcut">
            <Icon name={x.icon} size={18} />
            <span>{x.label}</span>
          </Link>
        ))}
      </div>
      <div className="panel">
        <div className="between">
          <div className="paneltitle">Dernières actions</div>
          <Link to="/admin/journal" className="linkbtn">Tout le journal</Link>
        </div>
        {!a && <Loading />}
        {a && !a.actions.length && <p className="small">Aucune action enregistrée.</p>}
        {a?.actions.map((x) => (
          <div className="mini" key={x.id}>
            <div>
              <b>{actionLabel(x.action)}</b>
              <span className="small">{x.actor || 'Système'} · {fmtDateTime(x.created_at)}</span>
            </div>
          </div>
        ))}
      </div>
      {a?.drafts > 0 && (
        <p className="note">
          {a.drafts} tournoi(s) en brouillon, non visibles des gamers. <Link to="/admin/tournois" className="linkbtn">Voir</Link>
        </p>
      )}
    </div>
  );
}

function Stat({ icon, label, value, hint, to, alert }) {
  const body = (
    <>
      <span className="profile-stat-icon"><Icon name={icon} size={16} /></span>
      <span className="profile-stat-label">{label}</span>
      <b className="mono">{value ?? '…'}</b>
      <small>{hint}</small>
    </>
  );
  const cls = `profile-stat${alert ? ' alert-stat' : ''}`;
  return to ? <Link to={to} className={cls}>{body}</Link> : <div className={cls}>{body}</div>;
}

function MyRegistrations() {
  const { data, loading, error, reload } = useFetch('/me/registrations');
  if (loading) return <Loading />;
  if (error) return <ErrorBox error={error} onRetry={reload} />;
  const now = Date.now();
  const upcoming = data.registrations.filter((r) => new Date(r.starts_at).getTime() > now - 12 * 3600e3 && !['completed', 'cancelled'].includes(r.tournament_status));
  const past = data.registrations.filter((r) => !upcoming.includes(r));
  const Row = ({ r }) => (
    <Link to={`/tournois/${r.slug}`} className="reg-card">
      <div className={`reg-card-img ${r.poster_url ? '' : 'empty'}`} style={r.poster_url ? { backgroundImage: `url(${r.poster_url})` } : undefined}>
        {!r.poster_url && <span>{r.title}</span>}
        {r.source && r.source !== 'manual' && <span className="source-badge">{r.source === 'startgg' ? 'start.gg' : 'Challonge'}</span>}
      </div>
      <div className="reg-card-body">
        <div className="between" style={{ alignItems: 'flex-start' }}>
          <div style={{ minWidth: 0 }}>
            <b className="reg-card-title">{r.title}</b> <DemoBadge show={r.is_demo} />
            <div className="small">
              {fmtDateTime(r.starts_at)}
              {r.venue ? ` · ${r.venue}` : ''}
              {r.game_version ? ` · ${r.game_version}` : ''}
            </div>
          </div>
          <StatusPill map={REGISTRATION_STATUS} value={r.status} />
        </div>
        <div className="row" style={{ marginTop: 10, gap: 6 }}>
          <StatusPill map={TOURNAMENT_STATUS} value={r.tournament_status} />
          {r.attendance_status ? <StatusPill map={ATTENDANCE_STATUS} value={r.attendance_status} /> : r.tournament_status === 'completed' && <span className="pill grey">Présence non pointée</span>}
          {r.position && <span className="pill blue">Position finale : {r.position}</span>}
        </div>
      </div>
    </Link>
  );
  return (
    <div className="stack">
      <strong>À venir</strong>
      {!upcoming.length && (
        <Empty title="Aucune inscription en cours" action={<Link to="/tournois" className="btn btn-primary btn-sm">Voir les tournois</Link>} />
      )}
      {upcoming.map((r) => <Row key={r.id} r={r} />)}
      {past.length > 0 && (
        <>
          <strong style={{ marginTop: 10 }}>Historique</strong>
          {past.map((r) => <Row key={r.id} r={r} />)}
        </>
      )}
    </div>
  );
}

function ProfileForm() {
  const { user, setUser } = useAuth();
  const toast = useToast();
  const [form, setForm] = useState({
    gamertag: user.gamertag,
    display_name: user.display_name || '',
    main_character: user.main_character || '',
    city: user.city || '',
    commune: user.commune || '',
    discord: user.discord || '',
    phone: user.phone || '',
  });
  const [errors, setErrors] = useState({});
  const [error, setError] = useState(null);
  const [saving, setSaving] = useState(false);
  const set = (k) => (e) => setForm({ ...form, [k]: e.target.value });

  const save = async (e) => {
    e.preventDefault();
    setSaving(true);
    setError(null);
    setErrors({});
    try {
      const { user: u } = await api.put('/me/profile', form);
      setUser(u);
      toast('Profil enregistré.');
    } catch (err) {
      setError(err);
      setErrors(err.fields || {});
    } finally {
      setSaving(false);
    }
  };

  return (
    <form onSubmit={save} noValidate>
      <div className="alert info">Seuls ta photo, ton gamertag, ton nom d'affichage, ton personnage, ta ville et tes résultats sont publics. E-mail, commune, Discord et téléphone restent privés.</div>
      <ProfilePhoto />
      <div className="form-grid">
        <Field label="Gamertag *" id="p-gt" error={errors.gamertag}>
          <input id="p-gt" className="input" value={form.gamertag} onChange={set('gamertag')} maxLength={40} required aria-invalid={Boolean(errors.gamertag)} />
        </Field>
        <Field label="Nom d'affichage" id="p-dn" error={errors.display_name}>
          <input id="p-dn" className="input" value={form.display_name} onChange={set('display_name')} maxLength={80} />
        </Field>
        <Field label="Personnage principal" id="p-mc">
          <input id="p-mc" className="input" value={form.main_character} onChange={set('main_character')} maxLength={60} />
        </Field>
        <Field label="Discord (privé)" id="p-dc" error={errors.discord}>
          <input id="p-dc" className="input" value={form.discord} onChange={set('discord')} maxLength={60} placeholder="Ex. joueur#0000" />
        </Field>
        <Field label="Téléphone (privé)" id="p-ph" error={errors.phone}>
          <input id="p-ph" className="input" type="tel" inputMode="tel" placeholder="07 07 07 07 07" value={form.phone} onChange={set('phone')} maxLength={30} />
        </Field>
      </div>
      <LocationFields
        idPrefix="p"
        city={form.city}
        commune={form.commune}
        errors={errors}
        onChange={({ city, commune }) => setForm((f) => ({ ...f, city, commune }))}
      />
      <Field label="E-mail" id="p-mail" help="L'adresse e-mail de connexion ne peut pas être modifiée ici.">
        <input id="p-mail" className="input" value={user.email} disabled />
      </Field>
      <ErrorBox error={error} />
      <button className="btn btn-primary btn-block" style={{ marginTop: 16 }} disabled={saving}>
        {saving ? 'Enregistrement…' : 'Enregistrer'}
      </button>
    </form>
  );
}

/** Photo de profil : envoi immédiat (5 Mo max). */
function ProfilePhoto() {
  const { user, setUser } = useAuth();
  const toast = useToast();
  const [busy, setBusy] = useState(false);
  const upload = async (file) => {
    if (!file) return;
    if (!['image/jpeg', 'image/png', 'image/webp'].includes(file.type)) return toast('Formats acceptés : JPG, PNG ou WebP.', 'error');
    if (file.size > 5 * 1024 * 1024) return toast('Photo trop lourde : 5 Mo maximum.', 'error');
    setBusy(true);
    try {
      const fd = new FormData();
      fd.append('avatar', file);
      const { user: u } = await api.upload('/me/avatar', fd);
      setUser(u);
      toast('Photo mise à jour.');
    } catch (e) {
      toast(e.message, 'error');
    } finally {
      setBusy(false);
    }
  };
  const remove = async () => {
    const { user: u } = await api.del('/me/avatar');
    setUser(u);
  };
  return (
    <div className="field">
      <span className="label-strong">Photo de profil</span>
      <div className="avatar-pick">
        <div className={`avatar-preview ${user.avatar_url ? 'has' : ''}`}>
          {user.avatar_url ? <img src={user.avatar_url} alt="Ta photo" /> : <Icon name="user" size={28} />}
        </div>
        <label className="btn btn-sm" htmlFor="p-photo" style={{ cursor: 'pointer' }}>{busy ? 'Envoi…' : user.avatar_url ? 'Changer' : 'Ajouter une photo'}</label>
        <input id="p-photo" type="file" accept="image/jpeg,image/png,image/webp" className="sr-only" disabled={busy} onChange={(e) => upload(e.target.files[0])} />
        {user.avatar_url && <button type="button" className="btn btn-sm btn-ghost" onClick={remove}>Retirer</button>}
      </div>
      <span className="field-help">JPG, PNG ou WebP · 5 Mo maximum.</span>
    </div>
  );
}

function Security() {
  const toast = useToast();
  const [sessions, setSessions] = useState(null);
  const [pw, setPw] = useState({ current_password: '', new_password: '' });
  const [errors, setErrors] = useState({});
  const [error, setError] = useState(null);
  const load = () => api.get('/auth/sessions').then((d) => setSessions(d.sessions)).catch(setError);
  useEffect(() => {
    load();
  }, []);

  const logoutOthers = async () => {
    const r = await api.post('/auth/logout-others');
    toast(`${r.revoked} autre(s) session(s) déconnectée(s).`);
    load();
  };
  const changePw = async (e) => {
    e.preventDefault();
    setErrors({});
    setError(null);
    try {
      await api.post('/auth/change-password', pw);
      setPw({ current_password: '', new_password: '' });
      toast('Mot de passe modifié. Les autres sessions ont été déconnectées.');
      load();
    } catch (err) {
      setErrors(err.fields || {});
      setError(err);
    }
  };

  return (
    <div className="stack">
      <div className="panel">
        <div className="between">
          <div className="paneltitle">Sessions actives</div>
          <button className="btn btn-sm btn-danger" onClick={logoutOthers} disabled={!sessions || sessions.length < 2}>
            Déconnecter les autres
          </button>
        </div>
        {!sessions && <Loading />}
        {sessions?.map((s) => (
          <div className="mini" key={s.id}>
            <div>
              <b>{s.current ? 'Cet appareil' : (s.user_agent || 'Appareil').slice(0, 60)}</b>
              <span className="small">Connecté le {fmtDateShort(s.created_at)} · actif {fmtDateShort(s.last_seen_at)}</span>
            </div>
            {s.current && <span className="pill green">Actuelle</span>}
          </div>
        ))}
      </div>
      <form className="panel" onSubmit={changePw} noValidate>
        <div className="paneltitle">Changer de mot de passe</div>
        <Field label="Mot de passe actuel" id="cp" error={errors.current_password}>
          <PasswordInput id="cp" value={pw.current_password} onChange={(e) => setPw({ ...pw, current_password: e.target.value })} autoComplete="current-password" />
        </Field>
        <Field label="Nouveau mot de passe" id="np" error={errors.new_password} help="8 caractères minimum.">
          <PasswordInput id="np" value={pw.new_password} onChange={(e) => setPw({ ...pw, new_password: e.target.value })} autoComplete="new-password" />
        </Field>
        <ErrorBox error={error} />
        <button className="btn btn-primary" style={{ marginTop: 14 }}>
          Modifier
        </button>
      </form>
      <p className="note">
        Pour supprimer ton compte, contacte l'organisation. <Link className="linkbtn" to="/confidentialite">Confidentialité</Link>
      </p>
    </div>
  );
}
