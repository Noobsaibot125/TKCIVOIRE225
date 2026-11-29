# Audit de la plateforme Tekken Côte d'Ivoire — novembre 2026

> Phase 1 : analyse seule. Aucune ligne de code n'a été modifiée pour cet audit.
> Chaque constat ci-dessous a été vérifié dans le code (fichier cité), pas déduit des noms de fichiers.

---

## 1. État actuel du projet

| Élément | Constat |
|---|---|
| Type | PWA installable (manifest + service worker maison `frontend/public/sw.js`), pas d'APK : conforme à l'objectif. |
| Frontend | React 18 + Vite 6 + React Router 6, CSS maison (`styles.css`, ~700 lignes), 3 dépendances seulement. |
| Backend | Node 20 / Express 4 (ESM), Zod, Helmet, express-rate-limit, multer, web-push, nodemailer (+ Brevo/Resend en HTTPS), node-cron. |
| Base | MySQL 8, **31 tables**, 11 migrations versionnées (`backend/migrations`), vues publiques `public_tournaments` / `public_players`. |
| Volume | ~15 000 lignes de code applicatif. Fichiers les plus lourds : `admin/TournamentManage.jsx` (732), `routes/admin/tournaments.js` (706), `services/importer.js` (543). |
| Tests | 19 tests unitaires (`node --test`) + scripts de bout en bout (`api-smoke`, `integrations-e2e`, `auth-otp`) lancés à la main. Aucun test frontend. |
| Déploiement | Préparé pour Railway (commits récents), domaine `tekkenivoire.ci` présent dans les balises Open Graph. |
| Documentation | Bonne : README, ARCHITECTURE, DECISIONS, INTEGRATIONS, TESTS, cahier des charges. |

**Verdict global** : la base est saine, sobre et bien pensée (peu de dépendances, sécurité de base correcte, logique métier riche). Le choix React + Express + MySQL est **pertinent et doit être conservé**. Les vrais risques ne sont pas techniques mais touchent **l'intégrité du classement** et **la fiabilité de l'hébergement**.

---

## 2. Fonctionnalités existantes et état d'avancement

| Domaine | Fonctionnalité | État |
|---|---|---|
| Comptes | Inscription avec code e-mail, connexion, mot de passe oublié par code, sessions (cookie httpOnly, jeton haché), liste et révocation des sessions | ✅ Terminé |
| Rôles | Gamer / organisateur (permissions fines) / admin ; admin jamais attribuable côté client | ✅ Terminé |
| Tournois | Création, brouillon → ouvert → clos → terminé / annulé, public ou privé, capacité, **liste d'attente avec promotion automatique**, champs d'inscription configurables, lien d'inscription externe, équipe d'organisation | ✅ Terminé |
| Inscriptions | Inscription / désinscription, historique, export | ✅ Terminé |
| Check-in | Pointage des présences par l'organisateur (présent / absent) | 🟡 Basique : pas d'auto check-in, pas de QR, pas de fenêtre horaire |
| Brackets sur le site | Élimination simple, double élimination, poule (`services/bracketEngine.js`), affichage public | ✅ Terminé (tests dédiés) |
| Résultats | Saisie, publication, correction, recalcul des points | ✅ Terminé |
| start.gg / Challonge | Import par lien, **découverte automatique** des tournois d'organisateurs (15 min), synchro des inscrits, import du classement final, liaison des profils (mot de passe + code e-mail, ou code dans la bio), fusion des profils importés | ✅ Terminé, mais voir §3 (DQ) |
| Classements | Général / saison / circuit, barèmes par position, points de participation, **présence vérifiée exigée**, seuil de joueurs, ajustements manuels, détail explicable des points, saison annuelle automatique | ✅ Terminé |
| Notifications | Web Push + boîte in-app, rappels J-7/J-3/J-1/Jour J, « Nouveau tournoi », relances 8 h/14 h/20 h, envois manuels et programmés, journal d'envoi, invitation à activer après connexion | ✅ Terminé (cadence à revoir, §3) |
| Annonces | Annonces + visuels de classement (circuits), carrousel sur l'accueil | ✅ Terminé |
| Profils | Profil privé (pilotage admin, stats organisateur, stats joueur), page publique joueur et organisateur, position du joueur dans les résultats | 🟡 Incomplet : pas de réseaux sociaux, pas de badges, personnage en texte libre |
| Administration | Tableau de bord, comptes et rôles, saisons et barèmes, paramètres, journal d'audit, programmation des notifications | ✅ Terminé |
| Communauté | Actualités longues, portraits, galerie, live | ❌ Absent |
| Données personnelles | Texte de confidentialité ; suppression de compte uniquement sur demande | 🟡 Partiel |

---

## 3. Insuffisances et problèmes identifiés

Légende de priorité : **P1** indispensable · **P2** important · **P3** évolution.

### 3.1 Intégrité du classement (le cœur de la plateforme)

| # | Problème constaté | Pourquoi c'est grave | Prio | Solution recommandée |
|---|---|---|---|---|
| C1 | **Les joueurs DQ / absents d'un tournoi start.gg reçoivent des points.** `importResults` (`services/importer.js`) marque « présent » **tout joueur présent dans le classement final** start.gg. Or start.gg attribue une place aux joueurs disqualifiés (DQ) qui ne se sont jamais présentés. | Contredit directement ta règle fondamentale : « les points dépendent de la participation réelle ». Un inscrit absent peut finir 17e et marquer des points. | **P1** | Importer aussi les **sets** de l'événement (`event.sets`, champ `displayScore = "DQ"`). Seul un joueur ayant **au moins un set réellement joué** est marqué présent. Les joueurs uniquement DQ sont marqués « absent (DQ) » et ne reçoivent rien. |
| C2 | **Publication automatique des résultats importés** (`auto_publish_imported_results` vrai par défaut) : points attribués sans aucune relecture humaine. | Une erreur start.gg (mauvais événement, doublon, test) entre directement dans le classement officiel. | **P1** | Par défaut : résultats importés **en attente de validation**. L'organisateur ou l'admin relit (présents, DQ, positions), puis publie. Ajouter une **fenêtre de contestation de 48 h** avant que les points soient définitifs. |
| C3 | **N'importe quel compte organisateur alimente le classement officiel.** L'inscription organisateur donne un accès immédiat avec `create_tournaments`, `enter_results` et `send_notifications` (`routes/auth.js`), et **tout tournoi est relié automatiquement à la saison annuelle** (`linkTournamentToAnnualSeason` dans `applyTournamentPoints`). | Un faux organisateur peut créer un tournoi, saisir des résultats et s'attribuer des points (ou à un ami). Le classement n'a alors plus de valeur. | **P1** | Introduire l'**homologation** : un tournoi ne compte pour le classement officiel que s'il est **homologué par un admin** (statut « Officiel » / « Communautaire »). Ajouter aussi un badge « Organisateur vérifié » attribué par l'admin. |
| C4 | **La fusion d'un profil importé transfère son historique** après une simple preuve mot de passe + code e-mail, qui ne prouve pas la propriété du profil start.gg (risque déjà accepté pour la liaison simple). | Quelqu'un peut « récupérer » le palmarès et les points d'un autre joueur. | **P1** | Garder la méthode simple pour **lier**, mais exiger le **code dans la bio** ou une **validation admin** dès que la liaison **fusionne des résultats ou des points**. |

### 3.2 Hébergement, données et exploitation

| # | Problème | Pourquoi | Prio | Solution |
|---|---|---|---|---|
| H1 | **Fichiers envoyés stockés sur le disque local** (`config.uploadDir`, servis par `express.static`). Sur Railway, le disque est **effacé à chaque redéploiement** sans volume. | Avatars, affiches et visuels de classement disparaissent. | **P1** (à vérifier sur Railway) | Monter un **Railway Volume** sur `UPLOAD_DIR`, ou passer à un stockage objet (Cloudflare R2, gratuit jusqu'à 10 Go). |
| H2 | **Sauvegardes non automatisées** : seule une commande `mysqldump` est décrite dans le README. | Une perte de base = perte de tout l'historique compétitif. | **P1** | Sauvegarde quotidienne automatique (backups Railway ou cron `mysqldump` vers R2), rétention 30 jours, **test de restauration**. |
| H3 | **Migrations non appliquées au déploiement** : constaté pendant nos échanges (migration 011 absente en local, page d'accueil en erreur). | Un déploiement peut casser le site sans alerte. | **P1** | Lancer `npm run migrate` avant le démarrage (commande de pré-déploiement Railway) et faire échouer le démarrage si une migration échoue. |
| H4 | **Aucune supervision** : pas de suivi d'erreurs ni d'alerte de disponibilité. | Les pannes sont découvertes par les joueurs. | P2 | UptimeRobot (gratuit) sur `/api/health` + journal d'erreurs (Sentry gratuit ou table `error_logs`). |
| H5 | Planificateur (`node-cron`) et limitation de débit **en mémoire, dans le processus API**. | Correct avec **une seule instance** ; avec deux instances, les rappels partiraient en double. | P2 | Documenter « 1 instance » maintenant ; si besoin plus tard, verrou MySQL (`GET_LOCK`) sur les tâches planifiées. Pas besoin de Redis à cette échelle. |

### 3.3 Notifications

| # | Problème | Pourquoi | Prio | Solution |
|---|---|---|---|---|
| N1 | **Relances 8 h / 14 h / 20 h envoyées par tournoi** (`announceOpenTournaments` crée une notification par tournoi ouvert). Avec 5 tournois ouverts, cela fait **15 notifications par jour**. | Fatigue : les gamers coupent les notifications, et le canal le plus précieux de la plateforme est perdu. | **P1** | Un **récapitulatif unique par créneau** (« 3 tournois ouverts : … »), une limite de 2 à 3 notifications par jour et par joueur, des préférences par catégorie, et la relance « Dernier jour » gardée à part. |
| N2 | Un organisateur non vérifié déclenche une **notification à tous les gamers** dès la publication d'un tournoi. | Vecteur de spam. | P1 (lié à C3) | « Nouveau tournoi » envoyé automatiquement seulement pour les organisateurs vérifiés ; sinon, après validation admin. |

### 3.4 Sécurité

**Points forts vérifiés** :
- mots de passe en bcrypt (coût 12), jetons de session hachés, cookie httpOnly et SameSite=Lax ;
- protection CSRF par en-tête, Helmet et CSP ;
- validation Zod, filtres de type sur les envois de fichiers ;
- jetons start.gg et Challonge chiffrés (`utils/crypto.js`) ;
- journal d'audit, codes à usage unique, rôle admin jamais attribuable depuis le client.

| # | Problème | Prio | Solution |
|---|---|---|---|
| S1 | Le type des images envoyées est vérifié sur le **type déclaré par le navigateur** (multer), pas sur le contenu réel. | P2 | Ré-encoder chaque image avec `sharp` à l'envoi (ce qui vérifie le contenu, supprime les métadonnées EXIF/GPS et réduit le poids, voir P1). |
| S2 | Limitation de débit par IP derrière Cloudflare / Railway : si `TRUST_PROXY` est mal réglé, tous les visiteurs partagent la même IP. | P2 | Vérifier `TRUST_PROXY=true` en production, plus une limite par **compte** sur la connexion. |
| S3 | Pas de double authentification pour les admins. | P3 | Code e-mail à chaque nouvelle connexion admin (le mécanisme OTP existe déjà). |
| S4 | Pas de suppression de compte en libre-service (loi ivoirienne n° 2013-450 sur les données personnelles, ARTCI). | P2 | Bouton « Supprimer mon compte » qui anonymise le profil et garde les résultats sous le nom « Joueur supprimé ». |

### 3.5 Performances (réalité mobile en Côte d'Ivoire)

| # | Problème | Prio | Solution |
|---|---|---|---|
| F1 | **Images envoyées telles quelles** (jusqu'à 5 Mo, aucune réduction côté serveur). Les affiches sont affichées en fond de carte. | **P1** pour un public sur données mobiles | Redimensionnement à l'envoi (`sharp` : 1200 px en WebP, plus une miniature de 400 px). Coût en données divisé par 5 à 10. |
| F2 | **Un seul fichier JS de 426 Ko** qui contient tout l'espace d'administration, chargé par chaque visiteur. | P2 | `React.lazy` sur `/admin/*`, le bracket et les guides. Gain d'environ 40 % sur le premier chargement des gamers. |
| F3 | Synchronisation des inscrits en N+1 requêtes (`syncEntrants`). | P3 | Requête groupée `IN (...)`. Sans urgence à l'échelle actuelle. |

### 3.6 Organisation du code et évolutivité

| # | Problème | Prio | Solution |
|---|---|---|---|
| O1 | Personnage principal en **texte libre** (`profiles.main_character`). | P2 | Table de référence `characters` (roster Tekken 8). C'est la condition du classement par personnage. |
| O2 | Aucune donnée **match par match** pour les tournois start.gg (seulement le classement final). | P2 | Importer les sets (le même travail que C1) : face-à-face, taux de victoire, progression. |
| O3 | Fichiers volumineux (`TournamentManage.jsx`, `admin/tournaments.js`), nombreux styles en ligne, logique de carrousel dupliquée (`HeroSlider` / `AnnouncementSlider`). | P3 | Découper progressivement à chaque évolution d'un fichier ; créer un hook `useCarousel`. Pas de réécriture. |
| O4 | Tests limités au backend, et scripts de bout en bout non lancés automatiquement. | P2 | GitHub Actions : `npm test` + build frontend à chaque push. Ajouter des tests sur les points (C1, C2, C3). |
| O5 | Pas de TypeScript. | — | **Ne pas migrer** : coût élevé, gain faible pour une équipe réduite. Utiliser JSDoc et Zod aux frontières de l'API. |

---

## 4. Analyse de l'architecture technique

- **Scalabilité** : une instance Node avec MySQL tient largement **plusieurs milliers de joueurs et des dizaines de tournois par mois**. Le goulot d'étranglement n'est pas le CPU mais **les images** (F1) et **la base sans sauvegarde** (H2).
- **Sécurité** : bon niveau de base. Les risques réels sont fonctionnels (C3, C4, N2), pas techniques.
- **Erreurs** : gestionnaire d'erreurs centralisé et messages en français, mais rien n'est remonté à l'équipe (H4).
- **Maintenance** : peu de dépendances, migrations versionnées, bonne documentation : c'est un atout majeur à préserver.
- **Intégrations** : start.gg (GraphQL) et Challonge sont bien encapsulés dans `integrations/`. Ajouter un fournisseur (Tonamel, par exemple) est simple.
- **PWA** : installable, mise en cache de l'interface, push. L'objectif « pas d'APK » est tenu.
- **Partage de liens** : les balises Open Graph sont **statiques**. Un lien de tournoi partagé sur WhatsApp affiche l'aperçu générique, ni l'affiche ni la date. C'est le principal canal de diffusion en Côte d'Ivoire (P2, forte valeur).

---

## 5. Recommandations UX/UI

| Constat | Recommandation | Prio |
|---|---|---|
| Navigation basse à 5 entrées claire et cohérente (Accueil, Tournois, Résultats, Ranking, Profil). | À garder. | — |
| Aucun bouton de partage. | Bouton **« Partager sur WhatsApp »** sur les tournois, résultats et classements, avec aperçu dynamique (affiche, date, lieu). | P2 |
| Profil joueur peu « compétitif » : ni personnage visuel, ni réseaux, ni badges, ni courbe. | Carte joueur : personnage(s) avec icône, commune, réseaux (Discord, TikTok, X, Twitch, YouTube), palmarès, badges, courbe de rang sur la saison, taux de présence. | P2 |
| Aucune indication visible sur la valeur d'un tournoi pour le classement. | Étiquette « Officiel · compte pour le classement » / « Communautaire » sur chaque carte de tournoi. | P1 (avec C3) |
| Check-in uniquement côté organisateur, souvent sur papier le jour J. | Auto check-in : QR code affiché sur place, ou code à 4 chiffres donné par l'organisateur, accepté pendant une fenêtre de 30 minutes. | P2 |
| Carte « Road to Singapore » publiée en image manuelle. | Classement de circuit avec **ligne de qualification** visible (« Top 8 qualifiés »). Le visuel se génère ensuite depuis les données (voir §7). | P2 |
| Accessibilité : `lang="fr"`, ARIA sur les carrousels, `prefers-reduced-motion` respecté (clignotement, carrousels). | Vérifier le contraste du texte gris sur les cartes sombres et les cibles tactiles d'au moins 44 px sur les filtres. | P3 |

---

## 6. Nouvelles fonctionnalités proposées

### A. Compétitions
| Fonctionnalité | Justification | Difficulté | Valeur | Dépendances |
|---|---|---|---|---|
| Détection DQ / no-show (C1) | Règle fondamentale | Moyenne | Très forte | Import des sets start.gg |
| Relecture puis publication des résultats importés, contestation 48 h (C2) | Fiabilité | Moyenne | Très forte | — |
| Homologation des tournois et niveaux (Local / Ranking / Major) avec coefficient de points | Classement crédible, motivation à jouer les gros événements | Moyenne | Très forte | C3 |
| Auto check-in QR / code | Présence vérifiée sans papier | Moyenne | Forte | — |
| Tournoi en ligne / hors ligne (champ + filtre ; le en ligne peut compter moins ou dans un classement séparé) | Réalité post-COVID, joueurs hors Abidjan | Faible | Moyenne | Homologation |
| Ajout au calendrier (.ics / Google Agenda) | Réduit les oublis | Faible | Moyenne | — |

### B. Classement
| Fonctionnalité | Difficulté | Valeur | Dépendances |
|---|---|---|---|
| Classement **par personnage** | Moyenne | Forte | Table `characters`, personnage déclaré à l'inscription ou au check-in |
| Historique et courbe de progression par saison | Faible | Forte | Données existantes (`ranking_points`) |
| Badges automatiques (1er tournoi, podium, champion, 10 tournois, assiduité) | Faible | Forte (rétention) | — |
| Panthéon des saisons (champions archivés) | Faible | Moyenne | Saisons closes |
| Face-à-face et taux de victoire | Moyenne | Forte | Import des sets (O2) |

### C. Profils
Réseaux sociaux, personnages principal et secondaire, badge « Joueur vérifié » (profil start.gg prouvé), palmarès mis en avant, statistiques. Difficulté faible à moyenne, forte valeur communautaire.

### D. Communauté
| Fonctionnalité | Difficulté | Valeur | Remarque |
|---|---|---|---|
| Articles et actualités (annonce longue avec image) | Faible | Forte | Extension des annonces existantes |
| « Joueur du mois » / portraits | Faible | Forte | Type d'annonce dédié |
| Galerie | Faible | Moyenne | **Liens et intégrations YouTube / TikTok / Facebook**, pas d'hébergement de vidéos (coût) |
| Lien « En direct » sur un tournoi | Faible | Moyenne | Twitch / YouTube / Facebook Live |

### E. Administration
File de validation (organisateurs, tournois à homologuer, résultats importés, fusions de profils), statistiques de croissance (nouveaux joueurs, rétention, présence par commune), état des sauvegardes. Difficulté moyenne, forte valeur pour l'admin.

---

## 7. Fonctionnalités innovantes adaptées à la Côte d'Ivoire

1. **Visuels générés automatiquement** (podium d'un tournoi, top 10 du classement, « Road to… ») au format story et post, à partir des données (avec `sharp`). Le visuel « Road to Singapore » est aujourd'hui fabriqué à la main : cela fait gagner des heures et garantit des chiffres exacts. *Difficulté moyenne · valeur très forte.*
2. **WhatsApp d'abord** : aperçus dynamiques des liens, bouton de partage, lien vers la chaîne WhatsApp officielle, message prérempli « Je participe à … ». *Faible · très forte.*
3. **Mode économie de données** : images WebP réduites, chargement différé, aucune vidéo hébergée. *Faible · forte.*
4. **Tracker de qualification** (Evo, Road to…) : places qualificatives, points restants à jouer, scénario « ce qu'il te faut au prochain tournoi ». *Moyenne · forte.*
5. **Cotation de niveau (type Elo/Glicko)** séparée des points de saison : les points récompensent la régularité, la cotation mesure le niveau réel. Utile pour les têtes de série. *Moyenne · forte.* Dépend de l'import des sets.
6. **Carte des lieux de jeu** (salles, gaming centers, communes) et « cherche sparring » par commune. *Moyenne · moyenne.*
7. **Paiement Mobile Money** des frais d'inscription (Wave, Orange Money via CinetPay ou PayDunya). *Élevée · forte,* mais dépend d'un contrat, de frais et d'obligations légales : à garder pour plus tard.
8. **Espace partenaires** : logos des sponsors sur les tournois et une page partenaire avec statistiques d'audience. *Faible · forte pour le financement.*

---

## 8. Tableau des priorités

| Prio | Élément | Difficulté | Valeur |
|---|---|---|---|
| **P1** | C1 Détection DQ / no-show start.gg | Moyenne | Très forte |
| **P1** | C2 Validation avant publication + contestation | Moyenne | Très forte |
| **P1** | C3 Homologation des tournois et organisateurs vérifiés | Moyenne | Très forte |
| **P1** | C4 Preuve renforcée pour les fusions de profils | Faible | Forte |
| **P1** | H1 Stockage persistant des fichiers | Faible | Très forte |
| **P1** | H2 Sauvegardes automatiques + test de restauration | Faible | Très forte |
| **P1** | H3 Migrations au déploiement | Faible | Forte |
| **P1** | N1/N2 Récapitulatif de notifications, limites, anti-spam | Moyenne | Très forte |
| **P1** | F1 Redimensionnement des images | Faible | Forte |
| P2 | Partage WhatsApp + aperçus dynamiques | Moyenne | Très forte |
| P2 | Profils enrichis + badges + courbe de progression | Moyenne | Forte |
| P2 | Auto check-in QR / code | Moyenne | Forte |
| P2 | Table des personnages + classement par personnage | Moyenne | Forte |
| P2 | Import des sets (face-à-face, statistiques) | Moyenne | Forte |
| P2 | Découpage du JS (admin chargé à la demande) | Faible | Moyenne |
| P2 | Supervision (uptime + erreurs), CI GitHub Actions | Faible | Moyenne |
| P2 | Suppression de compte en libre-service | Faible | Moyenne (légal) |
| P2 | Articles, Joueur du mois, liens live | Faible | Forte |
| P3 | Visuels générés automatiquement | Moyenne | Très forte |
| P3 | Cotation de niveau, tracker de qualification | Moyenne | Forte |
| P3 | Carte des lieux, sparring, galerie | Moyenne | Moyenne |
| P3 | Mobile Money, espace partenaires | Élevée | Forte |
| P3 | Double authentification admin, refactorisation progressive | Faible | Moyenne |

---

## 9. Architecture cible

**Aucune migration de stack.** On garde React + Vite (PWA), Express et MySQL, et on ajoute seulement :

```
Navigateur (PWA)
   │  HTTPS (Cloudflare : DNS, cache des images)
   ▼
API Express — 1 instance
   ├─ au démarrage : npm run migrate (échec = pas de démarrage)
   ├─ service d'images : sharp → WebP 1200 px + miniature 400 px
   ├─ pages /tournois/:slug, /joueurs/:tag : injection des balises Open Graph dans index.html
   ├─ tâches planifiées (node-cron) protégées par un verrou MySQL
   └─ envoi des fichiers → Railway Volume ou Cloudflare R2
MySQL (Railway) ── sauvegarde quotidienne → R2 (30 jours)
Supervision : UptimeRobot (/api/health) + journal d'erreurs
CI : GitHub Actions (tests + build) à chaque push
```

**Modèle de données à ajouter** (migrations additives) :
- `tournaments.tier` (local, ranking, major), `tournaments.is_official`, `tournaments.is_online`, `tournaments.results_status` (en attente, publié, contesté) ;
- `users.is_verified_organizer` ;
- `characters` (référentiel) et `profiles.main_character_id` / `secondary_character_id` ;
- `profile_links` (réseaux sociaux) ;
- `match_sets` (sets importés : joueurs, score, DQ) ;
- `badges` et `user_badges` ;
- `attendance.method` (organisateur, QR, code, import).

---

## 10. Feuille de route

| Étape | Durée indicative | Contenu | Résultat |
|---|---|---|---|
| **0. Fiabilité** | 1 semaine | H1 stockage, H2 sauvegardes, H3 migrations, H4 supervision, F1 images | Plus aucune perte de données, site rapide sur données mobiles |
| **1. Intégrité du classement** | 2 à 3 semaines | C1 sets et DQ, C2 validation et contestation, C3 homologation et organisateurs vérifiés, C4 fusions, N1/N2 notifications | Un classement **incontestable** : la base de la crédibilité |
| **2. Expérience joueur** | 3 semaines | Partage WhatsApp, aperçus dynamiques, profils enrichis, badges, progression, auto check-in, personnages, découpage du JS | Les joueurs ont une raison de revenir et de partager |
| **3. Communauté** | 2 semaines | Articles, Joueur du mois, liens live, galerie, suppression de compte, CI | La plateforme devient le média de la scène |
| **4. Innovation** | Progressif | Visuels générés, tracker de qualification, cotation, face-à-face, lieux et sparring, partenaires, Mobile Money | Avantage unique, attractivité pour les sponsors |

---

## Vision

Faire de **Tekken Côte d'Ivoire** la référence officielle de la scène, avec une règle simple : *un point = un match réellement joué*.

- Pour les **joueurs** : un profil compétitif dont ils sont fiers (palmarès, personnages, progression, badges) et qu'ils partagent sur WhatsApp.
- Pour les **organisateurs** : publier un tournoi start.gg suffit. Le site annonce, rappelle, vérifie les présences, importe les résultats et produit les visuels.
- Pour les **administrateurs** : un classement homologué, des files de validation claires et des données sauvegardées.
- Pour les **partenaires** : une audience mesurable, un calendrier fiable et des champions identifiés.

L'ordre compte : **fiabilité → crédibilité du classement → expérience → communauté → innovation**. Sans un classement incontestable, toutes les autres fonctionnalités perdent leur valeur. Avec lui, la plateforme devient naturellement le point central de Tekken en Côte d'Ivoire.
