# Spec — Nodes n8n « Discord Bot » (discord.js 14.27.0)

- **Date** : 2026-10-01
- **Statut** : design validé section par section, en attente de relecture de la spec
- **Référence** : inventaire complet des fonctionnalités → [`docs/discord-js-14.27-inventory.md`](../../discord-js-14.27-inventory.md)
- **Inspiration** : gestion WebSocket partagée de [`n8n-nodes-twitch`](https://github.com/JustOMonkey/n8n-nodes-twitch) (`TwitchEventSubManager`)

## 1. Objectif

Fournir une base complète pour piloter un bot Discord entièrement depuis n8n :

- écouter **tous** les événements Gateway (messages, membres, vocal, modération…) ;
- envoyer des messages avec **toutes** les possibilités (embeds, Components V1/V2, fichiers, polls, stickers, forward, messages vocaux) ;
- gérer les **interactions** (boutons, selects, modals, commandes slash, menus contextuels, autocomplete), avec des actions différentes selon le bouton cliqué ;
- exposer l'ensemble de l'API Discord accessible à un bot (≈ 250 opérations, cf. inventaire) ;
- **une seule connexion Gateway par token**, partagée par tous les triggers et actions ;
- TypeScript strict de bout en bout, **tout le code Discord passe par la dépendance `discord.js`**.

### Décisions prises avec l'utilisateur

| Question | Décision |
|---|---|
| Mode de déploiement n8n | **Regular (1 process)**. Le queue mode n'est pas une cible (voir §9). |
| Gestion des clics boutons / selects | **Les deux modèles** : trigger routé (A) + Send & Wait (B) |
| Définition des messages dans l'UI | **Hybride** : UI structurée (blocs plats) + mode JSON brut |
| Approche de connexion | **Client discord.js partagé in-process** (vs process séparé IPC, vs interactions HTTP) |

### Non-objectifs

- Disponibilité sur n8n Cloud / statut « vérifié » (incompatible avec une dépendance runtime).
- Queue mode / multi-main.
- `ShardingManager` multi-process (le sharding interne de discord.js dans un seul process suffit).
- Endpoints OAuth2 Bearer côté utilisateur, Social SDK, self-bots.

## 2. Contraintes découvertes

1. **`n8n.strict: true` interdit discord.js** : règles `no-runtime-dependencies`, `no-restricted-imports`, `no-restricted-globals` (`setTimeout`…). → `strict: false` + `configWithoutCloudSupport` (`n8n-node cloud-support disable`). Package **self-hosted uniquement**.
2. En regular mode, triggers et actions partagent le même process → les actions peuvent utiliser le client Gateway vivant.
3. Discord : ACK d'interaction **< 3 s**, token d'interaction valide **15 min**, modal **uniquement en réponse initiale**, `custom_id` **≤ 100 caractères**, **1000 IDENTIFY / 24 h**, 200 créations de commandes / jour / serveur.
4. discord.js émet `raw` **avant** d'appliquer le paquet au cache (`WebSocketManager.js` : `emit(Events.Raw)` → `emit(data.t)` → `handlePacket`) : le cache contient encore l'ancien état au moment du `raw`. `client.ws.on('<TYPE_GATEWAY>')` permet d'écouter un type de paquet précis.
5. n8n-workflow 2.16 fournit : `ITriggerFunctions.emit(data, responsePromise?, donePromise?)`, `emitError()`, `getSignedResumeUrl(params)`, `putExecutionToWait()`, `IWebhookResponseData.workflowData` optionnel, `outputs` sous forme d'expression avec `displayName`.

## 3. Architecture générale

```
┌──────────────────── process n8n ──────────────────────────────┐
│  DiscordConnectionRegistry  (globalThis[Symbol.for(...)])     │
│   clé = sha256(token) → DiscordConnection                     │
│     ├─ client discord.js (Gateway, intents auto)              │
│     ├─ client.rest  (REST partagé = rate-limits partagés)     │
│     ├─ abonnés triggers (ref-count → login / destroy)         │
│     ├─ baux (leases) des actions Gateway / Send & Wait        │
│     ├─ EventDispatcher (raw-first)                            │
│     ├─ InteractionRouter (1 seul propriétaire / ACK)          │
│     └─ InteractionStateStore (TTL 15 min)                     │
│                                                               │
│  Discord Bot Trigger ─────┐        Discord Bot (actions) ─────┤
│  Discord Interaction ─────┴─ subscribe()   getRest()/withGateway()
│  Trigger                                                      │
└───────────────────────────────────────────────────────────────┘
```

### 3.1 Package

- Nom : `@justonemonkey/n8n-nodes-discord`, `n8n.strict: false`, `eslint.config.mjs` → `configWithoutCloudSupport`.
- Dépendance runtime unique : `discord.js` **épinglée à `14.27.0`** (une v15 est en dev : pas de `^`).
- Suppression des nodes d'exemple (`Example`, `GithubIssues`) et de leurs credentials / icônes.

### 3.2 Credential `discordBotApi`

| Champ | Détail |
|---|---|
| Bot Token | `password`, requis |
| Privileged Intents | 3 booléens : Server Members, Presence, Message Content (défaut : faux) |
| Initial Presence | statut + activité appliqués au login (optionnel) |
| Advanced | taille du cache de messages par salon (défaut 100), durée de vie des messages en cache (défaut 3600 s) |

Test : `GET /users/@me` avec `Authorization: Bot <token>`. L'Application ID est récupéré au premier usage (`GET /applications/@me`) et mis en cache dans la connexion.

### 3.3 Nodes

> **Modifié par la spec Phase 2 (§3, §9)** : 2 nodes seulement — Discord Bot (actions) et Discord Bot Trigger, qui porte aussi les événements d'interaction, pour une seule entrée « Discord Bot » dans le panneau n8n.

1. **Discord Bot Trigger** (`discordBotTrigger`) — un événement par node, filtres adaptés à l'événement.
2. **Discord Interaction Trigger** (`discordInteractionTrigger`) — boutons, selects, modals, commandes, autocomplete ; routage par règles vers des sorties nommées ; stratégies d'ACK ; commandes auto-enregistrées.
3. **Discord Bot** (`discordBot`) — node d'action resource/operation, `usableAsTool: true`.

Les libellés UI sont en anglais (convention n8n, contrôlée par le linter).

### 3.4 Principes transverses

- **Les actions passent par REST** (`client.rest` + `Routes` + builders), pas par le cache discord.js : elles fonctionnent sans Gateway connecté et ne dépendent pas du cache. Seules les opérations Gateway-only (présence, request members op 8, soundboard op 31, voix) utilisent le client connecté.
- **Format de données unique = JSON de l'API Discord** (snake_case, tel que documenté par Discord) en sortie des triggers et des actions, enrichi de champs n8n (`old`, `changes`, `params`, `_interaction`…).

## 4. Gestionnaire de connexion

### 4.1 Registre

- Singleton `DiscordConnectionRegistry` stocké sur `globalThis[Symbol.for('n8n-nodes-discord.registry')]` (survit aux rechargements de module et aux doubles `require`).
- Clé : `sha256(token)`. Deux credentials au même token partagent la connexion. En cas d'options divergentes (intents, cache), la première connexion ouverte fait foi et un warning est loggé.
- API :
  - `subscribe(credentials, subscriber): Promise<SubscriptionHandle>` — triggers ;
  - `getRest(credentials): REST` — actions REST, sans login Gateway ;
  - `withGateway(credentials, fn, { idleMs })` — actions Gateway-only ;
  - `acquireLease(credentials, reason): Lease` — Send & Wait en attente.

### 4.2 Cycle de vie d'une `DiscordConnection`

États : `idle → connecting → ready ⇄ reconnecting`, terminaux `failed` / `destroyed`.

- Le `Client` discord.js est créé immédiatement ; `client.rest.setToken()` permet le REST sans Gateway. `login()` n'a lieu que lorsqu'un abonné ou un bail Gateway le demande.
- Le premier abonné déclenche `login()` ; `subscribe()` attend l'état `ready` (timeout 30 s) pour que les erreurs apparaissent **à l'activation** du workflow.
- Quand le dernier abonné part et qu'aucun bail n'est actif : **délai de grâce de 30 s** avant `client.destroy()` (évite de consommer un IDENTIFY à chaque sauvegarde de workflow).
- Un bail Gateway sans trigger actif ferme la connexion après **60 s** d'inactivité.
- La dernière présence définie (credential ou action « Bot → Set Presence ») est mémorisée dans la connexion et ré-appliquée après chaque nouvel IDENTIFY (reconnexion non-resumable, re-login).

### 4.3 Intents et cache

- Intents = **tous les intents non-privilégiés** + les privilégiés cochés dans le credential. Ajouter un trigger ne provoque jamais de reconnexion.
- Cache discord.js réduit à ce dont les opérations Gateway-only ont besoin (guilds, salons, rôles, membres, états vocaux) : `MessageManager`, `PresenceManager` et `ReactionManager` à 0.
- **`EntityStore`** : cache propre d'objets **API bruts** (JSON des paquets), hydraté par `READY` / `GUILD_CREATE` puis tenu à jour par chaque paquet. Il fournit l'ancien état au format API exact, sans conversion. Messages : LRU par salon + durée de vie, réglés dans le credential (défauts 100 messages, 3600 s).

### 4.4 Dispatch « raw-first »

- Un seul listener `raw` par connexion alimente l'`EventPipeline` : chaque paquet met à jour l'`EntityStore`, puis produit zéro ou plusieurs événements normalisés, distribués aux seuls abonnés concernés.
- Payload émis : `d` brut (format API).
- Événements `*_UPDATE` : ancien état lu dans l'`EntityStore` avant sa mise à jour → `old` ; `changes[]` = clés de premier niveau du paquet dont la valeur diffère de l'ancien état (comparaison profonde). Hors store : `old: null`, `changes: null`, `partial: true`.
- Événements de suppression (`MESSAGE_DELETE`, `MESSAGE_DELETE_BULK`, `GUILD_MEMBER_REMOVE`, `GUILD_ROLE_DELETE`, `CHANNEL_DELETE`, `THREAD_DELETE`…) : `old` = dernier état connu (ex. contenu du message supprimé).
- Événements non 1:1 avec un paquet :
  - `emojiCreate/Update/Delete`, `stickerCreate/Update/Delete`, `guildSoundboardSound*` : diff liste ancienne (cache) / nouvelle (paquet) ;
  - `guildCreate` (bot ajouté) vs `guildAvailable` (outage terminé) vs chargement initial (ignoré) : selon la présence dans le cache et l'état `ready` ;
  - `guildDelete` vs `guildUnavailable` : champ `unavailable` du paquet.
- Événements dérivés calculés depuis `changes` / l'état : `memberRoleAdded`, `memberRoleRemoved`, `memberTimeout`, `memberBoostStart`, `memberBoostEnd`, `memberNicknameChanged`, `voiceJoin`, `voiceLeave`, `voiceMove`, `streamStart`, `streamEnd`, `messageMentionsBot`, `dmReceived`.
- Événements de cycle de vie exposés comme « Bot connection status » : `clientReady`, `shardReady`, `shardResume`, `shardReconnecting`, `shardDisconnect`, `shardError`, `invalidated`, `error`, `warn`.
- « Raw Gateway Event » : n'importe quel type `GatewayDispatchEvents` (couvre les 6 événements non gérés par discord.js et les futurs).

### 4.5 Routage des interactions

- Un `InteractionRouter` par connexion reçoit tous les `INTERACTION_CREATE`.
- **Un seul propriétaire par interaction.** Priorité : abonné en mode test (`getMode() === 'manual'`) > `custom_id` / commande exact(e) > template > `starts with` > regex > fallback. Égalité : premier enregistré, avec un warning « règles qui se chevauchent ».
- Seul le propriétaire reçoit l'interaction (pas de double exécution, pas d'erreur 40060).
- Les `custom_id` `n8nw:…` (Send & Wait) sont traités directement par le routeur, sans trigger.
- Les événements non-interaction sont diffusés à **tous** les abonnés concernés (test et production), comme le fait n8n pour les triggers classiques.

### 4.6 Erreurs et résilience

- Un listener `'error'` est **toujours** attaché au client (sinon un `'error'` non écouté ferait planter le process n8n).
- Codes de fermeture fatals (4004 token invalide, 4013 intents invalides, 4014 intents non autorisés) :
  - pendant l'activation → `NodeOperationError` avec message explicite (+ lien Developer Portal pour 4014) ;
  - pendant l'exécution → `emitError()` sur tous les abonnés ; n8n relance l'activation avec son backoff.
- Reconnexion / resume : gérés nativement par `@discordjs/ws` ; loggés via `LoggerProxy` et émis en « Bot connection status ».
- Chaque appel d'abonné (filtre + handler) est isolé dans un `try/catch`.
- `session_start_limit` (`GET /gateway/bot`) lu au login ; warning si peu d'IDENTIFY restants.

## 5. Discord Bot Trigger

- **Event** : liste groupée par catégorie (Message, Member, Guild, Role, Channel & Thread, Voice & Stage, Expressions, Invite, Scheduled Event, AutoMod, Application & Monetization, Derived, Connection, Raw) — ≈ 95 entrées, cf. inventaire §2. La description de chaque événement indique l'intent requis ; une notice s'affiche pour les intents privilégiés.
- **Filters** (collection, options affichées selon l'événement) : serveurs, salons, catégorie, thread / forum, type de salon, DM uniquement / serveur uniquement, utilisateurs et rôles inclus / exclus, ignorer bots / webhooks / messages système, contenu (contient / commence par / regex / préfixe), mention du bot, pièces jointes présentes, emoji de réaction, type d'action d'audit log.
- **Options** : télécharger les pièces jointes en binaire, inclure le paquet brut, ignorer les événements du bot lui-même (défaut : oui).
- **Sortie** : `{ event, data, old?, changes?, partial?, guild_id?, channel_id?, raw? }`.

## 6. Interactions

### 6.1 Discord Interaction Trigger

> **Modifié par la spec Phase 2 (§7)** : ces paramètres appartiennent au Discord Bot Trigger pour les événements d'interaction ; voir aussi les sorties de Send and Wait (`Timeout` en premier) et la version minimale de n8n.

- **Portée** : types d'interaction (Button, String / User / Role / Mentionable / Channel Select, Modal Submit, Slash, User Context, Message Context, Autocomplete, Entry Point), serveurs, salons, DM autorisés, utilisateurs / rôles autorisés (option : réponse éphémère « non autorisé » aux autres).
- **Routage** :
  - `Single output` ; ou
  - `Rules` : une sortie nommée par règle + sortie `Fallback` optionnelle. Règle = cible (`custom_id` ou chemin de commande, ex. `config set`) + opérateur (`equals`, `starts with`, `template`, `regex`) + valeur.
  - Template : `vote:{choice}:{id}` → `$json.params.choice`, `$json.params.id` (un `{nom}` correspond à `.+?`, parties littérales échappées, ancré début/fin).
  - Un trigger ne revendique que les interactions correspondant à ses règles (ou toutes celles de sa portée si le fallback est actif).
  - Sorties dynamiques via `outputs: '={{ … }}'` (spike S3).
- **Stratégies d'ACK** (globale + surcharge par règle) :

| Stratégie | Effet |
|---|---|
| Defer update (défaut composants) | type 6, silencieux |
| Defer reply (± éphémère) (défaut commandes) | type 5, « le bot réfléchit… » |
| Reply statique | texte fixe, éphémère optionnel |
| Show modal | modal défini dans le trigger (builder modal §7.3) |
| Workflow responds | le workflow répond via l'action Respond ; sinon defer automatique après 2,5 s (configurable, type de defer au choix) |

  Autocomplete : choix statiques filtrés sur la saisie, ou « Workflow responds » (liste vide au-delà du délai).
- **`InteractionStateStore`** (en mémoire, TTL 15 min) : `id`, `token`, `application_id`, `type`, statut d'ACK. Les transitions d'état sont vérifiées et appliquées de façon synchrone (aucun `await` entre lecture et écriture) : le defer automatique et la réponse du workflow ne peuvent pas ACK deux fois.
- **Sortie** :

```json
{ "type": "button", "custom_id": "vote:yes:42", "params": {"choice": "yes", "id": "42"},
  "values": [], "fields": {}, "options": {}, "command": null,
  "resolved": {}, "user": {}, "member": {}, "guild_id": "", "channel_id": "",
  "message": {}, "locale": "fr", "ack": "deferred_update",
  "interaction": {},
  "_interaction": { "id": "", "token": "", "application_id": "" } }
```

  `fields` : champs de modal aplatis par `custom_id` (texte, selects, radio, checkbox group, checkbox, fichiers). `options` : options de commande aplaties. Option « Download files » : pièces jointes et fichiers uploadés → binaire n8n.

### 6.2 Commandes auto-enregistrées (Phase 3)

> **Modifié par la spec Phase 3** : une commande par trigger ; un échec d'enregistrement fait échouer l'activation.

- Actives si Slash ou Context est coché. Définition dans le trigger : nom, description, options (UI ou JSON pour sous-commandes imbriquées), `default_member_permissions`, `contexts`, `integration_types`, NSFW, localisations. Portée : globale ou liste de serveurs.
- À l'activation : fetch des commandes existantes, comparaison profonde, **POST uniquement si la définition a changé**.
- Suppression à la désactivation : option, **désactivée par défaut**.
- Mode « commande existante » : aucun enregistrement, simple routage par nom.
- Warning si deux triggers enregistrent le même nom de commande.

### 6.3 Action « Interaction → Respond »

- Champs `Interaction ID` / `Token` avec valeurs par défaut `={{ $json._interaction.id }}` / `={{ $json._interaction.token }}`.
- Opérations : Reply, Defer Reply, Defer Update, Update Message, Show Modal, Autocomplete Choices, Edit / Delete / Get Reply, Follow-up Send / Edit / Delete (Launch Activity reporté, voir spec Phase 3).
- **Adaptation automatique** (défaut : activée) selon le store : Reply après un defer → `editReply` ; Update après `deferUpdate` → édition de `@original` ; Show Modal après un ACK → erreur explicite. Interaction absente du store → REST via le token (valide 15 min).

### 6.4 Action « Message → Send and Wait »

- Paramètres : cible (salon / DM utilisateur / thread), message (builder hybride), type de réponse (**Approval** Oui/Non, **Custom buttons**, **Select**, **Form** = bouton ouvrant un modal), qui peut répondre (tous / utilisateurs / rôles), action après réponse (désactiver les composants + ligne « ✅ <choix> — par @user » / supprimer le message / rien), timeout.
- Sorties : une par bouton / choix + `Timeout`.
- Flux :
  1. `execute()` envoie le message avec des `custom_id` `n8nw:{execId}:{choix}:{signature}` construits à partir de `getSignedResumeUrl()`, appelle `putExecutionToWait(timeout)` et renvoie les items d'entrée sur `Timeout`.
  2. Au clic : le routeur fait `deferUpdate` immédiatement puis POST sur le resume URL reconstruit (body = interaction).
  3. `webhook()` vérifie les droits du cliqueur. Refus → pas de `workflowData`, `webhookResponse` `{ accepted: false }` → le routeur envoie un follow-up éphémère. Acceptation → édition du message d'origine, reprise sur la sortie du choix avec `{ choice, label, user, member, fields, interaction }`.
  4. Clic après expiration : réponse éphémère « Demande expirée » et désactivation des composants.
- Limites acceptées : le type **Form** garde la définition du modal en mémoire (après un redémarrage de n8n, ces formulaires répondent « expiré ») ; il faut au moins un trigger actif sur ce token pour que le bot soit en ligne après un redémarrage.

## 7. Node d'action « Discord Bot »

### 7.1 Organisation

21 ressources : Message, Channel, Thread (et forum), Guild (et audit log, onboarding, welcome screen, templates, widget, prune), Member, Role, User, **Bot** (présence, profil, statut de connexion, request members op 8), **Interaction**, Command, Emoji (serveur + application), Sticker, Soundboard, Webhook, Invite, Scheduled Event, Stage, AutoMod, Poll, Application (infos, role connections, SKUs, entitlements, abonnements), **Utility** (formatters, sans API). Détail des opérations : inventaire §10-11.

```ts
interface DiscordOperation {
  resource: Resource;
  operation: string;
  properties: INodeProperties[];
  requiresGateway?: boolean;
  execute(ctx: OperationContext, itemIndex: number): Promise<OperationResult>;
}
```

`execute()` du node = routeur : boucle sur les items, `pairedItem`, `continueOnFail`, mapping des erreurs.

### 7.2 Conventions

- **Sélecteurs** : `resourceLocator` avec modes List (`listSearch` : serveurs du bot, salons filtrés par serveur / type, rôles, membres par recherche, emojis, commandes, webhooks), ID, URL (lien de message `discord.com/channels/{g}/{c}/{m}` découpé automatiquement).
- **Pagination** : `Return All` / `Limit`, helper générique supportant les curseurs `before` / `after` (snowflake), timestamp (threads archivés, épinglés) et `offset` (recherche de messages).
- **Sortie** : JSON API brut ; suppressions → `{ success: true, id }` ; option « Download attachments » → binaire n8n.
- **Erreurs** : `DiscordAPIError` → `NodeApiError` (code Discord, statut HTTP, méthode + route) avec aide pour 50013, 50001, 10003, 10008, 10062, 40060 et 50035 (erreurs de champs aplaties). Rate limits : file d'attente `@discordjs/rest` ; option avancée pour échouer au lieu d'attendre.

### 7.3 Builders hybrides (partagés)

**Message** — `Message Mode: UI | JSON`, utilisé par Send, Reply, Edit, Webhook Execute, Interaction Respond, Send and Wait et la réponse statique du trigger.

- UI, Components V2 désactivé : Content, TTS, Silent, Suppress embeds, Embeds (≤ 10, fields), Rows (boutons / select), Poll, Stickers, Reply to, Forward, Allowed mentions.
- UI, Components V2 activé : **liste plate de blocs** triables — `Container` (ouvre un container : accent, spoiler ; ferme le précédent), `End Container`, `Text`, `Section` (1-3 textes + accessoire Button | Thumbnail), `Media Gallery` (1-10), `Separator` (divider, spacing), `Buttons` (≤ 5 : style, label, emoji, `custom_id` | URL | SKU), `Select` (string / user / role / mentionable / channel), `File`.
- JSON : body API brut (compatible discord.builders / Discohook), expressions n8n autorisées.
- Fichiers (deux modes) : propriétés binaires n8n ou URL ; nom, description, spoiler ; référence `attachment://nom`. Message vocal : OGG/Opus + durée, waveform plate par défaut.
- Validation via les builders discord.js avant l'appel API ; erreurs localisées (« Bloc 6 : 6 boutons, maximum 5 »).

**Modal** — liste plate de champs : Label + type (Short, Paragraph, String / User / Role / Mentionable / Channel Select, File Upload, Radio Group, Checkbox Group, Checkbox) ou Text Display. Mode JSON disponible.

**Commande** — UI ou JSON (§6.2).

## 8. Arborescence

```
credentials/DiscordBotApi.credentials.ts
nodes/DiscordBot/                  DiscordBot.node.ts · resources/<resource>/<operation>.ts · listSearch/
nodes/DiscordBotTrigger/           DiscordBotTrigger.node.ts · events/<catégorie>.ts
nodes/DiscordInteractionTrigger/   DiscordInteractionTrigger.node.ts
shared/connection/                 registry.ts · DiscordConnection.ts · intents.ts · options.ts
shared/events/                     catalog.ts · types.ts · json.ts · store.ts · diff.ts · pipeline.ts · context.ts · derived.ts · filters.ts
shared/interactions/               router.ts · stateStore.ts · customId.ts · sendAndWait.ts
shared/builders/                   message/{ui,json,blocks,files}.ts · modal.ts · command.ts
shared/api/                        errors.ts · paginate.ts · resolvers.ts
test/                              fixtures/ (paquets Gateway enregistrés) · *.test.ts
```

## 9. Limites connues

- Self-hosted uniquement (pas de n8n Cloud, pas de vérification n8n).
- Queue mode non supporté : les opérations Gateway-only et l'adaptation automatique des réponses d'interaction supposent un process unique. (Piste future si besoin : relais `emit(responsePromise)` / `sendResponse()`.)
- Send & Wait **Form** ne survit pas à un redémarrage de n8n.
- Le bot n'est en ligne que si au moins un trigger est actif sur son token (ou un bail temporaire).
- Mémoire : l'intent Presence et le cache de messages augmentent la consommation sur les gros serveurs (réglable dans le credential).

## 10. Spikes — résolus par lecture du code source (n8n 2.41.4, n8n-core 2.16.1)

| # | Question | Résultat |
|---|---|---|
| S1 | Le resume URL signé tient-il dans un `custom_id` ≤ 100 caractères ? | ✅ avec encodage. `getSignedResumeUrl()` = `{webhookWaitingBaseUrl}/{executionId}/{nodeId}?signature={HMAC-SHA256 hex}`, signature calculée sur `pathname + search` uniquement (pas l'hôte). Brut ≈ 120 car. → **encodage base64url** du nodeId (UUID → 22 car.) et de la signature (32 octets → 43 car.) : `n8nw:{execId base36}:{nodeId}:{choix}:{sig}` ≈ 80 car. Le choix passe dans le body du POST (pas dans l'URL signée). n8n ne traite le node en « send and wait » (validation HMAC) que si `parameters.operation === 'sendAndWait'` ; le webhook du node doit avoir `path: '={{ $nodeId }}'`, `restartWebhook: true`. Base du chemin reconstruite par le routeur depuis `N8N_ENDPOINT_WEBHOOK_WAIT` (défaut `webhook-waiting`), POST sur l'URL de l'instance. |
| S2 | Un `webhook()` renvoyant `workflowData: undefined` laisse-t-il l'exécution en attente ? | ✅ `executeWebhook` répond (`webhookResponse`) et retourne avant toute exécution ; les modifications (`waitTill`, node désactivé) ne sont qu'en mémoire → l'exécution reste `waiting` en base. |
| S3 | Les sorties dynamiques par expression fonctionnent-elles sur un trigger ? | ✅ `getNodeOutputs` évalue l'expression pour tout node ; `executeTriggerNode` renvoie `inputData.main` (hors mode manuel) → `emit([[…], […]])` alimente chaque sortie. |

## 11. Tests

- **vitest** (dépendance de dev).
- Unitaires : dispatch raw-first sur fixtures de paquets Gateway, snapshots d'ancien état, `changes`, événements dérivés, filtres ; routeur (sélection du propriétaire, priorités, mode test) ; parsing des templates `custom_id` ; machine d'état d'ACK (course defer automatique / réponse du workflow) ; encodage / décodage `n8nw` ; aplatissement `fields` / `options` ; builders (snapshots UI → payload, erreurs de validation) ; pagination avec faux REST ; mapping des erreurs.
- Cycle de vie de connexion (grâce, baux, codes fatals) avec un faux client émettant des paquets.
- End-to-end manuel : instance `npm run dev` + bot de test sur un serveur de test (spikes S1-S3, scénarios de chaque phase).
- `npm run lint` et `npm run build` sans erreur ; TypeScript strict, zéro `any`.

## 12. Roadmap

Chaque phase a son propre plan d'implémentation.

| Phase | Contenu | Terminé quand |
|---|---|---|
| **1. Fondation** | Package (`strict: false`, discord.js 14.27.0, suppression des exemples), credential, registre + connexion (§4), Discord Bot Trigger complet (§5), vitest | Un workflow par catégorie d'événement reçoit ses événements via **une seule** connexion ; codes fatals affichés à l'activation ; tests verts |
| **2. Messages & interactions** | Node Discord Bot (routeur, erreurs, locators, pagination), ressources Message / Interaction / Bot / Utility, builders message + modal, Interaction Trigger (routage, ACK, store), Send and Wait | Scénario « Oui / Non » fonctionnel dans les deux modèles (A et B) ; message CV2 complet construit en UI et en JSON |
| **3. Commandes** | Builder de commande, auto-enregistrement, ressource Command, autocomplete, modals depuis commandes | Une commande slash avec sous-commandes et autocomplete est enregistrée et routée sans autre configuration |
| **4. Couverture REST complète** | Toutes les ressources restantes de l'inventaire §10 | Chaque opération de l'inventaire est disponible et testée |
| **5. Voix (optionnel)** | `@discordjs/voice` : join / leave / play / record, DAVE | Lecture d'un fichier audio dans un salon vocal depuis un workflow |
