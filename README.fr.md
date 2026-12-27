# Foundry AI Agent

Français · [English](README.md)

**Assistant IA pour Foundry VTT** : il reçoit les chuchotements adressés à un
compte dédié, transmet les demandes à [OpenCode](https://opencode.ai/) qui
utilise les outils MCP de Foundry, puis répond dans le chat privé en HTML.

> **Breaking change — OpenCode V2 uniquement.** OpenCode 1.x n'est plus pris
> en charge. Les anciennes conversations V1 ne sont pas migrées ; les curseurs
> du chat Foundry sont conservés. Voir [le passage à V2](docs/OPENCODE_V2.md).

Le pont est conçu pour un **groupe de joueurs de confiance**. Les joueurs doivent disposer d'identifiants MCP personnels et d'un environnement OpenCode isolé via Bubblewrap. Aucun repli sur le compte MJ. Voir [PLAYER_ISOLATION.md](docs/PLAYER_ISOLATION.md).

![Exemple d'échange avec l'agent IA dans Foundry](assets/agent-demo.png)

Pour le butin, l’agent exige un aperçu des arguments exacts et vérifie que le MCP prend en charge les simulations. Un refus confirmé laisse passer une nouvelle demande indépendante. Une réponse incertaine bloque les écritures. Voir [le fonctionnement du verrou](docs/SESSION_MUTATION_GUARD.md).

## Fonctionnalités

- Récupération des chuchotements par interrogation régulière du chat.
- Réponses privées au format HTML de Foundry.
- Une session OpenCode par interlocuteur, réinitialisée par défaut après
  24 heures d'inactivité ou 1 000 messages.
- Sauvegarde locale du dernier message traité et des identifiants de session
  pour reprendre les nouveaux messages après redémarrage.
- Nouvelle connexion à Foundry après un redémarrage de Foundry ou une perte de
  connexion, avec un délai d'attente borné, puis reprise à partir de ces points
  de reprise sans redémarrer le service.
- Traitement des demandes dans l'ordre pour chaque joueur, avec jusqu'à trois
  joueurs servis en parallèle par défaut. Les nouveaux messages continuent
  d'être détectés pendant les réponses du modèle.
- Détection automatique de la prise en charge des filtres temporels par
  Foundry : lectures incrémentales si le filtre fonctionne, sinon lectures
  complètes comme auparavant.
- Test de connexion en lecture seule sur le vrai serveur Foundry, indépendant
  des tests unitaires.
- Transmission du rôle Foundry du joueur dans chaque demande.
- Accès aux fonctions Foundry via MCP (lecture, jets, interactions).
- Recherche via le MCP Foundry, en lecture seule, dans le SRD 5.2.1 et les
  livres indexés sur le serveur MCP, avec citations vérifiées par le pont.
- Installation en anglais ou en français, avec réponses de l'assistant dans
  la langue de l'interlocuteur (français par défaut).

## Prérequis

- Node.js **20 minimum**, npm et Git (le client Foundry est installé depuis
  un commit GitHub figé, car il n'est pas publié sur npm).
- [OpenCode V2.x](https://opencode.ai/docs/) installé et accessible dans le
  `PATH` ; un binaire V1 est refusé au démarrage.
- Un serveur Foundry VTT avec un point d'accès MCP (par exemple,
  `foundry-vtt-mcp-server`).
- Un compte Foundry dédié à l'agent, généralement **assistant MJ**.
- Une clé API pour un fournisseur de modèles compatible avec OpenCode.
- Sous Linux, l'utilitaire `script` (util-linux), utilisé par le pont actuel
  pour créer un pseudo-terminal.
- Pour les règles sourcées, un serveur MCP Foundry dont l'index de règles est
  configuré (`foundry-vtt-mcp-server`) ; rien n'est indexé localement.

## Installation

```bash
git clone https://github.com/Gabin-CC/foundry-ai-agent.git
cd foundry-ai-agent
./install.sh
```

L'installateur vérifie désormais la présence d'**OpenCode V2**. En mode
interactif, il propose d'installer globalement le paquet npm officiel
**`@opencode/cli@^2`** si V2 est absent ou si une V1 est détectée. Il ne
désinstalle jamais automatiquement l'ancien paquet `opencode-ai`.

Pour installer V2 explicitement en mode non interactif :

```bash
./install.sh --lang fr --non-interactive --install-opencode
```

L'installation npm globale peut nécessiter des droits supplémentaires ou
entrer en conflit avec un binaire V1 : dans ce cas, résous le conflit
manuellement. Tu peux aussi installer V2 toi-même avec la
[procédure officielle](https://opencode.ai/docs/), ou choisir un binaire
spécifique via `--opencode-bin CHEMIN` puis `OPENCODE_BIN` dans `.env`.
L'option `--skip-opencode` reporte seulement la vérification ; l'agent
refusera toujours de démarrer sans V2.

Vérifie ensuite le binaire avec le compte du service (sans appel IA) :

```bash
npm run check:opencode:v2
```

Le projet ne conserve pas les sessions V1. Détails dans
[la procédure V2](docs/OPENCODE_V2.md).

L'installateur détecte la langue du système et permet de choisir entre
**English** et **Français**. Le choix peut aussi être forcé :

```bash
./install.sh --lang fr
./install.sh --lang en
./install.sh --lang fr --non-interactive
```

Il vérifie Node.js, installe les dépendances npm depuis le fichier de verrouillage et crée `.env` à partir de
`.env.example` si nécessaire. **Un `.env` existant n'est jamais écrasé.**
L'option `--skip-deps` permet d'ignorer l'installation des dépendances.

Pour une installation manuelle :

```bash
npm ci
cp .env.example .env
```

Renseigne ensuite les valeurs de `.env` :

- `AI_PASSWORD` : mot de passe du compte Foundry de l'agent.
- `OPENROUTER_API_KEY` : clé du fournisseur de modèles choisi (OpenRouter
  dans la configuration d'exemple).
- `FOUNDRY_MCP_URL` : adresse du serveur MCP.
- `FOUNDRY_MCP_AUTH_B64` : identifiants MCP en Basic encodés en Base64.
- `FOUNDRY_MCP_MODULE` : `foundry-vtt-mcp-server/src/foundry.mjs` (fourni par
  la dépendance GitHub figée), ou chemin absolu du module client local.
  L'ancienne valeur contenant uniquement le nom du paquet reste compatible.

Exemple de génération du mot de passe encodé :

```bash
printf 'AI:mot-de-passe' | base64
```

## Démarrage

```bash
./run.sh
```

Un exemple de service systemd est fourni dans
`foundry-ai-agent.service`. Il fonctionne sous un compte système non privilégié
`foundry-agent` plutôt que sous root. Si l'agent est installé dans
`/opt/foundry-ai-agent`, crée ce compte et autorise l'accès à la configuration
et aux fichiers de reprise :

```bash
sudo groupadd --system foundry-agent
sudo useradd --system --gid foundry-agent --home-dir /var/lib/foundry-agent --create-home --shell /usr/sbin/nologin foundry-agent
sudo install -d -m 700 -o foundry-agent -g foundry-agent /opt/foundry-ai-agent/.state
sudo chown foundry-agent:foundry-agent /opt/foundry-ai-agent/.env
sudo chown -R foundry-agent:foundry-agent /opt/foundry-ai-agent/.state
sudo chmod 600 /opt/foundry-ai-agent/.env
sudo install -m 644 foundry-ai-agent.service /etc/systemd/system/foundry-ai-agent.service
sudo systemctl daemon-reload
sudo systemctl enable --now foundry-ai-agent
journalctl -u foundry-ai-agent -f
```

La création du compte ne se fait qu'une fois ; ignore ces commandes s'il
existe déjà. Vérifie qu'OpenCode est disponible dans le `PATH` du service
(ou renseigne le chemin absolu dans `OPENCODE_BIN`) et que ce compte peut
écrire dans `/var/lib/foundry-agent`. Adapte les chemins si nécessaire.
**Si ton service actuel fonctionne sous root, ne remplace pas son unité avant
d'avoir créé ce compte et adapté les droits.** La fusion du code seule ne
modifie pas le service déjà installé. Aucune migration des anciennes sessions
OpenCode V1 n'est réalisée : les conversations des joueurs recommencent en V2.
Conserve `.state/` pour garder le point de reprise des messages Foundry et
éviter de retraiter l'historique. Il n'est pas nécessaire de changer de compte
pour simplement mettre le code à jour.

Dans Foundry, adresse un chuchotement au compte `AI` :

```text
/whisper AI Bonjour, peux-tu lancer un jet de perception ?
```

La réponse arrive en message privé.

## Règles D&D 2024 avec sources vérifiables

Le fichier `AGENTS.md` est configuré pour **D&D 2024, sans règles maison**.
Pour chaque question de règles, l'IA doit rechercher le passage pertinent dans
le corpus de règles du **serveur MCP Foundry** et citer la source et la page
exactes. Le MCP convertit les noms français en noms anglais grâce aux
traductions installées ; l'IA explique ensuite la règle en français. Ces
outils sont en lecture seule : `foundry_rules_list_sources`,
`foundry_rules_search` et `foundry_rules_read_page`. La recherche de sorts ou
d'objets concrets utilise `foundry_search_compendium` ; celle des journaux du
monde utilise `foundry_search_text`. Aucune de ces deux recherches ne prouve à
elle seule une règle de livre.

**L'index des règles appartient au serveur MCP Foundry.** Ce projet ne
construit, ne stocke et ne recherche plus d'index local : le SRD 5.2.1
officiel, les livres et aventures indexés, leur édition (2014/2024) et la
politique d'accès (règles pour tous / contenu MJ) se configurent sur le
service MCP (`RULES_INDEX_PATH`, `RULES_ACCESS_FILE`, `RULES_EDITIONS_FILE`).
Voir la documentation de
[foundry-vtt-mcp-server](https://github.com/Gabin-CC/foundry-vtt-mcp-server)
et sa chaîne de construction `rules-index/`. Une recherche renvoie 4 extraits
courts par défaut (8 au maximum) et une page se lit par fenêtres de 6 000
caractères : le corpus complet n'entre jamais dans le contexte de l'IA.

### Éviter les spoilers des campagnes

Le MCP distingue **règles pour tous** et **contenu MJ** (aventures, intrigues)
et filtre la liste des livres, les recherches et la lecture des pages selon le
rôle Foundry. Le pont vérifie l'identité MCP personnelle du joueur et isole son processus OpenCode. Les droits et la révision des sources sont vérifiés avant et après chaque demande ; les changements réinitialisent la conversation sans perdre le curseur du chat.

**Confidentialité importante :** les **extraits retrouvés sont transmis par
OpenCode à ton fournisseur IA** pour générer les réponses. N'indexe que des
livres dont la licence et tes exigences le permettent.

### Garde-fou des citations

L'IA cite par exemple *SRD 5.2.1 (EN), PDF p. 15* avec le lien officiel,
`book-xphb.json, p. 78` ou `adventure-cos.json, section 3` pour les sources
5etools, ou *Players_Handbook_2024.pdf, PDF p. 87* pour un PDF. Avant
d'envoyer la réponse, le pont **vérifie chaque source et page citées par
rapport aux appels de règles MCP faits pour cette réponse** : une
`foundry_rules_search` ne vaut que pour les pages que son résultat structuré a
listées (`results[].source_id` / `page`), une `foundry_rules_read_page` que pour
la page réellement renvoyée (`{available:false}` ne vaut rien). Une requête
française traduite par le MCP (`query_en`) ou une recherche filtrée par
`edition` est donc reconnue à l'identique ; les extraits ne sont pas conservés.
Comme les appels MCP dépendent du rôle, une page réservée au MJ ne peut jamais
servir de preuve pour un joueur. Une réponse à une question explicite de règles
sans citation, ou avec une citation non vérifiée, inventée ou mal formée (un
SRD autre que 5.2.1, une URL de PDF fabriquée), est remplacée par un message
prudent. Les jets de dés et autres demandes ne sont pas concernés.

Il ne s'agit **pas d'une preuve de bonne interprétation** : une page peut
être authentique mais mal comprise, et la détection des questions de règles
est volontairement prudente. Vérifie les arbitrages importants. Au besoin,
`RULES_CITATION_MODE=off` dans `.env` désactive ce contrôle après redémarrage.

> **Pourquoi `codemode: false` sur le MCP Foundry.** Avec le mode code activé,
> le modèle a tendance à appeler `rules_search` dans un bloc `execute`
> (`tools.foundry.rules_search(...)`). Le garde-fou ne voit que les appels
> d'outils **directs** (`foundry_rules_search` / `foundry_rules_read_page`) :
> une recherche cachée dans le mode code est invisible et une citation valide est
> rejetée à tort (`unretrieved-citation`). Mettre `codemode: false` sur le
> serveur MCP Foundry dans `opencode.json` force des appels directs vérifiables.

**Limites :** le SRD ne contient **pas toutes** les règles 2024. Ce dépôt ne
distribue, ne télécharge et n'indexe aucun livre.

Attribution du SRD 5.2.1 (CC-BY-4.0) :

> This work includes material from the System Reference Document 5.2.1 ("SRD 5.2.1") by Wizards of the Coast LLC, available at https://www.dndbeyond.com/srd. The SRD 5.2.1 is licensed under the Creative Commons Attribution 4.0 International License, available at https://creativecommons.org/licenses/by/4.0/legalcode.

## Vérification avant publication

Exécute les tests unitaires :

```bash
npm test
```

Une fois `.env` renseigné et Foundry démarré, **arrête d'abord le service de
l'agent** pour éviter deux connexions du même compte. Vérifie la connexion réelle,
**sans envoyer de message, démarrer OpenCode ou modifier la partie** :

```bash
npm run smoke:foundry
```

Ce test ouvre une session avec `AI_USER`, lit les listes `User` et
`ChatMessage`, affiche uniquement leur taille puis referme la connexion.
Il ne valide pas la clé du modèle, le serveur MCP HTTP ni le traitement
complet des chuchotements. Pour ce dernier point, lance `./run.sh` et envoie
un vrai whisper depuis Foundry ; vérifie la réponse HTML, la reprise de
session par joueur et la conservation de `.state/` après redémarrage.
Voir la [checklist de release](docs/RELEASE_CHECKLIST.md).

## Variables de configuration

| Variable | Défaut | Fonction |
| --- | --- | --- |
| `AI_USER` | `AI` | Compte Foundry dédié |
| `AI_PASSWORD` | requis | Mot de passe du compte |
| `ADMIN_PASSWORD` | vide | Mot de passe administrateur optionnel |
| `ALLOWED_SENDERS` | vide | Identifiants autorisés (vide = tous) |
| `OPENCODE_BIN` | `opencode` | Exécutable OpenCode V2 (version majeure 2 obligatoire) |
| `OPENCODE_MODEL` | modèle OpenRouter d'exemple | Identifiant du modèle |
| `OPENROUTER_API_KEY` | requis avec OpenRouter | Clé API |
| `FOUNDRY_MCP_URL` | `http://127.0.0.1:8808/mcp` | Adresse MCP |
| `FOUNDRY_MCP_AUTH_B64` | valeur d'exemple | Authentification MCP |
| `FOUNDRY_MCP_MODULE` | `foundry-vtt-mcp-server/src/foundry.mjs` | Module `FoundrySession` |
| `POLL_MS` | `3000` | Intervalle en millisecondes |
| `MAX_REPLY` | `4000` | Taille maximale d'une réponse |
| `RESET_MS` | `86400000` | Délai d'inactivité avant réinitialisation |
| `RESET_MSGS` | `1000` | Nombre maximum de messages par session |
| `MAX_CONCURRENT` | `3` | Joueurs traités simultanément (de 1 à 16) |
| `CHAT_FILTER_MODE` | `auto` | Test du filtrage temporel (`off` = lecture complète) |
| `CHAT_RESYNC_MS` | `120000` | Intervalle entre deux relectures complètes (ms) |
| `CHAT_LOOKBACK_MS` | `120000` | Chevauchement des requêtes incrémentales (ms) |
| `STATE_FILE` | `.state/bridge-state.json` | Fichier local de reprise |
| `RULES_CITATION_MODE` | `enforce` | Vérification des citations avant réponse ; `off` pour désactiver |
| `RULES_ACCESS_ROLE` | `player` | Défaut pour un OpenCode manuel ; le pont le fixe automatiquement par expéditeur (ne pas laisser `gm` globalement) |

Exemple pour un module MCP installé localement :

```dotenv
FOUNDRY_MCP_MODULE=/opt/foundry-vtt-mcp-server/src/foundry.mjs
```

## Sécurité et limites

- Ne versionne jamais `.env` ni de véritables identifiants.
- Donne au compte Foundry uniquement les droits nécessaires à ton groupe.
- Les droits du joueur sont contrôlés par le MCP avec ses identifiants personnels. La recette de l'isolation Linux sur le serveur reste obligatoire.
- Le contrôle vérifie la provenance des citations et l'existence des pages,
  mais pas la justesse de l'interprétation d'une règle.
- L'exemple systemd utilise un compte non privilégié. `.env`, `.state/` et
  le répertoire OpenCode doivent être accessibles à ce compte.
- Au premier démarrage V2, les références aux anciennes sessions V1 sont
  supprimées du point de reprise ; les curseurs de lecture Foundry sont
  conservés. Chaque joueur commence une nouvelle conversation V2.
- Au premier lancement, les messages déjà présents sont considérés comme
  historiques. Ensuite, la reprise s'effectue à partir du dernier message
  traité **pour chaque joueur**. Les anciens fichiers d'état sont repris
  automatiquement. Conserve le répertoire `.state/` entre les déploiements et assure-toi
  que le compte du service peut y écrire. Le journal peut conserver une réponse privée en attente de livraison.
- Une intention est enregistrée avant l'exécution, puis la réponse avant son envoi. Une action incertaine n'est pas rejouée automatiquement. Un identifiant stable limite les doubles réponses, sans garantir une transaction exactement une fois. Les échecs persistants doivent être traités par l'opérateur.
- Le client Foundry ne reconnecte jamais son socket : le pont surveille donc
  sa session. Si le socket se déconnecte, ou après deux requêtes Foundry
  échouées de suite (par exemple `Timeout modifyDocument`), il ferme la
  session et se connecte de nouveau : immédiatement, puis après 1, 2, 4…
  secondes, jusqu'à 30 secondes entre deux tentatives (une tentative est
  abandonnée après 60 secondes). Après la nouvelle connexion, il relit tout le
  chat comme au démarrage et reprend à partir des points de reprise de chaque
  joueur : les chuchotements envoyés pendant la coupure reçoivent une seule
  réponse. Les journaux donnent la cause et le nombre de tentatives, jamais
  les identifiants. Une demande dont l'exécution du modèle se termine pendant
  la coupure reçoit l'avertissement d'interruption habituel, sans rejeu. Si
  la nouvelle connexion aboutit dans un autre monde ou sur un autre compte
  assistant, le pont s'arrête pour que le gestionnaire de services le redémarre.
- Le pont vérifie d'abord le résultat d'une requête temporelle sur des
  messages réels. Il n'active les lectures incrémentales que si les
  identifiants correspondent. Une relecture complète est réalisée toutes
  les deux minutes par défaut, et le mode complet est rétabli en cas d'erreur
  ou d'incohérence. Un message omis peut donc être récupéré avec un délai
  allant jusqu'à la prochaine relecture complète.
- Les tests unitaires simulent Foundry et OpenCode. Le test de connexion
  en lecture seule vérifie la connexion réelle, mais le parcours complet
  des chuchotements doit aussi être validé avant déploiement.

En cas de comportement inattendu sur ta version de Foundry/MCP, renseigne
`CHAT_FILTER_MODE=off` dans `.env` puis redémarre le pont. Cela rétablit les
lectures complètes sans supprimer les conversations ni les points de reprise.

## Déploiement automatique

[`deploy/README.md`](deploy/README.md) : un timer systemd déploie `main` toutes
les 5 minutes (avance rapide uniquement, refus si le dépôt du serveur a été
modifié à la main, `npm test`, redémarrage, contrôle de santé, retour arrière
automatique), et la migration unique d'une installation copiée vers un dépôt git.

## Contribution et licence

Consulte [CONTRIBUTING.md](CONTRIBUTING.md) pour contribuer et
[CODE_OF_CONDUCT.md](CODE_OF_CONDUCT.md) pour les règles de la communauté.

Licence MIT — voir [LICENSE](LICENSE).
