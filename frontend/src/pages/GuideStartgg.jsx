import { Link } from 'react-router-dom';
import { useDocumentTitle } from '../lib/hooks.js';
import { useAuth } from '../lib/auth.jsx';
import { BackLink } from '../components/ui.jsx';
import Icon from '../components/Icon.jsx';

const LINK_PAGE = '/profil?onglet=comptes';

/** Guide pas à pas : lier son compte start.gg (gamers et organisateurs). */
export default function GuideStartgg() {
  useDocumentTitle('Guide : lier start.gg');
  const { user } = useAuth();
  const showOrga = !user || user.role !== 'player';
  const go = user ? LINK_PAGE : `/connexion?suite=${encodeURIComponent(LINK_PAGE)}`;

  return (
    <main className="main narrow guide">
      <BackLink to="/" label="Accueil" />
      <div className="eyebrow">Guide</div>
      <h1 className="h2" style={{ margin: '6px 0 8px' }}>Lier ton compte start.gg</h1>
      <p className="sub">
        3 minutes, une seule fois. Ensuite, tes inscriptions, tes résultats et tes points start.gg s'affichent tout seuls sur ton profil.
        Organisateur ? Tes tournois sont publiés automatiquement sur le site.
      </p>

      <div className="panel guide-why">
        <div className="paneltitle">Comment le site sait que c’est bien toi ?</div>
        <p className="small" style={{ margin: 0 }}>
          Tu confirmes avec le mot de passe de ton compte Tekken Côte d'Ivoire, puis avec un code à 6 chiffres reçu par e-mail. Si tu préfères,
          l'ancienne méthode (code dans ta bio start.gg) reste disponible.
        </p>
      </div>

      <h2 className="guide-h">Les étapes</h2>
      <ol className="guide-steps">
        <li>
          <b>Connecte-toi sur Tekken Côte d'Ivoire</b>
          <span>Pas encore de compte ? Crée-le d'abord (gamer ou organisateur).</span>
        </li>
        <li>
          <b>Ouvre « Lier mon compte start.gg »</b>
          <span>
            Bouton sur l'accueil, ou menu de ta photo → <i>Lier mon compte start.gg</i>, ou <i>Profil → start.gg / Challonge</i>.
          </span>
        </li>
        <li>
          <b>Copie l'adresse de ton profil start.gg</b>
          <span>
            Sur <a href="https://www.start.gg/" target="_blank" rel="noreferrer" className="linkbtn">start.gg</a> (connecté), clique sur ta photo en haut à
            droite puis sur ton profil. Copie l'adresse de la page :
          </span>
          <code className="guide-url">https://www.start.gg/user/1a2b3c4d</code>
        </li>
        <li>
          <b>Colle-la sur le site</b>
          <span>Le site recherche le profil et affiche ton pseudo start.gg : vérifie que c'est bien toi, puis clique sur « C'est bien moi : continuer ».</span>
        </li>
        <li>
          <b>Confirme avec ton mot de passe</b>
          <span>Coche « Ce profil est le mien » et entre le mot de passe de ton compte Tekken Côte d'Ivoire.</span>
        </li>
        <li>
          <b>Entre le code reçu par e-mail</b>
          <span>
            Un code à 6 chiffres arrive sur ton adresse e-mail (pense aux spams). Saisis-le : ton profil est lié immédiatement
            {showOrga ? ' et, pour un organisateur, tes tournois start.gg sont publiés dans la foulée' : ''}.
          </span>
        </li>
      </ol>

      {user?.role !== 'admin' && <div className="row" style={{ marginTop: 18 }}>
        <Link to={go} className="btn btn-primary">
          {user ? 'Lier mon compte start.gg maintenant' : 'Se connecter et lier start.gg'}
        </Link>
        {!user && (
          <Link to={`/inscription?suite=${encodeURIComponent(LINK_PAGE)}`} className="btn btn-ghost">
            Créer un compte
          </Link>
        )}
      </div>}

      <h2 className="guide-h">Et après ?</h2>
      <div className="stack">
        <div className="panel">
          <div className="paneltitle">
            <Icon name="user" size={15} /> Gamer
          </div>
          <ul className="guide-list">
            <li>Tes inscriptions aux tournois start.gg apparaissent dans <i>Profil → Inscriptions</i>.</li>
            <li>Tous tes tournois start.gg de l'année, avec ta place finale, dans <i>Profil → Mes tournois</i>.</li>
            <li>Tes résultats des tournois du site sont rattachés à ton profil et comptent dans le classement annuel.</li>
          </ul>
        </div>
        <div className="panel">
          <div className="paneltitle">
            <Icon name="crown" size={15} /> Organisateur
          </div>
          <ul className="guide-list">
            <li>Tes tournois Tekken start.gg (passés et à venir) sont publiés sur le site automatiquement, vérification toutes les 15 minutes.</li>
            <li>Ils apparaissent sur ta page organisateur et dans <i>Profil → Mes tournois</i> (bouton « Rechercher maintenant »).</li>
            <li>
              Les gamers reçoivent une notification « Nouveau tournoi » dès sa publication, puis un rappel à 8 h, 14 h et 20 h jusqu'à la clôture
              des inscriptions.
            </li>
            <li>
              Un tournoi non répertorié dans la recherche start.gg n'est pas trouvé tout seul : ajoute-le avec son lien dans{' '}
              <i>Espace organisateur → Importer un tournoi</i>.
            </li>
          </ul>
        </div>
      </div>

      <h2 className="guide-h">Questions fréquentes</h2>
      <div className="stack guide-faq">
        <details className="panel">
          <summary>Je n'ai pas de compte start.gg</summary>
          <p className="small">Crée-le gratuitement sur start.gg, puis reviens suivre ce guide. Tu peux utiliser le site sans start.gg, mais tes résultats start.gg n'y seront pas rattachés.</p>
        </details>
        {(
          <details className="panel">
            <summary>Je n'ai pas reçu le code par e-mail</summary>
            <p className="small">
              Regarde dans les spams et « Promotions ». Le code est valable 15 minutes ; sinon clique sur « Pas reçu de code ? En demander un nouveau »
              et entre à nouveau ton mot de passe.
            </p>
          </details>
        )}
        {(
          <details className="panel">
            <summary>Ancienne méthode : « Le code n'apparaît pas encore dans ta bio »</summary>
            <p className="small">
              Vérifie que tu as bien cliqué sur <i>Save</i> sur start.gg, que le code est complet (avec « TCI- ») et que c'est bien le profil dont tu as
              collé l'adresse. Attends quelques secondes puis clique à nouveau sur « Vérifier ».
            </p>
          </details>
        )}
        <details className="panel">
          <summary>Je dois aller lire un e-mail ou changer d'appli pendant la liaison</summary>
          <p className="small">Pas de souci : ta demande reste en cours et tu reprends à la même étape en revenant sur la page « start.gg / Challonge » de ton profil.</p>
        </details>
        {(
          <details className="panel">
            <summary>Quelqu'un peut-il lier mon profil start.gg à sa place ?</summary>
            <p className="small">
              Un profil déjà lié à un compte ne peut pas être lié à un autre. Si tu vois ton profil lié à un compte qui n'est pas le tien, préviens
              l'organisation : chaque liaison est enregistrée et une usurpation entraîne la suspension du compte.
            </p>
          </details>
        )}
        {(
          <details className="panel">
            <summary>Ancienne méthode : est-ce que je peux retirer le code de ma bio ?</summary>
            <p className="small">Oui, dès que le site affiche « Profil start.gg lié ». Il ne sert qu'une fois.</p>
          </details>
        )}
        <details className="panel">
          <summary>Je me suis trompé de profil</summary>
          <p className="small">Dans <i>Profil → start.gg / Challonge</i>, clique sur « Délier », puis recommence avec le bon profil.</p>
        </details>
      </div>
    </main>
  );
}
