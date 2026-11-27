# start.gg, Challonge et classement automatique

## Ce que fait l'application

| Pour qui | Fonction |
|---|---|
| Organisateur | Inscription directe « Je suis organisateur » (accès immédiat, limité à ses propres tournois). |
| Organisateur | **Importer avec un lien** start.gg ou Challonge : le tournoi est publié dans « Tournois à venir » avec un bouton d'inscription vers la plateforme. |
| Organisateur | **Connecter son compte start.gg** (OAuth) ou **sa clé API Challonge** : liste de ses tournois, import en un clic. |
| Automatique | Toutes les 15 minutes : mise à jour de la date et du nombre d'inscrits ; dès que le tournoi est **terminé**, import du classement final, publication et calcul des points. |
| Automatique | Chaque tournoi alimente la **Saison AAAA** (classement annuel : tous les tournois de l'année s'additionnent). |
| Joueur | Les joueurs classés sont créés automatiquement (« profil importé ») s'ils n'ont pas encore de compte. |
| Joueur | **Lier son compte start.gg** (OAuth) rattache immédiatement ses résultats ; sinon « Réclamer mes résultats » (lien de profil start.gg ou pseudo Challonge), validé par un admin. |

Les tournois créés à la main dans l'application continuent de fonctionner comme avant (inscription interne, check-in, saisie des résultats) et comptent aussi pour la saison annuelle.

## Configuration (backend/.env)

1. **`INTEGRATIONS_SECRET`** — obligatoire pour stocker les jetons/clés des comptes liés (chiffrés AES-256-GCM). Déjà généré dans ton `.env` local. Ne le change pas ensuite, sinon les comptes liés devront être reconnectés.
2. **Import par lien start.gg** — `STARTGG_API_TOKEN` : sur start.gg, *Profil → Developer Settings → Create new token*.
3. **Connexion « via son compte start.gg »** — sur start.gg, *Developer Settings → OAuth Applications* : crée une application, déclare l'URL de redirection
   `https://TON-DOMAINE/api/integrations/startgg/callback` (en local : `http://localhost:5173/api/integrations/startgg/callback`),
   puis renseigne `STARTGG_CLIENT_ID` et `STARTGG_CLIENT_SECRET`. Sans ces valeurs, le bouton de connexion est masqué et la réclamation par lien (validée par un admin) reste disponible.
4. **Import par lien Challonge** — `CHALLONGE_API_KEY` : sur challonge.com, *Settings → Developer API*. Chaque organisateur peut aussi enregistrer sa propre clé dans « Importer start.gg / Challonge ».
5. Redémarre l'API.

## Règles appliquées à l'import

- Un tournoi start.gg peut contenir plusieurs jeux : l'événement Tekken est présélectionné, l'organisateur peut en choisir un autre. Un même événement ne peut être importé qu'une fois.
- Avoir un classement final sur start.gg / Challonge vaut **présence vérifiée** (le joueur a joué). Les points suivent le barème de la saison annuelle.
- Si l'organisateur a déjà publié des résultats à la main pour ce tournoi, l'import automatique ne les écrase pas.
- Correspondance des joueurs : identifiant joueur start.gg (fiable), pseudo Challonge ou, à défaut, nom affiché dans le tableau Challonge. Un même joueur sur start.gg et Challonge peut apparaître deux fois tant qu'il n'a pas réclamé ses profils : la réclamation fusionne les deux.
- La fusion d'un profil importé dans un compte joueur est définitive et journalisée.

## Barème de la saison annuelle

Aucun barème officiel n'a été fourni : la première saison est créée avec un **barème provisoire** (1er 100, 2e 80, 3e 65, 4e 55, 5e–6e 45, 7e–8e 35, 9e–12e 25, 13e–16e 15, 17e–24e 10, 25e–32e 5, au-delà 2).
À valider ou modifier dans *Admin → Saisons & barèmes → Saison AAAA → Barème* (option « Recalculer les tournois déjà publiés »). Chaque nouvelle année reprend le barème de l'année précédente.

## Tests

Les API réelles n'étant pas accessibles sans identifiants, un faux serveur (`backend/test/mock-providers.mjs`) imite start.gg et Challonge avec des données fictives. Le test `npm run test:integrations` (27 vérifications) couvre : inscription organisateur, import par lien, double import refusé, tournoi à venir puis terminé (synchronisation), Challonge, cumul annuel, périmètre organisateur, réclamation et fusion. **À valider avec un vrai tournoi start.gg dès que les clés sont configurées.**

## Publication automatique des tournois des organisateurs

- Un organisateur relie son profil start.gg (code dans la bio, onglet *start.gg / Challonge* du profil) ou sa clé API Challonge.
- Toutes les 15 minutes (`services/discovery.js`, lancé avant la synchro), ses tournois **Tekken** passés et à venir sont recherchés et publiés (`auto_imported = 1`), rattachés à son compte. Recherche immédiate : bouton « Rechercher maintenant » (Profil → Mes tournois) ou `POST /api/me/organized/discover`.
- start.gg ne renvoie que les tournois **publiés et référencés** dans sa recherche (filtre `ownerId` + vue « admin ») : un tournoi non répertorié s'importe par son lien.
- Page publique de l'organisateur : `/joueurs/<pseudo>` (tournois à venir et passés), liée depuis la fiche de chaque tournoi.

## Annonce des tournois aux gamers

`services/announce.js` : chaque jour à **8 h, 14 h et 20 h** (heure d'Abidjan, cron `ANNOUNCE_CRON`), chaque tournoi aux inscriptions ouvertes (hors démo, pas complet) est notifié (push + boîte de réception, catégorie *annonces*) aux **gamers qui ne sont pas encore inscrits**, **jusqu'à la clôture des inscriptions** (date limite, sinon début du tournoi). Titres : « Nouveau tournoi » la 1re fois, puis « N'oublie pas », et « Dernier jour » le jour de la clôture. Un même créneau n'est jamais envoyé deux fois (clé `announce:<id>:<heure>`).

## Liaison start.gg des gamers : mot de passe + code e-mail

- Le gamer colle le lien de son profil start.gg (onglet *start.gg / Challonge* du profil). Le site affiche le pseudo trouvé.
- Il coche « Ce profil est le mien », entre le mot de passe de son compte, puis le code à 6 chiffres reçu par e-mail (15 min, 5 essais, renvoi après 60 s).
- L'étape en cours est gardée côté serveur : revenir de l'application mail ne fait rien perdre.
- Limite connue : cette méthode prouve que la personne possède son compte sur le site, pas le profil start.gg. Un profil déjà lié à un compte ne peut pas être pris par un autre ; chaque liaison est tracée (`identity_claims.method = 'password_otp'` et journal d'audit). Les organisateurs gardent le code dans la bio.
