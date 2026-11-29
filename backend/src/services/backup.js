// Sauvegarde de la base au format SQL standard compressé (.sql.gz), sans dépendance à mysqldump
// (absent des conteneurs Railway). Restauration : `npm run restore -- <fichier> --confirm`
// ou, sur un serveur MySQL classique : `gunzip -c fichier.sql.gz | mysql nom_de_la_base`.
import fs from 'node:fs';
import fsp from 'node:fs/promises';
import path from 'node:path';
import zlib from 'node:zlib';
import { once } from 'node:events';
import mysql from 'mysql2/promise';
import { config } from '../config.js';

// Données éphémères ou sensibles : structure sauvegardée, contenu non (sessions → reconnexion)
const SKIP_DATA = new Set(['sessions', 'pending_signups', 'password_resets']);
const BATCH = 500;
const NAME_RE = /^tci-\d{8}-\d{6}\.sql\.gz$/;

// Valeurs brutes telles que stockées par MySQL (dates UTC, JSON en texte, binaires en Buffer)
const rawCast = (field, next) => {
  if (['BLOB', 'TINY_BLOB', 'MEDIUM_BLOB', 'LONG_BLOB', 'GEOMETRY'].includes(field.type) && field.charsetNr === 63) return field.buffer();
  if (field.type === 'JSON') return field.string('utf8');
  return field.string();
};

const q = (id) => `\`${String(id).replace(/`/g, '``')}\``;
const stamp = (d = new Date()) => d.toISOString().replace(/[-:]/g, '').replace('T', '-').slice(0, 15);

async function connect(database = config.db.database, extra = {}) {
  const conn = await mysql.createConnection({ ...config.db, database, charset: 'utf8mb4', supportBigNumbers: true, bigNumberStrings: true, ...extra });
  await conn.query("SET time_zone = '+00:00'");
  return conn;
}

/** Crée une sauvegarde et applique la rétention. Renvoie { name, size, tables, rows, ms }. */
export async function createBackup({ dir = config.backupDir, database = config.db.database } = {}) {
  const started = Date.now();
  await fsp.mkdir(dir, { recursive: true });
  const name = `tci-${stamp()}.sql.gz`;
  const tmp = path.join(dir, `${name}.part`);
  const conn = await connect(database);
  const gz = zlib.createGzip({ level: 6 });
  const out = fs.createWriteStream(tmp);
  gz.pipe(out);
  const write = async (s) => {
    if (!gz.write(s)) await once(gz, 'drain');
  };
  let tables = 0;
  let rows = 0;
  try {
    await write(`-- Sauvegarde Tekken Côte d'Ivoire · base ${database} · ${new Date().toISOString()}\n`);
    await write("SET NAMES utf8mb4;\nSET time_zone = '+00:00';\nSET FOREIGN_KEY_CHECKS = 0;\nSET UNIQUE_CHECKS = 0;\n\n");
    const [list] = await conn.query('SHOW FULL TABLES');
    const key = Object.keys(list[0] || {}).find((k) => k.startsWith('Tables_in_'));
    const baseTables = list.filter((r) => r.Table_type === 'BASE TABLE').map((r) => r[key]);
    const views = list.filter((r) => r.Table_type === 'VIEW').map((r) => r[key]);

    for (const t of baseTables) {
      tables++;
      const [[create]] = await conn.query(`SHOW CREATE TABLE ${q(t)}`);
      await write(`DROP TABLE IF EXISTS ${q(t)};\n${create['Create Table']};\n`);
      if (SKIP_DATA.has(t)) {
        await write('\n');
        continue;
      }
      for (let offset = 0; ; offset += BATCH) {
        const [batch, fields] = await conn.query({ sql: `SELECT * FROM ${q(t)} LIMIT ${BATCH} OFFSET ${offset}`, typeCast: rawCast });
        if (!batch.length) break;
        const cols = fields.map((f) => q(f.name)).join(', ');
        const values = batch.map((r) => `(${fields.map((f) => conn.escape(r[f.name])).join(', ')})`).join(',\n');
        await write(`INSERT INTO ${q(t)} (${cols}) VALUES\n${values};\n`);
        rows += batch.length;
        if (batch.length < BATCH) break;
      }
      await write('\n');
    }
    // Vues sans DEFINER : restaurables avec un autre utilisateur MySQL
    for (const v of views) {
      const [[create]] = await conn.query(`SHOW CREATE VIEW ${q(v)}`);
      const sql = create['Create View'].replace(/\sALGORITHM=\w+/i, '').replace(/\sDEFINER=`[^`]*`@`[^`]*`/i, '').replace(/\sSQL SECURITY DEFINER/i, '');
      await write(`DROP VIEW IF EXISTS ${q(v)};\n${sql};\n\n`);
    }
    await write('SET FOREIGN_KEY_CHECKS = 1;\nSET UNIQUE_CHECKS = 1;\n');
    gz.end();
    await once(out, 'finish');
  } catch (err) {
    gz.destroy();
    out.destroy();
    await fsp.unlink(tmp).catch(() => {});
    throw err;
  } finally {
    await conn.end().catch(() => {});
  }
  const final = path.join(dir, name);
  await fsp.rename(tmp, final);
  await pruneBackups(dir);
  const { size } = await fsp.stat(final);
  return { name, size, tables, rows, ms: Date.now() - started };
}

/** Sauvegardes présentes, de la plus récente à la plus ancienne. */
export async function listBackups(dir = config.backupDir) {
  let names;
  try {
    names = await fsp.readdir(dir);
  } catch {
    return [];
  }
  const out = [];
  for (const name of names.filter((n) => NAME_RE.test(n))) {
    const st = await fsp.stat(path.join(dir, name));
    out.push({ name, size: st.size, created_at: st.mtime.toISOString() });
  }
  return out.sort((a, b) => b.name.localeCompare(a.name));
}

/** Rétention : supprime les sauvegardes plus anciennes que BACKUP_KEEP_DAYS (garde toujours les 3 dernières). */
export async function pruneBackups(dir = config.backupDir, keepDays = config.backupKeepDays) {
  const all = await listBackups(dir);
  const limit = Date.now() - keepDays * 86400000;
  for (const b of all.slice(3)) {
    if (new Date(b.created_at).getTime() < limit) await fsp.unlink(path.join(dir, b.name)).catch(() => {});
  }
}

/** Chemin sûr d'une sauvegarde (aucun parcours de dossier possible). */
export function backupPath(name, dir = config.backupDir) {
  if (!NAME_RE.test(String(name))) return null;
  return path.join(dir, name);
}

/** Restaure une sauvegarde dans la base indiquée (écrase les tables existantes). */
export async function restoreBackup(file, database = config.db.database) {
  const sql = zlib.gunzipSync(await fsp.readFile(file)).toString('utf8');
  // Une instruction à la fois (pas de limite max_allowed_packet sur les grosses bases).
  // Découpage sûr : les valeurs échappées ne contiennent jamais de retour à la ligne brut.
  const statements = sql
    .split(/;\r?\n/)
    .map((x) => x.replace(/^(--[^\n]*\n)+/, '').trim())
    .filter(Boolean);
  const conn = await connect(database);
  try {
    for (const st of statements) await conn.query(st);
  } finally {
    await conn.end().catch(() => {});
  }
}
