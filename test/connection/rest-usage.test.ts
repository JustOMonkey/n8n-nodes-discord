import type { REST } from 'discord.js';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { parseCredentials } from '../../shared/connection/options';
import { DiscordConnectionRegistry } from '../../shared/connection/registry';
import { FakeGatewayClient } from '../helpers/fakeClient';
import { FakeRest } from '../helpers/fakeRest';
import { SendAndWaitState } from '../../shared/sendAndWait/state';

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

describe('registry.holdGateway', () => {
	it('keeps the gateway connected until the hold is released', async () => {
		const { registry, clients } = setup();
		expect(registry.waits).toBeInstanceOf(SendAndWaitState);
		const holding = registry.holdGateway(options, 'k');
		await vi.waitFor(() => expect(clients[0].loginCalls).toBe(1));
		clients[0].emitReady();
		await holding;
		await vi.advanceTimersByTimeAsync(120_000);
		expect(clients[0].destroyCalls).toBe(0);
		registry.waits.release('k');
		await vi.advanceTimersByTimeAsync(60_000);
		expect(clients[0].destroyCalls).toBe(1);
	});
});
