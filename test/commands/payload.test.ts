import { describe, expect, it } from 'vitest';
import { commandPath, commandTarget, parseCommand } from '../../shared/commands/payload';
import {
	interactionEventName,
	interactionItem,
	interactionKind,
	interactionRouteKey,
} from '../../shared/interactions/payload';
import {
	autocompleteInteraction,
	buttonInteraction,
	messageCommandInteraction,
	slashInteraction,
	userCommandInteraction,
} from '../helpers/interactions';

const NESTED = [
	{
		type: 2,
		name: 'admin',
		options: [
			{
				type: 1,
				name: 'set',
				options: [
					{ type: 3, name: 'key', value: 'theme' },
					{ type: 4, name: 'level', value: 3 },
				],
			},
		],
	},
];

describe('parseCommand', () => {
	it('builds the path and flattens the options', () => {
		const parsed = parseCommand(slashInteraction('config', NESTED));
		expect(parsed).toEqual({ path: 'config admin set', options: { key: 'theme', level: 3 } });
		expect(commandPath(slashInteraction('config', NESTED))).toBe('config admin set');
	});

	it('keeps a context menu name with spaces as the path', () => {
		expect(commandPath(userCommandInteraction('Report user'))).toBe('Report user');
	});

	it('reports the focused option of an autocomplete', () => {
		const parsed = parseCommand(
			autocompleteInteraction('config', [
				{ type: 1, name: 'set', options: [{ type: 3, name: 'key', value: 'th', focused: true }] },
			]),
		);
		expect(parsed).toEqual({
			path: 'config set',
			options: { key: 'th' },
			focused: { name: 'key', value: 'th', type: 3 },
		});
	});

	it('returns undefined without command data', () => {
		expect(parseCommand({ type: 2 })).toBeUndefined();
	});
});

describe('commandTarget', () => {
	it('resolves the target user and member of a user command', () => {
		expect(commandTarget(userCommandInteraction('Report user', 'u2'))).toEqual({
			id: 'u2',
			user: { id: 'u2', username: 'bob' },
			member: { roles: [] },
			message: null,
		});
	});

	it('resolves the target message of a message command', () => {
		expect(commandTarget(messageCommandInteraction('Report message', 'm9'))).toEqual({
			id: 'm9',
			user: null,
			member: null,
			message: { id: 'm9', content: 'hello' },
		});
	});

	it('is null for a slash command', () => {
		expect(commandTarget(slashInteraction('ping'))).toBeNull();
	});
});

describe('command interactions', () => {
	it('classifies each interaction and names its event', () => {
		const cases: Array<[Record<string, unknown>, string, string]> = [
			[slashInteraction('ping'), 'command', 'slashCommand'],
			[userCommandInteraction('Report'), 'userContext', 'userCommand'],
			[messageCommandInteraction('Report'), 'messageContext', 'messageCommand'],
			[autocompleteInteraction('ping', []), 'autocomplete', 'slashCommand'],
		];
		for (const [interaction, kind, event] of cases) {
			expect(interactionKind(interaction)).toBe(kind);
			expect(interactionEventName(interaction)).toBe(event);
		}
		expect(interactionKind({ type: 2, data: { name: 'x', type: 4 } })).toBeUndefined();
	});

	it('routes components by custom id and commands by path', () => {
		expect(interactionRouteKey(buttonInteraction('vote:yes'))).toBe('vote:yes');
		expect(interactionRouteKey(slashInteraction('config', NESTED))).toBe('config admin set');
	});

	it('puts the command in the item', () => {
		const item = interactionItem('slashCommand', slashInteraction('config', NESTED), {
			params: {},
			ack: 'deferred_reply',
		});
		expect(item).toMatchObject({
			event: 'slashCommand',
			type: 'command',
			custom_id: null,
			command: { name: 'config', path: 'config admin set', id: 'cmd1', type_id: 1 },
			options: { key: 'theme', level: 3 },
			focused: null,
			target: null,
		});
	});

	it('gives context commands their target and autocomplete its focused option', () => {
		const user = interactionItem('userCommand', userCommandInteraction('Report user'), {
			params: {},
			ack: 'deferred_reply',
		});
		expect(user).toMatchObject({ type: 'userContext', target: { id: 'u2' } });
		const typing = interactionItem(
			'slashCommand',
			autocompleteInteraction('ping', [{ type: 3, name: 'q', value: 'a', focused: true }]),
			{ params: {}, ack: 'pending' },
		);
		expect(typing).toMatchObject({
			type: 'autocomplete',
			focused: { name: 'q', value: 'a', type: 3 },
			options: { q: 'a' },
		});
	});

	it('leaves command fields empty for a button', () => {
		const item = interactionItem('buttonClick', buttonInteraction('vote:yes'), {
			params: {},
			ack: 'deferred_update',
		});
		expect(item).toMatchObject({ command: null, options: {}, focused: null, target: null });
	});
});
