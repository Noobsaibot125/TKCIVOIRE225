// Génère une paire de clés VAPID pour Web Push.
// Copier les deux valeurs dans backend/.env (la clé privée ne doit jamais quitter le serveur).
import webpush from 'web-push';

const keys = webpush.generateVAPIDKeys();
console.info('Ajoute ces lignes à backend/.env :\n');
console.info(`VAPID_PUBLIC_KEY=${keys.publicKey}`);
console.info(`VAPID_PRIVATE_KEY=${keys.privateKey}`);
console.info('VAPID_SUBJECT=mailto:contact@ton-domaine.ci');
