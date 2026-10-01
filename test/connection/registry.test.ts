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
		await registry.subscribe(
			parseCredentials({ botToken: 'same', intentGuildMembers: true }),
			subscriber(),
		);
		await registry.subscribe(
			parseCredentials({ botToken: 'same', intentGuildMembers: true }),
			subscriber(),
		);
		expect(logger.warn).toHaveBeenCalledTimes(1);
	});

	it('rejects a credential without token', async () => {
		const { registry } = setup();
		await expect(registry.subscribe(parseCredentials({}), subscriber())).rejects.toMatchObject({
			code: 'token-missing',
		});
		await expect(
			registry.withRest(parseCredentials({}), async () => undefined),
		).rejects.toMatchObject({ code: 'token-missing' });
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
		const rest = await registry.withRest(
			parseCredentials({ botToken: 't' }),
			async (shared) => shared,
		);
		expect(rest).toBe(clients[0].rest);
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
