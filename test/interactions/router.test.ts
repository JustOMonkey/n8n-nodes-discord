import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { FilterContext } from '../../shared/events/context';
import type { JsonObject } from '../../shared/events/json';
import type { NormalizedEvent } from '../../shared/events/types';
import {
	InteractionRouter,
	type AckPlan,
	type InteractionClaim,
	type InteractionDelivery,
} from '../../shared/interactions/router';
import { buildRouteTable, matchRoute, type RuleInput } from '../../shared/interactions/rules';
import { InteractionStateStore } from '../../shared/interactions/store';
import { FakeRest } from '../helpers/fakeRest';
import { buttonInteraction, CODE, modalInteraction } from '../helpers/interactions';

const CONTEXT: FilterContext = {
	gatewayType: 'INTERACTION_CREATE',
	guildId: 'g1',
	channelIds: ['c1'],
	userId: 'u1',
	roleIds: ['r1'],
	isBot: false,
	isWebhook: false,
	isSystem: false,
	isSelf: false,
	isDm: false,
	attachmentCount: 0,
	mentionsBot: false,
};
const CALLBACK = `/interactions/i1/${CODE}/callback`;

function event(interaction: JsonObject, name = 'buttonClick'): NormalizedEvent {
	return { name, gatewayType: 'INTERACTION_CREATE', data: interaction, source: interaction };
}

interface ClaimOptions {
	rules?: RuleInput[];
	testMode?: boolean;
	inScope?: boolean;
	allowed?: boolean;
	notAllowedReply?: string;
	ack?: AckPlan;
}

function claim(options: ClaimOptions = {}) {
	const delivered: InteractionDelivery[] = [];
	const table = options.rules
		? buildRouteTable('rules', options.rules, false)
		: buildRouteTable('single', [], false);
	const value: InteractionClaim = {
		testMode: options.testMode ?? false,
		inScope: () => options.inScope ?? true,
		match: (customId) => matchRoute(table, customId),
		allowed: () => options.allowed ?? true,
		notAllowedReply: options.notAllowedReply,
		ackFor: () => options.ack ?? { type: 'deferUpdate' },
		deliver: (delivery) => {
			delivered.push(delivery);
		},
	};
	return { value, delivered };
}

const rule = (operator: RuleInput['operator'], value: string): RuleInput => ({
	name: '',
	operator,
	value,
	ack: 'default',
});

function setup() {
	const rest = new FakeRest();
	const store = new InteractionStateStore();
	const logger = { debug: vi.fn(), info: vi.fn(), warn: vi.fn(), error: vi.fn() };
	const reserved = vi.fn(async () => undefined);
	const router = new InteractionRouter(rest as never, store, logger, reserved);
	return { rest, store, logger, reserved, router };
}

describe('InteractionRouter election', () => {
	it('gives the interaction to the most specific rule only', async () => {
		const { router, rest } = setup();
		const broad = claim({ rules: [rule('startsWith', 'vote:')] });
		const exact = claim({ rules: [rule('equals', 'vote:yes')] });
		await router.route(event(buttonInteraction('vote:yes')), CONTEXT, [
			{ id: 1, claim: broad.value },
			{ id: 2, claim: exact.value },
		]);
		expect(broad.delivered).toHaveLength(0);
		expect(exact.delivered).toMatchObject([{ output: 0, ack: 'deferred_update', params: {} }]);
		expect(rest.calls).toEqual([{ method: 'POST', route: CALLBACK, body: { type: 6 } }]);
	});

	it('lets a test listener win over production (Review Focus 5)', async () => {
		const { router } = setup();
		const production = claim({ rules: [rule('equals', 'vote:yes')] });
		const test = claim({ testMode: true });
		await router.route(event(buttonInteraction('vote:yes')), CONTEXT, [
			{ id: 1, claim: production.value },
			{ id: 2, claim: test.value },
		]);
		expect(test.delivered).toHaveLength(1);
		expect(production.delivered).toHaveLength(0);
	});

	it('keeps the first registered trigger on a tie and warns once', async () => {
		const { router, logger } = setup();
		const first = claim();
		const second = claim();
		const candidates = [
			{ id: 1, claim: first.value },
			{ id: 2, claim: second.value },
		];
		await router.route(event(buttonInteraction('a')), CONTEXT, candidates);
		await router.route(event(buttonInteraction('b', { id: 'i2' })), CONTEXT, candidates);
		expect(first.delivered).toHaveLength(2);
		expect(second.delivered).toHaveLength(0);
		expect(logger.warn).toHaveBeenCalledTimes(1);
	});

	it('ignores interactions nobody claims', async () => {
		const { router, rest, logger } = setup();
		const outside = claim({ inScope: false });
		const other = claim({ rules: [rule('equals', 'other')] });
		await router.route(event(buttonInteraction('vote:yes')), CONTEXT, [
			{ id: 1, claim: outside.value },
			{ id: 2, claim: other.value },
		]);
		expect(rest.calls).toEqual([]);
		expect(logger.debug).toHaveBeenCalled();
	});

	it('hands Send and Wait custom IDs to the reserved handler', async () => {
		const { router, reserved, rest } = setup();
		const any = claim();
		const interaction = buttonInteraction('n8nw:abc');
		await router.route(event(interaction), CONTEXT, [{ id: 1, claim: any.value }]);
		expect(reserved).toHaveBeenCalledWith(interaction, 'n8nw:abc');
		expect(any.delivered).toHaveLength(0);
		expect(rest.calls).toEqual([]);
	});

	it('lets later answers wait for the acknowledgement being sent (final review)', async () => {
		const { router, rest, store } = setup();
		let finish: () => void = () => undefined;
		rest.respond(
			'POST',
			/\/callback$/,
			() =>
				new Promise((resolve) => {
					finish = () => resolve({});
				}),
		);
		const owner = claim();
		const routing = router.route(event(buttonInteraction('x')), CONTEXT, [
			{ id: 1, claim: owner.value },
		]);
		await vi.waitFor(() => expect(rest.calls).toHaveLength(1));
		let settled = false;
		const waiting = store.settled('i1').then(() => {
			settled = true;
		});
		await new Promise((resolve) => setImmediate(resolve));
		expect(settled).toBe(false);
		finish();
		await routing;
		await waiting;
		expect(settled).toBe(true);
	});
});

describe('InteractionRouter acknowledgements', () => {
	beforeEach(() => {
		vi.useFakeTimers();
	});

	afterEach(() => {
		vi.useRealTimers();
	});

	it('answers refused users privately, or not at all', async () => {
		const { router, rest } = setup();
		const refused = claim({ allowed: false, notAllowedReply: 'Staff only' });
		await router.route(event(buttonInteraction('x')), CONTEXT, [{ id: 1, claim: refused.value }]);
		expect(refused.delivered).toHaveLength(0);
		expect(rest.calls).toEqual([
			{
				method: 'POST',
				route: CALLBACK,
				body: {
					type: 4,
					data: { content: 'Staff only', allowed_mentions: { parse: [] }, flags: 64 },
				},
			},
		]);
		const silent = claim({ allowed: false });
		await router.route(event(buttonInteraction('x', { id: 'i2' })), CONTEXT, [
			{ id: 1, claim: silent.value },
		]);
		expect(rest.calls).toHaveLength(1);
	});

	it('defers a reply when a modal has no message to update', async () => {
		const { router, rest } = setup();
		const owner = claim();
		const modal = modalInteraction('form', [], { message: undefined });
		await router.route(event(modal, 'modalSubmit'), CONTEXT, [{ id: 1, claim: owner.value }]);
		expect(rest.calls[0].body).toEqual({ type: 5, data: { flags: 64 } });
		expect(owner.delivered[0].ack).toBe('deferred_reply');
	});

	it('replies with a built message and its files', async () => {
		const { router, rest } = setup();
		const file = { name: 'a.txt', data: Buffer.from('a') };
		const owner = claim({
			ack: {
				type: 'reply',
				ephemeral: false,
				message: { body: { content: 'Thanks' }, files: [file] },
			},
		});
		await router.route(event(buttonInteraction('x')), CONTEXT, [{ id: 1, claim: owner.value }]);
		expect(rest.calls[0]).toMatchObject({
			body: { type: 4, data: { content: 'Thanks' } },
			files: [file],
		});
		expect(owner.delivered[0].ack).toBe('replied');
	});

	it('shows a modal, but never in answer to a modal', async () => {
		const { router, rest } = setup();
		const modal = { title: 'T', custom_id: 'm', components: [] };
		const owner = claim({ ack: { type: 'modal', modal } });
		await router.route(event(buttonInteraction('x')), CONTEXT, [{ id: 1, claim: owner.value }]);
		expect(rest.calls[0].body).toEqual({ type: 9, data: modal });
		const submitted = modalInteraction('form', [], { id: 'i2' });
		await router.route(event(submitted, 'modalSubmit'), CONTEXT, [{ id: 1, claim: owner.value }]);
		expect(rest.calls[1].body).toEqual({ type: 5, data: { flags: 64 } });
	});

	it('defers automatically when the workflow has not answered in time (Review Focus 3)', async () => {
		const { router, rest, store } = setup();
		const owner = claim({ ack: { type: 'workflow', afterMs: 2500, then: 'deferUpdate' } });
		await router.route(event(buttonInteraction('x')), CONTEXT, [{ id: 1, claim: owner.value }]);
		expect(owner.delivered[0].ack).toBe('pending');
		await vi.advanceTimersByTimeAsync(2499);
		expect(rest.calls).toEqual([]);
		await vi.advanceTimersByTimeAsync(1);
		expect(rest.calls).toEqual([{ method: 'POST', route: CALLBACK, body: { type: 6 } }]);
		expect(store.get('i1')?.ack).toBe('deferred_update');

		await router.route(event(buttonInteraction('x', { id: 'i2' })), CONTEXT, [
			{ id: 1, claim: owner.value },
		]);
		expect(store.tryAcknowledge('i2', 'replied')).toBe(true);
		await vi.advanceTimersByTimeAsync(2500);
		expect(rest.calls).toHaveLength(1);
	});

	it('reports a refused acknowledgement as failed', async () => {
		const { router, rest, logger } = setup();
		rest.respond('POST', /\/callback$/, new Error('Unknown interaction'));
		const owner = claim();
		await router.route(event(buttonInteraction('x')), CONTEXT, [{ id: 1, claim: owner.value }]);
		expect(owner.delivered[0].ack).toBe('failed');
		expect(logger.warn).toHaveBeenCalled();
	});
});
