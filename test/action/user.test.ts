import { describe, expect, it } from 'vitest';
import { userResource } from '../../nodes/DiscordBot/resources/user';
import { expectCall, runOperation, USER, type CallCase } from '../helpers/operations';

const CASES: CallCase[] = [
	{
		operation: 'get',
		parameters: { userId: USER },
		call: { method: 'GET', route: `/users/${USER}` },
		reply: { id: USER },
	},
	{
		operation: 'get',
		parameters: { userId: `<@${USER}>` },
		call: { method: 'GET', route: `/users/${USER}` },
		reply: { id: USER },
	},
	{
		operation: 'getCurrent',
		parameters: {},
		call: { method: 'GET', route: '/users/@me' },
		reply: { id: '9' },
	},
	{
		operation: 'createDm',
		parameters: { userId: USER },
		call: { method: 'POST', route: '/users/@me/channels', body: { recipient_id: USER } },
		reply: { id: '777777777777777777', type: 1 },
	},
];

describe('User resource', () => {
	it.each(CASES)('$operation → $call.method $call.route', async (entry) => {
		await expectCall(userResource, entry);
	});

	it('refuses an ID that is not a Discord ID', async () => {
		await expect(runOperation(userResource, 'get', { userId: 'bob' })).rejects.toThrow(
			/User must be a Discord ID/,
		);
	});
});
