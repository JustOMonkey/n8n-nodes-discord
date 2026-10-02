import { describe, expect, it } from 'vitest';
import {
	guildLocator,
	memberLocator,
	readChannelId,
	readGuildId,
	readId,
	readMessageRef,
	requireGuildId,
	roleLocator,
} from '../../nodes/DiscordBot/locators';
import { fakeContext } from '../helpers/fakeContext';

const rl = (mode: string, value: string) => ({ __rl: true, mode, value });

describe('locators (Review Focus 2)', () => {
	it('reads IDs from list, ID and URL modes', () => {
		expect(readChannelId(fakeContext({ channel: rl('list', '222222222222222222') }), 0)).toBe(
			'222222222222222222',
		);
		expect(readChannelId(fakeContext({ channel: rl('id', '<#222222222222222222>') }), 0)).toBe(
			'222222222222222222',
		);
		expect(
			readChannelId(
				fakeContext({
					channel: rl(
						'url',
						'https://ptb.discord.com/channels/111111111111111111/222222222222222222',
					),
				}),
				0,
			),
		).toBe('222222222222222222');
		expect(readGuildId(fakeContext({ guild: rl('id', '') }), 0)).toBeUndefined();
	});

	it('takes the channel from a message link and ignores the channel field', () => {
		expect(
			readMessageRef(
				fakeContext({
					channel: rl('id', '999999999999999999'),
					message: rl(
						'url',
						'https://discord.com/channels/111111111111111111/222222222222222222/333333333333333333',
					),
				}),
				0,
			),
		).toEqual({ channelId: '222222222222222222', messageId: '333333333333333333' });
	});

	it('needs a channel when the message is given by ID', () => {
		expect(
			readMessageRef(
				fakeContext({
					channel: rl('id', '222222222222222222'),
					message: rl('id', '333333333333333333'),
				}),
				0,
			),
		).toEqual({
			channelId: '222222222222222222',
			messageId: '333333333333333333',
		});
		expect(() =>
			readMessageRef(
				fakeContext({ channel: rl('id', ''), message: rl('id', '333333333333333333') }),
				0,
			),
		).toThrow('Channel must be a Discord ID');
	});
});

describe('role, member and id locators', () => {
	it('offers a list and an ID mode, searching with the dedicated list methods', () => {
		type Mode = { name: string; typeOptions?: { searchListMethod?: string } };
		const role = roleLocator();
		expect(role.type).toBe('resourceLocator');
		expect((role.modes as Mode[]).map((mode) => [mode.name, mode.typeOptions?.searchListMethod])).toEqual([
			['list', 'searchRoles'],
			['id', undefined],
		]);
		expect((memberLocator().modes as Mode[])[0].typeOptions?.searchListMethod).toBe('searchMembers');
	});

	it('reads an ID typed as a mention or a plain value', () => {
		const context = fakeContext({
			role: { mode: 'id', value: '<@&444444444444444444>' },
			userId: '333333333333333333',
		});
		expect(readId(context, 0, 'role', 'Role')).toBe('444444444444444444');
		expect(readId(context, 0, 'userId', 'User')).toBe('333333333333333333');
		expect(() => readId(fakeContext({ userId: 'abc' }), 0, 'userId', 'User')).toThrow(
			/User must be a Discord ID/,
		);
	});

	it('requires a server and can mark the server locator as required', () => {
		expect(() => requireGuildId(fakeContext({ guild: { mode: 'list', value: '' } }), 0)).toThrow(
			/server/i,
		);
		expect(
			requireGuildId(fakeContext({ guild: { mode: 'id', value: '111111111111111111' } }), 0),
		).toBe('111111111111111111');
		expect(guildLocator(true).required).toBe(true);
		expect(guildLocator().required).not.toBe(true);
	});
});
