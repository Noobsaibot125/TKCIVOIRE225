import { useEffect, useState } from 'react';
import { api } from '../lib/api.js';
import { useAuth, useConfig } from '../lib/auth.jsx';
import { currentSubscription, disablePush, enablePush, isIos, isStandalone, pushSupported } from '../lib/push.js';
import { fmtDateShort } from '../lib/format.js';
import { Switch, useToast } from './ui.jsx';

/**
 * Activation volontaire des notifications (F-38/F-39) : l'intérêt est expliqué
 * et l'autorisation n'est demandée qu'au clic. Gestion multi-appareils (F-40).
 */
export default function PushPanel() {
  const { user, setUser } = useAuth();
  const config = useConfig();
  const toast = useToast();
  const [thisDevice, setThisDevice] = useState(null);
  const [devices, setDevices] = useState([]);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState(null);

  const loadDevices = () => api.get('/me/push-subscriptions').then((d) => setDevices(d.subscriptions)).catch(() => {});
  useEffect(() => {
    currentSubscription().then(setThisDevice).catch(() => setThisDevice(null));
    loadDevices();
  }, []);

  const toggle = async (on) => {
    setBusy(true);
    setError(null);
    try {
      if (on) {
        setThisDevice(await enablePush(config.vapid_public_key));
        toast('Notifications activées sur cet appareil.');
      } else {
        await disablePush();
        setThisDevice(null);
        toast('Notifications désactivées sur cet appareil.');
      }
      loadDevices();
    } catch (e) {
      setError(e.message);
    } finally {
      setBusy(false);
    }
  };

  const revoke = async (id) => {
    await api.post('/me/push-subscriptions/revoke', { id });
    toast('Appareil retiré.');
    loadDevices();
  };

  const savePref = async (key, value) => {
    try {
      const { user: u } = await api.put('/me/profile', {
        gamertag: user.gamertag,
        display_name: user.display_name,
        main_character: user.main_character,
        city: user.city,
        phone: user.phone,
        discord: user.discord,
        notification_prefs: { [key]: value },
      });
      setUser(u);
    } catch (e) {
      toast(e.message, 'error');
    }
  };

  const supported = pushSupported();
  const iosNeedsInstall = isIos() && !isStandalone();

  return (
    <div className="stack">
      <div className="panel">
        <div className="paneltitle">Pourquoi activer les notifications ?</div>
        <p>
          Reçois les rappels avant tes tournois (J-7, J-3, J-1, jour J), les changements d'horaire ou de lieu et les annonces importantes. Tu
          peux les désactiver à tout moment. Tous les messages restent aussi consultables dans ta boîte de notifications.
        </p>
      </div>

      {!supported && !iosNeedsInstall && <div className="alert warn">Ce navigateur ne prend pas en charge les notifications push.</div>}
      {iosNeedsInstall && (
        <div className="alert info">
          Sur iPhone, les notifications ne fonctionnent qu'après avoir ajouté l'application à l'écran d'accueil (Safari → Partager → « Sur
          l'écran d'accueil »), puis en l'ouvrant depuis cette icône.
        </div>
      )}
      {supported && !config.vapid_public_key && (
        <div className="alert warn">Les notifications push ne sont pas encore configurées par l'organisation. Ta boîte in-app reste active.</div>
      )}
      {error && (
        <div className="alert error" role="alert">
          {error}
        </div>
      )}

      <div className="panel">
        <Switch
          label="Notifications sur cet appareil"
          help={thisDevice ? 'Activées' : 'Désactivées'}
          checked={Boolean(thisDevice)}
          disabled={busy || !supported || !config.vapid_public_key}
          onChange={toggle}
        />
        <Switch label="Rappels de tournoi" help="J-7, J-3, J-1, jour J" checked={user.notification_prefs.reminders} onChange={(v) => savePref('reminders', v)} />
        <Switch label="Changements importants" help="Date, lieu, annulation" checked={user.notification_prefs.changes} onChange={(v) => savePref('changes', v)} />
        <Switch label="Annonces de la communauté" checked={user.notification_prefs.announcements} onChange={(v) => savePref('announcements', v)} />
      </div>

      {thisDevice && /android/i.test(navigator.userAgent) && (
        <details className="panel">
          <summary>La notification arrive seulement dans la barre du haut, sans s'afficher en grand ?</summary>
          <p className="small" style={{ marginTop: 8 }}>
            C'est un réglage d'Android, que le site ne peut pas changer à ta place :
          </p>
          <ol className="small" style={{ paddingLeft: 18, margin: '6px 0 0' }}>
            <li>Appuie longuement sur une notification Tekken CI reçue, puis sur ⚙️ (ou <i>Paramètres</i>).</li>
            <li>Active <b>« Afficher en pop-up »</b> (selon le téléphone : <i>Afficher à l'écran</i>, <i>Pop-up</i> ou <i>Notification flottante</i>) et laisse le son activé.</li>
            <li>
              Sinon : <i>Paramètres du téléphone → Applications → Chrome</i> (ou l'application Tekken CI si tu l'as installée) <i>→ Notifications</i>, puis
              le site Tekken CI → <b>Afficher en pop-up</b>.
            </li>
          </ol>
        </details>
      )}

      <div className="panel">
        <div className="paneltitle">Appareils abonnés ({devices.length})</div>
        {devices.length === 0 && <p>Aucun appareil abonné aux notifications push.</p>}
        {devices.map((d) => (
          <div className="mini" key={d.id}>
            <div>
              <b>{d.device_label || 'Appareil'}</b>
              <span className="small">Ajouté le {fmtDateShort(d.created_at)}</span>
            </div>
            <button className="btn btn-sm btn-danger" onClick={() => revoke(d.id)}>
              Retirer
            </button>
          </div>
        ))}
      </div>
      <p className="note">
        Les notifications ne sont pas garanties : elles dépendent du navigateur, de l'autorisation accordée, de la connexion et des réglages de
        l'appareil.
      </p>
    </div>
  );
}
