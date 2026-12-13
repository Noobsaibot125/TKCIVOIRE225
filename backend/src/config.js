import 'dotenv/config';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
export const ROOT_DIR = path.resolve(__dirname, '..');

const bool = (v, def = false) => (v === undefined || v === '' ? def : ['1', 'true', 'yes', 'on'].includes(String(v).toLowerCase()));
const int = (v, def) => (v === undefined || v === '' || Number.isNaN(Number(v)) ? def : Number(v));

export const config = {
  env: process.env.NODE_ENV || 'development',
  isProd: process.env.NODE_ENV === 'production',
  port: int(process.env.PORT, 4000),
  appUrl: (process.env.APP_URL || 'http://localhost:5173').replace(/\/$/, ''),
  trustProxy: bool(process.env.TRUST_PROXY, false),
  db: {
    host: process.env.DB_HOST || '127.0.0.1',
    port: int(process.env.DB_PORT, 3306),
    user: process.env.DB_USER || 'root',
    password: process.env.DB_PASSWORD || '',
    database: process.env.DB_NAME || 'tekken_ci',
  },
  sessionTtlDays: int(process.env.SESSION_TTL_DAYS, 30),
  vapid: {
    publicKey: process.env.VAPID_PUBLIC_KEY || '',
    privateKey: process.env.VAPID_PRIVATE_KEY || '',
    subject: process.env.VAPID_SUBJECT || 'mailto:contact@exemple.ci',
  },
  scheduler: {
    enabled: bool(process.env.SCHEDULER_ENABLED, true),
    expiryHours: int(process.env.NOTIFICATION_EXPIRY_HOURS, 6),
  },
  smtp: {
    host: (process.env.SMTP_HOST || '').trim(),
    port: int(process.env.SMTP_PORT, 587),
    user: (process.env.SMTP_USER || '').trim(),
    // Google affiche le mot de passe d'application par groupes de 4 : on retire les espaces
    password: (process.env.SMTP_PASSWORD || '').replace(/\s+/g, ''),
    // API HTTP d'envoi d'e-mails (recommandé sur Railway Hobby où les ports SMTP sont bloqués)
    brevoApiKey: (process.env.BREVO_API_KEY || '').trim(),
    resendApiKey: (process.env.RESEND_API_KEY || '').trim(),
    // Gmail impose l'adresse du compte comme expéditeur
    from:
      (process.env.MAIL_FROM || process.env.SMTP_FROM || '').trim() ||
      (process.env.SMTP_USER ? `"Tekken Côte d'Ivoire" <${process.env.SMTP_USER.trim()}>` : "Tekken Côte d'Ivoire <no-reply@exemple.ci>"),
  },
  integrations: {
    secret: process.env.INTEGRATIONS_SECRET || '',
    syncEnabled: bool(process.env.SYNC_ENABLED, true),
    startgg: {
      apiToken: process.env.STARTGG_API_TOKEN || '',
      clientId: process.env.STARTGG_CLIENT_ID || '',
      clientSecret: process.env.STARTGG_CLIENT_SECRET || '',
      apiUrl: process.env.STARTGG_API_URL || 'https://api.start.gg/gql/alpha',
      authorizeUrl: process.env.STARTGG_AUTHORIZE_URL || 'https://start.gg/oauth/authorize',
      tokenUrl: process.env.STARTGG_TOKEN_URL || 'https://api.start.gg/oauth/access_token',
      refreshUrl: process.env.STARTGG_REFRESH_URL || 'https://api.start.gg/oauth/refresh',
    },
    // API Twitch (facultatif) : retrouver les rediffusions Twitch. Clés gratuites sur dev.twitch.tv/console
    twitch: {
      clientId: (process.env.TWITCH_CLIENT_ID || '').trim(),
      clientSecret: (process.env.TWITCH_CLIENT_SECRET || '').trim(),
    },
    challonge: {
      apiKey: process.env.CHALLONGE_API_KEY || '',
      apiUrl: (process.env.CHALLONGE_API_URL || 'https://api.challonge.com/v1').replace(/\/$/, ''),
    },
  },
  uploadDir: path.resolve(ROOT_DIR, process.env.UPLOAD_DIR || 'uploads'),
  uploadMaxMb: int(process.env.UPLOAD_MAX_MB, 5),
  // Sauvegardes quotidiennes de la base : à côté du dossier des fichiers (même volume persistant)
  backupDir: path.resolve(ROOT_DIR, process.env.BACKUP_DIR || path.join(path.dirname(path.resolve(ROOT_DIR, process.env.UPLOAD_DIR || 'uploads')), 'backups')),
  backupKeepDays: int(process.env.BACKUP_KEEP_DAYS, 14),
  // Railway : chemin du volume attaché au service (absent = disque effacé à chaque déploiement)
  railway: Boolean(process.env.RAILWAY_ENVIRONMENT_NAME || process.env.RAILWAY_PROJECT_ID),
  volumePath: process.env.RAILWAY_VOLUME_MOUNT_PATH || '',
  timezone: 'Africa/Abidjan',
};

export const pushEnabled = () => Boolean(config.vapid.publicKey && config.vapid.privateKey);
