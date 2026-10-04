import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { DiscordConnection, type Subscriber } from '../../shared/connection/DiscordConnection';
import { DiscordConnectionError } from '../../shared/connection/errors';
import { parseCredentials } from '../../shared/connection/options';
import type { NormalizedEvent } from '../../shared/events/types';
import { FakeGatewayClient } from '../helpers/fakeClient';
import { guildCreatePacket, packet, readyPacket } from '../helpers/packets';

function recorder(events: string[]) {
	const received: NormalizedEvent[] = [];
	const fatal: DiscordConnectionError[] = [];
	const subscriber: Subscriber = {
		events: new Set(events),
		onEvent: (event) => received.push(event),
		onFatalError: (error) => fatal.push(error),
	};
	return { subscriber, received, fatal };
}

function setup(credentials: Record<string, boolean> = {}) {
	const client = new FakeGatewayClient();
	const logger = { debug: vi.fn(), info: vi.fn(), warn: vi.fn(), error: vi.fn() };
	const connection = new DiscordConnection(
		parseCredentials({ botToken: 'token', ...credentials }),
		() => undefined,
		{ createClient: () => client, logger },
	);
	return { client, connection };
}

async function connected(credentials: Record<string, boolean> = {}) {
	const context = setup(credentials);
	const pending = context.connection.subscribe(recorder(['guildCreate']).subscriber);
	context.client.emitReady();
	await pending;
	return context;
}

beforeEach(() => {
	vi.useFakeTimers();
});

afterEach(() => {
	vi.useRealTimers();
});

describe('DiscordConnection: member hydration', () => {
	it('requests the full member list of each guild when the Server Members intent is on', async () => {
		const { client } = await connected({ intentGuildMembers: true });
		client.emitPacket(readyPacket(['g1']), 2);
		client.emitPacket(guildCreatePacket('g1', { member_count: 40 }), 2);
		expect(client.memberRequests).toEqual([{ shardId: 2, guildId: 'g1', nonce: 'n8n-hydrate-g1' }]);
	});

	it('does not request members without the Server Members intent', async () => {
		const { client } = await connected();
		client.emitPacket(readyPacket(['g1']));
		client.emitPacket(guildCreatePacket('g1', { member_count: 40 }));
		expect(client.memberRequests).toEqual([]);
	});

	it('does not request members when GUILD_CREATE already lists all of them', async () => {
		const { client } = await connected({ intentGuildMembers: true });
		client.emitPacket(readyPacket(['g1']));
		client.emitPacket(guildCreatePacket('g1', { member_count: 1 }));
		client.emitPacket(packet('GUILD_CREATE', { id: 'g2', unavailable: true }));
		expect(client.memberRequests).toEqual([]);
	});
});

describe('DiscordConnection: activation', () => {
	it('does not deliver events to a trigger before its activation finished', async () => {
		const { client, connection } = setup();
		const status = recorder(['botReconnecting', 'botReady']);
		const pending = connection.subscribe(status.subscriber);
		client.emitStatus({ status: 'reconnecting', shardId: 0 });
		client.emitReady();
		await pending;
		expect(status.received).toEqual([]);
		client.emitStatus({ status: 'reconnecting', shardId: 0 });
		expect(status.received.map((event) => event.name)).toEqual(['botReconnecting']);
	});

	it('retires a connection by notifying its active triggers', async () => {
		const { client, connection } = setup();
		const active = recorder(['guildCreate']);
		const pending = connection.subscribe(active.subscriber);
		client.emitReady();
		await pending;
		connection.retire(new DiscordConnectionError('changed', 'settings-changed', 'hint'));
		expect(active.fatal.map((error) => error.code)).toEqual(['settings-changed']);
		expect(connection.isUsable()).toBe(false);
		expect(client.destroyCalls).toBe(1);
	});
});
