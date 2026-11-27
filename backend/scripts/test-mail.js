// Vérifie la configuration SMTP et envoie un e-mail de test.
// Usage : npm run test:mail -- destinataire@exemple.com   (par défaut : SMTP_USER)
import { config } from '../src/config.js';
import { verifySmtp, sendTestEmail } from '../src/services/mailer.js';

const to = process.argv[2] || config.smtp.user;

try {
  console.info(`Connexion à ${config.smtp.host}:${config.smtp.port} avec ${config.smtp.user || '(aucun utilisateur)'}…`);
  await verifySmtp();
  console.info('✔ Connexion SMTP réussie.');
  await sendTestEmail(to);
  console.info(`✔ E-mail de test envoyé à ${to}. Vérifie ta boîte (et les spams).`);
} catch (e) {
  console.error(`✖ ${e.message}`);
  if (/Invalid login|Username and Password not accepted|535/i.test(e.message)) {
    console.error(
      "  → Gmail refuse les identifiants : utilise un MOT DE PASSE D'APPLICATION (pas ton mot de passe Gmail).\n" +
        '    Il faut que la validation en deux étapes soit activée sur le compte Google.',
    );
  }
  process.exitCode = 1;
}
