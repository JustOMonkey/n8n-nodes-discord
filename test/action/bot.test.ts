import { ActivityType } from 'discord.js';
import { describe, expect, it, vi } from 'vitest';
import { botResource } from '../../nodes/DiscordBot/resources/bot';
import type { ItemOutput, OperationDefinition } from '../../nodes/DiscordBot/types';
import { fakeContext } from '../helpers/fakeContext';
import { FakeRest } from '../helpers/fakeRest';

const operation = (value: string): OperationDefinition => {
	const found = botResource.operations.find((candidate) => candidate.value === value);
	if (found === undefined) throw new Error(`missing ${value}`);
	return found;
};

async function run(
	value: string,
	parameters: Record<string, unknown>,
	options: Parameters<typeof fakeContext>[1] = {},
) {
	const output = await operation(value).execute(fakeContext(parameters, options), 0);
	return (Array.isArray(output) ? output : [output]) as ItemOutput[];
}

describe('bot resource', () => {
	it('sets the presence through the gateway', async () => {
		const setPresence = vi.fn();
		const [item] = await run(
			'setPresence',
			{ presenceStatus: 'dnd', activityType: 'watching', activityName: 'the queue' },
			{ connection: { setPresence } },
		);
		const presence = {
			status: 'dnd',
			activities: [{ name: 'the queue', type: ActivityType.Watching }],
		};
		expect(setPresence).toHaveBeenCalledWith(presence);
		expect(item.json).toEqual({ success: true, presence, kept_online: false });
	});

	it('clears the current activity when the activity type is None (final review)', async () => {
		const setPresence = vi.fn();
		const [item] = await run(
			'setPresence',
			{ presenceStatus: 'online', activityType: 'none', activityName: '' },
			{ connection: { setPresence } },
		);
		expect(setPresence).toHaveBeenCalledWith({ status: 'online', activities: [] });
		expect(item.json.presence).toEqual({ status: 'online', activities: [] });
	});

	it('says whether a trigger keeps the presence online (final review)', async () => {
		const parameters = { presenceStatus: 'idle', activityType: 'none' };
		const kept = await run('setPresence', parameters, {
			connection: { setPresence: vi.fn() },
			status: { state: 'ready', subscribers: 1, leases: 0 },
		});
		expect(kept[0].json.kept_online).toBe(true);
		const description = botResource.operations.find(
			(candidate) => candidate.value === 'setPresence',
		)?.description;
		expect(description).toContain('Discord Bot Trigger');
	});

	it('reads the bot user, the application and the gateway info', async () => {
		const fake = new FakeRest()
			.respond('GET', '/users/@me', { id: '1', username: 'bot' })
			.respond('GET', '/applications/@me', { id: '2', name: 'App' })
			.respond('GET', '/gateway/bot', { url: 'wss://gateway.discord.gg', shards: 1 });
		expect((await run('getBotUser', {}, { rest: fake }))[0].json).toEqual({
			id: '1',
			username: 'bot',
		});
		expect((await run('getApplication', {}, { rest: fake }))[0].json).toEqual({
			id: '2',
			name: 'App',
		});
		expect((await run('getGatewayInfo', {}, { rest: fake }))[0].json).toEqual({
			url: 'wss://gateway.discord.gg',
			shards: 1,
		});
	});

	it('updates the profile with images from binary data', async () => {
		const fake = new FakeRest();
		await run(
			'updateBotProfile',
			{ username: 'New Name', avatarProperty: 'avatar', bannerProperty: '' },
			{ rest: fake, files: { avatar: { data: Buffer.from('png'), mimeType: 'image/png' } } },
		);
		expect(fake.calls).toEqual([
			{
				method: 'PATCH',
				route: '/users/@me',
				body: {
					username: 'New Name',
					avatar: `data:image/png;base64,${Buffer.from('png').toString('base64')}`,
				},
			},
		]);
		await expect(
			run('updateBotProfile', { username: '', avatarProperty: '', bannerProperty: '' }),
		).rejects.toThrow('Set a username, an avatar or a banner to update');
	});

	it('reports the local connection state', async () => {
		expect(
			(
				await run(
					'getConnectionStatus',
					{},
					{ status: { state: 'ready', subscribers: 2, leases: 0 } },
				)
			)[0].json,
		).toEqual({
			state: 'ready',
			subscribers: 2,
			leases: 0,
		});
	});
});
