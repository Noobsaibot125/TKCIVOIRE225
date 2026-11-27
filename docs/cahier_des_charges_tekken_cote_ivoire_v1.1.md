# CAHIER DES CHARGES FONCTIONNEL ET TECHNIQUE
## Application web progressive - Tekken Côte d'Ivoire

**Version :** 1.1 - Cahier des charges avec maquettes UI  
**Date :** 13 novembre 2026  
**Statut :** Cahier des charges et références visuelles à transmettre à une IA de création d'applications web  
**Langue de l'interface :** Français  
**Fuseau horaire métier :** Africa/Abidjan (UTC)

---

## 0. Consignes à l'IA de création

Tu dois réaliser une application web fonctionnelle, responsive et installable de type **Progressive Web App (PWA)** nommée **Tekken Côte d'Ivoire**. Elle est destinée aux membres de la communauté Tekken Côte d'Ivoire.

Ce document constitue la référence fonctionnelle du projet. Respecte les exigences confirmées et distingue-les des recommandations proposées. Ne transforme pas une question encore ouverte en règle définitive. Lorsqu'une information métier n'est pas définie (barème de points, champs obligatoires, paiement, capacité d'un tournoi, etc.), rends-la configurable dans l'administration ou signale clairement qu'une décision est nécessaire. N'invente ni tournoi réel, ni joueur réel, ni résultat réel.

**Livrable attendu :** une application utilisable, avec interface joueur, espace d'administration sécurisé, base de données persistante, mécanisme de notifications push, instructions d'installation et de déploiement, et données de démonstration clairement identifiées si elles sont nécessaires.

Les boutons et contrôles visibles doivent réellement fonctionner. Ne livre pas uniquement une maquette statique.

## 1. Résumé du projet

Tekken Côte d'Ivoire doit disposer de son propre canal numérique centralisé pour informer et mobiliser sa communauté. L'application doit permettre aux joueurs de consulter les événements, de s'inscrire, de recevoir des rappels automatiques, puis de retrouver les résultats et les classements.

Le produit doit être une **PWA sans APK** : l'utilisateur ouvre un lien web, puis peut ajouter l'application à l'écran d'accueil de son téléphone lorsque son navigateur le permet. Aucun téléchargement manuel d'APK ni publication obligatoire sur Google Play Store n'est prévu.

### 1.1 Décisions confirmées

- Nom : **Tekken Côte d'Ivoire**.
- Public : membres de la communauté Tekken Côte d'Ivoire.
- Technologie de distribution : application web installable PWA, sans APK.
- Fonctionnalités prioritaires :
  1. Calendrier et liste des tournois.
  2. Inscriptions aux tournois.
  3. Notifications automatiques.
  4. Résultats et classements.
- Langue principale : français.
- Fuseau horaire de référence : Africa/Abidjan.
- Orientation de l'interface : mobile-first, avec une expérience correcte sur ordinateur.
- Direction artistique proposée : esport, fond noir/anthracite, accent rouge, typographie lisible et moderne.

### 1.2 Recommandations à appliquer sauf arbitrage contraire

- Les visiteurs peuvent consulter les informations publiques des tournois, résultats et classements sans compte.
- Un compte joueur est nécessaire pour s'inscrire et gérer son profil.
- Un tableau de bord privé permet aux administrateurs et organisateurs de gérer les événements.
- Les rappels par défaut sont proposés à J-7, J-3, J-1 et le jour J, mais chaque rappel doit être modifiable ou désactivable.
- Les inscriptions et la présence réelle doivent être enregistrées séparément.
- Les points ne sont pas attribués automatiquement à toute personne inscrite : la présence et le résultat doivent être vérifiés.

## 2. Objectifs et indicateurs

### 2.1 Objectifs

- Centraliser les annonces et informations officielles des tournois.
- Réduire la dépendance aux publications isolées dans WhatsApp, Discord et X.
- Donner aux joueurs un accès rapide aux événements à venir.
- Réduire les oublis grâce aux rappels programmés.
- Simplifier le travail des organisateurs : inscriptions, check-in, résultats et classements.
- Constituer un historique fiable des événements et des participations.

### 2.2 Indicateurs à rendre visibles à l'administration

- Nombre de comptes joueurs actifs.
- Nombre d'inscriptions par tournoi.
- Nombre de joueurs dont la présence a été validée.
- Taux de présence : présences validées / inscriptions confirmées.
- Nombre d'abonnements aux notifications push actifs.
- Nombre de notifications envoyées, échouées ou expirées.
- Nombre de tournois publiés et terminés.

Ces indicateurs sont des outils de suivi ; aucun objectif chiffré n'est imposé à ce stade.

## 3. Périmètre fonctionnel

### 3.1 Inclus dans la première version (MVP)

- Site public et PWA installable.
- Accueil avec événements à venir et annonces importantes.
- Calendrier et liste des tournois.
- Fiche détaillée de chaque tournoi.
- Création de compte, connexion et profil joueur.
- Inscription et désinscription selon les règles configurées par l'organisateur.
- Interface d'administration des tournois et des participants.
- Check-in manuel des joueurs présents.
- Publication des résultats finaux.
- Classement général ou par saison/circuit, avec barème configurable.
- Abonnement volontaire aux notifications push et préférences.
- Programmation de rappels et notifications exceptionnelles.
- Historique des notifications dans l'application.

### 3.2 Hors périmètre initial, à envisager ultérieurement

Ne pas développer ces fonctions comme si elles étaient déjà validées :

- Paiement en ligne intégré.
- Gestion automatisée complète des brackets et des matchs en direct.
- Chat privé ou messagerie entre membres.
- Réseau social, fil de publications libre ou commentaires publics.
- Application native Android/iOS ou fichier APK.
- Système de streaming intégré.
- Gestion d'autres jeux esport que Tekken.

L'administration peut afficher des frais de participation et des consignes de paiement sous forme de texte, mais aucun prestataire de paiement ni flux transactionnel n'est défini dans ce cahier des charges.

## 4. Utilisateurs, rôles et permissions

### 4.1 Visiteur

- Consulter l'accueil, les tournois publiés, les résultats et les classements publics.
- Ouvrir les détails d'un tournoi.
- Être invité à créer un compte pour s'inscrire.

### 4.2 Joueur membre

- Créer un compte et se connecter.
- Compléter et modifier son profil joueur.
- S'inscrire à un tournoi ouvert et consulter le statut de son inscription.
- Se désinscrire si les règles du tournoi le permettent.
- Consulter son historique d'inscriptions et de résultats.
- Activer ou désactiver les notifications push.
- Consulter ses préférences et notifications reçues.

### 4.3 Organisateur

- Accéder uniquement aux événements et fonctions qui lui sont attribués.
- Créer ou modifier les tournois selon ses permissions.
- Consulter la liste des inscrits.
- Confirmer les présences au check-in.
- Saisir les résultats lorsque son rôle le permet.
- Préparer ou envoyer les notifications autorisées.

### 4.4 Administrateur

- Accès complet à la gestion de la plateforme.
- Gérer les membres, rôles et autorisations.
- Gérer tous les tournois, inscriptions et présences.
- Gérer les saisons, circuits et règles de classement.
- Programmer et envoyer les notifications.
- Consulter les statistiques et journaux d'activité.

La création d'un compte ne doit jamais donner automatiquement des droits d'administration. Les rôles sensibles sont attribués exclusivement par un administrateur habilité.

## 5. Navigation et écrans

### 5.1 Navigation principale côté joueur

Prévoir une navigation simple, notamment sur téléphone :

1. **Accueil** : prochain événement mis en avant, annonces et aperçu des prochains tournois.
2. **Tournois** : liste, filtres et calendrier des événements.
3. **Résultats** : résultats des tournois terminés.
4. **Classements** : classement général et classements par saison/circuit si activés.
5. **Profil** : informations du joueur, inscriptions, historique et préférences de notifications.

Un accès à la connexion/inscription doit être clairement visible lorsque le visiteur n'est pas connecté.

### 5.2 Écrans d'administration

- Tableau de bord avec indicateurs.
- Gestion des tournois.
- Détail d'un tournoi : inscrits, check-in, résultats.
- Gestion des joueurs et des rôles.
- Gestion des saisons/circuits et barèmes.
- Centre de notifications et calendrier d'envoi.
- Paramètres de la plateforme.
- Journal d'activité ou d'audit pour les actions sensibles.

## 6. Exigences fonctionnelles détaillées

### 6.1 PWA et expérience utilisateur

**F-01.** L'application doit être responsive et pensée d'abord pour les petits écrans.  
**F-02.** Fournir un manifeste PWA, des icônes, un nom court et un service worker.  
**F-03.** Afficher une consigne d'installation adaptée au navigateur : installation proposée par le navigateur sur Android/ordinateur et ajout à l'écran d'accueil via Safari sur iPhone.  
**F-04.** L'application doit être servie en HTTPS en production.  
**F-05.** Mettre en cache les éléments statiques nécessaires à une ouverture rapide. Une inscription ou une modification de données doit exiger une connexion réseau ; ne pas simuler une inscription hors ligne.  
**F-06.** Afficher des états de chargement, de succès, d'erreur et de liste vide. Les erreurs doivent être compréhensibles en français.

### 6.2 Comptes et profils

**F-07.** Proposer création de compte, connexion, déconnexion et récupération de compte selon le fournisseur d'authentification retenu.  
**F-08.** Associer un profil joueur à chaque compte.  
**F-09.** Prévoir au minimum un gamertag/pseudo unique ou contrôlé contre les doublons. Les autres champs obligatoires restent à définir.  
**F-10.** Ne jamais afficher publiquement les coordonnées privées du joueur.  
**F-11.** Permettre la modification des informations de profil autorisées et la déconnexion des sessions.

### 6.3 Calendrier et gestion des tournois

**F-12.** Afficher les tournois sous forme de liste et, si possible, de calendrier.  
**F-13.** Permettre le filtrage par statut et date.  
**F-14.** Chaque tournoi possède une fiche détaillée comprenant les champs disponibles parmi :

- Nom du tournoi.
- Description et règlement.
- Jeu : Tekken (la version/édition peut être précisée par événement).
- Affiche ou image principale.
- Date, heure de début et éventuellement heure de fin.
- Fuseau horaire (Africa/Abidjan par défaut).
- Lieu/adresse et indications pratiques.
- Organisateur ou structure organisatrice.
- Format/conditions de participation.
- Frais de participation et instructions de paiement, si applicables.
- Récompenses, si applicables.
- Date limite d'inscription.
- Capacité maximale et liste d'attente, si activées.
- Contact ou lien externe, si nécessaire.

**F-15.** Les statuts d'un tournoi doivent être gérés explicitement : brouillon, publié/inscriptions ouvertes, inscriptions closes, terminé, annulé. L'administrateur peut faire évoluer le statut avec contrôle des effets associés.  
**F-16.** Un tournoi en brouillon n'est jamais visible publiquement.  
**F-17.** Une modification importante (date, lieu, annulation) doit pouvoir déclencher une notification aux personnes concernées.  
**F-18.** Les heures doivent être enregistrées de manière non ambiguë et présentées dans le fuseau Africa/Abidjan.

### 6.4 Inscriptions

**F-19.** Un joueur connecté peut demander son inscription à un tournoi ouvert.  
**F-20.** Empêcher les inscriptions en double du même joueur au même tournoi.  
**F-21.** Afficher clairement si l'inscription est ouverte, fermée, confirmée, en attente ou annulée.  
**F-22.** Les règles de clôture, de capacité et de liste d'attente doivent être configurables par tournoi.  
**F-23.** Permettre à l'organisateur de voir/exporter la liste des inscrits.  
**F-24.** Prévoir un historique de création, modification et annulation des inscriptions.

Les champs obligatoires du formulaire (nom, gamertag, contact, identifiant Discord, etc.) ne sont pas encore arrêtés. Construire le formulaire de manière configurable et limiter les données collectées au strict nécessaire.

### 6.5 Check-in et présence réelle

**F-25.** Distinguer techniquement et visuellement l'inscription de la présence physique.  
**F-26.** Un organisateur habilité peut marquer un joueur comme présent, absent ou présence à vérifier.  
**F-27.** Enregistrer qui a validé la présence et à quel moment.  
**F-28.** La présence ne doit pas être automatiquement déduite d'une inscription.  
**F-29.** Pour le MVP, le check-in manuel par l'organisateur est suffisant. Un QR code pourra être envisagé plus tard.

### 6.6 Résultats et classements

**F-30.** Après un tournoi, un administrateur ou organisateur habilité peut saisir les positions finales et les joueurs correspondants.  
**F-31.** Les résultats publiés sont consultables publiquement.  
**F-32.** Conserver un historique des résultats par tournoi et par joueur.  
**F-33.** Prévoir les classements par saison ou circuit ainsi qu'un classement global si activé.  
**F-34.** Le barème de points doit être configurable : aucune formule chiffrée définitive n'est fournie à ce stade.  
**F-35.** L'attribution des points doit pouvoir prendre en compte la présence vérifiée et le résultat final.  
**F-36.** Conserver le détail de l'attribution des points (événement, joueur, règle appliquée, valeur, date) afin que le classement soit explicable et auditable.  
**F-37.** Prévoir la correction d'un résultat ou d'un calcul par un administrateur, avec journalisation.

Pour les circuits de qualification ou rankings spéciaux, le modèle doit permettre de définir des règles propres à chaque circuit. Le nombre de personnes inscrites ne doit pas être confondu avec le nombre de participants effectivement présents. Les modalités précises de calcul restent à définir par l'organisateur.

### 6.7 Notifications automatiques

**F-38.** Le joueur peut choisir d'autoriser ou de refuser les notifications push.  
**F-39.** Ne demander l'autorisation qu'après avoir expliqué l'intérêt des notifications et à la suite d'une action de l'utilisateur, plutôt qu'au premier chargement sans contexte.  
**F-40.** Gérer plusieurs appareils/navigateurs pour un même compte et la révocation d'un abonnement.  
**F-41.** Permettre à l'administrateur de créer des messages et de les cibler : tous les abonnés, joueurs inscrits à un tournoi, organisateurs ou autre segment autorisé.  
**F-42.** Proposer par défaut des rappels à J-7, J-3, J-1 et le jour J. Ces rappels sont modifiables, désactivables et personnalisables par événement.  
**F-43.** Permettre une notification immédiate exceptionnelle (ex. changement d'horaire ou annulation).  
**F-44.** Chaque notification programmée possède un état : en attente, envoyée, échouée, annulée ou expirée.  
**F-45.** Éviter les envois en double grâce à un identifiant idempotent par rappel et destinataire.  
**F-46.** Conserver un journal d'envoi et, si disponible, les retours techniques du service Push.  
**F-47.** Ajouter une boîte/historique de notifications dans l'application, afin que le message reste consultable même si le push n'a pas été reçu.

Exemples de rappels par défaut :

| Moment | Exemple de contenu |
|---|---|
| J-7 | « Plus qu'une semaine avant le tournoi ! Consulte les informations et finalise ton inscription. » |
| J-3 | « Le tournoi approche. Vérifie ton inscription et les informations pratiques. » |
| J-1 | « Rendez-vous demain ! Retrouve l'adresse et l'heure de début dans l'application. » |
| Jour J | « C'est aujourd'hui ! Le tournoi commence bientôt. » |

Les messages doivent être éditables et ne doivent pas contenir de fausses informations. Les rappels destinés aux inscrits ne sont envoyés qu'aux joueurs inscrits concernés.

**Limitation importante :** les notifications ne sont pas garanties pour chaque joueur. Elles dépendent du navigateur, de l'installation PWA, de l'autorisation accordée, de la connexion et des réglages du terminal. Sur iPhone, la réception Web Push exige notamment une version compatible d'iOS et l'ajout de la PWA à l'écran d'accueil. Prévoir une aide simple expliquant cette étape.

## 7. Architecture technique recommandée

Cette architecture est une proposition de départ. Elle peut être adaptée par l'outil de création si une contrainte technique sérieuse l'exige, mais toute substitution doit préserver les exigences fonctionnelles et être documentée.

| Couche | Choix recommandé | Responsabilité |
|---|---|---|
| Frontend/PWA | Next.js, React, TypeScript | Pages, navigation, interface mobile et PWA |
| Styles | Tailwind CSS | Design responsive et cohérent |
| Base de données | PostgreSQL via Supabase | Données relationnelles persistantes |
| Authentification | Supabase Auth | Comptes, sessions et récupération de compte |
| Fichiers | Supabase Storage | Affiches et images |
| Backend sécurisé | Supabase Edge Functions ou API serveur Next.js | Actions sensibles et envoi des notifications |
| Planification | Supabase Cron | Déclenchement des rappels arrivés à échéance |
| Notifications | Web Push standard avec VAPID | Notifications navigateur/PWA |
| Hébergement frontend | Vercel ou hébergeur équivalent | Déploiement HTTPS |

### 7.1 Principes d'architecture

- Séparer l'interface publique, l'espace joueur et l'administration.
- Les opérations sensibles doivent être vérifiées côté serveur.
- Ne jamais exposer une clé secrète ou une clé de service dans le code envoyé au navigateur.
- Utiliser les règles de sécurité au niveau des lignes (Row Level Security/RLS) de PostgreSQL/Supabase.
- Toutes les dates et heures métier sont interprétées dans Africa/Abidjan.
- Les données doivent être stockées durablement dans une base, et non uniquement dans le navigateur.
- Les envois de notifications doivent être exécutés côté serveur.
- Utiliser des migrations versionnées et un fichier d'exemple de configuration.

### 7.2 Modèle de données initial

Créer au minimum les entités suivantes, en ajustant les noms si nécessaire :

| Entité | Données principales |
|---|---|
| profiles | identifiant Auth, gamertag, nom d'affichage, avatar, préférences, statut |
| tournaments | titre, description, dates, lieu, affiche, statut, frais, capacité, règlement |
| registrations | joueur, tournoi, date, statut d'inscription |
| attendance | joueur, tournoi, état de présence, validateur, horodatage |
| tournament_results | tournoi, joueur, position finale, note éventuelle |
| ranking_seasons | nom de saison/circuit, dates, statut |
| ranking_rules | paramètres du barème associé à une saison/circuit |
| ranking_points | joueur, événement, saison/circuit, points, règle appliquée |
| push_subscriptions | utilisateur, endpoint, clés de souscription, appareil/navigateur, date de mise à jour |
| notification_jobs | événement, cible, contenu, date d'envoi, état, clé anti-doublon |
| notification_logs | tâche, destinataire/appareil, résultat, erreur, date |
| admin_roles | utilisateur, rôle et périmètre d'autorisation, si non géré directement dans profiles |
| audit_logs | acteur, action sensible, objet concerné, date et détails utiles |

Les relations doivent empêcher un doublon d'inscription à un même tournoi. Une contrainte unique doit être prévue sur la combinaison joueur + tournoi. Les données privées des profils ne doivent pas être incluses dans les vues publiques.

### 7.3 Flux de programmation des notifications

1. Un organisateur publie un tournoi et définit la date/heure.
2. Le système crée les rappels activés en tenant compte du fuseau Africa/Abidjan.
3. Un job planifié recherche les rappels arrivés à échéance.
4. Le serveur vérifie le segment des destinataires et l'abonnement push actif.
5. Il envoie le message et journalise le résultat.
6. Les abonnements expirés ou invalides sont marqués comme tels et ne doivent pas provoquer des tentatives répétées sans fin.
7. Si le tournoi est modifié ou annulé, les tâches associées sont recalculées ou annulées et les destinataires concernés peuvent être avertis.

## 8. Sécurité, confidentialité et fiabilité

- Authentification sécurisée et validation des entrées côté serveur.
- Autorisations par rôle pour chaque action administrative.
- RLS sur les tables exposées au client.
- Un joueur ne peut modifier que les informations qui lui appartiennent et ses propres inscriptions, dans les limites des règles de tournoi.
- Un organisateur ne peut agir que dans le périmètre qui lui a été attribué.
- Seul un administrateur habilité peut accorder les droits administrateur.
- Protection contre les inscriptions répétées, abus de formulaires et envois de notifications non autorisés.
- Collecter le minimum de données personnelles nécessaire.
- Présenter une information de confidentialité et les règles de gestion des données.
- Prévoir les sauvegardes de base de données et une procédure de restauration.
- Journaliser les changements de résultats, de points, de rôles et les opérations importantes.
- Les clés privées, secrets VAPID et clés de service doivent être stockés dans les variables d'environnement côté serveur.
- Prévoir une politique de conservation/suppression des comptes et données à définir avant lancement public.

## 9. Direction artistique et ergonomie

### 9.1 Identité visuelle

- Nom affiché : **Tekken Côte d'Ivoire**.
- Univers : esport / jeu de combat / compétition.
- Palette recommandée : noir, anthracite, rouge en accent, gris clair pour le texte secondaire.
- Contraste suffisant et typographie lisible.
- Ne pas utiliser de visuels Tekken protégés ou logos officiels sans autorisation fournie. Prévoir des emplacements pour les affiches et visuels transmis par l'organisateur.

### 9.2 Principes UX

- Accès aux prochains tournois en un ou deux gestes depuis l'accueil.
- Bouton d'inscription nettement visible lorsque les inscriptions sont ouvertes.
- Informations pratiques facilement repérables : date, heure, adresse, frais et règlement.
- Afficher clairement les statuts : inscriptions ouvertes, clôturées, complet, terminé, annulé.
- Prévoir une navigation bas d'écran sur mobile.
- Ne jamais masquer une erreur de formulaire ou un échec d'inscription.
- Afficher une confirmation après inscription et une page de statut consultable.

### 9.3 Références visuelles et maquettes UI

Les cinq images de maquettes jointes au dossier constituent la **référence visuelle de départ** pour la réalisation de l'interface. Elles définissent une direction artistique, une hiérarchie, des espacements et des composants ; elles ne remplacent pas le présent cahier des charges fonctionnel. Recréer les écrans sous forme de vrais composants React responsives : ne pas insérer les captures comme images de fond et ne pas livrer une interface statique.

**Direction artistique à respecter :**
- Univers esport / jeu de combat, sobre et premium, sans surcharge d'effets.
- Fond principal presque noir `#090A0E`, surfaces `#14161D` et `#1B1E27`, bordures `#2A2E39`.
- Rouge principal `#E1262F`, accent rouge clair `#FF4A50`, texte principal `#F4F5F7`, texte secondaire `#989EAA`.
- Vert `#69D69A` pour les statuts positifs ; ambre `#F1B95F` pour les éléments en attente ou avertissements. Ne pas utiliser la couleur seule pour communiquer un statut : ajouter un libellé.
- Titres courts, condensés et affirmés ; texte courant très lisible. Préférer une police sans-serif disponible localement (par exemple Inter) avec une solution de repli.
- Cartes aux angles arrondis modérés, bordures fines, boutons primaires rouges, contrastes élevés et espaces réguliers.
- Ne pas intégrer d'illustrations, logos, personnages ou captures Tekken protégés sans fichiers autorisés fournis par l'organisation. Les formes géométriques des maquettes sont des placeholders originaux.

**Maquettes fournies :**

| Référence | Fichier | Écran à reproduire |
|---|---|---|
| UI-01 | `maquettes_tekken_ci/01_accueil_mobile.png` | Accueil mobile : identité, message d'accueil, événement à la une, tournois à venir et navigation basse. |
| UI-02 | `maquettes_tekken_ci/02_detail_tournoi_mobile.png` | Détail d'un tournoi : affiche, date, heure, lieu, statut, informations pratiques et CTA d'inscription. |
| UI-03 | `maquettes_tekken_ci/03_inscription_mobile.png` | Formulaire d'inscription : tournoi sélectionné, gamertag, informations complémentaires, consentement au règlement et validation. |
| UI-04 | `maquettes_tekken_ci/04_classement_mobile.png` | Classement : filtres général/saison/circuit, joueur en tête, rangs, points et statut de données. |
| UI-05 | `maquettes_tekken_ci/05_tableau_administration.png` | Administration desktop : sidebar, indicateurs, table des tournois, suivi de mobilisation, tâches et rappels planifiés. |

**Règles d'adaptation responsive :**
- Sur téléphone, utiliser une navigation basse persistante avec les entrées Accueil, Tournois, Résultats, Ranking et Profil. Respecter les zones de sécurité des appareils et ne pas masquer les boutons par la barre système.
- Sur tablette et ordinateur, transformer la navigation en barre latérale ou navigation supérieure selon la largeur. Le tableau de bord d'administration doit exploiter l'espace disponible sans étirer les cartes à l'excès.
- Les tableaux administrateur doivent devenir des cartes ou une présentation horizontale utilisable sur petit écran ; éviter un débordement horizontal global.
- Les formulaires doivent être accessibles au clavier, comporter des labels permanents, des messages de validation clairs et des états chargement/succès/erreur.
- Prévoir les états vides, chargement, erreur, inscriptions closes, tournoi complet, tournoi annulé et classement non encore publié.

**Données d'exemple :** tous les pseudos, chiffres, dates de démonstration et noms d'événements visibles dans les maquettes sont fictifs. Ne pas les présenter comme des tournois, résultats ou joueurs réels. Le barème de points reste à définir par l'organisation.

Le fichier `maquettes_tekken_ci/maquettes_tekken_ci.html` contient la source HTML/CSS éditable des références visuelles. Il peut être ouvert dans un navigateur et sert de référence complémentaire aux captures PNG.

## 10. Critères d'acceptation

La première version est considérée comme livrable lorsque les tests suivants réussissent :

1. Un visiteur ouvre le site sur téléphone et ordinateur et consulte les tournois publiés.
2. Un visiteur peut ouvrir les détails d'un tournoi sans compte.
3. Un joueur peut créer un compte, se connecter et compléter son profil.
4. Un joueur connecté peut s'inscrire à un tournoi ouvert.
5. Le système bloque une seconde inscription du même joueur au même tournoi.
6. L'administration peut créer, modifier, publier, clôturer et annuler un tournoi.
7. L'administration peut consulter les inscrits et marquer la présence réelle séparément.
8. Un organisateur non administrateur ne peut pas accéder aux fonctions hors de son périmètre.
9. Un administrateur peut saisir les résultats finaux et les publier.
10. Le classement est calculé à partir de règles configurées et de données de présence/résultat vérifiées.
11. Un joueur peut autoriser puis révoquer les notifications push.
12. Un rappel programmé est envoyé une seule fois aux destinataires ciblés et son statut est journalisé.
13. La modification ou l'annulation d'un tournoi empêche l'envoi de rappels obsolètes.
14. Les pages restent utilisables sur Android, iPhone compatible et ordinateur.
15. Les clés privées et données sensibles ne sont pas visibles dans le code client.
16. Les instructions de lancement, variables d'environnement, migrations et procédure de déploiement sont fournies.

## 11. Phases de réalisation recommandées

### Phase 1 - Conception UI et socle PWA

- Design system, navigation et maquettes responsives.
- Mise en place du projet, environnement et manifeste PWA.
- Pages publiques et structure du tableau de bord.

### Phase 2 - Comptes et gestion des tournois

- Authentification et profils.
- Base de données et permissions.
- Création/publication des événements.
- Liste et fiches des tournois.

### Phase 3 - Inscriptions et présence

- Formulaires d'inscription.
- Gestion des statuts et doublons.
- Tableau des inscrits.
- Check-in manuel.

### Phase 4 - Notifications

- Abonnements Web Push.
- Centre de préférences.
- Modèles et programmation J-7/J-3/J-1/Jour J.
- Logs, gestion des erreurs et changements d'événement.

### Phase 5 - Résultats et classements

- Saisie et publication des résultats.
- Saisons/circuits.
- Règles de points configurables.
- Historique et contrôles de cohérence.

### Phase 6 - Tests et lancement

- Tests fonctionnels et de sécurité.
- Tests sur appareils réels Android et iPhone compatible.
- Vérification des notifications sur appareils autorisés.
- Sauvegardes, domaine, HTTPS et publication.
- Guide d'administration.

## 12. Points à confirmer avant ou pendant la réalisation

Ne pas inventer les réponses. Utiliser des paramètres configurables ou demander une validation.

1. **Identité graphique :** logo officiel disponible ? Une charte graphique existe-t-elle ?
2. **Inscription :** quels champs sont obligatoires (gamertag, nom, téléphone, e-mail, Discord, etc.) ?
3. **Accès :** les informations des tournois sont-elles toutes publiques, ou certains événements sont-ils réservés à des membres ?
4. **Capacité :** faut-il gérer un nombre maximal de joueurs et une liste d'attente ?
5. **Paiement :** faut-il seulement afficher les frais et les instructions Mobile Money, ou intégrer plus tard un paiement en ligne ? Aucun paiement intégré n'est validé à ce stade.
6. **Classements :** classement général, saisons, circuits distincts, ou combinaison ?
7. **Barème :** combien de points attribuer selon le résultat et le nombre de participants effectivement présents ? Le barème doit rester modifiable.
8. **Organisation :** quels comptes auront le rôle administrateur et quels comptes seront organisateurs ?
9. **Domaine :** quel nom de domaine sera utilisé ?
10. **Hébergement et coûts :** confirmer les comptes et limites des services retenus avant le lancement.

## 13. Instructions de livraison à l'IA de création

À la fin de la réalisation, fournir :

- Le code source complet et organisé.
- Une application réellement exécutable, et pas seulement des captures ou une maquette.
- Le schéma de base de données et les migrations SQL.
- Les règles de sécurité/RLS.
- Un fichier `.env.example` sans secrets réels.
- Les étapes de configuration des services et des clés Web Push.
- Un guide de lancement local et de déploiement en production.
- Un compte administrateur initial créé de manière sécurisée via une procédure documentée, jamais avec un mot de passe codé en dur.
- Un jeu de données de démonstration explicitement marqué comme fictif, ou une base vide prête à être administrée.
- Une liste de tests exécutés et de limitations connues.

**Règle finale :** privilégier une première version simple, fiable et complète sur les quatre fonctions prioritaires. Ne pas ajouter de fonctions sociales ou de paiement non validées au détriment de la fiabilité des inscriptions, des notifications, des présences et des classements.

---

## ANNEXE A - Prompt court à copier dans l'IA de création

Réalise l'application décrite dans ce cahier des charges : une PWA responsive en français nommée Tekken Côte d'Ivoire, pour la communauté Tekken Côte d'Ivoire. Les priorités sont le calendrier des tournois, les inscriptions, les notifications push automatiques, les résultats et les classements. Construis un vrai produit connecté à une base de données et doté d'un espace administrateur sécurisé. Utilise les maquettes UI-01 à UI-05 jointes comme référence de design : reproduis leur direction artistique sombre/noire avec accent rouge, leur hiérarchie et leurs parcours, tout en créant de vrais composants responsives et interactifs. L'architecture recommandée est Next.js + React + TypeScript + Tailwind, Supabase/PostgreSQL/Auth/Storage/Edge Functions/Cron, Web Push VAPID et hébergement HTTPS (par exemple Vercel). Tu peux justifier une alternative technique si elle préserve les exigences.

Respecte impérativement la distinction entre inscription et présence réellement vérifiée. Les classements doivent s'appuyer sur des résultats et règles de points configurables ; aucun barème chiffré n'est encore défini. Les rappels par défaut sont J-7, J-3, J-1 et Jour J, modifiables par événement. N'invente pas de données réelles, ne code pas de secrets, ne livre pas des boutons factices, et documente les décisions qui restent à prendre. Livre le code source, les migrations, les règles de sécurité, le fichier d'environnement exemple, les tests et les instructions de déploiement.


---

## ANNEXE B - Maquettes visuelles jointes

Les captures de référence sont incluses dans le dossier `maquettes_tekken_ci/` et également incorporées dans la version Word/PDF de ce cahier des charges.

![UI-01 - Accueil mobile](maquettes_tekken_ci/01_accueil_mobile.png)

![UI-02 - Détail d'un tournoi](maquettes_tekken_ci/02_detail_tournoi_mobile.png)

![UI-03 - Inscription](maquettes_tekken_ci/03_inscription_mobile.png)

![UI-04 - Classement](maquettes_tekken_ci/04_classement_mobile.png)

![UI-05 - Tableau de bord administrateur](maquettes_tekken_ci/05_tableau_administration.png)
