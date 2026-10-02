# Phase 3 — Commandes slash, menus contextuels et autocomplete Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Un workflow définit, enregistre et traite une commande slash (avec sous-commandes et autocomplete) ou un menu contextuel (utilisateur / message) à partir d'un seul Discord Bot Trigger, et gère les commandes depuis le node d'action (ressource Command).

**Architecture:** Les interactions de commande (`type` 2) et d'autocomplete (`type` 4) deviennent trois événements du trigger (`slashCommand`, `userCommand`, `messageCommand` ; l'autocomplete est livré à l'événement `slashCommand`). Elles passent par l'`InteractionRouter` de la Phase 2b : la clé de routage est le chemin de commande (`config set`) au lieu du `custom_id`, l'ACK par défaut est Defer reply, et deux plans d'ACK sont ajoutés (choix d'autocomplete statiques répondus par le routeur, ou livraison à une sortie `Autocomplete` avec liste vide après 2,5 s). `shared/commands/` contient le constructeur de définition (pur, partagé par le trigger et la ressource Command), le registrar (compare en profondeur puis POST seulement si changé) et les aides de payload / autocomplete.

**Tech Stack:** TypeScript 5.9 strict, discord.js 14.27.0 (`Routes`, `ApplicationCommandType`, `ApplicationCommandOptionType`, `InteractionType`, `InteractionResponseType`), n8n-workflow (peer), vitest 5.0.3.

**Spec:** `docs/superpowers/specs/2026-10-02-phase-3-commands-design.md` (tout). Spec maître : `docs/superpowers/specs/2026-10-01-discord-bot-nodes-design.md` (§6.1 à §6.3). Spec Phase 2 : `docs/superpowers/specs/2026-10-01-phase-2-messages-interactions-design.md` (§7). Plan précédent (fusionné) : `docs/superpowers/plans/2026-10-01-phase-2b-interactions-send-and-wait.md`.

**Écart assumé par rapport à la spec §4 :** la sortie `Autocomplete` est activée par un **interrupteur du trigger** (`autocompleteOutput`) et non déduite du contenu des options : l'expression `outputs` de n8n ne peut pas analyser proprement du JSON utilisateur. L'activation échoue si une option d'autocomplete n'a pas de suggestions statiques et que l'interrupteur est éteint. La Task 11 met la spec à jour.

## Global Constraints

- Une seule dépendance runtime : `discord.js` 14.27.0 ; tous les types et helpers Discord importés depuis `'discord.js'`.
- Deux nodes seulement : `discordBot` et `discordBotTrigger`. Aucune commande Launch Activity ni Entry Point (reportées).
- Une commande par trigger. Options plates en UI ; sous-commandes et groupes en JSON (même validation dans les deux modes).
- Noms de commande slash et d'option : `^[-_\p{L}\p{N}]{1,32}$` (flag `u`), minuscules. Noms des menus contextuels : 1 à 32 caractères, tout caractère. Descriptions : 1 à 100 caractères. 25 options et 25 choix au plus. Options requises avant les facultatives.
- TypeScript strict, aucun `any` écrit, cible `es2019` : **pas de littéraux BigInt**.
- `npm test`, `npm run lint`, `npm run build` verts à la fin de chaque tâche.
- Dans un `catch` : ne jamais `throw` l'erreur capturée ni un `new X()` autre que `NodeOperationError` / `NodeApiError` ; capturer dans une variable et lever **après** le `catch` (voir les exemples du plan).
- Pas de `console` ; logs via `LoggerProxy`, le logger de connexion ou `this.logger` du trigger.
- Libellés UI anglais, Title Case ; descriptions de booléens « Whether … » ; descriptions d'une phrase sans point final ; options triées par `name`, collections par `displayName`.
- Lint `no-hardcoded-secrets` : dans le code **et les tests**, ne jamais affecter un littéral à une clé ou variable nommée `token`, `secret`, `auth…`, `signature`, `key` ; utiliser la constante `CODE` des fixtures d'interaction (`test/helpers/interactions.ts`) ou un nom neutre.
- Toute requête REST passe par `registry.withRest()` / `context.withRest()` ou par le REST de la connexion ; les réponses d'interaction se font avec `auth: false`.
- Une interaction est acquittée **une seule fois** : toute première réponse passe par `InteractionStateStore.tryAcknowledge()` (synchrone).
- Les tests vivent dans `test/` (jamais à côté du code) ; les nouveaux dans `test/commands/`.
- Commits : message conventionnel + ligne finale `Co-Authored-By: Claude Sonnet 5.5 <noreply@anthropic.com>`.

## Review Focus

1. **Comparaison profonde et valeurs par défaut de Discord** : une commande déjà enregistrée revient avec `nsfw: false`, `contexts: [0,1,2]`, `integration_types: [0]`, `description: ''` (menus contextuels), `default_member_permissions: null`, des localisations `null` et `required: false`. Une réactivation sans changement ne doit **jamais** faire de POST (limite de 200 créations par jour). → tests en Task 1 et Task 8.
2. **Autocomplete refusé à un utilisateur exclu** par les filtres utilisateur / rôle : le routeur répond une liste vide (type 8), jamais le message « non autorisé » (type 4), que Discord refuserait. → test en Task 4.
3. **Noms de menus contextuels** : « Report user » (espace, majuscule) est un nom valide et se route (`chemin === nom`) ; un nom de slash en majuscules ou avec espace échoue avec un message clair. → tests en Task 1 et Task 7.
4. **Activation en échec** : si l'enregistrement échoue (50035, 403…), l'activation lève une erreur claire et **aucun abonnement gateway ni claim de doublon ne reste**. → test en Task 8.
5. **Autocomplete lent** : si le workflow répond après les 2,5 s, la liste vide est déjà partie ; l'opération Autocomplete Choices doit lever une erreur explicite et non envoyer une deuxième réponse. → tests en Task 4 et Task 10.

---

## File Structure

| Fichier | Responsabilité |
|---|---|
| `shared/commands/definition.ts` (créer) | Types d'entrée, `buildCommand`, `validateCommandBody`, extraction des sources d'autocomplete, `sameDefinition` ; pur |
| `shared/commands/payload.ts` (créer) | `parseCommand` (chemin, options aplaties, option ciblée), `commandPath`, `commandTarget` |
| `shared/commands/autocomplete.ts` (créer) | `filterSuggestions`, `normalizeChoices` |
| `shared/commands/register.ts` (créer) | `currentApplicationId`, `registerCommand`, `unregisterCommands`, `claimCommand` / `commandKeys` (alerte de doublon) |
| `shared/commands/description.ts` (créer) | `commandProperties(show)` : propriétés n8n communes au trigger et à la ressource Command |
| `shared/commands/read.ts` (créer) | `readCommandInput(source, itemIndex, kind)` |
| `shared/interactions/payload.ts` (modifier) | Nouveaux événements et types d'interaction, `interactionRouteKey`, item enrichi |
| `shared/interactions/store.ts` (modifier) | `AckState` + `'autocompleted'` |
| `shared/interactions/respond.ts` (modifier) | `autocompleteResponse` |
| `shared/interactions/router.ts` (modifier) | Clé de routage par chemin, plans d'ACK d'autocomplete, repli du defer update des commandes |
| `shared/events/catalog.ts`, `shared/events/handlers/interactions.ts` (modifier) | Trois événements de commande |
| `nodes/DiscordBotTrigger/description.ts` (modifier) | Propriétés de commande, ACK par défaut, sortie `Autocomplete` |
| `nodes/DiscordBotTrigger/interactions.ts` (modifier) | `readAckPlan` pour les commandes, `overridePlan` exporté |
| `nodes/DiscordBotTrigger/commands.ts` (créer) | `readCommandSettings`, `createCommandClaim` |
| `nodes/DiscordBotTrigger/DiscordBotTrigger.node.ts` (modifier) | Enregistrement à l'activation, suppression à la désactivation |
| `nodes/DiscordBot/resources/command/index.ts` (créer), `resources/index.ts` (modifier) | Ressource Command |
| `nodes/DiscordBot/resources/interaction/index.ts` (modifier) | Opération Autocomplete Choices |
| `test/commands/*.test.ts`, `test/trigger/commands.test.ts`, `test/action/command.test.ts`, `test/interactions/commands.test.ts` (créer) | Tests |
| `README.md`, specs, mémoire (modifier) | Task 11 |

---

### Task 1: Constructeur et validateur de définition de commande

**Files:**
- Create: `shared/commands/definition.ts`
- Test: `test/commands/definition.test.ts`

**Interfaces:**
- Consumes: `DiscordInputError` (`shared/api/errors`), `isJsonObject`, `objects`, `withoutKeys`, `JsonObject` (`shared/events/json`).
- Produces (utilisés par les tâches 5, 6, 7, 8, 9) :
  - `type CommandKind = 'slash' | 'user' | 'message'`
  - `type FlatOptionKind = 'string' | 'integer' | 'boolean' | 'user' | 'channel' | 'role' | 'mentionable' | 'number' | 'attachment'`
  - `interface Choice { name: string; value: string | number }`
  - `interface OptionInput { kind: FlatOptionKind; name: string; description: string; required: boolean; choices: Choice[]; minValue?: number; maxValue?: number; minLength?: number; maxLength?: number; channelTypes: number[]; autocomplete: boolean; suggestions: Choice[] }`
  - `interface CommandInput { kind: CommandKind; name: string; description: string; options: OptionInput[]; optionsJson?: unknown; defaultMemberPermissions?: string; contexts: number[]; integrationTypes: number[]; nsfw: boolean; nameLocalizations?: JsonObject; descriptionLocalizations?: JsonObject }`
  - `interface AutocompleteSource { path: string; option: string; suggestions: Choice[] }` (`suggestions` vide = « le workflow répond »)
  - `interface BuiltCommand { body: JsonObject; autocomplete: AutocompleteSource[] }`
  - `buildCommand(input: CommandInput): BuiltCommand`
  - `validateCommandBody(body: JsonObject, location?: string): void`
  - `autocompleteKey(path: string, option: string): string`
  - `sameDefinition(desired: JsonObject, live: JsonObject): boolean`
  - `parseJsonValue(raw: unknown, what: string): unknown`

- [ ] **Step 1: Write the failing test**

Créer `test/commands/definition.test.ts` :

```ts
import { describe, expect, it } from 'vitest';
import {
	autocompleteKey,
	buildCommand,
	sameDefinition,
	validateCommandBody,
	type CommandInput,
	type OptionInput,
} from '../../shared/commands/definition';

const option = (overrides: Partial<OptionInput> = {}): OptionInput => ({
	kind: 'string',
	name: 'key',
	description: 'A key',
	required: false,
	choices: [],
	channelTypes: [],
	autocomplete: false,
	suggestions: [],
	...overrides,
});

const slash = (overrides: Partial<CommandInput> = {}): CommandInput => ({
	kind: 'slash',
	name: 'config',
	description: 'Edit the config',
	options: [],
	contexts: [],
	integrationTypes: [],
	nsfw: false,
	...overrides,
});

const SUBCOMMANDS = JSON.stringify([
	{
		type: 1,
		name: 'set',
		description: 'Set a value',
		options: [
			{
				type: 3,
				name: 'key',
				description: 'The key',
				autocomplete: true,
				n8n_suggestions: ['theme', { name: 'Language', value: 'lang' }],
			},
			{ type: 3, name: 'value', description: 'The value', autocomplete: true },
		],
	},
]);

describe('buildCommand', () => {
	it('builds a slash command with flat options', () => {
		const built = buildCommand(slash({ options: [option({ required: true })] }));
		expect(built.body).toEqual({
			type: 1,
			name: 'config',
			description: 'Edit the config',
			options: [{ type: 3, name: 'key', description: 'A key', required: true }],
		});
		expect(built.autocomplete).toEqual([]);
	});

	it('builds user and message context commands without description', () => {
		expect(buildCommand(slash({ kind: 'user', name: 'Report user', description: '' })).body).toEqual({
			type: 2,
			name: 'Report user',
		});
		expect(buildCommand(slash({ kind: 'message', name: 'Report message' })).body).toEqual({
			type: 3,
			name: 'Report message',
		});
	});

	it('maps every option setting', () => {
		const built = buildCommand(
			slash({
				options: [
					option({
						kind: 'integer',
						name: 'level',
						choices: [
							{ name: 'Low', value: 1 },
							{ name: 'High', value: 2 },
						],
						minValue: 1,
						maxValue: 2,
					}),
					option({ kind: 'channel', name: 'room', channelTypes: [0, 5] }),
					option({ kind: 'string', name: 'text', minLength: 2, maxLength: 9 }),
				],
			}),
		);
		expect(built.body.options).toEqual([
			{
				type: 4,
				name: 'level',
				description: 'A key',
				choices: [
					{ name: 'Low', value: 1 },
					{ name: 'High', value: 2 },
				],
				min_value: 1,
				max_value: 2,
			},
			{ type: 7, name: 'room', description: 'A key', channel_types: [0, 5] },
			{ type: 3, name: 'text', description: 'A key', min_length: 2, max_length: 9 },
		]);
	});

	it('takes subcommands from JSON and extracts the autocomplete sources', () => {
		const built = buildCommand(slash({ optionsJson: SUBCOMMANDS }));
		const sub = (built.body.options as Array<{ options: Array<Record<string, unknown>> }>)[0];
		expect(sub.options[0]).toEqual({
			type: 3,
			name: 'key',
			description: 'The key',
			autocomplete: true,
		});
		expect(built.autocomplete).toEqual([
			{
				path: 'config set',
				option: 'key',
				suggestions: [
					{ name: 'theme', value: 'theme' },
					{ name: 'Language', value: 'lang' },
				],
			},
			{ path: 'config set', option: 'value', suggestions: [] },
		]);
		expect(autocompleteKey('config set', 'key')).toBe(autocompleteKey('config set', 'key'));
	});

	it('keeps numeric suggestions numeric for integer options', () => {
		const built = buildCommand(
			slash({
				options: [
					option({
						kind: 'integer',
						name: 'level',
						autocomplete: true,
						suggestions: [{ name: 'Ten', value: '10' }],
					}),
				],
			}),
		);
		expect(built.autocomplete[0].suggestions).toEqual([{ name: 'Ten', value: 10 }]);
	});

	it('adds the advanced settings in the Discord format', () => {
		const built = buildCommand(
			slash({
				defaultMemberPermissions: '8192',
				contexts: [0, 1],
				integrationTypes: [0, 1],
				nsfw: true,
				nameLocalizations: { fr: 'configuration' },
				descriptionLocalizations: { fr: 'Modifier la configuration' },
			}),
		);
		expect(built.body).toMatchObject({
			default_member_permissions: '8192',
			contexts: [0, 1],
			integration_types: [0, 1],
			nsfw: true,
			name_localizations: { fr: 'configuration' },
			description_localizations: { fr: 'Modifier la configuration' },
		});
	});
});

describe('command validation', () => {
	it('rejects invalid slash names with a hint', () => {
		expect(() => buildCommand(slash({ name: 'Config' }))).toThrow(/lowercase/);
		expect(() => buildCommand(slash({ name: 'my config' }))).toThrow(/not a valid name/);
		expect(() => buildCommand(slash({ name: '' }))).toThrow(/not a valid name/);
		expect(() => buildCommand(slash({ description: '' }))).toThrow(/description must be 1 to 100/);
	});

	it('accepts context menu names with spaces and capitals, and rejects long ones', () => {
		expect(() => buildCommand(slash({ kind: 'user', name: 'Report user' }))).not.toThrow();
		expect(() => buildCommand(slash({ kind: 'user', name: 'x'.repeat(33) }))).toThrow(/1 to 32/);
	});

	it('requires required options before optional ones', () => {
		expect(() =>
			buildCommand(
				slash({
					options: [option({ name: 'a' }), option({ name: 'b', required: true })],
				}),
			),
		).toThrow(/required options must come before optional ones/);
	});

	it('limits options and choices to 25', () => {
		const many = Array.from({ length: 26 }, (_, index) => option({ name: `o${index}` }));
		expect(() => buildCommand(slash({ options: many }))).toThrow(/at most 25 options/);
		const choices = Array.from({ length: 26 }, (_, index) => ({ name: `c${index}`, value: `v${index}` }));
		expect(() => buildCommand(slash({ options: [option({ choices })] }))).toThrow(/at most 25 choices/);
	});

	it('checks choice values against the option type', () => {
		expect(() =>
			buildCommand(
				slash({
					options: [option({ kind: 'integer', choices: [{ name: 'x', value: 1.5 }] })],
				}),
			),
		).toThrow(/integer/);
	});

	it('rejects choices with autocomplete and autocomplete on other types', () => {
		expect(() =>
			buildCommand(
				slash({
					options: [option({ autocomplete: true, choices: [{ name: 'a', value: 'a' }] })],
				}),
			),
		).toThrow(/both choices and autocomplete/);
		expect(() =>
			buildCommand(slash({ options: [option({ kind: 'boolean', autocomplete: true })] })),
		).toThrow(/only works on string, integer and number/);
	});

	it('rejects limits on the wrong option type', () => {
		expect(() =>
			buildCommand(slash({ options: [option({ kind: 'boolean', minValue: 1 })] })),
		).toThrow(/min_value/);
		expect(() =>
			buildCommand(slash({ options: [option({ kind: 'string', maxValue: 3 })] })),
		).toThrow(/max_value/);
	});

	it('checks the nesting of subcommands and groups', () => {
		const mixed = JSON.stringify([
			{ type: 1, name: 'a', description: 'A' },
			{ type: 3, name: 'b', description: 'B' },
		]);
		expect(() => buildCommand(slash({ optionsJson: mixed }))).toThrow(/cannot be mixed/);
		const groupWithOption = JSON.stringify([
			{ type: 2, name: 'g', description: 'G', options: [{ type: 3, name: 'x', description: 'X' }] },
		]);
		expect(() => buildCommand(slash({ optionsJson: groupWithOption }))).toThrow(
			/only contains subcommands/,
		);
		const nested = JSON.stringify([
			{
				type: 1,
				name: 'a',
				description: 'A',
				options: [{ type: 1, name: 'b', description: 'B' }],
			},
		]);
		expect(() => buildCommand(slash({ optionsJson: nested }))).toThrow(/cannot be nested/);
	});

	it('names the failing JSON path', () => {
		const bad = JSON.stringify([
			{ type: 1, name: 'set', description: 'Set', options: [{ type: 3, name: 'Key', description: 'K' }] },
		]);
		expect(() => buildCommand(slash({ optionsJson: bad }))).toThrow(/option 1 \("set"\) option 1 \("Key"\)/);
		expect(() => buildCommand(slash({ optionsJson: '{oops' }))).toThrow(/Options JSON/);
		expect(() => buildCommand(slash({ optionsJson: '{}' }))).toThrow(/JSON array/);
	});

	it('rejects suggestions without autocomplete and bad permission bit fields', () => {
		const orphan = JSON.stringify([
			{ type: 3, name: 'key', description: 'K', n8n_suggestions: ['a'] },
		]);
		expect(() => buildCommand(slash({ optionsJson: orphan }))).toThrow(/need Autocomplete/);
		expect(() => buildCommand(slash({ defaultMemberPermissions: 'abc' }))).toThrow(/digits/);
	});

	it('validates raw bodies of any supported type', () => {
		expect(() => validateCommandBody({ name: 'ping', description: 'Ping' })).not.toThrow();
		expect(() => validateCommandBody({ type: 2, name: 'Report', description: 'no' })).toThrow(
			/no description/,
		);
		expect(() => validateCommandBody({ type: 4, name: 'launch' }, 'Command 2')).toThrow(
			/Command 2: unsupported command type 4/,
		);
	});
});

describe('sameDefinition', () => {
	const desired = () =>
		buildCommand(slash({ options: [option({ name: 'key' })] })).body;

	const live = () => ({
		id: '1',
		application_id: 'app',
		version: '2',
		type: 1,
		name: 'config',
		description: 'Edit the config',
		options: [{ type: 3, name: 'key', description: 'A key', required: false }],
		default_member_permissions: null,
		nsfw: false,
		contexts: [0, 1, 2],
		integration_types: [0],
		name_localizations: null,
		description_localizations: null,
	});

	it('ignores what Discord adds or defaults', () => {
		expect(sameDefinition(desired(), live())).toBe(true);
	});

	it('detects a changed description, a removed option and a changed context', () => {
		expect(sameDefinition({ ...desired(), description: 'Other' }, live())).toBe(false);
		expect(sameDefinition({ ...desired(), options: undefined }, live())).toBe(false);
		expect(sameDefinition({ ...desired(), contexts: [0] }, live())).toBe(false);
	});

	it('detects a limit removed from an option', () => {
		const withLimit = { ...live(), options: [{ type: 3, name: 'key', description: 'A key', min_length: 2 }] };
		expect(sameDefinition(desired(), withLimit)).toBe(false);
	});

	it('compares the elements of a numeric set regardless of order', () => {
		const body = { ...desired(), contexts: [1, 0] };
		expect(sameDefinition(body, { ...live(), contexts: [0, 1] })).toBe(true);
	});

	it('treats an empty live description of a context command as equal', () => {
		const body = buildCommand(slash({ kind: 'user', name: 'Report user' })).body;
		expect(
			sameDefinition(body, {
				id: '2',
				type: 2,
				name: 'Report user',
				description: '',
				nsfw: false,
				contexts: [0, 1, 2],
			}),
		).toBe(true);
	});
});
```

- [ ] **Step 2: Run test to verify it fails**

Run: `npx vitest run test/commands/definition.test.ts`
Expected: FAIL — `Cannot find module '../../shared/commands/definition'`

- [ ] **Step 3: Write minimal implementation**

Créer `shared/commands/definition.ts` :

```ts
import { ApplicationCommandOptionType as OptionType, ApplicationCommandType } from 'discord.js';
import { DiscordInputError } from '../api/errors';
import { isJsonObject, objects, withoutKeys, type JsonObject } from '../events/json';

export type CommandKind = 'slash' | 'user' | 'message';

export type FlatOptionKind =
	| 'string'
	| 'integer'
	| 'boolean'
	| 'user'
	| 'channel'
	| 'role'
	| 'mentionable'
	| 'number'
	| 'attachment';

export interface Choice {
	name: string;
	value: string | number;
}

export interface OptionInput {
	kind: FlatOptionKind;
	name: string;
	description: string;
	required: boolean;
	choices: Choice[];
	minValue?: number;
	maxValue?: number;
	minLength?: number;
	maxLength?: number;
	channelTypes: number[];
	autocomplete: boolean;
	/** Static autocomplete suggestions; empty means the workflow answers. */
	suggestions: Choice[];
}

export interface CommandInput {
	kind: CommandKind;
	name: string;
	description: string;
	options: OptionInput[];
	/** Raw Discord options (subcommands, groups…); replaces `options` when set. */
	optionsJson?: unknown;
	defaultMemberPermissions?: string;
	contexts: number[];
	integrationTypes: number[];
	nsfw: boolean;
	nameLocalizations?: JsonObject;
	descriptionLocalizations?: JsonObject;
}

export interface AutocompleteSource {
	/** Command path the option belongs to: `config set`. */
	path: string;
	option: string;
	/** Empty: the workflow answers through the Autocomplete output. */
	suggestions: Choice[];
}

export interface BuiltCommand {
	body: JsonObject;
	autocomplete: AutocompleteSource[];
}

const OPTION_TYPES: Readonly<Record<FlatOptionKind, OptionType>> = {
	string: OptionType.String,
	integer: OptionType.Integer,
	boolean: OptionType.Boolean,
	user: OptionType.User,
	channel: OptionType.Channel,
	role: OptionType.Role,
	mentionable: OptionType.Mentionable,
	number: OptionType.Number,
	attachment: OptionType.Attachment,
};

const COMMAND_TYPES: Readonly<Record<CommandKind, ApplicationCommandType>> = {
	slash: ApplicationCommandType.ChatInput,
	user: ApplicationCommandType.User,
	message: ApplicationCommandType.Message,
};

const FLAT_TYPES: ReadonlySet<number> = new Set(Object.values(OPTION_TYPES));
const CHOICE_TYPES: ReadonlySet<number> = new Set([
	OptionType.String,
	OptionType.Integer,
	OptionType.Number,
]);
const NUMERIC_TYPES: ReadonlySet<number> = new Set([OptionType.Integer, OptionType.Number]);

const SLASH_NAME = /^[-_\p{L}\p{N}]{1,32}$/u;
const MAX_OPTIONS = 25;
const MAX_CHOICES = 25;
const MAX_TEXT = 100;
/** Extension of an option: static autocomplete suggestions, removed before sending to Discord. */
const SUGGESTIONS = 'n8n_suggestions';

function fail(location: string, problem: string, hint?: string): never {
	throw new DiscordInputError(`${location}: ${problem}`, hint);
}

function checkSlashName(name: string, location: string): void {
	if (!SLASH_NAME.test(name)) {
		fail(
			location,
			`"${name}" is not a valid name`,
			'Use 1 to 32 letters, digits, "-" or "_", without spaces',
		);
	}
	if (name !== name.toLowerCase()) {
		fail(location, `"${name}" must be lowercase`, 'Slash command and option names are lowercase');
	}
}

function checkText(value: unknown, what: string, location: string, max = MAX_TEXT): void {
	if (typeof value !== 'string' || value.length < 1 || value.length > max) {
		fail(location, `the ${what} must be 1 to ${max} characters`);
	}
}

function checkChoices(choices: unknown, type: number, location: string): void {
	if (!Array.isArray(choices)) {
		return fail(location, 'choices must be an array');
	}
	if (choices.length > MAX_CHOICES) {
		fail(location, `at most ${MAX_CHOICES} choices (${choices.length} given)`);
	}
	choices.forEach((choice: unknown, index) => {
		const where = `${location} choice ${index + 1}`;
		if (!isJsonObject(choice)) {
			return fail(where, 'must be an object');
		}
		checkText(choice.name, 'name', where);
		if (type === OptionType.String) {
			checkText(choice.value, 'value', where);
		} else if (type === OptionType.Integer) {
			if (!Number.isInteger(choice.value)) {
				fail(where, 'the value must be an integer');
			}
		} else if (typeof choice.value !== 'number' || !Number.isFinite(choice.value)) {
			fail(where, 'the value must be a number');
		}
	});
}

function onlyFor(
	option: JsonObject,
	keys: readonly string[],
	allowed: ReadonlySet<number>,
	type: number,
	where: string,
): void {
	for (const key of keys) {
		if (option[key] !== undefined && !allowed.has(type)) {
			fail(where, `${key} does not apply to this option type`);
		}
	}
}

function validateFlatOption(option: JsonObject, where: string): void {
	const type = option.type;
	if (typeof type !== 'number' || !FLAT_TYPES.has(type)) {
		return fail(where, `unknown option type ${String(type)}`);
	}
	const hasChoices = Array.isArray(option.choices) && option.choices.length > 0;
	if (option.choices !== undefined && (hasChoices || !Array.isArray(option.choices))) {
		if (!CHOICE_TYPES.has(type)) {
			fail(where, 'only string, integer and number options have choices');
		}
		checkChoices(option.choices, type, where);
	}
	if (option.autocomplete === true) {
		if (!CHOICE_TYPES.has(type)) {
			fail(where, 'autocomplete only works on string, integer and number options');
		}
		if (hasChoices) {
			fail(where, 'an option cannot have both choices and autocomplete', 'Remove the choices');
		}
	}
	onlyFor(option, ['min_value', 'max_value'], NUMERIC_TYPES, type, where);
	onlyFor(option, ['min_length', 'max_length'], new Set([OptionType.String]), type, where);
	onlyFor(option, ['channel_types'], new Set([OptionType.Channel]), type, where);
	if (
		typeof option.min_value === 'number' &&
		typeof option.max_value === 'number' &&
		option.min_value > option.max_value
	) {
		fail(where, 'min_value is greater than max_value');
	}
	if (
		typeof option.min_length === 'number' &&
		typeof option.max_length === 'number' &&
		option.min_length > option.max_length
	) {
		fail(where, 'min_length is greater than max_length');
	}
}

type Container = 'command' | 'group' | 'subcommand';

function validateOptions(options: unknown, container: Container, location: string): void {
	if (!Array.isArray(options)) {
		return fail(location, 'options must be an array');
	}
	if (options.length > MAX_OPTIONS) {
		fail(location, `at most ${MAX_OPTIONS} options (${options.length} given)`);
	}
	const names = new Set<string>();
	let optionalSeen = false;
	let branches = 0;
	options.forEach((option: unknown, index) => {
		if (!isJsonObject(option)) {
			return fail(`${location} option ${index + 1}`, 'must be an object');
		}
		const name = typeof option.name === 'string' ? option.name : '';
		const where = `${location} option ${index + 1}${name === '' ? '' : ` ("${name}")`}`;
		checkSlashName(name, where);
		checkText(option.description, 'description', where);
		if (names.has(name)) {
			fail(where, 'the name is used twice at this level');
		}
		names.add(name);
		const type = option.type;
		if (type === OptionType.Subcommand || type === OptionType.SubcommandGroup) {
			branches += 1;
			if (container === 'subcommand') {
				fail(where, 'subcommands cannot be nested in a subcommand');
			}
			if (type === OptionType.SubcommandGroup && container !== 'command') {
				fail(where, 'a group can only be at the top level');
			}
			validateOptions(
				option.options ?? [],
				type === OptionType.Subcommand ? 'subcommand' : 'group',
				where,
			);
			return;
		}
		if (container === 'group') {
			fail(where, 'a group only contains subcommands');
		}
		validateFlatOption(option, where);
		if (option.required === true) {
			if (optionalSeen) {
				fail(where, 'required options must come before optional ones');
			}
		} else {
			optionalSeen = true;
		}
	});
	if (container === 'command' && branches > 0 && branches !== options.length) {
		fail(location, 'subcommands cannot be mixed with regular options');
	}
}

/** Checks a command body (built here or typed as raw JSON) against Discord's rules. */
export function validateCommandBody(body: JsonObject, location = 'Command'): void {
	const type = body.type === undefined ? ApplicationCommandType.ChatInput : body.type;
	if (type === ApplicationCommandType.ChatInput) {
		checkSlashName(typeof body.name === 'string' ? body.name : '', location);
		checkText(body.description, 'description', location);
		if (body.options !== undefined) {
			validateOptions(body.options, 'command', location);
		}
		return;
	}
	if (type !== ApplicationCommandType.User && type !== ApplicationCommandType.Message) {
		return fail(
			location,
			`unsupported command type ${String(type)}`,
			'Only slash (1), user (2) and message (3) commands are supported',
		);
	}
	checkText(body.name, 'name', location, 32);
	if (typeof body.description === 'string' && body.description !== '') {
		fail(location, 'context menu commands have no description');
	}
	if (Array.isArray(body.options) && body.options.length > 0) {
		fail(location, 'context menu commands have no options');
	}
}

/** Parses a JSON parameter: a string is parsed, an object or array is taken as is. */
export function parseJsonValue(raw: unknown, what: string): unknown {
	if (typeof raw !== 'string') {
		return raw;
	}
	let parsed: unknown;
	let failure: string | undefined;
	try {
		parsed = JSON.parse(raw);
	} catch (error) {
		failure = error instanceof Error ? error.message : String(error);
	}
	if (failure !== undefined) {
		return fail(what, failure);
	}
	return parsed;
}

function flatOptionBody(option: OptionInput): JsonObject {
	const body: JsonObject = {
		type: OPTION_TYPES[option.kind],
		name: option.name.trim(),
		description: option.description.trim(),
	};
	if (option.required) body.required = true;
	if (option.choices.length > 0) {
		body.choices = option.choices.map((choice) => ({ name: choice.name, value: choice.value }));
	}
	if (option.minValue !== undefined) body.min_value = option.minValue;
	if (option.maxValue !== undefined) body.max_value = option.maxValue;
	if (option.minLength !== undefined) body.min_length = option.minLength;
	if (option.maxLength !== undefined) body.max_length = option.maxLength;
	if (option.channelTypes.length > 0) body.channel_types = option.channelTypes;
	if (option.autocomplete) body.autocomplete = true;
	if (option.suggestions.length > 0) body[SUGGESTIONS] = option.suggestions;
	return body;
}

function parseOptionsJson(raw: unknown): JsonObject[] {
	const parsed = parseJsonValue(raw, 'Options JSON');
	if (!Array.isArray(parsed)) {
		return fail('Options JSON', 'must be a JSON array of Discord options');
	}
	return parsed as JsonObject[];
}

export function autocompleteKey(path: string, option: string): string {
	return `${path}\n${option}`;
}

function normalizeSuggestion(raw: unknown, type: number, where: string): Choice {
	const entry = isJsonObject(raw) ? raw : { name: raw, value: raw };
	const name = typeof entry.name === 'string' || typeof entry.name === 'number' ? String(entry.name) : '';
	if (name === '') {
		return fail(where, 'a suggestion needs a name');
	}
	const value = entry.value ?? entry.name;
	if (type === OptionType.String) {
		return { name, value: String(value) };
	}
	const number = typeof value === 'string' && value.trim() === '' ? Number.NaN : Number(value);
	if (!Number.isFinite(number) || (type === OptionType.Integer && !Number.isInteger(number))) {
		return fail(where, `the suggestion "${name}" needs a numeric value`);
	}
	return { name, value: number };
}

/** Removes the suggestion extension from the options and lists the autocomplete sources. */
function extractSources(
	options: JsonObject[],
	path: string,
	sources: AutocompleteSource[],
): JsonObject[] {
	return options.map((option) => {
		const name = String(option.name);
		if (option.type === OptionType.Subcommand || option.type === OptionType.SubcommandGroup) {
			return {
				...option,
				options: extractSources(objects(option.options), `${path} ${name}`, sources),
			};
		}
		const raw = option[SUGGESTIONS];
		const where = `Option "${name}"`;
		if (option.autocomplete === true) {
			const suggestions = Array.isArray(raw)
				? raw.map((entry: unknown) => normalizeSuggestion(entry, Number(option.type), where))
				: [];
			sources.push({ path, option: name, suggestions });
		} else if (raw !== undefined) {
			fail(where, 'suggestions need Autocomplete to be on');
		}
		return withoutKeys(option, [SUGGESTIONS]);
	});
}

function localizations(value: JsonObject | undefined): JsonObject | undefined {
	return value !== undefined && Object.keys(value).length > 0 ? value : undefined;
}

/** The body Discord receives for the command, plus where autocomplete answers come from. */
export function buildCommand(input: CommandInput): BuiltCommand {
	const name = input.name.trim();
	const body: JsonObject = { type: COMMAND_TYPES[input.kind], name };
	if (input.kind === 'slash') {
		body.description = input.description.trim();
		const options =
			input.optionsJson === undefined
				? input.options.map(flatOptionBody)
				: parseOptionsJson(input.optionsJson);
		if (options.length > 0) {
			body.options = options;
		}
	}
	if (input.defaultMemberPermissions !== undefined && input.defaultMemberPermissions !== '') {
		if (!/^\d+$/.test(input.defaultMemberPermissions)) {
			fail('Default Member Permissions', 'must be a permission bit field made of digits only');
		}
		body.default_member_permissions = input.defaultMemberPermissions;
	}
	if (input.contexts.length > 0) body.contexts = input.contexts;
	if (input.integrationTypes.length > 0) body.integration_types = input.integrationTypes;
	if (input.nsfw) body.nsfw = true;
	const nameLocalizations = localizations(input.nameLocalizations);
	if (nameLocalizations) body.name_localizations = nameLocalizations;
	const descriptionLocalizations = localizations(input.descriptionLocalizations);
	if (descriptionLocalizations) body.description_localizations = descriptionLocalizations;

	validateCommandBody(body);
	const sources: AutocompleteSource[] = [];
	if (Array.isArray(body.options)) {
		body.options = extractSources(objects(body.options), name, sources);
	}
	return { body, autocomplete: sources };
}

const ADDED_BY_DISCORD = [
	'id',
	'application_id',
	'guild_id',
	'version',
	'default_permission',
	'dm_permission',
	'handler',
	'name_localized',
	'description_localized',
];
/** When the definition does not set them, Discord's own defaults must not count as a change. */
const UNSET_MEANS_DEFAULT = [
	'default_member_permissions',
	'contexts',
	'integration_types',
	'name_localizations',
	'description_localizations',
];
const NUMERIC_SETS = new Set(['contexts', 'integration_types', 'channel_types']);

/** Drops what Discord treats as "not set" (null, false, '', empty) so two forms compare equal. */
function canonical(value: unknown, key?: string): unknown {
	if (Array.isArray(value)) {
		const items = value.map((item: unknown) => canonical(item)).filter((item) => item !== undefined);
		if (key !== undefined && NUMERIC_SETS.has(key)) {
			items.sort((a, b) => Number(a) - Number(b));
		}
		return items.length === 0 ? undefined : items;
	}
	if (isJsonObject(value)) {
		const result: JsonObject = {};
		for (const [name, entry] of Object.entries(value).sort(([a], [b]) => a.localeCompare(b))) {
			const cleaned = canonical(entry, name);
			if (cleaned !== undefined) {
				result[name] = cleaned;
			}
		}
		return Object.keys(result).length === 0 ? undefined : result;
	}
	return value === null || value === undefined || value === false || value === '' ? undefined : value;
}

/** Whether the command registered on Discord already matches the definition we would send. */
export function sameDefinition(desired: JsonObject, live: JsonObject): boolean {
	const wanted = (canonical(desired) ?? {}) as JsonObject;
	const actual = (canonical(withoutKeys(live, ADDED_BY_DISCORD)) ?? {}) as JsonObject;
	for (const key of UNSET_MEANS_DEFAULT) {
		if (!(key in wanted)) {
			delete actual[key];
		}
	}
	return JSON.stringify(wanted) === JSON.stringify(actual);
}
```

- [ ] **Step 4: Run test to verify it passes**

Run: `npx vitest run test/commands/definition.test.ts`
Expected: PASS (tous les tests). Si `sameDefinition` échoue sur un cas, vérifier que `canonical` trie les clés avant de sérialiser.

- [ ] **Step 5: Lint, types, commit**

```bash
npm run lint && npx tsc --noEmit
git add shared/commands/definition.ts test/commands/definition.test.ts
git commit -m "feat: build, validate and compare application command definitions"
```

---

### Task 2: Événements de commande, types d'interaction et payload

**Files:**
- Create: `shared/commands/payload.ts`
- Modify: `shared/interactions/payload.ts`, `shared/events/catalog.ts` (autour de la ligne 862), `shared/events/handlers/interactions.ts`
- Modify: `test/helpers/interactions.ts` (fixtures), `test/events/catalog.test.ts` (98 → 101)
- Test: `test/commands/payload.test.ts`, `test/interactions/payload.test.ts` (compléter)

**Interfaces:**
- Consumes: `getObject`, `getString`, `objects`, `JsonObject` (`shared/events/json`).
- Produces :
  - `interface ParsedCommand { path: string; options: JsonObject; focused?: { name: string; value: string; type: number } }`
  - `parseCommand(interaction: JsonObject): ParsedCommand | undefined`, `commandPath(interaction): string | undefined`, `commandTarget(interaction): JsonObject | null`
  - `shared/interactions/payload.ts` : `COMPONENT_EVENTS`, `COMMAND_EVENTS`, `INTERACTION_EVENTS` (six noms), `isCommandEvent(name)`, `InteractionKind` étendu (`'command' | 'userContext' | 'messageContext' | 'autocomplete'`), `isComponentKind(kind)`, `isCommandKind(kind)`, `interactionRouteKey(interaction): string | undefined`.
  - Item enrichi : `command`, `options`, `focused`, `target` (toujours présents).

- [ ] **Step 1: Write the failing tests**

Ajouter à `test/helpers/interactions.ts` (fin de fichier, avant `interactionPacket`) :

```ts
export function slashInteraction(
	name: string,
	options: object[] = [],
	overrides: object = {},
): Fixture {
	return base({ type: 2, data: { id: 'cmd1', name, type: 1, options, resolved: {} }, ...overrides });
}

export function autocompleteInteraction(
	name: string,
	options: object[],
	overrides: object = {},
): Fixture {
	return base({ type: 4, data: { id: 'cmd1', name, type: 1, options }, ...overrides });
}

export function userCommandInteraction(
	name: string,
	targetId = 'u2',
	overrides: object = {},
): Fixture {
	return base({
		type: 2,
		data: {
			id: 'cmd2',
			name,
			type: 2,
			target_id: targetId,
			resolved: {
				users: { [targetId]: { id: targetId, username: 'bob' } },
				members: { [targetId]: { roles: [] } },
			},
		},
		...overrides,
	});
}

export function messageCommandInteraction(
	name: string,
	targetId = 'm9',
	overrides: object = {},
): Fixture {
	return base({
		type: 2,
		data: {
			id: 'cmd3',
			name,
			type: 3,
			target_id: targetId,
			resolved: { messages: { [targetId]: { id: targetId, content: 'hello' } } },
		},
		...overrides,
	});
}
```

Créer `test/commands/payload.test.ts` :

```ts
import { describe, expect, it } from 'vitest';
import { commandPath, commandTarget, parseCommand } from '../../shared/commands/payload';
import {
	interactionEventName,
	interactionItem,
	interactionKind,
	interactionRouteKey,
} from '../../shared/interactions/payload';
import {
	autocompleteInteraction,
	buttonInteraction,
	messageCommandInteraction,
	slashInteraction,
	userCommandInteraction,
} from '../helpers/interactions';

const NESTED = [
	{
		type: 2,
		name: 'admin',
		options: [
			{
				type: 1,
				name: 'set',
				options: [
					{ type: 3, name: 'key', value: 'theme' },
					{ type: 4, name: 'level', value: 3 },
				],
			},
		],
	},
];

describe('parseCommand', () => {
	it('builds the path and flattens the options', () => {
		const parsed = parseCommand(slashInteraction('config', NESTED));
		expect(parsed).toEqual({ path: 'config admin set', options: { key: 'theme', level: 3 } });
		expect(commandPath(slashInteraction('config', NESTED))).toBe('config admin set');
	});

	it('keeps a context menu name with spaces as the path', () => {
		expect(commandPath(userCommandInteraction('Report user'))).toBe('Report user');
	});

	it('reports the focused option of an autocomplete', () => {
		const parsed = parseCommand(
			autocompleteInteraction('config', [
				{ type: 1, name: 'set', options: [{ type: 3, name: 'key', value: 'th', focused: true }] },
			]),
		);
		expect(parsed).toEqual({
			path: 'config set',
			options: { key: 'th' },
			focused: { name: 'key', value: 'th', type: 3 },
		});
	});

	it('returns undefined without command data', () => {
		expect(parseCommand({ type: 2 })).toBeUndefined();
	});
});

describe('commandTarget', () => {
	it('resolves the target user and member of a user command', () => {
		expect(commandTarget(userCommandInteraction('Report user', 'u2'))).toEqual({
			id: 'u2',
			user: { id: 'u2', username: 'bob' },
			member: { roles: [] },
			message: null,
		});
	});

	it('resolves the target message of a message command', () => {
		expect(commandTarget(messageCommandInteraction('Report message', 'm9'))).toEqual({
			id: 'm9',
			user: null,
			member: null,
			message: { id: 'm9', content: 'hello' },
		});
	});

	it('is null for a slash command', () => {
		expect(commandTarget(slashInteraction('ping'))).toBeNull();
	});
});

describe('command interactions', () => {
	it('classifies each interaction and names its event', () => {
		const cases: Array<[Record<string, unknown>, string, string]> = [
			[slashInteraction('ping'), 'command', 'slashCommand'],
			[userCommandInteraction('Report'), 'userContext', 'userCommand'],
			[messageCommandInteraction('Report'), 'messageContext', 'messageCommand'],
			[autocompleteInteraction('ping', []), 'autocomplete', 'slashCommand'],
		];
		for (const [interaction, kind, event] of cases) {
			expect(interactionKind(interaction)).toBe(kind);
			expect(interactionEventName(interaction)).toBe(event);
		}
		expect(interactionKind({ type: 2, data: { name: 'x', type: 4 } })).toBeUndefined();
	});

	it('routes components by custom id and commands by path', () => {
		expect(interactionRouteKey(buttonInteraction('vote:yes'))).toBe('vote:yes');
		expect(interactionRouteKey(slashInteraction('config', NESTED))).toBe('config admin set');
	});

	it('puts the command in the item', () => {
		const item = interactionItem('slashCommand', slashInteraction('config', NESTED), {
			params: {},
			ack: 'deferred_reply',
		});
		expect(item).toMatchObject({
			event: 'slashCommand',
			type: 'command',
			custom_id: null,
			command: { name: 'config', path: 'config admin set', id: 'cmd1', type_id: 1 },
			options: { key: 'theme', level: 3 },
			focused: null,
			target: null,
		});
	});

	it('gives context commands their target and autocomplete its focused option', () => {
		const user = interactionItem('userCommand', userCommandInteraction('Report user'), {
			params: {},
			ack: 'deferred_reply',
		});
		expect(user).toMatchObject({ type: 'userContext', target: { id: 'u2' } });
		const typing = interactionItem(
			'slashCommand',
			autocompleteInteraction('ping', [{ type: 3, name: 'q', value: 'a', focused: true }]),
			{ params: {}, ack: 'pending' },
		);
		expect(typing).toMatchObject({
			type: 'autocomplete',
			focused: { name: 'q', value: 'a', type: 3 },
			options: { q: 'a' },
		});
	});

	it('leaves command fields empty for a button', () => {
		const item = interactionItem('buttonClick', buttonInteraction('vote:yes'), {
			params: {},
			ack: 'deferred_update',
		});
		expect(item).toMatchObject({ command: null, options: {}, focused: null, target: null });
	});
});
```

Dans `test/events/catalog.test.ts`, remplacer les trois `98` par `101`.

- [ ] **Step 2: Run tests to verify they fail**

Run: `npx vitest run test/commands/payload.test.ts test/events/catalog.test.ts`
Expected: FAIL (module `shared/commands/payload` absent ; catalogue à 98).

- [ ] **Step 3: Write the implementation**

Créer `shared/commands/payload.ts` :

```ts
import { ApplicationCommandOptionType } from 'discord.js';
import { getObject, getString, objects, type JsonObject } from '../events/json';

export interface ParsedCommand {
	/** Command name followed by its group and subcommand: `config admin set`. */
	path: string;
	/** Option values by name; subcommand and group names only appear in the path. */
	options: JsonObject;
	focused?: { name: string; value: string; type: number };
}

export function parseCommand(interaction: JsonObject): ParsedCommand | undefined {
	const data = getObject(interaction, 'data');
	const name = getString(data, 'name');
	if (data === undefined || name === undefined) {
		return undefined;
	}
	const segments = [name];
	const options: JsonObject = {};
	let focused: ParsedCommand['focused'];
	const visit = (list: unknown): void => {
		for (const option of objects(list)) {
			const optionName = getString(option, 'name');
			if (optionName === undefined) {
				continue;
			}
			if (
				option.type === ApplicationCommandOptionType.Subcommand ||
				option.type === ApplicationCommandOptionType.SubcommandGroup
			) {
				segments.push(optionName);
				visit(option.options);
				continue;
			}
			options[optionName] = option.value;
			if (option.focused === true) {
				focused = {
					name: optionName,
					value: option.value === undefined ? '' : String(option.value),
					type: Number(option.type),
				};
			}
		}
	};
	visit(data.options);
	return { path: segments.join(' '), options, ...(focused ? { focused } : {}) };
}

export function commandPath(interaction: JsonObject): string | undefined {
	return parseCommand(interaction)?.path;
}

/** The user, member or message a context menu command was used on; null for slash commands. */
export function commandTarget(interaction: JsonObject): JsonObject | null {
	const data = getObject(interaction, 'data');
	const id = getString(data, 'target_id');
	if (id === undefined) {
		return null;
	}
	const resolved = getObject(data, 'resolved');
	return {
		id,
		user: getObject(getObject(resolved, 'users'), id) ?? null,
		member: getObject(getObject(resolved, 'members'), id) ?? null,
		message: getObject(getObject(resolved, 'messages'), id) ?? null,
	};
}
```

Modifier `shared/interactions/payload.ts` — remplacer l'en-tête (imports jusqu'à `interactionEventName` inclus) par :

```ts
import { ApplicationCommandType, ComponentType, InteractionType } from 'discord.js';
import { commandPath, commandTarget, parseCommand } from '../commands/payload';
import { getObject, getString, objects, strings, type JsonObject } from '../events/json';

export const COMPONENT_EVENTS = ['buttonClick', 'selectMenu', 'modalSubmit'] as const;
export const COMMAND_EVENTS = ['slashCommand', 'userCommand', 'messageCommand'] as const;
export const INTERACTION_EVENTS = [...COMPONENT_EVENTS, ...COMMAND_EVENTS] as const;

export type InteractionEventName = (typeof INTERACTION_EVENTS)[number];

const EVENT_NAMES: ReadonlySet<string> = new Set(INTERACTION_EVENTS);
const COMMAND_EVENT_NAMES: ReadonlySet<string> = new Set(COMMAND_EVENTS);

export function isInteractionEvent(name: string): name is InteractionEventName {
	return EVENT_NAMES.has(name);
}

export function isCommandEvent(name: string): boolean {
	return COMMAND_EVENT_NAMES.has(name);
}

export type InteractionKind =
	| 'button'
	| 'stringSelect'
	| 'userSelect'
	| 'roleSelect'
	| 'mentionableSelect'
	| 'channelSelect'
	| 'modal'
	| 'command'
	| 'userContext'
	| 'messageContext'
	| 'autocomplete';

const SELECT_KINDS: Readonly<Partial<Record<number, InteractionKind>>> = {
	[ComponentType.StringSelect]: 'stringSelect',
	[ComponentType.UserSelect]: 'userSelect',
	[ComponentType.RoleSelect]: 'roleSelect',
	[ComponentType.MentionableSelect]: 'mentionableSelect',
	[ComponentType.ChannelSelect]: 'channelSelect',
};

export function isCommandKind(kind: InteractionKind): boolean {
	return (
		kind === 'command' ||
		kind === 'userContext' ||
		kind === 'messageContext' ||
		kind === 'autocomplete'
	);
}

export function isComponentKind(kind: InteractionKind | undefined): boolean {
	return kind !== undefined && !isCommandKind(kind);
}

/** Kind of an interaction; undefined for pings and command types the package does not handle. */
export function interactionKind(interaction: JsonObject): InteractionKind | undefined {
	if (interaction.type === InteractionType.ModalSubmit) {
		return 'modal';
	}
	if (interaction.type === InteractionType.ApplicationCommandAutocomplete) {
		return 'autocomplete';
	}
	if (interaction.type === InteractionType.ApplicationCommand) {
		const commandType = getObject(interaction, 'data')?.type;
		if (commandType === ApplicationCommandType.User) {
			return 'userContext';
		}
		if (commandType === ApplicationCommandType.Message) {
			return 'messageContext';
		}
		return commandType === undefined || commandType === ApplicationCommandType.ChatInput
			? 'command'
			: undefined;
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

const COMMAND_EVENT_OF: Readonly<Record<string, InteractionEventName>> = {
	command: 'slashCommand',
	autocomplete: 'slashCommand',
	userContext: 'userCommand',
	messageContext: 'messageCommand',
};

export function interactionEventName(interaction: JsonObject): InteractionEventName | undefined {
	const kind = interactionKind(interaction);
	if (kind === undefined) {
		return undefined;
	}
	if (isCommandKind(kind)) {
		return COMMAND_EVENT_OF[kind];
	}
	if (kind === 'button') {
		return 'buttonClick';
	}
	return kind === 'modal' ? 'modalSubmit' : 'selectMenu';
}

/** What a trigger rule matches on: the custom ID of a component, the path of a command. */
export function interactionRouteKey(interaction: JsonObject): string | undefined {
	const kind = interactionKind(interaction);
	if (kind !== undefined && isCommandKind(kind)) {
		return commandPath(interaction);
	}
	return interactionCustomId(interaction);
}
```

Garder `interactionCustomId`, `flattenModalFields` inchangés. Dans `interactionItem`, après `const kind = interactionKind(interaction);` ajouter `const parsed = kind !== undefined && isCommandKind(kind) ? parseCommand(interaction) : undefined;` et, dans l'objet retourné, après `custom_id` :

```ts
		command:
			parsed === undefined
				? null
				: {
						name: getString(data, 'name') ?? null,
						path: parsed.path,
						id: getString(data, 'id') ?? null,
						type_id: typeof data.type === 'number' ? data.type : 1,
					},
		options: parsed?.options ?? {},
		focused: parsed?.focused ?? null,
		target: kind === 'userContext' || kind === 'messageContext' ? commandTarget(interaction) : null,
```

Dans `shared/events/catalog.ts`, après l'événement `modalSubmit` (avant `// Raw`) :

```ts
	event(
		'slashCommand',
		'Command: Slash',
		'A user used a slash command of the bot, or is typing an autocomplete option of it',
		[G.InteractionCreate],
		[],
		INTERACTION_FILTERS,
	),
	event(
		'userCommand',
		'Command: User Context',
		'A user used a user context menu command of the bot',
		[G.InteractionCreate],
		[],
		INTERACTION_FILTERS,
	),
	event(
		'messageCommand',
		'Command: Message Context',
		'A user used a message context menu command of the bot',
		[G.InteractionCreate],
		[],
		INTERACTION_FILTERS,
	),
```

Dans `shared/events/handlers/interactions.ts`, remplacer le commentaire par `/** Component, modal, command and autocomplete interactions; other types stay raw-only. */`.

- [ ] **Step 4: Run tests to verify they pass, then fix fallout**

Run: `npx vitest run test/commands test/events test/interactions test/trigger`
Expected: PASS. Si des tests existants échouent parce qu'ils attendaient qu'une interaction de commande ne produise **aucun** événement ou que l'item n'ait pas les clés `command`/`options`/`focused`/`target` (ex. `toEqual` sur l'item complet, test du pipeline sur `INTERACTION_CREATE` de type 2), adapter leurs attentes à la nouvelle spec (les commandes produisent maintenant un événement ; l'item a toujours ces quatre clés).

- [ ] **Step 5: Commit**

```bash
npm run lint && npx tsc --noEmit
git add shared test
git commit -m "feat: add command interaction events, kinds and payload parsing"
```

---

### Task 3: Aides d'autocomplete, réponse type 8 et état d'ACK

**Files:**
- Create: `shared/commands/autocomplete.ts`
- Modify: `shared/interactions/respond.ts`, `shared/interactions/store.ts`
- Test: `test/commands/autocomplete.test.ts`, `test/interactions/respond.test.ts` (compléter)

**Interfaces:**
- Consumes: `Choice` (`shared/commands/definition`), `DiscordInputError`.
- Produces :
  - `filterSuggestions(suggestions: readonly Choice[], typed: string): Choice[]` (≤ 25, début d'abord, puis contient, insensible à la casse, textes coupés à 100)
  - `normalizeChoices(raw: unknown): Choice[]` (chaîne JSON, tableau de chaînes / nombres / `{ name, value }` ; au plus 25)
  - `autocompleteResponse(choices: readonly Choice[]): JsonObject` (type 8)
  - `AckState` + `'autocompleted'`

- [ ] **Step 1: Write the failing tests**

Créer `test/commands/autocomplete.test.ts` :

```ts
import { describe, expect, it } from 'vitest';
import { filterSuggestions, normalizeChoices } from '../../shared/commands/autocomplete';
import { autocompleteResponse } from '../../shared/interactions/respond';

const THEMES = [
	{ name: 'Dark', value: 'dark' },
	{ name: 'Light', value: 'light' },
	{ name: 'Midnight dark', value: 'midnight' },
];

describe('filterSuggestions', () => {
	it('lists everything for an empty input', () => {
		expect(filterSuggestions(THEMES, '')).toEqual(THEMES);
	});

	it('puts names starting with the input first, then names containing it, ignoring case', () => {
		expect(filterSuggestions(THEMES, 'DARK')).toEqual([
			{ name: 'Dark', value: 'dark' },
			{ name: 'Midnight dark', value: 'midnight' },
		]);
	});

	it('returns nothing when nothing matches and caps the list at 25', () => {
		expect(filterSuggestions(THEMES, 'zzz')).toEqual([]);
		const many = Array.from({ length: 40 }, (_, index) => ({ name: `n${index}`, value: `v${index}` }));
		expect(filterSuggestions(many, 'n')).toHaveLength(25);
	});

	it('cuts names and string values to 100 characters', () => {
		const [choice] = filterSuggestions([{ name: 'x'.repeat(150), value: 'y'.repeat(150) }], '');
		expect(choice.name).toHaveLength(100);
		expect(String(choice.value)).toHaveLength(100);
	});
});

describe('normalizeChoices', () => {
	it('accepts strings, numbers and name/value pairs, from an array or a JSON string', () => {
		expect(normalizeChoices(['a', 2, { name: 'B', value: 'b' }])).toEqual([
			{ name: 'a', value: 'a' },
			{ name: '2', value: 2 },
			{ name: 'B', value: 'b' },
		]);
		expect(normalizeChoices('["x"]')).toEqual([{ name: 'x', value: 'x' }]);
	});

	it('uses the value as name when the name is missing and keeps at most 25', () => {
		expect(normalizeChoices([{ value: 'k' }])).toEqual([{ name: 'k', value: 'k' }]);
		expect(normalizeChoices(Array.from({ length: 30 }, (_, index) => `c${index}`))).toHaveLength(25);
	});

	it('rejects anything else with a clear message', () => {
		expect(() => normalizeChoices('{}')).toThrow(/array/);
		expect(() => normalizeChoices([{ name: 'a', value: {} }])).toThrow(/string or a number/);
		expect(() => normalizeChoices('{oops')).toThrow(/Choices/);
	});
});

describe('autocompleteResponse', () => {
	it('is an autocomplete result (type 8)', () => {
		expect(autocompleteResponse([{ name: 'A', value: 'a' }])).toEqual({
			type: 8,
			data: { choices: [{ name: 'A', value: 'a' }] },
		});
	});
});
```

- [ ] **Step 2: Run test to verify it fails**

Run: `npx vitest run test/commands/autocomplete.test.ts`
Expected: FAIL — module absent.

- [ ] **Step 3: Write the implementation**

Créer `shared/commands/autocomplete.ts` :

```ts
import { DiscordInputError } from '../api/errors';
import { isJsonObject } from '../events/json';
import { parseJsonValue, type Choice } from './definition';

const MAX_CHOICES = 25;
const MAX_TEXT = 100;

function clip(choice: Choice): Choice {
	return {
		name: choice.name.slice(0, MAX_TEXT),
		value: typeof choice.value === 'string' ? choice.value.slice(0, MAX_TEXT) : choice.value,
	};
}

/** Static suggestions matching what the user typed: names starting with it first, then containing it. */
export function filterSuggestions(suggestions: readonly Choice[], typed: string): Choice[] {
	const needle = typed.trim().toLowerCase();
	if (needle === '') {
		return suggestions.slice(0, MAX_CHOICES).map(clip);
	}
	const starting: Choice[] = [];
	const containing: Choice[] = [];
	for (const suggestion of suggestions) {
		const name = suggestion.name.toLowerCase();
		if (name.startsWith(needle)) {
			starting.push(suggestion);
		} else if (name.includes(needle)) {
			containing.push(suggestion);
		}
	}
	return [...starting, ...containing].slice(0, MAX_CHOICES).map(clip);
}

function toChoice(entry: unknown, index: number): Choice {
	const where = `Choices: item ${index + 1}`;
	const source = isJsonObject(entry) ? entry : { value: entry };
	const value = source.value ?? source.name;
	if (typeof value !== 'string' && typeof value !== 'number') {
		throw new DiscordInputError(`${where} needs a value that is a string or a number`);
	}
	const name = source.name === undefined ? String(value) : String(source.name);
	if (name === '') {
		throw new DiscordInputError(`${where} has an empty name`);
	}
	return { name, value };
}

/** Choices given to an Autocomplete Choices answer; the first 25 are kept. */
export function normalizeChoices(raw: unknown): Choice[] {
	const parsed = parseJsonValue(raw, 'Choices');
	if (!Array.isArray(parsed)) {
		throw new DiscordInputError(
			'Choices must be an array',
			'Give strings, numbers or { "name": …, "value": … } pairs',
		);
	}
	return parsed.slice(0, MAX_CHOICES).map(toChoice);
}
```

Dans `shared/interactions/respond.ts`, ajouter l'import `import type { Choice } from '../commands/definition';` et, après `modalResponse` :

```ts
export function autocompleteResponse(choices: readonly Choice[]): JsonObject {
	return {
		type: InteractionResponseType.ApplicationCommandAutocompleteResult,
		data: { choices: [...choices] },
	};
}
```

Dans `shared/interactions/store.ts`, ajouter `| 'autocompleted'` au type `AckState` (avant `| 'failed'`).

- [ ] **Step 4: Run tests to verify they pass**

Run: `npx vitest run test/commands test/interactions`
Expected: PASS.

- [ ] **Step 5: Commit**

```bash
npm run lint && npx tsc --noEmit
git add shared test
git commit -m "feat: add autocomplete filtering, choices and response"
```

---

### Task 4: Le routeur traite les commandes et l'autocomplete

**Files:**
- Modify: `shared/interactions/router.ts`
- Test: `test/interactions/commands.test.ts` (créer)

**Interfaces:**
- Consumes: `interactionKind`, `interactionRouteKey`, `isCommandKind`, `isComponentKind`, `InteractionKind` (`shared/interactions/payload`), `autocompleteResponse` (Task 3), `AutocompleteChoice` = `Choice`.
- Produces :
  - `InteractionClaim.match(key: string, kind: InteractionKind): RouteMatch | undefined`
  - `InteractionClaim.ackFor(match: RouteMatch, interaction: JsonObject): AckPlan`
  - `AckPlan` + `{ type: 'autocomplete'; choices: Choice[] }` + `{ type: 'autocompleteWorkflow'; afterMs: number }`
  - Les claims existants (`createClaim`, fakes de test) restent compatibles : un paramètre en plus ignoré.

- [ ] **Step 1: Write the failing test**

Créer `test/interactions/commands.test.ts` :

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
import { InteractionStateStore } from '../../shared/interactions/store';
import { FakeRest } from '../helpers/fakeRest';
import {
	autocompleteInteraction,
	CODE,
	slashInteraction,
	userCommandInteraction,
} from '../helpers/interactions';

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
const CHOICES = [{ name: 'Dark', value: 'dark' }];

function event(interaction: JsonObject, name = 'slashCommand'): NormalizedEvent {
	return { name, gatewayType: 'INTERACTION_CREATE', data: interaction, source: interaction };
}

interface ClaimOptions {
	name: string;
	ack?: AckPlan;
	autocomplete?: AckPlan;
	allowed?: boolean;
	notAllowedReply?: string;
}

function claim(options: ClaimOptions) {
	const delivered: InteractionDelivery[] = [];
	const value: InteractionClaim = {
		testMode: false,
		inScope: () => true,
		match: (key, kind) =>
			key === options.name || key.startsWith(`${options.name} `)
				? { output: kind === 'autocomplete' ? 1 : 0, rank: 1, params: {}, ack: 'default' }
				: undefined,
		allowed: () => options.allowed ?? true,
		notAllowedReply: options.notAllowedReply,
		ackFor: (_match, interaction) =>
			interaction.type === 4
				? (options.autocomplete ?? { type: 'autocomplete', choices: CHOICES })
				: (options.ack ?? { type: 'deferReply', ephemeral: false }),
		deliver: (delivery) => {
			delivered.push(delivery);
		},
	};
	return { value, delivered };
}

function setup() {
	const rest = new FakeRest();
	const store = new InteractionStateStore();
	const logger = { debug: vi.fn(), info: vi.fn(), warn: vi.fn(), error: vi.fn() };
	const router = new InteractionRouter(rest as never, store, logger, vi.fn());
	return { rest, store, logger, router };
}

beforeEach(() => {
	vi.useFakeTimers();
});

afterEach(() => {
	vi.useRealTimers();
});

describe('InteractionRouter commands', () => {
	it('gives a command to the trigger of its name and defers the reply', async () => {
		const { router, rest } = setup();
		const mine = claim({ name: 'config' });
		const other = claim({ name: 'ping' });
		const interaction = slashInteraction('config', [
			{ type: 1, name: 'set', options: [{ type: 3, name: 'key', value: 'theme' }] },
		]);
		await router.route(event(interaction), CONTEXT, [
			{ id: 1, claim: other.value },
			{ id: 2, claim: mine.value },
		]);
		expect(other.delivered).toHaveLength(0);
		expect(mine.delivered).toMatchObject([{ output: 0, ack: 'deferred_reply' }]);
		expect(rest.calls).toEqual([{ method: 'POST', route: CALLBACK, body: { type: 5 } }]);
	});

	it('ignores a command no trigger claims', async () => {
		const { router, rest, logger } = setup();
		const other = claim({ name: 'ping' });
		await router.route(event(slashInteraction('config')), CONTEXT, [{ id: 1, claim: other.value }]);
		expect(other.delivered).toHaveLength(0);
		expect(rest.calls).toEqual([]);
		expect(logger.debug).toHaveBeenCalled();
	});

	it('turns a defer update on a command into a silent deferred reply', async () => {
		const { router, rest } = setup();
		const mine = claim({ name: 'ping', ack: { type: 'deferUpdate' } });
		await router.route(event(slashInteraction('ping')), CONTEXT, [{ id: 1, claim: mine.value }]);
		expect(rest.calls).toEqual([
			{ method: 'POST', route: CALLBACK, body: { type: 5, data: { flags: 64 } } },
		]);
		expect(mine.delivered[0].ack).toBe('deferred_reply');
	});

	it('shows a modal from a context menu command', async () => {
		const { router, rest } = setup();
		const modal = { custom_id: 'report', title: 'Report', components: [] };
		const mine = claim({ name: 'Report user', ack: { type: 'modal', modal } });
		await router.route(event(userCommandInteraction('Report user'), 'userCommand'), CONTEXT, [
			{ id: 1, claim: mine.value },
		]);
		expect(rest.calls).toEqual([{ method: 'POST', route: CALLBACK, body: { type: 9, data: modal } }]);
		expect(mine.delivered[0].ack).toBe('modal');
	});
});

describe('InteractionRouter autocomplete', () => {
	const typing = autocompleteInteraction('ping', [{ type: 3, name: 'q', value: 'da', focused: true }]);

	it('answers static choices at once and starts no workflow', async () => {
		const { router, rest } = setup();
		const mine = claim({ name: 'ping' });
		await router.route(event(typing), CONTEXT, [{ id: 1, claim: mine.value }]);
		expect(rest.calls).toEqual([
			{ method: 'POST', route: CALLBACK, body: { type: 8, data: { choices: CHOICES } } },
		]);
		expect(mine.delivered).toHaveLength(0);
	});

	it('delivers to the autocomplete output and sends an empty list when the workflow is late', async () => {
		const { router, rest } = setup();
		const mine = claim({ name: 'ping', autocomplete: { type: 'autocompleteWorkflow', afterMs: 2500 } });
		await router.route(event(typing), CONTEXT, [{ id: 1, claim: mine.value }]);
		expect(mine.delivered).toMatchObject([{ output: 1, ack: 'pending' }]);
		expect(rest.calls).toEqual([]);
		await vi.advanceTimersByTimeAsync(2500);
		expect(rest.calls).toEqual([
			{ method: 'POST', route: CALLBACK, body: { type: 8, data: { choices: [] } } },
		]);
	});

	it('sends nothing when the workflow answered before the delay', async () => {
		const { router, rest, store } = setup();
		const mine = claim({ name: 'ping', autocomplete: { type: 'autocompleteWorkflow', afterMs: 2500 } });
		await router.route(event(typing), CONTEXT, [{ id: 1, claim: mine.value }]);
		expect(store.tryAcknowledge('i1', 'autocompleted')).toBe(true);
		await vi.advanceTimersByTimeAsync(2500);
		expect(rest.calls).toEqual([]);
	});

	it('answers an empty list, never the not-allowed message, to an excluded user', async () => {
		const { router, rest } = setup();
		const mine = claim({ name: 'ping', allowed: false, notAllowedReply: 'Not for you' });
		await router.route(event(typing), CONTEXT, [{ id: 1, claim: mine.value }]);
		expect(rest.calls).toEqual([
			{ method: 'POST', route: CALLBACK, body: { type: 8, data: { choices: [] } } },
		]);
		expect(mine.delivered).toHaveLength(0);
	});

	it('still sends the not-allowed message to an excluded command user', async () => {
		const { router, rest } = setup();
		const mine = claim({ name: 'ping', allowed: false, notAllowedReply: 'Not for you' });
		await router.route(event(slashInteraction('ping')), CONTEXT, [{ id: 1, claim: mine.value }]);
		expect(rest.calls).toMatchObject([
			{ body: { type: 4, data: { content: 'Not for you', flags: 64 } } },
		]);
	});
});
```

- [ ] **Step 2: Run test to verify it fails**

Run: `npx vitest run test/interactions/commands.test.ts`
Expected: FAIL (le routeur lit encore `custom_id`, `ackFor` ne reçoit pas l'interaction, plans inconnus).

- [ ] **Step 3: Write the implementation**

Dans `shared/interactions/router.ts` :

1. Imports : remplacer `import { interactionCustomId, interactionKind } from './payload';` par
   `import { interactionKind, interactionRouteKey, isCommandKind, isComponentKind, type InteractionKind } from './payload';`
   et ajouter `autocompleteResponse` à l'import de `./respond`, plus `import type { Choice } from '../commands/definition';`.
2. Ajouter à `AckPlan` (après la variante `workflow`) :

```ts
	| { type: 'autocomplete'; choices: Choice[] }
	| { type: 'autocompleteWorkflow'; afterMs: number };
```

3. Dans `InteractionClaim`, remplacer les signatures de `match` et `ackFor` :

```ts
	/** `key` is the custom ID of a component or the path of a command (`config set`). */
	match(key: string, kind: InteractionKind): RouteMatch | undefined;
```
```ts
	/** Acknowledgement sent to Discord before the workflow runs. */
	ackFor(match: RouteMatch, interaction: JsonObject): AckPlan;
```

4. Remplacer la méthode `route()` par :

```ts
	async route(
		event: NormalizedEvent,
		context: FilterContext,
		candidates: readonly ClaimCandidate[],
	): Promise<void> {
		const interaction = event.data;
		const kind = interactionKind(interaction);
		const key = interactionRouteKey(interaction) ?? '';
		if (isComponentKind(kind) && key.startsWith(RESERVED_PREFIX)) {
			if (this.reserved) {
				await this.reserved(interaction, key);
			} else {
				this.logger.debug('Ignoring a Send and Wait interaction without handler', { customId: key });
			}
			return;
		}
		if (kind === undefined) {
			this.logger.debug('Ignoring an interaction of an unsupported type', { event: event.name });
			return;
		}
		const owner = this.elect(key, kind, context, candidates);
		if (owner === undefined) {
			this.logger.debug('No Discord Bot Trigger claimed this interaction', {
				customId: key,
				event: event.name,
			});
			return;
		}
		const record = this.remember(interaction);
		if (record === undefined) {
			return;
		}
		if (!owner.claim.allowed(context)) {
			if (kind === 'autocomplete') {
				// Discord only accepts a list of choices as the answer to an autocomplete.
				await this.answer(record, 'autocompleted', autocompleteResponse([]));
			} else if (owner.claim.notAllowedReply) {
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
		const ack = await this.acknowledge(
			record,
			owner.claim.ackFor(owner.match, interaction),
			interaction,
		);
		if (kind === 'autocomplete' && ack === 'autocompleted') {
			// Static choices were answered: there is nothing for a workflow to do.
			return;
		}
		owner.claim.deliver({
			event,
			context,
			output: owner.match.output,
			params: owner.match.params,
			ack,
		});
	}
```

5. Remplacer la signature de `elect` et son appel à `match` :

```ts
	private elect(
		key: string,
		kind: InteractionKind,
		context: FilterContext,
		candidates: readonly ClaimCandidate[],
	): Owner | undefined {
		const owners: Owner[] = [];
		for (const { id, claim } of candidates) {
			if (!claim.inScope(context)) {
				continue;
			}
			const match = claim.match(key, kind);
			if (match !== undefined) {
				owners.push({ id, claim, match });
			}
		}
```
(le reste de la méthode est inchangé, mais `warnOverlap(first.id, second.id, key)`.)

6. Dans `acknowledge`, remplacer le `case 'deferUpdate'` et ajouter deux cas avant `case 'workflow'` :

```ts
			case 'deferUpdate':
				// A modal opened from a command and a command itself have no message to update.
				return (record.kind === 'modal' && !isJsonObject(interaction.message)) ||
					isCommandKind(record.kind)
					? await this.answer(record, 'deferred_reply', deferReplyResponse(true))
					: await this.answer(record, 'deferred_update', deferUpdateResponse());
			case 'autocomplete':
				return await this.answer(record, 'autocompleted', autocompleteResponse(plan.choices));
			case 'autocompleteWorkflow': {
				const timer = setTimeout(() => {
					this.timers.delete(timer);
					void this.answer(record, 'autocompleted', autocompleteResponse([]));
				}, plan.afterMs);
				timer.unref();
				this.timers.add(timer);
				return 'pending';
			}
```

- [ ] **Step 4: Run tests to verify they pass**

Run: `npx vitest run test/interactions test/connection test/trigger test/sendAndWait`
Expected: PASS (les fakes de claim existants restent valides : `match`/`ackFor` ignorent les paramètres en plus).

- [ ] **Step 5: Commit**

```bash
npm run lint && npx tsc --noEmit
git add shared test
git commit -m "feat: route commands by path and answer autocomplete in the interaction router"
```

---

### Task 5: Registrar de commandes

**Files:**
- Create: `shared/commands/register.ts`
- Test: `test/commands/register.test.ts`

**Interfaces:**
- Consumes: `RestLike` (`shared/connection/client`), `sameDefinition` (Task 1), `getString`, `isJsonObject`, `objects`, `JsonObject`, `Routes`.
- Produces :
  - `interface RegisteredCommand { applicationId: string; guildId?: string; id: string; created: boolean }` (`created` : un POST a eu lieu)
  - `currentApplicationId(rest: RestLike): Promise<string>`
  - `registerCommand(rest: RestLike, body: JsonObject, guildIds: readonly string[]): Promise<RegisteredCommand[]>` (`guildIds` vide = global)
  - `unregisterCommands(rest: RestLike, commands: readonly RegisteredCommand[]): Promise<void>`
  - `commandKeys(tokenKey: string, body: JsonObject, guildIds: readonly string[]): string[]`
  - `claimCommand(keys: readonly string[]): { duplicate: boolean; release(): void }`

- [ ] **Step 1: Write the failing test**

Créer `test/commands/register.test.ts` :

```ts
import { describe, expect, it } from 'vitest';
import { buildCommand, type CommandInput } from '../../shared/commands/definition';
import {
	claimCommand,
	commandKeys,
	registerCommand,
	unregisterCommands,
} from '../../shared/commands/register';
import { FakeRest } from '../helpers/fakeRest';

const input = (overrides: Partial<CommandInput> = {}): CommandInput => ({
	kind: 'slash',
	name: 'ping',
	description: 'Ping',
	options: [],
	contexts: [],
	integrationTypes: [],
	nsfw: false,
	...overrides,
});

const body = buildCommand(input()).body;

function rest(live: unknown[] = []) {
	return new FakeRest()
		.respond('GET', '/applications/@me', { id: 'app' })
		.respond('GET', '/applications/app/commands', live)
		.respond('POST', '/applications/app/commands', { id: 'new1' });
}

describe('registerCommand', () => {
	it('creates a missing global command', async () => {
		const fake = rest();
		const result = await registerCommand(fake as never, body, []);
		expect(result).toEqual([{ applicationId: 'app', id: 'new1', created: true }]);
		expect(fake.calls.filter((call) => call.method === 'POST')).toEqual([
			{ method: 'POST', route: '/applications/app/commands', body },
		]);
	});

	it('does not touch a command that already matches', async () => {
		const live = {
			id: 'old1',
			application_id: 'app',
			version: '9',
			type: 1,
			name: 'ping',
			description: 'Ping',
			nsfw: false,
			contexts: [0, 1, 2],
			default_member_permissions: null,
		};
		const fake = rest([live]);
		const result = await registerCommand(fake as never, body, []);
		expect(result).toEqual([{ applicationId: 'app', id: 'old1', created: false }]);
		expect(fake.calls.some((call) => call.method === 'POST')).toBe(false);
	});

	it('posts again when the definition changed', async () => {
		const live = { id: 'old1', type: 1, name: 'ping', description: 'Old description' };
		const fake = rest([live]);
		await registerCommand(fake as never, body, []);
		expect(fake.calls.filter((call) => call.method === 'POST')).toHaveLength(1);
	});

	it('matches by name and type: a user command named like a slash command is another command', async () => {
		const live = { id: 'ctx1', type: 2, name: 'ping' };
		const fake = rest([live]);
		const result = await registerCommand(fake as never, body, []);
		expect(result[0]).toMatchObject({ id: 'new1', created: true });
	});

	it('registers in every listed server', async () => {
		const fake = new FakeRest()
			.respond('GET', '/applications/@me', { id: 'app' })
			.respond('GET', /\/applications\/app\/guilds\/\d+\/commands/, [])
			.respond('POST', /\/applications\/app\/guilds\/\d+\/commands/, { id: 'g-cmd' });
		const result = await registerCommand(fake as never, body, ['111', '222']);
		expect(result.map((entry) => entry.guildId)).toEqual(['111', '222']);
		expect(fake.calls.filter((call) => call.method === 'POST').map((call) => call.route)).toEqual([
			'/applications/app/guilds/111/commands',
			'/applications/app/guilds/222/commands',
		]);
	});

	it('fails when Discord does not give the application', async () => {
		const fake = new FakeRest().respond('GET', '/applications/@me', {});
		await expect(registerCommand(fake as never, body, [])).rejects.toThrow(/application ID/);
	});

	it('lets Discord errors reach the caller', async () => {
		const fake = rest().respond('POST', '/applications/app/commands', new Error('boom'));
		await expect(registerCommand(fake as never, body, [])).rejects.toThrow('boom');
	});
});

describe('unregisterCommands', () => {
	it('deletes each registered command in its scope', async () => {
		const fake = new FakeRest();
		await unregisterCommands(fake as never, [
			{ applicationId: 'app', id: 'c1', created: true },
			{ applicationId: 'app', guildId: '111', id: 'c2', created: false },
		]);
		expect(fake.calls).toEqual([
			{ method: 'DELETE', route: '/applications/app/commands/c1' },
			{ method: 'DELETE', route: '/applications/app/guilds/111/commands/c2' },
		]);
	});
});

describe('claimCommand', () => {
	it('warns when the same command is claimed twice and frees it on release', () => {
		const keys = commandKeys('token-1', body, []);
		const first = claimCommand(keys);
		const second = claimCommand(keys);
		expect(first.duplicate).toBe(false);
		expect(second.duplicate).toBe(true);
		first.release();
		second.release();
		second.release();
		expect(claimCommand(keys).duplicate).toBe(false);
	});

	it('tells scopes and types apart', () => {
		const global = claimCommand(commandKeys('t', body, []));
		const guild = claimCommand(commandKeys('t', body, ['111']));
		const userCommand = claimCommand(
			commandKeys('t', buildCommand(input({ kind: 'user', name: 'ping' })).body, []),
		);
		expect([global.duplicate, guild.duplicate, userCommand.duplicate]).toEqual([false, false, false]);
		for (const claim of [global, guild, userCommand]) claim.release();
	});
});
```

- [ ] **Step 2: Run test to verify it fails**

Run: `npx vitest run test/commands/register.test.ts`
Expected: FAIL — module absent.

- [ ] **Step 3: Write the implementation**

Créer `shared/commands/register.ts` :

```ts
import { Routes } from 'discord.js';
import { DiscordInputError } from '../api/errors';
import type { RestLike } from '../connection/client';
import { getString, isJsonObject, objects, type JsonObject } from '../events/json';
import { sameDefinition } from './definition';

export interface RegisteredCommand {
	applicationId: string;
	/** Absent for a global command. */
	guildId?: string;
	id: string;
	/** Whether a POST was needed (the command was missing or different). */
	created: boolean;
}

export async function currentApplicationId(rest: RestLike): Promise<string> {
	const application = await rest.get(Routes.currentApplication());
	const id = isJsonObject(application) ? getString(application, 'id') : undefined;
	if (id === undefined) {
		throw new DiscordInputError('Could not read the application ID of the bot');
	}
	return id;
}

function commandsRoute(applicationId: string, guildId?: string): `/${string}` {
	return guildId === undefined
		? Routes.applicationCommands(applicationId)
		: Routes.applicationGuildCommands(applicationId, guildId);
}

function typeOf(command: JsonObject): number {
	return typeof command.type === 'number' ? command.type : 1;
}

async function registerIn(
	rest: RestLike,
	applicationId: string,
	body: JsonObject,
	guildId?: string,
): Promise<RegisteredCommand> {
	const route = commandsRoute(applicationId, guildId);
	const existing = objects(await rest.get(route)).find(
		(command) => command.name === body.name && typeOf(command) === typeOf(body),
	);
	const scope = guildId === undefined ? {} : { guildId };
	const existingId = existing === undefined ? undefined : getString(existing, 'id');
	if (existing !== undefined && existingId !== undefined && sameDefinition(body, existing)) {
		return { applicationId, ...scope, id: existingId, created: false };
	}
	const saved = await rest.post(route, { body });
	const id = isJsonObject(saved) ? getString(saved, 'id') : undefined;
	if (id === undefined) {
		throw new DiscordInputError('Discord did not return the ID of the registered command');
	}
	return { applicationId, ...scope, id, created: true };
}

/** Makes the command exist with this definition: one POST per scope, only when it changed. */
export async function registerCommand(
	rest: RestLike,
	body: JsonObject,
	guildIds: readonly string[],
): Promise<RegisteredCommand[]> {
	const applicationId = await currentApplicationId(rest);
	if (guildIds.length === 0) {
		return [await registerIn(rest, applicationId, body)];
	}
	const registered: RegisteredCommand[] = [];
	for (const guildId of guildIds) {
		registered.push(await registerIn(rest, applicationId, body, guildId));
	}
	return registered;
}

export async function unregisterCommands(
	rest: RestLike,
	commands: readonly RegisteredCommand[],
): Promise<void> {
	for (const command of commands) {
		await rest.delete(
			command.guildId === undefined
				? Routes.applicationCommand(command.applicationId, command.id)
				: Routes.applicationGuildCommand(command.applicationId, command.guildId, command.id),
		);
	}
}

/** One key per scope and command type and name, to spot two triggers registering the same one. */
export function commandKeys(
	tokenKey: string,
	body: JsonObject,
	guildIds: readonly string[],
): string[] {
	const scopes = guildIds.length === 0 ? ['global'] : [...guildIds];
	return scopes.map((scope) => `${tokenKey}|${scope}|${typeOf(body)}|${String(body.name)}`);
}

const claimed = new Map<string, number>();

/** Counts the active triggers registering each command; `duplicate` when another one already does. */
export function claimCommand(keys: readonly string[]): { duplicate: boolean; release(): void } {
	const duplicate = keys.some((key) => (claimed.get(key) ?? 0) > 0);
	for (const key of keys) {
		claimed.set(key, (claimed.get(key) ?? 0) + 1);
	}
	let released = false;
	return {
		duplicate,
		release: () => {
			if (released) {
				return;
			}
			released = true;
			for (const key of keys) {
				const left = (claimed.get(key) ?? 1) - 1;
				if (left <= 0) {
					claimed.delete(key);
				} else {
					claimed.set(key, left);
				}
			}
		},
	};
}
```

- [ ] **Step 4: Run test to verify it passes**

Run: `npx vitest run test/commands/register.test.ts`
Expected: PASS.

- [ ] **Step 5: Commit**

```bash
npm run lint && npx tsc --noEmit
git add shared/commands/register.ts test/commands/register.test.ts
git commit -m "feat: register commands only when their definition changed"
```

---

### Task 6: Propriétés n8n et lecture de la définition (partagées)

**Files:**
- Create: `shared/commands/description.ts`, `shared/commands/read.ts`
- Test: `test/commands/read.test.ts`, `test/commands/description.test.ts`

**Interfaces:**
- Consumes: `CommandInput`, `OptionInput`, `Choice`, `FlatOptionKind`, `CommandKind` (Task 1), `ParameterSource`, `records`, `record`, `text`, `integer`, `flag` (`shared/builders/params`), `parseJsonValue`.
- Produces :
  - `interface CommandShow { name: IDisplayOptions['show']; definition: IDisplayOptions['show']; slash: IDisplayOptions['show'] }`
  - `commandProperties(show: CommandShow): INodeProperties[]` — paramètres `commandName`, `commandDescription`, `commandOptionsMode`, `commandOptions`, `commandOptionsJson`, `commandAdvanced`
  - `readCommandInput(source: ParameterSource, itemIndex: number, kind: CommandKind): CommandInput`

- [ ] **Step 1: Write the failing tests**

Créer `test/commands/read.test.ts` :

```ts
import { describe, expect, it } from 'vitest';
import { buildCommand } from '../../shared/commands/definition';
import { readCommandInput } from '../../shared/commands/read';

function source(parameters: Record<string, unknown>) {
	return {
		getNodeParameter: (name: string, _itemIndex: number, fallback?: unknown) =>
			name in parameters ? parameters[name] : fallback,
	};
}

describe('readCommandInput', () => {
	it('reads the flat options of the editor', () => {
		const input = readCommandInput(
			source({
				commandName: ' config ',
				commandDescription: 'Edit the config',
				commandOptionsMode: 'ui',
				commandOptions: {
					option: [
						{
							kind: 'integer',
							name: 'level',
							description: 'The level',
							required: true,
							limits: { minValue: 1, maxValue: 5 },
							choices: { choice: [{ name: 'One', value: '1' }] },
						},
						{
							kind: 'string',
							name: 'theme',
							description: 'The theme',
							autocomplete: true,
							suggestions: { suggestion: [{ name: 'Dark', value: 'dark' }] },
						},
						{
							kind: 'channel',
							name: 'room',
							description: 'A room',
							channelTypes: [0, 5],
						},
					],
				},
			}),
			0,
			'slash',
		);
		expect(input.options[0]).toMatchObject({
			kind: 'integer',
			name: 'level',
			required: true,
			minValue: 1,
			maxValue: 5,
			choices: [{ name: 'One', value: 1 }],
		});
		expect(input.options[1]).toMatchObject({
			autocomplete: true,
			suggestions: [{ name: 'Dark', value: 'dark' }],
		});
		expect(input.options[2].channelTypes).toEqual([0, 5]);
		const built = buildCommand(input);
		expect(built.body.name).toBe('config');
		expect(built.autocomplete).toEqual([
			{ path: 'config', option: 'theme', suggestions: [{ name: 'Dark', value: 'dark' }] },
		]);
	});

	it('takes the JSON options instead of the editor in JSON mode', () => {
		const input = readCommandInput(
			source({
				commandName: 'config',
				commandDescription: 'Edit',
				commandOptionsMode: 'json',
				commandOptionsJson: '[{"type":1,"name":"get","description":"Get"}]',
				commandOptions: { option: [{ kind: 'string', name: 'ignored', description: 'x' }] },
			}),
			0,
			'slash',
		);
		expect(input.optionsJson).toBe('[{"type":1,"name":"get","description":"Get"}]');
		expect(buildCommand(input).body.options).toEqual([{ type: 1, name: 'get', description: 'Get' }]);
	});

	it('reads the advanced settings and ignores options of context menu commands', () => {
		const input = readCommandInput(
			source({
				commandName: 'Report user',
				commandOptions: { option: [{ kind: 'string', name: 'x', description: 'x' }] },
				commandAdvanced: {
					defaultMemberPermissions: '8192',
					contexts: [0, 1],
					integrationTypes: [0],
					nsfw: true,
					nameLocalizations: '{"fr":"Signaler"}',
					descriptionLocalizations: {},
				},
			}),
			0,
			'user',
		);
		expect(input).toMatchObject({
			kind: 'user',
			name: 'Report user',
			options: [],
			defaultMemberPermissions: '8192',
			contexts: [0, 1],
			integrationTypes: [0],
			nsfw: true,
			nameLocalizations: { fr: 'Signaler' },
		});
		expect(buildCommand(input).body).toMatchObject({ type: 2, name: 'Report user' });
	});

	it('rejects localizations that are not a JSON object', () => {
		expect(() =>
			readCommandInput(
				source({ commandName: 'x', commandAdvanced: { nameLocalizations: '[1]' } }),
				0,
				'slash',
			),
		).toThrow(/Name Localizations/);
	});
});
```

Créer `test/commands/description.test.ts` :

```ts
import { describe, expect, it } from 'vitest';
import { commandProperties } from '../../shared/commands/description';

describe('commandProperties', () => {
	const properties = commandProperties({
		name: { event: ['slashCommand'] },
		definition: { event: ['slashCommand'], commandMode: ['register'] },
		slash: { event: ['slashCommand'], commandMode: ['register'] },
	});
	const byName = (name: string) => properties.find((property) => property.name === name);

	it('shows the name in every mode and the definition only when registering', () => {
		expect(byName('commandName')?.displayOptions?.show).toEqual({ event: ['slashCommand'] });
		expect(byName('commandAdvanced')?.displayOptions?.show).toEqual({
			event: ['slashCommand'],
			commandMode: ['register'],
		});
	});

	it('shows the options editor only in editor mode and the JSON only in JSON mode', () => {
		expect(byName('commandOptions')?.displayOptions?.show).toMatchObject({
			commandOptionsMode: ['ui'],
		});
		expect(byName('commandOptionsJson')?.displayOptions?.show).toMatchObject({
			commandOptionsMode: ['json'],
		});
	});

	it('offers the nine flat option types', () => {
		const collection = byName('commandOptions');
		const values = (collection?.options?.[0] as { values: Array<{ name: string; options?: Array<{ value: string }> }> })
			.values;
		const kinds = values.find((value) => value.name === 'kind')?.options?.map((option) => option.value);
		expect(kinds).toEqual([
			'attachment',
			'boolean',
			'channel',
			'integer',
			'mentionable',
			'number',
			'role',
			'string',
			'user',
		]);
	});
});
```

- [ ] **Step 2: Run tests to verify they fail**

Run: `npx vitest run test/commands/read.test.ts test/commands/description.test.ts`
Expected: FAIL — modules absents.

- [ ] **Step 3: Write the implementation**

Créer `shared/commands/description.ts` :

```ts
import { ChannelType } from 'discord.js';
import type { IDisplayOptions, INodeProperties } from 'n8n-workflow';

type Show = IDisplayOptions['show'];

export interface CommandShow {
	/** The command name (every mode, every kind). */
	name: Show;
	/** The rest of the definition (not shown when an existing command is only routed). */
	definition: Show;
	/** The description and the options (slash commands only). */
	slash: Show;
}

const OPTION_KINDS = [
	{ name: 'Attachment', value: 'attachment' },
	{ name: 'Boolean', value: 'boolean' },
	{ name: 'Channel', value: 'channel' },
	{ name: 'Integer', value: 'integer' },
	{ name: 'Mentionable', value: 'mentionable' },
	{ name: 'Number', value: 'number' },
	{ name: 'Role', value: 'role' },
	{ name: 'String', value: 'string' },
	{ name: 'User', value: 'user' },
];

const CHANNEL_TYPE_OPTIONS = [
	{ name: 'Announcement', value: ChannelType.GuildAnnouncement },
	{ name: 'Category', value: ChannelType.GuildCategory },
	{ name: 'Forum', value: ChannelType.GuildForum },
	{ name: 'Media', value: ChannelType.GuildMedia },
	{ name: 'Stage', value: ChannelType.GuildStageVoice },
	{ name: 'Text', value: ChannelType.GuildText },
	{ name: 'Thread (Announcement)', value: ChannelType.AnnouncementThread },
	{ name: 'Thread (Private)', value: ChannelType.PrivateThread },
	{ name: 'Thread (Public)', value: ChannelType.PublicThread },
	{ name: 'Voice', value: ChannelType.GuildVoice },
];

const NAME_VALUE_PAIR: INodeProperties[] = [
	{ displayName: 'Name', name: 'name', type: 'string', default: '' },
	{ displayName: 'Value', name: 'value', type: 'string', default: '' },
];

const OPTION_VALUES: INodeProperties[] = [
	{ displayName: 'Type', name: 'kind', type: 'options', options: OPTION_KINDS, default: 'string' },
	{
		displayName: 'Name',
		name: 'name',
		type: 'string',
		default: '',
		description: 'Lowercase letters, digits, "-" and "_" only',
	},
	{ displayName: 'Description', name: 'description', type: 'string', default: '' },
	{
		displayName: 'Required',
		name: 'required',
		type: 'boolean',
		default: false,
		description: 'Whether the user must fill the option; required options come first',
	},
	{
		displayName: 'Limits',
		name: 'limits',
		type: 'collection',
		placeholder: 'Add Limit',
		default: {},
		displayOptions: { show: { kind: ['string', 'integer', 'number'] } },
		options: [
			{ displayName: 'Max Length', name: 'maxLength', type: 'number', default: 100 },
			{ displayName: 'Max Value', name: 'maxValue', type: 'number', default: 100 },
			{ displayName: 'Min Length', name: 'minLength', type: 'number', default: 0 },
			{ displayName: 'Min Value', name: 'minValue', type: 'number', default: 0 },
		],
	},
	{
		displayName: 'Channel Types',
		name: 'channelTypes',
		type: 'multiOptions',
		options: CHANNEL_TYPE_OPTIONS,
		default: [],
		displayOptions: { show: { kind: ['channel'] } },
	},
	{
		displayName: 'Choices',
		name: 'choices',
		type: 'fixedCollection',
		typeOptions: { multipleValues: true },
		placeholder: 'Add Choice',
		default: {},
		description: 'Fixed list the user picks from; not with Autocomplete',
		displayOptions: { show: { kind: ['string', 'integer', 'number'], autocomplete: [false] } },
		options: [{ displayName: 'Choice', name: 'choice', values: NAME_VALUE_PAIR }],
	},
	{
		displayName: 'Autocomplete',
		name: 'autocomplete',
		type: 'boolean',
		default: false,
		description: 'Whether suggestions appear while the user types',
		displayOptions: { show: { kind: ['string', 'integer', 'number'] } },
	},
	{
		displayName: 'Suggestions',
		name: 'suggestions',
		type: 'fixedCollection',
		typeOptions: { multipleValues: true },
		placeholder: 'Add Suggestion',
		default: {},
		description:
			'Filtered by the bot as the user types; leave empty to let the workflow answer through the Autocomplete output',
		displayOptions: { show: { kind: ['string', 'integer', 'number'], autocomplete: [true] } },
		options: [{ displayName: 'Suggestion', name: 'suggestion', values: NAME_VALUE_PAIR }],
	},
];

function showing(property: INodeProperties, show: Show, extra: Show = {}): INodeProperties {
	return { ...property, displayOptions: { show: { ...show, ...extra } } };
}

export function commandProperties(show: CommandShow): INodeProperties[] {
	return [
		showing(
			{
				displayName: 'Command Name',
				name: 'commandName',
				type: 'string',
				required: true,
				default: '',
				description:
					'Slash commands: lowercase letters, digits, "-" and "_" (max 32); context menu commands: any text (max 32)',
			},
			show.name,
		),
		showing(
			{
				displayName: 'Command Description',
				name: 'commandDescription',
				type: 'string',
				default: '',
				description: 'Shown in Discord under the command name (1 to 100 characters)',
			},
			show.slash,
		),
		showing(
			{
				displayName: 'Options Mode',
				name: 'commandOptionsMode',
				type: 'options',
				noDataExpression: true,
				options: [
					{
						name: 'Editor',
						value: 'ui',
						description: 'Flat options (text, number, user, channel…)',
					},
					{
						name: 'JSON',
						value: 'json',
						description: 'Discord option objects, needed for subcommands and groups',
					},
				],
				default: 'ui',
			},
			show.slash,
		),
		showing(
			{
				displayName: 'Options',
				name: 'commandOptions',
				type: 'fixedCollection',
				typeOptions: { multipleValues: true, sortable: true },
				placeholder: 'Add Option',
				default: {},
				options: [{ displayName: 'Option', name: 'option', values: OPTION_VALUES }],
			},
			show.slash,
			{ commandOptionsMode: ['ui'] },
		),
		showing(
			{
				displayName: 'Options (JSON)',
				name: 'commandOptionsJson',
				type: 'json',
				default: '[\n  {\n    "type": 1,\n    "name": "get",\n    "description": "Read a value"\n  }\n]',
				description:
					'Array of Discord application command options; add "n8n_suggestions" to an autocomplete option for static suggestions',
			},
			show.slash,
			{ commandOptionsMode: ['json'] },
		),
		showing(
			{
				displayName: 'Advanced',
				name: 'commandAdvanced',
				type: 'collection',
				placeholder: 'Add Setting',
				default: {},
				options: [
					{
						displayName: 'Contexts',
						name: 'contexts',
						type: 'multiOptions',
						options: [
							{ name: 'Bot DM', value: 1 },
							{ name: 'Private Channel', value: 2 },
							{ name: 'Server', value: 0 },
						],
						default: [],
						description: 'Where the command can be used; empty keeps Discord’s default',
					},
					{
						displayName: 'Default Member Permissions',
						name: 'defaultMemberPermissions',
						type: 'string',
						default: '',
						description:
							'Permission bit field a member needs to see the command, e.g. 8192 for Manage Messages; empty means everyone',
					},
					{
						displayName: 'Description Localizations',
						name: 'descriptionLocalizations',
						type: 'json',
						default: '{}',
						description: 'Object of locale to description, e.g. {"fr": "…"}',
					},
					{
						displayName: 'Installation Types',
						name: 'integrationTypes',
						type: 'multiOptions',
						options: [
							{ name: 'Server Install', value: 0 },
							{ name: 'User Install', value: 1 },
						],
						default: [],
						description: 'How the app must be installed for the command to exist',
					},
					{
						displayName: 'Name Localizations',
						name: 'nameLocalizations',
						type: 'json',
						default: '{}',
						description: 'Object of locale to name, e.g. {"fr": "…"}',
					},
					{
						displayName: 'NSFW',
						name: 'nsfw',
						type: 'boolean',
						default: false,
						description: 'Whether the command is age-restricted',
					},
				],
			},
			show.definition,
		),
	];
}
```

Créer `shared/commands/read.ts` :

```ts
import { DiscordInputError } from '../api/errors';
import { flag, integer, record, records, text, type ParameterSource } from '../builders/params';
import { isJsonObject, type JsonObject } from '../events/json';
import {
	parseJsonValue,
	type Choice,
	type CommandInput,
	type CommandKind,
	type FlatOptionKind,
	type OptionInput,
} from './definition';

const KINDS: readonly FlatOptionKind[] = [
	'string',
	'integer',
	'boolean',
	'user',
	'channel',
	'role',
	'mentionable',
	'number',
	'attachment',
];

function numbers(value: unknown): number[] {
	return Array.isArray(value)
		? value.filter((item): item is number => typeof item === 'number')
		: [];
}

function pairs(value: unknown, key: string, numeric: boolean): Choice[] {
	return records(value, key).map((entry) => {
		const name = text(entry.name) ?? '';
		const raw = typeof entry.value === 'string' ? entry.value : '';
		return { name, value: numeric && raw.trim() !== '' && !Number.isNaN(Number(raw)) ? Number(raw) : raw };
	});
}

function readOption(entry: JsonObject): OptionInput {
	const kind = KINDS.find((candidate) => candidate === entry.kind) ?? 'string';
	const numeric = kind === 'integer' || kind === 'number';
	const limits = record(entry.limits);
	const option: OptionInput = {
		kind,
		name: text(entry.name) ?? '',
		description: text(entry.description) ?? '',
		required: flag(entry.required),
		choices: pairs(entry.choices, 'choice', numeric),
		channelTypes: numbers(entry.channelTypes),
		autocomplete: flag(entry.autocomplete),
		suggestions: pairs(entry.suggestions, 'suggestion', false),
	};
	const optional = {
		minValue: integer(limits.minValue),
		maxValue: integer(limits.maxValue),
		minLength: integer(limits.minLength),
		maxLength: integer(limits.maxLength),
	};
	for (const [name, value] of Object.entries(optional)) {
		if (value !== undefined) Object.assign(option, { [name]: value });
	}
	return option;
}

function readLocalizations(raw: unknown, what: string): JsonObject | undefined {
	if (raw === undefined || raw === '') {
		return undefined;
	}
	const parsed = parseJsonValue(raw, what);
	if (!isJsonObject(parsed)) {
		throw new DiscordInputError(`${what} must be a JSON object such as {"fr": "…"}`);
	}
	return parsed;
}

/** The command typed in the node parameters, before validation (see buildCommand). */
export function readCommandInput(
	source: ParameterSource,
	itemIndex: number,
	kind: CommandKind,
): CommandInput {
	const get = (name: string, fallback: unknown): unknown =>
		source.getNodeParameter(name, itemIndex, fallback);
	const advanced = record(get('commandAdvanced', {}));
	const slash = kind === 'slash';
	const json = slash && get('commandOptionsMode', 'ui') === 'json';
	const input: CommandInput = {
		kind,
		name: text(get('commandName', '')) ?? '',
		description: slash ? (text(get('commandDescription', '')) ?? '') : '',
		options:
			slash && !json ? records(get('commandOptions', {}), 'option').map(readOption) : [],
		contexts: numbers(advanced.contexts),
		integrationTypes: numbers(advanced.integrationTypes),
		nsfw: flag(advanced.nsfw),
	};
	if (json) {
		input.optionsJson = get('commandOptionsJson', '[]');
	}
	const permissions = text(advanced.defaultMemberPermissions)?.trim();
	if (permissions !== undefined) {
		input.defaultMemberPermissions = permissions;
	}
	const names = readLocalizations(advanced.nameLocalizations, 'Name Localizations');
	if (names !== undefined) input.nameLocalizations = names;
	const descriptions = readLocalizations(advanced.descriptionLocalizations, 'Description Localizations');
	if (descriptions !== undefined) input.descriptionLocalizations = descriptions;
	return input;
}
```

- [ ] **Step 4: Run tests to verify they pass**

Run: `npx vitest run test/commands`
Expected: PASS.

- [ ] **Step 5: Commit**

```bash
npm run lint && npx tsc --noEmit
git add shared/commands test/commands
git commit -m "feat: add the shared command parameters and their reader"
```

---

### Task 7: Propriétés du trigger, sorties et claim de commande

**Files:**
- Modify: `nodes/DiscordBotTrigger/description.ts`, `nodes/DiscordBotTrigger/interactions.ts`
- Create: `nodes/DiscordBotTrigger/commands.ts`
- Test: `test/trigger/commands-claim.test.ts` (créer), `test/trigger/description.test.ts` (compléter / adapter)

**Interfaces:**
- Consumes: Tasks 1, 2, 3, 4, 6.
- Produces :
  - `interactionOutputs(parameters)` : gère les événements de commande et `autocompleteOutput`.
  - `readInteractionSettings(trigger, eventName, options)` : fonctionne pour les événements de commande (ACK par défaut Defer reply, éphémère `false`).
  - `overridePlan(override, settings)` exporté.
  - `interface CommandSettings { mode: 'register' | 'existing'; name: string; built?: BuiltCommand; guildIds: string[]; deleteOnDeactivate: boolean; autocompleteOutput: boolean; sources: ReadonlyMap<string, readonly Choice[]> }`
  - `readCommandSettings(trigger: ITriggerFunctions, eventName: string): CommandSettings`
  - `createCommandClaim(options: CommandClaimOptions): InteractionClaim` où `CommandClaimOptions extends ClaimOptions { command: CommandSettings }`

- [ ] **Step 1: Write the failing tests**

Créer `test/trigger/commands-claim.test.ts` :

```ts
import type { ITriggerFunctions } from 'n8n-workflow';
import { describe, expect, it, vi } from 'vitest';
import { interactionOutputs, triggerProperties } from '../../nodes/DiscordBotTrigger/description';
import { createCommandClaim, readCommandSettings } from '../../nodes/DiscordBotTrigger/commands';
import { readInteractionSettings } from '../../nodes/DiscordBotTrigger/interactions';
import type { FilterContext } from '../../shared/events/context';
import { parseFilters } from '../../shared/events/filters';
import {
	autocompleteInteraction,
	slashInteraction,
	userCommandInteraction,
} from '../helpers/interactions';

function trigger(parameters: Record<string, unknown>): ITriggerFunctions {
	return {
		getNodeParameter: (name: string, fallback?: unknown) =>
			name in parameters ? parameters[name] : fallback,
		helpers: {},
	} as unknown as ITriggerFunctions;
}

const CONTEXT: FilterContext = {
	gatewayType: 'INTERACTION_CREATE',
	guildId: 'g1',
	channelIds: ['c1'],
	userId: 'u1',
	roleIds: [],
	isBot: false,
	isWebhook: false,
	isSystem: false,
	isSelf: false,
	isDm: false,
	attachmentCount: 0,
	mentionsBot: false,
};

const CONFIG = {
	event: 'slashCommand',
	commandMode: 'register',
	commandName: 'config',
	commandDescription: 'Edit the config',
	commandOptionsMode: 'json',
	commandOptionsJson: JSON.stringify([
		{
			type: 1,
			name: 'set',
			description: 'Set',
			options: [
				{ type: 3, name: 'key', description: 'Key', autocomplete: true, n8n_suggestions: ['theme', 'lang'] },
				{ type: 3, name: 'value', description: 'Value', autocomplete: true },
			],
		},
		{ type: 1, name: 'get', description: 'Get' },
	]),
	routing: 'rules',
	'rules.rule': [
		{ outputName: 'Set', operator: 'equals', value: 'config set', ack: 'default' },
		{ outputName: 'Get', operator: 'equals', value: 'config get', ack: 'default' },
	],
	autocompleteOutput: true,
};

async function claimFor(parameters: Record<string, unknown>) {
	const fake = trigger(parameters);
	const command = readCommandSettings(fake, String(parameters.event));
	const settings = await readInteractionSettings(fake, String(parameters.event), {});
	const emit = vi.fn();
	const claim = createCommandClaim({
		settings,
		command,
		testMode: false,
		scope: parseFilters({}, ['guild', 'channel', 'scope'], false),
		permissions: parseFilters({}, ['user', 'role'], false),
		emit,
	});
	return { claim, emit, command, settings };
}

describe('trigger outputs for commands', () => {
	it('adds an Autocomplete output after the rules and the fallback', () => {
		expect(
			interactionOutputs({
				event: 'slashCommand',
				routing: 'rules',
				rules: { rule: [{ outputName: 'Set' }, { outputName: 'Get' }] },
				fallback: true,
				autocompleteOutput: true,
			}).map((output) => output.displayName),
		).toEqual(['Set', 'Get', 'Fallback', 'Autocomplete']);
	});

	it('names the only other output Command, and keeps a single plain output otherwise', () => {
		expect(
			interactionOutputs({ event: 'slashCommand', routing: 'single', autocompleteOutput: true }),
		).toEqual([
			{ type: 'main', displayName: 'Command' },
			{ type: 'main', displayName: 'Autocomplete' },
		]);
		expect(interactionOutputs({ event: 'slashCommand', routing: 'single' })).toEqual([
			{ type: 'main' },
		]);
		expect(interactionOutputs({ event: 'userCommand', autocompleteOutput: true })).toEqual([
			{ type: 'main' },
		]);
	});
});

describe('trigger parameters for commands', () => {
	const property = (name: string, event: string) =>
		triggerProperties.filter(
			(candidate) =>
				candidate.name === name &&
				(candidate.displayOptions?.show?.event as string[] | undefined)?.includes(event),
		);

	it('has one acknowledge parameter per kind of event, defaulting to the right answer', () => {
		expect(property('ack', 'buttonClick')[0].default).toBe('deferUpdate');
		expect(property('ack', 'slashCommand')[0].default).toBe('deferReply');
		expect(property('ack', 'slashCommand')).toHaveLength(1);
		expect(property('ack', 'buttonClick')).toHaveLength(1);
	});

	it('shows the command definition only for command events', () => {
		expect(property('commandName', 'slashCommand')).toHaveLength(1);
		expect(property('commandName', 'buttonClick')).toHaveLength(0);
		expect(property('autocompleteOutput', 'slashCommand')).toHaveLength(1);
		expect(property('autocompleteOutput', 'userCommand')).toHaveLength(0);
	});
});

describe('readCommandSettings', () => {
	it('builds the command and finds the autocomplete sources', () => {
		const settings = readCommandSettings(trigger(CONFIG), 'slashCommand');
		expect(settings.mode).toBe('register');
		expect(settings.name).toBe('config');
		expect(settings.guildIds).toEqual([]);
		expect(settings.built?.body.name).toBe('config');
		expect([...settings.sources.keys()]).toHaveLength(2);
	});

	it('routes an existing command without building a definition', () => {
		const settings = readCommandSettings(
			trigger({ event: 'slashCommand', commandMode: 'existing', commandName: ' ping ' }),
			'slashCommand',
		);
		expect(settings).toMatchObject({ mode: 'existing', name: 'ping', built: undefined });
	});

	it('lists the servers of a server scope', () => {
		const settings = readCommandSettings(
			trigger({
				...CONFIG,
				commandScope: 'guilds',
				commandGuildIds: '111111111111111111, 222222222222222222',
				commandDeleteOnDeactivate: true,
			}),
			'slashCommand',
		);
		expect(settings.guildIds).toEqual(['111111111111111111', '222222222222222222']);
		expect(settings.deleteOnDeactivate).toBe(true);
	});

	it('fails clearly on an empty server list, an empty name and a missing Autocomplete output', () => {
		expect(() =>
			readCommandSettings(trigger({ ...CONFIG, commandScope: 'guilds', commandGuildIds: ' ' }), 'slashCommand'),
		).toThrow(/at least one server/i);
		expect(() =>
			readCommandSettings(trigger({ ...CONFIG, commandName: ' ' }), 'slashCommand'),
		).toThrow(/Command Name/);
		expect(() =>
			readCommandSettings(trigger({ ...CONFIG, autocompleteOutput: false }), 'slashCommand'),
		).toThrow(/Autocomplete Output/);
	});
});

describe('command claim', () => {
	it('claims its own command and subcommands only', async () => {
		const { claim } = await claimFor(CONFIG);
		expect(claim.match('config set', 'command')).toMatchObject({ output: 0 });
		expect(claim.match('config get', 'command')).toMatchObject({ output: 1 });
		expect(claim.match('configure', 'command')).toBeUndefined();
		expect(claim.match('ping', 'command')).toBeUndefined();
	});

	it('sends autocomplete to the extra output and defers command replies by default', async () => {
		const { claim, settings } = await claimFor(CONFIG);
		const set = claim.match('config set', 'autocomplete');
		expect(set).toMatchObject({ output: settings.routes.outputCount });
		expect(claim.ackFor(claim.match('config get', 'command')!, slashInteraction('config'))).toEqual({
			type: 'deferReply',
			ephemeral: false,
		});
	});

	it('answers static suggestions itself and leaves the others to the workflow', async () => {
		const { claim } = await claimFor(CONFIG);
		const match = claim.match('config set', 'autocomplete')!;
		const key = autocompleteInteraction('config', [
			{ type: 1, name: 'set', options: [{ type: 3, name: 'key', value: 'TH', focused: true }] },
		]);
		expect(claim.ackFor(match, key)).toEqual({
			type: 'autocomplete',
			choices: [{ name: 'theme', value: 'theme' }],
		});
		const value = autocompleteInteraction('config', [
			{ type: 1, name: 'set', options: [{ type: 3, name: 'value', value: 'x', focused: true }] },
		]);
		expect(claim.ackFor(match, value)).toEqual({ type: 'autocompleteWorkflow', afterMs: 2500 });
	});

	it('claims a context menu command by its exact name, spaces included', async () => {
		const { claim } = await claimFor({
			event: 'userCommand',
			commandMode: 'register',
			commandName: 'Report user',
		});
		expect(claim.match('Report user', 'userContext')).toMatchObject({ output: 0 });
		expect(claim.match('Report', 'userContext')).toBeUndefined();
		expect(claim.ackFor(claim.match('Report user', 'userContext')!, userCommandInteraction('Report user'))).toEqual({
			type: 'deferReply',
			ephemeral: false,
		});
	});

	it('delivers items to the output the router chose', async () => {
		const { claim, emit } = await claimFor(CONFIG);
		claim.deliver({
			event: { name: 'slashCommand', gatewayType: 'INTERACTION_CREATE', data: slashInteraction('config'), source: {} },
			context: CONTEXT,
			output: 1,
			params: {},
			ack: 'deferred_reply',
		});
		expect(emit).toHaveBeenCalledWith(1, expect.objectContaining({ json: expect.objectContaining({ type: 'command' }) }));
	});
});
```

Dans `test/trigger/description.test.ts`, si un test cherche la propriété `ack` ou `ackEphemeral` par `find((p) => p.name === 'ack')` et vérifie `displayOptions`, le restreindre aux événements de composants (`displayOptions.show.event` contient `buttonClick`), puisqu'il existe désormais deux propriétés `ack` et deux `ackEphemeral` mutuellement exclusives.

- [ ] **Step 2: Run tests to verify they fail**

Run: `npx vitest run test/trigger/commands-claim.test.ts`
Expected: FAIL — `commands.ts` absent.

- [ ] **Step 3: Write the implementation**

**3a. `nodes/DiscordBotTrigger/interactions.ts`** :

- Importer `isCommandEvent` : `import { interactionItem, isCommandEvent } from '../../shared/interactions/payload';`
- Remplacer le début de `readAckPlan` :

```ts
	const command = isCommandEvent(eventName);
	const ephemeral = command
		? trigger.getNodeParameter('ackEphemeral', false) === true
		: trigger.getNodeParameter('ackEphemeral', true) !== false;
	switch (trigger.getNodeParameter('ack', command ? 'deferReply' : 'deferUpdate')) {
```
- Exporter `overridePlan` : `export function overridePlan(`.

**3b. `nodes/DiscordBotTrigger/description.ts`** :

1. Imports : remplacer `import { INTERACTION_EVENTS } from '../../shared/interactions/payload';` par
   `import { COMMAND_EVENTS, COMPONENT_EVENTS, INTERACTION_EVENTS } from '../../shared/interactions/payload';` et ajouter `import { commandProperties } from '../../shared/commands/description';`.
2. Après `const ON_INTERACTION = ...` ajouter :

```ts
const ON_COMPONENT = { event: [...COMPONENT_EVENTS] as string[] };
const ON_COMMAND = { event: [...COMMAND_EVENTS] as string[] };
```
3. Remplacer la description de l'option `modal` dans `ACK_OPTIONS` : `'Opens the modal defined below (buttons, select menus and commands)'`. Ajouter après `ACK_OVERRIDE_OPTIONS` :

```ts
const COMMAND_ACK_OPTIONS: INodePropertyOptions[] = ACK_OPTIONS.filter(
	(option) => option.value !== 'deferUpdate',
);
```
4. Dans `INTERACTION_PROPERTIES` : l'opérateur de règle `displayName: 'Custom ID'` devient `'Custom ID or Command Path'`. Remplacer la propriété `ack` et la propriété `ackEphemeral` par quatre propriétés :

```ts
	{
		displayName: 'Acknowledge',
		name: 'ack',
		type: 'options',
		noDataExpression: true,
		options: ACK_OPTIONS,
		default: 'deferUpdate',
		description: 'How the bot answers Discord within 3 seconds, before the workflow runs',
		displayOptions: { show: ON_COMPONENT },
	},
	{
		displayName: 'Acknowledge',
		name: 'ack',
		type: 'options',
		noDataExpression: true,
		options: COMMAND_ACK_OPTIONS,
		default: 'deferReply',
		description: 'How the bot answers Discord within 3 seconds, before the workflow runs',
		displayOptions: { show: ON_COMMAND },
	},
	{
		displayName: 'Ephemeral',
		name: 'ackEphemeral',
		type: 'boolean',
		default: true,
		description: 'Whether only the user who clicked sees the answer',
		displayOptions: { show: { ...ON_COMPONENT, ack: ['deferReply', 'reply'] } },
	},
	{
		displayName: 'Ephemeral',
		name: 'ackEphemeral',
		type: 'boolean',
		default: false,
		description: 'Whether only the user of the command sees the answer',
		displayOptions: { show: { ...ON_COMMAND, ack: ['deferReply', 'reply'] } },
	},
```
5. Remplacer `...modalProperties({ event: ['buttonClick', 'selectMenu'], ack: ['modal'] }),` par
   `...modalProperties({ event: ['buttonClick', 'selectMenu', ...COMMAND_EVENTS], ack: ['modal'] }),` puis ajouter, avant `];` de `INTERACTION_PROPERTIES` :

```ts
	{
		displayName: 'Command Mode',
		name: 'commandMode',
		type: 'options',
		noDataExpression: true,
		options: [
			{
				name: 'Existing Command',
				value: 'existing',
				description: 'Only route a command registered elsewhere, by name',
			},
			{
				name: 'Register Command',
				value: 'register',
				description: 'Create or update the command when the workflow is activated',
			},
		],
		default: 'register',
		displayOptions: { show: ON_COMMAND },
	},
	...commandProperties({
		name: ON_COMMAND,
		definition: { ...ON_COMMAND, commandMode: ['register'] },
		slash: { event: ['slashCommand'], commandMode: ['register'] },
	}),
	{
		displayName: 'Scope',
		name: 'commandScope',
		type: 'options',
		noDataExpression: true,
		options: [
			{ name: 'Global', value: 'global', description: 'Every server, and DMs; takes a moment to appear' },
			{ name: 'Servers', value: 'guilds', description: 'Only the servers listed below; instant' },
		],
		default: 'global',
		displayOptions: { show: { ...ON_COMMAND, commandMode: ['register'] } },
	},
	{
		displayName: 'Server IDs',
		name: 'commandGuildIds',
		type: 'string',
		default: '',
		description: 'Comma-separated server IDs where the command is registered',
		displayOptions: { show: { ...ON_COMMAND, commandMode: ['register'], commandScope: ['guilds'] } },
	},
	{
		displayName: 'Delete on Deactivation',
		name: 'commandDeleteOnDeactivate',
		type: 'boolean',
		default: false,
		description:
			'Whether to delete the command from Discord when the workflow is deactivated; saving a workflow also deactivates it',
		displayOptions: { show: { ...ON_COMMAND, commandMode: ['register'] } },
	},
	{
		displayName: 'Autocomplete Output',
		name: 'autocompleteOutput',
		type: 'boolean',
		default: false,
		description:
			'Whether autocomplete options without static suggestions are sent to an extra Autocomplete output; answer them with Interaction → Autocomplete Choices',
		displayOptions: { show: { event: ['slashCommand'] } },
	},
```
6. Remplacer entièrement `interactionOutputs` par :

```ts
interface InteractionOutputParameters {
	event?: unknown;
	routing?: unknown;
	fallback?: unknown;
	autocompleteOutput?: unknown;
	rules?: { rule?: Array<{ outputName?: unknown }> };
}

/**
 * Outputs of the trigger: one per rule (plus Fallback) for routed interaction events, and an
 * Autocomplete output for slash commands that ask for one.
 * n8n evaluates this function from its source text, so it must not use anything outside it.
 */
export function interactionOutputs(
	parameters: InteractionOutputParameters,
): Array<{ type: 'main'; displayName?: string }> {
	const components = ['buttonClick', 'selectMenu', 'modalSubmit'];
	const commands = ['slashCommand', 'userCommand', 'messageCommand'];
	const event = String(parameters.event);
	if (components.indexOf(event) === -1 && commands.indexOf(event) === -1) {
		return [{ type: 'main' }];
	}
	const autocomplete = event === 'slashCommand' && parameters.autocompleteOutput === true;
	const outputs: Array<{ type: 'main'; displayName?: string }> = [];
	if (parameters.routing === 'rules') {
		const rules = (parameters.rules && parameters.rules.rule) || [];
		rules.forEach((rule, index) => {
			outputs.push({
				type: 'main',
				displayName:
					typeof rule.outputName === 'string' && rule.outputName.trim() !== ''
						? rule.outputName.trim()
						: 'Rule ' + (index + 1),
			});
		});
		if (parameters.fallback === true) {
			outputs.push({ type: 'main', displayName: 'Fallback' });
		}
	}
	if (outputs.length === 0) {
		outputs.push(autocomplete ? { type: 'main', displayName: 'Command' } : { type: 'main' });
	}
	if (autocomplete) {
		outputs.push({ type: 'main', displayName: 'Autocomplete' });
	}
	return outputs;
}
```

**3c. Créer `nodes/DiscordBotTrigger/commands.ts`** :

```ts
import { InteractionType } from 'discord.js';
import type { ITriggerFunctions } from 'n8n-workflow';
import { DiscordInputError } from '../../shared/api/errors';
import { parseSnowflake } from '../../shared/api/resolvers';
import type { ParameterSource } from '../../shared/builders/params';
import { filterSuggestions } from '../../shared/commands/autocomplete';
import {
	autocompleteKey,
	buildCommand,
	type BuiltCommand,
	type Choice,
	type CommandKind,
} from '../../shared/commands/definition';
import { parseCommand } from '../../shared/commands/payload';
import { readCommandInput } from '../../shared/commands/read';
import type { InteractionClaim } from '../../shared/interactions/router';
import { matchRoute } from '../../shared/interactions/rules';
import { createClaim, overridePlan, type ClaimOptions } from './interactions';

const KIND_OF_EVENT: Readonly<Record<string, CommandKind>> = {
	slashCommand: 'slash',
	userCommand: 'user',
	messageCommand: 'message',
};

export interface CommandSettings {
	readonly mode: 'register' | 'existing';
	/** Name of the command the trigger claims. */
	readonly name: string;
	/** The definition to register; absent in "existing command" mode. */
	readonly built?: BuiltCommand;
	/** Empty: a global command. */
	readonly guildIds: string[];
	readonly deleteOnDeactivate: boolean;
	readonly autocompleteOutput: boolean;
	/** Static suggestions by autocompleteKey(path, option). */
	readonly sources: ReadonlyMap<string, readonly Choice[]>;
}

/** Trigger parameters seen by the shared readers: no input item, same value for any index. */
function parameterSource(trigger: ITriggerFunctions): ParameterSource {
	return { getNodeParameter: (name, _itemIndex, fallback) => trigger.getNodeParameter(name, fallback) };
}

function readGuildIds(trigger: ITriggerFunctions): string[] {
	if (trigger.getNodeParameter('commandScope', 'global') !== 'guilds') {
		return [];
	}
	const raw = String(trigger.getNodeParameter('commandGuildIds', ''));
	const ids = raw
		.split(',')
		.map((id) => id.trim())
		.filter((id) => id !== '')
		.map((id) => parseSnowflake(id, 'Server ID'));
	if (ids.length === 0) {
		throw new DiscordInputError(
			'Scope: add at least one server ID',
			'Or switch the scope to Global',
		);
	}
	return ids;
}

/** The command of a trigger, validated at activation (nothing is sent to Discord here). */
export function readCommandSettings(trigger: ITriggerFunctions, eventName: string): CommandSettings {
	const kind = KIND_OF_EVENT[eventName];
	if (kind === undefined) {
		throw new DiscordInputError(`"${eventName}" is not a command event`);
	}
	const mode = trigger.getNodeParameter('commandMode', 'register') === 'existing' ? 'existing' : 'register';
	const autocompleteOutput =
		kind === 'slash' && trigger.getNodeParameter('autocompleteOutput', false) === true;
	const sources = new Map<string, readonly Choice[]>();
	if (mode === 'existing') {
		const name = String(trigger.getNodeParameter('commandName', '')).trim();
		if (name === '') {
			throw new DiscordInputError('Command Name is required');
		}
		return {
			mode,
			name,
			guildIds: [],
			deleteOnDeactivate: false,
			autocompleteOutput,
			sources,
		};
	}
	const built = buildCommand(readCommandInput(parameterSource(trigger), 0, kind));
	for (const source of built.autocomplete) {
		sources.set(autocompleteKey(source.path, source.option), source.suggestions);
	}
	if (!autocompleteOutput && built.autocomplete.some((source) => source.suggestions.length === 0)) {
		throw new DiscordInputError(
			'An autocomplete option has no suggestions and the Autocomplete Output is off',
			'Add suggestions to the option, or turn on Autocomplete Output and answer with Interaction → Autocomplete Choices',
		);
	}
	return {
		mode,
		name: String(built.body.name),
		built,
		guildIds: readGuildIds(trigger),
		deleteOnDeactivate: trigger.getNodeParameter('commandDeleteOnDeactivate', false) === true,
		autocompleteOutput,
		sources,
	};
}

export interface CommandClaimOptions extends ClaimOptions {
	readonly command: CommandSettings;
}

/** Claims the interactions of one command; autocomplete goes to the extra Autocomplete output. */
export function createCommandClaim(options: CommandClaimOptions): InteractionClaim {
	const base = createClaim(options);
	const { command, settings } = options;
	const autocompleteOutput = command.autocompleteOutput ? settings.routes.outputCount : undefined;
	return {
		...base,
		match: (key, kind) => {
			if (key !== command.name && !key.startsWith(`${command.name} `)) {
				return undefined;
			}
			const match = matchRoute(settings.routes, key);
			if (match === undefined || kind !== 'autocomplete') {
				return match;
			}
			return { ...match, output: autocompleteOutput ?? match.output, ack: 'default' };
		},
		ackFor: (match, interaction) => {
			if (interaction.type !== InteractionType.ApplicationCommandAutocomplete) {
				return overridePlan(match.ack, settings);
			}
			const parsed = parseCommand(interaction);
			const suggestions =
				parsed?.focused === undefined
					? undefined
					: command.sources.get(autocompleteKey(parsed.path, parsed.focused.name));
			if (parsed?.focused !== undefined && suggestions !== undefined && suggestions.length > 0) {
				return { type: 'autocomplete', choices: filterSuggestions(suggestions, parsed.focused.value) };
			}
			return autocompleteOutput === undefined
				? { type: 'autocomplete', choices: [] }
				: { type: 'autocompleteWorkflow', afterMs: settings.autoDefer.afterMs };
		},
	};
}
```

Note : `ClaimOptions` est déjà exporté par `interactions.ts` (`export interface ClaimOptions`).

- [ ] **Step 4: Run tests to verify they pass**

Run: `npx vitest run test/trigger`
Expected: PASS. Si un test existant échoue parce qu'il cherchait l'unique `ack` par nom, appliquer l'adaptation décrite à l'étape 1.

- [ ] **Step 5: Commit**

```bash
npm run lint && npx tsc --noEmit
git add nodes test
git commit -m "feat: add the command parameters, outputs and claim to the trigger"
```

---

### Task 8: Le trigger enregistre la commande à l'activation

**Files:**
- Modify: `nodes/DiscordBotTrigger/DiscordBotTrigger.node.ts`
- Test: `test/trigger/commands.test.ts` (créer)

**Interfaces:**
- Consumes: Tasks 5 et 7, `toNodeError` (`shared/api/errors`), `connectionKey` (`shared/connection/options`), `DiscordConnectionRegistry.withRest`.
- Produces: comportement d'activation décrit dans la spec §5.1 (aucune nouvelle interface publique).

- [ ] **Step 1: Write the failing test**

Créer `test/trigger/commands.test.ts` :

```ts
import type { INodeExecutionData, ITriggerFunctions } from 'n8n-workflow';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { DiscordBotTrigger } from '../../nodes/DiscordBotTrigger/DiscordBotTrigger.node';
import { DiscordConnectionRegistry } from '../../shared/connection/registry';
import { FakeGatewayClient } from '../helpers/fakeClient';
import { FakeRest } from '../helpers/fakeRest';
import {
	autocompleteInteraction,
	CODE,
	interactionPacket,
	slashInteraction,
} from '../helpers/interactions';

const REGISTRY_KEY = Symbol.for('n8n-nodes-discord.registry');
const callback = (id: string) => `/interactions/${id}/${CODE}/callback`;
const COMMANDS = '/applications/app/commands';

let client: FakeGatewayClient;
let rest: FakeRest;

beforeEach(() => {
	rest = new FakeRest()
		.respond('GET', '/applications/@me', { id: 'app' })
		.respond('GET', COMMANDS, [])
		.respond('POST', COMMANDS, { id: 'cmd1' });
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
	const logger = { debug: vi.fn(), info: vi.fn(), warn: vi.fn(), error: vi.fn() };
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
		logger,
		emit: vi.fn((data: INodeExecutionData[][]) => {
			emitted.push(data);
		}),
		emitError: vi.fn(),
		saveFailedExecution: vi.fn(),
	};
	return { context: context as unknown as ITriggerFunctions, emitted, logger };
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

const PING = {
	event: 'slashCommand',
	commandMode: 'register',
	commandName: 'ping',
	commandDescription: 'Ping',
	commandOptionsMode: 'ui',
};

const posts = () => rest.calls.filter((call) => call.method === 'POST' && call.route === COMMANDS);

describe('command registration at activation', () => {
	it('registers a missing command', async () => {
		await activate(PING);
		expect(posts()).toEqual([
			{ method: 'POST', route: COMMANDS, body: { type: 1, name: 'ping', description: 'Ping' } },
		]);
	});

	it('does not post again when Discord already has the same definition', async () => {
		rest.respond('GET', COMMANDS, [
			{
				id: 'cmd1',
				application_id: 'app',
				version: '3',
				type: 1,
				name: 'ping',
				description: 'Ping',
				nsfw: false,
				contexts: [0, 1, 2],
				default_member_permissions: null,
			},
		]);
		await activate(PING);
		expect(posts()).toHaveLength(0);
	});

	it('routes an existing command without any REST call', async () => {
		await activate({ event: 'slashCommand', commandMode: 'existing', commandName: 'ping' });
		expect(rest.calls).toEqual([]);
	});

	it('keeps the command on deactivation unless asked to delete it', async () => {
		const { response } = await activate(PING);
		await response.closeFunction?.();
		expect(rest.calls.some((call) => call.method === 'DELETE')).toBe(false);
	});

	it('deletes the registered command on deactivation when asked', async () => {
		const { response } = await activate({ ...PING, commandDeleteOnDeactivate: true });
		await response.closeFunction?.();
		expect(rest.calls.filter((call) => call.method === 'DELETE')).toEqual([
			{ method: 'DELETE', route: `${COMMANDS}/cmd1` },
		]);
	});

	it('fails the activation with Discord’s message and keeps no connection or claim', async () => {
		rest.respond('POST', COMMANDS, new Error('Invalid Form Body'));
		const first = fakeTrigger(PING);
		await expect(new DiscordBotTrigger().trigger.call(first.context)).rejects.toThrow(
			/Invalid Form Body/,
		);
		expect(client.loginCalls).toBe(0);
		// The failed activation did not leave a claim behind: a retry is not a duplicate.
		rest.respond('POST', COMMANDS, { id: 'cmd1' });
		const retry = await activate(PING);
		expect(retry.logger.warn).not.toHaveBeenCalled();
	});

	it('warns once when two active triggers register the same command', async () => {
		await activate(PING);
		const second = await activate(PING);
		expect(second.logger.warn).toHaveBeenCalledTimes(1);
		expect(String(second.logger.warn.mock.calls[0][0])).toMatch(/same command/);
	});

	it('does not warn for the test run of an already active command', async () => {
		await activate(PING);
		const test = await activate(PING, 'manual');
		expect(test.logger.warn).not.toHaveBeenCalled();
	});
});

const CONFIG = {
	event: 'slashCommand',
	commandMode: 'register',
	commandName: 'config',
	commandDescription: 'Edit the config',
	commandOptionsMode: 'json',
	commandOptionsJson: JSON.stringify([
		{ type: 1, name: 'set', description: 'Set', options: [{ type: 3, name: 'key', description: 'Key', autocomplete: true, n8n_suggestions: ['theme', 'lang'] }] },
		{ type: 1, name: 'get', description: 'Get' },
	]),
	routing: 'rules',
	'rules.rule': [
		{ outputName: 'Set', operator: 'equals', value: 'config set', ack: 'default' },
		{ outputName: 'Get', operator: 'equals', value: 'config get', ack: 'default' },
	],
};

describe('command interactions', () => {
	it('sends each subcommand to the output of its rule after deferring the reply', async () => {
		const { emitted } = await activate(CONFIG);
		client.emitPacket(
			interactionPacket(
				slashInteraction('config', [
					{ type: 1, name: 'get' },
				]),
			),
		);
		await vi.waitFor(() => expect(emitted).toHaveLength(1));
		expect(emitted[0][0]).toEqual([]);
		expect(emitted[0][1][0].json).toMatchObject({
			event: 'slashCommand',
			type: 'command',
			command: { name: 'config', path: 'config get' },
			ack: 'deferred_reply',
		});
		expect(rest.calls.filter((call) => call.route === callback('i1'))).toEqual([
			{ method: 'POST', route: callback('i1'), body: { type: 5 } },
		]);
	});

	it('answers static suggestions without starting the workflow', async () => {
		const { emitted } = await activate(CONFIG);
		client.emitPacket(
			interactionPacket(
				autocompleteInteraction('config', [
					{ type: 1, name: 'set', options: [{ type: 3, name: 'key', value: 'th', focused: true }] },
				]),
			),
		);
		await vi.waitFor(() =>
			expect(rest.calls.some((call) => call.route === callback('i1'))).toBe(true),
		);
		expect(rest.calls.find((call) => call.route === callback('i1'))?.body).toEqual({
			type: 8,
			data: { choices: [{ name: 'theme', value: 'theme' }] },
		});
		expect(emitted).toHaveLength(0);
	});

	it('sends dynamic autocomplete to the Autocomplete output', async () => {
		const { emitted } = await activate({
			event: 'slashCommand',
			commandMode: 'register',
			commandName: 'find',
			commandDescription: 'Find',
			commandOptionsMode: 'ui',
			commandOptions: {
				option: [{ kind: 'string', name: 'query', description: 'Query', autocomplete: true }],
			},
			autocompleteOutput: true,
		});
		client.emitPacket(
			interactionPacket(
				autocompleteInteraction('find', [{ type: 3, name: 'query', value: 'ab', focused: true }]),
			),
		);
		await vi.waitFor(() => expect(emitted).toHaveLength(1));
		expect(emitted[0]).toHaveLength(2);
		expect(emitted[0][1][0].json).toMatchObject({
			type: 'autocomplete',
			focused: { name: 'query', value: 'ab' },
			ack: 'pending',
		});
	});

	it('fails the activation when a dynamic autocomplete has no Autocomplete output', async () => {
		const first = fakeTrigger({
			event: 'slashCommand',
			commandMode: 'register',
			commandName: 'find',
			commandDescription: 'Find',
			commandOptionsMode: 'ui',
			commandOptions: {
				option: [{ kind: 'string', name: 'query', description: 'Query', autocomplete: true }],
			},
		});
		await expect(new DiscordBotTrigger().trigger.call(first.context)).rejects.toThrow(
			/Autocomplete Output/,
		);
		expect(rest.calls).toEqual([]);
	});
});
```

- [ ] **Step 2: Run test to verify it fails**

Run: `npx vitest run test/trigger/commands.test.ts`
Expected: FAIL (le trigger ne connaît pas encore les événements de commande dans `trigger()`).

- [ ] **Step 3: Write the implementation**

Dans `nodes/DiscordBotTrigger/DiscordBotTrigger.node.ts` :

1. Imports à ajouter :

```ts
import { toNodeError } from '../../shared/api/errors';
import {
	claimCommand,
	commandKeys,
	registerCommand,
	unregisterCommands,
	type RegisteredCommand,
} from '../../shared/commands/register';
import { connectionKey, parseCredentials } from '../../shared/connection/options';
import { isCommandEvent, isInteractionEvent } from '../../shared/interactions/payload';
import { createCommandClaim, readCommandSettings, type CommandSettings } from './commands';
```
(remplacer les imports existants de `parseCredentials` et `isInteractionEvent` ; `DiscordInputError` reste importé pour la lecture des réglages d'interaction.)

2. Remplacer le bloc `let interactions: InteractionClaim | undefined; if (isInteractionEvent(...)) { ... }` par :

```ts
		let interactions: InteractionClaim | undefined;
		let command: CommandSettings | undefined;
		if (isInteractionEvent(definition.name)) {
			let interactionSettings: InteractionSettings;
			try {
				if (isCommandEvent(definition.name)) {
					command = readCommandSettings(this, definition.name);
				}
				interactionSettings = await readInteractionSettings(this, definition.name, settings);
			} catch (error) {
				throw new NodeOperationError(this.getNode(), describeError(error), {
					description: error instanceof DiscordInputError ? error.hint : undefined,
				});
			}
			const outputCount =
				interactionSettings.routes.outputCount + (command?.autocompleteOutput ? 1 : 0);
			const claimOptions = {
				settings: interactionSettings,
				testMode: this.getMode() === 'manual',
				scope: parseFilters(rawFilters, ['guild', 'channel', 'scope'], false),
				permissions: parseFilters(rawFilters, ['user', 'role'], false),
				emit: (output: number, item: INodeExecutionData) => {
					if (!active) {
						return;
					}
					try {
						this.emit(outputsWith(output, outputCount, item));
					} catch (error) {
						reportFailure(error);
					}
				},
			};
			interactions =
				command === undefined
					? createClaim(claimOptions)
					: createCommandClaim({ ...claimOptions, command });
		}
```
Ajouter `type INodeExecutionData` à l'import de `n8n-workflow`.

3. Juste **avant** `const subscriber: Subscriber = {` (donc avant l'abonnement à la gateway), ajouter l'enregistrement :

```ts
		// Registered before subscribing: a refused definition fails the activation and leaves no
		// gateway subscription or claim behind.
		let registered: RegisteredCommand[] = [];
		let releaseCommand: (() => void) | undefined;
		const registry = DiscordConnectionRegistry.global();
		const built = command?.built;
		if (command !== undefined && built !== undefined) {
			let failure: unknown;
			try {
				registered = await registry.withRest(
					options,
					async (rest) => await registerCommand(rest, built.body, command.guildIds),
				);
			} catch (error) {
				failure = error;
			}
			if (failure !== undefined) {
				throw toNodeError(this.getNode(), failure, 0);
			}
			// The test run of a command that is already active is not a duplicate.
			if (this.getMode() !== 'manual') {
				const claim = claimCommand(
					commandKeys(connectionKey(options.token), built.body, command.guildIds),
				);
				releaseCommand = claim.release;
				if (claim.duplicate) {
					this.logger.warn(
						`Another active Discord Bot Trigger registers the same command "${command.name}"; only one of them receives its interactions`,
					);
				}
			}
		}
```

4. Remplacer `unsubscribe = await DiscordConnectionRegistry.global().subscribe(options, subscriber);` par `unsubscribe = await registry.subscribe(options, subscriber);` et, dans le `catch` qui suit, libérer le claim avant de lever : remplacer

```ts
		let unsubscribe: () => void;
		try {
			unsubscribe = await DiscordConnectionRegistry.global().subscribe(options, subscriber);
		} catch (error) {
			throw connectionNodeError(this.getNode(), error);
		}
```
par
```ts
		let unsubscribe: () => void = () => undefined;
		let subscribeFailure: unknown;
		try {
			unsubscribe = await registry.subscribe(options, subscriber);
		} catch (error) {
			subscribeFailure = error;
		}
		if (subscribeFailure !== undefined) {
			releaseCommand?.();
			throw connectionNodeError(this.getNode(), subscribeFailure);
		}
```

5. Remplacer le `closeFunction` :

```ts
		return {
			closeFunction: async () => {
				active = false;
				unsubscribe();
				releaseCommand?.();
				if (command?.deleteOnDeactivate === true && registered.length > 0) {
					try {
						await registry.withRest(
							options,
							async (rest) => await unregisterCommands(rest, registered),
						);
					} catch (error) {
						this.logger.warn(
							`Could not delete the command "${command.name}" on deactivation: ${describeError(error)}`,
						);
					}
				}
			},
		};
```

- [ ] **Step 4: Run tests to verify they pass**

Run: `npx vitest run test/trigger test/connection`
Expected: PASS (dont `test/trigger/interactions.test.ts`, inchangé).

- [ ] **Step 5: Commit**

```bash
npm run lint && npx tsc --noEmit
git add nodes test
git commit -m "feat: register commands when the trigger activates and route their interactions"
```

---

### Task 9: Ressource Command du node d'action

**Files:**
- Create: `nodes/DiscordBot/resources/command/index.ts`
- Modify: `nodes/DiscordBot/resources/index.ts`
- Test: `test/action/command.test.ts`, `test/action/panel.test.ts` (vérifier, voir étape 4)

**Interfaces:**
- Consumes: `commandProperties`, `readCommandInput`, `buildCommand`, `validateCommandBody`, `parseJsonValue`, `currentApplicationId`, `guildLocator`, `readGuildId`, `OperationContext`, `parseSnowflake`.
- Produces: `commandResource: ResourceDefinition` (`value: 'command'`, opérations `create`, `get`, `getMany`, `edit`, `delete`, `overwriteAll`).

- [ ] **Step 1: Write the failing test**

Créer `test/action/command.test.ts` :

```ts
import { describe, expect, it } from 'vitest';
import { commandResource } from '../../nodes/DiscordBot/resources/command';
import { FakeRest } from '../helpers/fakeRest';
import { fakeContext } from '../helpers/fakeContext';

const COMMANDS = '/applications/app/commands';
const GUILD = '111111111111111111';

function run(operation: string, parameters: Record<string, unknown>, rest = new FakeRest()) {
	rest.respond('GET', '/applications/@me', { id: 'app' });
	const definition = commandResource.operations.find((candidate) => candidate.value === operation);
	if (definition === undefined) throw new Error(`No operation ${operation}`);
	return { rest, result: definition.execute(fakeContext(parameters, { rest }), 0) };
}

const SLASH = {
	commandType: 'slash',
	commandName: 'ping',
	commandDescription: 'Ping',
	commandOptionsMode: 'ui',
};

describe('Command resource', () => {
	it('lists the six operations', () => {
		expect(commandResource.operations.map((operation) => operation.value).sort()).toEqual([
			'create',
			'delete',
			'edit',
			'get',
			'getMany',
			'overwriteAll',
		]);
	});

	it('creates a global command and returns it', async () => {
		const rest = new FakeRest().respond('POST', COMMANDS, { id: 'c1', name: 'ping' });
		const { result } = run('create', { ...SLASH, commandScope: 'global' }, rest);
		expect(await result).toEqual({ json: { id: 'c1', name: 'ping' } });
		expect(rest.calls.find((call) => call.method === 'POST')?.body).toEqual({
			type: 1,
			name: 'ping',
			description: 'Ping',
		});
	});

	it('creates a context menu command in one server', async () => {
		const rest = new FakeRest().respond('POST', `/applications/app/guilds/${GUILD}/commands`, {
			id: 'c2',
		});
		const { result } = run(
			'create',
			{
				commandType: 'user',
				commandName: 'Report user',
				commandScope: 'guild',
				guild: { mode: 'id', value: GUILD },
			},
			rest,
		);
		await result;
		expect(rest.calls.find((call) => call.method === 'POST')).toMatchObject({
			route: `/applications/app/guilds/${GUILD}/commands`,
			body: { type: 2, name: 'Report user' },
		});
	});

	it('rejects a definition Discord would refuse before calling it', async () => {
		const { result } = run('create', { ...SLASH, commandName: 'Ping', commandScope: 'global' });
		await expect(result).rejects.toThrow(/lowercase/);
	});

	it('needs a server when the scope is Server', async () => {
		const { result } = run('create', { ...SLASH, commandScope: 'guild', guild: { mode: 'list', value: '' } });
		await expect(result).rejects.toThrow(/server/i);
	});

	it('edits a command without sending its type', async () => {
		const rest = new FakeRest().respond('PATCH', `${COMMANDS}/222222222222222222`, { id: '2' });
		const { result } = run(
			'edit',
			{ ...SLASH, commandScope: 'global', commandId: '222222222222222222' },
			rest,
		);
		await result;
		expect(rest.calls.find((call) => call.method === 'PATCH')?.body).toEqual({
			name: 'ping',
			description: 'Ping',
		});
	});

	it('gets, lists and deletes commands', async () => {
		const rest = new FakeRest()
			.respond('GET', `${COMMANDS}/222222222222222222`, { id: '2', name: 'ping' })
			.respond('GET', COMMANDS, [{ id: '1' }, { id: '2' }]);
		expect(await run('get', { commandScope: 'global', commandId: '222222222222222222' }, rest).result).toEqual({
			json: { id: '2', name: 'ping' },
		});
		expect(await run('getMany', { commandScope: 'global', withLocalizations: true }, rest).result).toEqual([
			{ json: { id: '1' } },
			{ json: { id: '2' } },
		]);
		expect(rest.calls.find((call) => call.method === 'GET' && call.route === COMMANDS)?.query).toEqual({
			with_localizations: 'true',
		});
		expect(await run('delete', { commandScope: 'global', commandId: '222222222222222222' }, rest).result).toEqual({
			json: { success: true, id: '222222222222222222' },
		});
		expect(rest.calls.some((call) => call.method === 'DELETE' && call.route === `${COMMANDS}/222222222222222222`)).toBe(true);
	});

	it('refuses an invalid command ID', async () => {
		const { result } = run('get', { commandScope: 'global', commandId: 'nope' });
		await expect(result).rejects.toThrow(/Command ID/);
	});

	it('overwrites all commands only after the confirmation and validates each entry', async () => {
		const entries = JSON.stringify([
			{ name: 'ping', description: 'Ping' },
			{ type: 2, name: 'Report user' },
		]);
		const unconfirmed = run('overwriteAll', {
			commandScope: 'global',
			commandsJson: entries,
			confirmOverwrite: false,
		});
		await expect(unconfirmed.result).rejects.toThrow(/confirm/i);
		expect(unconfirmed.rest.calls.some((call) => call.method === 'PUT')).toBe(false);

		const rest = new FakeRest().respond('PUT', COMMANDS, [{ id: '1' }, { id: '2' }]);
		const confirmed = run(
			'overwriteAll',
			{ commandScope: 'global', commandsJson: entries, confirmOverwrite: true },
			rest,
		);
		expect(await confirmed.result).toEqual([{ json: { id: '1' } }, { json: { id: '2' } }]);
		expect(rest.calls.find((call) => call.method === 'PUT')?.body).toEqual([
			{ name: 'ping', description: 'Ping' },
			{ type: 2, name: 'Report user' },
		]);

		const bad = run('overwriteAll', {
			commandScope: 'global',
			commandsJson: JSON.stringify([{ name: 'Bad Name', description: 'x' }]),
			confirmOverwrite: true,
		});
		await expect(bad.result).rejects.toThrow(/Command 1/);
	});
});
```

- [ ] **Step 2: Run test to verify it fails**

Run: `npx vitest run test/action/command.test.ts`
Expected: FAIL — module absent.

- [ ] **Step 3: Write the implementation**

Créer `nodes/DiscordBot/resources/command/index.ts` :

```ts
import { Routes } from 'discord.js';
import type { INodeProperties } from 'n8n-workflow';
import { DiscordInputError } from '../../../../shared/api/errors';
import { parseSnowflake } from '../../../../shared/api/resolvers';
import { commandProperties } from '../../../../shared/commands/description';
import {
	buildCommand,
	parseJsonValue,
	validateCommandBody,
	type CommandKind,
} from '../../../../shared/commands/definition';
import { readCommandInput } from '../../../../shared/commands/read';
import { currentApplicationId } from '../../../../shared/commands/register';
import { isJsonObject, objects, withoutKeys, type JsonObject } from '../../../../shared/events/json';
import type { RestLike } from '../../../../shared/connection/client';
import type { OperationContext } from '../../context';
import { guildLocator, readGuildId } from '../../locators';
import type { ItemOutput, OperationDefinition, ResourceDefinition } from '../../types';

const SCOPE: INodeProperties[] = [
	{
		displayName: 'Scope',
		name: 'commandScope',
		type: 'options',
		noDataExpression: true,
		options: [
			{ name: 'Global', value: 'global', description: 'Every server, and DMs' },
			{ name: 'Server', value: 'guild', description: 'One server; changes are instant' },
		],
		default: 'global',
	},
	{
		...guildLocator(),
		displayOptions: { show: { commandScope: ['guild'] } },
	},
];

const COMMAND_ID: INodeProperties = {
	displayName: 'Command ID',
	name: 'commandId',
	type: 'string',
	required: true,
	default: '',
	description: 'ID of the command, from Get Many or the Create output',
};

const COMMAND_TYPE: INodeProperties = {
	displayName: 'Command Type',
	name: 'commandType',
	type: 'options',
	noDataExpression: true,
	options: [
		{ name: 'Message Context Menu', value: 'message', description: 'Right-click a message → Apps' },
		{ name: 'Slash', value: 'slash', description: 'Typed with / in the message box' },
		{ name: 'User Context Menu', value: 'user', description: 'Right-click a user → Apps' },
	],
	default: 'slash',
};

const DEFINITION = commandProperties({
	name: {},
	definition: {},
	slash: { commandType: ['slash'] },
});

async function route(
	context: OperationContext,
	itemIndex: number,
	rest: RestLike,
	commandId?: string,
): Promise<`/${string}`> {
	const applicationId = await currentApplicationId(rest);
	const guildId =
		context.getNodeParameter('commandScope', itemIndex, 'global') === 'guild'
			? readGuildId(context, itemIndex)
			: undefined;
	if (context.getNodeParameter('commandScope', itemIndex, 'global') === 'guild' && guildId === undefined) {
		throw new DiscordInputError('Pick a server, or switch the scope to Global');
	}
	if (guildId === undefined) {
		return commandId === undefined
			? Routes.applicationCommands(applicationId)
			: Routes.applicationCommand(applicationId, commandId);
	}
	return commandId === undefined
		? Routes.applicationGuildCommands(applicationId, guildId)
		: Routes.applicationGuildCommand(applicationId, guildId, commandId);
}

function commandId(context: OperationContext, itemIndex: number): string {
	return parseSnowflake(String(context.getNodeParameter('commandId', itemIndex, '')), 'Command ID');
}

function definitionBody(context: OperationContext, itemIndex: number): JsonObject {
	const kind = String(context.getNodeParameter('commandType', itemIndex, 'slash')) as CommandKind;
	return buildCommand(readCommandInput(context, itemIndex, kind)).body;
}

function operation(
	value: string,
	name: string,
	action: string,
	description: string,
	properties: INodeProperties[],
	run: (context: OperationContext, itemIndex: number) => Promise<ItemOutput | ItemOutput[]>,
): OperationDefinition {
	return { value, name, action, description, needsCredentials: true, properties, execute: run };
}

function listOutput(value: unknown): ItemOutput[] {
	return objects(value).map((json) => ({ json }));
}

const create = operation(
	'create',
	'Create',
	'Create a command',
	'Create a command, or replace the one with the same name and type',
	[COMMAND_TYPE, ...SCOPE, ...DEFINITION],
	async (context, itemIndex) => {
		const body = definitionBody(context, itemIndex);
		return await context.withRest(async (rest) => ({
			json: (await rest.post(await route(context, itemIndex, rest), { body })) as JsonObject,
		}));
	},
);

const edit = operation(
	'edit',
	'Edit',
	'Edit a command',
	'Change the definition of a command; its type cannot change',
	[COMMAND_ID, COMMAND_TYPE, ...SCOPE, ...DEFINITION],
	async (context, itemIndex) => {
		const id = commandId(context, itemIndex);
		const body = withoutKeys(definitionBody(context, itemIndex), ['type']);
		return await context.withRest(async (rest) => ({
			json: (await rest.patch(await route(context, itemIndex, rest, id), { body })) as JsonObject,
		}));
	},
);

const get = operation(
	'get',
	'Get',
	'Get a command',
	'Get the definition of a command',
	[COMMAND_ID, ...SCOPE],
	async (context, itemIndex) => {
		const id = commandId(context, itemIndex);
		return await context.withRest(async (rest) => ({
			json: (await rest.get(await route(context, itemIndex, rest, id))) as JsonObject,
		}));
	},
);

const getMany = operation(
	'getMany',
	'Get Many',
	'Get many commands',
	'List the commands of the app, global or of one server',
	[
		...SCOPE,
		{
			displayName: 'Include Localizations',
			name: 'withLocalizations',
			type: 'boolean',
			default: false,
			description: 'Whether to include every translation of the names and descriptions',
		},
	],
	async (context, itemIndex) => {
		const withLocalizations = context.getNodeParameter('withLocalizations', itemIndex, false) === true;
		return await context.withRest(async (rest) =>
			listOutput(
				await rest.get(await route(context, itemIndex, rest), {
					query: new URLSearchParams(withLocalizations ? { with_localizations: 'true' } : {}),
				}),
			),
		);
	},
);

const remove = operation(
	'delete',
	'Delete',
	'Delete a command',
	'Delete a command',
	[COMMAND_ID, ...SCOPE],
	async (context, itemIndex) => {
		const id = commandId(context, itemIndex);
		await context.withRest(async (rest) => {
			await rest.delete(await route(context, itemIndex, rest, id));
		});
		return { json: { success: true, id } };
	},
);

const overwriteAll = operation(
	'overwriteAll',
	'Overwrite All',
	'Overwrite all commands',
	'Replace every command of the scope with a list; commands that are not in it are deleted',
	[
		{
			displayName:
				'This replaces every command of the scope: commands that are not in the list are deleted',
			name: 'overwriteNotice',
			type: 'notice',
			default: '',
		},
		...SCOPE,
		{
			displayName: 'Commands (JSON)',
			name: 'commandsJson',
			type: 'json',
			default: '[\n  {\n    "name": "ping",\n    "description": "Ping"\n  }\n]',
			description: 'Array of Discord application command objects',
		},
		{
			displayName: 'I Understand Missing Commands Are Deleted',
			name: 'confirmOverwrite',
			type: 'boolean',
			default: false,
			description: 'Whether to confirm that commands missing from the list are deleted',
		},
	],
	async (context, itemIndex) => {
		if (context.getNodeParameter('confirmOverwrite', itemIndex, false) !== true) {
			throw new DiscordInputError(
				'Confirm the overwrite first',
				'Overwrite All deletes every command that is not in the list',
			);
		}
		const parsed = parseJsonValue(context.getNodeParameter('commandsJson', itemIndex, '[]'), 'Commands JSON');
		if (!Array.isArray(parsed)) {
			throw new DiscordInputError('Commands JSON must be an array of commands');
		}
		parsed.forEach((entry: unknown, index) => {
			if (!isJsonObject(entry)) {
				throw new DiscordInputError(`Command ${index + 1}: must be an object`);
			}
			validateCommandBody(entry, `Command ${index + 1}`);
		});
		return await context.withRest(async (rest) =>
			listOutput(await rest.put(await route(context, itemIndex, rest), { body: parsed })),
		);
	},
);

export const commandResource: ResourceDefinition = {
	value: 'command',
	name: 'Command',
	operations: [create, edit, get, getMany, remove, overwriteAll],
};

```

Dans `nodes/DiscordBot/resources/index.ts` : ajouter `import { commandResource } from './command';` et insérer `commandResource` dans `RESOURCES` entre `botResource` et `interactionResource`.

- [ ] **Step 4: Run tests to verify they pass**

Run: `npx vitest run test/action`
Expected: PASS. Si `test/action/panel.test.ts` ou `node.test.ts` comptent les ressources ou imposent un tri, adapter l'attendu (la ressource « Command » s'insère entre « Bot » et « Interaction » par ordre alphabétique).

- [ ] **Step 5: Commit**

```bash
npm run lint && npx tsc --noEmit
git add nodes test
git commit -m "feat: add the Command resource to the Discord Bot node"
```

---

### Task 10: Interaction → Autocomplete Choices

**Files:**
- Modify: `nodes/DiscordBot/resources/interaction/index.ts`
- Test: `test/action/interaction.test.ts` (compléter)

**Interfaces:**
- Consumes: `autocompleteResponse` (Task 3), `normalizeChoices` (Task 3), `claimFirstAnswer`, `currentState`, `operation`, `acknowledged` (helpers locaux du fichier).
- Produces: opération `autocompleteChoices` dans `interactionResource`.

- [ ] **Step 1: Write the failing test**

Ajouter à `test/action/interaction.test.ts` (reprendre les helpers déjà présents dans ce fichier pour construire le contexte et le store ; ci-dessous la forme attendue — adapter les noms d'import locaux à ceux du fichier) :

```ts
describe('Autocomplete Choices', () => {
	const ANSWER = { interactionId: 'i1', interactionToken: CODE, applicationId: 'app' };
	const callback = `/interactions/i1/${CODE}/callback`;

	function autocompleteOperation() {
		const found = interactionResource.operations.find((entry) => entry.value === 'autocompleteChoices');
		if (found === undefined) throw new Error('missing operation');
		return found;
	}

	it('answers with the choices and records the answer', async () => {
		const rest = new FakeRest();
		const store = new InteractionStateStore();
		store.add({ id: 'i1', token: CODE, applicationId: 'app', kind: 'autocomplete' });
		const context = fakeContext(
			{ ...ANSWER, choices: [{ name: 'Dark', value: 'dark' }, 'light'] },
			{ rest, interactions: store },
		);
		expect(await autocompleteOperation().execute(context, 0)).toEqual({
			json: { success: true, interaction_id: 'i1', response: 'autocomplete' },
		});
		expect(rest.calls).toEqual([
			{
				method: 'POST',
				route: callback,
				body: {
					type: 8,
					data: {
						choices: [
							{ name: 'Dark', value: 'dark' },
							{ name: 'light', value: 'light' },
						],
					},
				},
			},
		]);
		expect(store.get('i1')?.ack).toBe('autocompleted');
	});

	it('fails with an explicit error when the empty list was already sent', async () => {
		const rest = new FakeRest();
		const store = new InteractionStateStore();
		store.add({ id: 'i1', token: CODE, applicationId: 'app', kind: 'autocomplete' });
		store.tryAcknowledge('i1', 'autocompleted');
		const context = fakeContext({ ...ANSWER, choices: ['a'] }, { rest, interactions: store });
		await expect(autocompleteOperation().execute(context, 0)).rejects.toThrow(/already answered/);
		expect(rest.calls).toEqual([]);
	});

	it('refuses an interaction that is not an autocomplete', async () => {
		const store = new InteractionStateStore();
		store.add({ id: 'i1', token: CODE, applicationId: 'app', kind: 'button' });
		const context = fakeContext({ ...ANSWER, choices: ['a'] }, { interactions: store });
		await expect(autocompleteOperation().execute(context, 0)).rejects.toThrow(
			/only answers autocomplete/,
		);
	});

	it('sends the answer for an interaction missing from the store', async () => {
		const rest = new FakeRest();
		const context = fakeContext({ ...ANSWER, choices: ['a'] }, { rest });
		await autocompleteOperation().execute(context, 0);
		expect(rest.calls).toHaveLength(1);
	});
});
```

- [ ] **Step 2: Run test to verify it fails**

Run: `npx vitest run test/action/interaction.test.ts`
Expected: FAIL — opération `autocompleteChoices` absente.

- [ ] **Step 3: Write the implementation**

Dans `nodes/DiscordBot/resources/interaction/index.ts` :

1. Imports : ajouter `import { normalizeChoices } from '../../../../shared/commands/autocomplete';` et `autocompleteResponse` à la liste importée de `shared/interactions/respond`.
2. Avant `const editReply = operation(` ajouter :

```ts
const autocompleteChoices = operation(
	'autocompleteChoices',
	'Autocomplete Choices',
	'Answer an autocomplete with choices',
	'Send the suggestions for the option the user is typing; they must arrive within about 3 seconds',
	[
		{
			displayName: 'Choices',
			name: 'choices',
			type: 'json',
			default: '={{ $json.choices ?? [] }}',
			description:
				'Array of strings, numbers or { "name": …, "value": … } pairs; the first 25 are sent',
		},
	],
	async (context, itemIndex, ref) => {
		const choices = normalizeChoices(context.getNodeParameter('choices', itemIndex, []));
		if (ref.record !== undefined && ref.record.kind !== 'autocomplete') {
			throw new DiscordInputError(
				'Autocomplete Choices only answers autocomplete interactions',
				'Use it on the Autocomplete output of a slash command trigger',
			);
		}
		if (!claimFirstAnswer(context, ref, 'autocompleted')) {
			throw new DiscordInputError(
				`The autocomplete was already answered (${currentState(context, ref)})`,
				'Discord needs the choices within about 3 seconds; the trigger sends an empty list after 2.5 seconds',
			);
		}
		await context.withRest(
			async (rest) =>
				await sendInteractionResponse(
					rest,
					ref.id,
					ref.token,
					autocompleteResponse(choices),
				),
		);
		return acknowledged(ref, 'autocomplete');
	},
);
```
3. Ajouter `autocompleteChoices` à la liste `operations` de `interactionResource` (après `updateMessage`).

- [ ] **Step 4: Run tests to verify they pass**

Run: `npx vitest run test/action`
Expected: PASS.

- [ ] **Step 5: Commit**

```bash
npm run lint && npx tsc --noEmit
git add nodes test
git commit -m "feat: add the Autocomplete Choices answer to the Interaction resource"
```

---

### Task 11: Documentation, specs, mémoire et vérification finale

**Files:**
- Modify: `README.md`, `docs/superpowers/specs/2026-10-02-phase-3-commands-design.md`, `docs/superpowers/specs/2026-10-01-discord-bot-nodes-design.md`
- Modify (hors dépôt) : `C:\Users\JUSTONEMONKEY\.claude\projects\F--Test-Dev-n8n-nodes-discord\memory\discord-nodes-roadmap.md`

**Interfaces:** aucune.

- [ ] **Step 1: README**

Dans `README.md` :
- Section « Discord Bot Trigger » : après « Buttons, select menus and modals », ajouter une section « Commands » qui décrit : les trois événements (`Command: Slash / User Context / Message Context`), le mode **Register Command** (enregistrement à l'activation, un POST seulement si la définition a changé, l'activation échoue avec le message de Discord si elle est refusée) et **Existing Command**, les options en éditeur et en JSON (sous-commandes, `n8n_suggestions`), la portée globale ou serveurs (les commandes globales mettent un moment à apparaître), **Delete on Deactivation** (désactivé par défaut ; enregistrer un workflow le désactive aussi), le routage par chemin (`config set`), l'ACK par défaut Defer reply, l'autocomplete (suggestions statiques ou sortie **Autocomplete** + **Interaction → Autocomplete Choices**, liste vide envoyée après 2,5 s), les menus contextuels (`target`).
- Tableau des ressources du node d'action : ajouter la ligne `| Command | Create, Edit, Get, Get Many, Delete, Overwrite All |` et ajouter **Autocomplete Choices** à la ligne Interaction.
- Rappeler dans les notes de déploiement (section Interactions) que l'**Interactions Endpoint URL doit rester vide** dans le Developer Portal, sinon Discord n'envoie plus les interactions par la gateway.
- Section « Roadmap » : Phase 3 faite (hors Launch Activity et Entry Point, reportés).

- [ ] **Step 2: Specs**

- Dans `docs/superpowers/specs/2026-10-02-phase-3-commands-design.md` : §4 — remplacer « **Sortie `Autocomplete`** : ajoutée seulement si au moins une option est en mode « le workflow répond ». » par « **Autocomplete Output** (interrupteur du trigger, slash seulement) : ajoute une sortie `Autocomplete` ; une option sans suggestions statiques exige cet interrupteur, sinon l'activation échoue. » ; §5.3 et §7 : même précision. §5.2 : `target` est un objet `{ id, user, member, message }` (les champs non pertinents sont `null`).
- Dans `docs/superpowers/specs/2026-10-01-discord-bot-nodes-design.md` : §6.1 et §6.2 reçoivent la note « Une commande par trigger ; l'échec d'enregistrement fait échouer l'activation (spec Phase 3) » ; §6.3 : retirer « Launch Activity » de la liste des opérations (« reporté, voir spec Phase 3 »).

- [ ] **Step 3: Vérification automatique complète**

Run: `npm test && npm run lint && npm run build`
Expected: tout vert. Noter le nombre de tests (au moins 392 + les nouveaux).

- [ ] **Step 4: Mémoire**

Mettre à jour `discord-nodes-roadmap.md` : Phase 3 implémentée sur `feat/phase-3-commands` (date du jour), tests verts, test E2E manuel (spec §9, sept vérifications) en attente ; mineurs différés connus de la phase 3 (à compléter après la revue) ; Activities et Entry Point toujours reportés.

- [ ] **Step 5: Test E2E manuel avec un vrai bot (à faire par la personne, ne pas simuler)**

Suivre la section 9 de la spec Phase 3 : (1) slash avec sous-commande + autocomplete statique, (2) autocomplete en mode workflow (réponse puis liste vide si trop lent), (3) menus contextuels utilisateur et message, (4) commande qui ouvre un modal, (5) réactivation sans changement (aucun POST dans les logs), (6) activation avec une définition refusée par Discord, (7) ressource Command (Create, Get Many, Edit, Delete, Overwrite All). Consigner le résultat dans la mémoire.

- [ ] **Step 6: Commit**

```bash
git add README.md docs
git commit -m "docs: document commands, the Command resource and autocomplete"
```

---

## Self-Review

**1. Couverture de la spec** (`2026-10-02-phase-3-commands-design.md`)

| Exigence | Tâche |
|---|---|
| §1 critères 1–3 (slash + sous-commandes + autocomplete, menus contextuels, modal depuis une commande) | 2, 4, 7, 8 (le modal passe par l'ACK `modal` et le trigger `Modal Submitted` de la Phase 2b ; test en Task 4) |
| §1 critère 4 (ressource Command) | 9 |
| §2 décisions (une commande par trigger, UI + JSON, six opérations, autocomplete, activation en échec) | 1, 6, 7, 8, 9 |
| §3 architecture | File Structure ci-dessus, tâches 1–10 |
| §4 paramètres du trigger (mode, définition, portée, suppression, routage, ACK, sortie Autocomplete) | 6, 7 (écart de l'interrupteur documenté en tête et en Task 11) |
| §5.1 activation (validation, GET + comparaison + POST, échec, claim, suppression, doublon) | 1, 5, 8 |
| §5.2 exécution (clé par chemin, ACK par défaut, item) | 2, 4, 7 |
| §5.3 autocomplete (statique, workflow, liste vide à 2,5 s) | 3, 4, 7, 8 |
| §6 Command resource + Autocomplete Choices | 9, 10 |
| §7 gestion des erreurs | 1 (validation), 4 (autocomplete non autorisé), 8 (activation), 10 (réponse tardive) |
| §8 tests, §9 E2E | chaque tâche, 11 |
| §10 modifications des specs | 11 |

**2. Placeholders :** aucun « TBD » ; chaque étape contient le code. Deux endroits renvoient à des **adaptations d'attentes de tests existants** (Task 2 étape 4, Task 7 étape 1, Task 9 étape 4) car les chiffres exacts dépendent de tests déjà présents ; la consigne dit précisément quoi changer.

**3. Cohérence des types :** `Choice` (Task 1) est repris par `autocomplete.ts` et le routeur ; `AutocompleteSource` / `autocompleteKey` (Task 1) sont utilisés par `readCommandSettings` (Task 7) ; `RegisteredCommand` (Task 5) est consommé par le trigger (Task 8) ; `InteractionClaim.match(key, kind)` et `ackFor(match, interaction)` (Task 4) sont ceux implémentés par `createCommandClaim` (Task 7) ; `AckState 'autocompleted'` (Task 3) est celui utilisé par le routeur (Task 4) et l'opération Respond (Task 10) ; `commandProperties` (Task 6) est utilisé par le trigger (Task 7) et la ressource (Task 9) avec les mêmes noms de paramètres que `readCommandInput`.

**4. Review Focus :** les cinq lignes ont chacune un test : (1) Task 1 `sameDefinition` + Task 8 « does not post again » ; (2) Task 4 « answers an empty list… excluded user » ; (3) Task 1 (noms) + Task 7 « claims a context menu command by its exact name » ; (4) Task 8 « fails the activation… keeps no connection or claim » ; (5) Task 4 « sends nothing when the workflow answered before the delay » + Task 10 « fails with an explicit error when the empty list was already sent ».
