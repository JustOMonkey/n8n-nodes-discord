import { describe, expect, it } from 'vitest';
import {
	autocompleteKey,
	buildCommand,
	sameDefinition,
	validateCommandBody,
	type CommandInput,
	type OptionInput,
} from '../../shared/commands/definition';

const option = (overrides: Partial<OptionInput> = {}): OptionInput => ({
	kind: 'string',
	name: 'key',
	description: 'A key',
	required: false,
	choices: [],
	channelTypes: [],
	autocomplete: false,
	suggestions: [],
	...overrides,
});

const slash = (overrides: Partial<CommandInput> = {}): CommandInput => ({
	kind: 'slash',
	name: 'config',
	description: 'Edit the config',
	options: [],
	contexts: [],
	integrationTypes: [],
	nsfw: false,
	...overrides,
});

const SUBCOMMANDS = JSON.stringify([
	{
		type: 1,
		name: 'set',
		description: 'Set a value',
		options: [
			{
				type: 3,
				name: 'key',
				description: 'The key',
				autocomplete: true,
				n8n_suggestions: ['theme', { name: 'Language', value: 'lang' }],
			},
			{ type: 3, name: 'value', description: 'The value', autocomplete: true },
		],
	},
]);

describe('buildCommand', () => {
	it('builds a slash command with flat options', () => {
		const built = buildCommand(slash({ options: [option({ required: true })] }));
		expect(built.body).toEqual({
			type: 1,
			name: 'config',
			description: 'Edit the config',
			options: [{ type: 3, name: 'key', description: 'A key', required: true }],
		});
		expect(built.autocomplete).toEqual([]);
	});

	it('builds user and message context commands without description', () => {
		expect(buildCommand(slash({ kind: 'user', name: 'Report user', description: '' })).body).toEqual({
			type: 2,
			name: 'Report user',
		});
		expect(buildCommand(slash({ kind: 'message', name: 'Report message' })).body).toEqual({
			type: 3,
			name: 'Report message',
		});
	});

	it('maps every option setting', () => {
		const built = buildCommand(
			slash({
				options: [
					option({
						kind: 'integer',
						name: 'level',
						choices: [
							{ name: 'Low', value: 1 },
							{ name: 'High', value: 2 },
						],
						minValue: 1,
						maxValue: 2,
					}),
					option({ kind: 'channel', name: 'room', channelTypes: [0, 5] }),
					option({ kind: 'string', name: 'text', minLength: 2, maxLength: 9 }),
				],
			}),
		);
		expect(built.body.options).toEqual([
			{
				type: 4,
				name: 'level',
				description: 'A key',
				choices: [
					{ name: 'Low', value: 1 },
					{ name: 'High', value: 2 },
				],
				min_value: 1,
				max_value: 2,
			},
			{ type: 7, name: 'room', description: 'A key', channel_types: [0, 5] },
			{ type: 3, name: 'text', description: 'A key', min_length: 2, max_length: 9 },
		]);
	});

	it('takes subcommands from JSON and extracts the autocomplete sources', () => {
		const built = buildCommand(slash({ optionsJson: SUBCOMMANDS }));
		const sub = (built.body.options as Array<{ options: Array<Record<string, unknown>> }>)[0];
		expect(sub.options[0]).toEqual({
			type: 3,
			name: 'key',
			description: 'The key',
			autocomplete: true,
		});
		expect(built.autocomplete).toEqual([
			{
				path: 'config set',
				option: 'key',
				suggestions: [
					{ name: 'theme', value: 'theme' },
					{ name: 'Language', value: 'lang' },
				],
			},
			{ path: 'config set', option: 'value', suggestions: [] },
		]);
		expect(autocompleteKey('config set', 'key')).toBe(autocompleteKey('config set', 'key'));
	});

	it('keeps numeric suggestions numeric for integer options', () => {
		const built = buildCommand(
			slash({
				options: [
					option({
						kind: 'integer',
						name: 'level',
						autocomplete: true,
						suggestions: [{ name: 'Ten', value: '10' }],
					}),
				],
			}),
		);
		expect(built.autocomplete[0].suggestions).toEqual([{ name: 'Ten', value: 10 }]);
	});

	it('adds the advanced settings in the Discord format', () => {
		const built = buildCommand(
			slash({
				defaultMemberPermissions: '8192',
				contexts: [0, 1],
				integrationTypes: [0, 1],
				nsfw: true,
				nameLocalizations: { fr: 'configuration' },
				descriptionLocalizations: { fr: 'Modifier la configuration' },
			}),
		);
		expect(built.body).toMatchObject({
			default_member_permissions: '8192',
			contexts: [0, 1],
			integration_types: [0, 1],
			nsfw: true,
			name_localizations: { fr: 'configuration' },
			description_localizations: { fr: 'Modifier la configuration' },
		});
	});
});

describe('command validation', () => {
	it('rejects invalid slash names with a hint', () => {
		expect(() => buildCommand(slash({ name: 'Config' }))).toThrow(/lowercase/);
		expect(() => buildCommand(slash({ name: 'my config' }))).toThrow(/not a valid name/);
		expect(() => buildCommand(slash({ name: '' }))).toThrow(/not a valid name/);
		expect(() => buildCommand(slash({ description: '' }))).toThrow(/description must be 1 to 100/);
	});

	it('accepts context menu names with spaces and capitals, and rejects long ones', () => {
		expect(() => buildCommand(slash({ kind: 'user', name: 'Report user' }))).not.toThrow();
		expect(() => buildCommand(slash({ kind: 'user', name: 'x'.repeat(33) }))).toThrow(/1 to 32/);
	});

	it('requires required options before optional ones', () => {
		expect(() =>
			buildCommand(
				slash({
					options: [option({ name: 'a' }), option({ name: 'b', required: true })],
				}),
			),
		).toThrow(/required options must come before optional ones/);
	});

	it('limits options and choices to 25', () => {
		const many = Array.from({ length: 26 }, (_, index) => option({ name: `o${index}` }));
		expect(() => buildCommand(slash({ options: many }))).toThrow(/at most 25 options/);
		const choices = Array.from({ length: 26 }, (_, index) => ({ name: `c${index}`, value: `v${index}` }));
		expect(() => buildCommand(slash({ options: [option({ choices })] }))).toThrow(/at most 25 choices/);
	});

	it('checks choice values against the option type', () => {
		expect(() =>
			buildCommand(
				slash({
					options: [option({ kind: 'integer', choices: [{ name: 'x', value: 1.5 }] })],
				}),
			),
		).toThrow(/integer/);
	});

	it('rejects choices with autocomplete and autocomplete on other types', () => {
		expect(() =>
			buildCommand(
				slash({
					options: [option({ autocomplete: true, choices: [{ name: 'a', value: 'a' }] })],
				}),
			),
		).toThrow(/both choices and autocomplete/);
		expect(() =>
			buildCommand(slash({ options: [option({ kind: 'boolean', autocomplete: true })] })),
		).toThrow(/only works on string, integer and number/);
	});

	it('rejects limits on the wrong option type', () => {
		expect(() =>
			buildCommand(slash({ options: [option({ kind: 'boolean', minValue: 1 })] })),
		).toThrow(/min_value/);
		expect(() =>
			buildCommand(slash({ options: [option({ kind: 'string', maxValue: 3 })] })),
		).toThrow(/max_value/);
	});

	it('checks the nesting of subcommands and groups', () => {
		const mixed = JSON.stringify([
			{ type: 1, name: 'a', description: 'A' },
			{ type: 3, name: 'b', description: 'B' },
		]);
		expect(() => buildCommand(slash({ optionsJson: mixed }))).toThrow(/cannot be mixed/);
		const groupWithOption = JSON.stringify([
			{ type: 2, name: 'g', description: 'G', options: [{ type: 3, name: 'x', description: 'X' }] },
		]);
		expect(() => buildCommand(slash({ optionsJson: groupWithOption }))).toThrow(
			/only contains subcommands/,
		);
		const nested = JSON.stringify([
			{
				type: 1,
				name: 'a',
				description: 'A',
				options: [{ type: 1, name: 'b', description: 'B' }],
			},
		]);
		expect(() => buildCommand(slash({ optionsJson: nested }))).toThrow(/cannot be nested/);
	});

	it('names the failing JSON path', () => {
		const bad = JSON.stringify([
			{ type: 1, name: 'set', description: 'Set', options: [{ type: 3, name: 'Key', description: 'K' }] },
		]);
		expect(() => buildCommand(slash({ optionsJson: bad }))).toThrow(/option 1 \("set"\) option 1 \("Key"\)/);
		expect(() => buildCommand(slash({ optionsJson: '{oops' }))).toThrow(/Options JSON/);
		expect(() => buildCommand(slash({ optionsJson: '{}' }))).toThrow(/JSON array/);
	});

	it('rejects suggestions without autocomplete and bad permission bit fields', () => {
		const orphan = JSON.stringify([
			{ type: 3, name: 'key', description: 'K', n8n_suggestions: ['a'] },
		]);
		expect(() => buildCommand(slash({ optionsJson: orphan }))).toThrow(/need Autocomplete/);
		expect(() => buildCommand(slash({ defaultMemberPermissions: 'abc' }))).toThrow(/digits/);
	});

	it('validates raw bodies of any supported type', () => {
		expect(() => validateCommandBody({ name: 'ping', description: 'Ping' })).not.toThrow();
		expect(() => validateCommandBody({ type: 2, name: 'Report', description: 'no' })).toThrow(
			/no description/,
		);
		expect(() => validateCommandBody({ type: 4, name: 'launch' }, 'Command 2')).toThrow(
			/Command 2: unsupported command type 4/,
		);
	});
});

describe('sameDefinition', () => {
	const desired = () =>
		buildCommand(slash({ options: [option({ name: 'key' })] })).body;

	const live = () => ({
		id: '1',
		application_id: 'app',
		version: '2',
		type: 1,
		name: 'config',
		description: 'Edit the config',
		options: [{ type: 3, name: 'key', description: 'A key', required: false }],
		default_member_permissions: null,
		nsfw: false,
		contexts: [0, 1, 2],
		integration_types: [0],
		name_localizations: null,
		description_localizations: null,
	});

	it('ignores what Discord adds or defaults', () => {
		expect(sameDefinition(desired(), live())).toBe(true);
	});

	it('detects a changed description, a removed option and a changed context', () => {
		expect(sameDefinition({ ...desired(), description: 'Other' }, live())).toBe(false);
		expect(sameDefinition({ ...desired(), options: undefined }, live())).toBe(false);
		expect(sameDefinition({ ...desired(), contexts: [0] }, live())).toBe(false);
	});

	it('detects a limit removed from an option', () => {
		const withLimit = { ...live(), options: [{ type: 3, name: 'key', description: 'A key', min_length: 2 }] };
		expect(sameDefinition(desired(), withLimit)).toBe(false);
	});

	it('compares the elements of a numeric set regardless of order', () => {
		const body = { ...desired(), contexts: [1, 0] };
		expect(sameDefinition(body, { ...live(), contexts: [0, 1] })).toBe(true);
	});

	it('treats an empty live description of a context command as equal', () => {
		const body = buildCommand(slash({ kind: 'user', name: 'Report user' })).body;
		expect(
			sameDefinition(body, {
				id: '2',
				type: 2,
				name: 'Report user',
				description: '',
				nsfw: false,
				contexts: [0, 1, 2],
			}),
		).toBe(true);
	});
});
