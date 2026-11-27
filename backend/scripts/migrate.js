// Applique les migrations SQL versionnées (dossier migrations/) dans l'ordre.
// Usage : npm run migrate
import fs from 'node:fs';
import path from 'node:path';
import mysql from 'mysql2/promise';
import { config, ROOT_DIR } from '../src/config.js';

const dir = path.join(ROOT_DIR, 'migrations');

async function main() {
  const base = await mysql.createConnection({ host: config.db.host, port: config.db.port, user: config.db.user, password: config.db.password });
  await base.query(`CREATE DATABASE IF NOT EXISTS \`${config.db.database}\` CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci`).catch((e) => {
    console.warn(`(création de la base ignorée : ${e.message})`);
  });
  await base.end();

  const conn = await mysql.createConnection({ ...config.db, multipleStatements: true, timezone: 'Z' });
  await conn.query("SET time_zone = '+00:00'");
  await conn.query(`CREATE TABLE IF NOT EXISTS schema_migrations (
    name VARCHAR(190) PRIMARY KEY, applied_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP
  ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4`);
  const [done] = await conn.query('SELECT name FROM schema_migrations');
  const applied = new Set(done.map((r) => r.name));
  const files = fs.readdirSync(dir).filter((f) => f.endsWith('.sql')).sort();
  let count = 0;
  for (const f of files) {
    if (applied.has(f)) continue;
    console.info(`→ ${f}`);
    const sql = fs.readFileSync(path.join(dir, f), 'utf8');
    await conn.query(sql);
    await conn.query('INSERT INTO schema_migrations (name) VALUES (?)', [f]);
    count++;
  }
  console.info(count ? `${count} migration(s) appliquée(s).` : 'Base déjà à jour.');
  await conn.end();
}

main().catch((err) => {
  console.error('Échec de la migration :', err.message);
  process.exit(1);
});
