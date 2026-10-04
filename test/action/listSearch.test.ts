import { DiscordAPIError } from 'discord.js';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import {
	cacheSize,
	channelPage,
	currentGuild,
	clearListCache,
	listChannels,
	listGuilds,
	listMembers,
	listRoles,
	searchChannels,
} from '../../nodes/DiscordBot/listSearch';
import { DiscordConnectionRegistry } from '../../shared/connection/registry';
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

describe('role and member lists', () => {
	const G = '111111111111111111';

	it('lists the roles of a server, highest first, filtered by name', async () => {
		const fake = new FakeRest().respond('GET', `/guilds/${G}/roles`, [
			{ id: '1', name: 'Member', position: 1 },
			{ id: '2', name: 'Admin', position: 5 },
		]);
		expect(await listRoles(fake as never, G)).toEqual([
			{ name: 'Admin', value: '2' },
			{ name: 'Member', value: '1' },
		]);
		expect(await listRoles(fake as never, G, 'mem')).toEqual([{ name: 'Member', value: '1' }]);
	});

	it('searches members by name and falls back to an empty list without the members intent', async () => {
		const fake = new FakeRest().respond('GET', `/guilds/${G}/members/search`, [
			{ nick: 'Bobby', user: { id: '9', username: 'bob' } },
			{ user: { id: '8', username: 'amy', global_name: 'Amy' } },
		]);
		expect(await listMembers(fake as never, G, 'b')).toEqual([
			{ name: 'Bobby (@bob)', value: '9' },
			{ name: 'Amy (@amy)', value: '8' },
		]);
		expect(fake.calls[0].query).toEqual({ query: 'b', limit: '25' });
		const refused = new FakeRest().respond(
			'GET',
			`/guilds/${G}/members`,
			new DiscordAPIError({ message: 'Missing Access', code: 50001 }, 50001, 403, 'GET', '', {}),
		);
		expect(await listMembers(refused as never, G)).toEqual([]);
	});

	it('lets other errors through so a bad token or a rate limit is not hidden', async () => {
		const broken = new FakeRest().respond('GET', `/guilds/${G}/members`, new Error('boom'));
		await expect(listMembers(broken as never, G)).rejects.toThrow('boom');
		const limited = new FakeRest().respond(
			'GET',
			`/guilds/${G}/members/search`,
			new DiscordAPIError({ message: 'Slow down' }, 0, 429, 'GET', '', {}),
		);
		await expect(listMembers(limited as never, G, 'bo')).rejects.toBeInstanceOf(DiscordAPIError);
	});

	it('does not let the list cache grow without bound', async () => {
		clearListCache();
		const fake = new FakeRest().respond('GET', /\/roles$/, []);
		for (let guild = 0; guild < 300; guild += 1) {
			await listRoles(fake as never, String(100000000000000000n + BigInt(guild)));
		}
		expect(cacheSize()).toBeLessThanOrEqual(200);
	});
});

describe('list search without the server parameter', () => {
	// n8n throws "Could not find property" for a parameter the operation does not have, such as
	// the server of Message → Send; the list then covers every server of the bot.
	const noGuild = () => {
		throw new Error('Could not find property');
	};

	it('currentGuild gives undefined instead of throwing', () => {
		expect(currentGuild({ getCurrentNodeParameter: noGuild } as never)).toBeUndefined();
		expect(currentGuild({ getCurrentNodeParameter: () => '  123  ' } as never)).toBe('123');
		expect(currentGuild({ getCurrentNodeParameter: () => '' } as never)).toBeUndefined();
	});

	it('searchChannels lists the channels of every server when the operation has no server', async () => {
		const registry = DiscordConnectionRegistry.global();
		const spy = vi
			.spyOn(registry, 'withRest')
			.mockImplementation(async (_options, fn) => await fn(rest() as never));
		try {
			const result = await searchChannels.call(
				{
					getCredentials: async () => ({ botToken: 'token' }),
					getCurrentNodeParameter: noGuild,
				} as never,
				'gen',
			);
			expect(result.results).toEqual([{ name: 'Gaming › #general', value: '1' }]);
		} finally {
			spy.mockRestore();
		}
	});
});
