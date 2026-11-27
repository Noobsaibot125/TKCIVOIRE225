import { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { useAuth, useConfig } from '../lib/auth.jsx';
import { currentSubscription, enablePush, isIos, isStandalone, pushSupported } from '../lib/push.js';
import { useToast } from './ui.jsx';
import Icon from './Icon.jsx';

const DISMISS_KEY = 'tci_push_prompt_dismissed';
const DISMISS_DAYS = 3;

function dismissedRecently() {
  try {
    const t = Number(localStorage.getItem(DISMISS_KEY) || 0);
    return Date.now() - t < DISMISS_DAYS * 86400000;
  } catch {
    return false;
  }
}

/**
 * Accueil : invite le gamer connecté à activer les notifications sur ce téléphone.
 * Sans cette activation, les annonces et rappels n'arrivent que dans la cloche du site.
 */
export default function PushPrompt() {
  const { user } = useAuth();
  const config = useConfig();
  const toast = useToast();
  const [show, setShow] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState(null);
  const iosBrowser = isIos() && !isStandalone();
  const blocked = !iosBrowser && pushSupported() && Notification.permission === 'denied';

  useEffect(() => {
    if (!user || !config?.vapid_public_key || dismissedRecently()) return setShow(false);
    if (iosBrowser) return setShow(true); // iPhone : il faut d'abord ajouter le site à l'écran d'accueil
    if (!pushSupported()) return setShow(false);
    if (Notification.permission === 'denied') return setShow(true); // bloquées : on explique comment les réautoriser
    currentSubscription()
      .then((sub) => setShow(!sub))
      .catch(() => setShow(true));
  }, [user, config, iosBrowser]);

  if (!show) return null;
  const dismiss = () => {
    try {
      localStorage.setItem(DISMISS_KEY, String(Date.now()));
    } catch {
      /* stockage indisponible */
    }
    setShow(false);
  };
  const enable = async () => {
    setBusy(true);
    setError(null);
    try {
      await enablePush(config.vapid_public_key);
      toast('Notifications activées sur ce téléphone.');
      setShow(false);
    } catch (e) {
      setError(e.message);
    } finally {
      setBusy(false);
    }
  };

  return (
    <section className="panel push-prompt">
      <div className="paneltitle">
        <Icon name="bell" size={16} /> Active les notifications
      </div>
      <p className="small" style={{ margin: '4px 0 12px' }}>
 {blocked
          ? "Les notifications de ce site sont bloquées sur ce téléphone. Touche le cadenas à côté de l'adresse du site → Autorisations → Notifications → Autoriser, puis recharge la page."
          : iosBrowser
          ? "Sur iPhone, ajoute d'abord le site à ton écran d'accueil (Partager → « Sur l'écran d'accueil »), ouvre-le depuis l'icône, puis active les notifications."
          : 'Reçois sur ce téléphone les nouveaux tournois, les rappels et les changements de dernière minute.'}
      </p>
      {error && <p className="field-error">{error}</p>}
      <div className="row">
        {blocked ? null : iosBrowser ? (
          <Link to="/profil?onglet=notifications" className="btn btn-primary btn-sm">Voir comment faire</Link>
        ) : (
          <button className="btn btn-primary btn-sm" onClick={enable} disabled={busy}>
            {busy ? 'Activation…' : 'Activer sur ce téléphone'}
          </button>
        )}
        <button className="btn btn-ghost btn-sm" onClick={dismiss}>Plus tard</button>
      </div>
    </section>
  );
}
