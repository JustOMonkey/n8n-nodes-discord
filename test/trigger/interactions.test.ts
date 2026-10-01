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
	it('tells Send and Wait where n8n waits for answers', async () => {
		vi.stubEnv('WEBHOOK_URL', '');
		vi.stubEnv('N8N_ENDPOINT_WEBHOOK_WAIT', '');
		await activate({ event: 'messageCreate' });
		const registry = Reflect.get(globalThis, REGISTRY_KEY) as DiscordConnectionRegistry;
		expect(registry.waits.waitingBaseUrl()).toBe('http://localhost:5678/webhook-waiting');
		vi.unstubAllEnvs();
	});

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
				{
					outputName: 'Ticket',
					operator: 'template',
					value: 'ticket:{action}:{id}',
					ack: 'default',
				},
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
