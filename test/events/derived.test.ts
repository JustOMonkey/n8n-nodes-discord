import { describe, expect, it } from 'vitest';
import { deriveEvents, mentionsUser } from '../../shared/events/derived';
import type { JsonObject } from '../../shared/events/json';
import { EventPipeline } from '../../shared/events/pipeline';
import { EntityStore } from '../../shared/events/store';
import type { NormalizedEvent } from '../../shared/events/types';
import { guildCreatePacket, packet, readyPacket } from '../helpers/packets';

const NOW = Date.parse('2026-10-01T12:00:00.000Z');

function base(name: string, data: JsonObject, old: JsonObject | null): NormalizedEvent {
	return { name, gatewayType: 'TEST', data, source: data, old, changes: old ? [] : null };
}

const member = (extra: JsonObject = {}): JsonObject => ({
	guild_id: 'g1',
	user: { id: 'u1' },
	roles: ['r1', 'r2'],
	nick: null,
	premium_since: null,
	communication_disabled_until: null,
	...extra,
});

describe('member derived events', () => {
	it('emits one event per added and removed role', () => {
		const events = deriveEvents(
			base('guildMemberUpdate', member({ roles: ['r2', 'r3'] }), member()),
			null,
			NOW,
		);
		expect(events.map((event) => [event.name, event.data.role_id])).toEqual([
			['memberRoleAdded', 'r3'],
			['memberRoleRemoved', 'r1'],
		]);
		expect(events[0].old).toEqual(member());
	});

	it('detects a new timeout only when it ends in the future', () => {
		const future = member({ communication_disabled_until: '2026-10-01T13:00:00.000Z' });
		const past = member({ communication_disabled_until: '2026-10-01T11:00:00.000Z' });
		expect(
			deriveEvents(base('guildMemberUpdate', future, member()), null, NOW).map((e) => e.name),
		).toEqual(['memberTimeout']);
		expect(deriveEvents(base('guildMemberUpdate', past, member()), null, NOW)).toEqual([]);
		expect(deriveEvents(base('guildMemberUpdate', future, future), null, NOW)).toEqual([]);
	});

	it('detects boosts and nickname changes', () => {
		const boosting = member({ premium_since: '2026-10-01T10:00:00.000Z' });
		expect(
			deriveEvents(base('guildMemberUpdate', boosting, member()), null, NOW).map((e) => e.name),
		).toEqual(['memberBoostStart']);
		expect(
			deriveEvents(base('guildMemberUpdate', member(), boosting), null, NOW).map((e) => e.name),
		).toEqual(['memberBoostEnd']);
		expect(
			deriveEvents(base('guildMemberUpdate', member({ nick: 'Bob' }), member()), null, NOW).map(
				(e) => e.name,
			),
		).toEqual(['memberNicknameChanged']);
	});

	it('derives nothing when the previous member is unknown', () => {
		expect(deriveEvents(base('guildMemberUpdate', member(), null), null, NOW)).toEqual([]);
	});
});

describe('voice derived events', () => {
	const state = (channelId: string | null, extra: JsonObject = {}): JsonObject => ({
		guild_id: 'g1',
		user_id: 'u1',
		channel_id: channelId,
		self_stream: false,
		...extra,
	});

	it('detects joins, leaves and moves', () => {
		expect(
			deriveEvents(base('voiceStateUpdate', state('v1'), null), null).map((e) => e.name),
		).toEqual(['voiceJoin']);
		const leave = deriveEvents(base('voiceStateUpdate', state(null), state('v1')), null);
		expect(leave.map((e) => e.name)).toEqual(['voiceLeave']);
		expect(leave[0].data.previous_channel_id).toBe('v1');
		const move = deriveEvents(base('voiceStateUpdate', state('v2'), state('v1')), null);
		expect(move.map((e) => [e.name, e.data.previous_channel_id])).toEqual([['voiceMove', 'v1']]);
		expect(
			deriveEvents(base('voiceStateUpdate', state('v1', { self_mute: true }), state('v1')), null),
		).toEqual([]);
	});

	it('detects streams starting and ending', () => {
		expect(
			deriveEvents(
				base('voiceStateUpdate', state('v1', { self_stream: true }), state('v1')),
				null,
			).map((e) => e.name),
		).toEqual(['streamStart']);
		expect(
			deriveEvents(
				base('voiceStateUpdate', state(null), state('v1', { self_stream: true })),
				null,
			).map((e) => e.name),
		).toEqual(['voiceLeave', 'streamEnd']);
	});
});

describe('message derived events', () => {
	it('detects direct messages and mentions of the bot', () => {
		const dm = { id: 'm1', channel_id: 'dm1', content: 'hi', mentions: [] };
		expect(deriveEvents(base('messageCreate', dm, null), 'bot').map((e) => e.name)).toEqual([
			'dmReceived',
		]);
		const mention = { id: 'm2', channel_id: 'c1', guild_id: 'g1', mentions: [{ id: 'bot' }] };
		expect(deriveEvents(base('messageCreate', mention, null), 'bot').map((e) => e.name)).toEqual([
			'messageMentionsBot',
		]);
		expect(deriveEvents(base('messageCreate', mention, null), null)).toEqual([]);
	});

	it('checks mentions safely', () => {
		expect(mentionsUser({ mentions: [{ id: 'bot' }] }, 'bot')).toBe(true);
		expect(mentionsUser({ mentions: 'nope' }, 'bot')).toBe(false);
		expect(mentionsUser({}, 'bot')).toBe(false);
	});
});

describe('pipeline integration', () => {
	it('emits base events, then derived events, then raw', () => {
		const store = new EntityStore({ messagesPerChannel: 10, messageLifetimeMs: 0 });
		const pipeline = new EventPipeline(store);
		pipeline.ingest(readyPacket(['g1']));
		pipeline.ingest(guildCreatePacket('g1'));
		const events = pipeline.ingest(
			packet('GUILD_MEMBER_UPDATE', {
				guild_id: 'g1',
				user: { id: 'u1', username: 'alice' },
				roles: ['r1', 'r9'],
				nick: null,
			}),
		);
		expect(events.map((event) => event.name)).toEqual([
			'guildMemberUpdate',
			'memberRoleAdded',
			'raw',
		]);
	});
});
