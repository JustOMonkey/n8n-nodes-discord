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
const closers: Array<() => Promise<void>> = [];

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
	// Releases the command claims of the triggers a test activated.
	for (const close of closers.splice(0)) {
		await close();
	}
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
	const response = await activation;
	if (response.closeFunction) {
		closers.push(response.closeFunction);
	}
	return { ...trigger, response };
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

	it('does not delete the command when a test run or another active trigger shares it', async () => {
		const active = await activate({ ...PING, commandDeleteOnDeactivate: true });
		const test = await activate({ ...PING, commandDeleteOnDeactivate: true }, 'manual');
		await test.response.closeFunction?.();
		expect(rest.calls.some((call) => call.method === 'DELETE')).toBe(false);
		const twin = await activate({ ...PING, commandDeleteOnDeactivate: true });
		await twin.response.closeFunction?.();
		expect(rest.calls.some((call) => call.method === 'DELETE')).toBe(false);
		await active.response.closeFunction?.();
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

	it('registers and routes subcommands built in Advanced Mode', async () => {
		const { emitted } = await activate({
			event: 'slashCommand',
			commandMode: 'register',
			commandName: 'config',
			commandDescription: 'Edit the config',
			commandOptionsMode: 'ui',
			commandAdvancedMode: true,
			commandEntries: {
				entry: [
					{
						entryType: 'group',
						name: 'user',
						description: 'User settings',
						subcommands: { subcommand: [{ name: 'reset', description: 'Reset' }] },
					},
				],
			},
			routing: 'rules',
			'rules.rule': [{ outputName: 'Reset', operator: 'equals', value: 'config user reset', ack: 'default' }],
		});
		expect(posts()[0].body).toMatchObject({
			options: [{ type: 2, name: 'user', options: [{ type: 1, name: 'reset' }] }],
		});
		client.emitPacket(
			interactionPacket(
				slashInteraction('config', [{ type: 2, name: 'user', options: [{ type: 1, name: 'reset' }] }]),
			),
		);
		await vi.waitFor(() => expect(emitted).toHaveLength(1));
		expect(emitted[0][0][0].json).toMatchObject({ command: { path: 'config user reset' } });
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

	it('still answers an autocomplete whose path no rule matches', async () => {
		const { emitted } = await activate(CONFIG);
		client.emitPacket(
			interactionPacket(
				autocompleteInteraction('config', [
					{ type: 1, name: 'get', options: [{ type: 3, name: 'key', value: 'x', focused: true }] },
				]),
			),
		);
		await vi.waitFor(() =>
			expect(rest.calls.find((call) => call.route === callback('i1'))?.body).toEqual({
				type: 8,
				data: { choices: [] },
			}),
		);
		expect(emitted).toHaveLength(0);
	});

	it('does not start the workflow when the static autocomplete answer is refused', async () => {
		rest.respond('POST', callback('i1'), new Error('Unknown interaction'));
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
		await new Promise((resolve) => setTimeout(resolve, 20));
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
