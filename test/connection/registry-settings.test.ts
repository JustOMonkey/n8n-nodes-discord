import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { Subscriber } from '../../shared/connection/DiscordConnection';
import type { DiscordConnectionError } from '../../shared/connection/errors';
import { parseCredentials } from '../../shared/connection/options';
import { DiscordConnectionRegistry } from '../../shared/connection/registry';
import { FakeGatewayClient } from '../helpers/fakeClient';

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

function recorder(): Subscriber & { fatal: DiscordConnectionError[] } {
	const fatal: DiscordConnectionError[] = [];
	return {
		events: new Set(['messageCreate']),
		fatal,
		onEvent: () => undefined,
		onFatalError: (error) => fatal.push(error),
	};
}

async function subscribeReady(
	registry: DiscordConnectionRegistry,
	clients: FakeGatewayClient[],
	raw: Record<string, string | boolean>,
	credentialId: string,
	subscriber: Subscriber = recorder(),
) {
	const pending = registry.subscribe(parseCredentials(raw, credentialId), subscriber);
	clients[clients.length - 1].emitReady();
	return await pending;
}

beforeEach(() => {
	vi.useFakeTimers();
});

afterEach(() => {
	vi.useRealTimers();
});

describe('DiscordConnectionRegistry: edited credentials', () => {
	it('reconnects with the new settings when the same credential changed', async () => {
		const { registry, clients } = setup();
		const other = recorder();
		await subscribeReady(registry, clients, { botToken: 't' }, 'cred-1', other);
		await subscribeReady(
			registry,
			clients,
			{ botToken: 't', intentMessageContent: true },
			'cred-1',
		);
		expect(clients).toHaveLength(2);
		expect(clients[0].destroyCalls).toBe(1);
		expect(other.fatal.map((error) => error.code)).toEqual(['settings-changed']);
		expect(registry.connectionCount).toBe(1);
	});

	it('keeps the first settings when two different credentials share a token', async () => {
		const { registry, clients, logger } = setup();
		await subscribeReady(registry, clients, { botToken: 't' }, 'cred-1');
		await registry.subscribe(
			parseCredentials({ botToken: 't', intentGuildMembers: true }, 'cred-2'),
			recorder(),
		);
		expect(clients).toHaveLength(1);
		expect(logger.warn).toHaveBeenCalledTimes(1);
	});

	it('warns again about a shared token once the connection was replaced', async () => {
		const { registry, clients, logger } = setup();
		await subscribeReady(registry, clients, { botToken: 't' }, 'cred-1');
		await registry.subscribe(
			parseCredentials({ botToken: 't', intentGuildMembers: true }, 'cred-2'),
			recorder(),
		);
		await subscribeReady(
			registry,
			clients,
			{ botToken: 't', intentMessageContent: true },
			'cred-1',
		);
		await registry.subscribe(
			parseCredentials({ botToken: 't', intentGuildMembers: true }, 'cred-2'),
			recorder(),
		);
		expect(logger.warn).toHaveBeenCalledTimes(2);
	});
});
