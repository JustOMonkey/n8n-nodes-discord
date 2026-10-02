import { describe, expect, it } from 'vitest';
import {
	dateTimeField,
	fieldsSpec,
	idField,
	idListField,
	jsonField,
	plain,
} from '../../nodes/DiscordBot/rest/fields';
import { fakeContext } from '../helpers/fakeContext';

const SPEC = fieldsSpec('updateFields', 'Update Fields', [
	plain({ displayName: 'Name', name: 'name', type: 'string', default: '' }),
	plain({ displayName: 'Nickname', name: 'nick', type: 'string', default: '' }, 'nick', true),
	idField('afk', 'AFK Channel ID', 'afk_channel_id'),
	idListField('roles', 'Roles', 'roles'),
	dateTimeField('until', 'Timeout Until', 'communication_disabled_until'),
	jsonField('prompts', 'Prompts', 'prompts', 'array'),
]);

const read = (parameters: Record<string, unknown>) =>
	SPEC.read(fakeContext({ updateFields: parameters }), 0);

describe('fieldsSpec', () => {
	it('is a collection sorted by name with the Additional Body among the options', () => {
		expect(SPEC.property.type).toBe('collection');
		const names = (SPEC.property.options as Array<{ displayName: string }>).map(
			(option) => option.displayName,
		);
		expect(names).toEqual([...names].sort((a, b) => a.localeCompare(b)));
		expect(names).toContain('Additional Body (JSON)');
	});

	it('sends only the fields the user added', async () => {
		expect(await read({ name: 'Mods' })).toEqual({ name: 'Mods' });
	});

	it('sends an added but empty nullable field as null so it can be cleared', async () => {
		expect(await read({ nick: '', afk: '' })).toEqual({ nick: null, afk_channel_id: null });
	});

	it('reads ids, id lists, dates and JSON', async () => {
		expect(
			await read({
				afk: '<#222222222222222222>',
				roles: '444444444444444444, 555555555555555555',
				until: '2026-01-01T00:00:00Z',
				prompts: '[{"title":"x"}]',
			}),
		).toEqual({
			afk_channel_id: '222222222222222222',
			roles: ['444444444444444444', '555555555555555555'],
			communication_disabled_until: '2026-01-01T00:00:00.000Z',
			prompts: [{ title: 'x' }],
		});
	});

	it('clears a date and refuses a wrong id, date or JSON shape', async () => {
		expect(await read({ until: '' })).toEqual({ communication_disabled_until: null });
		await expect(read({ afk: 'abc' })).rejects.toThrow(/AFK Channel ID/);
		await expect(read({ until: 'tomorrow-ish' })).rejects.toThrow(/not a date/);
		await expect(read({ prompts: '{"a":1}' })).rejects.toThrow(/JSON array/);
	});

	it('merges the Additional Body last, its keys winning', async () => {
		expect(await read({ name: 'A', additionalBody: '{"name":"B","extra":1}' })).toEqual({
			name: 'B',
			extra: 1,
		});
		await expect(read({ additionalBody: '[1]' })).rejects.toThrow(/object/);
	});

	it('refuses an empty update but lets a create be empty', async () => {
		await expect(read({})).rejects.toThrow(/Update Fields: add at least one field/);
		const create = fieldsSpec('fields', 'Fields', [], { allowEmpty: true });
		expect(await create.read(fakeContext({ fields: {} }), 0)).toEqual({});
	});
});
