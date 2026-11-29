# Tekken Côte d'Ivoire — PWA

Application web progressive (installable, sans APK) de la communauté Tekken Côte d'Ivoire :
calendrier des tournois, inscriptions, check-in, notifications push automatiques, résultats et classements.

| Couche | Technologie |
|---|---|
| Frontend / PWA | React 18 + Vite, React Router, CSS (design system des maquettes UI-01 à UI-05), service worker maison |
| Backend | Node.js 20+ / Express 4, validation Zod, sessions par cookie httpOnly |
| Base de données | MySQL 8+ (testé avec MySQL 9.7 ; compatible MariaDB 11) |
| Notifications | Web Push standard (VAPID) via `web-push` + boîte de notifications in-app |
| Planification | `node-cron` dans le processus API (vérification chaque minute) |

> Le cahier des charges recommandait Next.js + Supabase. Le choix **Express + MySQL + React** a été imposé ;
> les équivalences sont documentées dans [docs/ARCHITECTURE.md](docs/ARCHITECTURE.md) (notamment le remplacement des règles RLS).

## Structure

```
backend/          API Express
  migrations/     migrations SQL versionnées (schéma, vues publiques, paramètres par défaut)
  scripts/        migrate, create-admin, seed-demo, generate-vapid
  src/            app, routes (public, joueur, admin), services (rappels, notifications, classements)
  test/           tests unitaires (node --test) + test API de bout en bout
frontend/         PWA React
  public/         manifest, service worker (sw.js), icônes
  src/pages       écrans joueur (accueil, tournois, détail, inscription, résultats, classements, profil…)
  src/admin       espace d'administration (tableau de bord, tournois, check-in, résultats, notifications…)
docs/             cahier des charges, maquettes, architecture, décisions ouvertes, tests
```

## Installation locale

Prérequis : Node.js 20+, un serveur MySQL 8+ (WAMP, XAMPP, MySQL Installer ou Docker).

```powershell
npm run install:all
```

1. **Base de données** — crée un utilisateur dédié (exemple dans la console MySQL) :

   ```sql
   CREATE DATABASE tekken_ci CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;
   CREATE USER 'tekken_ci'@'localhost' IDENTIFIED BY 'un-mot-de-passe-solide';
   GRANT ALL PRIVILEGES ON tekken_ci.* TO 'tekken_ci'@'localhost';
   ```

2. **Configuration** — copie `backend/.env.example` en `backend/.env` et renseigne `DB_*`.
   Génère les clés Web Push et colle-les dans `.env` :

   ```powershell
   npm --prefix backend run vapid
   ```

3. **Migrations** :

   ```powershell
   npm --prefix backend run migrate
   ```

4. **Compte administrateur initial** (mot de passe saisi de façon masquée, jamais codé en dur) :

   ```powershell
   npm --prefix backend run create-admin
   ```

   Pour promouvoir un compte déjà créé via l'application : `npm --prefix backend run create-admin -- --promote email@exemple.ci`

5. **(Facultatif) Données de démonstration fictives** — 12 joueurs, 4 tournois, 2 classements et un barème, tous marqués « démo » :

   ```powershell
   npm --prefix backend run seed:demo
   ```

   Suppression : `npm --prefix backend run seed:demo -- --reset`

6. **Lancement** (deux terminaux) :

   ```powershell
   npm run dev:api
   ```

   ```powershell
   npm run dev:web
   ```

   Ouvre http://localhost:5173. Le serveur Vite relaie `/api` et `/uploads` vers l'API (port 4000) : le cookie de session reste sur la même origine.
   L'espace d'administration est accessible via `/admin`.

> Les notifications push fonctionnent sur `localhost` (contexte sécurisé). Sur un téléphone, il faut un domaine en **HTTPS**.

## Tests

```powershell
npm test
```

Tests unitaires de la logique métier (fuseau Africa/Abidjan, calcul des rappels, clés anti-doublon, barème de points, états d'inscription).

Test de bout en bout de l'API (46 vérifications couvrant les critères d'acceptation) — **sur une base de test uniquement**, API démarrée et données démo chargées :

```powershell
$env:ADMIN_EMAIL='admin@exemple.test'; $env:ADMIN_PASSWORD='...'; npm --prefix backend run test:api
```

Détail des tests exécutés et des limites connues : [docs/TESTS.md](docs/TESTS.md).

## Déploiement en production

Option simple : **un seul serveur Node** sert l'API et le build du frontend sur la même origine, derrière un proxy HTTPS.

1. Serveur Linux (VPS) avec Node 20+, MySQL 8+, Nginx (ou Caddy) et un nom de domaine.
2. `npm run install:all` puis `npm run build` (génère `frontend/dist`).
3. `backend/.env` : `NODE_ENV=production`, `APP_URL=https://ton-domaine.ci`, `TRUST_PROXY=true`, identifiants MySQL, clés VAPID, SMTP (récupération de compte).
4. `npm --prefix backend run migrate` puis `npm --prefix backend run create-admin`.
5. Lancer `npm start` avec un gestionnaire de processus (PM2 ou systemd). En production, l'API sert `frontend/dist` et renvoie `index.html` pour les routes de la PWA.
6. Proxy HTTPS (Let's Encrypt). Exemple Nginx :

   ```nginx
   server {
     server_name ton-domaine.ci;
     client_max_body_size 6m;
     location / { proxy_pass http://127.0.0.1:4000; proxy_set_header Host $host;
                  proxy_set_header X-Forwarded-For $proxy_add_x_forwarded_for; proxy_set_header X-Forwarded-Proto $scheme; }
   }
   ```

7. **Une seule instance** de l'API doit faire tourner le planificateur. Si tu lances plusieurs instances, mets `SCHEDULER_ENABLED=false` sur toutes sauf une (les contraintes d'unicité empêchent de toute façon les doubles envois).
8. **Sauvegardes (automatiques)** : l'API sauvegarde la base chaque jour à 3 h (Abidjan) en `.sql.gz` dans `BACKUP_DIR`
   (par défaut le dossier `backups` à côté de `UPLOAD_DIR`, donc sur le même volume), conservées `BACKUP_KEEP_DAYS` jours (14).
   Si le serveur était arrêté à 3 h, une sauvegarde de rattrapage part 2 min après le démarrage.
   Admin → Paramètres → *État du système* : sauvegarder maintenant, télécharger (copie hors serveur conseillée chaque semaine).
   En ligne de commande : `npm --prefix backend run backup` ; restauration : `npm --prefix backend run restore -- fichier.sql.gz --confirm`
   (`--into=autre_base` pour restaurer ailleurs). Sur un MySQL classique : `gunzip -c fichier.sql.gz | mysql tekken_ci`.
9. **Fichiers envoyés** (photos, affiches, visuels) : stockés dans `UPLOAD_DIR`. Sur Railway, attacher un **volume** monté sur `/data`
   avec `UPLOAD_DIR=/data/uploads`, sinon ils sont effacés à chaque déploiement (alerte affichée dans *État du système*).
   Les images sont converties en WebP optimisé à l'envoi (limite d'envoi inchangée : 5 Mo).
10. **Supervision** : `GET /api/health` vérifie aussi la base (503 si elle ne répond pas) : à brancher sur UptimeRobot (gratuit).

Frontend et API sur des domaines séparés (ex. Vercel + Render) : possible, mais le cookie de session doit alors être configuré en `SameSite=None; Secure` et `APP_URL` pointer vers le frontend ; la solution « même origine » ci-dessus est recommandée.

## Variables d'environnement

Voir [backend/.env.example](backend/.env.example). Aucune clé secrète n'est envoyée au navigateur : seule la **clé publique** VAPID est exposée par `/api/config`.

## start.gg, Challonge et classement automatique

Les organisateurs importent leurs tournois start.gg / Challonge (par lien ou via leur compte) ; les résultats sont récupérés automatiquement à la fin de chaque tournoi et alimentent le classement annuel. Configuration et fonctionnement : [docs/INTEGRATIONS.md](docs/INTEGRATIONS.md).

## Points à arbitrer par l'organisation

Les décisions non tranchées par le cahier des charges sont configurables dans l'administration et listées dans [docs/DECISIONS.md](docs/DECISIONS.md) (barème, champs obligatoires, capacité, frais, domaine, conservation des données…).
