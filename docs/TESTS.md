# Tests exécutés et limites connues

Environnement de test : Windows 11, Node.js 24, MySQL 9.7 (instance isolée), navigateur Chromium (vue mobile 375×812 et bureau 1440×900).

## Tests automatisés

### `npm test` — tests unitaires (10/10)

- Conversion heure d'Abidjan ↔ UTC.
- Calcul J-7 / Jour J et décalage à 1 h avant le début si nécessaire.
- Plan de rappels : rappels désactivés ignorés, rappels passés « expirés », clé idempotente différente si la date change, aucun rappel pour un tournoi annulé/brouillon/terminé.
- Barème : points par tranche, absent classé → 0, participation, seuil de présents, barème vide par défaut.
- États d'inscription : ouvert, complet, liste d'attente, date limite, annulé. Transitions de statut.

### `npm run test:api` — test de bout en bout (46/46)

Correspondance avec les critères d'acceptation (§10) :

| Critère | Vérification |
|---|---|
| 1, 2 | Liste et détail publics sans compte ; brouillon invisible (404) |
| 3 | Création de compte (rôle forcé à « joueur » même si le client envoie `role: admin`), profil complété, gamertag en double refusé |
| 4, 5 | Inscription à un tournoi ouvert ; seconde inscription bloquée (409) ; tournoi clos refusé |
| 6 | Création (brouillon), publication, modification, clôture, passage en terminé, annulation |
| 7 | Liste des inscrits, export CSV, présence marquée séparément avec validateur et horodatage |
| 8 | Organisateur : tournoi hors périmètre (403), gestion des rôles (403), envoi de notification sans permission (403) |
| 9 | Saisie des résultats ; publication refusée tant que le tournoi n'est pas terminé ; résultats publics |
| 10 | Classement calculé à partir du barème et des présences ; détail des points explicable ; aucune donnée privée exposée |
| 11 | Enregistrement et révocation d'un abonnement push |
| 12 | Notification envoyée une seule fois (renvoi refusé), journal par appareil, message dans la boîte in-app |
| 13 | Changement de date → 4 anciens rappels annulés, 4 nouveaux créés ; annulation du tournoi → rappels annulés |
| 15 | Seule la clé publique VAPID est exposée |
| — | Capacité 1 : liste d'attente puis promotion automatique après désinscription ; protection CSRF |

### `npm run test:integrations` — start.gg / Challonge (42/42)

Contre un faux serveur start.gg/Challonge (`npm run mock:providers`) : voir [INTEGRATIONS.md](INTEGRATIONS.md#tests). Le test `test:api` a été relancé après ces évolutions : 46/46.

### `npm run test:auth` — inscription par code e-mail (20/20)

Confirmation du mot de passe, photo > 5 Mo refusée, compte créé seulement après le code, renvoi limité à 1/min, 5 essais max, code à usage unique, e-mail unique tous types de comptes confondus (y compris en majuscules), mot de passe oublié par code (réponse identique si l'adresse est inconnue, sessions déconnectées, code à usage unique), changement de photo. API en développement sans SMTP (codes renvoyés en `dev_code`).

> Les tests `test:integrations` supposent une base sans les tournois fictifs déjà importés (ils créent des données). Ne pas les lancer sur la base réelle.

## Tests manuels dans le navigateur

- Mobile : accueil (UI-01), détail (UI-02), création de compte puis inscription (UI-03) avec message d'erreur si le règlement n'est pas accepté, confirmation, classement (UI-04).
- Bureau : connexion admin, tableau de bord (UI-05) avec indicateurs réels, check-in d'un joueur, onglet résultats avec détail des points, pages notifications, programmation, joueurs, barèmes, paramètres, journal, calendrier. Aucune erreur console.

## Non testé / limites connues

- **Réception réelle d'un push sur téléphone** : non testée (nécessite un domaine HTTPS et des appareils). Le test API utilise un abonnement fictif ; l'envoi, la journalisation de l'échec et la gestion des abonnements ont été vérifiés. À valider en phase 6 sur Android et iPhone (iOS 16.4+, PWA ajoutée à l'écran d'accueil).
- **Installation PWA** sur Android/iPhone réels : non testée ici.
- Envoi d'e-mails de récupération : non testé sans serveur SMTP (le lien est journalisé côté serveur, ou généré par un admin).
- Le planificateur tourne dans le processus de l'API : en cas d'arrêt du serveur, les rappels en retard de plus de `NOTIFICATION_EXPIRY_HOURS` passent en « expirés » au redémarrage (comportement voulu).
- Les envois push sont séquentiels : adapté à quelques milliers d'abonnés ; au-delà, prévoir une file de traitement.
- Pas de suppression de compte en libre-service (politique de conservation à définir, cf. DECISIONS.md).
- Pas de mode hors ligne pour les données (volontaire : une inscription exige le réseau) ; seul le shell de l'application est en cache.
