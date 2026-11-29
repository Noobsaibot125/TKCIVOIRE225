// État du système (Admin → Paramètres) : base, migrations, stockage des fichiers, sauvegardes, services.
import fs from 'node:fs';
import fsp from 'node:fs/promises';
import path from 'node:path';
import { config, pushEnabled, ROOT_DIR } from '../config.js';
import { query } from '../db.js';
import { mailEnabled } from './mailer.js';
import { listBackups } from './backup.js';
import { recentServerErrors } from '../utils/errors.js';

/** Le dossier des fichiers survit-il aux redéploiements ? */
export function storageStatus() {
  const inside = (dir, root) => {
    const rel = path.relative(path.resolve(root), path.resolve(dir));
    return rel === '' || (!rel.startsWith('..') && !path.isAbsolute(rel));
  };
  if (!config.railway) return { persistent: true, reason: 'Serveur classique (disque conservé entre les redémarrages).' };
  if (!config.volumePath) {
    return { persistent: false, reason: "Aucun volume Railway n'est attaché : photos, affiches et sauvegardes sont effacées à chaque déploiement." };
  }
  if (!inside(config.uploadDir, config.volumePath)) {
    return { persistent: false, reason: `Le dossier des fichiers (${config.uploadDir}) n'est pas sur le volume (${config.volumePath}).` };
  }
  return { persistent: true, reason: `Volume Railway monté sur ${config.volumePath}.` };
}

async function writable(dir) {
  try {
    await fsp.mkdir(dir, { recursive: true });
    await fsp.access(dir, fs.constants.W_OK);
    return true;
  } catch {
    return false;
  }
}

export async function systemStatus() {
  let db = true;
  let migrations = { applied: 0, total: 0, pending: [] };
  try {
    const rows = await query('SELECT name FROM schema_migrations');
    const done = new Set(rows.map((r) => r.name));
    const files = fs.readdirSync(path.join(ROOT_DIR, 'migrations')).filter((f) => f.endsWith('.sql')).sort();
    migrations = { applied: files.filter((f) => done.has(f)).length, total: files.length, pending: files.filter((f) => !done.has(f)) };
  } catch {
    db = false;
  }
  const backups = await listBackups();
  const last = backups[0] || null;
  const lastAgeH = last ? (Date.now() - new Date(last.created_at).getTime()) / 3600000 : null;
  const errors = recentServerErrors();
  const dayAgo = Date.now() - 86400000;
  return {
    db,
    migrations,
    storage: { ...storageStatus(), upload_dir: config.uploadDir, writable: await writable(config.uploadDir) },
    backups: {
      dir: config.backupDir,
      keep_days: config.backupKeepDays,
      count: backups.length,
      total_size: backups.reduce((n, b) => n + b.size, 0),
      last,
      // Sauvegarde quotidienne : au-delà de 26 h sans sauvegarde, quelque chose ne va pas
      ok: Boolean(last) && lastAgeH < 26,
      list: backups.slice(0, 20),
    },
    services: {
      push: pushEnabled(),
      mail: mailEnabled(),
      scheduler: config.scheduler.enabled,
      sync: config.integrations.syncEnabled,
    },
    errors: { last_24h: errors.filter((e) => new Date(e.at).getTime() > dayAgo).length, recent: errors.slice(0, 10) },
    uptime_s: Math.round(process.uptime()),
    node: process.version,
  };
}
