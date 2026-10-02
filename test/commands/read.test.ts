import { describe, expect, it } from 'vitest';
import { buildCommand } from '../../shared/commands/definition';
import { readCommandInput } from '../../shared/commands/read';

function source(parameters: Record<string, unknown>) {
	return {
		getNodeParameter: (name: string, _itemIndex: number, fallback?: unknown) =>
			name in parameters ? parameters[name] : fallback,
	};
}

describe('readCommandInput', () => {
	it('reads the flat options of the editor', () => {
		const input = readCommandInput(
			source({
				commandName: ' config ',
				commandDescription: 'Edit the config',
				commandOptionsMode: 'ui',
				commandOptions: {
					option: [
						{
							kind: 'integer',
							name: 'level',
							description: 'The level',
							required: true,
							limits: { minValue: 1, maxValue: 5 },
							choices: { choice: [{ name: 'One', value: '1' }] },
						},
						{
							kind: 'string',
							name: 'theme',
							description: 'The theme',
							autocomplete: true,
							suggestions: { suggestion: [{ name: 'Dark', value: 'dark' }] },
						},
						{
							kind: 'channel',
							name: 'room',
							description: 'A room',
							channelTypes: [0, 5],
						},
					],
				},
			}),
			0,
			'slash',
		);
		expect(input.options[0]).toMatchObject({
			kind: 'integer',
			name: 'level',
			required: true,
			minValue: 1,
			maxValue: 5,
			choices: [{ name: 'One', value: 1 }],
		});
		expect(input.options[1]).toMatchObject({
			autocomplete: true,
			suggestions: [{ name: 'Dark', value: 'dark' }],
		});
		expect(input.options[2].channelTypes).toEqual([0, 5]);
		const built = buildCommand(input);
		expect(built.body.name).toBe('config');
		expect(built.autocomplete).toEqual([
			{ path: 'config', option: 'theme', suggestions: [{ name: 'Dark', value: 'dark' }] },
		]);
	});

	it('takes the JSON options instead of the editor in JSON mode', () => {
		const input = readCommandInput(
			source({
				commandName: 'config',
				commandDescription: 'Edit',
				commandOptionsMode: 'json',
				commandOptionsJson: '[{"type":1,"name":"get","description":"Get"}]',
				commandOptions: { option: [{ kind: 'string', name: 'ignored', description: 'x' }] },
			}),
			0,
			'slash',
		);
		expect(input.optionsJson).toBe('[{"type":1,"name":"get","description":"Get"}]');
		expect(buildCommand(input).body.options).toEqual([{ type: 1, name: 'get', description: 'Get' }]);
	});

	it('reads the advanced settings and ignores options of context menu commands', () => {
		const input = readCommandInput(
			source({
				commandName: 'Report user',
				commandOptions: { option: [{ kind: 'string', name: 'x', description: 'x' }] },
				commandAdvanced: {
					defaultMemberPermissions: '8192',
					contexts: [0, 1],
					integrationTypes: [0],
					nsfw: true,
					nameLocalizations: '{"fr":"Signaler"}',
					descriptionLocalizations: {},
				},
			}),
			0,
			'user',
		);
		expect(input).toMatchObject({
			kind: 'user',
			name: 'Report user',
			options: [],
			defaultMemberPermissions: '8192',
			contexts: [0, 1],
			integrationTypes: [0],
			nsfw: true,
			nameLocalizations: { fr: 'Signaler' },
		});
		expect(buildCommand(input).body).toMatchObject({ type: 2, name: 'Report user' });
	});

	it('rejects localizations that are not a JSON object', () => {
		expect(() =>
			readCommandInput(
				source({ commandName: 'x', commandAdvanced: { nameLocalizations: '[1]' } }),
				0,
				'slash',
			),
		).toThrow(/Name Localizations/);
	});
});
