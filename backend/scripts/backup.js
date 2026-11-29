// Crée immédiatement une sauvegarde de la base (même format que la sauvegarde quotidienne).
// Usage : npm run backup
import { createBackup } from '../src/services/backup.js';
import { config } from '../src/config.js';

createBackup()
  .then((b) => {
    console.info(`Sauvegarde créée : ${config.backupDir}/${b.name} (${(b.size / 1024).toFixed(0)} Ko, ${b.tables} tables, ${b.rows} lignes, ${b.ms} ms)`);
    process.exit(0);
  })
  .catch((err) => {
    console.error('Échec de la sauvegarde :', err.message);
    process.exit(1);
  });
