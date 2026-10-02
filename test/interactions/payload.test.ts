import { describe, expect, it } from 'vitest';
import { EventPipeline } from '../../shared/events/pipeline';
import { EntityStore } from '../../shared/events/store';
import {
	flattenModalFields,
	interactionEventName,
	interactionItem,
	interactionKind,
	isInteractionEvent,
} from '../../shared/interactions/payload';
import {
	buttonInteraction,
	CODE,
	interactionPacket,
	modalInteraction,
	selectInteraction,
} from '../helpers/interactions';

describe('interaction events', () => {
	it('names the event of buttons, the five select menus and modals', () => {
		expect(interactionEventName(buttonInteraction('vote:yes'))).toBe('buttonClick');
		for (const componentType of [3, 5, 6, 7, 8]) {
			expect(interactionEventName(selectInteraction('pick', ['a'], componentType))).toBe(
				'selectMenu',
			);
		}
		expect(interactionKind(selectInteraction('pick', ['1'], 8))).toBe('channelSelect');
		expect(interactionEventName(modalInteraction('form', []))).toBe('modalSubmit');
	});

	it('names command and autocomplete events and leaves other types to the raw event', () => {
		expect(interactionEventName({ type: 2, data: { name: 'ping' } })).toBe('slashCommand');
		expect(interactionEventName({ type: 4, data: { name: 'ping' } })).toBe('slashCommand');
		expect(interactionEventName({ type: 2, data: { name: 'ping', type: 4 } })).toBeUndefined();
		expect(interactionEventName({ type: 1 })).toBeUndefined();
		expect(isInteractionEvent('buttonClick')).toBe(true);
		expect(isInteractionEvent('messageCreate')).toBe(false);
	});
});

describe('flattenModalFields', () => {
	it('reads every modal field by custom ID', () => {
		expect(
			flattenModalFields([
				{ type: 10, id: 1 },
				{ type: 18, id: 2, component: { type: 4, custom_id: 'title', value: 'Bug' } },
				{ type: 18, id: 3, component: { type: 3, custom_id: 'priority', values: ['high'] } },
				{ type: 18, id: 4, component: { type: 21, custom_id: 'impact', value: null } },
				{ type: 18, id: 5, component: { type: 22, custom_id: 'areas', values: ['ui', 'api'] } },
				{ type: 18, id: 6, component: { type: 23, custom_id: 'confirm', value: true } },
				{ type: 18, id: 7, component: { type: 19, custom_id: 'logs', values: ['att1'] } },
				{ type: 1, components: [{ type: 4, custom_id: 'legacy', value: 'old style' }] },
			]),
		).toEqual({
			title: 'Bug',
			priority: ['high'],
			impact: null,
			areas: ['ui', 'api'],
			confirm: true,
			logs: ['att1'],
			legacy: 'old style',
		});
	});
});

describe('interactionItem', () => {
	it('builds the trigger item of a button click', () => {
		const interaction = buttonInteraction('vote:yes:42');
		expect(
			interactionItem('buttonClick', interaction, {
				params: { choice: 'yes', id: '42' },
				ack: 'deferred_update',
			}),
		).toEqual({
			event: 'buttonClick',
			type: 'button',
			custom_id: 'vote:yes:42',
			command: null,
			options: {},
			focused: null,
			target: null,
			params: { choice: 'yes', id: '42' },
			values: [],
			fields: {},
			resolved: {},
			user: { id: 'u1', username: 'alice' },
			member: { user: { id: 'u1', username: 'alice' }, roles: ['r1'] },
			guild_id: 'g1',
			channel_id: 'c1',
			message: interaction.message,
			locale: 'fr',
			ack: 'deferred_update',
			interaction,
			_interaction: { id: 'i1', token: CODE, application_id: 'app' },
		});
	});

	it('includes select values and modal fields', () => {
		expect(
			interactionItem('selectMenu', selectInteraction('pick', ['a', 'b']), {
				params: {},
				ack: 'pending',
			}),
		).toMatchObject({ type: 'stringSelect', values: ['a', 'b'] });
		const modal = modalInteraction('form', [
			{ type: 18, component: { type: 4, custom_id: 'name', value: 'Ann' } },
		]);
		expect(
			interactionItem('modalSubmit', modal, { params: {}, ack: 'deferred_update' }),
		).toMatchObject({ type: 'modal', fields: { name: 'Ann' } });
	});

	it('takes the user of a DM interaction from the user field', () => {
		const dm = buttonInteraction('x', {
			guild_id: undefined,
			member: undefined,
			user: { id: 'u9' },
		});
		expect(interactionItem('buttonClick', dm, { params: {}, ack: 'pending' })).toMatchObject({
			user: { id: 'u9' },
			member: null,
			guild_id: null,
		});
	});
});

describe('pipeline', () => {
	it('turns INTERACTION_CREATE into the interaction event plus raw', () => {
		const pipeline = new EventPipeline(
			new EntityStore({ messagesPerChannel: 10, messageLifetimeMs: 0 }),
		);
		const events = pipeline.ingest(interactionPacket(buttonInteraction('vote:yes')));
		expect(events.map((event) => event.name)).toEqual(['buttonClick', 'raw']);
		const command = pipeline.ingest(
			interactionPacket({ type: 2, id: 'c', data: { name: 'ping' } }),
		);
		expect(command.map((event) => event.name)).toEqual(['slashCommand', 'raw']);
		const ping = pipeline.ingest(interactionPacket({ type: 1, id: 'p' }));
		expect(ping.map((event) => event.name)).toEqual(['raw']);
	});
});
