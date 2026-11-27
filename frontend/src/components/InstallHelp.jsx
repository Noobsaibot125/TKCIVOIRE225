import { useEffect, useState } from 'react';
import Icon from './Icon.jsx';
import { isIos, isStandalone } from '../lib/push.js';

let deferredPrompt = null;
const listeners = new Set();
if (typeof window !== 'undefined') {
  window.addEventListener('beforeinstallprompt', (e) => {
    e.preventDefault();
    deferredPrompt = e;
    listeners.forEach((l) => l());
  });
}

/** Consigne d'installation adaptée au navigateur (F-03). */
export default function InstallHelp({ compact = false, onDismiss }) {
  const [canPrompt, setCanPrompt] = useState(Boolean(deferredPrompt));
  const [installed, setInstalled] = useState(isStandalone());

  useEffect(() => {
    const l = () => setCanPrompt(Boolean(deferredPrompt));
    listeners.add(l);
    const onInstalled = () => setInstalled(true);
    window.addEventListener('appinstalled', onInstalled);
    return () => {
      listeners.delete(l);
      window.removeEventListener('appinstalled', onInstalled);
    };
  }, []);

  if (installed) {
    return compact ? null : <div className="alert success">L'application est installée sur cet appareil.</div>;
  }

  const install = async () => {
    if (!deferredPrompt) return;
    deferredPrompt.prompt();
    const { outcome } = await deferredPrompt.userChoice;
    if (outcome === 'accepted') setInstalled(true);
    deferredPrompt = null;
    setCanPrompt(false);
  };

  return (
    <div className="panel" style={{ borderColor: 'var(--accent-border)' }}>
      <div className="between" style={{ alignItems: 'flex-start' }}>
        <div className="paneltitle" style={{ display: 'flex', gap: 8, alignItems: 'center' }}>
          <Icon name="install" size={16} /> Installer l'application
        </div>
        {onDismiss && (
          <button className="linkbtn" onClick={onDismiss} aria-label="Masquer">
            <Icon name="x" size={14} />
          </button>
        )}
      </div>
      {isIos() ? (
        <p>
          Sur iPhone/iPad : ouvre ce site dans <b>Safari</b>, touche le bouton <b>Partager</b> (carré avec une flèche), puis{' '}
          <b>« Sur l'écran d'accueil »</b>. C'est indispensable pour recevoir les notifications sur iPhone (iOS 16.4 ou plus récent).
        </p>
      ) : canPrompt ? (
        <>
          <p>Ajoute Tekken Côte d'Ivoire à ton écran d'accueil pour l'ouvrir comme une application. Aucun APK à télécharger.</p>
          <button className="btn btn-primary btn-sm" style={{ marginTop: 10 }} onClick={install}>
            Installer
          </button>
        </>
      ) : (
        <p>
          Sur Android (Chrome) : menu <b>⋮</b> puis <b>« Installer l'application »</b> ou <b>« Ajouter à l'écran d'accueil »</b>. Sur ordinateur : icône
          d'installation dans la barre d'adresse. Aucun APK à télécharger.
        </p>
      )}
    </div>
  );
}
