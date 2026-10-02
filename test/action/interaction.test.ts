import { DiscordAPIError } from 'discord.js';
import { describe, expect, it } from 'vitest';
import { interactionResource } from '../../nodes/DiscordBot/resources/interaction';
import type { ItemOutput, OperationDefinition } from '../../nodes/DiscordBot/types';
import { InteractionStateStore, type AckState } from '../../shared/interactions/store';
import { fakeContext } from '../helpers/fakeContext';
import { FakeRest } from '../helpers/fakeRest';
import { CODE } from '../helpers/interactions';

const operation = (value: string): OperationDefinition => {
	const found = interactionResource.operations.find((candidate) => candidate.value === value);
	if (found === undefined) throw new Error(`missing ${value}`);
	return found;
};

const REF = { interactionId: 'i1', interactionToken: CODE, applicationId: 'app' };
const CALLBACK = `/interactions/i1/${CODE}/callback`;
const ORIGINAL = `/webhooks/app/${CODE}/messages/%40original`;
const FOLLOW_UP = `/webhooks/app/${CODE}`;

function storeAt(ack: AckState, kind: 'button' | 'modal' = 'button'): InteractionStateStore {
	const store = new InteractionStateStore();
	store.add({ id: 'i1', token: CODE, applicationId: 'app', kind });
	if (ack !== 'pending') store.tryAcknowledge('i1', ack);
	return store;
}

async function run(
	value: string,
	parameters: Record<string, unknown>,
	options: { store?: InteractionStateStore; rest?: FakeRest } = {},
) {
	const rest = options.rest ?? new FakeRest();
	const context = fakeContext(
		{ ...REF, messageMode: 'ui', content: 'Hi', ...parameters },
		{ rest, interactions: options.store },
	);
	const output = await operation(value).execute(context, 0);
	return { rest, items: (Array.isArray(output) ? output : [output]) as ItemOutput[] };
}

const routes = (rest: FakeRest) => rest.calls.map((call) => `${call.method} ${call.route}`);

describe('interaction resource', () => {
	it('lists the 11 operations of the spec', () => {
		expect(interactionResource.operations.map((candidate) => candidate.value)).toEqual([
			'reply',
			'deferReply',
			'deferUpdate',
			'updateMessage',
			'showModal',
			'editReply',
			'getReply',
			'deleteReply',
			'followUpSend',
			'followUpEdit',
			'followUpDelete',
		]);
	});

	it('replies first, then adapts to the acknowledgement (Review Focus 3)', async () => {
		const pending = storeAt('pending');
		const first = await run('reply', { ephemeral: true }, { store: pending });
		expect(first.rest.calls).toEqual([
			{ method: 'POST', route: CALLBACK, body: { type: 4, data: { content: 'Hi', flags: 64 } } },
		]);
		expect(first.items[0].json).toEqual({ success: true, interaction_id: 'i1', response: 'reply' });
		expect(pending.get('i1')?.ack).toBe('replied');

		const deferred = storeAt('deferred_reply');
		expect(routes((await run('reply', {}, { store: deferred })).rest)).toEqual([
			`PATCH ${ORIGINAL}`,
		]);
		expect(deferred.get('i1')?.ack).toBe('replied');

		expect(routes((await run('reply', {}, { store: storeAt('deferred_update') })).rest)).toEqual([
			`POST ${FOLLOW_UP}`,
		]);
	});

	it('falls back to a follow-up when Discord says the interaction was already answered', async () => {
		const rest = new FakeRest().respond(
			'POST',
			CALLBACK,
			new DiscordAPIError(
				{ code: 40060, message: 'Interaction has already been acknowledged.' },
				40060,
				400,
				'POST',
				CALLBACK,
				{ body: undefined, files: undefined },
			),
		);
		const { rest: used } = await run('reply', {}, { rest });
		expect(routes(used)).toEqual([`POST ${CALLBACK}`, `POST ${FOLLOW_UP}`]);
	});

	it('defers only a pending interaction', async () => {
		expect(
			(await run('deferReply', { ephemeral: true }, { store: storeAt('pending') })).rest.calls[0]
				.body,
		).toEqual({ type: 5, data: { flags: 64 } });
		expect(
			(await run('deferUpdate', {}, { store: storeAt('pending') })).rest.calls[0].body,
		).toEqual({ type: 6 });
		await expect(run('deferReply', {}, { store: storeAt('replied') })).rejects.toThrow(
			'The interaction was already acknowledged (replied)',
		);
	});

	it('updates the clicked message, also after a deferred update', async () => {
		expect(
			(await run('updateMessage', { content: 'Closed' }, { store: storeAt('pending') })).rest
				.calls[0].body,
		).toEqual({ type: 7, data: { content: 'Closed' } });
		expect(
			routes((await run('updateMessage', {}, { store: storeAt('deferred_update') })).rest),
		).toEqual([`PATCH ${ORIGINAL}`]);
		await expect(run('updateMessage', {}, { store: storeAt('replied') })).rejects.toThrow(
			'already answered with a reply',
		);
	});

	it('shows a modal only as the first answer', async () => {
		const modal = {
			modalMode: 'json',
			modalJson: '{"title":"T","custom_id":"m","components":[]}',
		};
		expect(
			(await run('showModal', modal, { store: storeAt('pending') })).rest.calls[0].body,
		).toEqual({ type: 9, data: { title: 'T', custom_id: 'm', components: [] } });
		await expect(run('showModal', modal, { store: storeAt('deferred_update') })).rejects.toThrow(
			'A modal must be the first answer to an interaction',
		);
		await expect(run('showModal', modal, { store: storeAt('pending', 'modal') })).rejects.toThrow(
			'A modal cannot answer a modal submission',
		);
	});

	it('edits, reads and deletes the reply and the follow-ups', async () => {
		expect(routes((await run('editReply', {})).rest)).toEqual([`PATCH ${ORIGINAL}`]);
		expect(routes((await run('getReply', {})).rest)).toEqual([`GET ${ORIGINAL}`]);
		expect((await run('deleteReply', {})).items[0].json).toEqual({ success: true, id: 'i1' });
		expect(routes((await run('followUpSend', {})).rest)).toEqual([`POST ${FOLLOW_UP}`]);
		expect(routes((await run('followUpEdit', { messageId: 'm2' })).rest)).toEqual([
			`PATCH ${FOLLOW_UP}/messages/m2`,
		]);
		expect((await run('followUpDelete', { messageId: 'm2' })).items[0].json).toEqual({
			success: true,
			id: 'm2',
		});
	});

	it('reads the application ID from the bot when it is missing', async () => {
		const rest = new FakeRest().respond('GET', '/applications/@me', { id: 'app' });
		const { rest: used } = await run('getReply', { applicationId: '' }, { rest });
		expect(routes(used)).toEqual(['GET /applications/@me', `GET ${ORIGINAL}`]);
	});

	it('requires the interaction ID and token', async () => {
		await expect(run('reply', { interactionToken: '' })).rejects.toThrow(
			'The interaction ID and token are required',
		);
	});

	it('waits for an acknowledgement still being sent before adapting (final review, Review Focus 3)', async () => {
		const store = storeAt('pending');
		store.tryAcknowledge('i1', 'deferred_update');
		let finish: () => void = () => undefined;
		store.track(
			'i1',
			new Promise<void>((resolve) => {
				finish = resolve;
			}),
		);
		const rest = new FakeRest();
		const running = run('reply', {}, { store, rest });
		await new Promise((resolve) => setImmediate(resolve));
		expect(rest.calls).toEqual([]);
		finish();
		await running;
		expect(routes(rest)).toEqual([`POST ${FOLLOW_UP}`]);
	});
});
