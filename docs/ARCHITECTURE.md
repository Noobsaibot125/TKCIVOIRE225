# Architecture et sécurité

## Substitutions par rapport à l'architecture recommandée

| Recommandé (cahier des charges §7) | Retenu | Comment l'exigence est préservée |
|---|---|---|
| Next.js + TypeScript | React 18 + Vite (JavaScript) | PWA complète : manifeste, service worker, icônes, installation guidée |
| Tailwind CSS | CSS avec variables (`frontend/src/styles.css`) | Couleurs, rayons et composants issus des maquettes UI-01 à UI-05 |
| PostgreSQL / Supabase | MySQL 8+ | Schéma relationnel, contraintes uniques, migrations versionnées (`backend/migrations`) |
| Supabase Auth | Comptes maison (bcrypt + sessions en base, cookie httpOnly) | Création, connexion, déconnexion, déconnexion des autres appareils, récupération par lien (SMTP ou lien généré par un admin) |
| Supabase Storage | Dossier `backend/uploads` servi sous `/uploads` | JPG/PNG/WebP uniquement, 5 Mo max, nom aléatoire |
| Edge Functions | API Express | Toutes les opérations sensibles sont vérifiées côté serveur |
| Supabase Cron | `node-cron` (chaque minute) | Rappels arrivés à échéance, expiration, reprise après crash |
| RLS PostgreSQL | Contrôle d'accès dans l'API + vues publiques | Voir ci-dessous |

## Équivalent des règles RLS

MySQL n'a pas de Row Level Security. Le navigateur n'accède **jamais** directement à la base : toutes les lectures/écritures passent par l'API, qui applique ces règles :

| Donnée | Règle |
|---|---|
| Tournois | Les brouillons ne sont jamais renvoyés par l'API publique (vue `public_tournaments`, `status <> 'draft'`). |
| Profils | L'API publique lit uniquement la vue `public_players` (gamertag, nom d'affichage, avatar, personnage, ville). E-mail, téléphone et Discord ne sortent que vers le joueur lui-même ou le staff du tournoi concerné. |
| Profil / inscriptions du joueur | `/api/me/*` filtre systématiquement sur `req.user.id`. Le rôle n'est jamais accepté depuis le client (toujours `player` à la création). |
| Organisateur | Toutes les routes `/api/admin/tournaments/:id/*` vérifient `tournament_staff` (`assertTournamentAccess`). Permissions fines : `create_tournaments`, `enter_results`, `send_notifications`. Pas d'accès aux rôles, paramètres, barèmes, audit. |
| Administrateur | Seul un admin attribue un rôle ; il doit toujours rester au moins un admin actif ; un admin ne peut pas se retirer ses propres droits. |

## Autres mesures

- Mots de passe : bcrypt (coût 12). Sessions : jeton aléatoire 256 bits, seul son SHA-256 est stocké ; révocables.
- CSRF : cookie `SameSite=Lax` + en-tête obligatoire `X-Requested-With: tci` sur les requêtes modifiantes + CORS limité à `APP_URL`.
- Limitation de débit : authentification (30 / 15 min), inscriptions (10 / min), API globale (300 / min).
- En-têtes de sécurité : Helmet. Validation de toutes les entrées : Zod.
- Journal d'audit (`audit_logs`) : tournois, statuts, présences, résultats, corrections, points, barèmes, rôles, notifications, paramètres, exports.
- Historique des inscriptions (`registration_history`) : création, désinscription, réinscription, promotion de liste d'attente, modification par l'organisation.

## Dates et fuseau horaire

Toutes les dates sont stockées en **UTC** (`DATETIME`, connexion MySQL en `+00:00`). L'administration saisit en heure d'Abidjan (UTC+0, sans heure d'été) ; la conversion passe par `Intl` (`backend/src/utils/time.js`) pour rester correcte si le fuseau de référence changeait. L'affichage utilise `Intl.DateTimeFormat` avec `timeZone: 'Africa/Abidjan'`.

## Flux des notifications (cahier des charges §7.3)

1. À la publication (statut `open`), les rappels par défaut (J-7, J-3, J-1, Jour J — modifiables dans Paramètres) sont copiés dans `tournament_reminders`.
2. `syncReminderJobs` calcule l'instant d'envoi de chaque rappel actif et crée une tâche `notification_jobs` avec une **clé idempotente** `reminder:t{tournoi}:r{rappel}:{instant}` (contrainte UNIQUE).
3. Modification de date → l'instant change, donc la clé change : l'ancienne tâche en attente est **annulée**, la nouvelle est créée. Annulation / brouillon / terminé → toutes les tâches en attente sont annulées. Un rappel dont l'heure est déjà passée est enregistré « expiré » et jamais envoyé.
4. Chaque minute, le planificateur : remet en attente les tâches bloquées en `sending` depuis 15 min, annule les rappels de tournois inactifs, expire les tâches en retard de plus de `NOTIFICATION_EXPIRY_HOURS`, puis traite les tâches échues.
5. Une tâche est « réservée » atomiquement (`UPDATE … WHERE status='pending'`). Livraison : un message dans la boîte in-app par destinataire (`UNIQUE(job_id, user_id)`), puis un push par appareil actif (`UNIQUE(job_id, subscription_id)`) en respectant les préférences du joueur.
6. Réponse 404/410 du service push → abonnement marqué `expired`. 5 échecs consécutifs → `expired`. Pas de tentatives sans fin.
7. Statuts d'une tâche : en attente, en cours, envoyée, échouée, annulée, expirée. Statistiques et journal par appareil consultables dans l'administration.

## Calcul des classements

- Un tournoi alimente un ou plusieurs classements (`tournament_rankings`) : général, saison, circuit.
- Chaque classement a un barème actif (`ranking_rules.config`) : points par tranche de positions, points par défaut, points de participation, présence vérifiée obligatoire, minimum de présents. **Aucun barème n'est imposé** : sans barème actif, aucun point n'est calculé et l'admin est averti.
- Les points sont calculés à la **publication des résultats**, uniquement à partir des positions saisies et des présences vérifiées. Chaque ligne `ranking_points` conserve la règle appliquée, la position et le nombre de présents (classement explicable, consultable par les joueurs).
- Corrections : modification des résultats après publication → recalcul + journalisation ; ajustements manuels motivés ; changement de barème avec recalcul optionnel. Un classement « clos » est figé.
