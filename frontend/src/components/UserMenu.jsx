import { useEffect, useRef, useState } from 'react';
import { Link, useLocation, useNavigate } from 'react-router-dom';
import { useAuth } from '../lib/auth.jsx';
import { ROLE_LABELS } from '../lib/format.js';
import Icon from './Icon.jsx';
import { Avatar } from './ui.jsx';

/** Menu déroulant ouvert en cliquant sur la photo de profil (en-tête). */
export default function UserMenu() {
  const { user, logout, isStaff } = useAuth();
  const [open, setOpen] = useState(false);
  const ref = useRef(null);
  const navigate = useNavigate();
  const { pathname } = useLocation();

  // Fermeture : changement de page, clic à l'extérieur, touche Échap
  useEffect(() => setOpen(false), [pathname]);
  useEffect(() => {
    if (!open) return undefined;
    const onDown = (e) => ref.current && !ref.current.contains(e.target) && setOpen(false);
    const onKey = (e) => e.key === 'Escape' && setOpen(false);
    document.addEventListener('mousedown', onDown);
    document.addEventListener('touchstart', onDown);
    document.addEventListener('keydown', onKey);
    return () => {
      document.removeEventListener('mousedown', onDown);
      document.removeEventListener('touchstart', onDown);
      document.removeEventListener('keydown', onKey);
    };
  }, [open]);

  if (!user) return null;
  const signOut = async () => {
    setOpen(false);
    await logout();
    navigate('/');
  };

  return (
    <div className="user-menu" ref={ref}>
      <button
        type="button"
        className={`user-menu-trigger ${open ? 'on' : ''}`}
        onClick={() => setOpen((o) => !o)}
        aria-haspopup="menu"
        aria-expanded={open}
        aria-label="Menu du compte"
      >
        <Avatar src={user.avatar_url} name={user.gamertag} />
      </button>
      {open && (
        <div className="user-menu-panel" role="menu">
          <div className="user-menu-head">
            <Avatar src={user.avatar_url} name={user.gamertag} />
            <div style={{ minWidth: 0 }}>
              <b>{user.gamertag}</b>
              <span>{ROLE_LABELS[user.role]}</span>
            </div>
          </div>
          <Link to="/profil" role="menuitem" className="user-menu-item">
            <Icon name="user" size={16} /> Mon profil
          </Link>
          {user.role === 'organizer' ? (
            <Link to="/profil?onglet=tournois" role="menuitem" className="user-menu-item">
              <Icon name="crown" size={16} /> Mes tournois
            </Link>
          ) : user.role === 'admin' ? null : (
            <Link to="/profil?onglet=inscriptions" role="menuitem" className="user-menu-item">
              <Icon name="ticket" size={16} /> Mes inscriptions
            </Link>
          )}
          {user.role !== 'admin' && (
            <Link to="/profil?onglet=comptes" role="menuitem" className="user-menu-item">
              <Icon name="external" size={16} /> {user.startgg_linked ? 'Mon compte start.gg' : 'Lier mon compte start.gg'}
              {!user.startgg_linked && <span className="user-menu-count">!</span>}
            </Link>
          )}
          <Link to="/notifications" role="menuitem" className="user-menu-item">
            <Icon name="bell" size={16} /> Notifications
            {user.unread_notifications > 0 && <span className="user-menu-count">{user.unread_notifications}</span>}
          </Link>
          {isStaff && (
            <Link to={user.role === 'organizer' ? '/admin/tournois' : '/admin'} role="menuitem" className="user-menu-item">
              <Icon name="shield" size={16} /> {user.role === 'organizer' ? 'Espace organisateur' : 'Administration'}
            </Link>
          )}
          <div className="user-menu-sep" />
          <button type="button" role="menuitem" className="user-menu-item danger" onClick={signOut}>
            <Icon name="logout" size={16} /> Se déconnecter
          </button>
        </div>
      )}
    </div>
  );
}
