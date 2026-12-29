# UNEM ISCAE — constat avant intégration du 29 décembre 2026
Le contenu des quatre pages en production (/, /emplois, /resultats, /moyenne) est identique octet par octet à main b11f098c. Les deux arbres Git et le ZIP 7e99a635 sont comparés dans inventaire.json.

* TanStack Start, Vite, React 19 et Nitro servent des pages HTML autonomes. Les composants React ne pilotent pas la majorité des interactions. Conserver la couche de cache, le service worker, le classement des fichiers, les filtres annuels et le lecteur de main.
* Le ZIP fournit les modules de communauté, d'accès étudiant, de cartes, QR, adhésion et les tests associés. Le catalogue public de la base principale confirme les tables et RPC correspondantes. Ne pas rejouer les scripts historiques en production.
* Les résultats ont leur propre projet Supabase, absent des connexions disponibles. Respecter cette séparation. La surveillance existante dépend du navigateur. La page officielle contient aussi des sélections et les avis incluent des examens. Ne pas assimiler ces publications à des notes ou des horaires de cours.
* 11 diagnostics TypeScript sur main, dont le type du composant d'erreur, les autorisations du serveur et les valeurs optionnelles du proxy. Le build Vite seul ne les signale pas.
* Le test SQL de l'archive s'arrête à community_mention_push_targets, dont la définition existe dans l'historique de la base. Des définitions de cartes sont également abrégées. Plusieurs ressources de la page d'accueil utilisent des versions hors du format du vérificateur.
* Périmètre des contrôles de production limité aux pages publiques, aux noms de tables, colonnes et routines, et aux définitions de migrations requises. Aucun dossier étudiant lu. Aucun changement en production.
