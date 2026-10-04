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
		client.emitPacket(
			packet('MESSAGE_CREATE', {
				id: 'm1',
				channel_id: 'c1',
				guild_id: 'g1',
				content: 'hi',
				author: { id: 'u1' },
			}),
		);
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
		client.emitPacket(
			packet('MESSAGE_CREATE', {
				id: 'm1',
				channel_id: 'c1',
				guild_id: 'g1',
				author: { id: 'u1' },
			}),
		);
		expect(healthy.received).toHaveLength(1);
		expect(logger.error).toHaveBeenCalled();
	});

	it('emits connection events and tracks reconnections', async () => {
		const { client, connection } = setup();
		const status = recorder(['botReconnecting', 'botDisconnected', 'botError', 'botResumed']);
		const pending = connection.subscribe(status);
		client.emitReady();
		await pending;
		client.emitStatus({ status: 'reconnecting', shardId: 0 });
		expect(connection.getState()).toBe('reconnecting');
		client.emitStatus({ status: 'resumed', shardId: 0 });
		expect(connection.getState()).toBe('ready');
		client.emitStatus({ status: 'disconnected', code: 1006, shardId: 0 });
		client.emitStatus({ status: 'error', message: 'boom', shardId: 0 });
		client.emitStatus({ status: 'warning', message: 'careful' });
		expect(status.received.map((event) => event.name)).toEqual([
			'botReconnecting',
			'botDisconnected',
			'botError',
		]);
		expect(status.received[0].data).toEqual({ status: 'reconnecting', shard_id: 0 });
		expect(status.received[1].data).toEqual({ status: 'disconnected', code: 1006, shard_id: 0 });
	});

	it('emits the invalid session event before the fatal error', async () => {
		const { client, connection } = setup();
		const status = recorder(['botInvalidSession']);
		const pending = connection.subscribe(status);
		client.emitReady();
		await pending;
		client.emitStatus({ status: 'invalidated' });
		expect(status.received.map((event) => event.name)).toEqual(['botInvalidSession']);
		expect(status.fatal.map((error) => error.code)).toEqual(['invalidated']);
	});

	it('tells a Bot Ready trigger once when it becomes active, even on a connection already up', async () => {
		const { client, connection } = setup();
		const first = recorder(['botReady']);
		const pending = connection.subscribe(first);
		client.emitPacket(readyPacket(['g1']));
		client.emitReady();
		await pending;
		expect(first.received).toEqual([]);
		vi.advanceTimersByTime(0);
		expect(first.received.map((event) => event.name)).toEqual(['botReady']);
		expect(first.received[0].data).toEqual({ status: 'ready' });

		const second = recorder(['botReady']);
		await connection.subscribe(second);
		vi.advanceTimersByTime(0);
		expect(second.received.map((event) => event.name)).toEqual(['botReady']);
		expect(first.received).toHaveLength(1);
	});

	it('gives a later READY and RESUMED packet to Bot Ready and Bot Resumed triggers', async () => {
		const { client, connection } = setup();
		const triggers = recorder(['botReady', 'botResumed']);
		const pending = connection.subscribe(triggers);
		client.emitReady();
		await pending;
		vi.advanceTimersByTime(0);
		client.emitPacket(readyPacket(['g1']));
		client.emitPacket(packet('RESUMED', {}));
		expect(triggers.received.map((event) => event.name)).toEqual([
			'botReady',
			'botReady',
			'botResumed',
		]);
		expect(triggers.received[1].gatewayType).toBe('READY');
	});

	it('does not announce Ready to a trigger that left before the announcement', async () => {
		const { client, connection } = setup();
		const trigger = recorder(['botReady']);
		const pending = connection.subscribe(trigger);
		client.emitReady();
		const unsubscribe = await pending;
		unsubscribe();
		vi.advanceTimersByTime(0);
		expect(trigger.received).toEqual([]);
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
		await expect(connection.subscribe(recorder(['messageCreate']))).rejects.toMatchObject({
			code: 'destroyed',
		});
	});
});
