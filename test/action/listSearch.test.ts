import { beforeEach, describe, expect, it } from 'vitest';
import {
	channelPage,
	clearListCache,
	listChannels,
	listGuilds,
} from '../../nodes/DiscordBot/listSearch';
import { FakeRest, type RecordedCall } from '../helpers/fakeRest';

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

/** A bot in 12 servers ("Server 1"…"Server 12"), each with one text channel "chat-<n>". */
function manyServers() {
	const ids = Array.from(
		{ length: 12 },
		(_, index) => `1000000000000000${String(index + 1).padStart(2, '0')}`,
	);
	return new FakeRest()
		.respond(
			'GET',
			'/users/@me/guilds',
			ids.map((id, index) => ({ id, name: `Server ${index + 1}` })),
		)
		.respond('GET', /^\/guilds\/\d+\/channels$/, (call: RecordedCall) => {
			const index = ids.indexOf(call.route.split('/')[2]) + 1;
			return [{ id: `c${index}`, name: `chat-${index}`, type: 0, position: 0 }];
		})
		.respond('GET', /^\/guilds\/\d+\/threads\/active$/, { threads: [] });
}

describe('channelPage (final review)', () => {
	it('pages through every server instead of stopping at ten', async () => {
		const fake = manyServers();
		const first = await channelPage(fake as never, undefined);
		expect(first.results).toHaveLength(10);
		expect(first.paginationToken).toBe('10');
		const second = await channelPage(fake as never, undefined, undefined, first.paginationToken);
		expect(second.results.map((item) => item.name)).toEqual([
			'Server 11 › #chat-11',
			'Server 12 › #chat-12',
		]);
		expect(second.paginationToken).toBeUndefined();
	});

	it('finds the channels of a server by its name, past the first ten servers', async () => {
		const page = await channelPage(manyServers() as never, undefined, 'server 12');
		expect(page.results).toEqual([{ name: 'Server 12 › #chat-12', value: 'c12' }]);
	});

	it('lists only the chosen server', async () => {
		const page = await channelPage(manyServers() as never, '100000000000000003');
		expect(page).toEqual({ results: [{ name: 'Server 3 › #chat-3', value: 'c3' }] });
	});
});
