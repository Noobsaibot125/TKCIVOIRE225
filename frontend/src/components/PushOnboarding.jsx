import { useEffect, useState } from 'react';
import { useLocation } from 'react-router-dom';
import { useAuth, useConfig } from '../lib/auth.jsx';
import { currentSubscription, enablePush, ensurePushRegistered, isIos, isStandalone, pushSupported } from '../lib/push.js';
import { Modal, useToast } from './ui.jsx';
import Icon from './Icon.jsx';

const DISMISS_KEY = 'tci_push_prompt_dismissed'; // partagé avec PushPrompt (accueil)
const DISMISS_DAYS = 3;
const SYNCED_KEY = 'tci_push_synced_user';

function dismissedRecently() {
  try {
    return Date.now() - Number(localStorage.getItem(DISMISS_KEY) || 0) < DISMISS_DAYS * 86400000;
  } catch {
    return false;
  }
}
function remember(key, value) {
  try {
    localStorage.setItem(key, value);
  } catch {
    /* stockage indisponible */
  }
}

const HIDDEN_ON = /^\/(connexion|inscription|mot-de-passe|verification)/;

/**
 * Dès la connexion (et donc juste après l'inscription) :
 * - autorisation déjà accordée → l'appareil est enregistré automatiquement, sans question ;
 * - jamais demandée → une fenêtre propose d'activer les notifications (le navigateur
 *   exige un clic de l'utilisateur, on ne peut pas les activer à sa place) ;
 * - Android → après activation, on montre comment afficher les notifications en pop-up.
 */
export default function PushOnboarding() {
  const { user } = useAuth();
  const config = useConfig();
  const toast = useToast();
  const { pathname } = useLocation();
  const [step, setStep] = useState(null); // null | 'ask' | 'popup'
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState(null);
  const vapid = config?.vapid_public_key;

  const eligible = Boolean(user && vapid && pushSupported() && !(isIos() && !isStandalone()));

  // Autorisation déjà accordée : réenregistrement silencieux (une fois par compte et par navigateur)
  useEffect(() => {
    if (!eligible || Notification.permission !== 'granted') return;
    let synced = null;
    try {
      synced = localStorage.getItem(SYNCED_KEY);
    } catch {
      /* ignore */
    }
    currentSubscription()
      .then((sub) => (!sub || synced !== String(user.id) ? ensurePushRegistered(vapid) : sub))
      .then(() => remember(SYNCED_KEY, String(user.id)))
      .catch(() => {});
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [eligible, user?.id, vapid]);

  // Jamais demandée : on propose dès la première page après la connexion / l'inscription
  useEffect(() => {
    if (eligible && !step && Notification.permission === 'default' && !dismissedRecently() && !HIDDEN_ON.test(pathname)) setStep('ask');
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [eligible, pathname]);

  if (!step || HIDDEN_ON.test(pathname)) return null;

  const later = () => {
    remember(DISMISS_KEY, String(Date.now()));
    setStep(null);
  };
  const enable = async () => {
    setBusy(true);
    setError(null);
    try {
      await enablePush(vapid);
      remember(SYNCED_KEY, String(user.id));
      if (/android/i.test(navigator.userAgent)) setStep('popup');
      else {
        toast('Notifications activées sur cet appareil.');
        setStep(null);
      }
    } catch (e) {
      setError(e.message);
    } finally {
      setBusy(false);
    }
  };

  if (step === 'popup') {
    return (
      <Modal title="Notifications activées ✔" onClose={() => setStep(null)}>
        <p className="small" style={{ marginTop: 0 }}>
          Pour qu'elles s'affichent <b>en grand sur l'écran</b> (et pas seulement dans la barre du haut), fais ce réglage une fois :
        </p>
        <ol className="small" style={{ paddingLeft: 18 }}>
          <li>Ouvre les réglages de notification de ce site avec le bouton ci-dessous (ou appuie longuement sur une notification Tekken CI → ⚙️).</li>
          <li>
            Active <b>« Afficher en pop-up »</b> (selon le téléphone : <i>Afficher à l'écran</i>, <i>Notification flottante</i>).
          </li>
        </ol>
        <p className="note" style={{ marginTop: 0 }}>
          Beaucoup de téléphones (Samsung, Pixel…) l'affichent déjà en pop-up. Sur Xiaomi, Redmi, Oppo, Tecno, Infinix… ce réglage est désactivé
          par défaut : le site ne peut pas le changer à ta place.
        </p>
        <div className="row">
          <button className="btn btn-primary" onClick={() => setStep(null)}>
            C'est compris
          </button>
        </div>
      </Modal>
    );
  }

  return (
    <Modal title="Ne rate aucun tournoi" onClose={later}>
      <div className="row" style={{ gap: 12, alignItems: 'flex-start', marginBottom: 12 }}>
        <Icon name="bell" size={28} />
        <p className="small" style={{ margin: 0 }}>
          Active les notifications pour recevoir sur ce téléphone les <b>nouveaux tournois</b>, les <b>rappels</b> avant tes matchs et les{' '}
          <b>changements de dernière minute</b>. Tu pourras les couper à tout moment dans ton profil.
        </p>
      </div>
      {error && <p className="field-error">{error}</p>}
      <div className="row">
        <button className="btn btn-primary" onClick={enable} disabled={busy}>
          {busy ? 'Activation…' : 'Activer les notifications'}
        </button>
        <button className="btn btn-ghost" onClick={later}>
          Plus tard
        </button>
      </div>
    </Modal>
  );
}
