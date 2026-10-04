# Trigger par catégories et démarrage du bot

Spec de refonte du **Discord Bot Trigger** de `@justonemonkey/n8n-nodes-discord` (discord.js 14.27, n8n auto-hébergé). Elle modifie la phase 1 (catalogue d'événements, §5 de la spec maître `2026-10-01-discord-bot-nodes-design.md`) et ne touche ni au node d'action, ni au routage des interactions, ni aux commandes (phases 2 et 3). La phase 4b (plan `docs/superpowers/plans/2026-10-04-phase-4b-channels-threads-invites-webhooks.md`) est en pause jusqu'à la fin de ce chantier.

## 1. Constat et objectif

Aujourd'hui le trigger propose **101 événements dans une seule liste triée**, préfixés « Message: », « Member: »… Trois défauts :

1. **Pas de catégories** comme dans le node d'action (Resource → Operation).
2. **On ne sait pas ce qui est un vrai événement Discord.** Discord envoie 79 types de paquets Gateway (`GatewayDispatchEvents`). Sur les 101 entrées : 72 sont un paquet pour un événement, 6 sont des sous-types d'`INTERACTION_CREATE` (boutons, menus, modals, commandes), 21 sont calculées par le package (rôle ajouté, mise en sourdine, rejoint un vocal, emoji créé, serveur de nouveau disponible…), 2 ne sont pas des paquets (« Connection Status Changed », « Raw »). Rien ne le dit à l'utilisateur. (Ces nombres sont vérifiés par un test, §7.)
3. **Le démarrage du bot est opaque.** Le bot est en ligne tant qu'au moins un workflow actif contient un Discord Bot Trigger, quel que soit l'événement. Rien n'indique quel trigger « allume » le bot, et le seul candidat (« Connection Status Changed ») n'est pas un événement Discord.

**Terminé quand** :
1. le trigger propose **Category** puis **Event**, avec les catégories de la page officielle « Receive events » de Discord (<https://docs.discord.com/developers/events/gateway-events#receive-events>) ;
2. chaque événement est étiqueté : un événement officiel porte le nom du paquet Gateway ; les autres portent le suffixe **« (derived) »** et une description qui dit comment ils sont calculés ;
3. le trigger **Bot → Ready** existe et met le bot en ligne ; « Connection Status Changed » disparaît ;
4. `npm test`, `npm run lint` et `npm run build` passent ; la liste des événements est documentée dans le README.

**Hors périmètre** : refonte des filtres, des options et de la sortie ; nouveaux événements dérivés ; changement des identifiants d'événements existants (hors `connectionStatus`) ; node d'action.

## 2. Décisions

| Sujet | Décision |
|---|---|
| Structure | Un seul node, deux listes : **Category** (`category`) puis **Event** (`event`). Même principe que **Resource** / **Operation** du node d'action. |
| Catégories | Celles de la doc Discord (§3). Membres et rôles restent sous **Guild** comme dans la doc. |
| Libellés | Le préfixe « Catégorie: » disparaît des noms d'événements (la catégorie est déjà choisie). Les événements calculés finissent par « (derived) ». |
| Identifiants | Inchangés (`messageCreate`, `guildMemberAdd`…), sauf `connectionStatus` (supprimé). Aucune migration : le package n'est pas encore diffusé. |
| Démarrage | Nouveaux événements **Bot → Ready**, **Resumed**, etc. (§4). N'importe quel trigger actif garde le bot en ligne ; Bot → Ready en est la façon explicite et documentée. |
| Paquets sans événement | Les paquets Gateway qui n'ont pas d'entrée (`CHANNEL_INFO`, `RATE_LIMITED`) en reçoivent une : le trigger couvre alors tous les paquets de `GatewayDispatchEvents`. « Raw » reste pour les paquets futurs. |
| Nom des catégories | Libellés de la doc Discord, sauf **Guild**, affiché **Server** pour rester cohérent avec le node d'action. L'identifiant interne reste `guild`. |

## 3. Catégories et événements

Légende : **G** = événement officiel (un paquet Gateway), **D** = calculé (« (derived) »). Les identifiants sont ceux du catalogue actuel ; les événements nouveaux sont en gras.

| Catégorie (`category`) | Événements |
|---|---|
| **Bot** (`bot`) | G **Ready** (`botReady`, `READY`), G **Resumed** (`botResumed`, `RESUMED`), D **Reconnecting** (`botReconnecting`), D **Disconnected** (`botDisconnected`), D **Invalid Session** (`botInvalidSession`), D **Error** (`botError`), G **Rate Limited** (`rateLimited`, `RATE_LIMITED`), **Raw Gateway Event** (`raw`) |
| **Application Command** (`applicationCommand`) | G Permissions Updated (`applicationCommandPermissionsUpdate`) |
| **Auto Moderation** (`autoModeration`) | G Rule Created / Updated / Deleted, G Action Executed |
| **Channel** (`channel`) | G Created, Updated, Deleted, Pins Updated (`channelPinsUpdate`, déplacé depuis Message), G **Info** (`channelInfo`, `CHANNEL_INFO`) |
| **Entitlement** (`entitlement`) | G Created / Updated / Deleted |
| **Guild** (`guild`, affiché Server) | G Bot Added (`guildCreate`), Updated, Bot Removed (`guildDelete`), D Available Again, D Unavailable ; G Audit Log Entry Created, Member Banned, Member Unbanned, Integrations Updated, Members Chunk Received ; G Member Joined, Updated, Left ; D Member Role Added, Role Removed, Timed Out, Started Boosting, Stopped Boosting, Nickname Changed ; G Role Created / Updated / Deleted ; D Emoji Created / Updated / Deleted, D Sticker Created / Updated / Deleted |
| **Guild Scheduled Event** (`guildScheduledEvent`) | G Created / Updated / Deleted, User Subscribed, User Unsubscribed |
| **Guild Soundboard** (`guildSoundboard`) | G Sound Created / Updated / Deleted, Sounds Updated, Sounds Received |
| **Integration** (`integration`) | G Created / Updated / Deleted |
| **Interaction** (`interaction`) | Button Clicked, Select Menu Used, Modal Submitted, Slash Command, User Context Command, Message Context Command. Tous viennent du paquet `INTERACTION_CREATE` ; ils sont distincts car leur configuration (routage, acquittement, commande) diffère. Ni G ni D : l'étiquette est « (interaction) ». |
| **Invite** (`invite`) | G Created / Deleted |
| **Message** (`message`) | G Created, Updated, Deleted, Bulk Deleted, Reaction Added, Reaction Removed, All Reactions Removed, Emoji Reactions Removed, Poll Vote Added, Poll Vote Removed ; D Bot Mentioned, Direct Message Received |
| **Presence** (`presence`) | G Presence Updated |
| **Stage Instance** (`stageInstance`) | G Started (`stageInstanceCreate`), Updated, Ended (`stageInstanceDelete`) |
| **Subscription** (`subscription`) | G Created / Updated / Deleted |
| **Thread** (`thread`) | G Created, Updated, Deleted, List Synced, Bot Membership Updated, Members Updated |
| **Typing** (`typing`) | G Typing Started |
| **User** (`user`) | G Profile Updated (`userUpdate`, déplacé depuis Bot) |
| **Voice** (`voice`) | G State Updated, Server Updated, Channel Effect Sent, Channel Status Updated, Channel Start Time Updated ; D Member Joined Channel, Member Left Channel, Member Moved Channel, Stream Started, Stream Ended |
| **Webhooks** (`webhooks`) | G Webhooks Updated (`webhooksUpdate`) |

Total : 101 − 1 (`connectionStatus`) + 8 nouveaux (`botReady`, `botResumed`, `botReconnecting`, `botDisconnected`, `botInvalidSession`, `botError`, `rateLimited`, `channelInfo`) = **108 entrées**. Les entrées « Raw » et « Interaction » ne se comptent ni comme G ni comme D.

Les noms de catégories de la doc Discord ne couvrent pas tout : « Hello » et « Reconnect » / « Invalid Session » sont des codes de la connexion, pas des paquets `DISPATCH` ; ils sont représentés par les événements D de la catégorie Bot.

## 4. Démarrage du bot

### 4.1 Comportement actuel (inchangé)

La connexion est partagée par jeton (`DiscordConnectionRegistry`). Le premier abonné déclenche `login()` ; `subscribe()` attend l'état `ready` (30 s) pour que les erreurs paraissent à l'activation ; le dernier abonné parti, la connexion est fermée après 30 s. Les actions REST n'ont pas besoin du bot en ligne.

### 4.2 Événements de la catégorie Bot

| Événement | Quand | Source |
|---|---|---|
| **Ready** | Le bot est connecté et prêt : au démarrage du workflow, puis à chaque nouvel `READY` après une reconnexion complète | paquet `READY` ; à l'abonnement d'un workflow sur une connexion déjà prête, un événement est émis une fois |
| **Resumed** | La session reprend après une coupure courte | paquet `RESUMED` |
| **Reconnecting** | Discord demande de se reconnecter ou la connexion est perdue (D) | événements shard de discord.js |
| **Disconnected** | La connexion est fermée (D) | idem |
| **Invalid Session** | La session est invalidée (D) | idem |
| **Error** | Erreur de connexion à l'exécution (D) | idem |

- Les anciens statuts `warning` ne deviennent pas un événement : ils restent dans les logs.
- Bot → Ready est la manière documentée de dire « ce workflow garde le bot en ligne » : un workflow `Discord Bot Trigger (Bot → Ready) → Bot → Set Presence` est le montage de base.
- Les erreurs de connexion fatales (4004 jeton, 4013 / 4014 intents) échouent toujours à l'activation, avec le même message qu'aujourd'hui.
- Le filtre `connectionStatuses` disparaît avec l'événement qu'il filtrait.

### 4.3 Décision à relire

Un Bot → Ready qui part à chaque activation de workflow peut surprendre (une sauvegarde du workflow suffit). Il part **une fois par abonnement**, jamais plus ; c'est le comportement le plus simple à expliquer (« le bot est en ligne »). Si l'on préfère n'émettre que sur un vrai `READY`, c'est un choix à inverser ici avant le plan.

## 5. Interface n8n

- Nouveau paramètre `category` (type `options`, `noDataExpression: true`) placé avant `event`, valeur par défaut `message`.
- `event` devient **un paramètre par catégorie** : même nom `event`, même type `options`, chacun avec `displayOptions.show.category = [<catégorie>]` et ses options triées par nom. Les `displayOptions` existants qui lisent `/event` (filtres, intents, notices) continuent de fonctionner sans changement, puisque le nom du paramètre ne change pas.
- Les options d'événement gardent `action` (« On message created ») pour que le panneau des nodes n8n liste chaque événement, regroupé par catégorie quand n8n le permet. Le regroupement par `category` dans le panneau est à vérifier dans n8n (le nom du paramètre qui le pilote est `resource` pour les nodes d'action) ; si besoin, `category` est renommé `resource`, ce qui ne change rien au reste de la spec.
- `subtitle` du node : `={{$parameter["category"]}}: {{$parameter["event"]}}`.
- Le nom du node reste « Discord Bot Trigger » (cf. mémoire de nommage : regroupé avec le node d'action).

## 6. Catalogue

`shared/events/catalog.ts` :

- `EventDefinition` gagne `category: EventCategory` (union des identifiants du §3) et `kind: 'gateway' | 'derived' | 'interaction' | 'connection' | 'raw'`. Le booléen `derived` est remplacé par `kind` (les usages de `derived` sont migrés).
- `displayName` devient le libellé court (« Created », « Role Added (derived) ») ; `category` porte la catégorie. Les libellés « Catégorie: Label » sont supprimés.
- Une table `CATEGORIES` (identifiant, libellé affiché, description) ordonne les catégories ; `eventsInCategory(category)` fournit les options de chaque paramètre `event`.
- Les 8 nouveaux événements sont ajoutés avec leurs intents (aucun pour `botReady` et consorts) et filtres (`guild` pour `channelInfo`, aucun pour les autres).
- `connectionStatus` est supprimé, ainsi que `connectionStatus` dans `FilterKey`, `TriggerFilters.connectionStatuses`, le contexte d'événement et la description (`CONNECTION_STATUS_OPTIONS`).

`shared/connection/DiscordConnection.ts` : l'émission unique `connectionStatus` (ligne ~499) est remplacée par l'émission des événements `botReady`, `botResumed`, `botReconnecting`, `botDisconnected`, `botInvalidSession`, `botError`. Un abonné à `botReady` reçoit un événement à son abonnement quand la connexion est déjà prête (§4.2).

## 7. Tests

- **Catalogue** : 108 entrées, noms uniques ; chaque entrée a une catégorie de `CATEGORIES` ; les entrées d'une même catégorie ont des libellés uniques ; les comptes par `kind` sont figés : 76 `gateway` (72 actuels + `channelInfo`, `rateLimited`, `botReady`, `botResumed`), 25 `derived` (21 actuels + `botReconnecting`, `botDisconnected`, `botInvalidSession`, `botError`), 6 `interaction`, 1 `raw`, soit 108 ; tout type de `GatewayDispatchEvents` est couvert par au moins une entrée, hors une liste d'exceptions explicite et commentée.
- **Description du node** : `category` existe ; il y a un paramètre `event` par catégorie, chacun conditionné par `category` ; aucune option d'événement n'apparaît dans deux paramètres ; tout événement du catalogue est sélectionnable ; les filtres et notices d'intents restent conditionnés par `/event`.
- **Étiquetage** : tout événement `derived` se termine par « (derived) » ; aucun événement `gateway` ne porte ce suffixe.
- **Connexion** : chaque statut produit l'événement `bot*` attendu ; un abonné `botReady` reçoit un événement à l'abonnement quand la connexion est prête, et un seul ; `warning` n'émet rien.
- Les tests actuels du trigger (503 → 630 avec la 4a) ne régressent pas, à l'exception de ceux qui lisent `connectionStatus` ou le nombre 101, qui sont réécrits.

## 8. Documentation

- README : tableau des catégories et de leurs événements, avec la distinction officiel / « (derived) » ; paragraphe « Garder le bot en ligne » (n'importe quel trigger actif ; Bot → Ready pour le faire explicitement).
- `docs/discord-js-14.27-inventory.md` §2 : référence vers cette spec pour les catégories.
- Spec maître §5 : phrase de renvoi (« ≈ 95 entrées groupées par catégorie » devient « voir la spec trigger par catégories »).

## 9. Risques

| Risque | Parade |
|---|---|
| n8n masque les paramètres cachés des workflows enregistrés : un workflow sans `category` perdrait son `event` | Pas de workflow diffusé à préserver (§2). `category` a une valeur par défaut ; le test de description vérifie qu'un `event` existe pour chaque catégorie. |
| Le panneau n8n ne regroupe pas les événements par `category` | Renommer le paramètre `resource` (§5), à vérifier au premier lancement. |
| Une liste Guild longue (≈ 34 entrées) | Membres et rôles pourraient devenir des catégories à part : changement local au catalogue (champ `category`), sans autre impact. |
| `READY` émis à chaque activation (§4.3) | Décision signalée pour relecture avant le plan. |
