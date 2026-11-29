import { useEffect, useState } from 'react';
import { Link, Navigate, NavLink, Outlet, useLocation } from 'react-router-dom';
import { useAuth } from '../lib/auth.jsx';
import { ROLE_LABELS } from '../lib/format.js';
import Icon from '../components/Icon.jsx';
import { Brand, Loading } from '../components/ui.jsx';
import UserMenu from '../components/UserMenu.jsx';

const SECTIONS = [
  {
    title: 'Menu principal',
    items: [
      { to: '/admin', label: 'Tableau de bord', icon: 'grid', end: true },
      { to: '/admin/tournois', label: 'Tournois', icon: 'swords' },
      { to: '/admin/import', label: 'Importer start.gg / Challonge', icon: 'download' },
      { to: '/admin/inscriptions', label: 'Inscriptions', icon: 'ticket' },
      { to: '/admin/check-in', label: 'Check-in / Présences', icon: 'check' },
      { to: '/admin/resultats', label: 'Résultats & rankings', icon: 'crown' },
    ],
  },
  {
    title: 'Communication',
    items: [
      { to: '/admin/annonces', label: 'Annonces & Rankings', icon: 'megaphone' },
      { to: '/admin/notifications', label: 'Notifications', icon: 'bell' },
      { to: '/admin/programmation', label: 'Programmation', icon: 'clock' },
    ],
  },
  {
    title: 'Administration',
    adminOnly: true,
    items: [
      { to: '/admin/joueurs', label: 'Joueurs & rôles', icon: 'users' },
      { to: '/admin/classements', label: 'Saisons & barèmes', icon: 'list' },
      { to: '/admin/parametres', label: 'Paramètres', icon: 'settings' },
      { to: '/admin/journal', label: "Journal d'audit", icon: 'history' },
    ],
  },
];

export default function AdminLayout() {
  const { user, loading, isStaff, isAdmin } = useAuth();
  const [open, setOpen] = useState(false);
  const { pathname } = useLocation();
  useEffect(() => {
    setOpen(false);
    window.scrollTo(0, 0);
  }, [pathname]);

  if (loading) return <Loading />;
  if (!user) return <Navigate to="/connexion?suite=/admin" replace />;
  if (!isStaff)
    return (
      <main className="main narrow">
        <div className="alert error">Accès réservé aux organisateurs et administrateurs.</div>
        <Link to="/" className="btn">Retour à l'accueil</Link>
      </main>
    );

  return (
    <div className="admin">
      <header className="adminbar">
        <div className="row adminbar-left" style={{ gap: 12 }}>
          <button className="circlebtn admin-mobile-menu" onClick={() => setOpen(!open)} aria-label="Menu" aria-expanded={open}>
            <Icon name={open ? 'x' : 'menu'} size={17} />
          </button>
          <Brand suffix="Administration" />
        </div>
        <div className="row adminbar-right" style={{ gap: 12 }}>
          <Link to="/" className="small adminbar-site" style={{ color: '#9aa2af' }}>
            Voir le site
          </Link>
          <span className="pill grey adminbar-role">{ROLE_LABELS[user.role]}</span>
          <UserMenu />
        </div>
      </header>
      <div className="adminlayout">
        {open && <div className="scrim" onClick={() => setOpen(false)} />}
        <aside className={`sidebar ${open ? 'open' : ''}`} aria-label="Menu d'administration">
          {SECTIONS.filter((s) => !s.adminOnly || isAdmin).map((s) => (
            <div key={s.title}>
              <div className="sidehead">{s.title}</div>
              {s.items.map((i) => (
                <NavLink key={i.to} to={i.to} end={i.end} className="sideitem">
                  <Icon name={i.icon} size={16} /> {i.label}
                </NavLink>
              ))}
            </div>
          ))}
        </aside>
        <main className="adminmain">
          <Outlet />
        </main>
      </div>
    </div>
  );
}

export function AdminHead({ title, sub, actions }) {
  return (
    <div className="adminhead">
      <div>
        <h1>{title}</h1>
        {sub && <p>{sub}</p>}
      </div>
      {actions && <div className="row">{actions}</div>}
    </div>
  );
}
