import { describe, expect, it } from 'vitest';
import { readChannelId, readGuildId, readMessageRef } from '../../nodes/DiscordBot/locators';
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
