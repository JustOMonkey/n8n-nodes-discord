# Inventaire complet discord.js 14.27.0 → n8n

> Recherche effectuée le 2026-10-01 en extrayant directement les typings des paquets installés
> (pas de mémoire / pas de doc tierce). Sert de **roadmap maître** : chaque ligne est une
> fonctionnalité candidate pour les nodes n8n.

## Versions analysées

| Paquet | Version | Rôle |
|---|---|---|
| `discord.js` | 14.27.0 (latest) | Client Gateway + managers + ré-exporte tout le reste |
| `@discordjs/rest` | 2.6.3 | Client REST + rate limits (ré-exporté : `REST`) |
| `@discordjs/ws` | 1.2.3 | WebSocket Gateway / sharding interne |
| `@discordjs/builders` | 1.14.1 | Builders composants V1/V2, modals, commandes (ré-exportés) |
| `@discordjs/formatters` | 0.6.2 | Mentions, timestamps, markdown (ré-exportés) |
| `discord-api-types` | 0.38.56 | Types + `Routes` (125 routes REST) (ré-exporté) |
| `@discordjs/voice` | 0.19.2 | Voix (optionnel, dépendances natives + DAVE/E2EE) |

**Conclusion : une seule dépendance `discord.js` couvre 100 % du code Discord hors voix**
(`REST`, `Routes`, tous les builders et formatters sont ré-exportés par `discord.js`).

---

## 0. Constats n8n qui pilotent l'architecture

1. **Mode `strict` interdit discord.js.** `package.json > n8n.strict: true` active les règles
   `no-runtime-dependencies`, `no-restricted-imports` (seuls `lodash`, `moment`, `luxon`, `zod`,
   `crypto`, `p-limit`… autorisés) et `no-restricted-globals` (`setTimeout`, `setInterval`,
   `process`…). → Il faut `strict: false` + `configWithoutCloudSupport`
   (`n8n-node cloud-support disable`). **Conséquence : package self-hosted uniquement, jamais
   vérifié / disponible sur n8n Cloud.**
2. **Les triggers tournent dans le process main** (le leader en multi-main). En **queue mode**,
   les nodes d'action tournent dans des **workers** → pas d'accès au client Gateway vivant.
   Les actions doivent donc passer par REST (fonctionne partout) ; les opérations
   « Gateway-only » (présence, voix, request members op 8…) nécessitent un traitement spécial.
3. **`ITriggerFunctions.emit(data, responsePromise?, donePromise?)`** existe (n8n-workflow 2.16).
   Combiné à **`IExecuteFunctions.sendResponse()`**, un node d'action peut renvoyer une réponse
   au trigger qui a démarré l'exécution (mécanisme utilisé par « Respond to Webhook », relayé
   main↔worker en queue mode — **à valider par un spike**). Permet de répondre à une interaction
   Discord depuis le workflow (modal, update…) dans la limite des 3 s.
4. **Interactions : ACK obligatoire en < 3 s**, token valide 15 min. Un modal ne peut être
   affiché **qu'en réponse initiale** (pas après un defer).
5. **Une seule connexion Gateway par token** : Discord limite les IDENTIFY (1000 / 24 h,
   `max_concurrency`) et plusieurs sessions sur un même token reçoivent chacune tous les
   événements (doublons, double-ACK d'interaction → erreur « already acknowledged »).
6. **Le pattern Twitch (registre statique par credential) est la bonne base**, avec des
   améliorations : clé = hash du token (et non l'ID de credential), registre ancré sur
   `globalThis` via `Symbol.for()` (survit au rechargement de module / doublons de require),
   dispatch par type d'événement, un seul ACK par interaction, reconnexion gérée par
   discord.js (resume + backoff natifs de `@discordjs/ws`).

---

## 1. Connexion Gateway (options client)

| Option | Usage n8n |
|---|---|
| `intents` (23 bits) | Calculés automatiquement (tous non-privilégiés + privilégiés cochés dans le credential) |
| Intents privilégiés | `GuildMembers`, `GuildPresences`, `MessageContent` → toggles dans le credential |
| `partials` | `User`, `Channel`, `GuildMember`, `Message`, `Reaction`, `GuildScheduledEvent`, `ThreadMember`, `SoundboardSound`, `Poll`, `PollAnswer` → activés pour recevoir les événements sur objets non cachés (réactions sur vieux messages, DM…) |
| `presence` | Statut/activité initial(e) du bot |
| `shards: 'auto'` | Sharding interne automatique (> 2 500 serveurs) |
| `makeCache` / `sweepers` | Limiter la mémoire dans n8n (messages, membres, présences) |
| `allowedMentions` / `failIfNotExists` / `enforceNonce` | Valeurs par défaut globales |
| `rest` (`RESTOptions`) | Timeout, retries, version API, proxy éventuel |
| `closeTimeout`, `waitGuildTimeout` | Tuning démarrage/arrêt |

Événements de cycle de vie (utiles pour un output « status » ou des logs) :
`clientReady`, `shardReady`, `shardResume`, `shardReconnecting`, `shardDisconnect`,
`shardError`, `invalidated`, `error`, `warn`, `debug`, `cacheSweep`, `raw`.

---

## 2. Triggers — tous les événements Gateway

87 événements `ClientEvents` + 6 événements bruts non gérés par discord.js (accessibles via `raw`).
★ = intent privilégié.

### Messages
| Événement discord.js | Gateway | Intent(s) |
|---|---|---|
| `messageCreate` | MESSAGE_CREATE | GuildMessages / DirectMessages (+ ★MessageContent pour le contenu) |
| `messageUpdate` (old, new) | MESSAGE_UPDATE | GuildMessages / DirectMessages |
| `messageDelete` | MESSAGE_DELETE | GuildMessages / DirectMessages |
| `messageDeleteBulk` | MESSAGE_DELETE_BULK | GuildMessages |
| `messageReactionAdd` (+ burst/super-réaction, type) | MESSAGE_REACTION_ADD | GuildMessageReactions / DirectMessageReactions |
| `messageReactionRemove` | MESSAGE_REACTION_REMOVE | idem |
| `messageReactionRemoveAll` | MESSAGE_REACTION_REMOVE_ALL | idem |
| `messageReactionRemoveEmoji` | MESSAGE_REACTION_REMOVE_EMOJI | idem |
| `messagePollVoteAdd` | MESSAGE_POLL_VOTE_ADD | GuildMessagePolls / DirectMessagePolls |
| `messagePollVoteRemove` | MESSAGE_POLL_VOTE_REMOVE | idem |
| `typingStart` | TYPING_START | GuildMessageTyping / DirectMessageTyping |
| `channelPinsUpdate` | CHANNEL_PINS_UPDATE | Guilds / DirectMessages |

### Membres & utilisateurs
| Événement discord.js | Gateway | Intent(s) |
|---|---|---|
| `guildMemberAdd` | GUILD_MEMBER_ADD | ★GuildMembers |
| `guildMemberUpdate` (rôles, pseudo, timeout, boost, avatar, flags, pending/onboarding) | GUILD_MEMBER_UPDATE | ★GuildMembers |
| `guildMemberRemove` (départ / kick) | GUILD_MEMBER_REMOVE | ★GuildMembers |
| `guildMemberAvailable` | (GUILD_CREATE) | ★GuildMembers |
| `guildMembersChunk` | GUILD_MEMBERS_CHUNK | réponse à « request members » |
| `presenceUpdate` (statut, activités, client) | PRESENCE_UPDATE | ★GuildPresences |
| `userUpdate` | USER_UPDATE | — |

### Serveur (guild)
| Événement discord.js | Gateway | Intent(s) |
|---|---|---|
| `guildCreate` (bot ajouté) / `guildDelete` (retiré) | GUILD_CREATE / GUILD_DELETE | Guilds |
| `guildUpdate` | GUILD_UPDATE | Guilds |
| `guildAvailable` / `guildUnavailable` | GUILD_CREATE / DELETE (outage) | Guilds |
| `guildBanAdd` / `guildBanRemove` | GUILD_BAN_ADD / REMOVE | GuildModeration |
| `guildAuditLogEntryCreate` (69 types d'actions) | GUILD_AUDIT_LOG_ENTRY_CREATE | GuildModeration (+ permission View Audit Log) |
| `guildIntegrationsUpdate` | GUILD_INTEGRATIONS_UPDATE | GuildIntegrations |
| *(raw)* `INTEGRATION_CREATE / UPDATE / DELETE` | — | GuildIntegrations |

### Rôles
| Événement discord.js | Gateway | Intent(s) |
|---|---|---|
| `roleCreate` / `roleUpdate` / `roleDelete` | GUILD_ROLE_* | Guilds |

### Salons & threads
| Événement discord.js | Gateway | Intent(s) |
|---|---|---|
| `channelCreate` / `channelUpdate` / `channelDelete` | CHANNEL_* | Guilds |
| `threadCreate` (+ `newlyCreated`) / `threadUpdate` / `threadDelete` | THREAD_* | Guilds |
| `threadListSync` | THREAD_LIST_SYNC | Guilds |
| `threadMemberUpdate` | THREAD_MEMBER_UPDATE | Guilds |
| `threadMembersUpdate` (ajouts / retraits) | THREAD_MEMBERS_UPDATE | ★GuildMembers |
| `webhooksUpdate` | WEBHOOKS_UPDATE | GuildWebhooks |
| *(raw)* `CHANNEL_INFO` | réponse à request channel info | — |

### Vocal & stage
| Événement discord.js | Gateway | Intent(s) |
|---|---|---|
| `voiceStateUpdate` (join / leave / move / mute / deaf / stream / video / suppress) | VOICE_STATE_UPDATE | GuildVoiceStates |
| `voiceChannelEffectSend` (emoji / son soundboard) | VOICE_CHANNEL_EFFECT_SEND | GuildVoiceStates |
| `voiceServerUpdate` | VOICE_SERVER_UPDATE | — |
| *(raw)* `VOICE_CHANNEL_STATUS_UPDATE` | — | Guilds |
| *(raw)* `VOICE_CHANNEL_START_TIME_UPDATE` | — | Guilds |
| `stageInstanceCreate` / `Update` / `Delete` | STAGE_INSTANCE_* | Guilds |

### Expressions (emojis, stickers, soundboard)
| Événement discord.js | Gateway | Intent(s) |
|---|---|---|
| `emojiCreate` / `emojiUpdate` / `emojiDelete` | GUILD_EMOJIS_UPDATE | GuildExpressions |
| `stickerCreate` / `stickerUpdate` / `stickerDelete` | GUILD_STICKERS_UPDATE | GuildExpressions |
| `guildSoundboardSoundCreate` / `Update` / `Delete` | GUILD_SOUNDBOARD_SOUND_* | GuildExpressions |
| `guildSoundboardSoundsUpdate` | GUILD_SOUNDBOARD_SOUNDS_UPDATE | GuildExpressions |
| `soundboardSounds` | SOUNDBOARD_SOUNDS | réponse à request soundboard |

### Invitations
| Événement discord.js | Gateway | Intent(s) |
|---|---|---|
| `inviteCreate` / `inviteDelete` | INVITE_* | GuildInvites |

### Événements programmés
| Événement discord.js | Gateway | Intent(s) |
|---|---|---|
| `guildScheduledEventCreate` / `Update` / `Delete` | GUILD_SCHEDULED_EVENT_* | GuildScheduledEvents |
| `guildScheduledEventUserAdd` / `UserRemove` | GUILD_SCHEDULED_EVENT_USER_* | GuildScheduledEvents |

### AutoMod
| Événement discord.js | Gateway | Intent(s) |
|---|---|---|
| `autoModerationRuleCreate` / `Update` / `Delete` | AUTO_MODERATION_RULE_* | AutoModerationConfiguration |
| `autoModerationActionExecution` | AUTO_MODERATION_ACTION_EXECUTION | AutoModerationExecution |

### Application, commandes & monétisation
| Événement discord.js | Gateway | Intent(s) |
|---|---|---|
| `interactionCreate` (voir §4) | INTERACTION_CREATE | — |
| `applicationCommandPermissionsUpdate` | APPLICATION_COMMAND_PERMISSIONS_UPDATE | — |
| `entitlementCreate` / `Update` / `Delete` | ENTITLEMENT_* | — |
| `subscriptionCreate` / `Update` / `Delete` | SUBSCRIPTION_* | — |

### Sortie « événement brut »
Option « Raw Gateway Event » : n'importe quel `GatewayDispatchEvents` (78 types) en JSON API brut,
pour tout ce que discord.js n'expose pas encore.

### Enrichissements proposés sur les payloads
- Sérialiseurs JSON propres par structure (message, membre, salon…) au lieu de `toJSON()` brut
  (ids + noms résolus : guild, channel, author, member, rôles).
- Événements `*Update` : `old`, `new` **et** `changes[]` (liste des champs modifiés) — ex. détecter
  « rôle ajouté », « pseudo changé », « timeout appliqué », « boost ».
- Événements dérivés pratiques (filtrés depuis les événements bruts) :
  `memberRoleAdded`, `memberRoleRemoved`, `memberTimeout`, `memberBoostStart/End`,
  `voiceJoin`, `voiceLeave`, `voiceMove`, `streamStart/End`, `messageMentionsBot`, `dmReceived`.

---

## 3. Filtres du trigger (communs)

Serveur(s), salon(s), catégorie, thread / forum, type de salon, DM uniquement / serveur uniquement,
auteur (utilisateurs / rôles inclus-exclus), ignorer bots / soi-même / webhooks / messages système,
contenu (contient / commence par / regex / préfixe de commande), mention du bot, pièces jointes
présentes, emoji de réaction, type d'action audit log, type d'interaction, `custom_id`
(égal / préfixe / regex / template avec paramètres).

---

## 4. Interactions

### Types reçus
`ChatInputCommand` (slash), `UserContextMenuCommand`, `MessageContextMenuCommand`,
`PrimaryEntryPointCommand` (Activities), `Autocomplete`, `Button`, `StringSelectMenu`,
`UserSelectMenu`, `RoleSelectMenu`, `MentionableSelectMenu`, `ChannelSelectMenu`, `ModalSubmit`.

### Réponses (`InteractionResponseType`)
| Méthode discord.js | Type API | Contrainte |
|---|---|---|
| `reply()` (+ ephemeral, CV2, poll, fichiers) | ChannelMessageWithSource (4) | initiale, < 3 s |
| `deferReply()` | DeferredChannelMessageWithSource (5) | initiale |
| `deferUpdate()` | DeferredMessageUpdate (6) | initiale, composants/modals |
| `update()` | UpdateMessage (7) | initiale, composants/modals |
| `respond()` | ApplicationCommandAutocompleteResult (8) | autocomplete, < 3 s, 25 choix max |
| `showModal()` | Modal (9) | **initiale uniquement** |
| `launchActivity()` | LaunchActivity (12) | Activities |
| `editReply()` / `deleteReply()` / `fetchReply()` | webhook `@original` | 15 min |
| `followUp()` (+ edit / delete follow-up) | webhook | 15 min |
| `sendPremiumRequired()` | déprécié → bouton `Premium` | — |

Données extraites : options de commande résolues (`getString`, `getInteger`, `getNumber`,
`getBoolean`, `getUser`, `getMember`, `getRole`, `getChannel`, `getMentionable`, `getAttachment`,
`getSubcommand`, `getSubcommandGroup`, `getFocused`, `getMessage`), valeurs de selects
(+ objets résolus), champs de modal (`getTextInputValue`, `getStringSelectValues`,
`getSelectedUsers/Members/Channels/Roles/Mentionables`, `getUploadedFiles`, `getRadioGroup`,
`getCheckboxGroup`, `getCheckbox`), `locale`, `guildLocale`, `appPermissions`,
`memberPermissions`, `entitlements`, `authorizingIntegrationOwners`, `context`.

### Patterns de gestion des boutons / selects (le cas « Oui / Non »)
- **Routage par trigger** : un trigger « interaction » avec des sorties par règle sur `custom_id`
  (comme un Switch) → sortie « Oui », sortie « Non », sortie fallback. Stateless, marche en queue mode.
- **custom_id paramétré** : `ticket:close:{ticketId}` → `$json.params.ticketId` (100 caractères max).
- **Send & Wait** : envoi du message puis mise en pause de l'exécution jusqu'au clic (voir design).
- Collectors discord.js (`awaitMessageComponent`, `awaitModalSubmit`, `awaitReactions`,
  `awaitMessages`, `createMessageComponentCollector`…) : attente en mémoire, uniquement dans le
  process du Gateway.

### Alternative au Gateway pour les interactions
« Interactions Endpoint URL » (HTTP) : Discord POST sur un webhook n8n signé Ed25519 ; la réponse
HTTP synchrone fait l'ACK. Incompatible avec la réception des interactions via Gateway
(Discord les envoie à l'un OU l'autre).

---

## 5. Messages — toutes les options d'envoi

`MessageCreateOptions` complet :
- `content` (2 000 car.), `tts`, `nonce` + `enforceNonce` (anti-doublon)
- `embeds` (10 max) : titre, description, URL, couleur, timestamp, auteur (nom / icône / URL),
  footer (texte / icône), image, thumbnail, fields (25, inline)
- `components` : V1 (5 action rows) **ou** V2 (flag `IsComponentsV2`, jusqu'à 40 composants,
  exclusif avec `content` / `embeds`)
- `files` (`AttachmentBuilder`) : nom, description (alt text), titre, spoiler, depuis binaire n8n /
  URL / buffer ; **message vocal** (`IsVoiceMessage` + `duration` + `waveform`)
- `attachments` (édition : garder / retirer des pièces jointes existantes)
- `poll` : question (texte), réponses (texte + emoji, 10 max), durée (h, 32 j max),
  `allowMultiselect`, `layoutType`
- `reply` : `messageReference`, `failIfNotExists`
- `forward` : transférer un message (référence de type Forward)
- `stickers` (3 max)
- `allowedMentions` : parse (users / roles / everyone), listes users / roles, `repliedUser`
- `flags` : `SuppressEmbeds`, `SuppressNotifications` (@silent), `IsComponentsV2`,
  `IsVoiceMessage`, `Ephemeral` (interactions)
- `sharedClientTheme` (nouveau : thème partagé)
- Webhooks en plus : `username`, `avatarURL`, `threadId`, `threadName` (création de post forum),
  `appliedTags`, `withComponents` (composants interactifs sur webhook appartenant à l'app)
- Forum / media : création de post = thread + premier message + tags

---

## 6. Composants V1 (Action Rows)

| Composant | Détails |
|---|---|
| `ActionRow` | 5 max / message, 5 boutons ou 1 select par row |
| `Button` | styles Primary, Secondary, Success, Danger, **Link** (URL), **Premium** (SKU) ; label, emoji, disabled, `custom_id` |
| `StringSelect` | options (25) : label, value, description, emoji, default ; min / max values, placeholder, disabled |
| `UserSelect` / `RoleSelect` / `MentionableSelect` / `ChannelSelect` | `default_values`, filtre `channel_types`, min / max |

## 7. Composants V2 (flag `IsComponentsV2`)

| Composant | Builder | Contenu |
|---|---|---|
| `Container` (17) | `ContainerBuilder` | couleur d'accent, spoiler, enfants |
| `Section` (9) | `SectionBuilder` | 1–3 TextDisplay + accessoire (Button **ou** Thumbnail) |
| `TextDisplay` (10) | `TextDisplayBuilder` | markdown |
| `Thumbnail` (11) | `ThumbnailBuilder` | média, description, spoiler |
| `MediaGallery` (12) | `MediaGalleryBuilder` / `…ItemBuilder` | 1–10 médias, description, spoiler |
| `File` (13) | `FileBuilder` | `attachment://nom`, spoiler |
| `Separator` (14) | `SeparatorBuilder` | divider on/off, spacing small / large |
| `ActionRow` | idem V1 | boutons / selects dans le layout |
| `ContentInventoryEntry` (16) | — | réservé Discord (lecture seule) |

## 8. Modals

`ModalBuilder` (titre, `custom_id`) contenant :
| Composant | Builder |
|---|---|
| `Label` (18) : titre + description enveloppant un champ | `LabelBuilder` |
| `TextInput` (4) : short / paragraph, min / max length, placeholder, value, required | `TextInputBuilder` |
| String / User / Role / Mentionable / Channel select **dans un modal** | builders select |
| `FileUpload` (19) : min / max fichiers, required | `FileUploadBuilder` |
| `RadioGroup` (21) + options | `RadioGroupBuilder` / `RadioGroupOptionBuilder` |
| `CheckboxGroup` (22) + options | `CheckboxGroupBuilder` / `CheckboxGroupOptionBuilder` |
| `Checkbox` (23) | `CheckboxBuilder` |
| `TextDisplay` (10) | texte informatif |

---

## 9. Commandes d'application

- Types : Slash (`ChatInput`), menu contextuel User, menu contextuel Message, `PrimaryEntryPoint`.
- Options : `Subcommand`, `SubcommandGroup`, `String`, `Integer`, `Number`, `Boolean`, `User`,
  `Channel` (+ `channel_types`), `Role`, `Mentionable`, `Attachment` ; `required`, `choices` (25),
  `autocomplete`, min / max value, min / max length.
- Métadonnées : localisations nom / description, `default_member_permissions`, `nsfw`,
  `integration_types` (GuildInstall / UserInstall), `contexts` (Guild / BotDM / PrivateChannel),
  handler (entry point).
- Portée : globale ou serveur ; CRUD + bulk overwrite (`set`).
- Permissions de commande (`ApplicationCommandPermissionsManager`) : lecture avec token bot,
  **écriture uniquement avec un Bearer OAuth2** (limitation Discord).
- Idée clé n8n : **le trigger de commande enregistre lui-même sa commande** à l'activation
  (upsert) et la retire optionnellement à la désactivation.

---

## 10. Node d'action — ressources et opérations (REST, fonctionne partout)

### Message
Envoyer (salon / DM / thread / webhook), répondre, transférer (forward), modifier, supprimer,
suppression en masse (2–100, < 14 jours), récupérer, lister (before / after / around, pagination),
**rechercher dans un serveur** (`guildMessagesSearch`), crossposter (annonces), épingler,
désépingler, lister les épinglés (`fetchPins` paginé), réagir, retirer réaction (soi / utilisateur /
emoji / toutes), lister les utilisateurs d'une réaction (normale / burst), masquer les embeds,
retirer les pièces jointes, démarrer un thread depuis le message, terminer un sondage, lister les
votants d'une réponse, envoyer « en train d'écrire », récupérer le message référencé.

### Salon (channel)
Créer (texte, vocal, catégorie, annonces, stage, forum, media), récupérer, lister (serveur),
modifier (nom, topic, NSFW, slowmode, bitrate, user limit, région RTC, qualité vidéo, parent,
position, auto-archive par défaut, slowmode threads, tags forum, emoji de réaction par défaut,
ordre de tri, layout forum, flags), supprimer, cloner, repositionner (un / plusieurs),
synchroniser les permissions avec la catégorie, **permission overwrites** (lister / définir /
créer / modifier / supprimer), calculer les permissions d'un membre, suivre un salon d'annonces
(follower), créer / lister les invitations, créer / lister les webhooks, **statut du salon vocal**
(`channelVoiceStatus`), envoyer un son soundboard.

### Thread & forum
Créer (public / privé / annonce / depuis un message), créer un post forum / media (tags + premier
message), récupérer, lister actifs (serveur / salon), lister archivés (publics / privés / rejoints),
modifier (nom, archivé, verrouillé, invitable, auto-archive, slowmode, tags appliqués), supprimer,
rejoindre, quitter, ajouter / retirer / lister / récupérer un membre, épingler un post, récupérer
le message initial, récupérer le créateur.

### Serveur (guild)
Récupérer, lister (serveurs du bot), aperçu (preview), modifier (nom, icône, bannière, splash,
discovery splash, salon AFK + timeout, salon système + flags, salon règles, salon mises à jour
publiques, salon alertes sécurité, niveau de vérification, filtre contenu explicite, notifications
par défaut, langue, barre de progression boost, niveau MFA), quitter, supprimer (propriétaire),
**suspendre les invitations / DM** (incident actions), **journal d'audit** (filtres utilisateur /
type d'action / before / after / limit), intégrations (lister / supprimer), URL vanity, widget
(récupérer / réglages / modifier / image), régions vocales, **onboarding** (lire / modifier),
**écran de bienvenue** (lire / modifier), **prune** (estimation + exécution, jours, rôles),
**templates** (créer / lister / synchroniser / modifier / supprimer / créer un serveur depuis).

### Membre
Récupérer, lister (pagination), rechercher (par nom), récupérer le bot, modifier (pseudo, rôles,
mute, deaf, déplacer en vocal, timeout, flags), modifier le profil serveur du bot (pseudo, avatar,
bannière, bio), ajouter / retirer / définir des rôles, expulser, bannir (suppression messages en
secondes), **ban en masse** (200 max), débannir, lister / récupérer les bans, timeout / retirer
timeout, déconnecter du vocal, ajouter un membre via token OAuth2, vérification d'adhésion
(`guildMemberVerification`), créer un DM, URLs avatar / bannière / décoration.

### Rôle
Créer, récupérer, lister, modifier (nom, **couleurs dégradé / holographiques** via `setColors`,
hoist, icône, emoji unicode, mentionnable, permissions), supprimer, repositionner,
**nombre de membres par rôle** (`fetchMemberCounts`), rôle du bot, comparer les positions.

### Utilisateur
Récupérer, flags, créer / fermer un DM, envoyer un DM, URLs (avatar, bannière, décoration,
badge de tag de serveur), **profil du bot** (nom, avatar, bannière).

### Emojis, stickers, soundboard
- Emoji serveur : créer, récupérer, lister, modifier (nom, rôles), supprimer, auteur.
- **Emoji d'application** : créer, récupérer, lister, modifier, supprimer.
- Sticker : créer, récupérer, lister, modifier, supprimer, packs (liste / détail).
- Soundboard : sons serveur (CRUD), sons par défaut, jouer un son dans un vocal.

### Webhook
Créer, récupérer, lister (salon / serveur), modifier, supprimer, exécuter (username / avatar /
thread / création de post forum / tags / composants), modifier / supprimer / récupérer un message
de webhook, **exécution via URL sans bot** (`WebhookClient`), compat Slack / GitHub.

### Invitation
Créer (durée, usages, temporaire, unique, cible stream / activité), récupérer (compteurs,
expiration, événement programmé), lister (serveur / salon), supprimer, utilisateurs cibles
(`inviteTargetUsers`).

### Événement programmé
Créer (stage / vocal / externe, récurrence), récupérer, lister, modifier, supprimer, démarrer /
terminer / annuler, lister les inscrits, URL d'invitation.

### Stage
Créer / récupérer / modifier / supprimer une instance, demander la parole, suppress.

### AutoMod
Règles : créer, récupérer, lister, modifier, supprimer — triggers `Keyword`, `Spam`,
`KeywordPreset`, `MentionSpam`, `MemberProfile` ; actions `BlockMessage`, `SendAlertMessage`,
`Timeout`, `BlockMemberInteraction` ; allow list, regex, rôles / salons exemptés.

### Commandes d'application (voir §9)
CRUD global / serveur, bulk overwrite, permissions.

### Réponse à interaction (via token, fonctionne en queue mode)
Répondre, différer, mettre à jour le message, modifier / supprimer / récupérer la réponse,
follow-up (envoyer / modifier / supprimer), autocomplete, modal (voir contrainte 3 s),
lancer une activité.

### Application & monétisation
Infos de l'application, modifier (description, icône, cover, flags, install params, tags,
interactions endpoint URL, URL de vérification role connection), métadonnées role connection
(lire / modifier), instance d'activité, **SKUs**, **entitlements** (lister avec filtres,
récupérer, créer / supprimer un test, consommer), **abonnements SKU** (lister / récupérer).

### Utilitaires (sans appel API)
Mentions (user / rôle / salon / slash command), timestamps (`t T d D f F R`), liens message /
salon, markdown (gras, italique, souligné, barré, spoiler, code, bloc de code, citation, titre,
sous-texte, liste, lien masqué), échappement markdown, décodage de snowflake (date de création),
calcul de bitfield de permissions, URLs CDN (avatar, icône, bannière, emoji, sticker).

---

## 11. Opérations « Gateway-only » (nécessitent la connexion vivante)

| Opération | Méthode |
|---|---|
| Présence : statut (online / idle / dnd / invisible), activités (Playing / Streaming + URL / Listening / Watching / Competing / **Custom status** via `state`), AFK | `client.user.setPresence()` |
| Demander les membres d'un serveur (op 8, avec présences, par requête / IDs) | `guild.members.fetch()` sans REST |
| Demander les sons soundboard (op 31) | `guildManager.fetchSoundboardSounds()` |
| Collectors en mémoire (send & wait court) | `awaitMessageComponent` etc. |
| Voix (voir §12) | `@discordjs/voice` |
| Ping / uptime / statut de connexion / guilds en cache | `client.ws.ping`, `client.uptime` |

---

## 12. Voix (`@discordjs/voice` 0.19.2) — sous-projet optionnel

Rejoindre / quitter un salon (self mute / deaf), lire un audio (URL / fichier / binaire n8n via
ffmpeg), pause / reprise / stop, volume, file d'attente, enregistrer / recevoir l'audio par
utilisateur (streams Opus), détection de parole. **DAVE (E2EE voix) obligatoire** → dépendance
native `@snazzah/davey` + opus + ffmpeg sur la machine n8n. Coût d'installation élevé.

---

## 13. Hors scope / non faisable avec un token bot

- Endpoints OAuth2 Bearer (connexions utilisateur, `users/@me/guilds` côté user, écriture des
  permissions de commandes) — sauf « ajouter un membre » qui prend un token OAuth2 en entrée.
- Endpoints « application identities » / Social SDK (`applicationUserIdentityProfile`…).
- `ShardingManager` multi-process (inutile : sharding interne dans un seul process suffit).
- Création de serveurs par un bot (fortement restreinte par Discord).
- Self-bots / comptes utilisateurs (interdit par les ToS).
