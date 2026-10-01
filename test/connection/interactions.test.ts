import { describe, expect, it, vi } from 'vitest';
import { DiscordConnection, type Subscriber } from '../../shared/connection/DiscordConnection';
import { parseCredentials } from '../../shared/connection/options';
import { DiscordConnectionRegistry } from '../../shared/connection/registry';
import type { NormalizedEvent } from '../../shared/events/types';
import type { InteractionClaim, InteractionDelivery } from '../../shared/interactions/router';
import { RANKS } from '../../shared/interactions/rules';
import { FakeGatewayClient } from '../helpers/fakeClient';
import { FakeRest } from '../helpers/fakeRest';
import { buttonInteraction, CODE, interactionPacket } from '../helpers/interactions';

function owner(delivered: InteractionDelivery[]): InteractionClaim {
	return {
		testMode: false,
		inScope: () => true,
		match: () => ({ output: 0, rank: RANKS.fallback, params: {}, ack: 'default' }),
		allowed: () => true,
		ackFor: () => ({ type: 'deferUpdate' }),
		deliver: (delivery) => {
			delivered.push(delivery);
		},
	};
}

function subscriber(
	events: string[],
	received: NormalizedEvent[],
	interactions?: InteractionClaim,
): Subscriber {
	return {
		events: new Set(events),
		onEvent: (event) => {
			received.push(event);
		},
		onFatalError: () => undefined,
		...(interactions ? { interactions } : {}),
	};
}

const logger = () => ({ debug: vi.fn(), info: vi.fn(), warn: vi.fn(), error: vi.fn() });

describe('interaction dispatch', () => {
	it('delivers an interaction to its owner only and keeps raw broadcasting', async () => {
		const rest = new FakeRest();
		const client = new FakeGatewayClient(rest as never);
		const connection = new DiscordConnection(parseCredentials({ botToken: 'token' }), vi.fn(), {
			createClient: () => client,
			logger: logger(),
		});
		const delivered: InteractionDelivery[] = [];
		const plain: NormalizedEvent[] = [];
		const raw: NormalizedEvent[] = [];
		const pending = Promise.all([
			connection.subscribe(subscriber(['buttonClick'], [], owner(delivered))),
			connection.subscribe(subscriber(['buttonClick'], plain)),
			connection.subscribe(subscriber(['raw'], raw)),
		]);
		client.emitReady();
		await pending;
		client.emitPacket(interactionPacket(buttonInteraction('vote:yes')));
		await vi.waitFor(() => expect(delivered).toHaveLength(1));
		expect(plain).toEqual([]);
		expect(raw.map((event) => event.gatewayType)).toEqual(['INTERACTION_CREATE']);
		expect(connection.interactions.get('i1')?.ack).toBe('deferred_update');
		expect(rest.calls.map((call) => call.route)).toEqual([`/interactions/i1/${CODE}/callback`]);
		await connection.close();
	});

	it('exposes the interaction store of a token through the registry', async () => {
		const client = new FakeGatewayClient(new FakeRest() as never);
		const registry = new DiscordConnectionRegistry({
			createClient: () => client,
			logger: logger(),
		});
		const options = parseCredentials({ botToken: 'token' });
		expect(registry.interactionStore(options)).toBeUndefined();
		const delivered: InteractionDelivery[] = [];
		const pending = registry.subscribe(options, subscriber(['buttonClick'], [], owner(delivered)));
		client.emitReady();
		await pending;
		client.emitPacket(interactionPacket(buttonInteraction('vote:yes')));
		await vi.waitFor(() => expect(delivered).toHaveLength(1));
		expect(registry.interactionStore(options)?.get('i1')?.token).toBe(CODE);
		expect(registry.interactionStore(parseCredentials({ botToken: 'other' }))).toBeUndefined();
		await registry.closeAll();
	});
});
