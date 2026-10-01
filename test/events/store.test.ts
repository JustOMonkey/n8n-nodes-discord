import { describe, expect, it } from 'vitest';
import { EntityStore, KeyedCache, MessageCache, scopedKey } from '../../shared/events/store';

const message = (id: string, extra: object = {}) => ({
	id,
	channel_id: 'c1',
	content: `message ${id}`,
	...extra,
});

const guild = {
	id: 'g1',
	name: 'Guild',
	roles: [{ id: 'r1', name: 'Mod' }],
	emojis: [{ id: 'e1', name: 'wave' }],
	stickers: [],
	channels: [{ id: 'c1', type: 0, parent_id: 'cat1' }],
	threads: [{ id: 't1', type: 11, parent_id: 'c1' }],
	members: [{ user: { id: 'u1' }, roles: ['r1'] }],
	voice_states: [
		{ user_id: 'u1', channel_id: 'v1' },
		{ user_id: 'u2', channel_id: null },
	],
	presences: [{ user: { id: 'u1' }, status: 'online' }],
	guild_scheduled_events: [{ id: 'ev1', guild_id: 'g1' }],
	stage_instances: [{ id: 's1', guild_id: 'g1' }],
	soundboard_sounds: [{ sound_id: 'snd1', guild_id: 'g1' }],
};

const newStore = () => new EntityStore({ messagesPerChannel: 10, messageLifetimeMs: 0 });

describe('KeyedCache', () => {
	it('merges partial updates over the cached entry', () => {
		const cache = new KeyedCache();
		cache.set('a', { x: 1, y: 2 });
		cache.merge('a', { y: 3 });
		expect(cache.get('a')).toEqual({ x: 1, y: 3 });
	});

	it('deletes the matching entries only', () => {
		const cache = new KeyedCache();
		cache.set('g1:a', { n: 1 });
		cache.set('g2:b', { n: 2 });
		cache.deleteWhere((_value, key) => key.startsWith('g1:'));
		expect(cache.has('g1:a')).toBe(false);
		expect(cache.has('g2:b')).toBe(true);
		expect(cache.size).toBe(1);
	});
});

describe('MessageCache', () => {
	it('evicts the least recently stored message beyond the channel limit', () => {
		const cache = new MessageCache(2, 0, () => 0);
		cache.set(message('1'));
		cache.set(message('2'));
		cache.set(message('1', { content: 'edited' }));
		cache.set(message('3'));
		expect(cache.get('c1', '2')).toBeUndefined();
		expect(cache.get('c1', '1')?.content).toBe('edited');
		expect(cache.get('c1', '3')).toBeDefined();
	});

	it('forgets messages older than the lifetime', () => {
		let now = 0;
		const cache = new MessageCache(10, 1000, () => now);
		cache.set(message('1'));
		now = 1000;
		expect(cache.get('c1', '1')).toBeDefined();
		now = 1001;
		expect(cache.get('c1', '1')).toBeUndefined();
	});

	it('keeps nothing when the limit is zero', () => {
		const cache = new MessageCache(0, 0, () => 0);
		cache.set(message('1'));
		expect(cache.get('c1', '1')).toBeUndefined();
	});

	it('ignores payloads without ids', () => {
		const cache = new MessageCache(10, 0, () => 0);
		cache.set({ content: 'no ids' });
		cache.set({ id: 'x' });
		expect(cache.get('c1', 'x')).toBeUndefined();
	});

	it('prunes expired messages and empty channels', () => {
		let now = 0;
		const cache = new MessageCache(10, 100, () => now);
		cache.set(message('1'));
		now = 500;
		cache.set(message('2', { channel_id: 'c2' }));
		cache.pruneExpired();
		expect(cache.get('c1', '1')).toBeUndefined();
		expect(cache.get('c2', '2')).toBeDefined();
	});
});

describe('EntityStore', () => {
	it('hydrates every collection of a GUILD_CREATE', () => {
		const store = newStore();
		store.hydrateGuild(guild);
		expect(store.guilds.get('g1')).toEqual({ id: 'g1', name: 'Guild' });
		expect(store.channels.get('c1')).toMatchObject({ guild_id: 'g1', parent_id: 'cat1' });
		expect(store.channels.get('t1')).toMatchObject({ guild_id: 'g1', parent_id: 'c1' });
		expect(store.roles.get(scopedKey('g1', 'r1'))).toEqual({ id: 'r1', name: 'Mod' });
		expect(store.members.get(scopedKey('g1', 'u1'))).toMatchObject({
			roles: ['r1'],
			guild_id: 'g1',
		});
		expect(store.voiceStates.get(scopedKey('g1', 'u1'))).toMatchObject({ channel_id: 'v1' });
		expect(store.voiceStates.has(scopedKey('g1', 'u2'))).toBe(false);
		expect(store.presences.get(scopedKey('g1', 'u1'))).toMatchObject({ status: 'online' });
		expect(store.emojis.get('g1')).toEqual([{ id: 'e1', name: 'wave' }]);
		expect(store.stickers.get('g1')).toEqual([]);
		expect(store.soundboardSounds.get('g1')).toHaveLength(1);
		expect(store.scheduledEvents.has('ev1')).toBe(true);
		expect(store.stageInstances.has('s1')).toBe(true);
	});

	it('refreshes the guild entry and its roles without storing collections on it', () => {
		const store = newStore();
		store.hydrateGuild(guild);
		store.refreshGuild({
			id: 'g1',
			name: 'Renamed',
			roles: [{ id: 'r1', name: 'Admin' }],
			emojis: [],
		});
		expect(store.guilds.get('g1')).toEqual({ id: 'g1', name: 'Renamed' });
		expect(store.roles.get(scopedKey('g1', 'r1'))).toEqual({ id: 'r1', name: 'Admin' });
		expect(store.emojis.get('g1')).toEqual([]);
	});

	it('purges one guild without touching another', () => {
		const store = newStore();
		store.hydrateGuild(guild);
		store.hydrateGuild({
			id: 'g2',
			name: 'Other',
			channels: [{ id: 'c2', type: 0 }],
			members: [{ user: { id: 'u9' }, roles: [] }],
		});
		store.messages.set({ id: 'm1', channel_id: 'c1', guild_id: 'g1' });
		store.messages.set({ id: 'm2', channel_id: 'c2', guild_id: 'g2' });

		store.purgeGuild('g1');

		expect(store.guilds.has('g1')).toBe(false);
		expect(store.channels.has('c1')).toBe(false);
		expect(store.channels.has('t1')).toBe(false);
		expect(store.members.has(scopedKey('g1', 'u1'))).toBe(false);
		expect(store.roles.has(scopedKey('g1', 'r1'))).toBe(false);
		expect(store.emojis.get('g1')).toBeUndefined();
		expect(store.scheduledEvents.has('ev1')).toBe(false);
		expect(store.messages.get('c1', 'm1')).toBeUndefined();
		expect(store.guilds.has('g2')).toBe(true);
		expect(store.channels.has('c2')).toBe(true);
		expect(store.members.has(scopedKey('g2', 'u9'))).toBe(true);
		expect(store.messages.get('c2', 'm2')).toBeDefined();
	});

	it('drops the messages of a deleted channel', () => {
		const store = newStore();
		store.hydrateGuild(guild);
		store.messages.set({ id: 'm1', channel_id: 'c1' });
		store.deleteChannel('c1');
		expect(store.channels.has('c1')).toBe(false);
		expect(store.messages.get('c1', 'm1')).toBeUndefined();
	});

	it('forgets everything, including the bot identity, on reset', () => {
		const store = newStore();
		store.hydrateGuild(guild);
		store.selfUserId = 'bot';
		store.selfUser = { id: 'bot' };
		store.messages.set({ id: 'm1', channel_id: 'c1' });
		store.reset();
		expect(store.selfUserId).toBeNull();
		expect(store.selfUser).toBeNull();
		expect(store.guilds.size).toBe(0);
		expect(store.members.size).toBe(0);
		expect(store.emojis.get('g1')).toBeUndefined();
		expect(store.messages.get('c1', 'm1')).toBeUndefined();
	});
});
