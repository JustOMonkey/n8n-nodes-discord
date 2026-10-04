import { describe, expect, it } from 'vitest';
import { EventPipeline } from '../../shared/events/pipeline';
import { EntityStore, scopedKey } from '../../shared/events/store';
import type { NormalizedEvent } from '../../shared/events/types';
import { guildCreatePacket, packet, readyPacket } from '../helpers/packets';

function setup() {
	const store = new EntityStore({ messagesPerChannel: 10, messageLifetimeMs: 0 });
	return { store, pipeline: new EventPipeline(store) };
}

function started(guildIds: string[] = ['g1']) {
	const context = setup();
	context.pipeline.ingest(readyPacket(guildIds));
	for (const guildId of guildIds) {
		context.pipeline.ingest(guildCreatePacket(guildId));
	}
	return context;
}

const names = (events: NormalizedEvent[]) => events.map((event) => event.name);
const named = (events: NormalizedEvent[], name: string) =>
	events.find((event) => event.name === name);

describe('EventPipeline: lifecycle', () => {
	it('always ends with a raw event carrying the packet payload', () => {
		const { pipeline } = setup();
		const payload = { channel_id: 'c1', user_id: 'u1', timestamp: 1 };
		const events = pipeline.ingest(packet('TYPING_START', payload));
		expect(events[events.length - 1]).toEqual({
			name: 'raw',
			gatewayType: 'TYPING_START',
			data: payload,
			source: payload,
		});
	});

	it('remembers the bot identity from READY', () => {
		const { pipeline, store } = setup();
		expect(names(pipeline.ingest(readyPacket(['g1'])))).toEqual(['botReady', 'raw']);
		expect(store.selfUserId).toBe('bot');
		expect(store.selfUser).toMatchObject({ username: 'Bot' });
	});

	it('does not report the guilds loaded at startup as new', () => {
		const { pipeline, store } = setup();
		pipeline.ingest(readyPacket(['g1']));
		expect(names(pipeline.ingest(guildCreatePacket('g1')))).toEqual(['raw']);
		expect(store.channels.has('c1')).toBe(true);
	});

	it('reports a guild joined after startup', () => {
		const { pipeline } = started();
		expect(names(pipeline.ingest(guildCreatePacket('g2')))).toEqual(['guildCreate', 'raw']);
	});

	it('distinguishes an outage from a removal', () => {
		const { pipeline, store } = started();
		const outage = pipeline.ingest(packet('GUILD_DELETE', { id: 'g1', unavailable: true }));
		expect(names(outage)).toEqual(['guildUnavailable', 'raw']);
		expect(store.guilds.has('g1')).toBe(true);
		expect(names(pipeline.ingest(guildCreatePacket('g1')))).toEqual(['guildAvailable', 'raw']);

		const removal = pipeline.ingest(packet('GUILD_DELETE', { id: 'g1' }));
		expect(named(removal, 'guildDelete')?.old).toMatchObject({ id: 'g1', name: 'Guild g1' });
		expect(store.guilds.has('g1')).toBe(false);
		expect(store.channels.has('c1')).toBe(false);
	});

	it('reports guild setting changes without the cached collections', () => {
		const { pipeline } = started();
		const events = pipeline.ingest(
			packet('GUILD_UPDATE', {
				id: 'g1',
				name: 'Renamed',
				roles: [{ id: 'r1', name: 'Mod' }],
				emojis: [],
				stickers: [],
			}),
		);
		const update = named(events, 'guildUpdate');
		expect(update?.changes).toEqual(['name']);
		expect(update?.data).toMatchObject({ name: 'Renamed', roles: [{ id: 'r1', name: 'Mod' }] });
	});
});

describe('EventPipeline: messages', () => {
	const created = {
		id: 'm1',
		channel_id: 'c1',
		guild_id: 'g1',
		content: 'hello',
		edited_timestamp: null,
		author: { id: 'u1' },
	};

	it('returns the previous version of an edited message', () => {
		const { pipeline } = started();
		expect(names(pipeline.ingest(packet('MESSAGE_CREATE', created)))).toEqual([
			'messageCreate',
			'raw',
		]);
		const events = pipeline.ingest(
			packet('MESSAGE_UPDATE', {
				...created,
				content: 'hello!',
				edited_timestamp: '2026-10-01T10:00:00.000Z',
			}),
		);
		const update = named(events, 'messageUpdate');
		expect(update?.old).toMatchObject({ content: 'hello' });
		expect(update?.changes).toEqual(['content', 'edited_timestamp']);
		expect(update?.partial).toBeUndefined();
	});

	it('marks an edit of an uncached message as partial', () => {
		const { pipeline } = started();
		const events = pipeline.ingest(
			packet('MESSAGE_UPDATE', { id: 'm9', channel_id: 'c1', content: 'x' }),
		);
		expect(named(events, 'messageUpdate')).toMatchObject({
			old: null,
			changes: null,
			partial: true,
		});
	});

	it('returns the content of a deleted message', () => {
		const { pipeline, store } = started();
		pipeline.ingest(packet('MESSAGE_CREATE', created));
		const events = pipeline.ingest(
			packet('MESSAGE_DELETE', { id: 'm1', channel_id: 'c1', guild_id: 'g1' }),
		);
		expect(named(events, 'messageDelete')?.old).toMatchObject({ content: 'hello' });
		expect(store.messages.get('c1', 'm1')).toBeUndefined();
	});

	it('returns every cached message of a bulk delete', () => {
		const { pipeline } = started();
		pipeline.ingest(packet('MESSAGE_CREATE', created));
		const events = pipeline.ingest(
			packet('MESSAGE_DELETE_BULK', { ids: ['m1', 'm2'], channel_id: 'c1', guild_id: 'g1' }),
		);
		expect(named(events, 'messageDeleteBulk')?.old).toEqual({ messages: [created] });
	});

	it('passes reactions, poll votes, typing and pins through', () => {
		const { pipeline } = started();
		const cases: Array<[string, string]> = [
			['MESSAGE_REACTION_ADD', 'messageReactionAdd'],
			['MESSAGE_REACTION_REMOVE', 'messageReactionRemove'],
			['MESSAGE_REACTION_REMOVE_ALL', 'messageReactionRemoveAll'],
			['MESSAGE_REACTION_REMOVE_EMOJI', 'messageReactionRemoveEmoji'],
			['MESSAGE_POLL_VOTE_ADD', 'messagePollVoteAdd'],
			['MESSAGE_POLL_VOTE_REMOVE', 'messagePollVoteRemove'],
			['TYPING_START', 'typingStart'],
			['CHANNEL_PINS_UPDATE', 'channelPinsUpdate'],
		];
		for (const [type, name] of cases) {
			const payload = { channel_id: 'c1', message_id: 'm1', user_id: 'u1' };
			const event = named(pipeline.ingest(packet(type, payload)), name);
			expect(event?.data).toEqual(payload);
		}
	});
});

describe('EventPipeline: members and roles', () => {
	it('reports member changes against the hydrated member', () => {
		const { pipeline, store } = started();
		const events = pipeline.ingest(
			packet('GUILD_MEMBER_UPDATE', {
				guild_id: 'g1',
				user: { id: 'u1', username: 'alice' },
				roles: ['r1'],
				nick: 'Bob',
			}),
		);
		const update = named(events, 'guildMemberUpdate');
		expect(update?.changes).toEqual(['nick']);
		expect(update?.old).toMatchObject({ nick: null });
		expect(store.members.get(scopedKey('g1', 'u1'))).toMatchObject({ nick: 'Bob' });
	});

	it('returns the removed member', () => {
		const { pipeline, store } = started();
		const events = pipeline.ingest(
			packet('GUILD_MEMBER_REMOVE', { guild_id: 'g1', user: { id: 'u1' } }),
		);
		expect(named(events, 'guildMemberRemove')?.old).toMatchObject({ roles: ['r1'] });
		expect(store.members.has(scopedKey('g1', 'u1'))).toBe(false);
	});

	it('stores joined members and member chunks', () => {
		const { pipeline, store } = started();
		pipeline.ingest(packet('GUILD_MEMBER_ADD', { guild_id: 'g1', user: { id: 'u2' }, roles: [] }));
		pipeline.ingest(
			packet('GUILD_MEMBERS_CHUNK', {
				guild_id: 'g1',
				members: [{ user: { id: 'u3' }, roles: [] }],
			}),
		);
		expect(store.members.has(scopedKey('g1', 'u2'))).toBe(true);
		expect(store.members.get(scopedKey('g1', 'u3'))).toMatchObject({ guild_id: 'g1' });
	});

	it('tracks presence and bot profile changes', () => {
		const { pipeline } = started();
		const presence = pipeline.ingest(
			packet('PRESENCE_UPDATE', {
				guild_id: 'g1',
				user: { id: 'u1' },
				status: 'idle',
				activities: [],
			}),
		);
		expect(named(presence, 'presenceUpdate')?.changes).toEqual(['status']);
		const profile = pipeline.ingest(
			packet('USER_UPDATE', { id: 'bot', username: 'Renamed', bot: true }),
		);
		expect(named(profile, 'userUpdate')?.changes).toEqual(['username']);
	});

	it('tracks role updates and deletions', () => {
		const { pipeline } = started();
		const update = pipeline.ingest(
			packet('GUILD_ROLE_UPDATE', { guild_id: 'g1', role: { id: 'r1', name: 'Admin' } }),
		);
		expect(named(update, 'roleUpdate')).toMatchObject({ old: { name: 'Mod' }, changes: ['name'] });
		const removal = pipeline.ingest(packet('GUILD_ROLE_DELETE', { guild_id: 'g1', role_id: 'r1' }));
		expect(named(removal, 'roleDelete')?.old).toEqual({ id: 'r1', name: 'Admin' });
	});

	it('handles updates for entities it never saw (Review Focus 2)', () => {
		const { pipeline } = setup();
		expect(
			named(
				pipeline.ingest(
					packet('GUILD_ROLE_UPDATE', { guild_id: 'gX', role: { id: 'rX', name: 'New' } }),
				),
				'roleUpdate',
			),
		).toMatchObject({ old: null, changes: null, partial: true });
		expect(
			named(
				pipeline.ingest(packet('GUILD_MEMBER_REMOVE', { guild_id: 'gX', user: { id: 'uX' } })),
				'guildMemberRemove',
			)?.old,
		).toBeNull();
		expect(
			named(
				pipeline.ingest(packet('CHANNEL_DELETE', { id: 'cX', type: 0, guild_id: 'gX' })),
				'channelDelete',
			)?.old,
		).toBeNull();
	});
});

describe('EventPipeline: channels and threads', () => {
	it('tracks channel creation, updates and deletion', () => {
		const { pipeline, store } = started();
		pipeline.ingest(packet('CHANNEL_CREATE', { id: 'c9', type: 0, guild_id: 'g1', name: 'new' }));
		expect(store.channels.has('c9')).toBe(true);
		const update = pipeline.ingest(
			packet('CHANNEL_UPDATE', { id: 'c9', type: 0, guild_id: 'g1', name: 'renamed' }),
		);
		expect(named(update, 'channelUpdate')?.changes).toEqual(['name']);
		const removal = pipeline.ingest(
			packet('CHANNEL_DELETE', { id: 'c9', type: 0, guild_id: 'g1', name: 'renamed' }),
		);
		expect(named(removal, 'channelDelete')?.old).toMatchObject({ name: 'renamed' });
		expect(store.channels.has('c9')).toBe(false);
	});

	it('tracks threads, thread syncs and thread members', () => {
		const { pipeline, store } = started();
		const creation = pipeline.ingest(
			packet('THREAD_CREATE', {
				id: 't2',
				type: 11,
				guild_id: 'g1',
				parent_id: 'c1',
				newly_created: true,
			}),
		);
		expect(names(creation)).toEqual(['threadCreate', 'raw']);
		const update = pipeline.ingest(
			packet('THREAD_UPDATE', {
				id: 't2',
				type: 11,
				guild_id: 'g1',
				parent_id: 'c1',
				name: 'renamed',
			}),
		);
		expect(named(update, 'threadUpdate')?.changes).toContain('name');
		const removal = pipeline.ingest(
			packet('THREAD_DELETE', { id: 't1', guild_id: 'g1', parent_id: 'c1', type: 11 }),
		);
		expect(named(removal, 'threadDelete')?.old).toMatchObject({ name: 'thread' });
		pipeline.ingest(
			packet('THREAD_LIST_SYNC', {
				guild_id: 'g1',
				threads: [{ id: 't3', type: 11, parent_id: 'c1' }],
				members: [],
			}),
		);
		expect(store.channels.has('t3')).toBe(true);
		expect(
			names(
				pipeline.ingest(
					packet('THREAD_MEMBERS_UPDATE', { id: 't3', guild_id: 'g1', member_count: 2 }),
				),
			),
		).toEqual(['threadMembersUpdate', 'raw']);
		expect(
			names(pipeline.ingest(packet('WEBHOOKS_UPDATE', { guild_id: 'g1', channel_id: 'c1' }))),
		).toEqual(['webhooksUpdate', 'raw']);
	});
});

describe('EventPipeline: one READY per shard', () => {
	it('keeps the guilds of other shards when another shard becomes ready', () => {
		const { pipeline, store } = setup();
		pipeline.ingest(readyPacket(['g0a', 'g0b']));
		pipeline.ingest(guildCreatePacket('g0a'));
		pipeline.ingest(readyPacket(['g1a']));
		expect(names(pipeline.ingest(guildCreatePacket('g0b')))).toEqual(['raw']);
		expect(names(pipeline.ingest(guildCreatePacket('g1a')))).toEqual(['raw']);
		expect(store.guilds.has('g0a')).toBe(true);
	});

	it('reloads the guilds of a shard that identifies again without reporting them as new', () => {
		const { pipeline, store } = started(['g1']);
		pipeline.ingest(
			packet('MESSAGE_CREATE', { id: 'm1', channel_id: 'c1', guild_id: 'g1', content: 'x' }),
		);
		pipeline.ingest(readyPacket(['g1']));
		expect(store.guilds.has('g1')).toBe(false);
		expect(names(pipeline.ingest(guildCreatePacket('g1')))).toEqual(['raw']);
		expect(store.selfUserId).toBe('bot');
	});
});
