# Phase 1 — Fondation (connexion partagée + Discord Bot Trigger) Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Livrer le package `@justonemonkey/n8n-nodes-discord` avec le credential Discord, le gestionnaire de connexion Gateway partagé (une connexion par token) et un Discord Bot Trigger couvrant les 95 événements avec filtres.

**Architecture:** Un registre global (`globalThis[Symbol.for(...)]`) fournit une `DiscordConnection` par hash de token. Elle pilote un client discord.js via l'adaptateur `GatewayClient`. Chaque paquet brut passe dans l'`EventPipeline` : l'`EntityStore` garde l'ancien état au format API, des handlers par type de paquet produisent les événements normalisés, et des événements dérivés s'y ajoutent. Les événements sont ensuite distribués aux abonnés (triggers), qui les filtrent via un `FilterContext`.

**Tech Stack:** TypeScript 5.9 strict, discord.js 14.27.0, n8n-workflow 2.16 (peer), @n8n/node-cli 0.33.1 (build/lint), vitest 5.0.3.

**Spec:** `docs/superpowers/specs/2026-10-01-discord-bot-nodes-design.md` (sections 3, 4, 5, 8, 11, 12 — Phase 1). Inventaire : `docs/discord-js-14.27-inventory.md`.

## Global Constraints

- `discord.js` épinglé exactement à `14.27.0` : c'est la seule dépendance runtime.
- `package.json > n8n.strict: false`. `eslint.config.mjs` étend `configWithoutCloudSupport` et désactive `@n8n/community-nodes/no-runtime-dependencies` pour `package.json`, car cette règle reste active même hors mode cloud.
- TypeScript strict, aucun `any` écrit. Les casts de payloads sont centralisés dans `shared/events/json.ts` ; les tests peuvent caster leurs fixtures.
- Tous les types Discord s'importent depuis `'discord.js'`, qui ré-exporte `discord-api-types/v10`. Ne jamais importer `discord-api-types` directement.
- Dans un bloc `catch`, dans tout fichier `.ts` : ne jamais `throw` l'erreur capturée ni un `new Error(...)`. Seuls `NodeOperationError` / `NodeApiError` sont autorisés (règle `require-node-api-error`). Un `throw` hors `catch` ou un `reject(...)` restent autorisés.
- Pas de `console` : les logs passent par `LoggerProxy` (`n8n-workflow`) ou le logger injecté.
- Libellés UI en anglais et en Title Case. Descriptions de booléens commençant par « Whether ». Descriptions d'une seule phrase, sans point final. Listes littérales d'options triées alphabétiquement.
- Sorties au format JSON de l'API Discord (snake_case).
- Style Prettier du repo : tabulations, quotes simples, `printWidth` 100.
- `npm test`, `npm run lint` et `npm run build` passent à la fin de chaque tâche. Le lint peut signaler des warnings, mais aucune erreur.
- Commits : message conventionnel + ligne `Co-Authored-By: Claude Opus 5.5 (1M context) <noreply@anthropic.com>`.

## Review Focus

1. **Le bot qui déclenche ses propres triggers**, et donc une boucle de réponses : `Ignore Own Events` est actif par défaut et écarte tout événement dont l'auteur est le bot. → test en Task 7.
2. **Un paquet `*_UPDATE` / `*_DELETE` pour une entité jamais vue** (avant l'hydratation, serveur inconnu) : pas de crash, `old: null`, et `partial: true` pour les updates. → test en Task 4.
3. **Des valeurs de filtres restées dans les paramètres** après un changement d'événement : elles sont ignorées si elles ne s'appliquent pas à l'événement choisi. → test en Task 7.
4. **Une désactivation puis réactivation rapide** d'un workflow (sauvegarde) réutilise la connexion sans nouveau login. → test en Task 8.
5. **Un rechargement du module** (hot-reload en dev) : l'ancien registre est fermé et remplacé, sans double session Gateway. → test en Task 9.

## File Structure

| Fichier | Responsabilité |
|---|---|
| `package.json`, `eslint.config.mjs`, `tsconfig.json`, `vitest.config.ts`, `.github/workflows/ci.yml` | Outillage : strict off, discord.js, vitest, `shared/` compilé, tests en CI |
| `icons/discord.svg`, `icons/discord.dark.svg` | Icônes du credential et des nodes |
| `credentials/DiscordBotApi.credentials.ts` | Token, intents privilégiés, présence initiale, cache ; test `GET /users/@me` |
| `shared/connection/options.ts` | Credential → `ConnectionOptions`, clé de connexion (sha256), empreinte des réglages |
| `shared/connection/intents.ts` | Bitfield d'intents |
| `shared/connection/errors.ts` | `DiscordConnectionError`, codes de fermeture fatals, conversion en `NodeOperationError` |
| `shared/connection/client.ts` | Interface `GatewayClient` + adaptateur discord.js |
| `shared/connection/DiscordConnection.ts` | Cycle de vie d'une connexion, abonnés, baux, dispatch |
| `shared/connection/registry.ts` | Registre global des connexions |
| `shared/events/json.ts` | Type `JsonObject` et accès sûrs aux payloads |
| `shared/events/types.ts` | `NormalizedEvent` |
| `shared/events/catalog.ts` | Les 95 événements : nom, libellé, paquets, intents, filtres |
| `shared/events/store.ts` | `EntityStore` d'objets API bruts (keyed, listes, messages LRU+TTL) |
| `shared/events/diff.ts` | Calcul de `changes` |
| `shared/events/handlers/*.ts` | Un module de handlers de paquets par domaine |
| `shared/events/pipeline.ts` | Paquet → événements normalisés (+ dérivés + raw) |
| `shared/events/derived.ts` | Événements dérivés (rôles, timeout, boost, vocal, DM, mention) |
| `shared/events/context.ts` | `FilterContext` extrait d'un événement |
| `shared/events/filters.ts` | Paramètres du node → `TriggerFilters`, puis évaluation |
| `nodes/DiscordBotTrigger/description.ts` | Propriétés UI générées depuis le catalogue |
| `nodes/DiscordBotTrigger/output.ts` | Événement → item n8n (+ téléchargement des pièces jointes) |
| `nodes/DiscordBotTrigger/DiscordBotTrigger.node.ts` (+ `.node.json`) | Le node trigger |
| `test/**` | Tests vitest + fixtures (`test/helpers/`) |

---

### Task 1 : Socle du package, credential, options et intents

**Files:**
- Delete: `nodes/Example/`, `nodes/GithubIssues/`, `credentials/GithubIssuesApi.credentials.ts`, `credentials/GithubIssuesOAuth2Api.credentials.ts`, `icons/github.svg`, `icons/github.dark.svg`, `README_TEMPLATE.md`
- Modify: `package.json`, `eslint.config.mjs`, `tsconfig.json`, `.github/workflows/ci.yml`
- Create: `vitest.config.ts`, `icons/discord.svg`, `icons/discord.dark.svg`, `credentials/DiscordBotApi.credentials.ts`, `shared/connection/options.ts`, `shared/connection/intents.ts`
- Test: `test/connection/options.test.ts`, `test/connection/intents.test.ts`

**Interfaces:**
- Produces :
  - `interface PrivilegedIntents { guildMembers: boolean; guildPresences: boolean; messageContent: boolean }`
  - `interface ConnectionOptions { token: string; privilegedIntents: PrivilegedIntents; presence: PresenceData; messageCacheSize: number; messageCacheLifetimeSeconds: number }`
  - `parseCredentials(raw: ICredentialDataDecryptedObject): ConnectionOptions`
  - `connectionKey(token: string): string` (sha256 hex)
  - `optionsFingerprint(options: ConnectionOptions): string`
  - `DEFAULT_MESSAGE_CACHE_SIZE = 100`, `DEFAULT_MESSAGE_CACHE_LIFETIME_SECONDS = 3600`
  - `NON_PRIVILEGED_INTENTS: readonly GatewayIntentBits[]`
  - `computeIntents(privileged: PrivilegedIntents): number`
  - Credential n8n `discordBotApi`, avec les champs `botToken`, `intentGuildMembers`, `intentGuildPresences`, `intentMessageContent`, `presenceStatus`, `activityType`, `activityName`, `activityUrl`, `messageCacheSize`, `messageCacheLifetime`.

- [ ] **Step 1 : Supprimer les exemples du starter**

```bash
git rm -r -q nodes/Example nodes/GithubIssues credentials/GithubIssuesApi.credentials.ts credentials/GithubIssuesOAuth2Api.credentials.ts icons/github.svg icons/github.dark.svg README_TEMPLATE.md
```

- [ ] **Step 2 : Remplacer `package.json`**

```json
{
	"name": "@justonemonkey/n8n-nodes-discord",
	"version": "0.1.0",
	"description": "n8n community nodes for Discord bots built on discord.js: every gateway event over one shared connection per bot token",
	"license": "MIT",
	"homepage": "https://github.com/JustOMonkey/n8n-nodes-discord",
	"keywords": [
		"n8n-community-node-package",
		"discord",
		"discord.js",
		"discord-bot"
	],
	"author": {
		"name": "JUSTONEMONKEY",
		"email": "contact@justonemonkey.space"
	},
	"repository": {
		"type": "git",
		"url": "https://github.com/JustOMonkey/n8n-nodes-discord.git"
	},
	"scripts": {
		"build": "n8n-node build",
		"build:watch": "tsc --watch",
		"dev": "n8n-node dev",
		"lint": "n8n-node lint",
		"lint:fix": "n8n-node lint --fix",
		"test": "vitest run",
		"test:watch": "vitest",
		"release": "n8n-node release",
		"prepublishOnly": "n8n-node prerelease"
	},
	"files": [
		"dist"
	],
	"publishConfig": {
		"access": "public"
	},
	"n8n": {
		"n8nNodesApiVersion": 1,
		"strict": false,
		"credentials": [
			"dist/credentials/DiscordBotApi.credentials.js"
		],
		"nodes": []
	},
	"dependencies": {
		"discord.js": "14.27.0"
	},
	"devDependencies": {
		"@n8n/node-cli": "*",
		"@types/node": "22.20.4",
		"eslint": "9.39.4",
		"prettier": "3.8.3",
		"release-it": "20.2.0",
		"typescript": "5.9.3",
		"vitest": "5.0.3"
	},
	"peerDependencies": {
		"n8n-workflow": "*"
	}
}
```

- [ ] **Step 3 : Installer les dépendances**

Run : `npm install`
Attendu : fin sans erreur ; `node_modules/discord.js/package.json` contient `"version": "14.27.0"`. Vérifier avec `node -p "require('discord.js/package.json').version"` → `14.27.0`.

- [ ] **Step 4 : Configurer ESLint, TypeScript et vitest**

`eslint.config.mjs` :

```js
import { configWithoutCloudSupport } from '@n8n/node-cli/eslint';

export default [
	...configWithoutCloudSupport,
	{
		files: ['package.json'],
		rules: {
			// discord.js is the core of this package, which is therefore self-hosted only (see README).
			'@n8n/community-nodes/no-runtime-dependencies': 'off',
		},
	},
];
```

Dans `tsconfig.json`, remplacer la ligne `include` par :

```json
	"include": ["credentials/**/*", "nodes/**/*", "nodes/**/*.json", "shared/**/*", "package.json"]
```

`vitest.config.ts` :

```ts
import { defineConfig } from 'vitest/config';

export default defineConfig({
	test: {
		include: ['test/**/*.test.ts'],
		environment: 'node',
	},
});
```

Dans `.github/workflows/ci.yml`, ajouter après l'étape « Run lint » :

```yaml
      - name: Run tests
        run: npm test
```

- [ ] **Step 5 : Récupérer l'icône Discord utilisée par n8n**

```bash
curl -fsSL https://raw.githubusercontent.com/n8n-io/n8n/master/packages/nodes-base/nodes/Discord/discord.svg -o icons/discord.svg
cp icons/discord.svg icons/discord.dark.svg
```

Attendu : `icons/discord.svg` commence par `<svg`.

- [ ] **Step 6 : Écrire les tests en échec**

`test/connection/options.test.ts` :

```ts
import { ActivityType } from 'discord.js';
import { describe, expect, it } from 'vitest';
import {
	connectionKey,
	DEFAULT_MESSAGE_CACHE_LIFETIME_SECONDS,
	DEFAULT_MESSAGE_CACHE_SIZE,
	optionsFingerprint,
	parseCredentials,
} from '../../shared/connection/options';

describe('parseCredentials', () => {
	it('reads the trimmed token and the privileged intents', () => {
		const options = parseCredentials({
			botToken: '  abc  ',
			intentGuildMembers: true,
			intentGuildPresences: false,
			intentMessageContent: true,
		});
		expect(options.token).toBe('abc');
		expect(options.privilegedIntents).toEqual({
			guildMembers: true,
			guildPresences: false,
			messageContent: true,
		});
	});

	it('falls back to the cache defaults', () => {
		const options = parseCredentials({ botToken: 't' });
		expect(options.messageCacheSize).toBe(DEFAULT_MESSAGE_CACHE_SIZE);
		expect(options.messageCacheLifetimeSeconds).toBe(DEFAULT_MESSAGE_CACHE_LIFETIME_SECONDS);
	});

	it('keeps an explicit zero cache size', () => {
		expect(parseCredentials({ botToken: 't', messageCacheSize: 0 }).messageCacheSize).toBe(0);
	});

	it('defaults the presence to online without activity', () => {
		expect(parseCredentials({ botToken: 't' }).presence).toEqual({ status: 'online' });
	});

	it('builds a presence with an activity', () => {
		const options = parseCredentials({
			botToken: 't',
			presenceStatus: 'dnd',
			activityType: 'watching',
			activityName: 'the logs',
		});
		expect(options.presence).toEqual({
			status: 'dnd',
			activities: [{ name: 'the logs', type: ActivityType.Watching }],
		});
	});

	it('maps a custom status to the state field', () => {
		const options = parseCredentials({ botToken: 't', activityType: 'custom', activityName: 'Helping' });
		expect(options.presence).toEqual({
			status: 'online',
			activities: [{ name: 'Custom Status', state: 'Helping', type: ActivityType.Custom }],
		});
	});

	it('adds the stream URL for streaming activities', () => {
		const options = parseCredentials({
			botToken: 't',
			activityType: 'streaming',
			activityName: 'Live',
			activityUrl: 'https://twitch.tv/x',
		});
		expect(options.presence.activities).toEqual([
			{ name: 'Live', type: ActivityType.Streaming, url: 'https://twitch.tv/x' },
		]);
	});

	it('ignores an activity without text', () => {
		const options = parseCredentials({ botToken: 't', activityType: 'playing', activityName: '' });
		expect(options.presence).toEqual({ status: 'online' });
	});
});

describe('connectionKey', () => {
	it('is a stable sha256 that never contains the token', () => {
		const key = connectionKey('secret-token');
		expect(key).toMatch(/^[0-9a-f]{64}$/);
		expect(key).toBe(connectionKey('secret-token'));
		expect(key).not.toContain('secret-token');
		expect(connectionKey('other-token')).not.toBe(key);
	});
});

describe('optionsFingerprint', () => {
	it('ignores the token but reflects the settings', () => {
		const a = parseCredentials({ botToken: 'a', intentGuildMembers: true });
		const b = parseCredentials({ botToken: 'b', intentGuildMembers: true });
		const c = parseCredentials({ botToken: 'a', intentGuildMembers: false });
		expect(optionsFingerprint(a)).toBe(optionsFingerprint(b));
		expect(optionsFingerprint(a)).not.toBe(optionsFingerprint(c));
	});
});
```

`test/connection/intents.test.ts` :

```ts
import { GatewayIntentBits } from 'discord.js';
import { describe, expect, it } from 'vitest';
import { computeIntents, NON_PRIVILEGED_INTENTS } from '../../shared/connection/intents';

const NONE = { guildMembers: false, guildPresences: false, messageContent: false };

describe('computeIntents', () => {
	it('enables every non-privileged intent by default', () => {
		expect(computeIntents(NONE)).toBe(53575421);
	});

	it('never enables a privileged intent unless asked', () => {
		const bits = computeIntents(NONE);
		for (const intent of [
			GatewayIntentBits.GuildMembers,
			GatewayIntentBits.GuildPresences,
			GatewayIntentBits.MessageContent,
		]) {
			expect(bits & intent).toBe(0);
		}
	});

	it('adds each privileged intent independently', () => {
		const withContent = computeIntents({ ...NONE, messageContent: true });
		expect(withContent & GatewayIntentBits.MessageContent).toBe(GatewayIntentBits.MessageContent);
		expect(withContent & GatewayIntentBits.GuildMembers).toBe(0);
		expect(computeIntents({ guildMembers: true, guildPresences: true, messageContent: true })).toBe(
			53608447,
		);
	});

	it('lists 18 distinct non-privileged intents', () => {
		expect(new Set(NON_PRIVILEGED_INTENTS).size).toBe(18);
	});
});
```

- [ ] **Step 7 : Vérifier que les tests échouent**

Run : `npx vitest run test/connection`
Attendu : FAIL, avec « Failed to resolve import "../../shared/connection/options" ».

- [ ] **Step 8 : Implémenter `shared/connection/options.ts`**

```ts
import { createHash } from 'node:crypto';
import { ActivityType, type PresenceData, type PresenceStatusData } from 'discord.js';
import type { ICredentialDataDecryptedObject } from 'n8n-workflow';

export interface PrivilegedIntents {
	guildMembers: boolean;
	guildPresences: boolean;
	messageContent: boolean;
}

export interface ConnectionOptions {
	token: string;
	privilegedIntents: PrivilegedIntents;
	presence: PresenceData;
	messageCacheSize: number;
	messageCacheLifetimeSeconds: number;
}

export const DEFAULT_MESSAGE_CACHE_SIZE = 100;
export const DEFAULT_MESSAGE_CACHE_LIFETIME_SECONDS = 3600;

const ACTIVITY_TYPES: Readonly<Partial<Record<string, ActivityType>>> = {
	playing: ActivityType.Playing,
	streaming: ActivityType.Streaming,
	listening: ActivityType.Listening,
	watching: ActivityType.Watching,
	competing: ActivityType.Competing,
	custom: ActivityType.Custom,
};

const STATUSES: readonly PresenceStatusData[] = ['online', 'idle', 'dnd', 'invisible'];

function readString(raw: ICredentialDataDecryptedObject, key: string): string {
	const value = raw[key];
	return typeof value === 'string' ? value.trim() : '';
}

function readCount(raw: ICredentialDataDecryptedObject, key: string, fallback: number): number {
	const value = raw[key];
	return typeof value === 'number' && Number.isFinite(value) && value >= 0
		? Math.floor(value)
		: fallback;
}

function readPresence(raw: ICredentialDataDecryptedObject): PresenceData {
	const statusValue = readString(raw, 'presenceStatus');
	const presence: PresenceData = {
		status: STATUSES.find((status) => status === statusValue) ?? 'online',
	};
	const type = ACTIVITY_TYPES[readString(raw, 'activityType')];
	const text = readString(raw, 'activityName');
	if (type === undefined || text === '') {
		return presence;
	}
	if (type === ActivityType.Custom) {
		return { ...presence, activities: [{ name: 'Custom Status', state: text, type }] };
	}
	const url = readString(raw, 'activityUrl');
	if (type === ActivityType.Streaming && url !== '') {
		return { ...presence, activities: [{ name: text, type, url }] };
	}
	return { ...presence, activities: [{ name: text, type }] };
}

export function parseCredentials(raw: ICredentialDataDecryptedObject): ConnectionOptions {
	return {
		token: readString(raw, 'botToken'),
		privilegedIntents: {
			guildMembers: raw.intentGuildMembers === true,
			guildPresences: raw.intentGuildPresences === true,
			messageContent: raw.intentMessageContent === true,
		},
		presence: readPresence(raw),
		messageCacheSize: readCount(raw, 'messageCacheSize', DEFAULT_MESSAGE_CACHE_SIZE),
		messageCacheLifetimeSeconds: readCount(
			raw,
			'messageCacheLifetime',
			DEFAULT_MESSAGE_CACHE_LIFETIME_SECONDS,
		),
	};
}

/** Registry key for a token: the token itself never leaves the credential. */
export function connectionKey(token: string): string {
	return createHash('sha256').update(token).digest('hex');
}

/** Every setting except the token, to detect credentials sharing a token but not their settings. */
export function optionsFingerprint(options: ConnectionOptions): string {
	return JSON.stringify({
		privilegedIntents: options.privilegedIntents,
		presence: options.presence,
		messageCacheSize: options.messageCacheSize,
		messageCacheLifetimeSeconds: options.messageCacheLifetimeSeconds,
	});
}
```

- [ ] **Step 9 : Implémenter `shared/connection/intents.ts`**

```ts
import { GatewayIntentBits } from 'discord.js';
import type { PrivilegedIntents } from './options';

/** Always requested, so adding a trigger never forces a reconnection with new intents. */
export const NON_PRIVILEGED_INTENTS: readonly GatewayIntentBits[] = [
	GatewayIntentBits.Guilds,
	GatewayIntentBits.GuildModeration,
	GatewayIntentBits.GuildExpressions,
	GatewayIntentBits.GuildIntegrations,
	GatewayIntentBits.GuildWebhooks,
	GatewayIntentBits.GuildInvites,
	GatewayIntentBits.GuildVoiceStates,
	GatewayIntentBits.GuildMessages,
	GatewayIntentBits.GuildMessageReactions,
	GatewayIntentBits.GuildMessageTyping,
	GatewayIntentBits.DirectMessages,
	GatewayIntentBits.DirectMessageReactions,
	GatewayIntentBits.DirectMessageTyping,
	GatewayIntentBits.GuildScheduledEvents,
	GatewayIntentBits.AutoModerationConfiguration,
	GatewayIntentBits.AutoModerationExecution,
	GatewayIntentBits.GuildMessagePolls,
	GatewayIntentBits.DirectMessagePolls,
];

export function computeIntents(privileged: PrivilegedIntents): number {
	let bits = NON_PRIVILEGED_INTENTS.reduce((accumulator, intent) => accumulator | intent, 0);
	if (privileged.guildMembers) {
		bits |= GatewayIntentBits.GuildMembers;
	}
	if (privileged.guildPresences) {
		bits |= GatewayIntentBits.GuildPresences;
	}
	if (privileged.messageContent) {
		bits |= GatewayIntentBits.MessageContent;
	}
	return bits;
}
```

- [ ] **Step 10 : Vérifier que les tests passent**

Run : `npx vitest run test/connection`
Attendu : PASS (12 tests).

- [ ] **Step 11 : Créer `credentials/DiscordBotApi.credentials.ts`**

```ts
import type {
	IAuthenticateGeneric,
	Icon,
	ICredentialTestRequest,
	ICredentialType,
	INodeProperties,
} from 'n8n-workflow';

export class DiscordBotApi implements ICredentialType {
	name = 'discordBotApi';

	displayName = 'Discord Bot API';

	icon: Icon = { light: 'file:../icons/discord.svg', dark: 'file:../icons/discord.dark.svg' };

	documentationUrl = 'https://github.com/JustOMonkey/n8n-nodes-discord#credentials';

	properties: INodeProperties[] = [
		{
			displayName: 'Bot Token',
			name: 'botToken',
			type: 'string',
			typeOptions: { password: true },
			required: true,
			default: '',
			description: 'Discord Developer Portal → your application → Bot → Reset Token',
		},
		{
			displayName:
				'Privileged intents must also be enabled in the Discord Developer Portal (Bot → Privileged Gateway Intents), otherwise Discord refuses the connection',
			name: 'intentsNotice',
			type: 'notice',
			default: '',
		},
		{
			displayName: 'Server Members Intent',
			name: 'intentGuildMembers',
			type: 'boolean',
			default: false,
			description: 'Whether to receive member join, leave and update events',
		},
		{
			displayName: 'Presence Intent',
			name: 'intentGuildPresences',
			type: 'boolean',
			default: false,
			description: 'Whether to receive status and activity updates of members',
		},
		{
			displayName: 'Message Content Intent',
			name: 'intentMessageContent',
			type: 'boolean',
			default: false,
			description:
				'Whether to receive the content, embeds, attachments and components of server messages',
		},
		{
			displayName: 'Initial Status',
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
			displayName: 'Initial Activity Type',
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
		{
			displayName: 'Initial Activity Text',
			name: 'activityName',
			type: 'string',
			default: '',
			displayOptions: { hide: { activityType: ['none'] } },
		},
		{
			displayName: 'Stream URL',
			name: 'activityUrl',
			type: 'string',
			default: '',
			placeholder: 'https://twitch.tv/your-channel',
			displayOptions: { show: { activityType: ['streaming'] } },
		},
		{
			displayName: 'Message Cache Size',
			name: 'messageCacheSize',
			type: 'number',
			typeOptions: { minValue: 0 },
			default: 100,
			description:
				'Messages kept per channel so that edit and delete events include the previous version',
		},
		{
			displayName: 'Message Cache Lifetime (Seconds)',
			name: 'messageCacheLifetime',
			type: 'number',
			typeOptions: { minValue: 0 },
			default: 3600,
			description: 'How long a cached message is kept; 0 keeps it until evicted by the size limit',
		},
	];

	authenticate: IAuthenticateGeneric = {
		type: 'generic',
		properties: {
			headers: {
				Authorization: '=Bot {{$credentials.botToken}}',
			},
		},
	};

	test: ICredentialTestRequest = {
		request: {
			baseURL: 'https://discord.com/api/v10',
			url: '/users/@me',
			method: 'GET',
		},
	};
}
```

- [ ] **Step 12 : Lint et build**

Run : `npm run lint`
Attendu : aucune erreur. Corriger ce que le lint signale sur le credential (ponctuation des descriptions, casse) sans changer le comportement.

Run : `npm run build`
Attendu : `dist/credentials/DiscordBotApi.credentials.js`, `dist/shared/connection/options.js` et `dist/icons/discord.svg` existent.

- [ ] **Step 13 : Commit**

```bash
git add -A package.json package-lock.json eslint.config.mjs tsconfig.json vitest.config.ts .github/workflows/ci.yml icons credentials shared test nodes README_TEMPLATE.md
git commit -m "feat: bootstrap discord package with bot credential, options and intents" -m "Co-Authored-By: Claude Opus 5.5 (1M context) <noreply@anthropic.com>"
```

---

### Task 2 : JSON helpers, type d'événement et catalogue des 95 événements

**Files:**
- Create: `shared/events/json.ts`, `shared/events/types.ts`, `shared/events/catalog.ts`
- Test: `test/events/json.test.ts`, `test/events/catalog.test.ts`

**Interfaces:**
- Consumes : rien.
- Produces :
  - `type JsonObject = { [key: string]: unknown }`
  - `toJson(value: object): JsonObject`, `toDataObject(value: JsonObject): IDataObject`, `isJsonObject(value: unknown): value is JsonObject`
  - `getString(source: JsonObject | undefined, key: string): string | undefined`, `getObject(source: JsonObject | undefined, key: string): JsonObject | undefined`
  - `objects(value: unknown): JsonObject[]`, `strings(value: unknown): string[]`, `withoutKeys(source: JsonObject, keys: readonly string[]): JsonObject`
  - `interface NormalizedEvent { name: string; gatewayType: string; data: JsonObject; source: JsonObject; old?: JsonObject | null; changes?: string[] | null; partial?: boolean }`
  - `type FilterKey` (16 clés), `interface EventDefinition { name; displayName; description; packets: readonly GatewayDispatchEvents[]; intents: readonly GatewayIntentBits[]; filters: readonly FilterKey[]; derived: boolean }`
  - `EVENT_CATALOG: readonly EventDefinition[]`, `getEventDefinition(name: string): EventDefinition | undefined`, `eventsWithFilter(key: FilterKey): string[]`, `eventsRequiring(intent: GatewayIntentBits): string[]`

- [ ] **Step 1 : Écrire les tests en échec**

`test/events/json.test.ts` :

```ts
import { describe, expect, it } from 'vitest';
import {
	getObject,
	getString,
	isJsonObject,
	objects,
	strings,
	withoutKeys,
} from '../../shared/events/json';

describe('json helpers', () => {
	it('recognises plain objects only', () => {
		expect(isJsonObject({})).toBe(true);
		expect(isJsonObject([])).toBe(false);
		expect(isJsonObject(null)).toBe(false);
		expect(isJsonObject('x')).toBe(false);
	});

	it('reads typed values safely', () => {
		const source = { name: 'a', count: 1, nested: { id: '1' } };
		expect(getString(source, 'name')).toBe('a');
		expect(getString(source, 'count')).toBeUndefined();
		expect(getString(undefined, 'name')).toBeUndefined();
		expect(getObject(source, 'nested')).toEqual({ id: '1' });
		expect(getObject(source, 'name')).toBeUndefined();
	});

	it('filters arrays by element type', () => {
		expect(objects([{ a: 1 }, 'x', null, [1]])).toEqual([{ a: 1 }]);
		expect(objects('nope')).toEqual([]);
		expect(strings(['a', 1, 'b'])).toEqual(['a', 'b']);
	});

	it('drops the given keys without mutating the source', () => {
		const source = { a: 1, b: 2, c: 3 };
		expect(withoutKeys(source, ['b'])).toEqual({ a: 1, c: 3 });
		expect(source).toEqual({ a: 1, b: 2, c: 3 });
	});
});
```

`test/events/catalog.test.ts` :

```ts
import { GatewayDispatchEvents, GatewayIntentBits } from 'discord.js';
import { describe, expect, it } from 'vitest';
import {
	EVENT_CATALOG,
	eventsRequiring,
	eventsWithFilter,
	getEventDefinition,
} from '../../shared/events/catalog';

describe('EVENT_CATALOG', () => {
	it('defines 95 events with unique names and labels', () => {
		expect(EVENT_CATALOG).toHaveLength(95);
		expect(new Set(EVENT_CATALOG.map((definition) => definition.name)).size).toBe(95);
		expect(new Set(EVENT_CATALOG.map((definition) => definition.displayName)).size).toBe(95);
	});

	it('prefixes every label with its category', () => {
		for (const definition of EVENT_CATALOG) {
			expect(definition.displayName).toMatch(/^[A-Z][A-Za-z ]+: [A-Z]/);
		}
	});

	it('only references real gateway packets', () => {
		const known = new Set<string>(Object.values(GatewayDispatchEvents));
		for (const definition of EVENT_CATALOG) {
			for (const packetType of definition.packets) {
				expect(known.has(packetType)).toBe(true);
			}
		}
	});

	it('covers every gateway packet except those handled elsewhere', () => {
		const covered = new Set<string>(EVENT_CATALOG.flatMap((definition) => definition.packets));
		const handledElsewhere = new Set([
			'READY',
			'RESUMED',
			'RATE_LIMITED',
			'CHANNEL_INFO',
			'INTERACTION_CREATE',
		]);
		const missing = Object.values(GatewayDispatchEvents).filter(
			(packetType) => !covered.has(packetType) && !handledElsewhere.has(packetType),
		);
		expect(missing).toEqual([]);
	});

	it('only leaves connection and raw events without packets', () => {
		const packetless = EVENT_CATALOG.filter((definition) => definition.packets.length === 0)
			.map((definition) => definition.name)
			.sort();
		expect(packetless).toEqual(['connectionStatus', 'raw']);
	});

	it('flags the derived events', () => {
		const derived = EVENT_CATALOG.filter((definition) => definition.derived)
			.map((definition) => definition.name)
			.sort();
		expect(derived).toEqual([
			'dmReceived',
			'memberBoostEnd',
			'memberBoostStart',
			'memberNicknameChanged',
			'memberRoleAdded',
			'memberRoleRemoved',
			'memberTimeout',
			'messageMentionsBot',
			'streamEnd',
			'streamStart',
			'voiceJoin',
			'voiceLeave',
			'voiceMove',
		]);
	});

	it('finds events by name', () => {
		expect(getEventDefinition('messageCreate')?.displayName).toBe('Message: Created');
		expect(getEventDefinition('nope')).toBeUndefined();
	});

	it('lists the events that only a privileged intent enables', () => {
		const members = eventsRequiring(GatewayIntentBits.GuildMembers);
		expect(members).toContain('guildMemberAdd');
		expect(members).toContain('memberRoleAdded');
		expect(members).toContain('threadMembersUpdate');
		expect(members).not.toContain('messageCreate');
		expect(members).not.toContain('guildMembersChunk');
		expect(eventsRequiring(GatewayIntentBits.GuildPresences)).toEqual(['presenceUpdate']);
	});

	it('lists the events supporting a filter, in catalog order', () => {
		expect(eventsWithFilter('content')).toEqual([
			'messageCreate',
			'messageUpdate',
			'messageMentionsBot',
			'dmReceived',
			'autoModerationActionExecution',
		]);
	});
});
```

- [ ] **Step 2 : Vérifier que les tests échouent**

Run : `npx vitest run test/events`
Attendu : FAIL, les imports `../../shared/events/json` et `catalog` sont introuvables.

- [ ] **Step 3 : Implémenter `shared/events/json.ts`**

```ts
import type { IDataObject } from 'n8n-workflow';

/** A payload as received from, or sent to, the Discord API. */
export type JsonObject = { [key: string]: unknown };

/**
 * discord-api-types declares payloads as interfaces, which TypeScript does not treat as
 * index-signature types. Payloads are plain JSON, so this is the one place that says so.
 */
export function toJson(value: object): JsonObject {
	return value as JsonObject;
}

export function toDataObject(value: JsonObject): IDataObject {
	return value as IDataObject;
}

export function isJsonObject(value: unknown): value is JsonObject {
	return typeof value === 'object' && value !== null && !Array.isArray(value);
}

export function getString(source: JsonObject | undefined, key: string): string | undefined {
	const value = source?.[key];
	return typeof value === 'string' ? value : undefined;
}

export function getObject(source: JsonObject | undefined, key: string): JsonObject | undefined {
	const value = source?.[key];
	return isJsonObject(value) ? value : undefined;
}

export function objects(value: unknown): JsonObject[] {
	return Array.isArray(value) ? value.filter(isJsonObject) : [];
}

export function strings(value: unknown): string[] {
	return Array.isArray(value)
		? value.filter((item): item is string => typeof item === 'string')
		: [];
}

export function withoutKeys(source: JsonObject, keys: readonly string[]): JsonObject {
	const result: JsonObject = {};
	for (const [key, value] of Object.entries(source)) {
		if (!keys.includes(key)) {
			result[key] = value;
		}
	}
	return result;
}
```

- [ ] **Step 4 : Implémenter `shared/events/types.ts`**

```ts
import type { JsonObject } from './json';

/** One event produced from a gateway packet (or by the connection itself), before filtering. */
export interface NormalizedEvent {
	/** Catalog event name, e.g. `messageCreate`, `memberRoleAdded`, `raw`. */
	name: string;
	/** Gateway dispatch type that produced it, e.g. `MESSAGE_CREATE`; empty for connection events. */
	gatewayType: string;
	/** Payload in Discord API format. */
	data: JsonObject;
	/** The unmodified packet payload (`d`). */
	source: JsonObject;
	/** Last known state before an update or delete; null when it was not cached. */
	old?: JsonObject | null;
	/** Top-level keys that changed in an update; null when the previous state was not cached. */
	changes?: string[] | null;
	/** True when an update arrived for an entity that was not cached. */
	partial?: boolean;
}
```

- [ ] **Step 5 : Implémenter `shared/events/catalog.ts`**

```ts
import { GatewayDispatchEvents as G, GatewayIntentBits as I } from 'discord.js';

export type FilterKey =
	| 'guild'
	| 'channel'
	| 'user'
	| 'role'
	| 'ignoreBots'
	| 'ignoreWebhooks'
	| 'ignoreSystem'
	| 'scope'
	| 'content'
	| 'mentionsBot'
	| 'hasAttachments'
	| 'emoji'
	| 'auditAction'
	| 'channelType'
	| 'connectionStatus'
	| 'gatewayType';

export interface EventDefinition {
	/** Stable identifier stored in workflows (the discord.js event name when one exists). */
	readonly name: string;
	/** "Category: Label"; sorting by it groups the events by category in the UI. */
	readonly displayName: string;
	readonly description: string;
	/** Gateway packets that can produce the event (empty for connection and raw events). */
	readonly packets: readonly G[];
	/** Discord sends the packets when any of these intents is enabled; empty means none needed. */
	readonly intents: readonly I[];
	readonly filters: readonly FilterKey[];
	/** Computed from another event instead of being sent by Discord as-is. */
	readonly derived: boolean;
}

const MESSAGE_INTENTS = [I.GuildMessages, I.DirectMessages];
const REACTION_INTENTS = [I.GuildMessageReactions, I.DirectMessageReactions];
const POLL_INTENTS = [I.GuildMessagePolls, I.DirectMessagePolls];
const TYPING_INTENTS = [I.GuildMessageTyping, I.DirectMessageTyping];

const MESSAGE_FILTERS: FilterKey[] = [
	'guild',
	'channel',
	'user',
	'role',
	'ignoreBots',
	'ignoreWebhooks',
	'ignoreSystem',
	'scope',
	'content',
	'mentionsBot',
	'hasAttachments',
];
const MESSAGE_REF_FILTERS: FilterKey[] = ['guild', 'channel', 'scope'];
const REACTION_FILTERS: FilterKey[] = ['guild', 'channel', 'user', 'role', 'ignoreBots', 'scope', 'emoji'];
const MEMBER_FILTERS: FilterKey[] = ['guild', 'user', 'role', 'ignoreBots'];
const VOICE_FILTERS: FilterKey[] = ['guild', 'channel', 'user', 'role', 'ignoreBots'];
const CHANNEL_FILTERS: FilterKey[] = ['guild', 'channel', 'channelType'];
const GUILD_FILTERS: FilterKey[] = ['guild'];
const GUILD_CHANNEL_FILTERS: FilterKey[] = ['guild', 'channel'];
const GUILD_USER_FILTERS: FilterKey[] = ['guild', 'user'];

function event(
	name: string,
	displayName: string,
	description: string,
	packets: readonly G[],
	intents: readonly I[],
	filters: readonly FilterKey[],
	derived = false,
): EventDefinition {
	return { name, displayName, description, packets, intents, filters, derived };
}

function derivedEvent(
	name: string,
	displayName: string,
	description: string,
	packets: readonly G[],
	intents: readonly I[],
	filters: readonly FilterKey[],
): EventDefinition {
	return event(name, displayName, description, packets, intents, filters, true);
}

export const EVENT_CATALOG: readonly EventDefinition[] = [
	// Message
	event('messageCreate', 'Message: Created', 'A message was sent in a channel, thread or DM', [G.MessageCreate], MESSAGE_INTENTS, MESSAGE_FILTERS),
	event('messageUpdate', 'Message: Updated', 'A message was edited; the previous version is included when cached', [G.MessageUpdate], MESSAGE_INTENTS, MESSAGE_FILTERS),
	event('messageDelete', 'Message: Deleted', 'A message was deleted; its content is included when cached', [G.MessageDelete], MESSAGE_INTENTS, MESSAGE_REF_FILTERS),
	event('messageDeleteBulk', 'Message: Bulk Deleted', 'Several messages were deleted at once', [G.MessageDeleteBulk], [I.GuildMessages], GUILD_CHANNEL_FILTERS),
	event('messageReactionAdd', 'Message: Reaction Added', 'A user reacted to a message', [G.MessageReactionAdd], REACTION_INTENTS, REACTION_FILTERS),
	event('messageReactionRemove', 'Message: Reaction Removed', 'A user removed a reaction', [G.MessageReactionRemove], REACTION_INTENTS, REACTION_FILTERS),
	event('messageReactionRemoveAll', 'Message: All Reactions Removed', 'Every reaction was removed from a message', [G.MessageReactionRemoveAll], REACTION_INTENTS, MESSAGE_REF_FILTERS),
	event('messageReactionRemoveEmoji', 'Message: Emoji Reactions Removed', 'Every reaction with one emoji was removed from a message', [G.MessageReactionRemoveEmoji], REACTION_INTENTS, [...MESSAGE_REF_FILTERS, 'emoji']),
	event('messagePollVoteAdd', 'Message: Poll Vote Added', 'A user voted in a poll', [G.MessagePollVoteAdd], POLL_INTENTS, ['guild', 'channel', 'user', 'scope']),
	event('messagePollVoteRemove', 'Message: Poll Vote Removed', 'A user removed a poll vote', [G.MessagePollVoteRemove], POLL_INTENTS, ['guild', 'channel', 'user', 'scope']),
	event('typingStart', 'Message: Typing Started', 'A user started typing', [G.TypingStart], TYPING_INTENTS, ['guild', 'channel', 'user', 'role', 'ignoreBots', 'scope']),
	event('channelPinsUpdate', 'Message: Pins Updated', 'A message was pinned or unpinned', [G.ChannelPinsUpdate], [I.Guilds, I.DirectMessages], MESSAGE_REF_FILTERS),
	derivedEvent('messageMentionsBot', 'Message: Bot Mentioned', 'A message mentioning the bot was sent', [G.MessageCreate], MESSAGE_INTENTS, MESSAGE_FILTERS),
	derivedEvent('dmReceived', 'Message: Direct Message Received', 'A direct message was sent to the bot', [G.MessageCreate], [I.DirectMessages], ['user', 'ignoreBots', 'content', 'hasAttachments']),
	// Member
	event('guildMemberAdd', 'Member: Joined', 'A user joined a server', [G.GuildMemberAdd], [I.GuildMembers], MEMBER_FILTERS),
	event('guildMemberUpdate', 'Member: Updated', 'Roles, nickname, avatar, timeout, boost or onboarding state changed', [G.GuildMemberUpdate], [I.GuildMembers], MEMBER_FILTERS),
	event('guildMemberRemove', 'Member: Left', 'A member left or was kicked or banned; the member is included when cached', [G.GuildMemberRemove], [I.GuildMembers], ['guild', 'user', 'ignoreBots']),
	event('guildMembersChunk', 'Member: Members Chunk Received', 'A batch of members answering a member request', [G.GuildMembersChunk], [], GUILD_FILTERS),
	derivedEvent('memberRoleAdded', 'Member: Role Added', 'A role was added to a member (one item per role)', [G.GuildMemberUpdate], [I.GuildMembers], MEMBER_FILTERS),
	derivedEvent('memberRoleRemoved', 'Member: Role Removed', 'A role was removed from a member (one item per role)', [G.GuildMemberUpdate], [I.GuildMembers], MEMBER_FILTERS),
	derivedEvent('memberTimeout', 'Member: Timed Out', 'A member received a timeout', [G.GuildMemberUpdate], [I.GuildMembers], MEMBER_FILTERS),
	derivedEvent('memberBoostStart', 'Member: Started Boosting', 'A member started boosting the server', [G.GuildMemberUpdate], [I.GuildMembers], MEMBER_FILTERS),
	derivedEvent('memberBoostEnd', 'Member: Stopped Boosting', 'A member stopped boosting the server', [G.GuildMemberUpdate], [I.GuildMembers], MEMBER_FILTERS),
	derivedEvent('memberNicknameChanged', 'Member: Nickname Changed', 'The server nickname of a member changed', [G.GuildMemberUpdate], [I.GuildMembers], MEMBER_FILTERS),
	event('presenceUpdate', 'Member: Presence Updated', 'Status, activity or client of a member changed', [G.PresenceUpdate], [I.GuildPresences], MEMBER_FILTERS),
	// Bot
	event('userUpdate', 'Bot: Profile Updated', 'The bot user name, avatar or banner changed', [G.UserUpdate], [], []),
	event('connectionStatus', 'Bot: Connection Status Changed', 'The gateway connection became ready, reconnected, resumed, disconnected or reported an error', [], [], ['connectionStatus']),
	// Server
	event('guildCreate', 'Server: Bot Added', 'The bot joined a server', [G.GuildCreate], [I.Guilds], GUILD_FILTERS),
	event('guildDelete', 'Server: Bot Removed', 'The bot left or was removed from a server', [G.GuildDelete], [I.Guilds], GUILD_FILTERS),
	event('guildUpdate', 'Server: Updated', 'Server settings changed', [G.GuildUpdate], [I.Guilds], GUILD_FILTERS),
	event('guildAvailable', 'Server: Available Again', 'A server came back after a Discord outage', [G.GuildCreate], [I.Guilds], GUILD_FILTERS),
	event('guildUnavailable', 'Server: Unavailable', 'A server became unavailable because of a Discord outage', [G.GuildDelete], [I.Guilds], GUILD_FILTERS),
	event('guildBanAdd', 'Server: Member Banned', 'A user was banned', [G.GuildBanAdd], [I.GuildModeration], GUILD_USER_FILTERS),
	event('guildBanRemove', 'Server: Member Unbanned', 'A user was unbanned', [G.GuildBanRemove], [I.GuildModeration], GUILD_USER_FILTERS),
	event('guildAuditLogEntryCreate', 'Server: Audit Log Entry Created', 'An action was written to the audit log (needs the View Audit Log permission)', [G.GuildAuditLogEntryCreate], [I.GuildModeration], ['guild', 'user', 'auditAction']),
	event('guildIntegrationsUpdate', 'Server: Integrations Updated', 'The integrations of a server changed', [G.GuildIntegrationsUpdate], [I.GuildIntegrations], GUILD_FILTERS),
	event('integrationCreate', 'Server: Integration Created', 'An integration was added to a server', [G.IntegrationCreate], [I.GuildIntegrations], GUILD_FILTERS),
	event('integrationUpdate', 'Server: Integration Updated', 'An integration was updated', [G.IntegrationUpdate], [I.GuildIntegrations], GUILD_FILTERS),
	event('integrationDelete', 'Server: Integration Deleted', 'An integration was removed', [G.IntegrationDelete], [I.GuildIntegrations], GUILD_FILTERS),
	event('applicationCommandPermissionsUpdate', 'Server: Command Permissions Updated', 'The permissions of an application command changed', [G.ApplicationCommandPermissionsUpdate], [], GUILD_FILTERS),
	// Role
	event('roleCreate', 'Role: Created', 'A role was created', [G.GuildRoleCreate], [I.Guilds], ['guild', 'role']),
	event('roleUpdate', 'Role: Updated', 'A role was changed', [G.GuildRoleUpdate], [I.Guilds], ['guild', 'role']),
	event('roleDelete', 'Role: Deleted', 'A role was deleted', [G.GuildRoleDelete], [I.Guilds], ['guild', 'role']),
	// Channel
	event('channelCreate', 'Channel: Created', 'A channel or category was created', [G.ChannelCreate], [I.Guilds], CHANNEL_FILTERS),
	event('channelUpdate', 'Channel: Updated', 'A channel or category was changed', [G.ChannelUpdate], [I.Guilds], CHANNEL_FILTERS),
	event('channelDelete', 'Channel: Deleted', 'A channel or category was deleted', [G.ChannelDelete], [I.Guilds], CHANNEL_FILTERS),
	event('webhooksUpdate', 'Channel: Webhooks Updated', 'The webhooks of a channel changed', [G.WebhooksUpdate], [I.GuildWebhooks], GUILD_CHANNEL_FILTERS),
	// Thread
	event('threadCreate', 'Thread: Created', 'A thread or forum post was created', [G.ThreadCreate], [I.Guilds], CHANNEL_FILTERS),
	event('threadUpdate', 'Thread: Updated', 'A thread was changed, archived or locked', [G.ThreadUpdate], [I.Guilds], CHANNEL_FILTERS),
	event('threadDelete', 'Thread: Deleted', 'A thread was deleted', [G.ThreadDelete], [I.Guilds], CHANNEL_FILTERS),
	event('threadListSync', 'Thread: List Synced', 'The bot gained access to a channel and received its active threads', [G.ThreadListSync], [I.Guilds], GUILD_FILTERS),
	event('threadMemberUpdate', 'Thread: Bot Membership Updated', 'The thread membership of the bot changed', [G.ThreadMemberUpdate], [I.Guilds], GUILD_CHANNEL_FILTERS),
	event('threadMembersUpdate', 'Thread: Members Updated', 'Users were added to or removed from a thread', [G.ThreadMembersUpdate], [I.GuildMembers], GUILD_CHANNEL_FILTERS),
	// Voice
	event('voiceStateUpdate', 'Voice: State Updated', 'A member joined, left, moved, muted, deafened, streamed or started video', [G.VoiceStateUpdate], [I.GuildVoiceStates], VOICE_FILTERS),
	derivedEvent('voiceJoin', 'Voice: Member Joined Channel', 'A member joined a voice channel', [G.VoiceStateUpdate], [I.GuildVoiceStates], VOICE_FILTERS),
	derivedEvent('voiceLeave', 'Voice: Member Left Channel', 'A member left a voice channel', [G.VoiceStateUpdate], [I.GuildVoiceStates], VOICE_FILTERS),
	derivedEvent('voiceMove', 'Voice: Member Moved Channel', 'A member moved to another voice channel', [G.VoiceStateUpdate], [I.GuildVoiceStates], VOICE_FILTERS),
	derivedEvent('streamStart', 'Voice: Stream Started', 'A member started streaming (Go Live)', [G.VoiceStateUpdate], [I.GuildVoiceStates], VOICE_FILTERS),
	derivedEvent('streamEnd', 'Voice: Stream Ended', 'A member stopped streaming', [G.VoiceStateUpdate], [I.GuildVoiceStates], VOICE_FILTERS),
	event('voiceChannelEffectSend', 'Voice: Effect Sent', 'An emoji or soundboard effect was sent in a voice channel', [G.VoiceChannelEffectSend], [I.GuildVoiceStates], ['guild', 'channel', 'user', 'emoji']),
	event('voiceServerUpdate', 'Voice: Server Updated', 'The voice server of a server changed', [G.VoiceServerUpdate], [], GUILD_FILTERS),
	event('voiceChannelStatusUpdate', 'Voice: Channel Status Updated', 'The status text of a voice channel changed', [G.VoiceChannelStatusUpdate], [I.Guilds], GUILD_CHANNEL_FILTERS),
	event('voiceChannelStartTimeUpdate', 'Voice: Channel Start Time Updated', 'A voice channel session started or ended', [G.VoiceChannelStartTimeUpdate], [I.Guilds], GUILD_CHANNEL_FILTERS),
	// Stage
	event('stageInstanceCreate', 'Stage: Started', 'A stage went live', [G.StageInstanceCreate], [I.Guilds], GUILD_CHANNEL_FILTERS),
	event('stageInstanceUpdate', 'Stage: Updated', 'A live stage changed', [G.StageInstanceUpdate], [I.Guilds], GUILD_CHANNEL_FILTERS),
	event('stageInstanceDelete', 'Stage: Ended', 'A stage ended', [G.StageInstanceDelete], [I.Guilds], GUILD_CHANNEL_FILTERS),
	// Expression
	event('emojiCreate', 'Expression: Emoji Created', 'A custom emoji was added', [G.GuildEmojisUpdate], [I.GuildExpressions], GUILD_FILTERS),
	event('emojiUpdate', 'Expression: Emoji Updated', 'A custom emoji was changed', [G.GuildEmojisUpdate], [I.GuildExpressions], GUILD_FILTERS),
	event('emojiDelete', 'Expression: Emoji Deleted', 'A custom emoji was removed', [G.GuildEmojisUpdate], [I.GuildExpressions], GUILD_FILTERS),
	event('stickerCreate', 'Expression: Sticker Created', 'A sticker was added', [G.GuildStickersUpdate], [I.GuildExpressions], GUILD_FILTERS),
	event('stickerUpdate', 'Expression: Sticker Updated', 'A sticker was changed', [G.GuildStickersUpdate], [I.GuildExpressions], GUILD_FILTERS),
	event('stickerDelete', 'Expression: Sticker Deleted', 'A sticker was removed', [G.GuildStickersUpdate], [I.GuildExpressions], GUILD_FILTERS),
	event('guildSoundboardSoundCreate', 'Expression: Soundboard Sound Created', 'A soundboard sound was added', [G.GuildSoundboardSoundCreate], [I.GuildExpressions], GUILD_FILTERS),
	event('guildSoundboardSoundUpdate', 'Expression: Soundboard Sound Updated', 'A soundboard sound was changed', [G.GuildSoundboardSoundUpdate], [I.GuildExpressions], GUILD_FILTERS),
	event('guildSoundboardSoundDelete', 'Expression: Soundboard Sound Deleted', 'A soundboard sound was removed', [G.GuildSoundboardSoundDelete], [I.GuildExpressions], GUILD_FILTERS),
	event('guildSoundboardSoundsUpdate', 'Expression: Soundboard Sounds Updated', 'Several soundboard sounds changed at once', [G.GuildSoundboardSoundsUpdate], [I.GuildExpressions], GUILD_FILTERS),
	event('soundboardSounds', 'Expression: Soundboard Sounds Received', 'The answer to a soundboard sounds request', [G.SoundboardSounds], [], GUILD_FILTERS),
	// Invite
	event('inviteCreate', 'Invite: Created', 'An invite was created', [G.InviteCreate], [I.GuildInvites], ['guild', 'channel', 'user']),
	event('inviteDelete', 'Invite: Deleted', 'An invite was deleted or expired', [G.InviteDelete], [I.GuildInvites], GUILD_CHANNEL_FILTERS),
	// Scheduled Event
	event('guildScheduledEventCreate', 'Scheduled Event: Created', 'A scheduled event was created', [G.GuildScheduledEventCreate], [I.GuildScheduledEvents], GUILD_CHANNEL_FILTERS),
	event('guildScheduledEventUpdate', 'Scheduled Event: Updated', 'A scheduled event was changed, started or ended', [G.GuildScheduledEventUpdate], [I.GuildScheduledEvents], GUILD_CHANNEL_FILTERS),
	event('guildScheduledEventDelete', 'Scheduled Event: Deleted', 'A scheduled event was deleted', [G.GuildScheduledEventDelete], [I.GuildScheduledEvents], GUILD_CHANNEL_FILTERS),
	event('guildScheduledEventUserAdd', 'Scheduled Event: User Subscribed', 'A user subscribed to a scheduled event', [G.GuildScheduledEventUserAdd], [I.GuildScheduledEvents], GUILD_USER_FILTERS),
	event('guildScheduledEventUserRemove', 'Scheduled Event: User Unsubscribed', 'A user unsubscribed from a scheduled event', [G.GuildScheduledEventUserRemove], [I.GuildScheduledEvents], GUILD_USER_FILTERS),
	// AutoMod
	event('autoModerationRuleCreate', 'AutoMod: Rule Created', 'An AutoMod rule was created', [G.AutoModerationRuleCreate], [I.AutoModerationConfiguration], GUILD_FILTERS),
	event('autoModerationRuleUpdate', 'AutoMod: Rule Updated', 'An AutoMod rule was changed', [G.AutoModerationRuleUpdate], [I.AutoModerationConfiguration], GUILD_FILTERS),
	event('autoModerationRuleDelete', 'AutoMod: Rule Deleted', 'An AutoMod rule was deleted', [G.AutoModerationRuleDelete], [I.AutoModerationConfiguration], GUILD_FILTERS),
	event('autoModerationActionExecution', 'AutoMod: Action Executed', 'AutoMod blocked, flagged or timed out something', [G.AutoModerationActionExecution], [I.AutoModerationExecution], ['guild', 'channel', 'user', 'content']),
	// Monetization
	event('entitlementCreate', 'Monetization: Entitlement Created', 'A user or server gained an entitlement', [G.EntitlementCreate], [], GUILD_USER_FILTERS),
	event('entitlementUpdate', 'Monetization: Entitlement Updated', 'An entitlement was renewed or ended', [G.EntitlementUpdate], [], GUILD_USER_FILTERS),
	event('entitlementDelete', 'Monetization: Entitlement Deleted', 'An entitlement was deleted', [G.EntitlementDelete], [], GUILD_USER_FILTERS),
	event('subscriptionCreate', 'Monetization: Subscription Created', 'A user subscribed to a SKU', [G.SubscriptionCreate], [], ['user']),
	event('subscriptionUpdate', 'Monetization: Subscription Updated', 'A subscription changed', [G.SubscriptionUpdate], [], ['user']),
	event('subscriptionDelete', 'Monetization: Subscription Deleted', 'A subscription was deleted', [G.SubscriptionDelete], [], ['user']),
	// Raw
	event('raw', 'Raw: Any Gateway Event', 'Every gateway packet as received, including types without a dedicated event', [], [], ['gatewayType', 'guild', 'channel']),
];

const BY_NAME = new Map(EVENT_CATALOG.map((definition) => [definition.name, definition]));

export function getEventDefinition(name: string): EventDefinition | undefined {
	return BY_NAME.get(name);
}

export function eventsWithFilter(key: FilterKey): string[] {
	return EVENT_CATALOG.filter((definition) => definition.filters.includes(key)).map(
		(definition) => definition.name,
	);
}

/** Events Discord only sends when this one (privileged) intent is enabled. */
export function eventsRequiring(intent: I): string[] {
	return EVENT_CATALOG.filter(
		(definition) =>
			definition.intents.length > 0 && definition.intents.every((required) => required === intent),
	).map((definition) => definition.name);
}
```

- [ ] **Step 6 : Vérifier que les tests passent**

Run : `npx vitest run test/events`
Attendu : PASS (json : 4, catalog : 9).

- [ ] **Step 7 : Prettier, lint et build**

Run : `npx prettier --write shared/events test/events`, puis `npm run lint` et `npm run build`.
Attendu : Prettier reformate le tableau du catalogue sur plusieurs lignes, sans changer les valeurs. Lint sans erreur, build OK.

- [ ] **Step 8 : Commit**

```bash
git add shared/events test/events
git commit -m "feat: add discord event catalog and json helpers" -m "Co-Authored-By: Claude Opus 5.5 (1M context) <noreply@anthropic.com>"
```

---

### Task 3 : EntityStore (cache d'objets API bruts)

**Files:**
- Create: `shared/events/store.ts`
- Test: `test/events/store.test.ts`

**Interfaces:**
- Consumes (Task 2) : `JsonObject`, `getObject`, `getString`, `objects`, `withoutKeys`.
- Produces :
  - `GUILD_COLLECTION_KEYS: readonly string[]`, `scopedKey(guildId: string, id: string): string` (retourne `` `${guildId}:${id}` ``)
  - `class KeyedCache { size; get(key); has(key); set(key, value); merge(key, value); delete(key); deleteWhere(predicate: (value: JsonObject, key: string) => boolean); clear() }`
  - `class ListCache { get(guildId): JsonObject[] | undefined; set(guildId, items); delete(guildId); clear() }`
  - `class MessageCache { constructor(maxPerChannel: number, lifetimeMs: number, now: () => number); get(channelId, messageId); set(message); delete(channelId, messageId); deleteChannel(channelId); deleteWhere(predicate); pruneExpired(); clear() }`
  - `interface StoreLimits { messagesPerChannel: number; messageLifetimeMs: number }`
  - `class EntityStore`. Champs : `selfUserId: string | null`, `selfUser: JsonObject | null`, puis les caches keyed `guilds`, `channels`, `roles`, `members`, `voiceStates`, `presences`, `scheduledEvents`, `stageInstances`, `autoModRules`, `integrations`, `entitlements`, `subscriptions`, les listes `emojis`, `stickers`, `soundboardSounds`, et `messages: MessageCache`. Méthodes : `reset()`, `refreshGuild(guild)`, `hydrateGuild(guild)`, `deleteChannel(channelId)`, `purgeGuild(guildId)`.
  - Clés : `guilds` / `channels` / `scheduledEvents` / `stageInstances` / `autoModRules` / `entitlements` / `subscriptions` sont indexés par ID ; `roles` / `members` / `voiceStates` / `presences` / `integrations` par `scopedKey(guildId, id)` ; les listes par `guildId`.

- [ ] **Step 1 : Écrire le test en échec**

`test/events/store.test.ts` :

```ts
import { describe, expect, it } from 'vitest';
import { EntityStore, KeyedCache, MessageCache, scopedKey } from '../../shared/events/store';

const message = (id: string, extra: object = {}) => ({
	id,
	channel_id: 'c1',
	content: `message ${id}`,
	...extra,
});

const guild = {
	id: 'g1',
	name: 'Guild',
	roles: [{ id: 'r1', name: 'Mod' }],
	emojis: [{ id: 'e1', name: 'wave' }],
	stickers: [],
	channels: [{ id: 'c1', type: 0, parent_id: 'cat1' }],
	threads: [{ id: 't1', type: 11, parent_id: 'c1' }],
	members: [{ user: { id: 'u1' }, roles: ['r1'] }],
	voice_states: [
		{ user_id: 'u1', channel_id: 'v1' },
		{ user_id: 'u2', channel_id: null },
	],
	presences: [{ user: { id: 'u1' }, status: 'online' }],
	guild_scheduled_events: [{ id: 'ev1', guild_id: 'g1' }],
	stage_instances: [{ id: 's1', guild_id: 'g1' }],
	soundboard_sounds: [{ sound_id: 'snd1', guild_id: 'g1' }],
};

const newStore = () => new EntityStore({ messagesPerChannel: 10, messageLifetimeMs: 0 });

describe('KeyedCache', () => {
	it('merges partial updates over the cached entry', () => {
		const cache = new KeyedCache();
		cache.set('a', { x: 1, y: 2 });
		cache.merge('a', { y: 3 });
		expect(cache.get('a')).toEqual({ x: 1, y: 3 });
	});

	it('deletes the matching entries only', () => {
		const cache = new KeyedCache();
		cache.set('g1:a', { n: 1 });
		cache.set('g2:b', { n: 2 });
		cache.deleteWhere((_value, key) => key.startsWith('g1:'));
		expect(cache.has('g1:a')).toBe(false);
		expect(cache.has('g2:b')).toBe(true);
		expect(cache.size).toBe(1);
	});
});

describe('MessageCache', () => {
	it('evicts the least recently stored message beyond the channel limit', () => {
		const cache = new MessageCache(2, 0, () => 0);
		cache.set(message('1'));
		cache.set(message('2'));
		cache.set(message('1', { content: 'edited' }));
		cache.set(message('3'));
		expect(cache.get('c1', '2')).toBeUndefined();
		expect(cache.get('c1', '1')?.content).toBe('edited');
		expect(cache.get('c1', '3')).toBeDefined();
	});

	it('forgets messages older than the lifetime', () => {
		let now = 0;
		const cache = new MessageCache(10, 1000, () => now);
		cache.set(message('1'));
		now = 1000;
		expect(cache.get('c1', '1')).toBeDefined();
		now = 1001;
		expect(cache.get('c1', '1')).toBeUndefined();
	});

	it('keeps nothing when the limit is zero', () => {
		const cache = new MessageCache(0, 0, () => 0);
		cache.set(message('1'));
		expect(cache.get('c1', '1')).toBeUndefined();
	});

	it('ignores payloads without ids', () => {
		const cache = new MessageCache(10, 0, () => 0);
		cache.set({ content: 'no ids' });
		cache.set({ id: 'x' });
		expect(cache.get('c1', 'x')).toBeUndefined();
	});

	it('prunes expired messages and empty channels', () => {
		let now = 0;
		const cache = new MessageCache(10, 100, () => now);
		cache.set(message('1'));
		now = 500;
		cache.set(message('2', { channel_id: 'c2' }));
		cache.pruneExpired();
		expect(cache.get('c1', '1')).toBeUndefined();
		expect(cache.get('c2', '2')).toBeDefined();
	});
});

describe('EntityStore', () => {
	it('hydrates every collection of a GUILD_CREATE', () => {
		const store = newStore();
		store.hydrateGuild(guild);
		expect(store.guilds.get('g1')).toEqual({ id: 'g1', name: 'Guild' });
		expect(store.channels.get('c1')).toMatchObject({ guild_id: 'g1', parent_id: 'cat1' });
		expect(store.channels.get('t1')).toMatchObject({ guild_id: 'g1', parent_id: 'c1' });
		expect(store.roles.get(scopedKey('g1', 'r1'))).toEqual({ id: 'r1', name: 'Mod' });
		expect(store.members.get(scopedKey('g1', 'u1'))).toMatchObject({ roles: ['r1'], guild_id: 'g1' });
		expect(store.voiceStates.get(scopedKey('g1', 'u1'))).toMatchObject({ channel_id: 'v1' });
		expect(store.voiceStates.has(scopedKey('g1', 'u2'))).toBe(false);
		expect(store.presences.get(scopedKey('g1', 'u1'))).toMatchObject({ status: 'online' });
		expect(store.emojis.get('g1')).toEqual([{ id: 'e1', name: 'wave' }]);
		expect(store.stickers.get('g1')).toEqual([]);
		expect(store.soundboardSounds.get('g1')).toHaveLength(1);
		expect(store.scheduledEvents.has('ev1')).toBe(true);
		expect(store.stageInstances.has('s1')).toBe(true);
	});

	it('refreshes the guild entry and its roles without storing collections on it', () => {
		const store = newStore();
		store.hydrateGuild(guild);
		store.refreshGuild({ id: 'g1', name: 'Renamed', roles: [{ id: 'r1', name: 'Admin' }], emojis: [] });
		expect(store.guilds.get('g1')).toEqual({ id: 'g1', name: 'Renamed' });
		expect(store.roles.get(scopedKey('g1', 'r1'))).toEqual({ id: 'r1', name: 'Admin' });
		expect(store.emojis.get('g1')).toEqual([]);
	});

	it('purges one guild without touching another', () => {
		const store = newStore();
		store.hydrateGuild(guild);
		store.hydrateGuild({
			id: 'g2',
			name: 'Other',
			channels: [{ id: 'c2', type: 0 }],
			members: [{ user: { id: 'u9' }, roles: [] }],
		});
		store.messages.set({ id: 'm1', channel_id: 'c1', guild_id: 'g1' });
		store.messages.set({ id: 'm2', channel_id: 'c2', guild_id: 'g2' });

		store.purgeGuild('g1');

		expect(store.guilds.has('g1')).toBe(false);
		expect(store.channels.has('c1')).toBe(false);
		expect(store.channels.has('t1')).toBe(false);
		expect(store.members.has(scopedKey('g1', 'u1'))).toBe(false);
		expect(store.roles.has(scopedKey('g1', 'r1'))).toBe(false);
		expect(store.emojis.get('g1')).toBeUndefined();
		expect(store.scheduledEvents.has('ev1')).toBe(false);
		expect(store.messages.get('c1', 'm1')).toBeUndefined();
		expect(store.guilds.has('g2')).toBe(true);
		expect(store.channels.has('c2')).toBe(true);
		expect(store.members.has(scopedKey('g2', 'u9'))).toBe(true);
		expect(store.messages.get('c2', 'm2')).toBeDefined();
	});

	it('drops the messages of a deleted channel', () => {
		const store = newStore();
		store.hydrateGuild(guild);
		store.messages.set({ id: 'm1', channel_id: 'c1' });
		store.deleteChannel('c1');
		expect(store.channels.has('c1')).toBe(false);
		expect(store.messages.get('c1', 'm1')).toBeUndefined();
	});

	it('forgets everything, including the bot identity, on reset', () => {
		const store = newStore();
		store.hydrateGuild(guild);
		store.selfUserId = 'bot';
		store.selfUser = { id: 'bot' };
		store.messages.set({ id: 'm1', channel_id: 'c1' });
		store.reset();
		expect(store.selfUserId).toBeNull();
		expect(store.selfUser).toBeNull();
		expect(store.guilds.size).toBe(0);
		expect(store.members.size).toBe(0);
		expect(store.emojis.get('g1')).toBeUndefined();
		expect(store.messages.get('c1', 'm1')).toBeUndefined();
	});
});
```

- [ ] **Step 2 : Vérifier que le test échoue**

Run : `npx vitest run test/events/store.test.ts`
Attendu : FAIL, l'import `../../shared/events/store` est introuvable.

- [ ] **Step 3 : Implémenter `shared/events/store.ts`**

```ts
import { getObject, getString, objects, withoutKeys, type JsonObject } from './json';

/** Keys of GUILD_CREATE / GUILD_UPDATE payloads cached on their own instead of on the guild. */
export const GUILD_COLLECTION_KEYS: readonly string[] = [
	'channels',
	'threads',
	'members',
	'presences',
	'voice_states',
	'stage_instances',
	'guild_scheduled_events',
	'soundboard_sounds',
	'roles',
	'emojis',
	'stickers',
];

export function scopedKey(guildId: string, id: string): string {
	return `${guildId}:${id}`;
}

export class KeyedCache {
	private readonly entries = new Map<string, JsonObject>();

	get size(): number {
		return this.entries.size;
	}

	get(key: string): JsonObject | undefined {
		return this.entries.get(key);
	}

	has(key: string): boolean {
		return this.entries.has(key);
	}

	set(key: string, value: JsonObject): void {
		this.entries.set(key, value);
	}

	/** Shallow-merges `value` over the cached entry: gateway updates can be partial. */
	merge(key: string, value: JsonObject): void {
		this.entries.set(key, { ...this.entries.get(key), ...value });
	}

	delete(key: string): void {
		this.entries.delete(key);
	}

	deleteWhere(predicate: (value: JsonObject, key: string) => boolean): void {
		for (const [key, value] of this.entries) {
			if (predicate(value, key)) {
				this.entries.delete(key);
			}
		}
	}

	clear(): void {
		this.entries.clear();
	}
}

export class ListCache {
	private readonly lists = new Map<string, JsonObject[]>();

	get(guildId: string): JsonObject[] | undefined {
		return this.lists.get(guildId);
	}

	set(guildId: string, items: JsonObject[]): void {
		this.lists.set(guildId, items);
	}

	delete(guildId: string): void {
		this.lists.delete(guildId);
	}

	clear(): void {
		this.lists.clear();
	}
}

interface CachedMessage {
	readonly message: JsonObject;
	readonly storedAt: number;
}

const PRUNE_EVERY_INSERTS = 500;

/** Recent messages per channel (LRU + lifetime), to return the previous version on edit/delete. */
export class MessageCache {
	private readonly channels = new Map<string, Map<string, CachedMessage>>();

	private insertsSincePrune = 0;

	constructor(
		private readonly maxPerChannel: number,
		private readonly lifetimeMs: number,
		private readonly now: () => number,
	) {}

	get(channelId: string, messageId: string): JsonObject | undefined {
		const channel = this.channels.get(channelId);
		const entry = channel?.get(messageId);
		if (entry === undefined) {
			return undefined;
		}
		if (this.isExpired(entry)) {
			channel?.delete(messageId);
			return undefined;
		}
		return entry.message;
	}

	set(message: JsonObject): void {
		const channelId = getString(message, 'channel_id');
		const messageId = getString(message, 'id');
		if (this.maxPerChannel === 0 || channelId === undefined || messageId === undefined) {
			return;
		}
		let channel = this.channels.get(channelId);
		if (channel === undefined) {
			channel = new Map();
			this.channels.set(channelId, channel);
		}
		// Re-inserting moves the message to the most recent position of the Map.
		channel.delete(messageId);
		channel.set(messageId, { message, storedAt: this.now() });
		for (const oldest of channel.keys()) {
			if (channel.size <= this.maxPerChannel) {
				break;
			}
			channel.delete(oldest);
		}
		this.insertsSincePrune += 1;
		if (this.insertsSincePrune >= PRUNE_EVERY_INSERTS) {
			this.pruneExpired();
		}
	}

	delete(channelId: string, messageId: string): void {
		this.channels.get(channelId)?.delete(messageId);
	}

	deleteChannel(channelId: string): void {
		this.channels.delete(channelId);
	}

	deleteWhere(predicate: (message: JsonObject) => boolean): void {
		for (const channel of this.channels.values()) {
			for (const [messageId, entry] of channel) {
				if (predicate(entry.message)) {
					channel.delete(messageId);
				}
			}
		}
	}

	pruneExpired(): void {
		this.insertsSincePrune = 0;
		for (const [channelId, channel] of this.channels) {
			for (const [messageId, entry] of channel) {
				if (this.isExpired(entry)) {
					channel.delete(messageId);
				}
			}
			if (channel.size === 0) {
				this.channels.delete(channelId);
			}
		}
	}

	clear(): void {
		this.channels.clear();
		this.insertsSincePrune = 0;
	}

	private isExpired(entry: CachedMessage): boolean {
		return this.lifetimeMs > 0 && this.now() - entry.storedAt > this.lifetimeMs;
	}
}

export interface StoreLimits {
	messagesPerChannel: number;
	messageLifetimeMs: number;
}

/** Last known state of every entity the gateway told us about, in Discord API format. */
export class EntityStore {
	selfUserId: string | null = null;

	selfUser: JsonObject | null = null;

	readonly guilds = new KeyedCache();

	readonly channels = new KeyedCache();

	readonly roles = new KeyedCache();

	readonly members = new KeyedCache();

	readonly voiceStates = new KeyedCache();

	readonly presences = new KeyedCache();

	readonly scheduledEvents = new KeyedCache();

	readonly stageInstances = new KeyedCache();

	readonly autoModRules = new KeyedCache();

	readonly integrations = new KeyedCache();

	readonly entitlements = new KeyedCache();

	readonly subscriptions = new KeyedCache();

	readonly emojis = new ListCache();

	readonly stickers = new ListCache();

	readonly soundboardSounds = new ListCache();

	readonly messages: MessageCache;

	constructor(limits: StoreLimits, now: () => number = Date.now) {
		this.messages = new MessageCache(limits.messagesPerChannel, limits.messageLifetimeMs, now);
	}

	reset(): void {
		this.selfUserId = null;
		this.selfUser = null;
		for (const cache of this.keyedCaches()) {
			cache.clear();
		}
		for (const list of [this.emojis, this.stickers, this.soundboardSounds]) {
			list.clear();
		}
		this.messages.clear();
	}

	/** Updates the guild entry and the lists GUILD_UPDATE carries (roles, emojis, stickers). */
	refreshGuild(guild: JsonObject): void {
		const guildId = getString(guild, 'id');
		if (guildId === undefined) {
			return;
		}
		this.guilds.merge(guildId, withoutKeys(guild, GUILD_COLLECTION_KEYS));
		for (const role of objects(guild.roles)) {
			const roleId = getString(role, 'id');
			if (roleId !== undefined) {
				this.roles.set(scopedKey(guildId, roleId), role);
			}
		}
		if (Array.isArray(guild.emojis)) {
			this.emojis.set(guildId, objects(guild.emojis));
		}
		if (Array.isArray(guild.stickers)) {
			this.stickers.set(guildId, objects(guild.stickers));
		}
	}

	/** Loads everything a GUILD_CREATE carries. */
	hydrateGuild(guild: JsonObject): void {
		const guildId = getString(guild, 'id');
		if (guildId === undefined) {
			return;
		}
		this.refreshGuild(guild);
		for (const channel of [...objects(guild.channels), ...objects(guild.threads)]) {
			const channelId = getString(channel, 'id');
			if (channelId !== undefined) {
				this.channels.set(channelId, { ...channel, guild_id: guildId });
			}
		}
		for (const member of objects(guild.members)) {
			const userId = getString(getObject(member, 'user'), 'id');
			if (userId !== undefined) {
				this.members.set(scopedKey(guildId, userId), { ...member, guild_id: guildId });
			}
		}
		for (const state of objects(guild.voice_states)) {
			const userId = getString(state, 'user_id');
			if (userId !== undefined && getString(state, 'channel_id') !== undefined) {
				this.voiceStates.set(scopedKey(guildId, userId), { ...state, guild_id: guildId });
			}
		}
		for (const presence of objects(guild.presences)) {
			const userId = getString(getObject(presence, 'user'), 'id');
			if (userId !== undefined) {
				this.presences.set(scopedKey(guildId, userId), { ...presence, guild_id: guildId });
			}
		}
		for (const scheduledEvent of objects(guild.guild_scheduled_events)) {
			const eventId = getString(scheduledEvent, 'id');
			if (eventId !== undefined) {
				this.scheduledEvents.set(eventId, scheduledEvent);
			}
		}
		for (const stage of objects(guild.stage_instances)) {
			const stageId = getString(stage, 'id');
			if (stageId !== undefined) {
				this.stageInstances.set(stageId, stage);
			}
		}
		this.soundboardSounds.set(guildId, objects(guild.soundboard_sounds));
	}

	deleteChannel(channelId: string): void {
		this.channels.delete(channelId);
		this.messages.deleteChannel(channelId);
	}

	purgeGuild(guildId: string): void {
		const inGuild = (value: JsonObject): boolean => getString(value, 'guild_id') === guildId;
		const scoped = (_value: JsonObject, key: string): boolean => key.startsWith(`${guildId}:`);
		this.guilds.delete(guildId);
		this.channels.deleteWhere(inGuild);
		for (const cache of [this.roles, this.members, this.voiceStates, this.presences, this.integrations]) {
			cache.deleteWhere(scoped);
		}
		for (const cache of [this.scheduledEvents, this.stageInstances, this.autoModRules]) {
			cache.deleteWhere(inGuild);
		}
		for (const list of [this.emojis, this.stickers, this.soundboardSounds]) {
			list.delete(guildId);
		}
		this.messages.deleteWhere(inGuild);
	}

	private keyedCaches(): KeyedCache[] {
		return [
			this.guilds,
			this.channels,
			this.roles,
			this.members,
			this.voiceStates,
			this.presences,
			this.scheduledEvents,
			this.stageInstances,
			this.autoModRules,
			this.integrations,
			this.entitlements,
			this.subscriptions,
		];
	}
}
```

- [ ] **Step 4 : Vérifier que le test passe**

Run : `npx vitest run test/events/store.test.ts`
Attendu : PASS (12 tests).

- [ ] **Step 5 : Prettier, lint et build, puis commit**

Run : `npx prettier --write shared/events/store.ts test/events/store.test.ts && npm run lint && npm run build`
Attendu : aucune erreur.

```bash
git add shared/events/store.ts test/events/store.test.ts
git commit -m "feat: add raw entity store for previous-state snapshots" -m "Co-Authored-By: Claude Opus 5.5 (1M context) <noreply@anthropic.com>"
```

---

### Task 4 : EventPipeline — cycle de vie des serveurs, messages, membres, rôles, salons

**Files:**
- Create: `shared/events/diff.ts`, `shared/events/handlers/helpers.ts`, `shared/events/handlers/guilds.ts`, `shared/events/handlers/messages.ts`, `shared/events/handlers/members.ts`, `shared/events/handlers/channels.ts`, `shared/events/pipeline.ts`, `test/helpers/packets.ts`
- Test: `test/events/diff.test.ts`, `test/events/pipeline.test.ts`

**Interfaces:**
- Consumes :
  - Task 2 : `JsonObject`, `toJson`, `getString`, `getObject`, `objects`, `withoutKeys`, `isJsonObject`, `NormalizedEvent`.
  - Task 3 : `EntityStore`, `KeyedCache`, `scopedKey`, `GUILD_COLLECTION_KEYS`.
- Produces :
  - `computeChanges(previous: JsonObject, next: JsonObject): string[]` : clés de `next` qui diffèrent de `previous`, triées.
  - `type PacketOf<T extends GatewayDispatchEvents>`, `interface GuildLifecycle { startup: Set<string>; outage: Set<string> }`, `interface PipelineContext { store: EntityStore; guilds: GuildLifecycle }`, `type PacketHandler<T>`, `type HandlerMap`.
  - `created(name, packet, data): NormalizedEvent`, `removed(name, packet, data, previous): NormalizedEvent`, `updated(name, packet, previous, next, options?: { emitted?: object; ignoreKeys?: readonly string[] }): NormalizedEvent`, `passThrough(name)`.
  - `storeCreated(cache, key, name, packet, data)`, `storeUpdated(cache, key, name, packet, data, ignoreKeys?)`, `storeRemoved(cache, key, name, packet, data)` : chacune renvoie `NormalizedEvent[]`.
  - `guildHandlers`, `messageHandlers`, `memberHandlers`, `channelHandlers` (`HandlerMap`).
  - `class EventPipeline { constructor(store: EntityStore); readonly store: EntityStore; ingest(packet: GatewayDispatchPayload): NormalizedEvent[] }`. Le dernier élément renvoyé est toujours `{ name: 'raw', gatewayType: packet.t, data: d, source: d }`.
  - `HANDLED_PACKET_TYPES: ReadonlySet<string>`
  - Test helpers : `packet(t: string, d: object): GatewayDispatchPayload`, `readyPacket(guildIds: string[])`, `guildCreatePacket(id: string, overrides?: object)`.

- [ ] **Step 1 : Écrire les fixtures de test**

`test/helpers/packets.ts` :

```ts
import type { GatewayDispatchPayload } from 'discord.js';

/** Builds a gateway dispatch packet; fixtures only carry the fields a test needs. */
export function packet(t: string, d: object): GatewayDispatchPayload {
	return { op: 0, s: 1, t, d } as unknown as GatewayDispatchPayload;
}

export function readyPacket(guildIds: string[]): GatewayDispatchPayload {
	return packet('READY', {
		v: 10,
		user: { id: 'bot', username: 'Bot', bot: true },
		guilds: guildIds.map((id) => ({ id, unavailable: true })),
		session_id: 'session',
		resume_gateway_url: 'wss://gateway.discord.gg',
		application: { id: 'app', flags: 0 },
	});
}

export function guildCreatePacket(id: string, overrides: object = {}): GatewayDispatchPayload {
	return packet('GUILD_CREATE', {
		id,
		name: `Guild ${id}`,
		roles: [{ id: 'r1', name: 'Mod' }],
		emojis: [{ id: 'e1', name: 'wave' }],
		stickers: [{ id: 'st1', name: 'hello' }],
		channels: [
			{ id: 'cat1', type: 4, name: 'Text' },
			{ id: 'c1', type: 0, name: 'general', parent_id: 'cat1' },
			{ id: 'v1', type: 2, name: 'Voice', parent_id: 'cat1' },
			{ id: 'v2', type: 2, name: 'Voice 2' },
		],
		threads: [{ id: 't1', type: 11, name: 'thread', parent_id: 'c1' }],
		members: [
			{
				user: { id: 'u1', username: 'alice' },
				roles: ['r1'],
				nick: null,
				premium_since: null,
				communication_disabled_until: null,
			},
		],
		voice_states: [{ user_id: 'u1', channel_id: 'v1', self_stream: false }],
		presences: [{ user: { id: 'u1' }, status: 'online', activities: [] }],
		stage_instances: [],
		guild_scheduled_events: [{ id: 'ev1', guild_id: id, name: 'Event' }],
		soundboard_sounds: [{ sound_id: 'snd1', guild_id: id, name: 'boom' }],
		...overrides,
	});
}
```

- [ ] **Step 2 : Écrire les tests en échec**

`test/events/diff.test.ts` :

```ts
import { describe, expect, it } from 'vitest';
import { computeChanges } from '../../shared/events/diff';

describe('computeChanges', () => {
	it('lists the keys of the new payload whose value changed, sorted', () => {
		expect(
			computeChanges(
				{ id: '1', name: 'a', roles: ['r1'], topic: 'x' },
				{ id: '1', roles: ['r1', 'r2'], name: 'b' },
			),
		).toEqual(['name', 'roles']);
	});

	it('compares nested values deeply', () => {
		expect(computeChanges({ user: { id: '1' } }, { user: { id: '1' } })).toEqual([]);
		expect(computeChanges({ user: { id: '1' } }, { user: { id: '2' } })).toEqual(['user']);
	});

	it('reports keys that did not exist before', () => {
		expect(computeChanges({}, { nick: 'Bob' })).toEqual(['nick']);
	});
});
```

`test/events/pipeline.test.ts` :

```ts
import { describe, expect, it } from 'vitest';
import { EventPipeline } from '../../shared/events/pipeline';
import { EntityStore, scopedKey } from '../../shared/events/store';
import type { NormalizedEvent } from '../../shared/events/types';
import { guildCreatePacket, packet, readyPacket } from '../helpers/packets';

function setup() {
	const store = new EntityStore({ messagesPerChannel: 10, messageLifetimeMs: 0 });
	return { store, pipeline: new EventPipeline(store) };
}

function started(guildIds: string[] = ['g1']) {
	const context = setup();
	context.pipeline.ingest(readyPacket(guildIds));
	for (const guildId of guildIds) {
		context.pipeline.ingest(guildCreatePacket(guildId));
	}
	return context;
}

const names = (events: NormalizedEvent[]) => events.map((event) => event.name);
const named = (events: NormalizedEvent[], name: string) =>
	events.find((event) => event.name === name);

describe('EventPipeline: lifecycle', () => {
	it('always ends with a raw event carrying the packet payload', () => {
		const { pipeline } = setup();
		const payload = { channel_id: 'c1', user_id: 'u1', timestamp: 1 };
		const events = pipeline.ingest(packet('TYPING_START', payload));
		expect(events[events.length - 1]).toEqual({
			name: 'raw',
			gatewayType: 'TYPING_START',
			data: payload,
			source: payload,
		});
	});

	it('remembers the bot identity from READY', () => {
		const { pipeline, store } = setup();
		expect(names(pipeline.ingest(readyPacket(['g1'])))).toEqual(['raw']);
		expect(store.selfUserId).toBe('bot');
		expect(store.selfUser).toMatchObject({ username: 'Bot' });
	});

	it('does not report the guilds loaded at startup as new', () => {
		const { pipeline, store } = setup();
		pipeline.ingest(readyPacket(['g1']));
		expect(names(pipeline.ingest(guildCreatePacket('g1')))).toEqual(['raw']);
		expect(store.channels.has('c1')).toBe(true);
	});

	it('reports a guild joined after startup', () => {
		const { pipeline } = started();
		expect(names(pipeline.ingest(guildCreatePacket('g2')))).toEqual(['guildCreate', 'raw']);
	});

	it('distinguishes an outage from a removal', () => {
		const { pipeline, store } = started();
		const outage = pipeline.ingest(packet('GUILD_DELETE', { id: 'g1', unavailable: true }));
		expect(names(outage)).toEqual(['guildUnavailable', 'raw']);
		expect(store.guilds.has('g1')).toBe(true);
		expect(names(pipeline.ingest(guildCreatePacket('g1')))).toEqual(['guildAvailable', 'raw']);

		const removal = pipeline.ingest(packet('GUILD_DELETE', { id: 'g1' }));
		expect(named(removal, 'guildDelete')?.old).toMatchObject({ id: 'g1', name: 'Guild g1' });
		expect(store.guilds.has('g1')).toBe(false);
		expect(store.channels.has('c1')).toBe(false);
	});

	it('reports guild setting changes without the cached collections', () => {
		const { pipeline } = started();
		const events = pipeline.ingest(
			packet('GUILD_UPDATE', {
				id: 'g1',
				name: 'Renamed',
				roles: [{ id: 'r1', name: 'Mod' }],
				emojis: [],
				stickers: [],
			}),
		);
		const update = named(events, 'guildUpdate');
		expect(update?.changes).toEqual(['name']);
		expect(update?.data).toMatchObject({ name: 'Renamed', roles: [{ id: 'r1', name: 'Mod' }] });
	});
});

describe('EventPipeline: messages', () => {
	const created = {
		id: 'm1',
		channel_id: 'c1',
		guild_id: 'g1',
		content: 'hello',
		edited_timestamp: null,
		author: { id: 'u1' },
	};

	it('returns the previous version of an edited message', () => {
		const { pipeline } = started();
		expect(names(pipeline.ingest(packet('MESSAGE_CREATE', created)))).toEqual([
			'messageCreate',
			'raw',
		]);
		const events = pipeline.ingest(
			packet('MESSAGE_UPDATE', {
				...created,
				content: 'hello!',
				edited_timestamp: '2026-10-01T10:00:00.000Z',
			}),
		);
		const update = named(events, 'messageUpdate');
		expect(update?.old).toMatchObject({ content: 'hello' });
		expect(update?.changes).toEqual(['content', 'edited_timestamp']);
		expect(update?.partial).toBeUndefined();
	});

	it('marks an edit of an uncached message as partial', () => {
		const { pipeline } = started();
		const events = pipeline.ingest(packet('MESSAGE_UPDATE', { id: 'm9', channel_id: 'c1', content: 'x' }));
		expect(named(events, 'messageUpdate')).toMatchObject({ old: null, changes: null, partial: true });
	});

	it('returns the content of a deleted message', () => {
		const { pipeline, store } = started();
		pipeline.ingest(packet('MESSAGE_CREATE', created));
		const events = pipeline.ingest(packet('MESSAGE_DELETE', { id: 'm1', channel_id: 'c1', guild_id: 'g1' }));
		expect(named(events, 'messageDelete')?.old).toMatchObject({ content: 'hello' });
		expect(store.messages.get('c1', 'm1')).toBeUndefined();
	});

	it('returns every cached message of a bulk delete', () => {
		const { pipeline } = started();
		pipeline.ingest(packet('MESSAGE_CREATE', created));
		const events = pipeline.ingest(
			packet('MESSAGE_DELETE_BULK', { ids: ['m1', 'm2'], channel_id: 'c1', guild_id: 'g1' }),
		);
		expect(named(events, 'messageDeleteBulk')?.old).toEqual({ messages: [created] });
	});

	it('passes reactions, poll votes, typing and pins through', () => {
		const { pipeline } = started();
		const cases: Array<[string, string]> = [
			['MESSAGE_REACTION_ADD', 'messageReactionAdd'],
			['MESSAGE_REACTION_REMOVE', 'messageReactionRemove'],
			['MESSAGE_REACTION_REMOVE_ALL', 'messageReactionRemoveAll'],
			['MESSAGE_REACTION_REMOVE_EMOJI', 'messageReactionRemoveEmoji'],
			['MESSAGE_POLL_VOTE_ADD', 'messagePollVoteAdd'],
			['MESSAGE_POLL_VOTE_REMOVE', 'messagePollVoteRemove'],
			['TYPING_START', 'typingStart'],
			['CHANNEL_PINS_UPDATE', 'channelPinsUpdate'],
		];
		for (const [type, name] of cases) {
			const payload = { channel_id: 'c1', message_id: 'm1', user_id: 'u1' };
			const event = named(pipeline.ingest(packet(type, payload)), name);
			expect(event?.data).toEqual(payload);
		}
	});
});

describe('EventPipeline: members and roles', () => {
	it('reports member changes against the hydrated member', () => {
		const { pipeline, store } = started();
		const events = pipeline.ingest(
			packet('GUILD_MEMBER_UPDATE', { guild_id: 'g1', user: { id: 'u1', username: 'alice' }, roles: ['r1'], nick: 'Bob' }),
		);
		const update = named(events, 'guildMemberUpdate');
		expect(update?.changes).toEqual(['nick']);
		expect(update?.old).toMatchObject({ nick: null });
		expect(store.members.get(scopedKey('g1', 'u1'))).toMatchObject({ nick: 'Bob' });
	});

	it('returns the removed member', () => {
		const { pipeline, store } = started();
		const events = pipeline.ingest(packet('GUILD_MEMBER_REMOVE', { guild_id: 'g1', user: { id: 'u1' } }));
		expect(named(events, 'guildMemberRemove')?.old).toMatchObject({ roles: ['r1'] });
		expect(store.members.has(scopedKey('g1', 'u1'))).toBe(false);
	});

	it('stores joined members and member chunks', () => {
		const { pipeline, store } = started();
		pipeline.ingest(packet('GUILD_MEMBER_ADD', { guild_id: 'g1', user: { id: 'u2' }, roles: [] }));
		pipeline.ingest(packet('GUILD_MEMBERS_CHUNK', { guild_id: 'g1', members: [{ user: { id: 'u3' }, roles: [] }] }));
		expect(store.members.has(scopedKey('g1', 'u2'))).toBe(true);
		expect(store.members.get(scopedKey('g1', 'u3'))).toMatchObject({ guild_id: 'g1' });
	});

	it('tracks presence and bot profile changes', () => {
		const { pipeline } = started();
		const presence = pipeline.ingest(
			packet('PRESENCE_UPDATE', { guild_id: 'g1', user: { id: 'u1' }, status: 'idle', activities: [] }),
		);
		expect(named(presence, 'presenceUpdate')?.changes).toEqual(['status']);
		const profile = pipeline.ingest(packet('USER_UPDATE', { id: 'bot', username: 'Renamed', bot: true }));
		expect(named(profile, 'userUpdate')?.changes).toEqual(['username']);
	});

	it('tracks role updates and deletions', () => {
		const { pipeline } = started();
		const update = pipeline.ingest(packet('GUILD_ROLE_UPDATE', { guild_id: 'g1', role: { id: 'r1', name: 'Admin' } }));
		expect(named(update, 'roleUpdate')).toMatchObject({ old: { name: 'Mod' }, changes: ['name'] });
		const removal = pipeline.ingest(packet('GUILD_ROLE_DELETE', { guild_id: 'g1', role_id: 'r1' }));
		expect(named(removal, 'roleDelete')?.old).toEqual({ id: 'r1', name: 'Admin' });
	});

	it('handles updates for entities it never saw (Review Focus 2)', () => {
		const { pipeline } = setup();
		expect(
			named(pipeline.ingest(packet('GUILD_ROLE_UPDATE', { guild_id: 'gX', role: { id: 'rX', name: 'New' } })), 'roleUpdate'),
		).toMatchObject({ old: null, changes: null, partial: true });
		expect(
			named(pipeline.ingest(packet('GUILD_MEMBER_REMOVE', { guild_id: 'gX', user: { id: 'uX' } })), 'guildMemberRemove')?.old,
		).toBeNull();
		expect(
			named(pipeline.ingest(packet('CHANNEL_DELETE', { id: 'cX', type: 0, guild_id: 'gX' })), 'channelDelete')?.old,
		).toBeNull();
	});
});

describe('EventPipeline: channels and threads', () => {
	it('tracks channel creation, updates and deletion', () => {
		const { pipeline, store } = started();
		pipeline.ingest(packet('CHANNEL_CREATE', { id: 'c9', type: 0, guild_id: 'g1', name: 'new' }));
		expect(store.channels.has('c9')).toBe(true);
		const update = pipeline.ingest(packet('CHANNEL_UPDATE', { id: 'c9', type: 0, guild_id: 'g1', name: 'renamed' }));
		expect(named(update, 'channelUpdate')?.changes).toEqual(['name']);
		const removal = pipeline.ingest(packet('CHANNEL_DELETE', { id: 'c9', type: 0, guild_id: 'g1', name: 'renamed' }));
		expect(named(removal, 'channelDelete')?.old).toMatchObject({ name: 'renamed' });
		expect(store.channels.has('c9')).toBe(false);
	});

	it('tracks threads, thread syncs and thread members', () => {
		const { pipeline, store } = started();
		const creation = pipeline.ingest(packet('THREAD_CREATE', { id: 't2', type: 11, guild_id: 'g1', parent_id: 'c1', newly_created: true }));
		expect(names(creation)).toEqual(['threadCreate', 'raw']);
		const update = pipeline.ingest(packet('THREAD_UPDATE', { id: 't2', type: 11, guild_id: 'g1', parent_id: 'c1', name: 'renamed' }));
		expect(named(update, 'threadUpdate')?.changes).toContain('name');
		const removal = pipeline.ingest(packet('THREAD_DELETE', { id: 't1', guild_id: 'g1', parent_id: 'c1', type: 11 }));
		expect(named(removal, 'threadDelete')?.old).toMatchObject({ name: 'thread' });
		pipeline.ingest(packet('THREAD_LIST_SYNC', { guild_id: 'g1', threads: [{ id: 't3', type: 11, parent_id: 'c1' }], members: [] }));
		expect(store.channels.has('t3')).toBe(true);
		expect(names(pipeline.ingest(packet('THREAD_MEMBERS_UPDATE', { id: 't3', guild_id: 'g1', member_count: 2 })))).toEqual([
			'threadMembersUpdate',
			'raw',
		]);
		expect(names(pipeline.ingest(packet('WEBHOOKS_UPDATE', { guild_id: 'g1', channel_id: 'c1' })))).toEqual([
			'webhooksUpdate',
			'raw',
		]);
	});
});
```

- [ ] **Step 3 : Vérifier que les tests échouent**

Run : `npx vitest run test/events/diff.test.ts test/events/pipeline.test.ts`
Attendu : FAIL, les modules `diff` et `pipeline` sont introuvables.

- [ ] **Step 4 : Implémenter `shared/events/diff.ts`**

```ts
import { isDeepStrictEqual } from 'node:util';
import type { JsonObject } from './json';

/** Top-level keys of `next` whose value differs from `previous` (deep comparison), sorted. */
export function computeChanges(previous: JsonObject, next: JsonObject): string[] {
	return Object.keys(next)
		.filter((key) => !isDeepStrictEqual(previous[key], next[key]))
		.sort();
}
```

- [ ] **Step 5 : Implémenter `shared/events/handlers/helpers.ts`**

```ts
import type { GatewayDispatchEvents, GatewayDispatchPayload } from 'discord.js';
import { computeChanges } from '../diff';
import { toJson, withoutKeys, type JsonObject } from '../json';
import type { EntityStore, KeyedCache } from '../store';
import type { NormalizedEvent } from '../types';

export type PacketOf<T extends GatewayDispatchEvents> = Extract<GatewayDispatchPayload, { t: T }>;

/** Tells GUILD_CREATE/GUILD_DELETE apart: startup load, outage, or the bot joining/leaving. */
export interface GuildLifecycle {
	readonly startup: Set<string>;
	readonly outage: Set<string>;
}

export interface PipelineContext {
	readonly store: EntityStore;
	readonly guilds: GuildLifecycle;
}

export type PacketHandler<T extends GatewayDispatchEvents> = (
	packet: PacketOf<T>,
	context: PipelineContext,
) => NormalizedEvent[];

export type HandlerMap = { [T in GatewayDispatchEvents]?: PacketHandler<T> };

export function created(name: string, packet: GatewayDispatchPayload, data: object): NormalizedEvent {
	return { name, gatewayType: packet.t, data: toJson(data), source: toJson(packet.d) };
}

export function removed(
	name: string,
	packet: GatewayDispatchPayload,
	data: object,
	previous: JsonObject | undefined,
): NormalizedEvent {
	return { ...created(name, packet, data), old: previous ?? null };
}

export function updated(
	name: string,
	packet: GatewayDispatchPayload,
	previous: JsonObject | undefined,
	next: JsonObject,
	options: { emitted?: object; ignoreKeys?: readonly string[] } = {},
): NormalizedEvent {
	const event = created(name, packet, options.emitted ?? next);
	if (previous === undefined) {
		return { ...event, old: null, changes: null, partial: true };
	}
	const ignoreKeys = options.ignoreKeys ?? [];
	return {
		...event,
		old: previous,
		changes: computeChanges(withoutKeys(previous, ignoreKeys), withoutKeys(next, ignoreKeys)),
	};
}

export function passThrough(name: string): (packet: GatewayDispatchPayload) => NormalizedEvent[] {
	return (packet) => [created(name, packet, packet.d)];
}

export function storeCreated(
	cache: KeyedCache,
	key: string,
	name: string,
	packet: GatewayDispatchPayload,
	data: object,
): NormalizedEvent[] {
	cache.set(key, toJson(data));
	return [created(name, packet, data)];
}

export function storeUpdated(
	cache: KeyedCache,
	key: string,
	name: string,
	packet: GatewayDispatchPayload,
	data: object,
	ignoreKeys?: readonly string[],
): NormalizedEvent[] {
	const next = toJson(data);
	const previous = cache.get(key);
	cache.merge(key, next);
	return [updated(name, packet, previous, next, { ignoreKeys })];
}

export function storeRemoved(
	cache: KeyedCache,
	key: string,
	name: string,
	packet: GatewayDispatchPayload,
	data: object,
): NormalizedEvent[] {
	const previous = cache.get(key);
	cache.delete(key);
	return [removed(name, packet, data, previous)];
}
```

- [ ] **Step 6 : Implémenter `shared/events/handlers/guilds.ts`**

```ts
import { GatewayDispatchEvents } from 'discord.js';
import { toJson, withoutKeys } from '../json';
import { GUILD_COLLECTION_KEYS, scopedKey } from '../store';
import { created, passThrough, removed, updated, type HandlerMap } from './helpers';

export const guildHandlers: HandlerMap = {
	[GatewayDispatchEvents.Ready]: (packet, { store, guilds }) => {
		// A new session starts from scratch: the following GUILD_CREATE packets reload everything.
		store.reset();
		store.selfUserId = packet.d.user.id;
		store.selfUser = toJson(packet.d.user);
		guilds.startup.clear();
		guilds.outage.clear();
		for (const guild of packet.d.guilds) {
			guilds.startup.add(guild.id);
		}
		return [];
	},
	[GatewayDispatchEvents.GuildCreate]: (packet, { store, guilds }) => {
		const guild = toJson(packet.d);
		const known = store.guilds.has(packet.d.id);
		store.hydrateGuild(guild);
		if (guilds.startup.delete(packet.d.id)) {
			return [];
		}
		if (guilds.outage.delete(packet.d.id)) {
			return [created('guildAvailable', packet, guild)];
		}
		return known ? [] : [created('guildCreate', packet, guild)];
	},
	[GatewayDispatchEvents.GuildUpdate]: (packet, { store }) => {
		const next = toJson(packet.d);
		const previous = store.guilds.get(packet.d.id);
		store.refreshGuild(next);
		return [
			updated('guildUpdate', packet, previous, withoutKeys(next, GUILD_COLLECTION_KEYS), {
				emitted: next,
			}),
		];
	},
	[GatewayDispatchEvents.GuildDelete]: (packet, { store, guilds }) => {
		const previous = store.guilds.get(packet.d.id);
		if (packet.d.unavailable === true) {
			guilds.outage.add(packet.d.id);
			return [removed('guildUnavailable', packet, packet.d, previous)];
		}
		store.purgeGuild(packet.d.id);
		return [removed('guildDelete', packet, packet.d, previous)];
	},
	[GatewayDispatchEvents.GuildRoleCreate]: (packet, { store }) => {
		store.roles.set(scopedKey(packet.d.guild_id, packet.d.role.id), toJson(packet.d.role));
		return [created('roleCreate', packet, packet.d)];
	},
	[GatewayDispatchEvents.GuildRoleUpdate]: (packet, { store }) => {
		const key = scopedKey(packet.d.guild_id, packet.d.role.id);
		const previous = store.roles.get(key);
		const next = toJson(packet.d.role);
		store.roles.set(key, next);
		return [updated('roleUpdate', packet, previous, next, { emitted: packet.d })];
	},
	[GatewayDispatchEvents.GuildRoleDelete]: (packet, { store }) => {
		const key = scopedKey(packet.d.guild_id, packet.d.role_id);
		const previous = store.roles.get(key);
		store.roles.delete(key);
		return [removed('roleDelete', packet, packet.d, previous)];
	},
	[GatewayDispatchEvents.GuildBanAdd]: passThrough('guildBanAdd'),
	[GatewayDispatchEvents.GuildBanRemove]: passThrough('guildBanRemove'),
	[GatewayDispatchEvents.GuildAuditLogEntryCreate]: passThrough('guildAuditLogEntryCreate'),
	[GatewayDispatchEvents.GuildIntegrationsUpdate]: passThrough('guildIntegrationsUpdate'),
};
```

- [ ] **Step 7 : Implémenter `shared/events/handlers/messages.ts`**

```ts
import { GatewayDispatchEvents } from 'discord.js';
import { toJson, type JsonObject } from '../json';
import { created, passThrough, removed, updated, type HandlerMap } from './helpers';

export const messageHandlers: HandlerMap = {
	[GatewayDispatchEvents.MessageCreate]: (packet, { store }) => {
		const message = toJson(packet.d);
		store.messages.set(message);
		return [created('messageCreate', packet, message)];
	},
	[GatewayDispatchEvents.MessageUpdate]: (packet, { store }) => {
		const next = toJson(packet.d);
		const previous = store.messages.get(packet.d.channel_id, packet.d.id);
		store.messages.set({ ...previous, ...next });
		return [updated('messageUpdate', packet, previous, next)];
	},
	[GatewayDispatchEvents.MessageDelete]: (packet, { store }) => {
		const previous = store.messages.get(packet.d.channel_id, packet.d.id);
		store.messages.delete(packet.d.channel_id, packet.d.id);
		return [removed('messageDelete', packet, packet.d, previous)];
	},
	[GatewayDispatchEvents.MessageDeleteBulk]: (packet, { store }) => {
		const previous = packet.d.ids
			.map((id) => store.messages.get(packet.d.channel_id, id))
			.filter((message): message is JsonObject => message !== undefined);
		for (const id of packet.d.ids) {
			store.messages.delete(packet.d.channel_id, id);
		}
		return [{ ...created('messageDeleteBulk', packet, packet.d), old: { messages: previous } }];
	},
	[GatewayDispatchEvents.MessageReactionAdd]: passThrough('messageReactionAdd'),
	[GatewayDispatchEvents.MessageReactionRemove]: passThrough('messageReactionRemove'),
	[GatewayDispatchEvents.MessageReactionRemoveAll]: passThrough('messageReactionRemoveAll'),
	[GatewayDispatchEvents.MessageReactionRemoveEmoji]: passThrough('messageReactionRemoveEmoji'),
	[GatewayDispatchEvents.MessagePollVoteAdd]: passThrough('messagePollVoteAdd'),
	[GatewayDispatchEvents.MessagePollVoteRemove]: passThrough('messagePollVoteRemove'),
	[GatewayDispatchEvents.TypingStart]: passThrough('typingStart'),
	[GatewayDispatchEvents.ChannelPinsUpdate]: passThrough('channelPinsUpdate'),
};
```

- [ ] **Step 8 : Implémenter `shared/events/handlers/members.ts`**

```ts
import { GatewayDispatchEvents } from 'discord.js';
import { getObject, getString, objects, toJson } from '../json';
import { scopedKey } from '../store';
import { created, removed, updated, type HandlerMap } from './helpers';

export const memberHandlers: HandlerMap = {
	[GatewayDispatchEvents.GuildMemberAdd]: (packet, { store }) => {
		const member = toJson(packet.d);
		const userId = getString(getObject(member, 'user'), 'id');
		if (userId !== undefined) {
			store.members.set(scopedKey(packet.d.guild_id, userId), member);
		}
		return [created('guildMemberAdd', packet, member)];
	},
	[GatewayDispatchEvents.GuildMemberUpdate]: (packet, { store }) => {
		const key = scopedKey(packet.d.guild_id, packet.d.user.id);
		const next = toJson(packet.d);
		const previous = store.members.get(key);
		store.members.merge(key, next);
		return [updated('guildMemberUpdate', packet, previous, next)];
	},
	[GatewayDispatchEvents.GuildMemberRemove]: (packet, { store }) => {
		const key = scopedKey(packet.d.guild_id, packet.d.user.id);
		const previous = store.members.get(key);
		store.members.delete(key);
		return [removed('guildMemberRemove', packet, packet.d, previous)];
	},
	[GatewayDispatchEvents.GuildMembersChunk]: (packet, { store }) => {
		for (const member of objects(toJson(packet.d).members)) {
			const userId = getString(getObject(member, 'user'), 'id');
			if (userId !== undefined) {
				store.members.set(scopedKey(packet.d.guild_id, userId), {
					...member,
					guild_id: packet.d.guild_id,
				});
			}
		}
		return [created('guildMembersChunk', packet, packet.d)];
	},
	[GatewayDispatchEvents.PresenceUpdate]: (packet, { store }) => {
		const key = scopedKey(packet.d.guild_id, packet.d.user.id);
		const next = toJson(packet.d);
		const previous = store.presences.get(key);
		store.presences.set(key, next);
		return [updated('presenceUpdate', packet, previous, next)];
	},
	[GatewayDispatchEvents.UserUpdate]: (packet, { store }) => {
		const next = toJson(packet.d);
		const previous = packet.d.id === store.selfUserId ? (store.selfUser ?? undefined) : undefined;
		if (packet.d.id === store.selfUserId) {
			store.selfUser = next;
		}
		return [updated('userUpdate', packet, previous, next)];
	},
};
```

- [ ] **Step 9 : Implémenter `shared/events/handlers/channels.ts`**

```ts
import { GatewayDispatchEvents } from 'discord.js';
import { getString, objects, toJson } from '../json';
import { passThrough, removed, storeCreated, storeUpdated, type HandlerMap } from './helpers';

export const channelHandlers: HandlerMap = {
	[GatewayDispatchEvents.ChannelCreate]: (packet, { store }) =>
		storeCreated(store.channels, packet.d.id, 'channelCreate', packet, packet.d),
	[GatewayDispatchEvents.ChannelUpdate]: (packet, { store }) =>
		storeUpdated(store.channels, packet.d.id, 'channelUpdate', packet, packet.d),
	[GatewayDispatchEvents.ChannelDelete]: (packet, { store }) => {
		const previous = store.channels.get(packet.d.id);
		store.deleteChannel(packet.d.id);
		return [removed('channelDelete', packet, packet.d, previous)];
	},
	[GatewayDispatchEvents.ThreadCreate]: (packet, { store }) =>
		storeCreated(store.channels, packet.d.id, 'threadCreate', packet, packet.d),
	[GatewayDispatchEvents.ThreadUpdate]: (packet, { store }) =>
		storeUpdated(store.channels, packet.d.id, 'threadUpdate', packet, packet.d),
	[GatewayDispatchEvents.ThreadDelete]: (packet, { store }) => {
		const previous = store.channels.get(packet.d.id);
		store.deleteChannel(packet.d.id);
		return [removed('threadDelete', packet, packet.d, previous)];
	},
	[GatewayDispatchEvents.ThreadListSync]: (packet, { store }) => {
		for (const thread of objects(toJson(packet.d).threads)) {
			const threadId = getString(thread, 'id');
			if (threadId !== undefined) {
				store.channels.set(threadId, { ...thread, guild_id: packet.d.guild_id });
			}
		}
		return passThrough('threadListSync')(packet);
	},
	[GatewayDispatchEvents.ThreadMemberUpdate]: passThrough('threadMemberUpdate'),
	[GatewayDispatchEvents.ThreadMembersUpdate]: passThrough('threadMembersUpdate'),
	[GatewayDispatchEvents.WebhooksUpdate]: passThrough('webhooksUpdate'),
};
```

- [ ] **Step 10 : Implémenter `shared/events/pipeline.ts`**

```ts
import type { GatewayDispatchPayload } from 'discord.js';
import { channelHandlers } from './handlers/channels';
import { guildHandlers } from './handlers/guilds';
import type { HandlerMap, PipelineContext } from './handlers/helpers';
import { memberHandlers } from './handlers/members';
import { messageHandlers } from './handlers/messages';
import { isJsonObject, type JsonObject } from './json';
import type { EntityStore } from './store';
import type { NormalizedEvent } from './types';

const HANDLERS: HandlerMap = {
	...guildHandlers,
	...messageHandlers,
	...memberHandlers,
	...channelHandlers,
};

export const HANDLED_PACKET_TYPES: ReadonlySet<string> = new Set(Object.keys(HANDLERS));

type AnyPacketHandler = (packet: GatewayDispatchPayload, context: PipelineContext) => NormalizedEvent[];

/** Turns gateway packets into normalized events while keeping the entity store up to date. */
export class EventPipeline {
	private readonly context: PipelineContext;

	constructor(readonly store: EntityStore) {
		this.context = { store, guilds: { startup: new Set(), outage: new Set() } };
	}

	ingest(packet: GatewayDispatchPayload): NormalizedEvent[] {
		// The map is keyed by packet type, so the handler found always matches the packet;
		// TypeScript cannot correlate the two through the union, hence the widening.
		const handler = HANDLERS[packet.t] as AnyPacketHandler | undefined;
		const events = handler ? handler(packet, this.context) : [];
		const payload: unknown = packet.d;
		const source: JsonObject = isJsonObject(payload) ? payload : {};
		return [...events, { name: 'raw', gatewayType: packet.t, data: source, source }];
	}
}
```

- [ ] **Step 11 : Vérifier que les tests passent**

Run : `npx vitest run test/events`
Attendu : PASS (diff : 3, pipeline : 19, plus les tests précédents).

- [ ] **Step 12 : Prettier, lint et build, puis commit**

Run : `npx prettier --write shared/events test/events test/helpers && npm run lint && npm run build`
Attendu : aucune erreur. Si `tsc` refuse une propriété de paquet, par exemple parce qu'un champ est optionnel dans `discord-api-types` 0.38.56, passer par `getString(getObject(toJson(packet.d), ...))` comme dans `GuildMemberAdd`, sans cast.

```bash
git add shared/events test/events test/helpers
git commit -m "feat: add raw-first event pipeline for guild, message, member and channel packets" -m "Co-Authored-By: Claude Opus 5.5 (1M context) <noreply@anthropic.com>"
```

---

### Task 5 : EventPipeline — vocal, stage, expressions, invitations, événements programmés, AutoMod, intégrations, monétisation

**Files:**
- Create: `shared/events/handlers/voice.ts`, `shared/events/handlers/expressions.ts`, `shared/events/handlers/misc.ts`
- Modify: `shared/events/pipeline.ts` (objet `HANDLERS`)
- Test: `test/events/pipeline-more.test.ts`

**Interfaces:**
- Consumes (Task 4) : `created`, `removed`, `updated`, `passThrough`, `storeCreated`, `storeUpdated`, `storeRemoved`, `HandlerMap`, `EventPipeline`, `HANDLED_PACKET_TYPES`, les fixtures `packet` / `readyPacket` / `guildCreatePacket`. Task 3 : `scopedKey`. Task 2 : `EVENT_CATALOG`.
- Produces : `voiceHandlers`, `expressionHandlers`, `miscHandlers` (`HandlerMap`). Après cette tâche, `HANDLED_PACKET_TYPES` couvre tous les paquets du catalogue.

- [ ] **Step 1 : Écrire le test en échec**

`test/events/pipeline-more.test.ts` :

```ts
import { describe, expect, it } from 'vitest';
import { EVENT_CATALOG } from '../../shared/events/catalog';
import { EventPipeline, HANDLED_PACKET_TYPES } from '../../shared/events/pipeline';
import { EntityStore, scopedKey } from '../../shared/events/store';
import type { NormalizedEvent } from '../../shared/events/types';
import { guildCreatePacket, packet, readyPacket } from '../helpers/packets';

function started() {
	const store = new EntityStore({ messagesPerChannel: 10, messageLifetimeMs: 0 });
	const pipeline = new EventPipeline(store);
	pipeline.ingest(readyPacket(['g1']));
	pipeline.ingest(guildCreatePacket('g1'));
	return { store, pipeline };
}

const withoutRaw = (events: NormalizedEvent[]) => events.filter((event) => event.name !== 'raw');
const named = (events: NormalizedEvent[], name: string) =>
	events.find((event) => event.name === name);

describe('EventPipeline: voice and stage', () => {
	it('treats a first join as a state change with no previous state', () => {
		const { pipeline, store } = started();
		const events = pipeline.ingest(
			packet('VOICE_STATE_UPDATE', { guild_id: 'g1', user_id: 'u2', channel_id: 'v1' }),
		);
		expect(named(events, 'voiceStateUpdate')).toMatchObject({ old: null, changes: null });
		expect(named(events, 'voiceStateUpdate')?.partial).toBeUndefined();
		expect(store.voiceStates.has(scopedKey('g1', 'u2'))).toBe(true);
	});

	it('compares with the cached state and forgets members who left', () => {
		const { pipeline, store } = started();
		const moved = pipeline.ingest(
			packet('VOICE_STATE_UPDATE', { guild_id: 'g1', user_id: 'u1', channel_id: 'v2', self_stream: false, member: { roles: [] } }),
		);
		expect(named(moved, 'voiceStateUpdate')?.changes).toEqual(['channel_id']);
		pipeline.ingest(packet('VOICE_STATE_UPDATE', { guild_id: 'g1', user_id: 'u1', channel_id: null }));
		expect(store.voiceStates.has(scopedKey('g1', 'u1'))).toBe(false);
	});

	it('passes voice server, effects and channel statuses through', () => {
		const { pipeline } = started();
		const cases: Array<[string, string]> = [
			['VOICE_CHANNEL_EFFECT_SEND', 'voiceChannelEffectSend'],
			['VOICE_SERVER_UPDATE', 'voiceServerUpdate'],
			['VOICE_CHANNEL_STATUS_UPDATE', 'voiceChannelStatusUpdate'],
			['VOICE_CHANNEL_START_TIME_UPDATE', 'voiceChannelStartTimeUpdate'],
		];
		for (const [type, name] of cases) {
			expect(withoutRaw(pipeline.ingest(packet(type, { guild_id: 'g1', id: 'v1', channel_id: 'v1' })))[0]?.name).toBe(name);
		}
	});

	it('tracks stage instances', () => {
		const { pipeline } = started();
		pipeline.ingest(packet('STAGE_INSTANCE_CREATE', { id: 'si1', guild_id: 'g1', channel_id: 'v1', topic: 'Q&A' }));
		const update = pipeline.ingest(packet('STAGE_INSTANCE_UPDATE', { id: 'si1', guild_id: 'g1', channel_id: 'v1', topic: 'AMA' }));
		expect(named(update, 'stageInstanceUpdate')?.changes).toEqual(['topic']);
		const end = pipeline.ingest(packet('STAGE_INSTANCE_DELETE', { id: 'si1', guild_id: 'g1', channel_id: 'v1' }));
		expect(named(end, 'stageInstanceDelete')?.old).toMatchObject({ topic: 'AMA' });
	});
});

describe('EventPipeline: expressions', () => {
	it('splits an emoji list update into created, updated and deleted emojis', () => {
		const { pipeline } = started();
		const events = withoutRaw(
			pipeline.ingest(
				packet('GUILD_EMOJIS_UPDATE', {
					guild_id: 'g1',
					emojis: [
						{ id: 'e1', name: 'hi' },
						{ id: 'e2', name: 'new' },
					],
				}),
			),
		);
		expect(events.map((event) => [event.name, event.data.id])).toEqual([
			['emojiCreate', 'e2'],
			['emojiUpdate', 'e1'],
		]);
		expect(named(events, 'emojiUpdate')).toMatchObject({ old: { name: 'wave' }, changes: ['name'] });
		expect(named(events, 'emojiCreate')?.data.guild_id).toBe('g1');

		const deletion = withoutRaw(pipeline.ingest(packet('GUILD_EMOJIS_UPDATE', { guild_id: 'g1', emojis: [] })));
		expect(deletion.map((event) => [event.name, event.data.id])).toEqual([
			['emojiDelete', 'e1'],
			['emojiDelete', 'e2'],
		]);
	});

	it('does not guess changes when the previous list is unknown', () => {
		const { pipeline } = started();
		expect(withoutRaw(pipeline.ingest(packet('GUILD_STICKERS_UPDATE', { guild_id: 'g9', stickers: [{ id: 'x' }] })))).toEqual([]);
	});

	it('diffs sticker lists too', () => {
		const { pipeline } = started();
		const events = withoutRaw(pipeline.ingest(packet('GUILD_STICKERS_UPDATE', { guild_id: 'g1', stickers: [] })));
		expect(events.map((event) => event.name)).toEqual(['stickerDelete']);
	});

	it('tracks soundboard sounds', () => {
		const { pipeline, store } = started();
		pipeline.ingest(packet('GUILD_SOUNDBOARD_SOUND_CREATE', { sound_id: 'snd2', guild_id: 'g1', name: 'ding' }));
		expect(store.soundboardSounds.get('g1')).toHaveLength(2);
		const update = pipeline.ingest(packet('GUILD_SOUNDBOARD_SOUND_UPDATE', { sound_id: 'snd2', guild_id: 'g1', name: 'dong' }));
		expect(named(update, 'guildSoundboardSoundUpdate')).toMatchObject({ old: { name: 'ding' }, changes: ['name'] });
		const removal = pipeline.ingest(packet('GUILD_SOUNDBOARD_SOUND_DELETE', { sound_id: 'snd2', guild_id: 'g1' }));
		expect(named(removal, 'guildSoundboardSoundDelete')?.old).toMatchObject({ name: 'dong' });
		pipeline.ingest(packet('GUILD_SOUNDBOARD_SOUNDS_UPDATE', { guild_id: 'g1', soundboard_sounds: [] }));
		expect(store.soundboardSounds.get('g1')).toEqual([]);
		const answer = pipeline.ingest(packet('SOUNDBOARD_SOUNDS', { guild_id: 'g1', soundboard_sounds: [{ sound_id: 'snd9' }] }));
		expect(named(answer, 'soundboardSounds')).toBeDefined();
		expect(store.soundboardSounds.get('g1')).toHaveLength(1);
	});
});

describe('EventPipeline: remaining packets', () => {
	it('keeps previous states of scheduled events, AutoMod rules, integrations, entitlements and subscriptions', () => {
		const { pipeline } = started();
		const cases: Array<[string, string, object, object]> = [
			['GUILD_SCHEDULED_EVENT', 'guildScheduledEvent', { id: 'ev1', guild_id: 'g1', name: 'Event' }, { name: 'Renamed' }],
			['AUTO_MODERATION_RULE', 'autoModerationRule', { id: 'am1', guild_id: 'g1', name: 'Rule' }, { name: 'Strict' }],
			['INTEGRATION', 'integration', { id: 'i1', guild_id: 'g1', name: 'Bot' }, { name: 'Bot 2' }],
			['ENTITLEMENT', 'entitlement', { id: 'en1', user_id: 'u1', ends_at: null }, { ends_at: '2027-01-01T00:00:00.000Z' }],
			['SUBSCRIPTION', 'subscription', { id: 'sub1', user_id: 'u1', status: 0 }, { status: 1 }],
		];
		for (const [type, name, base, change] of cases) {
			expect(named(pipeline.ingest(packet(`${type}_CREATE`, base)), `${name}Create`)).toBeDefined();
			const update = named(pipeline.ingest(packet(`${type}_UPDATE`, { ...base, ...change })), `${name}Update`);
			expect(update?.changes).toEqual(Object.keys(change));
			expect(named(pipeline.ingest(packet(`${type}_DELETE`, base)), `${name}Delete`)?.old).toMatchObject(change);
		}
	});

	it('passes the remaining packets through', () => {
		const { pipeline } = started();
		const cases: Array<[string, string]> = [
			['INVITE_CREATE', 'inviteCreate'],
			['INVITE_DELETE', 'inviteDelete'],
			['GUILD_SCHEDULED_EVENT_USER_ADD', 'guildScheduledEventUserAdd'],
			['GUILD_SCHEDULED_EVENT_USER_REMOVE', 'guildScheduledEventUserRemove'],
			['AUTO_MODERATION_ACTION_EXECUTION', 'autoModerationActionExecution'],
			['APPLICATION_COMMAND_PERMISSIONS_UPDATE', 'applicationCommandPermissionsUpdate'],
		];
		for (const [type, name] of cases) {
			expect(withoutRaw(pipeline.ingest(packet(type, { guild_id: 'g1', id: 'x' })))[0]?.name).toBe(name);
		}
	});

	it('has a handler for every packet the catalog relies on', () => {
		for (const definition of EVENT_CATALOG) {
			for (const packetType of definition.packets) {
				expect(HANDLED_PACKET_TYPES.has(packetType)).toBe(true);
			}
		}
	});

	it('only emits catalog event names', () => {
		const { pipeline } = started();
		const known = new Set(EVENT_CATALOG.map((definition) => definition.name));
		const events = [
			...pipeline.ingest(packet('MESSAGE_CREATE', { id: 'm', channel_id: 'c1', content: '' })),
			...pipeline.ingest(packet('GUILD_EMOJIS_UPDATE', { guild_id: 'g1', emojis: [] })),
			...pipeline.ingest(packet('VOICE_STATE_UPDATE', { guild_id: 'g1', user_id: 'u1', channel_id: null })),
		];
		for (const event of events) {
			expect(known.has(event.name)).toBe(true);
		}
	});
});
```

- [ ] **Step 2 : Vérifier que le test échoue**

Run : `npx vitest run test/events/pipeline-more.test.ts`
Attendu : FAIL. Les événements vocaux, d'expressions et « remaining » ne sont pas produits (`undefined`), et le test de couverture des handlers échoue.

- [ ] **Step 3 : Implémenter `shared/events/handlers/voice.ts`**

```ts
import { GatewayDispatchEvents } from 'discord.js';
import { toJson } from '../json';
import { scopedKey } from '../store';
import {
	created,
	passThrough,
	storeCreated,
	storeRemoved,
	storeUpdated,
	updated,
	type HandlerMap,
} from './helpers';

export const voiceHandlers: HandlerMap = {
	[GatewayDispatchEvents.VoiceStateUpdate]: (packet, { store }) => {
		const next = toJson(packet.d);
		const guildId = packet.d.guild_id;
		if (guildId === undefined) {
			return [created('voiceStateUpdate', packet, next)];
		}
		const key = scopedKey(guildId, packet.d.user_id);
		const previous = store.voiceStates.get(key);
		if (packet.d.channel_id === null) {
			store.voiceStates.delete(key);
		} else {
			store.voiceStates.set(key, next);
		}
		// Voice states are hydrated from GUILD_CREATE: no cached state means "was not in voice".
		if (previous === undefined) {
			return [{ ...created('voiceStateUpdate', packet, next), old: null, changes: null }];
		}
		// `member` is only sent with live updates, not with the GUILD_CREATE snapshot.
		return [updated('voiceStateUpdate', packet, previous, next, { ignoreKeys: ['member'] })];
	},
	[GatewayDispatchEvents.VoiceChannelEffectSend]: passThrough('voiceChannelEffectSend'),
	[GatewayDispatchEvents.VoiceServerUpdate]: passThrough('voiceServerUpdate'),
	[GatewayDispatchEvents.VoiceChannelStatusUpdate]: passThrough('voiceChannelStatusUpdate'),
	[GatewayDispatchEvents.VoiceChannelStartTimeUpdate]: passThrough('voiceChannelStartTimeUpdate'),
	[GatewayDispatchEvents.StageInstanceCreate]: (packet, { store }) =>
		storeCreated(store.stageInstances, packet.d.id, 'stageInstanceCreate', packet, packet.d),
	[GatewayDispatchEvents.StageInstanceUpdate]: (packet, { store }) =>
		storeUpdated(store.stageInstances, packet.d.id, 'stageInstanceUpdate', packet, packet.d),
	[GatewayDispatchEvents.StageInstanceDelete]: (packet, { store }) =>
		storeRemoved(store.stageInstances, packet.d.id, 'stageInstanceDelete', packet, packet.d),
};
```

- [ ] **Step 4 : Implémenter `shared/events/handlers/expressions.ts`**

```ts
import { isDeepStrictEqual } from 'node:util';
import { GatewayDispatchEvents, type GatewayDispatchPayload } from 'discord.js';
import { getString, objects, toJson, type JsonObject } from '../json';
import type { NormalizedEvent } from '../types';
import { created, removed, updated, type HandlerMap } from './helpers';

interface ListDiff {
	created: JsonObject[];
	updated: Array<{ previous: JsonObject; next: JsonObject }>;
	deleted: JsonObject[];
}

function diffById(previous: JsonObject[], next: JsonObject[], idKey: string): ListDiff {
	const before = new Map(previous.map((item) => [getString(item, idKey), item]));
	const after = new Map(next.map((item) => [getString(item, idKey), item]));
	const diff: ListDiff = { created: [], updated: [], deleted: [] };
	for (const [id, item] of after) {
		const old = before.get(id);
		if (old === undefined) {
			diff.created.push(item);
		} else if (!isDeepStrictEqual(old, item)) {
			diff.updated.push({ previous: old, next: item });
		}
	}
	for (const [id, item] of before) {
		if (!after.has(id)) {
			diff.deleted.push(item);
		}
	}
	return diff;
}

/** GUILD_EMOJIS_UPDATE / GUILD_STICKERS_UPDATE carry the whole list: one event per changed item. */
function listEvents(
	prefix: 'emoji' | 'sticker',
	packet: GatewayDispatchPayload,
	guildId: string,
	previous: JsonObject[] | undefined,
	next: JsonObject[],
): NormalizedEvent[] {
	if (previous === undefined) {
		return [];
	}
	const diff = diffById(previous, next, 'id');
	return [
		...diff.created.map((item) => created(`${prefix}Create`, packet, { ...item, guild_id: guildId })),
		...diff.updated.map(({ previous: before, next: after }) =>
			updated(`${prefix}Update`, packet, before, after, { emitted: { ...after, guild_id: guildId } }),
		),
		...diff.deleted.map((item) =>
			removed(`${prefix}Delete`, packet, { ...item, guild_id: guildId }, item),
		),
	];
}

export const expressionHandlers: HandlerMap = {
	[GatewayDispatchEvents.GuildEmojisUpdate]: (packet, { store }) => {
		const next = objects(toJson(packet.d).emojis);
		const previous = store.emojis.get(packet.d.guild_id);
		store.emojis.set(packet.d.guild_id, next);
		return listEvents('emoji', packet, packet.d.guild_id, previous, next);
	},
	[GatewayDispatchEvents.GuildStickersUpdate]: (packet, { store }) => {
		const next = objects(toJson(packet.d).stickers);
		const previous = store.stickers.get(packet.d.guild_id);
		store.stickers.set(packet.d.guild_id, next);
		return listEvents('sticker', packet, packet.d.guild_id, previous, next);
	},
	[GatewayDispatchEvents.GuildSoundboardSoundCreate]: (packet, { store }) => {
		const sound = toJson(packet.d);
		const guildId = packet.d.guild_id;
		if (guildId !== undefined) {
			store.soundboardSounds.set(guildId, [...(store.soundboardSounds.get(guildId) ?? []), sound]);
		}
		return [created('guildSoundboardSoundCreate', packet, sound)];
	},
	[GatewayDispatchEvents.GuildSoundboardSoundUpdate]: (packet, { store }) => {
		const next = toJson(packet.d);
		const guildId = packet.d.guild_id;
		const list = guildId === undefined ? [] : (store.soundboardSounds.get(guildId) ?? []);
		const previous = list.find((sound) => sound.sound_id === packet.d.sound_id);
		if (guildId !== undefined) {
			store.soundboardSounds.set(guildId, [
				...list.filter((sound) => sound.sound_id !== packet.d.sound_id),
				next,
			]);
		}
		return [updated('guildSoundboardSoundUpdate', packet, previous, next)];
	},
	[GatewayDispatchEvents.GuildSoundboardSoundDelete]: (packet, { store }) => {
		const list = store.soundboardSounds.get(packet.d.guild_id) ?? [];
		const previous = list.find((sound) => sound.sound_id === packet.d.sound_id);
		store.soundboardSounds.set(
			packet.d.guild_id,
			list.filter((sound) => sound.sound_id !== packet.d.sound_id),
		);
		return [removed('guildSoundboardSoundDelete', packet, packet.d, previous)];
	},
	[GatewayDispatchEvents.GuildSoundboardSoundsUpdate]: (packet, { store }) => {
		store.soundboardSounds.set(packet.d.guild_id, objects(toJson(packet.d).soundboard_sounds));
		return [created('guildSoundboardSoundsUpdate', packet, packet.d)];
	},
	[GatewayDispatchEvents.SoundboardSounds]: (packet, { store }) => {
		store.soundboardSounds.set(packet.d.guild_id, objects(toJson(packet.d).soundboard_sounds));
		return [created('soundboardSounds', packet, packet.d)];
	},
};
```

- [ ] **Step 5 : Implémenter `shared/events/handlers/misc.ts`**

```ts
import { GatewayDispatchEvents } from 'discord.js';
import { scopedKey } from '../store';
import { passThrough, storeCreated, storeRemoved, storeUpdated, type HandlerMap } from './helpers';

export const miscHandlers: HandlerMap = {
	[GatewayDispatchEvents.InviteCreate]: passThrough('inviteCreate'),
	[GatewayDispatchEvents.InviteDelete]: passThrough('inviteDelete'),
	[GatewayDispatchEvents.GuildScheduledEventCreate]: (packet, { store }) =>
		storeCreated(store.scheduledEvents, packet.d.id, 'guildScheduledEventCreate', packet, packet.d),
	[GatewayDispatchEvents.GuildScheduledEventUpdate]: (packet, { store }) =>
		storeUpdated(store.scheduledEvents, packet.d.id, 'guildScheduledEventUpdate', packet, packet.d),
	[GatewayDispatchEvents.GuildScheduledEventDelete]: (packet, { store }) =>
		storeRemoved(store.scheduledEvents, packet.d.id, 'guildScheduledEventDelete', packet, packet.d),
	[GatewayDispatchEvents.GuildScheduledEventUserAdd]: passThrough('guildScheduledEventUserAdd'),
	[GatewayDispatchEvents.GuildScheduledEventUserRemove]: passThrough('guildScheduledEventUserRemove'),
	[GatewayDispatchEvents.AutoModerationRuleCreate]: (packet, { store }) =>
		storeCreated(store.autoModRules, packet.d.id, 'autoModerationRuleCreate', packet, packet.d),
	[GatewayDispatchEvents.AutoModerationRuleUpdate]: (packet, { store }) =>
		storeUpdated(store.autoModRules, packet.d.id, 'autoModerationRuleUpdate', packet, packet.d),
	[GatewayDispatchEvents.AutoModerationRuleDelete]: (packet, { store }) =>
		storeRemoved(store.autoModRules, packet.d.id, 'autoModerationRuleDelete', packet, packet.d),
	[GatewayDispatchEvents.AutoModerationActionExecution]: passThrough('autoModerationActionExecution'),
	[GatewayDispatchEvents.IntegrationCreate]: (packet, { store }) =>
		storeCreated(store.integrations, scopedKey(packet.d.guild_id, packet.d.id), 'integrationCreate', packet, packet.d),
	[GatewayDispatchEvents.IntegrationUpdate]: (packet, { store }) =>
		storeUpdated(store.integrations, scopedKey(packet.d.guild_id, packet.d.id), 'integrationUpdate', packet, packet.d),
	[GatewayDispatchEvents.IntegrationDelete]: (packet, { store }) =>
		storeRemoved(store.integrations, scopedKey(packet.d.guild_id, packet.d.id), 'integrationDelete', packet, packet.d),
	[GatewayDispatchEvents.EntitlementCreate]: (packet, { store }) =>
		storeCreated(store.entitlements, packet.d.id, 'entitlementCreate', packet, packet.d),
	[GatewayDispatchEvents.EntitlementUpdate]: (packet, { store }) =>
		storeUpdated(store.entitlements, packet.d.id, 'entitlementUpdate', packet, packet.d),
	[GatewayDispatchEvents.EntitlementDelete]: (packet, { store }) =>
		storeRemoved(store.entitlements, packet.d.id, 'entitlementDelete', packet, packet.d),
	[GatewayDispatchEvents.SubscriptionCreate]: (packet, { store }) =>
		storeCreated(store.subscriptions, packet.d.id, 'subscriptionCreate', packet, packet.d),
	[GatewayDispatchEvents.SubscriptionUpdate]: (packet, { store }) =>
		storeUpdated(store.subscriptions, packet.d.id, 'subscriptionUpdate', packet, packet.d),
	[GatewayDispatchEvents.SubscriptionDelete]: (packet, { store }) =>
		storeRemoved(store.subscriptions, packet.d.id, 'subscriptionDelete', packet, packet.d),
	[GatewayDispatchEvents.ApplicationCommandPermissionsUpdate]: passThrough(
		'applicationCommandPermissionsUpdate',
	),
};
```

- [ ] **Step 6 : Enregistrer les nouveaux handlers dans `shared/events/pipeline.ts`**

Ajouter les imports :

```ts
import { expressionHandlers } from './handlers/expressions';
import { miscHandlers } from './handlers/misc';
import { voiceHandlers } from './handlers/voice';
```

et remplacer l'objet `HANDLERS` par :

```ts
const HANDLERS: HandlerMap = {
	...guildHandlers,
	...messageHandlers,
	...memberHandlers,
	...channelHandlers,
	...voiceHandlers,
	...expressionHandlers,
	...miscHandlers,
};
```

- [ ] **Step 7 : Vérifier que les tests passent**

Run : `npx vitest run test/events`
Attendu : PASS (pipeline-more : 12, en plus des précédents).

- [ ] **Step 8 : Prettier, lint et build, puis commit**

Run : `npx prettier --write shared/events test/events && npm run lint && npm run build`
Attendu : aucune erreur. Si `tsc` signale un champ requis ou optionnel différent dans `discord-api-types` (par exemple `guild_id` d'un paquet), appliquer la même garde `!== undefined` que pour `GuildSoundboardSoundCreate`.

```bash
git add shared/events test/events
git commit -m "feat: handle voice, expression, scheduled event, automod and monetization packets" -m "Co-Authored-By: Claude Opus 5.5 (1M context) <noreply@anthropic.com>"
```

---

### Task 6 : Événements dérivés

**Files:**
- Create: `shared/events/derived.ts`
- Modify: `shared/events/pipeline.ts` (méthode `ingest`)
- Test: `test/events/derived.test.ts`

**Interfaces:**
- Consumes (Tasks 2 et 4) : `NormalizedEvent`, `JsonObject`, `getString`, `isJsonObject`, `strings`, `EventPipeline`.
- Produces :
  - `deriveEvents(event: NormalizedEvent, selfUserId: string | null, now?: number): NormalizedEvent[]`
  - `mentionsUser(message: JsonObject, userId: string): boolean`
  - Données des événements dérivés :
    - `memberRoleAdded` / `memberRoleRemoved` : le membre avec en plus `role_id` ;
    - `voiceLeave`, `voiceMove`, `streamEnd` : l'état avec en plus `previous_channel_id`.
  - `EventPipeline.ingest` renvoie dans l'ordre : événements de base, puis dérivés, puis `raw`.

- [ ] **Step 1 : Écrire le test en échec**

`test/events/derived.test.ts` :

```ts
import { describe, expect, it } from 'vitest';
import { deriveEvents, mentionsUser } from '../../shared/events/derived';
import type { JsonObject } from '../../shared/events/json';
import { EventPipeline } from '../../shared/events/pipeline';
import { EntityStore } from '../../shared/events/store';
import type { NormalizedEvent } from '../../shared/events/types';
import { guildCreatePacket, packet, readyPacket } from '../helpers/packets';

const NOW = Date.parse('2026-10-01T12:00:00.000Z');

function base(name: string, data: JsonObject, old: JsonObject | null): NormalizedEvent {
	return { name, gatewayType: 'TEST', data, source: data, old, changes: old ? [] : null };
}

const member = (extra: JsonObject = {}): JsonObject => ({
	guild_id: 'g1',
	user: { id: 'u1' },
	roles: ['r1', 'r2'],
	nick: null,
	premium_since: null,
	communication_disabled_until: null,
	...extra,
});

describe('member derived events', () => {
	it('emits one event per added and removed role', () => {
		const events = deriveEvents(base('guildMemberUpdate', member({ roles: ['r2', 'r3'] }), member()), null, NOW);
		expect(events.map((event) => [event.name, event.data.role_id])).toEqual([
			['memberRoleAdded', 'r3'],
			['memberRoleRemoved', 'r1'],
		]);
		expect(events[0].old).toEqual(member());
	});

	it('detects a new timeout only when it ends in the future', () => {
		const future = member({ communication_disabled_until: '2026-10-01T13:00:00.000Z' });
		const past = member({ communication_disabled_until: '2026-10-01T11:00:00.000Z' });
		expect(deriveEvents(base('guildMemberUpdate', future, member()), null, NOW).map((e) => e.name)).toEqual(['memberTimeout']);
		expect(deriveEvents(base('guildMemberUpdate', past, member()), null, NOW)).toEqual([]);
		expect(deriveEvents(base('guildMemberUpdate', future, future), null, NOW)).toEqual([]);
	});

	it('detects boosts and nickname changes', () => {
		const boosting = member({ premium_since: '2026-10-01T10:00:00.000Z' });
		expect(deriveEvents(base('guildMemberUpdate', boosting, member()), null, NOW).map((e) => e.name)).toEqual(['memberBoostStart']);
		expect(deriveEvents(base('guildMemberUpdate', member(), boosting), null, NOW).map((e) => e.name)).toEqual(['memberBoostEnd']);
		expect(deriveEvents(base('guildMemberUpdate', member({ nick: 'Bob' }), member()), null, NOW).map((e) => e.name)).toEqual(['memberNicknameChanged']);
	});

	it('derives nothing when the previous member is unknown', () => {
		expect(deriveEvents(base('guildMemberUpdate', member(), null), null, NOW)).toEqual([]);
	});
});

describe('voice derived events', () => {
	const state = (channelId: string | null, extra: JsonObject = {}): JsonObject => ({
		guild_id: 'g1',
		user_id: 'u1',
		channel_id: channelId,
		self_stream: false,
		...extra,
	});

	it('detects joins, leaves and moves', () => {
		expect(deriveEvents(base('voiceStateUpdate', state('v1'), null), null).map((e) => e.name)).toEqual(['voiceJoin']);
		const leave = deriveEvents(base('voiceStateUpdate', state(null), state('v1')), null);
		expect(leave.map((e) => e.name)).toEqual(['voiceLeave']);
		expect(leave[0].data.previous_channel_id).toBe('v1');
		const move = deriveEvents(base('voiceStateUpdate', state('v2'), state('v1')), null);
		expect(move.map((e) => [e.name, e.data.previous_channel_id])).toEqual([['voiceMove', 'v1']]);
		expect(deriveEvents(base('voiceStateUpdate', state('v1', { self_mute: true }), state('v1')), null)).toEqual([]);
	});

	it('detects streams starting and ending', () => {
		expect(
			deriveEvents(base('voiceStateUpdate', state('v1', { self_stream: true }), state('v1')), null).map((e) => e.name),
		).toEqual(['streamStart']);
		expect(
			deriveEvents(base('voiceStateUpdate', state(null), state('v1', { self_stream: true })), null).map((e) => e.name),
		).toEqual(['voiceLeave', 'streamEnd']);
	});
});

describe('message derived events', () => {
	it('detects direct messages and mentions of the bot', () => {
		const dm = { id: 'm1', channel_id: 'dm1', content: 'hi', mentions: [] };
		expect(deriveEvents(base('messageCreate', dm, null), 'bot').map((e) => e.name)).toEqual(['dmReceived']);
		const mention = { id: 'm2', channel_id: 'c1', guild_id: 'g1', mentions: [{ id: 'bot' }] };
		expect(deriveEvents(base('messageCreate', mention, null), 'bot').map((e) => e.name)).toEqual(['messageMentionsBot']);
		expect(deriveEvents(base('messageCreate', mention, null), null)).toEqual([]);
	});

	it('checks mentions safely', () => {
		expect(mentionsUser({ mentions: [{ id: 'bot' }] }, 'bot')).toBe(true);
		expect(mentionsUser({ mentions: 'nope' }, 'bot')).toBe(false);
		expect(mentionsUser({}, 'bot')).toBe(false);
	});
});

describe('pipeline integration', () => {
	it('emits base events, then derived events, then raw', () => {
		const store = new EntityStore({ messagesPerChannel: 10, messageLifetimeMs: 0 });
		const pipeline = new EventPipeline(store);
		pipeline.ingest(readyPacket(['g1']));
		pipeline.ingest(guildCreatePacket('g1'));
		const events = pipeline.ingest(
			packet('GUILD_MEMBER_UPDATE', { guild_id: 'g1', user: { id: 'u1', username: 'alice' }, roles: ['r1', 'r9'], nick: null }),
		);
		expect(events.map((event) => event.name)).toEqual(['guildMemberUpdate', 'memberRoleAdded', 'raw']);
	});
});
```

- [ ] **Step 2 : Vérifier que le test échoue**

Run : `npx vitest run test/events/derived.test.ts`
Attendu : FAIL, l'import `../../shared/events/derived` est introuvable.

- [ ] **Step 3 : Implémenter `shared/events/derived.ts`**

```ts
import { getString, isJsonObject, strings, type JsonObject } from './json';
import type { NormalizedEvent } from './types';

function derive(base: NormalizedEvent, name: string, data: JsonObject): NormalizedEvent {
	return {
		name,
		gatewayType: base.gatewayType,
		data,
		source: base.source,
		old: base.old,
		changes: base.changes,
		partial: base.partial,
	};
}

function isFuture(timestamp: unknown, now: number): boolean {
	return typeof timestamp === 'string' && Date.parse(timestamp) > now;
}

export function mentionsUser(message: JsonObject, userId: string): boolean {
	const mentions = message.mentions;
	return (
		Array.isArray(mentions) && mentions.some((mention) => isJsonObject(mention) && mention.id === userId)
	);
}

function deriveMemberEvents(event: NormalizedEvent, now: number): NormalizedEvent[] {
	const old = event.old;
	if (!old) {
		// Without the previous member we cannot tell what changed.
		return [];
	}
	const next = event.data;
	const results: NormalizedEvent[] = [];
	const oldRoles = strings(old.roles);
	const newRoles = strings(next.roles);
	for (const roleId of newRoles.filter((role) => !oldRoles.includes(role))) {
		results.push(derive(event, 'memberRoleAdded', { ...next, role_id: roleId }));
	}
	for (const roleId of oldRoles.filter((role) => !newRoles.includes(role))) {
		results.push(derive(event, 'memberRoleRemoved', { ...next, role_id: roleId }));
	}
	if (
		isFuture(next.communication_disabled_until, now) &&
		next.communication_disabled_until !== old.communication_disabled_until
	) {
		results.push(derive(event, 'memberTimeout', next));
	}
	const oldBoost = old.premium_since ?? null;
	const newBoost = next.premium_since ?? null;
	if (oldBoost === null && newBoost !== null) {
		results.push(derive(event, 'memberBoostStart', next));
	}
	if (oldBoost !== null && newBoost === null) {
		results.push(derive(event, 'memberBoostEnd', next));
	}
	if ((old.nick ?? null) !== (next.nick ?? null)) {
		results.push(derive(event, 'memberNicknameChanged', next));
	}
	return results;
}

function deriveVoiceEvents(event: NormalizedEvent): NormalizedEvent[] {
	const previousChannel = getString(event.old ?? undefined, 'channel_id') ?? null;
	const channel = getString(event.data, 'channel_id') ?? null;
	const withPrevious = { ...event.data, previous_channel_id: previousChannel };
	const results: NormalizedEvent[] = [];
	if (previousChannel === null && channel !== null) {
		results.push(derive(event, 'voiceJoin', event.data));
	} else if (previousChannel !== null && channel === null) {
		results.push(derive(event, 'voiceLeave', withPrevious));
	} else if (previousChannel !== null && channel !== null && previousChannel !== channel) {
		results.push(derive(event, 'voiceMove', withPrevious));
	}
	const wasStreaming = event.old?.self_stream === true;
	const isStreaming = channel !== null && event.data.self_stream === true;
	if (!wasStreaming && isStreaming) {
		results.push(derive(event, 'streamStart', event.data));
	}
	if (wasStreaming && !isStreaming) {
		results.push(derive(event, 'streamEnd', withPrevious));
	}
	return results;
}

function deriveMessageEvents(event: NormalizedEvent, selfUserId: string | null): NormalizedEvent[] {
	const results: NormalizedEvent[] = [];
	if (getString(event.data, 'guild_id') === undefined) {
		results.push(derive(event, 'dmReceived', event.data));
	}
	if (selfUserId !== null && mentionsUser(event.data, selfUserId)) {
		results.push(derive(event, 'messageMentionsBot', event.data));
	}
	return results;
}

export function deriveEvents(
	event: NormalizedEvent,
	selfUserId: string | null,
	now: number = Date.now(),
): NormalizedEvent[] {
	switch (event.name) {
		case 'guildMemberUpdate':
			return deriveMemberEvents(event, now);
		case 'voiceStateUpdate':
			return deriveVoiceEvents(event);
		case 'messageCreate':
			return deriveMessageEvents(event, selfUserId);
		default:
			return [];
	}
}
```

- [ ] **Step 4 : Brancher les dérivés dans `EventPipeline.ingest`**

Dans `shared/events/pipeline.ts`, ajouter `import { deriveEvents } from './derived';` et remplacer le `return` de `ingest` par :

```ts
		const derived = events.flatMap((event) => deriveEvents(event, this.store.selfUserId));
		return [...events, ...derived, { name: 'raw', gatewayType: packet.t, data: source, source }];
```

- [ ] **Step 5 : Vérifier que les tests passent**

Run : `npx vitest run test/events`
Attendu : PASS (derived : 9, en plus des précédents).

- [ ] **Step 6 : Prettier, lint et build, puis commit**

Run : `npx prettier --write shared/events test/events && npm run lint && npm run build`

```bash
git add shared/events test/events
git commit -m "feat: derive role, timeout, boost, voice, DM and mention events" -m "Co-Authored-By: Claude Opus 5.5 (1M context) <noreply@anthropic.com>"
```

---

### Task 7 : Contexte de filtrage et filtres du trigger

**Files:**
- Create: `shared/events/context.ts`, `shared/events/filters.ts`
- Test: `test/events/context.test.ts`, `test/events/filters.test.ts`

**Interfaces:**
- Consumes :
  - Task 2 : `JsonObject`, `getObject`, `getString`, `strings`, `NormalizedEvent`, `FilterKey`.
  - Task 3 : `EntityStore`.
  - Task 6 : `mentionsUser`.
- Produces :
  - `interface FilterContext`, avec les champs `gatewayType: string`, `guildId?: string`, `channelIds: string[]` (le salon puis ses parents, plus `previous_channel_id`), `channelType?: number`, `userId?: string`, `roleIds: string[]`, `isBot`, `isWebhook`, `isSystem`, `isSelf`, `isDm: boolean`, `content?: string`, `attachmentCount: number`, `mentionsBot: boolean`, `emoji?: { id?: string; name?: string }`, `auditActionType?: number`, `connectionStatus?: string`.
  - `buildContext(event: NormalizedEvent, store: EntityStore): FilterContext`
  - `type ContentMode = 'contains' | 'equals' | 'startsWith' | 'regex'`, `interface ContentFilter { mode; value; caseSensitive; regex?: RegExp }`
  - `interface TriggerFilters` : `guildIds`, `channelIds`, `userIds`, `excludeUserIds`, `roleIds`, `excludeRoleIds: string[]` ; `ignoreBots`, `ignoreWebhooks`, `ignoreSystem`, `ignoreSelf: boolean` ; `scope: 'any' | 'guild' | 'dm'` ; `content?: ContentFilter` ; `mentionsBot`, `hasAttachments: boolean` ; `emojis: string[]` ; `auditActionTypes: number[]` ; `channelTypes: number[]` ; `connectionStatuses: string[]` ; `gatewayTypes: string[]`.
  - `FILTER_FIELDS: Readonly<Record<FilterKey, readonly string[]>>` : nom des paramètres n8n par clé de filtre.
  - `parseIdList(value: unknown): string[]`
  - `parseFilters(raw: IDataObject, applicable: readonly FilterKey[], ignoreSelf: boolean): TriggerFilters` : lève une `SyntaxError` si la regex est invalide.
  - `matchesFilters(context: FilterContext, filters: TriggerFilters): boolean`

- [ ] **Step 1 : Écrire les tests en échec**

`test/events/context.test.ts` :

```ts
import { describe, expect, it } from 'vitest';
import { buildContext } from '../../shared/events/context';
import type { JsonObject } from '../../shared/events/json';
import { EntityStore } from '../../shared/events/store';
import type { NormalizedEvent } from '../../shared/events/types';

function storeWithChannels(): EntityStore {
	const store = new EntityStore({ messagesPerChannel: 10, messageLifetimeMs: 0 });
	store.selfUserId = 'bot';
	store.channels.set('cat1', { id: 'cat1', type: 4 });
	store.channels.set('c1', { id: 'c1', type: 0, parent_id: 'cat1' });
	store.channels.set('t1', { id: 't1', type: 11, parent_id: 'c1' });
	return store;
}

const event = (name: string, data: JsonObject, gatewayType = 'MESSAGE_CREATE'): NormalizedEvent => ({
	name,
	gatewayType,
	data,
	source: data,
});

describe('buildContext', () => {
	it('extracts the facts of a message', () => {
		const context = buildContext(
			event('messageCreate', {
				guild_id: 'g1',
				channel_id: 't1',
				channel_type: 11,
				author: { id: 'u1', bot: false },
				member: { roles: ['r1'] },
				content: 'hi <@bot>',
				mentions: [{ id: 'bot' }],
				attachments: [{ id: 'a1' }],
				type: 0,
			}),
			storeWithChannels(),
		);
		expect(context).toMatchObject({
			gatewayType: 'MESSAGE_CREATE',
			guildId: 'g1',
			channelIds: ['t1', 'c1', 'cat1'],
			channelType: 11,
			userId: 'u1',
			roleIds: ['r1'],
			isBot: false,
			isWebhook: false,
			isSystem: false,
			isSelf: false,
			isDm: false,
			content: 'hi <@bot>',
			attachmentCount: 1,
			mentionsBot: true,
		});
	});

	it('flags system messages, webhooks, bots and the bot itself', () => {
		const store = storeWithChannels();
		expect(buildContext(event('messageCreate', { channel_id: 'c1', type: 7, author: { id: 'u1' } }), store).isSystem).toBe(true);
		expect(buildContext(event('messageCreate', { channel_id: 'c1', type: 19, author: { id: 'u1' } }), store).isSystem).toBe(false);
		expect(buildContext(event('messageCreate', { channel_id: 'c1', webhook_id: 'w1', author: { id: 'w1' } }), store).isWebhook).toBe(true);
		expect(buildContext(event('messageCreate', { channel_id: 'c1', author: { id: 'u2', bot: true } }), store).isBot).toBe(true);
		expect(buildContext(event('messageCreate', { channel_id: 'c1', author: { id: 'bot' } }), store).isSelf).toBe(true);
	});

	it('treats a message without server as a DM', () => {
		const context = buildContext(event('dmReceived', { channel_id: 'dm1', author: { id: 'u1' } }), storeWithChannels());
		expect(context.isDm).toBe(true);
		expect(context.guildId).toBeUndefined();
	});

	it('uses the entity id for server and channel events', () => {
		const store = storeWithChannels();
		expect(buildContext(event('guildUpdate', { id: 'g1', name: 'x' }, 'GUILD_UPDATE'), store).guildId).toBe('g1');
		const channel = buildContext(
			event('channelUpdate', { id: 'c1', guild_id: 'g1', parent_id: 'cat1', type: 0 }, 'CHANNEL_UPDATE'),
			store,
		);
		expect(channel.channelIds).toEqual(['c1', 'cat1']);
		expect(channel.channelType).toBe(0);
	});

	it('uses the changed role for role events', () => {
		const store = storeWithChannels();
		expect(buildContext(event('roleUpdate', { guild_id: 'g1', role: { id: 'r5' } }, 'GUILD_ROLE_UPDATE'), store).roleIds).toEqual(['r5']);
		expect(buildContext(event('roleDelete', { guild_id: 'g1', role_id: 'r6' }, 'GUILD_ROLE_DELETE'), store).roleIds).toEqual(['r6']);
		expect(
			buildContext(event('memberRoleAdded', { guild_id: 'g1', user: { id: 'u1' }, roles: ['r1', 'r7'], role_id: 'r7' }, 'GUILD_MEMBER_UPDATE'), store).roleIds,
		).toEqual(['r7']);
		expect(
			buildContext(event('guildMemberUpdate', { guild_id: 'g1', user: { id: 'u1' }, roles: ['r1', 'r7'] }, 'GUILD_MEMBER_UPDATE'), store).roleIds,
		).toEqual(['r1', 'r7']);
	});

	it('includes the previous channel of voice moves', () => {
		const context = buildContext(
			event('voiceMove', { guild_id: 'g1', user_id: 'u1', channel_id: 'v2', previous_channel_id: 'v1' }, 'VOICE_STATE_UPDATE'),
			storeWithChannels(),
		);
		expect(context.channelIds).toEqual(['v2', 'v1']);
		expect(context.userId).toBe('u1');
	});

	it('reads emojis, audit actions and connection statuses', () => {
		const store = storeWithChannels();
		expect(buildContext(event('messageReactionAdd', { channel_id: 'c1', user_id: 'u1', emoji: { id: null, name: '👍' } }), store).emoji).toEqual({ id: undefined, name: '👍' });
		expect(buildContext(event('guildAuditLogEntryCreate', { guild_id: 'g1', user_id: 'u1', action_type: 22 }), store).auditActionType).toBe(22);
		expect(buildContext(event('connectionStatus', { status: 'reconnecting' }, ''), store).connectionStatus).toBe('reconnecting');
	});
});
```

`test/events/filters.test.ts` :

```ts
import { describe, expect, it } from 'vitest';
import type { FilterKey } from '../../shared/events/catalog';
import type { FilterContext } from '../../shared/events/context';
import { matchesFilters, parseFilters, parseIdList } from '../../shared/events/filters';

const ALL: FilterKey[] = [
	'guild',
	'channel',
	'user',
	'role',
	'ignoreBots',
	'ignoreWebhooks',
	'ignoreSystem',
	'scope',
	'content',
	'mentionsBot',
	'hasAttachments',
	'emoji',
	'auditAction',
	'channelType',
	'connectionStatus',
	'gatewayType',
];

const context = (overrides: Partial<FilterContext> = {}): FilterContext => ({
	gatewayType: 'MESSAGE_CREATE',
	channelIds: [],
	roleIds: [],
	isBot: false,
	isWebhook: false,
	isSystem: false,
	isSelf: false,
	isDm: false,
	attachmentCount: 0,
	mentionsBot: false,
	...overrides,
});

describe('parseIdList', () => {
	it('splits on commas and whitespace and accepts arrays', () => {
		expect(parseIdList(' 1, 2\n3 ,,')).toEqual(['1', '2', '3']);
		expect(parseIdList(['a', 1, 'b'])).toEqual(['a', '1', 'b']);
		expect(parseIdList(undefined)).toEqual([]);
	});
});

describe('parseFilters and matchesFilters', () => {
	it('ignores the bot itself by default (Review Focus 1)', () => {
		const filters = parseFilters({}, ALL, true);
		expect(matchesFilters(context({ isSelf: true }), filters)).toBe(false);
		expect(matchesFilters(context(), filters)).toBe(true);
		expect(matchesFilters(context({ isSelf: true }), parseFilters({}, ALL, false))).toBe(true);
	});

	it('ignores values of filters that do not apply to the event (Review Focus 3)', () => {
		const filters = parseFilters({ contentValue: 'hello', guildIds: 'g9', ignoreBots: true }, ['guild'], true);
		expect(filters.content).toBeUndefined();
		expect(filters.ignoreBots).toBe(false);
		expect(filters.guildIds).toEqual(['g9']);
		expect(matchesFilters(context({ guildId: 'g9', content: 'other', isBot: true }), filters)).toBe(true);
	});

	it('matches servers, and channels through their parents', () => {
		const filters = parseFilters({ guildIds: 'g1', channelIds: 'cat1' }, ALL, true);
		expect(matchesFilters(context({ guildId: 'g1', channelIds: ['t1', 'c1', 'cat1'] }), filters)).toBe(true);
		expect(matchesFilters(context({ guildId: 'g2', channelIds: ['cat1'] }), filters)).toBe(false);
		expect(matchesFilters(context({ guildId: 'g1', channelIds: ['c9'] }), filters)).toBe(false);
	});

	it('applies include and exclude lists for users and roles', () => {
		const users = parseFilters({ userIds: 'u1, u2', excludeUserIds: 'u2' }, ALL, true);
		expect(matchesFilters(context({ userId: 'u1' }), users)).toBe(true);
		expect(matchesFilters(context({ userId: 'u2' }), users)).toBe(false);
		expect(matchesFilters(context({ userId: 'u3' }), users)).toBe(false);
		const roles = parseFilters({ roleIds: 'r1', excludeRoleIds: 'r9' }, ALL, true);
		expect(matchesFilters(context({ roleIds: ['r1'] }), roles)).toBe(true);
		expect(matchesFilters(context({ roleIds: ['r1', 'r9'] }), roles)).toBe(false);
		expect(matchesFilters(context({ roleIds: ['r2'] }), roles)).toBe(false);
	});

	it('matches content with each mode', () => {
		const check = (raw: object, content: string) =>
			matchesFilters(context({ content }), parseFilters({ ...raw }, ALL, true));
		expect(check({ contentValue: 'HELLO' }, 'oh hello there')).toBe(true);
		expect(check({ contentValue: 'HELLO', contentCaseSensitive: true }, 'oh hello there')).toBe(false);
		expect(check({ contentMode: 'startsWith', contentValue: '!ping' }, '!ping now')).toBe(true);
		expect(check({ contentMode: 'startsWith', contentValue: '!ping' }, 'say !ping')).toBe(false);
		expect(check({ contentMode: 'equals', contentValue: 'yes' }, 'Yes')).toBe(true);
		expect(check({ contentMode: 'regex', contentValue: '^ticket-\\d+$' }, 'TICKET-42')).toBe(true);
		expect(check({ contentMode: 'regex', contentValue: '^ticket-\\d+$' }, 'ticket-x')).toBe(false);
	});

	it('rejects an invalid regular expression', () => {
		expect(() => parseFilters({ contentMode: 'regex', contentValue: '(' }, ALL, true)).toThrow(SyntaxError);
	});

	it('filters bots, webhooks, system messages, scope, mentions and attachments', () => {
		const filters = parseFilters(
			{ ignoreBots: true, ignoreWebhooks: true, ignoreSystem: true, mentionsBot: true, hasAttachments: true, scope: 'guild' },
			ALL,
			true,
		);
		const valid = context({ guildId: 'g1', mentionsBot: true, attachmentCount: 1 });
		expect(matchesFilters(valid, filters)).toBe(true);
		expect(matchesFilters({ ...valid, isBot: true }, filters)).toBe(false);
		expect(matchesFilters({ ...valid, isWebhook: true }, filters)).toBe(false);
		expect(matchesFilters({ ...valid, isSystem: true }, filters)).toBe(false);
		expect(matchesFilters({ ...valid, mentionsBot: false }, filters)).toBe(false);
		expect(matchesFilters({ ...valid, attachmentCount: 0 }, filters)).toBe(false);
		expect(matchesFilters({ ...valid, guildId: undefined, isDm: true }, filters)).toBe(false);
		const dmOnly = parseFilters({ scope: 'dm' }, ALL, true);
		expect(matchesFilters(context({ isDm: true }), dmOnly)).toBe(true);
		expect(matchesFilters(context({ guildId: 'g1' }), dmOnly)).toBe(false);
	});

	it('filters emojis by name or id', () => {
		const filters = parseFilters({ emojis: '👍, 123' }, ALL, true);
		expect(matchesFilters(context({ emoji: { name: '👍' } }), filters)).toBe(true);
		expect(matchesFilters(context({ emoji: { id: '123', name: 'party' } }), filters)).toBe(true);
		expect(matchesFilters(context({ emoji: { name: '👎' } }), filters)).toBe(false);
		expect(matchesFilters(context(), filters)).toBe(false);
	});

	it('filters audit actions, channel types, statuses and gateway types', () => {
		const filters = parseFilters(
			{ auditActionTypes: [22, '24'], channelTypes: [0], connectionStatuses: ['ready'], gatewayTypes: ['MESSAGE_CREATE'] },
			ALL,
			true,
		);
		const valid = context({ auditActionType: 24, channelType: 0, connectionStatus: 'ready' });
		expect(matchesFilters(valid, filters)).toBe(true);
		expect(matchesFilters({ ...valid, auditActionType: 1 }, filters)).toBe(false);
		expect(matchesFilters({ ...valid, channelType: 2 }, filters)).toBe(false);
		expect(matchesFilters({ ...valid, connectionStatus: 'error' }, filters)).toBe(false);
		expect(matchesFilters({ ...valid, gatewayType: 'TYPING_START' }, filters)).toBe(false);
	});
});
```

- [ ] **Step 2 : Vérifier que les tests échouent**

Run : `npx vitest run test/events/context.test.ts test/events/filters.test.ts`
Attendu : FAIL, les modules `context` et `filters` sont introuvables.

- [ ] **Step 3 : Implémenter `shared/events/context.ts`**

```ts
import { mentionsUser } from './derived';
import { getObject, getString, strings, type JsonObject } from './json';
import type { EntityStore } from './store';
import type { NormalizedEvent } from './types';

/** Facts about an event that the trigger filters are evaluated against. */
export interface FilterContext {
	gatewayType: string;
	guildId?: string;
	/** The channel, then its parents (thread → channel → category), then the previous voice channel. */
	channelIds: string[];
	channelType?: number;
	userId?: string;
	roleIds: string[];
	isBot: boolean;
	isWebhook: boolean;
	isSystem: boolean;
	isSelf: boolean;
	isDm: boolean;
	content?: string;
	attachmentCount: number;
	mentionsBot: boolean;
	emoji?: { id?: string; name?: string };
	auditActionType?: number;
	connectionStatus?: string;
}

const GUILD_ENTITY_EVENTS = new Set([
	'guildCreate',
	'guildDelete',
	'guildUpdate',
	'guildAvailable',
	'guildUnavailable',
]);
const CHANNEL_ENTITY_EVENTS = new Set([
	'channelCreate',
	'channelUpdate',
	'channelDelete',
	'threadCreate',
	'threadUpdate',
	'threadDelete',
	'threadMemberUpdate',
	'threadMembersUpdate',
	'voiceChannelStatusUpdate',
	'voiceChannelStartTimeUpdate',
]);
const MESSAGE_EVENTS = new Set(['messageCreate', 'messageUpdate', 'messageMentionsBot', 'dmReceived']);
const ROLE_EVENTS = new Set(['roleCreate', 'roleUpdate', 'roleDelete']);
const CHANGED_ROLE_EVENTS = new Set(['memberRoleAdded', 'memberRoleRemoved']);
/** Message types written by users: Default, Reply, ChatInputCommand, ContextMenuCommand. */
const USER_MESSAGE_TYPES = new Set([0, 19, 20, 23]);
const MAX_CHANNEL_DEPTH = 3;

function findUser(data: JsonObject): JsonObject | undefined {
	return (
		getObject(data, 'author') ??
		getObject(data, 'user') ??
		getObject(getObject(data, 'member'), 'user') ??
		getObject(data, 'inviter')
	);
}

function roleIdsOf(event: NormalizedEvent): string[] {
	const data = event.data;
	if (ROLE_EVENTS.has(event.name)) {
		const roleId = getString(getObject(data, 'role'), 'id') ?? getString(data, 'role_id');
		return roleId === undefined ? [] : [roleId];
	}
	if (CHANGED_ROLE_EVENTS.has(event.name)) {
		const roleId = getString(data, 'role_id');
		return roleId === undefined ? [] : [roleId];
	}
	return strings(getObject(data, 'member')?.roles ?? data.roles);
}

function channelAncestry(event: NormalizedEvent, store: EntityStore): string[] {
	const data = event.data;
	const isChannelEntity = CHANNEL_ENTITY_EVENTS.has(event.name);
	const starts = [
		isChannelEntity ? getString(data, 'id') : getString(data, 'channel_id'),
		isChannelEntity ? getString(data, 'parent_id') : undefined,
		getString(data, 'previous_channel_id'),
	];
	const result: string[] = [];
	for (const start of starts) {
		let current = start;
		for (let depth = 0; current !== undefined && depth < MAX_CHANNEL_DEPTH; depth += 1) {
			if (!result.includes(current)) {
				result.push(current);
			}
			current = getString(store.channels.get(current), 'parent_id');
		}
	}
	return result;
}

function channelTypeOf(event: NormalizedEvent, store: EntityStore, channelId?: string): number | undefined {
	const data = event.data;
	if (CHANNEL_ENTITY_EVENTS.has(event.name) && typeof data.type === 'number') {
		return data.type;
	}
	if (typeof data.channel_type === 'number') {
		return data.channel_type;
	}
	const cachedType = channelId === undefined ? undefined : store.channels.get(channelId)?.type;
	return typeof cachedType === 'number' ? cachedType : undefined;
}

export function buildContext(event: NormalizedEvent, store: EntityStore): FilterContext {
	const data = event.data;
	const user = findUser(data);
	const userId = getString(data, 'user_id') ?? getString(user, 'id');
	const guildId = GUILD_ENTITY_EVENTS.has(event.name) ? getString(data, 'id') : getString(data, 'guild_id');
	const channelIds = channelAncestry(event, store);
	const messageType = data.type;
	const emoji = getObject(data, 'emoji');
	const isMessage = MESSAGE_EVENTS.has(event.name);
	return {
		gatewayType: event.gatewayType,
		guildId,
		channelIds,
		channelType: channelTypeOf(event, store, channelIds[0]),
		userId,
		roleIds: roleIdsOf(event),
		isBot: user?.bot === true,
		isWebhook: typeof data.webhook_id === 'string',
		isSystem:
			isMessage &&
			(user?.system === true ||
				(typeof messageType === 'number' && !USER_MESSAGE_TYPES.has(messageType))),
		isSelf: userId !== undefined && userId === store.selfUserId,
		isDm: guildId === undefined && channelIds.length > 0,
		content: getString(data, 'content'),
		attachmentCount: Array.isArray(data.attachments) ? data.attachments.length : 0,
		mentionsBot: store.selfUserId !== null && mentionsUser(data, store.selfUserId),
		emoji: emoji ? { id: getString(emoji, 'id'), name: getString(emoji, 'name') } : undefined,
		auditActionType: typeof data.action_type === 'number' ? data.action_type : undefined,
		connectionStatus: event.name === 'connectionStatus' ? getString(data, 'status') : undefined,
	};
}
```

- [ ] **Step 4 : Implémenter `shared/events/filters.ts`**

```ts
import type { IDataObject } from 'n8n-workflow';
import type { FilterKey } from './catalog';
import type { FilterContext } from './context';

export type ContentMode = 'contains' | 'equals' | 'startsWith' | 'regex';

export interface ContentFilter {
	mode: ContentMode;
	value: string;
	caseSensitive: boolean;
	regex?: RegExp;
}

export interface TriggerFilters {
	guildIds: string[];
	channelIds: string[];
	userIds: string[];
	excludeUserIds: string[];
	roleIds: string[];
	excludeRoleIds: string[];
	ignoreBots: boolean;
	ignoreWebhooks: boolean;
	ignoreSystem: boolean;
	ignoreSelf: boolean;
	scope: 'any' | 'guild' | 'dm';
	content?: ContentFilter;
	mentionsBot: boolean;
	hasAttachments: boolean;
	emojis: string[];
	auditActionTypes: number[];
	channelTypes: number[];
	connectionStatuses: string[];
	gatewayTypes: string[];
}

/** Node parameters (inside the "Filters" collection) read for each filter key. */
export const FILTER_FIELDS: Readonly<Record<FilterKey, readonly string[]>> = {
	guild: ['guildIds'],
	channel: ['channelIds'],
	user: ['userIds', 'excludeUserIds'],
	role: ['roleIds', 'excludeRoleIds'],
	ignoreBots: ['ignoreBots'],
	ignoreWebhooks: ['ignoreWebhooks'],
	ignoreSystem: ['ignoreSystem'],
	scope: ['scope'],
	content: ['contentMode', 'contentValue', 'contentCaseSensitive'],
	mentionsBot: ['mentionsBot'],
	hasAttachments: ['hasAttachments'],
	emoji: ['emojis'],
	auditAction: ['auditActionTypes'],
	channelType: ['channelTypes'],
	connectionStatus: ['connectionStatuses'],
	gatewayType: ['gatewayTypes'],
};

export function parseIdList(value: unknown): string[] {
	if (typeof value === 'string') {
		return value.split(/[\s,]+/).filter((entry) => entry !== '');
	}
	if (Array.isArray(value)) {
		return value
			.filter((entry) => typeof entry === 'string' || typeof entry === 'number')
			.map((entry) => String(entry));
	}
	return [];
}

function parseNumbers(value: unknown): number[] {
	return parseIdList(value)
		.map((entry) => Number(entry))
		.filter((entry) => Number.isInteger(entry));
}

function parseContent(raw: IDataObject): ContentFilter | undefined {
	const value = typeof raw.contentValue === 'string' ? raw.contentValue : '';
	if (value === '') {
		return undefined;
	}
	const mode: ContentMode =
		raw.contentMode === 'equals' || raw.contentMode === 'startsWith' || raw.contentMode === 'regex'
			? raw.contentMode
			: 'contains';
	const caseSensitive = raw.contentCaseSensitive === true;
	return {
		mode,
		value,
		caseSensitive,
		// Throws a SyntaxError for an invalid pattern, surfaced by the node when it activates.
		regex: mode === 'regex' ? new RegExp(value, caseSensitive ? 'u' : 'iu') : undefined,
	};
}

/** Reads the "Filters" collection, keeping only the filters that apply to the selected event. */
export function parseFilters(
	raw: IDataObject,
	applicable: readonly FilterKey[],
	ignoreSelf: boolean,
): TriggerFilters {
	const has = (key: FilterKey): boolean => applicable.includes(key);
	const scope = raw.scope === 'dm' || raw.scope === 'guild' ? raw.scope : 'any';
	return {
		guildIds: has('guild') ? parseIdList(raw.guildIds) : [],
		channelIds: has('channel') ? parseIdList(raw.channelIds) : [],
		userIds: has('user') ? parseIdList(raw.userIds) : [],
		excludeUserIds: has('user') ? parseIdList(raw.excludeUserIds) : [],
		roleIds: has('role') ? parseIdList(raw.roleIds) : [],
		excludeRoleIds: has('role') ? parseIdList(raw.excludeRoleIds) : [],
		ignoreBots: has('ignoreBots') && raw.ignoreBots === true,
		ignoreWebhooks: has('ignoreWebhooks') && raw.ignoreWebhooks === true,
		ignoreSystem: has('ignoreSystem') && raw.ignoreSystem === true,
		ignoreSelf,
		scope: has('scope') ? scope : 'any',
		content: has('content') ? parseContent(raw) : undefined,
		mentionsBot: has('mentionsBot') && raw.mentionsBot === true,
		hasAttachments: has('hasAttachments') && raw.hasAttachments === true,
		emojis: has('emoji') ? parseIdList(raw.emojis) : [],
		auditActionTypes: has('auditAction') ? parseNumbers(raw.auditActionTypes) : [],
		channelTypes: has('channelType') ? parseNumbers(raw.channelTypes) : [],
		connectionStatuses: has('connectionStatus') ? parseIdList(raw.connectionStatuses) : [],
		gatewayTypes: has('gatewayType') ? parseIdList(raw.gatewayTypes) : [],
	};
}

function matchesContent(content: string, filter: ContentFilter): boolean {
	if (filter.regex) {
		return filter.regex.test(content);
	}
	const haystack = filter.caseSensitive ? content : content.toLowerCase();
	const needle = filter.caseSensitive ? filter.value : filter.value.toLowerCase();
	switch (filter.mode) {
		case 'equals':
			return haystack === needle;
		case 'startsWith':
			return haystack.startsWith(needle);
		default:
			return haystack.includes(needle);
	}
}

function oneOf<T>(allowed: readonly T[], value: T | undefined): boolean {
	return allowed.length === 0 || (value !== undefined && allowed.includes(value));
}

export function matchesFilters(context: FilterContext, filters: TriggerFilters): boolean {
	if (filters.ignoreSelf && context.isSelf) return false;
	if (filters.ignoreBots && context.isBot) return false;
	if (filters.ignoreWebhooks && context.isWebhook) return false;
	if (filters.ignoreSystem && context.isSystem) return false;
	if (filters.scope === 'guild' && context.guildId === undefined) return false;
	if (filters.scope === 'dm' && !context.isDm) return false;
	if (!oneOf(filters.guildIds, context.guildId)) return false;
	if (
		filters.channelIds.length > 0 &&
		!context.channelIds.some((channelId) => filters.channelIds.includes(channelId))
	) {
		return false;
	}
	if (!oneOf(filters.userIds, context.userId)) return false;
	if (context.userId !== undefined && filters.excludeUserIds.includes(context.userId)) return false;
	if (filters.roleIds.length > 0 && !context.roleIds.some((roleId) => filters.roleIds.includes(roleId))) {
		return false;
	}
	if (context.roleIds.some((roleId) => filters.excludeRoleIds.includes(roleId))) return false;
	if (filters.content && !matchesContent(context.content ?? '', filters.content)) return false;
	if (filters.mentionsBot && !context.mentionsBot) return false;
	if (filters.hasAttachments && context.attachmentCount === 0) return false;
	if (
		filters.emojis.length > 0 &&
		!(
			context.emoji !== undefined &&
			((context.emoji.id !== undefined && filters.emojis.includes(context.emoji.id)) ||
				(context.emoji.name !== undefined && filters.emojis.includes(context.emoji.name)))
		)
	) {
		return false;
	}
	if (!oneOf(filters.auditActionTypes, context.auditActionType)) return false;
	if (!oneOf(filters.channelTypes, context.channelType)) return false;
	if (!oneOf(filters.connectionStatuses, context.connectionStatus)) return false;
	if (!oneOf(filters.gatewayTypes, context.gatewayType)) return false;
	return true;
}
```

- [ ] **Step 5 : Vérifier que les tests passent**

Run : `npx vitest run test/events`
Attendu : PASS (context : 7, filters : 10, en plus des précédents).

- [ ] **Step 6 : Prettier, lint et build, puis commit**

Run : `npx prettier --write shared/events test/events && npm run lint && npm run build`
Attendu : aucune erreur. Prettier peut remettre les `if (...) return false;` sur plusieurs lignes avec accolades, ce qui est acceptable.

```bash
git add shared/events test/events
git commit -m "feat: add trigger filter context and filters" -m "Co-Authored-By: Claude Opus 5.5 (1M context) <noreply@anthropic.com>"
```

---

### Task 8 : Adaptateur discord.js, erreurs de connexion et DiscordConnection

**Files:**
- Create: `shared/connection/errors.ts`, `shared/connection/client.ts`, `shared/connection/DiscordConnection.ts`, `test/helpers/fakeClient.ts`
- Test: `test/connection/errors.test.ts`, `test/connection/connection.test.ts`

**Interfaces:**
- Consumes :
  - Task 1 : `ConnectionOptions`, `parseCredentials`, `computeIntents`.
  - Task 2 : `JsonObject`, `NormalizedEvent`.
  - Task 3 : `EntityStore`.
  - Task 4 : `EventPipeline`.
  - Task 7 : `buildContext`, `FilterContext`.
- Produces :
  - `class DiscordConnectionError extends Error { readonly code: string; readonly hint: string }`
  - `fatalCloseError(code: number): DiscordConnectionError | undefined` (codes 4004, 4010-4014, `code` = `close-<n>`), `loginError(error: unknown): DiscordConnectionError`, `toConnectionError(error: unknown): DiscordConnectionError`, `describeError(error: unknown): string`
  - `settle(promise: Promise<unknown>): Promise<Settled>` avec `type Settled = { ok: true } | { ok: false; error: DiscordConnectionError }`
  - `connectionNodeError(node: INode, error: unknown): NodeOperationError`
  - `type ConnectionStatus = 'ready' | 'resumed' | 'reconnecting' | 'disconnected' | 'error' | 'warning' | 'invalidated'`, `interface StatusChange { status; code?: number; message?: string; shardId?: number }`, `interface SessionStartLimit { remaining: number; total: number; resetAfterMs: number }`
  - `interface GatewayClient { readonly rest: REST; login(token): Promise<void>; destroy(): Promise<void>; setPresence(presence: PresenceData): void; fetchSessionStartLimit(): Promise<SessionStartLimit>; onPacket(listener); onReady(listener); onStatus(listener) }`, `type GatewayClientFactory = (options: ConnectionOptions) => GatewayClient`, `createDiscordJsClient: GatewayClientFactory`
  - `interface Subscriber { readonly events: ReadonlySet<string>; onEvent(event: NormalizedEvent, context: FilterContext): void; onFatalError(error: DiscordConnectionError): void }`
  - `interface ConnectionTimings { readyTimeoutMs: number; graceMs: number; idleMs: number }`, avec `DEFAULT_TIMINGS = { readyTimeoutMs: 30_000, graceMs: 30_000, idleMs: 60_000 }`
  - `type ConnectionLogger = Pick<typeof LoggerProxy, 'debug' | 'info' | 'warn' | 'error'>`, `interface ConnectionDeps { createClient?; timings?: Partial<ConnectionTimings>; logger?: ConnectionLogger }`
  - `class DiscordConnection`. Constructeur : `(options: ConnectionOptions, onClosed: (connection: DiscordConnection) => void, deps?: ConnectionDeps)`. Membres : `readonly options`, `rest: REST`, `getState(): ConnectionState`, `isUsable(): boolean`, `subscribe(subscriber): Promise<() => void>`, `acquireLease(): Promise<() => void>`, `touch(): void`, `setPresence(presence): void`, `close(): Promise<void>`.
  - `type ConnectionState = 'idle' | 'connecting' | 'ready' | 'reconnecting' | 'failed' | 'destroyed'`

- [ ] **Step 1 : Écrire le faux client de test**

`test/helpers/fakeClient.ts` :

```ts
import { REST, type GatewayDispatchPayload, type PresenceData } from 'discord.js';
import type {
	GatewayClient,
	SessionStartLimit,
	StatusChange,
} from '../../shared/connection/client';

/** Drives a DiscordConnection without any network access. */
export class FakeGatewayClient implements GatewayClient {
	readonly rest = new REST();

	loginCalls = 0;

	destroyCalls = 0;

	readonly presences: PresenceData[] = [];

	sessionStartLimit: SessionStartLimit = { remaining: 1000, total: 1000, resetAfterMs: 0 };

	loginBehaviour: () => Promise<void> = async () => undefined;

	private packetListener: ((packet: GatewayDispatchPayload) => void) | undefined;

	private readyListener: (() => void) | undefined;

	private statusListener: ((change: StatusChange) => void) | undefined;

	async login(): Promise<void> {
		this.loginCalls += 1;
		await this.loginBehaviour();
	}

	async destroy(): Promise<void> {
		this.destroyCalls += 1;
	}

	setPresence(presence: PresenceData): void {
		this.presences.push(presence);
	}

	async fetchSessionStartLimit(): Promise<SessionStartLimit> {
		return this.sessionStartLimit;
	}

	onPacket(listener: (packet: GatewayDispatchPayload) => void): void {
		this.packetListener = listener;
	}

	onReady(listener: () => void): void {
		this.readyListener = listener;
	}

	onStatus(listener: (change: StatusChange) => void): void {
		this.statusListener = listener;
	}

	emitPacket(packet: GatewayDispatchPayload): void {
		this.packetListener?.(packet);
	}

	emitReady(): void {
		this.readyListener?.();
	}

	emitStatus(change: StatusChange): void {
		this.statusListener?.(change);
	}
}
```

- [ ] **Step 2 : Écrire les tests en échec**

`test/connection/errors.test.ts` :

```ts
import { describe, expect, it } from 'vitest';
import {
	DiscordConnectionError,
	describeError,
	fatalCloseError,
	loginError,
	settle,
	toConnectionError,
} from '../../shared/connection/errors';

describe('connection errors', () => {
	it('maps the unrecoverable gateway close codes', () => {
		for (const code of [4004, 4010, 4011, 4012, 4013, 4014]) {
			expect(fatalCloseError(code)?.code).toBe(`close-${code}`);
		}
		expect(fatalCloseError(4014)?.hint).toContain('Developer Portal');
		expect(fatalCloseError(1006)).toBeUndefined();
		expect(fatalCloseError(4000)).toBeUndefined();
	});

	it('maps an invalid token at login to the authentication error', () => {
		const error = loginError(Object.assign(new Error('An invalid token was provided.'), { code: 'TokenInvalid' }));
		expect(error.code).toBe('close-4004');
	});

	it('keeps other login failures readable', () => {
		const error = loginError(new Error('getaddrinfo ENOTFOUND discord.com'));
		expect(error.code).toBe('login-failed');
		expect(error.message).toContain('ENOTFOUND');
	});

	it('wraps unknown errors and keeps connection errors as they are', () => {
		const original = new DiscordConnectionError('x', 'y', 'z');
		expect(toConnectionError(original)).toBe(original);
		expect(toConnectionError('boom')).toMatchObject({ code: 'unexpected', message: 'boom' });
		expect(describeError(new Error('a'))).toBe('a');
		expect(describeError(42)).toBe('42');
	});

	it('settles promises without throwing', async () => {
		await expect(settle(Promise.resolve(1))).resolves.toEqual({ ok: true });
		const failed = await settle(Promise.reject(new Error('nope')));
		expect(failed.ok).toBe(false);
	});
});
```

`test/connection/connection.test.ts` :

```ts
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { DiscordConnection, type Subscriber } from '../../shared/connection/DiscordConnection';
import type { DiscordConnectionError } from '../../shared/connection/errors';
import { parseCredentials } from '../../shared/connection/options';
import type { NormalizedEvent } from '../../shared/events/types';
import { FakeGatewayClient } from '../helpers/fakeClient';
import { packet, readyPacket } from '../helpers/packets';

interface RecordingSubscriber extends Subscriber {
	received: NormalizedEvent[];
	fatal: DiscordConnectionError[];
}

function recorder(events: string[]): RecordingSubscriber {
	const received: NormalizedEvent[] = [];
	const fatal: DiscordConnectionError[] = [];
	return {
		events: new Set(events),
		received,
		fatal,
		onEvent: (event) => received.push(event),
		onFatalError: (error) => fatal.push(error),
	};
}

function setup() {
	const client = new FakeGatewayClient();
	const onClosed = vi.fn();
	const logger = { debug: vi.fn(), info: vi.fn(), warn: vi.fn(), error: vi.fn() };
	const connection = new DiscordConnection(parseCredentials({ botToken: 'token' }), onClosed, {
		createClient: () => client,
		logger,
	});
	return { client, connection, onClosed, logger };
}

async function connected() {
	const context = setup();
	const subscriber = recorder(['messageCreate']);
	const pending = context.connection.subscribe(subscriber);
	context.client.emitReady();
	const unsubscribe = await pending;
	return { ...context, subscriber, unsubscribe };
}

beforeEach(() => {
	vi.useFakeTimers();
});

afterEach(() => {
	vi.useRealTimers();
});

describe('DiscordConnection: activation', () => {
	it('logs in once for several subscribers', async () => {
		const { client, connection } = setup();
		const first = connection.subscribe(recorder(['messageCreate']));
		const second = connection.subscribe(recorder(['guildCreate']));
		client.emitReady();
		await Promise.all([first, second]);
		expect(client.loginCalls).toBe(1);
		expect(connection.getState()).toBe('ready');
	});

	it('fails activation with the fatal close code', async () => {
		const { client, connection, onClosed } = setup();
		const pending = connection.subscribe(recorder(['messageCreate']));
		client.emitStatus({ status: 'disconnected', code: 4014, shardId: 0 });
		await expect(pending).rejects.toMatchObject({ code: 'close-4014' });
		expect(connection.getState()).toBe('failed');
		expect(connection.isUsable()).toBe(false);
		expect(onClosed).toHaveBeenCalledWith(connection);
		expect(client.destroyCalls).toBe(1);
	});

	it('maps an invalid token rejected at login', async () => {
		const { client, connection } = setup();
		client.loginBehaviour = async () => {
			throw Object.assign(new Error('An invalid token was provided.'), { code: 'TokenInvalid' });
		};
		await expect(connection.subscribe(recorder(['messageCreate']))).rejects.toMatchObject({
			code: 'close-4004',
		});
	});

	it('times out when the gateway never becomes ready', async () => {
		const { connection } = setup();
		const pending = connection.subscribe(recorder(['messageCreate']));
		const assertion = expect(pending).rejects.toMatchObject({ code: 'ready-timeout' });
		await vi.advanceTimersByTimeAsync(30_000);
		await assertion;
	});

	it('warns when few gateway logins are left', async () => {
		const { client, connection, logger } = setup();
		client.sessionStartLimit = { remaining: 5, total: 1000, resetAfterMs: 1000 };
		const pending = connection.subscribe(recorder(['messageCreate']));
		client.emitReady();
		await pending;
		await vi.advanceTimersByTimeAsync(0);
		expect(logger.warn).toHaveBeenCalledWith(expect.stringContaining('5/1000'), expect.anything());
	});
});

describe('DiscordConnection: dispatch', () => {
	it('delivers only the events a subscriber asked for', async () => {
		const { client, connection } = setup();
		const messages = recorder(['messageCreate']);
		const guilds = recorder(['guildCreate']);
		const pending = Promise.all([connection.subscribe(messages), connection.subscribe(guilds)]);
		client.emitReady();
		await pending;
		client.emitPacket(readyPacket([]));
		client.emitPacket(packet('MESSAGE_CREATE', { id: 'm1', channel_id: 'c1', guild_id: 'g1', content: 'hi', author: { id: 'u1' } }));
		expect(messages.received.map((event) => event.name)).toEqual(['messageCreate']);
		expect(guilds.received).toEqual([]);
	});

	it('keeps delivering when one subscriber throws', async () => {
		const { client, connection, logger } = setup();
		const broken: Subscriber = {
			events: new Set(['messageCreate']),
			onEvent: () => {
				throw new Error('handler bug');
			},
			onFatalError: () => undefined,
		};
		const healthy = recorder(['messageCreate']);
		const pending = Promise.all([connection.subscribe(broken), connection.subscribe(healthy)]);
		client.emitReady();
		await pending;
		client.emitPacket(packet('MESSAGE_CREATE', { id: 'm1', channel_id: 'c1', guild_id: 'g1', author: { id: 'u1' } }));
		expect(healthy.received).toHaveLength(1);
		expect(logger.error).toHaveBeenCalled();
	});

	it('emits connection status events and tracks reconnections', async () => {
		const { client, connection } = setup();
		const status = recorder(['connectionStatus']);
		const pending = connection.subscribe(status);
		client.emitReady();
		await pending;
		client.emitStatus({ status: 'reconnecting', shardId: 0 });
		expect(connection.getState()).toBe('reconnecting');
		client.emitStatus({ status: 'resumed', shardId: 0 });
		expect(connection.getState()).toBe('ready');
		expect(status.received.map((event) => event.data.status)).toEqual(['reconnecting', 'resumed']);
		expect(status.received[0].data).toEqual({ status: 'reconnecting', shard_id: 0 });
	});
});

describe('DiscordConnection: failures after activation', () => {
	it('notifies every subscriber of a fatal error', async () => {
		const { client, subscriber, onClosed } = await connected();
		client.emitStatus({ status: 'disconnected', code: 4004, shardId: 0 });
		expect(subscriber.fatal.map((error) => error.code)).toEqual(['close-4004']);
		expect(onClosed).toHaveBeenCalled();
	});

	it('treats an invalidated session as fatal', async () => {
		const { client, subscriber, connection } = await connected();
		client.emitStatus({ status: 'invalidated' });
		expect(subscriber.fatal.map((error) => error.code)).toEqual(['invalidated']);
		expect(connection.getState()).toBe('failed');
	});

	it('ignores recoverable disconnections', async () => {
		const { client, subscriber, connection } = await connected();
		client.emitStatus({ status: 'disconnected', code: 1006, shardId: 0 });
		expect(subscriber.fatal).toEqual([]);
		expect(connection.isUsable()).toBe(true);
	});
});

describe('DiscordConnection: lifetime', () => {
	it('keeps the connection through a quick unsubscribe and resubscribe (Review Focus 4)', async () => {
		const { client, connection, unsubscribe } = await connected();
		unsubscribe();
		await vi.advanceTimersByTimeAsync(29_000);
		const again = await connection.subscribe(recorder(['messageCreate']));
		await vi.advanceTimersByTimeAsync(60_000);
		expect(client.loginCalls).toBe(1);
		expect(client.destroyCalls).toBe(0);
		again();
	});

	it('closes 30 s after the last subscriber leaves', async () => {
		const { client, connection, onClosed, unsubscribe } = await connected();
		unsubscribe();
		unsubscribe();
		await vi.advanceTimersByTimeAsync(29_999);
		expect(client.destroyCalls).toBe(0);
		await vi.advanceTimersByTimeAsync(1);
		expect(client.destroyCalls).toBe(1);
		expect(connection.getState()).toBe('destroyed');
		expect(onClosed).toHaveBeenCalledWith(connection);
	});

	it('stays open while a lease is held', async () => {
		const { client, connection, unsubscribe } = await connected();
		const release = await connection.acquireLease();
		unsubscribe();
		await vi.advanceTimersByTimeAsync(120_000);
		expect(client.destroyCalls).toBe(0);
		release();
		await vi.advanceTimersByTimeAsync(60_000);
		expect(client.destroyCalls).toBe(1);
	});

	it('forgets a REST-only connection after the idle delay', async () => {
		const { client, connection } = setup();
		connection.touch();
		await vi.advanceTimersByTimeAsync(60_000);
		expect(client.loginCalls).toBe(0);
		expect(client.destroyCalls).toBe(1);
		expect(connection.getState()).toBe('destroyed');
	});

	it('re-applies a presence changed at runtime after a new session', async () => {
		const { client, connection } = await connected();
		connection.setPresence({ status: 'idle' });
		client.emitStatus({ status: 'ready', shardId: 0 });
		expect(client.presences).toEqual([{ status: 'idle' }, { status: 'idle' }]);
	});

	it('rejects new subscribers once closed', async () => {
		const { connection } = await connected();
		await connection.close();
		await expect(connection.subscribe(recorder(['messageCreate']))).rejects.toMatchObject({ code: 'destroyed' });
	});
});
```

- [ ] **Step 3 : Vérifier que les tests échouent**

Run : `npx vitest run test/connection`
Attendu : FAIL, les modules `errors`, `client` et `DiscordConnection` sont introuvables. Les tests de la Task 1 passent toujours.

- [ ] **Step 4 : Implémenter `shared/connection/errors.ts`**

```ts
import { GatewayCloseCodes } from 'discord.js';
import { NodeOperationError, type INode } from 'n8n-workflow';

/** A connection problem with a message for the logs and a hint for the n8n user. */
export class DiscordConnectionError extends Error {
	constructor(
		message: string,
		readonly code: string,
		readonly hint: string,
	) {
		super(message);
		this.name = 'DiscordConnectionError';
	}
}

const PORTAL_HINT = 'Discord Developer Portal → your application → Bot';

const FATAL_CLOSE_CODES: Readonly<Partial<Record<number, { message: string; hint: string }>>> = {
	[GatewayCloseCodes.AuthenticationFailed]: {
		message: 'Discord rejected the bot token',
		hint: `Reset the token in the ${PORTAL_HINT} → Reset Token, then update the credential.`,
	},
	[GatewayCloseCodes.InvalidShard]: {
		message: 'Discord rejected the shard configuration',
		hint: 'Restart n8n; if it persists, report it with the n8n logs.',
	},
	[GatewayCloseCodes.ShardingRequired]: {
		message: 'Discord requires sharding for this bot',
		hint: 'Restart n8n so the connection is recreated with automatic sharding.',
	},
	[GatewayCloseCodes.InvalidAPIVersion]: {
		message: 'Discord rejected the gateway API version',
		hint: 'Update this community node package.',
	},
	[GatewayCloseCodes.InvalidIntents]: {
		message: 'Discord rejected the gateway intents',
		hint: 'Untick the privileged intents in the credential, save, and reactivate the workflow.',
	},
	[GatewayCloseCodes.DisallowedIntents]: {
		message: 'A privileged intent ticked in the credential is not enabled for this bot',
		hint: `Enable it in the ${PORTAL_HINT} → Privileged Gateway Intents, or untick it in the credential.`,
	},
};

export function fatalCloseError(code: number): DiscordConnectionError | undefined {
	const entry = FATAL_CLOSE_CODES[code];
	return entry
		? new DiscordConnectionError(`${entry.message} (close code ${code})`, `close-${code}`, entry.hint)
		: undefined;
}

export function describeError(error: unknown): string {
	return error instanceof Error ? error.message : String(error);
}

function errorCode(error: unknown): string | undefined {
	if (typeof error === 'object' && error !== null && 'code' in error) {
		return String(error.code);
	}
	return undefined;
}

export function loginError(error: unknown): DiscordConnectionError {
	if (errorCode(error) === 'TokenInvalid') {
		const authentication = fatalCloseError(GatewayCloseCodes.AuthenticationFailed);
		if (authentication) {
			return authentication;
		}
	}
	return new DiscordConnectionError(
		`Discord login failed: ${describeError(error)}`,
		'login-failed',
		'Check the bot token and that n8n can reach discord.com.',
	);
}

export function toConnectionError(error: unknown): DiscordConnectionError {
	return error instanceof DiscordConnectionError
		? error
		: new DiscordConnectionError(describeError(error), 'unexpected', 'See the n8n logs for details.');
}

export type Settled = { ok: true } | { ok: false; error: DiscordConnectionError };

/** Awaits a promise without throwing, so callers can clean up before reporting the error. */
export async function settle(promise: Promise<unknown>): Promise<Settled> {
	return await promise.then(
		(): Settled => ({ ok: true }),
		(error: unknown): Settled => ({ ok: false, error: toConnectionError(error) }),
	);
}

export function connectionNodeError(node: INode, error: unknown): NodeOperationError {
	if (error instanceof DiscordConnectionError) {
		return new NodeOperationError(node, error.message, { description: error.hint });
	}
	return new NodeOperationError(node, describeError(error));
}
```

- [ ] **Step 5 : Implémenter `shared/connection/client.ts`**

```ts
import {
	Client,
	Events,
	Options,
	Routes,
	type GatewayDispatchPayload,
	type PresenceData,
	type REST,
	type RESTGetAPIGatewayBotResult,
} from 'discord.js';
import { computeIntents } from './intents';
import type { ConnectionOptions } from './options';

export type ConnectionStatus =
	| 'ready'
	| 'resumed'
	| 'reconnecting'
	| 'disconnected'
	| 'error'
	| 'warning'
	| 'invalidated';

export interface StatusChange {
	status: ConnectionStatus;
	code?: number;
	message?: string;
	shardId?: number;
}

export interface SessionStartLimit {
	remaining: number;
	total: number;
	resetAfterMs: number;
}

/** The part of discord.js a connection needs; lets tests drive a connection without network. */
export interface GatewayClient {
	readonly rest: REST;
	login(token: string): Promise<void>;
	destroy(): Promise<void>;
	setPresence(presence: PresenceData): void;
	fetchSessionStartLimit(): Promise<SessionStartLimit>;
	onPacket(listener: (packet: GatewayDispatchPayload) => void): void;
	onReady(listener: () => void): void;
	onStatus(listener: (change: StatusChange) => void): void;
}

export type GatewayClientFactory = (options: ConnectionOptions) => GatewayClient;

class DiscordJsGatewayClient implements GatewayClient {
	private readonly client: Client;

	constructor(options: ConnectionOptions) {
		this.client = new Client({
			intents: computeIntents(options.privilegedIntents),
			shards: 'auto',
			presence: options.presence,
			// Events are served from our raw EntityStore; discord.js only keeps what
			// gateway-only operations (voice, member requests) need.
			makeCache: Options.cacheWithLimits({
				...Options.DefaultMakeCacheSettings,
				MessageManager: 0,
				PresenceManager: 0,
				ReactionManager: 0,
				ReactionUserManager: 0,
			}),
		});
		this.client.rest.setToken(options.token);
	}

	get rest(): REST {
		return this.client.rest;
	}

	async login(token: string): Promise<void> {
		await this.client.login(token);
	}

	async destroy(): Promise<void> {
		await this.client.destroy();
	}

	setPresence(presence: PresenceData): void {
		this.client.user?.setPresence(presence);
	}

	async fetchSessionStartLimit(): Promise<SessionStartLimit> {
		const result = (await this.client.rest.get(Routes.gatewayBot())) as RESTGetAPIGatewayBotResult;
		const limit = result.session_start_limit;
		return { remaining: limit.remaining, total: limit.total, resetAfterMs: limit.reset_after };
	}

	onPacket(listener: (packet: GatewayDispatchPayload) => void): void {
		this.client.on(Events.Raw, (packet: GatewayDispatchPayload) => listener(packet));
	}

	onReady(listener: () => void): void {
		this.client.on(Events.ClientReady, () => listener());
	}

	onStatus(listener: (change: StatusChange) => void): void {
		this.client.on(Events.ShardReady, (shardId) => listener({ status: 'ready', shardId }));
		this.client.on(Events.ShardResume, (shardId) => listener({ status: 'resumed', shardId }));
		this.client.on(Events.ShardReconnecting, (shardId) =>
			listener({ status: 'reconnecting', shardId }),
		);
		this.client.on(Events.ShardDisconnect, (closeEvent, shardId) =>
			listener({ status: 'disconnected', code: closeEvent.code, shardId }),
		);
		this.client.on(Events.ShardError, (error, shardId) =>
			listener({ status: 'error', message: error.message, shardId }),
		);
		// Without an 'error' listener an emitted error would crash the whole n8n process.
		this.client.on(Events.Error, (error) => listener({ status: 'error', message: error.message }));
		this.client.on(Events.Warn, (message) => listener({ status: 'warning', message }));
		this.client.on(Events.Invalidated, () => listener({ status: 'invalidated' }));
	}
}

export const createDiscordJsClient: GatewayClientFactory = (options) =>
	new DiscordJsGatewayClient(options);
```

- [ ] **Step 6 : Implémenter `shared/connection/DiscordConnection.ts`**

```ts
import type { GatewayDispatchPayload, PresenceData, REST } from 'discord.js';
import { LoggerProxy } from 'n8n-workflow';
import { buildContext, type FilterContext } from '../events/context';
import type { JsonObject } from '../events/json';
import { EventPipeline } from '../events/pipeline';
import { EntityStore } from '../events/store';
import type { NormalizedEvent } from '../events/types';
import {
	createDiscordJsClient,
	type GatewayClient,
	type GatewayClientFactory,
	type StatusChange,
} from './client';
import {
	DiscordConnectionError,
	describeError,
	fatalCloseError,
	loginError,
	settle,
} from './errors';
import type { ConnectionOptions } from './options';

export type ConnectionState = 'idle' | 'connecting' | 'ready' | 'reconnecting' | 'failed' | 'destroyed';

export interface Subscriber {
	/** Catalog event names this subscriber wants. */
	readonly events: ReadonlySet<string>;
	onEvent(event: NormalizedEvent, context: FilterContext): void;
	onFatalError(error: DiscordConnectionError): void;
}

export interface ConnectionTimings {
	readyTimeoutMs: number;
	/** Delay before closing once the last trigger left; saving a workflow reactivates it meanwhile. */
	graceMs: number;
	/** Delay before closing a connection only used by leases or REST calls. */
	idleMs: number;
}

export const DEFAULT_TIMINGS: ConnectionTimings = {
	readyTimeoutMs: 30_000,
	graceMs: 30_000,
	idleMs: 60_000,
};

export type ConnectionLogger = Pick<typeof LoggerProxy, 'debug' | 'info' | 'warn' | 'error'>;

export interface ConnectionDeps {
	createClient?: GatewayClientFactory;
	timings?: Partial<ConnectionTimings>;
	logger?: ConnectionLogger;
}

const IDENTIFY_WARNING_THRESHOLD = 100;

/** One gateway session for one bot token, shared by every trigger and action using that token. */
export class DiscordConnection {
	private state: ConnectionState = 'idle';

	private readonly client: GatewayClient;

	private readonly store: EntityStore;

	private readonly pipeline: EventPipeline;

	private readonly timings: ConnectionTimings;

	private readonly logger: ConnectionLogger;

	private readonly subscribers = new Map<number, Subscriber>();

	private nextSubscriberId = 1;

	private leaseCount = 0;

	private readyPromise: Promise<void> | null = null;

	private settleReady: ((error?: DiscordConnectionError) => void) | null = null;

	private closeTimer: ReturnType<typeof setTimeout> | null = null;

	private fatalError: DiscordConnectionError | null = null;

	private presence: PresenceData;

	private presenceChanged = false;

	constructor(
		readonly options: ConnectionOptions,
		private readonly onClosed: (connection: DiscordConnection) => void,
		deps: ConnectionDeps = {},
	) {
		this.timings = { ...DEFAULT_TIMINGS, ...deps.timings };
		this.logger = deps.logger ?? LoggerProxy;
		this.client = (deps.createClient ?? createDiscordJsClient)(options);
		this.store = new EntityStore({
			messagesPerChannel: options.messageCacheSize,
			messageLifetimeMs: options.messageCacheLifetimeSeconds * 1000,
		});
		this.pipeline = new EventPipeline(this.store);
		this.presence = options.presence;
		this.client.onPacket((packet) => this.handlePacket(packet));
		this.client.onReady(() => this.handleReady());
		this.client.onStatus((change) => this.handleStatus(change));
	}

	get rest(): REST {
		return this.client.rest;
	}

	getState(): ConnectionState {
		return this.state;
	}

	isUsable(): boolean {
		return this.state !== 'failed' && this.state !== 'destroyed';
	}

	async subscribe(subscriber: Subscriber): Promise<() => void> {
		const id = this.nextSubscriberId;
		this.nextSubscriberId += 1;
		this.subscribers.set(id, subscriber);
		this.cancelClose();
		const outcome = await settle(this.ensureReady());
		if (!outcome.ok) {
			this.subscribers.delete(id);
			this.scheduleClose(this.timings.graceMs);
			throw outcome.error;
		}
		let active = true;
		return () => {
			if (!active) {
				return;
			}
			active = false;
			this.subscribers.delete(id);
			this.scheduleClose(this.timings.graceMs);
		};
	}

	/** Keeps the gateway connected (presence, voice, pending Send & Wait) until released. */
	async acquireLease(): Promise<() => void> {
		this.leaseCount += 1;
		this.cancelClose();
		const outcome = await settle(this.ensureReady());
		if (!outcome.ok) {
			this.leaseCount -= 1;
			this.scheduleClose(this.timings.idleMs);
			throw outcome.error;
		}
		let active = true;
		return () => {
			if (!active) {
				return;
			}
			active = false;
			this.leaseCount -= 1;
			this.scheduleClose(this.timings.idleMs);
		};
	}

	/** Keeps a REST-only connection around for a while after it was last used. */
	touch(): void {
		if (this.state === 'idle') {
			this.scheduleClose(this.timings.idleMs, true);
		}
	}

	setPresence(presence: PresenceData): void {
		this.presence = presence;
		this.presenceChanged = true;
		if (this.state === 'ready' || this.state === 'reconnecting') {
			this.client.setPresence(presence);
		}
	}

	async close(): Promise<void> {
		if (this.state === 'destroyed') {
			return;
		}
		this.state = 'destroyed';
		this.cancelClose();
		this.settleReady?.(
			new DiscordConnectionError('The Discord connection was closed', 'destroyed', 'Reactivate the workflow.'),
		);
		this.onClosed(this);
		this.logger.info('Discord gateway connection closed');
		await this.client.destroy().catch((error: unknown) => {
			this.logger.warn('Failed to close the Discord client cleanly', { error: describeError(error) });
		});
	}

	private ensureReady(): Promise<void> {
		if (this.fatalError) {
			return Promise.reject(this.fatalError);
		}
		if (this.state === 'destroyed') {
			return Promise.reject(
				new DiscordConnectionError('The Discord connection was closed', 'destroyed', 'Retry the operation.'),
			);
		}
		if (this.state === 'ready' || this.state === 'reconnecting') {
			return Promise.resolve();
		}
		this.readyPromise ??= this.connect();
		return this.readyPromise;
	}

	private connect(): Promise<void> {
		this.state = 'connecting';
		return new Promise<void>((resolve, reject) => {
			const timer = setTimeout(() => {
				this.settleReady?.(
					new DiscordConnectionError(
						'Timed out waiting for the Discord gateway to become ready',
						'ready-timeout',
						'Check that n8n can reach gateway.discord.gg and look at https://discordstatus.com.',
					),
				);
			}, this.timings.readyTimeoutMs);
			this.settleReady = (error) => {
				clearTimeout(timer);
				this.settleReady = null;
				this.readyPromise = null;
				if (error === undefined) {
					resolve();
					return;
				}
				if (this.state !== 'destroyed') {
					this.fail(error);
				}
				reject(error);
			};
			this.client.login(this.options.token).catch((error: unknown) => {
				this.settleReady?.(loginError(error));
			});
		});
	}

	private handleReady(): void {
		if (!this.isUsable()) {
			return;
		}
		this.state = 'ready';
		this.settleReady?.();
		if (this.presenceChanged) {
			this.client.setPresence(this.presence);
		}
		this.logger.info('Discord gateway connection ready', { subscribers: this.subscribers.size });
		this.checkIdentifyBudget();
	}

	private handleStatus(change: StatusChange): void {
		if (!this.isUsable()) {
			return;
		}
		const fatal =
			change.status === 'disconnected' && change.code !== undefined
				? fatalCloseError(change.code)
				: undefined;
		if (fatal) {
			this.handleFatal(fatal);
			return;
		}
		if (change.status === 'invalidated') {
			this.handleFatal(
				new DiscordConnectionError(
					'Discord invalidated the gateway session',
					'invalidated',
					'n8n reactivates the workflow automatically; if this repeats, check the bot token.',
				),
			);
			return;
		}
		if (change.status === 'reconnecting' && this.state === 'ready') {
			this.state = 'reconnecting';
		}
		if ((change.status === 'resumed' || change.status === 'ready') && this.state === 'reconnecting') {
			this.state = 'ready';
		}
		if (change.status === 'ready' && this.presenceChanged && this.state === 'ready') {
			this.client.setPresence(this.presence);
		}
		this.logger.debug(`Discord gateway status: ${change.status}`, {
			code: change.code,
			message: change.message,
			shardId: change.shardId,
		});
		this.dispatchStatus(change);
	}

	private handleFatal(error: DiscordConnectionError): void {
		if (this.settleReady) {
			// Still activating: the subscribe() calls in flight fail with this error.
			this.settleReady(error);
			return;
		}
		this.fail(error);
		for (const subscriber of this.subscribers.values()) {
			try {
				subscriber.onFatalError(error);
			} catch (callbackError) {
				this.logger.error('A Discord trigger failed to handle a fatal connection error', {
					error: describeError(callbackError),
				});
			}
		}
	}

	private fail(error: DiscordConnectionError): void {
		this.fatalError = error;
		this.state = 'failed';
		this.cancelClose();
		this.logger.error(`Discord connection failed: ${error.message}`, { code: error.code });
		this.onClosed(this);
		void this.client.destroy().catch((destroyError: unknown) => {
			this.logger.warn('Failed to close the Discord client cleanly', {
				error: describeError(destroyError),
			});
		});
	}

	private checkIdentifyBudget(): void {
		void this.client.fetchSessionStartLimit().then(
			(limit) => {
				if (limit.remaining < IDENTIFY_WARNING_THRESHOLD) {
					this.logger.warn(
						`Only ${limit.remaining}/${limit.total} Discord gateway logins (IDENTIFY) left before the daily limit resets`,
						{ resetAfterMs: limit.resetAfterMs },
					);
				}
			},
			(error: unknown) => {
				this.logger.debug('Could not read the Discord session start limit', {
					error: describeError(error),
				});
			},
		);
	}

	private handlePacket(packet: GatewayDispatchPayload): void {
		let events: NormalizedEvent[];
		try {
			events = this.pipeline.ingest(packet);
		} catch (error) {
			this.logger.error('Failed to process a Discord gateway packet', {
				type: packet.t,
				error: describeError(error),
			});
			return;
		}
		for (const event of events) {
			this.dispatch(event);
		}
	}

	private dispatchStatus(change: StatusChange): void {
		const data: JsonObject = { status: change.status };
		if (change.code !== undefined) data.code = change.code;
		if (change.message !== undefined) data.message = change.message;
		if (change.shardId !== undefined) data.shard_id = change.shardId;
		this.dispatch({ name: 'connectionStatus', gatewayType: '', data, source: data });
	}

	private dispatch(event: NormalizedEvent): void {
		const interested = [...this.subscribers.values()].filter((subscriber) =>
			subscriber.events.has(event.name),
		);
		if (interested.length === 0) {
			return;
		}
		let context: FilterContext;
		try {
			context = buildContext(event, this.store);
		} catch (error) {
			this.logger.error('Failed to read a Discord event', { event: event.name, error: describeError(error) });
			return;
		}
		for (const subscriber of interested) {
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

	private scheduleClose(delayMs: number, restart = false): void {
		if (!this.isUsable() || this.subscribers.size > 0 || this.leaseCount > 0) {
			return;
		}
		if (this.closeTimer) {
			if (!restart) {
				return;
			}
			clearTimeout(this.closeTimer);
		}
		this.closeTimer = setTimeout(() => {
			this.closeTimer = null;
			void this.close();
		}, delayMs);
		this.closeTimer.unref();
	}

	private cancelClose(): void {
		if (this.closeTimer) {
			clearTimeout(this.closeTimer);
			this.closeTimer = null;
		}
	}
}
```

- [ ] **Step 7 : Vérifier que les tests passent**

Run : `npx vitest run test/connection`
Attendu : PASS (options : 9, intents : 4, errors : 5, connection : 17).

- [ ] **Step 8 : Prettier, lint et build, puis commit**

Run : `npx prettier --write shared/connection test/connection test/helpers && npm run lint && npm run build`
Attendu : aucune erreur. Si `tsc` refuse un nom de manager de `Options.cacheWithLimits`, retirer ce nom de la liste et garder au minimum `MessageManager: 0` et `PresenceManager: 0`.

```bash
git add shared/connection test/connection test/helpers
git commit -m "feat: add shared discord gateway connection with lifecycle and dispatch" -m "Co-Authored-By: Claude Opus 5.5 (1M context) <noreply@anthropic.com>"
```

---

### Task 9 : Registre global des connexions

**Files:**
- Create: `shared/connection/registry.ts`
- Test: `test/connection/registry.test.ts`

**Interfaces:**
- Consumes :
  - Task 8 : `DiscordConnection`, `ConnectionDeps`, `Subscriber`, `DiscordConnectionError`.
  - Task 1 : `connectionKey`, `optionsFingerprint`, `ConnectionOptions`.
- Produces :
  - `class DiscordConnectionRegistry`
  - Statique `global(): DiscordConnectionRegistry`. La clé `Symbol.for('n8n-nodes-discord.registry')` est posée sur `globalThis`. Un registre laissé par une autre copie du module est fermé (`closeAll`) puis remplacé.
  - Méthodes :
    - `subscribe(options: ConnectionOptions, subscriber: Subscriber): Promise<() => void>`
    - `acquireLease(options): Promise<() => void>`
    - `getRest(options): REST`
    - `closeAll(): Promise<void>`
    - `connectionCount: number`
  - Erreur `token-missing` si le token est vide.

- [ ] **Step 1 : Écrire le test en échec**

`test/connection/registry.test.ts` :

```ts
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { Subscriber } from '../../shared/connection/DiscordConnection';
import { parseCredentials } from '../../shared/connection/options';
import { DiscordConnectionRegistry } from '../../shared/connection/registry';
import { FakeGatewayClient } from '../helpers/fakeClient';

const REGISTRY_KEY = Symbol.for('n8n-nodes-discord.registry');

const subscriber = (): Subscriber => ({
	events: new Set(['messageCreate']),
	onEvent: () => undefined,
	onFatalError: () => undefined,
});

function setup() {
	const clients: FakeGatewayClient[] = [];
	const logger = { debug: vi.fn(), info: vi.fn(), warn: vi.fn(), error: vi.fn() };
	const registry = new DiscordConnectionRegistry({
		createClient: () => {
			const client = new FakeGatewayClient();
			clients.push(client);
			return client;
		},
		logger,
	});
	return { registry, clients, logger };
}

/** Subscribes and makes the newest fake client report READY. */
async function subscribeReady(
	registry: DiscordConnectionRegistry,
	clients: FakeGatewayClient[],
	token: string,
	extra: Record<string, boolean> = {},
) {
	const pending = registry.subscribe(parseCredentials({ botToken: token, ...extra }), subscriber());
	clients[clients.length - 1].emitReady();
	return await pending;
}

beforeEach(() => {
	vi.useFakeTimers();
});

afterEach(() => {
	vi.useRealTimers();
	Reflect.deleteProperty(globalThis, REGISTRY_KEY);
});

describe('DiscordConnectionRegistry', () => {
	it('shares one connection between credentials holding the same token', async () => {
		const { registry, clients } = setup();
		await subscribeReady(registry, clients, 'same');
		const second = await registry.subscribe(parseCredentials({ botToken: 'same' }), subscriber());
		expect(clients).toHaveLength(1);
		expect(clients[0].loginCalls).toBe(1);
		expect(registry.connectionCount).toBe(1);
		second();
	});

	it('opens one connection per token', async () => {
		const { registry, clients } = setup();
		await subscribeReady(registry, clients, 'a');
		await subscribeReady(registry, clients, 'b');
		expect(clients).toHaveLength(2);
		expect(registry.connectionCount).toBe(2);
	});

	it('warns once when credentials share a token but not their settings', async () => {
		const { registry, clients, logger } = setup();
		await subscribeReady(registry, clients, 'same');
		await registry.subscribe(parseCredentials({ botToken: 'same', intentGuildMembers: true }), subscriber());
		await registry.subscribe(parseCredentials({ botToken: 'same', intentGuildMembers: true }), subscriber());
		expect(logger.warn).toHaveBeenCalledTimes(1);
	});

	it('rejects a credential without token', async () => {
		const { registry } = setup();
		await expect(registry.subscribe(parseCredentials({}), subscriber())).rejects.toMatchObject({
			code: 'token-missing',
		});
		expect(() => registry.getRest(parseCredentials({}))).toThrow('no bot token');
	});

	it('replaces a failed connection on the next subscribe', async () => {
		const { registry, clients } = setup();
		const failing = registry.subscribe(parseCredentials({ botToken: 't' }), subscriber());
		clients[0].emitStatus({ status: 'disconnected', code: 4004 });
		await expect(failing).rejects.toMatchObject({ code: 'close-4004' });
		expect(registry.connectionCount).toBe(0);
		await subscribeReady(registry, clients, 't');
		expect(clients).toHaveLength(2);
	});

	it('serves REST from the gateway connection of the same token', async () => {
		const { registry, clients } = setup();
		await subscribeReady(registry, clients, 't');
		expect(registry.getRest(parseCredentials({ botToken: 't' }))).toBe(clients[0].rest);
		expect(clients).toHaveLength(1);
	});

	it('keeps the connection up while a lease is held', async () => {
		const { registry, clients } = setup();
		const pending = registry.acquireLease(parseCredentials({ botToken: 't' }));
		clients[0].emitReady();
		const release = await pending;
		await vi.advanceTimersByTimeAsync(120_000);
		expect(clients[0].destroyCalls).toBe(0);
		release();
		await vi.advanceTimersByTimeAsync(60_000);
		expect(clients[0].destroyCalls).toBe(1);
		expect(registry.connectionCount).toBe(0);
	});

	it('closes every connection', async () => {
		const { registry, clients } = setup();
		await subscribeReady(registry, clients, 'a');
		await subscribeReady(registry, clients, 'b');
		await registry.closeAll();
		expect(clients.map((client) => client.destroyCalls)).toEqual([1, 1]);
		expect(registry.connectionCount).toBe(0);
	});
});

describe('DiscordConnectionRegistry.global', () => {
	it('returns the same registry every time', () => {
		expect(DiscordConnectionRegistry.global()).toBe(DiscordConnectionRegistry.global());
	});

	it('closes and replaces a registry left by a reloaded module (Review Focus 5)', () => {
		const stale = { closeAll: vi.fn(async () => undefined) };
		Reflect.set(globalThis, REGISTRY_KEY, stale);
		const registry = DiscordConnectionRegistry.global();
		expect(stale.closeAll).toHaveBeenCalledTimes(1);
		expect(registry).toBeInstanceOf(DiscordConnectionRegistry);
		expect(DiscordConnectionRegistry.global()).toBe(registry);
	});
});
```

- [ ] **Step 2 : Vérifier que le test échoue**

Run : `npx vitest run test/connection/registry.test.ts`
Attendu : FAIL, l'import `../../shared/connection/registry` est introuvable.

- [ ] **Step 3 : Implémenter `shared/connection/registry.ts`**

```ts
import type { REST } from 'discord.js';
import { LoggerProxy } from 'n8n-workflow';
import {
	DiscordConnection,
	type ConnectionDeps,
	type ConnectionLogger,
	type Subscriber,
} from './DiscordConnection';
import { DiscordConnectionError } from './errors';
import { connectionKey, optionsFingerprint, type ConnectionOptions } from './options';

const REGISTRY_KEY = Symbol.for('n8n-nodes-discord.registry');

interface StaleRegistry {
	closeAll(): Promise<void>;
}

function isStaleRegistry(value: unknown): value is StaleRegistry {
	return (
		typeof value === 'object' &&
		value !== null &&
		'closeAll' in value &&
		typeof value.closeAll === 'function'
	);
}

/** One DiscordConnection per bot token for the whole n8n process. */
export class DiscordConnectionRegistry {
	private readonly connections = new Map<string, DiscordConnection>();

	private readonly warnedKeys = new Set<string>();

	private readonly logger: ConnectionLogger;

	constructor(private readonly deps: ConnectionDeps = {}) {
		this.logger = deps.logger ?? LoggerProxy;
	}

	/**
	 * Process-wide registry. Stored on globalThis so every Discord node shares it even when the
	 * package module is loaded more than once; a registry left by an older copy (hot reload) is
	 * closed so the bot never keeps two gateway sessions.
	 */
	static global(): DiscordConnectionRegistry {
		const existing: unknown = Reflect.get(globalThis, REGISTRY_KEY);
		if (existing instanceof DiscordConnectionRegistry) {
			return existing;
		}
		if (isStaleRegistry(existing)) {
			void existing.closeAll();
		}
		const registry = new DiscordConnectionRegistry();
		Reflect.set(globalThis, REGISTRY_KEY, registry);
		return registry;
	}

	get connectionCount(): number {
		return this.connections.size;
	}

	async subscribe(options: ConnectionOptions, subscriber: Subscriber): Promise<() => void> {
		return await this.obtain(options).subscribe(subscriber);
	}

	async acquireLease(options: ConnectionOptions): Promise<() => void> {
		return await this.obtain(options).acquireLease();
	}

	getRest(options: ConnectionOptions): REST {
		const connection = this.obtain(options);
		connection.touch();
		return connection.rest;
	}

	async closeAll(): Promise<void> {
		const all = [...this.connections.values()];
		this.connections.clear();
		await Promise.all(all.map(async (connection) => await connection.close()));
	}

	private obtain(options: ConnectionOptions): DiscordConnection {
		if (options.token === '') {
			throw new DiscordConnectionError(
				'The Discord credential has no bot token',
				'token-missing',
				'Paste the bot token from the Discord Developer Portal (Bot → Reset Token) into the credential.',
			);
		}
		const key = connectionKey(options.token);
		const existing = this.connections.get(key);
		if (existing?.isUsable()) {
			this.warnOnMismatch(key, existing.options, options);
			return existing;
		}
		const connection = new DiscordConnection(
			options,
			(closed) => {
				if (this.connections.get(key) === closed) {
					this.connections.delete(key);
				}
			},
			this.deps,
		);
		this.connections.set(key, connection);
		return connection;
	}

	private warnOnMismatch(key: string, current: ConnectionOptions, requested: ConnectionOptions): void {
		if (this.warnedKeys.has(key) || optionsFingerprint(current) === optionsFingerprint(requested)) {
			return;
		}
		this.warnedKeys.add(key);
		this.logger.warn(
			'Two Discord credentials use the same bot token with different settings; the connection keeps the settings of the first one',
		);
	}
}
```

- [ ] **Step 4 : Vérifier que les tests passent**

Run : `npx vitest run test/connection`
Attendu : PASS (registry : 10, en plus des précédents).

- [ ] **Step 5 : Prettier, lint et build, puis commit**

Run : `npx prettier --write shared/connection test/connection && npm run lint && npm run build`

```bash
git add shared/connection test/connection
git commit -m "feat: add process-wide discord connection registry" -m "Co-Authored-By: Claude Opus 5.5 (1M context) <noreply@anthropic.com>"
```

---

### Task 10 : Node Discord Bot Trigger

**Files:**
- Create: `nodes/DiscordBotTrigger/description.ts`, `nodes/DiscordBotTrigger/output.ts`, `nodes/DiscordBotTrigger/DiscordBotTrigger.node.ts`, `nodes/DiscordBotTrigger/DiscordBotTrigger.node.json`
- Modify: `package.json` (`n8n.nodes`)
- Test: `test/trigger/description.test.ts`, `test/trigger/output.test.ts`

**Interfaces:**
- Consumes :
  - Task 2 : `EVENT_CATALOG`, `eventsRequiring`, `eventsWithFilter`, `getEventDefinition`, `FilterKey`, `JsonObject`, `getString`, `objects`, `toDataObject`, `NormalizedEvent`.
  - Task 7 : `FilterContext`, `FILTER_FIELDS`, `parseFilters`, `matchesFilters`.
  - Task 8 : `Subscriber`, `connectionNodeError`, `describeError`.
  - Task 9 : `DiscordConnectionRegistry`.
  - Task 1 : `parseCredentials`.
- Produces :
  - `triggerProperties: INodeProperties[]`, avec les paramètres `event`, `filters` (collection, dont les noms de champs viennent de `FILTER_FIELDS`) et `options` (`downloadAttachments`, `ignoreSelf`, `includeRaw`).
  - `type DownloadHelpers = Pick<ITriggerFunctions['helpers'], 'httpRequest' | 'prepareBinaryData'>`
  - `interface TriggerItemOptions { downloadAttachments: boolean; includeRaw: boolean }`
  - `buildTriggerJson(event: NormalizedEvent, context: FilterContext, includeRaw: boolean): IDataObject`. Forme du JSON : `{ event, data, old?, changes?, partial?, guild_id?, channel_id?, raw? }`.
  - `downloadAttachments(helpers: DownloadHelpers, message: JsonObject): Promise<{ binary: IBinaryKeyData; errors: string[] }>`
  - `buildTriggerItem(helpers, event, context, options): Promise<INodeExecutionData>`
  - Node `discordBotTrigger`.

- [ ] **Step 1 : Écrire les tests en échec**

`test/trigger/description.test.ts` :

```ts
import type { INodeProperties, INodePropertyOptions } from 'n8n-workflow';
import { describe, expect, it } from 'vitest';
import { triggerProperties } from '../../nodes/DiscordBotTrigger/description';
import { EVENT_CATALOG, type FilterKey } from '../../shared/events/catalog';
import { FILTER_FIELDS } from '../../shared/events/filters';

const property = (name: string) => triggerProperties.find((candidate) => candidate.name === name);
const filterOptions = () => (property('filters')?.options ?? []) as INodeProperties[];

describe('Discord Bot Trigger description', () => {
	it('offers every catalog event once, sorted by label', () => {
		const options = (property('event')?.options ?? []) as INodePropertyOptions[];
		expect(options.map((option) => option.value).sort()).toEqual(
			EVENT_CATALOG.map((definition) => definition.name).sort(),
		);
		const labels = options.map((option) => option.name);
		expect(labels).toEqual([...labels].sort((a, b) => a.localeCompare(b)));
	});

	it('defaults to an existing event', () => {
		expect(EVENT_CATALOG.some((definition) => definition.name === property('event')?.default)).toBe(true);
	});

	it('exposes exactly the filter fields the parser reads', () => {
		expect(filterOptions().map((option) => option.name).sort()).toEqual(
			Object.values(FILTER_FIELDS).flat().sort(),
		);
	});

	it('shows each filter only for the events supporting it', () => {
		for (const [key, fields] of Object.entries(FILTER_FIELDS)) {
			const expected = EVENT_CATALOG.filter((definition) =>
				definition.filters.includes(key as FilterKey),
			).map((definition) => definition.name);
			for (const field of fields) {
				const option = filterOptions().find((candidate) => candidate.name === field);
				expect(option?.displayOptions?.show?.['/event']).toEqual(expected);
			}
		}
	});

	it('lists filter and option fields alphabetically', () => {
		const filterLabels = filterOptions().map((option) => option.displayName);
		expect(filterLabels).toEqual([...filterLabels].sort((a, b) => a.localeCompare(b)));
		const optionLabels = ((property('options')?.options ?? []) as INodeProperties[]).map(
			(option) => option.displayName,
		);
		expect(optionLabels).toEqual([...optionLabels].sort((a, b) => a.localeCompare(b)));
	});

	it('ignores the bot itself by default', () => {
		const options = (property('options')?.options ?? []) as INodeProperties[];
		expect(options.find((option) => option.name === 'ignoreSelf')?.default).toBe(true);
	});
});
```

`test/trigger/output.test.ts` :

```ts
import { describe, expect, it, vi } from 'vitest';
import {
	buildTriggerItem,
	buildTriggerJson,
	downloadAttachments,
	type DownloadHelpers,
} from '../../nodes/DiscordBotTrigger/output';
import type { FilterContext } from '../../shared/events/context';
import type { NormalizedEvent } from '../../shared/events/types';

const context: FilterContext = {
	gatewayType: 'MESSAGE_UPDATE',
	guildId: 'g1',
	channelIds: ['c1', 'cat1'],
	roleIds: [],
	isBot: false,
	isWebhook: false,
	isSystem: false,
	isSelf: false,
	isDm: false,
	attachmentCount: 0,
	mentionsBot: false,
};

const update: NormalizedEvent = {
	name: 'messageUpdate',
	gatewayType: 'MESSAGE_UPDATE',
	data: { id: 'm1', content: 'new' },
	source: { id: 'm1', content: 'new' },
	old: { id: 'm1', content: 'old' },
	changes: ['content'],
};

function fakeHelpers() {
	return {
		httpRequest: vi.fn(),
		prepareBinaryData: vi.fn(async (data: Buffer, fileName?: string, mimeType?: string) => ({
			data: data.toString('base64'),
			fileName,
			mimeType: mimeType ?? 'application/octet-stream',
		})),
	};
}

describe('buildTriggerJson', () => {
	it('builds the documented shape', () => {
		expect(buildTriggerJson(update, context, false)).toEqual({
			event: 'messageUpdate',
			data: { id: 'm1', content: 'new' },
			old: { id: 'm1', content: 'old' },
			changes: ['content'],
			guild_id: 'g1',
			channel_id: 'c1',
		});
	});

	it('adds the raw packet on demand and flags partial updates', () => {
		const json = buildTriggerJson({ ...update, old: null, changes: null, partial: true }, context, true);
		expect(json).toMatchObject({ old: null, changes: null, partial: true });
		expect(json.raw).toEqual({ t: 'MESSAGE_UPDATE', d: { id: 'm1', content: 'new' } });
	});

	it('omits what an event does not have', () => {
		const json = buildTriggerJson(
			{ name: 'typingStart', gatewayType: 'TYPING_START', data: { user_id: 'u1' }, source: { user_id: 'u1' } },
			{ ...context, guildId: undefined, channelIds: [] },
			false,
		);
		expect(json).toEqual({ event: 'typingStart', data: { user_id: 'u1' } });
	});
});

describe('attachments', () => {
	it('downloads each attachment and reports failures per file', async () => {
		const helpers = fakeHelpers();
		helpers.httpRequest.mockResolvedValueOnce(Buffer.from('png')).mockRejectedValueOnce(new Error('404'));
		const result = await downloadAttachments(helpers as unknown as DownloadHelpers, {
			attachments: [
				{ url: 'https://cdn.discordapp.com/a.png', filename: 'a.png', content_type: 'image/png' },
				{ url: 'https://cdn.discordapp.com/b.png', filename: 'b.png' },
				{ filename: 'no-url.txt' },
			],
		});
		expect(Object.keys(result.binary)).toEqual(['attachment_0']);
		expect(result.binary.attachment_0).toMatchObject({ fileName: 'a.png', mimeType: 'image/png' });
		expect(result.errors).toEqual(['b.png: 404']);
		expect(helpers.httpRequest).toHaveBeenCalledWith(
			expect.objectContaining({ url: 'https://cdn.discordapp.com/a.png', encoding: 'arraybuffer' }),
		);
	});

	it('only downloads when asked', async () => {
		const helpers = fakeHelpers();
		const event = { ...update, data: { attachments: [{ url: 'https://x/y', filename: 'y' }] } };
		const plain = await buildTriggerItem(helpers as unknown as DownloadHelpers, event, context, {
			downloadAttachments: false,
			includeRaw: false,
		});
		expect(plain.binary).toBeUndefined();
		expect(helpers.httpRequest).not.toHaveBeenCalled();

		helpers.httpRequest.mockRejectedValueOnce(new Error('gone'));
		const failed = await buildTriggerItem(helpers as unknown as DownloadHelpers, event, context, {
			downloadAttachments: true,
			includeRaw: false,
		});
		expect(failed.binary).toBeUndefined();
		expect(failed.json.attachment_errors).toEqual(['y: gone']);
	});
});
```

- [ ] **Step 2 : Vérifier que les tests échouent**

Run : `npx vitest run test/trigger`
Attendu : FAIL, les modules `description` et `output` sont introuvables.

- [ ] **Step 3 : Implémenter `nodes/DiscordBotTrigger/description.ts`**

```ts
import { AuditLogEvent, ChannelType, GatewayDispatchEvents, GatewayIntentBits } from 'discord.js';
import type { IDisplayOptions, INodeProperties, INodePropertyOptions } from 'n8n-workflow';
import {
	EVENT_CATALOG,
	eventsRequiring,
	eventsWithFilter,
	type FilterKey,
} from '../../shared/events/catalog';

const MESSAGE_PAYLOAD_EVENTS = ['messageCreate', 'messageUpdate', 'messageMentionsBot', 'dmReceived'];

function showFor(key: FilterKey): IDisplayOptions {
	return { show: { '/event': eventsWithFilter(key) } };
}

function humanize(identifier: string): string {
	return identifier.replace(/([a-z0-9])([A-Z])/g, '$1 $2');
}

/** Options of a numeric enum, keeping the first name of aliased values. */
function numericEnumOptions(enumObject: object): INodePropertyOptions[] {
	const seen = new Set<number>();
	const options: INodePropertyOptions[] = [];
	for (const [key, value] of Object.entries(enumObject)) {
		if (typeof value !== 'number' || seen.has(value)) {
			continue;
		}
		seen.add(value);
		options.push({ name: humanize(key), value });
	}
	return options.sort((a, b) => a.name.localeCompare(b.name));
}

const EVENT_OPTIONS: INodePropertyOptions[] = [...EVENT_CATALOG]
	.sort((a, b) => a.displayName.localeCompare(b.displayName))
	.map((definition) => ({
		name: definition.displayName,
		value: definition.name,
		description: definition.description,
	}));

const GATEWAY_TYPE_OPTIONS: INodePropertyOptions[] = Object.values(GatewayDispatchEvents)
	.sort()
	.map((type) => ({ name: type, value: type }));

const CONNECTION_STATUS_OPTIONS: INodePropertyOptions[] = [
	{ name: 'Disconnected', value: 'disconnected' },
	{ name: 'Error', value: 'error' },
	{ name: 'Invalidated', value: 'invalidated' },
	{ name: 'Ready', value: 'ready' },
	{ name: 'Reconnecting', value: 'reconnecting' },
	{ name: 'Resumed', value: 'resumed' },
	{ name: 'Warning', value: 'warning' },
];

const INTENT_NOTICE_SUFFIX =
	'(tick it in the credential and in the Discord Developer Portal → Bot → Privileged Gateway Intents)';

export const triggerProperties: INodeProperties[] = [
	{
		displayName: 'Event',
		name: 'event',
		type: 'options',
		noDataExpression: true,
		required: true,
		default: 'messageCreate',
		options: EVENT_OPTIONS,
	},
	{
		displayName: `This event needs the Server Members intent ${INTENT_NOTICE_SUFFIX}`,
		name: 'membersIntentNotice',
		type: 'notice',
		default: '',
		displayOptions: { show: { event: eventsRequiring(GatewayIntentBits.GuildMembers) } },
	},
	{
		displayName: `This event needs the Presence intent ${INTENT_NOTICE_SUFFIX}`,
		name: 'presenceIntentNotice',
		type: 'notice',
		default: '',
		displayOptions: { show: { event: eventsRequiring(GatewayIntentBits.GuildPresences) } },
	},
	{
		displayName:
			'Without the Message Content intent, content, embeds, attachments and components are empty in server messages that do not mention the bot',
		name: 'contentIntentNotice',
		type: 'notice',
		default: '',
		displayOptions: { show: { event: eventsWithFilter('content') } },
	},
	{
		displayName: 'Filters',
		name: 'filters',
		type: 'collection',
		placeholder: 'Add Filter',
		default: {},
		options: [
			{
				displayName: 'Audit Log Action Types',
				name: 'auditActionTypes',
				type: 'multiOptions',
				options: numericEnumOptions(AuditLogEvent),
				default: [],
				displayOptions: showFor('auditAction'),
			},
			{
				displayName: 'Case Sensitive',
				name: 'contentCaseSensitive',
				type: 'boolean',
				default: false,
				description: 'Whether the content match is case sensitive',
				displayOptions: showFor('content'),
			},
			{
				displayName: 'Channel IDs',
				name: 'channelIds',
				type: 'string',
				default: '',
				description:
					'Comma-separated channel, thread or category IDs; threads and channels inside them match too',
				displayOptions: showFor('channel'),
			},
			{
				displayName: 'Channel Types',
				name: 'channelTypes',
				type: 'multiOptions',
				options: numericEnumOptions(ChannelType),
				default: [],
				displayOptions: showFor('channelType'),
			},
			{
				displayName: 'Connection Statuses',
				name: 'connectionStatuses',
				type: 'multiOptions',
				options: CONNECTION_STATUS_OPTIONS,
				default: [],
				displayOptions: showFor('connectionStatus'),
			},
			{
				displayName: 'Content',
				name: 'contentValue',
				type: 'string',
				default: '',
				description: 'Text or regular expression the message content must match',
				displayOptions: showFor('content'),
			},
			{
				displayName: 'Content Match',
				name: 'contentMode',
				type: 'options',
				options: [
					{ name: 'Contains', value: 'contains' },
					{ name: 'Equals', value: 'equals' },
					{ name: 'Regular Expression', value: 'regex' },
					{ name: 'Starts With', value: 'startsWith' },
				],
				default: 'contains',
				displayOptions: showFor('content'),
			},
			{
				displayName: 'Emojis',
				name: 'emojis',
				type: 'string',
				default: '',
				description: 'Comma-separated unicode emojis, custom emoji names or custom emoji IDs',
				displayOptions: showFor('emoji'),
			},
			{
				displayName: 'Exclude Role IDs',
				name: 'excludeRoleIds',
				type: 'string',
				default: '',
				description: 'Comma-separated role IDs whose members are ignored',
				displayOptions: showFor('role'),
			},
			{
				displayName: 'Exclude User IDs',
				name: 'excludeUserIds',
				type: 'string',
				default: '',
				description: 'Comma-separated user IDs to ignore',
				displayOptions: showFor('user'),
			},
			{
				displayName: 'Gateway Event Types',
				name: 'gatewayTypes',
				type: 'multiOptions',
				options: GATEWAY_TYPE_OPTIONS,
				default: [],
				displayOptions: showFor('gatewayType'),
			},
			{
				displayName: 'Ignore Bots',
				name: 'ignoreBots',
				type: 'boolean',
				default: false,
				description: 'Whether to skip events caused by other bots',
				displayOptions: showFor('ignoreBots'),
			},
			{
				displayName: 'Ignore System Messages',
				name: 'ignoreSystem',
				type: 'boolean',
				default: false,
				description: 'Whether to skip join, boost, pin and other system messages',
				displayOptions: showFor('ignoreSystem'),
			},
			{
				displayName: 'Ignore Webhooks',
				name: 'ignoreWebhooks',
				type: 'boolean',
				default: false,
				description: 'Whether to skip messages sent by webhooks',
				displayOptions: showFor('ignoreWebhooks'),
			},
			{
				displayName: 'Must Have Attachments',
				name: 'hasAttachments',
				type: 'boolean',
				default: false,
				description: 'Whether to keep only messages with at least one attachment',
				displayOptions: showFor('hasAttachments'),
			},
			{
				displayName: 'Must Mention Bot',
				name: 'mentionsBot',
				type: 'boolean',
				default: false,
				description: 'Whether to keep only messages mentioning the bot',
				displayOptions: showFor('mentionsBot'),
			},
			{
				displayName: 'Role IDs',
				name: 'roleIds',
				type: 'string',
				default: '',
				description: 'Comma-separated role IDs; the member must have at least one of them',
				displayOptions: showFor('role'),
			},
			{
				displayName: 'Server IDs',
				name: 'guildIds',
				type: 'string',
				default: '',
				description:
					'Comma-separated server IDs (Discord Developer Mode → right-click the server → Copy Server ID)',
				displayOptions: showFor('guild'),
			},
			{
				displayName: 'User IDs',
				name: 'userIds',
				type: 'string',
				default: '',
				description: 'Comma-separated user IDs to keep',
				displayOptions: showFor('user'),
			},
			{
				displayName: 'Where',
				name: 'scope',
				type: 'options',
				options: [
					{ name: 'Anywhere', value: 'any' },
					{ name: 'Direct Messages Only', value: 'dm' },
					{ name: 'Servers Only', value: 'guild' },
				],
				default: 'any',
				displayOptions: showFor('scope'),
			},
		],
	},
	{
		displayName: 'Options',
		name: 'options',
		type: 'collection',
		placeholder: 'Add Option',
		default: {},
		options: [
			{
				displayName: 'Download Attachments',
				name: 'downloadAttachments',
				type: 'boolean',
				default: false,
				description: 'Whether to download message attachments as binary data',
				displayOptions: { show: { '/event': MESSAGE_PAYLOAD_EVENTS } },
			},
			{
				displayName: 'Ignore Own Events',
				name: 'ignoreSelf',
				type: 'boolean',
				default: true,
				description: 'Whether to skip events caused by this bot, which prevents reply loops',
			},
			{
				displayName: 'Include Raw Packet',
				name: 'includeRaw',
				type: 'boolean',
				default: false,
				description: 'Whether to add the unmodified gateway packet under "raw"',
			},
		],
	},
];
```

- [ ] **Step 4 : Implémenter `nodes/DiscordBotTrigger/output.ts`**

```ts
import type {
	IBinaryKeyData,
	IDataObject,
	INodeExecutionData,
	ITriggerFunctions,
} from 'n8n-workflow';
import { describeError } from '../../shared/connection/errors';
import type { FilterContext } from '../../shared/events/context';
import { getString, objects, toDataObject, type JsonObject } from '../../shared/events/json';
import type { NormalizedEvent } from '../../shared/events/types';

export type DownloadHelpers = Pick<ITriggerFunctions['helpers'], 'httpRequest' | 'prepareBinaryData'>;

export interface TriggerItemOptions {
	downloadAttachments: boolean;
	includeRaw: boolean;
}

export function buildTriggerJson(
	event: NormalizedEvent,
	context: FilterContext,
	includeRaw: boolean,
): IDataObject {
	const json: JsonObject = { event: event.name, data: event.data };
	if (event.old !== undefined) {
		json.old = event.old;
	}
	if (event.changes !== undefined) {
		json.changes = event.changes;
	}
	if (event.partial === true) {
		json.partial = true;
	}
	if (context.guildId !== undefined) {
		json.guild_id = context.guildId;
	}
	if (context.channelIds.length > 0) {
		json.channel_id = context.channelIds[0];
	}
	if (includeRaw) {
		json.raw = { t: event.gatewayType, d: event.source };
	}
	return toDataObject(json);
}

export async function downloadAttachments(
	helpers: DownloadHelpers,
	message: JsonObject,
): Promise<{ binary: IBinaryKeyData; errors: string[] }> {
	const binary: IBinaryKeyData = {};
	const errors: string[] = [];
	for (const [index, attachment] of objects(message.attachments).entries()) {
		const url = getString(attachment, 'url');
		const fileName = getString(attachment, 'filename') ?? `attachment_${index}`;
		if (url === undefined) {
			continue;
		}
		try {
			const body: unknown = await helpers.httpRequest({ url, encoding: 'arraybuffer', json: false });
			const buffer = Buffer.isBuffer(body) ? body : Buffer.from(body as ArrayBuffer);
			binary[`attachment_${index}`] = await helpers.prepareBinaryData(
				buffer,
				fileName,
				getString(attachment, 'content_type'),
			);
		} catch (error) {
			errors.push(`${fileName}: ${describeError(error)}`);
		}
	}
	return { binary, errors };
}

export async function buildTriggerItem(
	helpers: DownloadHelpers,
	event: NormalizedEvent,
	context: FilterContext,
	options: TriggerItemOptions,
): Promise<INodeExecutionData> {
	const item: INodeExecutionData = { json: buildTriggerJson(event, context, options.includeRaw) };
	if (!options.downloadAttachments) {
		return item;
	}
	const { binary, errors } = await downloadAttachments(helpers, event.data);
	if (Object.keys(binary).length > 0) {
		item.binary = binary;
	}
	if (errors.length > 0) {
		item.json.attachment_errors = errors;
	}
	return item;
}
```

- [ ] **Step 5 : Implémenter `nodes/DiscordBotTrigger/DiscordBotTrigger.node.ts`**

```ts
import {
	NodeConnectionTypes,
	NodeOperationError,
	type IDataObject,
	type INodeType,
	type INodeTypeDescription,
	type ITriggerFunctions,
	type ITriggerResponse,
} from 'n8n-workflow';
import type { Subscriber } from '../../shared/connection/DiscordConnection';
import { connectionNodeError, describeError } from '../../shared/connection/errors';
import { parseCredentials } from '../../shared/connection/options';
import { DiscordConnectionRegistry } from '../../shared/connection/registry';
import { getEventDefinition } from '../../shared/events/catalog';
import { matchesFilters, parseFilters, type TriggerFilters } from '../../shared/events/filters';
import { triggerProperties } from './description';
import { buildTriggerItem } from './output';

export class DiscordBotTrigger implements INodeType {
	description: INodeTypeDescription = {
		displayName: 'Discord Bot Trigger',
		name: 'discordBotTrigger',
		icon: { light: 'file:../../icons/discord.svg', dark: 'file:../../icons/discord.dark.svg' },
		group: ['trigger'],
		version: 1,
		subtitle: '={{$parameter["event"]}}',
		description: 'Listen to Discord gateway events through one shared bot connection',
		defaults: {
			name: 'Discord Bot Trigger',
		},
		inputs: [],
		outputs: [NodeConnectionTypes.Main],
		credentials: [
			{
				name: 'discordBotApi',
				required: true,
			},
		],
		properties: triggerProperties,
	};

	async trigger(this: ITriggerFunctions): Promise<ITriggerResponse> {
		const eventName = this.getNodeParameter('event') as string;
		const definition = getEventDefinition(eventName);
		if (definition === undefined) {
			throw new NodeOperationError(this.getNode(), `Unknown Discord event "${eventName}"`);
		}
		const options = parseCredentials(await this.getCredentials('discordBotApi'));
		const settings = this.getNodeParameter('options', {}) as IDataObject;
		const rawFilters = this.getNodeParameter('filters', {}) as IDataObject;

		let filters: TriggerFilters;
		try {
			filters = parseFilters(rawFilters, definition.filters, settings.ignoreSelf !== false);
		} catch (error) {
			throw new NodeOperationError(this.getNode(), `Invalid content filter: ${describeError(error)}`, {
				description: 'Fix the regular expression in Filters → Content.',
			});
		}

		const itemOptions = {
			downloadAttachments: settings.downloadAttachments === true,
			includeRaw: settings.includeRaw === true,
		};

		const subscriber: Subscriber = {
			events: new Set([definition.name]),
			onEvent: (event, context) => {
				if (!matchesFilters(context, filters)) {
					return;
				}
				void buildTriggerItem(this.helpers, event, context, itemOptions).then(
					(item) => this.emit([[item]]),
					(error: unknown) =>
						this.saveFailedExecution(new NodeOperationError(this.getNode(), describeError(error))),
				);
			},
			onFatalError: (error) =>
				this.emitError(new NodeOperationError(this.getNode(), error.message, { description: error.hint })),
		};

		let unsubscribe: () => void;
		try {
			unsubscribe = await DiscordConnectionRegistry.global().subscribe(options, subscriber);
		} catch (error) {
			throw connectionNodeError(this.getNode(), error);
		}

		return {
			closeFunction: async () => unsubscribe(),
		};
	}
}
```

- [ ] **Step 6 : Créer le fichier codex `nodes/DiscordBotTrigger/DiscordBotTrigger.node.json`**

```json
{
	"node": "@justonemonkey/n8n-nodes-discord.discordBotTrigger",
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
				"url": "https://github.com/JustOMonkey/n8n-nodes-discord#discord-bot-trigger"
			}
		]
	}
}
```

- [ ] **Step 7 : Enregistrer le node dans `package.json`**

Remplacer `"nodes": []` par :

```json
		"nodes": [
			"dist/nodes/DiscordBotTrigger/DiscordBotTrigger.node.js"
		]
```

- [ ] **Step 8 : Vérifier que les tests passent**

Run : `npm test`
Attendu : PASS sur toute la suite (description : 6, output : 5, en plus des précédents).

- [ ] **Step 9 : Prettier, lint et build**

Run : `npx prettier --write nodes test/trigger && npm run lint && npm run build`
Attendu : lint sans erreur. Corriger les remarques des règles `n8n-nodes-base` (ponctuation des descriptions, casse, tri) sans changer les noms de paramètres, puisque `FILTER_FIELDS` et les tests en dépendent. Le build produit `dist/nodes/DiscordBotTrigger/DiscordBotTrigger.node.js` et `dist/nodes/DiscordBotTrigger/DiscordBotTrigger.node.json`.

- [ ] **Step 10 : Commit**

```bash
git add nodes package.json test/trigger
git commit -m "feat: add Discord Bot Trigger node covering every gateway event" -m "Co-Authored-By: Claude Opus 5.5 (1M context) <noreply@anthropic.com>"
```

---

### Task 11 : Documentation, vérification complète et test de bout en bout

**Files:**
- Modify: `README.md`, `CHANGELOG.md`

**Interfaces:**
- Consumes : tout ce qui précède.
- Produces : un README utilisateur (installation self-hosted, credential, trigger, format de sortie, limites) et un CHANGELOG `0.1.0`.

- [ ] **Step 1 : Remplacer `README.md`**

```markdown
# n8n-nodes-discord

Discord bot nodes for [n8n](https://n8n.io) built on [discord.js](https://discord.js.org) 14.27.0.
Every gateway event of a bot is available as a trigger, and all triggers of a bot token share
**one** gateway connection.

> **Self-hosted n8n only.** The package depends on discord.js, so it cannot be verified for n8n
> Cloud. Install it from **Settings → Community Nodes** with `@justonemonkey/n8n-nodes-discord`.
> Supported deployment: regular mode (one n8n process).

## Credentials

1. Create an application at <https://discord.com/developers/applications>, open **Bot**, then
   **Reset Token** and copy the token.
2. Invite the bot with the `bot` scope and the permissions your workflows need
   (View Channels, Read Message History; View Audit Log for audit log events).
3. In n8n, create a **Discord Bot API** credential and paste the token.
4. Privileged intents (Server Members, Presence, Message Content) must be enabled **both** in the
   credential and in the Developer Portal (**Bot → Privileged Gateway Intents**). If they differ,
   Discord refuses the connection and the workflow activation shows which one to fix.

The credential also sets the bot status shown at login and the message cache used to include the
previous version of edited or deleted messages.

## Discord Bot Trigger

Choose one of 95 events, grouped by category: messages, members, server, roles, channels, threads,
voice, stage, expressions, invites, scheduled events, AutoMod, monetization, bot connection status,
plus **Raw: Any Gateway Event** for any packet.

Derived events save filtering work: **Member: Role Added / Role Removed / Timed Out / Started
Boosting / Stopped Boosting / Nickname Changed**, **Voice: Member Joined / Left / Moved Channel**,
**Voice: Stream Started / Ended**, **Message: Bot Mentioned**, **Message: Direct Message Received**.

Filters adapt to the selected event: servers, channels (threads and categories included), users,
roles, bots, webhooks, system messages, DM or server only, content (contains, equals, starts with,
regular expression), mention of the bot, attachments, emojis, audit log action types, channel types,
connection statuses, gateway event types. Events caused by the bot itself are ignored by default.

### Output

Data follows the [Discord API format](https://discord.com/developers/docs) (snake_case):

| Field | Content |
|---|---|
| `event` | Event name, e.g. `messageUpdate` |
| `data` | Payload sent by Discord |
| `old` | Previous state for updates and deletions (`null` when it was not cached) |
| `changes` | Top-level fields that changed in an update |
| `partial` | `true` when the previous state was unknown |
| `guild_id`, `channel_id` | Where the event happened |
| `raw` | Unmodified gateway packet (option **Include Raw Packet**) |

## How the connection works

- One gateway session per bot token, shared by every trigger, whatever the credential used.
- The bot comes online when the first trigger activates and goes offline 30 seconds after the last
  one stops (saving a workflow does not reconnect it).
- Activate a workflow with **Bot: Connection Status Changed** to keep the bot online and be notified
  of reconnections and errors.

## Roadmap

Messages and interactions (buttons, selects, modals, Components V2, Send & Wait), slash commands,
full REST coverage and voice. See `docs/superpowers/specs/2026-10-01-discord-bot-nodes-design.md`.

## License

[MIT](LICENSE.md)
```

- [ ] **Step 2 : Remplacer `CHANGELOG.md`**

```markdown
# Changelog

## 0.1.0 — Unreleased

- Discord Bot API credential with privileged intents, initial presence and message cache settings.
- Shared gateway connection per bot token (discord.js 14.27.0).
- Discord Bot Trigger with 95 events, derived events, previous-state snapshots and filters.
```

- [ ] **Step 3 : Vérification complète**

Run : `npm test && npm run lint && npm run build`
Attendu : tous les tests passent, lint sans erreur, build OK. Noter le nombre de tests affiché par vitest dans le message de commit.

- [ ] **Step 4 : Commit**

```bash
git add README.md CHANGELOG.md
git commit -m "docs: document credential, trigger and shared connection" -m "Co-Authored-By: Claude Opus 5.5 (1M context) <noreply@anthropic.com>"
```

- [ ] **Step 5 : Test de bout en bout avec un vrai bot (manuel, avec l'utilisateur)**

Pré-requis fournis par l'utilisateur : un bot de test sur un serveur de test, invité avec les permissions View Channels, Read Message History et View Audit Log, et les intents Server Members et Message Content activés dans le portail.

1. `npm run dev`, ouvrir n8n (http://localhost:5678), créer le credential **Discord Bot API** et cliquer sur **Test** → succès.
2. Workflow A : trigger **Message: Created** + filtre **Must Mention Bot**, puis activer. Workflow B : **Member: Role Added**, activer. Workflow C : **Bot: Connection Status Changed**, activer.
3. Dans les logs n8n : **un seul** `Discord gateway connection ready` pour les trois workflows.
4. Envoyer un message mentionnant le bot → une exécution de A. Un message sans mention → aucune exécution.
5. Ajouter un rôle à un membre → une exécution de B, avec `data.role_id`.
6. Passer A sur **Message: Updated** et éditer un message envoyé après l'activation → `old.content` contient l'ancien texte et `changes` contient `content`.
7. Sauvegarder A deux fois de suite → aucun nouveau `Discord gateway connection ready` dans les logs.
8. Cocher **Presence Intent** dans le credential sans l'activer dans le portail, puis réactiver A → l'activation échoue avec « A privileged intent ticked in the credential is not enabled for this bot (close code 4014) » et l'indice vers le portail. B et C, qui utilisent le même credential, reçoivent « The Discord credential settings changed », sont réactivés par n8n et échouent de la même façon. Décocher ensuite : les trois workflows se réactivent et le bot se reconnecte une seule fois.
9. Mettre un faux token → l'activation échoue avec « Discord rejected the bot token (close code 4004) ». Remettre le bon token.
10. Désactiver les trois workflows → `Discord gateway connection closed` environ 30 s plus tard.

Consigner tout écart dans une issue ou dans la tâche suivante, avant de considérer la Phase 1 terminée.

---

## Couverture de la spec (Phase 1)

| Exigence de la spec | Tâche |
|---|---|
| §2.1 / §3.1 : `strict: false`, discord.js épinglé, exemples supprimés | Task 1 |
| §3.2 : credential (token, intents privilégiés, présence initiale, cache, test `/users/@me`) | Task 1 |
| §4.1 : registre `globalThis[Symbol.for(...)]`, clé sha256, warning si réglages divergents | Task 1 (clé, empreinte), Task 9 |
| §4.2 : client créé tout de suite, login à la demande, attente `ready` 30 s, grâce 30 s, baux, inactivité 60 s, présence réappliquée | Task 8 |
| §4.3 : intents non-privilégiés toujours actifs, cache discord.js réduit, `EntityStore` LRU + TTL | Task 1 (intents), Task 3, Task 8 (cache) |
| §4.4 : dispatch raw-first, `old` / `changes` / `partial`, `old` sur les suppressions, listes d'emojis / stickers / sons, cycle de vie des serveurs, événements dérivés, statut de connexion, événement brut | Tasks 4, 5, 6, 8 |
| §4.5 : routage des interactions | Hors Phase 1 (Phase 2) : `INTERACTION_CREATE` reste disponible via l'événement brut |
| §4.6 : listener `error` toujours actif, codes fatals à l'activation et en cours d'exécution, isolation des abonnés, budget IDENTIFY | Task 8 |
| §5 : Discord Bot Trigger (95 événements, filtres par événement, options, format de sortie) | Tasks 2, 7, 10 |
| §8 : arborescence `shared/connection`, `shared/events` | Tasks 1 à 9 |
| §11 : vitest, fixtures de paquets, faux client, lint/build, test E2E manuel | Toutes ; E2E en Task 11 |
| §12 Phase 1 « Terminé quand » | Task 11, étape 5 (points 3, 8, 9) |

Les ajustements par rapport à la spec initiale (EntityStore d'objets bruts, résultats des spikes S1 à S3) sont déjà reportés dans la spec, §4.3, §4.4 et §10.
