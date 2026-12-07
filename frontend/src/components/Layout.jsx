import { Link, NavLink, Outlet, useLocation } from 'react-router-dom';
import { useEffect } from 'react';
import Icon from './Icon.jsx';
import { Brand } from './ui.jsx';
import UserMenu from './UserMenu.jsx';
import PushOnboarding from './PushOnboarding.jsx';
import { useAuth } from '../lib/auth.jsx';
import { catchUpMissedNotifications } from '../lib/missedNotifications.js';

const NAV = [
  { to: '/', label: 'Accueil', icon: 'home', end: true },
  { to: '/tournois', label: 'Tournois', icon: 'swords' },
  { to: '/resultats', label: 'Résultats', icon: 'results' },
  { to: '/classements', label: 'Ranking', icon: 'crown' },
  { to: '/profil', label: 'Profil', icon: 'user' },
];

export default function Layout() {
  const { user, isStaff } = useAuth();
  const { pathname } = useLocation();
  useEffect(() => {
    window.scrollTo(0, 0);
  }, [pathname]);

  // Notifications du jour manquées (téléphone hors connexion, appli fermée…) : affichées en
  // notifications flottantes à l'ouverture, au retour d'internet et au retour sur l'appli.
  // Petit délai : le téléphone reçoit d'abord celles gardées par le service push, sans doublon.
  const userId = user?.id;
  useEffect(() => {
    if (!userId) return undefined;
    let timer;
    const later = (opts) => {
      clearTimeout(timer);
      timer = setTimeout(() => catchUpMissedNotifications(opts), 5000);
    };
    const onVisible = () => document.visibilityState === 'visible' && later();
    const onOnline = () => later({ minIntervalMs: 0 });
    later({ minIntervalMs: 0 });
    window.addEventListener('online', onOnline);
    document.addEventListener('visibilitychange', onVisible);
    return () => {
      clearTimeout(timer);
      window.removeEventListener('online', onOnline);
      document.removeEventListener('visibilitychange', onVisible);
    };
  }, [userId]);

  return (
    <div className="app">
      <header className="topbar">
        <div className="topbar-inner">
          <Brand />
          <nav className="desktop-nav" aria-label="Navigation principale">
            {NAV.map((n) => (
              <NavLink key={n.to} to={n.to} end={n.end}>
                {n.label === 'Ranking' ? 'Classements' : n.label}
              </NavLink>
            ))}
            {isStaff && <NavLink to="/admin">Administration</NavLink>}
          </nav>
          <div className="top-actions">
            {user ? (
              <>
                <Link to="/notifications" className="circlebtn" aria-label={`Notifications (${user.unread_notifications} non lues)`}>
                  <Icon name="bell" size={17} />
                  {user.unread_notifications > 0 && <span className="dot-badge">{user.unread_notifications > 9 ? '9+' : user.unread_notifications}</span>}
                </Link>
                <UserMenu />
              </>
            ) : (
              <>
                <Link to="/connexion" className="btn btn-sm btn-ghost">
                  Connexion
                </Link>
                <Link to="/inscription" className="btn btn-sm btn-primary hide-xs">
                  Créer un compte
                </Link>
              </>
            )}
          </div>
        </div>
      </header>

      <Outlet />
      <PushOnboarding />

      <nav className="bottomnav" aria-label="Navigation principale">
        {NAV.map((n) => (
          <NavLink key={n.to} to={n.to} end={n.end}>
            <Icon name={n.icon} size={19} />
            {n.label}
          </NavLink>
        ))}
      </nav>
    </div>
  );
}
