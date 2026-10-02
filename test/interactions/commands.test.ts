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
import { InteractionStateStore } from '../../shared/interactions/store';
import { FakeRest } from '../helpers/fakeRest';
import {
	autocompleteInteraction,
	CODE,
	slashInteraction,
	userCommandInteraction,
} from '../helpers/interactions';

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
const CHOICES = [{ name: 'Dark', value: 'dark' }];

function event(interaction: JsonObject, name = 'slashCommand'): NormalizedEvent {
	return { name, gatewayType: 'INTERACTION_CREATE', data: interaction, source: interaction };
}

interface ClaimOptions {
	name: string;
	ack?: AckPlan;
	autocomplete?: AckPlan;
	allowed?: boolean;
	notAllowedReply?: string;
}

function claim(options: ClaimOptions) {
	const delivered: InteractionDelivery[] = [];
	const value: InteractionClaim = {
		testMode: false,
		inScope: () => true,
		match: (key, kind) =>
			key === options.name || key.startsWith(`${options.name} `)
				? { output: kind === 'autocomplete' ? 1 : 0, rank: 1, params: {}, ack: 'default' }
				: undefined,
		allowed: () => options.allowed ?? true,
		notAllowedReply: options.notAllowedReply,
		ackFor: (_match, interaction) =>
			interaction.type === 4
				? (options.autocomplete ?? { type: 'autocomplete', choices: CHOICES })
				: (options.ack ?? { type: 'deferReply', ephemeral: false }),
		deliver: (delivery) => {
			delivered.push(delivery);
		},
	};
	return { value, delivered };
}

function setup() {
	const rest = new FakeRest();
	const store = new InteractionStateStore();
	const logger = { debug: vi.fn(), info: vi.fn(), warn: vi.fn(), error: vi.fn() };
	const router = new InteractionRouter(rest as never, store, logger, vi.fn());
	return { rest, store, logger, router };
}

beforeEach(() => {
	vi.useFakeTimers();
});

afterEach(() => {
	vi.useRealTimers();
});

describe('InteractionRouter commands', () => {
	it('gives a command to the trigger of its name and defers the reply', async () => {
		const { router, rest } = setup();
		const mine = claim({ name: 'config' });
		const other = claim({ name: 'ping' });
		const interaction = slashInteraction('config', [
			{ type: 1, name: 'set', options: [{ type: 3, name: 'key', value: 'theme' }] },
		]);
		await router.route(event(interaction), CONTEXT, [
			{ id: 1, claim: other.value },
			{ id: 2, claim: mine.value },
		]);
		expect(other.delivered).toHaveLength(0);
		expect(mine.delivered).toMatchObject([{ output: 0, ack: 'deferred_reply' }]);
		expect(rest.calls).toEqual([{ method: 'POST', route: CALLBACK, body: { type: 5 } }]);
	});

	it('ignores a command no trigger claims', async () => {
		const { router, rest, logger } = setup();
		const other = claim({ name: 'ping' });
		await router.route(event(slashInteraction('config')), CONTEXT, [{ id: 1, claim: other.value }]);
		expect(other.delivered).toHaveLength(0);
		expect(rest.calls).toEqual([]);
		expect(logger.debug).toHaveBeenCalled();
	});

	it('turns a defer update on a command into a silent deferred reply', async () => {
		const { router, rest } = setup();
		const mine = claim({ name: 'ping', ack: { type: 'deferUpdate' } });
		await router.route(event(slashInteraction('ping')), CONTEXT, [{ id: 1, claim: mine.value }]);
		expect(rest.calls).toEqual([
			{ method: 'POST', route: CALLBACK, body: { type: 5, data: { flags: 64 } } },
		]);
		expect(mine.delivered[0].ack).toBe('deferred_reply');
	});

	it('shows a modal from a context menu command', async () => {
		const { router, rest } = setup();
		const modal = { custom_id: 'report', title: 'Report', components: [] };
		const mine = claim({ name: 'Report user', ack: { type: 'modal', modal } });
		await router.route(event(userCommandInteraction('Report user'), 'userCommand'), CONTEXT, [
			{ id: 1, claim: mine.value },
		]);
		expect(rest.calls).toEqual([{ method: 'POST', route: CALLBACK, body: { type: 9, data: modal } }]);
		expect(mine.delivered[0].ack).toBe('modal');
	});
});

describe('InteractionRouter autocomplete', () => {
	const typing = autocompleteInteraction('ping', [{ type: 3, name: 'q', value: 'da', focused: true }]);

	it('answers static choices at once and starts no workflow', async () => {
		const { router, rest } = setup();
		const mine = claim({ name: 'ping' });
		await router.route(event(typing), CONTEXT, [{ id: 1, claim: mine.value }]);
		expect(rest.calls).toEqual([
			{ method: 'POST', route: CALLBACK, body: { type: 8, data: { choices: CHOICES } } },
		]);
		expect(mine.delivered).toHaveLength(0);
	});

	it('delivers to the autocomplete output and sends an empty list when the workflow is late', async () => {
		const { router, rest } = setup();
		const mine = claim({ name: 'ping', autocomplete: { type: 'autocompleteWorkflow', afterMs: 2500 } });
		await router.route(event(typing), CONTEXT, [{ id: 1, claim: mine.value }]);
		expect(mine.delivered).toMatchObject([{ output: 1, ack: 'pending' }]);
		expect(rest.calls).toEqual([]);
		await vi.advanceTimersByTimeAsync(2500);
		expect(rest.calls).toEqual([
			{ method: 'POST', route: CALLBACK, body: { type: 8, data: { choices: [] } } },
		]);
	});

	it('sends nothing when the workflow answered before the delay', async () => {
		const { router, rest, store } = setup();
		const mine = claim({ name: 'ping', autocomplete: { type: 'autocompleteWorkflow', afterMs: 2500 } });
		await router.route(event(typing), CONTEXT, [{ id: 1, claim: mine.value }]);
		expect(store.tryAcknowledge('i1', 'autocompleted')).toBe(true);
		await vi.advanceTimersByTimeAsync(2500);
		expect(rest.calls).toEqual([]);
	});

	it('answers an empty list, never the not-allowed message, to an excluded user', async () => {
		const { router, rest } = setup();
		const mine = claim({ name: 'ping', allowed: false, notAllowedReply: 'Not for you' });
		await router.route(event(typing), CONTEXT, [{ id: 1, claim: mine.value }]);
		expect(rest.calls).toEqual([
			{ method: 'POST', route: CALLBACK, body: { type: 8, data: { choices: [] } } },
		]);
		expect(mine.delivered).toHaveLength(0);
	});

	it('still sends the not-allowed message to an excluded command user', async () => {
		const { router, rest } = setup();
		const mine = claim({ name: 'ping', allowed: false, notAllowedReply: 'Not for you' });
		await router.route(event(slashInteraction('ping')), CONTEXT, [{ id: 1, claim: mine.value }]);
		expect(rest.calls).toMatchObject([
			{ body: { type: 4, data: { content: 'Not for you', flags: 64 } } },
		]);
	});
});
