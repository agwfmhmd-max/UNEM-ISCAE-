# UNEM ISCAE | Revue de la version du 29 décembre 2026

**Mise à jour du 30 décembre** — Voir [la nouvelle recette de l’interface et de la collecte](REVUE-UNEM.md). Les chiffres ci-dessous décrivent la première itération.

**Décision proposée — garder la version en prévisualisation.** Le build passe. Le contrôle des droits anonymes a été corrigé puis validé sur la base locale du 30 décembre. Les services de messagerie, le minuteur et le projet des notes demandent encore une recette isolée. Aucun déploiement de production, envoi de mail, envoi push ni changement de données réelles pendant cette intervention.

## Ce qui a changé

La référence est le commit `b11f098c` du dépôt principal. L’archive correspond à `7e99a635`. Le [constat initial](AUDIT.md) et le [détail par fichier](inventaire.json) distinguent 290 fichiers identiques, 20 divergents, 158 propres à l’archive et 9 propres au dépôt principal. Quatre pages publiques ont été comparées au code initial. L’examen de Supabase a porté sur le catalogue et les migrations nécessaires à la reconstruction locale. Il n’a pas inclus les dossiers des étudiants.

| Domaine | Livré dans la branche | Vérification restant à faire |
| --- | --- | --- |
| Portail | Fusion des services étudiants avec les pages et filtres existants. Icônes servies localement. Ajustements tactiles et direction du texte. | Relecture de toutes les traductions historiques, cache PWA après mise à jour, Safari et Android physiques. |
| Communauté | Réutilisation des publications, salons, messages, mentions, profils, modération et notifications de l’archive. | Deux sessions réelles isolées avec Realtime, médias et livraison des notifications. |
| Adhésion et cartes | Intégration de la demande d’adhésion, de son administration et des écrans de gestion, de scan et de vérification de carte. | Caméra, impression et contrôle du cycle entier avec des comptes de recette. |
| Supervision | 22 droits, sélection globale, suspension des droits, reprise et journal des changements. Contrôles PostgreSQL et raccordements au serveur. | Confirmer chaque action sur une copie de recette. Certaines opérations historiques restent réservées au rôle admin, notamment dans l’autre projet. |
| Documents officiels | Collecte indépendante, stockage privé prévu, dédoublonnage SHA-256, validation, historique, reprise, notifications en file et flux étudiant paginé. | Stockage distant, SMTP, validation manuelle du premier lot et vérification du flux en environnement isolé. |
| Résultats individuels | Les données et les parcours existants sont conservés. Le nouveau flux présente les documents officiels publiés. | Le projet séparé des notes n’était pas connecté. Aucun import ligne par ligne, recalcul ou remplacement de notes. |

Les pages disponibles sont `/`, `/moyenne`, `/resultats`, `/emplois`, `/community`, `/membership`, `/membership-admin`, `/card-admin`, `/verify-card` et `/scan-card`. Les adresses de services historiques restent dans le code. Une URL de prévisualisation du frontend peut encore contacter les services existants. Utiliser des projets isolés avant tout essai avec connexion ou saisie réelle.

## Résultats des essais

| Contrôle | Résultat observé |
| --- | --- |
| TypeScript et build Nitro/Vercel | Les 11 diagnostics initiaux sont corrigés. Compilation et bundle réussis. Les dix routes servent le HTML attendu. |
| ESLint et scripts traditionnels | 0 erreur et 6 avertissements React Refresh. Prettier ciblé sur le code TypeScript. Contrôle distinct de 85 fichiers ou blocs JS et CSS. |
| Playwright | 10 suites terminées sur Chromium 158. Scénarios locaux pour le portail, les matières, la communauté, la connexion, l’envoi de fichiers et les préférences. Les services externes sont remplacés par des doubles de test. Six comparaisons visuelles strictes ignorées car le référentiel utilise Chromium 131. Le test historique de classification dépend de 09-smart-upload.js retiré en amont et ne figure pas dans ces suites. |
| Mise en page | 32 combinaisons réussies. Accueil, droits, suivi et journal en arabe et français aux largeurs de 320, 390, 768 et 1366 px. Contrôle de la direction, du débordement et des 22 cases. |
| PostgreSQL 17.6 | 80 fichiers appliqués deux fois sur une base jetable avec substituts Auth et Storage. Les tests métier, adhésion, remplacement de liste et opérations passent. Délégation, suspension, reprise, historique, demande de relance, décision sur un horaire officiel et deux événements de notification contrôlés en transaction annulée. |
| **Ancien blocage résolu le 30 décembre** | **Échec de tests/db/security.sql à la ligne 97.** L’ensemble des fonctions accessibles au rôle anon diffère de la liste attendue, y compris le nouveau flux public. La suite s’arrête ici. L’écart ne démontre pas l’état des droits de production. Faire valider le contrat public par le responsable de la base et rejouer la suite complète. |
| Collecteur | 5 tests Python réussis avec un horaire officiel de 36 pages, fichier tronqué, ambiguïtés, filtre des avis et composition des messages. Lecture des deux sources sans écriture. Trois horaires de 36, 32 et 28 pages classés en revue. Aucun document de notes admissible pendant le passage. Extraction OCR anglaise essayée sur une page. Modèles arabe et français à valider. |
| Charge | 240 réponses sur 240 avec 12 requêtes concurrentes vers le bundle local. Médiane 36,2 ms, p95 118,7 ms, p99 303,7 ms et 240,4 requêtes/s. Les accès Supabase, le réseau mobile, les transferts PDF et les pics réels de publication restent à mesurer. |

Les contrôles portent sur le fonctionnement et les protections intégrées. Ils ne constituent pas une certification de sécurité. Aucun test d’intrusion n’a été réalisé.

### Reproduire en local

Utiliser pnpm 10.17.1, Node compatible avec Vite, Python 3.12, Poppler, Tesseract et une instance PostgreSQL locale de test avec réplication logique. Utiliser un environnement Python virtuel. Pour un Chromium déjà installé, définir CHROME_PATH. Pour inclure le cinquième essai, définir ISCAE_SAMPLE vers le [PDF officiel du 2 novembre](https://www.iscae.mr/storage/avis/tgara44r0AaBgeU2mjoIFYDIZGgpI1jitLXDBmkw.pdf).

```bash
pnpm install --frozen-lockfile
pnpm exec tsc --noEmit
pnpm lint
node tools/check-legacy.mjs
NITRO_PRESET=vercel pnpm build
node tests/route-load.mjs
(cd tests && npm ci && npx playwright install chromium)
node tests/run-all.mjs --e2e-only
node tests/e2e/ops-responsive.mjs
python -m pip install -r worker/requirements.txt
python worker/test_monitor.py
python worker/monitor.py
PGURL=postgres://postgres@127.0.0.1/postgres bash tests/db/run.sh
```

## Préparation de la mise en service

1. **Séparer les environnements.** Partir de deux projets de recette, sans dossiers réels. Vérifier les références de projet et clés publiques dans la configuration serveur et les pages autonomes. Prévoir une sauvegarde restaurable de la base, des objets et de la configuration avant toute opération risquée. Vérifier la restauration sur une instance distincte.
2. **Base principale.** Comparer son schéma et son historique aux prérequis de chaque migration. Les scripts historiques reconstitués et `db/MANIFEST.txt` servent à la base jetable uniquement. Ne pas rejouer tout le répertoire sur le service actif. Après validation, tester dans l’ordre [la délégation](../supabase/migrations/20261229160413_delegated_access.sql) puis [les publications](../supabase/migrations/20261229160415_official_publications.sql). Ajouter ensuite [l’index des pages](../supabase/migrations/20261230090000_official_page_index.sql) avant d’utiliser le nouveau collecteur. Vérifier le bucket privé iscae-originals, le rôle serveur et les paramètres des anciennes fonctions. Conserver la validation bloquante des droits tant que le contrat n’est pas établi.
3. **Projet des résultats.** La migration [des statistiques](../supabase/migrations/20261214230000_create_success_statistics_publication.sql) est à rapprocher du projet qui héberge les résultats, indépendamment de la base principale. Vérifier d’abord si la table y existe. Aucun envoi global de migrations.
4. **Continuité de l’administration.** Le responsable conserve son rôle existant. Dans la gestion des droits, rechercher l’adresse d’un compte Auth ordinaire préalablement créé et vérifié. Choisir les droits et enregistrer. Tester deux personnes de confiance avec des sessions séparées et la revue des journaux. Le bouton global sélectionne les 22 droits opérationnels. Il ne transfère pas la propriété. La suspension porte sur la délégation et ne supprime pas le compte Auth. Vérifier les réglages réservés au propriétaire et la procédure de récupération avant ouverture.
5. **Serveur web.** Vérifier les paramètres existants dans [.env.example](../.env.example) pour Supabase, Cloudinary, VAPID et FCM. Conserver les clés privées uniquement dans les secrets serveur. Vérifier les parcours étudiant, superviseur et responsable sur la préproduction avant approbation du déploiement.
6. **Collecteur.** Utiliser un seul hôte Linux avec Python, poppler-utils, tesseract-ocr et ses modèles fra, ara, eng. Copier le dossier worker dans /opt/unem/worker. Créer le venv /opt/unem/venv et y installer requirements.txt. Les fichiers [service](../worker/unem-iscae.service) et [timer](../worker/unem-iscae.timer) se placent dans /etc/systemd/system. Le minuteur proposé tourne toutes les 5 minutes indépendamment des visiteurs. Il reste désactivé à la livraison.

### Paramètres du collecteur

Conserver /etc/unem/monitor.env sous contrôle de root, mode 0600, hors du dépôt et du frontend.

| Variable | Valeur attendue |
| --- | --- |
| SUPABASE_URL, SUPABASE_SERVICE_ROLE_KEY | Adresse de la base principale et clé serveur réservée au collecteur. |
| SITE_URL | Origine HTTPS du portail choisi, utilisée pour le lien de validation. |
| SMTP_HOST, SMTP_USER, SMTP_PASSWORD, SMTP_FROM | Fournisseur SMTP avec TLS sur le port 465 et adresse d’expédition validée. Destinataire de supervision défini dans monitor.py. Utiliser un serveur de capture sans livraison externe en recette. |
| OCR_LANG | fra+ara+eng après installation des trois modèles. |
| UNEM_AUTO_PUBLISH | 1 par défaut dans la version du 30 décembre. Utiliser 0 pour imposer la revue manuelle. La valeur 1 autorise la publication des documents textuels dont les métadonnées concordent sur toutes les pages et avec le titre. Les scans et cas ambigus restent soumis à validation. |

Sans option, monitor.py lit les sources sans écrire ni envoyer de courrier. Les options `--only results` et `--only schedules` ciblent une source. L’option `--commit` active la persistance et le traitement de la file d’envoi. Le premier passage peut ajouter des documents déjà visibles sur le site officiel. Contrôler ce lot en recette. Les demandes de relance de la console seront prises en charge au prochain passage.

Sources autorisées [résultats](https://www.iscae.mr/resultats) et [avis](https://www.iscae.mr/avis). Le traitement cible au plus 12 fiches de résultats et 4 fiches d’horaires par passage sur les listes courantes. Il ne parcourt pas tout l’historique. PDF uniquement, maximum 30 Mio et 250 pages. La classification s’appuie sur le titre et les en-têtes. L’OCR ne transcrit aucune note dans une table. Les contrôles techniques ne garantissent pas que l’établissement a fourni toutes les pages attendues. Les originaux sont stockés par empreinte. Le flux public renvoie le lien officiel, dont le contenu peut changer à la source. Les erreurs de collecte sont comptées et les notifications SMTP sont réessayées dans la limite de huit tentatives.

**Activation après validation uniquement.** En recette, confirmer une collecte avec stockage, sa reprise sans doublon, la revue humaine, la visibilité du document dans /api/public/official et la réception par le serveur de capture. Vérifier les journaux en cas de panne du service ou d’indisponibilité de Supabase. Une fois la mise en service approuvée, charger les unités avec `systemctl daemon-reload`, puis activer `systemctl enable --now unem-iscae.timer`. Contrôler `journalctl -u unem-iscae.service` et l’état de la file.

**Retour arrière.** Désactiver le minuteur avec `systemctl disable --now unem-iscae.timer`, arrêter toute exécution en cours, remettre la version web précédemment validée et conserver les originaux et journaux. Toute correction de schéma doit partir de la sauvegarde vérifiée et d’un différentiel relu. Conserver l’historique Git.
