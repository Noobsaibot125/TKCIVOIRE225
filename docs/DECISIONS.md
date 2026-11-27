# Décisions à prendre par l'organisation

Conformément au cahier des charges (§12), aucune de ces questions n'a été tranchée arbitrairement. Chaque point est **configurable** dans l'application ou signalé ici.

| # | Sujet | État dans l'application | Où le régler |
|---|---|---|---|
| 1 | Logo officiel / charte graphique | ✅ Logo officiel intégré (éléphant vert/orange). Palette : vert `#1F8F14` / `#3DB51E` (marque, boutons), orange `#F0902A` (accents, navigation active), rouge réservé aux erreurs. | Remplacer `frontend/public/brand/logo-source.webp` puis `npm --prefix frontend run icons` ; couleurs dans `frontend/src/styles.css` (`--brand*`, `--accent*`) |
| 2 | Champs obligatoires de l'inscription | Gamertag toujours demandé. Nom d'affichage, Discord, téléphone, information complémentaire : obligatoire / facultatif / non demandé. | Admin → Paramètres (défaut) et chaque tournoi |
| 3 | Événements réservés aux membres ? | Tous les tournois publiés sont publics (recommandation du cahier des charges). | Évolution à prévoir si nécessaire |
| 4 | Capacité et liste d'attente | Capacité facultative ; liste d'attente activable ; promotion automatique quand une place se libère. | Chaque tournoi |
| 5 | Paiement | Frais et consignes (Mobile Money…) affichés en texte uniquement. Aucun paiement intégré. | Chaque tournoi |
| 6 | Types de classement | Général, saison et circuit gérés ; le général peut être masqué. | Admin → Saisons & barèmes, Paramètres |
| 7 | Barème de points | Classement **annuel** (tous les tournois de l'année, décision du 21/11/2026). Barème **provisoire** appliqué à la Saison AAAA, à valider. | Admin → Saisons & barèmes → Barème |
| 8 | Qui est administrateur / organisateur | Le premier admin est créé en ligne de commande. **Organisateurs : inscription libre avec accès immédiat** (décision du 21/11/2026, écart assumé au §4.4 du cahier des charges), limité à leurs propres tournois ; un admin peut suspendre un compte. | `npm run create-admin`, Admin → Joueurs & rôles |
| 14 | Intégrations start.gg / Challonge | Jeton start.gg, application OAuth et clé Challonge à créer par l'organisation. | Voir docs/INTEGRATIONS.md |
| 9 | Nom de domaine | Non défini. Requis en HTTPS pour l'installation PWA et le push sur mobile. | `APP_URL` dans `backend/.env` |
| 10 | Hébergement et coûts | Un VPS Node + MySQL suffit (voir README). | — |
| 11 | Politique de conservation / suppression des données | Texte de confidentialité provisoire et modifiable ; suppression de compte sur demande à l'organisation (pas de suppression en libre-service). | Admin → Paramètres → Confidentialité |
| 12 | Envoi d'e-mails (codes à 6 chiffres) | Inscription confirmée par code e-mail ; mot de passe oublié par code. **Un serveur SMTP est obligatoire en production.** En local sans SMTP, le code s'affiche à l'écran. Un admin peut toujours générer un lien de réinitialisation. | `SMTP_*` dans `backend/.env` |
| 13 | Heure d'envoi des rappels | J-7/J-3/J-1 à 10:00, Jour J à 08:00 (avancé à 1 h avant le début si le tournoi commence plus tôt). | Admin → Paramètres et onglet Rappels de chaque tournoi |
