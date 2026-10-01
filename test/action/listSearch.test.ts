import { beforeEach, describe, expect, it } from 'vitest';
import { clearListCache, listChannels, listGuilds } from '../../nodes/DiscordBot/listSearch';
import { FakeRest } from '../helpers/fakeRest';

beforeEach(() => clearListCache());

function rest() {
	return new FakeRest()
		.respond('GET', '/users/@me/guilds', [
			{ id: '111111111111111111', name: 'Gaming' },
			{ id: '222222222222222222', name: 'Work' },
		])
		.respond('GET', '/guilds/111111111111111111/channels', [
			{ id: '1', name: 'general', type: 0, position: 1 },
			{ id: '2', name: 'Text', type: 4, position: 0 },
			{ id: '3', name: 'Lounge', type: 2, position: 2 },
			{ id: '4', name: 'ideas', type: 15, position: 3 },
		])
		.respond('GET', '/guilds/111111111111111111/threads/active', {
			threads: [{ id: '5', name: 'bug-42', type: 11 }],
		});
}

describe('listGuilds', () => {
	it('lists and filters the servers of the bot', async () => {
		expect(await listGuilds(rest() as never, 'wor')).toEqual([
			{ name: 'Work', value: '222222222222222222' },
		]);
	});
});

describe('listChannels', () => {
	it('lists the channels a message can be sent to, threads included', async () => {
		expect(await listChannels(rest() as never, ['111111111111111111'])).toEqual([
			{ name: 'Gaming › #general', value: '1' },
			{ name: 'Gaming › 🔊 Lounge', value: '3' },
			{ name: 'Gaming › 🧵 bug-42', value: '5' },
		]);
	});

	it('filters by name and caches the answers for 30 seconds', async () => {
		const fake = rest();
		await listChannels(fake as never, ['111111111111111111'], 'gen');
		expect(await listChannels(fake as never, ['111111111111111111'], 'gen')).toEqual([
			{ name: 'Gaming › #general', value: '1' },
		]);
		expect(
			fake.calls.filter((call) => call.route === '/guilds/111111111111111111/channels'),
		).toHaveLength(1);
	});
});
