// Restaure une sauvegarde .sql.gz dans la base configurée (DB_NAME), en écrasant les tables.
// Usage : npm run restore -- chemin/vers/tci-AAAAMMJJ-HHMMSS.sql.gz --confirm
//         (option --into=autre_base pour restaurer dans une autre base, ex. pour un test)
import path from 'node:path';
import mysql from 'mysql2/promise';
import { config } from '../src/config.js';
import { restoreBackup } from '../src/services/backup.js';

const args = process.argv.slice(2);
const file = args.find((a) => !a.startsWith('--'));
const into = (args.find((a) => a.startsWith('--into=')) || '').slice(7) || config.db.database;

async function main() {
  if (!file) throw new Error('Indique le fichier de sauvegarde à restaurer.');
  if (!args.includes('--confirm')) {
    throw new Error(`Restauration dans « ${into} » : toutes ses tables seront remplacées. Relance avec --confirm pour continuer.`);
  }
  const base = await mysql.createConnection({ host: config.db.host, port: config.db.port, user: config.db.user, password: config.db.password });
  await base.query(`CREATE DATABASE IF NOT EXISTS \`${into.replace(/`/g, '')}\` CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci`);
  await base.end();
  const started = Date.now();
  await restoreBackup(path.resolve(file), into);
  console.info(`Sauvegarde restaurée dans « ${into} » en ${Math.round((Date.now() - started) / 100) / 10} s.`);
}

main().catch((err) => {
  console.error('Échec de la restauration :', err.message);
  process.exit(1);
});
