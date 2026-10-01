import { describe, expect, it } from 'vitest';
import { canAnswer, closedMessage, disableComponents } from '../../shared/sendAndWait/components';
import { buttonInteraction } from '../helpers/interactions';

describe('closing a request', () => {
	it('disables buttons and selects, everywhere, but not link buttons', () => {
		expect(
			disableComponents([
				{
					type: 17,
					components: [
						{ type: 9, components: [{ type: 10 }], accessory: { type: 2, style: 1 } },
						{ type: 1, components: [{ type: 2, style: 5, url: 'https://x.y' }, { type: 3 }] },
					],
				},
			]),
		).toEqual([
			{
				type: 17,
				components: [
					{ type: 9, components: [{ type: 10 }], accessory: { type: 2, style: 1, disabled: true } },
					{
						type: 1,
						components: [
							{ type: 2, style: 5, url: 'https://x.y' },
							{ type: 3, disabled: true },
						],
					},
				],
			},
		]);
	});

	it('adds the answer line without pinging anyone', () => {
		expect(closedMessage({ content: 'Deploy?', components: [] }, '✅ Yes — by <@u1>')).toEqual({
			content: 'Deploy?\n✅ Yes — by <@u1>',
			components: [],
			allowed_mentions: { parse: [] },
		});
		const long = closedMessage({ content: 'x'.repeat(2000), components: [] }, '✅ Yes');
		expect(String(long.content).endsWith('\n✅ Yes')).toBe(true);
		expect(String(long.content)).toHaveLength(2000);
	});
});

describe('canAnswer', () => {
	it('lets everyone answer when nobody is listed, else the listed users and roles', () => {
		const interaction = buttonInteraction('x');
		expect(canAnswer({ allowedUserIds: [], allowedRoleIds: [] }, interaction)).toBe(true);
		expect(canAnswer({ allowedUserIds: ['u1'], allowedRoleIds: [] }, interaction)).toBe(true);
		expect(canAnswer({ allowedUserIds: [], allowedRoleIds: ['r1'] }, interaction)).toBe(true);
		expect(canAnswer({ allowedUserIds: ['u2'], allowedRoleIds: ['r2'] }, interaction)).toBe(false);
	});
});
