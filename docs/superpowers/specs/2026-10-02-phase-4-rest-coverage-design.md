# Phase 4 — Couverture REST complète

Spec de la Phase 4 de `@justonemonkey/n8n-nodes-discord` (discord.js 14.27, n8n auto-hébergé). Elle complète la spec maître (`2026-10-01-discord-bot-nodes-design.md`, §7 et §12) et l'inventaire (`docs/discord-js-14.27-inventory.md`, §10). Elle ne change ni l'architecture du node d'action ni celle du trigger.

## 1. Objectif et périmètre

Rendre disponible, dans le node **Discord Bot**, chaque opération REST de l'inventaire §10 qui n'existe pas encore.

**Déjà faites** (phases 2 et 3) : Message (23 opérations), Bot, Interaction, Command, Utility.

**À faire** : Guild, Member, Role, User, Channel, Thread (et forum), Invite, Webhook, Emoji, Sticker, Soundboard, Scheduled Event, Stage, AutoMod, Poll, Application.

**Terminé quand**, pour chaque sous-phase :
1. chaque opération de son périmètre (§5) est disponible dans le node, avec ses paramètres, sa description et son libellé d'action ;
2. chaque opération a un test avec `FakeRest` qui vérifie la route, la méthode et le corps ;
3. `npm test`, `npm run lint` et `npm run build` passent ;
4. la sous-phase est relue (`/code-review`), corrigée, puis fusionnée localement dans `master`.

Le test manuel de bout en bout avec un vrai bot (une vérification par ressource) reste à la charge de l'utilisateur, comme pour les phases précédentes.

**Hors périmètre** : opérations Gateway-only (déjà dans Bot, inventaire §11), voix (Phase 5), endpoints OAuth2 Bearer et Social SDK, création de serveur par un bot (inventaire §13). « Ajouter un membre » prend un jeton OAuth2 en entrée : il est inclus.

## 2. Décisions

| Sujet | Décision |
|---|---|
| Découpage | 4 sous-phases (4a → 4d), chacune avec son plan, sa revue et sa fusion locale. |
| Architecture | Inchangée : une `ResourceDefinition` par ressource dans `nodes/DiscordBot/resources/<ressource>/`, enregistrée dans `RESOURCES`. |
| Sortie | JSON brut de l'API ; suppressions et actions sans corps → `{ success: true, id }` (ou les identifiants utiles) ; listes → un item par élément. |
| Edit | Collection **Update Fields** pour les champs courants (§4.3) + option **Additional Body (JSON)** fusionnée dans le corps pour les champs rares. |
| Raison d'audit | Champ **Reason** sur toutes les opérations qui écrivent dans le journal d'audit (§4.2). |
| Images | Binaire n8n **ou** URL, convertie en data URI (§4.4). |
| Opérations dangereuses | Pas de confirmation supplémentaire ; la description de l'opération avertit. L'exception reste Command → Overwrite All (phase 3). |
| Pagination | `Return All` / `Limit` via `collectPages`, comme Message → Get Many. |

## 3. Briques partagées (créées en 4a)

```
nodes/DiscordBot/
  rest/
    operation.ts    fabriques restOperation et listOperation, raison d'audit, sortie par défaut
    fields.ts       fieldsSpec (Update Fields) et champs : id, liste d'ids, image, date, JSON
    images.ts       binaire / URL / data URI → data URI
    permissions.ts  noms de permissions → champ de bits
  locators.ts       + roleLocator, memberLocator (puis emojiLocator, webhookLocator…)
  listSearch.ts     + searchRoles, searchMembers, searchEmojis, searchWebhooks…
  resources/<ressource>/index.ts   une opération par fichier ou groupe cohérent, < 450 lignes
```

Ces briques dépendent de `OperationContext`, donc elles vivent côté node et non dans `shared/`.

Chaque nouveau locator suit celui existant : mode **From List** (`listSearch`), mode **ID**, mode **URL** quand Discord en a une. Les `listSearch` partagent le cache existant et ne le font pas grossir sans limite (le cache non nettoyé est un mineur différé de la phase 2a ; il est corrigé ici, en 4a, en le bornant).

## 4. Conventions de la phase

### 4.1 Fabrique d'opération REST

`restOperation({ value, name, action, description, properties, route, method, body, query, output })` produit un `OperationDefinition`. La fabrique couvre le cas courant (une route, un corps, une sortie) ; une opération qui sort de ce cadre (plusieurs requêtes, binaire, pagination particulière) écrit son `execute` à la main. La fabrique ne cache pas le comportement : route, méthode et corps restent lisibles dans la définition.

### 4.2 Raison d'audit

`Reason` (texte, optionnel, 512 caractères au plus) est ajouté aux opérations qui créent ou modifient des objets du serveur : rôles, salons, membres (ban, kick, timeout, rôles), invitations, webhooks, emojis, stickers, événements, AutoMod, etc. Il est transmis par l'option `reason` de la requête REST, qui l'encode en en-tête `X-Audit-Log-Reason`. Il n'apparaît jamais dans le corps.

### 4.3 Edit : Update Fields et Additional Body

- **Update Fields** est une collection ; seuls les champs ajoutés par l'utilisateur sont envoyés. Un champ ajouté mais vide est envoyé comme vide (`""`, `null` ou `[]` selon le champ), donc **un champ peut être vidé**. Cela corrige la limite connue de Message → Edit pour les nouvelles ressources.
- **Additional Body (JSON)** (dans la même collection) est un objet fusionné après les champs de l'interface ; ses clés l'emportent. Il couvre les champs rares ou récents de Discord sans attendre une mise à jour du package.
- Un Edit sans aucun champ échoue avec un message clair, plutôt que d'envoyer un PATCH vide.

### 4.4 Images

Un champ image (icône, bannière, avatar, splash, emoji, sticker) propose **Binary Property** ou **URL**. L'URL est téléchargée par `downloadFile` (phase 2) ; le résultat est converti en data URI (`data:<mime>;base64,<données>`), format attendu par Discord. Les types et tailles sont vérifiés avant l'appel quand Discord les impose (PNG, JPEG, GIF, WebP ; 256 Kio pour un emoji).

### 4.5 Erreurs et limites

- Les erreurs passent par `toNodeError` ; les codes d'aide existants (50013, 50001, 10003, 10008, 10062, 40060, 50035) s'appliquent. On ajoute l'aide pour les codes propres à ces ressources quand elle est utile (par exemple 30005 et 30007 : limites de rôles et de webhooks).
- Les limites de Discord connues (100 messages à supprimer, 200 bans en masse, 25 choix…) sont vérifiées avant l'appel.
- Un identifiant est lu par `parseSnowflake` ; une liste d'identifiants par `parseIdList`.

### 4.6 Libellés n8n

Les `displayName` suivent les règles du linter n8n (Title Case pour les noms, phrase pour les descriptions). `resourceProperties` trie les opérations par ordre alphabétique et prend la première comme valeur par défaut. Pour qu'une ressource ne s'ouvre pas sur une écriture ou une suppression, une opération de lecture doit passer en premier : on nomme donc la lecture **Get** ou **Get Many**, et les opérations qui précèdent « Get » alphabétiquement (Add, Ban, Create, Clone, Consume…) sont définies avec un libellé qui ne les met pas devant, ou la valeur par défaut est fixée explicitement. Le plan 4a tranche entre ces deux options en même temps que le correctif du mineur différé « les opérations par défaut sont alphabétiques » (Message s'ouvre sur Crosspost).

## 5. Périmètre par sous-phase

### 4a — Serveur et personnes

- **Guild** : Get, Get Many (serveurs du bot), Get Preview, Update (nom, icône, bannière, splash, discovery splash, salon AFK et délai, salon système et flags, salon de règles, salon des mises à jour publiques, salon des alertes de sécurité, niveau de vérification, filtre de contenu explicite, notifications par défaut, langue, barre de progression du boost, niveau MFA), Leave, Delete (propriétaire), Update Incident Actions (suspendre invitations et DM), Get Audit Log (filtres utilisateur, type d'action, before, after, limit), Get Many Integrations, Delete Integration, Get Vanity URL, Get Widget Settings, Update Widget, Get Widget, Get Widget Image (renvoie l'URL de l'image), Set MFA Level, Get Voice Regions, Get Onboarding, Update Onboarding, Get Welcome Screen, Update Welcome Screen, Get Prune Count, Prune, Get Many Templates, Create Template, Sync Template, Update Template, Delete Template.
- **Member** : Get, Get Many (pagination), Search (par nom), Update (pseudo, rôles, mute, deaf, déplacement vocal, timeout, flags), Update Bot Profile (pseudo, avatar, bannière, bio du bot sur le serveur), Add Role, Remove Role, Set Roles, Kick, Ban (suppression des messages en secondes), Bulk Ban (200 au plus), Unban, Get Ban, Get Many Bans, Timeout, Remove Timeout, Disconnect from Voice, Add to Server (jeton OAuth2 fourni).
- **Role** : Create, Get, Get Many, Update (nom, couleurs unie, dégradé et holographique via `colors`, hoist, icône, emoji unicode, mentionnable, permissions), Delete, Reposition, Get Member Counts.
- **User** : Get, Get Current (le bot), Create DM. L'envoi de DM est Message → Send, le profil du bot Bot → Update Bot Profile, les URLs CDN Utility → Build CDN URL.

### 4b — Salons

- **Channel** : Create (texte, vocal, catégorie, annonces, stage, forum, media), Get, Get Many (serveur), Update (nom, topic, NSFW, slowmode, bitrate, limite d'utilisateurs, région RTC, qualité vidéo, parent, position, auto-archive par défaut, slowmode des threads, tags de forum, emoji de réaction par défaut, ordre de tri, disposition de forum, flags), Delete, Clone, Reposition (un ou plusieurs), Sync Permissions (avec la catégorie), Get / Set / Delete Permission Overwrite, Follow Announcement Channel, Set Voice Status, Send Soundboard Sound.
- **Thread** : Create (public, privé, annonce, depuis un message), Create Forum Post (tags et premier message), Get, Get Many Active (serveur ou salon), Get Many Archived (publics, privés, rejoints), Update (nom, archivé, verrouillé, invitable, auto-archive, slowmode, tags appliqués), Delete, Join, Leave, Add Member, Remove Member, Get Member, Get Many Members, Pin Post, Get Starter Message.
- **Invite** : Create (durée, usages, temporaire, unique, cible), Get (compteurs, expiration, événement), Get Many (serveur ou salon), Delete, Get Target Users.
- **Webhook** : Create, Get, Get Many (salon ou serveur), Update, Delete, Execute (username, avatar, thread, création de post de forum, tags, composants, via le builder de message), Get / Edit / Delete Message, Execute via URL sans bot (compat Slack et GitHub).

### 4c — Contenu et modération

- **Emoji** : serveur (Create, Get, Get Many, Update nom et rôles, Delete) et application (mêmes opérations), avec un sélecteur de portée.
- **Sticker** : Create, Get, Get Many, Update, Delete, Get Many Packs, Get Pack.
- **Soundboard** : Create, Get, Get Many, Update, Delete (sons du serveur), Get Default Sounds.
- **Scheduled Event** : Create (stage, vocal, externe, récurrence), Get, Get Many, Update, Delete, Start, End, Cancel, Get Many Users (inscrits), Get Invite URL.
- **Stage** : Create, Get, Update, Delete, Request to Speak, Suppress.
- **AutoMod** : Create, Get, Get Many, Update, Delete ; déclencheurs Keyword, Spam, KeywordPreset, MentionSpam, MemberProfile ; actions BlockMessage, SendAlertMessage, Timeout, BlockMemberInteraction ; liste autorisée, regex, rôles et salons exemptés.
- **Poll** : opérations déjà couvertes dans Message (Create via Send, End Poll, Get Poll Voters) ; la ressource Poll n'apporte donc qu'un point d'entrée dédié (Create, End, Get Voters) qui délègue au builder et aux opérations existantes, sans les dupliquer.

### 4d — Application

- **Application** : Get, Update (description, icône, cover, flags, install params, tags, URL du point d'entrée des interactions, URL de vérification role connection), Get / Update Role Connection Metadata, Get Activity Instance, Get Many SKUs, Get Many Entitlements (filtres), Get Entitlement, Create / Delete Test Entitlement, Consume Entitlement, Get Many SKU Subscriptions, Get SKU Subscription.

## 6. Architecture des fichiers

Chaque ressource a un dossier `nodes/DiscordBot/resources/<ressource>/` ; les ressources volumineuses (Guild, Channel, Member) se découpent en fichiers par thème (par exemple `guild/read.ts`, `guild/settings.ts`, `guild/onboarding.ts`) pour rester sous ~450 lignes. Le corps des requêtes se construit dans `shared/` quand il y a une logique à tester sans le node (images, couleurs de rôle, règles AutoMod, récurrence d'événement), et dans le dossier de la ressource sinon.

## 7. Tests

- Un test par opération avec `FakeRest` : route, méthode, corps, requête, sortie. Les opérations paginées testent la pagination ; les opérations avec `Reason` testent l'option `reason`.
- Tests unitaires de `restOperation`, `reason`, `images` et des builders partagés.
- Test de description par ressource : chaque opération a un libellé d'action, une description, et ses paramètres sont conditionnés par `resource` et `operation`.
- Les tests existants (503 à ce jour) ne régressent pas.

## 8. Risques

| Risque | Parade |
|---|---|
| Volume (plusieurs centaines d'opérations) | Sous-phases, fabrique d'opération, relecture par sous-phase. |
| Divergence entre l'inventaire et l'API réelle de discord.js 14.27 | Chaque plan vérifie la route et le corps dans `discord-api-types` avant d'écrire l'opération. |
| Opérations destructrices | Descriptions explicites ; `Reason` pour la traçabilité ; test manuel sur un serveur de test. |
| Champs Discord récents absents de l'interface | **Additional Body (JSON)** (§4.3). |
| Le panneau n8n devient long | `Operation` est un select trié ; les ressources sont déjà regroupées par action dans le panneau. |

## 9. Test manuel de bout en bout (par sous-phase)

Une vérification par ressource avec un vrai bot sur un serveur de test : une lecture, une écriture et, quand il existe, une suppression, avec contrôle de l'entrée du journal d'audit pour `Reason`. La liste précise est écrite dans le plan de chaque sous-phase.
