import { describe, expect, it } from 'vitest';
import { PERMISSION_OPTIONS, permissionsBitfield } from '../../nodes/DiscordBot/rest/permissions';

describe('permissions', () => {
	it('lists every permission with a readable name', () => {
		expect(PERMISSION_OPTIONS).toContainEqual({ name: 'Manage Messages', value: 'ManageMessages' });
	});

	it('sums the named permissions into a bit field string and ignores unknown names', () => {
		expect(permissionsBitfield(['ManageMessages', 'KickMembers', 'Nope'])).toBe('8194');
		expect(permissionsBitfield([])).toBe('0');
		expect(permissionsBitfield('not an array')).toBe('0');
	});
});
