import { Link } from 'react-router-dom';
import { useAuth } from '../lib/auth.jsx';

const LINK_PAGE = '/profil?onglet=comptes';

/**
 * Grand bouton « Lier mon compte start.gg » (accueil).
 * Visiteur → connexion puis page de liaison ; connecté sans liaison → page de liaison ; déjà lié → rien.
 */
export default function StartggCta() {
  const { user } = useAuth();
  if (user === undefined || user?.startgg_linked || user?.role === 'admin') return null;
  const organizer = user && ['organizer', 'admin'].includes(user.role);
  const to = user ? LINK_PAGE : `/connexion?suite=${encodeURIComponent(LINK_PAGE)}`;
  return (
    <section className="sgg-cta" aria-label="Lier son compte start.gg">
      <div className="sgg-cta-text">
        <b>{organizer ? 'Publie tes tournois automatiquement' : 'Lie ton compte start.gg'}</b>
        <span>
          {organizer
            ? 'Relie ton profil start.gg : tous tes tournois Tekken apparaissent ici tout seuls et sont annoncés aux gamers.'
            : 'Retrouve tes inscriptions, tes résultats et tes points start.gg directement sur ton profil.'}
        </span>
      </div>
      <div className="sgg-cta-actions">
        <Link to={to} className="btn btn-primary sgg-cta-btn">
          {user ? 'Lier mon compte start.gg' : 'Se connecter et lier start.gg'}
        </Link>
        {!user && (
          <Link to={`/inscription?suite=${encodeURIComponent(LINK_PAGE)}`} className="linkbtn">
            Pas encore de compte ? Inscris-toi
          </Link>
        )}
        <Link to="/guide/start-gg" className="linkbtn">Comment ça marche ?</Link>
      </div>
    </section>
  );
}
