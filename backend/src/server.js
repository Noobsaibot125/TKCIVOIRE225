import cron from 'node-cron';
import { config, pushEnabled } from './config.js';
import { createApp } from './app.js';
import { pool, query, json } from './db.js';
import { removeUpload } from './routes/auth.js';
import { processDueJobs } from './services/notifier.js';
import { syncAll } from './services/importer.js';
import { syncPlayerCountries } from './services/countries.js';
import { startggTokenAvailable } from './integrations/startgg.js';
import { discoverAll } from './services/discovery.js';
import { watchIvorianScene } from './services/sceneWatch.js';
import { repairAllLinkedPlayers } from './services/resultsRepair.js';
import { watchLiveStreams } from './services/streams.js';
import { refreshReplays } from './services/replays.js';
import { syncIvoire } from './services/homologation.js';
import { announceIfSlotDue } from './services/announce.js';
import { createBackup, listBackups } from './services/backup.js';
import { storageStatus } from './services/system.js';
import { audit } from './utils/misc.js';
import { recordServerError } from './utils/errors.js';

const app = createApp();

const server = app.listen(config.port, () => {
  console.info(`API Tekken Côte d'Ivoire démarrée sur http://localhost:${config.port} (${config.env})`);
  if (!pushEnabled()) console.warn('[push] Clés VAPID absentes : notifications visibles dans l’application uniquement. Lance « npm run vapid ».');
});

// Ranking Ivoire : points des tournois déjà homologués, sans attendre le prochain résultat
syncIvoire()
  .then((n) => n && console.info(`[ranking ivoire] ${n} tournoi(s) homologué(s) comptabilisé(s)`))
  .catch((err) => console.error('[ranking ivoire]', err.message));

let running = false;
if (config.scheduler.enabled) {
  // Planificateur : recherche chaque minute les notifications arrivées à échéance
  cron.schedule('* * * * *', async () => {
    if (running) return;
    running = true;
    try {
      const done = await processDueJobs();
      if (done.length) console.info(`[planificateur] ${done.length} notification(s) traitée(s)`);
    } catch (err) {
      console.error('[planificateur]', err.message);
    } finally {
      running = false;
    }
  });
  console.info('[planificateur] actif (vérification chaque minute)');

  // Annonces des tournois ouverts aux inscriptions : 8 h, 14 h, 20 h (Abidjan). Vérifié chaque
  // minute (et non une seule fois pile à l'heure) pour rattraper un créneau manqué.
  let announcing = false;
  cron.schedule('* * * * *', async () => {
    if (announcing) return;
    announcing = true;
    try {
      const n = await announceIfSlotDue();
      if (n) console.info(`[annonces] ${n} tournoi(s) annoncé(s) aux gamers`);
    } catch (err) {
      console.error('[annonces]', err.message);
    } finally {
      announcing = false;
    }
  });
}

// Nettoyage toutes les 10 min : inscriptions jamais confirmées (et leur photo).
// Rien n'est enregistré comme compte avant la validation du code ; la demande en attente
// est effacée 1 h après l'expiration de son dernier code (et au plus tard après 24 h).
cron.schedule('*/10 * * * *', async () => {
  try {
    const rows = await query(
      'SELECT id, payload FROM pending_signups WHERE expires_at < UTC_TIMESTAMP() - INTERVAL 1 HOUR OR created_at < UTC_TIMESTAMP() - INTERVAL 24 HOUR',
    );
    for (const r of rows) {
      removeUpload(json(r.payload, {})?.avatar_url);
      await query('DELETE FROM pending_signups WHERE id = ?', [r.id]);
    }
  } catch (err) {
    console.error('[nettoyage]', err.message);
  }
});

let syncing = false;
// Pays start.gg des joueurs classés (classement réservé à la Côte d'Ivoire) : jamais vérifiés
// ou vérifiés il y a plus de 30 jours
async function refreshCountries() {
  if (!startggTokenAvailable()) return;
  try {
    const r = await syncPlayerCountries({ staleDays: 30, limit: 300 });
    if (r.checked || r.errors) console.info(`[pays] ${r.checked} joueur(s) vérifié(s) sur start.gg${r.errors ? `, ${r.errors} en erreur (${r.error})` : ''}`);
  } catch (err) {
    console.error('[pays]', err.message);
  }
}
if (config.integrations.syncEnabled) {
  // Premier passage peu après le démarrage (nouveaux joueurs, déploiement de la règle des pays)
  setTimeout(refreshCountries, 60 * 1000).unref();
  // Synchronisation start.gg / Challonge : dates, nombre d'inscrits, puis classement final
  // importé automatiquement dès que le tournoi est terminé.
  cron.schedule('*/15 * * * *', async () => {
    if (syncing) return;
    syncing = true;
    try {
      const found = await discoverAll().catch((e) => {
        console.error('[découverte]', e.message);
        return [];
      });
      const added = found.filter((f) => !f.error);
      if (added.length) console.info(`[découverte] ${added.length} tournoi(s) d'organisateurs ajouté(s)`);
      const done = await syncAll();
      const imported = done.filter((d) => d.results?.imported);
      if (imported.length) console.info(`[synchro] résultats importés pour ${imported.length} tournoi(s)`);
      await refreshCountries();
    } catch (err) {
      console.error('[synchro]', err.message);
    } finally {
      syncing = false;
    }
  });
  console.info('[synchro] start.gg / Challonge toutes les 15 minutes');

  // Scène ivoirienne : tournois TEKKEN 8 à venir en Côte d'Ivoire (ou d'organisateurs ivoiriens)
  // ajoutés automatiquement, même si l'organisateur ne les a pas importés, puis annoncés aux gamers
  let watching = false;
  cron.schedule('*/3 * * * *', async () => {
    if (watching || !startggTokenAvailable()) return;
    watching = true;
    try {
      const added = await watchIvorianScene();
      if (added.length) console.info(`[scène] ${added.length} tournoi(s) ivoirien(s) ajouté(s) : ${added.map((a) => a.title).join(', ')}`);
    } catch (err) {
      console.error('[scène]', err.message);
    } finally {
      watching = false;
    }
  });
  console.info('[scène] surveillance start.gg Côte d’Ivoire toutes les 3 minutes');

  // Direct : toutes les 2 min, tournois start.gg qui commencent dans l'heure ou viennent de commencer
  // (chaînes + notification « en direct » une seule fois) ; rediffusions des tournois terminés toutes les 10 min
  let watchingLive = false;
  cron.schedule('*/2 * * * *', async () => {
    if (watchingLive || !startggTokenAvailable()) return;
    watchingLive = true;
    try {
      const r = await watchLiveStreams();
      if (r.notified) console.info(`[stream] ${r.notified} notification(s) « en direct » envoyée(s)`);
    } catch (err) {
      console.error('[stream]', err.message);
    } finally {
      watchingLive = false;
    }
  });
  let findingReplays = false;
  cron.schedule('*/10 * * * *', async () => {
    if (findingReplays || !startggTokenAvailable()) return;
    findingReplays = true;
    try {
      const r = await refreshReplays();
      if (r.found) console.info(`[rediffusion] ${r.found} tournoi(s) avec rediffusion trouvée`);
    } catch (err) {
      console.error('[rediffusion]', err.message);
    } finally {
      findingReplays = false;
    }
  });

  // Places manquantes des joueurs reliés à start.gg (profil importé supprimé…) : récupérées
  // 3 min après le démarrage puis toutes les 6 h
  let repairing = false;
  const repairResults = async () => {
    if (repairing || !startggTokenAvailable()) return;
    repairing = true;
    try {
      const r = await repairAllLinkedPlayers();
      if (r.tournaments) console.info(`[résultats] places récupérées : ${r.players} joueur(s), ${r.tournaments} tournoi(s) réimporté(s)`);
    } catch (err) {
      console.error('[résultats]', err.message);
    } finally {
      repairing = false;
    }
  };
  setTimeout(repairResults, 3 * 60 * 1000).unref();
  cron.schedule('20 */6 * * *', repairResults);
}

// ---------- Stockage et sauvegardes ----------
{
  const storage = storageStatus();
  if (!storage.persistent) console.warn(`[stockage] ⚠ ${storage.reason}`);
}

let backingUp = false;
async function runBackup(reason) {
  if (backingUp) return;
  backingUp = true;
  try {
    const b = await createBackup();
    console.info(`[sauvegarde] ${b.name} (${Math.round(b.size / 1024)} Ko, ${b.rows} lignes) · ${reason}`);
    await audit(null, 'backup.created', 'backup', null, { name: b.name, size: b.size, rows: b.rows, reason }).catch(() => {});
  } catch (err) {
    console.error('[sauvegarde]', err.message);
    recordServerError(err, 'sauvegarde quotidienne');
  } finally {
    backingUp = false;
  }
}

if (config.scheduler.enabled) {
  // Sauvegarde quotidienne de la base à 3 h (Abidjan), rétention BACKUP_KEEP_DAYS jours
  cron.schedule('0 3 * * *', () => runBackup('quotidienne'), { timezone: 'Africa/Abidjan' });
  // Rattrapage : si le serveur était arrêté à 3 h (redéploiement…), sauvegarde 2 min après le démarrage
  setTimeout(async () => {
    const [last] = await listBackups();
    if (!last || Date.now() - new Date(last.created_at).getTime() > 24 * 3600000) runBackup('rattrapage au démarrage');
  }, 2 * 60 * 1000).unref();
  console.info(`[sauvegarde] quotidienne à 03:00 dans ${config.backupDir}`);
}

async function shutdown() {
  server.close();
  await pool.end().catch(() => {});
  process.exit(0);
}
process.on('SIGINT', shutdown);
process.on('SIGTERM', shutdown);
