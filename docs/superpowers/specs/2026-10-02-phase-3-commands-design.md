# Phase 3 — Commandes slash, menus contextuels et autocomplete

Spec de la Phase 3 de `@justonemonkey/n8n-nodes-discord` (discord.js 14.27, n8n auto-hébergé). Elle complète la spec maître (`2026-10-01-discord-bot-nodes-design.md`, §6.1 à §6.3) et la spec Phase 2 (`2026-10-01-phase-2-messages-interactions-design.md`).

## 1. Objectif et périmètre

Permettre à un workflow de définir, d'enregistrer et de traiter des commandes d'application, sans autre configuration que celle du node.

**Terminé quand** :
1. une commande slash avec sous-commandes et autocomplete est enregistrée à l'activation du workflow et routée vers des sorties distinctes ;
2. une commande de menu contextuel (utilisateur et message) déclenche le workflow avec sa cible ;
3. une commande peut ouvrir un modal, dont la soumission est traitée par un trigger `Interaction: Modal Submitted` ;
4. la ressource Command du node Discord Bot gère les commandes depuis un workflow ;
5. `npm test`, `npm run lint`, `npm run build` passent ; test E2E manuel avec un vrai bot (§9).

Hors périmètre : **Launch Activity et commandes Entry Point** (nécessitent une app avec Activities, non vérifiables ici ; reportées), permissions de commandes (exigent un jeton OAuth2 utilisateur, pas le jeton du bot), autres ressources REST (Phase 4), voix (Phase 5).

## 2. Décisions

| Sujet | Décision |
|---|---|
| Commandes par trigger | **Une** commande par trigger. Plusieurs commandes = plusieurs triggers. |
| Options | UI pour les options plates (tous les types sauf sous-commande et groupe) ; **JSON** pour sous-commandes et groupes. Même validation dans les deux modes. |
| Types de commande | Slash, User Context, Message Context. |
| Ressource Command | Create, Get, Get Many, Edit, Delete, Overwrite All (avertissement + confirmation obligatoire). Portée globale ou serveur. |
| Autocomplete | Choix **statiques** filtrés par le trigger, ou **le workflow répond** via une sortie `Autocomplete` ; liste vide après 2,5 s sans réponse. |
| Échec d'enregistrement | **L'activation échoue** avec un message clair. |
| Nodes | Toujours deux : Discord Bot et Discord Bot Trigger. |

## 3. Architecture

```
shared/commands/
  definition.ts   construit + valide le corps de la commande (UI ou JSON) ; pur, sans I/O
  register.ts     CommandRegistrar : liste l'existant, compare en profondeur, POST si changé,
                  suppression optionnelle à la désactivation, alerte de doublon de nom
  payload.ts      chemin de commande ("config set"), options aplaties, cible, option ciblée
  autocomplete.ts filtrage des choix statiques (insensible à la casse, max 25)
shared/interactions/
  payload.ts      interactionKind : + 'command' | 'userContext' | 'messageContext' | 'autocomplete'
  router.ts       élection et ACK inchangés ; la clé de routage est le chemin de commande
nodes/DiscordBotTrigger/
  description.ts  propriétés de commande, affichées pour les trois événements seulement
  commands.ts     lit les paramètres → CommandDefinition + claim (comme interactions.ts)
nodes/DiscordBot/resources/command/   Create, Get, Get Many, Edit, Delete, Overwrite All
nodes/DiscordBot/resources/interaction/   + opération Autocomplete Choices
```

`definition.ts` est la source unique : le trigger et la ressource Command construisent et valident les commandes de la même façon.

## 4. Trigger : événements et paramètres

Nouveaux événements du catalogue : `slashCommand` (« Command: Slash »), `userCommand` (« Command: User Context »), `messageCommand` (« Command: Message Context »). Paquet `INTERACTION_CREATE`, aucun intent.

Paramètres (affichés seulement pour ces événements) :
- **Mode** : `Register command` | `Existing command` (aucun enregistrement, routage par nom).
- **Définition** (mode Register) : nom, description (slash), options plates (type, nom, description, requis, choix, min / max, types de salon, autocomplete), mode JSON pour sous-commandes et groupes, `default_member_permissions`, `contexts`, `integration_types`, NSFW, localisations.
- **Portée** : globale ou liste de serveurs. **Delete on deactivation** (défaut : non).
- **Routing** : `Single output` | `Rules` ; règle = chemin (`config set`), opérateur (`equals`, `starts with`, `template`, `regex`), surcharge d'ACK ; sortie `Fallback`. Réutilise `rules.ts`.
- **Acknowledge** : défaut **Defer reply** ; mêmes stratégies que la Phase 2, dont **Show modal**.
- Filtres serveur, salon, utilisateur, rôle, DM et réponse « non autorisé » inchangés.
- **Autocomplete Output** (interrupteur du trigger, slash seulement) : ajoute une sortie `Autocomplete`. Une option d'autocomplete sans suggestions statiques exige cet interrupteur, sinon l'activation échoue.

## 5. Flux

### 5.1 Activation

1. `commands.ts` construit la `CommandDefinition` (type 1, 2 ou 3) et la valide : noms `^[-_\p{L}\p{N}]{1,32}$` en minuscules, options requises avant les facultatives, 25 options, 25 choix. Toute erreur lève `DiscordInputError` avant tout appel REST.
2. Mode Register : `GET /applications/{app}/commands` (ou `/guilds/{guild}/commands` par serveur). Correspondance par nom et type, puis comparaison profonde des définitions **normalisées** des deux côtés (Discord ajoute identifiants et valeurs par défaut). Identique : aucun appel. Différente ou absente : `POST` (upsert par nom et type).
3. Tout échec (50035, 403, 404, 429) fait échouer l'activation avec le message de Discord et le chemin du champ fautif.
4. Le claim est abonné à la connexion partagée.
5. À la désactivation : suppression seulement si l'option est active.
6. Deux triggers actifs qui enregistrent le même nom et type dans la même portée : alerte dans les logs.

### 5.2 Exécution

1. `INTERACTION_CREATE` de type 2 : `interactionKind` renvoie `command`, `userContext` ou `messageContext`.
2. `elect()` fonctionne comme aujourd'hui ; la clé est le chemin de commande (nom + groupe + sous-commande). Filtres de portée, utilisateur et rôle, réponse « non autorisé », priorité du mode test : inchangés.
3. ACK par défaut : Defer reply. Show modal fonctionne depuis une commande ; la soumission arrive par un trigger `Interaction: Modal Submitted` (déjà géré en Phase 2, avec repli en defer reply éphémère).
4. Item émis : l'item de la Phase 2 avec `command` renseigné.

```json
{ "event": "slashCommand", "type": "command",
  "command": { "name": "config", "path": "config set", "id": "", "type_id": 1 },
  "options": { "key": "theme", "value": "dark" },
  "resolved": {}, "target": null }
```

`options` est aplati (les noms de sous-commande et de groupe n'apparaissent que dans `command.path`). Pour un menu contextuel, `target` est un objet `{ id, user, member, message }` pris dans `resolved` (les champs non pertinents valent `null`).

### 5.3 Autocomplete

1. Interaction de type 4 : le routeur lit l'option ciblée et la valeur partielle.
2. Option **statique** : filtrage insensible à la casse (début de mot d'abord, puis contient), 25 résultats au plus, réponse de type 8, aucune exécution.
3. Option **workflow** (sans suggestions statiques, avec l'interrupteur Autocomplete Output) : l'interaction part vers la sortie `Autocomplete` avec `focused: { name, value }` et `options` (valeurs déjà saisies). Le workflow répond par Interaction → Respond → Autocomplete Choices. Sans réponse après 2,5 s, le routeur envoie une liste vide.

## 6. Ressource Command (node Discord Bot)

Create (upsert), Get, Get Many (`with_localizations`), Edit, Delete, Overwrite All. Portée globale ou serveur. Même constructeur de définition que le trigger (UI + JSON). Overwrite All (PUT groupé) prend un tableau JSON validé entrée par entrée et exige un interrupteur de confirmation : il supprime toute commande absente de la liste.

Interaction → Respond gagne l'opération **Autocomplete Choices** (absente de la Phase 2b). Le mécanisme d'adaptation automatique signale une erreur explicite si l'interaction a déjà reçu une réponse.

## 7. Gestion des erreurs

| Situation | Comportement |
|---|---|
| Nom, ordre ou limites invalides | `DiscordInputError` avec indice, avant tout appel REST ; dans le trigger, l'activation échoue |
| JSON invalide ou type d'option inconnu | même erreur, avec le chemin JSON (`options[1].choices[3].name`) |
| Enregistrement refusé (50035, 403, 404) | l'activation échoue avec le message de Discord ; le 50035 garde le chemin du champ |
| 429 ou limite de 200 créations par jour | l'activation échoue avec le délai indiqué ; la comparaison profonde rend le cas rare |
| Option d'autocomplete sans suggestions et sans Autocomplete Output | l'activation échoue |
| Autocomplete statique sans résultat | liste vide (autorisée par Discord) |
| Réponse d'autocomplete en échec (3 s dépassées, interaction inconnue) | log `warn`, sans erreur de workflow |
| Commande qu'aucun trigger ne revendique | ignorée (log `debug`) ; Discord affiche « L'application n'a pas répondu » |
| Overwrite All sans confirmation | erreur avant tout appel |
| Autocomplete Choices sur une interaction déjà acquittée | erreur explicite de l'adaptation automatique |

## 8. Tests (Vitest)

- `definition` : UI vers corps pour chaque type d'option, mode JSON, chaque règle de validation, localisations, normalisation pour la comparaison.
- `register` : définitions identiques sans POST, définitions modifiées avec POST, commande absente, listes de serveurs, suppression à la désactivation, échecs remontés à l'activation, alerte de doublon.
- `payload` : chemin avec sous-commande et groupe, options aplaties, `target` des menus contextuels, option ciblée.
- `autocomplete` : filtrage, plafond de 25, liste vide, liste vide après 2,5 s en mode workflow.
- Routeur : élection par chemin, Defer reply par défaut, Show modal depuis une commande, réponse « non autorisé », priorité du mode test.
- Trigger : sortie `Autocomplete` seulement si nécessaire ; paramètres affichés seulement pour les événements de commande.
- Ressource Command : chaque opération, les deux portées, confirmation d'Overwrite All, opération Autocomplete Choices.

## 9. Vérification manuelle (E2E avec un vrai bot)

1. Slash avec sous-commande et autocomplete statique : enregistrement à l'activation, routage par sous-commande.
2. Autocomplete en mode workflow : choix renvoyés par Autocomplete Choices ; liste vide si le workflow est trop lent.
3. Menu contextuel utilisateur et menu contextuel message : `target` correct.
4. Commande qui ouvre un modal : la soumission déclenche le trigger `Interaction: Modal Submitted`.
5. Réactivation sans changement : aucun POST (vérifié dans les logs).
6. Activation avec une définition refusée par Discord : l'activation échoue avec le message.
7. Ressource Command : Create, Get Many, Edit, Delete, Overwrite All.

## 10. Modifications des specs existantes

| Spec | Modification |
|---|---|
| Maître §6.1 / §6.2 | Une commande par trigger ; un échec d'enregistrement fait échouer l'activation. |
| Maître §6.3 | Launch Activity retiré (reporté). |
| Phase 2 §1 | Activities et Entry Point restent hors périmètre en Phase 3. |
