# Phase 2b — Interactions & Send and Wait Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Faire fonctionner le scénario « Oui / Non » dans les deux modèles de la spec Phase 2 : (A) un Discord Bot Trigger routé par `custom_id` vers une sortie par règle, (B) l'opération Message → Send and Wait qui met l'exécution en attente et reprend sur la sortie du choix — plus la ressource Interaction du node d'action.

**Architecture:** Les paquets `INTERACTION_CREATE` deviennent trois événements du catalogue (`buttonClick`, `selectMenu`, `modalSubmit`). Au lieu d'être diffusés, ils passent par un `InteractionRouter` par connexion qui élit **un seul** trigger propriétaire (mode test > equals > template > starts with > regex > fallback), acquitte l'interaction auprès de Discord avant de livrer l'item, et mémorise l'état d'ACK dans un `InteractionStateStore` (TTL 15 min, transitions synchrones). Les `custom_id` `n8nw:` sont réservés à Send and Wait : le routeur fait le `deferUpdate`, puis POST sur l'URL de reprise signée de n8n ; le `webhook()` du node vérifie l'interaction contre le store, les droits du cliqueur, met à jour le message et renvoie l'item sur la sortie du choix (`Timeout` en premier).

**Tech Stack:** TypeScript 5.9 strict, discord.js 14.27.0 (`Routes`, `InteractionResponseType`, `MessageFlags`, `ComponentType`, `InteractionType`), n8n-workflow 2.16 (peer : `SEND_AND_WAIT_OPERATION`, `WAIT_INDEFINITELY`, `IWebhookFunctions`), vitest 5.0.3.

**Spec:** `docs/superpowers/specs/2026-10-01-phase-2-messages-interactions-design.md` (§2 plan 2b, §4 `InteractionStateStore` / `InteractionRouter` / `findInteraction` / URL d'instance, §5.2 ressource Interaction, §6.2 modal, §7 en entier, §8 tests 2b, §10). Spec maître : `docs/superpowers/specs/2026-10-01-discord-bot-nodes-design.md` (§4.5, §6.1, §6.3, §6.4, §10 spikes S1–S3). Plan précédent (fusionné) : `docs/superpowers/plans/2026-10-01-phase-2a-action-node-messages.md`.

**Vérifié dans les sources n8n 2.41.5 / n8n-core 2.41.4 (lecture du code, octobre 2026) :**
- `getSignedResumeUrl()` = `{webhookWaitingBaseUrl}/{executionId}/{encodeURIComponent(nodeId)}?signature=<hex>` ; signature HMAC-SHA256 sur `pathname + search` (sans l'hôte).
- `WaitingWebhooks` ne valide la signature que si le node a `parameters.operation === 'sendAndWait'` (`SEND_AND_WAIT_OPERATION`) ; le webhook doit avoir `path === nodeId` et `restartWebhook: true`.
- `webhook()` sans `workflowData` : n8n répond `webhookResponse` à l'appelant et l'exécution reste en attente. Avec `responseMode: 'onReceived'` et `responseData: ''`, la réponse HTTP est `webhookResponse` aussi quand `workflowData` est fourni.
- Reprise par webhook : `forwardAllOutputs` → chaque tableau de `workflowData` alimente la sortie de même index. Expiration : n8n désactive le node et passe les items d'entrée sur la sortie 0 (`handleDisabledNode`).
- `webhookWaitingBaseUrl` = `WEBHOOK_URL` (ou l'URL de base) + `N8N_ENDPOINT_WEBHOOK_WAIT` (défaut `webhook-waiting`) ; `getInstanceBaseUrl()` renvoie l'URL de l'éditeur, parfois différente.
- Exécution terminée : n8n répond 200 en HTML (« no action required ») ou 409 ; exécution introuvable : 404.

## Global Constraints

- Une seule dépendance runtime : `discord.js` 14.27.0 ; tous les types et helpers Discord importés depuis `'discord.js'`.
- Deux nodes : action `discordBot` (« Discord Bot ») + trigger `discordBotTrigger` (« Discord Bot Trigger ») ; les interactions sont des événements du trigger (pas de troisième node).
- TypeScript strict, aucun `any` écrit, cible `es2019` : **pas de littéraux BigInt** (`22n`) — écrire `BigInt(22)`.
- `npm test`, `npm run lint`, `npm run build` verts à la fin de chaque tâche.
- Dans un `catch` : ne jamais `throw` l'erreur capturée ni un `new X()` autre que `NodeOperationError` / `NodeApiError` ; capturer dans une variable et lever **après** le `catch`.
- Pas de `console` ; logs via `LoggerProxy` ou le logger de connexion.
- Libellés UI anglais, Title Case ; descriptions de booléens « Whether … » ; descriptions d'une phrase sans point final ; options triées par `name`, collections par `displayName` ; chevrons encodés `&lt;` `&gt;` dans les descriptions (n8n les rend en HTML).
- Lint `no-hardcoded-secrets` : dans le code **et les tests**, ne jamais affecter un littéral à une clé ou variable nommée `token`, `secret`, `auth…`, `signature`, `key` ; passer par une constante au nom neutre (`CODE`, `HEX_64 = 'ab'.repeat(32)`).
- Sortie = JSON API Discord brut ; suppressions → `{ success: true, id }`.
- Toute requête REST passe par `registry.withRest()` / `context.withRest()` ou par le REST de la connexion (`client.rest`) pour le routeur ; les réponses d'interaction se font avec `auth: false`.
- Une interaction est acquittée **une seule fois** : toute réponse initiale passe par `InteractionStateStore.tryAcknowledge()` (synchrone) quand l'interaction est dans le store.
- Mode regular uniquement ; Send and Wait à sorties multiples requiert n8n ≥ 2.41 (`forwardAllOutputs`).
- Un `custom_id` Discord fait au plus 100 caractères ; le préfixe `n8nw:` est réservé à Send and Wait.
- Commits : message conventionnel + `Co-Authored-By: Claude Opus 5.5 (1M context) <noreply@anthropic.com>`.

## Review Focus

1. **Approbation forgée** : le `custom_id` (donc la signature) est lisible par tout membre du salon ; un POST direct sur l'URL de reprise avec un faux `user` ne doit **jamais** reprendre l'exécution. Le `webhook()` n'accepte qu'une interaction présente dans le store de la connexion avec le même token. → test en Task 11.
2. **Deux clics simultanés** sur un Send and Wait : un seul reprend l'exécution ; l'autre (n8n répond 409 / HTML) reçoit un message éphémère « already answered or has expired » et le message n'est pas laissé cassé. → test en Task 12.
3. **Réponse du workflow pile à l'échéance du defer automatique** (« Workflow responds ») : exactement un ACK part vers Discord, l'autre côté s'adapte (follow-up / edit). → tests en Tasks 3, 4 et 7.
4. **Template avec caractères spéciaux** (`ticket.close(1):{id}`, valeurs contenant `:`) : parties littérales échappées, paramètres paresseux, ancrage début / fin. → test en Task 2.
5. **Trigger en mode test pendant qu'un workflow de production écoute le même bouton** : seul le test reçoit l'interaction ; après l'arrêt du test, la production la reçoit de nouveau. → tests en Tasks 4 et 6.

## File Structure

| Fichier | Responsabilité |
|---|---|
| `shared/interactions/payload.ts` | Événements d'interaction, type (`button`, selects, `modal`), champs de modal aplatis, item du trigger |
| `shared/events/handlers/interactions.ts` (+ `catalog.ts`, `pipeline.ts`) | `INTERACTION_CREATE` → `buttonClick` / `selectMenu` / `modalSubmit` |
| `shared/interactions/rules.ts` | Règles de routage (`equals`, `startsWith`, `template`, `regex`), table de routage, meilleure règle |
| `shared/interactions/store.ts` | `InteractionStateStore` (TTL 15 min, `tryAcknowledge` synchrone) |
| `shared/interactions/respond.ts` | Corps et routes des réponses d'interaction (callback, `@original`, follow-ups) |
| `shared/interactions/router.ts` | `InteractionRouter` : élection du propriétaire, ACK, defer automatique, préfixe réservé |
| `shared/connection/DiscordConnection.ts`, `registry.ts` (modif.) | Routage des interactions, `interactionStore()`, `waits`, `holdGateway()` |
| `nodes/DiscordBotTrigger/description.ts` (modif.) | Paramètres de routage / ACK / réponse / modal, sorties dynamiques |
| `nodes/DiscordBotTrigger/interactions.ts` | Lecture des paramètres d'interaction, `InteractionClaim` du trigger, émission par sortie |
| `shared/builders/files.ts` | Téléchargement d'un fichier par URL (partagé action / trigger) |
| `nodes/DiscordBot/resources/interaction/index.ts` | Ressource Interaction (11 opérations, adaptation automatique) |
| `shared/sendAndWait/codec.ts` | `custom_id` `n8nw:`, URL de reprise, URL d'attente de repli |
| `shared/sendAndWait/state.ts` | `SendAndWaitState` : URL d'attente, formulaires en mémoire, baux Gateway, POST |
| `shared/sendAndWait/components.ts` | Désactivation des composants, ligne « ✅ … », droits de réponse |
| `shared/sendAndWait/clicks.ts` | Traitement d'un clic `n8nw:` par le routeur (modal, reprise, refus, expiration) |
| `nodes/DiscordBot/resources/message/sendAndWait/*.ts` | Paramètres, choix, composants, `execute`, `webhook` de Send and Wait |
| `test/helpers/interactions.ts` | Fixtures d'interactions (bouton, select, modal) |

---

### Task 1 : Événements d'interaction dans le catalogue et l'item du trigger

**Files:**
- Create: `shared/interactions/payload.ts`, `shared/events/handlers/interactions.ts`, `test/helpers/interactions.ts`
- Modify: `shared/events/catalog.ts`, `shared/events/pipeline.ts`, `test/events/catalog.test.ts`
- Test: `test/interactions/payload.test.ts`

**Interfaces:**
- Consumes (Phase 1) : `getObject`, `getString`, `objects`, `strings`, `toJson`, `JsonObject` (`shared/events/json.ts`), `created`, `HandlerMap` (`shared/events/handlers/helpers.ts`), `EventPipeline`, `EntityStore`.
- Produces :
  - `INTERACTION_EVENTS = ['buttonClick', 'selectMenu', 'modalSubmit'] as const`, `type InteractionEventName`, `isInteractionEvent(name: string): name is InteractionEventName`
  - `type InteractionKind = 'button' | 'stringSelect' | 'userSelect' | 'roleSelect' | 'mentionableSelect' | 'channelSelect' | 'modal'`
  - `interactionKind(interaction: JsonObject): InteractionKind | undefined`, `interactionEventName(interaction: JsonObject): InteractionEventName | undefined`, `interactionCustomId(interaction: JsonObject): string | undefined`
  - `flattenModalFields(components: unknown): JsonObject`
  - `interactionItem(eventName: string, interaction: JsonObject, info: { params: Record<string, string>; ack: string }): JsonObject`
  - Fixtures de test : `CODE`, `buttonInteraction(customId, overrides?)`, `selectInteraction(customId, values, componentType?, overrides?)`, `modalInteraction(customId, components, overrides?)`, `interactionPacket(interaction)`.

- [ ] **Step 1 : Écrire les fixtures `test/helpers/interactions.ts`**

```ts
import type { GatewayDispatchPayload } from 'discord.js';
import { packet } from './packets';

/** Interaction token of the fixtures (a neutral name, so lint does not take it for a secret). */
export const CODE = 'code-1';

type Fixture = Record<string, unknown>;

function base(overrides: object): Fixture {
	return {
		id: 'i1',
		token: CODE,
		application_id: 'app',
		guild_id: 'g1',
		channel_id: 'c1',
		locale: 'fr',
		member: { user: { id: 'u1', username: 'alice' }, roles: ['r1'] },
		...overrides,
	};
}

/** The message carrying the components, as Discord sends it with component interactions. */
export function componentMessage(customId: string): Fixture {
	return {
		id: 'm1',
		channel_id: 'c1',
		content: 'Vote',
		flags: 0,
		components: [{ type: 1, components: [{ type: 2, style: 3, label: 'Yes', custom_id: customId }] }],
	};
}

export function buttonInteraction(customId: string, overrides: object = {}): Fixture {
	return base({
		type: 3,
		message: componentMessage(customId),
		data: { custom_id: customId, component_type: 2 },
		...overrides,
	});
}

export function selectInteraction(
	customId: string,
	values: string[],
	componentType = 3,
	overrides: object = {},
): Fixture {
	return base({
		type: 3,
		message: componentMessage(customId),
		data: { custom_id: customId, component_type: componentType, values, resolved: {} },
		...overrides,
	});
}

export function modalInteraction(
	customId: string,
	components: object[],
	overrides: object = {},
): Fixture {
	return base({
		type: 5,
		message: componentMessage('open-form'),
		data: { custom_id: customId, components },
		...overrides,
	});
}

export function interactionPacket(interaction: object): GatewayDispatchPayload {
	return packet('INTERACTION_CREATE', interaction);
}
```

- [ ] **Step 2 : Écrire le test en échec `test/interactions/payload.test.ts`**

```ts
import { describe, expect, it } from 'vitest';
import { EventPipeline } from '../../shared/events/pipeline';
import { EntityStore } from '../../shared/events/store';
import {
	flattenModalFields,
	interactionEventName,
	interactionItem,
	interactionKind,
	isInteractionEvent,
} from '../../shared/interactions/payload';
import {
	buttonInteraction,
	CODE,
	interactionPacket,
	modalInteraction,
	selectInteraction,
} from '../helpers/interactions';

describe('interaction events', () => {
	it('names the event of buttons, the five select menus and modals', () => {
		expect(interactionEventName(buttonInteraction('vote:yes'))).toBe('buttonClick');
		for (const componentType of [3, 5, 6, 7, 8]) {
			expect(interactionEventName(selectInteraction('pick', ['a'], componentType))).toBe(
				'selectMenu',
			);
		}
		expect(interactionKind(selectInteraction('pick', ['1'], 8))).toBe('channelSelect');
		expect(interactionEventName(modalInteraction('form', []))).toBe('modalSubmit');
	});

	it('leaves commands and autocomplete to the raw event', () => {
		expect(interactionEventName({ type: 2, data: { name: 'ping' } })).toBeUndefined();
		expect(interactionEventName({ type: 4, data: { name: 'ping' } })).toBeUndefined();
		expect(isInteractionEvent('buttonClick')).toBe(true);
		expect(isInteractionEvent('messageCreate')).toBe(false);
	});
});

describe('flattenModalFields', () => {
	it('reads every modal field by custom ID', () => {
		expect(
			flattenModalFields([
				{ type: 10, id: 1 },
				{ type: 18, id: 2, component: { type: 4, custom_id: 'title', value: 'Bug' } },
				{ type: 18, id: 3, component: { type: 3, custom_id: 'priority', values: ['high'] } },
				{ type: 18, id: 4, component: { type: 21, custom_id: 'impact', value: null } },
				{ type: 18, id: 5, component: { type: 22, custom_id: 'areas', values: ['ui', 'api'] } },
				{ type: 18, id: 6, component: { type: 23, custom_id: 'confirm', value: true } },
				{ type: 18, id: 7, component: { type: 19, custom_id: 'logs', values: ['att1'] } },
				{ type: 1, components: [{ type: 4, custom_id: 'legacy', value: 'old style' }] },
			]),
		).toEqual({
			title: 'Bug',
			priority: ['high'],
			impact: null,
			areas: ['ui', 'api'],
			confirm: true,
			logs: ['att1'],
			legacy: 'old style',
		});
	});
});

describe('interactionItem', () => {
	it('builds the trigger item of a button click', () => {
		const interaction = buttonInteraction('vote:yes:42');
		expect(
			interactionItem('buttonClick', interaction, {
				params: { choice: 'yes', id: '42' },
				ack: 'deferred_update',
			}),
		).toEqual({
			event: 'buttonClick',
			type: 'button',
			custom_id: 'vote:yes:42',
			params: { choice: 'yes', id: '42' },
			values: [],
			fields: {},
			resolved: {},
			user: { id: 'u1', username: 'alice' },
			member: { user: { id: 'u1', username: 'alice' }, roles: ['r1'] },
			guild_id: 'g1',
			channel_id: 'c1',
			message: interaction.message,
			locale: 'fr',
			ack: 'deferred_update',
			interaction,
			_interaction: { id: 'i1', token: CODE, application_id: 'app' },
		});
	});

	it('includes select values and modal fields', () => {
		expect(
			interactionItem('selectMenu', selectInteraction('pick', ['a', 'b']), {
				params: {},
				ack: 'pending',
			}),
		).toMatchObject({ type: 'stringSelect', values: ['a', 'b'] });
		const modal = modalInteraction('form', [
			{ type: 18, component: { type: 4, custom_id: 'name', value: 'Ann' } },
		]);
		expect(
			interactionItem('modalSubmit', modal, { params: {}, ack: 'deferred_update' }),
		).toMatchObject({ type: 'modal', fields: { name: 'Ann' } });
	});

	it('takes the user of a DM interaction from the user field', () => {
		const dm = buttonInteraction('x', {
			guild_id: undefined,
			member: undefined,
			user: { id: 'u9' },
		});
		expect(interactionItem('buttonClick', dm, { params: {}, ack: 'pending' })).toMatchObject({
			user: { id: 'u9' },
			member: null,
			guild_id: null,
		});
	});
});

describe('pipeline', () => {
	it('turns INTERACTION_CREATE into the interaction event plus raw', () => {
		const pipeline = new EventPipeline(
			new EntityStore({ messagesPerChannel: 10, messageLifetimeMs: 0 }),
		);
		const events = pipeline.ingest(interactionPacket(buttonInteraction('vote:yes')));
		expect(events.map((event) => event.name)).toEqual(['buttonClick', 'raw']);
		const command = pipeline.ingest(interactionPacket({ type: 2, id: 'c', data: { name: 'ping' } }));
		expect(command.map((event) => event.name)).toEqual(['raw']);
	});
});
```

Dans `test/events/catalog.test.ts` :
- remplacer les trois `95` du test `defines 95 events with unique names and labels` par `98` (et le titre par `defines 98 events with unique names and labels`) ;
- retirer `'INTERACTION_CREATE',` de `handledElsewhere` ;
- ajouter dans le `describe` :

```ts
	it('lists the interaction events without intents', () => {
		for (const name of ['buttonClick', 'selectMenu', 'modalSubmit']) {
			expect(getEventDefinition(name)).toMatchObject({
				packets: ['INTERACTION_CREATE'],
				intents: [],
				filters: ['guild', 'channel', 'user', 'role', 'scope'],
				derived: false,
			});
		}
	});
```

- [ ] **Step 3 : Vérifier que les tests échouent**

Run : `npx vitest run test/interactions/payload.test.ts test/events/catalog.test.ts`
Attendu : FAIL — module `shared/interactions/payload` introuvable ; catalogue à 95 événements.

- [ ] **Step 4 : Implémenter `shared/interactions/payload.ts`**

```ts
import { ComponentType, InteractionType } from 'discord.js';
import { getObject, getString, objects, strings, type JsonObject } from '../events/json';

export const INTERACTION_EVENTS = ['buttonClick', 'selectMenu', 'modalSubmit'] as const;

export type InteractionEventName = (typeof INTERACTION_EVENTS)[number];

const EVENT_NAMES: ReadonlySet<string> = new Set(INTERACTION_EVENTS);

export function isInteractionEvent(name: string): name is InteractionEventName {
	return EVENT_NAMES.has(name);
}

export type InteractionKind =
	| 'button'
	| 'stringSelect'
	| 'userSelect'
	| 'roleSelect'
	| 'mentionableSelect'
	| 'channelSelect'
	| 'modal';

const SELECT_KINDS: Readonly<Partial<Record<number, InteractionKind>>> = {
	[ComponentType.StringSelect]: 'stringSelect',
	[ComponentType.UserSelect]: 'userSelect',
	[ComponentType.RoleSelect]: 'roleSelect',
	[ComponentType.MentionableSelect]: 'mentionableSelect',
	[ComponentType.ChannelSelect]: 'channelSelect',
};

/** Kind of a component or modal interaction; undefined for commands, autocomplete and pings. */
export function interactionKind(interaction: JsonObject): InteractionKind | undefined {
	if (interaction.type === InteractionType.ModalSubmit) {
		return 'modal';
	}
	if (interaction.type !== InteractionType.MessageComponent) {
		return undefined;
	}
	const componentType = getObject(interaction, 'data')?.component_type;
	if (componentType === ComponentType.Button) {
		return 'button';
	}
	return typeof componentType === 'number' ? SELECT_KINDS[componentType] : undefined;
}

export function interactionEventName(interaction: JsonObject): InteractionEventName | undefined {
	const kind = interactionKind(interaction);
	if (kind === undefined) {
		return undefined;
	}
	if (kind === 'button') {
		return 'buttonClick';
	}
	return kind === 'modal' ? 'modalSubmit' : 'selectMenu';
}

export function interactionCustomId(interaction: JsonObject): string | undefined {
	return getString(getObject(interaction, 'data'), 'custom_id');
}

/**
 * Answers of a modal by custom ID: text inputs and radio groups give a string (or null),
 * selects, checkbox groups and file uploads a list, a checkbox a boolean.
 */
export function flattenModalFields(components: unknown): JsonObject {
	const fields: JsonObject = {};
	const visit = (component: JsonObject): void => {
		const wrapped = getObject(component, 'component');
		if (wrapped) {
			visit(wrapped);
			return;
		}
		const children = objects(component.components);
		if (children.length > 0) {
			children.forEach(visit);
			return;
		}
		const customId = getString(component, 'custom_id');
		if (customId === undefined) {
			return;
		}
		if (Array.isArray(component.values)) {
			fields[customId] = strings(component.values);
		} else if ('value' in component) {
			fields[customId] = component.value === undefined ? null : component.value;
		}
	};
	objects(components).forEach(visit);
	return fields;
}

/** The item a Discord Bot Trigger emits for an interaction (spec Phase 2 §7.4). */
export function interactionItem(
	eventName: string,
	interaction: JsonObject,
	info: { params: Record<string, string>; ack: string },
): JsonObject {
	const data = getObject(interaction, 'data') ?? {};
	const member = getObject(interaction, 'member');
	const kind = interactionKind(interaction);
	return {
		event: eventName,
		type: kind ?? null,
		custom_id: getString(data, 'custom_id') ?? null,
		params: info.params,
		values: strings(data.values),
		fields: kind === 'modal' ? flattenModalFields(data.components) : {},
		resolved: getObject(data, 'resolved') ?? {},
		user: getObject(member, 'user') ?? getObject(interaction, 'user') ?? null,
		member: member ?? null,
		guild_id: getString(interaction, 'guild_id') ?? null,
		channel_id:
			getString(interaction, 'channel_id') ??
			getString(getObject(interaction, 'channel'), 'id') ??
			null,
		message: getObject(interaction, 'message') ?? null,
		locale: getString(interaction, 'locale') ?? null,
		ack: info.ack,
		interaction,
		_interaction: {
			id: getString(interaction, 'id') ?? '',
			token: getString(interaction, 'token') ?? '',
			application_id: getString(interaction, 'application_id') ?? '',
		},
	};
}
```

- [ ] **Step 5 : Implémenter `shared/events/handlers/interactions.ts`**

```ts
import { GatewayDispatchEvents } from 'discord.js';
import { interactionEventName } from '../../interactions/payload';
import { toJson } from '../json';
import { created, type HandlerMap } from './helpers';

/** Component and modal interactions; commands and autocomplete stay raw-only until Phase 3. */
export const interactionHandlers: HandlerMap = {
	[GatewayDispatchEvents.InteractionCreate]: (packet) => {
		const interaction = toJson(packet.d);
		const name = interactionEventName(interaction);
		return name === undefined ? [] : [created(name, packet, interaction)];
	},
};
```

Dans `shared/events/pipeline.ts`, ajouter `import { interactionHandlers } from './handlers/interactions';` et `...interactionHandlers,` à la fin de l'objet `HANDLERS`.

- [ ] **Step 6 : Ajouter les événements au catalogue (`shared/events/catalog.ts`)**

Après `const GUILD_USER_FILTERS: FilterKey[] = ['guild', 'user'];` :

```ts
const INTERACTION_FILTERS: FilterKey[] = ['guild', 'channel', 'user', 'role', 'scope'];
```

Juste avant le commentaire `// Raw` de `EVENT_CATALOG` :

```ts
	// Interactions
	event(
		'buttonClick',
		'Interaction: Button Clicked',
		'A user clicked a button of a message sent by the bot',
		[G.InteractionCreate],
		[],
		INTERACTION_FILTERS,
	),
	event(
		'selectMenu',
		'Interaction: Select Menu Used',
		'A user picked values in a string, user, role, mentionable or channel select menu of the bot',
		[G.InteractionCreate],
		[],
		INTERACTION_FILTERS,
	),
	event(
		'modalSubmit',
		'Interaction: Modal Submitted',
		'A user submitted a modal shown by the bot',
		[G.InteractionCreate],
		[],
		INTERACTION_FILTERS,
	),
```

- [ ] **Step 7 : Vérifier que les tests passent**

Run : `npx vitest run test/interactions test/events test/trigger`
Attendu : PASS (payload : 7, catalog : +1 test, le reste inchangé).

- [ ] **Step 8 : Prettier, typecheck, lint, build, commit**

Run : `npx prettier --write shared test && npx tsc --noEmit -p tsconfig.json && npm run lint && npm run build`
Attendu : aucune erreur.

```bash
git add shared test
git commit -m "feat: add interaction events and the interaction trigger item" -m "Co-Authored-By: Claude Opus 5.5 (1M context) <noreply@anthropic.com>"
```

---

### Task 2 : Règles de routage par `custom_id`

**Files:**
- Create: `shared/interactions/rules.ts`
- Test: `test/interactions/rules.test.ts`

**Interfaces:**
- Consumes (2a) : `DiscordInputError` (`shared/api/errors.ts`).
- Produces :
  - `type RuleOperator = 'equals' | 'startsWith' | 'template' | 'regex'`
  - `type AckOverride = 'default' | 'deferUpdate' | 'deferReply' | 'deferReplyEphemeral' | 'workflow'`
  - `interface RuleInput { name: string; operator: RuleOperator; value: string; ack: AckOverride }`
  - `interface RouteRule extends RuleInput { output: number; rank: number; pattern?: RegExp }`
  - `interface RouteTable { mode: 'single' | 'rules'; rules: RouteRule[]; fallbackOutput?: number; outputCount: number }`
  - `interface RouteMatch { output: number; rank: number; params: Record<string, string>; ack: AckOverride }`
  - `RANKS` (`equals` 1, `template` 2, `startsWith` 3, `regex` 4, `fallback` 5)
  - `compileTemplate(template: string, location?: string): RegExp`
  - `buildRouteTable(mode: 'single' | 'rules', rules: RuleInput[], fallback: boolean): RouteTable`
  - `matchRoute(table: RouteTable, customId: string): RouteMatch | undefined`

- [ ] **Step 1 : Écrire le test en échec `test/interactions/rules.test.ts`**

```ts
import { describe, expect, it } from 'vitest';
import {
	buildRouteTable,
	compileTemplate,
	matchRoute,
	type RuleInput,
} from '../../shared/interactions/rules';

const rule = (operator: RuleInput['operator'], value: string, name = ''): RuleInput => ({
	name,
	operator,
	value,
	ack: 'default',
});

describe('compileTemplate (Review Focus 4)', () => {
	it('captures named parts lazily and matches literal parts as typed', () => {
		const pattern = compileTemplate('ticket.close(1):{id}');
		expect(pattern.exec('ticket.close(1):42')?.groups).toEqual({ id: '42' });
		expect(pattern.test('ticketXclose(1):42')).toBe(false);
		expect(compileTemplate('vote:{choice}:{id}').exec('vote:yes:42:extra')?.groups).toEqual({
			choice: 'yes',
			id: '42:extra',
		});
		expect(compileTemplate('vote:{choice}').test('vote:')).toBe(false);
		expect(compileTemplate('vote:{choice}').test('xvote:yes')).toBe(false);
	});

	it('rejects invalid and repeated parameter names', () => {
		expect(() => compileTemplate('a:{bad-name}', 'Rule 2')).toThrow(
			'Rule 2: "{bad-name}" is not a valid parameter name',
		);
		expect(() => compileTemplate('{id}:{id}')).toThrow(
			'Template: the parameter {id} appears twice',
		);
	});
});

describe('buildRouteTable', () => {
	it('names outputs and adds the fallback last', () => {
		const table = buildRouteTable(
			'rules',
			[rule('equals', 'vote:yes', 'Yes'), rule('equals', 'vote:no')],
			true,
		);
		expect(table.rules.map((entry) => entry.name)).toEqual(['Yes', 'Rule 2']);
		expect(table.fallbackOutput).toBe(2);
		expect(table.outputCount).toBe(3);
		expect(buildRouteTable('single', [], false)).toEqual({
			mode: 'single',
			rules: [],
			outputCount: 1,
		});
	});

	it('explains invalid rules', () => {
		expect(() => buildRouteTable('rules', [rule('equals', '')], false)).toThrow(
			'Rule 1: the value is empty',
		);
		expect(() => buildRouteTable('rules', [rule('regex', '(')], false)).toThrow(
			/^Rule 1: invalid regular expression/,
		);
		expect(() => buildRouteTable('rules', [], false)).toThrow(
			'Add at least one routing rule, or turn on the fallback output',
		);
	});
});

describe('matchRoute', () => {
	const table = buildRouteTable(
		'rules',
		[
			rule('regex', '^vote:(?<choice>\\w+)$'),
			rule('startsWith', 'vote:'),
			rule('template', 'vote:{choice}'),
			rule('equals', 'vote:yes'),
		],
		true,
	);

	it('prefers equals, then template, then starts with, then regex', () => {
		expect(matchRoute(table, 'vote:yes')).toEqual({
			output: 3,
			rank: 1,
			params: {},
			ack: 'default',
		});
		expect(matchRoute(table, 'vote:no')).toEqual({
			output: 2,
			rank: 2,
			params: { choice: 'no' },
			ack: 'default',
		});
	});

	it('uses regex groups as parameters and falls back last', () => {
		const regexOnly = buildRouteTable('rules', [rule('regex', '^ticket-(?<id>\\d+)$')], false);
		expect(matchRoute(regexOnly, 'ticket-7')?.params).toEqual({ id: '7' });
		expect(matchRoute(regexOnly, 'other')).toBeUndefined();
		expect(matchRoute(table, 'other')).toEqual({
			output: 4,
			rank: 5,
			params: {},
			ack: 'default',
		});
	});

	it('routes everything to the single output', () => {
		expect(matchRoute(buildRouteTable('single', [], false), 'anything')).toEqual({
			output: 0,
			rank: 5,
			params: {},
			ack: 'default',
		});
	});

	it('keeps the first rule among equally specific ones', () => {
		const twice = buildRouteTable('rules', [rule('startsWith', 'a'), rule('startsWith', 'ab')], false);
		expect(matchRoute(twice, 'abc')?.output).toBe(0);
	});
});
```

- [ ] **Step 2 : Vérifier que le test échoue**

Run : `npx vitest run test/interactions/rules.test.ts`
Attendu : FAIL — module `shared/interactions/rules` introuvable.

- [ ] **Step 3 : Implémenter `shared/interactions/rules.ts`**

```ts
import { DiscordInputError } from '../api/errors';

export type RuleOperator = 'equals' | 'startsWith' | 'template' | 'regex';

export type AckOverride =
	| 'default'
	| 'deferUpdate'
	| 'deferReply'
	| 'deferReplyEphemeral'
	| 'workflow';

export interface RuleInput {
	name: string;
	operator: RuleOperator;
	value: string;
	ack: AckOverride;
}

export interface RouteRule extends RuleInput {
	/** Index of the trigger output this rule sends to. */
	output: number;
	rank: number;
	pattern?: RegExp;
}

export interface RouteTable {
	mode: 'single' | 'rules';
	rules: RouteRule[];
	fallbackOutput?: number;
	outputCount: number;
}

export interface RouteMatch {
	output: number;
	/** Lower is more specific; decides which trigger owns an interaction. */
	rank: number;
	params: Record<string, string>;
	ack: AckOverride;
}

export const RANKS: Readonly<Record<RuleOperator | 'fallback', number>> = {
	equals: 1,
	template: 2,
	startsWith: 3,
	regex: 4,
	fallback: 5,
};

const PLACEHOLDER = /\{([^{}]*)\}/g;
const PARAMETER_NAME = /^[A-Za-z_][A-Za-z0-9_]*$/;

function escapeRegExp(text: string): string {
	return text.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

/** `vote:{choice}:{id}` → `/^vote:(?<choice>.+?):(?<id>.+?)$/`; the other parts match as typed. */
export function compileTemplate(template: string, location = 'Template'): RegExp {
	const names = new Set<string>();
	let source = '^';
	let last = 0;
	for (const match of template.matchAll(PLACEHOLDER)) {
		const name = match[1];
		if (!PARAMETER_NAME.test(name)) {
			throw new DiscordInputError(
				`${location}: "{${name}}" is not a valid parameter name`,
				'Use letters, digits and underscores, e.g. {ticket_id}',
			);
		}
		if (names.has(name)) {
			throw new DiscordInputError(`${location}: the parameter {${name}} appears twice`);
		}
		names.add(name);
		const start = match.index ?? 0;
		source += `${escapeRegExp(template.slice(last, start))}(?<${name}>.+?)`;
		last = start + match[0].length;
	}
	return new RegExp(`${source}${escapeRegExp(template.slice(last))}$`);
}

function compileRule(rule: RuleInput, index: number): RouteRule {
	const location = `Rule ${index + 1}`;
	if (rule.value === '') {
		throw new DiscordInputError(`${location}: the value is empty`);
	}
	const compiled: RouteRule = {
		...rule,
		name: rule.name.trim() === '' ? location : rule.name.trim(),
		output: index,
		rank: RANKS[rule.operator],
	};
	if (rule.operator === 'template') {
		return { ...compiled, pattern: compileTemplate(rule.value, location) };
	}
	if (rule.operator !== 'regex') {
		return compiled;
	}
	let pattern: RegExp | undefined;
	let failure = 'unknown error';
	try {
		pattern = new RegExp(rule.value);
	} catch (error) {
		failure = error instanceof Error ? error.message : String(error);
	}
	if (pattern === undefined) {
		throw new DiscordInputError(`${location}: invalid regular expression (${failure})`);
	}
	return { ...compiled, pattern };
}

export function buildRouteTable(
	mode: 'single' | 'rules',
	rules: RuleInput[],
	fallback: boolean,
): RouteTable {
	if (mode === 'single') {
		return { mode, rules: [], outputCount: 1 };
	}
	const compiled = rules.map((rule, index) => compileRule(rule, index));
	if (compiled.length === 0 && !fallback) {
		throw new DiscordInputError('Add at least one routing rule, or turn on the fallback output');
	}
	return {
		mode,
		rules: compiled,
		fallbackOutput: fallback ? compiled.length : undefined,
		outputCount: compiled.length + (fallback ? 1 : 0),
	};
}

function testRule(rule: RouteRule, customId: string): Record<string, string> | undefined {
	switch (rule.operator) {
		case 'equals':
			return customId === rule.value ? {} : undefined;
		case 'startsWith':
			return customId.startsWith(rule.value) ? {} : undefined;
		default: {
			const match = rule.pattern?.exec(customId);
			return match ? { ...match.groups } : undefined;
		}
	}
}

/**
 * The most specific matching rule (equals → template → starts with → regex, then rule order),
 * else the fallback output; single-output triggers take every interaction in their scope.
 */
export function matchRoute(table: RouteTable, customId: string): RouteMatch | undefined {
	if (table.mode === 'single') {
		return { output: 0, rank: RANKS.fallback, params: {}, ack: 'default' };
	}
	let best: RouteMatch | undefined;
	for (const rule of table.rules) {
		const params = testRule(rule, customId);
		if (params !== undefined && (best === undefined || rule.rank < best.rank)) {
			best = { output: rule.output, rank: rule.rank, params, ack: rule.ack };
		}
	}
	if (best !== undefined) {
		return best;
	}
	return table.fallbackOutput === undefined
		? undefined
		: { output: table.fallbackOutput, rank: RANKS.fallback, params: {}, ack: 'default' };
}
```

- [ ] **Step 4 : Vérifier que le test passe**

Run : `npx vitest run test/interactions/rules.test.ts`
Attendu : PASS (8 tests).

- [ ] **Step 5 : Prettier, typecheck, lint, build, commit**

Run : `npx prettier --write shared test && npx tsc --noEmit -p tsconfig.json && npm run lint && npm run build`

```bash
git add shared test
git commit -m "feat: add custom ID routing rules with templates and regular expressions" -m "Co-Authored-By: Claude Opus 5.5 (1M context) <noreply@anthropic.com>"
```

---

### Task 3 : `InteractionStateStore` et réponses d'interaction

**Files:**
- Create: `shared/interactions/store.ts`, `shared/interactions/respond.ts`
- Test: `test/interactions/store.test.ts`, `test/interactions/respond.test.ts`

**Interfaces:**
- Consumes : `InteractionKind` (Task 1), `RestLike` (2a, `shared/connection/client.ts`), `BuiltMessage` (2a, `shared/builders/message/types.ts`), `isJsonObject`, `JsonObject`.
- Produces :
  - `type AckState = 'pending' | 'deferred_update' | 'deferred_reply' | 'replied' | 'updated' | 'modal' | 'failed'`
  - `interface InteractionRecord { readonly id: string; readonly token: string; readonly applicationId: string; readonly kind: InteractionKind; ack: AckState; readonly createdAt: number }`
  - `INTERACTION_TTL_MS = 900_000`
  - `class InteractionStateStore { constructor(now?: () => number, ttlMs?: number); add(record: Omit<InteractionRecord, 'ack' | 'createdAt'>): InteractionRecord; get(id): InteractionRecord | undefined; tryAcknowledge(id, next: Exclude<AckState, 'pending'>): boolean; mark(id, state: AckState): void; readonly size: number }`
  - `deferUpdateResponse()`, `deferReplyResponse(ephemeral)`, `replyResponse(message: JsonObject, ephemeral)`, `updateResponse(message: JsonObject)`, `modalResponse(modal: JsonObject)` → `JsonObject`
  - `sendInteractionResponse(rest, id, token, response: JsonObject, files?: RawFile[]): Promise<void>`
  - `editOriginal(rest, applicationId, token, message: BuiltMessage): Promise<JsonObject>`, `getOriginal(rest, applicationId, token)`, `deleteOriginal(rest, applicationId, token): Promise<void>`
  - `sendFollowUp(rest, applicationId, token, message: BuiltMessage, ephemeral: boolean): Promise<JsonObject>`, `editFollowUp(rest, applicationId, token, messageId, message)`, `deleteFollowUp(rest, applicationId, token, messageId): Promise<void>`

- [ ] **Step 1 : Écrire les tests en échec**

`test/interactions/store.test.ts` :

```ts
import { describe, expect, it } from 'vitest';
import { InteractionStateStore } from '../../shared/interactions/store';
import { CODE } from '../helpers/interactions';

const record = { id: 'i1', token: CODE, applicationId: 'app', kind: 'button' as const };

describe('InteractionStateStore', () => {
	it('lets only the first acknowledgement through (Review Focus 3)', () => {
		const store = new InteractionStateStore();
		store.add(record);
		expect(store.tryAcknowledge('i1', 'replied')).toBe(true);
		expect(store.tryAcknowledge('i1', 'deferred_update')).toBe(false);
		expect(store.get('i1')?.ack).toBe('replied');
		expect(store.tryAcknowledge('unknown', 'replied')).toBe(false);
	});

	it('forgets interactions after 15 minutes', () => {
		let now = 1_000;
		const store = new InteractionStateStore(() => now);
		store.add(record);
		now += 15 * 60_000;
		expect(store.get('i1')).toBeDefined();
		now += 1;
		expect(store.get('i1')).toBeUndefined();
		expect(store.size).toBe(0);
	});

	it('keeps the first record of an interaction and records later states', () => {
		const store = new InteractionStateStore();
		store.add(record);
		store.tryAcknowledge('i1', 'deferred_reply');
		expect(store.add(record).ack).toBe('deferred_reply');
		store.mark('i1', 'replied');
		expect(store.get('i1')?.ack).toBe('replied');
	});
});
```

`test/interactions/respond.test.ts` :

```ts
import { describe, expect, it } from 'vitest';
import {
	deferReplyResponse,
	deferUpdateResponse,
	deleteFollowUp,
	deleteOriginal,
	editFollowUp,
	editOriginal,
	getOriginal,
	modalResponse,
	replyResponse,
	sendFollowUp,
	sendInteractionResponse,
	updateResponse,
} from '../../shared/interactions/respond';
import { FakeRest } from '../helpers/fakeRest';
import { CODE } from '../helpers/interactions';

describe('interaction responses', () => {
	it('builds the response bodies', () => {
		expect(deferUpdateResponse()).toEqual({ type: 6 });
		expect(deferReplyResponse(false)).toEqual({ type: 5 });
		expect(deferReplyResponse(true)).toEqual({ type: 5, data: { flags: 64 } });
		expect(replyResponse({ content: 'Hi', flags: 4096 }, true)).toEqual({
			type: 4,
			data: { content: 'Hi', flags: 4096 | 64 },
		});
		expect(updateResponse({ content: 'Done' })).toEqual({ type: 7, data: { content: 'Done' } });
		const modal = { title: 'T', custom_id: 'm', components: [] };
		expect(modalResponse(modal)).toEqual({ type: 9, data: modal });
	});

	it('calls the interaction and webhook routes', async () => {
		const rest = new FakeRest();
		const message = { body: { content: 'Hi' }, files: [] };
		await sendInteractionResponse(rest as never, 'i1', CODE, deferUpdateResponse());
		await editOriginal(rest as never, 'app', CODE, message);
		await getOriginal(rest as never, 'app', CODE);
		await deleteOriginal(rest as never, 'app', CODE);
		await sendFollowUp(rest as never, 'app', CODE, message, true);
		await editFollowUp(rest as never, 'app', CODE, 'm2', message);
		await deleteFollowUp(rest as never, 'app', CODE, 'm2');
		expect(rest.calls.map((call) => [call.method, call.route, call.body ?? null])).toEqual([
			['POST', `/interactions/i1/${CODE}/callback`, { type: 6 }],
			['PATCH', `/webhooks/app/${CODE}/messages/%40original`, { content: 'Hi' }],
			['GET', `/webhooks/app/${CODE}/messages/%40original`, null],
			['DELETE', `/webhooks/app/${CODE}/messages/%40original`, null],
			['POST', `/webhooks/app/${CODE}`, { content: 'Hi', flags: 64 }],
			['PATCH', `/webhooks/app/${CODE}/messages/m2`, { content: 'Hi' }],
			['DELETE', `/webhooks/app/${CODE}/messages/m2`, null],
		]);
	});

	it('uploads files with a reply', async () => {
		const rest = new FakeRest();
		const file = { name: 'a.txt', data: Buffer.from('a') };
		await sendInteractionResponse(
			rest as never,
			'i1',
			CODE,
			replyResponse({ content: 'File' }, false),
			[file],
		);
		expect(rest.calls[0].files).toEqual([file]);
	});
});
```

- [ ] **Step 2 : Vérifier que les tests échouent**

Run : `npx vitest run test/interactions/store.test.ts test/interactions/respond.test.ts`
Attendu : FAIL — modules `store` et `respond` introuvables.

- [ ] **Step 3 : Implémenter `shared/interactions/store.ts`**

```ts
import type { InteractionKind } from './payload';

export type AckState =
	| 'pending'
	| 'deferred_update'
	| 'deferred_reply'
	| 'replied'
	| 'updated'
	| 'modal'
	| 'failed';

export interface InteractionRecord {
	readonly id: string;
	readonly token: string;
	readonly applicationId: string;
	readonly kind: InteractionKind;
	ack: AckState;
	readonly createdAt: number;
}

/** Interaction tokens are valid for 15 minutes. */
export const INTERACTION_TTL_MS = 15 * 60_000;

/** Interactions received by one connection, so actions can answer them the right way. */
export class InteractionStateStore {
	private readonly records = new Map<string, InteractionRecord>();

	constructor(
		private readonly now: () => number = Date.now,
		private readonly ttlMs = INTERACTION_TTL_MS,
	) {}

	add(record: Omit<InteractionRecord, 'ack' | 'createdAt'>): InteractionRecord {
		this.prune();
		const existing = this.records.get(record.id);
		if (existing !== undefined) {
			return existing;
		}
		const created: InteractionRecord = { ...record, ack: 'pending', createdAt: this.now() };
		this.records.set(record.id, created);
		return created;
	}

	get(id: string): InteractionRecord | undefined {
		const record = this.records.get(id);
		if (record === undefined) {
			return undefined;
		}
		if (this.now() - record.createdAt > this.ttlMs) {
			this.records.delete(id);
			return undefined;
		}
		return record;
	}

	/**
	 * Claims the first acknowledgement of a pending interaction. Reading and writing happen in
	 * the same synchronous call, so an automatic defer and a workflow answer never both send one.
	 */
	tryAcknowledge(id: string, next: Exclude<AckState, 'pending'>): boolean {
		const record = this.get(id);
		if (record === undefined || record.ack !== 'pending') {
			return false;
		}
		record.ack = next;
		return true;
	}

	/** Records what happened after the acknowledgement (reply sent, failure…). */
	mark(id: string, state: AckState): void {
		const record = this.get(id);
		if (record !== undefined) {
			record.ack = state;
		}
	}

	get size(): number {
		this.prune();
		return this.records.size;
	}

	private prune(): void {
		const oldest = this.now() - this.ttlMs;
		for (const [id, record] of this.records) {
			if (record.createdAt < oldest) {
				this.records.delete(id);
			}
		}
	}
}
```

- [ ] **Step 4 : Implémenter `shared/interactions/respond.ts`**

```ts
import { InteractionResponseType, MessageFlags, Routes, type RawFile } from 'discord.js';
import type { BuiltMessage } from '../builders/message/types';
import type { RestLike } from '../connection/client';
import { isJsonObject, type JsonObject } from '../events/json';

function withEphemeral(body: JsonObject, ephemeral: boolean): JsonObject {
	if (!ephemeral) {
		return body;
	}
	const flags = typeof body.flags === 'number' ? body.flags : 0;
	return { ...body, flags: flags | MessageFlags.Ephemeral };
}

function filesOption(files: RawFile[]): { files?: RawFile[] } {
	return files.length > 0 ? { files } : {};
}

function json(value: unknown): JsonObject {
	return isJsonObject(value) ? value : {};
}

export function deferUpdateResponse(): JsonObject {
	return { type: InteractionResponseType.DeferredMessageUpdate };
}

export function deferReplyResponse(ephemeral: boolean): JsonObject {
	return ephemeral
		? {
				type: InteractionResponseType.DeferredChannelMessageWithSource,
				data: { flags: MessageFlags.Ephemeral },
			}
		: { type: InteractionResponseType.DeferredChannelMessageWithSource };
}

export function replyResponse(message: JsonObject, ephemeral: boolean): JsonObject {
	return {
		type: InteractionResponseType.ChannelMessageWithSource,
		data: withEphemeral(message, ephemeral),
	};
}

export function updateResponse(message: JsonObject): JsonObject {
	return { type: InteractionResponseType.UpdateMessage, data: message };
}

export function modalResponse(modal: JsonObject): JsonObject {
	return { type: InteractionResponseType.Modal, data: modal };
}

/** First answer to an interaction; the interaction token authenticates it, not the bot token. */
export async function sendInteractionResponse(
	rest: RestLike,
	id: string,
	token: string,
	response: JsonObject,
	files: RawFile[] = [],
): Promise<void> {
	await rest.post(Routes.interactionCallback(id, token), {
		body: response,
		auth: false,
		...filesOption(files),
	});
}

export async function editOriginal(
	rest: RestLike,
	applicationId: string,
	token: string,
	message: BuiltMessage,
): Promise<JsonObject> {
	return json(
		await rest.patch(Routes.webhookMessage(applicationId, token, '@original'), {
			body: message.body,
			auth: false,
			...filesOption(message.files),
		}),
	);
}

export async function getOriginal(
	rest: RestLike,
	applicationId: string,
	token: string,
): Promise<JsonObject> {
	return json(
		await rest.get(Routes.webhookMessage(applicationId, token, '@original'), { auth: false }),
	);
}

export async function deleteOriginal(
	rest: RestLike,
	applicationId: string,
	token: string,
): Promise<void> {
	await rest.delete(Routes.webhookMessage(applicationId, token, '@original'), { auth: false });
}

export async function sendFollowUp(
	rest: RestLike,
	applicationId: string,
	token: string,
	message: BuiltMessage,
	ephemeral: boolean,
): Promise<JsonObject> {
	return json(
		await rest.post(Routes.webhook(applicationId, token), {
			body: withEphemeral(message.body, ephemeral),
			auth: false,
			...filesOption(message.files),
		}),
	);
}

export async function editFollowUp(
	rest: RestLike,
	applicationId: string,
	token: string,
	messageId: string,
	message: BuiltMessage,
): Promise<JsonObject> {
	return json(
		await rest.patch(Routes.webhookMessage(applicationId, token, messageId), {
			body: message.body,
			auth: false,
			...filesOption(message.files),
		}),
	);
}

export async function deleteFollowUp(
	rest: RestLike,
	applicationId: string,
	token: string,
	messageId: string,
): Promise<void> {
	await rest.delete(Routes.webhookMessage(applicationId, token, messageId), { auth: false });
}
```

- [ ] **Step 5 : Vérifier que les tests passent**

Run : `npx vitest run test/interactions`
Attendu : PASS (store : 3, respond : 3, plus Tasks 1-2).

- [ ] **Step 6 : Prettier, typecheck, lint, build, commit**

Run : `npx prettier --write shared test && npx tsc --noEmit -p tsconfig.json && npm run lint && npm run build`

```bash
git add shared test
git commit -m "feat: add the interaction state store and interaction responses" -m "Co-Authored-By: Claude Opus 5.5 (1M context) <noreply@anthropic.com>"
```

---

### Task 4 : `InteractionRouter` et routage des interactions dans la connexion

**Files:**
- Create: `shared/interactions/router.ts`
- Modify: `shared/connection/DiscordConnection.ts`, `shared/connection/registry.ts`
- Test: `test/interactions/router.test.ts`, `test/connection/interactions.test.ts`

**Interfaces:**
- Consumes : `isInteractionEvent`, `interactionCustomId`, `interactionKind` (Task 1), `RouteMatch`, `RANKS` (Task 2), `InteractionStateStore`, `AckState`, `InteractionRecord`, réponses de `respond.ts` (Task 3), `BuiltMessage` (2a), `FilterContext`, `NormalizedEvent`, `ConnectionLogger` (Phase 1).
- Produces :
  - `type DeferKind = 'deferUpdate' | 'deferReply' | 'deferReplyEphemeral'`
  - `type AckPlan = { type: 'deferUpdate' } | { type: 'deferReply'; ephemeral: boolean } | { type: 'reply'; message: BuiltMessage; ephemeral: boolean } | { type: 'modal'; modal: JsonObject } | { type: 'workflow'; afterMs: number; then: DeferKind }`
  - `interface InteractionDelivery { event; context; output: number; params: Record<string, string>; ack: AckState }`
  - `interface InteractionClaim { testMode: boolean; inScope(context): boolean; match(customId): RouteMatch | undefined; allowed(context): boolean; notAllowedReply?: string; ackFor(match: RouteMatch): AckPlan; deliver(delivery): void }`
  - `interface ClaimCandidate { id: number; claim: InteractionClaim }`, `type ReservedHandler = (interaction: JsonObject, customId: string) => Promise<void>`, `RESERVED_PREFIX = 'n8nw:'`
  - `class InteractionRouter { constructor(rest: RestLike, store: InteractionStateStore, logger: ConnectionLogger, reserved?: ReservedHandler); readonly store; route(event, context, candidates): Promise<void>; dispose(): void }`
  - `Subscriber.interactions?: InteractionClaim` ; `DiscordConnection.interactions: InteractionStateStore`
  - `DiscordConnectionRegistry.interactionStore(options): InteractionStateStore | undefined` (ne crée jamais de connexion)

- [ ] **Step 1 : Écrire les tests en échec**

`test/interactions/router.test.ts` :

```ts
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { FilterContext } from '../../shared/events/context';
import type { JsonObject } from '../../shared/events/json';
import type { NormalizedEvent } from '../../shared/events/types';
import {
	InteractionRouter,
	type AckPlan,
	type InteractionClaim,
	type InteractionDelivery,
} from '../../shared/interactions/router';
import { buildRouteTable, matchRoute, type RuleInput } from '../../shared/interactions/rules';
import { InteractionStateStore } from '../../shared/interactions/store';
import { FakeRest } from '../helpers/fakeRest';
import { buttonInteraction, CODE, modalInteraction } from '../helpers/interactions';

const CONTEXT: FilterContext = {
	gatewayType: 'INTERACTION_CREATE',
	guildId: 'g1',
	channelIds: ['c1'],
	userId: 'u1',
	roleIds: ['r1'],
	isBot: false,
	isWebhook: false,
	isSystem: false,
	isSelf: false,
	isDm: false,
	attachmentCount: 0,
	mentionsBot: false,
};
const CALLBACK = `/interactions/i1/${CODE}/callback`;

function event(interaction: JsonObject, name = 'buttonClick'): NormalizedEvent {
	return { name, gatewayType: 'INTERACTION_CREATE', data: interaction, source: interaction };
}

interface ClaimOptions {
	rules?: RuleInput[];
	testMode?: boolean;
	inScope?: boolean;
	allowed?: boolean;
	notAllowedReply?: string;
	ack?: AckPlan;
}

function claim(options: ClaimOptions = {}) {
	const delivered: InteractionDelivery[] = [];
	const table = options.rules
		? buildRouteTable('rules', options.rules, false)
		: buildRouteTable('single', [], false);
	const value: InteractionClaim = {
		testMode: options.testMode ?? false,
		inScope: () => options.inScope ?? true,
		match: (customId) => matchRoute(table, customId),
		allowed: () => options.allowed ?? true,
		notAllowedReply: options.notAllowedReply,
		ackFor: () => options.ack ?? { type: 'deferUpdate' },
		deliver: (delivery) => {
			delivered.push(delivery);
		},
	};
	return { value, delivered };
}

const rule = (operator: RuleInput['operator'], value: string): RuleInput => ({
	name: '',
	operator,
	value,
	ack: 'default',
});

function setup() {
	const rest = new FakeRest();
	const store = new InteractionStateStore();
	const logger = { debug: vi.fn(), info: vi.fn(), warn: vi.fn(), error: vi.fn() };
	const reserved = vi.fn(async () => undefined);
	const router = new InteractionRouter(rest as never, store, logger, reserved);
	return { rest, store, logger, reserved, router };
}

describe('InteractionRouter election', () => {
	it('gives the interaction to the most specific rule only', async () => {
		const { router, rest } = setup();
		const broad = claim({ rules: [rule('startsWith', 'vote:')] });
		const exact = claim({ rules: [rule('equals', 'vote:yes')] });
		await router.route(event(buttonInteraction('vote:yes')), CONTEXT, [
			{ id: 1, claim: broad.value },
			{ id: 2, claim: exact.value },
		]);
		expect(broad.delivered).toHaveLength(0);
		expect(exact.delivered).toMatchObject([{ output: 0, ack: 'deferred_update', params: {} }]);
		expect(rest.calls).toEqual([{ method: 'POST', route: CALLBACK, body: { type: 6 } }]);
	});

	it('lets a test listener win over production (Review Focus 5)', async () => {
		const { router } = setup();
		const production = claim({ rules: [rule('equals', 'vote:yes')] });
		const test = claim({ testMode: true });
		await router.route(event(buttonInteraction('vote:yes')), CONTEXT, [
			{ id: 1, claim: production.value },
			{ id: 2, claim: test.value },
		]);
		expect(test.delivered).toHaveLength(1);
		expect(production.delivered).toHaveLength(0);
	});

	it('keeps the first registered trigger on a tie and warns once', async () => {
		const { router, logger } = setup();
		const first = claim();
		const second = claim();
		const candidates = [
			{ id: 1, claim: first.value },
			{ id: 2, claim: second.value },
		];
		await router.route(event(buttonInteraction('a')), CONTEXT, candidates);
		await router.route(event(buttonInteraction('b', { id: 'i2' })), CONTEXT, candidates);
		expect(first.delivered).toHaveLength(2);
		expect(second.delivered).toHaveLength(0);
		expect(logger.warn).toHaveBeenCalledTimes(1);
	});

	it('ignores interactions nobody claims', async () => {
		const { router, rest, logger } = setup();
		const outside = claim({ inScope: false });
		const other = claim({ rules: [rule('equals', 'other')] });
		await router.route(event(buttonInteraction('vote:yes')), CONTEXT, [
			{ id: 1, claim: outside.value },
			{ id: 2, claim: other.value },
		]);
		expect(rest.calls).toEqual([]);
		expect(logger.debug).toHaveBeenCalled();
	});

	it('hands Send and Wait custom IDs to the reserved handler', async () => {
		const { router, reserved, rest } = setup();
		const any = claim();
		const interaction = buttonInteraction('n8nw:abc');
		await router.route(event(interaction), CONTEXT, [{ id: 1, claim: any.value }]);
		expect(reserved).toHaveBeenCalledWith(interaction, 'n8nw:abc');
		expect(any.delivered).toHaveLength(0);
		expect(rest.calls).toEqual([]);
	});
});

describe('InteractionRouter acknowledgements', () => {
	beforeEach(() => {
		vi.useFakeTimers();
	});

	afterEach(() => {
		vi.useRealTimers();
	});

	it('answers refused users privately, or not at all', async () => {
		const { router, rest } = setup();
		const refused = claim({ allowed: false, notAllowedReply: 'Staff only' });
		await router.route(event(buttonInteraction('x')), CONTEXT, [{ id: 1, claim: refused.value }]);
		expect(refused.delivered).toHaveLength(0);
		expect(rest.calls).toEqual([
			{
				method: 'POST',
				route: CALLBACK,
				body: {
					type: 4,
					data: { content: 'Staff only', allowed_mentions: { parse: [] }, flags: 64 },
				},
			},
		]);
		const silent = claim({ allowed: false });
		await router.route(event(buttonInteraction('x', { id: 'i2' })), CONTEXT, [
			{ id: 1, claim: silent.value },
		]);
		expect(rest.calls).toHaveLength(1);
	});

	it('defers a reply when a modal has no message to update', async () => {
		const { router, rest } = setup();
		const owner = claim();
		const modal = modalInteraction('form', [], { message: undefined });
		await router.route(event(modal, 'modalSubmit'), CONTEXT, [{ id: 1, claim: owner.value }]);
		expect(rest.calls[0].body).toEqual({ type: 5, data: { flags: 64 } });
		expect(owner.delivered[0].ack).toBe('deferred_reply');
	});

	it('replies with a built message and its files', async () => {
		const { router, rest } = setup();
		const file = { name: 'a.txt', data: Buffer.from('a') };
		const owner = claim({
			ack: { type: 'reply', ephemeral: false, message: { body: { content: 'Thanks' }, files: [file] } },
		});
		await router.route(event(buttonInteraction('x')), CONTEXT, [{ id: 1, claim: owner.value }]);
		expect(rest.calls[0]).toMatchObject({
			body: { type: 4, data: { content: 'Thanks' } },
			files: [file],
		});
		expect(owner.delivered[0].ack).toBe('replied');
	});

	it('shows a modal, but never in answer to a modal', async () => {
		const { router, rest } = setup();
		const modal = { title: 'T', custom_id: 'm', components: [] };
		const owner = claim({ ack: { type: 'modal', modal } });
		await router.route(event(buttonInteraction('x')), CONTEXT, [{ id: 1, claim: owner.value }]);
		expect(rest.calls[0].body).toEqual({ type: 9, data: modal });
		const submitted = modalInteraction('form', [], { id: 'i2' });
		await router.route(event(submitted, 'modalSubmit'), CONTEXT, [{ id: 1, claim: owner.value }]);
		expect(rest.calls[1].body).toEqual({ type: 5, data: { flags: 64 } });
	});

	it('defers automatically when the workflow has not answered in time (Review Focus 3)', async () => {
		const { router, rest, store } = setup();
		const owner = claim({ ack: { type: 'workflow', afterMs: 2500, then: 'deferUpdate' } });
		await router.route(event(buttonInteraction('x')), CONTEXT, [{ id: 1, claim: owner.value }]);
		expect(owner.delivered[0].ack).toBe('pending');
		await vi.advanceTimersByTimeAsync(2499);
		expect(rest.calls).toEqual([]);
		await vi.advanceTimersByTimeAsync(1);
		expect(rest.calls).toEqual([{ method: 'POST', route: CALLBACK, body: { type: 6 } }]);
		expect(store.get('i1')?.ack).toBe('deferred_update');

		await router.route(event(buttonInteraction('x', { id: 'i2' })), CONTEXT, [
			{ id: 1, claim: owner.value },
		]);
		expect(store.tryAcknowledge('i2', 'replied')).toBe(true);
		await vi.advanceTimersByTimeAsync(2500);
		expect(rest.calls).toHaveLength(1);
	});

	it('reports a refused acknowledgement as failed', async () => {
		const { router, rest, logger } = setup();
		rest.respond('POST', /\/callback$/, new Error('Unknown interaction'));
		const owner = claim();
		await router.route(event(buttonInteraction('x')), CONTEXT, [{ id: 1, claim: owner.value }]);
		expect(owner.delivered[0].ack).toBe('failed');
		expect(logger.warn).toHaveBeenCalled();
	});
});
```

`test/connection/interactions.test.ts` :

```ts
import { describe, expect, it, vi } from 'vitest';
import { DiscordConnection, type Subscriber } from '../../shared/connection/DiscordConnection';
import { parseCredentials } from '../../shared/connection/options';
import { DiscordConnectionRegistry } from '../../shared/connection/registry';
import type { NormalizedEvent } from '../../shared/events/types';
import type { InteractionClaim, InteractionDelivery } from '../../shared/interactions/router';
import { RANKS } from '../../shared/interactions/rules';
import { FakeGatewayClient } from '../helpers/fakeClient';
import { FakeRest } from '../helpers/fakeRest';
import { buttonInteraction, CODE, interactionPacket } from '../helpers/interactions';

function owner(delivered: InteractionDelivery[]): InteractionClaim {
	return {
		testMode: false,
		inScope: () => true,
		match: () => ({ output: 0, rank: RANKS.fallback, params: {}, ack: 'default' }),
		allowed: () => true,
		ackFor: () => ({ type: 'deferUpdate' }),
		deliver: (delivery) => {
			delivered.push(delivery);
		},
	};
}

function subscriber(
	events: string[],
	received: NormalizedEvent[],
	interactions?: InteractionClaim,
): Subscriber {
	return {
		events: new Set(events),
		onEvent: (event) => {
			received.push(event);
		},
		onFatalError: () => undefined,
		...(interactions ? { interactions } : {}),
	};
}

const logger = () => ({ debug: vi.fn(), info: vi.fn(), warn: vi.fn(), error: vi.fn() });

describe('interaction dispatch', () => {
	it('delivers an interaction to its owner only and keeps raw broadcasting', async () => {
		const rest = new FakeRest();
		const client = new FakeGatewayClient(rest as never);
		const connection = new DiscordConnection(parseCredentials({ botToken: 'token' }), vi.fn(), {
			createClient: () => client,
			logger: logger(),
		});
		const delivered: InteractionDelivery[] = [];
		const plain: NormalizedEvent[] = [];
		const raw: NormalizedEvent[] = [];
		const pending = Promise.all([
			connection.subscribe(subscriber(['buttonClick'], [], owner(delivered))),
			connection.subscribe(subscriber(['buttonClick'], plain)),
			connection.subscribe(subscriber(['raw'], raw)),
		]);
		client.emitReady();
		await pending;
		client.emitPacket(interactionPacket(buttonInteraction('vote:yes')));
		await vi.waitFor(() => expect(delivered).toHaveLength(1));
		expect(plain).toEqual([]);
		expect(raw.map((event) => event.gatewayType)).toEqual(['INTERACTION_CREATE']);
		expect(connection.interactions.get('i1')?.ack).toBe('deferred_update');
		expect(rest.calls.map((call) => call.route)).toEqual([`/interactions/i1/${CODE}/callback`]);
		await connection.close();
	});

	it('exposes the interaction store of a token through the registry', async () => {
		const client = new FakeGatewayClient(new FakeRest() as never);
		const registry = new DiscordConnectionRegistry({ createClient: () => client, logger: logger() });
		const options = parseCredentials({ botToken: 'token' });
		expect(registry.interactionStore(options)).toBeUndefined();
		const delivered: InteractionDelivery[] = [];
		const pending = registry.subscribe(options, subscriber(['buttonClick'], [], owner(delivered)));
		client.emitReady();
		await pending;
		client.emitPacket(interactionPacket(buttonInteraction('vote:yes')));
		await vi.waitFor(() => expect(delivered).toHaveLength(1));
		expect(registry.interactionStore(options)?.get('i1')?.token).toBe(CODE);
		expect(registry.interactionStore(parseCredentials({ botToken: 'other' }))).toBeUndefined();
		await registry.closeAll();
	});
});
```

- [ ] **Step 2 : Vérifier que les tests échouent**

Run : `npx vitest run test/interactions/router.test.ts test/connection/interactions.test.ts`
Attendu : FAIL — module `router` introuvable ; `connection.interactions` et `registry.interactionStore` absents.

- [ ] **Step 3 : Implémenter `shared/interactions/router.ts`**

```ts
import type { RawFile } from 'discord.js';
import type { BuiltMessage } from '../builders/message/types';
import type { RestLike } from '../connection/client';
import type { ConnectionLogger } from '../connection/DiscordConnection';
import { describeError } from '../connection/errors';
import type { FilterContext } from '../events/context';
import { getString, isJsonObject, type JsonObject } from '../events/json';
import type { NormalizedEvent } from '../events/types';
import { interactionCustomId, interactionKind } from './payload';
import {
	deferReplyResponse,
	deferUpdateResponse,
	modalResponse,
	replyResponse,
	sendInteractionResponse,
} from './respond';
import type { RouteMatch } from './rules';
import type { AckState, InteractionRecord, InteractionStateStore } from './store';

export type DeferKind = 'deferUpdate' | 'deferReply' | 'deferReplyEphemeral';

export type AckPlan =
	| { type: 'deferUpdate' }
	| { type: 'deferReply'; ephemeral: boolean }
	| { type: 'reply'; message: BuiltMessage; ephemeral: boolean }
	| { type: 'modal'; modal: JsonObject }
	| { type: 'workflow'; afterMs: number; then: DeferKind };

export interface InteractionDelivery {
	readonly event: NormalizedEvent;
	readonly context: FilterContext;
	readonly output: number;
	readonly params: Record<string, string>;
	readonly ack: AckState;
}

/** How a trigger listening to interaction events claims them and answers them. */
export interface InteractionClaim {
	/** "Listen for test event" wins over production workflows. */
	readonly testMode: boolean;
	/** Server, channel and DM filters. */
	inScope(context: FilterContext): boolean;
	match(customId: string): RouteMatch | undefined;
	/** User and role filters: claimed but refused interactions get the not-allowed reply. */
	allowed(context: FilterContext): boolean;
	readonly notAllowedReply?: string;
	/** Acknowledgement sent to Discord before the workflow runs. */
	ackFor(match: RouteMatch): AckPlan;
	deliver(delivery: InteractionDelivery): void;
}

export interface ClaimCandidate {
	/** Subscription order: the first registered trigger wins a tie. */
	readonly id: number;
	readonly claim: InteractionClaim;
}

export type ReservedHandler = (interaction: JsonObject, customId: string) => Promise<void>;

/** Custom IDs handled by Send and Wait, before any trigger rule. */
export const RESERVED_PREFIX = 'n8nw:';

interface Owner {
	readonly id: number;
	readonly claim: InteractionClaim;
	readonly match: RouteMatch;
}

function deferPlan(kind: DeferKind): AckPlan {
	return kind === 'deferUpdate'
		? { type: 'deferUpdate' }
		: { type: 'deferReply', ephemeral: kind === 'deferReplyEphemeral' };
}

/**
 * Gives each interaction to one trigger only and acknowledges it once, within Discord's
 * 3 seconds, before the workflow runs.
 */
export class InteractionRouter {
	private readonly timers = new Set<ReturnType<typeof setTimeout>>();

	private readonly warnedOverlaps = new Set<string>();

	constructor(
		private readonly rest: RestLike,
		readonly store: InteractionStateStore,
		private readonly logger: ConnectionLogger,
		private readonly reserved?: ReservedHandler,
	) {}

	async route(
		event: NormalizedEvent,
		context: FilterContext,
		candidates: readonly ClaimCandidate[],
	): Promise<void> {
		const interaction = event.data;
		const customId = interactionCustomId(interaction) ?? '';
		if (customId.startsWith(RESERVED_PREFIX)) {
			if (this.reserved) {
				await this.reserved(interaction, customId);
			} else {
				this.logger.debug('Ignoring a Send and Wait interaction without handler', { customId });
			}
			return;
		}
		const owner = this.elect(customId, context, candidates);
		if (owner === undefined) {
			this.logger.debug('No Discord Bot Trigger claimed this interaction', {
				customId,
				event: event.name,
			});
			return;
		}
		const record = this.remember(interaction);
		if (record === undefined) {
			return;
		}
		if (!owner.claim.allowed(context)) {
			if (owner.claim.notAllowedReply) {
				await this.answer(
					record,
					'replied',
					replyResponse(
						{ content: owner.claim.notAllowedReply, allowed_mentions: { parse: [] } },
						true,
					),
				);
			}
			return;
		}
		const ack = await this.acknowledge(record, owner.claim.ackFor(owner.match), interaction);
		owner.claim.deliver({
			event,
			context,
			output: owner.match.output,
			params: owner.match.params,
			ack,
		});
	}

	dispose(): void {
		for (const timer of this.timers) {
			clearTimeout(timer);
		}
		this.timers.clear();
	}

	private elect(
		customId: string,
		context: FilterContext,
		candidates: readonly ClaimCandidate[],
	): Owner | undefined {
		const owners: Owner[] = [];
		for (const { id, claim } of candidates) {
			if (!claim.inScope(context)) {
				continue;
			}
			const match = claim.match(customId);
			if (match !== undefined) {
				owners.push({ id, claim, match });
			}
		}
		owners.sort(
			(a, b) =>
				Number(b.claim.testMode) - Number(a.claim.testMode) ||
				a.match.rank - b.match.rank ||
				a.id - b.id,
		);
		const [first, second] = owners;
		if (
			first !== undefined &&
			second !== undefined &&
			first.claim.testMode === second.claim.testMode &&
			first.match.rank === second.match.rank
		) {
			this.warnOverlap(first.id, second.id, customId);
		}
		return first;
	}

	private warnOverlap(first: number, second: number, customId: string): void {
		const key = `${first}:${second}`;
		if (this.warnedOverlaps.has(key)) {
			return;
		}
		this.warnedOverlaps.add(key);
		this.logger.warn(
			'Two Discord Bot Triggers claim the same interactions with equally specific rules; the first activated one receives them',
			{ customId },
		);
	}

	private remember(interaction: JsonObject): InteractionRecord | undefined {
		const id = getString(interaction, 'id');
		const token = getString(interaction, 'token');
		const kind = interactionKind(interaction);
		if (id === undefined || token === undefined || kind === undefined) {
			return undefined;
		}
		return this.store.add({
			id,
			token,
			applicationId: getString(interaction, 'application_id') ?? '',
			kind,
		});
	}

	/** Claims the acknowledgement in the store, then sends it; returns the resulting state. */
	private async answer(
		record: InteractionRecord,
		state: Exclude<AckState, 'pending'>,
		response: JsonObject,
		files: RawFile[] = [],
	): Promise<AckState> {
		if (!this.store.tryAcknowledge(record.id, state)) {
			return this.store.get(record.id)?.ack ?? 'failed';
		}
		try {
			await sendInteractionResponse(this.rest, record.id, record.token, response, files);
			return state;
		} catch (error) {
			this.logger.warn('Discord refused the interaction acknowledgement', {
				interactionId: record.id,
				error: describeError(error),
			});
			this.store.mark(record.id, 'failed');
			return 'failed';
		}
	}

	private async acknowledge(
		record: InteractionRecord,
		plan: AckPlan,
		interaction: JsonObject,
	): Promise<AckState> {
		switch (plan.type) {
			case 'deferUpdate':
				// A modal opened from a slash command has no message to update.
				return record.kind === 'modal' && !isJsonObject(interaction.message)
					? await this.answer(record, 'deferred_reply', deferReplyResponse(true))
					: await this.answer(record, 'deferred_update', deferUpdateResponse());
			case 'deferReply':
				return await this.answer(record, 'deferred_reply', deferReplyResponse(plan.ephemeral));
			case 'reply':
				return await this.answer(
					record,
					'replied',
					replyResponse(plan.message.body, plan.ephemeral),
					plan.message.files,
				);
			case 'modal':
				if (record.kind === 'modal') {
					this.logger.warn('A modal cannot answer a modal submission; deferring instead', {
						interactionId: record.id,
					});
					return await this.answer(record, 'deferred_reply', deferReplyResponse(true));
				}
				return await this.answer(record, 'modal', modalResponse(plan.modal));
			case 'workflow': {
				const timer = setTimeout(() => {
					this.timers.delete(timer);
					void this.acknowledge(record, deferPlan(plan.then), interaction);
				}, plan.afterMs);
				timer.unref();
				this.timers.add(timer);
				return 'pending';
			}
		}
	}
}
```

- [ ] **Step 4 : Brancher le routeur dans `shared/connection/DiscordConnection.ts`**

1. Ajouter les imports :

```ts
import { isInteractionEvent } from '../interactions/payload';
import {
	InteractionRouter,
	type ClaimCandidate,
	type InteractionClaim,
} from '../interactions/router';
import { InteractionStateStore } from '../interactions/store';
```

2. Dans `interface Subscriber`, après `onFatalError(error: DiscordConnectionError): void;` :

```ts
	/** Set by triggers listening to interaction events: interactions go to one owner only. */
	readonly interactions?: InteractionClaim;
```

3. Ajouter le champ `private readonly router: InteractionRouter;` à côté de `private readonly pipeline: EventPipeline;`, et dans le constructeur, juste après `this.pipeline = new EventPipeline(this.store);` :

```ts
		this.router = new InteractionRouter(this.client.rest, new InteractionStateStore(), this.logger);
```

4. Ajouter après le getter `rest` :

```ts
	/** Interactions received by this connection (ACK state, tokens) for the Interaction actions. */
	get interactions(): InteractionStateStore {
		return this.router.store;
	}
```

5. Dans `close()`, après `this.cancelClose();`, ajouter `this.router.dispose();`.

6. Remplacer la méthode `dispatch` par :

```ts
	private dispatch(event: NormalizedEvent): void {
		const interested = [...this.subscribers.entries()].filter(
			([, { subscriber, active }]) => active && subscriber.events.has(event.name),
		);
		const isInteraction = isInteractionEvent(event.name);
		// Interactions are routed even without trigger: Send and Wait clicks have none.
		if (interested.length === 0 && !isInteraction) {
			return;
		}
		let context: FilterContext;
		try {
			context = buildContext(event, this.store);
		} catch (error) {
			this.logger.error('Failed to read a Discord event', {
				event: event.name,
				error: describeError(error),
			});
			return;
		}
		if (isInteraction) {
			// One owner per interaction: two workflows must never acknowledge the same one.
			const candidates: ClaimCandidate[] = [];
			for (const [id, { subscriber }] of interested) {
				if (subscriber.interactions) {
					candidates.push({ id, claim: subscriber.interactions });
				}
			}
			void this.router.route(event, context, candidates).catch((error: unknown) => {
				this.logger.error('Failed to route a Discord interaction', {
					error: describeError(error),
				});
			});
			return;
		}
		for (const [, { subscriber }] of interested) {
			try {
				subscriber.onEvent(event, context);
			} catch (error) {
				this.logger.error('A Discord trigger failed to handle an event', {
					event: event.name,
					error: describeError(error),
				});
			}
		}
	}
```

- [ ] **Step 5 : Exposer le store dans `shared/connection/registry.ts`**

Ajouter `import type { InteractionStateStore } from '../interactions/store';` et, après `statusOf` :

```ts
	/** Interactions received on the connection of this token, without opening one. */
	interactionStore(options: ConnectionOptions): InteractionStateStore | undefined {
		const connection = this.connections.get(connectionKey(options.token));
		return connection?.isUsable() ? connection.interactions : undefined;
	}
```

- [ ] **Step 6 : Vérifier que les tests passent**

Run : `npx vitest run test/interactions test/connection test/trigger`
Attendu : PASS (router : 11, connexion : 2 nouveaux, aucun test Phase 1 cassé).

- [ ] **Step 7 : Prettier, typecheck, lint, build, commit**

Run : `npx prettier --write shared test && npx tsc --noEmit -p tsconfig.json && npm run lint && npm run build`

```bash
git add shared test
git commit -m "feat: route each interaction to one trigger and acknowledge it once" -m "Co-Authored-By: Claude Opus 5.5 (1M context) <noreply@anthropic.com>"
```

---

### Task 5 : Paramètres d'interaction et sorties dynamiques du trigger

**Files:**
- Modify: `nodes/DiscordBotTrigger/description.ts`, `nodes/DiscordBotTrigger/DiscordBotTrigger.node.ts`
- Test: `test/trigger/description.test.ts` (ajouts)

**Interfaces:**
- Consumes : `INTERACTION_EVENTS` (Task 1), `messageProperties` (2a, `shared/builders/message/description.ts`), `modalProperties` (2a, `shared/builders/modal/description.ts`).
- Produces :
  - paramètres du trigger `routing` (`single` | `rules`), `rules` (`rule[]` : `outputName`, `operator`, `value`, `ack`), `fallback`, `ack` (`deferUpdate` | `deferReply` | `reply` | `modal` | `workflow`), `ackEphemeral`, les paramètres du builder de message (affichés pour `ack = reply`) et du builder de modal (`ack = modal`, boutons et selects) ; options `autoDeferMs`, `autoDeferType`, `notAllowedReply`.
  - `interactionOutputs(parameters): Array<{ type: 'main'; displayName?: string }>` — fonction autonome (sans référence extérieure), évaluée par n8n via `outputs: '={{(…)($parameter)}}'`.

- [ ] **Step 1 : Écrire les tests en échec**

Dans `test/trigger/description.test.ts`, remplacer l'import du module `description` par :

```ts
import { DiscordBotTrigger } from '../../nodes/DiscordBotTrigger/DiscordBotTrigger.node';
import { interactionOutputs, triggerProperties } from '../../nodes/DiscordBotTrigger/description';
```

et ajouter à la fin du fichier :

```ts
const INTERACTION_EVENTS = ['buttonClick', 'selectMenu', 'modalSubmit'];
const optionValues = (properties: INodeProperties | undefined) =>
	((properties?.options ?? []) as INodePropertyOptions[]).map((option) => option.value);

describe('interaction parameters', () => {
	it('shows routing and acknowledgement only for interaction events', () => {
		for (const name of ['routing', 'ack']) {
			expect(property(name)?.displayOptions?.show?.event).toEqual(INTERACTION_EVENTS);
		}
		expect(property('rules')?.displayOptions?.show).toMatchObject({
			event: INTERACTION_EVENTS,
			routing: ['rules'],
		});
		expect(property('fallback')?.displayOptions?.show).toMatchObject({ routing: ['rules'] });
	});

	it('shows the reply and modal builders for their acknowledgement', () => {
		expect(property('content')?.displayOptions?.show).toMatchObject({
			event: INTERACTION_EVENTS,
			ack: ['reply'],
		});
		expect(property('modalFields')?.displayOptions?.show).toMatchObject({
			event: ['buttonClick', 'selectMenu'],
			ack: ['modal'],
		});
	});

	it('offers every acknowledgement and per-rule override', () => {
		expect(optionValues(property('ack'))).toEqual([
			'deferReply',
			'deferUpdate',
			'reply',
			'modal',
			'workflow',
		]);
		const ruleFields = ((property('rules')?.options ?? [])[0] as { values: INodeProperties[] })
			.values;
		expect(optionValues(ruleFields.find((field) => field.name === 'ack'))).toEqual([
			'deferReply',
			'deferReplyEphemeral',
			'deferUpdate',
			'default',
			'workflow',
		]);
	});
});

describe('interactionOutputs', () => {
	it('gives one output per rule plus the fallback', () => {
		expect(
			interactionOutputs({
				event: 'buttonClick',
				routing: 'rules',
				rules: { rule: [{ outputName: 'Yes' }, { outputName: '' }] },
				fallback: true,
			}),
		).toEqual([
			{ type: 'main', displayName: 'Yes' },
			{ type: 'main', displayName: 'Rule 2' },
			{ type: 'main', displayName: 'Fallback' },
		]);
	});

	it('keeps one output otherwise', () => {
		expect(
			interactionOutputs({
				event: 'messageCreate',
				routing: 'rules',
				rules: { rule: [{ outputName: 'Yes' }] },
			}),
		).toEqual([{ type: 'main' }]);
		expect(interactionOutputs({ event: 'buttonClick', routing: 'single' })).toEqual([
			{ type: 'main' },
		]);
		expect(interactionOutputs({ event: 'buttonClick', routing: 'rules', rules: {} })).toEqual([
			{ type: 'main' },
		]);
	});

	it('is evaluated by n8n from the node description', () => {
		const outputs = new DiscordBotTrigger().description.outputs;
		expect(typeof outputs).toBe('string');
		const body = String(outputs).slice(3, -2);
		const evaluate = new Function('$parameter', `return ${body};`) as (
			parameter: object,
		) => unknown;
		expect(
			evaluate({
				event: 'buttonClick',
				routing: 'rules',
				rules: { rule: [{ outputName: 'No' }] },
				fallback: false,
			}),
		).toEqual([{ type: 'main', displayName: 'No' }]);
	});
});
```

- [ ] **Step 2 : Vérifier que les tests échouent**

Run : `npx vitest run test/trigger/description.test.ts`
Attendu : FAIL — `interactionOutputs` n'est pas exporté, paramètres `routing` / `ack` absents.

- [ ] **Step 3 : Ajouter les paramètres dans `nodes/DiscordBotTrigger/description.ts`**

1. Ajouter les imports :

```ts
import { messageProperties } from '../../shared/builders/message/description';
import { modalProperties } from '../../shared/builders/modal/description';
import { INTERACTION_EVENTS } from '../../shared/interactions/payload';
```

2. Après la constante `INTENT_NOTICE_SUFFIX`, ajouter :

```ts
const INTERACTION_EVENT_NAMES: string[] = [...INTERACTION_EVENTS];
const ON_INTERACTION = { event: INTERACTION_EVENT_NAMES };

const ACK_OPTIONS: INodePropertyOptions[] = [
	{
		name: 'Defer Reply',
		value: 'deferReply',
		description: 'Shows "is thinking…"; answer later with Interaction → Edit Reply',
	},
	{
		name: 'Defer Update',
		value: 'deferUpdate',
		description: 'Silent; the clicked message can be edited later',
	},
	{ name: 'Reply', value: 'reply', description: 'Sends the message defined below' },
	{
		name: 'Show Modal',
		value: 'modal',
		description: 'Opens the modal defined below (buttons and select menus only)',
	},
	{
		name: 'Workflow Responds',
		value: 'workflow',
		description:
			'The workflow answers with the Interaction actions; deferred automatically after the delay set in Options',
	},
];

const ACK_OVERRIDE_OPTIONS: INodePropertyOptions[] = [
	{ name: 'Defer Reply', value: 'deferReply' },
	{ name: 'Defer Reply (Ephemeral)', value: 'deferReplyEphemeral' },
	{ name: 'Defer Update', value: 'deferUpdate' },
	{ name: 'Same as Acknowledge Below', value: 'default' },
	{ name: 'Workflow Responds', value: 'workflow' },
];

const INTERACTION_PROPERTIES: INodeProperties[] = [
	{
		displayName: 'Routing',
		name: 'routing',
		type: 'options',
		noDataExpression: true,
		options: [
			{
				name: 'Rules',
				value: 'rules',
				description: 'One output per custom ID rule, e.g. Yes and No',
			},
			{
				name: 'Single Output',
				value: 'single',
				description: 'Every interaction of the event goes to one output',
			},
		],
		default: 'single',
		displayOptions: { show: ON_INTERACTION },
	},
	{
		displayName: 'Rules',
		name: 'rules',
		placeholder: 'Add Rule',
		type: 'fixedCollection',
		typeOptions: { multipleValues: true, sortable: true },
		default: {},
		displayOptions: { show: { ...ON_INTERACTION, routing: ['rules'] } },
		options: [
			{
				displayName: 'Rule',
				name: 'rule',
				values: [
					{
						displayName: 'Output Name',
						name: 'outputName',
						type: 'string',
						default: '',
						description: 'Name of the output, e.g. Yes',
					},
					{
						displayName: 'Custom ID',
						name: 'operator',
						type: 'options',
						options: [
							{ name: 'Equals', value: 'equals' },
							{
								name: 'Matches Regular Expression',
								value: 'regex',
								description: 'Named groups become $json.params',
							},
							{
								name: 'Matches Template',
								value: 'template',
								description: 'E.g. vote:{choice}:{ID} fills $json.params.choice',
							},
							{ name: 'Starts With', value: 'startsWith' },
						],
						default: 'equals',
					},
					{
						displayName: 'Value',
						name: 'value',
						type: 'string',
						default: '',
						placeholder: 'vote:yes',
					},
					{
						displayName: 'Acknowledge',
						name: 'ack',
						type: 'options',
						options: ACK_OVERRIDE_OPTIONS,
						default: 'default',
					},
				],
			},
		],
	},
	{
		displayName: 'Fallback Output',
		name: 'fallback',
		type: 'boolean',
		default: false,
		description: 'Whether interactions matching no rule go to an extra "Fallback" output',
		displayOptions: { show: { ...ON_INTERACTION, routing: ['rules'] } },
	},
	{
		displayName: 'Acknowledge',
		name: 'ack',
		type: 'options',
		noDataExpression: true,
		options: ACK_OPTIONS,
		default: 'deferUpdate',
		description: 'How the bot answers Discord within 3 seconds, before the workflow runs',
		displayOptions: { show: ON_INTERACTION },
	},
	{
		displayName: 'Ephemeral',
		name: 'ackEphemeral',
		type: 'boolean',
		default: true,
		description: 'Whether only the user who clicked sees the answer',
		displayOptions: { show: { ...ON_INTERACTION, ack: ['deferReply', 'reply'] } },
	},
	...messageProperties({ ...ON_INTERACTION, ack: ['reply'] }),
	...modalProperties({ event: ['buttonClick', 'selectMenu'], ack: ['modal'] }),
];

interface InteractionOutputParameters {
	event?: unknown;
	routing?: unknown;
	fallback?: unknown;
	rules?: { rule?: Array<{ outputName?: unknown }> };
}

/**
 * Outputs of the trigger: one per rule (plus Fallback) for routed interaction events.
 * n8n evaluates this function from its source text, so it must not use anything outside it.
 */
export function interactionOutputs(
	parameters: InteractionOutputParameters,
): Array<{ type: 'main'; displayName?: string }> {
	const interactionEvents = ['buttonClick', 'selectMenu', 'modalSubmit'];
	if (interactionEvents.indexOf(String(parameters.event)) === -1 || parameters.routing !== 'rules') {
		return [{ type: 'main' }];
	}
	const rules = (parameters.rules && parameters.rules.rule) || [];
	const outputs: Array<{ type: 'main'; displayName: string }> = rules.map((rule, index) => ({
		type: 'main',
		displayName:
			typeof rule.outputName === 'string' && rule.outputName.trim() !== ''
				? rule.outputName.trim()
				: 'Rule ' + (index + 1),
	}));
	if (parameters.fallback === true) {
		outputs.push({ type: 'main', displayName: 'Fallback' });
	}
	return outputs.length > 0 ? outputs : [{ type: 'main' }];
}
```

3. Dans `triggerProperties`, insérer `...INTERACTION_PROPERTIES,` juste avant l'objet `Filters` (après la notice `contentIntentNotice`).

4. Dans la collection `Options`, insérer en tête (ordre alphabétique conservé) :

```ts
			{
				displayName: 'Auto Defer After (Ms)',
				name: 'autoDeferMs',
				type: 'number',
				typeOptions: { minValue: 500, maxValue: 2900 },
				default: 2500,
				description:
					'With Workflow Responds, delay after which the bot defers if the workflow has not answered (Discord allows 3 seconds)',
				displayOptions: { show: { '/event': INTERACTION_EVENT_NAMES } },
			},
			{
				displayName: 'Auto Defer Type',
				name: 'autoDeferType',
				type: 'options',
				options: [
					{ name: 'Defer Reply', value: 'deferReply' },
					{ name: 'Defer Reply (Ephemeral)', value: 'deferReplyEphemeral' },
					{ name: 'Defer Update', value: 'deferUpdate' },
				],
				default: 'deferUpdate',
				displayOptions: { show: { '/event': INTERACTION_EVENT_NAMES } },
			},
```

et en fin de collection (après `Include Raw Packet`) :

```ts
			{
				displayName: 'Not Allowed Reply',
				name: 'notAllowedReply',
				type: 'string',
				default: '',
				description:
					'Private answer to users excluded by the user or role filters; empty sends nothing',
				displayOptions: { show: { '/event': INTERACTION_EVENT_NAMES } },
			},
```

- [ ] **Step 4 : Sorties dynamiques dans `nodes/DiscordBotTrigger/DiscordBotTrigger.node.ts`**

Remplacer `import { triggerProperties } from './description';` par `import { interactionOutputs, triggerProperties } from './description';`, remplacer `outputs: [NodeConnectionTypes.Main],` par :

```ts
		outputs: `={{(${interactionOutputs})($parameter)}}`,
```

et retirer `NodeConnectionTypes` de l'import `n8n-workflow` (devenu inutilisé).

- [ ] **Step 5 : Vérifier que les tests passent**

Run : `npx vitest run test/trigger`
Attendu : PASS (description : 6 nouveaux tests ; les tests existants — tri des options, champs de filtres — restent verts).

- [ ] **Step 6 : Prettier, typecheck, lint, build, commit**

Run : `npx prettier --write nodes test && npx tsc --noEmit -p tsconfig.json && npm run lint && npm run build`
Attendu : aucune erreur ; si une règle `n8n-nodes-base` signale une description ou un tri, corriger le texte sans renommer les paramètres.

```bash
git add nodes test
git commit -m "feat: add interaction routing parameters and dynamic outputs to the trigger" -m "Co-Authored-By: Claude Opus 5.5 (1M context) <noreply@anthropic.com>"
```

---

### Task 6 : Le trigger revendique, acquitte et émet les interactions

**Files:**
- Create: `nodes/DiscordBotTrigger/interactions.ts`, `shared/builders/files.ts`
- Modify: `nodes/DiscordBotTrigger/DiscordBotTrigger.node.ts`, `nodes/DiscordBot/context.ts`
- Test: `test/trigger/interactions.test.ts`, `test/builders/files.test.ts`

**Interfaces:**
- Consumes : `interactionItem` (Task 1), `buildRouteTable`, `matchRoute`, `AckOverride`, `RuleOperator`, `RouteTable` (Task 2), `AckPlan`, `DeferKind`, `InteractionClaim` (Task 4), paramètres de Task 5, `buildMessage`, `readMessageInput`, `readModal`, `BuilderReadContext`, `LoadedFile`, `text` (2a), `matchesFilters`, `parseFilters`, `TriggerFilters`, `objects`, `toDataObject` (Phase 1), `DiscordInputError`.
- Produces :
  - `downloadFile(helpers: Pick<IExecuteFunctions['helpers'], 'httpRequest'>, url: string): Promise<LoadedFile>` (`shared/builders/files.ts`)
  - `interface InteractionSettings { routes: RouteTable; ack: AckPlan; autoDefer: { afterMs: number; then: DeferKind }; notAllowedReply?: string }`
  - `readInteractionSettings(trigger: ITriggerFunctions, eventName: string, options: IDataObject): Promise<InteractionSettings>`
  - `createClaim(options: { settings; testMode: boolean; scope: TriggerFilters; permissions: TriggerFilters; emit(output: number, item: INodeExecutionData): void }): InteractionClaim`
  - `outputsWith(output: number, count: number, item: INodeExecutionData): INodeExecutionData[][]`

- [ ] **Step 1 : Écrire les tests en échec**

`test/builders/files.test.ts` :

```ts
import { describe, expect, it, vi } from 'vitest';
import { downloadFile } from '../../shared/builders/files';

describe('downloadFile', () => {
	it('returns the bytes and the content type of the full response', async () => {
		const httpRequest = vi.fn(async () => ({
			body: Buffer.from('pdf'),
			headers: { 'content-type': 'application/pdf; charset=binary' },
		}));
		expect(await downloadFile({ httpRequest } as never, 'https://x.y/a.pdf')).toEqual({
			data: Buffer.from('pdf'),
			mimeType: 'application/pdf',
		});
		expect(httpRequest).toHaveBeenCalledWith({
			url: 'https://x.y/a.pdf',
			encoding: 'arraybuffer',
			json: false,
			returnFullResponse: true,
		});
	});
});
```

`test/trigger/interactions.test.ts` :

```ts
import type { INodeExecutionData, ITriggerFunctions } from 'n8n-workflow';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { DiscordBotTrigger } from '../../nodes/DiscordBotTrigger/DiscordBotTrigger.node';
import { DiscordConnectionRegistry } from '../../shared/connection/registry';
import { FakeGatewayClient } from '../helpers/fakeClient';
import { FakeRest } from '../helpers/fakeRest';
import { buttonInteraction, CODE, interactionPacket } from '../helpers/interactions';

const REGISTRY_KEY = Symbol.for('n8n-nodes-discord.registry');
const callback = (id: string) => `/interactions/${id}/${CODE}/callback`;

let client: FakeGatewayClient;
let rest: FakeRest;

beforeEach(() => {
	rest = new FakeRest();
	client = new FakeGatewayClient(rest as never);
	Reflect.set(
		globalThis,
		REGISTRY_KEY,
		new DiscordConnectionRegistry({ createClient: () => client }),
	);
});

afterEach(async () => {
	const registry: unknown = Reflect.get(globalThis, REGISTRY_KEY);
	if (registry instanceof DiscordConnectionRegistry) {
		await registry.closeAll();
	}
	Reflect.deleteProperty(globalThis, REGISTRY_KEY);
});

function fakeTrigger(parameters: Record<string, unknown>, mode = 'trigger') {
	const emitted: INodeExecutionData[][][] = [];
	const context = {
		getNodeParameter: (name: string, fallback?: unknown) =>
			name in parameters ? parameters[name] : fallback,
		getCredentials: async () => ({ botToken: 'token' }),
		getNode: () => ({
			id: 'node-1',
			name: 'Discord Bot Trigger',
			type: '@justonemonkey/n8n-nodes-discord.discordBotTrigger',
			typeVersion: 1,
			position: [0, 0],
			parameters: {},
			credentials: { discordBotApi: { id: 'cred-1', name: 'Bot' } },
		}),
		getMode: () => mode,
		getInstanceBaseUrl: () => 'http://localhost:5678/',
		helpers: { httpRequest: vi.fn(), prepareBinaryData: vi.fn() },
		emit: vi.fn((data: INodeExecutionData[][]) => {
			emitted.push(data);
		}),
		emitError: vi.fn(),
		saveFailedExecution: vi.fn(),
	};
	return { context: context as unknown as ITriggerFunctions, emitted };
}

async function activate(parameters: Record<string, unknown>, mode = 'trigger') {
	const trigger = fakeTrigger(parameters, mode);
	const firstConnection = client.loginCalls === 0;
	const activation = new DiscordBotTrigger().trigger.call(trigger.context);
	if (firstConnection) {
		await vi.waitFor(() => expect(client.loginCalls).toBe(1));
		client.emitReady();
	}
	return { ...trigger, response: await activation };
}

const VOTE = {
	event: 'buttonClick',
	routing: 'rules',
	'rules.rule': [
		{ outputName: 'Yes', operator: 'equals', value: 'vote:yes', ack: 'default' },
		{ outputName: 'No', operator: 'equals', value: 'vote:no', ack: 'default' },
	],
	ack: 'deferUpdate',
};

describe('Discord Bot Trigger interactions', () => {
	it('sends each button to the output of its rule after deferring (model A)', async () => {
		const { emitted } = await activate(VOTE);
		client.emitPacket(interactionPacket(buttonInteraction('vote:no')));
		await vi.waitFor(() => expect(emitted).toHaveLength(1));
		expect(emitted[0]).toHaveLength(2);
		expect(emitted[0][0]).toEqual([]);
		expect(emitted[0][1][0].json).toMatchObject({
			event: 'buttonClick',
			custom_id: 'vote:no',
			ack: 'deferred_update',
		});
		expect(rest.calls).toEqual([{ method: 'POST', route: callback('i1'), body: { type: 6 } }]);
	});

	it('fills template parameters and uses the fallback output', async () => {
		const { emitted } = await activate({
			event: 'buttonClick',
			routing: 'rules',
			'rules.rule': [
				{ outputName: 'Ticket', operator: 'template', value: 'ticket:{action}:{id}', ack: 'default' },
			],
			fallback: true,
		});
		client.emitPacket(interactionPacket(buttonInteraction('ticket:close:42')));
		client.emitPacket(interactionPacket(buttonInteraction('other', { id: 'i2' })));
		await vi.waitFor(() => expect(emitted).toHaveLength(2));
		expect(emitted[0][0][0].json.params).toEqual({ action: 'close', id: '42' });
		expect(emitted[1][1][0].json.custom_id).toBe('other');
	});

	it('replies with the message built in the trigger', async () => {
		const { emitted } = await activate({
			event: 'buttonClick',
			ack: 'reply',
			ackEphemeral: true,
			messageMode: 'ui',
			content: 'Thanks!',
		});
		client.emitPacket(interactionPacket(buttonInteraction('vote:yes')));
		await vi.waitFor(() => expect(emitted).toHaveLength(1));
		expect(rest.calls[0].body).toEqual({ type: 4, data: { content: 'Thanks!', flags: 64 } });
		expect(emitted[0][0][0].json.ack).toBe('replied');
	});

	it('answers users excluded by the role filter privately', async () => {
		const { emitted } = await activate({
			event: 'buttonClick',
			filters: { roleIds: 'r9' },
			options: { notAllowedReply: 'Staff only' },
		});
		client.emitPacket(interactionPacket(buttonInteraction('vote:yes')));
		await vi.waitFor(() => expect(rest.calls).toHaveLength(1));
		expect(rest.calls[0].body).toEqual({
			type: 4,
			data: { content: 'Staff only', allowed_mentions: { parse: [] }, flags: 64 },
		});
		expect(emitted).toEqual([]);
	});

	it('gives interactions to the test listener, then back to production (Review Focus 5)', async () => {
		const production = await activate(VOTE);
		const test = await activate({ event: 'buttonClick' }, 'manual');
		client.emitPacket(interactionPacket(buttonInteraction('vote:yes')));
		await vi.waitFor(() => expect(test.emitted).toHaveLength(1));
		expect(production.emitted).toEqual([]);
		await test.response.closeFunction?.();
		client.emitPacket(interactionPacket(buttonInteraction('vote:yes', { id: 'i2' })));
		await vi.waitFor(() => expect(production.emitted).toHaveLength(1));
		expect(production.emitted[0][0][0].json.custom_id).toBe('vote:yes');
	});

	it('refuses impossible settings at activation', async () => {
		const trigger = new DiscordBotTrigger();
		await expect(
			trigger.trigger.call(fakeTrigger({ event: 'modalSubmit', ack: 'modal' }).context),
		).rejects.toThrow('A modal cannot answer a modal submission');
		await expect(
			trigger.trigger.call(
				fakeTrigger({
					event: 'buttonClick',
					routing: 'rules',
					'rules.rule': [{ outputName: 'X', operator: 'regex', value: '(', ack: 'default' }],
				}).context,
			),
		).rejects.toThrow(/^Rule 1: invalid regular expression/);
	});
});
```

- [ ] **Step 2 : Vérifier que les tests échouent**

Run : `npx vitest run test/trigger/interactions.test.ts test/builders/files.test.ts`
Attendu : FAIL — module `files` introuvable ; le trigger émet sur une seule sortie sans ACK.

- [ ] **Step 3 : Extraire le téléchargement dans `shared/builders/files.ts`**

```ts
import type { IExecuteFunctions } from 'n8n-workflow';
import { isJsonObject } from '../events/json';
import type { LoadedFile } from './params';

export type HttpHelpers = Pick<IExecuteFunctions['helpers'], 'httpRequest'>;

function contentType(headers: unknown): string | undefined {
	if (!isJsonObject(headers)) return undefined;
	const value = headers['content-type'];
	return typeof value === 'string' ? value.split(';')[0].trim() : undefined;
}

/** Downloads a file for a message (action or trigger) with n8n's HTTP helper. */
export async function downloadFile(helpers: HttpHelpers, url: string): Promise<LoadedFile> {
	const response: unknown = await helpers.httpRequest({
		url,
		encoding: 'arraybuffer',
		json: false,
		returnFullResponse: true,
	});
	const body = isJsonObject(response) ? response.body : response;
	const data = Buffer.isBuffer(body) ? body : Buffer.from(body as ArrayBuffer);
	return { data, mimeType: isJsonObject(response) ? contentType(response.headers) : undefined };
}
```

Dans `nodes/DiscordBot/context.ts` : supprimer la fonction `contentType`, ajouter `import { downloadFile as fetchFile } from '../../shared/builders/files';`, remplacer tout le bloc `downloadFile: async (url): Promise<LoadedFile> => { … },` par :

```ts
		downloadFile: async (url) => await fetchFile(functions.helpers, url),
```

et retirer `isJsonObject` de l'import `../../shared/events/json` s'il n'est plus utilisé.

- [ ] **Step 4 : Implémenter `nodes/DiscordBotTrigger/interactions.ts`**

```ts
import type { IDataObject, INodeExecutionData, ITriggerFunctions } from 'n8n-workflow';
import { DiscordInputError } from '../../shared/api/errors';
import { downloadFile } from '../../shared/builders/files';
import { buildMessage } from '../../shared/builders/message/build';
import { readMessageInput } from '../../shared/builders/message/read';
import { readModal } from '../../shared/builders/modal/read';
import { text, type BuilderReadContext } from '../../shared/builders/params';
import { matchesFilters, type TriggerFilters } from '../../shared/events/filters';
import { objects, toDataObject } from '../../shared/events/json';
import { interactionItem } from '../../shared/interactions/payload';
import type { AckPlan, DeferKind, InteractionClaim } from '../../shared/interactions/router';
import {
	buildRouteTable,
	matchRoute,
	type AckOverride,
	type RouteTable,
	type RuleOperator,
} from '../../shared/interactions/rules';

const OPERATORS: readonly RuleOperator[] = ['equals', 'startsWith', 'template', 'regex'];
const OVERRIDES: readonly AckOverride[] = [
	'default',
	'deferUpdate',
	'deferReply',
	'deferReplyEphemeral',
	'workflow',
];
const DEFER_KINDS: readonly DeferKind[] = ['deferUpdate', 'deferReply', 'deferReplyEphemeral'];
const AUTO_DEFER_MS = { minimum: 500, maximum: 2900, standard: 2500 };

function pick<T extends string>(allowed: readonly T[], value: unknown, fallback: T): T {
	return allowed.find((candidate) => candidate === value) ?? fallback;
}

export interface InteractionSettings {
	readonly routes: RouteTable;
	readonly ack: AckPlan;
	readonly autoDefer: { readonly afterMs: number; readonly then: DeferKind };
	readonly notAllowedReply?: string;
}

/** Trigger parameters seen by the message and modal readers: no input item, static values. */
function builderContext(trigger: ITriggerFunctions): BuilderReadContext {
	return {
		getNodeParameter: (name, _itemIndex, fallback) => trigger.getNodeParameter(name, fallback),
		binaryFile: async () => {
			throw new DiscordInputError('A trigger has no input data: attach the files from a URL');
		},
		downloadFile: async (url) => await downloadFile(trigger.helpers, url),
	};
}

function autoDeferDelay(value: unknown): number {
	return typeof value === 'number' && Number.isFinite(value)
		? Math.min(AUTO_DEFER_MS.maximum, Math.max(AUTO_DEFER_MS.minimum, value))
		: AUTO_DEFER_MS.standard;
}

async function readAckPlan(
	trigger: ITriggerFunctions,
	eventName: string,
	autoDefer: InteractionSettings['autoDefer'],
): Promise<AckPlan> {
	const ephemeral = trigger.getNodeParameter('ackEphemeral', true) !== false;
	switch (trigger.getNodeParameter('ack', 'deferUpdate')) {
		case 'deferReply':
			return { type: 'deferReply', ephemeral };
		case 'reply':
			return {
				type: 'reply',
				ephemeral,
				message: buildMessage(await readMessageInput(builderContext(trigger), 0)),
			};
		case 'modal':
			if (eventName === 'modalSubmit') {
				throw new DiscordInputError(
					'A modal cannot answer a modal submission',
					'Choose another Acknowledge option',
				);
			}
			return { type: 'modal', modal: readModal(builderContext(trigger), 0) };
		case 'workflow':
			return { type: 'workflow', afterMs: autoDefer.afterMs, then: autoDefer.then };
		default:
			return { type: 'deferUpdate' };
	}
}

/** Routing, acknowledgement and replies of an interaction trigger, checked at activation. */
export async function readInteractionSettings(
	trigger: ITriggerFunctions,
	eventName: string,
	options: IDataObject,
): Promise<InteractionSettings> {
	const rules = objects(trigger.getNodeParameter('rules.rule', [])).map((rule) => ({
		name: text(rule.outputName) ?? '',
		operator: pick(OPERATORS, rule.operator, 'equals'),
		value: typeof rule.value === 'string' ? rule.value : '',
		ack: pick(OVERRIDES, rule.ack, 'default'),
	}));
	const routes = buildRouteTable(
		trigger.getNodeParameter('routing', 'single') === 'rules' ? 'rules' : 'single',
		rules,
		trigger.getNodeParameter('fallback', false) === true,
	);
	const autoDefer = {
		afterMs: autoDeferDelay(options.autoDeferMs),
		then: pick(DEFER_KINDS, options.autoDeferType, 'deferUpdate'),
	};
	const notAllowedReply = text(options.notAllowedReply);
	return {
		routes,
		ack: await readAckPlan(trigger, eventName, autoDefer),
		autoDefer,
		...(notAllowedReply === undefined ? {} : { notAllowedReply }),
	};
}

function overridePlan(override: AckOverride, settings: InteractionSettings): AckPlan {
	switch (override) {
		case 'deferUpdate':
			return { type: 'deferUpdate' };
		case 'deferReply':
			return { type: 'deferReply', ephemeral: false };
		case 'deferReplyEphemeral':
			return { type: 'deferReply', ephemeral: true };
		case 'workflow':
			return {
				type: 'workflow',
				afterMs: settings.autoDefer.afterMs,
				then: settings.autoDefer.then,
			};
		default:
			return settings.ack;
	}
}

export interface ClaimOptions {
	readonly settings: InteractionSettings;
	readonly testMode: boolean;
	/** Server, channel and DM filters: which interactions the trigger claims. */
	readonly scope: TriggerFilters;
	/** User and role filters: who may use them. */
	readonly permissions: TriggerFilters;
	emit(output: number, item: INodeExecutionData): void;
}

export function createClaim(options: ClaimOptions): InteractionClaim {
	const { settings } = options;
	return {
		testMode: options.testMode,
		inScope: (context) => matchesFilters(context, options.scope),
		match: (customId) => matchRoute(settings.routes, customId),
		allowed: (context) => matchesFilters(context, options.permissions),
		notAllowedReply: settings.notAllowedReply,
		ackFor: (match) => overridePlan(match.ack, settings),
		deliver: (delivery) => {
			const json = interactionItem(delivery.event.name, delivery.event.data, {
				params: delivery.params,
				ack: delivery.ack,
			});
			options.emit(delivery.output, { json: toDataObject(json) });
		},
	};
}

/** One array per trigger output; the item goes to the output of its rule. */
export function outputsWith(
	output: number,
	count: number,
	item: INodeExecutionData,
): INodeExecutionData[][] {
	return Array.from({ length: Math.max(count, output + 1) }, (_, index) =>
		index === output ? [item] : [],
	);
}
```

- [ ] **Step 5 : Brancher dans `nodes/DiscordBotTrigger/DiscordBotTrigger.node.ts`**

1. Ajouter les imports :

```ts
import { DiscordInputError } from '../../shared/api/errors';
import { isInteractionEvent } from '../../shared/interactions/payload';
import type { InteractionClaim } from '../../shared/interactions/router';
import {
	createClaim,
	outputsWith,
	readInteractionSettings,
	type InteractionSettings,
} from './interactions';
```

2. Juste avant `const subscriber: Subscriber = {`, insérer (après `const reportFailure = …;`) :

```ts
		let interactions: InteractionClaim | undefined;
		if (isInteractionEvent(definition.name)) {
			let interactionSettings: InteractionSettings;
			try {
				interactionSettings = await readInteractionSettings(this, definition.name, settings);
			} catch (error) {
				throw new NodeOperationError(this.getNode(), describeError(error), {
					description: error instanceof DiscordInputError ? error.hint : undefined,
				});
			}
			const outputCount = interactionSettings.routes.outputCount;
			interactions = createClaim({
				settings: interactionSettings,
				testMode: this.getMode() === 'manual',
				scope: parseFilters(rawFilters, ['guild', 'channel', 'scope'], false),
				permissions: parseFilters(rawFilters, ['user', 'role'], false),
				emit: (output, item) => {
					if (!active) {
						return;
					}
					try {
						this.emit(outputsWith(output, outputCount, item));
					} catch (error) {
						reportFailure(error);
					}
				},
			});
		}
```

3. Dans l'objet `subscriber`, après `events: new Set([definition.name]),`, ajouter :

```ts
			...(interactions ? { interactions } : {}),
```

- [ ] **Step 6 : Vérifier que les tests passent**

Run : `npx vitest run test/trigger test/builders test/action test/connection`
Attendu : PASS (interactions trigger : 6, files : 1 ; tests 2a de `context` et Phase 1 du trigger inchangés).

- [ ] **Step 7 : Prettier, typecheck, lint, build, commit**

Run : `npx prettier --write nodes shared test && npx tsc --noEmit -p tsconfig.json && npm run lint && npm run build`

```bash
git add nodes shared test
git commit -m "feat: let the trigger claim, acknowledge and route interactions" -m "Co-Authored-By: Claude Opus 5.5 (1M context) <noreply@anthropic.com>"
```

---

### Task 7 : Ressource Interaction du node d'action

**Files:**
- Create: `nodes/DiscordBot/resources/interaction/index.ts`
- Modify: `nodes/DiscordBot/context.ts`, `nodes/DiscordBot/resources/index.ts`, `test/helpers/fakeContext.ts`
- Test: `test/action/interaction.test.ts`

**Interfaces:**
- Consumes : `InteractionStateStore`, `AckState`, `InteractionRecord` (Task 3), réponses de `respond.ts` (Task 3), `registry.interactionStore()` (Task 4), `buildMessage`, `messageProperties`, `readMessageInput`, `modalProperties`, `readModal`, `flag`, `text`, `OperationContext`, `OperationDefinition`, `ResourceDefinition`, `ItemOutput`, `fakeContext`, `FakeRest` (2a).
- Produces :
  - `OperationContext.interactionStore(): InteractionStateStore | undefined`
  - `FakeContextOptions.interactions?: InteractionStateStore`
  - `interactionResource: ResourceDefinition` — opérations `reply`, `deferReply`, `deferUpdate`, `updateMessage`, `showModal`, `editReply`, `getReply`, `deleteReply`, `followUpSend`, `followUpEdit`, `followUpDelete`
  - paramètres `interactionId` (défaut `={{ $json._interaction.id }}`), `interactionToken` (défaut `={{ $json._interaction.token }}`), `applicationId` (défaut `={{ $json._interaction.application_id }}`), `ephemeral`, `autoAdapt`, `messageId`

- [ ] **Step 1 : Étendre le contexte et le faux contexte**

Dans `nodes/DiscordBot/context.ts` :
- ajouter `import type { InteractionStateStore } from '../../shared/interactions/store';` ;
- ajouter à `OperationContext`, après `connectionStatus(): ConnectionSummary;` :

```ts
	/** Interactions received by the bot connection of this credential (ACK state). */
	interactionStore(): InteractionStateStore | undefined;
```

- ajouter dans l'objet renvoyé par `createOperationContext`, après `connectionStatus` :

```ts
		interactionStore: () => registry.interactionStore(requireOptions()),
```

Dans `test/helpers/fakeContext.ts` :
- ajouter `import type { InteractionStateStore } from '../../shared/interactions/store';` ;
- ajouter `interactions?: InteractionStateStore;` à `FakeContextOptions` ;
- ajouter dans l'objet renvoyé, après `connectionStatus` :

```ts
		interactionStore: () => options.interactions,
```

- [ ] **Step 2 : Écrire le test en échec `test/action/interaction.test.ts`**

```ts
import { DiscordAPIError } from 'discord.js';
import { describe, expect, it } from 'vitest';
import { interactionResource } from '../../nodes/DiscordBot/resources/interaction';
import type { ItemOutput, OperationDefinition } from '../../nodes/DiscordBot/types';
import { InteractionStateStore, type AckState } from '../../shared/interactions/store';
import { fakeContext } from '../helpers/fakeContext';
import { FakeRest } from '../helpers/fakeRest';
import { CODE } from '../helpers/interactions';

const operation = (value: string): OperationDefinition => {
	const found = interactionResource.operations.find((candidate) => candidate.value === value);
	if (found === undefined) throw new Error(`missing ${value}`);
	return found;
};

const REF = { interactionId: 'i1', interactionToken: CODE, applicationId: 'app' };
const CALLBACK = `/interactions/i1/${CODE}/callback`;
const ORIGINAL = `/webhooks/app/${CODE}/messages/%40original`;
const FOLLOW_UP = `/webhooks/app/${CODE}`;

function storeAt(ack: AckState, kind: 'button' | 'modal' = 'button'): InteractionStateStore {
	const store = new InteractionStateStore();
	store.add({ id: 'i1', token: CODE, applicationId: 'app', kind });
	if (ack !== 'pending') store.tryAcknowledge('i1', ack);
	return store;
}

async function run(
	value: string,
	parameters: Record<string, unknown>,
	options: { store?: InteractionStateStore; rest?: FakeRest } = {},
) {
	const rest = options.rest ?? new FakeRest();
	const context = fakeContext(
		{ ...REF, messageMode: 'ui', content: 'Hi', ...parameters },
		{ rest, interactions: options.store },
	);
	const output = await operation(value).execute(context, 0);
	return { rest, items: (Array.isArray(output) ? output : [output]) as ItemOutput[] };
}

const routes = (rest: FakeRest) => rest.calls.map((call) => `${call.method} ${call.route}`);

describe('interaction resource', () => {
	it('lists the 11 operations of the spec', () => {
		expect(interactionResource.operations.map((candidate) => candidate.value)).toEqual([
			'reply',
			'deferReply',
			'deferUpdate',
			'updateMessage',
			'showModal',
			'editReply',
			'getReply',
			'deleteReply',
			'followUpSend',
			'followUpEdit',
			'followUpDelete',
		]);
	});

	it('replies first, then adapts to the acknowledgement (Review Focus 3)', async () => {
		const pending = storeAt('pending');
		const first = await run('reply', { ephemeral: true }, { store: pending });
		expect(first.rest.calls).toEqual([
			{ method: 'POST', route: CALLBACK, body: { type: 4, data: { content: 'Hi', flags: 64 } } },
		]);
		expect(first.items[0].json).toEqual({ success: true, interaction_id: 'i1', response: 'reply' });
		expect(pending.get('i1')?.ack).toBe('replied');

		const deferred = storeAt('deferred_reply');
		expect(routes((await run('reply', {}, { store: deferred })).rest)).toEqual([
			`PATCH ${ORIGINAL}`,
		]);
		expect(deferred.get('i1')?.ack).toBe('replied');

		expect(routes((await run('reply', {}, { store: storeAt('deferred_update') })).rest)).toEqual([
			`POST ${FOLLOW_UP}`,
		]);
	});

	it('falls back to a follow-up when Discord says the interaction was already answered', async () => {
		const rest = new FakeRest().respond(
			'POST',
			CALLBACK,
			new DiscordAPIError(
				{ code: 40060, message: 'Interaction has already been acknowledged.' },
				40060,
				400,
				'POST',
				CALLBACK,
				{ body: undefined, files: undefined },
			),
		);
		const { rest: used } = await run('reply', {}, { rest });
		expect(routes(used)).toEqual([`POST ${CALLBACK}`, `POST ${FOLLOW_UP}`]);
	});

	it('defers only a pending interaction', async () => {
		expect(
			(await run('deferReply', { ephemeral: true }, { store: storeAt('pending') })).rest.calls[0]
				.body,
		).toEqual({ type: 5, data: { flags: 64 } });
		expect((await run('deferUpdate', {}, { store: storeAt('pending') })).rest.calls[0].body).toEqual(
			{ type: 6 },
		);
		await expect(run('deferReply', {}, { store: storeAt('replied') })).rejects.toThrow(
			'The interaction was already acknowledged (replied)',
		);
	});

	it('updates the clicked message, also after a deferred update', async () => {
		expect(
			(await run('updateMessage', { content: 'Closed' }, { store: storeAt('pending') })).rest
				.calls[0].body,
		).toEqual({ type: 7, data: { content: 'Closed' } });
		expect(
			routes((await run('updateMessage', {}, { store: storeAt('deferred_update') })).rest),
		).toEqual([`PATCH ${ORIGINAL}`]);
		await expect(run('updateMessage', {}, { store: storeAt('replied') })).rejects.toThrow(
			'already answered with a reply',
		);
	});

	it('shows a modal only as the first answer', async () => {
		const modal = {
			modalMode: 'json',
			modalJson: '{"title":"T","custom_id":"m","components":[]}',
		};
		expect((await run('showModal', modal, { store: storeAt('pending') })).rest.calls[0].body).toEqual(
			{ type: 9, data: { title: 'T', custom_id: 'm', components: [] } },
		);
		await expect(run('showModal', modal, { store: storeAt('deferred_update') })).rejects.toThrow(
			'A modal must be the first answer to an interaction',
		);
		await expect(run('showModal', modal, { store: storeAt('pending', 'modal') })).rejects.toThrow(
			'A modal cannot answer a modal submission',
		);
	});

	it('edits, reads and deletes the reply and the follow-ups', async () => {
		expect(routes((await run('editReply', {})).rest)).toEqual([`PATCH ${ORIGINAL}`]);
		expect(routes((await run('getReply', {})).rest)).toEqual([`GET ${ORIGINAL}`]);
		expect((await run('deleteReply', {})).items[0].json).toEqual({ success: true, id: 'i1' });
		expect(routes((await run('followUpSend', {})).rest)).toEqual([`POST ${FOLLOW_UP}`]);
		expect(routes((await run('followUpEdit', { messageId: 'm2' })).rest)).toEqual([
			`PATCH ${FOLLOW_UP}/messages/m2`,
		]);
		expect((await run('followUpDelete', { messageId: 'm2' })).items[0].json).toEqual({
			success: true,
			id: 'm2',
		});
	});

	it('reads the application ID from the bot when it is missing', async () => {
		const rest = new FakeRest().respond('GET', '/applications/@me', { id: 'app' });
		const { rest: used } = await run('getReply', { applicationId: '' }, { rest });
		expect(routes(used)).toEqual(['GET /applications/@me', `GET ${ORIGINAL}`]);
	});

	it('requires the interaction ID and token', async () => {
		await expect(run('reply', { interactionToken: '' })).rejects.toThrow(
			'The interaction ID and token are required',
		);
	});
});
```

- [ ] **Step 3 : Vérifier que le test échoue**

Run : `npx vitest run test/action/interaction.test.ts`
Attendu : FAIL — module `resources/interaction` introuvable.

- [ ] **Step 4 : Implémenter `nodes/DiscordBot/resources/interaction/index.ts`**

```ts
import { DiscordAPIError, Routes } from 'discord.js';
import type { INodeProperties } from 'n8n-workflow';
import { DiscordInputError } from '../../../../shared/api/errors';
import { buildMessage } from '../../../../shared/builders/message/build';
import { messageProperties } from '../../../../shared/builders/message/description';
import { readMessageInput } from '../../../../shared/builders/message/read';
import { modalProperties } from '../../../../shared/builders/modal/description';
import { readModal } from '../../../../shared/builders/modal/read';
import { flag, text } from '../../../../shared/builders/params';
import type { RestLike } from '../../../../shared/connection/client';
import { getString, isJsonObject } from '../../../../shared/events/json';
import {
	deferReplyResponse,
	deferUpdateResponse,
	deleteFollowUp,
	deleteOriginal,
	editFollowUp,
	editOriginal,
	getOriginal,
	modalResponse,
	replyResponse,
	sendFollowUp,
	sendInteractionResponse,
	updateResponse,
} from '../../../../shared/interactions/respond';
import type { AckState, InteractionRecord } from '../../../../shared/interactions/store';
import type { OperationContext } from '../../context';
import type { ItemOutput, OperationDefinition, ResourceDefinition } from '../../types';

const ALREADY_ACKNOWLEDGED = 40060;

interface InteractionRef {
	readonly id: string;
	readonly token: string;
	readonly applicationId: string;
	readonly record?: InteractionRecord;
}

const REF_PROPERTIES: INodeProperties[] = [
	{
		displayName: 'Interaction ID',
		name: 'interactionId',
		type: 'string',
		default: '={{ $json._interaction.id }}',
		required: true,
		description: 'From a Discord Bot Trigger interaction event',
	},
	{
		displayName: 'Interaction Token',
		name: 'interactionToken',
		type: 'string',
		default: '={{ $json._interaction.token }}',
		required: true,
		description: 'Valid for 15 minutes after the interaction',
	},
	{
		displayName: 'Application ID',
		name: 'applicationId',
		type: 'string',
		default: '={{ $json._interaction.application_id }}',
		description: 'Needed for replies and follow-ups; read from the bot when empty',
	},
];

const EPHEMERAL: INodeProperties = {
	displayName: 'Ephemeral',
	name: 'ephemeral',
	type: 'boolean',
	default: false,
	description: 'Whether only the user of the interaction sees the message',
};

const AUTO_ADAPT: INodeProperties = {
	displayName: 'Adapt to the Interaction State',
	name: 'autoAdapt',
	type: 'boolean',
	default: true,
	description:
		'Whether to edit the deferred answer or send a follow-up when the interaction was already acknowledged',
};

const FOLLOW_UP_ID: INodeProperties = {
	displayName: 'Follow-Up Message ID',
	name: 'messageId',
	type: 'string',
	default: '',
	required: true,
};

const MESSAGE = messageProperties({});

function readRef(context: OperationContext, itemIndex: number): InteractionRef {
	const id = text(context.getNodeParameter('interactionId', itemIndex, ''))?.trim();
	const token = text(context.getNodeParameter('interactionToken', itemIndex, ''))?.trim();
	if (id === undefined || token === undefined) {
		throw new DiscordInputError(
			'The interaction ID and token are required',
			'Connect this node after a Discord Bot Trigger interaction event, or map $json._interaction',
		);
	}
	return {
		id,
		token,
		applicationId: text(context.getNodeParameter('applicationId', itemIndex, ''))?.trim() ?? '',
		record: context.interactionStore()?.get(id),
	};
}

async function applicationIdOf(rest: RestLike, ref: InteractionRef): Promise<string> {
	if (ref.applicationId !== '') return ref.applicationId;
	if (ref.record !== undefined && ref.record.applicationId !== '') return ref.record.applicationId;
	const application = await rest.get(Routes.currentApplication());
	const id = isJsonObject(application) ? getString(application, 'id') : undefined;
	if (id === undefined) {
		throw new DiscordInputError('Could not read the application ID of the bot');
	}
	return id;
}

function currentState(context: OperationContext, ref: InteractionRef): AckState | 'unknown' {
	return context.interactionStore()?.get(ref.id)?.ack ?? 'unknown';
}

/** Claims the first answer of a known interaction; unknown interactions are answered directly. */
function claimFirstAnswer(
	context: OperationContext,
	ref: InteractionRef,
	state: Exclude<AckState, 'pending'>,
): boolean {
	const store = context.interactionStore();
	return ref.record === undefined || store === undefined || store.tryAcknowledge(ref.id, state);
}

/** Sends a first answer; 'conflict' when Discord says another answer was already sent. */
async function firstAnswer(send: Promise<void>): Promise<'sent' | 'conflict'> {
	let failure: unknown;
	try {
		await send;
		return 'sent';
	} catch (error) {
		failure = error;
	}
	if (failure instanceof DiscordAPIError && Number(failure.code) === ALREADY_ACKNOWLEDGED) {
		return 'conflict';
	}
	throw failure;
}

function acknowledged(ref: InteractionRef, response: string): ItemOutput {
	return { json: { success: true, interaction_id: ref.id, response } };
}

function operation(
	value: string,
	name: string,
	action: string,
	description: string,
	properties: INodeProperties[],
	run: (context: OperationContext, itemIndex: number, ref: InteractionRef) => Promise<ItemOutput>,
): OperationDefinition {
	return {
		value,
		name,
		action,
		description,
		needsCredentials: true,
		properties: [...REF_PROPERTIES, ...properties],
		execute: async (context, itemIndex) => await run(context, itemIndex, readRef(context, itemIndex)),
	};
}

const reply = operation(
	'reply',
	'Reply',
	'Reply to an interaction',
	'Answer with a message; edits the deferred answer or sends a follow-up when already acknowledged',
	[EPHEMERAL, AUTO_ADAPT, ...MESSAGE],
	async (context, itemIndex, ref) => {
		const built = buildMessage(await readMessageInput(context, itemIndex));
		const ephemeral = flag(context.getNodeParameter('ephemeral', itemIndex, false));
		const adapt = context.getNodeParameter('autoAdapt', itemIndex, true) !== false;
		return await context.withRest(async (rest) => {
			if (!adapt || claimFirstAnswer(context, ref, 'replied')) {
				const outcome = await firstAnswer(
					sendInteractionResponse(
						rest,
						ref.id,
						ref.token,
						replyResponse(built.body, ephemeral),
						built.files,
					),
				);
				if (outcome === 'sent') {
					return acknowledged(ref, 'reply');
				}
				if (!adapt) {
					throw new DiscordInputError('The interaction was already acknowledged');
				}
			}
			const applicationId = await applicationIdOf(rest, ref);
			if (currentState(context, ref) === 'deferred_reply') {
				const message = await editOriginal(rest, applicationId, ref.token, built);
				context.interactionStore()?.mark(ref.id, 'replied');
				return { json: message };
			}
			return { json: await sendFollowUp(rest, applicationId, ref.token, built, ephemeral) };
		});
	},
);

function deferOperation(
	value: string,
	name: string,
	action: string,
	description: string,
	state: 'deferred_reply' | 'deferred_update',
): OperationDefinition {
	return operation(
		value,
		name,
		action,
		description,
		state === 'deferred_reply' ? [EPHEMERAL] : [],
		async (context, itemIndex, ref) => {
			if (!claimFirstAnswer(context, ref, state)) {
				throw new DiscordInputError(
					`The interaction was already acknowledged (${currentState(context, ref)})`,
					'Use Edit Reply or Send Follow-Up instead',
				);
			}
			const response =
				state === 'deferred_reply'
					? deferReplyResponse(flag(context.getNodeParameter('ephemeral', itemIndex, false)))
					: deferUpdateResponse();
			await context.withRest(
				async (rest) => await sendInteractionResponse(rest, ref.id, ref.token, response),
			);
			return acknowledged(ref, state);
		},
	);
}

const deferReply = deferOperation(
	'deferReply',
	'Defer Reply',
	'Defer the reply to an interaction',
	'Show "is thinking…" and answer later with Edit Reply',
	'deferred_reply',
);

const deferUpdate = deferOperation(
	'deferUpdate',
	'Defer Update',
	'Defer the update of an interaction',
	'Acknowledge silently and edit the clicked message later',
	'deferred_update',
);

const updateMessage = operation(
	'updateMessage',
	'Update Message',
	'Update the message of an interaction',
	'Edit the message whose button or select menu was used',
	[AUTO_ADAPT, ...MESSAGE],
	async (context, itemIndex, ref) => {
		const built = buildMessage(await readMessageInput(context, itemIndex));
		const adapt = context.getNodeParameter('autoAdapt', itemIndex, true) !== false;
		return await context.withRest(async (rest) => {
			if (!adapt || claimFirstAnswer(context, ref, 'updated')) {
				await sendInteractionResponse(
					rest,
					ref.id,
					ref.token,
					updateResponse(built.body),
					built.files,
				);
				return acknowledged(ref, 'updated');
			}
			const state = currentState(context, ref);
			if (state !== 'deferred_update' && state !== 'updated') {
				throw new DiscordInputError(
					`The interaction was already answered with a reply (${state})`,
					'Use Edit Reply or Send Follow-Up instead',
				);
			}
			const message = await editOriginal(rest, await applicationIdOf(rest, ref), ref.token, built);
			context.interactionStore()?.mark(ref.id, 'updated');
			return { json: message };
		});
	},
);

const showModal = operation(
	'showModal',
	'Show Modal',
	'Show a modal for an interaction',
	'Open a form; it must be the first answer to the interaction',
	modalProperties({}),
	async (context, itemIndex, ref) => {
		const modal = readModal(context, itemIndex);
		if (ref.record?.kind === 'modal') {
			throw new DiscordInputError('A modal cannot answer a modal submission');
		}
		if (!claimFirstAnswer(context, ref, 'modal')) {
			throw new DiscordInputError(
				`A modal must be the first answer to an interaction; this one was already acknowledged (${currentState(context, ref)})`,
				'Set Acknowledge to Workflow Responds in the trigger so the workflow can show the modal',
			);
		}
		await context.withRest(
			async (rest) =>
				await sendInteractionResponse(rest, ref.id, ref.token, modalResponse(modal)),
		);
		return acknowledged(ref, 'modal');
	},
);

const editReply = operation(
	'editReply',
	'Edit Reply',
	'Edit the reply to an interaction',
	'Change the answer or the deferred answer of an interaction',
	MESSAGE,
	async (context, itemIndex, ref) => {
		const built = buildMessage(await readMessageInput(context, itemIndex));
		return await context.withRest(async (rest) => {
			const message = await editOriginal(rest, await applicationIdOf(rest, ref), ref.token, built);
			if (currentState(context, ref) === 'deferred_reply') {
				context.interactionStore()?.mark(ref.id, 'replied');
			}
			return { json: message };
		});
	},
);

const getReply = operation(
	'getReply',
	'Get Reply',
	'Get the reply to an interaction',
	'Get the message answering an interaction',
	[],
	async (context, _itemIndex, ref) =>
		await context.withRest(async (rest) => ({
			json: await getOriginal(rest, await applicationIdOf(rest, ref), ref.token),
		})),
);

const deleteReply = operation(
	'deleteReply',
	'Delete Reply',
	'Delete the reply to an interaction',
	'Delete the message answering an interaction',
	[],
	async (context, _itemIndex, ref) => {
		await context.withRest(
			async (rest) => await deleteOriginal(rest, await applicationIdOf(rest, ref), ref.token),
		);
		return { json: { success: true, id: ref.id } };
	},
);

const followUpSend = operation(
	'followUpSend',
	'Send Follow-Up',
	'Send a follow-up message',
	'Send another message answering the interaction',
	[EPHEMERAL, ...MESSAGE],
	async (context, itemIndex, ref) => {
		const built = buildMessage(await readMessageInput(context, itemIndex));
		const ephemeral = flag(context.getNodeParameter('ephemeral', itemIndex, false));
		return await context.withRest(async (rest) => ({
			json: await sendFollowUp(rest, await applicationIdOf(rest, ref), ref.token, built, ephemeral),
		}));
	},
);

function followUpId(context: OperationContext, itemIndex: number): string {
	const id = text(context.getNodeParameter('messageId', itemIndex, ''))?.trim();
	if (id === undefined) {
		throw new DiscordInputError('The follow-up message ID is required');
	}
	return id;
}

const followUpEdit = operation(
	'followUpEdit',
	'Edit Follow-Up',
	'Edit a follow-up message',
	'Change a follow-up message of the interaction',
	[FOLLOW_UP_ID, ...MESSAGE],
	async (context, itemIndex, ref) => {
		const messageId = followUpId(context, itemIndex);
		const built = buildMessage(await readMessageInput(context, itemIndex));
		return await context.withRest(async (rest) => ({
			json: await editFollowUp(rest, await applicationIdOf(rest, ref), ref.token, messageId, built),
		}));
	},
);

const followUpDelete = operation(
	'followUpDelete',
	'Delete Follow-Up',
	'Delete a follow-up message',
	'Delete a follow-up message of the interaction',
	[FOLLOW_UP_ID],
	async (context, itemIndex, ref) => {
		const messageId = followUpId(context, itemIndex);
		await context.withRest(
			async (rest) =>
				await deleteFollowUp(rest, await applicationIdOf(rest, ref), ref.token, messageId),
		);
		return { json: { success: true, id: messageId } };
	},
);

export const interactionResource: ResourceDefinition = {
	value: 'interaction',
	name: 'Interaction',
	operations: [
		reply,
		deferReply,
		deferUpdate,
		updateMessage,
		showModal,
		editReply,
		getReply,
		deleteReply,
		followUpSend,
		followUpEdit,
		followUpDelete,
	],
};
```

- [ ] **Step 5 : Enregistrer la ressource**

`nodes/DiscordBot/resources/index.ts` :

```ts
import type { ResourceDefinition } from '../types';
import { botResource } from './bot';
import { interactionResource } from './interaction';
import { messageResource } from './message';
import { utilityResource } from './utility';

/** Every resource of the Discord Bot node, in display order. */
export const RESOURCES: readonly ResourceDefinition[] = [
	botResource,
	interactionResource,
	messageResource,
	utilityResource,
];
```

- [ ] **Step 6 : Vérifier que les tests passent**

Run : `npx vitest run test/action`
Attendu : PASS (interaction : 9 ; les tests du node — tri des ressources, libellés `action` — restent verts).

- [ ] **Step 7 : Prettier, typecheck, lint, build, commit**

Run : `npx prettier --write nodes test && npx tsc --noEmit -p tsconfig.json && npm run lint && npm run build`
Attendu : aucune erreur ; un nom d'opération refusé par une règle de casse se corrige dans `name` sans changer `value`.

```bash
git add nodes test
git commit -m "feat: add the interaction resource with automatic adaptation to the acknowledgement" -m "Co-Authored-By: Claude Opus 5.5 (1M context) <noreply@anthropic.com>"
```

---

### Task 8 : Codec `n8nw:`, état Send and Wait et baux Gateway

**Files:**
- Create: `shared/sendAndWait/codec.ts`, `shared/sendAndWait/state.ts`
- Modify: `shared/connection/DiscordConnection.ts` (`ConnectionDeps.waits`), `shared/connection/registry.ts`, `nodes/DiscordBotTrigger/DiscordBotTrigger.node.ts`, `test/trigger/node.test.ts` (faux contexte)
- Test: `test/sendAndWait/codec.test.ts`, `test/sendAndWait/state.test.ts`, `test/connection/rest-usage.test.ts` (ajout), `test/trigger/interactions.test.ts` (ajout)

**Interfaces:**
- Consumes : `DiscordInputError` (2a), `DiscordConnectionRegistry.obtain` / `acquireLease` (Phase 1), `JsonObject`.
- Produces :
  - `WAIT_PREFIX = 'n8nw:'`, `OPEN_FORM_CHOICE = 'f'` (bouton ouvrant le formulaire, traité par le routeur), `interface ResumeTarget { executionId: string; nodeId: string; signature: string }` (signature en hexadécimal), `interface WaitCustomId extends ResumeTarget { choice: string }`
  - `encodeWaitCustomId(target: ResumeTarget, choice: string): string` (`choice` : `[a-z0-9]{1,8}`), `decodeWaitCustomId(customId: string): WaitCustomId | undefined`
  - `parseResumeUrl(url: string): { baseUrl: string; target: ResumeTarget }`, `resumeUrl(baseUrl: string, target: ResumeTarget): string`, `waitKey(target: Pick<ResumeTarget, 'executionId' | 'nodeId'>): string`
  - `fallbackWaitingBaseUrl(instanceBaseUrl: string, env?: Record<string, string | undefined>): string`
  - `interface WaitForm { modal: JsonObject; allowedUserIds: string[]; allowedRoleIds: string[]; notAllowedMessage: string }`, `interface PostResult { status: number; contentType: string; body: unknown }`, `type Poster = (url: string, body: JsonObject) => Promise<PostResult>`, `fetchPoster: Poster`
  - `class SendAndWaitState { constructor(post?: Poster, now?: () => number); readonly post: Poster; setWaitingBaseUrl(url, exact: boolean): void; waitingBaseUrl(): string | undefined; rememberForm(key, form: WaitForm, until?: Date): void; form(key): WaitForm | undefined; hold(key, release: () => void, until?: Date): void; release(key): void; readonly holdCount: number }`
  - `ConnectionDeps.waits?: SendAndWaitState` ; `DiscordConnectionRegistry.waits: SendAndWaitState` (transmis à chaque connexion) ; `DiscordConnectionRegistry.holdGateway(options, key: string, until?: Date): Promise<void>`
  - Chaque activation du trigger enregistre l'URL d'attente de repli (`exact: false`).

- [ ] **Step 1 : Écrire les tests en échec**

`test/sendAndWait/codec.test.ts` :

```ts
import { describe, expect, it } from 'vitest';
import {
	decodeWaitCustomId,
	encodeWaitCustomId,
	fallbackWaitingBaseUrl,
	parseResumeUrl,
	resumeUrl,
	waitKey,
} from '../../shared/sendAndWait/codec';

const HEX_64 = 'ab'.repeat(32);
const NODE_ID = '2b0e5c39-1f0e-4b8e-9a52-0c8a57f1c0de';
const target = { executionId: '123456789', nodeId: NODE_ID, signature: HEX_64 };

describe('Send and Wait custom IDs', () => {
	it('round-trips execution, node, choice and signature within 100 characters', () => {
		const customId = encodeWaitCustomId(target, '0');
		expect(customId.startsWith('n8nw:')).toBe(true);
		expect(customId.length).toBeLessThanOrEqual(100);
		expect(decodeWaitCustomId(customId)).toEqual({ ...target, choice: '0' });
	});

	it('keeps execution and node IDs of other shapes', () => {
		const odd = { executionId: 'abc-DEF', nodeId: 'Node 1', signature: HEX_64 };
		expect(decodeWaitCustomId(encodeWaitCustomId(odd, 'm'))).toEqual({ ...odd, choice: 'm' });
	});

	it('rejects foreign or damaged custom IDs', () => {
		expect(decodeWaitCustomId('vote:yes')).toBeUndefined();
		expect(decodeWaitCustomId('n8nw:1:2:3')).toBeUndefined();
		expect(decodeWaitCustomId(encodeWaitCustomId(target, '0').slice(0, -4))).toBeUndefined();
	});

	it('refuses choices Discord could not carry', () => {
		expect(() => encodeWaitCustomId(target, 'Approve!')).toThrow(
			'Invalid Send and Wait choice "Approve!"',
		);
	});
});

describe('resume URLs', () => {
	it('splits the signed URL of n8n and rebuilds it exactly', () => {
		const url = `https://n8n.example.com/base/webhook-waiting/123456789/${NODE_ID}?signature=${HEX_64}`;
		const parsed = parseResumeUrl(url);
		expect(parsed).toEqual({ baseUrl: 'https://n8n.example.com/base/webhook-waiting', target });
		expect(resumeUrl(parsed.baseUrl, parsed.target)).toBe(url);
		expect(waitKey(target)).toBe(`123456789:${NODE_ID}`);
	});

	it('refuses an unexpected resume URL', () => {
		expect(() => parseResumeUrl('https://n8n.example.com/webhook-waiting/1')).toThrow(
			'n8n returned an unexpected resume URL',
		);
	});

	it('guesses the waiting URL like n8n does', () => {
		expect(fallbackWaitingBaseUrl('http://localhost:5678/', {})).toBe(
			'http://localhost:5678/webhook-waiting',
		);
		expect(
			fallbackWaitingBaseUrl('http://localhost:5678/', {
				WEBHOOK_URL: '"https://hooks.example.com/"',
				N8N_ENDPOINT_WEBHOOK_WAIT: 'wait',
			}),
		).toBe('https://hooks.example.com/wait');
	});
});
```

`test/sendAndWait/state.test.ts` :

```ts
import { afterEach, describe, expect, it, vi } from 'vitest';
import { SendAndWaitState } from '../../shared/sendAndWait/state';

const poster = () =>
	vi.fn(async () => ({ status: 200, contentType: 'application/json', body: {} }));

afterEach(() => {
	vi.useRealTimers();
});

describe('SendAndWaitState', () => {
	it('keeps the exact waiting URL over a guessed one', () => {
		const state = new SendAndWaitState(poster());
		state.setWaitingBaseUrl('http://guess/webhook-waiting/', false);
		expect(state.waitingBaseUrl()).toBe('http://guess/webhook-waiting');
		state.setWaitingBaseUrl('https://exact/webhook-waiting', true);
		state.setWaitingBaseUrl('http://guess/webhook-waiting', false);
		expect(state.waitingBaseUrl()).toBe('https://exact/webhook-waiting');
	});

	it('remembers forms until their deadline', () => {
		let now = 0;
		const state = new SendAndWaitState(poster(), () => now);
		const form = {
			modal: { title: 'T' },
			allowedUserIds: [],
			allowedRoleIds: [],
			notAllowedMessage: 'No',
		};
		state.rememberForm('k', form, new Date(1000));
		expect(state.form('k')).toEqual(form);
		now = 1001;
		expect(state.form('k')).toBeUndefined();
	});

	it('releases a gateway hold once, at the deadline or on demand', () => {
		vi.useFakeTimers({ now: 0 });
		const state = new SendAndWaitState(poster());
		const release = vi.fn();
		state.hold('k', release, new Date(5000));
		vi.advanceTimersByTime(4999);
		expect(release).not.toHaveBeenCalled();
		vi.advanceTimersByTime(1);
		expect(release).toHaveBeenCalledTimes(1);
		const second = vi.fn();
		state.hold('k2', second);
		state.release('k2');
		state.release('k2');
		expect(second).toHaveBeenCalledTimes(1);
		expect(state.holdCount).toBe(0);
	});
});
```

Dans `test/connection/rest-usage.test.ts`, ajouter `import { SendAndWaitState } from '../../shared/sendAndWait/state';` et à la fin :

```ts
describe('registry.holdGateway', () => {
	it('keeps the gateway connected until the hold is released', async () => {
		const { registry, clients } = setup();
		expect(registry.waits).toBeInstanceOf(SendAndWaitState);
		const holding = registry.holdGateway(options, 'k');
		await vi.waitFor(() => expect(clients[0].loginCalls).toBe(1));
		clients[0].emitReady();
		await holding;
		await vi.advanceTimersByTimeAsync(120_000);
		expect(clients[0].destroyCalls).toBe(0);
		registry.waits.release('k');
		await vi.advanceTimersByTimeAsync(60_000);
		expect(clients[0].destroyCalls).toBe(1);
	});
});
```

Dans `test/trigger/interactions.test.ts`, ajouter dans le `describe` :

```ts
	it('tells Send and Wait where n8n waits for answers', async () => {
		vi.stubEnv('WEBHOOK_URL', '');
		vi.stubEnv('N8N_ENDPOINT_WEBHOOK_WAIT', '');
		await activate({ event: 'messageCreate' });
		const registry = Reflect.get(globalThis, REGISTRY_KEY) as DiscordConnectionRegistry;
		expect(registry.waits.waitingBaseUrl()).toBe('http://localhost:5678/webhook-waiting');
		vi.unstubAllEnvs();
	});
```

Dans `test/trigger/node.test.ts`, ajouter à l'objet `context` de `fakeTriggerContext` : `getInstanceBaseUrl: () => 'http://localhost:5678/',`.

- [ ] **Step 2 : Vérifier que les tests échouent**

Run : `npx vitest run test/sendAndWait test/connection/rest-usage.test.ts test/trigger/interactions.test.ts`
Attendu : FAIL — modules `codec` / `state` introuvables, `registry.waits` absent.

- [ ] **Step 3 : Implémenter `shared/sendAndWait/codec.ts`**

```ts
import { DiscordInputError } from '../api/errors';

export const WAIT_PREFIX = 'n8nw:';

/** Choice of the button opening a Send and Wait form: the router shows the modal itself. */
export const OPEN_FORM_CHOICE = 'f';

const MAX_CUSTOM_ID = 100;
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const CHOICE = /^[a-z0-9]{1,8}$/;
const HEX_SIGNATURE = /^[0-9a-f]{64}$/;
const BASE36 = /^[0-9a-z]+$/;
const RAW_MARK = '~';

export interface ResumeTarget {
	executionId: string;
	nodeId: string;
	/** HMAC of the resume URL, hexadecimal, as n8n puts it in `?signature=`. */
	signature: string;
}

export interface WaitCustomId extends ResumeTarget {
	choice: string;
}

function encodeRaw(text: string): string {
	return `${RAW_MARK}${Buffer.from(text).toString('base64url')}`;
}

function decodeRaw(text: string): string {
	return Buffer.from(text.slice(RAW_MARK.length), 'base64url').toString();
}

function encodeExecutionId(id: string): string {
	return /^\d+$/.test(id) ? BigInt(id).toString(36) : encodeRaw(id);
}

function decodeExecutionId(text: string): string | undefined {
	if (text.startsWith(RAW_MARK)) return decodeRaw(text);
	if (!BASE36.test(text)) return undefined;
	return [...text]
		.reduce((value, digit) => value * BigInt(36) + BigInt(parseInt(digit, 36)), BigInt(0))
		.toString();
}

function encodeNodeId(id: string): string {
	return UUID.test(id)
		? Buffer.from(id.replace(/-/g, ''), 'hex').toString('base64url')
		: encodeRaw(id);
}

function decodeNodeId(text: string): string | undefined {
	if (text.startsWith(RAW_MARK)) return decodeRaw(text);
	const hex = Buffer.from(text, 'base64url').toString('hex');
	if (hex.length !== 32) return undefined;
	return `${hex.slice(0, 8)}-${hex.slice(8, 12)}-${hex.slice(12, 16)}-${hex.slice(16, 20)}-${hex.slice(20)}`;
}

/** `n8nw:{execution base36}:{node id base64url}:{choice}:{signature base64url}` (≈ 80 characters). */
export function encodeWaitCustomId(target: ResumeTarget, choice: string): string {
	if (!CHOICE.test(choice)) {
		throw new DiscordInputError(`Invalid Send and Wait choice "${choice}"`);
	}
	if (!HEX_SIGNATURE.test(target.signature)) {
		throw new DiscordInputError('The resume URL of n8n has an unexpected signature');
	}
	const customId = `${WAIT_PREFIX}${[
		encodeExecutionId(target.executionId),
		encodeNodeId(target.nodeId),
		choice,
		Buffer.from(target.signature, 'hex').toString('base64url'),
	].join(':')}`;
	if (customId.length > MAX_CUSTOM_ID) {
		throw new DiscordInputError(
			`The Send and Wait button ID is ${customId.length} characters, Discord allows ${MAX_CUSTOM_ID}`,
			'Report it with the n8n version you use',
		);
	}
	return customId;
}

export function decodeWaitCustomId(customId: string): WaitCustomId | undefined {
	if (!customId.startsWith(WAIT_PREFIX)) return undefined;
	const parts = customId.slice(WAIT_PREFIX.length).split(':');
	if (parts.length !== 4) return undefined;
	const [execution, node, choice, signature] = parts;
	const executionId = decodeExecutionId(execution);
	const nodeId = decodeNodeId(node);
	const hex = Buffer.from(signature, 'base64url').toString('hex');
	if (
		executionId === undefined ||
		nodeId === undefined ||
		!CHOICE.test(choice) ||
		!HEX_SIGNATURE.test(hex)
	) {
		return undefined;
	}
	return { executionId, nodeId, choice, signature: hex };
}

/** Splits the URL from getSignedResumeUrl() into the waiting base URL and the resume target. */
export function parseResumeUrl(url: string): { baseUrl: string; target: ResumeTarget } {
	const parsed = new URL(url);
	const signature = parsed.searchParams.get('signature') ?? '';
	const segments = parsed.pathname.split('/');
	const nodeId = decodeURIComponent(segments.pop() ?? '');
	const executionId = segments.pop() ?? '';
	if (!HEX_SIGNATURE.test(signature) || executionId === '' || nodeId === '') {
		throw new DiscordInputError(
			'n8n returned an unexpected resume URL',
			'Send and Wait needs n8n 2.41 or later',
		);
	}
	return {
		baseUrl: `${parsed.origin}${segments.join('/')}`,
		target: { executionId, nodeId, signature },
	};
}

/** The URL n8n signed: same path and query, so the signature check passes. */
export function resumeUrl(baseUrl: string, target: ResumeTarget): string {
	return `${baseUrl.replace(/\/+$/, '')}/${target.executionId}/${encodeURIComponent(target.nodeId)}?signature=${target.signature}`;
}

export function waitKey(target: Pick<ResumeTarget, 'executionId' | 'nodeId'>): string {
	return `${target.executionId}:${target.nodeId}`;
}

/** Waiting webhook URL rebuilt like n8n: WEBHOOK_URL (or the instance URL) + N8N_ENDPOINT_WEBHOOK_WAIT. */
export function fallbackWaitingBaseUrl(
	instanceBaseUrl: string,
	env: Record<string, string | undefined> = process.env,
): string {
	const webhookUrl = (env.WEBHOOK_URL ?? '').trim().replace(/^["']|["']$/g, '');
	const base = (webhookUrl === '' ? instanceBaseUrl : webhookUrl).replace(/\/+$/, '');
	return `${base}/${env.N8N_ENDPOINT_WEBHOOK_WAIT || 'webhook-waiting'}`;
}
```

- [ ] **Step 4 : Implémenter `shared/sendAndWait/state.ts`**

```ts
import type { JsonObject } from '../events/json';

export interface WaitForm {
	modal: JsonObject;
	allowedUserIds: string[];
	allowedRoleIds: string[];
	notAllowedMessage: string;
}

export interface PostResult {
	status: number;
	contentType: string;
	body: unknown;
}

export type Poster = (url: string, body: JsonObject) => Promise<PostResult>;

const POST_TIMEOUT_MS = 15_000;
/** setTimeout accepts at most ~24.8 days. */
const MAX_TIMER_MS = 2_147_483_647;

/** POSTs a Send and Wait answer to the waiting webhook of this n8n instance. */
export const fetchPoster: Poster = async (url, body) => {
	const response = await fetch(url, {
		method: 'POST',
		headers: { 'content-type': 'application/json' },
		body: JSON.stringify(body),
		signal: AbortSignal.timeout(POST_TIMEOUT_MS),
	});
	const contentType = response.headers.get('content-type') ?? '';
	const text = await response.text();
	let parsed: unknown = text;
	if (contentType.includes('application/json')) {
		try {
			parsed = JSON.parse(text);
		} catch {
			parsed = text;
		}
	}
	return { status: response.status, contentType, body: parsed };
};

interface Hold {
	readonly release: () => void;
	timer?: ReturnType<typeof setTimeout>;
}

/** Process-wide Send and Wait state: where n8n waits for answers, open forms, gateway holds. */
export class SendAndWaitState {
	private baseUrl: { url: string; exact: boolean } | undefined;

	private readonly forms = new Map<string, { form: WaitForm; expiresAt?: number }>();

	private readonly holds = new Map<string, Hold>();

	constructor(
		readonly post: Poster = fetchPoster,
		private readonly now: () => number = Date.now,
	) {}

	/** The URL of a Send and Wait execution is exact; one guessed by a trigger never replaces it. */
	setWaitingBaseUrl(url: string, exact: boolean): void {
		if (this.baseUrl?.exact === true && !exact) {
			return;
		}
		this.baseUrl = { url: url.replace(/\/+$/, ''), exact };
	}

	waitingBaseUrl(): string | undefined {
		return this.baseUrl?.url;
	}

	rememberForm(key: string, form: WaitForm, until?: Date): void {
		this.forms.set(key, { form, expiresAt: until?.getTime() });
	}

	form(key: string): WaitForm | undefined {
		const stored = this.forms.get(key);
		if (stored === undefined) {
			return undefined;
		}
		if (stored.expiresAt !== undefined && stored.expiresAt < this.now()) {
			this.forms.delete(key);
			return undefined;
		}
		return stored.form;
	}

	/** Keeps the gateway connected (lease `release`) until the answer, the deadline or release(). */
	hold(key: string, release: () => void, until?: Date): void {
		this.release(key);
		const hold: Hold = { release };
		if (until !== undefined) {
			const delay = Math.min(Math.max(0, until.getTime() - this.now()), MAX_TIMER_MS);
			hold.timer = setTimeout(() => this.release(key), delay);
			hold.timer.unref();
		}
		this.holds.set(key, hold);
	}

	release(key: string): void {
		const hold = this.holds.get(key);
		if (hold === undefined) {
			return;
		}
		this.holds.delete(key);
		this.forms.delete(key);
		if (hold.timer !== undefined) {
			clearTimeout(hold.timer);
		}
		hold.release();
	}

	get holdCount(): number {
		return this.holds.size;
	}
}
```

- [ ] **Step 5 : Registre, connexion et trigger**

Dans `shared/connection/DiscordConnection.ts`, ajouter `import type { SendAndWaitState } from '../sendAndWait/state';` et, dans `interface ConnectionDeps`, `waits?: SendAndWaitState;`.

Dans `shared/connection/registry.ts` :
- ajouter `import { SendAndWaitState } from '../sendAndWait/state';` ;
- ajouter le champ `readonly waits: SendAndWaitState;` et, dans le constructeur, `this.waits = deps.waits ?? new SendAndWaitState();` ;
- dans `obtain`, remplacer le dernier argument `this.deps,` de `new DiscordConnection(` par `{ ...this.deps, waits: this.waits },` ;
- ajouter après `withGateway` :

```ts
	/** Keeps the gateway of this token online for a pending Send and Wait (see SendAndWaitState). */
	async holdGateway(options: ConnectionOptions, key: string, until?: Date): Promise<void> {
		const release = await this.obtain(options).acquireLease();
		this.waits.hold(key, release, until);
	}
```

Dans `nodes/DiscordBotTrigger/DiscordBotTrigger.node.ts` :
- ajouter `import { fallbackWaitingBaseUrl } from '../../shared/sendAndWait/codec';` ;
- juste avant `let unsubscribe: () => void;` :

```ts
		// Send and Wait clicks resume executions through the waiting webhook of this instance.
		DiscordConnectionRegistry.global().waits.setWaitingBaseUrl(
			fallbackWaitingBaseUrl(this.getInstanceBaseUrl()),
			false,
		);
```

- [ ] **Step 6 : Vérifier que les tests passent**

Run : `npx vitest run test/sendAndWait test/connection test/trigger`
Attendu : PASS (codec : 7, state : 3, holdGateway : 1, trigger : +1).

- [ ] **Step 7 : Prettier, typecheck, lint, build, commit**

Run : `npx prettier --write shared nodes test && npx tsc --noEmit -p tsconfig.json && npm run lint && npm run build`

```bash
git add shared nodes test
git commit -m "feat: add the send and wait custom ID codec, resume URLs and gateway holds" -m "Co-Authored-By: Claude Opus 5.5 (1M context) <noreply@anthropic.com>"
```

---

### Task 9 : Send and Wait — paramètres, choix, composants et sorties

**Files:**
- Create: `nodes/DiscordBot/resources/message/sendAndWait/description.ts`, `nodes/DiscordBot/resources/message/sendAndWait/config.ts`
- Modify: `shared/builders/modal/read.ts` (surcharge du `custom_id`), `nodes/DiscordBot/DiscordBot.node.ts` (sorties dynamiques), `test/builders/modal.test.ts`
- Test: `test/action/sendAndWait-config.test.ts`

**Interfaces:**
- Consumes : `encodeWaitCustomId`, `OPEN_FORM_CHOICE`, `ResumeTarget`, `decodeWaitCustomId` (Task 8), `buildButton`, `buildSelect`, `MessageBuildError`, `countComponents`, `FLAG_IS_COMPONENTS_V2`, `BuiltMessage`, `ButtonStyleName`, `messageProperties`, `modalProperties`, `integer`, `text`, `ParameterSource` (2a), `channelLocator` (2a), `parseIdList`, `objects`, `toJson` (Phase 1), `WAIT_INDEFINITELY` (n8n-workflow).
- Produces :
  - `readModal(context, itemIndex, overrides?: { customId?: string }): JsonObject` (surcharge du `custom_id`, UI et JSON)
  - `type ResponseType = 'approval' | 'customButtons' | 'select' | 'form'`, `type AfterResponse = 'disable' | 'delete' | 'nothing'`
  - `interface WaitChoice { code: string; value: string; label: string; style?: ButtonStyleName; emoji?: string; description?: string }`
  - `interface WaitConfig { responseType; choices: WaitChoice[]; selectPlaceholder?: string; formButtonLabel: string; allowedUserIds: string[]; allowedRoleIds: string[]; notAllowedMessage: string; afterResponse: AfterResponse; waitTill: Date }`
  - `SELECT_CHOICE = 's'`, `FORM_OPEN = 'f'`, `FORM_SUBMIT = 'm'`, `DEFAULT_NOT_ALLOWED`
  - `readWaitConfig(source: ParameterSource, itemIndex: number, now?: number): WaitConfig`
  - `waitComponents(config: WaitConfig, target: ResumeTarget): JsonObject` (rangée d'action)
  - `withWaitComponents(built: BuiltMessage, row: JsonObject): BuiltMessage`
  - `sendAndWaitProperties: INodeProperties[]`, `sendAndWaitOutputs(parameters): Array<{ type: 'main'; displayName?: string }>` (fonction autonome)
  - `DiscordBot.description.outputs = '={{(sendAndWaitOutputs)($parameter)}}'`

- [ ] **Step 1 : Écrire les tests en échec**

Dans `test/builders/modal.test.ts`, ajouter dans `describe('readModal', …)` :

```ts
	it('lets the caller set the custom ID', () => {
		const ui = context({
			modalMode: 'ui',
			modalTitle: 'Form',
			'modalFields.field': [{ kind: 'shortText', label: 'Name', customId: 'name', required: true }],
		});
		expect(readModal(ui, 0, { customId: 'n8nw:x' })).toMatchObject({ custom_id: 'n8nw:x' });
		const json = context({
			modalMode: 'json',
			modalJson: '{"title":"T","custom_id":"c","components":[]}',
		});
		expect(readModal(json, 0, { customId: 'n8nw:y' })).toMatchObject({ custom_id: 'n8nw:y' });
	});
```

`test/action/sendAndWait-config.test.ts` :

```ts
import { WAIT_INDEFINITELY } from 'n8n-workflow';
import { describe, expect, it } from 'vitest';
import { DiscordBot } from '../../nodes/DiscordBot/DiscordBot.node';
import {
	readWaitConfig,
	waitComponents,
	withWaitComponents,
} from '../../nodes/DiscordBot/resources/message/sendAndWait/config';
import { sendAndWaitOutputs } from '../../nodes/DiscordBot/resources/message/sendAndWait/description';
import { decodeWaitCustomId } from '../../shared/sendAndWait/codec';

const HEX_64 = 'ab'.repeat(32);
const target = {
	executionId: '42',
	nodeId: '2b0e5c39-1f0e-4b8e-9a52-0c8a57f1c0de',
	signature: HEX_64,
};
const source = (parameters: Record<string, unknown>) => ({
	getNodeParameter: (name: string, _itemIndex: number, fallback?: unknown) =>
		name in parameters ? parameters[name] : fallback,
});
const customIds = (row: Record<string, unknown>) =>
	(row.components as Array<{ custom_id: string }>).map((component) => component.custom_id);

describe('readWaitConfig', () => {
	it('defaults to Approve and Decline without time limit, for everyone', () => {
		expect(readWaitConfig(source({}), 0)).toEqual({
			responseType: 'approval',
			choices: [
				{ code: '0', value: 'approve', label: 'Approve', style: 'success' },
				{ code: '1', value: 'decline', label: 'Decline', style: 'danger' },
			],
			formButtonLabel: 'Respond',
			allowedUserIds: [],
			allowedRoleIds: [],
			notAllowedMessage: 'You are not allowed to answer this request',
			afterResponse: 'disable',
			waitTill: WAIT_INDEFINITELY,
		});
	});

	it('reads custom buttons, select options, people allowed and the time limit', () => {
		const config = readWaitConfig(
			source({
				responseType: 'customButtons',
				'choices.choice': [
					{ label: 'Ship it', value: 'ship', style: 'success', emoji: '🚀' },
					{ label: '', style: 'secondary' },
				],
				allowedRoleIds: '223456789012345678, 323456789012345678',
				limitWaitTime: true,
				waitAmount: 2,
				waitUnit: 'hours',
			}),
			0,
			1_000,
		);
		expect(config.choices).toEqual([
			{ code: '0', value: 'ship', label: 'Ship it', style: 'success', emoji: '🚀' },
			{ code: '1', value: 'Button 2', label: 'Button 2', style: 'secondary' },
		]);
		expect(config.allowedRoleIds).toEqual(['223456789012345678', '323456789012345678']);
		expect(config.waitTill).toEqual(new Date(1_000 + 2 * 3_600_000));
		const select = readWaitConfig(
			source({
				responseType: 'select',
				'selectChoices.choice': [{ label: 'Red', value: 'red' }, { label: 'Blue' }],
			}),
			0,
		);
		expect(select.choices).toEqual([
			{ code: '0', value: 'red', label: 'Red' },
			{ code: '1', value: 'Blue', label: 'Blue' },
		]);
	});

	it('limits the number of buttons', () => {
		const six = Array.from({ length: 6 }, (_, index) => ({ label: String(index) }));
		expect(() =>
			readWaitConfig(source({ responseType: 'customButtons', 'choices.choice': six }), 0),
		).toThrow('Send and Wait: 6 buttons, between 1 and 5 required');
	});
});

describe('waitComponents', () => {
	it('encodes each answer in the custom ID of its button', () => {
		const row = waitComponents(readWaitConfig(source({}), 0), target);
		expect(customIds(row).map((customId) => decodeWaitCustomId(customId)?.choice)).toEqual([
			'0',
			'1',
		]);
		expect(row).toMatchObject({
			type: 1,
			components: [
				{ type: 2, style: 3, label: 'Approve' },
				{ type: 2, style: 4, label: 'Decline' },
			],
		});
	});

	it('builds a select whose option values are the answer positions', () => {
		const row = waitComponents(
			readWaitConfig(
				source({
					responseType: 'select',
					selectPlaceholder: 'Pick',
					'selectChoices.choice': [{ label: 'Red', value: 'red' }],
				}),
				0,
			),
			target,
		);
		expect(row).toMatchObject({
			type: 1,
			components: [
				{ type: 3, placeholder: 'Pick', min_values: 1, max_values: 1, options: [{ label: 'Red', value: '0' }] },
			],
		});
		expect(decodeWaitCustomId(customIds(row)[0])?.choice).toBe('s');
	});

	it('opens the form with one button', () => {
		const row = waitComponents(
			readWaitConfig(source({ responseType: 'form', formButtonLabel: 'Fill in' }), 0),
			target,
		);
		expect(row).toMatchObject({ components: [{ type: 2, label: 'Fill in' }] });
		expect(decodeWaitCustomId(customIds(row)[0])?.choice).toBe('f');
	});

	it('keeps every custom ID within 100 characters for realistic IDs', () => {
		const row = waitComponents(
			readWaitConfig(source({ responseType: 'customButtons', 'choices.choice': [{ label: 'A' }] }), 0),
			{ ...target, executionId: '9999999999' },
		);
		expect(customIds(row)[0].length).toBeLessThanOrEqual(100);
	});
});

describe('withWaitComponents', () => {
	const row = { type: 1, components: [] };

	it('adds the answer row to classic and Components V2 messages', () => {
		expect(withWaitComponents({ body: { content: 'Deploy?' }, files: [] }, row).body).toEqual({
			content: 'Deploy?',
			components: [row],
		});
		const v2 = withWaitComponents(
			{ body: { flags: 1 << 15, components: [{ type: 10, content: 'Deploy?' }] }, files: [] },
			row,
		);
		expect(v2.body.components).toEqual([{ type: 10, content: 'Deploy?' }, row]);
	});

	it('refuses a classic message that already has five rows', () => {
		const five = Array.from({ length: 5 }, () => ({ type: 1, components: [] }));
		expect(() => withWaitComponents({ body: { components: five }, files: [] }, row)).toThrow(
			'Send and Wait: the message already has 5 rows',
		);
	});
});

describe('Send and Wait outputs', () => {
	const names = (outputs: Array<{ displayName?: string }>) =>
		outputs.map((output) => output.displayName);

	it('puts Timeout first, then one output per answer', () => {
		expect(names(sendAndWaitOutputs({ resource: 'message', operation: 'sendAndWait' }))).toEqual([
			'Timeout',
			'Approve',
			'Decline',
		]);
		expect(
			names(
				sendAndWaitOutputs({
					resource: 'message',
					operation: 'sendAndWait',
					responseType: 'customButtons',
					choices: { choice: [{ label: 'Yes' }, { label: '' }] },
				}),
			),
		).toEqual(['Timeout', 'Yes', 'Button 2']);
		expect(
			names(
				sendAndWaitOutputs({ resource: 'message', operation: 'sendAndWait', responseType: 'form' }),
			),
		).toEqual(['Timeout', 'Submitted']);
		expect(sendAndWaitOutputs({ resource: 'message', operation: 'send' })).toEqual([
			{ type: 'main' },
		]);
	});

	it('is evaluated by n8n from the node description', () => {
		const outputs = String(new DiscordBot().description.outputs);
		const evaluate = new Function('$parameter', `return ${outputs.slice(3, -2)};`) as (
			parameter: object,
		) => unknown;
		expect(
			evaluate({
				resource: 'message',
				operation: 'sendAndWait',
				responseType: 'select',
				selectChoices: { choice: [{ label: 'Red' }] },
			}),
		).toEqual([
			{ type: 'main', displayName: 'Timeout' },
			{ type: 'main', displayName: 'Red' },
		]);
	});
});
```

- [ ] **Step 2 : Vérifier que les tests échouent**

Run : `npx vitest run test/action/sendAndWait-config.test.ts test/builders/modal.test.ts`
Attendu : FAIL — modules `sendAndWait/config` et `sendAndWait/description` introuvables ; `readModal` ignore la surcharge.

- [ ] **Step 3 : Surcharge du `custom_id` dans `shared/builders/modal/read.ts`**

Remplacer la fonction `readModal` par :

```ts
export function readModal(
	context: ParameterSource,
	itemIndex: number,
	overrides: { customId?: string } = {},
): JsonObject {
	const get = (name: string, fallback: unknown): unknown =>
		context.getNodeParameter(name, itemIndex, fallback);
	if (get('modalMode', 'ui') === 'json') {
		const modal = parseModalJson(get('modalJson', '{}'));
		return overrides.customId === undefined ? modal : { ...modal, custom_id: overrides.customId };
	}
	return buildModal({
		title: text(get('modalTitle', '')) ?? '',
		customId: overrides.customId ?? text(get('modalCustomId', '')) ?? '',
		fields: objects(get('modalFields.field', [])).map(readField),
	});
}
```

- [ ] **Step 4 : Implémenter `nodes/DiscordBot/resources/message/sendAndWait/config.ts`**

```ts
import { WAIT_INDEFINITELY } from 'n8n-workflow';
import { DiscordInputError } from '../../../../../shared/api/errors';
import {
	countComponents,
	FLAG_IS_COMPONENTS_V2,
} from '../../../../../shared/builders/message/blocks';
import { buildButton, buildSelect } from '../../../../../shared/builders/message/components';
import { MessageBuildError } from '../../../../../shared/builders/message/errors';
import type { BuiltMessage, ButtonStyleName } from '../../../../../shared/builders/message/types';
import { integer, text, type ParameterSource } from '../../../../../shared/builders/params';
import { parseIdList } from '../../../../../shared/events/filters';
import { objects, toJson, type JsonObject } from '../../../../../shared/events/json';
import {
	encodeWaitCustomId,
	OPEN_FORM_CHOICE,
	type ResumeTarget,
} from '../../../../../shared/sendAndWait/codec';

export type ResponseType = 'approval' | 'customButtons' | 'select' | 'form';
export type AfterResponse = 'disable' | 'delete' | 'nothing';

export interface WaitChoice {
	/** Carried by the custom ID (buttons) or the select option value. */
	readonly code: string;
	/** Returned to the workflow as $json.choice. */
	readonly value: string;
	readonly label: string;
	readonly style?: ButtonStyleName;
	readonly emoji?: string;
	readonly description?: string;
}

export interface WaitConfig {
	readonly responseType: ResponseType;
	/** Answers in output order; output 0 is Timeout. */
	readonly choices: WaitChoice[];
	readonly selectPlaceholder?: string;
	readonly formButtonLabel: string;
	readonly allowedUserIds: string[];
	readonly allowedRoleIds: string[];
	readonly notAllowedMessage: string;
	readonly afterResponse: AfterResponse;
	/** WAIT_INDEFINITELY without time limit. */
	readonly waitTill: Date;
}

export const SELECT_CHOICE = 's';
export const FORM_OPEN = OPEN_FORM_CHOICE;
export const FORM_SUBMIT = 'm';
export const DEFAULT_NOT_ALLOWED = 'You are not allowed to answer this request';

const RESPONSE_TYPES: readonly ResponseType[] = ['approval', 'customButtons', 'select', 'form'];
const AFTER_RESPONSES: readonly AfterResponse[] = ['disable', 'delete', 'nothing'];
const BUTTON_STYLES: readonly ButtonStyleName[] = ['primary', 'secondary', 'success', 'danger'];
const WAIT_UNITS = ['minutes', 'hours', 'days'] as const;
const UNIT_MS: Readonly<Record<(typeof WAIT_UNITS)[number], number>> = {
	minutes: 60_000,
	hours: 3_600_000,
	days: 86_400_000,
};
const MAX_BUTTONS = 5;
const MAX_OPTIONS = 25;
const MAX_ROWS = 5;
const MAX_COMPONENTS = 40;

function pick<T extends string>(allowed: readonly T[], value: unknown, fallback: T): T {
	return allowed.find((candidate) => candidate === value) ?? fallback;
}

function label(value: unknown, fallback: string): string {
	return text(value)?.trim() ?? fallback;
}

function choice(fields: {
	code: string;
	value: string;
	label: string;
	style?: ButtonStyleName;
	emoji?: string;
	description?: string;
}): WaitChoice {
	return Object.fromEntries(
		Object.entries(fields).filter(([, entry]) => entry !== undefined),
	) as unknown as WaitChoice;
}

function readChoices(
	get: (name: string, fallback: unknown) => unknown,
	responseType: ResponseType,
): WaitChoice[] {
	switch (responseType) {
		case 'customButtons': {
			const entries = objects(get('choices.choice', []));
			if (entries.length === 0 || entries.length > MAX_BUTTONS) {
				throw new MessageBuildError(
					'Send and Wait',
					`${entries.length} buttons, between 1 and ${MAX_BUTTONS} required`,
				);
			}
			return entries.map((entry, index) => {
				const name = label(entry.label, `Button ${index + 1}`);
				return choice({
					code: index.toString(36),
					value: text(entry.value) ?? name,
					label: name,
					style: pick(BUTTON_STYLES, entry.style, 'primary'),
					emoji: text(entry.emoji),
				});
			});
		}
		case 'select': {
			const entries = objects(get('selectChoices.choice', []));
			if (entries.length === 0 || entries.length > MAX_OPTIONS) {
				throw new MessageBuildError(
					'Send and Wait',
					`${entries.length} options, between 1 and ${MAX_OPTIONS} required`,
				);
			}
			return entries.map((entry, index) => {
				const name = label(entry.label, `Option ${index + 1}`);
				return choice({
					code: String(index),
					value: text(entry.value) ?? name,
					label: name,
					description: text(entry.description),
					emoji: text(entry.emoji),
				});
			});
		}
		case 'form':
			return [{ code: FORM_SUBMIT, value: 'submit', label: 'Submitted' }];
		default:
			return [
				{
					code: '0',
					value: 'approve',
					label: label(get('approveLabel', 'Approve'), 'Approve'),
					style: 'success',
				},
				{
					code: '1',
					value: 'decline',
					label: label(get('declineLabel', 'Decline'), 'Decline'),
					style: 'danger',
				},
			];
	}
}

function readWaitTill(get: (name: string, fallback: unknown) => unknown, now: number): Date {
	if (get('limitWaitTime', false) !== true) {
		return WAIT_INDEFINITELY;
	}
	const amount = integer(get('waitAmount', 1)) ?? 1;
	if (amount < 1) {
		throw new DiscordInputError('Wait Amount must be at least 1');
	}
	return new Date(now + amount * UNIT_MS[pick(WAIT_UNITS, get('waitUnit', 'hours'), 'hours')]);
}

export function readWaitConfig(
	source: ParameterSource,
	itemIndex: number,
	now = Date.now(),
): WaitConfig {
	const get = (name: string, fallback: unknown): unknown =>
		source.getNodeParameter(name, itemIndex, fallback);
	const responseType = pick(RESPONSE_TYPES, get('responseType', 'approval'), 'approval');
	const placeholder = text(get('selectPlaceholder', ''));
	return {
		responseType,
		choices: readChoices(get, responseType),
		...(placeholder === undefined ? {} : { selectPlaceholder: placeholder }),
		formButtonLabel: label(get('formButtonLabel', 'Respond'), 'Respond'),
		allowedUserIds: parseIdList(get('allowedUserIds', '')),
		allowedRoleIds: parseIdList(get('allowedRoleIds', '')),
		notAllowedMessage: label(get('notAllowedMessage', DEFAULT_NOT_ALLOWED), DEFAULT_NOT_ALLOWED),
		afterResponse: pick(AFTER_RESPONSES, get('afterResponse', 'disable'), 'disable'),
		waitTill: readWaitTill(get, now),
	};
}

/** The action row answering the request; each custom ID resumes this execution. */
export function waitComponents(config: WaitConfig, target: ResumeTarget): JsonObject {
	switch (config.responseType) {
		case 'select':
			return {
				type: 1,
				components: [
					toJson(
						buildSelect(
							{
								kind: 'string',
								customId: encodeWaitCustomId(target, SELECT_CHOICE),
								placeholder: config.selectPlaceholder,
								minValues: 1,
								maxValues: 1,
								options: config.choices.map((entry) => ({
									label: entry.label,
									value: entry.code,
									description: entry.description,
									emoji: entry.emoji,
								})),
								defaultValues: [],
								channelTypes: [],
							},
							'Send and Wait › Select',
						).toJSON(),
					),
				],
			};
		case 'form':
			return {
				type: 1,
				components: [
					toJson(
						buildButton(
							{
								style: 'primary',
								label: config.formButtonLabel,
								customId: encodeWaitCustomId(target, FORM_OPEN),
							},
							'Send and Wait › Button',
						).toJSON(),
					),
				],
			};
		default:
			return {
				type: 1,
				components: config.choices.map((entry, index) =>
					toJson(
						buildButton(
							{
								style: entry.style ?? 'primary',
								label: entry.label,
								emoji: entry.emoji,
								customId: encodeWaitCustomId(target, entry.code),
							},
							`Send and Wait › Button ${index + 1}`,
						).toJSON(),
					),
				),
			};
	}
}

/** Appends the answer row to a built message, within Discord's limits. */
export function withWaitComponents(built: BuiltMessage, row: JsonObject): BuiltMessage {
	const components = [...objects(built.body.components), row];
	const flags = typeof built.body.flags === 'number' ? built.body.flags : 0;
	if ((flags & FLAG_IS_COMPONENTS_V2) !== 0) {
		const count = countComponents(components);
		if (count > MAX_COMPONENTS) {
			throw new MessageBuildError(
				'Send and Wait',
				`${count} components with the answer, maximum ${MAX_COMPONENTS}`,
			);
		}
	} else if (components.length > MAX_ROWS) {
		throw new MessageBuildError(
			'Send and Wait',
			`the message already has ${MAX_ROWS} rows; remove one to make room for the answer`,
		);
	}
	return { body: { ...built.body, components }, files: built.files };
}
```

- [ ] **Step 5 : Implémenter `nodes/DiscordBot/resources/message/sendAndWait/description.ts`**

```ts
import type { INodeProperties } from 'n8n-workflow';
import { messageProperties } from '../../../../../shared/builders/message/description';
import { modalProperties } from '../../../../../shared/builders/modal/description';
import { channelLocator } from '../../../locators';
import { DEFAULT_NOT_ALLOWED } from './config';

const BUTTON_STYLE_OPTIONS = [
	{ name: 'Danger (Red)', value: 'danger' },
	{ name: 'Primary (Blurple)', value: 'primary' },
	{ name: 'Secondary (Grey)', value: 'secondary' },
	{ name: 'Success (Green)', value: 'success' },
];

const showFor = (responseType: string[]) => ({ show: { responseType } });

export const sendAndWaitProperties: INodeProperties[] = [
	{
		displayName: 'Send To',
		name: 'target',
		type: 'options',
		options: [
			{ name: 'Channel or Thread', value: 'channel' },
			{ name: 'User (Direct Message)', value: 'user' },
		],
		default: 'channel',
	},
	{ ...channelLocator(), displayOptions: { show: { target: ['channel'] } } },
	{
		displayName: 'User ID',
		name: 'userId',
		type: 'string',
		default: '',
		required: true,
		description: 'User ID or mention',
		displayOptions: { show: { target: ['user'] } },
	},
	...messageProperties({}),
	{
		displayName: 'Response Type',
		name: 'responseType',
		type: 'options',
		noDataExpression: true,
		options: [
			{ name: 'Approval', value: 'approval', description: 'Approve and Decline buttons' },
			{ name: 'Custom Buttons', value: 'customButtons', description: 'Up to 5 buttons, one output each' },
			{ name: 'Form', value: 'form', description: 'A button opening a modal; its fields are returned' },
			{ name: 'Select Menu', value: 'select', description: 'One choice in a list, one output per option' },
		],
		default: 'approval',
	},
	{
		displayName: 'Approve Label',
		name: 'approveLabel',
		type: 'string',
		default: 'Approve',
		displayOptions: showFor(['approval']),
	},
	{
		displayName: 'Decline Label',
		name: 'declineLabel',
		type: 'string',
		default: 'Decline',
		displayOptions: showFor(['approval']),
	},
	{
		displayName: 'Buttons',
		name: 'choices',
		type: 'fixedCollection',
		typeOptions: { multipleValues: true, sortable: true },
		placeholder: 'Add Button',
		default: {},
		displayOptions: showFor(['customButtons']),
		options: [
			{
				displayName: 'Button',
				name: 'choice',
				values: [
					{ displayName: 'Label', name: 'label', type: 'string', default: '' },
					{
						displayName: 'Value',
						name: 'value',
						type: 'string',
						default: '',
						description: 'Returned as $json.choice; defaults to the label',
					},
					{
						displayName: 'Style',
						name: 'style',
						type: 'options',
						options: BUTTON_STYLE_OPTIONS,
						default: 'primary',
					},
					{ displayName: 'Emoji', name: 'emoji', type: 'string', default: '' },
				],
			},
		],
	},
	{
		displayName: 'Placeholder',
		name: 'selectPlaceholder',
		type: 'string',
		default: '',
		displayOptions: showFor(['select']),
	},
	{
		displayName: 'Options',
		name: 'selectChoices',
		type: 'fixedCollection',
		typeOptions: { multipleValues: true, sortable: true },
		placeholder: 'Add Option',
		default: {},
		displayOptions: showFor(['select']),
		options: [
			{
				displayName: 'Option',
				name: 'choice',
				values: [
					{ displayName: 'Label', name: 'label', type: 'string', default: '' },
					{
						displayName: 'Value',
						name: 'value',
						type: 'string',
						default: '',
						description: 'Returned as $json.choice; defaults to the label',
					},
					{ displayName: 'Description', name: 'description', type: 'string', default: '' },
					{ displayName: 'Emoji', name: 'emoji', type: 'string', default: '' },
				],
			},
		],
	},
	{
		displayName: 'Button Label',
		name: 'formButtonLabel',
		type: 'string',
		default: 'Respond',
		displayOptions: showFor(['form']),
	},
	...modalProperties({ responseType: ['form'] }).filter(
		(property) => property.name !== 'modalCustomId',
	),
	{
		displayName: 'Allowed User IDs',
		name: 'allowedUserIds',
		type: 'string',
		default: '',
		description: 'Comma-separated users who may answer; with no user nor role, everyone may',
	},
	{
		displayName: 'Allowed Role IDs',
		name: 'allowedRoleIds',
		type: 'string',
		default: '',
		description: 'Comma-separated roles whose members may answer',
	},
	{
		displayName: 'Not Allowed Message',
		name: 'notAllowedMessage',
		type: 'string',
		default: DEFAULT_NOT_ALLOWED,
		description: 'Private answer to anyone else who clicks',
	},
	{
		displayName: 'After Response',
		name: 'afterResponse',
		type: 'options',
		options: [
			{ name: 'Delete the Message', value: 'delete' },
			{ name: 'Disable the Buttons and Show the Answer', value: 'disable' },
			{ name: 'Do Nothing', value: 'nothing' },
		],
		default: 'disable',
	},
	{
		displayName: 'Limit Wait Time',
		name: 'limitWaitTime',
		type: 'boolean',
		default: false,
		description: 'Whether the workflow continues on the Timeout output after a while without answer',
	},
	{
		displayName: 'Wait Amount',
		name: 'waitAmount',
		type: 'number',
		typeOptions: { minValue: 1 },
		default: 1,
		displayOptions: { show: { limitWaitTime: [true] } },
	},
	{
		displayName: 'Wait Unit',
		name: 'waitUnit',
		type: 'options',
		options: [
			{ name: 'Days', value: 'days' },
			{ name: 'Hours', value: 'hours' },
			{ name: 'Minutes', value: 'minutes' },
		],
		default: 'hours',
		displayOptions: { show: { limitWaitTime: [true] } },
	},
];

interface SendAndWaitOutputParameters {
	resource?: unknown;
	operation?: unknown;
	responseType?: unknown;
	approveLabel?: unknown;
	declineLabel?: unknown;
	choices?: { choice?: Array<{ label?: unknown }> };
	selectChoices?: { choice?: Array<{ label?: unknown }> };
}

/**
 * Outputs of the node: Timeout first, then one per answer for Message → Send and Wait.
 * n8n evaluates this function from its source text, so it must not use anything outside it.
 */
export function sendAndWaitOutputs(
	parameters: SendAndWaitOutputParameters,
): Array<{ type: 'main'; displayName?: string }> {
	if (parameters.resource !== 'message' || parameters.operation !== 'sendAndWait') {
		return [{ type: 'main' }];
	}
	const labelOf = (value: unknown, fallback: string): string =>
		typeof value === 'string' && value.trim() !== '' ? value.trim() : fallback;
	let labels: string[];
	if (parameters.responseType === 'customButtons') {
		labels = ((parameters.choices && parameters.choices.choice) || []).map((entry, index) =>
			labelOf(entry.label, 'Button ' + (index + 1)),
		);
	} else if (parameters.responseType === 'select') {
		labels = ((parameters.selectChoices && parameters.selectChoices.choice) || []).map(
			(entry, index) => labelOf(entry.label, 'Option ' + (index + 1)),
		);
	} else if (parameters.responseType === 'form') {
		labels = ['Submitted'];
	} else {
		labels = [
			labelOf(parameters.approveLabel, 'Approve'),
			labelOf(parameters.declineLabel, 'Decline'),
		];
	}
	const outputs: Array<{ type: 'main'; displayName: string }> = [
		{ type: 'main', displayName: 'Timeout' },
	];
	for (const name of labels) {
		outputs.push({ type: 'main', displayName: name });
	}
	return outputs;
}
```

- [ ] **Step 6 : Sorties dynamiques dans `nodes/DiscordBot/DiscordBot.node.ts`**

Ajouter `import { sendAndWaitOutputs } from './resources/message/sendAndWait/description';` et remplacer `outputs: [NodeConnectionTypes.Main],` par :

```ts
		outputs: `={{(${sendAndWaitOutputs})($parameter)}}`,
```

(`NodeConnectionTypes` reste utilisé par `inputs`.)

- [ ] **Step 7 : Vérifier que les tests passent**

Run : `npx vitest run test/action test/builders`
Attendu : PASS (sendAndWait-config : 12, modal : +1 ; tests 2a du node verts).

- [ ] **Step 8 : Prettier, typecheck, lint, build, commit**

Run : `npx prettier --write nodes shared test && npx tsc --noEmit -p tsconfig.json && npm run lint && npm run build`
Attendu : aucune erreur ; un libellé refusé par une règle de casse se corrige dans `displayName` / `name` sans changer `name` du paramètre ni `value`.

```bash
git add nodes shared test
git commit -m "feat: add send and wait answers, components and outputs" -m "Co-Authored-By: Claude Opus 5.5 (1M context) <noreply@anthropic.com>"
```

---

### Task 10 : Send and Wait — envoi et mise en attente

**Files:**
- Create: `nodes/DiscordBot/resources/message/sendAndWait/execute.ts`
- Modify: `nodes/DiscordBot/context.ts`, `nodes/DiscordBot/resources/message/index.ts`, `test/helpers/fakeContext.ts`, `test/action/message-manage.test.ts` (23 → 24 opérations)
- Test: `test/action/sendAndWait-execute.test.ts`

**Interfaces:**
- Consumes : `parseResumeUrl`, `encodeWaitCustomId`, `waitKey` (Task 8), `SendAndWaitState`, `registry.holdGateway`, `registry.waits` (Task 8), `readWaitConfig`, `waitComponents`, `withWaitComponents`, `FORM_SUBMIT`, `sendAndWaitProperties`, `readModal` avec surcharge (Task 9), `buildMessage`, `readMessageInput`, `readChannelId`, `openDmChannel`, `sendBuilt` (2a), `SEND_AND_WAIT_OPERATION`, `WAIT_INDEFINITELY` (n8n-workflow).
- Produces :
  - `OperationContext.sendAndWait: { readonly state: SendAndWaitState; hold(key: string, until?: Date): Promise<void> }`
  - `FakeContextOptions.waits?: SendAndWaitState`, `FakeContextOptions.functions?: Record<string, unknown>` (fusionné dans `context.functions`) ; `context.sendAndWait.hold` est un `vi.fn` qui enregistre un bail factice dans l'état.
  - opération `sendAndWait` (24e opération de `messageResource`) : envoie pour le premier item, garde le Gateway, mémorise le formulaire, `putExecutionToWait(waitTill)`, renvoie l'item d'entrée.

- [ ] **Step 1 : Étendre le contexte et le faux contexte**

Dans `nodes/DiscordBot/context.ts` :
- ajouter `import type { SendAndWaitState } from '../../shared/sendAndWait/state';` ;
- ajouter à `OperationContext`, après `interactionStore()` :

```ts
	/** Send and Wait: process-wide state and the gateway hold keeping the bot online meanwhile. */
	readonly sendAndWait: {
		readonly state: SendAndWaitState;
		hold(key: string, until?: Date): Promise<void>;
	};
```

- ajouter dans l'objet renvoyé par `createOperationContext`, après `interactionStore` :

```ts
		sendAndWait: {
			state: registry.waits,
			hold: async (key, until) => await registry.holdGateway(requireOptions(), key, until),
		},
```

Dans `test/helpers/fakeContext.ts` :
- ajouter `import { SendAndWaitState } from '../../shared/sendAndWait/state';` ;
- ajouter à `FakeContextOptions` : `waits?: SendAndWaitState;` et `functions?: Record<string, unknown>;` ;
- au début de `fakeContext`, après `const items = …;`, ajouter :

```ts
	const waits =
		options.waits ??
		new SendAndWaitState(async () => ({ status: 200, contentType: 'application/json', body: {} }));
```

- remplacer `functions: { helpers: options.helpers ?? {} } as unknown as IExecuteFunctions,` par :

```ts
		functions: {
			helpers: options.helpers ?? {},
			...options.functions,
		} as unknown as IExecuteFunctions,
```

- ajouter dans l'objet renvoyé, après `interactionStore` :

```ts
		sendAndWait: {
			state: waits,
			hold: vi.fn(async (key: string, until?: Date) => {
				waits.hold(key, () => undefined, until);
			}),
		},
```

Dans `test/action/message-manage.test.ts`, remplacer `expect(values).toHaveLength(23);` par `expect(values).toHaveLength(24);`.

- [ ] **Step 2 : Écrire le test en échec `test/action/sendAndWait-execute.test.ts`**

```ts
import { WAIT_INDEFINITELY } from 'n8n-workflow';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { messageResource } from '../../nodes/DiscordBot/resources/message';
import type { ItemOutput, OperationDefinition } from '../../nodes/DiscordBot/types';
import { decodeWaitCustomId } from '../../shared/sendAndWait/codec';
import { SendAndWaitState } from '../../shared/sendAndWait/state';
import { fakeContext } from '../helpers/fakeContext';
import { FakeRest } from '../helpers/fakeRest';

const HEX_64 = 'ab'.repeat(32);
const NODE_ID = '2b0e5c39-1f0e-4b8e-9a52-0c8a57f1c0de';
const RESUME_URL = `http://localhost:5678/webhook-waiting/42/${NODE_ID}?signature=${HEX_64}`;
const CHANNEL = '222222222222222222';
const KEY = `42:${NODE_ID}`;

interface SentBody {
	content?: string;
	components: Array<{ components: Array<{ custom_id: string; label?: string }> }>;
}

const sendAndWait = (): OperationDefinition => {
	const found = messageResource.operations.find((candidate) => candidate.value === 'sendAndWait');
	if (found === undefined) throw new Error('missing sendAndWait');
	return found;
};

function setup(parameters: Record<string, unknown>, rest = new FakeRest()) {
	const waits = new SendAndWaitState(vi.fn());
	const putExecutionToWait = vi.fn(async () => undefined);
	const context = fakeContext(
		{
			target: 'channel',
			channel: { __rl: true, mode: 'id', value: CHANNEL },
			messageMode: 'ui',
			content: 'Deploy?',
			...parameters,
		},
		{
			rest,
			waits,
			items: [{ order: 1 }, { order: 2 }],
			functions: { getSignedResumeUrl: () => RESUME_URL, putExecutionToWait },
		},
	);
	return { context, waits, rest, putExecutionToWait };
}

afterEach(() => {
	vi.useRealTimers();
});

describe('Message → Send and Wait', () => {
	it('sends the question with its answer buttons and waits (model B)', async () => {
		const { context, waits, rest, putExecutionToWait } = setup({});
		const output = (await sendAndWait().execute(context, 0)) as ItemOutput;
		expect(output.json).toEqual({ order: 1 });
		expect(rest.calls[0].route).toBe(`/channels/${CHANNEL}/messages`);
		const body = rest.calls[0].body as SentBody;
		expect(body.content).toBe('Deploy?');
		expect(body.components[0].components.map((button) => button.label)).toEqual([
			'Approve',
			'Decline',
		]);
		expect(decodeWaitCustomId(body.components[0].components[1].custom_id)).toEqual({
			executionId: '42',
			nodeId: NODE_ID,
			signature: HEX_64,
			choice: '1',
		});
		expect(putExecutionToWait).toHaveBeenCalledWith(WAIT_INDEFINITELY);
		expect(context.sendAndWait.hold).toHaveBeenCalledWith(KEY, undefined);
		expect(waits.waitingBaseUrl()).toBe('http://localhost:5678/webhook-waiting');
	});

	it('waits until the time limit and keeps the gateway that long', async () => {
		vi.useFakeTimers({ now: 1_000 });
		const { context, putExecutionToWait } = setup({
			limitWaitTime: true,
			waitAmount: 30,
			waitUnit: 'minutes',
		});
		await sendAndWait().execute(context, 0);
		const until = new Date(1_000 + 30 * 60_000);
		expect(putExecutionToWait).toHaveBeenCalledWith(until);
		expect(context.sendAndWait.hold).toHaveBeenCalledWith(KEY, until);
	});

	it('remembers the form shown by the Respond button', async () => {
		const { context, waits, rest } = setup({
			responseType: 'form',
			formButtonLabel: 'Fill in',
			modalMode: 'ui',
			modalTitle: 'Deploy',
			'modalFields.field': [
				{ kind: 'shortText', label: 'Reason', customId: 'reason', required: true },
			],
		});
		await sendAndWait().execute(context, 0);
		const button = (rest.calls[0].body as SentBody).components[0].components[0];
		expect(decodeWaitCustomId(button.custom_id)?.choice).toBe('f');
		const form = waits.form(KEY);
		expect(form?.modal).toMatchObject({ title: 'Deploy' });
		expect(decodeWaitCustomId(String(form?.modal.custom_id))?.choice).toBe('m');
	});

	it('opens a DM to ask a user', async () => {
		const rest = new FakeRest().respond('POST', '/users/@me/channels', {
			id: '444444444444444444',
		});
		const { context } = setup({ target: 'user', userId: '<@123456789012345678>' }, rest);
		await sendAndWait().execute(context, 0);
		expect(rest.calls.map((call) => call.route)).toEqual([
			'/users/@me/channels',
			'/channels/444444444444444444/messages',
		]);
	});

	it('asks once, for the first item only', async () => {
		const { context, rest } = setup({});
		expect(await sendAndWait().execute(context, 1)).toEqual([]);
		expect(rest.calls).toEqual([]);
	});

	it('releases the gateway when the message cannot be sent', async () => {
		const rest = new FakeRest().respond(
			'POST',
			`/channels/${CHANNEL}/messages`,
			new Error('Missing Access'),
		);
		const { context, waits, putExecutionToWait } = setup({}, rest);
		await expect(sendAndWait().execute(context, 0)).rejects.toThrow('Missing Access');
		expect(waits.holdCount).toBe(0);
		expect(putExecutionToWait).not.toHaveBeenCalled();
	});
});
```

- [ ] **Step 3 : Vérifier que le test échoue**

Run : `npx vitest run test/action/sendAndWait-execute.test.ts`
Attendu : FAIL — `missing sendAndWait`.

- [ ] **Step 4 : Implémenter `nodes/DiscordBot/resources/message/sendAndWait/execute.ts`**

```ts
import { SEND_AND_WAIT_OPERATION, WAIT_INDEFINITELY } from 'n8n-workflow';
import { buildMessage } from '../../../../../shared/builders/message/build';
import { readMessageInput } from '../../../../../shared/builders/message/read';
import { readModal } from '../../../../../shared/builders/modal/read';
import {
	encodeWaitCustomId,
	parseResumeUrl,
	waitKey,
} from '../../../../../shared/sendAndWait/codec';
import { readChannelId } from '../../../locators';
import type { OperationDefinition } from '../../../types';
import { openDmChannel, sendBuilt } from '../common';
import { FORM_SUBMIT, readWaitConfig, waitComponents, withWaitComponents } from './config';
import { sendAndWaitProperties } from './description';

export const sendAndWait: OperationDefinition = {
	value: SEND_AND_WAIT_OPERATION,
	name: 'Send and Wait',
	action: 'Send a message and wait for an answer',
	description:
		'Send a message with buttons, a select menu or a form, then continue on the output of the answer',
	needsCredentials: true,
	properties: sendAndWaitProperties,
	execute: async (context, itemIndex) => {
		// n8n resumes an execution once: the request is sent for the first item only.
		if (itemIndex > 0) {
			return [];
		}
		const { baseUrl, target } = parseResumeUrl(context.functions.getSignedResumeUrl());
		const config = readWaitConfig(context, itemIndex);
		const built = withWaitComponents(
			buildMessage(await readMessageInput(context, itemIndex)),
			waitComponents(config, target),
		);
		const modal =
			config.responseType === 'form'
				? readModal(context, itemIndex, { customId: encodeWaitCustomId(target, FORM_SUBMIT) })
				: undefined;
		const until =
			config.waitTill.getTime() === WAIT_INDEFINITELY.getTime() ? undefined : config.waitTill;
		const key = waitKey(target);
		const waits = context.sendAndWait;
		waits.state.setWaitingBaseUrl(baseUrl, true);
		// Clicks only reach n8n while the bot is online: keep the gateway until the answer.
		await waits.hold(key, until);
		let sent = false;
		let failure: unknown;
		try {
			await context.withRest(async (rest) => {
				const channelId =
					context.getNodeParameter('target', itemIndex, 'channel') === 'user'
						? await openDmChannel(rest, String(context.getNodeParameter('userId', itemIndex, '')))
						: readChannelId(context, itemIndex);
				await sendBuilt(rest, channelId, built);
			});
			sent = true;
		} catch (error) {
			failure = error;
		}
		if (!sent) {
			waits.state.release(key);
			throw failure;
		}
		if (modal !== undefined) {
			waits.state.rememberForm(
				key,
				{
					modal,
					allowedUserIds: config.allowedUserIds,
					allowedRoleIds: config.allowedRoleIds,
					notAllowedMessage: config.notAllowedMessage,
				},
				until,
			);
		}
		await context.functions.putExecutionToWait(config.waitTill);
		return { json: context.inputJson(itemIndex) };
	},
};
```

- [ ] **Step 5 : Ajouter l'opération à `messageResource`**

Dans `nodes/DiscordBot/resources/message/index.ts`, ajouter `import { sendAndWait } from './sendAndWait/execute';` et `sendAndWait,` en fin de liste `operations` (après `sendVoiceMessage`).

- [ ] **Step 6 : Vérifier que les tests passent**

Run : `npx vitest run test/action`
Attendu : PASS (sendAndWait-execute : 6 ; message-manage : 24 opérations).

- [ ] **Step 7 : Prettier, typecheck, lint, build, commit**

Run : `npx prettier --write nodes test && npx tsc --noEmit -p tsconfig.json && npm run lint && npm run build`

```bash
git add nodes test
git commit -m "feat: add message send and wait that pauses the execution until an answer" -m "Co-Authored-By: Claude Opus 5.5 (1M context) <noreply@anthropic.com>"
```

---

### Task 11 : Send and Wait — `webhook()` de reprise

**Files:**
- Create: `shared/sendAndWait/components.ts`, `nodes/DiscordBot/resources/message/sendAndWait/webhook.ts`
- Modify: `nodes/DiscordBot/DiscordBot.node.ts` (`webhooks`, `webhook()`)
- Test: `test/sendAndWait/components.test.ts`, `test/action/sendAndWait-webhook.test.ts`

**Interfaces:**
- Consumes : `registry.interactionStore()` (Task 4), `flattenModalFields` (Task 1), `readWaitConfig`, `SELECT_CHOICE`, `WaitConfig` (Task 9), `FLAG_IS_COMPONENTS_V2` (2a), `parseCredentials`, `describeError`, `getObject`, `getString`, `strings`, `objects`, `toDataObject`, `toJson` (Phase 1).
- Produces :
  - `disableComponents(components: unknown): JsonObject[]`, `closedMessage(message: JsonObject, line?: string): JsonObject`
  - `interface AnswerRights { allowedUserIds: string[]; allowedRoleIds: string[] }`, `answererOf(interaction): { user?: JsonObject; userId: string; roles: string[] }`, `canAnswer(rights: AnswerRights, interaction: JsonObject): boolean`
  - `sendAndWaitWebhook(webhook: IWebhookFunctions, registry?: DiscordConnectionRegistry): Promise<IWebhookResponseData>` — refus : `{ webhookResponse: { accepted: false, message } }` sans `workflowData` ; acceptation : `{ webhookResponse: { accepted: true }, workflowData }` (sortie 0 = Timeout vide, sortie du choix = item `{ choice, label, approved?, values, fields, user, member, interaction }`)
  - `DiscordBot.description.webhooks = [{ name: 'default', httpMethod: 'POST', responseMode: 'onReceived', responseData: '', path: '={{ $nodeId }}', restartWebhook: true, isFullPath: true }]`, `DiscordBot.webhook()`

- [ ] **Step 1 : Écrire les tests en échec**

`test/sendAndWait/components.test.ts` :

```ts
import { describe, expect, it } from 'vitest';
import {
	canAnswer,
	closedMessage,
	disableComponents,
} from '../../shared/sendAndWait/components';
import { buttonInteraction } from '../helpers/interactions';

describe('closing a request', () => {
	it('disables buttons and selects, everywhere, but not link buttons', () => {
		expect(
			disableComponents([
				{
					type: 17,
					components: [
						{ type: 9, components: [{ type: 10 }], accessory: { type: 2, style: 1 } },
						{ type: 1, components: [{ type: 2, style: 5, url: 'https://x.y' }, { type: 3 }] },
					],
				},
			]),
		).toEqual([
			{
				type: 17,
				components: [
					{ type: 9, components: [{ type: 10 }], accessory: { type: 2, style: 1, disabled: true } },
					{
						type: 1,
						components: [{ type: 2, style: 5, url: 'https://x.y' }, { type: 3, disabled: true }],
					},
				],
			},
		]);
	});

	it('adds the answer line without pinging anyone', () => {
		expect(closedMessage({ content: 'Deploy?', components: [] }, '✅ Yes — by <@u1>')).toEqual({
			content: 'Deploy?\n✅ Yes — by <@u1>',
			components: [],
			allowed_mentions: { parse: [] },
		});
		const long = closedMessage({ content: 'x'.repeat(2000), components: [] }, '✅ Yes');
		expect(String(long.content).endsWith('\n✅ Yes')).toBe(true);
		expect(String(long.content)).toHaveLength(2000);
	});
});

describe('canAnswer', () => {
	it('lets everyone answer when nobody is listed, else the listed users and roles', () => {
		const interaction = buttonInteraction('x');
		expect(canAnswer({ allowedUserIds: [], allowedRoleIds: [] }, interaction)).toBe(true);
		expect(canAnswer({ allowedUserIds: ['u1'], allowedRoleIds: [] }, interaction)).toBe(true);
		expect(canAnswer({ allowedUserIds: [], allowedRoleIds: ['r1'] }, interaction)).toBe(true);
		expect(canAnswer({ allowedUserIds: ['u2'], allowedRoleIds: ['r2'] }, interaction)).toBe(false);
	});
});
```

`test/action/sendAndWait-webhook.test.ts` :

```ts
import type { IWebhookFunctions } from 'n8n-workflow';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { DiscordBot } from '../../nodes/DiscordBot/DiscordBot.node';
import { sendAndWaitWebhook } from '../../nodes/DiscordBot/resources/message/sendAndWait/webhook';
import { parseCredentials } from '../../shared/connection/options';
import { DiscordConnectionRegistry } from '../../shared/connection/registry';
import { FakeGatewayClient } from '../helpers/fakeClient';
import { FakeRest } from '../helpers/fakeRest';
import {
	buttonInteraction,
	CODE,
	modalInteraction,
	selectInteraction,
} from '../helpers/interactions';

const options = parseCredentials({ botToken: 'token' });
let rest: FakeRest;
let registry: DiscordConnectionRegistry;

beforeEach(async () => {
	rest = new FakeRest();
	registry = new DiscordConnectionRegistry({
		createClient: () => new FakeGatewayClient(rest as never),
	});
	// A REST call opens the connection whose router records the interactions it receives.
	await registry.withRest(options, async () => undefined);
});

afterEach(async () => {
	await registry.closeAll();
});

/** Records the interaction as the router does before posting it to n8n. */
function received(interaction: Record<string, unknown>): Record<string, unknown> {
	registry.interactionStore(options)?.add({
		id: String(interaction.id),
		token: String(interaction.token),
		applicationId: 'app',
		kind: 'button',
	});
	return interaction;
}

function webhook(parameters: Record<string, unknown>, body: Record<string, unknown>) {
	return {
		getBodyData: () => body,
		getNodeParameter: (name: string, fallback?: unknown) =>
			name in parameters ? parameters[name] : fallback,
		getCredentials: async () => ({ botToken: 'token' }),
		getNode: () => ({
			id: 'node-1',
			name: 'Discord Bot',
			type: '@justonemonkey/n8n-nodes-discord.discordBot',
			typeVersion: 1,
			position: [0, 0],
			parameters: {},
		}),
	} as unknown as IWebhookFunctions;
}

const outputOf = (data: unknown[][] | undefined) => data?.findIndex((output) => output.length > 0);

describe('Send and Wait webhook', () => {
	it('resumes on the output of the clicked answer and closes the request', async () => {
		const interaction = received(buttonInteraction('n8nw:x'));
		const result = await sendAndWaitWebhook(webhook({}, { choice: '1', interaction }), registry);
		expect(result.webhookResponse).toEqual({ accepted: true });
		expect(outputOf(result.workflowData)).toBe(2);
		expect(result.workflowData?.[2][0].json).toMatchObject({
			choice: 'decline',
			label: 'Decline',
			approved: false,
			user: { id: 'u1' },
		});
		expect(rest.calls).toEqual([
			{
				method: 'PATCH',
				route: '/channels/c1/messages/m1',
				body: {
					content: 'Vote\n✅ Decline — by <@u1>',
					components: [
						{
							type: 1,
							components: [
								{ type: 2, style: 3, label: 'Yes', custom_id: 'n8nw:x', disabled: true },
							],
						},
					],
					allowed_mentions: { parse: [] },
				},
			},
		]);
	});

	it('refuses an answer the bot did not receive (Review Focus 1)', async () => {
		const forged = buttonInteraction('n8nw:x', {
			id: 'forged',
			member: { user: { id: 'boss' }, roles: [] },
		});
		expect(
			await sendAndWaitWebhook(webhook({}, { choice: '0', interaction: forged }), registry),
		).toEqual({ webhookResponse: { accepted: false, message: 'This answer could not be verified' } });
		const genuine = received(buttonInteraction('n8nw:x', { id: 'i3' }));
		const tampered = { ...genuine, token: `${CODE}-guessed` };
		const result = await sendAndWaitWebhook(
			webhook({}, { choice: '0', interaction: tampered }),
			registry,
		);
		expect(result.workflowData).toBeUndefined();
		expect(rest.calls).toEqual([]);
	});

	it('refuses people who may not answer, without resuming', async () => {
		const interaction = received(buttonInteraction('n8nw:x'));
		const result = await sendAndWaitWebhook(
			webhook(
				{ allowedRoleIds: 'r9', notAllowedMessage: 'Managers only' },
				{ choice: '0', interaction },
			),
			registry,
		);
		expect(result).toEqual({ webhookResponse: { accepted: false, message: 'Managers only' } });
	});

	it('maps select values and form fields to their outputs', async () => {
		const select = received(selectInteraction('n8nw:x', ['1'], 3, { id: 'i4' }));
		const picked = await sendAndWaitWebhook(
			webhook(
				{
					responseType: 'select',
					'selectChoices.choice': [
						{ label: 'Red', value: 'red' },
						{ label: 'Blue', value: 'blue' },
					],
					afterResponse: 'nothing',
				},
				{ choice: 's', interaction: select },
			),
			registry,
		);
		expect(outputOf(picked.workflowData)).toBe(2);
		expect(picked.workflowData?.[2][0].json).toMatchObject({
			choice: 'blue',
			label: 'Blue',
			values: ['blue'],
		});
		const form = received(
			modalInteraction(
				'n8nw:x',
				[{ type: 18, component: { type: 4, custom_id: 'reason', value: 'Hotfix' } }],
				{ id: 'i5' },
			),
		);
		const submitted = await sendAndWaitWebhook(
			webhook({ responseType: 'form', afterResponse: 'nothing' }, { choice: 'm', interaction: form }),
			registry,
		);
		expect(outputOf(submitted.workflowData)).toBe(1);
		expect(submitted.workflowData?.[1][0].json).toMatchObject({
			choice: 'submit',
			fields: { reason: 'Hotfix' },
		});
		expect(rest.calls).toEqual([]);
	});

	it('deletes the message or adds the answer to a Components V2 message', async () => {
		const deleted = received(buttonInteraction('n8nw:x', { id: 'i6' }));
		await sendAndWaitWebhook(
			webhook({ afterResponse: 'delete' }, { choice: '0', interaction: deleted }),
			registry,
		);
		expect(rest.calls[0]).toEqual({ method: 'DELETE', route: '/channels/c1/messages/m1' });
		const v2 = received(
			buttonInteraction('n8nw:x', {
				id: 'i7',
				message: {
					id: 'm2',
					channel_id: 'c1',
					flags: 1 << 15,
					components: [
						{ type: 10, content: 'Deploy?' },
						{ type: 1, components: [{ type: 2, style: 3, custom_id: 'n8nw:x' }] },
					],
				},
			}),
		);
		await sendAndWaitWebhook(webhook({}, { choice: '0', interaction: v2 }), registry);
		expect(rest.calls[1].body).toEqual({
			components: [
				{ type: 10, content: 'Deploy?' },
				{ type: 1, components: [{ type: 2, style: 3, custom_id: 'n8nw:x', disabled: true }] },
				{ type: 10, content: '✅ Approve — by <@u1>' },
			],
			allowed_mentions: { parse: [] },
		});
	});

	it('still resumes when the message cannot be updated', async () => {
		rest.respond('PATCH', /\/messages\//, new Error('Unknown Message'));
		const interaction = received(buttonInteraction('n8nw:x', { id: 'i8' }));
		const result = await sendAndWaitWebhook(webhook({}, { choice: '0', interaction }), registry);
		expect(outputOf(result.workflowData)).toBe(1);
	});

	it('declares the waiting webhook n8n resumes', () => {
		expect(new DiscordBot().description.webhooks).toEqual([
			{
				name: 'default',
				httpMethod: 'POST',
				responseMode: 'onReceived',
				responseData: '',
				path: '={{ $nodeId }}',
				restartWebhook: true,
				isFullPath: true,
			},
		]);
	});
});
```

- [ ] **Step 2 : Vérifier que les tests échouent**

Run : `npx vitest run test/sendAndWait/components.test.ts test/action/sendAndWait-webhook.test.ts`
Attendu : FAIL — modules `components` et `webhook` introuvables.

- [ ] **Step 3 : Implémenter `shared/sendAndWait/components.ts`**

```ts
import { FLAG_IS_COMPONENTS_V2 } from '../builders/message/blocks';
import { getObject, getString, isJsonObject, objects, strings, type JsonObject } from '../events/json';

/** Buttons and the five select menus. */
const INTERACTIVE_TYPES = new Set([2, 3, 5, 6, 7, 8]);
const LINK_STYLE = 5;
const MAX_CONTENT = 2000;

export function disableComponents(components: unknown): JsonObject[] {
	return objects(components).map((component) => {
		const next: JsonObject = { ...component };
		const isLink = component.type === 2 && component.style === LINK_STYLE;
		if (typeof component.type === 'number' && INTERACTIVE_TYPES.has(component.type) && !isLink) {
			next.disabled = true;
		}
		if (Array.isArray(component.components)) {
			next.components = disableComponents(component.components);
		}
		if (isJsonObject(component.accessory)) {
			next.accessory = disableComponents([component.accessory])[0];
		}
		return next;
	});
}

/** Edit closing a request message: components disabled and, optionally, the answer line. */
export function closedMessage(message: JsonObject, line?: string): JsonObject {
	const components = disableComponents(message.components);
	if (line === undefined) {
		return { components };
	}
	const flags = typeof message.flags === 'number' ? message.flags : 0;
	if ((flags & FLAG_IS_COMPONENTS_V2) !== 0) {
		return {
			components: [...components, { type: 10, content: line }],
			allowed_mentions: { parse: [] },
		};
	}
	const content = getString(message, 'content') ?? '';
	const head = content === '' ? '' : `${content.slice(0, Math.max(0, MAX_CONTENT - line.length - 1))}\n`;
	return { content: `${head}${line}`, components, allowed_mentions: { parse: [] } };
}

export interface AnswerRights {
	allowedUserIds: string[];
	allowedRoleIds: string[];
}

export function answererOf(interaction: JsonObject): {
	user?: JsonObject;
	userId: string;
	roles: string[];
} {
	const member = getObject(interaction, 'member');
	const user = getObject(member, 'user') ?? getObject(interaction, 'user');
	return { user, userId: getString(user, 'id') ?? '', roles: strings(member?.roles) };
}

/** With no user nor role listed, everyone may answer. */
export function canAnswer(rights: AnswerRights, interaction: JsonObject): boolean {
	if (rights.allowedUserIds.length === 0 && rights.allowedRoleIds.length === 0) {
		return true;
	}
	const { userId, roles } = answererOf(interaction);
	return (
		rights.allowedUserIds.includes(userId) ||
		roles.some((role) => rights.allowedRoleIds.includes(role))
	);
}
```

- [ ] **Step 4 : Implémenter `nodes/DiscordBot/resources/message/sendAndWait/webhook.ts`**

```ts
import { Routes } from 'discord.js';
import { LoggerProxy, type IWebhookFunctions, type IWebhookResponseData } from 'n8n-workflow';
import type { RestLike } from '../../../../../shared/connection/client';
import { describeError } from '../../../../../shared/connection/errors';
import { parseCredentials } from '../../../../../shared/connection/options';
import { DiscordConnectionRegistry } from '../../../../../shared/connection/registry';
import {
	getObject,
	getString,
	strings,
	toDataObject,
	toJson,
	type JsonObject,
} from '../../../../../shared/events/json';
import { flattenModalFields } from '../../../../../shared/interactions/payload';
import {
	answererOf,
	canAnswer,
	closedMessage,
} from '../../../../../shared/sendAndWait/components';
import { readWaitConfig, SELECT_CHOICE, type WaitConfig } from './config';

const UNVERIFIED = 'This answer could not be verified';

interface Answer {
	/** Output index; 0 is Timeout. */
	readonly output: number;
	readonly value: string;
	readonly label: string;
	readonly values: string[];
	readonly fields: JsonObject;
}

function resolveAnswer(config: WaitConfig, choice: string, interaction: JsonObject): Answer | undefined {
	const data = getObject(interaction, 'data') ?? {};
	const selected = strings(data.values);
	const code = choice === SELECT_CHOICE ? selected[0] : choice;
	const index = config.choices.findIndex((entry) => entry.code === code);
	const answer = config.choices[index];
	if (answer === undefined) {
		return undefined;
	}
	return {
		output: index + 1,
		value: answer.value,
		label: answer.label,
		values: choice === SELECT_CHOICE ? [answer.value] : [],
		fields: config.responseType === 'form' ? flattenModalFields(data.components) : {},
	};
}

async function closeRequest(
	rest: RestLike,
	config: WaitConfig,
	interaction: JsonObject,
	answer: Answer,
	userId: string,
): Promise<void> {
	const message = getObject(interaction, 'message');
	const channelId = getString(message, 'channel_id') ?? getString(interaction, 'channel_id');
	const messageId = getString(message, 'id');
	if (
		config.afterResponse === 'nothing' ||
		message === undefined ||
		channelId === undefined ||
		messageId === undefined
	) {
		return;
	}
	if (config.afterResponse === 'delete') {
		await rest.delete(Routes.channelMessage(channelId, messageId));
		return;
	}
	await rest.patch(Routes.channelMessage(channelId, messageId), {
		body: closedMessage(message, `✅ ${answer.label} — by <@${userId}>`),
	});
}

/** Resumes a Send and Wait execution with the answer posted by the interaction router. */
export async function sendAndWaitWebhook(
	webhook: IWebhookFunctions,
	registry: DiscordConnectionRegistry = DiscordConnectionRegistry.global(),
): Promise<IWebhookResponseData> {
	const body = toJson(webhook.getBodyData());
	const interaction = getObject(body, 'interaction') ?? {};
	const choice = getString(body, 'choice') ?? '';
	const options = parseCredentials(
		await webhook.getCredentials('discordBotApi'),
		webhook.getNode().credentials?.discordBotApi?.id ?? undefined,
	);
	const refuse = (message: string): IWebhookResponseData => ({
		webhookResponse: { accepted: false, message },
	});
	// The custom ID, so the signature of the resume URL, is visible to anyone reading the message:
	// only an interaction this bot received (same token) may resume the execution.
	const id = getString(interaction, 'id');
	const record = id === undefined ? undefined : registry.interactionStore(options)?.get(id);
	if (record === undefined || record.token !== getString(interaction, 'token')) {
		return refuse(UNVERIFIED);
	}
	const config = readWaitConfig(
		{ getNodeParameter: (name, _itemIndex, fallback) => webhook.getNodeParameter(name, fallback) },
		0,
	);
	if (!canAnswer(config, interaction)) {
		return refuse(config.notAllowedMessage);
	}
	const answer = resolveAnswer(config, choice, interaction);
	if (answer === undefined) {
		return refuse(UNVERIFIED);
	}
	const { user, userId } = answererOf(interaction);
	try {
		await registry.withRest(
			options,
			async (rest) => await closeRequest(rest, config, interaction, answer, userId),
		);
	} catch (error) {
		// The answer still resumes the workflow when the message cannot be updated.
		LoggerProxy.warn('Could not update the Send and Wait message', { error: describeError(error) });
	}
	const json: JsonObject = {
		choice: answer.value,
		label: answer.label,
		...(config.responseType === 'approval' ? { approved: answer.value === 'approve' } : {}),
		values: answer.values,
		fields: answer.fields,
		user: user ?? null,
		member: getObject(interaction, 'member') ?? null,
		interaction,
	};
	return {
		webhookResponse: { accepted: true },
		workflowData: Array.from({ length: config.choices.length + 1 }, (_, index) =>
			index === answer.output ? [{ json: toDataObject(json) }] : [],
		),
	};
}
```

- [ ] **Step 5 : Déclarer le webhook dans `nodes/DiscordBot/DiscordBot.node.ts`**

1. Ajouter `type IWebhookFunctions, type IWebhookResponseData,` à l'import `n8n-workflow` et `import { sendAndWaitWebhook } from './resources/message/sendAndWait/webhook';`.
2. Après `outputs: …,` dans la description :

```ts
		// Waiting webhook resumed by the interaction router (Message → Send and Wait).
		webhooks: [
			{
				name: 'default',
				httpMethod: 'POST',
				responseMode: 'onReceived',
				responseData: '',
				path: '={{ $nodeId }}',
				restartWebhook: true,
				isFullPath: true,
			},
		],
```

3. Après `execute()` :

```ts
	async webhook(this: IWebhookFunctions): Promise<IWebhookResponseData> {
		return await sendAndWaitWebhook(this);
	}
```

- [ ] **Step 6 : Vérifier que les tests passent**

Run : `npx vitest run test/sendAndWait test/action`
Attendu : PASS (components : 3, webhook : 7).

- [ ] **Step 7 : Prettier, typecheck, lint, build, commit**

Run : `npx prettier --write shared nodes test && npx tsc --noEmit -p tsconfig.json && npm run lint && npm run build`

```bash
git add shared nodes test
git commit -m "feat: resume send and wait executions from verified answers" -m "Co-Authored-By: Claude Opus 5.5 (1M context) <noreply@anthropic.com>"
```

---

### Task 12 : Clics `n8nw:` — modal, reprise, refus, expiration

**Files:**
- Create: `shared/sendAndWait/clicks.ts`
- Modify: `shared/connection/DiscordConnection.ts` (gestionnaire réservé du routeur)
- Test: `test/sendAndWait/clicks.test.ts`

**Interfaces:**
- Consumes : `decodeWaitCustomId`, `resumeUrl`, `waitKey`, `OPEN_FORM_CHOICE` (Task 8), `SendAndWaitState`, `PostResult` (Task 8), `canAnswer`, `closedMessage` (Task 11), `InteractionStateStore`, `InteractionRecord`, réponses de `respond.ts` (Task 3), `interactionKind` (Task 1), `ReservedHandler` (Task 4), `ConnectionLogger`.
- Produces :
  - `EXPIRED_MESSAGE = 'This request was already answered or has expired'`, `UNREACHABLE_MESSAGE = 'n8n could not process this answer, try again in a moment'`
  - `interface ClickDeps { rest: RestLike; store: InteractionStateStore; waits: SendAndWaitState; logger: ConnectionLogger }`
  - `handleWaitInteraction(interaction: JsonObject, customId: string, deps: ClickDeps): Promise<void>`
  - Toute connexion créée par le registre traite les clics `n8nw:`, même sans trigger abonné.

- [ ] **Step 1 : Écrire le test en échec `test/sendAndWait/clicks.test.ts`**

```ts
import { describe, expect, it, vi } from 'vitest';
import { parseCredentials } from '../../shared/connection/options';
import { DiscordConnectionRegistry } from '../../shared/connection/registry';
import { InteractionStateStore } from '../../shared/interactions/store';
import {
	EXPIRED_MESSAGE,
	handleWaitInteraction,
	UNREACHABLE_MESSAGE,
} from '../../shared/sendAndWait/clicks';
import { encodeWaitCustomId, waitKey } from '../../shared/sendAndWait/codec';
import { SendAndWaitState, type PostResult } from '../../shared/sendAndWait/state';
import { FakeGatewayClient } from '../helpers/fakeClient';
import { FakeRest } from '../helpers/fakeRest';
import {
	buttonInteraction,
	CODE,
	interactionPacket,
	modalInteraction,
} from '../helpers/interactions';

const HEX_64 = 'ab'.repeat(32);
const NODE_ID = '2b0e5c39-1f0e-4b8e-9a52-0c8a57f1c0de';
const target = { executionId: '42', nodeId: NODE_ID, signature: HEX_64 };
const BASE = 'http://localhost:5678/webhook-waiting';
const CALLBACK = `/interactions/i1/${CODE}/callback`;
const FOLLOW_UP = `/webhooks/app/${CODE}`;
const ORIGINAL = `/webhooks/app/${CODE}/messages/%40original`;
const logger = () => ({ debug: vi.fn(), info: vi.fn(), warn: vi.fn(), error: vi.fn() });
const json = (body: object, status = 200): PostResult => ({
	status,
	contentType: 'application/json; charset=utf-8',
	body,
});
const ephemeral = (content: string) => ({ content, allowed_mentions: { parse: [] }, flags: 64 });

function setup(reply: PostResult | Error) {
	const rest = new FakeRest();
	const store = new InteractionStateStore();
	const post = vi.fn(async () => {
		if (reply instanceof Error) throw reply;
		return reply;
	});
	const waits = new SendAndWaitState(post);
	waits.setWaitingBaseUrl(BASE, true);
	const release = vi.fn();
	waits.hold(waitKey(target), release);
	return { rest, store, post, waits, release, deps: { rest: rest as never, store, waits, logger: logger() } };
}

function click(choice: string) {
	const customId = encodeWaitCustomId(target, choice);
	return { customId, interaction: buttonInteraction(customId) };
}

const followUps = (rest: FakeRest) =>
	rest.calls.filter((call) => call.route === FOLLOW_UP).map((call) => call.body);

describe('Send and Wait clicks', () => {
	it('defers, resumes the execution and frees the gateway (model B)', async () => {
		const { deps, rest, post, release, store } = setup(json({ accepted: true }));
		const { customId, interaction } = click('0');
		await handleWaitInteraction(interaction, customId, deps);
		expect(rest.calls).toEqual([{ method: 'POST', route: CALLBACK, body: { type: 6 } }]);
		expect(post).toHaveBeenCalledWith(`${BASE}/42/${NODE_ID}?signature=${HEX_64}`, {
			choice: '0',
			interaction,
		});
		expect(store.get('i1')).toMatchObject({ token: CODE, ack: 'deferred_update' });
		expect(release).toHaveBeenCalledTimes(1);
	});

	it('tells refused people privately and keeps waiting', async () => {
		const { deps, rest, release } = setup(json({ accepted: false, message: 'Managers only' }));
		const { customId, interaction } = click('0');
		await handleWaitInteraction(interaction, customId, deps);
		expect(followUps(rest)).toEqual([ephemeral('Managers only')]);
		expect(release).not.toHaveBeenCalled();
	});

	it('closes a request that was already answered or has expired (Review Focus 2)', async () => {
		const replies: PostResult[] = [
			json({ message: 'running' }, 409),
			{ status: 200, contentType: 'text/html', body: '<html>' },
		];
		for (const reply of replies) {
			const { deps, rest, release } = setup(reply);
			const { customId, interaction } = click('1');
			await handleWaitInteraction(interaction, customId, deps);
			const edit = rest.calls.find((call) => call.method === 'PATCH');
			expect(edit?.route).toBe(ORIGINAL);
			expect(edit?.body).toMatchObject({
				components: [{ type: 1, components: [{ disabled: true }] }],
			});
			expect(followUps(rest)).toEqual([ephemeral(EXPIRED_MESSAGE)]);
			expect(release).toHaveBeenCalledTimes(1);
		}
	});

	it('keeps the request open when n8n cannot be reached', async () => {
		const { deps, rest, release } = setup(new Error('ECONNREFUSED'));
		const { customId, interaction } = click('0');
		await handleWaitInteraction(interaction, customId, deps);
		expect(followUps(rest)).toEqual([ephemeral(UNREACHABLE_MESSAGE)]);
		expect(rest.calls.some((call) => call.method === 'PATCH')).toBe(false);
		expect(release).not.toHaveBeenCalled();
	});

	it('opens the remembered form for people allowed to answer', async () => {
		const { deps, rest, waits } = setup(json({ accepted: true }));
		const modal = { title: 'Deploy', custom_id: encodeWaitCustomId(target, 'm'), components: [] };
		waits.rememberForm(waitKey(target), {
			modal,
			allowedUserIds: ['u1'],
			allowedRoleIds: [],
			notAllowedMessage: 'No',
		});
		const { customId, interaction } = click('f');
		await handleWaitInteraction(interaction, customId, deps);
		expect(rest.calls).toEqual([{ method: 'POST', route: CALLBACK, body: { type: 9, data: modal } }]);
		const other = buttonInteraction(customId, {
			id: 'i2',
			member: { user: { id: 'u2' }, roles: [] },
		});
		await handleWaitInteraction(other, customId, deps);
		expect(rest.calls[1].body).toEqual({ type: 4, data: ephemeral('No') });
	});

	it('says a form is expired after a restart of n8n', async () => {
		const { deps, rest } = setup(json({ accepted: true }));
		const { customId, interaction } = click('f');
		await handleWaitInteraction(interaction, customId, deps);
		expect(rest.calls[0].body).toEqual({ type: 4, data: ephemeral(EXPIRED_MESSAGE) });
	});

	it('resumes with the submitted form', async () => {
		const { deps, post } = setup(json({ accepted: true }));
		const customId = encodeWaitCustomId(target, 'm');
		const submitted = modalInteraction(customId, [
			{ type: 18, component: { type: 4, custom_id: 'reason', value: 'Hotfix' } },
		]);
		await handleWaitInteraction(submitted, customId, deps);
		expect(post).toHaveBeenCalledWith(expect.stringContaining('/42/'), {
			choice: 'm',
			interaction: submitted,
		});
	});
});

describe('Send and Wait through the connection', () => {
	it('handles a click even when no trigger listens', async () => {
		const post = vi.fn(async () => json({ accepted: true }));
		const waits = new SendAndWaitState(post);
		waits.setWaitingBaseUrl(BASE, true);
		const client = new FakeGatewayClient(new FakeRest() as never);
		const registry = new DiscordConnectionRegistry({
			createClient: () => client,
			waits,
			logger: logger(),
		});
		const holding = registry.holdGateway(parseCredentials({ botToken: 'token' }), waitKey(target));
		await vi.waitFor(() => expect(client.loginCalls).toBe(1));
		client.emitReady();
		await holding;
		client.emitPacket(interactionPacket(click('0').interaction));
		await vi.waitFor(() => expect(post).toHaveBeenCalledTimes(1));
		await registry.closeAll();
	});
});
```

- [ ] **Step 2 : Vérifier que le test échoue**

Run : `npx vitest run test/sendAndWait/clicks.test.ts`
Attendu : FAIL — module `clicks` introuvable.

- [ ] **Step 3 : Implémenter `shared/sendAndWait/clicks.ts`**

```ts
import type { RestLike } from '../connection/client';
import type { ConnectionLogger } from '../connection/DiscordConnection';
import { describeError } from '../connection/errors';
import { getObject, getString, isJsonObject, type JsonObject } from '../events/json';
import { interactionKind } from '../interactions/payload';
import {
	deferUpdateResponse,
	editOriginal,
	modalResponse,
	replyResponse,
	sendFollowUp,
	sendInteractionResponse,
} from '../interactions/respond';
import type { InteractionRecord, InteractionStateStore } from '../interactions/store';
import { decodeWaitCustomId, OPEN_FORM_CHOICE, resumeUrl, waitKey } from './codec';
import { canAnswer, closedMessage } from './components';
import type { PostResult, SendAndWaitState } from './state';

export const EXPIRED_MESSAGE = 'This request was already answered or has expired';
export const UNREACHABLE_MESSAGE = 'n8n could not process this answer, try again in a moment';
const NOT_ALLOWED_MESSAGE = 'You are not allowed to answer this request';

export interface ClickDeps {
	readonly rest: RestLike;
	readonly store: InteractionStateStore;
	readonly waits: SendAndWaitState;
	readonly logger: ConnectionLogger;
}

function privateText(content: string): JsonObject {
	return { content, allowed_mentions: { parse: [] } };
}

/** n8n answers 404 (unknown execution), 409 (finished or running) or an HTML page (finished). */
function isExpired(result: PostResult): boolean {
	return (
		result.status === 404 ||
		result.status === 409 ||
		(result.status < 300 && result.contentType.includes('text/html'))
	);
}

async function acknowledge(
	record: InteractionRecord,
	state: 'deferred_update' | 'replied' | 'modal',
	response: JsonObject,
	deps: ClickDeps,
): Promise<boolean> {
	if (!deps.store.tryAcknowledge(record.id, state)) {
		return false;
	}
	try {
		await sendInteractionResponse(deps.rest, record.id, record.token, response);
		return true;
	} catch (error) {
		deps.logger.warn('Discord refused the Send and Wait acknowledgement', {
			interactionId: record.id,
			error: describeError(error),
		});
		deps.store.mark(record.id, 'failed');
		return false;
	}
}

async function openForm(
	interaction: JsonObject,
	record: InteractionRecord,
	key: string,
	deps: ClickDeps,
): Promise<void> {
	const form = deps.waits.form(key);
	if (form === undefined) {
		// Forms live in memory: after a restart of n8n they cannot be shown again.
		await acknowledge(record, 'replied', replyResponse(privateText(EXPIRED_MESSAGE), true), deps);
		return;
	}
	if (!canAnswer(form, interaction)) {
		await acknowledge(
			record,
			'replied',
			replyResponse(privateText(form.notAllowedMessage), true),
			deps,
		);
		return;
	}
	await acknowledge(record, 'modal', modalResponse(form.modal), deps);
}

/** Handles a click on a Send and Wait component (custom ID `n8nw:`), with or without trigger. */
export async function handleWaitInteraction(
	interaction: JsonObject,
	customId: string,
	deps: ClickDeps,
): Promise<void> {
	const target = decodeWaitCustomId(customId);
	const id = getString(interaction, 'id');
	const token = getString(interaction, 'token');
	const kind = interactionKind(interaction);
	if (target === undefined || id === undefined || token === undefined || kind === undefined) {
		deps.logger.debug('Ignoring a malformed Send and Wait interaction', { customId });
		return;
	}
	// Recorded before resuming: the webhook only trusts interactions found in this store.
	const record = deps.store.add({
		id,
		token,
		applicationId: getString(interaction, 'application_id') ?? '',
		kind,
	});
	const key = waitKey(target);
	if (target.choice === OPEN_FORM_CHOICE) {
		await openForm(interaction, record, key, deps);
		return;
	}
	if (!(await acknowledge(record, 'deferred_update', deferUpdateResponse(), deps))) {
		return;
	}
	const followUp = async (content: string): Promise<void> => {
		try {
			await sendFollowUp(
				deps.rest,
				record.applicationId,
				token,
				{ body: privateText(content), files: [] },
				true,
			);
		} catch (error) {
			deps.logger.warn('Could not answer a Send and Wait click', { error: describeError(error) });
		}
	};
	const baseUrl = deps.waits.waitingBaseUrl();
	if (baseUrl === undefined) {
		deps.logger.error(
			'No n8n URL is known to resume Send and Wait executions; activate a Discord Bot Trigger or run the workflow again',
		);
		await followUp(UNREACHABLE_MESSAGE);
		return;
	}
	let result: PostResult | undefined;
	try {
		result = await deps.waits.post(resumeUrl(baseUrl, target), { choice: target.choice, interaction });
	} catch (error) {
		deps.logger.error('Could not reach n8n to resume a Send and Wait execution', {
			error: describeError(error),
		});
	}
	if (result === undefined) {
		await followUp(UNREACHABLE_MESSAGE);
		return;
	}
	const answer = isJsonObject(result.body) ? result.body : undefined;
	if (answer?.accepted === true) {
		deps.waits.release(key);
		return;
	}
	if (answer?.accepted === false) {
		await followUp(getString(answer, 'message') ?? NOT_ALLOWED_MESSAGE);
		return;
	}
	if (isExpired(result)) {
		deps.waits.release(key);
		const message = getObject(interaction, 'message');
		if (message !== undefined) {
			try {
				await editOriginal(deps.rest, record.applicationId, token, {
					body: closedMessage(message),
					files: [],
				});
			} catch (error) {
				deps.logger.warn('Could not disable an expired Send and Wait request', {
					error: describeError(error),
				});
			}
		}
		await followUp(EXPIRED_MESSAGE);
		return;
	}
	deps.logger.warn('n8n refused a Send and Wait answer', { status: result.status });
	await followUp(UNREACHABLE_MESSAGE);
}
```

- [ ] **Step 4 : Brancher le gestionnaire dans `shared/connection/DiscordConnection.ts`**

Ajouter `import { handleWaitInteraction } from '../sendAndWait/clicks';` et remplacer la ligne `this.router = new InteractionRouter(this.client.rest, new InteractionStateStore(), this.logger);` par :

```ts
		const interactions = new InteractionStateStore();
		const waits = deps.waits;
		this.router = new InteractionRouter(
			this.client.rest,
			interactions,
			this.logger,
			waits === undefined
				? undefined
				: async (interaction, customId) =>
						await handleWaitInteraction(interaction, customId, {
							rest: this.client.rest,
							store: interactions,
							waits,
							logger: this.logger,
						}),
		);
```

- [ ] **Step 5 : Vérifier que les tests passent**

Run : `npx vitest run test/sendAndWait test/connection test/interactions`
Attendu : PASS (clicks : 8).

- [ ] **Step 6 : Prettier, typecheck, lint, build, commit**

Run : `npx prettier --write shared test && npx tsc --noEmit -p tsconfig.json && npm run lint && npm run build`

```bash
git add shared test
git commit -m "feat: handle send and wait clicks in the interaction router" -m "Co-Authored-By: Claude Opus 5.5 (1M context) <noreply@anthropic.com>"
```

---

### Task 13 : Documentation et vérification finale

**Files:**
- Modify: `README.md`, `CHANGELOG.md`
- Test: suite complète

**Interfaces:**
- Consumes : tout ce qui précède.
- Produces : README et CHANGELOG à jour (98 événements, ressource Interaction, Send and Wait), liste de vérification manuelle.

- [ ] **Step 1 : README**

1. Dans la section `## Discord Bot Trigger`, remplacer `Choose one of 95 events` par `Choose one of 98 events` et ajouter `interactions,` après `bot connection status,` dans la même phrase.
2. Après le paragraphe sur les filtres de cette section, ajouter :

```markdown
### Buttons, select menus and modals

The **Interaction: Button Clicked / Select Menu Used / Modal Submitted** events receive the
components of messages sent by the bot.

- **Routing → Rules**: one output per rule on the custom ID — equals, starts with, template
  (`vote:{choice}:{id}` fills `$json.params.choice` and `$json.params.id`) or regular expression —
  plus an optional Fallback output. One Yes/No message can drive two different branches.
- **Acknowledge**: Discord needs an answer within 3 seconds, sent by the bot before the workflow
  runs — Defer Update (default, silent), Defer Reply, Reply with a message, Show Modal, or Workflow
  Responds (the workflow answers with the **Interaction** actions; the bot defers automatically
  after 2.5 seconds otherwise). Rules can override it.
- Each interaction goes to **one** trigger only: a workflow listening for a test event first, then
  the most specific rule (equals, template, starts with, regular expression, fallback).
- User and role filters refuse an interaction with an optional private message (Options → Not
  Allowed Reply).
```

3. Dans la section `## Discord Bot (actions)`, remplacer la ligne `| Message | Send (channel, thread or DM), … |` par une ligne qui ajoute `, Send and Wait` à la fin de la liste des opérations, ajouter la ligne :

```markdown
| Interaction | Reply, Defer Reply, Defer Update, Update Message, Show Modal, Edit / Get / Delete Reply, Send / Edit / Delete Follow-Up |
```

et remplacer la phrase `Button and select **Custom IDs** are what the Discord Bot Trigger routes on (Phase 2b).` par :

```markdown
Button and select **Custom IDs** are what the Discord Bot Trigger routes on. The **Interaction**
operations default to `$json._interaction` of the trigger item and adapt to what was already
sent: Reply edits a deferred reply, or sends a follow-up when the interaction was answered.

### Send and Wait

**Message → Send and Wait** sends a message with Approve / Decline buttons, custom buttons, a
select menu or a form (a button opening a modal), pauses the execution and continues on the
output of the answer: **Timeout** first, then one output per answer. The answer item has
`choice`, `label`, `values` (select), `fields` (form), `user` and `member`.

- Only the users and roles listed may answer; others get a private message.
- After the answer, the buttons are disabled with "✅ answer — by @user", the message is deleted,
  or left as is.
- Needs n8n 2.41 or later, in regular mode. The bot must be online to receive the click: the node
  keeps it connected while it waits, and after a restart of n8n a Discord Bot Trigger must be
  active on the same bot. Forms are kept in memory and expire with a restart.
```

4. Remplacer la phrase de la section `## Roadmap` par :

```markdown
Slash commands and context menus, full REST coverage (channels, members, roles, webhooks…) and
voice. See `docs/superpowers/specs/2026-10-01-discord-bot-nodes-design.md`.
```

- [ ] **Step 2 : CHANGELOG**

Sous `## 0.1.0 — Unreleased`, remplacer `- Discord Bot action node: Message (23 operations), Bot (6) and Utility (9) resources.` par :

```markdown
- Discord Bot action node: Message (24 operations), Interaction (11), Bot (6) and Utility (9) resources.
- Interaction events in the trigger (buttons, select menus, modals) with custom ID routing rules,
  templates, acknowledgement strategies and one output per rule.
- Message → Send and Wait: approval, custom buttons, select menu or form, Timeout output first.
```

- [ ] **Step 3 : Vérification complète**

Run : `npm test && npx tsc --noEmit -p tsconfig.json && npm run lint && npm run build`
Attendu : tous les tests passent, aucun avertissement vitest, typecheck / lint / build sans erreur.

- [ ] **Step 4 : Commit**

```bash
git add README.md CHANGELOG.md
git commit -m "docs: document interaction routing, the interaction resource and send and wait" -m "Co-Authored-By: Claude Opus 5.5 (1M context) <noreply@anthropic.com>"
```

- [ ] **Step 5 : Test de bout en bout avec un vrai bot (manuel, avec l'utilisateur)**

Pré-requis : n8n ≥ 2.41 (`npm run dev`), le bot de test, un serveur de test, `WEBHOOK_URL` correct si n8n est derrière un proxy.

1. Panneau n8n : « Discord Bot » → Triggers contient « On interaction button clicked », Actions contient Interaction et Message → Send and Wait.
2. **Modèle A** : workflow 1 = Message → Send (rangée « Oui » `vote:yes` / « Non » `vote:no`) ; workflow 2 = Discord Bot Trigger « Button Clicked », Routing Rules `vote:yes` → Oui, `vote:no` → Non. Cliquer Oui puis Non → chaque clic sort sur sa propre sortie, aucun « Échec de l'interaction ».
3. Template `vote:{choice}:{id}` + Acknowledge Reply éphémère « Merci » → `$json.params` rempli, réponse visible uniquement par le cliqueur.
4. Workflow Responds + Interaction → Reply (Ephemeral) en moins de 2,5 s ; puis la même chose avec un nœud Wait de 4 s avant la réponse → defer automatique, la réponse arrive en follow-up.
5. Show Modal depuis un bouton, Modal Submitted dans un autre trigger → `$json.fields` contient les réponses.
6. Filtre de rôle + Not Allowed Reply → un compte sans le rôle reçoit le message privé, rien n'est émis.
7. Workflow en production + « Listen for test event » sur le même bouton → seul le test reçoit le clic ; après l'arrêt du test, la production le reçoit.
8. **Modèle B** : Message → Send and Wait (Approval), Limit Wait Time 2 minutes, branches Timeout / Approve / Decline. Cliquer Decline → exécution reprise sur Decline, boutons désactivés avec « ✅ Decline — by @… ».
9. Même nœud, ne rien cliquer → reprise sur Timeout après 2 minutes ; cliquer ensuite → message éphémère « already answered or has expired » et boutons désactivés.
10. Allowed User IDs = un autre compte → le clic est refusé en privé, l'exécution attend toujours ; le compte autorisé peut répondre.
11. Response Type Form → le bouton ouvre le modal, la soumission reprend sur « Submitted » avec `fields`.
12. Select Menu → la valeur choisie sort sur l'option correspondante.

Consigner tout écart avant de considérer le plan 2b terminé.

---

## Couverture de la spec Phase 2 (plan 2b)

| Exigence (spec Phase 2) | Tâche |
|---|---|
| §4 : `InteractionStateStore` (TTL 15 min, `tryAcknowledge` synchrone) | Task 3 |
| §4 : `InteractionRouter` (un propriétaire, préfixe `n8nw:`), `findInteraction` (`interactionStore`) | Task 4 |
| §4 : URL d'instance pour reprendre les Send and Wait (`setWaitingBaseUrl`, exacte ou devinée) | Tasks 8, 10 |
| §5.2 : ressource Interaction (11 opérations) | Task 7 |
| §7.1 : événements `buttonClick`, `selectMenu`, `modalSubmit`, sans intent, filtres serveur / salon / utilisateur / rôle / DM | Task 1 |
| §7.2 : Routing Single / Rules, opérateurs, templates, surcharge d'ACK, Fallback, stratégies d'ACK, Not Allowed Reply, sorties dynamiques | Tasks 2, 5, 6 |
| §7.3 : priorités, mode test, chevauchements, interaction non revendiquée, `n8nw:` prioritaire | Task 4 |
| §7.4 : item émis | Task 1 |
| §7.5 : adaptation automatique selon le store | Task 7 |
| §7.6 : Send and Wait (webhook, sorties `Timeout` d'abord, `custom_id` `n8nw:`, droits, après réponse, expiration, Form) | Tasks 8–12 |
| §8 (2b) : routeur, templates, machine d'ACK, encodage `n8nw`, `webhook()`, sorties dynamiques, faux contextes n8n | Toutes |
| §10 : E2E manuel | Task 13, étape 5 |
| Ajout de sécurité : interaction vérifiée contre le store avant reprise (signature lisible dans le message) | Task 11 |
