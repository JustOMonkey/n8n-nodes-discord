import type { INodeExecutionData, ITriggerFunctions } from 'n8n-workflow';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { DiscordBotTrigger } from '../../nodes/DiscordBotTrigger/DiscordBotTrigger.node';
import { DiscordConnectionRegistry } from '../../shared/connection/registry';
import { FakeGatewayClient } from '../helpers/fakeClient';
import { packet, readyPacket } from '../helpers/packets';

const REGISTRY_KEY = Symbol.for('n8n-nodes-discord.registry');

function fakeTriggerContext(parameters: Record<string, unknown>) {
	const emitted: INodeExecutionData[][][] = [];
	const state = { armed: false };
	const context = {
		getNodeParameter: (name: string, fallback?: unknown) => parameters[name] ?? fallback,
		getCredentials: async () => ({ botToken: 'token' }),
		getInstanceBaseUrl: () => 'http://localhost:5678/',
		getNode: () => ({
			id: 'node-1',
			name: 'Discord Bot Trigger',
			type: '@justonemonkey/n8n-nodes-discord.discordBotTrigger',
			typeVersion: 1,
			position: [0, 0],
			parameters: {},
			credentials: { discordBotApi: { id: 'cred-1', name: 'Bot' } },
		}),
		helpers: { httpRequest: vi.fn(), prepareBinaryData: vi.fn() },
		// n8n's manual mode throws until the trigger has been activated and emit replaced.
		emit: vi.fn((data: INodeExecutionData[][]) => {
			if (!state.armed) {
				throw new Error('Overwrite TriggerContext.emit function');
			}
			emitted.push(data);
		}),
		emitError: vi.fn(),
		saveFailedExecution: vi.fn(),
	};
	return { context: context as unknown as ITriggerFunctions, emitted, state, raw: context };
}

let client: FakeGatewayClient;

beforeEach(() => {
	client = new FakeGatewayClient();
	Reflect.set(
		globalThis,
		REGISTRY_KEY,
		new DiscordConnectionRegistry({ createClient: () => client }),
	);
});

afterEach(() => {
	Reflect.deleteProperty(globalThis, REGISTRY_KEY);
});

const message = (id: string) =>
	packet('MESSAGE_CREATE', {
		id,
		channel_id: 'c1',
		guild_id: 'g1',
		content: 'hi',
		author: { id: 'u1' },
	});

describe('DiscordBotTrigger.trigger', () => {
	it('emits matching events once activated and stops after closeFunction', async () => {
		const { context, emitted, state } = fakeTriggerContext({ event: 'messageCreate' });
		const activation = new DiscordBotTrigger().trigger.call(context);
		await vi.waitFor(() => expect(client.loginCalls).toBe(1));
		client.emitStatus({ status: 'ready', shardId: 0 });
		client.emitReady();
		const response = await activation;
		state.armed = true;
		client.emitPacket(readyPacket([]));
		client.emitPacket(message('m1'));
		await vi.waitFor(() => expect(emitted).toHaveLength(1));
		expect(emitted[0][0][0].json).toMatchObject({ event: 'messageCreate', data: { id: 'm1' } });

		await response.closeFunction?.();
		client.emitPacket(message('m2'));
		await new Promise((resolve) => setImmediate(resolve));
		expect(emitted).toHaveLength(1);
	});

	it('does not leak an emit failure as an unhandled rejection', async () => {
		const { context, raw } = fakeTriggerContext({ event: 'messageCreate' });
		const activation = new DiscordBotTrigger().trigger.call(context);
		await vi.waitFor(() => expect(client.loginCalls).toBe(1));
		client.emitReady();
		await activation;
		client.emitPacket(readyPacket([]));
		client.emitPacket(message('m1'));
		await vi.waitFor(() => expect(raw.emit).toHaveBeenCalledTimes(1));
		await new Promise((resolve) => setImmediate(resolve));
		expect(raw.saveFailedExecution).toHaveBeenCalledTimes(1);
	});
});
