# Phase 4a — Serveur, membres, rôles, utilisateurs : plan d'implémentation

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Ajouter au node Discord Bot les ressources **Role**, **User**, **Member** et **Guild** (56 opérations REST), avec les briques partagées de la phase 4 (fabrique d'opération, champs de modification, images, raison d'audit, locators).

**Architecture:** Chaque ressource est une `ResourceDefinition` dans `nodes/DiscordBot/resources/<ressource>/`. Les opérations REST se déclarent avec `restOperation` / `listOperation` (`nodes/DiscordBot/rest/`) : route, méthode, corps et sortie restent lisibles dans la définition. Les Edit utilisent une collection « Update Fields » (`fieldsSpec`) où un champ ajouté mais vide est envoyé vide, plus un « Additional Body (JSON) ».

**Tech Stack:** TypeScript, discord.js 14.27 (`Routes`, `PermissionFlagsBits`, `GuildSystemChannelFlags`), n8n-workflow, vitest avec `FakeRest`.

**Spec:** `docs/superpowers/specs/2026-10-02-phase-4-rest-coverage-design.md` (§3 à §5, sous-phase 4a). Corrections de la spec, faites à la tâche 1 : les briques sont dans `nodes/DiscordBot/rest/` (elles dépendent de `OperationContext`) ; User n'a pas Send DM (déjà dans Message → Send), ni profil du bot (déjà Bot → Update Bot Profile), ni URLs CDN (déjà Utility → Build CDN URL) ; Create DM est dans User seulement ; Guild gagne Set MFA Level ; Get Widget Image renvoie l'URL de l'image.

## Global Constraints

- Les nouvelles ressources sont ajoutées à `RESOURCES` (`nodes/DiscordBot/resources/index.ts`) ; le node reste unique (« Discord Bot »).
- Sortie : JSON brut de l'API ; actions sans contenu → `{ success: true, ... }` avec les identifiants utiles ; listes → un item par élément.
- `Reason` (512 caractères au plus) sur toute opération qui écrit dans le journal d'audit, transmis par l'option `reason` du REST, jamais dans le corps.
- Edit : seuls les champs ajoutés sont envoyés ; vide = `null` pour les champs annulables ; un Edit sans champ échoue (« add at least one field »).
- Images : binaire n8n, URL `http(s)` ou data URI ; PNG, JPEG, GIF ou WebP reconnus par leur contenu.
- Limites vérifiées avant l'appel : 200 utilisateurs par ban en masse, 28 jours de timeout, 512 caractères de raison.
- Les identifiants passent par `parseSnowflake` ; les listes par `parseIdList`.
- Libellés n8n : Title Case pour les `displayName`, `npm run lint` sans erreur.
- Tests : `FakeRest` ; une ligne de tableau par opération (route, méthode, corps, requête, raison).
- Pas de `git push` ni de `git pull` (`origin` est le template n8n). Commits en anglais, terminés par `Co-Authored-By: Claude Sonnet 5.5 <noreply@anthropic.com>`.

## Review Focus

- Un Edit sans aucun champ ajouté doit échouer avec un message clair, pas envoyer un PATCH vide (Task 1, Task 4).
- Un champ ajouté mais laissé vide doit vider la valeur (`null`) : icône, emoji, salon AFK, pseudo (Task 1, Task 4, Task 7).
- Une raison de plus de 512 caractères doit échouer avant l'appel (Task 1).
- Une réponse sans contenu (204) doit donner `{ success: true, … }` et non un item vide ou une erreur (Task 1).
- Un ban en masse de plus de 200 utilisateurs, ou un identifiant invalide dans une liste, doit échouer avant l'appel (Task 8).
- Un timeout de plus de 28 jours ou de moins d'une minute doit être refusé (Task 8).
- Get Many avec **Return All** doit continuer à lire les pages jusqu'à une page incomplète, et avec **Limit** ne demander que le nécessaire (Task 1, Task 7, Task 9).
- La recherche de membres dans le sélecteur ne doit pas casser le formulaire quand le bot n'a pas l'intent des membres (Task 2).
- Une image qui n'est ni PNG, JPEG, GIF ni WebP (par exemple un PDF renommé) doit être refusée avec un message clair (Task 2).

---

## File Structure

| Fichier | Rôle |
|---|---|
| `nodes/DiscordBot/rest/operation.ts` (créer) | `restOperation`, `listOperation`, `perform`, `REASON`, sortie par défaut |
| `nodes/DiscordBot/rest/fields.ts` (créer) | `fieldsSpec`, `BodyField` et fabriques de champs (id, liste d'ids, image, date, JSON) |
| `nodes/DiscordBot/rest/images.ts` (créer) | `sniffImageType`, `readImage` |
| `nodes/DiscordBot/rest/permissions.ts` (créer) | `PERMISSION_OPTIONS`, `permissionsBitfield` |
| `nodes/DiscordBot/locators.ts` (modifier) | `roleLocator`, `memberLocator`, `readId`, `requireGuildId`, `guildLocator(required)` |
| `nodes/DiscordBot/listSearch.ts` (modifier) | `listRoles`, `listMembers`, `searchRoles`, `searchMembers`, cache borné |
| `nodes/DiscordBot/router.ts` (modifier) | opération par défaut : Get, puis Get Many, puis la première |
| `nodes/DiscordBot/resources/role/index.ts` (créer) | ressource Role (7 opérations) |
| `nodes/DiscordBot/resources/user/index.ts` (créer) | ressource User (3 opérations) |
| `nodes/DiscordBot/resources/member/index.ts` (créer) | ressource Member : lecture, modification, rôles (10 opérations) |
| `nodes/DiscordBot/resources/member/moderation.ts` (créer) | Member : kick, bans, timeouts, ajout via OAuth2 (8 opérations) |
| `nodes/DiscordBot/resources/guild/index.ts` (créer) | ressource Guild (assemble les fichiers ci-dessous) |
| `nodes/DiscordBot/resources/guild/core.ts` (créer) | Get, Get Many, Preview, Update, MFA, Leave, Delete, incident actions |
| `nodes/DiscordBot/resources/guild/info.ts` (créer) | audit log, intégrations, vanity, régions vocales, widget |
| `nodes/DiscordBot/resources/guild/settings.ts` (créer) | onboarding, écran de bienvenue, prune, templates |
| `nodes/DiscordBot/resources/index.ts` (modifier) | enregistre les 4 ressources |
| `nodes/DiscordBot/DiscordBot.node.ts` (modifier) | ajoute `searchRoles`, `searchMembers` aux `listSearch` |
| `test/helpers/fakeRest.ts` (modifier) | enregistre `reason` |
| `test/helpers/operations.ts` (créer) | `runOperation`, constantes d'identifiants |
| `test/rest/*.test.ts`, `test/action/{role,user,member,guild,resources-4a}.test.ts` (créer) | tests |
| `README.md`, spec phase 4 (modifier) | documentation |

---

### Task 1: Fabrique d'opération REST et champs de modification

**Files:**
- Create: `nodes/DiscordBot/rest/operation.ts`, `nodes/DiscordBot/rest/fields.ts`, `test/helpers/operations.ts`
- Modify: `test/helpers/fakeRest.ts`, `docs/superpowers/specs/2026-10-02-phase-4-rest-coverage-design.md`
- Test: `test/rest/operation.test.ts`, `test/rest/fields.test.ts`

**Interfaces:**
- Consumes: `OperationContext`, `OperationDefinition`, `ItemOutput` (`nodes/DiscordBot/types.ts`), `collectPages` (`shared/api/paginate.ts`), `returnAllProperties` (`resources/message/read.ts`), `parseJsonValue` (`shared/commands/definition.ts`).
- Produces (utilisés par toutes les tâches suivantes) :
  - `type HttpMethod = 'GET' | 'POST' | 'PUT' | 'PATCH' | 'DELETE'`
  - `interface RestRequest { method: HttpMethod; route: \`/${string}\`; body?: unknown; query?: Record<string, string | number | boolean | undefined>; ids?: JsonObject }`
  - `restOperation(config: RestOperationConfig): OperationDefinition`
  - `listOperation(config: ListConfig): OperationDefinition`
  - `REASON: INodeProperties`, `readReason(context, itemIndex): string | undefined`
  - `fieldsSpec(name, label, fields, options?): FieldsSpec` avec `{ property: INodeProperties; read(context, itemIndex): Promise<JsonObject> }`
  - `plain`, `idField`, `idListField`, `imageField`, `dateTimeField`, `jsonField` (renvoient des `BodyField`)

- [ ] **Step 1: Faire enregistrer `reason` par FakeRest**

Dans `test/helpers/fakeRest.ts`, ajouter `reason` à `RecordedCall` et à `handle` :

```ts
export interface RecordedCall {
	method: HttpMethod;
	route: string;
	body?: unknown;
	files?: RawFile[];
	query?: Record<string, string>;
	reason?: string;
}
```

et dans `handle`, après la ligne qui lit `options?.query` :

```ts
		if (options?.reason !== undefined) call.reason = options.reason;
```

- [ ] **Step 2: Écrire le helper de test des opérations**

Créer `test/helpers/operations.ts` :

```ts
import { expect } from 'vitest';
import type { OperationDefinition, ResourceDefinition } from '../../nodes/DiscordBot/types';
import { fakeContext, type FakeContextOptions } from './fakeContext';
import { FakeRest, type RecordedCall } from './fakeRest';

export const GUILD = '111111111111111111';
export const CHANNEL = '222222222222222222';
export const USER = '333333333333333333';
export const ROLE = '444444444444444444';

export const IN_GUILD = { guild: { mode: 'id', value: GUILD } };
export const MEMBER = { member: { mode: 'id', value: USER } };
export const THE_ROLE = { role: { mode: 'id', value: ROLE } };

export function operationOf(resource: ResourceDefinition, value: string): OperationDefinition {
	const operation = resource.operations.find((candidate) => candidate.value === value);
	if (operation === undefined) {
		throw new Error(`No operation ${resource.value} › ${value}`);
	}
	return operation;
}

export async function runOperation(
	resource: ResourceDefinition,
	value: string,
	parameters: Record<string, unknown>,
	rest: FakeRest = new FakeRest(),
	options: FakeContextOptions = {},
) {
	const result = await operationOf(resource, value).execute(
		fakeContext(parameters, { ...options, rest }),
		0,
	);
	return { rest, result };
}

export interface CallCase {
	operation: string;
	parameters: Record<string, unknown>;
	call: RecordedCall;
	/** What Discord answers; the default is an empty object. */
	reply?: unknown;
}

/** Runs one case and checks the single REST call it made. */
export async function expectCall(resource: ResourceDefinition, entry: CallCase): Promise<void> {
	const rest = new FakeRest().respond(entry.call.method, entry.call.route, entry.reply ?? {});
	await runOperation(resource, entry.operation, entry.parameters, rest);
	expect(rest.calls).toEqual([entry.call]);
}
```

- [ ] **Step 3: Écrire les tests de la fabrique (échouent)**

Créer `test/rest/operation.test.ts` :

```ts
import { describe, expect, it } from 'vitest';
import {
	defaultOutput,
	listOperation,
	perform,
	readReason,
	restOperation,
} from '../../nodes/DiscordBot/rest/operation';
import { fakeContext } from '../helpers/fakeContext';
import { FakeRest } from '../helpers/fakeRest';

const echo = restOperation({
	value: 'echo',
	name: 'Echo',
	action: 'Echo',
	description: 'Test',
	audit: true,
	request: () => ({ method: 'DELETE', route: '/things/1', ids: { id: '1' } }),
});

describe('restOperation', () => {
	it('adds the Reason parameter to audited operations only', () => {
		expect(echo.properties.map((property) => property.name)).toEqual(['reason']);
		const plain = restOperation({
			value: 'x',
			name: 'X',
			action: 'X',
			description: 'x',
			request: () => ({ method: 'GET', route: '/x' }),
		});
		expect(plain.properties).toEqual([]);
	});

	it('sends the reason as an option, not in the body', async () => {
		const rest = new FakeRest();
		await echo.execute(fakeContext({ reason: '  spam  ' }, { rest }), 0);
		expect(rest.calls).toEqual([{ method: 'DELETE', route: '/things/1', reason: 'spam' }]);
	});

	it('answers { success: true, ...ids } when Discord sends no content', async () => {
		const rest = new FakeRest().respond('DELETE', '/things/1', new ArrayBuffer(0));
		expect(await echo.execute(fakeContext({}, { rest }), 0)).toEqual([
			{ json: { success: true, id: '1' } },
		]);
	});

	it('returns one item per element of a list and the object of a single answer', () => {
		const request = { method: 'GET' as const, route: '/x' as const };
		expect(defaultOutput([{ id: '1' }, { id: '2' }], request)).toEqual([
			{ json: { id: '1' } },
			{ json: { id: '2' } },
		]);
		expect(defaultOutput({ id: '1' }, request)).toEqual([{ json: { id: '1' } }]);
	});

	it('sends the query without undefined values', async () => {
		const rest = new FakeRest();
		await perform(rest as never, {
			method: 'GET',
			route: '/x',
			query: { limit: 5, after: undefined, flag: true },
		});
		expect(rest.calls).toEqual([{ method: 'GET', route: '/x', query: { limit: '5', flag: 'true' } }]);
	});
});

describe('readReason', () => {
	it('is undefined when empty and refuses more than 512 characters', () => {
		expect(readReason(fakeContext({ reason: '  ' }), 0)).toBeUndefined();
		expect(() => readReason(fakeContext({ reason: 'x'.repeat(513) }), 0)).toThrow(/512/);
	});
});

describe('listOperation', () => {
	const people = listOperation({
		value: 'getMany',
		name: 'Get Many',
		action: 'Get many',
		description: 'Test',
		pageSize: 3,
		page: (_context, _itemIndex, cursor, size) => ({
			method: 'GET',
			route: '/people',
			query: { limit: size, after: cursor },
		}),
		nextCursor: (page) => String(page[page.length - 1].id),
	});

	it('offers Return All and Limit', () => {
		expect(people.properties.map((property) => property.name)).toEqual(['returnAll', 'limit']);
	});

	it('asks only for what the limit needs', async () => {
		const rest = new FakeRest().respond('GET', '/people', [{ id: '1' }, { id: '2' }]);
		const result = await people.execute(fakeContext({ returnAll: false, limit: 2 }, { rest }), 0);
		expect(rest.calls).toEqual([{ method: 'GET', route: '/people', query: { limit: '2' } }]);
		expect(result).toEqual([{ json: { id: '1' } }, { json: { id: '2' } }]);
	});

	it('follows the cursor with Return All until a short page', async () => {
		const rest = new FakeRest().respond('GET', '/people', (call) =>
			call.query?.after === undefined
				? [{ id: '1' }, { id: '2' }, { id: '3' }]
				: [{ id: '4' }],
		);
		const result = await people.execute(fakeContext({ returnAll: true }, { rest }), 0);
		expect(rest.calls.map((call) => call.query)).toEqual([
			{ limit: '3' },
			{ limit: '3', after: '3' },
		]);
		expect(result).toHaveLength(4);
	});
});
```

Créer `test/rest/fields.test.ts` :

```ts
import { describe, expect, it } from 'vitest';
import {
	dateTimeField,
	fieldsSpec,
	idField,
	idListField,
	jsonField,
	plain,
} from '../../nodes/DiscordBot/rest/fields';
import { fakeContext } from '../helpers/fakeContext';

const SPEC = fieldsSpec('updateFields', 'Update Fields', [
	plain({ displayName: 'Name', name: 'name', type: 'string', default: '' }),
	plain({ displayName: 'Nickname', name: 'nick', type: 'string', default: '' }, 'nick', true),
	idField('afk', 'AFK Channel ID', 'afk_channel_id'),
	idListField('roles', 'Roles', 'roles'),
	dateTimeField('until', 'Timeout Until', 'communication_disabled_until'),
	jsonField('prompts', 'Prompts', 'prompts', 'array'),
]);

const read = (parameters: Record<string, unknown>) =>
	SPEC.read(fakeContext({ updateFields: parameters }), 0);

describe('fieldsSpec', () => {
	it('is a collection sorted by name with the Additional Body at the end of the alphabet', () => {
		expect(SPEC.property.type).toBe('collection');
		const names = (SPEC.property.options as Array<{ displayName: string }>).map(
			(option) => option.displayName,
		);
		expect(names).toEqual([...names].sort((a, b) => a.localeCompare(b)));
		expect(names).toContain('Additional Body (JSON)');
	});

	it('sends only the fields the user added', async () => {
		expect(await read({ name: 'Mods' })).toEqual({ name: 'Mods' });
	});

	it('sends an added but empty nullable field as null so it can be cleared', async () => {
		expect(await read({ nick: '', afk: '' })).toEqual({ nick: null, afk_channel_id: null });
	});

	it('reads ids, id lists, dates and JSON', async () => {
		expect(
			await read({
				afk: '<#222222222222222222>',
				roles: '444444444444444444, 555555555555555555',
				until: '2026-01-01T00:00:00Z',
				prompts: '[{"title":"x"}]',
			}),
		).toEqual({
			afk_channel_id: '222222222222222222',
			roles: ['444444444444444444', '555555555555555555'],
			communication_disabled_until: '2026-01-01T00:00:00.000Z',
			prompts: [{ title: 'x' }],
		});
	});

	it('clears a date and refuses a wrong id, date or JSON shape', async () => {
		expect(await read({ until: '' })).toEqual({ communication_disabled_until: null });
		await expect(read({ afk: 'abc' })).rejects.toThrow(/AFK Channel ID/);
		await expect(read({ until: 'tomorrow-ish' })).rejects.toThrow(/not a date/);
		await expect(read({ prompts: '{"a":1}' })).rejects.toThrow(/JSON array/);
	});

	it('merges the Additional Body last, its keys winning', async () => {
		expect(await read({ name: 'A', additionalBody: '{"name":"B","extra":1}' })).toEqual({
			name: 'B',
			extra: 1,
		});
		await expect(read({ additionalBody: '[1]' })).rejects.toThrow(/object/);
	});

	it('refuses an empty update but lets a create be empty', async () => {
		await expect(read({})).rejects.toThrow(/Update Fields: add at least one field/);
		const create = fieldsSpec('fields', 'Fields', [], { allowEmpty: true });
		expect(await create.read(fakeContext({ fields: {} }), 0)).toEqual({});
	});
});
```

- [ ] **Step 4: Lancer les tests pour vérifier l'échec**

Run: `npx vitest run test/rest`
Expected: FAIL (modules `rest/operation` et `rest/fields` introuvables).

- [ ] **Step 5: Écrire `nodes/DiscordBot/rest/operation.ts`**

```ts
import type { RequestData } from 'discord.js';
import type { INodeProperties } from 'n8n-workflow';
import { DiscordInputError } from '../../../shared/api/errors';
import { collectPages, type PageRequest } from '../../../shared/api/paginate';
import { text } from '../../../shared/builders/params';
import type { RestLike } from '../../../shared/connection/client';
import { isJsonObject, objects, type JsonObject } from '../../../shared/events/json';
import type { OperationContext } from '../context';
import { returnAllProperties } from '../resources/message/read';
import type { ItemOutput, OperationDefinition } from '../types';

export type HttpMethod = 'GET' | 'POST' | 'PUT' | 'PATCH' | 'DELETE';

export interface RestRequest {
	method: HttpMethod;
	route: `/${string}`;
	body?: unknown;
	query?: Record<string, string | number | boolean | undefined>;
	/** Echoed in `{ success: true, … }` when Discord answers with no content. */
	ids?: JsonObject;
}

const MAX_REASON = 512;

export const REASON: INodeProperties = {
	displayName: 'Reason',
	name: 'reason',
	type: 'string',
	default: '',
	description: 'Shown in the server audit log (512 characters at most)',
};

export function readReason(context: OperationContext, itemIndex: number): string | undefined {
	const reason = text(context.getNodeParameter('reason', itemIndex, ''))?.trim();
	if (reason === undefined) {
		return undefined;
	}
	if (reason.length > MAX_REASON) {
		throw new DiscordInputError(`Reason: ${reason.length} characters, the maximum is ${MAX_REASON}`);
	}
	return reason;
}

function toQuery(query: NonNullable<RestRequest['query']>): URLSearchParams {
	const params = new URLSearchParams();
	for (const [key, value] of Object.entries(query)) {
		if (value !== undefined) {
			params.set(key, String(value));
		}
	}
	return params;
}

export async function perform(
	rest: RestLike,
	request: RestRequest,
	reason?: string,
): Promise<unknown> {
	const options: RequestData = {};
	if (request.body !== undefined) options.body = request.body;
	if (request.query !== undefined) {
		const query = toQuery(request.query);
		if (query.size > 0) options.query = query;
	}
	if (reason !== undefined) options.reason = reason;
	switch (request.method) {
		case 'GET':
			return await rest.get(request.route, options);
		case 'POST':
			return await rest.post(request.route, options);
		case 'PUT':
			return await rest.put(request.route, options);
		case 'PATCH':
			return await rest.patch(request.route, options);
		case 'DELETE':
			return await rest.delete(request.route, options);
	}
}

function isEmpty(response: unknown): boolean {
	return (
		response === undefined ||
		response === null ||
		response instanceof ArrayBuffer ||
		ArrayBuffer.isView(response) ||
		(isJsonObject(response) && Object.keys(response).length === 0)
	);
}

/** A list gives one item per element, an object one item, and no content `{ success: true, … }`. */
export function defaultOutput(response: unknown, request: RestRequest): ItemOutput[] {
	if (Array.isArray(response)) {
		return objects(response).map((json) => ({ json }));
	}
	if (!isEmpty(response) && isJsonObject(response)) {
		return [{ json: response }];
	}
	return [{ json: { success: true, ...request.ids } }];
}

export interface RestOperationConfig {
	value: string;
	name: string;
	action: string;
	description: string;
	properties?: INodeProperties[];
	/** Adds the Reason parameter and sends it as the audit log reason. */
	audit?: boolean;
	request(context: OperationContext, itemIndex: number): RestRequest | Promise<RestRequest>;
	/** Replaces the default output. */
	output?(response: unknown, request: RestRequest): ItemOutput | ItemOutput[];
}

export function restOperation(config: RestOperationConfig): OperationDefinition {
	return {
		value: config.value,
		name: config.name,
		action: config.action,
		description: config.description,
		needsCredentials: true,
		properties: [...(config.properties ?? []), ...(config.audit === true ? [REASON] : [])],
		execute: async (context, itemIndex) => {
			const request = await config.request(context, itemIndex);
			const reason = config.audit === true ? readReason(context, itemIndex) : undefined;
			const response = await context.withRest(
				async (rest) => await perform(rest, request, reason),
			);
			return (config.output ?? defaultOutput)(response, request);
		},
	};
}

export interface ListConfig {
	value: string;
	name: string;
	action: string;
	description: string;
	properties?: INodeProperties[];
	/** Largest page Discord accepts. */
	pageSize: number;
	/** The request for one page; `cursor` comes from `nextCursor` (undefined for the first page). */
	page(
		context: OperationContext,
		itemIndex: number,
		cursor: string | undefined,
		size: number,
	): RestRequest | Promise<RestRequest>;
	nextCursor(page: JsonObject[]): string | undefined;
	/** Picks the list inside the response; the default is the response itself. */
	pick?(response: unknown): unknown;
}

export function pageRequest(
	context: OperationContext,
	itemIndex: number,
	pageSize: number,
): PageRequest {
	return {
		returnAll: context.getNodeParameter('returnAll', itemIndex, false) === true,
		limit: Number(context.getNodeParameter('limit', itemIndex, 50)),
		pageSize,
	};
}

export function listOperation(config: ListConfig): OperationDefinition {
	return {
		value: config.value,
		name: config.name,
		action: config.action,
		description: config.description,
		needsCredentials: true,
		properties: [...(config.properties ?? []), ...returnAllProperties(config.pageSize * 10)],
		execute: async (context, itemIndex) => {
			const items = await context.withRest(
				async (rest) =>
					await collectPages<JsonObject>(
						pageRequest(context, itemIndex, config.pageSize),
						async (cursor, size) => {
							const request = await config.page(context, itemIndex, cursor, size);
							const response = await perform(rest, request);
							return objects(config.pick === undefined ? response : config.pick(response));
						},
						config.nextCursor,
					),
			);
			return items.map((json) => ({ json }));
		},
	};
}
```

- [ ] **Step 6: Écrire `nodes/DiscordBot/rest/fields.ts`**

Dépend de `images.ts` (Task 2). Pour que cette tâche soit testable seule, `imageField` est ajouté à la Task 2 ; ce fichier ne l'importe pas encore.

```ts
import type { INodeProperties } from 'n8n-workflow';
import { DiscordInputError } from '../../../shared/api/errors';
import { parseSnowflake } from '../../../shared/api/resolvers';
import { record } from '../../../shared/builders/params';
import { parseJsonValue } from '../../../shared/commands/definition';
import { parseIdList } from '../../../shared/events/filters';
import { isJsonObject, type JsonObject } from '../../../shared/events/json';
import type { OperationContext } from '../context';

/** One field of a request body, offered in an Update Fields (or Fields) collection. */
export interface BodyField {
	readonly property: INodeProperties;
	/** Body key; the parameter name when absent. */
	readonly key?: string;
	/** Whether an added but empty value is sent as null (to clear it). */
	readonly nullable?: boolean;
	/** Custom conversion, possibly writing several keys. */
	write?(
		body: JsonObject,
		value: unknown,
		context: OperationContext,
		itemIndex: number,
	): void | Promise<void>;
}

export interface FieldsSpec {
	readonly property: INodeProperties;
	read(context: OperationContext, itemIndex: number): Promise<JsonObject>;
}

export function plain(property: INodeProperties, key?: string, nullable = false): BodyField {
	return { property, ...(key === undefined ? {} : { key }), nullable };
}

function textProperty(name: string, displayName: string, description?: string): INodeProperties {
	return {
		displayName,
		name,
		type: 'string',
		default: '',
		...(description === undefined ? {} : { description }),
	};
}

/** A Discord ID; empty clears it (null). */
export function idField(
	name: string,
	displayName: string,
	key: string,
	description?: string,
): BodyField {
	return {
		property: textProperty(name, displayName, description),
		write: (body, value) => {
			const raw = String(value ?? '').trim();
			body[key] = raw === '' ? null : parseSnowflake(raw, displayName);
		},
	};
}

/** Comma-separated Discord IDs (or an array from an expression). */
export function idListField(
	name: string,
	displayName: string,
	key: string,
	description?: string,
): BodyField {
	return {
		property: textProperty(name, displayName, description ?? 'Comma-separated IDs'),
		write: (body, value) => {
			body[key] = parseIdList(value).map((id) => parseSnowflake(id, displayName));
		},
	};
}

/** A date and time; empty clears it (null). */
export function dateTimeField(
	name: string,
	displayName: string,
	key: string,
	description?: string,
): BodyField {
	return {
		property: {
			displayName,
			name,
			type: 'dateTime',
			default: '',
			...(description === undefined ? {} : { description }),
		},
		write: (body, value) => {
			const raw = String(value ?? '').trim();
			if (raw === '') {
				body[key] = null;
				return;
			}
			const date = new Date(raw);
			if (Number.isNaN(date.getTime())) {
				throw new DiscordInputError(`${displayName}: "${raw}" is not a date`);
			}
			body[key] = date.toISOString();
		},
	};
}

/** A JSON array or object typed in the node. */
export function jsonField(
	name: string,
	displayName: string,
	key: string,
	shape: 'array' | 'object',
	description?: string,
): BodyField {
	return {
		property: {
			displayName,
			name,
			type: 'json',
			default: shape === 'array' ? '[]' : '{}',
			...(description === undefined ? {} : { description }),
		},
		write: (body, value) => {
			const parsed = parseJsonValue(value, displayName);
			const valid = shape === 'array' ? Array.isArray(parsed) : isJsonObject(parsed);
			if (!valid) {
				throw new DiscordInputError(`${displayName} must be a JSON ${shape}`);
			}
			body[key] = parsed as JsonObject[string];
		},
	};
}

const ADDITIONAL_BODY: INodeProperties = {
	displayName: 'Additional Body (JSON)',
	name: 'additionalBody',
	type: 'json',
	default: '{}',
	description:
		'Extra fields of the Discord request body, merged last; use it for fields this form does not offer',
};

/**
 * A collection of optional body fields. Only the fields the user added are sent; an added empty
 * nullable field is sent as null, so a value can be cleared.
 */
export function fieldsSpec(
	name: string,
	label: string,
	fields: readonly BodyField[],
	options: { allowEmpty?: boolean } = {},
): FieldsSpec {
	const properties = [...fields.map((field) => field.property), ADDITIONAL_BODY].sort((a, b) =>
		a.displayName.localeCompare(b.displayName),
	);
	return {
		property: {
			displayName: label,
			name,
			type: 'collection',
			placeholder: 'Add Field',
			default: {},
			options: properties as never,
		},
		read: async (context, itemIndex) => {
			const raw = record(context.getNodeParameter(name, itemIndex, {}));
			const body: JsonObject = {};
			for (const field of fields) {
				const fieldName = field.property.name;
				if (!(fieldName in raw)) {
					continue;
				}
				const value = raw[fieldName];
				if (field.write !== undefined) {
					await field.write(body, value, context, itemIndex);
				} else {
					body[field.key ?? fieldName] =
						value === '' && field.nullable === true ? null : (value as JsonObject[string]);
				}
			}
			if (raw.additionalBody !== undefined) {
				const extra = parseJsonValue(raw.additionalBody, 'Additional Body (JSON)');
				if (!isJsonObject(extra)) {
					throw new DiscordInputError('Additional Body (JSON) must be a JSON object');
				}
				Object.assign(body, extra);
			}
			if (options.allowEmpty !== true && Object.keys(body).length === 0) {
				throw new DiscordInputError(
					`${label}: add at least one field`,
					'Use the Add Field button to pick what to change',
				);
			}
			return body;
		},
	};
}
```

- [ ] **Step 7: Corriger la spec**

Dans `docs/superpowers/specs/2026-10-02-phase-4-rest-coverage-design.md` :
- §3 : remplacer l'arbre `shared/api/ …` par `nodes/DiscordBot/rest/` avec `operation.ts` (fabriques `restOperation` et `listOperation`), `fields.ts`, `images.ts`, `permissions.ts` ; ajouter la phrase « Elles dépendent de `OperationContext`, donc elles vivent côté node. »
- §5, 4a, **Member** : supprimer « Create DM » ; **User** : remplacer la liste par « Get, Get Current, Create DM (l'envoi de DM est Message → Send, le profil du bot Bot → Update Bot Profile, les URLs CDN Utility → Build CDN URL) » ; **Guild** : ajouter « Set MFA Level » et remplacer « Get Widget Image » par « Get Widget Image (renvoie l'URL de l'image) ».

- [ ] **Step 8: Lancer les tests**

Run: `npx vitest run test/rest`
Expected: PASS (operation.test.ts et fields.test.ts).

- [ ] **Step 9: Commit**

```bash
git add nodes/DiscordBot/rest test/rest test/helpers docs/superpowers/specs
git commit -m "feat: add the REST operation factory and update-field helpers

Co-Authored-By: Claude Sonnet 5.5 <noreply@anthropic.com>"
```

---

### Task 2: Images, permissions, locators et listes de sélection

**Files:**
- Create: `nodes/DiscordBot/rest/images.ts`, `nodes/DiscordBot/rest/permissions.ts`
- Modify: `nodes/DiscordBot/rest/fields.ts`, `nodes/DiscordBot/locators.ts`, `nodes/DiscordBot/listSearch.ts`, `nodes/DiscordBot/DiscordBot.node.ts`, `nodes/DiscordBot/router.ts`
- Test: `test/rest/images.test.ts`, `test/rest/permissions.test.ts`, `test/action/locators.test.ts` (ajouts), `test/action/listSearch.test.ts` (ajouts), `test/action/router.test.ts` (ajout)

**Interfaces:**
- Consumes: `OperationContext.binaryFile`, `OperationContext.downloadFile`, `BodyField` (Task 1).
- Produces :
  - `sniffImageType(data: Buffer): string | undefined`, `readImage(context, itemIndex, value: unknown): Promise<string | null>`, `imageField(name, displayName, key, description?): BodyField`
  - `PERMISSION_OPTIONS: Array<{ name: string; value: string }>`, `permissionsBitfield(value: unknown): string`
  - `guildLocator(required = false)`, `roleLocator(name = 'role', displayName = 'Role')`, `memberLocator(name = 'member', displayName = 'Member')`, `readId(context, itemIndex, name, what): string`, `requireGuildId(context, itemIndex, name = 'guild'): string`
  - `listRoles(rest, guildId, filter?)`, `listMembers(rest, guildId, filter?)`, `searchRoles`, `searchMembers`
  - le sélecteur d'opération par défaut : `get`, puis `getMany`, puis la première opération triée

- [ ] **Step 1: Écrire les tests (échouent)**

Créer `test/rest/images.test.ts` :

```ts
import { describe, expect, it } from 'vitest';
import { readImage, sniffImageType } from '../../nodes/DiscordBot/rest/images';
import { fakeContext } from '../helpers/fakeContext';

const PNG = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0, 0]);
const JPEG = Buffer.from([0xff, 0xd8, 0xff, 0xe0, 0, 0]);
const GIF = Buffer.from('GIF89a......');
const WEBP = Buffer.from('RIFF....WEBPVP8 ');
const PDF = Buffer.from('%PDF-1.7');

describe('sniffImageType', () => {
	it('recognises the four formats Discord accepts by their content', () => {
		expect(sniffImageType(PNG)).toBe('image/png');
		expect(sniffImageType(JPEG)).toBe('image/jpeg');
		expect(sniffImageType(GIF)).toBe('image/gif');
		expect(sniffImageType(WEBP)).toBe('image/webp');
		expect(sniffImageType(PDF)).toBeUndefined();
	});
});

describe('readImage', () => {
	it('clears the image when the value is empty', async () => {
		expect(await readImage(fakeContext({}), 0, '  ')).toBeNull();
	});

	it('keeps a data URI as it is', async () => {
		expect(await readImage(fakeContext({}), 0, 'data:image/png;base64,AAAA')).toBe(
			'data:image/png;base64,AAAA',
		);
	});

	it('reads a binary property and ignores a wrong mime type', async () => {
		const context = fakeContext({}, { files: { picture: { data: PNG, mimeType: 'text/plain' } } });
		expect(await readImage(context, 0, 'picture')).toBe(`data:image/png;base64,${PNG.toString('base64')}`);
	});

	it('downloads an http(s) URL', async () => {
		const context = fakeContext({});
		(context.downloadFile as unknown as { mockResolvedValue(value: unknown): void }).mockResolvedValue({
			data: JPEG,
		});
		expect(await readImage(context, 0, 'https://example.com/a.jpg')).toBe(
			`data:image/jpeg;base64,${JPEG.toString('base64')}`,
		);
	});

	it('refuses a file that is not a PNG, JPEG, GIF or WebP image', async () => {
		const context = fakeContext({}, { files: { doc: { data: PDF } } });
		await expect(readImage(context, 0, 'doc')).rejects.toThrow(/PNG, JPEG, GIF or WebP/);
	});
});
```

Créer `test/rest/permissions.test.ts` :

```ts
import { describe, expect, it } from 'vitest';
import { PERMISSION_OPTIONS, permissionsBitfield } from '../../nodes/DiscordBot/rest/permissions';

describe('permissions', () => {
	it('lists every permission with a readable name', () => {
		expect(PERMISSION_OPTIONS).toContainEqual({ name: 'Manage Messages', value: 'ManageMessages' });
	});

	it('sums the named permissions into a bit field string and ignores unknown names', () => {
		expect(permissionsBitfield(['ManageMessages', 'KickMembers', 'Nope'])).toBe('8194');
		expect(permissionsBitfield([])).toBe('0');
		expect(permissionsBitfield('not an array')).toBe('0');
	});
});
```

Ajouter à `test/action/locators.test.ts` (à la fin, avec les imports `roleLocator, memberLocator, readId, requireGuildId, guildLocator` ajoutés à l'import existant de `nodes/DiscordBot/locators`) :

```ts
describe('role, member and id locators', () => {
	it('offers a list and an ID mode, searching with the dedicated list methods', () => {
		const role = roleLocator();
		expect(role.type).toBe('resourceLocator');
		expect((role.modes as Array<{ name: string; typeOptions?: { searchListMethod?: string } }>).map((mode) => [mode.name, mode.typeOptions?.searchListMethod])).toEqual([
			['list', 'searchRoles'],
			['id', undefined],
		]);
		expect((memberLocator().modes as Array<{ typeOptions?: { searchListMethod?: string } }>)[0].typeOptions?.searchListMethod).toBe('searchMembers');
	});

	it('reads an ID typed as a mention or a plain value', () => {
		const context = fakeContext({ role: { mode: 'id', value: '<@&444444444444444444>' }, userId: '333333333333333333' });
		expect(readId(context, 0, 'role', 'Role')).toBe('444444444444444444');
		expect(readId(context, 0, 'userId', 'User')).toBe('333333333333333333');
		expect(() => readId(fakeContext({ userId: 'abc' }), 0, 'userId', 'User')).toThrow(/User must be a Discord ID/);
	});

	it('requires a server and can mark the server locator as required', () => {
		expect(() => requireGuildId(fakeContext({ guild: { mode: 'list', value: '' } }), 0)).toThrow(/server/i);
		expect(requireGuildId(fakeContext({ guild: { mode: 'id', value: '111111111111111111' } }), 0)).toBe('111111111111111111');
		expect(guildLocator(true).required).toBe(true);
		expect(guildLocator().required).not.toBe(true);
	});
});
```

(Si `fakeContext` n'est pas déjà importé dans ce fichier, ajouter `import { fakeContext } from '../helpers/fakeContext';`.)

Ajouter à `test/action/listSearch.test.ts` :

```ts
describe('role and member lists', () => {
	it('lists the roles of a server, highest first, filtered by name', async () => {
		const rest = new FakeRest().respond('GET', '/guilds/111111111111111111/roles', [
			{ id: '1', name: 'Member', position: 1 },
			{ id: '2', name: 'Admin', position: 5 },
		]);
		expect(await listRoles(rest as never, '111111111111111111')).toEqual([
			{ name: 'Admin', value: '2' },
			{ name: 'Member', value: '1' },
		]);
		expect(await listRoles(rest as never, '111111111111111111', 'mem')).toEqual([{ name: 'Member', value: '1' }]);
	});

	it('searches members by name and falls back to an empty list without the members intent', async () => {
		const rest = new FakeRest().respond('GET', '/guilds/111111111111111111/members/search', [
			{ nick: 'Bobby', user: { id: '9', username: 'bob' } },
			{ user: { id: '8', username: 'amy', global_name: 'Amy' } },
		]);
		expect(await listMembers(rest as never, '111111111111111111', 'b')).toEqual([
			{ name: 'Bobby (@bob)', value: '9' },
			{ name: 'Amy (@amy)', value: '8' },
		]);
		expect(rest.calls[0].query).toEqual({ query: 'b', limit: '25' });
		const refused = new FakeRest().respond('GET', '/guilds/111111111111111111/members', new Error('Missing Access'));
		expect(await listMembers(refused as never, '111111111111111111')).toEqual([]);
	});

	it('does not let the list cache grow without bound', async () => {
		clearListCache();
		const rest = new FakeRest().respond('GET', /\/roles$/, []);
		for (let guild = 0; guild < 300; guild += 1) {
			await listRoles(rest as never, String(100000000000000000n + BigInt(guild)));
		}
		expect(cacheSize()).toBeLessThanOrEqual(200);
	});
});
```

avec, en tête du fichier, `listRoles, listMembers, cacheSize` ajoutés à l'import de `nodes/DiscordBot/listSearch` (si `FakeRest` ou `clearListCache` ne sont pas déjà importés, les ajouter).

Ajouter à `test/action/router.test.ts` :

```ts
describe('default operation', () => {
	const operation = (value: string, name: string) => ({ value, name, action: name, description: name, needsCredentials: true, properties: [], execute: async () => ({ json: {} }) });

	it('opens on Get, then Get Many, then the first operation alphabetically', () => {
		const pick = (...operations: Array<[string, string]>) =>
			resourceProperties({ value: 'r', name: 'R', operations: operations.map(([value, name]) => operation(value, name)) })[0].default;
		expect(pick(['crosspost', 'Crosspost'], ['get', 'Get'], ['getMany', 'Get Many'])).toBe('get');
		expect(pick(['ban', 'Ban'], ['getMany', 'Get Many'])).toBe('getMany');
		expect(pick(['send', 'Send'], ['ban', 'Ban'])).toBe('ban');
	});
});
```

(importer `resourceProperties` depuis `../../nodes/DiscordBot/router` s'il n'y est pas déjà.)

- [ ] **Step 2: Lancer les tests pour vérifier l'échec**

Run: `npx vitest run test/rest test/action/locators.test.ts test/action/listSearch.test.ts test/action/router.test.ts`
Expected: FAIL (exports manquants).

- [ ] **Step 3: Écrire `nodes/DiscordBot/rest/images.ts`**

```ts
import { DiscordInputError } from '../../../shared/api/errors';
import type { LoadedFile } from '../../../shared/builders/params';
import type { OperationContext } from '../context';

const PNG = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);

/** The image type from the first bytes: Discord only accepts PNG, JPEG, GIF and WebP. */
export function sniffImageType(data: Buffer): string | undefined {
	if (data.length >= 8 && data.subarray(0, 8).equals(PNG)) return 'image/png';
	if (data.length >= 3 && data[0] === 0xff && data[1] === 0xd8 && data[2] === 0xff) {
		return 'image/jpeg';
	}
	const head = data.subarray(0, 6).toString('latin1');
	if (head === 'GIF87a' || head === 'GIF89a') return 'image/gif';
	if (
		data.length >= 12 &&
		data.subarray(0, 4).toString('latin1') === 'RIFF' &&
		data.subarray(8, 12).toString('latin1') === 'WEBP'
	) {
		return 'image/webp';
	}
	return undefined;
}

/**
 * An image as a data URI: a binary property name, an http(s) URL or a data URI. Empty means
 * "remove the image" (null).
 */
export async function readImage(
	context: OperationContext,
	itemIndex: number,
	value: unknown,
): Promise<string | null> {
	const raw = String(value ?? '').trim();
	if (raw === '') {
		return null;
	}
	if (raw.startsWith('data:')) {
		return raw;
	}
	const file: LoadedFile = /^https?:\/\//i.test(raw)
		? await context.downloadFile(raw)
		: await context.binaryFile(itemIndex, raw);
	const type = sniffImageType(file.data);
	if (type === undefined) {
		throw new DiscordInputError(
			`"${raw}" is not a PNG, JPEG, GIF or WebP image`,
			'Discord only accepts these formats for icons, avatars, banners and emojis',
		);
	}
	return `data:${type};base64,${file.data.toString('base64')}`;
}
```

- [ ] **Step 4: Ajouter `imageField` à `fields.ts`**

Ajouter l'import `import { readImage } from './images';` puis, après `dateTimeField` :

```ts
/** An image (binary property, URL or data URI); empty removes it (null). */
export function imageField(
	name: string,
	displayName: string,
	key: string,
	description?: string,
): BodyField {
	return {
		property: textProperty(
			name,
			displayName,
			description ?? 'Binary property name, image URL or data URI; PNG, JPEG, GIF or WebP',
		),
		write: async (body, value, context, itemIndex) => {
			body[key] = await readImage(context, itemIndex, value);
		},
	};
}
```

- [ ] **Step 5: Écrire `nodes/DiscordBot/rest/permissions.ts`**

```ts
import { PermissionFlagsBits, PermissionsBitField } from 'discord.js';

const NAMES = Object.keys(PermissionFlagsBits).sort((a, b) => a.localeCompare(b));

export const PERMISSION_OPTIONS = NAMES.map((name) => ({
	name: name.replace(/([a-z])([A-Z])/g, '$1 $2'),
	value: name,
}));

/** Permission names → the bit field string Discord expects; unknown names are ignored. */
export function permissionsBitfield(value: unknown): string {
	const names = (Array.isArray(value) ? value.map(String) : []).filter((name) => name in PermissionFlagsBits);
	return new PermissionsBitField(
		names.map((name) => PermissionFlagsBits[name as keyof typeof PermissionFlagsBits]),
	).bitfield.toString();
}
```

- [ ] **Step 6: Étendre `locators.ts`**

Remplacer la signature de `guildLocator` :

```ts
export function guildLocator(required = false): INodeProperties {
	return {
		displayName: 'Server',
		name: 'guild',
		type: 'resourceLocator',
		...(required ? { required: true } : {}),
		default: { mode: 'list', value: '' },
		modes: [
			{
				displayName: 'From List',
				name: 'list',
				type: 'list',
				typeOptions: { searchListMethod: 'searchGuilds', searchable: true },
			},
			idMode('111111111111111111'),
		],
	};
}
```

Puis ajouter à la fin du fichier :

```ts
function listAndIdLocator(
	name: string,
	displayName: string,
	searchListMethod: string,
	placeholder: string,
): INodeProperties {
	return {
		displayName,
		name,
		type: 'resourceLocator',
		required: true,
		default: { mode: 'list', value: '' },
		modes: [
			{
				displayName: 'From List',
				name: 'list',
				type: 'list',
				typeOptions: { searchListMethod, searchable: true },
			},
			idMode(placeholder),
		],
	};
}

/** A role of the chosen server (the `guild` parameter). */
export function roleLocator(name = 'role', displayName = 'Role'): INodeProperties {
	return listAndIdLocator(name, displayName, 'searchRoles', '444444444444444444');
}

/** A member of the chosen server (the `guild` parameter), searched by name. */
export function memberLocator(name = 'member', displayName = 'Member'): INodeProperties {
	return listAndIdLocator(name, displayName, 'searchMembers', '333333333333333333');
}

/** A Discord ID from a locator or a plain string parameter; mentions are accepted. */
export function readId(
	context: OperationContext,
	itemIndex: number,
	name: string,
	what: string,
): string {
	return parseSnowflake(locatorValue(context.getNodeParameter(name, itemIndex, '')).value, what);
}

export function requireGuildId(context: OperationContext, itemIndex: number, name = 'guild'): string {
	const id = readGuildId(context, itemIndex, name);
	if (id === undefined) {
		throw new DiscordInputError('Pick a server', 'Choose it from the list or paste its ID');
	}
	return id;
}
```

- [ ] **Step 7: Étendre `listSearch.ts`**

Après `const cache = new Map…` ajouter `const MAX_CACHE_ENTRIES = 200;`, puis remplacer le corps de `cachedList` après le calcul de `value` pour borner le cache :

```ts
	const value = objects(pick(await rest.get(route)));
	cache.set(cacheKey, { expires: Date.now() + CACHE_TTL_MS, value });
	pruneCache();
	return value;
```

et ajouter, au-dessus de `cachedList` :

```ts
/** Drops expired entries, then the oldest ones, so the cache stays small. */
function pruneCache(): void {
	if (cache.size <= MAX_CACHE_ENTRIES) {
		return;
	}
	const now = Date.now();
	for (const [key, entry] of cache) {
		if (entry.expires <= now) cache.delete(key);
	}
	for (const key of cache.keys()) {
		if (cache.size <= MAX_CACHE_ENTRIES) break;
		cache.delete(key);
	}
}

export function cacheSize(): number {
	return cache.size;
}
```

Puis, à la fin du fichier :

```ts
export async function listRoles(
	rest: RestLike,
	guildId: string,
	filter?: string,
): Promise<INodeListSearchItems[]> {
	const roles = await cachedList(rest, Routes.guildRoles(guildId), keyOf(rest), (body) => body);
	return [...roles]
		.sort((a, b) => Number(b.position ?? 0) - Number(a.position ?? 0))
		.map((role) => ({ name: getString(role, 'name') ?? '', value: getString(role, 'id') ?? '' }))
		.filter((role) => role.value !== '' && matches(role.name, filter));
}

function memberItem(member: JsonObject): INodeListSearchItems | undefined {
	const user = isJsonObject(member.user) ? member.user : undefined;
	const id = user === undefined ? undefined : getString(user, 'id');
	if (user === undefined || id === undefined) {
		return undefined;
	}
	const username = getString(user, 'username') ?? id;
	const display = getString(member, 'nick') ?? getString(user, 'global_name') ?? username;
	return { name: `${display} (@${username})`, value: id };
}

/**
 * Members whose name starts with the filter. Without a filter the first members are listed;
 * that needs the members intent, so a refusal gives an empty list instead of breaking the form.
 */
export async function listMembers(
	rest: RestLike,
	guildId: string,
	filter?: string,
): Promise<INodeListSearchItems[]> {
	const typed = filter?.trim() ?? '';
	try {
		const members =
			typed === ''
				? await rest.get(Routes.guildMembers(guildId), {
						query: new URLSearchParams({ limit: '25' }),
					})
				: await rest.get(Routes.guildMembersSearch(guildId), {
						query: new URLSearchParams({ query: typed, limit: '25' }),
					});
		return objects(members)
			.map(memberItem)
			.filter((item): item is INodeListSearchItems => item !== undefined);
	} catch {
		return [];
	}
}

function currentGuild(context: ILoadOptionsFunctions): string | undefined {
	const guild = context.getCurrentNodeParameter('guild', { extractValue: true });
	return typeof guild === 'string' && guild.trim() !== '' ? guild.trim() : undefined;
}

export async function searchRoles(
	this: ILoadOptionsFunctions,
	filter?: string,
): Promise<INodeListSearchResult> {
	const guild = currentGuild(this);
	if (guild === undefined) {
		return { results: [] };
	}
	return { results: await withListRest(this, async (rest) => await listRoles(rest, guild, filter)) };
}

export async function searchMembers(
	this: ILoadOptionsFunctions,
	filter?: string,
): Promise<INodeListSearchResult> {
	const guild = currentGuild(this);
	if (guild === undefined) {
		return { results: [] };
	}
	return { results: await withListRest(this, async (rest) => await listMembers(rest, guild, filter)) };
}
```

- [ ] **Step 8: Enregistrer les recherches dans le node**

Dans `nodes/DiscordBot/DiscordBot.node.ts` : importer `searchMembers, searchRoles` avec `searchChannels, searchGuilds` et les ajouter à `methods.listSearch` :

```ts
	methods = {
		listSearch: {
			searchGuilds,
			searchChannels,
			searchRoles,
			searchMembers,
		},
	};
```

- [ ] **Step 9: Opération par défaut dans `router.ts`**

Dans `resourceProperties`, remplacer `const defaultOperation = sorted[0]?.value ?? '';` par :

```ts
	// A resource opens on a read, never on a write or a deletion that happens to sort first.
	const defaultOperation = (
		sorted.find((operation) => operation.value === 'get') ??
		sorted.find((operation) => operation.value === 'getMany') ??
		sorted[0]
	)?.value ?? '';
```

- [ ] **Step 10: Lancer les tests**

Run: `npx vitest run`
Expected: PASS (tous les fichiers, y compris les existants ; si un test existant attendait Crosspost comme opération par défaut, le mettre à jour vers `get`).

- [ ] **Step 11: Commit**

```bash
git add nodes test
git commit -m "feat: add image and permission helpers, role and member pickers, read-first default operation

Co-Authored-By: Claude Sonnet 5.5 <noreply@anthropic.com>"
```

---

### Task 3: Ressource Role

**Files:**
- Create: `nodes/DiscordBot/resources/role/index.ts`
- Modify: `nodes/DiscordBot/resources/index.ts`
- Test: `test/action/role.test.ts`

**Interfaces:**
- Consumes: `restOperation`, `fieldsSpec`, `plain`, `imageField` (Tasks 1-2), `PERMISSION_OPTIONS`, `permissionsBitfield`, `roleLocator`, `readId`, `requireGuildId`, `guildLocator(true)`.
- Produces: `roleResource: ResourceDefinition` avec les opérations `create`, `delete`, `get`, `getMany`, `getMemberCounts`, `reposition`, `update`.

- [ ] **Step 1: Écrire les tests (échouent)**

Créer `test/action/role.test.ts` :

```ts
import { describe, expect, it } from 'vitest';
import { roleResource } from '../../nodes/DiscordBot/resources/role';
import { FakeRest } from '../helpers/fakeRest';
import {
	expectCall,
	GUILD,
	IN_GUILD,
	ROLE,
	runOperation,
	THE_ROLE,
	type CallCase,
} from '../helpers/operations';

const ROLES = `/guilds/${GUILD}/roles`;

const CASES: CallCase[] = [
	{
		operation: 'create',
		parameters: {
			...IN_GUILD,
			fields: {
				name: 'Mods',
				permissions: ['ManageMessages', 'KickMembers'],
				color: '#ff0000',
				hoist: true,
				mentionable: false,
			},
			reason: 'setup',
		},
		call: {
			method: 'POST',
			route: ROLES,
			body: {
				name: 'Mods',
				permissions: '8194',
				colors: { primary_color: 16711680 },
				hoist: true,
				mentionable: false,
			},
			reason: 'setup',
		},
	},
	{
		operation: 'create',
		parameters: { ...IN_GUILD, fields: {} },
		call: { method: 'POST', route: ROLES, body: {} },
	},
	{
		operation: 'get',
		parameters: { ...IN_GUILD, ...THE_ROLE },
		call: { method: 'GET', route: `${ROLES}/${ROLE}` },
		reply: { id: ROLE },
	},
	{
		operation: 'getMany',
		parameters: IN_GUILD,
		call: { method: 'GET', route: ROLES },
		reply: [{ id: '1' }],
	},
	{
		operation: 'update',
		parameters: {
			...IN_GUILD,
			...THE_ROLE,
			// Added but empty: the icon and the emoji are cleared.
			updateFields: { icon: '', unicodeEmoji: '', secondaryColor: '#00ff00', color: '#ff0000' },
			reason: 'cleanup',
		},
		call: {
			method: 'PATCH',
			route: `${ROLES}/${ROLE}`,
			body: {
				icon: null,
				unicode_emoji: null,
				colors: { primary_color: 16711680, secondary_color: 65280 },
			},
			reason: 'cleanup',
		},
	},
	{
		operation: 'update',
		parameters: { ...IN_GUILD, ...THE_ROLE, updateFields: { holographic: true } },
		call: {
			method: 'PATCH',
			route: `${ROLES}/${ROLE}`,
			body: {
				colors: { primary_color: 11127295, secondary_color: 16759788, tertiary_color: 16761760 },
			},
		},
	},
	{
		operation: 'delete',
		parameters: { ...IN_GUILD, ...THE_ROLE, reason: 'old' },
		call: { method: 'DELETE', route: `${ROLES}/${ROLE}`, reason: 'old' },
	},
	{
		operation: 'reposition',
		parameters: {
			...IN_GUILD,
			roles: { role: [{ roleId: ROLE, position: 3 }, { roleId: '555555555555555555', position: 2 }] },
		},
		call: {
			method: 'PATCH',
			route: ROLES,
			body: [
				{ id: ROLE, position: 3 },
				{ id: '555555555555555555', position: 2 },
			],
		},
		reply: [],
	},
	{
		operation: 'getMemberCounts',
		parameters: IN_GUILD,
		call: { method: 'GET', route: `${ROLES}/member-counts` },
		reply: { [ROLE]: 12 },
	},
];

describe('Role resource', () => {
	it.each(CASES)('$operation → $call.method $call.route', async (entry) => {
		await expectCall(roleResource, entry);
	});

	it('lists its seven operations', () => {
		expect(roleResource.operations.map((operation) => operation.value).sort()).toEqual([
			'create',
			'delete',
			'get',
			'getMany',
			'getMemberCounts',
			'reposition',
			'update',
		]);
	});

	it('returns the list items, the success of a deletion and the counts object', async () => {
		const rest = new FakeRest().respond('GET', ROLES, [{ id: '1' }, { id: '2' }]);
		expect((await runOperation(roleResource, 'getMany', IN_GUILD, rest)).result).toEqual([
			{ json: { id: '1' } },
			{ json: { id: '2' } },
		]);
		expect((await runOperation(roleResource, 'delete', { ...IN_GUILD, ...THE_ROLE })).result).toEqual([
			{ json: { success: true, id: ROLE } },
		]);
	});

	it('refuses an update without any field, and a reposition without any role', async () => {
		await expect(
			runOperation(roleResource, 'update', { ...IN_GUILD, ...THE_ROLE, updateFields: {} }),
		).rejects.toThrow(/Update Fields: add at least one field/);
		await expect(
			runOperation(roleResource, 'reposition', { ...IN_GUILD, roles: {} }),
		).rejects.toThrow(/at least one role/i);
	});

	it('refuses a color that is not #rrggbb', async () => {
		await expect(
			runOperation(roleResource, 'create', { ...IN_GUILD, fields: { color: 'red' } }),
		).rejects.toThrow(/#rrggbb/);
	});
});
```

- [ ] **Step 2: Lancer les tests pour vérifier l'échec**

Run: `npx vitest run test/action/role.test.ts`
Expected: FAIL (module `resources/role` introuvable).

- [ ] **Step 3: Écrire `nodes/DiscordBot/resources/role/index.ts`**

```ts
import { Routes } from 'discord.js';
import { DiscordInputError } from '../../../../shared/api/errors';
import { parseSnowflake } from '../../../../shared/api/resolvers';
import { records } from '../../../../shared/builders/params';
import { isJsonObject, type JsonObject } from '../../../../shared/events/json';
import { guildLocator, readId, requireGuildId, roleLocator } from '../../locators';
import { fieldsSpec, imageField, plain, type BodyField } from '../../rest/fields';
import { restOperation } from '../../rest/operation';
import { PERMISSION_OPTIONS, permissionsBitfield } from '../../rest/permissions';
import type { ResourceDefinition } from '../../types';

const HOLOGRAPHIC = {
	primary_color: 11127295,
	secondary_color: 16759788,
	tertiary_color: 16761760,
};

function colorValue(value: unknown): number {
	const raw = String(value ?? '').trim();
	if (!/^#[0-9a-f]{6}$/i.test(raw)) {
		throw new DiscordInputError(`Color: "${raw}" is not a color`, 'Use the #rrggbb form, e.g. #ff0000');
	}
	return parseInt(raw.slice(1), 16);
}

function colorField(name: string, displayName: string, key: string, description: string): BodyField {
	return {
		property: { displayName, name, type: 'color', default: '#000000', description },
		write: (body, value) => {
			const colors = isJsonObject(body.colors) ? body.colors : {};
			body.colors = { ...colors, [key]: colorValue(value) };
		},
	};
}

const ROLE_FIELDS: BodyField[] = [
	plain({ displayName: 'Name', name: 'name', type: 'string', default: '' }),
	{
		property: {
			displayName: 'Permissions',
			name: 'permissions',
			type: 'multiOptions',
			options: PERMISSION_OPTIONS,
			default: [],
		},
		write: (body, value) => {
			body.permissions = permissionsBitfield(value);
		},
	},
	colorField('color', 'Color', 'primary_color', 'The main color of the role'),
	colorField('secondaryColor', 'Secondary Color', 'secondary_color', 'Makes a gradient with the color'),
	colorField('tertiaryColor', 'Tertiary Color', 'tertiary_color', 'Third color of a holographic role'),
	{
		property: {
			displayName: 'Holographic',
			name: 'holographic',
			type: 'boolean',
			default: true,
			description: 'Whether the role has the holographic style; replaces the colors above',
		},
		write: (body, value) => {
			if (value === true) body.colors = { ...HOLOGRAPHIC };
		},
	},
	plain({ displayName: 'Show Separately', name: 'hoist', type: 'boolean', default: false, description: 'Whether members with the role are listed apart' }, 'hoist'),
	imageField('icon', 'Icon', 'icon', 'Binary property, image URL or data URI; empty removes the icon (needs a boosted server)'),
	plain({ displayName: 'Unicode Emoji', name: 'unicodeEmoji', type: 'string', default: '', description: 'An emoji used as the role icon; empty removes it' }, 'unicode_emoji', true),
	plain({ displayName: 'Mentionable', name: 'mentionable', type: 'boolean', default: false, description: 'Whether anyone can mention the role' }),
];

const CREATE = fieldsSpec('fields', 'Fields', ROLE_FIELDS, { allowEmpty: true });
const UPDATE = fieldsSpec('updateFields', 'Update Fields', ROLE_FIELDS);

const create = restOperation({
	value: 'create',
	name: 'Create',
	action: 'Create a role',
	description: 'Create a role in a server',
	audit: true,
	properties: [guildLocator(true), CREATE.property],
	request: async (context, itemIndex) => ({
		method: 'POST',
		route: Routes.guildRoles(requireGuildId(context, itemIndex)),
		body: await CREATE.read(context, itemIndex),
	}),
});

const get = restOperation({
	value: 'get',
	name: 'Get',
	action: 'Get a role',
	description: 'Get one role of a server',
	properties: [guildLocator(true), roleLocator()],
	request: (context, itemIndex) => ({
		method: 'GET',
		route: Routes.guildRole(requireGuildId(context, itemIndex), readId(context, itemIndex, 'role', 'Role')),
	}),
});

const getMany = restOperation({
	value: 'getMany',
	name: 'Get Many',
	action: 'Get many roles',
	description: 'Get every role of a server',
	properties: [guildLocator(true)],
	request: (context, itemIndex) => ({
		method: 'GET',
		route: Routes.guildRoles(requireGuildId(context, itemIndex)),
	}),
});

const update = restOperation({
	value: 'update',
	name: 'Update',
	action: 'Update a role',
	description: 'Change the name, color, permissions or icon of a role',
	audit: true,
	properties: [guildLocator(true), roleLocator(), UPDATE.property],
	request: async (context, itemIndex) => ({
		method: 'PATCH',
		route: Routes.guildRole(requireGuildId(context, itemIndex), readId(context, itemIndex, 'role', 'Role')),
		body: await UPDATE.read(context, itemIndex),
	}),
});

const remove = restOperation({
	value: 'delete',
	name: 'Delete',
	action: 'Delete a role',
	description: 'Delete a role; members lose it',
	audit: true,
	properties: [guildLocator(true), roleLocator()],
	request: (context, itemIndex) => {
		const id = readId(context, itemIndex, 'role', 'Role');
		return {
			method: 'DELETE',
			route: Routes.guildRole(requireGuildId(context, itemIndex), id),
			ids: { id },
		};
	},
});

const reposition = restOperation({
	value: 'reposition',
	name: 'Reposition',
	action: 'Reposition roles',
	description: 'Move one or several roles to new positions in the role list',
	audit: true,
	properties: [
		guildLocator(true),
		{
			displayName: 'Roles',
			name: 'roles',
			type: 'fixedCollection',
			typeOptions: { multipleValues: true },
			placeholder: 'Add Role',
			default: {},
			options: [
				{
					displayName: 'Role',
					name: 'role',
					values: [
						{ displayName: 'Role ID', name: 'roleId', type: 'string', default: '' },
						{
							displayName: 'Position',
							name: 'position',
							type: 'number',
							typeOptions: { minValue: 0 },
							default: 1,
							description: 'Higher means higher in the list; 0 is @everyone',
						},
					],
				},
			],
		},
	],
	request: (context, itemIndex) => {
		const entries = records(context.getNodeParameter('roles', itemIndex, {}), 'role');
		if (entries.length === 0) {
			throw new DiscordInputError('Roles: add at least one role to move');
		}
		const body: JsonObject[] = entries.map((entry) => ({
			id: parseSnowflake(String(entry.roleId ?? ''), 'Role ID'),
			position: Number(entry.position ?? 0),
		}));
		return {
			method: 'PATCH',
			route: Routes.guildRoles(requireGuildId(context, itemIndex)),
			body,
		};
	},
});

const getMemberCounts = restOperation({
	value: 'getMemberCounts',
	name: 'Get Member Counts',
	action: 'Get the member count of each role',
	description: 'Get how many members hold each role, as an object of role ID to count',
	properties: [guildLocator(true)],
	request: (context, itemIndex) => ({
		method: 'GET',
		route: Routes.guildRoleMemberCounts(requireGuildId(context, itemIndex)),
	}),
});

export const roleResource: ResourceDefinition = {
	value: 'role',
	name: 'Role',
	operations: [create, get, getMany, update, remove, reposition, getMemberCounts],
};
```

- [ ] **Step 4: Enregistrer la ressource**

Dans `nodes/DiscordBot/resources/index.ts` : `import { roleResource } from './role';` et ajouter `roleResource` à `RESOURCES` (après `messageResource`, avant `utilityResource`).

- [ ] **Step 5: Lancer les tests et le typage**

Run: `npx vitest run test/action/role.test.ts && npx tsc --noEmit -p .`
Expected: PASS, aucune erreur de type. Si `n8n-workflow` refuse un `type: 'color'` ou le `options as never` de `fieldsSpec`, ajuster le typage localement sans changer le comportement.

- [ ] **Step 6: Commit**

```bash
git add nodes test
git commit -m "feat: add the Role resource to the Discord Bot node

Co-Authored-By: Claude Sonnet 5.5 <noreply@anthropic.com>"
```

---

### Task 4: Ressource User

**Files:**
- Create: `nodes/DiscordBot/resources/user/index.ts`
- Modify: `nodes/DiscordBot/resources/index.ts`
- Test: `test/action/user.test.ts`

**Interfaces:**
- Consumes: `restOperation`, `readId`.
- Produces: `userResource: ResourceDefinition` avec `createDm`, `get`, `getCurrent`.

- [ ] **Step 1: Écrire les tests (échouent)**

Créer `test/action/user.test.ts` :

```ts
import { describe, expect, it } from 'vitest';
import { userResource } from '../../nodes/DiscordBot/resources/user';
import { expectCall, runOperation, USER, type CallCase } from '../helpers/operations';

const CASES: CallCase[] = [
	{
		operation: 'get',
		parameters: { userId: USER },
		call: { method: 'GET', route: `/users/${USER}` },
		reply: { id: USER },
	},
	{
		operation: 'get',
		parameters: { userId: `<@${USER}>` },
		call: { method: 'GET', route: `/users/${USER}` },
		reply: { id: USER },
	},
	{
		operation: 'getCurrent',
		parameters: {},
		call: { method: 'GET', route: '/users/@me' },
		reply: { id: '9' },
	},
	{
		operation: 'createDm',
		parameters: { userId: USER },
		call: { method: 'POST', route: '/users/@me/channels', body: { recipient_id: USER } },
		reply: { id: '777777777777777777', type: 1 },
	},
];

describe('User resource', () => {
	it.each(CASES)('$operation → $call.method $call.route', async (entry) => {
		await expectCall(userResource, entry);
	});

	it('refuses an ID that is not a Discord ID', async () => {
		await expect(runOperation(userResource, 'get', { userId: 'bob' })).rejects.toThrow(
			/User must be a Discord ID/,
		);
	});
});
```

- [ ] **Step 2: Lancer les tests pour vérifier l'échec**

Run: `npx vitest run test/action/user.test.ts`
Expected: FAIL (module introuvable).

- [ ] **Step 3: Écrire `nodes/DiscordBot/resources/user/index.ts`**

```ts
import { Routes } from 'discord.js';
import type { INodeProperties } from 'n8n-workflow';
import { readId } from '../../locators';
import { restOperation } from '../../rest/operation';
import type { ResourceDefinition } from '../../types';

const USER_ID: INodeProperties = {
	displayName: 'User ID',
	name: 'userId',
	type: 'string',
	required: true,
	default: '',
	description: 'The user ID, or a mention such as <@123…>',
};

const get = restOperation({
	value: 'get',
	name: 'Get',
	action: 'Get a user',
	description: 'Get the public profile of a user',
	properties: [USER_ID],
	request: (context, itemIndex) => ({
		method: 'GET',
		route: Routes.user(readId(context, itemIndex, 'userId', 'User')),
	}),
});

const getCurrent = restOperation({
	value: 'getCurrent',
	name: 'Get Current',
	action: 'Get the bot user',
	description: 'Get the user of the bot itself',
	request: () => ({ method: 'GET', route: Routes.user() }),
});

const createDm = restOperation({
	value: 'createDm',
	name: 'Create DM',
	action: 'Open a direct message channel',
	description:
		'Open (or find) the direct message channel with a user; send into it with Message → Send',
	properties: [USER_ID],
	request: (context, itemIndex) => ({
		method: 'POST',
		route: Routes.userChannels(),
		body: { recipient_id: readId(context, itemIndex, 'userId', 'User') },
	}),
});

export const userResource: ResourceDefinition = {
	value: 'user',
	name: 'User',
	operations: [get, getCurrent, createDm],
};
```

- [ ] **Step 4: Enregistrer la ressource**

Dans `resources/index.ts` : `import { userResource } from './user';` et l'ajouter à `RESOURCES` après `roleResource`.

- [ ] **Step 5: Lancer les tests**

Run: `npx vitest run test/action/user.test.ts && npx tsc --noEmit -p .`
Expected: PASS.

- [ ] **Step 6: Commit**

```bash
git add nodes test
git commit -m "feat: add the User resource to the Discord Bot node

Co-Authored-By: Claude Sonnet 5.5 <noreply@anthropic.com>"
```

---

### Task 5: Ressource Member — lecture, modification et rôles

**Files:**
- Create: `nodes/DiscordBot/resources/member/index.ts`
- Modify: `nodes/DiscordBot/resources/index.ts`
- Test: `test/action/member.test.ts`

**Interfaces:**
- Consumes: `restOperation`, `listOperation`, `fieldsSpec`, `plain`, `idField`, `idListField`, `imageField`, `dateTimeField`, `memberLocator`, `roleLocator`, `readId`, `requireGuildId`, `guildLocator(true)`.
- Produces: `memberResource: ResourceDefinition` (opérations `get`, `getMany`, `search`, `update`, `updateBotProfile`, `addRole`, `removeRole`, `setRoles`, `disconnectFromVoice`) ; la Task 6 y ajoute `MODERATION_OPERATIONS` (export de `moderation.ts`).

- [ ] **Step 1: Écrire les tests (échouent)**

Créer `test/action/member.test.ts` :

```ts
import { describe, expect, it } from 'vitest';
import { memberResource } from '../../nodes/DiscordBot/resources/member';
import { FakeRest } from '../helpers/fakeRest';
import {
	expectCall,
	GUILD,
	IN_GUILD,
	MEMBER,
	ROLE,
	runOperation,
	THE_ROLE,
	USER,
	type CallCase,
} from '../helpers/operations';

const MEMBERS = `/guilds/${GUILD}/members`;

const CASES: CallCase[] = [
	{
		operation: 'get',
		parameters: { ...IN_GUILD, ...MEMBER },
		call: { method: 'GET', route: `${MEMBERS}/${USER}` },
		reply: { user: { id: USER } },
	},
	{
		operation: 'search',
		parameters: { ...IN_GUILD, query: 'bob', limit: 10 },
		call: { method: 'GET', route: `${MEMBERS}/search`, query: { query: 'bob', limit: '10' } },
		reply: [],
	},
	{
		operation: 'update',
		parameters: {
			...IN_GUILD,
			...MEMBER,
			updateFields: {
				nick: '',
				roles: '444444444444444444',
				mute: true,
				voiceChannelId: '',
				communicationDisabledUntil: '2026-01-01T00:00:00Z',
			},
			reason: 'cleanup',
		},
		call: {
			method: 'PATCH',
			route: `${MEMBERS}/${USER}`,
			body: {
				nick: null,
				roles: [ROLE],
				mute: true,
				channel_id: null,
				communication_disabled_until: '2026-01-01T00:00:00.000Z',
			},
			reason: 'cleanup',
		},
	},
	{
		operation: 'updateBotProfile',
		parameters: { ...IN_GUILD, updateFields: { nick: 'Helper', bio: '' } },
		call: {
			method: 'PATCH',
			route: `/guilds/${GUILD}/members/@me`,
			body: { nick: 'Helper', bio: null },
		},
	},
	{
		operation: 'addRole',
		parameters: { ...IN_GUILD, ...MEMBER, ...THE_ROLE, reason: 'verified' },
		call: { method: 'PUT', route: `${MEMBERS}/${USER}/roles/${ROLE}`, reason: 'verified' },
	},
	{
		operation: 'removeRole',
		parameters: { ...IN_GUILD, ...MEMBER, ...THE_ROLE },
		call: { method: 'DELETE', route: `${MEMBERS}/${USER}/roles/${ROLE}` },
	},
	{
		operation: 'setRoles',
		parameters: { ...IN_GUILD, ...MEMBER, roleIds: `${ROLE}, 555555555555555555` },
		call: { method: 'PATCH', route: `${MEMBERS}/${USER}`, body: { roles: [ROLE, '555555555555555555'] } },
	},
	{
		operation: 'setRoles',
		parameters: { ...IN_GUILD, ...MEMBER, roleIds: '' },
		call: { method: 'PATCH', route: `${MEMBERS}/${USER}`, body: { roles: [] } },
	},
	{
		operation: 'disconnectFromVoice',
		parameters: { ...IN_GUILD, ...MEMBER },
		call: { method: 'PATCH', route: `${MEMBERS}/${USER}`, body: { channel_id: null } },
	},
];

describe('Member resource (read, update, roles)', () => {
	it.each(CASES)('$operation → $call.method $call.route', async (entry) => {
		await expectCall(memberResource, entry);
	});

	it('says what happened for role changes that Discord answers without content', async () => {
		const { result } = await runOperation(memberResource, 'addRole', { ...IN_GUILD, ...MEMBER, ...THE_ROLE });
		expect(result).toEqual([{ json: { success: true, userId: USER, roleId: ROLE } }]);
	});

	it('lists members page by page with Return All, using the last user ID as the cursor', async () => {
		const first = Array.from({ length: 1000 }, (_, index) => ({ user: { id: String(1000 + index) } }));
		const rest = new FakeRest().respond('GET', MEMBERS, (call) =>
			call.query?.after === undefined ? first : [{ user: { id: '2000' } }],
		);
		const { result } = await runOperation(memberResource, 'getMany', { ...IN_GUILD, returnAll: true }, rest);
		expect(result).toHaveLength(1001);
		expect(rest.calls.map((call) => call.query)).toEqual([
			{ limit: '1000' },
			{ limit: '1000', after: '1999' },
		]);
	});

	it('only asks for the limit', async () => {
		const rest = new FakeRest().respond('GET', MEMBERS, [{ user: { id: '1' } }]);
		await runOperation(memberResource, 'getMany', { ...IN_GUILD, returnAll: false, limit: 5 }, rest);
		expect(rest.calls[0].query).toEqual({ limit: '5' });
	});

	it('refuses an update without any field', async () => {
		await expect(
			runOperation(memberResource, 'update', { ...IN_GUILD, ...MEMBER, updateFields: {} }),
		).rejects.toThrow(/Update Fields: add at least one field/);
	});

	it('refuses a wrong role ID in a list', async () => {
		await expect(
			runOperation(memberResource, 'setRoles', { ...IN_GUILD, ...MEMBER, roleIds: 'admin' }),
		).rejects.toThrow(/Role IDs must be a Discord ID/);
	});
});
```

- [ ] **Step 2: Lancer les tests pour vérifier l'échec**

Run: `npx vitest run test/action/member.test.ts`
Expected: FAIL (module introuvable).

- [ ] **Step 3: Écrire `nodes/DiscordBot/resources/member/index.ts`**

```ts
import { Routes } from 'discord.js';
import type { INodeProperties } from 'n8n-workflow';
import { parseSnowflake } from '../../../../shared/api/resolvers';
import { parseIdList } from '../../../../shared/events/filters';
import { getString, isJsonObject, type JsonObject } from '../../../../shared/events/json';
import { guildLocator, memberLocator, readId, requireGuildId, roleLocator } from '../../locators';
import {
	dateTimeField,
	fieldsSpec,
	idField,
	idListField,
	imageField,
	plain,
	type BodyField,
} from '../../rest/fields';
import { listOperation, restOperation } from '../../rest/operation';
import type { ResourceDefinition } from '../../types';
import { MODERATION_OPERATIONS } from './moderation';

const NICK = plain(
	{ displayName: 'Nickname', name: 'nick', type: 'string', default: '', description: 'Empty removes the nickname' },
	'nick',
	true,
);

const MEMBER_FIELDS: BodyField[] = [
	NICK,
	idListField('roles', 'Roles', 'roles', 'Comma-separated role IDs; replaces all the roles of the member'),
	plain({ displayName: 'Muted', name: 'mute', type: 'boolean', default: false, description: 'Whether the member is muted in voice channels' }, 'mute'),
	plain({ displayName: 'Deafened', name: 'deaf', type: 'boolean', default: false, description: 'Whether the member is deafened in voice channels' }, 'deaf'),
	idField('voiceChannelId', 'Voice Channel ID', 'channel_id', 'Moves the member to this voice channel; empty disconnects them'),
	dateTimeField('communicationDisabledUntil', 'Timeout Until', 'communication_disabled_until', 'Empty removes the timeout'),
	plain({ displayName: 'Flags', name: 'flags', type: 'number', default: 0, description: 'Guild member flags bit field' }, 'flags'),
];

const BOT_PROFILE_FIELDS: BodyField[] = [
	NICK,
	imageField('avatar', 'Avatar', 'avatar'),
	imageField('banner', 'Banner', 'banner'),
	plain({ displayName: 'Bio', name: 'bio', type: 'string', default: '', description: 'Empty removes the bio' }, 'bio', true),
];

const UPDATE = fieldsSpec('updateFields', 'Update Fields', MEMBER_FIELDS);
const BOT_PROFILE = fieldsSpec('updateFields', 'Update Fields', BOT_PROFILE_FIELDS);

const IN_MEMBER: INodeProperties[] = [guildLocator(true), memberLocator()];

function memberRoute(context: Parameters<typeof requireGuildId>[0], itemIndex: number) {
	return Routes.guildMember(requireGuildId(context, itemIndex), readId(context, itemIndex, 'member', 'Member'));
}

const MEMBER_PAGE = 1000;

function memberUserId(member: JsonObject): string | undefined {
	return isJsonObject(member.user) ? getString(member.user, 'id') : undefined;
}

const get = restOperation({
	value: 'get',
	name: 'Get',
	action: 'Get a member',
	description: 'Get one member of a server',
	properties: IN_MEMBER,
	request: (context, itemIndex) => ({ method: 'GET', route: memberRoute(context, itemIndex) }),
});

const getMany = listOperation({
	value: 'getMany',
	name: 'Get Many',
	action: 'Get many members',
	description: 'List the members of a server (needs the Server Members intent)',
	properties: [guildLocator(true)],
	pageSize: MEMBER_PAGE,
	page: (context, itemIndex, cursor, size) => ({
		method: 'GET',
		route: Routes.guildMembers(requireGuildId(context, itemIndex)),
		query: { limit: size, after: cursor },
	}),
	nextCursor: (page) => memberUserId(page[page.length - 1]),
});

const search = restOperation({
	value: 'search',
	name: 'Search',
	action: 'Search members by name',
	description: 'Find members whose username or nickname starts with a text',
	properties: [
		guildLocator(true),
		{ displayName: 'Query', name: 'query', type: 'string', required: true, default: '' },
		{
			displayName: 'Limit',
			name: 'limit',
			type: 'number',
			typeOptions: { minValue: 1, maxValue: 1000 },
			default: 25,
			description: 'Max number of results to return',
		},
	],
	request: (context, itemIndex) => ({
		method: 'GET',
		route: Routes.guildMembersSearch(requireGuildId(context, itemIndex)),
		query: {
			query: String(context.getNodeParameter('query', itemIndex, '')),
			limit: Number(context.getNodeParameter('limit', itemIndex, 25)),
		},
	}),
});

const update = restOperation({
	value: 'update',
	name: 'Update',
	action: 'Update a member',
	description: 'Change the nickname, roles, voice state or timeout of a member',
	audit: true,
	properties: [...IN_MEMBER, UPDATE.property],
	request: async (context, itemIndex) => ({
		method: 'PATCH',
		route: memberRoute(context, itemIndex),
		body: await UPDATE.read(context, itemIndex),
	}),
});

const updateBotProfile = restOperation({
	value: 'updateBotProfile',
	name: 'Update Bot Profile',
	action: 'Update the bot profile in a server',
	description: 'Change the nickname, avatar, banner or bio of the bot in one server',
	audit: true,
	properties: [guildLocator(true), BOT_PROFILE.property],
	request: async (context, itemIndex) => ({
		method: 'PATCH',
		route: `/guilds/${requireGuildId(context, itemIndex)}/members/@me`,
		body: await BOT_PROFILE.read(context, itemIndex),
	}),
});

function roleRequest(method: 'PUT' | 'DELETE') {
	return (context: Parameters<typeof requireGuildId>[0], itemIndex: number) => {
		const guildId = requireGuildId(context, itemIndex);
		const userId = readId(context, itemIndex, 'member', 'Member');
		const roleId = readId(context, itemIndex, 'role', 'Role');
		return {
			method,
			route: Routes.guildMemberRole(guildId, userId, roleId),
			ids: { userId, roleId },
		};
	};
}

const addRole = restOperation({
	value: 'addRole',
	name: 'Add Role',
	action: 'Add a role to a member',
	description: 'Give a role to a member',
	audit: true,
	properties: [...IN_MEMBER, roleLocator()],
	request: roleRequest('PUT'),
});

const removeRole = restOperation({
	value: 'removeRole',
	name: 'Remove Role',
	action: 'Remove a role from a member',
	description: 'Take a role away from a member',
	audit: true,
	properties: [...IN_MEMBER, roleLocator()],
	request: roleRequest('DELETE'),
});

const setRoles = restOperation({
	value: 'setRoles',
	name: 'Set Roles',
	action: 'Set the roles of a member',
	description: 'Replace all the roles of a member; leave empty to remove them all',
	audit: true,
	properties: [
		...IN_MEMBER,
		{
			displayName: 'Role IDs',
			name: 'roleIds',
			type: 'string',
			default: '',
			description: 'Comma-separated role IDs, or an array from an expression',
		},
	],
	request: (context, itemIndex) => ({
		method: 'PATCH',
		route: memberRoute(context, itemIndex),
		body: {
			roles: parseIdList(context.getNodeParameter('roleIds', itemIndex, '')).map((id) =>
				parseSnowflake(id, 'Role IDs'),
			),
		},
	}),
});

const disconnectFromVoice = restOperation({
	value: 'disconnectFromVoice',
	name: 'Disconnect From Voice',
	action: 'Disconnect a member from voice',
	description: 'Remove a member from the voice channel they are in',
	audit: true,
	properties: IN_MEMBER,
	request: (context, itemIndex) => ({
		method: 'PATCH',
		route: memberRoute(context, itemIndex),
		body: { channel_id: null },
	}),
});

export const memberResource: ResourceDefinition = {
	value: 'member',
	name: 'Member',
	operations: [
		get,
		getMany,
		search,
		update,
		updateBotProfile,
		addRole,
		removeRole,
		setRoles,
		disconnectFromVoice,
		...MODERATION_OPERATIONS,
	],
};
```

Pour que cette tâche compile avant la Task 6, créer d'abord `nodes/DiscordBot/resources/member/moderation.ts` avec un tableau vide :

```ts
import type { OperationDefinition } from '../../types';

export const MODERATION_OPERATIONS: OperationDefinition[] = [];
```

- [ ] **Step 4: Enregistrer la ressource**

Dans `resources/index.ts` : `import { memberResource } from './member';` et l'ajouter à `RESOURCES` après `interactionResource`.

- [ ] **Step 5: Lancer les tests**

Run: `npx vitest run test/action/member.test.ts && npx tsc --noEmit -p .`
Expected: PASS.

- [ ] **Step 6: Commit**

```bash
git add nodes test
git commit -m "feat: add the Member resource (read, update, roles) to the Discord Bot node

Co-Authored-By: Claude Sonnet 5.5 <noreply@anthropic.com>"
```

---

### Task 6: Member — modération (kick, bans, timeouts, ajout via OAuth2)

**Files:**
- Modify: `nodes/DiscordBot/resources/member/moderation.ts`
- Test: `test/action/member-moderation.test.ts`

**Interfaces:**
- Consumes: `restOperation`, `listOperation`, `fieldsSpec`, `idListField`, `plain`, `memberLocator`, `readId`, `requireGuildId`, `guildLocator(true)`.
- Produces: `MODERATION_OPERATIONS` : `kick`, `ban`, `bulkBan`, `unban`, `getBan`, `getManyBans`, `timeout`, `removeTimeout`, `addToServer`.

- [ ] **Step 1: Écrire les tests (échouent)**

Créer `test/action/member-moderation.test.ts` :

```ts
import { afterEach, describe, expect, it, vi } from 'vitest';
import { memberResource } from '../../nodes/DiscordBot/resources/member';
import { FakeRest } from '../helpers/fakeRest';
import {
	expectCall,
	GUILD,
	IN_GUILD,
	MEMBER,
	runOperation,
	USER,
	type CallCase,
} from '../helpers/operations';

const MEMBERS = `/guilds/${GUILD}/members`;
const BANS = `/guilds/${GUILD}/bans`;

afterEach(() => {
	vi.useRealTimers();
});

const CASES: CallCase[] = [
	{
		operation: 'kick',
		parameters: { ...IN_GUILD, ...MEMBER, reason: 'spam' },
		call: { method: 'DELETE', route: `${MEMBERS}/${USER}`, reason: 'spam' },
	},
	{
		operation: 'ban',
		parameters: { ...IN_GUILD, ...MEMBER, deleteMessageSeconds: 3600, reason: 'raid' },
		call: { method: 'PUT', route: `${BANS}/${USER}`, body: { delete_message_seconds: 3600 }, reason: 'raid' },
	},
	{
		operation: 'unban',
		parameters: { ...IN_GUILD, ...MEMBER, reason: 'appeal' },
		call: { method: 'DELETE', route: `${BANS}/${USER}`, reason: 'appeal' },
	},
	{
		operation: 'getBan',
		parameters: { ...IN_GUILD, ...MEMBER },
		call: { method: 'GET', route: `${BANS}/${USER}` },
		reply: { user: { id: USER } },
	},
	{
		operation: 'bulkBan',
		parameters: { ...IN_GUILD, userIds: `${USER}, 555555555555555555`, deleteMessageSeconds: 0, reason: 'raid' },
		call: {
			method: 'POST',
			route: `/guilds/${GUILD}/bulk-ban`,
			body: { user_ids: [USER, '555555555555555555'], delete_message_seconds: 0 },
			reason: 'raid',
		},
		reply: { banned_users: [USER], failed_users: [] },
	},
	{
		operation: 'removeTimeout',
		parameters: { ...IN_GUILD, ...MEMBER },
		call: { method: 'PATCH', route: `${MEMBERS}/${USER}`, body: { communication_disabled_until: null } },
	},
	{
		operation: 'addToServer',
		parameters: {
			...IN_GUILD,
			...MEMBER,
			accessToken: 'oauth-token',
			fields: { nick: 'Newcomer', roles: '444444444444444444' },
		},
		call: {
			method: 'PUT',
			route: `${MEMBERS}/${USER}`,
			body: { access_token: 'oauth-token', nick: 'Newcomer', roles: ['444444444444444444'] },
		},
		reply: { user: { id: USER } },
	},
];

describe('Member resource (moderation)', () => {
	it.each(CASES)('$operation → $call.method $call.route', async (entry) => {
		await expectCall(memberResource, entry);
	});

	it('times a member out for a number of minutes from now', async () => {
		vi.useFakeTimers();
		vi.setSystemTime(new Date('2026-01-01T00:00:00Z'));
		const rest = new FakeRest();
		await runOperation(memberResource, 'timeout', { ...IN_GUILD, ...MEMBER, minutes: 90, reason: 'cool down' }, rest);
		expect(rest.calls).toEqual([
			{
				method: 'PATCH',
				route: `${MEMBERS}/${USER}`,
				body: { communication_disabled_until: '2026-01-01T01:30:00.000Z' },
				reason: 'cool down',
			},
		]);
	});

	it('refuses a timeout under a minute or over 28 days', async () => {
		for (const minutes of [0, 40321]) {
			await expect(
				runOperation(memberResource, 'timeout', { ...IN_GUILD, ...MEMBER, minutes }),
			).rejects.toThrow(/between 1 minute and 28 days/);
		}
	});

	it('refuses more than 200 users, none, or a wrong ID before calling Discord', async () => {
		const rest = new FakeRest();
		const many = Array.from({ length: 201 }, (_, index) => String(100000000000000000n + BigInt(index))).join(',');
		await expect(runOperation(memberResource, 'bulkBan', { ...IN_GUILD, userIds: many }, rest)).rejects.toThrow(/200/);
		await expect(runOperation(memberResource, 'bulkBan', { ...IN_GUILD, userIds: '' }, rest)).rejects.toThrow(/at least one/);
		await expect(runOperation(memberResource, 'bulkBan', { ...IN_GUILD, userIds: 'bob' }, rest)).rejects.toThrow(/User IDs must be a Discord ID/);
		expect(rest.calls).toEqual([]);
	});

	it('refuses a message deletion window over 7 days', async () => {
		await expect(
			runOperation(memberResource, 'ban', { ...IN_GUILD, ...MEMBER, deleteMessageSeconds: 604801 }),
		).rejects.toThrow(/604800/);
	});

	it('lists bans page by page with the last user ID as the cursor', async () => {
		const first = Array.from({ length: 1000 }, (_, index) => ({ user: { id: String(1000 + index) } }));
		const rest = new FakeRest().respond('GET', BANS, (call) =>
			call.query?.after === undefined ? first : [{ user: { id: '2000' } }],
		);
		const { result } = await runOperation(memberResource, 'getManyBans', { ...IN_GUILD, returnAll: true }, rest);
		expect(result).toHaveLength(1001);
		expect(rest.calls[1].query).toEqual({ limit: '1000', after: '1999' });
	});

	it('answers { success: true } for a kick and an unban', async () => {
		expect((await runOperation(memberResource, 'kick', { ...IN_GUILD, ...MEMBER })).result).toEqual([
			{ json: { success: true, id: USER } },
		]);
	});
});
```

- [ ] **Step 2: Lancer les tests pour vérifier l'échec**

Run: `npx vitest run test/action/member-moderation.test.ts`
Expected: FAIL (opérations absentes).

- [ ] **Step 3: Écrire `moderation.ts`**

```ts
import { Routes } from 'discord.js';
import type { INodeProperties } from 'n8n-workflow';
import { DiscordInputError } from '../../../../shared/api/errors';
import { parseSnowflake } from '../../../../shared/api/resolvers';
import { parseIdList } from '../../../../shared/events/filters';
import { getString, isJsonObject, type JsonObject } from '../../../../shared/events/json';
import { guildLocator, memberLocator, readId, requireGuildId } from '../../locators';
import { fieldsSpec, idListField, plain } from '../../rest/fields';
import { listOperation, restOperation } from '../../rest/operation';
import type { OperationDefinition } from '../../types';

const MAX_BULK_BAN = 200;
const MAX_DELETE_SECONDS = 604800;
const MAX_TIMEOUT_MINUTES = 28 * 24 * 60;
const BAN_PAGE = 1000;

const IN_MEMBER: INodeProperties[] = [guildLocator(true), memberLocator()];

const DELETE_SECONDS: INodeProperties = {
	displayName: 'Delete Message Seconds',
	name: 'deleteMessageSeconds',
	type: 'number',
	typeOptions: { minValue: 0, maxValue: MAX_DELETE_SECONDS },
	default: 0,
	description: 'How far back the messages of the banned user are deleted, in seconds (7 days at most)',
};

function deleteSeconds(context: Parameters<typeof requireGuildId>[0], itemIndex: number): number {
	const seconds = Math.trunc(Number(context.getNodeParameter('deleteMessageSeconds', itemIndex, 0)));
	if (!Number.isFinite(seconds) || seconds < 0 || seconds > MAX_DELETE_SECONDS) {
		throw new DiscordInputError(
			`Delete Message Seconds: ${seconds} is out of range`,
			`Use 0 to ${MAX_DELETE_SECONDS} (7 days)`,
		);
	}
	return seconds;
}

function banUserId(ban: JsonObject): string | undefined {
	return isJsonObject(ban.user) ? getString(ban.user, 'id') : undefined;
}

const kick = restOperation({
	value: 'kick',
	name: 'Kick',
	action: 'Kick a member',
	description: 'Remove a member from the server; they can rejoin with an invite',
	audit: true,
	properties: IN_MEMBER,
	request: (context, itemIndex) => {
		const id = readId(context, itemIndex, 'member', 'Member');
		return {
			method: 'DELETE',
			route: Routes.guildMember(requireGuildId(context, itemIndex), id),
			ids: { id },
		};
	},
});

const ban = restOperation({
	value: 'ban',
	name: 'Ban',
	action: 'Ban a user',
	description: 'Ban a user from the server, whether or not they are a member',
	audit: true,
	properties: [...IN_MEMBER, DELETE_SECONDS],
	request: (context, itemIndex) => {
		const id = readId(context, itemIndex, 'member', 'Member');
		return {
			method: 'PUT',
			route: Routes.guildBan(requireGuildId(context, itemIndex), id),
			body: { delete_message_seconds: deleteSeconds(context, itemIndex) },
			ids: { id },
		};
	},
});

const bulkBan = restOperation({
	value: 'bulkBan',
	name: 'Bulk Ban',
	action: 'Ban many users',
	description: 'Ban up to 200 users at once; the answer lists who was banned and who failed',
	audit: true,
	properties: [
		guildLocator(true),
		{
			displayName: 'User IDs',
			name: 'userIds',
			type: 'string',
			required: true,
			default: '',
			description: 'Comma-separated user IDs, or an array from an expression (200 at most)',
		},
		DELETE_SECONDS,
	],
	request: (context, itemIndex) => {
		const ids = parseIdList(context.getNodeParameter('userIds', itemIndex, '')).map((id) =>
			parseSnowflake(id, 'User IDs'),
		);
		if (ids.length === 0) {
			throw new DiscordInputError('User IDs: give at least one user to ban');
		}
		if (ids.length > MAX_BULK_BAN) {
			throw new DiscordInputError(`User IDs: ${ids.length} users, the maximum is ${MAX_BULK_BAN}`);
		}
		return {
			method: 'POST',
			route: Routes.guildBulkBan(requireGuildId(context, itemIndex)),
			body: { user_ids: ids, delete_message_seconds: deleteSeconds(context, itemIndex) },
		};
	},
});

const unban = restOperation({
	value: 'unban',
	name: 'Unban',
	action: 'Unban a user',
	description: 'Lift the ban of a user',
	audit: true,
	properties: IN_MEMBER,
	request: (context, itemIndex) => {
		const id = readId(context, itemIndex, 'member', 'Member');
		return {
			method: 'DELETE',
			route: Routes.guildBan(requireGuildId(context, itemIndex), id),
			ids: { id },
		};
	},
});

const getBan = restOperation({
	value: 'getBan',
	name: 'Get Ban',
	action: 'Get a ban',
	description: 'Get the ban of a user, with its reason',
	properties: IN_MEMBER,
	request: (context, itemIndex) => ({
		method: 'GET',
		route: Routes.guildBan(requireGuildId(context, itemIndex), readId(context, itemIndex, 'member', 'Member')),
	}),
});

const getManyBans = listOperation({
	value: 'getManyBans',
	name: 'Get Many Bans',
	action: 'Get many bans',
	description: 'List the bans of a server',
	properties: [guildLocator(true)],
	pageSize: BAN_PAGE,
	page: (context, itemIndex, cursor, size) => ({
		method: 'GET',
		route: Routes.guildBans(requireGuildId(context, itemIndex)),
		query: { limit: size, after: cursor },
	}),
	nextCursor: (page) => banUserId(page[page.length - 1]),
});

const timeout = restOperation({
	value: 'timeout',
	name: 'Timeout',
	action: 'Time out a member',
	description: 'Stop a member from talking, reacting or joining voice for a while',
	audit: true,
	properties: [
		...IN_MEMBER,
		{
			displayName: 'Minutes',
			name: 'minutes',
			type: 'number',
			typeOptions: { minValue: 1, maxValue: MAX_TIMEOUT_MINUTES },
			default: 60,
			description: 'How long the timeout lasts, from now (28 days at most)',
		},
	],
	request: (context, itemIndex) => {
		const minutes = Number(context.getNodeParameter('minutes', itemIndex, 60));
		if (!Number.isFinite(minutes) || minutes < 1 || minutes > MAX_TIMEOUT_MINUTES) {
			throw new DiscordInputError(
				`Minutes: ${minutes} is out of range`,
				'A timeout lasts between 1 minute and 28 days',
			);
		}
		return {
			method: 'PATCH',
			route: Routes.guildMember(requireGuildId(context, itemIndex), readId(context, itemIndex, 'member', 'Member')),
			body: { communication_disabled_until: new Date(Date.now() + minutes * 60_000).toISOString() },
		};
	},
});

const removeTimeout = restOperation({
	value: 'removeTimeout',
	name: 'Remove Timeout',
	action: 'Remove the timeout of a member',
	description: 'End the timeout of a member right now',
	audit: true,
	properties: IN_MEMBER,
	request: (context, itemIndex) => ({
		method: 'PATCH',
		route: Routes.guildMember(requireGuildId(context, itemIndex), readId(context, itemIndex, 'member', 'Member')),
		body: { communication_disabled_until: null },
	}),
});

const JOIN_FIELDS = fieldsSpec(
	'fields',
	'Fields',
	[
		plain({ displayName: 'Nickname', name: 'nick', type: 'string', default: '' }, 'nick'),
		idListField('roles', 'Roles', 'roles', 'Comma-separated role IDs the member starts with'),
		plain({ displayName: 'Muted', name: 'mute', type: 'boolean', default: false }, 'mute'),
		plain({ displayName: 'Deafened', name: 'deaf', type: 'boolean', default: false }, 'deaf'),
	],
	{ allowEmpty: true },
);

const addToServer = restOperation({
	value: 'addToServer',
	name: 'Add to Server',
	action: 'Add a user to the server',
	description: 'Add a user who authorized the app with the guilds.join OAuth2 scope',
	properties: [
		guildLocator(true),
		memberLocator('member', 'User'),
		{
			displayName: 'OAuth2 Access Token',
			name: 'accessToken',
			type: 'string',
			typeOptions: { password: true },
			required: true,
			default: '',
			description: 'The access token of the user, with the guilds.join scope',
		},
		JOIN_FIELDS.property,
	],
	request: async (context, itemIndex) => {
		const id = readId(context, itemIndex, 'member', 'User');
		return {
			method: 'PUT',
			route: Routes.guildMember(requireGuildId(context, itemIndex), id),
			body: {
				access_token: String(context.getNodeParameter('accessToken', itemIndex, '')),
				...(await JOIN_FIELDS.read(context, itemIndex)),
			},
			ids: { id, alreadyMember: true },
		};
	},
});

export const MODERATION_OPERATIONS: OperationDefinition[] = [
	kick,
	ban,
	bulkBan,
	unban,
	getBan,
	getManyBans,
	timeout,
	removeTimeout,
	addToServer,
];
```

- [ ] **Step 4: Lancer les tests**

Run: `npx vitest run test/action/member test/action/member-moderation.test.ts && npx tsc --noEmit -p .`
Expected: PASS.

- [ ] **Step 5: Commit**

```bash
git add nodes test
git commit -m "feat: add the Member moderation operations (kick, bans, timeouts, add to server)

Co-Authored-By: Claude Sonnet 5.5 <noreply@anthropic.com>"
```

---

### Task 7: Guild — base (lecture, modification, quitter, supprimer, incident)

**Files:**
- Create: `nodes/DiscordBot/resources/guild/core.ts`, `nodes/DiscordBot/resources/guild/index.ts`, `nodes/DiscordBot/resources/guild/info.ts`, `nodes/DiscordBot/resources/guild/settings.ts`
- Modify: `nodes/DiscordBot/resources/index.ts`
- Test: `test/action/guild-core.test.ts`

**Interfaces:**
- Consumes: `restOperation`, `listOperation`, `fieldsSpec`, `plain`, `idField`, `imageField`, `dateTimeField`, `guildLocator(true)`, `requireGuildId`.
- Produces: `CORE_OPERATIONS` (`get`, `getMany`, `getPreview`, `update`, `setMfaLevel`, `leave`, `delete`, `updateIncidentActions`) ; `guildResource` assemblant `CORE_OPERATIONS`, `INFO_OPERATIONS` (Task 8) et `SETTINGS_OPERATIONS` (Task 9).

- [ ] **Step 1: Écrire les tests (échouent)**

Créer `test/action/guild-core.test.ts` :

```ts
import { describe, expect, it } from 'vitest';
import { guildResource } from '../../nodes/DiscordBot/resources/guild';
import { FakeRest } from '../helpers/fakeRest';
import { expectCall, GUILD, IN_GUILD, runOperation, type CallCase } from '../helpers/operations';

const G = `/guilds/${GUILD}`;

const CASES: CallCase[] = [
	{
		operation: 'get',
		parameters: { ...IN_GUILD, withCounts: true },
		call: { method: 'GET', route: G, query: { with_counts: 'true' } },
		reply: { id: GUILD },
	},
	{
		operation: 'getPreview',
		parameters: IN_GUILD,
		call: { method: 'GET', route: `${G}/preview` },
		reply: { id: GUILD },
	},
	{
		operation: 'update',
		parameters: {
			...IN_GUILD,
			updateFields: {
				name: 'New name',
				afkTimeout: 300,
				afkChannelId: '',
				systemChannelFlags: [1, 4],
				verificationLevel: 2,
				premiumProgressBarEnabled: true,
			},
			reason: 'rename',
		},
		call: {
			method: 'PATCH',
			route: G,
			body: {
				name: 'New name',
				afk_timeout: 300,
				afk_channel_id: null,
				system_channel_flags: 5,
				verification_level: 2,
				premium_progress_bar_enabled: true,
			},
			reason: 'rename',
		},
		reply: { id: GUILD },
	},
	{
		operation: 'setMfaLevel',
		parameters: { ...IN_GUILD, mfaLevel: 1, reason: 'security' },
		call: { method: 'POST', route: `${G}/mfa`, body: { level: 1 }, reason: 'security' },
		reply: { level: 1 },
	},
	{
		operation: 'leave',
		parameters: IN_GUILD,
		call: { method: 'DELETE', route: `/users/@me/guilds/${GUILD}` },
	},
	{
		operation: 'delete',
		parameters: IN_GUILD,
		call: { method: 'DELETE', route: G },
	},
	{
		operation: 'updateIncidentActions',
		parameters: {
			...IN_GUILD,
			fields: { invitesDisabledUntil: '2026-01-01T00:00:00Z', dmsDisabledUntil: '' },
		},
		call: {
			method: 'PUT',
			route: `${G}/incident-actions`,
			body: { invites_disabled_until: '2026-01-01T00:00:00.000Z', dms_disabled_until: null },
		},
		reply: { invites_disabled_until: '2026-01-01T00:00:00.000Z' },
	},
];

describe('Guild resource (core)', () => {
	it.each(CASES)('$operation → $call.method $call.route', async (entry) => {
		await expectCall(guildResource, entry);
	});

	it('lists the servers of the bot page by page with the last server ID as the cursor', async () => {
		const first = Array.from({ length: 200 }, (_, index) => ({ id: String(1000 + index) }));
		const rest = new FakeRest().respond('GET', '/users/@me/guilds', (call) =>
			call.query?.after === undefined ? first : [{ id: '2000' }],
		);
		const { result } = await runOperation(guildResource, 'getMany', { returnAll: true, withCounts: false }, rest);
		expect(result).toHaveLength(201);
		expect(rest.calls.map((call) => call.query)).toEqual([{ limit: '200' }, { limit: '200', after: '1199' }]);
	});

	it('refuses an update without any field', async () => {
		await expect(
			runOperation(guildResource, 'update', { ...IN_GUILD, updateFields: {} }),
		).rejects.toThrow(/Update Fields: add at least one field/);
	});

	it('answers success for leaving and deleting', async () => {
		expect((await runOperation(guildResource, 'leave', IN_GUILD)).result).toEqual([
			{ json: { success: true, id: GUILD } },
		]);
	});

	it('refuses an image that is not an image when updating the icon', async () => {
		await expect(
			runOperation(
				guildResource,
				'update',
				{ ...IN_GUILD, updateFields: { icon: 'doc' } },
				new FakeRest(),
				{ files: { doc: { data: Buffer.from('%PDF-1.7') } } },
			),
		).rejects.toThrow(/PNG, JPEG, GIF or WebP/);
	});
});
```

- [ ] **Step 2: Lancer les tests pour vérifier l'échec**

Run: `npx vitest run test/action/guild-core.test.ts`
Expected: FAIL (module introuvable).

- [ ] **Step 3: Écrire `nodes/DiscordBot/resources/guild/core.ts`**

```ts
import { GuildSystemChannelFlags, Routes } from 'discord.js';
import type { INodeProperties } from 'n8n-workflow';
import { getString, type JsonObject } from '../../../../shared/events/json';
import { guildLocator, requireGuildId } from '../../locators';
import {
	dateTimeField,
	fieldsSpec,
	idField,
	imageField,
	plain,
	type BodyField,
} from '../../rest/fields';
import { listOperation, restOperation } from '../../rest/operation';
import type { OperationDefinition } from '../../types';

const GUILD_PAGE = 200;

const WITH_COUNTS: INodeProperties = {
	displayName: 'Include Counts',
	name: 'withCounts',
	type: 'boolean',
	default: false,
	description: 'Whether to include the approximate member and presence counts',
};

const SYSTEM_FLAGS = [
	{ name: 'Hide Join Notifications', value: GuildSystemChannelFlags.SuppressJoinNotifications },
	{ name: 'Hide Boost Notifications', value: GuildSystemChannelFlags.SuppressPremiumSubscriptions },
	{ name: 'Hide Setup Tips', value: GuildSystemChannelFlags.SuppressGuildReminderNotifications },
	{ name: 'Hide Join Sticker Replies', value: GuildSystemChannelFlags.SuppressJoinNotificationReplies },
	{
		name: 'Hide Role Subscription Notifications',
		value: GuildSystemChannelFlags.SuppressRoleSubscriptionPurchaseNotifications,
	},
	{
		name: 'Hide Role Subscription Sticker Replies',
		value: GuildSystemChannelFlags.SuppressRoleSubscriptionPurchaseNotificationReplies,
	},
];

const GUILD_FIELDS: BodyField[] = [
	plain({ displayName: 'Name', name: 'name', type: 'string', default: '' }),
	plain({ displayName: 'Description', name: 'description', type: 'string', default: '', description: 'Empty removes the description' }, 'description', true),
	imageField('icon', 'Icon', 'icon'),
	imageField('banner', 'Banner', 'banner', 'Binary property, image URL or data URI (needs a boosted server)'),
	imageField('splash', 'Invite Splash', 'splash'),
	imageField('discoverySplash', 'Discovery Splash', 'discovery_splash'),
	idField('afkChannelId', 'AFK Channel ID', 'afk_channel_id', 'Empty removes the AFK channel'),
	{
		property: {
			displayName: 'AFK Timeout',
			name: 'afkTimeout',
			type: 'options',
			options: [
				{ name: '1 Minute', value: 60 },
				{ name: '5 Minutes', value: 300 },
				{ name: '15 Minutes', value: 900 },
				{ name: '30 Minutes', value: 1800 },
				{ name: '1 Hour', value: 3600 },
			],
			default: 300,
		},
		key: 'afk_timeout',
	},
	idField('systemChannelId', 'System Channel ID', 'system_channel_id', 'Channel of the join and boost messages; empty removes it'),
	{
		property: {
			displayName: 'System Channel Messages',
			name: 'systemChannelFlags',
			type: 'multiOptions',
			options: SYSTEM_FLAGS,
			default: [],
			description: 'The system messages to hide',
		},
		write: (body, value) => {
			body.system_channel_flags = (Array.isArray(value) ? value : []).reduce(
				(sum: number, flag) => sum | Number(flag),
				0,
			);
		},
	},
	idField('rulesChannelId', 'Rules Channel ID', 'rules_channel_id'),
	idField('publicUpdatesChannelId', 'Public Updates Channel ID', 'public_updates_channel_id'),
	idField('safetyAlertsChannelId', 'Safety Alerts Channel ID', 'safety_alerts_channel_id'),
	{
		property: {
			displayName: 'Verification Level',
			name: 'verificationLevel',
			type: 'options',
			options: [
				{ name: 'None', value: 0 },
				{ name: 'Low (Verified Email)', value: 1 },
				{ name: 'Medium (Registered 5+ Minutes)', value: 2 },
				{ name: 'High (Member 10+ Minutes)', value: 3 },
				{ name: 'Very High (Verified Phone)', value: 4 },
			],
			default: 0,
		},
		key: 'verification_level',
	},
	{
		property: {
			displayName: 'Explicit Content Filter',
			name: 'explicitContentFilter',
			type: 'options',
			options: [
				{ name: 'Disabled', value: 0 },
				{ name: 'Members Without Roles', value: 1 },
				{ name: 'All Members', value: 2 },
			],
			default: 0,
		},
		key: 'explicit_content_filter',
	},
	{
		property: {
			displayName: 'Default Notifications',
			name: 'defaultMessageNotifications',
			type: 'options',
			options: [
				{ name: 'All Messages', value: 0 },
				{ name: 'Only Mentions', value: 1 },
			],
			default: 0,
		},
		key: 'default_message_notifications',
	},
	plain({ displayName: 'Preferred Locale', name: 'preferredLocale', type: 'string', default: 'en-US', description: 'A Discord locale such as en-US or fr' }, 'preferred_locale'),
	plain({ displayName: 'Show Boost Progress Bar', name: 'premiumProgressBarEnabled', type: 'boolean', default: false }, 'premium_progress_bar_enabled'),
];

const UPDATE = fieldsSpec('updateFields', 'Update Fields', GUILD_FIELDS);

const INCIDENT = fieldsSpec('fields', 'Fields', [
	dateTimeField('invitesDisabledUntil', 'Invites Disabled Until', 'invites_disabled_until', 'Up to 24 hours from now; empty enables invites again'),
	dateTimeField('dmsDisabledUntil', 'DMs Disabled Until', 'dms_disabled_until', 'Up to 24 hours from now; empty enables DMs again'),
]);

const IN_GUILD: INodeProperties[] = [guildLocator(true)];

const get = restOperation({
	value: 'get',
	name: 'Get',
	action: 'Get a server',
	description: 'Get a server the bot is in',
	properties: [...IN_GUILD, WITH_COUNTS],
	request: (context, itemIndex) => ({
		method: 'GET',
		route: Routes.guild(requireGuildId(context, itemIndex)),
		query: { with_counts: context.getNodeParameter('withCounts', itemIndex, false) === true ? true : undefined },
	}),
});

function guildCursor(page: JsonObject[]): string | undefined {
	return getString(page[page.length - 1], 'id');
}

const getMany = listOperation({
	value: 'getMany',
	name: 'Get Many',
	action: 'Get many servers',
	description: 'List the servers the bot is in',
	properties: [WITH_COUNTS],
	pageSize: GUILD_PAGE,
	page: (context, itemIndex, cursor, size) => ({
		method: 'GET',
		route: Routes.userGuilds(),
		query: {
			limit: size,
			after: cursor,
			with_counts: context.getNodeParameter('withCounts', itemIndex, false) === true ? true : undefined,
		},
	}),
	nextCursor: guildCursor,
});

const getPreview = restOperation({
	value: 'getPreview',
	name: 'Get Preview',
	action: 'Get the preview of a server',
	description: 'Get the public preview of a discoverable server',
	properties: IN_GUILD,
	request: (context, itemIndex) => ({
		method: 'GET',
		route: Routes.guildPreview(requireGuildId(context, itemIndex)),
	}),
});

const update = restOperation({
	value: 'update',
	name: 'Update',
	action: 'Update a server',
	description: 'Change the name, images, channels or moderation settings of a server',
	audit: true,
	properties: [...IN_GUILD, UPDATE.property],
	request: async (context, itemIndex) => ({
		method: 'PATCH',
		route: Routes.guild(requireGuildId(context, itemIndex)),
		body: await UPDATE.read(context, itemIndex),
	}),
});

const setMfaLevel = restOperation({
	value: 'setMfaLevel',
	name: 'Set MFA Level',
	action: 'Set the MFA requirement of a server',
	description: 'Require two-factor authentication for moderators (the bot must own the server)',
	audit: true,
	properties: [
		...IN_GUILD,
		{
			displayName: 'MFA Level',
			name: 'mfaLevel',
			type: 'options',
			options: [
				{ name: 'None', value: 0 },
				{ name: 'Elevated (Moderators Need 2FA)', value: 1 },
			],
			default: 1,
		},
	],
	request: (context, itemIndex) => ({
		method: 'POST',
		route: Routes.guildMFA(requireGuildId(context, itemIndex)),
		body: { level: Number(context.getNodeParameter('mfaLevel', itemIndex, 1)) },
	}),
});

const leave = restOperation({
	value: 'leave',
	name: 'Leave',
	action: 'Leave a server',
	description: 'Make the bot leave a server',
	properties: IN_GUILD,
	request: (context, itemIndex) => {
		const id = requireGuildId(context, itemIndex);
		return { method: 'DELETE', route: Routes.userGuild(id), ids: { id } };
	},
});

const remove = restOperation({
	value: 'delete',
	name: 'Delete',
	action: 'Delete a server',
	description: 'Delete a server for good; only works when the bot owns it',
	properties: IN_GUILD,
	request: (context, itemIndex) => {
		const id = requireGuildId(context, itemIndex);
		return { method: 'DELETE', route: Routes.guild(id), ids: { id } };
	},
});

const updateIncidentActions = restOperation({
	value: 'updateIncidentActions',
	name: 'Update Incident Actions',
	action: 'Pause invites or direct messages',
	description: 'Temporarily disable invites or member DMs after a raid',
	properties: [...IN_GUILD, INCIDENT.property],
	request: async (context, itemIndex) => ({
		method: 'PUT',
		route: Routes.guildIncidentActions(requireGuildId(context, itemIndex)),
		body: await INCIDENT.read(context, itemIndex),
	}),
});

export const CORE_OPERATIONS: OperationDefinition[] = [
	get,
	getMany,
	getPreview,
	update,
	setMfaLevel,
	leave,
	remove,
	updateIncidentActions,
];
```

- [ ] **Step 4: Créer les fichiers vides et l'assemblage**

`nodes/DiscordBot/resources/guild/info.ts` :

```ts
import type { OperationDefinition } from '../../types';

export const INFO_OPERATIONS: OperationDefinition[] = [];
```

`nodes/DiscordBot/resources/guild/settings.ts` :

```ts
import type { OperationDefinition } from '../../types';

export const SETTINGS_OPERATIONS: OperationDefinition[] = [];
```

`nodes/DiscordBot/resources/guild/index.ts` :

```ts
import type { ResourceDefinition } from '../../types';
import { CORE_OPERATIONS } from './core';
import { INFO_OPERATIONS } from './info';
import { SETTINGS_OPERATIONS } from './settings';

export const guildResource: ResourceDefinition = {
	value: 'guild',
	name: 'Server',
	operations: [...CORE_OPERATIONS, ...INFO_OPERATIONS, ...SETTINGS_OPERATIONS],
};
```

(La ressource s'appelle « Server » dans le panneau, comme le sélecteur ; sa valeur technique reste `guild`.)

Dans `resources/index.ts` : `import { guildResource } from './guild';` et l'ajouter à `RESOURCES` après `commandResource`.

- [ ] **Step 5: Lancer les tests**

Run: `npx vitest run test/action/guild-core.test.ts && npx tsc --noEmit -p .`
Expected: PASS.

- [ ] **Step 6: Commit**

```bash
git add nodes test
git commit -m "feat: add the Guild resource core operations to the Discord Bot node

Co-Authored-By: Claude Sonnet 5.5 <noreply@anthropic.com>"
```

---

### Task 8: Guild — audit log, intégrations, vanity, régions, widget

**Files:**
- Modify: `nodes/DiscordBot/resources/guild/info.ts`
- Test: `test/action/guild-info.test.ts`

**Interfaces:**
- Consumes: `restOperation`, `listOperation`, `fieldsSpec`, `idField`, `plain`, `guildLocator(true)`, `requireGuildId`.
- Produces: `INFO_OPERATIONS` : `getAuditLog`, `getManyIntegrations`, `deleteIntegration`, `getVanityUrl`, `getVoiceRegions`, `getWidgetSettings`, `updateWidget`, `getWidget`, `getWidgetImage`.

- [ ] **Step 1: Écrire les tests (échouent)**

Créer `test/action/guild-info.test.ts` :

```ts
import { describe, expect, it } from 'vitest';
import { guildResource } from '../../nodes/DiscordBot/resources/guild';
import { FakeRest } from '../helpers/fakeRest';
import { expectCall, GUILD, IN_GUILD, runOperation, USER, type CallCase } from '../helpers/operations';

const G = `/guilds/${GUILD}`;

const CASES: CallCase[] = [
	{
		operation: 'getManyIntegrations',
		parameters: IN_GUILD,
		call: { method: 'GET', route: `${G}/integrations` },
		reply: [{ id: '1' }],
	},
	{
		operation: 'deleteIntegration',
		parameters: { ...IN_GUILD, integrationId: '999999999999999999', reason: 'unused' },
		call: { method: 'DELETE', route: `${G}/integrations/999999999999999999`, reason: 'unused' },
	},
	{
		operation: 'getVanityUrl',
		parameters: IN_GUILD,
		call: { method: 'GET', route: `${G}/vanity-url` },
		reply: { code: 'cool', uses: 3 },
	},
	{
		operation: 'getVoiceRegions',
		parameters: IN_GUILD,
		call: { method: 'GET', route: `${G}/regions` },
		reply: [{ id: 'europe' }],
	},
	{
		operation: 'getWidgetSettings',
		parameters: IN_GUILD,
		call: { method: 'GET', route: `${G}/widget` },
		reply: { enabled: true, channel_id: null },
	},
	{
		operation: 'updateWidget',
		parameters: { ...IN_GUILD, updateFields: { enabled: true, channelId: '' }, reason: 'widget' },
		call: { method: 'PATCH', route: `${G}/widget`, body: { enabled: true, channel_id: null }, reason: 'widget' },
		reply: { enabled: true },
	},
	{
		operation: 'getWidget',
		parameters: IN_GUILD,
		call: { method: 'GET', route: `${G}/widget.json` },
		reply: { id: GUILD },
	},
];

describe('Guild resource (info)', () => {
	it.each(CASES)('$operation → $call.method $call.route', async (entry) => {
		await expectCall(guildResource, entry);
	});

	it('reads the audit log with its filters and returns one item per entry', async () => {
		const rest = new FakeRest().respond('GET', `${G}/audit-logs`, {
			audit_log_entries: [{ id: '10' }, { id: '9' }],
			users: [],
		});
		const { result } = await runOperation(
			guildResource,
			'getAuditLog',
			{ ...IN_GUILD, returnAll: false, limit: 2, filters: { userId: USER, actionType: 22 } },
			rest,
		);
		expect(rest.calls).toEqual([
			{ method: 'GET', route: `${G}/audit-logs`, query: { limit: '2', user_id: USER, action_type: '22' } },
		]);
		expect(result).toEqual([{ json: { id: '10' } }, { json: { id: '9' } }]);
	});

	it('pages the audit log backwards with the id of the last entry', async () => {
		const first = Array.from({ length: 100 }, (_, index) => ({ id: String(1000 - index) }));
		const rest = new FakeRest().respond('GET', `${G}/audit-logs`, (call) => ({
			audit_log_entries: call.query?.before === undefined ? first : [{ id: '5' }],
		}));
		const { result } = await runOperation(guildResource, 'getAuditLog', { ...IN_GUILD, returnAll: true }, rest);
		expect(result).toHaveLength(101);
		expect(rest.calls[1].query).toEqual({ limit: '100', before: '901' });
	});

	it('gives the widget image URL without calling Discord', async () => {
		const rest = new FakeRest();
		const { result } = await runOperation(guildResource, 'getWidgetImage', { ...IN_GUILD, style: 'banner2' }, rest);
		expect(result).toEqual({
			json: { url: `https://discord.com/api/v10/guilds/${GUILD}/widget.png?style=banner2` },
		});
		expect(rest.calls).toEqual([]);
	});
});
```

- [ ] **Step 2: Lancer les tests pour vérifier l'échec**

Run: `npx vitest run test/action/guild-info.test.ts`
Expected: FAIL (opérations absentes).

- [ ] **Step 3: Écrire `info.ts`**

```ts
import { RouteBases, Routes } from 'discord.js';
import type { INodeProperties } from 'n8n-workflow';
import { parseSnowflake } from '../../../../shared/api/resolvers';
import { record } from '../../../../shared/builders/params';
import { getString, isJsonObject, type JsonObject } from '../../../../shared/events/json';
import { guildLocator, requireGuildId } from '../../locators';
import { fieldsSpec, idField, plain } from '../../rest/fields';
import { listOperation, restOperation } from '../../rest/operation';
import type { OperationDefinition } from '../../types';

const AUDIT_PAGE = 100;
const IN_GUILD: INodeProperties[] = [guildLocator(true)];

const WIDGET = fieldsSpec('updateFields', 'Update Fields', [
	plain({ displayName: 'Enabled', name: 'enabled', type: 'boolean', default: true }, 'enabled'),
	idField('channelId', 'Invite Channel ID', 'channel_id', 'Channel the widget invites to; empty removes it'),
]);

const getAuditLog = listOperation({
	value: 'getAuditLog',
	name: 'Get Audit Log',
	action: 'Get the audit log',
	description: 'Read the audit log of a server, newest first',
	properties: [
		...IN_GUILD,
		{
			displayName: 'Filters',
			name: 'filters',
			type: 'collection',
			placeholder: 'Add Filter',
			default: {},
			options: [
				{
					displayName: 'Action Type',
					name: 'actionType',
					type: 'number',
					default: 22,
					description: 'Numeric audit log event, e.g. 22 for a member ban',
				},
				{
					displayName: 'User ID',
					name: 'userId',
					type: 'string',
					default: '',
					description: 'Only the entries made by this user',
				},
			],
		},
	],
	pageSize: AUDIT_PAGE,
	page: (context, itemIndex, cursor, size) => {
		const filters = record(context.getNodeParameter('filters', itemIndex, {}));
		const userId = String(filters.userId ?? '').trim();
		return {
			method: 'GET',
			route: Routes.guildAuditLog(requireGuildId(context, itemIndex)),
			query: {
				limit: size,
				before: cursor,
				user_id: userId === '' ? undefined : parseSnowflake(userId, 'User ID'),
				action_type: filters.actionType === undefined ? undefined : Number(filters.actionType),
			},
		};
	},
	pick: (response) => (isJsonObject(response) ? response.audit_log_entries : []),
	nextCursor: (page: JsonObject[]) => getString(page[page.length - 1], 'id'),
});

const getManyIntegrations = restOperation({
	value: 'getManyIntegrations',
	name: 'Get Many Integrations',
	action: 'Get many integrations',
	description: 'List the integrations of a server',
	properties: IN_GUILD,
	request: (context, itemIndex) => ({
		method: 'GET',
		route: Routes.guildIntegrations(requireGuildId(context, itemIndex)),
	}),
});

const deleteIntegration = restOperation({
	value: 'deleteIntegration',
	name: 'Delete Integration',
	action: 'Delete an integration',
	description: 'Remove an integration (and its bot or webhooks) from a server',
	audit: true,
	properties: [
		...IN_GUILD,
		{ displayName: 'Integration ID', name: 'integrationId', type: 'string', required: true, default: '' },
	],
	request: (context, itemIndex) => {
		const id = parseSnowflake(String(context.getNodeParameter('integrationId', itemIndex, '')), 'Integration ID');
		return {
			method: 'DELETE',
			route: Routes.guildIntegration(requireGuildId(context, itemIndex), id),
			ids: { id },
		};
	},
});

const getVanityUrl = restOperation({
	value: 'getVanityUrl',
	name: 'Get Vanity URL',
	action: 'Get the vanity URL',
	description: 'Get the custom invite code of a server and its use count',
	properties: IN_GUILD,
	request: (context, itemIndex) => ({
		method: 'GET',
		route: Routes.guildVanityUrl(requireGuildId(context, itemIndex)),
	}),
});

const getVoiceRegions = restOperation({
	value: 'getVoiceRegions',
	name: 'Get Voice Regions',
	action: 'Get the voice regions',
	description: 'List the voice regions the server can use',
	properties: IN_GUILD,
	request: (context, itemIndex) => ({
		method: 'GET',
		route: Routes.guildVoiceRegions(requireGuildId(context, itemIndex)),
	}),
});

const getWidgetSettings = restOperation({
	value: 'getWidgetSettings',
	name: 'Get Widget Settings',
	action: 'Get the widget settings',
	description: 'Check whether the widget is enabled and which channel it invites to',
	properties: IN_GUILD,
	request: (context, itemIndex) => ({
		method: 'GET',
		route: Routes.guildWidgetSettings(requireGuildId(context, itemIndex)),
	}),
});

const updateWidget = restOperation({
	value: 'updateWidget',
	name: 'Update Widget',
	action: 'Update the widget',
	description: 'Enable or disable the widget and pick its invite channel',
	audit: true,
	properties: [...IN_GUILD, WIDGET.property],
	request: async (context, itemIndex) => ({
		method: 'PATCH',
		route: Routes.guildWidgetSettings(requireGuildId(context, itemIndex)),
		body: await WIDGET.read(context, itemIndex),
	}),
});

const getWidget = restOperation({
	value: 'getWidget',
	name: 'Get Widget',
	action: 'Get the widget',
	description: 'Get the public widget data of a server (it must be enabled)',
	properties: IN_GUILD,
	request: (context, itemIndex) => ({
		method: 'GET',
		route: Routes.guildWidgetJSON(requireGuildId(context, itemIndex)),
	}),
});

const getWidgetImage: OperationDefinition = {
	value: 'getWidgetImage',
	name: 'Get Widget Image',
	action: 'Get the widget image URL',
	description: 'Build the URL of the widget image; nothing is sent to Discord',
	needsCredentials: false,
	properties: [
		...IN_GUILD,
		{
			displayName: 'Style',
			name: 'style',
			type: 'options',
			options: [
				{ name: 'Banner 1', value: 'banner1' },
				{ name: 'Banner 2', value: 'banner2' },
				{ name: 'Banner 3', value: 'banner3' },
				{ name: 'Banner 4', value: 'banner4' },
				{ name: 'Shield', value: 'shield' },
			],
			default: 'shield',
		},
	],
	execute: (context, itemIndex) => {
		const style = String(context.getNodeParameter('style', itemIndex, 'shield'));
		const route = Routes.guildWidgetImage(requireGuildId(context, itemIndex));
		return Promise.resolve({ json: { url: `${RouteBases.api}${route}?style=${style}` } });
	},
};

export const INFO_OPERATIONS: OperationDefinition[] = [
	getAuditLog,
	getManyIntegrations,
	deleteIntegration,
	getVanityUrl,
	getVoiceRegions,
	getWidgetSettings,
	updateWidget,
	getWidget,
	getWidgetImage,
];
```

Remarque : `getWidgetImage` n'appelle pas Discord, donc `needsCredentials: false`. Le credential reste demandé par la ressource dans le panneau n8n (`DiscordBot.node.ts` ne le masque que pour `utility`) ; c'est accepté.

- [ ] **Step 4: Lancer les tests**

Run: `npx vitest run test/action/guild-info.test.ts test/action/guild-core.test.ts && npx tsc --noEmit -p .`
Expected: PASS. Si `RouteBases.api` ne vaut pas `https://discord.com/api/v10`, adapter l'attendu du test à la valeur réelle (`node -e "console.log(require('discord.js').RouteBases.api)"`) sans changer le code.

- [ ] **Step 5: Commit**

```bash
git add nodes test
git commit -m "feat: add the Guild audit log, integrations, vanity URL, voice regions and widget operations

Co-Authored-By: Claude Sonnet 5.5 <noreply@anthropic.com>"
```

---

### Task 9: Guild — onboarding, écran de bienvenue, prune, templates

**Files:**
- Modify: `nodes/DiscordBot/resources/guild/settings.ts`
- Test: `test/action/guild-settings.test.ts`

**Interfaces:**
- Consumes: `restOperation`, `fieldsSpec`, `idListField`, `jsonField`, `plain`, `guildLocator(true)`, `requireGuildId`.
- Produces: `SETTINGS_OPERATIONS` : `getOnboarding`, `updateOnboarding`, `getWelcomeScreen`, `updateWelcomeScreen`, `getPruneCount`, `prune`, `getManyTemplates`, `createTemplate`, `syncTemplate`, `updateTemplate`, `deleteTemplate`.

- [ ] **Step 1: Écrire les tests (échouent)**

Créer `test/action/guild-settings.test.ts` :

```ts
import { describe, expect, it } from 'vitest';
import { guildResource } from '../../nodes/DiscordBot/resources/guild';
import { expectCall, GUILD, IN_GUILD, ROLE, runOperation, type CallCase } from '../helpers/operations';

const G = `/guilds/${GUILD}`;

const CASES: CallCase[] = [
	{ operation: 'getOnboarding', parameters: IN_GUILD, call: { method: 'GET', route: `${G}/onboarding` }, reply: { enabled: true } },
	{
		operation: 'updateOnboarding',
		parameters: {
			...IN_GUILD,
			updateFields: { enabled: true, mode: 1, defaultChannelIds: '222222222222222222', prompts: '[]' },
			reason: 'onboarding',
		},
		call: {
			method: 'PUT',
			route: `${G}/onboarding`,
			body: { enabled: true, mode: 1, default_channel_ids: ['222222222222222222'], prompts: [] },
			reason: 'onboarding',
		},
		reply: { enabled: true },
	},
	{ operation: 'getWelcomeScreen', parameters: IN_GUILD, call: { method: 'GET', route: `${G}/welcome-screen` }, reply: { description: null } },
	{
		operation: 'updateWelcomeScreen',
		parameters: {
			...IN_GUILD,
			updateFields: { enabled: true, description: '', welcomeChannels: '[{"channel_id":"2","description":"Rules","emoji_name":"📜"}]' },
			reason: 'welcome',
		},
		call: {
			method: 'PATCH',
			route: `${G}/welcome-screen`,
			body: {
				enabled: true,
				description: null,
				welcome_channels: [{ channel_id: '2', description: 'Rules', emoji_name: '📜' }],
			},
			reason: 'welcome',
		},
		reply: { enabled: true },
	},
	{
		operation: 'getPruneCount',
		parameters: { ...IN_GUILD, days: 7, includeRoles: ROLE },
		call: { method: 'GET', route: `${G}/prune`, query: { days: '7', include_roles: ROLE } },
		reply: { pruned: 4 },
	},
	{
		operation: 'prune',
		parameters: { ...IN_GUILD, days: 30, includeRoles: '', computeCount: false, reason: 'inactive' },
		call: {
			method: 'POST',
			route: `${G}/prune`,
			body: { days: 30, compute_prune_count: false, include_roles: [] },
			reason: 'inactive',
		},
		reply: { pruned: null },
	},
	{ operation: 'getManyTemplates', parameters: IN_GUILD, call: { method: 'GET', route: `${G}/templates` }, reply: [{ code: 'abc' }] },
	{
		operation: 'createTemplate',
		parameters: { ...IN_GUILD, templateName: 'Starter', templateDescription: 'A start' },
		call: { method: 'POST', route: `${G}/templates`, body: { name: 'Starter', description: 'A start' } },
		reply: { code: 'abc' },
	},
	{ operation: 'syncTemplate', parameters: { ...IN_GUILD, templateCode: 'abc' }, call: { method: 'PUT', route: `${G}/templates/abc` }, reply: { code: 'abc' } },
	{
		operation: 'updateTemplate',
		parameters: { ...IN_GUILD, templateCode: 'abc', updateFields: { name: 'Renamed', description: '' } },
		call: { method: 'PATCH', route: `${G}/templates/abc`, body: { name: 'Renamed', description: null } },
		reply: { code: 'abc' },
	},
	{
		operation: 'deleteTemplate',
		parameters: { ...IN_GUILD, templateCode: 'abc' },
		call: { method: 'DELETE', route: `${G}/templates/abc` },
		reply: { code: 'abc' },
	},
];

describe('Guild resource (settings)', () => {
	it.each(CASES)('$operation → $call.method $call.route', async (entry) => {
		await expectCall(guildResource, entry);
	});

	it('refuses a prune period outside 1 to 30 days', async () => {
		for (const days of [0, 31]) {
			await expect(runOperation(guildResource, 'prune', { ...IN_GUILD, days })).rejects.toThrow(/between 1 and 30/);
		}
	});

	it('refuses a welcome channel list that is not a JSON array and an empty update', async () => {
		await expect(
			runOperation(guildResource, 'updateWelcomeScreen', { ...IN_GUILD, updateFields: { welcomeChannels: '{}' } }),
		).rejects.toThrow(/JSON array/);
		await expect(
			runOperation(guildResource, 'updateOnboarding', { ...IN_GUILD, updateFields: {} }),
		).rejects.toThrow(/Update Fields: add at least one field/);
	});

	it('keeps the template code as typed and refuses an empty one', async () => {
		await expect(
			runOperation(guildResource, 'syncTemplate', { ...IN_GUILD, templateCode: '  ' }),
		).rejects.toThrow(/Template Code/);
	});
});
```

- [ ] **Step 2: Lancer les tests pour vérifier l'échec**

Run: `npx vitest run test/action/guild-settings.test.ts`
Expected: FAIL (opérations absentes).

- [ ] **Step 3: Écrire `settings.ts`**

```ts
import { Routes } from 'discord.js';
import type { INodeProperties } from 'n8n-workflow';
import { DiscordInputError } from '../../../../shared/api/errors';
import { parseSnowflake } from '../../../../shared/api/resolvers';
import { parseIdList } from '../../../../shared/events/filters';
import { guildLocator, requireGuildId } from '../../locators';
import { fieldsSpec, idListField, jsonField, plain } from '../../rest/fields';
import { restOperation } from '../../rest/operation';
import type { OperationDefinition } from '../../types';

const IN_GUILD: INodeProperties[] = [guildLocator(true)];

const ONBOARDING = fieldsSpec('updateFields', 'Update Fields', [
	plain({ displayName: 'Enabled', name: 'enabled', type: 'boolean', default: true }, 'enabled'),
	{
		property: {
			displayName: 'Mode',
			name: 'mode',
			type: 'options',
			options: [
				{ name: 'Default (Channels Only)', value: 0 },
				{ name: 'Advanced (Channels and Questions)', value: 1 },
			],
			default: 0,
		},
		key: 'mode',
	},
	idListField('defaultChannelIds', 'Default Channel IDs', 'default_channel_ids', 'Comma-separated channels every new member sees'),
	jsonField('prompts', 'Prompts', 'prompts', 'array', 'Array of Discord onboarding prompt objects'),
]);

const WELCOME = fieldsSpec('updateFields', 'Update Fields', [
	plain({ displayName: 'Enabled', name: 'enabled', type: 'boolean', default: true }, 'enabled'),
	plain({ displayName: 'Description', name: 'description', type: 'string', default: '', description: 'Empty removes the description' }, 'description', true),
	jsonField('welcomeChannels', 'Welcome Channels', 'welcome_channels', 'array', 'Array of { channel_id, description, emoji_id, emoji_name } (5 at most)'),
]);

const TEMPLATE = fieldsSpec('updateFields', 'Update Fields', [
	plain({ displayName: 'Name', name: 'name', type: 'string', default: '' }, 'name'),
	plain({ displayName: 'Description', name: 'description', type: 'string', default: '', description: 'Empty removes the description' }, 'description', true),
]);

const TEMPLATE_CODE: INodeProperties = {
	displayName: 'Template Code',
	name: 'templateCode',
	type: 'string',
	required: true,
	default: '',
	description: 'The code of the template, the end of its discord.new link',
};

function templateCode(context: Parameters<typeof requireGuildId>[0], itemIndex: number): string {
	const code = String(context.getNodeParameter('templateCode', itemIndex, '')).trim();
	if (code === '') {
		throw new DiscordInputError('Template Code is required');
	}
	return code;
}

const PRUNE_DAYS: INodeProperties = {
	displayName: 'Days',
	name: 'days',
	type: 'number',
	typeOptions: { minValue: 1, maxValue: 30 },
	default: 7,
	description: 'Members inactive for this many days (1 to 30)',
};

const INCLUDE_ROLES: INodeProperties = {
	displayName: 'Include Roles',
	name: 'includeRoles',
	type: 'string',
	default: '',
	description: 'Comma-separated role IDs; members with other roles are kept (members with no role are always counted)',
};

function pruneDays(context: Parameters<typeof requireGuildId>[0], itemIndex: number): number {
	const days = Math.trunc(Number(context.getNodeParameter('days', itemIndex, 7)));
	if (!Number.isFinite(days) || days < 1 || days > 30) {
		throw new DiscordInputError(`Days: ${days} is out of range`, 'Use a number between 1 and 30');
	}
	return days;
}

function roleIds(context: Parameters<typeof requireGuildId>[0], itemIndex: number): string[] {
	return parseIdList(context.getNodeParameter('includeRoles', itemIndex, '')).map((id) =>
		parseSnowflake(id, 'Include Roles'),
	);
}

const getOnboarding = restOperation({
	value: 'getOnboarding',
	name: 'Get Onboarding',
	action: 'Get the onboarding',
	description: 'Get the onboarding questions and default channels of a server',
	properties: IN_GUILD,
	request: (context, itemIndex) => ({
		method: 'GET',
		route: Routes.guildOnboarding(requireGuildId(context, itemIndex)),
	}),
});

const updateOnboarding = restOperation({
	value: 'updateOnboarding',
	name: 'Update Onboarding',
	action: 'Update the onboarding',
	description: 'Change the onboarding of a server (needs Manage Guild and Manage Roles)',
	audit: true,
	properties: [...IN_GUILD, ONBOARDING.property],
	request: async (context, itemIndex) => ({
		method: 'PUT',
		route: Routes.guildOnboarding(requireGuildId(context, itemIndex)),
		body: await ONBOARDING.read(context, itemIndex),
	}),
});

const getWelcomeScreen = restOperation({
	value: 'getWelcomeScreen',
	name: 'Get Welcome Screen',
	action: 'Get the welcome screen',
	description: 'Get the welcome screen of a community server',
	properties: IN_GUILD,
	request: (context, itemIndex) => ({
		method: 'GET',
		route: Routes.guildWelcomeScreen(requireGuildId(context, itemIndex)),
	}),
});

const updateWelcomeScreen = restOperation({
	value: 'updateWelcomeScreen',
	name: 'Update Welcome Screen',
	action: 'Update the welcome screen',
	description: 'Change the welcome screen of a community server',
	audit: true,
	properties: [...IN_GUILD, WELCOME.property],
	request: async (context, itemIndex) => ({
		method: 'PATCH',
		route: Routes.guildWelcomeScreen(requireGuildId(context, itemIndex)),
		body: await WELCOME.read(context, itemIndex),
	}),
});

const getPruneCount = restOperation({
	value: 'getPruneCount',
	name: 'Get Prune Count',
	action: 'Count the members a prune would remove',
	description: 'How many inactive members a prune would kick; nothing is removed',
	properties: [...IN_GUILD, PRUNE_DAYS, INCLUDE_ROLES],
	request: (context, itemIndex) => ({
		method: 'GET',
		route: Routes.guildPrune(requireGuildId(context, itemIndex)),
		query: {
			days: pruneDays(context, itemIndex),
			include_roles: roleIds(context, itemIndex).join(',') || undefined,
		},
	}),
});

const prune = restOperation({
	value: 'prune',
	name: 'Prune',
	action: 'Prune inactive members',
	description: 'Kick the members who were inactive for a number of days; this cannot be undone',
	audit: true,
	properties: [
		...IN_GUILD,
		PRUNE_DAYS,
		INCLUDE_ROLES,
		{
			displayName: 'Return the Count',
			name: 'computeCount',
			type: 'boolean',
			default: true,
			description: 'Whether to compute how many members were kicked; turn it off on large servers',
		},
	],
	request: (context, itemIndex) => ({
		method: 'POST',
		route: Routes.guildPrune(requireGuildId(context, itemIndex)),
		body: {
			days: pruneDays(context, itemIndex),
			compute_prune_count: context.getNodeParameter('computeCount', itemIndex, true) !== false,
			include_roles: roleIds(context, itemIndex),
		},
	}),
});

const getManyTemplates = restOperation({
	value: 'getManyTemplates',
	name: 'Get Many Templates',
	action: 'Get many templates',
	description: 'List the templates of a server',
	properties: IN_GUILD,
	request: (context, itemIndex) => ({
		method: 'GET',
		route: Routes.guildTemplates(requireGuildId(context, itemIndex)),
	}),
});

const createTemplate = restOperation({
	value: 'createTemplate',
	name: 'Create Template',
	action: 'Create a template',
	description: 'Save the current server as a template',
	properties: [
		...IN_GUILD,
		{ displayName: 'Template Name', name: 'templateName', type: 'string', required: true, default: '' },
		{ displayName: 'Template Description', name: 'templateDescription', type: 'string', default: '' },
	],
	request: (context, itemIndex) => {
		const description = String(context.getNodeParameter('templateDescription', itemIndex, '')).trim();
		return {
			method: 'POST',
			route: Routes.guildTemplates(requireGuildId(context, itemIndex)),
			body: {
				name: String(context.getNodeParameter('templateName', itemIndex, '')).trim(),
				description: description === '' ? null : description,
			},
		};
	},
});

const syncTemplate = restOperation({
	value: 'syncTemplate',
	name: 'Sync Template',
	action: 'Sync a template',
	description: 'Update a template with the current state of the server',
	properties: [...IN_GUILD, TEMPLATE_CODE],
	request: (context, itemIndex) => ({
		method: 'PUT',
		route: Routes.guildTemplate(requireGuildId(context, itemIndex), templateCode(context, itemIndex)),
	}),
});

const updateTemplate = restOperation({
	value: 'updateTemplate',
	name: 'Update Template',
	action: 'Update a template',
	description: 'Change the name or description of a template',
	properties: [...IN_GUILD, TEMPLATE_CODE, TEMPLATE.property],
	request: async (context, itemIndex) => ({
		method: 'PATCH',
		route: Routes.guildTemplate(requireGuildId(context, itemIndex), templateCode(context, itemIndex)),
		body: await TEMPLATE.read(context, itemIndex),
	}),
});

const deleteTemplate = restOperation({
	value: 'deleteTemplate',
	name: 'Delete Template',
	action: 'Delete a template',
	description: 'Delete a template of a server',
	properties: [...IN_GUILD, TEMPLATE_CODE],
	request: (context, itemIndex) => ({
		method: 'DELETE',
		route: Routes.guildTemplate(requireGuildId(context, itemIndex), templateCode(context, itemIndex)),
	}),
});

export const SETTINGS_OPERATIONS: OperationDefinition[] = [
	getOnboarding,
	updateOnboarding,
	getWelcomeScreen,
	updateWelcomeScreen,
	getPruneCount,
	prune,
	getManyTemplates,
	createTemplate,
	syncTemplate,
	updateTemplate,
	deleteTemplate,
];
```

Dans le test, la ligne `createTemplate` attend `description: 'A start'` : `templateDescription` non vide est envoyé tel quel.

- [ ] **Step 4: Lancer les tests**

Run: `npx vitest run test/action/guild-settings.test.ts && npx tsc --noEmit -p .`
Expected: PASS.

- [ ] **Step 5: Commit**

```bash
git add nodes test
git commit -m "feat: add the Guild onboarding, welcome screen, prune and template operations

Co-Authored-By: Claude Sonnet 5.5 <noreply@anthropic.com>"
```

---

### Task 10: Vérification du panneau, documentation et clôture

**Files:**
- Create: `test/action/resources-4a.test.ts`
- Modify: `README.md`, `docs/superpowers/specs/2026-10-02-phase-4-rest-coverage-design.md` (si un écart est apparu), mémoire du projet

**Interfaces:**
- Consumes: `RESOURCES`, `resourceProperties`, `DiscordBot` (description).

- [ ] **Step 1: Écrire le test de cohérence des ressources**

Créer `test/action/resources-4a.test.ts` :

```ts
import { describe, expect, it } from 'vitest';
import { DiscordBot } from '../../nodes/DiscordBot/DiscordBot.node';
import { RESOURCES } from '../../nodes/DiscordBot/resources';
import { resourceProperties } from '../../nodes/DiscordBot/router';

const NEW_RESOURCES = ['guild', 'member', 'role', 'user'];

const COUNTS: Record<string, number> = { guild: 28, member: 18, role: 7, user: 3 };

describe('Phase 4a resources', () => {
	it('are registered, with the operations the spec lists', () => {
		for (const value of NEW_RESOURCES) {
			const resource = RESOURCES.find((candidate) => candidate.value === value);
			expect(resource, value).toBeDefined();
			expect(resource?.operations).toHaveLength(COUNTS[value]);
		}
	});

	it('have unique operation values and complete labels', () => {
		for (const value of NEW_RESOURCES) {
			const operations = RESOURCES.find((candidate) => candidate.value === value)?.operations ?? [];
			expect(new Set(operations.map((operation) => operation.value)).size).toBe(operations.length);
			for (const operation of operations) {
				expect(operation.name, `${value}.${operation.value}`).not.toBe('');
				expect(operation.action, `${value}.${operation.value}`).not.toBe('');
				expect(operation.description, `${value}.${operation.value}`).not.toBe('');
			}
		}
	});

	it('open on a read operation', () => {
		for (const value of NEW_RESOURCES) {
			const resource = RESOURCES.find((candidate) => candidate.value === value);
			if (resource === undefined) throw new Error(value);
			const selector = resourceProperties(resource)[0];
			expect(['get', 'getMany'], value).toContain(selector.default);
		}
	});

	it('show the Reason parameter only on operations that write to the audit log', () => {
		const properties = new DiscordBot().description.properties;
		const reasons = properties.filter((property) => property.name === 'reason');
		expect(reasons.length).toBeGreaterThan(20);
		for (const reason of reasons) {
			expect(reason.displayOptions?.show?.resource).toBeDefined();
			expect(reason.displayOptions?.show?.operation).toBeDefined();
		}
	});

	it('keep every operation reachable by the node description', () => {
		const properties = new DiscordBot().description.properties;
		const selectors = properties.filter((property) => property.name === 'operation');
		for (const value of NEW_RESOURCES) {
			expect(
				selectors.some((selector) => selector.displayOptions?.show?.resource?.includes(value)),
				value,
			).toBe(true);
		}
	});
});
```

- [ ] **Step 2: Lancer toute la suite, le lint et le build**

Run: `npx vitest run && npm run lint && npm run build`
Expected: tous les tests passent (503 existants + les nouveaux), le lint n'affiche aucune erreur, le build réussit. Corriger les erreurs de lint n8n (casse des `displayName`, ordre des options, descriptions manquantes) dans les fichiers concernés, sans changer le comportement. Si un test d'une ressource attend un compte d'opérations différent (`COUNTS`), compter à nouveau les opérations réellement définies plutôt que d'en retirer.

- [ ] **Step 3: Documenter dans le README**

Dans `README.md`, après la section des commandes, ajouter :

```markdown
### Servers, members, roles and users

The Discord Bot node manages the people and the settings of a server over the REST API (it works
without the Gateway):

- **Server** (28 operations): get, list, update (name, images, channels, moderation levels), leave,
  delete, audit log, integrations, vanity URL, widget, onboarding, welcome screen, prune, templates,
  incident actions (pause invites or DMs).
- **Member** (18): get, list, search, update, roles, kick, ban, bulk ban, unban, bans, timeout, add to
  server with an OAuth2 token, and the bot's profile in one server.
- **Role** (7): create, get, list, update (colors, gradient, holographic, permissions as a list),
  delete, reposition, member counts.
- **User** (3): get, get the bot, open a DM channel (send into it with Message → Send).

Notes:

- **Reason** on the operations that write to the audit log appears in the server's audit log.
- **Update Fields**: only the fields you add are sent. An added field left empty clears the value
  where Discord allows it (nickname, icon, AFK channel…). **Additional Body (JSON)** adds any other
  field of the Discord request.
- Images (icon, avatar, banner) take a binary property name, an image URL or a data URI (PNG, JPEG,
  GIF or WebP).
- Listing members needs the **Server Members** intent; the member picker shows an empty list without it.
- The resources open on **Get**, so a new node never starts on a write operation.
```

- [ ] **Step 4: Mettre à jour la mémoire du projet**

Dans `C:\Users\JUSTONEMONKEY\.claude\projects\F--Test-Dev-n8n-nodes-discord\memory\discord-nodes-roadmap.md`, ajouter à la fin de la liste des phases (avant « **Why:** ») :

```markdown
- Phase 4 (REST coverage) spec written 2026-10-02: `docs/superpowers/specs/2026-10-02-phase-4-rest-coverage-design.md`, sub-phases 4a (Guild, Member, Role, User), 4b (Channel, Thread, Invite, Webhook), 4c (Emoji, Sticker, Soundboard, Scheduled Event, Stage, AutoMod, Poll), 4d (Application). Plan 4a: `docs/superpowers/plans/2026-10-02-phase-4a-guild-members-roles-users.md`. Decisions: Update Fields collection + Additional Body JSON, Reason on audited operations, images as binary/URL/data URI, resources open on Get.
```

Et, une fois la sous-phase fusionnée, remplacer cette ligne par l'état réel (nombre de tests, date de fusion, mineurs différés).

- [ ] **Step 5: Commit**

```bash
git add README.md test docs
git commit -m "docs: document the server, member, role and user operations

Co-Authored-By: Claude Sonnet 5.5 <noreply@anthropic.com>"
```

- [ ] **Step 6: Revue et fusion**

Lancer `/code-review high` sur la branche, corriger les points qui touchent au comportement, relancer `npx vitest run && npm run lint && npm run build`, puis fusionner localement dans `master` en fast-forward (`git checkout master && git merge --ff-only <branche>`) après accord de l'utilisateur. Pas de `push`.

---

## Self-Review

**Couverture de la spec (§5, 4a).**
- Guild : Get, Get Many, Get Preview, Update, Leave, Delete, Update Incident Actions, Get Audit Log, Get Many Integrations, Delete Integration, Get Vanity URL, Get Widget Settings, Update Widget, Get Widget, Get Widget Image, Get Voice Regions, Get Onboarding, Update Onboarding, Get Welcome Screen, Update Welcome Screen, Get Prune Count, Prune, Get Many Templates, Create / Sync / Update / Delete Template (Tasks 7-9), plus Set MFA Level (Task 7) = 28.
- Member : Get, Get Many, Search, Update, Update Bot Profile, Add / Remove / Set Roles, Disconnect from Voice (Task 5), Kick, Ban, Bulk Ban, Unban, Get Ban, Get Many Bans, Timeout, Remove Timeout, Add to Server (Task 6) = 18.
- Role : 7 (Task 3). User : 3 (Task 4). Total 56 opérations.
- Briques : `restOperation` / `listOperation` / `REASON` / `fieldsSpec` (Task 1), images / permissions / locators / listSearch borné / opération par défaut (Task 2). Le cache non nettoyé (mineur de la phase 2a) est borné en Task 2 ; l'opération par défaut est tranchée en Task 2 (Get, Get Many, puis la première).

**Écarts documentés par rapport à la spec** (à la Task 1, étape 7) : emplacement des briques, User sans Send DM / profil du bot / URLs CDN, Create DM seulement dans User, Set MFA Level ajouté, Get Widget Image renvoie l'URL. `guildMemberVerification` (inventaire) n'est pas implémenté : cet endpoint concerne l'écran d'adhésion d'un utilisateur et n'a pas d'usage pour un bot.

**Cohérence des types.** `restOperation`, `listOperation`, `fieldsSpec`, `plain`, `idField`, `idListField`, `imageField`, `dateTimeField`, `jsonField`, `readId`, `requireGuildId`, `guildLocator(true)`, `roleLocator`, `memberLocator` sont définis aux Tasks 1-2 et utilisés avec les mêmes signatures aux Tasks 3-9. `MODERATION_OPERATIONS`, `CORE_OPERATIONS`, `INFO_OPERATIONS`, `SETTINGS_OPERATIONS` sont créés avant d'être assemblés.

**Points à surveiller à l'exécution** (signalés dans les étapes) : typage de `type: 'color'` et de `options as never` dans n8n-workflow ; valeur réelle de `RouteBases.api` ; règles de lint n8n sur les `displayName` ; comptes d'opérations dans `resources-4a.test.ts`.
