# Spec Phase 2 — Messages, composants et interactions

- **Date** : 2026-10-01
- **Statut** : design validé section par section, en attente de relecture
- **Spec maître** : [`2026-10-01-discord-bot-nodes-design.md`](2026-10-01-discord-bot-nodes-design.md) (§6, §7, §12 Phase 2) — cette spec la précise et la modifie là où indiqué (§9)
- **Base de code** : Phase 1 fusionnée sur `master` (connexion partagée, `EntityStore`, pipeline raw-first, Discord Bot Trigger)

## 1. Objectif et critères de réussite

Envoyer des messages avec toutes les possibilités de Discord et gérer les clics sur boutons, selects et modals, selon les deux modèles validés :

- **A — Trigger routé** : un message permanent (panneau, ticket, vote) ; chaque bouton / règle `custom_id` a sa propre sortie du trigger.
- **B — Send & Wait** : au milieu d'un workflow, envoyer un message puis attendre la réponse et continuer sur la sortie du choix.

**Terminé quand** :
1. le scénario « Oui / Non » fonctionne dans les deux modèles (sorties distinctes) ;
2. un message Components V2 complet (container, section + thumbnail, galerie, séparateur, boutons, select, fichier) se construit en UI **et** en JSON ;
3. le panneau n8n n'affiche qu'**une** entrée « Discord Bot » avec ses Actions et ses Triggers ;
4. `npm test`, `npm run lint`, `npm run build` passent ; test E2E manuel avec un vrai bot (§10).

Hors périmètre (phases suivantes) : commandes slash / menus contextuels / autocomplete / Launch Activity (Phase 3), autres ressources REST — salons, membres, rôles, webhooks… (Phase 4), voix (Phase 5).

## 2. Découpage

Une spec, **deux plans successifs** :

| Plan | Contenu | Livre |
|---|---|---|
| **2a — Node d'action & messages** | infra du node (routeur d'opérations, erreurs, sélecteurs, pagination), `withRest` / `withGateway`, builders message + modal, ressources Message (sans Send and Wait), Bot, Utility | envoi / lecture / gestion de messages V1 et V2 |
| **2b — Interactions** | événements d'interaction du trigger (routage, ACK, sorties dynamiques), `InteractionRouter`, `InteractionStateStore`, ressource Interaction, Message → Send and Wait | scénario Oui / Non dans les deux modèles |

## 3. Nodes et panneau n8n

Vérifié dans l'éditeur n8n (`useActionsGeneration.ts`) : un trigger est fusionné avec le node d'action dont le nom égale le sien sans `Trigger`, et chaque option de son paramètre « Event » devient une entrée « Triggers » (libellé = champ `action` de l'option, sinon « On <nom> »).

| Node | `name` | `displayName` | Panneau |
|---|---|---|---|
| Actions | `discordBot` | Discord Bot | « Discord Bot » → Actions |
| Trigger | `discordBotTrigger` (inchangé) | Discord Bot Trigger | fusionné sous « Discord Bot » → Triggers |

- **Un seul trigger** : les interactions sont des événements du Discord Bot Trigger (pas de « Discord Interaction Trigger » séparé, qui apparaîtrait comme une autre app).
- Chaque option d'événement reçoit un `action` lisible (« On message created », « On button clicked »…) généré depuis le catalogue.

## 4. Ajouts à la couche connexion

| Ajout | Rôle |
|---|---|
| `registry.withRest(options, fn)` | exécute `fn(rest)` en gardant la connexion « en usage » (aucune fermeture pendant l'appel) ; le REST partagé par token conserve son token. Remplace l'usage direct de `getRest()` par les actions (point relevé en revue Phase 1). |
| `registry.withGateway(options, fn)` | bail temporaire : connecte le Gateway si besoin, exécute `fn(connection)`, libère (fermeture après 60 s d'inactivité sans trigger). Utilisé par Set Presence. |
| `registry.setInstanceBaseUrl(url)` | URL de l'instance n8n fournie par les triggers / actions actifs (`getInstanceBaseUrl()`), utilisée par le routeur pour reprendre les Send & Wait. |
| `InteractionStateStore` (par connexion) | `id → { token, applicationId, kind, ack, createdAt }`, TTL 15 min. `tryAcknowledge(id, ack)` vérifie et écrit de façon synchrone (aucun `await` entre lecture et écriture) : jamais deux ACK. |
| `InteractionRouter` (par connexion) | reçoit les événements d'interaction, gère les `custom_id` `n8nw:` (Send & Wait), sinon élit **un seul** abonné propriétaire (§6.3) et lui délivre l'événement avec un `InteractionHandle` (ACK / réponse). |
| `registry.findInteraction(options, id)` | accès au store pour l'action Respond (même process, mode regular). |

## 5. Node d'action « Discord Bot » (plan 2a)

### 5.1 Structure

- Programmatique : registre typé d'opérations, un module par opération (`DiscordOperation { resource, operation, properties, execute(ctx, itemIndex) }`), `execute()` du node = routeur (boucle items, `pairedItem`, `continueOnFail` → `{ json: { error } }`, mapping d'erreurs).
- Toutes les opérations REST passent par `withRest()` ; Set Presence par `withGateway()`.
- `usableAsTool: true`.
- Sortie : JSON brut de l'API ; suppressions → `{ success: true, id }`.

### 5.2 Ressources et opérations

| Ressource | Opérations |
|---|---|
| **Message** | Send · Reply · Forward · Edit · Delete · Delete Many (2-100, < 14 jours) · Get · Get Many · Search (recherche serveur) · Crosspost · Pin · Unpin · Get Pins · React · Remove Reaction (soi / utilisateur / emoji / toutes) · Get Reaction Users (normal / burst) · Suppress Embeds · Remove Attachments · Start Thread · End Poll · Get Poll Voters · Send Typing · Send Voice Message · *Send and Wait (2b)* |
| **Bot** | Set Presence · Get Bot User · Update Bot Profile (nom, avatar, bannière) · Get Application · Get Gateway Info · Get Connection Status |
| **Utility** (sans API) | Format Mention · Format Timestamp · Format Text · Escape Markdown · Decode Snowflake · Build Message Link · Parse Message Link · Calculate Permissions · Build CDN URL |
| **Interaction** (2b) | Reply · Defer Reply · Defer Update · Update Message · Show Modal · Edit Reply · Delete Reply · Get Reply · Follow-up Send · Follow-up Edit · Follow-up Delete |

Options transverses : Get / Get Many / Search → « Download Attachments » (binaire n8n) ; listes → `Return All` / `Limit`.

### 5.3 Sélecteurs (`resourceLocator`)

- **Server** : liste (serveurs du bot) | ID.
- **Channel** : liste « Serveur › #salon » (threads actifs inclus), recherche, filtrée par Server s'il est renseigné | ID | URL `discord.com/channels/{g}/{c}`.
- **Message** : ID | URL `discord.com/channels/{g}/{c}/{m}` (renseigne aussi le salon).
- **User** (cible DM) : ID ou mention `<@id>`.
- Listes alimentées par REST, cache de 30 s par token.

### 5.4 Pagination

Helper générique : curseur `before` / `after` (messages, utilisateurs d'une réaction), timestamp `before` (épinglés), `offset` (recherche : 25 par page, offset max 9 975).

### 5.5 Erreurs

`DiscordAPIError` → `NodeApiError` (code Discord, statut HTTP, méthode + route) avec aide pour 50013, 50001, 10003, 10008, 10062, 40060, 50034 (Delete Many sur messages > 14 jours) et 50035 (erreurs de champs aplaties). Les rate limits sont absorbés par la file de `@discordjs/rest` ; l'option « échouer au lieu d'attendre » de la spec maître §7.2 est **retirée** (REST partagé par token, non réglable par appel).

## 6. Builders (plan 2a)

### 6.1 Message

`Message Mode : UI | JSON`, partagé par Send, Reply, Edit, Send Voice Message et, en 2b, Respond, Send and Wait et la réponse statique du trigger.

- **UI, Components V2 désactivé** : Content ; Embeds (≤ 10 : titre, description, URL, couleur, date, auteur nom / URL / icône, footer texte / icône, image, thumbnail, fields nom / valeur / inline) ; Rows (≤ 5 : rangée de boutons ≤ 5 — style Primary / Secondary / Success / Danger / Link / Premium, label, emoji, `custom_id` | URL | SKU, disabled — ou un select string / user / role / mentionable / channel avec `custom_id`, placeholder, min / max, options label / valeur / description / emoji / défaut, valeurs par défaut, types de salon) ; Poll (question, réponses texte + emoji, durée, choix multiple).
- **UI, Components V2 activé** : liste plate et triable de blocs `Container` (accent, spoiler) · `End Container` · `Text` · `Section` (1-3 textes + accessoire Button | Thumbnail) · `Media Gallery` (1-10) · `Separator` (divider, small | large) · `Buttons` · `Select` · `File`. Content / Embeds / Rows masqués, flag `IsComponentsV2` ajouté.
- **JSON** : body API brut (content, embeds, components, flags, poll, allowed_mentions…), expressions autorisées.
- **Fichiers** (deux modes) : propriété binaire n8n ou URL ; nom, description (alt), spoiler ; référence `attachment://nom` ; le builder génère `attachments[]` et les fichiers multipart.
- **Options** : TTS, Silent, Suppress Embeds, Allowed Mentions (users / roles / everyone / auteur répondu), Stickers (≤ 3 ID), Nonce anti-doublon.
- **Validation** : builders discord.js + limites Discord (40 composants V2, 5 rangées, 10 embeds, 6 000 caractères d'embeds, Content interdit en V2…), erreurs localisées (« Bloc 6 (Buttons) : 6 boutons, maximum 5 », « Embed 2 › field 3 : value vide »).
- Sortie interne : `BuiltMessage { body, files }`.

### 6.2 Modal

Titre, `custom_id`, liste plate de champs : Label (+ description) + type Short Text | Paragraph | String / User / Role / Mentionable / Channel Select | File Upload | Radio Group | Checkbox Group | Checkbox, ou Text Display ; paramètres `custom_id`, required, placeholder, min / max, valeur par défaut, options. Mode JSON disponible.

## 7. Interactions (plan 2b)

### 7.1 Événements du trigger

Ajout au catalogue : `buttonClick` (« Interaction: Button Clicked »), `selectMenu` (« Interaction: Select Menu Used », les 5 types de select), `modalSubmit` (« Interaction: Modal Submitted »). Paquet `INTERACTION_CREATE` ; aucun intent ; filtres serveur, salon, utilisateur, rôle, DM / serveur. Les interactions de commande et d'autocomplete ne produisent que l'événement brut jusqu'en Phase 3.

### 7.2 Paramètres (affichés seulement pour ces événements)

- **Routing** : `Single output` | `Rules`. Règle = nom de sortie, opérateur (`equals` | `starts with` | `template` | `regex`), valeur, surcharge d'ACK optionnelle. Sortie `Fallback` optionnelle.
- **Template** : `vote:{choice}:{id}` → `$json.params.choice`, `$json.params.id` (`{nom}` → `.+?`, parties littérales échappées, ancré).
- **Acknowledge** : Defer update (défaut ; bascule en defer reply éphémère si l'interaction ne le permet pas, ex. modal ouvert depuis une commande) | Defer reply (± éphémère) | Reply (message statique, builder hybride, ± éphémère) | Show modal (builder de modal) | Workflow responds (le workflow répond via l'action Respond, sinon defer automatique après 2,5 s — délai et type de defer réglables).
- **Not Allowed Reply** : texte éphémère optionnel pour qui correspond à une règle mais pas aux filtres utilisateurs / rôles.
- **Sorties dynamiques** : `outputs` = expression (une sortie par règle + Fallback) ; une seule sortie pour tous les autres événements.

### 7.3 Routeur

- Priorité : abonné en mode test > `equals` > `template` > `starts with` > `regex` > fallback ; égalité → premier enregistré + warning.
- Interaction non revendiquée : aucun ACK (Discord affiche « interaction failed ») + log debug.
- Les `custom_id` `n8nw:` sont réservés à Send & Wait et traités avant toute règle.

### 7.4 Item émis

`{ type, custom_id, params, values, fields, resolved, user, member, guild_id, channel_id, message, locale, ack, interaction, _interaction: { id, token, application_id } }` — `fields` = champs de modal aplatis par `custom_id`.

### 7.5 Action Interaction

Champs Interaction ID / Token par défaut `{{ $json._interaction.id }}` / `{{ $json._interaction.token }}`. Adaptation automatique (défaut : activée) selon le store : Reply après defer → `editReply` ; Update après `deferUpdate` → édition de `@original` ; Show Modal après un ACK → erreur explicite ; interaction absente du store → REST avec le token (15 min).

### 7.6 Message → Send and Wait

- `operation: 'sendAndWait'` (requis par n8n pour la validation HMAC), webhook `{ httpMethod: 'POST', path: '={{ $nodeId }}', restartWebhook: true, isFullPath: true }`.
- Paramètres : cible (salon / DM / thread), message (builder hybride), type de réponse (Approval Oui / Non, Custom Buttons, Select, Form = bouton ouvrant un modal), qui peut répondre (tous / utilisateurs / rôles), après réponse (désactiver les composants + « ✅ choix — par @user » / supprimer / rien), timeout.
- **Sorties : `Timeout` d'abord, puis une par choix** (ex. `Timeout · Oui · Non`). Vérifié dans n8n-core 2.41.3 : à l'expiration, n8n désactive le node et passe les items d'entrée sur la sortie 0 ; au webhook, `forwardAllOutputs` transmet toutes les sorties renvoyées par `webhook()`.
- `custom_id` : `n8nw:{executionId base36}:{nodeId base64url}:{choix}:{signature base64url}` (≈ 80 caractères ≤ 100) ; signature et chemin issus de `getSignedResumeUrl()` (`{base}/{executionId}/{nodeId}?signature=<hex>`).
- Au clic : le routeur fait `deferUpdate`, puis POST sur `{baseUrl de l'instance}/{N8N_ENDPOINT_WEBHOOK_WAIT | webhook-waiting}/{executionId}/{nodeId}?signature=<hex>` avec l'interaction et le choix. `webhook()` vérifie les droits : refus → pas de `workflowData`, `webhookResponse { accepted: false }` → follow-up éphémère « non autorisé » ; accepté → édition du message d'origine (selon « après réponse »), reprise sur la sortie du choix avec `{ choice, label, values, fields, user, member, interaction }`.
- Clic après expiration : réponse éphémère « Demande expirée » et composants désactivés.
- Form : le routeur affiche le modal (définition gardée en mémoire) ; la soumission reprend l'exécution avec `fields`.

## 8. Tests

- **2a** : chaque opération contre un faux REST (enregistre méthode, route, body, fichiers ; renvoie une réponse prévue) ; routeur du node (`pairedItem`, `continueOnFail`, erreurs) ; pagination sur plusieurs pages ; builders (snapshots UI → body par type de bloc / embed, cas limite passant + cas limite refusé par règle Discord, JSON + fichiers, modal par type de champ) ; sélecteurs (parsing URL / mention, cache).
- **2b** : routeur (priorités, mode test, chevauchements, `n8nw:` prioritaire), templates `custom_id`, machine d'état d'ACK (course defer automatique / réponse du workflow), encodage / décodage `n8nw`, `webhook()` (refus, acceptation, répartition des sorties), sorties dynamiques du trigger, test du node trigger et du node d'action avec faux contextes n8n.
- `npm test`, `npm run lint`, `npm run build` ; TypeScript strict, zéro `any`.

## 9. Modifications de la spec maître

| Spec maître | Modification |
|---|---|
| §3.3 « 3 nodes » | **2 nodes** : Discord Bot (actions) + Discord Bot Trigger (événements Gateway **et** interactions). Le Discord Interaction Trigger est abandonné. |
| §6.1 | Ses paramètres (routage, ACK, commandes) deviennent ceux du Discord Bot Trigger pour les événements d'interaction ; les commandes auto-enregistrées (§6.2) arrivent en Phase 3 dans ce même trigger. |
| §6.4 | Sorties de Send and Wait : `Timeout` en premier. |
| §7.2 | Option « échouer au lieu d'attendre le rate limit » retirée. |
| §9 | Nouvelle limite : Send and Wait à sorties multiples requiert une version de n8n gérant `forwardAllOutputs` (vérifié en 2.41 ; absent de n8n-core 2.16). |

## 10. Limites et vérification manuelle

- Mode regular uniquement (store d'interactions et état en mémoire du process).
- Send and Wait **Form** ne survit pas à un redémarrage de n8n (boutons et selects oui).
- Un Send and Wait n'est cliquable que si le bot est en ligne (au moins un trigger actif sur ce token après un redémarrage).
- E2E manuel avec un vrai bot : message V2 complet (UI puis JSON), scénario Oui / Non en modèle A (trigger routé) et B (Send and Wait), timeout, clic d'un utilisateur non autorisé, modal Form, panneau n8n (une seule entrée « Discord Bot »).
