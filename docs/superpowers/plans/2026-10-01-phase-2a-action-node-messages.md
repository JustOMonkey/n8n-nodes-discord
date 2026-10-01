# Phase 2a — Node d'action « Discord Bot » & messages Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Ajouter le node d'action « Discord Bot » (ressources Message, Bot, Utility) avec les builders de messages V1/V2 et de modals, fusionné avec le Discord Bot Trigger sous une seule entrée « Discord Bot » du panneau n8n.

**Architecture:** Le node d'action est un routeur d'opérations typé (un module par opération) qui passe toutes les requêtes par `registry.withRest()` (REST partagé par token, connexion gardée vivante pendant l'appel) et la présence par `registry.withGateway()`. Les builders sont purs : les paramètres n8n sont d'abord lus en une entrée typée (`MessageInput`, `ModalInput`), puis convertis via les builders discord.js en body API + fichiers multipart. Les erreurs `DiscordAPIError` deviennent des `NodeApiError` expliquées.

**Tech Stack:** TypeScript 5.9 strict, discord.js 14.27.0 (`REST`, `Routes`, `@discordjs/builders`, `@discordjs/formatters`, `CDN`, `SnowflakeUtil`), n8n-workflow 2.16 (peer), vitest 5.0.3.

**Spec:** `docs/superpowers/specs/2026-10-01-phase-2-messages-interactions-design.md` (§2 plan 2a, §3, §4 `withRest`/`withGateway`, §5, §6, §8 tests 2a, §10). Spec maître : `docs/superpowers/specs/2026-10-01-discord-bot-nodes-design.md`.

## Global Constraints

- Une seule dépendance runtime : `discord.js` 14.27.0 ; tous les types et helpers Discord importés depuis `'discord.js'`.
- Nodes : action `discordBot` (« Discord Bot ») + trigger `discordBotTrigger` (« Discord Bot Trigger », inchangé) — fusion dans le panneau n8n (`name` du trigger sans `Trigger` = `name` de l'action).
- TypeScript strict, aucun `any` écrit ; tests vitest ; `npm test`, `npm run lint`, `npm run build` verts à la fin de chaque tâche.
- Dans un `catch` : ne jamais `throw` l'erreur capturée ni un `new X()` autre que `NodeOperationError` / `NodeApiError` (règle `require-node-api-error`, tous les `.ts`) ; pour lever une autre erreur, capturer dans une variable et lever **après** le `catch`.
- Pas de `console` ; logs via `LoggerProxy`.
- Libellés UI anglais, Title Case ; descriptions de booléens « Whether … » ; descriptions d'une phrase sans point final ; options littérales triées par `name`, collections triées par `displayName`.
- Sortie = JSON API Discord brut ; suppressions → `{ success: true, id }`.
- Toutes les opérations REST passent par `registry.withRest()` (jamais un `REST` gardé hors de l'appel) ; Set Presence par `registry.withGateway()`.
- Commits : message conventionnel + `Co-Authored-By: Claude Opus 5.5 (1M context) <noreply@anthropic.com>`.

## Review Focus

1. **Emoji saisi sous toutes ses formes** (`👍`, `<:party:123>`, `<a:dance:456>`, `party:123`, ID seul) pour React / Remove Reaction / boutons / selects : accepté et normalisé, jamais une 400 « Unknown Emoji » pour un format valide. → test en Task 2.
2. **Lien de message copié depuis Discord** (`https://discord.com/channels/g/c/m`, variantes `ptb.`, `canary.`, `discordapp.com`, DM `@me`) dans les sélecteurs Message / Channel : ID extraits correctement. → test en Task 2.
3. **Delete Many avec des messages de plus de 14 jours ou un seul ID** : erreur claire avant tout appel (> 14 jours) et suppression simple pour 1 ID, pas une 400 opaque. → test en Task 8.
4. **Erreur Discord 50035 (formulaire invalide)** : le message n8n liste chaque champ fautif (`embeds.0.fields.2.value: …`) au lieu d'un « Invalid Form Body » nu. → test en Task 2.
5. **Message Components V2 avec Content ou Embeds remplis** (valeurs cachées restées dans les paramètres) : ignorés en mode V2, le message part en V2 valide. → test en Task 5.

## File Structure

| Fichier | Responsabilité |
|---|---|
| `shared/connection/DiscordConnection.ts`, `registry.ts` (modif.) | `withRest`, `withGateway`, `statusOf` |
| `shared/api/resolvers.ts` | Parsing d'emojis, liens de message / salon, mentions, snowflakes |
| `shared/api/errors.ts` | `DiscordAPIError` → `NodeApiError` (aides par code, erreurs de champs aplaties) |
| `shared/api/paginate.ts` | Pagination `before` / `after` / timestamp / `offset` |
| `shared/builders/message/types.ts` | Entrées typées `MessageInput`, `EmbedInput`, `RowInput`, `BlockInput`… |
| `shared/builders/message/components.ts` | Boutons, selects, rangées (V1 et V2) |
| `shared/builders/message/embeds.ts` | Embeds + limites |
| `shared/builders/message/blocks.ts` | Blocs Components V2 (containers) |
| `shared/builders/message/build.ts` | `buildMessage()` : body + fichiers multipart |
| `shared/builders/message/description.ts` | Paramètres n8n du builder (UI / JSON) |
| `shared/builders/message/read.ts` | Paramètres n8n → `MessageInput` (binaires inclus) |
| `shared/builders/modal.ts` (+ `modalDescription.ts`, `readModal.ts`) | Builder de modal (consommé en 2b) |
| `nodes/DiscordBot/DiscordBot.node.ts` (+ `.node.json`) | Le node d'action |
| `nodes/DiscordBot/router.ts` | Registre d'opérations, boucle d'items, `continueOnFail`, erreurs |
| `nodes/DiscordBot/context.ts` | `OperationContext` (REST, Gateway, paramètres, binaires) |
| `nodes/DiscordBot/locators.ts` | Paramètres `resourceLocator` (Server, Channel, Message, User) |
| `nodes/DiscordBot/listSearch.ts` | Recherche serveurs / salons (cache 30 s) |
| `nodes/DiscordBot/resources/utility/*.ts`, `bot/*.ts`, `message/*.ts` | Opérations |
| `test/helpers/fakeRest.ts`, `test/helpers/fakeExecute.ts` | Faux REST et faux `IExecuteFunctions` |

---

### Task 1 : `withRest`, `withGateway` et `statusOf` sur la couche connexion

**Files:**
- Modify: `shared/connection/DiscordConnection.ts`, `shared/connection/registry.ts`, `test/connection/registry.test.ts`, `test/helpers/fakeClient.ts`
- Create: `test/helpers/fakeRest.ts`
- Test: `test/connection/rest-usage.test.ts`

**Interfaces:**
- Consumes (Phase 1) : `DiscordConnection` (`acquireLease`, `setPresence`, `scheduleClose`, `touch`), `DiscordConnectionRegistry` (`obtain`), `FakeGatewayClient`.
- Produces :
  - `type RestLike = Pick<REST, 'get' | 'post' | 'put' | 'patch' | 'delete'>` (exporté par `shared/connection/client.ts`)
  - `DiscordConnection.withRest<T>(fn: (rest: RestLike) => Promise<T>): Promise<T>`
  - `DiscordConnection.describe(): ConnectionSummary` avec `interface ConnectionSummary { state: ConnectionState | 'none'; subscribers: number; leases: number }`
  - `DiscordConnectionRegistry.withRest<T>(options, fn: (rest: RestLike) => Promise<T>): Promise<T>`
  - `DiscordConnectionRegistry.withGateway<T>(options, fn: (connection: DiscordConnection) => Promise<T> | T): Promise<T>`
  - `DiscordConnectionRegistry.statusOf(options): ConnectionSummary` (ne crée jamais de connexion)
  - `getRest()` est **supprimé** du registre (remplacé par `withRest`).
  - Test helper `FakeRest` : `calls: RecordedCall[]`, `respond(method, routePattern, reply)`, méthodes `get/post/put/patch/delete(route, options?)` ; `RecordedCall { method; route; body?; files?; query? }`.
  - `FakeGatewayClient` accepte un `rest` injecté : `new FakeGatewayClient(rest?)`.

- [ ] **Step 1 : Écrire `test/helpers/fakeRest.ts`**

```ts
import type { RawFile, RequestData } from 'discord.js';

export type HttpMethod = 'GET' | 'POST' | 'PUT' | 'PATCH' | 'DELETE';

export interface RecordedCall {
	method: HttpMethod;
	route: string;
	body?: unknown;
	files?: RawFile[];
	query?: Record<string, string>;
}

type Reply = unknown | ((call: RecordedCall) => unknown);

interface Responder {
	method: HttpMethod;
	route: string | RegExp;
	reply: Reply;
}

/** Records REST calls and answers them from canned replies; unknown calls resolve to `{}`. */
export class FakeRest {
	readonly calls: RecordedCall[] = [];

	private readonly responders: Responder[] = [];

	respond(method: HttpMethod, route: string | RegExp, reply: Reply): this {
		this.responders.push({ method, route, reply });
		return this;
	}

	async get(route: string, options?: RequestData): Promise<unknown> {
		return await this.handle('GET', route, options);
	}

	async post(route: string, options?: RequestData): Promise<unknown> {
		return await this.handle('POST', route, options);
	}

	async put(route: string, options?: RequestData): Promise<unknown> {
		return await this.handle('PUT', route, options);
	}

	async patch(route: string, options?: RequestData): Promise<unknown> {
		return await this.handle('PATCH', route, options);
	}

	async delete(route: string, options?: RequestData): Promise<unknown> {
		return await this.handle('DELETE', route, options);
	}

	private async handle(method: HttpMethod, route: string, options?: RequestData): Promise<unknown> {
		const call: RecordedCall = { method, route };
		if (options?.body !== undefined) call.body = options.body;
		if (options?.files !== undefined) call.files = options.files;
		if (options?.query !== undefined) call.query = Object.fromEntries(options.query.entries());
		this.calls.push(call);
		const responder = [...this.responders]
			.reverse()
			.find(
				(candidate) =>
					candidate.method === method &&
					(typeof candidate.route === 'string'
						? candidate.route === route
						: candidate.route.test(route)),
			);
		if (responder === undefined) {
			return {};
		}
		const reply = responder.reply;
		if (reply instanceof Error) {
			throw reply;
		}
		return typeof reply === 'function' ? (reply as (recorded: RecordedCall) => unknown)(call) : reply;
	}
}
```

- [ ] **Step 2 : Laisser `FakeGatewayClient` recevoir un REST injecté**

Dans `test/helpers/fakeClient.ts`, remplacer la ligne `readonly rest = new REST();` par :

```ts
	constructor(readonly rest: REST = new REST()) {}
```

(garder l'import `REST` existant).

- [ ] **Step 3 : Écrire le test en échec `test/connection/rest-usage.test.ts`**

```ts
import type { REST } from 'discord.js';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { parseCredentials } from '../../shared/connection/options';
import { DiscordConnectionRegistry } from '../../shared/connection/registry';
import { FakeGatewayClient } from '../helpers/fakeClient';
import { FakeRest } from '../helpers/fakeRest';

function setup() {
	const clients: FakeGatewayClient[] = [];
	const rests: FakeRest[] = [];
	const registry = new DiscordConnectionRegistry({
		createClient: () => {
			const rest = new FakeRest();
			rests.push(rest);
			const client = new FakeGatewayClient(rest as unknown as REST);
			clients.push(client);
			return client;
		},
		logger: { debug: vi.fn(), info: vi.fn(), warn: vi.fn(), error: vi.fn() },
	});
	return { registry, clients, rests };
}

const options = parseCredentials({ botToken: 'token' });

beforeEach(() => {
	vi.useFakeTimers();
});

afterEach(() => {
	vi.useRealTimers();
});

describe('registry.withRest', () => {
	it('runs the call with the shared REST client without logging in', async () => {
		const { registry, clients, rests } = setup();
		const result = await registry.withRest(options, async (rest) => await rest.get('/users/@me'));
		expect(result).toEqual({});
		expect(rests[0].calls).toEqual([{ method: 'GET', route: '/users/@me' }]);
		expect(clients[0].loginCalls).toBe(0);
	});

	it('keeps the connection open while a call is running, then closes it when idle', async () => {
		const { registry, clients } = setup();
		let finish: () => void = () => undefined;
		const running = registry.withRest(
			options,
			async () => await new Promise<void>((resolve) => (finish = resolve)),
		);
		await vi.advanceTimersByTimeAsync(120_000);
		expect(clients[0].destroyCalls).toBe(0);
		finish();
		await running;
		await vi.advanceTimersByTimeAsync(60_000);
		expect(clients[0].destroyCalls).toBe(1);
	});

	it('shares the REST client of the gateway connection of the same token', async () => {
		const { registry, clients } = setup();
		const pending = registry.subscribe(options, {
			events: new Set(['messageCreate']),
			onEvent: () => undefined,
			onFatalError: () => undefined,
		});
		clients[0].emitReady();
		await pending;
		const seen = await registry.withRest(options, async (rest) => rest);
		expect(seen).toBe(clients[0].rest);
		expect(clients).toHaveLength(1);
	});
});

describe('registry.withGateway', () => {
	it('connects, runs the operation and releases the gateway afterwards', async () => {
		const { registry, clients } = setup();
		const done = registry.withGateway(options, (connection) => {
			connection.setPresence({ status: 'idle' });
			return 'ok';
		});
		await vi.waitFor(() => expect(clients[0].loginCalls).toBe(1));
		clients[0].emitReady();
		expect(await done).toBe('ok');
		expect(clients[0].presences).toEqual([{ status: 'idle' }]);
		await vi.advanceTimersByTimeAsync(60_000);
		expect(clients[0].destroyCalls).toBe(1);
	});
});

describe('registry.statusOf', () => {
	it('reports no connection without creating one', () => {
		const { registry, clients } = setup();
		expect(registry.statusOf(options)).toEqual({ state: 'none', subscribers: 0, leases: 0 });
		expect(clients).toHaveLength(0);
	});

	it('describes a live connection', async () => {
		const { registry, clients } = setup();
		const pending = registry.subscribe(options, {
			events: new Set(['messageCreate']),
			onEvent: () => undefined,
			onFatalError: () => undefined,
		});
		clients[0].emitReady();
		await pending;
		expect(registry.statusOf(options)).toEqual({ state: 'ready', subscribers: 1, leases: 0 });
	});
});
```

- [ ] **Step 4 : Vérifier que le test échoue**

Run : `npx vitest run test/connection/rest-usage.test.ts`
Attendu : FAIL — `registry.withRest is not a function` (et équivalents pour `withGateway`, `statusOf`).

- [ ] **Step 5 : Ajouter `RestLike` dans `shared/connection/client.ts`**

Ajouter après les imports :

```ts
/** The REST methods operations use; a fake can stand in for it in tests. */
export type RestLike = Pick<REST, 'get' | 'post' | 'put' | 'patch' | 'delete'>;
```

- [ ] **Step 6 : Implémenter dans `shared/connection/DiscordConnection.ts`**

1. Ajouter `RestLike` à l'import depuis `./client`.
2. Ajouter, après `export type ConnectionState = …` :

```ts
export interface ConnectionSummary {
	state: ConnectionState | 'none';
	subscribers: number;
	leases: number;
}
```

3. Ajouter le champ `private restUsers = 0;` à côté de `private leaseCount = 0;`.
4. Ajouter ces méthodes publiques après `touch()` :

```ts
	/** Runs REST calls with this token's shared client; the connection stays open meanwhile. */
	async withRest<T>(fn: (rest: RestLike) => Promise<T>): Promise<T> {
		if (!this.isUsable()) {
			throw new DiscordConnectionError(
				'The Discord connection was closed',
				'destroyed',
				'Retry the operation.',
			);
		}
		this.restUsers += 1;
		this.cancelClose();
		try {
			return await fn(this.client.rest);
		} finally {
			this.restUsers -= 1;
			this.scheduleClose(this.timings.idleMs, this.state === 'idle');
		}
	}

	describe(): ConnectionSummary {
		return { state: this.state, subscribers: this.subscribers.size, leases: this.leaseCount };
	}
```

5. Dans `scheduleClose`, remplacer la condition `this.subscribers.size > 0 || this.leaseCount > 0` par `this.subscribers.size > 0 || this.leaseCount > 0 || this.restUsers > 0`.

- [ ] **Step 7 : Implémenter dans `shared/connection/registry.ts`**

1. Importer `type ConnectionSummary` depuis `./DiscordConnection` et `type RestLike` depuis `./client` ; retirer l'import `type REST` devenu inutile.
2. Remplacer la méthode `getRest(options)` par :

```ts
	async withRest<T>(options: ConnectionOptions, fn: (rest: RestLike) => Promise<T>): Promise<T> {
		return await this.obtain(options).withRest(fn);
	}

	/** Connects the gateway if needed for `fn` (presence, member requests), then releases it. */
	async withGateway<T>(
		options: ConnectionOptions,
		fn: (connection: DiscordConnection) => Promise<T> | T,
	): Promise<T> {
		const connection = this.obtain(options);
		const release = await connection.acquireLease();
		try {
			return await fn(connection);
		} finally {
			release();
		}
	}

	/** State of the connection of this token, without opening one. */
	statusOf(options: ConnectionOptions): ConnectionSummary {
		const connection = this.connections.get(connectionKey(options.token));
		return connection?.isUsable()
			? connection.describe()
			: { state: 'none', subscribers: 0, leases: 0 };
	}
```

- [ ] **Step 8 : Adapter les tests Phase 1 qui utilisaient `getRest`**

Dans `test/connection/registry.test.ts` :
- remplacer le test `serves REST from the gateway connection of the same token` par :

```ts
	it('serves REST from the gateway connection of the same token', async () => {
		const { registry, clients } = setup();
		await subscribeReady(registry, clients, 't');
		const rest = await registry.withRest(parseCredentials({ botToken: 't' }), async (shared) => shared);
		expect(rest).toBe(clients[0].rest);
		expect(clients).toHaveLength(1);
	});
```

- dans le test `rejects a credential without token`, remplacer la ligne `expect(() => registry.getRest(parseCredentials({}))).toThrow('no bot token');` par :

```ts
		await expect(
			registry.withRest(parseCredentials({}), async () => undefined),
		).rejects.toMatchObject({ code: 'token-missing' });
```

- [ ] **Step 9 : Vérifier que les tests passent**

Run : `npx vitest run test/connection`
Attendu : PASS (rest-usage : 6, plus tous les tests connexion existants).

- [ ] **Step 10 : Prettier, typecheck, lint, build, commit**

Run : `npx prettier --write shared/connection test/connection test/helpers && npx tsc --noEmit -p tsconfig.json && npm run lint && npm run build`
Attendu : aucune erreur.

```bash
git add shared/connection test/connection test/helpers
git commit -m "feat: add withRest, withGateway and statusOf to the connection registry" -m "Co-Authored-By: Claude Opus 5.5 (1M context) <noreply@anthropic.com>"
```

---

### Task 2 : Couche API partagée — resolvers, erreurs, pagination

**Files:**
- Modify: `shared/events/json.ts` (ajout `toErrorBody`)
- Create: `shared/api/resolvers.ts`, `shared/api/errors.ts`, `shared/api/paginate.ts`
- Test: `test/api/resolvers.test.ts`, `test/api/errors.test.ts`, `test/api/paginate.test.ts`

**Interfaces:**
- Consumes (Phase 1) : `isJsonObject`, `JsonObject` (`shared/events/json.ts`), `DiscordConnectionError`, `connectionNodeError`, `describeError` (`shared/connection/errors.ts`).
- Produces :
  - `toErrorBody(value: object): N8nJsonObject` (n8n `JsonObject`) dans `shared/events/json.ts`
  - `interface ParsedEmoji { id?: string; name?: string; animated?: boolean }`, `parseEmoji(input: string): ParsedEmoji | undefined`, `emojiRouteParam(input: string): string`
  - `interface ParsedLink { guildId?: string; channelId: string; messageId?: string }`, `parseDiscordLink(input: string): ParsedLink | undefined`
  - `parseSnowflake(input: string, what: string): string` (accepte ID, `<@id>`, `<@!id>`, `<#id>`, `<@&id>`)
  - `snowflakeDate(id: string): Date`
  - `class DiscordInputError extends Error { hint?: string }`
  - `toNodeError(node: INode, error: unknown, itemIndex: number): NodeApiError | NodeOperationError`
  - `flattenFormErrors(errors: unknown, path?: string): string[]`
  - `interface PageRequest { returnAll: boolean; limit: number; pageSize: number }`, `collectPages<T>(request, fetchPage: (cursor: string | undefined, size: number) => Promise<T[]>, nextCursor: (page: T[]) => string | undefined): Promise<T[]>`

- [ ] **Step 1 : Écrire les tests en échec**

`test/api/resolvers.test.ts` :

```ts
import { describe, expect, it } from 'vitest';
import {
	DiscordInputError,
} from '../../shared/api/errors';
import {
	emojiRouteParam,
	parseDiscordLink,
	parseEmoji,
	parseSnowflake,
	snowflakeDate,
} from '../../shared/api/resolvers';

describe('parseEmoji (Review Focus 1)', () => {
	it('accepts every way a user can write an emoji', () => {
		expect(parseEmoji('👍')).toEqual({ name: '👍' });
		expect(parseEmoji('<:party:123456789012345678>')).toEqual({
			id: '123456789012345678',
			name: 'party',
			animated: false,
		});
		expect(parseEmoji('<a:dance:123456789012345678>')).toEqual({
			id: '123456789012345678',
			name: 'dance',
			animated: true,
		});
		expect(parseEmoji('party:123456789012345678')).toEqual({
			id: '123456789012345678',
			name: 'party',
			animated: false,
		});
		expect(parseEmoji('apple:123456789012345678')).toEqual({
			id: '123456789012345678',
			name: 'apple',
			animated: false,
		});
		expect(parseEmoji(' 123456789012345678 ')).toEqual({ id: '123456789012345678' });
		expect(parseEmoji('  ')).toBeUndefined();
	});

	it('formats emojis for the reaction routes', () => {
		expect(emojiRouteParam('👍')).toBe('👍');
		expect(emojiRouteParam('<a:dance:123456789012345678>')).toBe('dance:123456789012345678');
		expect(() => emojiRouteParam('123456789012345678')).toThrow(DiscordInputError);
		expect(() => emojiRouteParam('')).toThrow(DiscordInputError);
	});
});

describe('parseDiscordLink (Review Focus 2)', () => {
	it('reads message and channel links from every Discord client', () => {
		const ids = { guildId: '111111111111111111', channelId: '222222222222222222', messageId: '333333333333333333' };
		for (const host of ['discord.com', 'ptb.discord.com', 'canary.discord.com', 'discordapp.com']) {
			expect(
				parseDiscordLink(`https://${host}/channels/111111111111111111/222222222222222222/333333333333333333`),
			).toEqual(ids);
		}
		expect(parseDiscordLink('https://discord.com/channels/111111111111111111/222222222222222222')).toEqual({
			guildId: '111111111111111111',
			channelId: '222222222222222222',
		});
		expect(parseDiscordLink('https://discord.com/channels/@me/222222222222222222/333333333333333333')).toEqual({
			channelId: '222222222222222222',
			messageId: '333333333333333333',
		});
		expect(parseDiscordLink('https://example.com/channels/1/2')).toBeUndefined();
	});
});

describe('parseSnowflake', () => {
	it('accepts raw IDs and mentions', () => {
		const id = '123456789012345678';
		for (const input of [id, ` ${id} `, `<@${id}>`, `<@!${id}>`, `<#${id}>`, `<@&${id}>`]) {
			expect(parseSnowflake(input, 'User')).toBe(id);
		}
	});

	it('rejects anything else with the field name', () => {
		expect(() => parseSnowflake('bob', 'User')).toThrow('User must be a Discord ID');
	});

	it('decodes the creation date', () => {
		expect(snowflakeDate('175928847299117063').toISOString()).toBe('2016-04-30T11:18:25.796Z');
	});
});
```

`test/api/errors.test.ts` :

```ts
import { DiscordAPIError, HTTPError } from 'discord.js';
import { NodeApiError, NodeOperationError, type INode } from 'n8n-workflow';
import { describe, expect, it } from 'vitest';
import { DiscordInputError, flattenFormErrors, toNodeError } from '../../shared/api/errors';
import { DiscordConnectionError } from '../../shared/connection/errors';

const node: INode = {
	id: 'n1',
	name: 'Discord Bot',
	type: '@justonemonkey/n8n-nodes-discord.discordBot',
	typeVersion: 1,
	position: [0, 0],
	parameters: {},
};

function apiError(code: number, message: string, status: number, errors?: object): DiscordAPIError {
	return new DiscordAPIError(
		{ code, message, ...(errors ? { errors } : {}) },
		code,
		status,
		'POST',
		'https://discord.com/api/v10/channels/1/messages',
		{ body: undefined, files: undefined },
	);
}

describe('flattenFormErrors (Review Focus 4)', () => {
	it('lists every invalid field with its path', () => {
		expect(
			flattenFormErrors({
				embeds: {
					'0': {
						fields: { '2': { value: { _errors: [{ code: 'BASE_TYPE_REQUIRED', message: 'This field is required' }] } } },
					},
				},
				content: { _errors: [{ code: 'BASE_TYPE_MAX_LENGTH', message: 'Must be 2000 or fewer in length.' }] },
			}),
		).toEqual([
			'embeds.0.fields.2.value: This field is required',
			'content: Must be 2000 or fewer in length.',
		]);
	});
});

describe('toNodeError', () => {
	it('explains Discord API errors with a hint and the HTTP status', () => {
		const error = toNodeError(node, apiError(50013, 'Missing Permissions', 403), 2);
		expect(error).toBeInstanceOf(NodeApiError);
		expect(error.message).toContain('50013');
		expect(error.description).toContain('missing a permission');
		expect((error as NodeApiError).httpCode).toBe('403');
	});

	it('lists the invalid fields of a 50035 error', () => {
		const error = toNodeError(
			node,
			apiError(50035, 'Invalid Form Body', 400, {
				content: { _errors: [{ code: 'X', message: 'Must be 2000 or fewer in length.' }] },
			}),
			0,
		);
		expect(error.description).toContain('content: Must be 2000 or fewer in length.');
	});

	it('maps HTTP errors, input errors, connection errors and anything else', () => {
		expect(toNodeError(node, new HTTPError(502, 'Bad Gateway', 'GET', 'https://x', { body: undefined, files: undefined }), 0)).toBeInstanceOf(NodeApiError);
		const input = toNodeError(node, new DiscordInputError('Channel must be a Discord ID', 'Copy the ID'), 1);
		expect(input).toBeInstanceOf(NodeOperationError);
		expect(input.message).toBe('Channel must be a Discord ID');
		expect(input.description).toBe('Copy the ID');
		const connection = toNodeError(node, new DiscordConnectionError('Discord rejected the bot token', 'close-4004', 'Reset it'), 0);
		expect(connection.description).toBe('Reset it');
		expect(toNodeError(node, 'boom', 0).message).toBe('boom');
	});
});
```

`test/api/paginate.test.ts` :

```ts
import { describe, expect, it, vi } from 'vitest';
import { collectPages } from '../../shared/api/paginate';

/** 250 numbered items served newest first, with `before` cursors like Discord messages. */
function fakeSource() {
	const all = Array.from({ length: 250 }, (_, index) => ({ id: String(250 - index) }));
	const fetchPage = vi.fn(async (cursor: string | undefined, size: number) => {
		const start = cursor === undefined ? 0 : all.findIndex((item) => item.id === cursor) + 1;
		return all.slice(start, start + size);
	});
	return { all, fetchPage };
}

const lastId = (page: Array<{ id: string }>) => page[page.length - 1]?.id;

describe('collectPages', () => {
	it('fetches every page when returning all', async () => {
		const { all, fetchPage } = fakeSource();
		const result = await collectPages({ returnAll: true, limit: 0, pageSize: 100 }, fetchPage, lastId);
		expect(result).toEqual(all);
		expect(fetchPage).toHaveBeenCalledTimes(3);
		expect(fetchPage.mock.calls.map((call) => call[0])).toEqual([undefined, '151', '51']);
	});

	it('stops at the limit and only asks for what is missing', async () => {
		const { fetchPage } = fakeSource();
		const result = await collectPages({ returnAll: false, limit: 130, pageSize: 100 }, fetchPage, lastId);
		expect(result).toHaveLength(130);
		expect(fetchPage.mock.calls.map((call) => call[1])).toEqual([100, 30]);
	});

	it('stops when a page comes back short or without cursor', async () => {
		const fetchPage = vi.fn(async () => [{ id: '1' }]);
		expect(await collectPages({ returnAll: true, limit: 0, pageSize: 100 }, fetchPage, lastId)).toEqual([{ id: '1' }]);
		expect(fetchPage).toHaveBeenCalledTimes(1);
	});
});
```

- [ ] **Step 2 : Vérifier que les tests échouent**

Run : `npx vitest run test/api`
Attendu : FAIL — modules `shared/api/*` introuvables.

- [ ] **Step 3 : Ajouter `toErrorBody` dans `shared/events/json.ts`**

Remplacer la ligne `import type { IDataObject } from 'n8n-workflow';` par :

```ts
import type { IDataObject, JsonObject as N8nJsonObject } from 'n8n-workflow';
```

et ajouter en fin de fichier :

```ts
/** Discord error bodies are plain JSON; n8n's error classes want its own JSON type. */
export function toErrorBody(value: object): N8nJsonObject {
	return value as unknown as N8nJsonObject;
}
```

- [ ] **Step 4 : Implémenter `shared/api/errors.ts`**

```ts
import { DiscordAPIError, HTTPError } from 'discord.js';
import { NodeApiError, NodeOperationError, type INode } from 'n8n-workflow';
import { DiscordConnectionError, describeError } from '../connection/errors';
import { isJsonObject, toErrorBody } from '../events/json';

/** Invalid input from the workflow (bad ID, emoji, message definition…), shown as is. */
export class DiscordInputError extends Error {
	constructor(
		message: string,
		readonly hint?: string,
	) {
		super(message);
		this.name = 'DiscordInputError';
	}
}

const HINTS: Readonly<Partial<Record<number, string>>> = {
	10003: 'The channel does not exist or the bot cannot see it',
	10008: 'The message does not exist or was deleted',
	10014: 'Unknown emoji: use a unicode emoji or the name:id of a custom emoji the bot can use',
	10062: 'The interaction expired: it must be acknowledged within 3 seconds and its token lasts 15 minutes',
	30003: 'The channel already has the maximum of 50 pinned messages',
	40060: 'The interaction was already acknowledged; use Edit Reply or a follow-up instead',
	50001: 'The bot cannot access this channel or server (not a member, or View Channel denied)',
	50006: 'The message is empty: add content, an embed, a component, a poll or a file',
	50007: 'The user does not accept direct messages from this bot',
	50013: 'The bot is missing a permission in this channel, or its highest role is below the target role',
	50034: 'Bulk delete only works on messages younger than 14 days',
	50035: 'Discord rejected some fields:',
};

/** Turns Discord's nested `{ field: { _errors: [...] } }` validation tree into readable lines. */
export function flattenFormErrors(errors: unknown, path = ''): string[] {
	if (!isJsonObject(errors)) {
		return [];
	}
	const lines: string[] = [];
	const own = errors._errors;
	if (Array.isArray(own)) {
		for (const entry of own) {
			if (isJsonObject(entry) && typeof entry.message === 'string') {
				lines.push(`${path === '' ? 'body' : path}: ${entry.message}`);
			}
		}
	}
	for (const [key, value] of Object.entries(errors)) {
		if (key !== '_errors') {
			lines.push(...flattenFormErrors(value, path === '' ? key : `${path}.${key}`));
		}
	}
	return lines;
}

export function toNodeError(
	node: INode,
	error: unknown,
	itemIndex: number,
): NodeApiError | NodeOperationError {
	if (error instanceof DiscordAPIError) {
		const code = Number(error.code);
		const fieldErrors =
			isJsonObject(error.rawError) && 'errors' in error.rawError
				? flattenFormErrors(error.rawError.errors)
				: [];
		const description = [HINTS[code], ...fieldErrors].filter((line) => line !== undefined).join('\n');
		return new NodeApiError(node, toErrorBody(error.rawError), {
			message: `Discord API error ${error.code}: ${error.message}`,
			description,
			httpCode: String(error.status),
			itemIndex,
		});
	}
	if (error instanceof HTTPError) {
		return new NodeApiError(
			node,
			toErrorBody({ status: error.status, message: error.message }),
			{
				message: `Discord HTTP error ${error.status}: ${error.message}`,
				httpCode: String(error.status),
				itemIndex,
			},
		);
	}
	if (error instanceof DiscordInputError) {
		return new NodeOperationError(node, error.message, { description: error.hint, itemIndex });
	}
	if (error instanceof DiscordConnectionError) {
		return new NodeOperationError(node, error.message, { description: error.hint, itemIndex });
	}
	return new NodeOperationError(node, describeError(error), { itemIndex });
}
```

- [ ] **Step 5 : Implémenter `shared/api/resolvers.ts`**

```ts
import { SnowflakeUtil } from 'discord.js';
import { DiscordInputError } from './errors';

export interface ParsedEmoji {
	id?: string;
	name?: string;
	animated?: boolean;
}

export interface ParsedLink {
	guildId?: string;
	channelId: string;
	messageId?: string;
}

const SNOWFLAKE = /^\d{17,20}$/;
const WRAPPED_EMOJI = /^<(a)?:([\w~-]{2,32}):(\d{17,20})>$/;
const NAMED_EMOJI = /^([\w~-]{2,32}):(\d{17,20})$/;
const MENTION = /^<(?:@!?|#|@&)(\d{17,20})>$/;
const DISCORD_LINK =
	/^https?:\/\/(?:(?:ptb|canary)\.)?discord(?:app)?\.com\/channels\/(\d{17,20}|@me)\/(\d{17,20})(?:\/(\d{17,20}))?\/?(?:[?#].*)?$/;

/** Unicode emoji, `<:name:id>`, `<a:name:id>`, `name:id` or a bare custom emoji ID. */
export function parseEmoji(input: string): ParsedEmoji | undefined {
	const value = input.trim();
	if (value === '') {
		return undefined;
	}
	const wrapped = WRAPPED_EMOJI.exec(value);
	if (wrapped) {
		return { id: wrapped[3], name: wrapped[2], animated: wrapped[1] === 'a' };
	}
	const named = NAMED_EMOJI.exec(value);
	if (named) {
		return { id: named[2], name: named[1], animated: false };
	}
	if (SNOWFLAKE.test(value)) {
		return { id: value };
	}
	return { name: value };
}

/** Emoji as the reaction routes expect it: the unicode character or `name:id`. */
export function emojiRouteParam(input: string): string {
	const emoji = parseEmoji(input);
	if (emoji === undefined) {
		throw new DiscordInputError('An emoji is required');
	}
	if (emoji.id !== undefined && emoji.name === undefined) {
		throw new DiscordInputError(
			`Emoji ${emoji.id} needs its name for reactions`,
			'Use the <:name:id> or name:id format for custom emojis',
		);
	}
	return emoji.id === undefined ? (emoji.name ?? '') : `${emoji.name}:${emoji.id}`;
}

export function parseDiscordLink(input: string): ParsedLink | undefined {
	const match = DISCORD_LINK.exec(input.trim());
	if (!match) {
		return undefined;
	}
	const link: ParsedLink = { channelId: match[2] };
	if (match[1] !== '@me') {
		link.guildId = match[1];
	}
	if (match[3] !== undefined) {
		link.messageId = match[3];
	}
	return link;
}

/** A Discord ID typed as is or as a mention (`<@id>`, `<@!id>`, `<#id>`, `<@&id>`). */
export function parseSnowflake(input: string, what: string): string {
	const value = input.trim();
	if (SNOWFLAKE.test(value)) {
		return value;
	}
	const mention = MENTION.exec(value);
	if (mention) {
		return mention[1];
	}
	throw new DiscordInputError(
		`${what} must be a Discord ID, got "${value}"`,
		'Enable Developer Mode in Discord, then right-click → Copy ID',
	);
}

export function snowflakeDate(id: string): Date {
	return new Date(SnowflakeUtil.timestampFrom(id));
}
```

- [ ] **Step 6 : Implémenter `shared/api/paginate.ts`**

```ts
export interface PageRequest {
	returnAll: boolean;
	limit: number;
	/** Largest page the endpoint accepts. */
	pageSize: number;
}

/**
 * Collects cursor-paginated results. `fetchPage` receives the cursor of the previous page
 * (undefined for the first) and how many items to ask for; `nextCursor` reads the cursor of
 * the next page from the page just fetched.
 */
export async function collectPages<T>(
	request: PageRequest,
	fetchPage: (cursor: string | undefined, size: number) => Promise<T[]>,
	nextCursor: (page: T[]) => string | undefined,
): Promise<T[]> {
	const results: T[] = [];
	let cursor: string | undefined;
	for (;;) {
		const size = request.returnAll
			? request.pageSize
			: Math.min(request.pageSize, request.limit - results.length);
		if (size <= 0) {
			break;
		}
		const page = await fetchPage(cursor, size);
		results.push(...page);
		if (page.length < size) {
			break;
		}
		cursor = nextCursor(page);
		if (cursor === undefined) {
			break;
		}
	}
	return results;
}
```

- [ ] **Step 7 : Vérifier que les tests passent**

Run : `npx vitest run test/api`
Attendu : PASS (resolvers : 6, errors : 4, paginate : 3).

- [ ] **Step 8 : Prettier, typecheck, lint, build, commit**

Run : `npx prettier --write shared test/api && npx tsc --noEmit -p tsconfig.json && npm run lint && npm run build`

```bash
git add shared test/api
git commit -m "feat: add discord resolvers, api error mapping and pagination helpers" -m "Co-Authored-By: Claude Opus 5.5 (1M context) <noreply@anthropic.com>"
```

---

### Task 3 : Builder de messages — format classique, JSON, options et fichiers

**Files:**
- Create: `shared/builders/message/types.ts`, `shared/builders/message/errors.ts`, `shared/builders/message/components.ts`, `shared/builders/message/embeds.ts`, `shared/builders/message/build.ts`
- Test: `test/builders/components.test.ts`, `test/builders/embeds.test.ts`, `test/builders/build.test.ts`

**Interfaces:**
- Consumes (Task 2) : `parseEmoji`, `DiscordInputError` ; (Phase 1) `JsonObject`, `isJsonObject`, `toJson`.
- Produces :
  - Types : `ButtonStyleName`, `ButtonInput`, `SelectKind`, `SelectOptionInput`, `SelectInput`, `RowInput`, `EmbedFieldInput`, `EmbedInput`, `PollInput`, `FileInput`, `MentionKind`, `AllowedMentionsInput`, `MessageOptionsInput`, `BlockInput` (utilisé en Task 4), `MessageInput` (union `classic` | `componentsV2` | `json`), `BuiltMessage { body: JsonObject; files: RawFile[] }`, `emptyMessageOptions(): MessageOptionsInput`.
  - `class MessageBuildError extends DiscordInputError` (`constructor(location: string, detail: string)`), `attempt<T>(location, build: () => T): T`.
  - `buildButton(input, location): ButtonBuilder`, `buildSelect(input, location): AnySelectMenuBuilder`, `buildRow(row: RowInput, location): ActionRowBuilder<MessageActionRowComponentBuilder>`, `type AnySelectMenuBuilder`.
  - `parseColor(value: string, location): number`, `buildEmbed(input, location): APIEmbed`, `embedLength(embed: APIEmbed): number`.
  - `buildMessage(input: MessageInput): BuiltMessage` (le mode `componentsV2` lève « not available yet » jusqu'à la Task 4).

- [ ] **Step 1 : Écrire les tests en échec**

`test/builders/components.test.ts` :

```ts
import { describe, expect, it } from 'vitest';
import { buildButton, buildRow, buildSelect } from '../../shared/builders/message/components';
import { MessageBuildError } from '../../shared/builders/message/errors';
import type { SelectInput } from '../../shared/builders/message/types';

const select = (overrides: Partial<SelectInput>): SelectInput => ({
	kind: 'string',
	customId: 'pick',
	options: [],
	defaultValues: [],
	channelTypes: [],
	...overrides,
});

describe('buildButton', () => {
	it('builds an interactive button with a parsed emoji', () => {
		expect(
			buildButton(
				{ style: 'success', label: 'Yes', customId: 'vote:yes', emoji: '<:party:123456789012345678>' },
				'Button',
			).toJSON(),
		).toEqual({
			type: 2,
			style: 3,
			label: 'Yes',
			custom_id: 'vote:yes',
			emoji: { id: '123456789012345678', name: 'party', animated: false },
		});
	});

	it('builds link and premium buttons', () => {
		expect(buildButton({ style: 'link', label: 'Docs', url: 'https://n8n.io' }, 'Button').toJSON()).toEqual({
			type: 2,
			style: 5,
			label: 'Docs',
			url: 'https://n8n.io',
		});
		expect(buildButton({ style: 'premium', skuId: '123456789012345678' }, 'Button').toJSON()).toEqual({
			type: 2,
			style: 6,
			sku_id: '123456789012345678',
		});
	});

	it('names the button when a required value is missing', () => {
		expect(() => buildButton({ style: 'link', label: 'Docs' }, 'Row 1 › Button 2')).toThrow(
			'Row 1 › Button 2: link buttons need a URL',
		);
		expect(() => buildButton({ style: 'primary', label: 'Go' }, 'Button')).toThrow('Button: a custom ID is required');
	});

	it('wraps discord.js validation errors with the location', () => {
		expect(() => buildButton({ style: 'primary', label: 'x'.repeat(81), customId: 'a' }, 'Row 2 › Button 1')).toThrow(
			MessageBuildError,
		);
	});
});

describe('buildSelect', () => {
	it('builds a string select with options', () => {
		expect(
			buildSelect(
				select({
					placeholder: 'Choose',
					minValues: 1,
					maxValues: 2,
					options: [
						{ label: 'Red', value: 'red', description: 'Warm', emoji: '🔴', isDefault: true },
						{ label: 'Blue', value: 'blue' },
					],
				}),
				'Select',
			).toJSON(),
		).toEqual({
			type: 3,
			custom_id: 'pick',
			placeholder: 'Choose',
			min_values: 1,
			max_values: 2,
			options: [
				{ label: 'Red', value: 'red', description: 'Warm', emoji: { name: '🔴' }, default: true },
				{ label: 'Blue', value: 'blue' },
			],
		});
	});

	it('builds user and channel selects with default values', () => {
		expect(buildSelect(select({ kind: 'user', defaultValues: ['123456789012345678'] }), 'Select').toJSON()).toEqual({
			type: 5,
			custom_id: 'pick',
			default_values: [{ id: '123456789012345678', type: 'user' }],
		});
		expect(
			buildSelect(select({ kind: 'channel', channelTypes: [0, 5], defaultValues: ['223456789012345678'] }), 'Select').toJSON(),
		).toEqual({
			type: 8,
			custom_id: 'pick',
			channel_types: [0, 5],
			default_values: [{ id: '223456789012345678', type: 'channel' }],
		});
	});

	it('requires options for a string select', () => {
		expect(() => buildSelect(select({}), 'Row 1 › Select')).toThrow('Row 1 › Select: add at least one option');
	});
});

describe('buildRow', () => {
	it('limits a row to five buttons', () => {
		const buttons = Array.from({ length: 6 }, (_, index) => ({
			style: 'secondary' as const,
			label: String(index),
			customId: `b${index}`,
		}));
		expect(() => buildRow({ type: 'buttons', buttons }, 'Row 1')).toThrow('Row 1: 6 buttons, maximum 5');
		expect(() => buildRow({ type: 'buttons', buttons: [] }, 'Row 1')).toThrow('Row 1: add at least one button');
	});
});
```

`test/builders/embeds.test.ts` :

```ts
import { describe, expect, it } from 'vitest';
import { buildEmbed, embedLength, parseColor } from '../../shared/builders/message/embeds';

describe('parseColor', () => {
	it('accepts hex colors with or without hash and decimal numbers', () => {
		expect(parseColor('#5865F2', 'Embed')).toBe(0x5865f2);
		expect(parseColor('5865f2', 'Embed')).toBe(0x5865f2);
		expect(parseColor('16711680', 'Embed')).toBe(16711680);
		expect(() => parseColor('blurple', 'Embed 1')).toThrow('Embed 1: "blurple" is not a color');
	});
});

describe('buildEmbed', () => {
	it('maps every embed part to the API format', () => {
		expect(
			buildEmbed(
				{
					title: 'Ticket',
					description: 'Opened',
					url: 'https://example.com',
					color: '#ff0000',
					timestamp: '2026-10-01T12:00:00.000Z',
					authorName: 'Bot',
					authorUrl: 'https://example.com/bot',
					authorIconUrl: 'https://example.com/bot.png',
					footerText: 'Footer',
					footerIconUrl: 'https://example.com/f.png',
					imageUrl: 'attachment://chart.png',
					thumbnailUrl: 'https://example.com/t.png',
					fields: [{ name: 'Status', value: 'Open', inline: true }],
				},
				'Embed 1',
			),
		).toEqual({
			title: 'Ticket',
			description: 'Opened',
			url: 'https://example.com',
			color: 0xff0000,
			timestamp: '2026-10-01T12:00:00.000Z',
			author: { name: 'Bot', url: 'https://example.com/bot', icon_url: 'https://example.com/bot.png' },
			footer: { text: 'Footer', icon_url: 'https://example.com/f.png' },
			image: { url: 'attachment://chart.png' },
			thumbnail: { url: 'https://example.com/t.png' },
			fields: [{ name: 'Status', value: 'Open', inline: true }],
		});
	});

	it('rejects empty embeds and author details without a name', () => {
		expect(() => buildEmbed({ fields: [] }, 'Embed 2')).toThrow('Embed 2: the embed is empty');
		expect(() => buildEmbed({ authorUrl: 'https://x.y', fields: [] }, 'Embed 3')).toThrow(
			'Embed 3: an author needs a name',
		);
		expect(() => buildEmbed({ title: 'x', timestamp: 'yesterday', fields: [] }, 'Embed 4')).toThrow(
			'Embed 4: "yesterday" is not a valid date',
		);
	});

	it('counts the characters Discord limits to 6000 per message', () => {
		expect(
			embedLength({
				title: 'ab',
				description: 'cde',
				author: { name: 'f' },
				footer: { text: 'gh' },
				fields: [{ name: 'i', value: 'jk' }],
			}),
		).toBe(11);
	});
});
```

`test/builders/build.test.ts` :

```ts
import { describe, expect, it } from 'vitest';
import { buildMessage } from '../../shared/builders/message/build';
import { emptyMessageOptions, type MessageInput } from '../../shared/builders/message/types';

const classic = (overrides: Partial<Extract<MessageInput, { mode: 'classic' }>>): MessageInput => ({
	mode: 'classic',
	embeds: [],
	rows: [],
	files: [],
	options: emptyMessageOptions(),
	...overrides,
});

describe('buildMessage: classic', () => {
	it('builds content, embeds, rows and a poll', () => {
		const { body, files } = buildMessage(
			classic({
				content: 'Vote now',
				embeds: [{ title: 'Question', fields: [] }],
				rows: [
					{
						type: 'buttons',
						buttons: [
							{ style: 'success', label: 'Yes', customId: 'vote:yes' },
							{ style: 'danger', label: 'No', customId: 'vote:no' },
						],
					},
				],
				poll: {
					question: 'Lunch?',
					answers: [{ text: 'Pizza', emoji: '🍕' }, { text: 'Sushi' }],
					durationHours: 24,
					allowMultiselect: false,
				},
			}),
		);
		expect(files).toEqual([]);
		expect(body).toEqual({
			content: 'Vote now',
			embeds: [{ title: 'Question' }],
			components: [
				{
					type: 1,
					components: [
						{ type: 2, style: 3, label: 'Yes', custom_id: 'vote:yes' },
						{ type: 2, style: 4, label: 'No', custom_id: 'vote:no' },
					],
				},
			],
			poll: {
				question: { text: 'Lunch?' },
				answers: [{ poll_media: { text: 'Pizza', emoji: { name: '🍕' } } }, { poll_media: { text: 'Sushi' } }],
				duration: 24,
				allow_multiselect: false,
				layout_type: 1,
			},
		});
	});

	it('enforces the message limits', () => {
		expect(() => buildMessage(classic({ content: 'x'.repeat(2001) }))).toThrow('Content: 2001 characters, maximum 2000');
		expect(() => buildMessage(classic({ embeds: Array.from({ length: 11 }, () => ({ title: 't', fields: [] })) }))).toThrow(
			'Embeds: 11 embeds, maximum 10',
		);
		expect(() =>
			buildMessage(classic({ embeds: [{ description: 'x'.repeat(4096), fields: [] }, { description: 'y'.repeat(2000), fields: [] }] })),
		).toThrow('Embeds: 6096 characters in total, maximum 6000');
		const row = { type: 'buttons' as const, buttons: [{ style: 'primary' as const, label: 'a', customId: 'a' }] };
		expect(() => buildMessage(classic({ rows: Array.from({ length: 6 }, () => row) }))).toThrow('Rows: 6 rows, maximum 5');
	});

	it('applies the message options', () => {
		const { body } = buildMessage(
			classic({
				content: 'hi',
				options: {
					tts: true,
					silent: true,
					suppressEmbeds: true,
					allowedMentions: { parse: ['users', 'roles'], users: ['123456789012345678'], roles: [], repliedUser: false },
					stickerIds: ['223456789012345678'],
					nonce: 'order-42',
				},
			}),
		);
		expect(body).toEqual({
			content: 'hi',
			tts: true,
			flags: 4 | 4096,
			allowed_mentions: { parse: ['roles'], users: ['123456789012345678'], roles: [], replied_user: false },
			sticker_ids: ['223456789012345678'],
			nonce: 'order-42',
			enforce_nonce: true,
		});
		expect(() =>
			buildMessage(classic({ content: 'x', options: { ...emptyMessageOptions(), stickerIds: ['1', '2', '3', '4'] } })),
		).toThrow('Stickers: 4 stickers, maximum 3');
	});

	it('attaches files with descriptions and spoilers', () => {
		const { body, files } = buildMessage(
			classic({
				content: 'Report',
				files: [
					{ name: 'chart.png', data: Buffer.from('png'), contentType: 'image/png', description: 'Chart', spoiler: false },
					{ name: 'secret.txt', data: Buffer.from('txt'), spoiler: true },
				],
			}),
		);
		expect(body.attachments).toEqual([
			{ id: 0, filename: 'chart.png', description: 'Chart' },
			{ id: 1, filename: 'SPOILER_secret.txt' },
		]);
		expect(files).toEqual([
			{ name: 'chart.png', data: Buffer.from('png'), contentType: 'image/png' },
			{ name: 'SPOILER_secret.txt', data: Buffer.from('txt') },
		]);
	});
});

describe('buildMessage: json', () => {
	it('sends the payload as is, plus files and options', () => {
		const { body, files } = buildMessage({
			mode: 'json',
			payload: { content: 'raw', attachments: [{ id: '999999999999999999' }] },
			files: [{ name: 'a.txt', data: Buffer.from('a'), spoiler: false }],
			options: { ...emptyMessageOptions(), silent: true },
		});
		expect(body).toEqual({
			content: 'raw',
			flags: 4096,
			attachments: [{ id: '999999999999999999' }, { id: 0, filename: 'a.txt' }],
		});
		expect(files).toHaveLength(1);
	});
});
```

- [ ] **Step 2 : Vérifier que les tests échouent**

Run : `npx vitest run test/builders`
Attendu : FAIL — modules `shared/builders/message/*` introuvables.

- [ ] **Step 3 : Implémenter `shared/builders/message/types.ts`**

```ts
import type { RawFile } from 'discord.js';
import type { JsonObject } from '../../events/json';

export type ButtonStyleName = 'primary' | 'secondary' | 'success' | 'danger' | 'link' | 'premium';

export interface ButtonInput {
	style: ButtonStyleName;
	label?: string;
	emoji?: string;
	customId?: string;
	url?: string;
	skuId?: string;
	disabled?: boolean;
}

export type SelectKind = 'string' | 'user' | 'role' | 'mentionable' | 'channel';

export interface SelectOptionInput {
	label: string;
	value: string;
	description?: string;
	emoji?: string;
	isDefault?: boolean;
}

export interface SelectInput {
	kind: SelectKind;
	customId: string;
	placeholder?: string;
	minValues?: number;
	maxValues?: number;
	disabled?: boolean;
	/** String select only. */
	options: SelectOptionInput[];
	/** User / role / channel selects: IDs selected by default. */
	defaultValues: string[];
	/** Channel select only: allowed channel types. */
	channelTypes: number[];
}

export type RowInput = { type: 'buttons'; buttons: ButtonInput[] } | { type: 'select'; select: SelectInput };

export interface EmbedFieldInput {
	name: string;
	value: string;
	inline: boolean;
}

export interface EmbedInput {
	title?: string;
	description?: string;
	url?: string;
	color?: string;
	timestamp?: string;
	authorName?: string;
	authorUrl?: string;
	authorIconUrl?: string;
	footerText?: string;
	footerIconUrl?: string;
	imageUrl?: string;
	thumbnailUrl?: string;
	fields: EmbedFieldInput[];
}

export interface PollInput {
	question: string;
	answers: Array<{ text: string; emoji?: string }>;
	durationHours: number;
	allowMultiselect: boolean;
}

export interface FileInput {
	name: string;
	data: Buffer;
	contentType?: string;
	description?: string;
	spoiler: boolean;
}

export type MentionKind = 'users' | 'roles' | 'everyone';

export interface AllowedMentionsInput {
	parse: MentionKind[];
	users: string[];
	roles: string[];
	repliedUser: boolean;
}

export interface MessageOptionsInput {
	tts: boolean;
	silent: boolean;
	suppressEmbeds: boolean;
	allowedMentions?: AllowedMentionsInput;
	stickerIds: string[];
	nonce?: string;
}

export interface MediaItemInput {
	url: string;
	description?: string;
	spoiler: boolean;
}

/** One entry of the flat Components V2 block list (see blocks.ts). */
export type BlockInput =
	| { type: 'container'; accentColor?: string; spoiler: boolean }
	| { type: 'endContainer' }
	| { type: 'text'; content: string }
	| {
			type: 'section';
			texts: string[];
			accessory:
				| { type: 'button'; button: ButtonInput }
				| { type: 'thumbnail'; url: string; description?: string; spoiler: boolean };
	  }
	| { type: 'mediaGallery'; items: MediaItemInput[] }
	| { type: 'separator'; divider: boolean; spacing: 'small' | 'large' }
	| { type: 'buttons'; buttons: ButtonInput[] }
	| { type: 'select'; select: SelectInput }
	| { type: 'file'; url: string; spoiler: boolean };

export type MessageInput =
	| {
			mode: 'classic';
			content?: string;
			embeds: EmbedInput[];
			rows: RowInput[];
			poll?: PollInput;
			files: FileInput[];
			options: MessageOptionsInput;
	  }
	| { mode: 'componentsV2'; blocks: BlockInput[]; files: FileInput[]; options: MessageOptionsInput }
	| { mode: 'json'; payload: JsonObject; files: FileInput[]; options: MessageOptionsInput };

export interface BuiltMessage {
	body: JsonObject;
	files: RawFile[];
}

export function emptyMessageOptions(): MessageOptionsInput {
	return { tts: false, silent: false, suppressEmbeds: false, stickerIds: [] };
}
```

- [ ] **Step 4 : Implémenter `shared/builders/message/errors.ts`**

```ts
import { DiscordInputError } from '../../api/errors';
import { describeError } from '../../connection/errors';

const MAX_DETAIL_LENGTH = 300;

/** A message definition Discord would refuse, located (e.g. "Row 1 › Button 2"). */
export class MessageBuildError extends DiscordInputError {
	constructor(location: string, detail: string) {
		super(`${location}: ${detail}`);
		this.name = 'MessageBuildError';
	}
}

/** discord.js validation errors are multi-line; keep one readable line. */
function describeBuilderError(error: unknown): string {
	const text = describeError(error).replace(/\s+/g, ' ').trim();
	return text.length > MAX_DETAIL_LENGTH ? `${text.slice(0, MAX_DETAIL_LENGTH)}…` : text;
}

/** Runs a builder step and reports any failure at `location`. */
export function attempt<T>(location: string, build: () => T): T {
	let failure: unknown;
	try {
		return build();
	} catch (error) {
		failure = error;
	}
	if (failure instanceof MessageBuildError) {
		throw failure;
	}
	throw new MessageBuildError(location, describeBuilderError(failure));
}
```

- [ ] **Step 5 : Implémenter `shared/builders/message/components.ts`**

```ts
import {
	ActionRowBuilder,
	ButtonBuilder,
	ButtonStyle,
	ChannelSelectMenuBuilder,
	MentionableSelectMenuBuilder,
	RoleSelectMenuBuilder,
	StringSelectMenuBuilder,
	StringSelectMenuOptionBuilder,
	UserSelectMenuBuilder,
	type MessageActionRowComponentBuilder,
} from 'discord.js';
import { parseEmoji } from '../../api/resolvers';
import { attempt, MessageBuildError } from './errors';
import type { ButtonInput, ButtonStyleName, RowInput, SelectInput } from './types';

const MAX_BUTTONS_PER_ROW = 5;

const BUTTON_STYLES: Readonly<Record<ButtonStyleName, ButtonStyle>> = {
	primary: ButtonStyle.Primary,
	secondary: ButtonStyle.Secondary,
	success: ButtonStyle.Success,
	danger: ButtonStyle.Danger,
	link: ButtonStyle.Link,
	premium: ButtonStyle.Premium,
};

export type AnySelectMenuBuilder =
	| StringSelectMenuBuilder
	| UserSelectMenuBuilder
	| RoleSelectMenuBuilder
	| MentionableSelectMenuBuilder
	| ChannelSelectMenuBuilder;

function required(value: string | undefined, location: string, message: string): string {
	if (value === undefined || value.trim() === '') {
		throw new MessageBuildError(location, message);
	}
	return value.trim();
}

export function buildButton(input: ButtonInput, location: string): ButtonBuilder {
	return attempt(location, () => {
		const button = new ButtonBuilder().setStyle(BUTTON_STYLES[input.style]);
		if (input.label) {
			button.setLabel(input.label);
		}
		const emoji = input.emoji ? parseEmoji(input.emoji) : undefined;
		if (emoji) {
			button.setEmoji(emoji);
		}
		if (input.style === 'link') {
			button.setURL(required(input.url, location, 'link buttons need a URL'));
		} else if (input.style === 'premium') {
			button.setSKUId(required(input.skuId, location, 'premium buttons need a SKU ID'));
		} else {
			button.setCustomId(required(input.customId, location, 'a custom ID is required'));
		}
		if (input.disabled) {
			button.setDisabled(true);
		}
		// Validate now so a problem is reported at this button, not at send time.
		button.toJSON();
		return button;
	});
}

function createSelect(input: SelectInput, location: string): AnySelectMenuBuilder {
	switch (input.kind) {
		case 'string': {
			if (input.options.length === 0) {
				throw new MessageBuildError(location, 'add at least one option');
			}
			return new StringSelectMenuBuilder().addOptions(
				input.options.map((option) => {
					const built = new StringSelectMenuOptionBuilder().setLabel(option.label).setValue(option.value);
					if (option.description) built.setDescription(option.description);
					const emoji = option.emoji ? parseEmoji(option.emoji) : undefined;
					if (emoji) built.setEmoji(emoji);
					if (option.isDefault) built.setDefault(true);
					return built;
				}),
			);
		}
		case 'user': {
			const menu = new UserSelectMenuBuilder();
			return input.defaultValues.length > 0 ? menu.setDefaultUsers(input.defaultValues) : menu;
		}
		case 'role': {
			const menu = new RoleSelectMenuBuilder();
			return input.defaultValues.length > 0 ? menu.setDefaultRoles(input.defaultValues) : menu;
		}
		case 'mentionable':
			return new MentionableSelectMenuBuilder();
		case 'channel': {
			const menu = new ChannelSelectMenuBuilder();
			if (input.channelTypes.length > 0) menu.setChannelTypes(input.channelTypes);
			return input.defaultValues.length > 0 ? menu.setDefaultChannels(input.defaultValues) : menu;
		}
	}
}

export function buildSelect(input: SelectInput, location: string): AnySelectMenuBuilder {
	return attempt(location, () => {
		const menu = createSelect(input, location);
		menu.setCustomId(required(input.customId, location, 'a custom ID is required'));
		if (input.placeholder) menu.setPlaceholder(input.placeholder);
		if (input.minValues !== undefined) menu.setMinValues(input.minValues);
		if (input.maxValues !== undefined) menu.setMaxValues(input.maxValues);
		if (input.disabled) menu.setDisabled(true);
		menu.toJSON();
		return menu;
	});
}

export function buildRow(
	row: RowInput,
	location: string,
): ActionRowBuilder<MessageActionRowComponentBuilder> {
	if (row.type === 'select') {
		return new ActionRowBuilder<MessageActionRowComponentBuilder>().addComponents(
			buildSelect(row.select, `${location} › Select`),
		);
	}
	if (row.buttons.length === 0) {
		throw new MessageBuildError(location, 'add at least one button');
	}
	if (row.buttons.length > MAX_BUTTONS_PER_ROW) {
		throw new MessageBuildError(
			location,
			`${row.buttons.length} buttons, maximum ${MAX_BUTTONS_PER_ROW}`,
		);
	}
	return new ActionRowBuilder<MessageActionRowComponentBuilder>().addComponents(
		row.buttons.map((button, index) => buildButton(button, `${location} › Button ${index + 1}`)),
	);
}
```

- [ ] **Step 6 : Implémenter `shared/builders/message/embeds.ts`**

```ts
import { EmbedBuilder, type APIEmbed } from 'discord.js';
import { attempt, MessageBuildError } from './errors';
import type { EmbedInput } from './types';

const HEX_COLOR = /^#?([0-9a-f]{6})$/i;
const DECIMAL = /^\d{1,8}$/;

export function parseColor(value: string, location: string): number {
	const text = value.trim();
	const hex = HEX_COLOR.exec(text);
	if (hex) {
		return parseInt(hex[1], 16);
	}
	if (DECIMAL.test(text) && Number(text) <= 0xffffff) {
		return Number(text);
	}
	throw new MessageBuildError(location, `"${value}" is not a color`);
}

export function buildEmbed(input: EmbedInput, location: string): APIEmbed {
	return attempt(location, () => {
		const embed = new EmbedBuilder();
		if (input.title) embed.setTitle(input.title);
		if (input.description) embed.setDescription(input.description);
		if (input.url) embed.setURL(input.url);
		if (input.color) embed.setColor(parseColor(input.color, location));
		if (input.timestamp) {
			const date = new Date(input.timestamp);
			if (Number.isNaN(date.getTime())) {
				throw new MessageBuildError(location, `"${input.timestamp}" is not a valid date`);
			}
			embed.setTimestamp(date);
		}
		if (input.authorName || input.authorUrl || input.authorIconUrl) {
			if (!input.authorName) {
				throw new MessageBuildError(location, 'an author needs a name');
			}
			embed.setAuthor({
				name: input.authorName,
				...(input.authorUrl ? { url: input.authorUrl } : {}),
				...(input.authorIconUrl ? { iconURL: input.authorIconUrl } : {}),
			});
		}
		if (input.footerText) {
			embed.setFooter({
				text: input.footerText,
				...(input.footerIconUrl ? { iconURL: input.footerIconUrl } : {}),
			});
		}
		if (input.imageUrl) embed.setImage(input.imageUrl);
		if (input.thumbnailUrl) embed.setThumbnail(input.thumbnailUrl);
		if (input.fields.length > 0) embed.addFields(input.fields);
		const json = embed.toJSON();
		if (Object.keys(json).length === 0) {
			throw new MessageBuildError(location, 'the embed is empty');
		}
		return json;
	});
}

/** Characters Discord counts towards the 6000 per message limit. */
export function embedLength(embed: APIEmbed): number {
	const fields = (embed.fields ?? []).reduce(
		(total, field) => total + field.name.length + field.value.length,
		0,
	);
	return (
		(embed.title?.length ?? 0) +
		(embed.description?.length ?? 0) +
		(embed.author?.name.length ?? 0) +
		(embed.footer?.text.length ?? 0) +
		fields
	);
}
```

- [ ] **Step 7 : Implémenter `shared/builders/message/build.ts`**

```ts
import type { RawFile } from 'discord.js';
import { parseEmoji } from '../../api/resolvers';
import { isJsonObject, toJson, type JsonObject } from '../../events/json';
import { buildRow } from './components';
import { buildEmbed, embedLength } from './embeds';
import { MessageBuildError } from './errors';
import type { BuiltMessage, FileInput, MessageInput, MessageOptionsInput, PollInput } from './types';

const MAX_CONTENT = 2000;
const MAX_EMBEDS = 10;
const MAX_EMBED_CHARACTERS = 6000;
const MAX_ROWS = 5;
const MAX_STICKERS = 3;
const MAX_POLL_ANSWERS = 10;
const FLAG_SUPPRESS_EMBEDS = 1 << 2;
const FLAG_SUPPRESS_NOTIFICATIONS = 1 << 12;
const POLL_LAYOUT_DEFAULT = 1;

function buildPoll(poll: PollInput): JsonObject {
	if (poll.answers.length === 0 || poll.answers.length > MAX_POLL_ANSWERS) {
		throw new MessageBuildError('Poll', `${poll.answers.length} answers, between 1 and ${MAX_POLL_ANSWERS} required`);
	}
	return {
		question: { text: poll.question },
		answers: poll.answers.map((answer) => {
			const emoji = answer.emoji ? parseEmoji(answer.emoji) : undefined;
			return { poll_media: { text: answer.text, ...(emoji ? { emoji } : {}) } };
		}),
		duration: poll.durationHours,
		allow_multiselect: poll.allowMultiselect,
		layout_type: POLL_LAYOUT_DEFAULT,
	};
}

function buildClassic(input: Extract<MessageInput, { mode: 'classic' }>, body: JsonObject): void {
	if (input.content) {
		if (input.content.length > MAX_CONTENT) {
			throw new MessageBuildError('Content', `${input.content.length} characters, maximum ${MAX_CONTENT}`);
		}
		body.content = input.content;
	}
	if (input.embeds.length > MAX_EMBEDS) {
		throw new MessageBuildError('Embeds', `${input.embeds.length} embeds, maximum ${MAX_EMBEDS}`);
	}
	if (input.embeds.length > 0) {
		const embeds = input.embeds.map((embed, index) => buildEmbed(embed, `Embed ${index + 1}`));
		const characters = embeds.reduce((total, embed) => total + embedLength(embed), 0);
		if (characters > MAX_EMBED_CHARACTERS) {
			throw new MessageBuildError('Embeds', `${characters} characters in total, maximum ${MAX_EMBED_CHARACTERS}`);
		}
		body.embeds = embeds;
	}
	if (input.rows.length > MAX_ROWS) {
		throw new MessageBuildError('Rows', `${input.rows.length} rows, maximum ${MAX_ROWS}`);
	}
	if (input.rows.length > 0) {
		body.components = input.rows.map((row, index) => buildRow(row, `Row ${index + 1}`).toJSON());
	}
	if (input.poll) {
		body.poll = buildPoll(input.poll);
	}
}

export function applyOptions(body: JsonObject, options: MessageOptionsInput): void {
	let flags = typeof body.flags === 'number' ? body.flags : 0;
	if (options.suppressEmbeds) flags |= FLAG_SUPPRESS_EMBEDS;
	if (options.silent) flags |= FLAG_SUPPRESS_NOTIFICATIONS;
	if (flags !== 0) body.flags = flags;
	if (options.tts) body.tts = true;
	if (options.allowedMentions) {
		const mentions = options.allowedMentions;
		// Discord rejects a type both in "parse" and as an explicit list.
		const parse = mentions.parse.filter(
			(kind) =>
				!(kind === 'users' && mentions.users.length > 0) && !(kind === 'roles' && mentions.roles.length > 0),
		);
		body.allowed_mentions = {
			parse,
			users: mentions.users,
			roles: mentions.roles,
			replied_user: mentions.repliedUser,
		};
	}
	if (options.stickerIds.length > MAX_STICKERS) {
		throw new MessageBuildError('Stickers', `${options.stickerIds.length} stickers, maximum ${MAX_STICKERS}`);
	}
	if (options.stickerIds.length > 0) body.sticker_ids = options.stickerIds;
	if (options.nonce) {
		body.nonce = options.nonce;
		body.enforce_nonce = true;
	}
}

function fileName(file: FileInput): string {
	return file.spoiler && !file.name.startsWith('SPOILER_') ? `SPOILER_${file.name}` : file.name;
}

/** Declares the uploaded files in `attachments` (id = index in the multipart request). */
export function attachFiles(body: JsonObject, files: FileInput[]): RawFile[] {
	if (files.length === 0) {
		return [];
	}
	const existing = Array.isArray(body.attachments) ? body.attachments.filter(isJsonObject) : [];
	body.attachments = [
		...existing,
		...files.map((file, index) => ({
			id: index,
			filename: fileName(file),
			...(file.description ? { description: file.description } : {}),
		})),
	];
	return files.map((file) => ({
		name: fileName(file),
		data: file.data,
		...(file.contentType ? { contentType: file.contentType } : {}),
	}));
}

export function buildMessage(input: MessageInput): BuiltMessage {
	const body: JsonObject = {};
	switch (input.mode) {
		case 'classic':
			buildClassic(input, body);
			break;
		case 'json':
			Object.assign(body, toJson(input.payload));
			break;
		case 'componentsV2':
			throw new MessageBuildError('Message', 'Components V2 is not available yet');
	}
	applyOptions(body, input.options);
	const files = attachFiles(body, input.files);
	return { body, files };
}
```

- [ ] **Step 8 : Vérifier que les tests passent**

Run : `npx vitest run test/builders`
Attendu : PASS (components : 8, embeds : 4, build : 5). Si un `toEqual` diffère seulement par un champ que discord.js ajoute ou omet (ex. `inline` d'un field, `emoji.animated`), aligner **l'attendu du test** sur la sortie réelle de discord.js 14.27 et noter l'écart dans le registre — la sortie de discord.js fait foi, c'est elle que Discord reçoit.

- [ ] **Step 9 : Prettier, typecheck, lint, build, commit**

Run : `npx prettier --write shared/builders test/builders && npx tsc --noEmit -p tsconfig.json && npm run lint && npm run build`

```bash
git add shared/builders test/builders
git commit -m "feat: add classic and json message builder with files and options" -m "Co-Authored-By: Claude Opus 5.5 (1M context) <noreply@anthropic.com>"
```

---

### Task 4 : Builder de messages — blocs Components V2

**Files:**
- Create: `shared/builders/message/blocks.ts`
- Modify: `shared/builders/message/build.ts` (branche `componentsV2`)
- Test: `test/builders/blocks.test.ts`

**Interfaces:**
- Consumes (Task 3) : `BlockInput`, `MediaItemInput`, `buildButton`, `buildRow`, `parseColor`, `attempt`, `MessageBuildError`, `applyOptions`, `attachFiles`, `buildMessage`.
- Produces :
  - `buildBlocks(blocks: BlockInput[]): JsonObject[]` — composants V2 top-level (containers ouverts par un bloc `container`, fermés par `endContainer`, le bloc `container` suivant ou la fin de la liste).
  - `countComponents(components: JsonObject[]): number` — tous les composants imbriqués (limite Discord : 40).
  - `FLAG_IS_COMPONENTS_V2 = 1 << 15` exporté par `blocks.ts`.
  - `buildMessage({ mode: 'componentsV2', … })` renvoie `body.components` + `body.flags` incluant `IsComponentsV2`.

- [ ] **Step 1 : Écrire le test en échec `test/builders/blocks.test.ts`**

```ts
import { describe, expect, it } from 'vitest';
import { buildBlocks, countComponents } from '../../shared/builders/message/blocks';
import { buildMessage } from '../../shared/builders/message/build';
import { emptyMessageOptions, type BlockInput } from '../../shared/builders/message/types';

const text = (content: string): BlockInput => ({ type: 'text', content });

describe('buildBlocks', () => {
	it('builds every block type inside a container', () => {
		expect(
			buildBlocks([
				{ type: 'container', accentColor: '#5865F2', spoiler: false },
				text('## New request'),
				{
					type: 'section',
					texts: ['Requested by <@123456789012345678>'],
					accessory: { type: 'thumbnail', url: 'https://cdn.example/avatar.png', description: 'Avatar', spoiler: false },
				},
				{ type: 'mediaGallery', items: [{ url: 'attachment://chart.png', description: 'Chart', spoiler: false }] },
				{ type: 'separator', divider: true, spacing: 'small' },
				{
					type: 'buttons',
					buttons: [
						{ style: 'success', label: 'Yes', customId: 'vote:yes' },
						{ style: 'danger', label: 'No', customId: 'vote:no' },
					],
				},
				{ type: 'file', url: 'attachment://report.pdf', spoiler: false },
			]),
		).toEqual([
			{
				type: 17,
				accent_color: 0x5865f2,
				components: [
					{ type: 10, content: '## New request' },
					{
						type: 9,
						components: [{ type: 10, content: 'Requested by <@123456789012345678>' }],
						accessory: { type: 11, media: { url: 'https://cdn.example/avatar.png' }, description: 'Avatar' },
					},
					{ type: 12, items: [{ media: { url: 'attachment://chart.png' }, description: 'Chart' }] },
					{ type: 14, divider: true, spacing: 1 },
					{
						type: 1,
						components: [
							{ type: 2, style: 3, label: 'Yes', custom_id: 'vote:yes' },
							{ type: 2, style: 4, label: 'No', custom_id: 'vote:no' },
						],
					},
					{ type: 13, file: { url: 'attachment://report.pdf' } },
				],
			},
		]);
	});

	it('keeps the order of top-level blocks and containers', () => {
		const types = buildBlocks([
			text('before'),
			{ type: 'container', spoiler: false },
			text('inside'),
			{ type: 'endContainer' },
			{ type: 'separator', divider: false, spacing: 'large' },
			{ type: 'container', spoiler: true },
			text('second'),
		]).map((component) => component.type);
		expect(types).toEqual([10, 17, 14, 17]);
	});

	it('locates block errors', () => {
		expect(() =>
			buildBlocks([
				{
					type: 'section',
					texts: ['a', 'b', 'c', 'd'],
					accessory: { type: 'thumbnail', url: 'https://x.y/z.png', spoiler: false },
				},
			]),
		).toThrow('Block 1 (Section): 4 texts, between 1 and 3 required');
		expect(() =>
			buildBlocks([
				text('ok'),
				{
					type: 'mediaGallery',
					items: Array.from({ length: 11 }, () => ({ url: 'https://x.y/z.png', spoiler: false })),
				},
			]),
		).toThrow('Block 2 (Media Gallery): 11 items, between 1 and 10 required');
		expect(() => buildBlocks([{ type: 'file', url: 'https://x.y/report.pdf', spoiler: false }])).toThrow(
			'Block 1 (File): use attachment://<file name> of a file uploaded with this message',
		);
		expect(() => buildBlocks([{ type: 'container', spoiler: false }, { type: 'endContainer' }])).toThrow(
			'Block 1 (Container): the container is empty',
		);
		expect(() => buildBlocks([])).toThrow('Blocks: add at least one block');
	});

	it('enforces the 40 components limit', () => {
		expect(() => buildBlocks(Array.from({ length: 41 }, (_, index) => text(String(index))))).toThrow(
			'Blocks: 41 components, maximum 40',
		);
	});

	it('counts nested components', () => {
		expect(
			countComponents([
				{
					type: 17,
					components: [
						{ type: 9, components: [{ type: 10 }], accessory: { type: 11 } },
						{ type: 1, components: [{ type: 2 }, { type: 2 }] },
					],
				},
			]),
		).toBe(7);
	});
});

describe('buildMessage: Components V2', () => {
	it('sets the Components V2 flag together with the other flags', () => {
		const { body, files } = buildMessage({
			mode: 'componentsV2',
			blocks: [text('Hello'), { type: 'file', url: 'attachment://a.txt', spoiler: false }],
			files: [{ name: 'a.txt', data: Buffer.from('a'), spoiler: false }],
			options: { ...emptyMessageOptions(), silent: true },
		});
		expect(body).toEqual({
			components: [
				{ type: 10, content: 'Hello' },
				{ type: 13, file: { url: 'attachment://a.txt' } },
			],
			flags: (1 << 15) | 4096,
			attachments: [{ id: 0, filename: 'a.txt' }],
		});
		expect(files).toHaveLength(1);
	});
});
```

- [ ] **Step 2 : Vérifier que le test échoue**

Run : `npx vitest run test/builders/blocks.test.ts`
Attendu : FAIL — module `blocks` introuvable.

- [ ] **Step 3 : Implémenter `shared/builders/message/blocks.ts`**

```ts
import {
	ActionRowBuilder,
	ContainerBuilder,
	FileBuilder,
	MediaGalleryBuilder,
	MediaGalleryItemBuilder,
	SectionBuilder,
	SeparatorBuilder,
	SeparatorSpacingSize,
	TextDisplayBuilder,
	ThumbnailBuilder,
	type MessageActionRowComponentBuilder,
} from 'discord.js';
import { isJsonObject, toJson, type JsonObject } from '../../events/json';
import { buildButton, buildRow } from './components';
import { parseColor } from './embeds';
import { attempt, MessageBuildError } from './errors';
import type { BlockInput } from './types';

export const FLAG_IS_COMPONENTS_V2 = 1 << 15;

const MAX_COMPONENTS = 40;
const MAX_SECTION_TEXTS = 3;
const MAX_GALLERY_ITEMS = 10;
const ATTACHMENT_URL = 'attachment://';

const BLOCK_LABELS: Readonly<Record<BlockInput['type'], string>> = {
	container: 'Container',
	endContainer: 'End Container',
	text: 'Text',
	section: 'Section',
	mediaGallery: 'Media Gallery',
	separator: 'Separator',
	buttons: 'Buttons',
	select: 'Select',
	file: 'File',
};

type ChildBuilder =
	| TextDisplayBuilder
	| SectionBuilder
	| MediaGalleryBuilder
	| SeparatorBuilder
	| FileBuilder
	| ActionRowBuilder<MessageActionRowComponentBuilder>;

type ChildBlock = Exclude<BlockInput, { type: 'container' } | { type: 'endContainer' }>;

function textDisplay(content: string, location: string): TextDisplayBuilder {
	if (content.trim() === '') {
		throw new MessageBuildError(location, 'the text is empty');
	}
	return new TextDisplayBuilder().setContent(content);
}

function buildChild(block: ChildBlock, location: string): ChildBuilder {
	switch (block.type) {
		case 'text':
			return attempt(location, () => textDisplay(block.content, location));
		case 'section':
			return attempt(location, () => {
				if (block.texts.length === 0 || block.texts.length > MAX_SECTION_TEXTS) {
					throw new MessageBuildError(
						location,
						`${block.texts.length} texts, between 1 and ${MAX_SECTION_TEXTS} required`,
					);
				}
				const section = new SectionBuilder().addTextDisplayComponents(
					block.texts.map((content) => textDisplay(content, location)),
				);
				if (block.accessory.type === 'button') {
					section.setButtonAccessory(buildButton(block.accessory.button, `${location} › Button`));
				} else {
					const thumbnail = new ThumbnailBuilder().setURL(block.accessory.url);
					if (block.accessory.description) thumbnail.setDescription(block.accessory.description);
					if (block.accessory.spoiler) thumbnail.setSpoiler(true);
					section.setThumbnailAccessory(thumbnail);
				}
				return section;
			});
		case 'mediaGallery':
			return attempt(location, () => {
				if (block.items.length === 0 || block.items.length > MAX_GALLERY_ITEMS) {
					throw new MessageBuildError(
						location,
						`${block.items.length} items, between 1 and ${MAX_GALLERY_ITEMS} required`,
					);
				}
				return new MediaGalleryBuilder().addItems(
					block.items.map((item) => {
						const built = new MediaGalleryItemBuilder().setURL(item.url);
						if (item.description) built.setDescription(item.description);
						if (item.spoiler) built.setSpoiler(true);
						return built;
					}),
				);
			});
		case 'separator':
			return attempt(location, () =>
				new SeparatorBuilder()
					.setDivider(block.divider)
					.setSpacing(block.spacing === 'large' ? SeparatorSpacingSize.Large : SeparatorSpacingSize.Small),
			);
		case 'buttons':
			return buildRow({ type: 'buttons', buttons: block.buttons }, location);
		case 'select':
			return buildRow({ type: 'select', select: block.select }, location);
		case 'file':
			return attempt(location, () => {
				if (!block.url.startsWith(ATTACHMENT_URL)) {
					throw new MessageBuildError(
						location,
						'use attachment://<file name> of a file uploaded with this message',
					);
				}
				const file = new FileBuilder().setURL(block.url);
				if (block.spoiler) file.setSpoiler(true);
				return file;
			});
	}
}

function addToContainer(container: ContainerBuilder, child: ChildBuilder): void {
	if (child instanceof TextDisplayBuilder) container.addTextDisplayComponents(child);
	else if (child instanceof SectionBuilder) container.addSectionComponents(child);
	else if (child instanceof MediaGalleryBuilder) container.addMediaGalleryComponents(child);
	else if (child instanceof SeparatorBuilder) container.addSeparatorComponents(child);
	else if (child instanceof FileBuilder) container.addFileComponents(child);
	else container.addActionRowComponents(child);
}

interface OpenContainer {
	builder: ContainerBuilder;
	location: string;
	children: number;
}

/** Every component counts towards Discord's limit of 40, nested ones included. */
export function countComponents(components: JsonObject[]): number {
	return components.reduce((total, component) => {
		const children = Array.isArray(component.components) ? component.components.filter(isJsonObject) : [];
		const accessory = isJsonObject(component.accessory) ? [component.accessory] : [];
		return total + 1 + countComponents([...children, ...accessory]);
	}, 0);
}

export function buildBlocks(blocks: BlockInput[]): JsonObject[] {
	if (blocks.length === 0) {
		throw new MessageBuildError('Blocks', 'add at least one block');
	}
	const topLevel: Array<ChildBuilder | ContainerBuilder> = [];
	let open: OpenContainer | undefined;
	const close = (): void => {
		if (open === undefined) return;
		if (open.children === 0) {
			throw new MessageBuildError(open.location, 'the container is empty');
		}
		topLevel.push(open.builder);
		open = undefined;
	};
	blocks.forEach((block, index) => {
		const location = `Block ${index + 1} (${BLOCK_LABELS[block.type]})`;
		if (block.type === 'container') {
			close();
			const builder = attempt(location, () => {
				const container = new ContainerBuilder();
				if (block.accentColor) container.setAccentColor(parseColor(block.accentColor, location));
				if (block.spoiler) container.setSpoiler(true);
				return container;
			});
			open = { builder, location, children: 0 };
			return;
		}
		if (block.type === 'endContainer') {
			close();
			return;
		}
		const child = buildChild(block, location);
		if (open === undefined) {
			topLevel.push(child);
		} else {
			addToContainer(open.builder, child);
			open.children += 1;
		}
	});
	close();
	const json = topLevel.map((component) => toJson(attempt('Blocks', () => component.toJSON())));
	const count = countComponents(json);
	if (count > MAX_COMPONENTS) {
		throw new MessageBuildError('Blocks', `${count} components, maximum ${MAX_COMPONENTS}`);
	}
	return json;
}
```

- [ ] **Step 4 : Brancher le mode V2 dans `shared/builders/message/build.ts`**

Ajouter l'import :

```ts
import { buildBlocks, FLAG_IS_COMPONENTS_V2 } from './blocks';
```

et remplacer le `case 'componentsV2':` de `buildMessage` par :

```ts
		case 'componentsV2':
			body.components = buildBlocks(input.blocks);
			body.flags = FLAG_IS_COMPONENTS_V2;
			break;
```

- [ ] **Step 5 : Vérifier que les tests passent**

Run : `npx vitest run test/builders`
Attendu : PASS (blocks : 6, plus les tests de la Task 3). Même règle qu'en Task 3 : un écart purement dû à la sortie réelle de discord.js (champ ajouté ou omis) se corrige dans l'attendu du test et se note dans le registre.

- [ ] **Step 6 : Prettier, typecheck, lint, build, commit**

Run : `npx prettier --write shared/builders test/builders && npx tsc --noEmit -p tsconfig.json && npm run lint && npm run build`

```bash
git add shared/builders test/builders
git commit -m "feat: add components v2 block builder" -m "Co-Authored-By: Claude Opus 5.5 (1M context) <noreply@anthropic.com>"
```

---

### Task 5 : Paramètres n8n du builder de messages et lecture des paramètres

**Files:**
- Create: `shared/builders/message/description.ts`, `shared/builders/message/read.ts`, `shared/builders/params.ts`
- Test: `test/builders/read.test.ts`, `test/builders/description.test.ts`

**Interfaces:**
- Consumes (Tasks 3-4) : tous les types de `types.ts`, `MessageBuildError`, `emptyMessageOptions` ; (Phase 1) `parseIdList` (`shared/events/filters.ts`), `objects`, `isJsonObject`, `JsonObject`.
- Produces :
  - `shared/builders/params.ts` : `interface ParameterSource { getNodeParameter(name: string, itemIndex: number, fallback?: unknown): unknown }`, `interface FileSource { binaryFile(itemIndex: number, property: string): Promise<LoadedFile>; downloadFile(url: string): Promise<LoadedFile> }`, `interface LoadedFile { data: Buffer; fileName?: string; mimeType?: string }`, `type BuilderReadContext = ParameterSource & FileSource`, helpers `text`, `integer`, `flag`, `record`, `records`, `withShow(properties, show)`.
  - `messageProperties(show: NonNullable<IDisplayOptions['show']>): INodeProperties[]` — paramètres `messageMode`, `componentsV2`, `content`, `embeds`, `rows`, `poll`, `blocks`, `messageJson`, `files`, `messageOptions`.
  - `buttonFields(prefix?: string): INodeProperties[]`, `selectFields(): INodeProperties[]` (réutilisés en 2b).
  - `readMessageInput(context: BuilderReadContext, itemIndex: number): Promise<MessageInput>`.
  - `readFiles(context, itemIndex, parameter = 'files'): Promise<FileInput[]>`.

- [ ] **Step 1 : Écrire les tests en échec**

`test/builders/read.test.ts` :

```ts
import { describe, expect, it, vi } from 'vitest';
import type { BuilderReadContext } from '../../shared/builders/params';
import { readMessageInput } from '../../shared/builders/message/read';

function context(parameters: Record<string, unknown>): BuilderReadContext {
	return {
		getNodeParameter: (name: string, _itemIndex: number, fallback?: unknown) =>
			name in parameters ? parameters[name] : fallback,
		binaryFile: vi.fn(async (_itemIndex: number, property: string) => ({
			data: Buffer.from(property),
			fileName: 'chart.png',
			mimeType: 'image/png',
		})),
		downloadFile: vi.fn(async () => ({ data: Buffer.from('pdf'), mimeType: 'application/pdf' })),
	};
}

describe('readMessageInput', () => {
	it('reads a classic message', async () => {
		const input = await readMessageInput(
			context({
				messageMode: 'ui',
				componentsV2: false,
				content: 'Vote',
				'embeds.embed': [
					{ title: 'Question', color: '#ff0000', fields: { field: [{ name: 'A', value: 'B', inline: true }] } },
				],
				'rows.row': [
					{
						rowType: 'buttons',
						buttons: { button: [{ style: 'success', label: 'Yes', customId: 'vote:yes', emoji: '👍' }] },
					},
					{
						rowType: 'select',
						selectKind: 'channel',
						selectCustomId: 'where',
						defaultValues: '123456789012345678',
						channelTypes: [0],
					},
				],
				'poll.settings': { question: 'Lunch?', durationHours: 4, allowMultiselect: true, answers: { answer: [{ text: 'Pizza' }] } },
				messageOptions: { silent: true, mentionUsers: '223456789012345678', mentionParse: ['users'] },
			}),
			0,
		);
		expect(input).toEqual({
			mode: 'classic',
			content: 'Vote',
			embeds: [{ title: 'Question', color: '#ff0000', fields: [{ name: 'A', value: 'B', inline: true }] }],
			rows: [
				{ type: 'buttons', buttons: [{ style: 'success', label: 'Yes', customId: 'vote:yes', emoji: '👍', disabled: false }] },
				{
					type: 'select',
					select: {
						kind: 'channel',
						customId: 'where',
						disabled: false,
						options: [],
						defaultValues: ['123456789012345678'],
						channelTypes: [0],
					},
				},
			],
			poll: { question: 'Lunch?', answers: [{ text: 'Pizza' }], durationHours: 4, allowMultiselect: true },
			files: [],
			options: {
				tts: false,
				silent: true,
				suppressEmbeds: false,
				stickerIds: [],
				allowedMentions: { parse: ['users'], users: ['223456789012345678'], roles: [], repliedUser: false },
			},
		});
	});

	it('ignores classic fields left in the parameters of a Components V2 message (Review Focus 5)', async () => {
		const input = await readMessageInput(
			context({
				messageMode: 'ui',
				componentsV2: true,
				content: 'left over',
				'embeds.embed': [{ title: 'left over' }],
				'blocks.block': [
					{ blockType: 'container', accentColor: '#5865F2', spoiler: false },
					{ blockType: 'text', textContent: '## Hello' },
					{
						blockType: 'section',
						sectionText1: 'First',
						sectionText2: 'Second',
						accessoryType: 'thumbnail',
						thumbnailUrl: 'https://x.y/a.png',
					},
					{ blockType: 'separator', divider: true, spacing: 'large' },
					{ blockType: 'mediaGallery', items: { item: [{ url: 'https://x.y/b.png', spoiler: true }] } },
					{ blockType: 'endContainer' },
				],
			}),
			0,
		);
		expect(input).toEqual({
			mode: 'componentsV2',
			blocks: [
				{ type: 'container', accentColor: '#5865F2', spoiler: false },
				{ type: 'text', content: '## Hello' },
				{
					type: 'section',
					texts: ['First', 'Second'],
					accessory: { type: 'thumbnail', url: 'https://x.y/a.png', spoiler: false },
				},
				{ type: 'separator', divider: true, spacing: 'large' },
				{ type: 'mediaGallery', items: [{ url: 'https://x.y/b.png', spoiler: true }] },
				{ type: 'endContainer' },
			],
			files: [],
			options: { tts: false, silent: false, suppressEmbeds: false, stickerIds: [] },
		});
	});

	it('reads a JSON payload given as text or as an object', async () => {
		const fromText = await readMessageInput(context({ messageMode: 'json', messageJson: '{"content":"raw"}' }), 0);
		expect(fromText).toMatchObject({ mode: 'json', payload: { content: 'raw' } });
		const fromObject = await readMessageInput(context({ messageMode: 'json', messageJson: { content: 'obj' } }), 0);
		expect(fromObject).toMatchObject({ mode: 'json', payload: { content: 'obj' } });
		await expect(readMessageInput(context({ messageMode: 'json', messageJson: '{oops' }), 0)).rejects.toThrow(
			/^JSON: /,
		);
	});

	it('loads files from binary properties and URLs', async () => {
		const input = await readMessageInput(
			context({
				messageMode: 'ui',
				content: 'Files',
				'files.file': [
					{ source: 'binary', binaryProperty: 'data', description: 'Chart', spoiler: false },
					{ source: 'url', url: 'https://example.com/docs/report.pdf?x=1', spoiler: true },
					{ source: 'binary', binaryProperty: 'other', fileName: 'renamed.png', spoiler: false },
				],
			}),
			0,
		);
		expect(input.files).toEqual([
			{ name: 'chart.png', data: Buffer.from('data'), contentType: 'image/png', description: 'Chart', spoiler: false },
			{ name: 'report.pdf', data: Buffer.from('pdf'), contentType: 'application/pdf', spoiler: true },
			{ name: 'renamed.png', data: Buffer.from('other'), contentType: 'image/png', spoiler: false },
		]);
	});
});
```

`test/builders/description.test.ts` :

```ts
import type { INodeProperties } from 'n8n-workflow';
import { describe, expect, it } from 'vitest';
import { messageProperties } from '../../shared/builders/message/description';

const show = { resource: ['message'], operation: ['send'] };

describe('messageProperties', () => {
	const properties = messageProperties(show);
	const byName = (name: string): INodeProperties | undefined =>
		properties.find((property) => property.name === name);

	it('declares the builder parameters once', () => {
		expect(properties.map((property) => property.name)).toEqual([
			'messageMode',
			'componentsV2',
			'content',
			'embeds',
			'rows',
			'poll',
			'blocks',
			'messageJson',
			'files',
			'messageOptions',
		]);
	});

	it('shows every parameter only for the given operations', () => {
		for (const property of properties) {
			expect(property.displayOptions?.show).toMatchObject(show);
		}
	});

	it('hides the classic fields in Components V2 mode and the UI fields in JSON mode', () => {
		expect(byName('content')?.displayOptions?.show).toMatchObject({ messageMode: ['ui'], componentsV2: [false] });
		expect(byName('blocks')?.displayOptions?.show).toMatchObject({ messageMode: ['ui'], componentsV2: [true] });
		expect(byName('messageJson')?.displayOptions?.show).toMatchObject({ messageMode: ['json'] });
	});

	it('offers every block type', () => {
		const block = (byName('blocks')?.options ?? [])[0] as { values: INodeProperties[] };
		const blockType = block.values.find((value) => value.name === 'blockType');
		expect((blockType?.options ?? []).map((option) => ('value' in option ? option.value : ''))).toEqual([
			'buttons',
			'container',
			'endContainer',
			'file',
			'mediaGallery',
			'section',
			'select',
			'separator',
			'text',
		]);
	});
});
```

- [ ] **Step 2 : Vérifier que les tests échouent**

Run : `npx vitest run test/builders/read.test.ts test/builders/description.test.ts`
Attendu : FAIL — modules `read`, `description`, `params` introuvables.

- [ ] **Step 3 : Implémenter `shared/builders/params.ts`**

```ts
import type { IDisplayOptions, INodeProperties } from 'n8n-workflow';
import { isJsonObject, objects, type JsonObject } from '../events/json';

export interface ParameterSource {
	getNodeParameter(name: string, itemIndex: number, fallback?: unknown): unknown;
}

export interface LoadedFile {
	data: Buffer;
	fileName?: string;
	mimeType?: string;
}

export interface FileSource {
	binaryFile(itemIndex: number, property: string): Promise<LoadedFile>;
	downloadFile(url: string): Promise<LoadedFile>;
}

export type BuilderReadContext = ParameterSource & FileSource;

/** A non-empty string, untouched (no trimming: whitespace can matter in content). */
export function text(value: unknown): string | undefined {
	return typeof value === 'string' && value.trim() !== '' ? value : undefined;
}

export function integer(value: unknown): number | undefined {
	return typeof value === 'number' && Number.isFinite(value) ? Math.trunc(value) : undefined;
}

export function flag(value: unknown): boolean {
	return value === true;
}

export function record(value: unknown): JsonObject {
	return isJsonObject(value) ? value : {};
}

/** Entries of a fixedCollection: `{ entry: [...] }` → `[...]`. */
export function records(value: unknown, key: string): JsonObject[] {
	return objects(record(value)[key]);
}

/** Adds display conditions (resource / operation…) to every property. */
export function withShow(
	properties: INodeProperties[],
	show: NonNullable<IDisplayOptions['show']>,
): INodeProperties[] {
	return properties.map((property) => ({
		...property,
		displayOptions: {
			...property.displayOptions,
			show: { ...show, ...property.displayOptions?.show },
		},
	}));
}
```

- [ ] **Step 4 : Implémenter `shared/builders/message/description.ts`**

```ts
import { ChannelType } from 'discord.js';
import type { IDisplayOptions, INodeProperties, INodePropertyOptions } from 'n8n-workflow';
import { withShow } from '../params';

const BUTTON_STYLE_OPTIONS: INodePropertyOptions[] = [
	{ name: 'Danger (Red)', value: 'danger' },
	{ name: 'Link', value: 'link' },
	{ name: 'Premium', value: 'premium' },
	{ name: 'Primary (Blurple)', value: 'primary' },
	{ name: 'Secondary (Grey)', value: 'secondary' },
	{ name: 'Success (Green)', value: 'success' },
];

const CHANNEL_TYPE_OPTIONS: INodePropertyOptions[] = [
	{ name: 'Announcement', value: ChannelType.GuildAnnouncement },
	{ name: 'Announcement Thread', value: ChannelType.AnnouncementThread },
	{ name: 'Category', value: ChannelType.GuildCategory },
	{ name: 'Forum', value: ChannelType.GuildForum },
	{ name: 'Media', value: ChannelType.GuildMedia },
	{ name: 'Private Thread', value: ChannelType.PrivateThread },
	{ name: 'Public Thread', value: ChannelType.PublicThread },
	{ name: 'Stage', value: ChannelType.GuildStageVoice },
	{ name: 'Text', value: ChannelType.GuildText },
	{ name: 'Voice', value: ChannelType.GuildVoice },
];

/** Fields of one button; `prefix` keeps names unique when used beside other fields. */
export function buttonFields(prefix = ''): INodeProperties[] {
	const name = (field: string): string => (prefix === '' ? field : `${prefix}${field[0].toUpperCase()}${field.slice(1)}`);
	const style = name('style');
	return [
		{ displayName: 'Style', name: style, type: 'options', options: BUTTON_STYLE_OPTIONS, default: 'primary' },
		{ displayName: 'Label', name: name('label'), type: 'string', default: '' },
		{
			displayName: 'Emoji',
			name: name('emoji'),
			type: 'string',
			default: '',
			description: 'Unicode emoji or custom emoji as <:name:ID>',
		},
		{
			displayName: 'Custom ID',
			name: name('customId'),
			type: 'string',
			default: '',
			description: 'Identifies the click in the Discord Bot Trigger, e.g. vote:yes:{{ $json.id }}',
			displayOptions: { hide: { [style]: ['link', 'premium'] } },
		},
		{
			displayName: 'URL',
			name: name('url'),
			type: 'string',
			default: '',
			displayOptions: { show: { [style]: ['link'] } },
		},
		{
			displayName: 'SKU ID',
			name: name('skuId'),
			type: 'string',
			default: '',
			displayOptions: { show: { [style]: ['premium'] } },
		},
		{
			displayName: 'Disabled',
			name: name('disabled'),
			type: 'boolean',
			default: false,
			description: 'Whether the button is greyed out',
		},
	];
}

export function selectFields(): INodeProperties[] {
	return [
		{
			displayName: 'Select Type',
			name: 'selectKind',
			type: 'options',
			options: [
				{ name: 'Channel', value: 'channel' },
				{ name: 'Mentionable (Users and Roles)', value: 'mentionable' },
				{ name: 'Role', value: 'role' },
				{ name: 'String (Custom Options)', value: 'string' },
				{ name: 'User', value: 'user' },
			],
			default: 'string',
		},
		{ displayName: 'Custom ID', name: 'selectCustomId', type: 'string', default: '' },
		{ displayName: 'Placeholder', name: 'placeholder', type: 'string', default: '' },
		{ displayName: 'Min Values', name: 'minValues', type: 'number', typeOptions: { minValue: 0, maxValue: 25 }, default: 1 },
		{ displayName: 'Max Values', name: 'maxValues', type: 'number', typeOptions: { minValue: 1, maxValue: 25 }, default: 1 },
		{
			displayName: 'Options',
			name: 'options',
			type: 'fixedCollection',
			typeOptions: { multipleValues: true },
			default: {},
			displayOptions: { show: { selectKind: ['string'] } },
			options: [
				{
					displayName: 'Option',
					name: 'option',
					values: [
						{ displayName: 'Label', name: 'label', type: 'string', default: '' },
						{ displayName: 'Value', name: 'value', type: 'string', default: '' },
						{ displayName: 'Description', name: 'description', type: 'string', default: '' },
						{ displayName: 'Emoji', name: 'emoji', type: 'string', default: '' },
						{
							displayName: 'Selected by Default',
							name: 'isDefault',
							type: 'boolean',
							default: false,
							description: 'Whether the option is preselected',
						},
					],
				},
			],
		},
		{
			displayName: 'Default Values',
			name: 'defaultValues',
			type: 'string',
			default: '',
			description: 'Comma-separated IDs selected by default',
			displayOptions: { show: { selectKind: ['user', 'role', 'channel'] } },
		},
		{
			displayName: 'Channel Types',
			name: 'channelTypes',
			type: 'multiOptions',
			options: CHANNEL_TYPE_OPTIONS,
			default: [],
			displayOptions: { show: { selectKind: ['channel'] } },
		},
		{
			displayName: 'Disabled',
			name: 'selectDisabled',
			type: 'boolean',
			default: false,
			description: 'Whether the select is greyed out',
		},
	];
}

const EMBED_FIELDS: INodeProperties[] = [
	{ displayName: 'Title', name: 'title', type: 'string', default: '' },
	{ displayName: 'Description', name: 'description', type: 'string', typeOptions: { rows: 3 }, default: '' },
	{ displayName: 'URL', name: 'url', type: 'string', default: '' },
	{ displayName: 'Color', name: 'color', type: 'color', default: '' },
	{ displayName: 'Timestamp', name: 'timestamp', type: 'dateTime', default: '' },
	{ displayName: 'Author Name', name: 'authorName', type: 'string', default: '' },
	{ displayName: 'Author URL', name: 'authorUrl', type: 'string', default: '' },
	{ displayName: 'Author Icon URL', name: 'authorIconUrl', type: 'string', default: '' },
	{ displayName: 'Footer Text', name: 'footerText', type: 'string', default: '' },
	{ displayName: 'Footer Icon URL', name: 'footerIconUrl', type: 'string', default: '' },
	{
		displayName: 'Image URL',
		name: 'imageUrl',
		type: 'string',
		default: '',
		description: 'URL or attachment://<file name> of a file sent with the message',
	},
	{ displayName: 'Thumbnail URL', name: 'thumbnailUrl', type: 'string', default: '' },
	{
		displayName: 'Fields',
		name: 'fields',
		type: 'fixedCollection',
		typeOptions: { multipleValues: true },
		default: {},
		options: [
			{
				displayName: 'Field',
				name: 'field',
				values: [
					{ displayName: 'Name', name: 'name', type: 'string', default: '' },
					{ displayName: 'Value', name: 'value', type: 'string', default: '' },
					{
						displayName: 'Inline',
						name: 'inline',
						type: 'boolean',
						default: false,
						description: 'Whether the field sits next to the previous inline field',
					},
				],
			},
		],
	},
];

const BLOCK_TYPE_OPTIONS: INodePropertyOptions[] = [
	{ name: 'Buttons', value: 'buttons', description: 'A row of up to 5 buttons' },
	{ name: 'Container', value: 'container', description: 'Starts a box grouping the next blocks' },
	{ name: 'End Container', value: 'endContainer', description: 'Closes the current container' },
	{ name: 'File', value: 'file', description: 'A file sent with this message' },
	{ name: 'Media Gallery', value: 'mediaGallery', description: 'Up to 10 images or videos' },
	{ name: 'Section', value: 'section', description: 'Up to 3 texts with a button or thumbnail on the side' },
	{ name: 'Select', value: 'select', description: 'A select menu' },
	{ name: 'Separator', value: 'separator', description: 'Space or a divider line' },
	{ name: 'Text', value: 'text', description: 'Markdown text' },
];

function onlyFor(types: string[], properties: INodeProperties[]): INodeProperties[] {
	return properties.map((property) => ({
		...property,
		displayOptions: {
			...property.displayOptions,
			show: { blockType: types, ...property.displayOptions?.show },
		},
	}));
}

const BLOCK_FIELDS: INodeProperties[] = [
	{ displayName: 'Block Type', name: 'blockType', type: 'options', options: BLOCK_TYPE_OPTIONS, default: 'text' },
	...onlyFor(['container'], [
		{ displayName: 'Accent Color', name: 'accentColor', type: 'color', default: '' },
		{ displayName: 'Spoiler', name: 'spoiler', type: 'boolean', default: false, description: 'Whether the container is blurred until clicked' },
	]),
	...onlyFor(['text'], [
		{ displayName: 'Text', name: 'textContent', type: 'string', typeOptions: { rows: 3 }, default: '', description: 'Markdown, including # headings and -# subtext' },
	]),
	...onlyFor(['section'], [
		{ displayName: 'Text 1', name: 'sectionText1', type: 'string', typeOptions: { rows: 2 }, default: '' },
		{ displayName: 'Text 2', name: 'sectionText2', type: 'string', typeOptions: { rows: 2 }, default: '' },
		{ displayName: 'Text 3', name: 'sectionText3', type: 'string', typeOptions: { rows: 2 }, default: '' },
		{
			displayName: 'Accessory',
			name: 'accessoryType',
			type: 'options',
			options: [
				{ name: 'Button', value: 'button' },
				{ name: 'Thumbnail', value: 'thumbnail' },
			],
			default: 'thumbnail',
		},
		...buttonFields('accessory').map((property) => ({
			...property,
			displayOptions: { ...property.displayOptions, show: { accessoryType: ['button'], ...property.displayOptions?.show } },
		})),
		{ displayName: 'Thumbnail URL', name: 'thumbnailUrl', type: 'string', default: '', displayOptions: { show: { accessoryType: ['thumbnail'] } } },
		{ displayName: 'Thumbnail Description', name: 'thumbnailDescription', type: 'string', default: '', displayOptions: { show: { accessoryType: ['thumbnail'] } } },
		{ displayName: 'Thumbnail Spoiler', name: 'thumbnailSpoiler', type: 'boolean', default: false, description: 'Whether the thumbnail is blurred until clicked', displayOptions: { show: { accessoryType: ['thumbnail'] } } },
	]),
	...onlyFor(['mediaGallery'], [
		{
			displayName: 'Items',
			name: 'items',
			type: 'fixedCollection',
			typeOptions: { multipleValues: true },
			default: {},
			options: [
				{
					displayName: 'Item',
					name: 'item',
					values: [
						{ displayName: 'URL', name: 'url', type: 'string', default: '', description: 'URL or attachment://<file name>' },
						{ displayName: 'Description', name: 'description', type: 'string', default: '' },
						{ displayName: 'Spoiler', name: 'spoiler', type: 'boolean', default: false, description: 'Whether the media is blurred until clicked' },
					],
				},
			],
		},
	]),
	...onlyFor(['separator'], [
		{ displayName: 'Show Divider', name: 'divider', type: 'boolean', default: true, description: 'Whether a line is drawn' },
		{
			displayName: 'Spacing',
			name: 'spacing',
			type: 'options',
			options: [
				{ name: 'Large', value: 'large' },
				{ name: 'Small', value: 'small' },
			],
			default: 'small',
		},
	]),
	...onlyFor(['buttons'], [
		{
			displayName: 'Buttons',
			name: 'buttons',
			type: 'fixedCollection',
			typeOptions: { multipleValues: true },
			default: {},
			options: [{ displayName: 'Button', name: 'button', values: buttonFields() }],
		},
	]),
	...onlyFor(['select'], selectFields()),
	...onlyFor(['file'], [
		{ displayName: 'File Name', name: 'fileUrl', type: 'string', default: 'attachment://', description: 'attachment://<file name> of a file in Files' },
		{ displayName: 'Spoiler', name: 'fileSpoiler', type: 'boolean', default: false, description: 'Whether the file is blurred until clicked' },
	]),
];

const ROW_FIELDS: INodeProperties[] = [
	{
		displayName: 'Row Type',
		name: 'rowType',
		type: 'options',
		options: [
			{ name: 'Buttons', value: 'buttons' },
			{ name: 'Select Menu', value: 'select' },
		],
		default: 'buttons',
	},
	{
		displayName: 'Buttons',
		name: 'buttons',
		type: 'fixedCollection',
		typeOptions: { multipleValues: true },
		default: {},
		displayOptions: { show: { rowType: ['buttons'] } },
		options: [{ displayName: 'Button', name: 'button', values: buttonFields() }],
	},
	...selectFields().map((property) => ({
		...property,
		displayOptions: { ...property.displayOptions, show: { rowType: ['select'], ...property.displayOptions?.show } },
	})),
];

const OPTION_FIELDS: INodeProperties[] = [
	{
		displayName: 'Allowed Mention Types',
		name: 'mentionParse',
		type: 'multiOptions',
		options: [
			{ name: 'Everyone and Here', value: 'everyone' },
			{ name: 'Roles', value: 'roles' },
			{ name: 'Users', value: 'users' },
		],
		default: ['users', 'roles', 'everyone'],
		description: 'Mentions in the content that notify people',
	},
	{ displayName: 'Allowed Role IDs', name: 'mentionRoles', type: 'string', default: '', description: 'Comma-separated roles that may be notified' },
	{ displayName: 'Allowed User IDs', name: 'mentionUsers', type: 'string', default: '', description: 'Comma-separated users that may be notified' },
	{ displayName: 'Nonce', name: 'nonce', type: 'string', default: '', description: 'Unique value that prevents sending the same message twice' },
	{ displayName: 'Notify Replied User', name: 'mentionRepliedUser', type: 'boolean', default: true, description: 'Whether the author of the replied message is notified' },
	{ displayName: 'Silent', name: 'silent', type: 'boolean', default: false, description: 'Whether to send without push and desktop notifications' },
	{ displayName: 'Sticker IDs', name: 'stickerIds', type: 'string', default: '', description: 'Up to 3 comma-separated sticker IDs' },
	{ displayName: 'Suppress Embeds', name: 'suppressEmbeds', type: 'boolean', default: false, description: 'Whether link previews are hidden' },
	{ displayName: 'Text to Speech', name: 'tts', type: 'boolean', default: false, description: 'Whether the message is read aloud' },
];

const UI_CLASSIC = { messageMode: ['ui'], componentsV2: [false] };
const UI_V2 = { messageMode: ['ui'], componentsV2: [true] };

export function messageProperties(show: NonNullable<IDisplayOptions['show']>): INodeProperties[] {
	return withShow(
		[
			{
				displayName: 'Message Mode',
				name: 'messageMode',
				type: 'options',
				noDataExpression: true,
				options: [
					{ name: 'Build in the Editor', value: 'ui' },
					{ name: 'JSON', value: 'json', description: 'Raw Discord message payload (e.g. from discord.builders)' },
				],
				default: 'ui',
			},
			{
				displayName: 'Components V2',
				name: 'componentsV2',
				type: 'boolean',
				noDataExpression: true,
				default: false,
				description: 'Whether to build the message from layout blocks (containers, sections, galleries) instead of content and embeds',
				displayOptions: { show: { messageMode: ['ui'] } },
			},
			{ displayName: 'Content', name: 'content', type: 'string', typeOptions: { rows: 4 }, default: '', displayOptions: { show: UI_CLASSIC } },
			{
				displayName: 'Embeds',
				name: 'embeds',
				type: 'fixedCollection',
				typeOptions: { multipleValues: true },
				placeholder: 'Add Embed',
				default: {},
				displayOptions: { show: UI_CLASSIC },
				options: [{ displayName: 'Embed', name: 'embed', values: EMBED_FIELDS }],
			},
			{
				displayName: 'Rows',
				name: 'rows',
				type: 'fixedCollection',
				typeOptions: { multipleValues: true },
				placeholder: 'Add Row',
				default: {},
				displayOptions: { show: UI_CLASSIC },
				options: [{ displayName: 'Row', name: 'row', values: ROW_FIELDS }],
			},
			{
				displayName: 'Poll',
				name: 'poll',
				type: 'fixedCollection',
				placeholder: 'Add Poll',
				default: {},
				displayOptions: { show: UI_CLASSIC },
				options: [
					{
						displayName: 'Settings',
						name: 'settings',
						values: [
							{ displayName: 'Question', name: 'question', type: 'string', default: '' },
							{
								displayName: 'Answers',
								name: 'answers',
								type: 'fixedCollection',
								typeOptions: { multipleValues: true },
								default: {},
								options: [
									{
										displayName: 'Answer',
										name: 'answer',
										values: [
											{ displayName: 'Text', name: 'text', type: 'string', default: '' },
											{ displayName: 'Emoji', name: 'emoji', type: 'string', default: '' },
										],
									},
								],
							},
							{ displayName: 'Duration (Hours)', name: 'durationHours', type: 'number', typeOptions: { minValue: 1, maxValue: 768 }, default: 24 },
							{ displayName: 'Allow Multiple Answers', name: 'allowMultiselect', type: 'boolean', default: false, description: 'Whether voters may pick several answers' },
						],
					},
				],
			},
			{
				displayName: 'Blocks',
				name: 'blocks',
				type: 'fixedCollection',
				typeOptions: { multipleValues: true, sortable: true },
				placeholder: 'Add Block',
				default: {},
				displayOptions: { show: UI_V2 },
				options: [{ displayName: 'Block', name: 'block', values: BLOCK_FIELDS }],
			},
			{
				displayName: 'Message JSON',
				name: 'messageJson',
				type: 'json',
				default: '{\n  "content": "Hello from n8n"\n}',
				displayOptions: { show: { messageMode: ['json'] } },
			},
			{
				displayName: 'Files',
				name: 'files',
				type: 'fixedCollection',
				typeOptions: { multipleValues: true },
				placeholder: 'Add File',
				default: {},
				options: [
					{
						displayName: 'File',
						name: 'file',
						values: [
							{
								displayName: 'Source',
								name: 'source',
								type: 'options',
								options: [
									{ name: 'Binary Property', value: 'binary' },
									{ name: 'URL', value: 'url' },
								],
								default: 'binary',
							},
							{ displayName: 'Binary Property', name: 'binaryProperty', type: 'string', default: 'data', displayOptions: { show: { source: ['binary'] } } },
							{ displayName: 'URL', name: 'url', type: 'string', default: '', displayOptions: { show: { source: ['url'] } } },
							{ displayName: 'File Name', name: 'fileName', type: 'string', default: '', description: 'Name used for attachment://<file name>; defaults to the original name' },
							{ displayName: 'Description', name: 'description', type: 'string', default: '', description: 'Alt text shown to screen readers' },
							{ displayName: 'Spoiler', name: 'spoiler', type: 'boolean', default: false, description: 'Whether the file is blurred until clicked' },
						],
					},
				],
			},
			{
				displayName: 'Message Options',
				name: 'messageOptions',
				type: 'collection',
				placeholder: 'Add Option',
				default: {},
				options: OPTION_FIELDS,
			},
		],
		show,
	);
}
```


- [ ] **Step 5 : Implémenter `shared/builders/message/read.ts`**

```ts
import { parseIdList } from '../../events/filters';
import { isJsonObject, objects, type JsonObject } from '../../events/json';
import { flag, integer, record, records, text, type BuilderReadContext } from '../params';
import { MessageBuildError } from './errors';
import {
	type BlockInput,
	type ButtonInput,
	type ButtonStyleName,
	type EmbedInput,
	type FileInput,
	type MentionKind,
	type MessageInput,
	type MessageOptionsInput,
	type RowInput,
	type SelectInput,
	type SelectKind,
} from './types';

const BUTTON_STYLES: readonly ButtonStyleName[] = ['primary', 'secondary', 'success', 'danger', 'link', 'premium'];
const SELECT_KINDS: readonly SelectKind[] = ['string', 'user', 'role', 'mentionable', 'channel'];
const MENTION_KINDS: readonly MentionKind[] = ['users', 'roles', 'everyone'];

function pick<T extends string>(allowed: readonly T[], value: unknown, fallback: T): T {
	return allowed.find((candidate) => candidate === value) ?? fallback;
}

function numbers(value: unknown): number[] {
	return Array.isArray(value) ? value.filter((entry): entry is number => typeof entry === 'number') : [];
}

/** Removes undefined values so results compare cleanly and serialize compactly. */
function compact<T extends object>(value: T): T {
	return Object.fromEntries(Object.entries(value).filter(([, entry]) => entry !== undefined)) as T;
}

export function readButton(entry: JsonObject, prefix = ''): ButtonInput {
	const key = (field: string): string => (prefix === '' ? field : `${prefix}${field[0].toUpperCase()}${field.slice(1)}`);
	return compact({
		style: pick(BUTTON_STYLES, entry[key('style')], 'primary'),
		label: text(entry[key('label')]),
		emoji: text(entry[key('emoji')]),
		customId: text(entry[key('customId')]),
		url: text(entry[key('url')]),
		skuId: text(entry[key('skuId')]),
		disabled: flag(entry[key('disabled')]),
	});
}

export function readSelect(entry: JsonObject): SelectInput {
	return compact({
		kind: pick(SELECT_KINDS, entry.selectKind, 'string'),
		customId: text(entry.selectCustomId) ?? '',
		placeholder: text(entry.placeholder),
		minValues: integer(entry.minValues),
		maxValues: integer(entry.maxValues),
		disabled: flag(entry.selectDisabled),
		options: records(entry.options, 'option').map((option) =>
			compact({
				label: text(option.label) ?? '',
				value: text(option.value) ?? '',
				description: text(option.description),
				emoji: text(option.emoji),
				isDefault: flag(option.isDefault) || undefined,
			}),
		),
		defaultValues: parseIdList(entry.defaultValues),
		channelTypes: numbers(entry.channelTypes),
	});
}

function readEmbed(entry: JsonObject): EmbedInput {
	return compact({
		title: text(entry.title),
		description: text(entry.description),
		url: text(entry.url),
		color: text(entry.color),
		timestamp: text(entry.timestamp),
		authorName: text(entry.authorName),
		authorUrl: text(entry.authorUrl),
		authorIconUrl: text(entry.authorIconUrl),
		footerText: text(entry.footerText),
		footerIconUrl: text(entry.footerIconUrl),
		imageUrl: text(entry.imageUrl),
		thumbnailUrl: text(entry.thumbnailUrl),
		fields: records(entry.fields, 'field').map((field) => ({
			name: text(field.name) ?? '',
			value: text(field.value) ?? '',
			inline: flag(field.inline),
		})),
	});
}

function readRow(entry: JsonObject): RowInput {
	return entry.rowType === 'select'
		? { type: 'select', select: readSelect(entry) }
		: { type: 'buttons', buttons: records(entry.buttons, 'button').map((button) => readButton(button)) };
}

function readBlock(entry: JsonObject): BlockInput {
	switch (entry.blockType) {
		case 'container':
			return compact({ type: 'container' as const, accentColor: text(entry.accentColor), spoiler: flag(entry.spoiler) });
		case 'endContainer':
			return { type: 'endContainer' };
		case 'section': {
			const texts = [entry.sectionText1, entry.sectionText2, entry.sectionText3]
				.map((value) => text(value))
				.filter((value): value is string => value !== undefined);
			return {
				type: 'section',
				texts,
				accessory:
					entry.accessoryType === 'button'
						? { type: 'button', button: readButton(entry, 'accessory') }
						: compact({
								type: 'thumbnail' as const,
								url: text(entry.thumbnailUrl) ?? '',
								description: text(entry.thumbnailDescription),
								spoiler: flag(entry.thumbnailSpoiler),
							}),
			};
		}
		case 'mediaGallery':
			return {
				type: 'mediaGallery',
				items: records(entry.items, 'item').map((item) =>
					compact({ url: text(item.url) ?? '', description: text(item.description), spoiler: flag(item.spoiler) }),
				),
			};
		case 'separator':
			return { type: 'separator', divider: entry.divider !== false, spacing: entry.spacing === 'large' ? 'large' : 'small' };
		case 'buttons':
			return { type: 'buttons', buttons: records(entry.buttons, 'button').map((button) => readButton(button)) };
		case 'select':
			return { type: 'select', select: readSelect(entry) };
		case 'file':
			return { type: 'file', url: text(entry.fileUrl) ?? '', spoiler: flag(entry.fileSpoiler) };
		default:
			return { type: 'text', content: text(entry.textContent) ?? '' };
	}
}

function readOptions(raw: JsonObject): MessageOptionsInput {
	const options: MessageOptionsInput = {
		tts: flag(raw.tts),
		silent: flag(raw.silent),
		suppressEmbeds: flag(raw.suppressEmbeds),
		stickerIds: parseIdList(raw.stickerIds),
	};
	const nonce = text(raw.nonce);
	if (nonce) options.nonce = nonce;
	const mentionKeys = ['mentionParse', 'mentionUsers', 'mentionRoles', 'mentionRepliedUser'];
	if (mentionKeys.some((key) => key in raw)) {
		const parse = Array.isArray(raw.mentionParse)
			? raw.mentionParse.map((kind) => pick(MENTION_KINDS, kind, 'users')).filter((kind, index, all) => all.indexOf(kind) === index)
			: [...MENTION_KINDS];
		options.allowedMentions = {
			parse,
			users: parseIdList(raw.mentionUsers),
			roles: parseIdList(raw.mentionRoles),
			repliedUser: raw.mentionRepliedUser === true,
		};
	}
	return options;
}

function fileNameFromUrl(url: string): string | undefined {
	const last = url.split('?')[0].split('#')[0].split('/').pop();
	return last === undefined || last === '' ? undefined : decodeURIComponent(last);
}

export async function readFiles(
	context: BuilderReadContext,
	itemIndex: number,
	parameter = 'files',
): Promise<FileInput[]> {
	const entries = records(context.getNodeParameter(parameter, itemIndex, {}), 'file');
	const files: FileInput[] = [];
	for (const [index, entry] of entries.entries()) {
		const loaded =
			entry.source === 'url'
				? await context.downloadFile(text(entry.url) ?? '')
				: await context.binaryFile(itemIndex, text(entry.binaryProperty) ?? 'data');
		const fallbackName = entry.source === 'url' ? fileNameFromUrl(text(entry.url) ?? '') : loaded.fileName;
		files.push(
			compact({
				name: text(entry.fileName) ?? fallbackName ?? `file_${index + 1}`,
				data: loaded.data,
				contentType: loaded.mimeType,
				description: text(entry.description),
				spoiler: flag(entry.spoiler),
			}),
		);
	}
	return files;
}

function readJsonPayload(raw: unknown): JsonObject {
	if (isJsonObject(raw)) {
		return raw;
	}
	if (typeof raw === 'string') {
		let parsed: unknown;
		let failure: string | undefined;
		try {
			parsed = JSON.parse(raw);
		} catch (error) {
			failure = error instanceof Error ? error.message : String(error);
		}
		if (failure !== undefined) {
			throw new MessageBuildError('JSON', failure);
		}
		if (isJsonObject(parsed)) {
			return parsed;
		}
	}
	throw new MessageBuildError('JSON', 'the message must be a JSON object');
}

export async function readMessageInput(context: BuilderReadContext, itemIndex: number): Promise<MessageInput> {
	const get = (name: string, fallback: unknown): unknown => context.getNodeParameter(name, itemIndex, fallback);
	const files = await readFiles(context, itemIndex);
	const options = readOptions(record(get('messageOptions', {})));
	if (get('messageMode', 'ui') === 'json') {
		return { mode: 'json', payload: readJsonPayload(get('messageJson', '{}')), files, options };
	}
	if (get('componentsV2', false) === true) {
		// Content / embeds / rows may still hold values from before the switch: Discord forbids them in V2.
		return { mode: 'componentsV2', blocks: objects(get('blocks.block', [])).map(readBlock), files, options };
	}
	const pollSettings = record(get('poll.settings', {}));
	const question = text(pollSettings.question);
	return compact({
		mode: 'classic' as const,
		content: text(get('content', '')),
		embeds: objects(get('embeds.embed', [])).map(readEmbed),
		rows: objects(get('rows.row', [])).map(readRow),
		poll: question
			? {
					question,
					answers: records(pollSettings.answers, 'answer').map((answer) =>
						compact({ text: text(answer.text) ?? '', emoji: text(answer.emoji) }),
					),
					durationHours: integer(pollSettings.durationHours) ?? 24,
					allowMultiselect: flag(pollSettings.allowMultiselect),
				}
			: undefined,
		files,
		options,
	});
}
```


- [ ] **Step 6 : Vérifier que les tests passent**

Run : `npx vitest run test/builders`
Attendu : PASS (read : 4, description : 4, plus les précédents). Le test « reads a classic message » attend `isDefault` absent des options sans défaut et `disabled: false` sur les boutons et selects (voir `compact`).

- [ ] **Step 7 : Prettier, typecheck, lint, build, commit**

Run : `npx prettier --write shared/builders test/builders && npx tsc --noEmit -p tsconfig.json && npm run lint && npm run build`

```bash
git add shared/builders test/builders
git commit -m "feat: add message builder parameters and parameter reader" -m "Co-Authored-By: Claude Opus 5.5 (1M context) <noreply@anthropic.com>"
```

---

### Task 6 : Builder de modals

**Files:**
- Create: `shared/builders/modal/types.ts`, `shared/builders/modal/build.ts`, `shared/builders/modal/description.ts`, `shared/builders/modal/read.ts`
- Test: `test/builders/modal.test.ts`

**Interfaces:**
- Consumes (Tasks 3, 5) : `attempt`, `MessageBuildError`, `withShow`, `text`, `integer`, `flag`, `record`, `records`, `BuilderReadContext` ; (Phase 1) `parseIdList`, `objects`, `isJsonObject`, `toJson`, `JsonObject`.
- Produces :
  - `type ModalFieldKind = 'shortText' | 'paragraph' | 'stringSelect' | 'userSelect' | 'roleSelect' | 'mentionableSelect' | 'channelSelect' | 'fileUpload' | 'radioGroup' | 'checkboxGroup' | 'checkbox' | 'textDisplay'`
  - `interface ModalChoiceInput { label: string; value: string; description?: string; isDefault?: boolean }`
  - `interface ModalFieldInput { kind; label?; description?; customId?; required: boolean; placeholder?; minLength?; maxLength?; value?; minValues?; maxValues?; choices: ModalChoiceInput[]; channelTypes: number[]; content?; checked?: boolean }`
  - `interface ModalInput { title: string; customId: string; fields: ModalFieldInput[] }`
  - `buildModal(input: ModalInput): JsonObject` (body API d'un modal : `title`, `custom_id`, `components`)
  - `modalProperties(show): INodeProperties[]` — paramètres `modalMode`, `modalTitle`, `modalCustomId`, `modalFields`, `modalJson`
  - `readModal(context: BuilderReadContext, itemIndex: number): JsonObject` (UI → `buildModal`, JSON → objet validé)

- [ ] **Step 1 : Écrire le test en échec `test/builders/modal.test.ts`**

```ts
import { describe, expect, it } from 'vitest';
import { buildModal } from '../../shared/builders/modal/build';
import { readModal } from '../../shared/builders/modal/read';
import type { ModalFieldInput } from '../../shared/builders/modal/types';
import type { BuilderReadContext } from '../../shared/builders/params';

const field = (overrides: Partial<ModalFieldInput>): ModalFieldInput => ({
	kind: 'shortText',
	required: true,
	choices: [],
	channelTypes: [],
	...overrides,
});

describe('buildModal', () => {
	it('wraps inputs in labels and keeps text displays', () => {
		expect(
			buildModal({
				title: 'Report a bug',
				customId: 'bug-report',
				fields: [
					field({ kind: 'textDisplay', content: 'Please describe the bug' }),
					field({ label: 'Title', customId: 'title', placeholder: 'Short title', minLength: 5, maxLength: 80 }),
					field({ kind: 'paragraph', label: 'Steps', description: 'How to reproduce', customId: 'steps', required: false }),
				],
			}),
		).toEqual({
			title: 'Report a bug',
			custom_id: 'bug-report',
			components: [
				{ type: 10, content: 'Please describe the bug' },
				{
					type: 18,
					label: 'Title',
					component: { type: 4, custom_id: 'title', style: 1, required: true, placeholder: 'Short title', min_length: 5, max_length: 80 },
				},
				{
					type: 18,
					label: 'Steps',
					description: 'How to reproduce',
					component: { type: 4, custom_id: 'steps', style: 2, required: false },
				},
			],
		});
	});

	it('builds every choice field', () => {
		const choices = [
			{ label: 'Low', value: 'low' },
			{ label: 'High', value: 'high', description: 'Urgent', isDefault: true },
		];
		const components = buildModal({
			title: 'Triage',
			customId: 'triage',
			fields: [
				field({ kind: 'stringSelect', label: 'Priority', customId: 'priority', choices }),
				field({ kind: 'radioGroup', label: 'Impact', customId: 'impact', choices }),
				field({ kind: 'checkboxGroup', label: 'Areas', customId: 'areas', choices, minValues: 1, maxValues: 2 }),
				field({ kind: 'checkbox', label: 'Confirm', customId: 'confirm', checked: true }),
				field({ kind: 'fileUpload', label: 'Logs', customId: 'logs', minValues: 1, maxValues: 3 }),
			],
		}).components as Array<{ component: { type: number } }>;
		expect(components.map((label) => label.component.type)).toEqual([3, 21, 22, 23, 19]);
		expect(components[1].component).toEqual({
			type: 21,
			custom_id: 'impact',
			required: true,
			options: [
				{ label: 'Low', value: 'low' },
				{ label: 'High', value: 'high', description: 'Urgent', default: true },
			],
		});
	});

	it('builds the entity selects', () => {
		const components = buildModal({
			title: 'Assign',
			customId: 'assign',
			fields: [
				field({ kind: 'userSelect', label: 'User', customId: 'user' }),
				field({ kind: 'roleSelect', label: 'Role', customId: 'role' }),
				field({ kind: 'mentionableSelect', label: 'Who', customId: 'who' }),
				field({ kind: 'channelSelect', label: 'Channel', customId: 'channel', channelTypes: [0] }),
			],
		}).components as Array<{ component: { type: number; channel_types?: number[] } }>;
		expect(components.map((label) => label.component.type)).toEqual([5, 6, 7, 8]);
		expect(components[3].component.channel_types).toEqual([0]);
	});

	it('locates modal errors', () => {
		expect(() => buildModal({ title: 'x', customId: 'm', fields: [] })).toThrow('Modal: add at least one field');
		expect(() =>
			buildModal({ title: 'x', customId: 'm', fields: Array.from({ length: 6 }, (_, index) => field({ label: 'L', customId: `f${index}` })) }),
		).toThrow('Modal: 6 fields, maximum 5');
		expect(() => buildModal({ title: 'x', customId: 'm', fields: [field({ customId: 'a' })] })).toThrow(
			'Field 1 (Short Text): a label is required',
		);
		expect(() => buildModal({ title: 'x', customId: 'm', fields: [field({ kind: 'stringSelect', label: 'Pick', customId: 'p' })] })).toThrow(
			'Field 1 (String Select): add at least one choice',
		);
	});
});

describe('readModal', () => {
	const context = (parameters: Record<string, unknown>): BuilderReadContext => ({
		getNodeParameter: (name: string, _itemIndex: number, fallback?: unknown) =>
			name in parameters ? parameters[name] : fallback,
		binaryFile: async () => ({ data: Buffer.from('') }),
		downloadFile: async () => ({ data: Buffer.from('') }),
	});

	it('builds the modal described in the editor', () => {
		const modal = readModal(
			context({
				modalMode: 'ui',
				modalTitle: 'Feedback',
				modalCustomId: 'feedback',
				'modalFields.field': [
					{ kind: 'radioGroup', label: 'Rating', customId: 'rating', required: true, choices: { choice: [{ label: 'Good', value: 'good' }] } },
				],
			}),
			0,
		);
		expect(modal).toMatchObject({ title: 'Feedback', custom_id: 'feedback', components: [{ type: 18, label: 'Rating' }] });
	});

	it('accepts a JSON modal', () => {
		expect(readModal(context({ modalMode: 'json', modalJson: '{"title":"T","custom_id":"c","components":[]}' }), 0)).toEqual({
			title: 'T',
			custom_id: 'c',
			components: [],
		});
		expect(() => readModal(context({ modalMode: 'json', modalJson: '[]' }), 0)).toThrow('Modal JSON: the modal must be a JSON object');
	});
});
```

- [ ] **Step 2 : Vérifier que le test échoue**

Run : `npx vitest run test/builders/modal.test.ts`
Attendu : FAIL — modules `shared/builders/modal/*` introuvables.

- [ ] **Step 3 : Implémenter `shared/builders/modal/types.ts`**

```ts
export type ModalFieldKind =
	| 'shortText'
	| 'paragraph'
	| 'stringSelect'
	| 'userSelect'
	| 'roleSelect'
	| 'mentionableSelect'
	| 'channelSelect'
	| 'fileUpload'
	| 'radioGroup'
	| 'checkboxGroup'
	| 'checkbox'
	| 'textDisplay';

export interface ModalChoiceInput {
	label: string;
	value: string;
	description?: string;
	isDefault?: boolean;
}

export interface ModalFieldInput {
	kind: ModalFieldKind;
	label?: string;
	description?: string;
	customId?: string;
	required: boolean;
	placeholder?: string;
	minLength?: number;
	maxLength?: number;
	/** Pre-filled text of a text input. */
	value?: string;
	minValues?: number;
	maxValues?: number;
	choices: ModalChoiceInput[];
	channelTypes: number[];
	/** Text Display content. */
	content?: string;
	/** Checkbox ticked by default. */
	checked?: boolean;
}

export interface ModalInput {
	title: string;
	customId: string;
	fields: ModalFieldInput[];
}

export const MODAL_FIELD_LABELS: Readonly<Record<ModalFieldKind, string>> = {
	shortText: 'Short Text',
	paragraph: 'Paragraph',
	stringSelect: 'String Select',
	userSelect: 'User Select',
	roleSelect: 'Role Select',
	mentionableSelect: 'Mentionable Select',
	channelSelect: 'Channel Select',
	fileUpload: 'File Upload',
	radioGroup: 'Radio Group',
	checkboxGroup: 'Checkbox Group',
	checkbox: 'Checkbox',
	textDisplay: 'Text Display',
};
```

- [ ] **Step 4 : Implémenter `shared/builders/modal/build.ts`**

```ts
import {
	ChannelSelectMenuBuilder,
	CheckboxBuilder,
	CheckboxGroupBuilder,
	CheckboxGroupOptionBuilder,
	FileUploadBuilder,
	LabelBuilder,
	MentionableSelectMenuBuilder,
	ModalBuilder,
	RadioGroupBuilder,
	RadioGroupOptionBuilder,
	RoleSelectMenuBuilder,
	StringSelectMenuBuilder,
	StringSelectMenuOptionBuilder,
	TextDisplayBuilder,
	TextInputBuilder,
	TextInputStyle,
	UserSelectMenuBuilder,
} from 'discord.js';
import { toJson, type JsonObject } from '../../events/json';
import { attempt, MessageBuildError } from '../message/errors';
import { MODAL_FIELD_LABELS, type ModalChoiceInput, type ModalFieldInput, type ModalInput } from './types';

const MAX_FIELDS = 5;

function required(value: string | undefined, location: string, message: string): string {
	if (value === undefined || value.trim() === '') {
		throw new MessageBuildError(location, message);
	}
	return value.trim();
}

function requireChoices(field: ModalFieldInput, location: string): ModalChoiceInput[] {
	if (field.choices.length === 0) {
		throw new MessageBuildError(location, 'add at least one choice');
	}
	return field.choices;
}

function textInput(field: ModalFieldInput, customId: string): TextInputBuilder {
	const input = new TextInputBuilder()
		.setCustomId(customId)
		.setStyle(field.kind === 'paragraph' ? TextInputStyle.Paragraph : TextInputStyle.Short)
		.setRequired(field.required);
	if (field.placeholder) input.setPlaceholder(field.placeholder);
	if (field.minLength !== undefined) input.setMinLength(field.minLength);
	if (field.maxLength !== undefined) input.setMaxLength(field.maxLength);
	if (field.value) input.setValue(field.value);
	return input;
}

function fillLabel(label: LabelBuilder, field: ModalFieldInput, location: string): void {
	const customId = required(field.customId, location, 'a custom ID is required');
	switch (field.kind) {
		case 'shortText':
		case 'paragraph':
			label.setTextInputComponent(textInput(field, customId));
			return;
		case 'stringSelect': {
			const menu = new StringSelectMenuBuilder()
				.setCustomId(customId)
				.setRequired(field.required)
				.addOptions(
					requireChoices(field, location).map((choice) => {
						const option = new StringSelectMenuOptionBuilder().setLabel(choice.label).setValue(choice.value);
						if (choice.description) option.setDescription(choice.description);
						if (choice.isDefault) option.setDefault(true);
						return option;
					}),
				);
			if (field.placeholder) menu.setPlaceholder(field.placeholder);
			if (field.minValues !== undefined) menu.setMinValues(field.minValues);
			if (field.maxValues !== undefined) menu.setMaxValues(field.maxValues);
			label.setStringSelectMenuComponent(menu);
			return;
		}
		case 'userSelect':
			label.setUserSelectMenuComponent(new UserSelectMenuBuilder().setCustomId(customId).setRequired(field.required));
			return;
		case 'roleSelect':
			label.setRoleSelectMenuComponent(new RoleSelectMenuBuilder().setCustomId(customId).setRequired(field.required));
			return;
		case 'mentionableSelect':
			label.setMentionableSelectMenuComponent(
				new MentionableSelectMenuBuilder().setCustomId(customId).setRequired(field.required),
			);
			return;
		case 'channelSelect': {
			const menu = new ChannelSelectMenuBuilder().setCustomId(customId).setRequired(field.required);
			if (field.channelTypes.length > 0) menu.setChannelTypes(field.channelTypes);
			label.setChannelSelectMenuComponent(menu);
			return;
		}
		case 'fileUpload': {
			const upload = new FileUploadBuilder().setCustomId(customId).setRequired(field.required);
			if (field.minValues !== undefined) upload.setMinValues(field.minValues);
			if (field.maxValues !== undefined) upload.setMaxValues(field.maxValues);
			label.setFileUploadComponent(upload);
			return;
		}
		case 'radioGroup':
			label.setRadioGroupComponent(
				new RadioGroupBuilder()
					.setCustomId(customId)
					.setRequired(field.required)
					.addOptions(
						requireChoices(field, location).map((choice) => {
							const option = new RadioGroupOptionBuilder().setLabel(choice.label).setValue(choice.value);
							if (choice.description) option.setDescription(choice.description);
							if (choice.isDefault) option.setDefault(true);
							return option;
						}),
					),
			);
			return;
		case 'checkboxGroup': {
			const group = new CheckboxGroupBuilder()
				.setCustomId(customId)
				.setRequired(field.required)
				.addOptions(
					requireChoices(field, location).map((choice) => {
						const option = new CheckboxGroupOptionBuilder().setLabel(choice.label).setValue(choice.value);
						if (choice.description) option.setDescription(choice.description);
						if (choice.isDefault) option.setDefault(true);
						return option;
					}),
				);
			if (field.minValues !== undefined) group.setMinValues(field.minValues);
			if (field.maxValues !== undefined) group.setMaxValues(field.maxValues);
			label.setCheckboxGroupComponent(group);
			return;
		}
		case 'checkbox':
			label.setCheckboxComponent(new CheckboxBuilder().setCustomId(customId).setDefault(field.checked === true));
			return;
		case 'textDisplay':
			return;
	}
}

export function buildModal(input: ModalInput): JsonObject {
	if (input.fields.length === 0) {
		throw new MessageBuildError('Modal', 'add at least one field');
	}
	if (input.fields.length > MAX_FIELDS) {
		throw new MessageBuildError('Modal', `${input.fields.length} fields, maximum ${MAX_FIELDS}`);
	}
	const modal = attempt('Modal', () =>
		new ModalBuilder()
			.setTitle(required(input.title, 'Modal', 'a title is required'))
			.setCustomId(required(input.customId, 'Modal', 'a custom ID is required')),
	);
	input.fields.forEach((field, index) => {
		const location = `Field ${index + 1} (${MODAL_FIELD_LABELS[field.kind]})`;
		attempt(location, () => {
			if (field.kind === 'textDisplay') {
				modal.addTextDisplayComponents(
					new TextDisplayBuilder().setContent(required(field.content, location, 'the text is empty')),
				);
				return;
			}
			const label = new LabelBuilder().setLabel(required(field.label, location, 'a label is required'));
			if (field.description) label.setDescription(field.description);
			fillLabel(label, field, location);
			label.toJSON();
			modal.addLabelComponents(label);
		});
	});
	return toJson(attempt('Modal', () => modal.toJSON()));
}
```

- [ ] **Step 5 : Implémenter `shared/builders/modal/description.ts`**

```ts
import { ChannelType } from 'discord.js';
import type { IDisplayOptions, INodeProperties } from 'n8n-workflow';
import { withShow } from '../params';

const KIND_OPTIONS = [
	{ name: 'Channel Select', value: 'channelSelect' },
	{ name: 'Checkbox', value: 'checkbox' },
	{ name: 'Checkbox Group', value: 'checkboxGroup' },
	{ name: 'File Upload', value: 'fileUpload' },
	{ name: 'Mentionable Select', value: 'mentionableSelect' },
	{ name: 'Paragraph', value: 'paragraph' },
	{ name: 'Radio Group', value: 'radioGroup' },
	{ name: 'Role Select', value: 'roleSelect' },
	{ name: 'Short Text', value: 'shortText' },
	{ name: 'String Select', value: 'stringSelect' },
	{ name: 'Text Display', value: 'textDisplay' },
	{ name: 'User Select', value: 'userSelect' },
];

const INPUT_KINDS = KIND_OPTIONS.map((option) => option.value).filter((kind) => kind !== 'textDisplay');
const TEXT_KINDS = ['shortText', 'paragraph'];
const CHOICE_KINDS = ['stringSelect', 'radioGroup', 'checkboxGroup'];
const MULTI_KINDS = ['stringSelect', 'checkboxGroup', 'fileUpload'];

const FIELD_VALUES: INodeProperties[] = [
	{ displayName: 'Type', name: 'kind', type: 'options', options: KIND_OPTIONS, default: 'shortText' },
	{ displayName: 'Text', name: 'content', type: 'string', typeOptions: { rows: 2 }, default: '', displayOptions: { show: { kind: ['textDisplay'] } } },
	{ displayName: 'Label', name: 'label', type: 'string', default: '', displayOptions: { show: { kind: INPUT_KINDS } } },
	{ displayName: 'Description', name: 'description', type: 'string', default: '', displayOptions: { show: { kind: INPUT_KINDS } } },
	{
		displayName: 'Custom ID',
		name: 'customId',
		type: 'string',
		default: '',
		description: 'Key of the answer in the submitted fields',
		displayOptions: { show: { kind: INPUT_KINDS } },
	},
	{
		displayName: 'Required',
		name: 'required',
		type: 'boolean',
		default: true,
		description: 'Whether the field must be filled',
		displayOptions: { show: { kind: INPUT_KINDS.filter((kind) => kind !== 'checkbox') } },
	},
	{ displayName: 'Placeholder', name: 'placeholder', type: 'string', default: '', displayOptions: { show: { kind: [...TEXT_KINDS, 'stringSelect'] } } },
	{ displayName: 'Min Length', name: 'minLength', type: 'number', typeOptions: { minValue: 0, maxValue: 4000 }, default: 0, displayOptions: { show: { kind: TEXT_KINDS } } },
	{ displayName: 'Max Length', name: 'maxLength', type: 'number', typeOptions: { minValue: 1, maxValue: 4000 }, default: 4000, displayOptions: { show: { kind: TEXT_KINDS } } },
	{ displayName: 'Prefilled Value', name: 'value', type: 'string', default: '', displayOptions: { show: { kind: TEXT_KINDS } } },
	{ displayName: 'Min Values', name: 'minValues', type: 'number', typeOptions: { minValue: 0, maxValue: 25 }, default: 1, displayOptions: { show: { kind: MULTI_KINDS } } },
	{ displayName: 'Max Values', name: 'maxValues', type: 'number', typeOptions: { minValue: 1, maxValue: 25 }, default: 1, displayOptions: { show: { kind: MULTI_KINDS } } },
	{
		displayName: 'Choices',
		name: 'choices',
		type: 'fixedCollection',
		typeOptions: { multipleValues: true },
		default: {},
		displayOptions: { show: { kind: CHOICE_KINDS } },
		options: [
			{
				displayName: 'Choice',
				name: 'choice',
				values: [
					{ displayName: 'Label', name: 'label', type: 'string', default: '' },
					{ displayName: 'Value', name: 'value', type: 'string', default: '' },
					{ displayName: 'Description', name: 'description', type: 'string', default: '' },
					{ displayName: 'Selected by Default', name: 'isDefault', type: 'boolean', default: false, description: 'Whether the choice is preselected' },
				],
			},
		],
	},
	{
		displayName: 'Channel Types',
		name: 'channelTypes',
		type: 'multiOptions',
		options: [
			{ name: 'Announcement', value: ChannelType.GuildAnnouncement },
			{ name: 'Category', value: ChannelType.GuildCategory },
			{ name: 'Forum', value: ChannelType.GuildForum },
			{ name: 'Text', value: ChannelType.GuildText },
			{ name: 'Voice', value: ChannelType.GuildVoice },
		],
		default: [],
		displayOptions: { show: { kind: ['channelSelect'] } },
	},
	{ displayName: 'Checked by Default', name: 'checked', type: 'boolean', default: false, description: 'Whether the checkbox starts ticked', displayOptions: { show: { kind: ['checkbox'] } } },
];

export function modalProperties(show: NonNullable<IDisplayOptions['show']>): INodeProperties[] {
	return withShow(
		[
			{
				displayName: 'Modal Mode',
				name: 'modalMode',
				type: 'options',
				noDataExpression: true,
				options: [
					{ name: 'Build in the Editor', value: 'ui' },
					{ name: 'JSON', value: 'json' },
				],
				default: 'ui',
			},
			{ displayName: 'Modal Title', name: 'modalTitle', type: 'string', default: '', displayOptions: { show: { modalMode: ['ui'] } } },
			{ displayName: 'Modal Custom ID', name: 'modalCustomId', type: 'string', default: '', displayOptions: { show: { modalMode: ['ui'] } } },
			{
				displayName: 'Fields',
				name: 'modalFields',
				type: 'fixedCollection',
				typeOptions: { multipleValues: true, sortable: true },
				placeholder: 'Add Field',
				default: {},
				displayOptions: { show: { modalMode: ['ui'] } },
				options: [{ displayName: 'Field', name: 'field', values: FIELD_VALUES }],
			},
			{
				displayName: 'Modal JSON',
				name: 'modalJson',
				type: 'json',
				default: '{\n  "title": "Form",\n  "custom_id": "form",\n  "components": []\n}',
				displayOptions: { show: { modalMode: ['json'] } },
			},
		],
		show,
	);
}
```

- [ ] **Step 6 : Implémenter `shared/builders/modal/read.ts`**

```ts
import { isJsonObject, objects, type JsonObject } from '../../events/json';
import { MessageBuildError } from '../message/errors';
import { flag, integer, records, text, type ParameterSource } from '../params';
import { buildModal } from './build';
import type { ModalFieldInput, ModalFieldKind } from './types';

const KINDS: readonly ModalFieldKind[] = [
	'shortText',
	'paragraph',
	'stringSelect',
	'userSelect',
	'roleSelect',
	'mentionableSelect',
	'channelSelect',
	'fileUpload',
	'radioGroup',
	'checkboxGroup',
	'checkbox',
	'textDisplay',
];

function readField(entry: JsonObject): ModalFieldInput {
	const kind = KINDS.find((candidate) => candidate === entry.kind) ?? 'shortText';
	const field: ModalFieldInput = {
		kind,
		required: entry.required !== false,
		choices: records(entry.choices, 'choice').map((choice) => ({
			label: text(choice.label) ?? '',
			value: text(choice.value) ?? '',
			...(text(choice.description) ? { description: text(choice.description) } : {}),
			...(flag(choice.isDefault) ? { isDefault: true } : {}),
		})),
		channelTypes: Array.isArray(entry.channelTypes)
			? entry.channelTypes.filter((type): type is number => typeof type === 'number')
			: [],
	};
	const optional: Partial<ModalFieldInput> = {
		label: text(entry.label),
		description: text(entry.description),
		customId: text(entry.customId),
		placeholder: text(entry.placeholder),
		minLength: integer(entry.minLength),
		maxLength: integer(entry.maxLength),
		value: text(entry.value),
		minValues: integer(entry.minValues),
		maxValues: integer(entry.maxValues),
		content: text(entry.content),
		checked: kind === 'checkbox' ? flag(entry.checked) : undefined,
	};
	for (const [key, value] of Object.entries(optional)) {
		if (value !== undefined) Object.assign(field, { [key]: value });
	}
	return field;
}

function parseModalJson(raw: unknown): JsonObject {
	if (isJsonObject(raw)) return raw;
	let parsed: unknown;
	let failure: string | undefined;
	if (typeof raw === 'string') {
		try {
			parsed = JSON.parse(raw);
		} catch (error) {
			failure = error instanceof Error ? error.message : String(error);
		}
	}
	if (failure !== undefined) {
		throw new MessageBuildError('Modal JSON', failure);
	}
	if (!isJsonObject(parsed)) {
		throw new MessageBuildError('Modal JSON', 'the modal must be a JSON object');
	}
	return parsed;
}

export function readModal(context: ParameterSource, itemIndex: number): JsonObject {
	const get = (name: string, fallback: unknown): unknown => context.getNodeParameter(name, itemIndex, fallback);
	if (get('modalMode', 'ui') === 'json') {
		return parseModalJson(get('modalJson', '{}'));
	}
	return buildModal({
		title: text(get('modalTitle', '')) ?? '',
		customId: text(get('modalCustomId', '')) ?? '',
		fields: objects(get('modalFields.field', [])).map(readField),
	});
}
```

- [ ] **Step 7 : Vérifier que les tests passent**

Run : `npx vitest run test/builders`
Attendu : PASS (modal : 6, plus les précédents). Même règle qu'en Task 3 pour un écart de sortie discord.js.

- [ ] **Step 8 : Prettier, typecheck, lint, build, commit**

Run : `npx prettier --write shared/builders test/builders && npx tsc --noEmit -p tsconfig.json && npm run lint && npm run build`

```bash
git add shared/builders test/builders
git commit -m "feat: add modal builder with every modal field type" -m "Co-Authored-By: Claude Opus 5.5 (1M context) <noreply@anthropic.com>"
```

---

### Task 7 : Node « Discord Bot » — routeur d'opérations, contexte et ressource Utility

**Files:**
- Create: `nodes/DiscordBot/types.ts`, `nodes/DiscordBot/context.ts`, `nodes/DiscordBot/router.ts`, `nodes/DiscordBot/resources/utility/index.ts`, `nodes/DiscordBot/resources/index.ts`, `nodes/DiscordBot/DiscordBot.node.ts`, `nodes/DiscordBot/DiscordBot.node.json`, `test/helpers/fakeContext.ts`
- Modify: `package.json` (`n8n.nodes`)
- Test: `test/action/router.test.ts`, `test/action/utility.test.ts`, `test/action/node.test.ts`

**Interfaces:**
- Consumes : `DiscordConnectionRegistry` (`withRest`, `withGateway`, `statusOf`), `parseCredentials`, `toNodeError`, `DiscordInputError`, `parseDiscordLink`, `parseSnowflake`, `BuilderReadContext`, `LoadedFile`, `withShow`, `toDataObject`, `JsonObject`, `describeError`.
- Produces :
  - `interface ItemOutput { json: JsonObject; binary?: IBinaryKeyData }`
  - `interface OperationContext extends BuilderReadContext { node: INode; functions: IExecuteFunctions; inputJson(itemIndex): JsonObject; withRest<T>(fn: (rest: RestLike) => Promise<T>): Promise<T>; withGateway<T>(fn: (connection: DiscordConnection) => Promise<T> | T): Promise<T>; connectionStatus(): ConnectionSummary }`
  - `interface OperationDefinition { value: string; name: string; action: string; description: string; needsCredentials: boolean; properties: INodeProperties[]; execute(context: OperationContext, itemIndex: number): Promise<ItemOutput | ItemOutput[]> }`
  - `interface ResourceDefinition { value: string; name: string; operations: readonly OperationDefinition[] }`
  - `resourceProperties(resource: ResourceDefinition): INodeProperties[]`, `findOperation(resources, resource, operation): OperationDefinition | undefined`
  - `createOperationContext(functions: IExecuteFunctions, needsCredentials: boolean, registry?): Promise<OperationContext>`
  - `runOperations(functions: IExecuteFunctions, resources: readonly ResourceDefinition[], createContext?): Promise<INodeExecutionData[][]>`
  - `utilityResource: ResourceDefinition` (9 opérations), `RESOURCES: ResourceDefinition[]` (enrichi en Tasks 8-10)
  - Test helper `fakeContext(parameters, options?): OperationContext` ; option `rest` (`FakeRest`), `items`, `status`, `connection`.

- [ ] **Step 1 : Écrire le faux contexte `test/helpers/fakeContext.ts`**

```ts
import type { IExecuteFunctions, INode } from 'n8n-workflow';
import { vi } from 'vitest';
import type { OperationContext } from '../../nodes/DiscordBot/context';
import type { DiscordConnection } from '../../shared/connection/DiscordConnection';
import type { RestLike } from '../../shared/connection/client';
import type { ConnectionSummary } from '../../shared/connection/DiscordConnection';
import type { JsonObject } from '../../shared/events/json';
import { FakeRest } from './fakeRest';

export const TEST_NODE: INode = {
	id: 'node-1',
	name: 'Discord Bot',
	type: '@justonemonkey/n8n-nodes-discord.discordBot',
	typeVersion: 1,
	position: [0, 0],
	parameters: {},
};

export interface FakeContextOptions {
	rest?: FakeRest;
	items?: JsonObject[];
	status?: ConnectionSummary;
	connection?: Partial<DiscordConnection>;
	files?: Record<string, { data: Buffer; fileName?: string; mimeType?: string }>;
}

/** An OperationContext whose parameters come from a map (same values for every item). */
export function fakeContext(parameters: Record<string, unknown>, options: FakeContextOptions = {}): OperationContext {
	const rest = options.rest ?? new FakeRest();
	const items = options.items ?? [{}];
	return {
		node: TEST_NODE,
		functions: {} as IExecuteFunctions,
		getNodeParameter: (name: string, _itemIndex: number, fallback?: unknown) =>
			name in parameters ? parameters[name] : fallback,
		inputJson: (itemIndex: number) => items[itemIndex] ?? {},
		binaryFile: vi.fn(async (_itemIndex: number, property: string) => {
			const file = options.files?.[property];
			if (file === undefined) throw new Error(`No binary property ${property}`);
			return file;
		}),
		downloadFile: vi.fn(async (url: string) => ({ data: Buffer.from(url) })),
		withRest: async <T>(fn: (shared: RestLike) => Promise<T>) => await fn(rest as unknown as RestLike),
		withGateway: async <T>(fn: (connection: DiscordConnection) => Promise<T> | T) =>
			await fn((options.connection ?? {}) as DiscordConnection),
		connectionStatus: () => options.status ?? { state: 'none', subscribers: 0, leases: 0 },
	};
}
```

- [ ] **Step 2 : Écrire les tests en échec**

`test/action/router.test.ts` :

```ts
import type { IExecuteFunctions, INodeExecutionData } from 'n8n-workflow';
import { describe, expect, it, vi } from 'vitest';
import { runOperations } from '../../nodes/DiscordBot/router';
import type { ResourceDefinition } from '../../nodes/DiscordBot/types';
import { DiscordInputError } from '../../shared/api/errors';
import { fakeContext, TEST_NODE } from '../helpers/fakeContext';

const resources: ResourceDefinition[] = [
	{
		value: 'test',
		name: 'Test',
		operations: [
			{
				value: 'echo',
				name: 'Echo',
				action: 'Echo the item',
				description: 'Echo',
				needsCredentials: false,
				properties: [],
				execute: async (context, itemIndex) => {
					const value = context.getNodeParameter('value', itemIndex, '') as string;
					if (value === 'fail') throw new DiscordInputError('Value must not be fail', 'Pick another value');
					return [{ json: { value, index: itemIndex } }, { json: { extra: true } }];
				},
			},
		],
	},
];

function functions(values: string[], continueOnFail = false): IExecuteFunctions {
	return {
		getInputData: () => values.map((value): INodeExecutionData => ({ json: { value } })),
		getNodeParameter: (name: string, itemIndex: number) =>
			name === 'resource' ? 'test' : name === 'operation' ? 'echo' : values[itemIndex],
		continueOnFail: () => continueOnFail,
		getNode: () => TEST_NODE,
	} as unknown as IExecuteFunctions;
}

const contextFactory = vi.fn(async (fn: IExecuteFunctions) =>
	({ ...fakeContext({}), getNodeParameter: fn.getNodeParameter }) as never,
);

describe('runOperations', () => {
	it('runs the operation for every item and pairs every output', async () => {
		const [output] = await runOperations(functions(['a', 'b']), resources, contextFactory);
		expect(output).toEqual([
			{ json: { value: 'a', index: 0 }, pairedItem: { item: 0 } },
			{ json: { extra: true }, pairedItem: { item: 0 } },
			{ json: { value: 'b', index: 1 }, pairedItem: { item: 1 } },
			{ json: { extra: true }, pairedItem: { item: 1 } },
		]);
	});

	it('turns failures into n8n errors pointing at the item', async () => {
		await expect(runOperations(functions(['a', 'fail']), resources, contextFactory)).rejects.toMatchObject({
			message: 'Value must not be fail',
			description: 'Pick another value',
			context: { itemIndex: 1 },
		});
	});

	it('keeps going with continueOnFail', async () => {
		const [output] = await runOperations(functions(['fail', 'b'], true), resources, contextFactory);
		expect(output[0]).toEqual({
			json: { error: 'Value must not be fail', description: 'Pick another value' },
			pairedItem: { item: 0 },
		});
		expect(output[1].json).toEqual({ value: 'b', index: 1 });
	});

	it('rejects an unknown operation', async () => {
		const fn = functions(['a']);
		fn.getNodeParameter = (() => 'nope') as unknown as IExecuteFunctions['getNodeParameter'];
		await expect(runOperations(fn, resources, contextFactory)).rejects.toThrow('Unsupported operation nope › nope');
	});
});
```

`test/action/utility.test.ts` :

```ts
import { describe, expect, it } from 'vitest';
import { utilityResource } from '../../nodes/DiscordBot/resources/utility';
import type { OperationDefinition } from '../../nodes/DiscordBot/types';
import { fakeContext } from '../helpers/fakeContext';

const operation = (value: string): OperationDefinition => {
	const found = utilityResource.operations.find((candidate) => candidate.value === value);
	if (found === undefined) throw new Error(`missing ${value}`);
	return found;
};

async function run(value: string, parameters: Record<string, unknown>, input: Record<string, unknown> = {}) {
	const result = await operation(value).execute(fakeContext({ outputField: 'result', ...parameters }, { items: [input] }), 0);
	return Array.isArray(result) ? result[0].json : result.json;
}

describe('utility resource', () => {
	it('keeps the input fields and adds the result', async () => {
		expect(await run('formatMention', { mentionType: 'user', id: '123456789012345678' }, { keep: 1 })).toEqual({
			keep: 1,
			result: '<@123456789012345678>',
		});
	});

	it('formats every mention type', async () => {
		expect((await run('formatMention', { mentionType: 'role', id: '123456789012345678' })).result).toBe('<@&123456789012345678>');
		expect((await run('formatMention', { mentionType: 'channel', id: '<#123456789012345678>' })).result).toBe('<#123456789012345678>');
		expect(
			(await run('formatMention', { mentionType: 'slashCommand', id: '123456789012345678', commandName: 'ticket', subcommandName: 'close' })).result,
		).toBe('</ticket close:123456789012345678>');
	});

	it('formats timestamps', async () => {
		expect((await run('formatTimestamp', { date: '2026-10-01T12:00:00.000Z', style: 'R' })).result).toBe('<t:1790856000:R>');
	});

	it('applies text styles in a stable order', async () => {
		expect((await run('formatText', { text: 'Hi', styles: ['italic', 'bold'] })).result).toBe('_**Hi**_');
		expect((await run('formatText', { text: 'Docs', styles: [], url: 'https://n8n.io' })).result).toBe('[Docs](https://n8n.io)');
		expect((await run('formatText', { text: 'x = 1', styles: ['codeBlock'], language: 'js' })).result).toBe('```js\nx = 1\n```');
		expect((await run('formatText', { text: 'Title', styles: ['heading2'] })).result).toBe('## Title');
		expect((await run('formatText', { text: 'small', styles: ['subtext'] })).result).toBe('-# small');
	});

	it('escapes markdown', async () => {
		expect((await run('escapeMarkdown', { text: '*bold* _it_' })).result).toBe('\\*bold\\* \\_it\\_');
	});

	it('decodes snowflakes', async () => {
		expect((await run('decodeSnowflake', { id: '175928847299117063' })).result).toEqual({
			id: '175928847299117063',
			created_at: '2016-04-30T11:18:25.796Z',
			timestamp_ms: 1462015105796,
			worker_id: 1,
			process_id: 0,
			increment: 7,
		});
	});

	it('builds and parses message links', async () => {
		expect(
			(await run('buildMessageLink', { guildId: '111111111111111111', channelId: '222222222222222222', messageId: '333333333333333333' })).result,
		).toBe('https://discord.com/channels/111111111111111111/222222222222222222/333333333333333333');
		expect((await run('parseMessageLink', { link: 'https://discord.com/channels/111111111111111111/222222222222222222/333333333333333333' })).result).toEqual({
			guild_id: '111111111111111111',
			channel_id: '222222222222222222',
			message_id: '333333333333333333',
		});
		await expect(run('parseMessageLink', { link: 'nope' })).rejects.toThrow('"nope" is not a Discord message link');
	});

	it('converts permissions both ways', async () => {
		expect((await run('calculatePermissions', { mode: 'toBitfield', permissions: ['SendMessages', 'ViewChannel'] })).result).toBe('3072');
		expect((await run('calculatePermissions', { mode: 'toNames', bitfield: '3072' })).result).toEqual(['ViewChannel', 'SendMessages']);
	});

	it('builds CDN URLs', async () => {
		expect(
			(await run('buildCdnUrl', { kind: 'userAvatar', id: '123456789012345678', hash: 'abc', size: 256, extension: 'png' })).result,
		).toBe('https://cdn.discordapp.com/avatars/123456789012345678/abc.png?size=256');
		// Animated hashes (a_…) are served as GIF by Discord's CDN helper.
		expect(
			(await run('buildCdnUrl', { kind: 'userAvatar', id: '123456789012345678', hash: 'a_abc', size: 256, extension: 'png' })).result,
		).toBe('https://cdn.discordapp.com/avatars/123456789012345678/a_abc.gif?size=256');
		expect((await run('buildCdnUrl', { kind: 'emoji', id: '123456789012345678', size: 64, extension: 'png' })).result).toBe(
			'https://cdn.discordapp.com/emojis/123456789012345678.png?size=64',
		);
	});

	it('needs no credential', () => {
		expect(utilityResource.operations.every((candidate) => !candidate.needsCredentials)).toBe(true);
	});
});
```

`test/action/node.test.ts` :

```ts
import type { INodeProperties, INodePropertyOptions } from 'n8n-workflow';
import { describe, expect, it } from 'vitest';
import { DiscordBot } from '../../nodes/DiscordBot/DiscordBot.node';

const description = new DiscordBot().description;
const property = (name: string, resource?: string): INodeProperties | undefined =>
	description.properties.find(
		(candidate) =>
			candidate.name === name &&
			(resource === undefined || candidate.displayOptions?.show?.resource?.includes(resource) === true),
	);

describe('Discord Bot node description', () => {
	it('is named so the trigger merges with it in the nodes panel', () => {
		expect(description.name).toBe('discordBot');
		expect(description.displayName).toBe('Discord Bot');
		expect(description.usableAsTool).toBe(true);
	});

	it('lists resources alphabetically', () => {
		const options = (property('resource')?.options ?? []) as INodePropertyOptions[];
		const names = options.map((option) => option.name);
		expect(names).toEqual([...names].sort((a, b) => a.localeCompare(b)));
	});

	it('gives every operation an action label', () => {
		const operations = description.properties.filter((candidate) => candidate.name === 'operation');
		for (const selector of operations) {
			for (const option of (selector.options ?? []) as INodePropertyOptions[]) {
				expect(option.action, String(option.value)).toMatch(/^[A-Z]/);
			}
		}
	});

	it('does not ask for a credential for utility operations', () => {
		expect(description.credentials?.[0].displayOptions).toEqual({ hide: { resource: ['utility'] } });
	});
});
```

- [ ] **Step 3 : Vérifier que les tests échouent**

Run : `npx vitest run test/action`
Attendu : FAIL — modules `nodes/DiscordBot/*` introuvables.

- [ ] **Step 4 : Implémenter `nodes/DiscordBot/types.ts`**

```ts
import type { IBinaryKeyData, INodeProperties } from 'n8n-workflow';
import type { JsonObject } from '../../shared/events/json';
import type { OperationContext } from './context';

export interface ItemOutput {
	json: JsonObject;
	binary?: IBinaryKeyData;
}

export interface OperationDefinition {
	readonly value: string;
	readonly name: string;
	/** Label in the n8n nodes panel, e.g. "Send a message". */
	readonly action: string;
	readonly description: string;
	/** Utility operations work without the Discord credential. */
	readonly needsCredentials: boolean;
	/** Parameters of this operation; resource / operation display conditions are added for you. */
	readonly properties: INodeProperties[];
	execute(context: OperationContext, itemIndex: number): Promise<ItemOutput | ItemOutput[]>;
}

export interface ResourceDefinition {
	readonly value: string;
	readonly name: string;
	readonly operations: readonly OperationDefinition[];
}
```

- [ ] **Step 5 : Implémenter `nodes/DiscordBot/context.ts`**

```ts
import type { IExecuteFunctions, INode } from 'n8n-workflow';
import { DiscordInputError } from '../../shared/api/errors';
import type { BuilderReadContext, LoadedFile } from '../../shared/builders/params';
import type { RestLike } from '../../shared/connection/client';
import type { ConnectionSummary, DiscordConnection } from '../../shared/connection/DiscordConnection';
import { parseCredentials, type ConnectionOptions } from '../../shared/connection/options';
import { DiscordConnectionRegistry } from '../../shared/connection/registry';
import { isJsonObject, toJson, type JsonObject } from '../../shared/events/json';

export interface OperationContext extends BuilderReadContext {
	readonly node: INode;
	readonly functions: IExecuteFunctions;
	inputJson(itemIndex: number): JsonObject;
	withRest<T>(fn: (rest: RestLike) => Promise<T>): Promise<T>;
	withGateway<T>(fn: (connection: DiscordConnection) => Promise<T> | T): Promise<T>;
	connectionStatus(): ConnectionSummary;
}

function contentType(headers: unknown): string | undefined {
	if (!isJsonObject(headers)) return undefined;
	const value = headers['content-type'];
	return typeof value === 'string' ? value.split(';')[0].trim() : undefined;
}

export async function createOperationContext(
	functions: IExecuteFunctions,
	needsCredentials: boolean,
	registry: DiscordConnectionRegistry = DiscordConnectionRegistry.global(),
): Promise<OperationContext> {
	const options: ConnectionOptions | undefined = needsCredentials
		? parseCredentials(
				await functions.getCredentials('discordBotApi'),
				functions.getNode().credentials?.discordBotApi?.id ?? undefined,
			)
		: undefined;
	const requireOptions = (): ConnectionOptions => {
		if (options === undefined) {
			throw new DiscordInputError('This operation needs the Discord Bot API credential');
		}
		return options;
	};
	return {
		node: functions.getNode(),
		functions,
		getNodeParameter: (name, itemIndex, fallback) => functions.getNodeParameter(name, itemIndex, fallback),
		inputJson: (itemIndex) => toJson(functions.getInputData()[itemIndex]?.json ?? {}),
		binaryFile: async (itemIndex, property): Promise<LoadedFile> => {
			const binary = functions.helpers.assertBinaryData(itemIndex, property);
			const data = await functions.helpers.getBinaryDataBuffer(itemIndex, property);
			return { data, fileName: binary.fileName, mimeType: binary.mimeType };
		},
		downloadFile: async (url): Promise<LoadedFile> => {
			const response: unknown = await functions.helpers.httpRequest({
				url,
				encoding: 'arraybuffer',
				json: false,
				returnFullResponse: true,
			});
			const body = isJsonObject(response) ? response.body : response;
			const data = Buffer.isBuffer(body) ? body : Buffer.from(body as ArrayBuffer);
			return { data, mimeType: isJsonObject(response) ? contentType(response.headers) : undefined };
		},
		withRest: async (fn) => await registry.withRest(requireOptions(), fn),
		withGateway: async (fn) => await registry.withGateway(requireOptions(), fn),
		connectionStatus: () => registry.statusOf(requireOptions()),
	};
}
```

- [ ] **Step 6 : Implémenter `nodes/DiscordBot/router.ts`**

```ts
import { NodeOperationError, type IExecuteFunctions, type INodeExecutionData, type INodeProperties } from 'n8n-workflow';
import { toNodeError } from '../../shared/api/errors';
import { withShow } from '../../shared/builders/params';
import { toDataObject } from '../../shared/events/json';
import { createOperationContext, type OperationContext } from './context';
import type { ItemOutput, OperationDefinition, ResourceDefinition } from './types';

export type ContextFactory = (functions: IExecuteFunctions, needsCredentials: boolean) => Promise<OperationContext>;

export function findOperation(
	resources: readonly ResourceDefinition[],
	resource: string,
	operation: string,
): OperationDefinition | undefined {
	return resources
		.find((candidate) => candidate.value === resource)
		?.operations.find((candidate) => candidate.value === operation);
}

/** The operation selector of a resource plus the parameters of each of its operations. */
export function resourceProperties(resource: ResourceDefinition): INodeProperties[] {
	const sorted = [...resource.operations].sort((a, b) => a.name.localeCompare(b.name));
	return [
		{
			displayName: 'Operation',
			name: 'operation',
			type: 'options',
			noDataExpression: true,
			displayOptions: { show: { resource: [resource.value] } },
			options: sorted.map((operation) => ({
				name: operation.name,
				value: operation.value,
				action: operation.action,
				description: operation.description,
			})),
			default: sorted[0]?.value ?? '',
		},
		...resource.operations.flatMap((operation) =>
			withShow(operation.properties, { resource: [resource.value], operation: [operation.value] }),
		),
	];
}

export async function runOperations(
	functions: IExecuteFunctions,
	resources: readonly ResourceDefinition[],
	createContext: ContextFactory = createOperationContext,
): Promise<INodeExecutionData[][]> {
	const items = functions.getInputData();
	const resource = String(functions.getNodeParameter('resource', 0));
	const operationName = String(functions.getNodeParameter('operation', 0));
	const operation = findOperation(resources, resource, operationName);
	if (operation === undefined) {
		throw new NodeOperationError(functions.getNode(), `Unsupported operation ${resource} › ${operationName}`);
	}
	const context = await createContext(functions, operation.needsCredentials);
	const output: INodeExecutionData[] = [];
	for (let itemIndex = 0; itemIndex < items.length; itemIndex += 1) {
		let produced: ItemOutput[] = [];
		let failed = false;
		let failure: unknown;
		try {
			const result = await operation.execute(context, itemIndex);
			produced = Array.isArray(result) ? result : [result];
		} catch (error) {
			failed = true;
			failure = error;
		}
		if (failed) {
			const nodeError = toNodeError(functions.getNode(), failure, itemIndex);
			if (!functions.continueOnFail()) {
				throw nodeError;
			}
			output.push({
				json: { error: nodeError.message, description: nodeError.description ?? null },
				pairedItem: { item: itemIndex },
			});
			continue;
		}
		for (const entry of produced) {
			output.push({
				json: toDataObject(entry.json),
				...(entry.binary ? { binary: entry.binary } : {}),
				pairedItem: { item: itemIndex },
			});
		}
	}
	return [output];
}
```

- [ ] **Step 7 : Implémenter `nodes/DiscordBot/resources/utility/index.ts`**

```ts
import {
	CDN,
	chatInputApplicationCommandMention,
	escapeMarkdown,
	heading,
	HeadingLevel,
	hyperlink,
	PermissionFlagsBits,
	PermissionsBitField,
	SnowflakeUtil,
	blockQuote,
	bold,
	channelMention,
	codeBlock,
	inlineCode,
	italic,
	messageLink,
	quote,
	roleMention,
	spoiler,
	strikethrough,
	subtext,
	time,
	underline,
	userMention,
	type TimestampStylesString,
} from 'discord.js';
import type { INodeProperties } from 'n8n-workflow';
import { DiscordInputError } from '../../../../shared/api/errors';
import { parseDiscordLink, parseSnowflake } from '../../../../shared/api/resolvers';
import { integer, text } from '../../../../shared/builders/params';
import type { OperationContext } from '../../context';
import type { ItemOutput, OperationDefinition, ResourceDefinition } from '../../types';

const OUTPUT_FIELD: INodeProperties = {
	displayName: 'Put Output in Field',
	name: 'outputField',
	type: 'string',
	default: 'result',
	description: 'Field added to the input item with the result',
};

function param(context: OperationContext, itemIndex: number, name: string): string {
	return String(context.getNodeParameter(name, itemIndex, '') ?? '');
}

/** Utility results keep the input item and add one field. */
async function withResult(context: OperationContext, itemIndex: number, result: unknown): Promise<ItemOutput> {
	const field = text(context.getNodeParameter('outputField', itemIndex, 'result')) ?? 'result';
	return { json: { ...context.inputJson(itemIndex), [field]: result } };
}

function utility(
	value: string,
	name: string,
	action: string,
	description: string,
	properties: INodeProperties[],
	compute: (context: OperationContext, itemIndex: number) => unknown,
): OperationDefinition {
	return {
		value,
		name,
		action,
		description,
		needsCredentials: false,
		properties: [...properties, OUTPUT_FIELD],
		execute: async (context, itemIndex) => await withResult(context, itemIndex, compute(context, itemIndex)),
	};
}

const formatMention = utility(
	'formatMention',
	'Format Mention',
	'Format a mention',
	'Turn an ID into a user, role, channel or slash command mention',
	[
		{
			displayName: 'Mention Type',
			name: 'mentionType',
			type: 'options',
			options: [
				{ name: 'Channel', value: 'channel' },
				{ name: 'Role', value: 'role' },
				{ name: 'Slash Command', value: 'slashCommand' },
				{ name: 'User', value: 'user' },
			],
			default: 'user',
		},
		{ displayName: 'ID', name: 'id', type: 'string', default: '', required: true },
		{ displayName: 'Command Name', name: 'commandName', type: 'string', default: '', displayOptions: { show: { mentionType: ['slashCommand'] } } },
		{ displayName: 'Subcommand Name', name: 'subcommandName', type: 'string', default: '', displayOptions: { show: { mentionType: ['slashCommand'] } } },
	],
	(context, itemIndex) => {
		const id = parseSnowflake(param(context, itemIndex, 'id'), 'ID');
		switch (param(context, itemIndex, 'mentionType')) {
			case 'role':
				return roleMention(id);
			case 'channel':
				return channelMention(id);
			case 'slashCommand': {
				const command = param(context, itemIndex, 'commandName').trim();
				const subcommand = param(context, itemIndex, 'subcommandName').trim();
				return subcommand === ''
					? chatInputApplicationCommandMention(command, id)
					: chatInputApplicationCommandMention(command, subcommand, id);
			}
			default:
				return userMention(id);
		}
	},
);

const TIMESTAMP_STYLES: ReadonlyArray<{ name: string; value: TimestampStylesString }> = [
	{ name: 'Full Date Short Time (Tuesday, 20 April 2021 16:20)', value: 'F' },
	{ name: 'Long Date (20 April 2021)', value: 'D' },
	{ name: 'Long Date Short Time (20 April 2021 16:20)', value: 'f' },
	{ name: 'Medium Time (16:20:30)', value: 'T' },
	{ name: 'Relative (2 Months Ago)', value: 'R' },
	{ name: 'Short Date (20/04/2021)', value: 'd' },
	{ name: 'Short Date Medium Time (20/04/2021, 16:20:30)', value: 'S' },
	{ name: 'Short Date Short Time (20/04/2021, 16:20)', value: 's' },
	{ name: 'Short Time (16:20)', value: 't' },
];

const formatTimestamp = utility(
	'formatTimestamp',
	'Format Timestamp',
	'Format a timestamp',
	'Show a date in each reader\'s own time zone and language',
	[
		{ displayName: 'Date', name: 'date', type: 'dateTime', default: '', required: true },
		{ displayName: 'Style', name: 'style', type: 'options', options: [...TIMESTAMP_STYLES], default: 'f' },
	],
	(context, itemIndex) => {
		const date = new Date(param(context, itemIndex, 'date'));
		if (Number.isNaN(date.getTime())) {
			throw new DiscordInputError(`"${param(context, itemIndex, 'date')}" is not a valid date`);
		}
		const style = TIMESTAMP_STYLES.find((candidate) => candidate.value === param(context, itemIndex, 'style'));
		return time(date, style?.value ?? 'f');
	},
);

const INLINE_STYLES: ReadonlyArray<[string, (value: string) => string]> = [
	['inlineCode', inlineCode],
	['bold', bold],
	['italic', italic],
	['underline', underline],
	['strikethrough', strikethrough],
	['spoiler', spoiler],
];

const formatText = utility(
	'formatText',
	'Format Text',
	'Format text with markdown',
	'Apply Discord markdown styles to a text',
	[
		{ displayName: 'Text', name: 'text', type: 'string', typeOptions: { rows: 2 }, default: '', required: true },
		{
			displayName: 'Styles',
			name: 'styles',
			type: 'multiOptions',
			options: [
				{ name: 'Block Quote', value: 'blockQuote' },
				{ name: 'Bold', value: 'bold' },
				{ name: 'Code Block', value: 'codeBlock' },
				{ name: 'Heading 1', value: 'heading1' },
				{ name: 'Heading 2', value: 'heading2' },
				{ name: 'Heading 3', value: 'heading3' },
				{ name: 'Inline Code', value: 'inlineCode' },
				{ name: 'Italic', value: 'italic' },
				{ name: 'Quote', value: 'quote' },
				{ name: 'Spoiler', value: 'spoiler' },
				{ name: 'Strikethrough', value: 'strikethrough' },
				{ name: 'Subtext', value: 'subtext' },
				{ name: 'Underline', value: 'underline' },
			],
			default: [],
		},
		{ displayName: 'Code Language', name: 'language', type: 'string', default: '', description: 'Syntax highlighting of a code block, e.g. js' },
		{ displayName: 'Link URL', name: 'url', type: 'string', default: '', description: 'Turns the text into a masked link' },
	],
	(context, itemIndex) => {
		const raw = context.getNodeParameter('styles', itemIndex, []);
		const styles = new Set(Array.isArray(raw) ? raw.map(String) : []);
		let result = param(context, itemIndex, 'text');
		for (const [style, apply] of INLINE_STYLES) {
			if (styles.has(style)) result = apply(result);
		}
		const url = param(context, itemIndex, 'url').trim();
		if (url !== '') result = hyperlink(result, url);
		if (styles.has('codeBlock')) {
			const language = param(context, itemIndex, 'language').trim();
			result = language === '' ? codeBlock(result) : codeBlock(language, result);
		}
		if (styles.has('heading1')) result = heading(result, HeadingLevel.One);
		else if (styles.has('heading2')) result = heading(result, HeadingLevel.Two);
		else if (styles.has('heading3')) result = heading(result, HeadingLevel.Three);
		if (styles.has('subtext')) result = subtext(result);
		if (styles.has('blockQuote')) result = blockQuote(result);
		else if (styles.has('quote')) result = quote(result);
		return result;
	},
);

const escapeMarkdownOperation = utility(
	'escapeMarkdown',
	'Escape Markdown',
	'Escape markdown in a text',
	'Show user input literally instead of as Discord markdown',
	[{ displayName: 'Text', name: 'text', type: 'string', typeOptions: { rows: 2 }, default: '', required: true }],
	(context, itemIndex) => escapeMarkdown(param(context, itemIndex, 'text')),
);

const decodeSnowflake = utility(
	'decodeSnowflake',
	'Decode Snowflake',
	'Decode a Discord ID',
	'Get the creation date hidden in any Discord ID',
	[{ displayName: 'ID', name: 'id', type: 'string', default: '', required: true }],
	(context, itemIndex) => {
		const id = parseSnowflake(param(context, itemIndex, 'id'), 'ID');
		const parts = SnowflakeUtil.deconstruct(id);
		return {
			id,
			created_at: new Date(Number(parts.timestamp)).toISOString(),
			timestamp_ms: Number(parts.timestamp),
			worker_id: Number(parts.workerId),
			process_id: Number(parts.processId),
			increment: Number(parts.increment),
		};
	},
);

const buildMessageLink = utility(
	'buildMessageLink',
	'Build Message Link',
	'Build a message link',
	'Link to a message from its IDs',
	[
		{ displayName: 'Server ID', name: 'guildId', type: 'string', default: '', description: 'Leave empty for a direct message' },
		{ displayName: 'Channel ID', name: 'channelId', type: 'string', default: '', required: true },
		{ displayName: 'Message ID', name: 'messageId', type: 'string', default: '', required: true },
	],
	(context, itemIndex) => {
		const channelId = parseSnowflake(param(context, itemIndex, 'channelId'), 'Channel ID');
		const messageId = parseSnowflake(param(context, itemIndex, 'messageId'), 'Message ID');
		const guild = param(context, itemIndex, 'guildId').trim();
		return guild === ''
			? messageLink(channelId, messageId)
			: messageLink(channelId, messageId, parseSnowflake(guild, 'Server ID'));
	},
);

const parseMessageLink = utility(
	'parseMessageLink',
	'Parse Message Link',
	'Parse a message link',
	'Get the server, channel and message IDs of a message link',
	[{ displayName: 'Link', name: 'link', type: 'string', default: '', required: true }],
	(context, itemIndex) => {
		const link = param(context, itemIndex, 'link');
		const parsed = parseDiscordLink(link);
		if (parsed?.messageId === undefined) {
			throw new DiscordInputError(`"${link}" is not a Discord message link`);
		}
		return { guild_id: parsed.guildId ?? null, channel_id: parsed.channelId, message_id: parsed.messageId };
	},
);

const PERMISSION_NAMES = Object.keys(PermissionFlagsBits).sort((a, b) => a.localeCompare(b));

const calculatePermissions = utility(
	'calculatePermissions',
	'Calculate Permissions',
	'Convert permissions',
	'Convert permission names to a bitfield, or a bitfield to names',
	[
		{
			displayName: 'Mode',
			name: 'mode',
			type: 'options',
			options: [
				{ name: 'Bitfield to Names', value: 'toNames' },
				{ name: 'Names to Bitfield', value: 'toBitfield' },
			],
			default: 'toBitfield',
		},
		{
			displayName: 'Permissions',
			name: 'permissions',
			type: 'multiOptions',
			options: PERMISSION_NAMES.map((name) => ({ name: name.replace(/([a-z])([A-Z])/g, '$1 $2'), value: name })),
			default: [],
			displayOptions: { show: { mode: ['toBitfield'] } },
		},
		{ displayName: 'Bitfield', name: 'bitfield', type: 'string', default: '0', displayOptions: { show: { mode: ['toNames'] } } },
	],
	(context, itemIndex) => {
		if (param(context, itemIndex, 'mode') === 'toNames') {
			const raw = param(context, itemIndex, 'bitfield').trim();
			if (!/^\d+$/.test(raw)) {
				throw new DiscordInputError(`"${raw}" is not a permission bitfield`);
			}
			return new PermissionsBitField(BigInt(raw)).toArray();
		}
		const raw = context.getNodeParameter('permissions', itemIndex, []);
		const names = (Array.isArray(raw) ? raw.map(String) : []).filter((name) => name in PermissionFlagsBits);
		return new PermissionsBitField(names.map((name) => PermissionFlagsBits[name as keyof typeof PermissionFlagsBits])).bitfield.toString();
	},
);

const cdn = new CDN();
const IMAGE_EXTENSIONS = ['gif', 'jpeg', 'jpg', 'png', 'webp'] as const;
type ImageExtension = (typeof IMAGE_EXTENSIONS)[number];
const IMAGE_SIZES = [16, 32, 64, 128, 256, 512, 1024, 2048, 4096] as const;
type ImageSize = (typeof IMAGE_SIZES)[number];

const buildCdnUrl = utility(
	'buildCdnUrl',
	'Build CDN URL',
	'Build an image URL',
	'Get the URL of an avatar, server icon, banner, emoji or sticker',
	[
		{
			displayName: 'Image',
			name: 'kind',
			type: 'options',
			options: [
				{ name: 'Default Avatar', value: 'defaultAvatar' },
				{ name: 'Emoji', value: 'emoji' },
				{ name: 'Server Banner', value: 'guildBanner' },
				{ name: 'Server Icon', value: 'guildIcon' },
				{ name: 'Sticker', value: 'sticker' },
				{ name: 'User Avatar', value: 'userAvatar' },
				{ name: 'User Banner', value: 'userBanner' },
			],
			default: 'userAvatar',
		},
		{ displayName: 'ID', name: 'id', type: 'string', default: '', required: true, description: 'User, server, emoji or sticker ID' },
		{ displayName: 'Hash', name: 'hash', type: 'string', default: '', displayOptions: { show: { kind: ['userAvatar', 'userBanner', 'guildIcon', 'guildBanner'] } } },
		{
			displayName: 'Size',
			name: 'size',
			type: 'options',
			options: IMAGE_SIZES.map((size) => ({ name: String(size), value: size })),
			default: 512,
			displayOptions: { hide: { kind: ['defaultAvatar', 'sticker'] } },
		},
		{
			displayName: 'Format',
			name: 'extension',
			type: 'options',
			options: IMAGE_EXTENSIONS.map((extension) => ({ name: extension.toUpperCase(), value: extension })),
			default: 'png',
			displayOptions: { hide: { kind: ['defaultAvatar', 'sticker'] } },
		},
	],
	(context, itemIndex) => {
		const id = parseSnowflake(param(context, itemIndex, 'id'), 'ID');
		const hash = param(context, itemIndex, 'hash').trim();
		const sizeValue = integer(context.getNodeParameter('size', itemIndex, 512));
		const size = IMAGE_SIZES.find((candidate) => candidate === sizeValue) ?? 512;
		const extensionValue = param(context, itemIndex, 'extension');
		const extension: ImageExtension = IMAGE_EXTENSIONS.find((candidate) => candidate === extensionValue) ?? 'png';
		const options: { size: ImageSize; extension: ImageExtension } = { size, extension };
		const needHash = (): string => {
			if (hash === '') throw new DiscordInputError('This image needs its hash');
			return hash;
		};
		switch (param(context, itemIndex, 'kind')) {
			case 'defaultAvatar':
				return cdn.defaultAvatar(Number((BigInt(id) >> 22n) % 6n));
			case 'emoji':
				return cdn.emoji(id, extension === 'webp' ? { size, extension: 'webp' } : { size, extension });
			case 'sticker':
				return cdn.sticker(id);
			case 'guildIcon':
				return cdn.icon(id, needHash(), options);
			case 'guildBanner':
			case 'userBanner':
				return cdn.banner(id, needHash(), options);
			default:
				return cdn.avatar(id, needHash(), options);
		}
	},
);

export const utilityResource: ResourceDefinition = {
	value: 'utility',
	name: 'Utility',
	operations: [
		formatMention,
		formatTimestamp,
		formatText,
		escapeMarkdownOperation,
		decodeSnowflake,
		buildMessageLink,
		parseMessageLink,
		calculatePermissions,
		buildCdnUrl,
	],
};
```

- [ ] **Step 8 : Implémenter `nodes/DiscordBot/resources/index.ts`**

```ts
import type { ResourceDefinition } from '../types';
import { utilityResource } from './utility';

/** Every resource of the Discord Bot node, in display order. */
export const RESOURCES: readonly ResourceDefinition[] = [utilityResource];
```

- [ ] **Step 9 : Implémenter `nodes/DiscordBot/DiscordBot.node.ts`**

```ts
import {
	NodeConnectionTypes,
	type IExecuteFunctions,
	type INodeExecutionData,
	type INodeType,
	type INodeTypeDescription,
} from 'n8n-workflow';
import { RESOURCES } from './resources';
import { resourceProperties, runOperations } from './router';

export class DiscordBot implements INodeType {
	description: INodeTypeDescription = {
		displayName: 'Discord Bot',
		name: 'discordBot',
		icon: { light: 'file:../../icons/discord.svg', dark: 'file:../../icons/discord.dark.svg' },
		group: ['output'],
		version: 1,
		subtitle: '={{$parameter["operation"] + ": " + $parameter["resource"]}}',
		description: 'Send messages and manage a Discord bot built on discord.js',
		defaults: {
			name: 'Discord Bot',
		},
		usableAsTool: true,
		inputs: [NodeConnectionTypes.Main],
		outputs: [NodeConnectionTypes.Main],
		credentials: [
			{
				name: 'discordBotApi',
				required: true,
				displayOptions: { hide: { resource: ['utility'] } },
			},
		],
		properties: [
			{
				displayName: 'Resource',
				name: 'resource',
				type: 'options',
				noDataExpression: true,
				options: [...RESOURCES]
					.sort((a, b) => a.name.localeCompare(b.name))
					.map((resource) => ({ name: resource.name, value: resource.value })),
				default: 'message',
			},
			...RESOURCES.flatMap((resource) => resourceProperties(resource)),
		],
	};

	async execute(this: IExecuteFunctions): Promise<INodeExecutionData[][]> {
		return await runOperations(this, RESOURCES);
	}
}
```

> Le `default: 'message'` du sélecteur de ressource ne pointe sur une ressource existante qu'à partir de la Task 8 ; jusque-là n8n affiche la première option (Utility). Le test de la Task 8 vérifie que la valeur par défaut existe.

- [ ] **Step 10 : Codex `nodes/DiscordBot/DiscordBot.node.json` et enregistrement**

```json
{
	"node": "@justonemonkey/n8n-nodes-discord.discordBot",
	"nodeVersion": "1.0",
	"codexVersion": "1.0",
	"categories": ["Communication"],
	"resources": {
		"credentialDocumentation": [
			{
				"url": "https://github.com/JustOMonkey/n8n-nodes-discord#credentials"
			}
		],
		"primaryDocumentation": [
			{
				"url": "https://github.com/JustOMonkey/n8n-nodes-discord#discord-bot"
			}
		]
	}
}
```

Dans `package.json`, remplacer le tableau `n8n.nodes` par :

```json
		"nodes": [
			"dist/nodes/DiscordBot/DiscordBot.node.js",
			"dist/nodes/DiscordBotTrigger/DiscordBotTrigger.node.js"
		]
```

- [ ] **Step 11 : Vérifier que les tests passent**

Run : `npx vitest run test/action`
Attendu : PASS (router : 4, utility : 10, node : 4). Si un résultat de formatter diffère du test (ex. `escapeMarkdown`, `time`, URL CDN), aligner l'attendu sur la sortie réelle de discord.js 14.27 — c'est elle que Discord interprète — et noter l'écart dans le registre.

- [ ] **Step 12 : Prettier, typecheck, lint, build, commit**

Run : `npx prettier --write nodes test package.json && npx tsc --noEmit -p tsconfig.json && npm run lint && npm run build`
Attendu : aucune erreur ; corriger ce que les règles `n8n-nodes-base` signalent dans `nodes/DiscordBot/**` (casse, ponctuation des descriptions, tri) sans changer les noms de paramètres.

```bash
git add nodes test package.json
git commit -m "feat: add Discord Bot action node with operation router and utility resource" -m "Co-Authored-By: Claude Opus 5.5 (1M context) <noreply@anthropic.com>"
```

---

### Task 8 : Sélecteurs, recherche de serveurs / salons et opérations Message d'écriture

**Files:**
- Create: `nodes/DiscordBot/locators.ts`, `nodes/DiscordBot/listSearch.ts`, `nodes/DiscordBot/resources/message/common.ts`, `nodes/DiscordBot/resources/message/write.ts`, `nodes/DiscordBot/resources/message/index.ts`
- Modify: `nodes/DiscordBot/resources/index.ts`, `nodes/DiscordBot/DiscordBot.node.ts` (`methods.listSearch`)
- Test: `test/action/locators.test.ts`, `test/action/listSearch.test.ts`, `test/action/message-write.test.ts`

**Interfaces:**
- Consumes : `OperationContext`, `OperationDefinition`, `ResourceDefinition`, `fakeContext`, `FakeRest`, `messageProperties`, `readMessageInput`, `buildMessage`, `parseDiscordLink`, `parseSnowflake`, `snowflakeDate`, `DiscordInputError`, `RestLike`, `parseCredentials`, `DiscordConnectionRegistry`, `toJson`, `objects`, `getString`, `isJsonObject`.
- Produces :
  - `guildLocator(): INodeProperties`, `channelLocator(name?, displayName?, required?): INodeProperties`, `messageLocator(): INodeProperties`
  - `readGuildId(context, itemIndex, name?): string | undefined`, `readChannelId(context, itemIndex, name?): string`, `readMessageRef(context, itemIndex): { channelId: string; messageId: string }`
  - `listGuilds(rest: RestLike, filter?: string): Promise<INodeListSearchItems[]>`, `listChannels(rest: RestLike, guildIds: string[], filter?: string): Promise<INodeListSearchItems[]>`, `searchGuilds`, `searchChannels` (méthodes `listSearch` n8n), `clearListCache()` (tests)
  - `messageResource: ResourceDefinition` (enrichi en Tasks 9-10), opérations `send`, `reply`, `forward`, `edit`, `delete`, `deleteMany`
  - `sendBuilt(rest, channelId, built: BuiltMessage, extra?: JsonObject): Promise<JsonObject>`, `openDmChannel(rest, userId): Promise<string>`, `messageJson(value: unknown): JsonObject`

- [ ] **Step 1 : Écrire les tests en échec**

`test/action/locators.test.ts` :

```ts
import { describe, expect, it } from 'vitest';
import { readChannelId, readGuildId, readMessageRef } from '../../nodes/DiscordBot/locators';
import { fakeContext } from '../helpers/fakeContext';

const rl = (mode: string, value: string) => ({ __rl: true, mode, value });

describe('locators (Review Focus 2)', () => {
	it('reads IDs from list, ID and URL modes', () => {
		expect(readChannelId(fakeContext({ channel: rl('list', '222222222222222222') }), 0)).toBe('222222222222222222');
		expect(readChannelId(fakeContext({ channel: rl('id', '<#222222222222222222>') }), 0)).toBe('222222222222222222');
		expect(
			readChannelId(fakeContext({ channel: rl('url', 'https://ptb.discord.com/channels/111111111111111111/222222222222222222') }), 0),
		).toBe('222222222222222222');
		expect(readGuildId(fakeContext({ guild: rl('id', '') }), 0)).toBeUndefined();
	});

	it('takes the channel from a message link and ignores the channel field', () => {
		expect(
			readMessageRef(
				fakeContext({
					channel: rl('id', '999999999999999999'),
					message: rl('url', 'https://discord.com/channels/111111111111111111/222222222222222222/333333333333333333'),
				}),
				0,
			),
		).toEqual({ channelId: '222222222222222222', messageId: '333333333333333333' });
	});

	it('needs a channel when the message is given by ID', () => {
		expect(readMessageRef(fakeContext({ channel: rl('id', '222222222222222222'), message: rl('id', '333333333333333333') }), 0)).toEqual({
			channelId: '222222222222222222',
			messageId: '333333333333333333',
		});
		expect(() => readMessageRef(fakeContext({ channel: rl('id', ''), message: rl('id', '333333333333333333') }), 0)).toThrow(
			'Channel must be a Discord ID',
		);
	});
});
```

`test/action/listSearch.test.ts` :

```ts
import { beforeEach, describe, expect, it } from 'vitest';
import { clearListCache, listChannels, listGuilds } from '../../nodes/DiscordBot/listSearch';
import { FakeRest } from '../helpers/fakeRest';

beforeEach(() => clearListCache());

function rest() {
	return new FakeRest()
		.respond('GET', '/users/@me/guilds', [
			{ id: '111111111111111111', name: 'Gaming' },
			{ id: '222222222222222222', name: 'Work' },
		])
		.respond('GET', '/guilds/111111111111111111/channels', [
			{ id: '1', name: 'general', type: 0, position: 1 },
			{ id: '2', name: 'Text', type: 4, position: 0 },
			{ id: '3', name: 'Lounge', type: 2, position: 2 },
			{ id: '4', name: 'ideas', type: 15, position: 3 },
		])
		.respond('GET', '/guilds/111111111111111111/threads/active', { threads: [{ id: '5', name: 'bug-42', type: 11 }] });
}

describe('listGuilds', () => {
	it('lists and filters the servers of the bot', async () => {
		expect(await listGuilds(rest() as never, 'wor')).toEqual([{ name: 'Work', value: '222222222222222222' }]);
	});
});

describe('listChannels', () => {
	it('lists the channels a message can be sent to, threads included', async () => {
		expect(await listChannels(rest() as never, ['111111111111111111'])).toEqual([
			{ name: 'Gaming › #general', value: '1' },
			{ name: 'Gaming › 🔊 Lounge', value: '3' },
			{ name: 'Gaming › 🧵 bug-42', value: '5' },
		]);
	});

	it('filters by name and caches the answers for 30 seconds', async () => {
		const fake = rest();
		await listChannels(fake as never, ['111111111111111111'], 'gen');
		expect(await listChannels(fake as never, ['111111111111111111'], 'gen')).toEqual([
			{ name: 'Gaming › #general', value: '1' },
		]);
		expect(fake.calls.filter((call) => call.route === '/guilds/111111111111111111/channels')).toHaveLength(1);
	});
});
```

`test/action/message-write.test.ts` :

```ts
import { describe, expect, it } from 'vitest';
import { messageResource } from '../../nodes/DiscordBot/resources/message';
import type { ItemOutput, OperationDefinition } from '../../nodes/DiscordBot/types';
import { fakeContext } from '../helpers/fakeContext';
import { FakeRest } from '../helpers/fakeRest';

const operation = (value: string): OperationDefinition => {
	const found = messageResource.operations.find((candidate) => candidate.value === value);
	if (found === undefined) throw new Error(`missing ${value}`);
	return found;
};

const rl = (value: string, mode = 'id') => ({ __rl: true, mode, value });
const CHANNEL = '222222222222222222';
const MESSAGE = '333333333333333333';
const recentId = (): string => (BigInt(Date.now() - 1420070400000) << 22n).toString();
const oldId = (): string => (BigInt(Date.now() - 15 * 24 * 3600 * 1000 - 1420070400000) << 22n).toString();

async function run(value: string, parameters: Record<string, unknown>, fake = new FakeRest()) {
	const output = await operation(value).execute(fakeContext(parameters, { rest: fake }), 0);
	return { fake, output: (Array.isArray(output) ? output : [output]) as ItemOutput[] };
}

describe('message write operations', () => {
	it('sends a message to a channel', async () => {
		const fake = new FakeRest().respond('POST', `/channels/${CHANNEL}/messages`, { id: MESSAGE, content: 'Hi' });
		const { output } = await run('send', { target: 'channel', channel: rl(CHANNEL), messageMode: 'ui', content: 'Hi' }, fake);
		expect(fake.calls).toEqual([{ method: 'POST', route: `/channels/${CHANNEL}/messages`, body: { content: 'Hi' } }]);
		expect(output[0].json).toEqual({ id: MESSAGE, content: 'Hi' });
	});

	it('opens a DM channel to message a user', async () => {
		const fake = new FakeRest().respond('POST', '/users/@me/channels', { id: '444444444444444444' });
		await run('send', { target: 'user', userId: '<@123456789012345678>', messageMode: 'ui', content: 'Hi' }, fake);
		expect(fake.calls.map((call) => [call.method, call.route, call.body])).toEqual([
			['POST', '/users/@me/channels', { recipient_id: '123456789012345678' }],
			['POST', '/channels/444444444444444444/messages', { content: 'Hi' }],
		]);
	});

	it('uploads files with the message', async () => {
		const fake = new FakeRest();
		const context = fakeContext(
			{
				target: 'channel',
				channel: rl(CHANNEL),
				messageMode: 'ui',
				content: 'Report',
				'files.file': [{ source: 'binary', binaryProperty: 'data', spoiler: false }],
			},
			{ rest: fake, files: { data: { data: Buffer.from('pdf'), fileName: 'report.pdf', mimeType: 'application/pdf' } } },
		);
		await operation('send').execute(context, 0);
		expect(fake.calls[0].files).toEqual([{ name: 'report.pdf', data: Buffer.from('pdf'), contentType: 'application/pdf' }]);
		expect(fake.calls[0].body).toEqual({ content: 'Report', attachments: [{ id: 0, filename: 'report.pdf' }] });
	});

	it('replies to a message', async () => {
		const { fake } = await run('reply', {
			channel: rl(CHANNEL),
			message: rl(MESSAGE),
			messageMode: 'ui',
			content: 'Answer',
			failIfNotExists: false,
		});
		expect(fake.calls[0].body).toEqual({
			content: 'Answer',
			message_reference: { message_id: MESSAGE, channel_id: CHANNEL, fail_if_not_exists: false },
		});
	});

	it('forwards a message to another channel', async () => {
		const { fake } = await run('forward', {
			channel: rl(CHANNEL),
			message: rl(MESSAGE),
			targetChannel: rl('555555555555555555'),
		});
		expect(fake.calls).toEqual([
			{
				method: 'POST',
				route: '/channels/555555555555555555/messages',
				body: { message_reference: { type: 1, message_id: MESSAGE, channel_id: CHANNEL } },
			},
		]);
	});

	it('edits a message and keeps its attachments', async () => {
		const fake = new FakeRest().respond('GET', `/channels/${CHANNEL}/messages/${MESSAGE}`, {
			id: MESSAGE,
			attachments: [{ id: '777777777777777777', filename: 'old.png' }],
		});
		const context = fakeContext(
			{
				channel: rl(CHANNEL),
				message: rl(MESSAGE),
				messageMode: 'ui',
				content: 'Edited',
				keepAttachments: true,
				'files.file': [{ source: 'binary', binaryProperty: 'data', spoiler: false }],
			},
			{ rest: fake, files: { data: { data: Buffer.from('n'), fileName: 'new.png' } } },
		);
		await operation('edit').execute(context, 0);
		expect(fake.calls[1]).toMatchObject({
			method: 'PATCH',
			route: `/channels/${CHANNEL}/messages/${MESSAGE}`,
			body: { content: 'Edited', attachments: [{ id: '777777777777777777' }, { id: 0, filename: 'new.png' }] },
		});
	});

	it('deletes a message', async () => {
		const { fake, output } = await run('delete', { channel: rl(CHANNEL), message: rl(MESSAGE) });
		expect(fake.calls).toEqual([{ method: 'DELETE', route: `/channels/${CHANNEL}/messages/${MESSAGE}` }]);
		expect(output[0].json).toEqual({ success: true, id: MESSAGE });
	});

	it('bulk deletes recent messages and deletes a single one directly (Review Focus 3)', async () => {
		const [a, b] = [recentId(), (BigInt(recentId()) + 1n).toString()];
		const many = await run('deleteMany', { channel: rl(CHANNEL), messageIds: `${a}, ${b}` });
		expect(many.fake.calls).toEqual([
			{ method: 'POST', route: `/channels/${CHANNEL}/messages/bulk-delete`, body: { messages: [a, b] } },
		]);
		expect(many.output[0].json).toEqual({ success: true, channel_id: CHANNEL, deleted: [a, b] });
		const single = await run('deleteMany', { channel: rl(CHANNEL), messageIds: a });
		expect(single.fake.calls).toEqual([{ method: 'DELETE', route: `/channels/${CHANNEL}/messages/${a}` }]);
		const old = oldId();
		await expect(run('deleteMany', { channel: rl(CHANNEL), messageIds: `${a}, ${old}` })).rejects.toThrow(
			`Messages older than 14 days cannot be bulk deleted: ${old}`,
		);
		const tooMany = Array.from({ length: 101 }, (_, index) => (BigInt(a) + BigInt(index)).toString()).join(',');
		await expect(run('deleteMany', { channel: rl(CHANNEL), messageIds: tooMany })).rejects.toThrow(
			'Delete Many accepts at most 100 message IDs, got 101',
		);
	});
});
```

- [ ] **Step 2 : Vérifier que les tests échouent**

Run : `npx vitest run test/action/locators.test.ts test/action/listSearch.test.ts test/action/message-write.test.ts`
Attendu : FAIL — modules `locators`, `listSearch`, `resources/message` introuvables.

- [ ] **Step 3 : Implémenter `nodes/DiscordBot/locators.ts`**

```ts
import type { INodeProperties } from 'n8n-workflow';
import { DiscordInputError } from '../../shared/api/errors';
import { parseDiscordLink, parseSnowflake } from '../../shared/api/resolvers';
import { isJsonObject } from '../../shared/events/json';
import type { OperationContext } from './context';

const ID_PATTERN = '^\\s*(<[@#][!&]?)?\\d{17,20}>?\\s*$';
const LINK_PATTERN = 'https?:\\/\\/(?:(?:ptb|canary)\\.)?discord(?:app)?\\.com\\/channels\\/(?:\\d+|@me)\\/\\d+';

const idMode = (placeholder: string) => ({
	displayName: 'By ID',
	name: 'id',
	type: 'string' as const,
	placeholder,
	validation: [{ type: 'regex' as const, properties: { regex: ID_PATTERN, errorMessage: 'Not a valid Discord ID' } }],
});

export function guildLocator(): INodeProperties {
	return {
		displayName: 'Server',
		name: 'guild',
		type: 'resourceLocator',
		default: { mode: 'list', value: '' },
		modes: [
			{ displayName: 'From List', name: 'list', type: 'list', typeOptions: { searchListMethod: 'searchGuilds', searchable: true } },
			idMode('111111111111111111'),
		],
	};
}

export function channelLocator(name = 'channel', displayName = 'Channel', required = true): INodeProperties {
	return {
		displayName,
		name,
		type: 'resourceLocator',
		required,
		default: { mode: 'list', value: '' },
		modes: [
			{ displayName: 'From List', name: 'list', type: 'list', typeOptions: { searchListMethod: 'searchChannels', searchable: true } },
			idMode('222222222222222222'),
			{
				displayName: 'By URL',
				name: 'url',
				type: 'string',
				placeholder: 'https://discord.com/channels/111111111111111111/222222222222222222',
				validation: [{ type: 'regex', properties: { regex: LINK_PATTERN, errorMessage: 'Not a Discord channel link' } }],
			},
		],
	};
}

export function messageLocator(): INodeProperties {
	return {
		displayName: 'Message',
		name: 'message',
		type: 'resourceLocator',
		required: true,
		default: { mode: 'url', value: '' },
		description: 'A message link (Discord → right-click → Copy Message Link) also sets the channel',
		modes: [
			{
				displayName: 'By URL',
				name: 'url',
				type: 'string',
				placeholder: 'https://discord.com/channels/111111111111111111/222222222222222222/333333333333333333',
				validation: [
					{ type: 'regex', properties: { regex: `${LINK_PATTERN}\\/\\d+`, errorMessage: 'Not a Discord message link' } },
				],
			},
			idMode('333333333333333333'),
		],
	};
}

interface LocatorValue {
	mode: string;
	value: string;
}

function locatorValue(raw: unknown): LocatorValue {
	if (isJsonObject(raw)) {
		return { mode: typeof raw.mode === 'string' ? raw.mode : 'id', value: String(raw.value ?? '').trim() };
	}
	return { mode: 'id', value: String(raw ?? '').trim() };
}

function idFromLocator(locator: LocatorValue, what: string, pick: 'channel' | 'message'): string {
	if (locator.mode === 'url') {
		const link = parseDiscordLink(locator.value);
		const id = pick === 'channel' ? link?.channelId : link?.messageId;
		if (id === undefined) {
			throw new DiscordInputError(`"${locator.value}" is not a Discord ${pick} link`);
		}
		return id;
	}
	return parseSnowflake(locator.value, what);
}

export function readGuildId(context: OperationContext, itemIndex: number, name = 'guild'): string | undefined {
	const locator = locatorValue(context.getNodeParameter(name, itemIndex, ''));
	return locator.value === '' ? undefined : parseSnowflake(locator.value, 'Server');
}

export function readChannelId(context: OperationContext, itemIndex: number, name = 'channel'): string {
	return idFromLocator(locatorValue(context.getNodeParameter(name, itemIndex, '')), 'Channel', 'channel');
}

export function readMessageRef(context: OperationContext, itemIndex: number): { channelId: string; messageId: string } {
	const message = locatorValue(context.getNodeParameter('message', itemIndex, ''));
	if (message.mode === 'url') {
		const link = parseDiscordLink(message.value);
		if (link?.messageId === undefined) {
			throw new DiscordInputError(`"${message.value}" is not a Discord message link`);
		}
		return { channelId: link.channelId, messageId: link.messageId };
	}
	return {
		channelId: readChannelId(context, itemIndex),
		messageId: parseSnowflake(message.value, 'Message'),
	};
}
```

- [ ] **Step 4 : Implémenter `nodes/DiscordBot/listSearch.ts`**

```ts
import { ChannelType, Routes } from 'discord.js';
import type { ILoadOptionsFunctions, INodeListSearchItems, INodeListSearchResult } from 'n8n-workflow';
import type { RestLike } from '../../shared/connection/client';
import { parseCredentials } from '../../shared/connection/options';
import { DiscordConnectionRegistry } from '../../shared/connection/registry';
import { getString, isJsonObject, objects, type JsonObject } from '../../shared/events/json';

const CACHE_TTL_MS = 30_000;
const MAX_GUILDS_SCANNED = 10;
const cache = new Map<string, { expires: number; value: JsonObject[] }>();

const SENDABLE: ReadonlyMap<number, string> = new Map([
	[ChannelType.GuildText, '#'],
	[ChannelType.GuildAnnouncement, '📢 '],
	[ChannelType.GuildVoice, '🔊 '],
	[ChannelType.GuildStageVoice, '🎙️ '],
	[ChannelType.PublicThread, '🧵 '],
	[ChannelType.PrivateThread, '🧵 '],
	[ChannelType.AnnouncementThread, '🧵 '],
]);

export function clearListCache(): void {
	cache.clear();
}

/** GET with a 30 s cache keyed by REST client and route, so typing in the list stays cheap. */
async function cachedList(rest: RestLike, route: string, key: string, pick: (body: unknown) => unknown): Promise<JsonObject[]> {
	const cacheKey = `${key}:${route}`;
	const hit = cache.get(cacheKey);
	if (hit !== undefined && hit.expires > Date.now()) {
		return hit.value;
	}
	const value = objects(pick(await rest.get(route)));
	cache.set(cacheKey, { expires: Date.now() + CACHE_TTL_MS, value });
	return value;
}

const restKeys = new WeakMap<object, string>();
let restCounter = 0;

function keyOf(rest: RestLike): string {
	let key = restKeys.get(rest);
	if (key === undefined) {
		restCounter += 1;
		key = `rest-${restCounter}`;
		restKeys.set(rest, key);
	}
	return key;
}

function matches(name: string, filter?: string): boolean {
	return filter === undefined || filter.trim() === '' || name.toLowerCase().includes(filter.trim().toLowerCase());
}

export async function listGuilds(rest: RestLike, filter?: string): Promise<INodeListSearchItems[]> {
	const guilds = await cachedList(rest, Routes.userGuilds(), keyOf(rest), (body) => body);
	return guilds
		.map((guild) => ({ name: getString(guild, 'name') ?? '', value: getString(guild, 'id') ?? '' }))
		.filter((guild) => guild.value !== '' && matches(guild.name, filter));
}

export async function listChannels(rest: RestLike, guildIds: string[], filter?: string): Promise<INodeListSearchItems[]> {
	const guilds = await cachedList(rest, Routes.userGuilds(), keyOf(rest), (body) => body);
	const names = new Map(guilds.map((guild) => [getString(guild, 'id'), getString(guild, 'name') ?? '']));
	const results: INodeListSearchItems[] = [];
	for (const guildId of guildIds.slice(0, MAX_GUILDS_SCANNED)) {
		const channels = await cachedList(rest, Routes.guildChannels(guildId), keyOf(rest), (body) => body);
		const threads = await cachedList(rest, Routes.guildActiveThreads(guildId), keyOf(rest), (body) =>
			isJsonObject(body) ? body.threads : [],
		);
		const sorted = [...channels].sort((a, b) => Number(a.position ?? 0) - Number(b.position ?? 0));
		for (const channel of [...sorted, ...threads]) {
			const prefix = typeof channel.type === 'number' ? SENDABLE.get(channel.type) : undefined;
			const name = getString(channel, 'name') ?? '';
			const id = getString(channel, 'id');
			if (prefix === undefined || id === undefined || !matches(name, filter)) continue;
			results.push({ name: `${names.get(guildId) ?? guildId} › ${prefix}${name}`, value: id });
		}
	}
	return results;
}

async function withListRest<T>(context: ILoadOptionsFunctions, fn: (rest: RestLike) => Promise<T>): Promise<T> {
	const options = parseCredentials(await context.getCredentials('discordBotApi'));
	return await DiscordConnectionRegistry.global().withRest(options, fn);
}

export async function searchGuilds(this: ILoadOptionsFunctions, filter?: string): Promise<INodeListSearchResult> {
	return { results: await withListRest(this, async (rest) => await listGuilds(rest, filter)) };
}

export async function searchChannels(this: ILoadOptionsFunctions, filter?: string): Promise<INodeListSearchResult> {
	const guild = this.getCurrentNodeParameter('guild', { extractValue: true });
	return {
		results: await withListRest(this, async (rest) => {
			const guildIds =
				typeof guild === 'string' && guild.trim() !== ''
					? [guild.trim()]
					: (await listGuilds(rest)).map((entry) => String(entry.value));
			return await listChannels(rest, guildIds, filter);
		}),
	};
}
```


- [ ] **Step 5 : Implémenter `nodes/DiscordBot/resources/message/common.ts`**

```ts
import { Routes, type RawFile } from 'discord.js';
import type { BuiltMessage } from '../../../../shared/builders/message/types';
import type { RestLike } from '../../../../shared/connection/client';
import { isJsonObject, toJson, type JsonObject } from '../../../../shared/events/json';
import { parseSnowflake } from '../../../../shared/api/resolvers';

export function messageJson(value: unknown): JsonObject {
	return isJsonObject(value) ? value : toJson({ value });
}

function filesOption(files: RawFile[]): { files?: RawFile[] } {
	return files.length > 0 ? { files } : {};
}

export async function sendBuilt(
	rest: RestLike,
	channelId: string,
	built: BuiltMessage,
	extra: JsonObject = {},
): Promise<JsonObject> {
	return messageJson(
		await rest.post(Routes.channelMessages(channelId), { body: { ...built.body, ...extra }, ...filesOption(built.files) }),
	);
}

export async function patchBuilt(rest: RestLike, channelId: string, messageId: string, built: BuiltMessage): Promise<JsonObject> {
	return messageJson(
		await rest.patch(Routes.channelMessage(channelId, messageId), { body: built.body, ...filesOption(built.files) }),
	);
}

/** Direct messages go through a DM channel the bot opens with the user. */
export async function openDmChannel(rest: RestLike, user: string): Promise<string> {
	const channel = messageJson(await rest.post(Routes.userChannels(), { body: { recipient_id: parseSnowflake(user, 'User') } }));
	return String(channel.id);
}
```

- [ ] **Step 6 : Implémenter `nodes/DiscordBot/resources/message/write.ts`**

```ts
import { MessageReferenceType, Routes } from 'discord.js';
import type { INodeProperties } from 'n8n-workflow';
import { DiscordInputError } from '../../../../shared/api/errors';
import { parseSnowflake, snowflakeDate } from '../../../../shared/api/resolvers';
import { buildMessage } from '../../../../shared/builders/message/build';
import { messageProperties } from '../../../../shared/builders/message/description';
import { readMessageInput } from '../../../../shared/builders/message/read';
import { parseIdList } from '../../../../shared/events/filters';
import { isJsonObject, objects } from '../../../../shared/events/json';
import { channelLocator, messageLocator, readChannelId, readMessageRef } from '../../locators';
import type { OperationDefinition } from '../../types';
import { messageJson, openDmChannel, patchBuilt, sendBuilt } from './common';

const BULK_DELETE_MAX = 100;
const BULK_DELETE_MAX_AGE_MS = 14 * 24 * 3600 * 1000;

const BUILDER = messageProperties({});
const MESSAGE_REF: INodeProperties[] = [
	channelLocator('channel', 'Channel', false),
	messageLocator(),
];

export const send: OperationDefinition = {
	value: 'send',
	name: 'Send',
	action: 'Send a message',
	description: 'Send a message to a channel, thread or user',
	needsCredentials: true,
	properties: [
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
		...BUILDER,
	],
	execute: async (context, itemIndex) => {
		const built = buildMessage(await readMessageInput(context, itemIndex));
		const target = context.getNodeParameter('target', itemIndex, 'channel');
		return await context.withRest(async (rest) => {
			const channelId =
				target === 'user'
					? await openDmChannel(rest, String(context.getNodeParameter('userId', itemIndex, '')))
					: readChannelId(context, itemIndex);
			return { json: await sendBuilt(rest, channelId, built) };
		});
	},
};

export const reply: OperationDefinition = {
	value: 'reply',
	name: 'Reply',
	action: 'Reply to a message',
	description: 'Send a message that quotes another message',
	needsCredentials: true,
	properties: [
		...MESSAGE_REF,
		{
			displayName: 'Fail If Message Is Gone',
			name: 'failIfNotExists',
			type: 'boolean',
			default: true,
			description: 'Whether to fail when the replied message was deleted, instead of sending a plain message',
		},
		...BUILDER,
	],
	execute: async (context, itemIndex) => {
		const { channelId, messageId } = readMessageRef(context, itemIndex);
		const built = buildMessage(await readMessageInput(context, itemIndex));
		const reference = {
			message_id: messageId,
			channel_id: channelId,
			fail_if_not_exists: context.getNodeParameter('failIfNotExists', itemIndex, true) !== false,
		};
		return await context.withRest(async (rest) => ({
			json: await sendBuilt(rest, channelId, built, { message_reference: reference }),
		}));
	},
};

export const forward: OperationDefinition = {
	value: 'forward',
	name: 'Forward',
	action: 'Forward a message',
	description: 'Forward a message to another channel',
	needsCredentials: true,
	properties: [...MESSAGE_REF, channelLocator('targetChannel', 'Forward To')],
	execute: async (context, itemIndex) => {
		const { channelId, messageId } = readMessageRef(context, itemIndex);
		const target = readChannelId(context, itemIndex, 'targetChannel');
		return await context.withRest(async (rest) => ({
			json: messageJson(
				await rest.post(Routes.channelMessages(target), {
					body: {
						message_reference: { type: MessageReferenceType.Forward, message_id: messageId, channel_id: channelId },
					},
				}),
			),
		}));
	},
};

export const edit: OperationDefinition = {
	value: 'edit',
	name: 'Edit',
	action: 'Edit a message',
	description: 'Change a message sent by the bot',
	needsCredentials: true,
	properties: [
		...MESSAGE_REF,
		{
			displayName: 'Keep Existing Attachments',
			name: 'keepAttachments',
			type: 'boolean',
			default: true,
			description: 'Whether files already on the message stay when new files are added',
		},
		...BUILDER,
	],
	execute: async (context, itemIndex) => {
		const { channelId, messageId } = readMessageRef(context, itemIndex);
		const built = buildMessage(await readMessageInput(context, itemIndex));
		return await context.withRest(async (rest) => {
			if (built.files.length > 0 && context.getNodeParameter('keepAttachments', itemIndex, true) !== false) {
				const current = messageJson(await rest.get(Routes.channelMessage(channelId, messageId)));
				const kept = objects(current.attachments).map((attachment) => ({ id: attachment.id }));
				const added = Array.isArray(built.body.attachments) ? built.body.attachments.filter(isJsonObject) : [];
				built.body.attachments = [...kept, ...added];
			}
			return { json: await patchBuilt(rest, channelId, messageId, built) };
		});
	},
};

export const remove: OperationDefinition = {
	value: 'delete',
	name: 'Delete',
	action: 'Delete a message',
	description: 'Delete one message',
	needsCredentials: true,
	properties: MESSAGE_REF,
	execute: async (context, itemIndex) => {
		const { channelId, messageId } = readMessageRef(context, itemIndex);
		await context.withRest(async (rest) => await rest.delete(Routes.channelMessage(channelId, messageId)));
		return { json: { success: true, id: messageId } };
	},
};

export const deleteMany: OperationDefinition = {
	value: 'deleteMany',
	name: 'Delete Many',
	action: 'Delete many messages',
	description: 'Delete up to 100 messages younger than 14 days at once',
	needsCredentials: true,
	properties: [
		channelLocator(),
		{
			displayName: 'Message IDs',
			name: 'messageIds',
			type: 'string',
			default: '',
			required: true,
			description: 'Comma-separated message IDs, or an array from an expression',
		},
	],
	execute: async (context, itemIndex) => {
		const channelId = readChannelId(context, itemIndex);
		const ids = parseIdList(context.getNodeParameter('messageIds', itemIndex, '')).map((id) =>
			parseSnowflake(id, 'Message ID'),
		);
		if (ids.length === 0) {
			throw new DiscordInputError('Add at least one message ID');
		}
		if (ids.length > BULK_DELETE_MAX) {
			throw new DiscordInputError(`Delete Many accepts at most ${BULK_DELETE_MAX} message IDs, got ${ids.length}`);
		}
		await context.withRest(async (rest) => {
			if (ids.length === 1) {
				return await rest.delete(Routes.channelMessage(channelId, ids[0]));
			}
			const oldest = Date.now() - BULK_DELETE_MAX_AGE_MS;
			const tooOld = ids.filter((id) => snowflakeDate(id).getTime() < oldest);
			if (tooOld.length > 0) {
				throw new DiscordInputError(
					`Messages older than 14 days cannot be bulk deleted: ${tooOld.join(', ')}`,
					'Delete them one by one with the Delete operation',
				);
			}
			return await rest.post(Routes.channelBulkDelete(channelId), { body: { messages: ids } });
		});
		return { json: { success: true, channel_id: channelId, deleted: ids } };
	},
};
```

- [ ] **Step 7 : Implémenter `nodes/DiscordBot/resources/message/index.ts` et l'enregistrer**

```ts
import type { ResourceDefinition } from '../../types';
import { deleteMany, edit, forward, remove, reply, send } from './write';

export const messageResource: ResourceDefinition = {
	value: 'message',
	name: 'Message',
	operations: [send, reply, forward, edit, remove, deleteMany],
};
```

Dans `nodes/DiscordBot/resources/index.ts` :

```ts
import type { ResourceDefinition } from '../types';
import { messageResource } from './message';
import { utilityResource } from './utility';

/** Every resource of the Discord Bot node, in display order. */
export const RESOURCES: readonly ResourceDefinition[] = [messageResource, utilityResource];
```

Dans `nodes/DiscordBot/DiscordBot.node.ts`, ajouter `import { searchChannels, searchGuilds } from './listSearch';` et, après `description`, la propriété :

```ts
	methods = {
		listSearch: {
			searchGuilds,
			searchChannels,
		},
	};
```

- [ ] **Step 8 : Vérifier que les tests passent**

Run : `npx vitest run test/action`
Attendu : PASS (locators : 3, listSearch : 3, message-write : 8, plus Task 7).

- [ ] **Step 9 : Prettier, typecheck, lint, build, commit**

Run : `npx prettier --write nodes test && npx tsc --noEmit -p tsconfig.json && npm run lint && npm run build`

```bash
git add nodes test
git commit -m "feat: add discord locators, list search and message write operations" -m "Co-Authored-By: Claude Opus 5.5 (1M context) <noreply@anthropic.com>"
```

---

### Task 9 : Opérations Message de lecture — Get, Get Many, Search

**Files:**
- Create: `nodes/DiscordBot/resources/message/read.ts`
- Modify: `nodes/DiscordBot/resources/message/index.ts`, `test/helpers/fakeContext.ts`
- Test: `test/action/message-read.test.ts`

**Interfaces:**
- Consumes : `collectPages`, `readMessageRef`, `readChannelId`, `guildLocator`, `readGuildId`, `messageJson`, `downloadAttachments` + `DownloadHelpers` (`nodes/DiscordBotTrigger/output.ts`), `DiscordInputError`, `parseIdList`, `objects`, `isJsonObject`, `OperationDefinition`.
- Produces :
  - opérations `get`, `getMany`, `search` ajoutées à `messageResource`
  - `messageItem(context, itemIndex, message: JsonObject): Promise<ItemOutput>` (binaire si « Download Attachments »)
  - `returnAllProperties(maximum: number): INodeProperties[]` (paramètres `returnAll` / `limit`)
  - `fakeContext` accepte `helpers` (faux `httpRequest` / `prepareBinaryData`).

- [ ] **Step 1 : Permettre au faux contexte de recevoir des helpers**

Dans `test/helpers/fakeContext.ts` :
- ajouter dans `FakeContextOptions` : `helpers?: Record<string, unknown>;`
- remplacer `functions: {} as IExecuteFunctions,` par :

```ts
		functions: { helpers: options.helpers ?? {} } as unknown as IExecuteFunctions,
```

- [ ] **Step 2 : Écrire le test en échec `test/action/message-read.test.ts`**

```ts
import { describe, expect, it, vi } from 'vitest';
import { messageResource } from '../../nodes/DiscordBot/resources/message';
import type { ItemOutput, OperationDefinition } from '../../nodes/DiscordBot/types';
import { fakeContext } from '../helpers/fakeContext';
import { FakeRest, type RecordedCall } from '../helpers/fakeRest';

const operation = (value: string): OperationDefinition => {
	const found = messageResource.operations.find((candidate) => candidate.value === value);
	if (found === undefined) throw new Error(`missing ${value}`);
	return found;
};
const rl = (value: string, mode = 'id') => ({ __rl: true, mode, value });
const CHANNEL = '222222222222222222';

async function run(value: string, parameters: Record<string, unknown>, fake: FakeRest, helpers?: Record<string, unknown>) {
	const output = await operation(value).execute(fakeContext(parameters, { rest: fake, helpers }), 0);
	return (Array.isArray(output) ? output : [output]) as ItemOutput[];
}

/**
 * 250 messages with IDs 1000..1249. Like Discord, `before` returns the closest older messages
 * and `after` the closest newer ones, both sorted newest first.
 */
function channelHistory() {
	const ids = Array.from({ length: 250 }, (_, index) => 1000 + index);
	return (call: RecordedCall) => {
		const limit = Number(call.query?.limit ?? 50);
		const newestFirst = (list: number[]) => [...list].sort((a, b) => b - a).map((id) => ({ id: String(id) }));
		if (call.query?.after) {
			const after = Number(call.query.after);
			return newestFirst(ids.filter((id) => id > after).slice(0, limit));
		}
		const before = call.query?.before ? Number(call.query.before) : Infinity;
		return newestFirst(ids.filter((id) => id < before)).slice(0, limit);
	};
}

describe('message read operations', () => {
	it('gets a message from its link and downloads its attachments', async () => {
		const fake = new FakeRest().respond('GET', `/channels/${CHANNEL}/messages/333333333333333333`, {
			id: '333333333333333333',
			attachments: [{ url: 'https://cdn.discordapp.com/a.png', filename: 'a.png', content_type: 'image/png' }],
		});
		const helpers = {
			httpRequest: vi.fn(async () => Buffer.from('png')),
			prepareBinaryData: vi.fn(async (data: Buffer, fileName?: string, mimeType?: string) => ({ data: data.toString('base64'), fileName, mimeType })),
		};
		const [item] = await run(
			'get',
			{ message: rl('https://discord.com/channels/111111111111111111/222222222222222222/333333333333333333', 'url'), downloadAttachments: true },
			fake,
			helpers,
		);
		expect(item.json.id).toBe('333333333333333333');
		expect(item.binary?.attachment_0).toMatchObject({ fileName: 'a.png', mimeType: 'image/png' });
	});

	it('pages through the latest messages', async () => {
		const fake = new FakeRest().respond('GET', `/channels/${CHANNEL}/messages`, channelHistory());
		const items = await run('getMany', { channel: rl(CHANNEL), returnAll: false, limit: 150, position: 'latest' }, fake);
		expect(items).toHaveLength(150);
		expect(items[0].json.id).toBe('1249');
		expect(items[149].json.id).toBe('1100');
		expect(fake.calls.map((call) => call.query)).toEqual([{ limit: '100' }, { limit: '50', before: '1150' }]);
	});

	it('pages forward from a message with after', async () => {
		const fake = new FakeRest().respond('GET', `/channels/${CHANNEL}/messages`, channelHistory());
		const items = await run(
			'getMany',
			{ channel: rl(CHANNEL), returnAll: true, position: 'after', referenceMessageId: '1100' },
			fake,
		);
		expect(items).toHaveLength(149);
		expect(fake.calls[0].query).toEqual({ limit: '100', after: '1100' });
		expect(fake.calls[1].query).toEqual({ limit: '100', after: '1200' });
	});

	it('gets the messages around one message in a single call', async () => {
		const fake = new FakeRest().respond('GET', `/channels/${CHANNEL}/messages`, [{ id: '1' }]);
		await run('getMany', { channel: rl(CHANNEL), returnAll: true, position: 'around', referenceMessageId: '1100' }, fake);
		expect(fake.calls).toEqual([
			{ method: 'GET', route: `/channels/${CHANNEL}/messages`, query: { limit: '100', around: '1100' } },
		]);
	});

	it('searches a server with offsets and flattens the results', async () => {
		const fake = new FakeRest().respond('GET', '/guilds/111111111111111111/messages/search', (call: RecordedCall) => {
			const offset = Number(call.query?.offset);
			const count = offset === 0 ? 25 : 5;
			return {
				total_results: 30,
				messages: Array.from({ length: count }, (_, index) => [{ id: String(offset + index) }]),
			};
		});
		const items = await run(
			'search',
			{ guild: rl('111111111111111111'), content: 'bug', authorIds: '123456789012345678', has: ['image'], returnAll: true },
			fake,
		);
		expect(items).toHaveLength(30);
		expect(fake.calls.map((call) => call.query)).toEqual([
			{ content: 'bug', author_id: '123456789012345678', has: 'image', limit: '25', offset: '0' },
			{ content: 'bug', author_id: '123456789012345678', has: 'image', limit: '25', offset: '25' },
		]);
	});

	it('explains that the search index is still building', async () => {
		const fake = new FakeRest().respond('GET', '/guilds/111111111111111111/messages/search', {
			code: 110000,
			message: 'Index not yet available',
			retry_after: 2.4,
		});
		await expect(run('search', { guild: rl('111111111111111111'), content: 'x', returnAll: false, limit: 5 }, fake)).rejects.toThrow(
			'Discord is still indexing the messages of this server, retry in 3 seconds',
		);
	});
});
```

- [ ] **Step 3 : Vérifier que le test échoue**

Run : `npx vitest run test/action/message-read.test.ts`
Attendu : FAIL — opérations `get`, `getMany`, `search` absentes (`missing get`).

- [ ] **Step 4 : Implémenter `nodes/DiscordBot/resources/message/read.ts`**

```ts
import { Routes } from 'discord.js';
import type { INodeProperties } from 'n8n-workflow';
import { DiscordInputError } from '../../../../shared/api/errors';
import { collectPages } from '../../../../shared/api/paginate';
import { parseIdList } from '../../../../shared/events/filters';
import { isJsonObject, objects, type JsonObject } from '../../../../shared/events/json';
import { downloadAttachments, type DownloadHelpers } from '../../../DiscordBotTrigger/output';
import type { OperationContext } from '../../context';
import { channelLocator, guildLocator, messageLocator, readChannelId, readGuildId, readMessageRef } from '../../locators';
import type { ItemOutput, OperationDefinition } from '../../types';
import { messageJson } from './common';

const MESSAGES_PAGE = 100;
const SEARCH_PAGE = 25;
const SEARCH_MAX_OFFSET = 9975;

const DOWNLOAD: INodeProperties = {
	displayName: 'Download Attachments',
	name: 'downloadAttachments',
	type: 'boolean',
	default: false,
	description: 'Whether to add the attachments of each message as binary data',
};

export function returnAllProperties(maximum: number): INodeProperties[] {
	return [
		{ displayName: 'Return All', name: 'returnAll', type: 'boolean', default: false, description: 'Whether to return all results or only up to a given limit' },
		{
			displayName: 'Limit',
			name: 'limit',
			type: 'number',
			typeOptions: { minValue: 1, maxValue: maximum },
			default: 50,
			description: 'Max number of results to return',
			displayOptions: { show: { returnAll: [false] } },
		},
	];
}

function pageRequest(context: OperationContext, itemIndex: number, pageSize: number) {
	return {
		returnAll: context.getNodeParameter('returnAll', itemIndex, false) === true,
		limit: Number(context.getNodeParameter('limit', itemIndex, 50)),
		pageSize,
	};
}

export async function messageItem(context: OperationContext, itemIndex: number, message: JsonObject): Promise<ItemOutput> {
	if (context.getNodeParameter('downloadAttachments', itemIndex, false) !== true) {
		return { json: message };
	}
	const { binary, errors } = await downloadAttachments(context.functions.helpers as DownloadHelpers, message);
	return {
		json: errors.length > 0 ? { ...message, attachment_errors: errors } : message,
		...(Object.keys(binary).length > 0 ? { binary } : {}),
	};
}

function edgeId(page: JsonObject[], edge: 'min' | 'max'): string | undefined {
	const ids = page.map((message) => BigInt(String(message.id)));
	if (ids.length === 0) return undefined;
	const pick = ids.reduce((best, id) => (edge === 'min' ? (id < best ? id : best) : id > best ? id : best));
	return pick.toString();
}

export const get: OperationDefinition = {
	value: 'get',
	name: 'Get',
	action: 'Get a message',
	description: 'Get one message',
	needsCredentials: true,
	properties: [channelLocator('channel', 'Channel', false), messageLocator(), DOWNLOAD],
	execute: async (context, itemIndex) => {
		const { channelId, messageId } = readMessageRef(context, itemIndex);
		const message = await context.withRest(async (rest) => messageJson(await rest.get(Routes.channelMessage(channelId, messageId))));
		return await messageItem(context, itemIndex, message);
	},
};

export const getMany: OperationDefinition = {
	value: 'getMany',
	name: 'Get Many',
	action: 'Get many messages',
	description: 'Get the messages of a channel, newest first',
	needsCredentials: true,
	properties: [
		channelLocator(),
		{
			displayName: 'Position',
			name: 'position',
			type: 'options',
			options: [
				{ name: 'After a Message', value: 'after' },
				{ name: 'Around a Message', value: 'around', description: 'Up to 100 messages around it, no paging' },
				{ name: 'Before a Message', value: 'before' },
				{ name: 'Latest', value: 'latest' },
			],
			default: 'latest',
		},
		{
			displayName: 'Message ID',
			name: 'referenceMessageId',
			type: 'string',
			default: '',
			displayOptions: { hide: { position: ['latest'] } },
		},
		...returnAllProperties(1000),
		DOWNLOAD,
	],
	execute: async (context, itemIndex) => {
		const channelId = readChannelId(context, itemIndex);
		const position = String(context.getNodeParameter('position', itemIndex, 'latest'));
		const reference = String(context.getNodeParameter('referenceMessageId', itemIndex, '')).trim();
		const request = pageRequest(context, itemIndex, MESSAGES_PAGE);
		const messages = await context.withRest(async (rest) => {
			const fetchPage = async (anchor: string | undefined, size: number): Promise<JsonObject[]> => {
				const query = new URLSearchParams({ limit: String(size) });
				if (anchor !== undefined) query.set(position === 'latest' ? 'before' : position, anchor);
				return objects(await rest.get(Routes.channelMessages(channelId), { query }));
			};
			if (position === 'around') {
				return await fetchPage(reference, Math.min(request.returnAll ? MESSAGES_PAGE : request.limit, MESSAGES_PAGE));
			}
			const start = position === 'latest' || reference === '' ? undefined : reference;
			let first = true;
			return await collectPages(
				request,
				async (cursor, size) => {
					const anchor = first ? start : cursor;
					first = false;
					return await fetchPage(anchor, size);
				},
				(page) => edgeId(page, position === 'after' ? 'max' : 'min'),
			);
		});
		const items: ItemOutput[] = [];
		for (const message of messages) {
			items.push(await messageItem(context, itemIndex, message));
		}
		return items;
	},
};

export const search: OperationDefinition = {
	value: 'search',
	name: 'Search',
	action: 'Search messages',
	description: 'Search the messages of a server',
	needsCredentials: true,
	properties: [
		guildLocator(),
		{ displayName: 'Content', name: 'content', type: 'string', default: '' },
		{ displayName: 'Author IDs', name: 'authorIds', type: 'string', default: '', description: 'Comma-separated user IDs' },
		{ displayName: 'Channel IDs', name: 'channelIds', type: 'string', default: '', description: 'Comma-separated channel IDs' },
		{
			displayName: 'Has',
			name: 'has',
			type: 'multiOptions',
			options: [
				{ name: 'Embed', value: 'embed' },
				{ name: 'File', value: 'file' },
				{ name: 'Image', value: 'image' },
				{ name: 'Link', value: 'link' },
				{ name: 'Poll', value: 'poll' },
				{ name: 'Sound', value: 'sound' },
				{ name: 'Sticker', value: 'sticker' },
				{ name: 'Video', value: 'video' },
			],
			default: [],
		},
		...returnAllProperties(SEARCH_MAX_OFFSET + SEARCH_PAGE),
		DOWNLOAD,
	],
	execute: async (context, itemIndex) => {
		const guildId = readGuildId(context, itemIndex);
		if (guildId === undefined) {
			throw new DiscordInputError('Choose the server to search');
		}
		const content = String(context.getNodeParameter('content', itemIndex, '')).trim();
		const authors = parseIdList(context.getNodeParameter('authorIds', itemIndex, ''));
		const channels = parseIdList(context.getNodeParameter('channelIds', itemIndex, ''));
		const rawHas = context.getNodeParameter('has', itemIndex, []);
		const has = Array.isArray(rawHas) ? rawHas.map(String) : [];
		const request = pageRequest(context, itemIndex, SEARCH_PAGE);
		let offset = 0;
		const messages = await context.withRest(
			async (rest) =>
				await collectPages(
					request,
					async (_cursor, size) => {
						const query = new URLSearchParams();
						if (content !== '') query.set('content', content);
						authors.forEach((author) => query.append('author_id', author));
						channels.forEach((channel) => query.append('channel_id', channel));
						has.forEach((kind) => query.append('has', kind));
						query.set('limit', String(size));
						query.set('offset', String(offset));
						const body = await rest.get(Routes.guildMessagesSearch(guildId), { query });
						if (isJsonObject(body) && !Array.isArray(body.messages) && typeof body.retry_after === 'number') {
							throw new DiscordInputError(
								`Discord is still indexing the messages of this server, retry in ${Math.ceil(body.retry_after)} seconds`,
							);
						}
						const groups = isJsonObject(body) && Array.isArray(body.messages) ? body.messages : [];
						return groups.map((group) => objects(group)[0]).filter((message): message is JsonObject => message !== undefined);
					},
					(page) => {
						offset += page.length;
						return offset <= SEARCH_MAX_OFFSET ? String(offset) : undefined;
					},
				),
		);
		const items: ItemOutput[] = [];
		for (const message of messages) {
			items.push(await messageItem(context, itemIndex, message));
		}
		return items;
	},
};
```

- [ ] **Step 5 : Ajouter les opérations à `messageResource`**

Dans `nodes/DiscordBot/resources/message/index.ts`, ajouter `import { get, getMany, search } from './read';` et remplacer la liste par :

```ts
	operations: [send, reply, forward, edit, remove, deleteMany, get, getMany, search],
```

- [ ] **Step 6 : Vérifier que les tests passent**

Run : `npx vitest run test/action`
Attendu : PASS (message-read : 6, plus les précédents).

- [ ] **Step 7 : Prettier, typecheck, lint, build, commit**

Run : `npx prettier --write nodes test && npx tsc --noEmit -p tsconfig.json && npm run lint && npm run build`

```bash
git add nodes test
git commit -m "feat: add message get, get many and search operations" -m "Co-Authored-By: Claude Opus 5.5 (1M context) <noreply@anthropic.com>"
```

---

### Task 10 : Opérations Message de gestion — épingles, réactions, threads, polls, typing, message vocal

**Files:**
- Create: `nodes/DiscordBot/resources/message/manage.ts`
- Modify: `nodes/DiscordBot/resources/message/index.ts`
- Test: `test/action/message-manage.test.ts`

**Interfaces:**
- Consumes : `readMessageRef`, `readChannelId`, `channelLocator`, `messageLocator`, `emojiRouteParam`, `parseSnowflake`, `collectPages`, `returnAllProperties`, `messageJson`, `parseIdList`, `objects`, `isJsonObject`, `getString`, `DiscordInputError`, `OperationDefinition`.
- Produces : opérations `crosspost`, `pin`, `unpin`, `getPins`, `react`, `removeReaction`, `getReactionUsers`, `suppressEmbeds`, `removeAttachments`, `startThread`, `endPoll`, `getPollVoters`, `sendTyping`, `sendVoiceMessage` ajoutées à `messageResource` (23 opérations au total, Send and Wait arrivant en 2b).

- [ ] **Step 1 : Écrire le test en échec `test/action/message-manage.test.ts`**

```ts
import { describe, expect, it } from 'vitest';
import { messageResource } from '../../nodes/DiscordBot/resources/message';
import type { ItemOutput, OperationDefinition } from '../../nodes/DiscordBot/types';
import { fakeContext } from '../helpers/fakeContext';
import { FakeRest, type RecordedCall } from '../helpers/fakeRest';

const operation = (value: string): OperationDefinition => {
	const found = messageResource.operations.find((candidate) => candidate.value === value);
	if (found === undefined) throw new Error(`missing ${value}`);
	return found;
};
const rl = (value: string, mode = 'id') => ({ __rl: true, mode, value });
const C = '222222222222222222';
const M = '333333333333333333';
const REF = { channel: rl(C), message: rl(M) };

async function run(value: string, parameters: Record<string, unknown>, fake = new FakeRest(), files = {}) {
	const output = await operation(value).execute(fakeContext(parameters, { rest: fake, files }), 0);
	return { fake, items: (Array.isArray(output) ? output : [output]) as ItemOutput[] };
}

const shape = (calls: RecordedCall[]) => calls.map((call) => [call.method, call.route, call.body ?? null]);

describe('message management operations', () => {
	it('crossposts, pins, unpins, ends polls, types and starts threads', async () => {
		expect(shape((await run('crosspost', REF)).fake.calls)).toEqual([['POST', `/channels/${C}/messages/${M}/crosspost`, null]]);
		expect(shape((await run('pin', REF)).fake.calls)).toEqual([['PUT', `/channels/${C}/messages/pins/${M}`, null]]);
		expect(shape((await run('unpin', REF)).fake.calls)).toEqual([['DELETE', `/channels/${C}/messages/pins/${M}`, null]]);
		expect(shape((await run('endPoll', REF)).fake.calls)).toEqual([['POST', `/channels/${C}/polls/${M}/expire`, null]]);
		expect(shape((await run('sendTyping', { channel: rl(C) })).fake.calls)).toEqual([['POST', `/channels/${C}/typing`, null]]);
		expect(shape((await run('startThread', { ...REF, threadName: 'Discussion', autoArchiveMinutes: 1440, slowmodeSeconds: 0 })).fake.calls)).toEqual([
			['POST', `/channels/${C}/messages/${M}/threads`, { name: 'Discussion', auto_archive_duration: 1440 }],
		]);
	});

	it('pages through pinned messages with their pin date', async () => {
		const fake = new FakeRest().respond('GET', `/channels/${C}/messages/pins`, (call: RecordedCall) =>
			call.query?.before === undefined
				? {
						items: Array.from({ length: 50 }, (_, index) => ({
							pinned_at: `2026-09-${String(30 - Math.floor(index / 2)).padStart(2, '0')}T00:00:${String(index % 60).padStart(2, '0')}.000Z`,
							message: { id: String(index) },
						})),
						has_more: true,
					}
				: { items: [{ pinned_at: '2026-01-01T00:00:00.000Z', message: { id: 'last' } }], has_more: false },
		);
		const { items } = await run('getPins', { channel: rl(C), returnAll: true }, fake);
		expect(items).toHaveLength(51);
		expect(items[50].json).toEqual({ id: 'last', pinned_at: '2026-01-01T00:00:00.000Z' });
		expect(fake.calls[1].query?.before).toBe(String(items[49].json.pinned_at));
	});

	it('reacts and removes reactions in every mode', async () => {
		expect(shape((await run('react', { ...REF, emoji: '<:party:123456789012345678>' })).fake.calls)).toEqual([
			['PUT', `/channels/${C}/messages/${M}/reactions/party%3A123456789012345678/@me`, null],
		]);
		const removal = async (mode: string) =>
			(await run('removeReaction', { ...REF, removeMode: mode, emoji: '👍', userId: '444444444444444444' })).fake.calls[0].route;
		const emoji = encodeURIComponent('👍');
		expect(await removal('own')).toBe(`/channels/${C}/messages/${M}/reactions/${emoji}/@me`);
		expect(await removal('user')).toBe(`/channels/${C}/messages/${M}/reactions/${emoji}/444444444444444444`);
		expect(await removal('emoji')).toBe(`/channels/${C}/messages/${M}/reactions/${emoji}`);
		expect(await removal('all')).toBe(`/channels/${C}/messages/${M}/reactions`);
	});

	it('lists the users of a reaction page by page', async () => {
		const fake = new FakeRest().respond('GET', /\/reactions\//, (call: RecordedCall) =>
			call.query?.after === undefined
				? Array.from({ length: 100 }, (_, index) => ({ id: String(1000 + index) }))
				: [{ id: '2000' }],
		);
		const { items } = await run('getReactionUsers', { ...REF, emoji: '👍', burst: true, returnAll: true }, fake);
		expect(items).toHaveLength(101);
		expect(fake.calls.map((call) => call.query)).toEqual([
			{ type: '1', limit: '100' },
			{ type: '1', limit: '100', after: '1099' },
		]);
	});

	it('lists the voters of a poll answer', async () => {
		const fake = new FakeRest().respond('GET', `/channels/${C}/polls/${M}/answers/2`, { users: [{ id: '1' }, { id: '2' }] });
		const { items } = await run('getPollVoters', { ...REF, answerId: 2, returnAll: false, limit: 10 }, fake);
		expect(items.map((item) => item.json.id)).toEqual(['1', '2']);
	});

	it('suppresses embeds while keeping the other flags', async () => {
		const fake = new FakeRest().respond('GET', `/channels/${C}/messages/${M}`, { id: M, flags: 1 << 15 });
		await run('suppressEmbeds', { ...REF, suppress: true }, fake);
		expect(fake.calls[1]).toMatchObject({ method: 'PATCH', body: { flags: (1 << 15) | 4 } });
		const restore = new FakeRest().respond('GET', `/channels/${C}/messages/${M}`, { id: M, flags: 4 });
		await run('suppressEmbeds', { ...REF, suppress: false }, restore);
		expect(restore.calls[1]).toMatchObject({ body: { flags: 0 } });
	});

	it('removes attachments except the ones to keep', async () => {
		const fake = new FakeRest().respond('GET', `/channels/${C}/messages/${M}`, {
			id: M,
			attachments: [{ id: '555555555555555555' }, { id: '666666666666666666' }],
		});
		await run('removeAttachments', { ...REF, keepIds: '666666666666666666' }, fake);
		expect(fake.calls[1]).toMatchObject({ method: 'PATCH', body: { attachments: [{ id: '666666666666666666' }] } });
	});

	it('sends a voice message from an OGG file', async () => {
		const { fake } = await run(
			'sendVoiceMessage',
			{ channel: rl(C), binaryProperty: 'audio', durationSeconds: 3.5, waveform: '' },
			new FakeRest(),
			{ audio: { data: Buffer.from('ogg'), fileName: 'memo.ogg', mimeType: 'audio/ogg' } },
		);
		const [call] = fake.calls;
		expect(call.route).toBe(`/channels/${C}/messages`);
		expect(call.files).toEqual([{ name: 'voice-message.ogg', data: Buffer.from('ogg'), contentType: 'audio/ogg' }]);
		expect(call.body).toEqual({
			flags: 1 << 13,
			attachments: [{ id: 0, filename: 'voice-message.ogg', duration_secs: 3.5, waveform: Buffer.alloc(64, 128).toString('base64') }],
		});
	});

	it('lists every message operation once', () => {
		const values = messageResource.operations.map((candidate) => candidate.value);
		expect(new Set(values).size).toBe(values.length);
		expect(values).toHaveLength(23);
	});
});
```

- [ ] **Step 2 : Vérifier que le test échoue**

Run : `npx vitest run test/action/message-manage.test.ts`
Attendu : FAIL — `missing crosspost`.

- [ ] **Step 3 : Implémenter `nodes/DiscordBot/resources/message/manage.ts`**

```ts
import { Routes } from 'discord.js';
import type { INodeProperties } from 'n8n-workflow';
import { DiscordInputError } from '../../../../shared/api/errors';
import { collectPages } from '../../../../shared/api/paginate';
import { emojiRouteParam, parseSnowflake } from '../../../../shared/api/resolvers';
import { parseIdList } from '../../../../shared/events/filters';
import { getString, isJsonObject, objects, type JsonObject } from '../../../../shared/events/json';
import type { OperationContext } from '../../context';
import { channelLocator, messageLocator, readChannelId, readMessageRef } from '../../locators';
import type { ItemOutput, OperationDefinition } from '../../types';
import { messageJson } from './common';
import { returnAllProperties } from './read';

const MESSAGE_REF: INodeProperties[] = [channelLocator('channel', 'Channel', false), messageLocator()];
const EMOJI: INodeProperties = {
	displayName: 'Emoji',
	name: 'emoji',
	type: 'string',
	default: '',
	required: true,
	description: 'Unicode emoji, <:name:ID> or name:ID',
};
const FLAG_SUPPRESS_EMBEDS = 1 << 2;
const FLAG_VOICE_MESSAGE = 1 << 13;
const PINS_PAGE = 50;
const USERS_PAGE = 100;
const FLAT_WAVEFORM = Buffer.alloc(64, 128).toString('base64');

function success(extra: JsonObject = {}): ItemOutput {
	return { json: { success: true, ...extra } };
}

/** An operation that only needs the message, its result being the API answer or a success flag. */
function messageAction(
	value: string,
	name: string,
	action: string,
	description: string,
	run: (context: OperationContext, channelId: string, messageId: string, itemIndex: number) => Promise<unknown>,
	extra: INodeProperties[] = [],
): OperationDefinition {
	return {
		value,
		name,
		action,
		description,
		needsCredentials: true,
		properties: [...MESSAGE_REF, ...extra],
		execute: async (context, itemIndex) => {
			const { channelId, messageId } = readMessageRef(context, itemIndex);
			const result = await run(context, channelId, messageId, itemIndex);
			return isJsonObject(result) && Object.keys(result).length > 0
				? { json: result }
				: success({ channel_id: channelId, message_id: messageId });
		},
	};
}

export const crosspost = messageAction('crosspost', 'Crosspost', 'Crosspost a message', 'Publish an announcement channel message to the following servers', async (context, c, m) =>
	await context.withRest(async (rest) => await rest.post(Routes.channelMessageCrosspost(c, m))),
);

export const pin = messageAction('pin', 'Pin', 'Pin a message', 'Pin a message in its channel', async (context, c, m) =>
	await context.withRest(async (rest) => await rest.put(Routes.channelMessagesPin(c, m))),
);

export const unpin = messageAction('unpin', 'Unpin', 'Unpin a message', 'Unpin a message', async (context, c, m) =>
	await context.withRest(async (rest) => await rest.delete(Routes.channelMessagesPin(c, m))),
);

export const endPoll = messageAction('endPoll', 'End Poll', 'End a poll', 'Close the poll of a message now', async (context, c, m) =>
	await context.withRest(async (rest) => await rest.post(Routes.expirePoll(c, m))),
);

export const react = messageAction(
	'react',
	'React',
	'React to a message',
	'Add a reaction from the bot',
	async (context, c, m, itemIndex) => {
		const emoji = emojiRouteParam(String(context.getNodeParameter('emoji', itemIndex, '')));
		await context.withRest(async (rest) => await rest.put(Routes.channelMessageOwnReaction(c, m, emoji)));
		return { success: true, channel_id: c, message_id: m, emoji };
	},
	[EMOJI],
);

export const removeReaction = messageAction(
	'removeReaction',
	'Remove Reaction',
	'Remove reactions from a message',
	'Remove the bot reaction, a user reaction, every reaction with one emoji, or all reactions',
	async (context, c, m, itemIndex) => {
		const mode = String(context.getNodeParameter('removeMode', itemIndex, 'own'));
		if (mode === 'all') {
			return await context.withRest(async (rest) => await rest.delete(Routes.channelMessageAllReactions(c, m)));
		}
		const emoji = emojiRouteParam(String(context.getNodeParameter('emoji', itemIndex, '')));
		const route =
			mode === 'user'
				? Routes.channelMessageUserReaction(c, m, emoji, parseSnowflake(String(context.getNodeParameter('userId', itemIndex, '')), 'User'))
				: mode === 'emoji'
					? Routes.channelMessageReaction(c, m, emoji)
					: Routes.channelMessageOwnReaction(c, m, emoji);
		return await context.withRest(async (rest) => await rest.delete(route));
	},
	[
		{
			displayName: 'Remove',
			name: 'removeMode',
			type: 'options',
			options: [
				{ name: 'All Reactions', value: 'all' },
				{ name: 'Every Reaction With This Emoji', value: 'emoji' },
				{ name: 'Reaction of a User', value: 'user' },
				{ name: 'Reaction of the Bot', value: 'own' },
			],
			default: 'own',
		},
		{ ...EMOJI, displayOptions: { hide: { removeMode: ['all'] } } },
		{ displayName: 'User ID', name: 'userId', type: 'string', default: '', required: true, displayOptions: { show: { removeMode: ['user'] } } },
	],
);

export const suppressEmbeds = messageAction(
	'suppressEmbeds',
	'Suppress Embeds',
	'Hide link previews of a message',
	'Hide or show the link previews of a message',
	async (context, c, m, itemIndex) =>
		await context.withRest(async (rest) => {
			const current = messageJson(await rest.get(Routes.channelMessage(c, m)));
			const flags = typeof current.flags === 'number' ? current.flags : 0;
			const suppress = context.getNodeParameter('suppress', itemIndex, true) !== false;
			return messageJson(
				await rest.patch(Routes.channelMessage(c, m), {
					body: { flags: suppress ? flags | FLAG_SUPPRESS_EMBEDS : flags & ~FLAG_SUPPRESS_EMBEDS },
				}),
			);
		}),
	[{ displayName: 'Suppress', name: 'suppress', type: 'boolean', default: true, description: 'Whether to hide the previews (off shows them again)' }],
);

export const removeAttachments = messageAction(
	'removeAttachments',
	'Remove Attachments',
	'Remove attachments from a message',
	'Remove the files of a message, optionally keeping some',
	async (context, c, m, itemIndex) =>
		await context.withRest(async (rest) => {
			const keep = new Set(parseIdList(context.getNodeParameter('keepIds', itemIndex, '')));
			const current = messageJson(await rest.get(Routes.channelMessage(c, m)));
			const attachments = objects(current.attachments)
				.map((attachment) => getString(attachment, 'id'))
				.filter((id): id is string => id !== undefined && keep.has(id))
				.map((id) => ({ id }));
			return messageJson(await rest.patch(Routes.channelMessage(c, m), { body: { attachments } }));
		}),
	[{ displayName: 'Attachment IDs to Keep', name: 'keepIds', type: 'string', default: '', description: 'Comma-separated attachment IDs that stay on the message' }],
);

export const startThread = messageAction(
	'startThread',
	'Start Thread',
	'Start a thread from a message',
	'Create a thread attached to a message',
	async (context, c, m, itemIndex) => {
		const name = String(context.getNodeParameter('threadName', itemIndex, '')).trim();
		if (name === '') throw new DiscordInputError('The thread needs a name');
		const body: JsonObject = { name };
		const archive = Number(context.getNodeParameter('autoArchiveMinutes', itemIndex, 1440));
		if ([60, 1440, 4320, 10080].includes(archive)) body.auto_archive_duration = archive;
		const slowmode = Number(context.getNodeParameter('slowmodeSeconds', itemIndex, 0));
		if (slowmode > 0) body.rate_limit_per_user = slowmode;
		return messageJson(await context.withRest(async (rest) => await rest.post(Routes.threads(c, m), { body })));
	},
	[
		{ displayName: 'Thread Name', name: 'threadName', type: 'string', default: '', required: true },
		{
			displayName: 'Auto Archive After',
			name: 'autoArchiveMinutes',
			type: 'options',
			options: [
				{ name: '1 Day', value: 1440 },
				{ name: '1 Hour', value: 60 },
				{ name: '1 Week', value: 10080 },
				{ name: '3 Days', value: 4320 },
			],
			default: 1440,
		},
		{ displayName: 'Slowmode (Seconds)', name: 'slowmodeSeconds', type: 'number', typeOptions: { minValue: 0, maxValue: 21600 }, default: 0 },
	],
);

export const getPins: OperationDefinition = {
	value: 'getPins',
	name: 'Get Pins',
	action: 'Get pinned messages',
	description: 'Get the pinned messages of a channel with their pin date',
	needsCredentials: true,
	properties: [channelLocator(), ...returnAllProperties(1000)],
	execute: async (context, itemIndex) => {
		const channelId = readChannelId(context, itemIndex);
		const pins = await context.withRest(
			async (rest) =>
				await collectPages(
					{
						returnAll: context.getNodeParameter('returnAll', itemIndex, false) === true,
						limit: Number(context.getNodeParameter('limit', itemIndex, 50)),
						pageSize: PINS_PAGE,
					},
					async (cursor, size) => {
						const query = new URLSearchParams({ limit: String(size) });
						if (cursor !== undefined) query.set('before', cursor);
						const body = await rest.get(Routes.channelMessagesPins(channelId), { query });
						return isJsonObject(body) ? objects(body.items) : [];
					},
					(page) => getString(page[page.length - 1], 'pinned_at'),
				),
		);
		return pins.map((pin) => ({
			json: { ...(isJsonObject(pin.message) ? pin.message : {}), pinned_at: pin.pinned_at ?? null },
		}));
	},
};

async function pagedUsers(
	context: OperationContext,
	itemIndex: number,
	route: `/${string}`,
	extraQuery: Record<string, string>,
	pick: (body: unknown) => JsonObject[],
): Promise<ItemOutput[]> {
	const users = await context.withRest(
		async (rest) =>
			await collectPages(
				{
					returnAll: context.getNodeParameter('returnAll', itemIndex, false) === true,
					limit: Number(context.getNodeParameter('limit', itemIndex, 50)),
					pageSize: USERS_PAGE,
				},
				async (cursor, size) => {
					const query = new URLSearchParams({ ...extraQuery, limit: String(size) });
					if (cursor !== undefined) query.set('after', cursor);
					return pick(await rest.get(route, { query }));
				},
				(page) => getString(page[page.length - 1], 'id'),
			),
	);
	return users.map((user) => ({ json: user }));
}

export const getReactionUsers: OperationDefinition = {
	value: 'getReactionUsers',
	name: 'Get Reaction Users',
	action: 'Get the users of a reaction',
	description: 'List the users who reacted with an emoji',
	needsCredentials: true,
	properties: [
		...MESSAGE_REF,
		EMOJI,
		{ displayName: 'Super Reactions', name: 'burst', type: 'boolean', default: false, description: 'Whether to list super reactions instead of normal ones' },
		...returnAllProperties(1000),
	],
	execute: async (context, itemIndex) => {
		const { channelId, messageId } = readMessageRef(context, itemIndex);
		const emoji = emojiRouteParam(String(context.getNodeParameter('emoji', itemIndex, '')));
		const type = context.getNodeParameter('burst', itemIndex, false) === true ? '1' : '0';
		return await pagedUsers(context, itemIndex, Routes.channelMessageReaction(channelId, messageId, emoji), { type }, objects);
	},
};

export const getPollVoters: OperationDefinition = {
	value: 'getPollVoters',
	name: 'Get Poll Voters',
	action: 'Get the voters of a poll answer',
	description: 'List the users who voted for one answer of a poll',
	needsCredentials: true,
	properties: [
		...MESSAGE_REF,
		{ displayName: 'Answer ID', name: 'answerId', type: 'number', typeOptions: { minValue: 1 }, default: 1, description: 'Position of the answer, starting at 1' },
		...returnAllProperties(1000),
	],
	execute: async (context, itemIndex) => {
		const { channelId, messageId } = readMessageRef(context, itemIndex);
		const answer = Number(context.getNodeParameter('answerId', itemIndex, 1));
		return await pagedUsers(context, itemIndex, Routes.pollAnswerVoters(channelId, messageId, answer), {}, (body) =>
			isJsonObject(body) ? objects(body.users) : [],
		);
	},
};

export const sendTyping: OperationDefinition = {
	value: 'sendTyping',
	name: 'Send Typing',
	action: 'Show the bot as typing',
	description: 'Show "is typing…" in a channel for about 10 seconds',
	needsCredentials: true,
	properties: [channelLocator()],
	execute: async (context, itemIndex) => {
		const channelId = readChannelId(context, itemIndex);
		await context.withRest(async (rest) => await rest.post(Routes.channelTyping(channelId)));
		return success({ channel_id: channelId });
	},
};

export const sendVoiceMessage: OperationDefinition = {
	value: 'sendVoiceMessage',
	name: 'Send Voice Message',
	action: 'Send a voice message',
	description: 'Send an OGG/Opus audio file as a playable voice message',
	needsCredentials: true,
	properties: [
		channelLocator(),
		{ displayName: 'Binary Property', name: 'binaryProperty', type: 'string', default: 'data', description: 'OGG file encoded with Opus' },
		{ displayName: 'Duration (Seconds)', name: 'durationSeconds', type: 'number', typeOptions: { minValue: 0.1, numberPrecision: 2 }, default: 1 },
		{ displayName: 'Waveform', name: 'waveform', type: 'string', default: '', description: 'Base64 of up to 256 amplitude bytes; empty draws a flat line' },
	],
	execute: async (context, itemIndex) => {
		const channelId = readChannelId(context, itemIndex);
		const file = await context.binaryFile(itemIndex, String(context.getNodeParameter('binaryProperty', itemIndex, 'data')));
		const waveform = String(context.getNodeParameter('waveform', itemIndex, '')).trim() || FLAT_WAVEFORM;
		const duration = Number(context.getNodeParameter('durationSeconds', itemIndex, 1));
		const name = 'voice-message.ogg';
		const message = await context.withRest(
			async (rest) =>
				await rest.post(Routes.channelMessages(channelId), {
					body: {
						flags: FLAG_VOICE_MESSAGE,
						attachments: [{ id: 0, filename: name, duration_secs: duration, waveform }],
					},
					files: [{ name, data: file.data, contentType: 'audio/ogg' }],
				}),
		);
		return { json: messageJson(message) };
	},
};
```

- [ ] **Step 4 : Ajouter les opérations à `messageResource`**

`nodes/DiscordBot/resources/message/index.ts` complet :

```ts
import type { ResourceDefinition } from '../../types';
import {
	crosspost,
	endPoll,
	getPins,
	getPollVoters,
	getReactionUsers,
	pin,
	react,
	removeAttachments,
	removeReaction,
	sendTyping,
	sendVoiceMessage,
	startThread,
	suppressEmbeds,
	unpin,
} from './manage';
import { get, getMany, search } from './read';
import { deleteMany, edit, forward, remove, reply, send } from './write';

export const messageResource: ResourceDefinition = {
	value: 'message',
	name: 'Message',
	operations: [
		send,
		reply,
		forward,
		edit,
		remove,
		deleteMany,
		get,
		getMany,
		search,
		crosspost,
		pin,
		unpin,
		getPins,
		react,
		removeReaction,
		getReactionUsers,
		suppressEmbeds,
		removeAttachments,
		startThread,
		endPoll,
		getPollVoters,
		sendTyping,
		sendVoiceMessage,
	],
};
```

- [ ] **Step 5 : Vérifier que les tests passent**

Run : `npx vitest run test/action`
Attendu : PASS (message-manage : 9, plus les précédents).

- [ ] **Step 6 : Prettier, typecheck, lint, build, commit**

Run : `npx prettier --write nodes test && npx tsc --noEmit -p tsconfig.json && npm run lint && npm run build`
Si `tsc` refuse le type du paramètre `route` de `pagedUsers` (les fonctions `Routes.*` retournent un template literal précis), le remplacer par `` `/${string}` `` → `string` et typer l'appel `rest.get(route as \`/${string}\`, …)` — la valeur vient toujours d'une fonction `Routes`.

```bash
git add nodes test
git commit -m "feat: add message pin, reaction, thread, poll, typing and voice message operations" -m "Co-Authored-By: Claude Opus 5.5 (1M context) <noreply@anthropic.com>"
```

---

### Task 11 : Ressource Bot — présence, profil, application, Gateway, état de connexion

**Files:**
- Modify: `shared/connection/options.ts` (export `presenceFromSettings`), `nodes/DiscordBot/resources/index.ts`
- Create: `nodes/DiscordBot/resources/bot/index.ts`
- Test: `test/action/bot.test.ts`

**Interfaces:**
- Consumes : `OperationContext` (`withRest`, `withGateway`, `connectionStatus`, `binaryFile`), `DiscordConnection.setPresence`, `messageJson`, `DiscordInputError`, `toJson`, `text`.
- Produces :
  - `presenceFromSettings(settings: ICredentialDataDecryptedObject): PresenceData` dans `shared/connection/options.ts` (ex-`readPresence`, réutilisé par `parseCredentials`)
  - `botResource: ResourceDefinition` — opérations `setPresence`, `getBotUser`, `updateBotProfile`, `getApplication`, `getGatewayInfo`, `getConnectionStatus`

- [ ] **Step 1 : Écrire le test en échec `test/action/bot.test.ts`**

```ts
import { ActivityType } from 'discord.js';
import { describe, expect, it, vi } from 'vitest';
import { botResource } from '../../nodes/DiscordBot/resources/bot';
import type { ItemOutput, OperationDefinition } from '../../nodes/DiscordBot/types';
import { fakeContext } from '../helpers/fakeContext';
import { FakeRest } from '../helpers/fakeRest';

const operation = (value: string): OperationDefinition => {
	const found = botResource.operations.find((candidate) => candidate.value === value);
	if (found === undefined) throw new Error(`missing ${value}`);
	return found;
};

async function run(value: string, parameters: Record<string, unknown>, options: Parameters<typeof fakeContext>[1] = {}) {
	const output = await operation(value).execute(fakeContext(parameters, options), 0);
	return (Array.isArray(output) ? output : [output]) as ItemOutput[];
}

describe('bot resource', () => {
	it('sets the presence through the gateway', async () => {
		const setPresence = vi.fn();
		const [item] = await run(
			'setPresence',
			{ presenceStatus: 'dnd', activityType: 'watching', activityName: 'the queue' },
			{ connection: { setPresence } },
		);
		const presence = { status: 'dnd', activities: [{ name: 'the queue', type: ActivityType.Watching }] };
		expect(setPresence).toHaveBeenCalledWith(presence);
		expect(item.json).toEqual({ success: true, presence });
	});

	it('reads the bot user, the application and the gateway info', async () => {
		const fake = new FakeRest()
			.respond('GET', '/users/@me', { id: '1', username: 'bot' })
			.respond('GET', '/applications/@me', { id: '2', name: 'App' })
			.respond('GET', '/gateway/bot', { url: 'wss://gateway.discord.gg', shards: 1 });
		expect((await run('getBotUser', {}, { rest: fake }))[0].json).toEqual({ id: '1', username: 'bot' });
		expect((await run('getApplication', {}, { rest: fake }))[0].json).toEqual({ id: '2', name: 'App' });
		expect((await run('getGatewayInfo', {}, { rest: fake }))[0].json).toEqual({ url: 'wss://gateway.discord.gg', shards: 1 });
	});

	it('updates the profile with images from binary data', async () => {
		const fake = new FakeRest();
		await run(
			'updateBotProfile',
			{ username: 'New Name', avatarProperty: 'avatar', bannerProperty: '' },
			{ rest: fake, files: { avatar: { data: Buffer.from('png'), mimeType: 'image/png' } } },
		);
		expect(fake.calls).toEqual([
			{
				method: 'PATCH',
				route: '/users/@me',
				body: { username: 'New Name', avatar: `data:image/png;base64,${Buffer.from('png').toString('base64')}` },
			},
		]);
		await expect(run('updateBotProfile', { username: '', avatarProperty: '', bannerProperty: '' })).rejects.toThrow(
			'Set a username, an avatar or a banner to update',
		);
	});

	it('reports the local connection state', async () => {
		expect((await run('getConnectionStatus', {}, { status: { state: 'ready', subscribers: 2, leases: 0 } }))[0].json).toEqual({
			state: 'ready',
			subscribers: 2,
			leases: 0,
		});
	});
});
```

- [ ] **Step 2 : Vérifier que le test échoue**

Run : `npx vitest run test/action/bot.test.ts`
Attendu : FAIL — module `resources/bot` introuvable.

- [ ] **Step 3 : Exporter `presenceFromSettings` dans `shared/connection/options.ts`**

Renommer la fonction `readPresence` en `presenceFromSettings`, la préfixer de `export`, et remplacer dans `parseCredentials` l'appel `presence: readPresence(raw),` par `presence: presenceFromSettings(raw),`. Ajouter ce commentaire au-dessus :

```ts
/** Presence from `presenceStatus`, `activityType`, `activityName`, `activityUrl` (credential or node). */
```

- [ ] **Step 4 : Implémenter `nodes/DiscordBot/resources/bot/index.ts`**

```ts
import { Routes } from 'discord.js';
import type { INodeProperties } from 'n8n-workflow';
import { DiscordInputError } from '../../../../shared/api/errors';
import { text } from '../../../../shared/builders/params';
import { presenceFromSettings } from '../../../../shared/connection/options';
import { toJson, type JsonObject } from '../../../../shared/events/json';
import type { OperationContext } from '../../context';
import type { OperationDefinition, ResourceDefinition } from '../../types';
import { messageJson } from '../message/common';

function restRead(value: string, name: string, action: string, description: string, route: () => `/${string}`): OperationDefinition {
	return {
		value,
		name,
		action,
		description,
		needsCredentials: true,
		properties: [],
		execute: async (context) => ({ json: messageJson(await context.withRest(async (rest) => await rest.get(route()))) }),
	};
}

const PRESENCE_FIELDS: INodeProperties[] = [
	{
		displayName: 'Status',
		name: 'presenceStatus',
		type: 'options',
		options: [
			{ name: 'Do Not Disturb', value: 'dnd' },
			{ name: 'Idle', value: 'idle' },
			{ name: 'Invisible', value: 'invisible' },
			{ name: 'Online', value: 'online' },
		],
		default: 'online',
	},
	{
		displayName: 'Activity Type',
		name: 'activityType',
		type: 'options',
		options: [
			{ name: 'Competing', value: 'competing' },
			{ name: 'Custom Status', value: 'custom' },
			{ name: 'Listening', value: 'listening' },
			{ name: 'None', value: 'none' },
			{ name: 'Playing', value: 'playing' },
			{ name: 'Streaming', value: 'streaming' },
			{ name: 'Watching', value: 'watching' },
		],
		default: 'none',
	},
	{ displayName: 'Activity Text', name: 'activityName', type: 'string', default: '', displayOptions: { hide: { activityType: ['none'] } } },
	{ displayName: 'Stream URL', name: 'activityUrl', type: 'string', default: '', displayOptions: { show: { activityType: ['streaming'] } } },
];

const setPresence: OperationDefinition = {
	value: 'setPresence',
	name: 'Set Presence',
	action: 'Set the bot presence',
	description: 'Change the status and activity of the bot (connects the gateway if needed)',
	needsCredentials: true,
	properties: PRESENCE_FIELDS,
	execute: async (context, itemIndex) => {
		const get = (name: string, fallback: string): string => String(context.getNodeParameter(name, itemIndex, fallback));
		const presence = presenceFromSettings({
			presenceStatus: get('presenceStatus', 'online'),
			activityType: get('activityType', 'none'),
			activityName: get('activityName', ''),
			activityUrl: get('activityUrl', ''),
		});
		await context.withGateway((connection) => connection.setPresence(presence));
		return { json: { success: true, presence: toJson(presence) } };
	},
};

async function imageDataUri(context: OperationContext, itemIndex: number, property: string): Promise<string> {
	const file = await context.binaryFile(itemIndex, property);
	return `data:${file.mimeType ?? 'image/png'};base64,${file.data.toString('base64')}`;
}

const updateBotProfile: OperationDefinition = {
	value: 'updateBotProfile',
	name: 'Update Bot Profile',
	action: 'Update the bot profile',
	description: 'Change the username, avatar or banner of the bot',
	needsCredentials: true,
	properties: [
		{ displayName: 'Username', name: 'username', type: 'string', default: '', description: 'Discord allows two username changes per hour' },
		{ displayName: 'Avatar Binary Property', name: 'avatarProperty', type: 'string', default: '', description: 'Binary property holding the new avatar; empty keeps it' },
		{ displayName: 'Banner Binary Property', name: 'bannerProperty', type: 'string', default: '', description: 'Binary property holding the new banner; empty keeps it' },
	],
	execute: async (context, itemIndex) => {
		const body: JsonObject = {};
		const username = text(context.getNodeParameter('username', itemIndex, ''));
		if (username) body.username = username.trim();
		const avatar = text(context.getNodeParameter('avatarProperty', itemIndex, ''));
		if (avatar) body.avatar = await imageDataUri(context, itemIndex, avatar.trim());
		const banner = text(context.getNodeParameter('bannerProperty', itemIndex, ''));
		if (banner) body.banner = await imageDataUri(context, itemIndex, banner.trim());
		if (Object.keys(body).length === 0) {
			throw new DiscordInputError('Set a username, an avatar or a banner to update');
		}
		return { json: messageJson(await context.withRest(async (rest) => await rest.patch(Routes.user(), { body }))) };
	},
};

const getConnectionStatus: OperationDefinition = {
	value: 'getConnectionStatus',
	name: 'Get Connection Status',
	action: 'Get the connection status',
	description: 'State of the gateway connection of this bot in this n8n instance',
	needsCredentials: true,
	properties: [],
	execute: async (context) => ({ json: toJson(context.connectionStatus()) }),
};

export const botResource: ResourceDefinition = {
	value: 'bot',
	name: 'Bot',
	operations: [
		setPresence,
		restRead('getBotUser', 'Get Bot User', 'Get the bot user', 'Get the Discord user of the bot', () => Routes.user()),
		updateBotProfile,
		restRead('getApplication', 'Get Application', 'Get the application', 'Get the Discord application of the bot', () =>
			Routes.currentApplication(),
		),
		restRead('getGatewayInfo', 'Get Gateway Info', 'Get gateway info', 'Get the recommended shard count and the session start limit', () =>
			Routes.gatewayBot(),
		),
		getConnectionStatus,
	],
};
```

- [ ] **Step 5 : Enregistrer la ressource**

`nodes/DiscordBot/resources/index.ts` :

```ts
import type { ResourceDefinition } from '../types';
import { botResource } from './bot';
import { messageResource } from './message';
import { utilityResource } from './utility';

/** Every resource of the Discord Bot node, in display order. */
export const RESOURCES: readonly ResourceDefinition[] = [botResource, messageResource, utilityResource];
```

- [ ] **Step 6 : Vérifier que les tests passent**

Run : `npx vitest run test/action test/connection`
Attendu : PASS (bot : 4 ; les tests `options` de la Phase 1 restent verts après le renommage).

- [ ] **Step 7 : Prettier, typecheck, lint, build, commit**

Run : `npx prettier --write nodes shared test && npx tsc --noEmit -p tsconfig.json && npm run lint && npm run build`

```bash
git add nodes shared test
git commit -m "feat: add bot resource with presence, profile, application and gateway info" -m "Co-Authored-By: Claude Opus 5.5 (1M context) <noreply@anthropic.com>"
```

---

### Task 12 : Fusion dans le panneau n8n, documentation et vérification finale

**Files:**
- Modify: `nodes/DiscordBotTrigger/description.ts` (libellés `action`), `README.md`, `CHANGELOG.md`
- Test: `test/trigger/description.test.ts` (ajout), `test/action/panel.test.ts`

**Interfaces:**
- Consumes : `EVENT_CATALOG`, `triggerProperties`, `DiscordBot`, `DiscordBotTrigger`.
- Produces : chaque option d'événement du trigger porte `action: 'On …'` ; README et CHANGELOG décrivent le node Discord Bot.

- [ ] **Step 1 : Écrire les tests en échec**

Ajouter dans `test/trigger/description.test.ts`, dans le `describe` existant :

```ts
	it('labels every event for the triggers list of the nodes panel', () => {
		const options = (property('event')?.options ?? []) as INodePropertyOptions[];
		const created = options.find((option) => option.value === 'messageCreate');
		expect(created?.action).toBe('On message created');
		for (const option of options) {
			expect(option.action, String(option.value)).toMatch(/^On [a-z0-9]/);
		}
	});
```

`test/action/panel.test.ts` :

```ts
import { describe, expect, it } from 'vitest';
import { DiscordBot } from '../../nodes/DiscordBot/DiscordBot.node';
import { DiscordBotTrigger } from '../../nodes/DiscordBotTrigger/DiscordBotTrigger.node';

describe('nodes panel', () => {
	it('merges the trigger into the Discord Bot app (n8n strips "Trigger" from the trigger name)', () => {
		expect(new DiscordBotTrigger().description.name.replace('Trigger', '')).toBe(new DiscordBot().description.name);
	});

	it('defaults the resource to an existing one', () => {
		const description = new DiscordBot().description;
		const resource = description.properties.find((property) => property.name === 'resource');
		const values = (resource?.options ?? []).map((option) => ('value' in option ? option.value : undefined));
		expect(values).toContain(resource?.default);
	});
});
```

- [ ] **Step 2 : Vérifier que le test échoue**

Run : `npx vitest run test/trigger/description.test.ts test/action/panel.test.ts`
Attendu : FAIL sur « labels every event » (`action` absent) ; `panel.test.ts` passe déjà.

- [ ] **Step 3 : Ajouter les libellés dans `nodes/DiscordBotTrigger/description.ts`**

Remplacer la constante `EVENT_OPTIONS` par :

```ts
/** "Message: Created" → "On message created", shown in the triggers list of the nodes panel. */
function actionLabel(displayName: string): string {
	return `On ${displayName.replace(':', '').toLowerCase()}`;
}

const EVENT_OPTIONS: INodePropertyOptions[] = [...EVENT_CATALOG]
	.sort((a, b) => a.displayName.localeCompare(b.displayName))
	.map((definition) => ({
		name: definition.displayName,
		value: definition.name,
		action: actionLabel(definition.displayName),
		description: definition.description,
	}));
```

- [ ] **Step 4 : Vérifier que les tests passent**

Run : `npx vitest run test/trigger test/action`
Attendu : PASS.

- [ ] **Step 5 : Documenter le node d'action**

Dans `README.md`, insérer avant la section `## How the connection works` :

```markdown
## Discord Bot (actions)

The **Discord Bot** node appears in the nodes panel together with the trigger, under one
**Discord Bot** entry with its actions and triggers.

| Resource | Operations |
|---|---|
| Message | Send (channel, thread or DM), Reply, Forward, Edit, Delete, Delete Many, Get, Get Many, Search, Crosspost, Pin, Unpin, Get Pins, React, Remove Reaction, Get Reaction Users, Suppress Embeds, Remove Attachments, Start Thread, End Poll, Get Poll Voters, Send Typing, Send Voice Message |
| Bot | Set Presence, Get Bot User, Update Bot Profile, Get Application, Get Gateway Info, Get Connection Status |
| Utility | Format Mention, Format Timestamp, Format Text, Escape Markdown, Decode Snowflake, Build / Parse Message Link, Calculate Permissions, Build CDN URL (no credential needed) |

### Building messages

- **Build in the Editor**: content, up to 10 embeds, rows of buttons or select menus, a poll —
  or, with **Components V2**, a list of layout blocks (Container, Text, Section with a button or
  thumbnail, Media Gallery, Separator, Buttons, Select, File).
- **JSON**: paste a raw Discord message payload, e.g. from <https://discord.builders>.
- **Files**: from binary properties or URLs, referenced in embeds and blocks as
  `attachment://<file name>`.
- Discord limits (40 components, 5 rows, 10 embeds, 6000 embed characters…) are checked before
  sending, with the faulty block named in the error.

Button and select **Custom IDs** are what the Discord Bot Trigger routes on (Phase 2b).

Channels, servers and messages can be picked from a list, typed as IDs, or pasted as Discord links
(right-click → Copy Message Link).
```

Dans `CHANGELOG.md`, ajouter sous `## 0.1.0 — Unreleased` :

```markdown
- Discord Bot action node: Message (23 operations), Bot (6) and Utility (9) resources.
- Message builder for classic messages, Components V2 blocks and raw JSON, with files and options.
- Modal builder for every modal field type (used by interactions in Phase 2b).
- Trigger events listed under the Discord Bot app in the nodes panel.
```

- [ ] **Step 6 : Vérification complète**

Run : `npm test && npx tsc --noEmit -p tsconfig.json && npm run lint && npm run build`
Attendu : tous les tests passent, aucun avertissement vitest, typecheck / lint / build sans erreur.

- [ ] **Step 7 : Commit**

```bash
git add nodes test README.md CHANGELOG.md
git commit -m "docs: document the Discord Bot action node and merge triggers in the nodes panel" -m "Co-Authored-By: Claude Opus 5.5 (1M context) <noreply@anthropic.com>"
```

- [ ] **Step 8 : Test de bout en bout avec un vrai bot (manuel, avec l'utilisateur)**

Pré-requis : le bot de test de la Phase 1, `npm run dev`, un serveur de test.

1. Panneau n8n : chercher « Discord » → **une seule** entrée « Discord Bot », avec Actions (Bot, Message, Utility) et Triggers (« On message created »…).
2. Message → Send, mode éditeur classique : content + embed (couleur, image) + rangée de 2 boutons + select string → message affiché comme prévu.
3. Même opération avec **Components V2** : Container (accent) → Text `## Titre` → Section + Thumbnail → Media Gallery (1 image en `attachment://`) → Separator → Buttons Oui / Non → File → message V2 complet, fichiers inclus.
4. Même message collé en **JSON** (copié depuis la sortie de l'étape 3) → rendu identique.
5. Erreur volontaire (6 boutons dans une rangée) → l'exécution échoue avec « Row 1: 6 buttons, maximum 5 » sans appel à Discord.
6. Message → Get Many (Return All) sur un salon de plus de 100 messages → tous récupérés.
7. Message → React avec un emoji custom `<:nom:id>` puis Remove Reaction (Reaction of the Bot).
8. Message → Delete Many avec 3 IDs récents → supprimés ; avec un ID de plus de 14 jours → erreur explicite.
9. Bot → Set Presence « Watching n8n » → visible dans Discord ; Get Connection Status → `ready`.
10. Utility → Format Timestamp (Relative) puis Message → Send avec ce texte → horodatage relatif affiché.

Consigner tout écart avant de considérer le plan 2a terminé.

---

## Couverture de la spec Phase 2 (plan 2a)

| Exigence (spec Phase 2) | Tâche |
|---|---|
| §3 : 2 nodes, `discordBot` + `discordBotTrigger` fusionnés dans le panneau, libellés `action` des événements | Tasks 7, 12 |
| §4 : `withRest()` (REST gardé vivant pendant l'appel), `withGateway()` (bail temporaire), état de connexion | Task 1 (+ `statusOf`) |
| §5.1 : registre d'opérations typé, routeur (`pairedItem`, `continueOnFail`, erreurs), `usableAsTool` | Task 7 |
| §5.2 Message (sans Send and Wait), Bot, Utility | Tasks 8, 9, 10 (Message), 11 (Bot), 7 (Utility) |
| §5.3 : sélecteurs Server / Channel / Message / User (liste, ID, URL, mention), cache 30 s | Tasks 2, 8 |
| §5.4 : pagination `before` / `after` / timestamp / `offset` | Tasks 2, 9, 10 |
| §5.5 : `DiscordAPIError` → `NodeApiError` avec aides et erreurs de champs | Task 2 |
| §6.1 : builder de messages UI (classique, Components V2), JSON, fichiers, options, validation localisée | Tasks 3, 4, 5 |
| §6.2 : builder de modals (tous les types de champs, JSON) | Task 6 |
| §8 (2a) : faux REST, routeur, pagination, snapshots de builders, limites, sélecteurs | Toutes ; helpers en Tasks 1, 7, 9 |
| §10 : E2E manuel | Task 12, étape 8 |
| §7 (interactions, Send and Wait, Respond) | Hors plan 2a → plan 2b |
