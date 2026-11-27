import { Link } from 'react-router-dom';
import { useConfig } from '../lib/auth.jsx';
import { useDocumentTitle } from '../lib/hooks.js';
import InstallHelp from '../components/InstallHelp.jsx';

export function Privacy() {
  useDocumentTitle('Confidentialité');
  const config = useConfig();
  return (
    <main className="main narrow">
      <div className="eyebrow">Données personnelles</div>
      <h1 className="h2">Confidentialité</h1>
      <div className="panel" style={{ marginTop: 14 }}>
        <p>{config.privacy_text || 'Chargement…'}</p>
      </div>
      <div className="panel">
        <div className="paneltitle">Ce qui est public</div>
        <p>Gamertag, nom d'affichage, personnage principal, ville (si renseignés), résultats et points de classement.</p>
      </div>
      <div className="panel">
        <div className="paneltitle">Ce qui reste privé</div>
        <p>Adresse e-mail, téléphone, identifiant Discord, informations saisies lors de l'inscription. Ces données ne sont visibles que par l'organisation du tournoi concerné.</p>
      </div>
      <div style={{ marginTop: 12 }}>
        <InstallHelp />
      </div>
    </main>
  );
}

export function NotFound() {
  useDocumentTitle('Page introuvable');
  return (
    <main className="main narrow">
      <div className="eyebrow">Erreur 404</div>
      <h1 className="h1" style={{ fontSize: 32 }}>Page introuvable.</h1>
      <p className="sub">Cette page n'existe pas ou n'est plus disponible.</p>
      <Link to="/" className="btn btn-primary" style={{ marginTop: 18 }}>
        Retour à l'accueil
      </Link>
    </main>
  );
}
