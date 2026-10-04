import { describe, expect, it } from 'vitest';
import { EVENT_CATALOG } from '../../shared/events/catalog';
import { EventPipeline, HANDLED_PACKET_TYPES } from '../../shared/events/pipeline';
import { EntityStore, scopedKey } from '../../shared/events/store';
import type { NormalizedEvent } from '../../shared/events/types';
import { guildCreatePacket, packet, readyPacket } from '../helpers/packets';

function started() {
	const store = new EntityStore({ messagesPerChannel: 10, messageLifetimeMs: 0 });
	const pipeline = new EventPipeline(store);
	pipeline.ingest(readyPacket(['g1']));
	pipeline.ingest(guildCreatePacket('g1'));
	return { store, pipeline };
}

const withoutRaw = (events: NormalizedEvent[]) => events.filter((event) => event.name !== 'raw');
const named = (events: NormalizedEvent[], name: string) =>
	events.find((event) => event.name === name);

describe('EventPipeline: voice and stage', () => {
	it('treats a first join as a state change with no previous state', () => {
		const { pipeline, store } = started();
		const events = pipeline.ingest(
			packet('VOICE_STATE_UPDATE', { guild_id: 'g1', user_id: 'u2', channel_id: 'v1' }),
		);
		expect(named(events, 'voiceStateUpdate')).toMatchObject({ old: null, changes: null });
		expect(named(events, 'voiceStateUpdate')?.partial).toBeUndefined();
		expect(store.voiceStates.has(scopedKey('g1', 'u2'))).toBe(true);
	});

	it('compares with the cached state and forgets members who left', () => {
		const { pipeline, store } = started();
		const moved = pipeline.ingest(
			packet('VOICE_STATE_UPDATE', {
				guild_id: 'g1',
				user_id: 'u1',
				channel_id: 'v2',
				self_stream: false,
				member: { roles: [] },
			}),
		);
		expect(named(moved, 'voiceStateUpdate')?.changes).toEqual(['channel_id']);
		pipeline.ingest(
			packet('VOICE_STATE_UPDATE', { guild_id: 'g1', user_id: 'u1', channel_id: null }),
		);
		expect(store.voiceStates.has(scopedKey('g1', 'u1'))).toBe(false);
	});

	it('passes voice server, effects and channel statuses through', () => {
		const { pipeline } = started();
		const cases: Array<[string, string]> = [
			['VOICE_CHANNEL_EFFECT_SEND', 'voiceChannelEffectSend'],
			['VOICE_SERVER_UPDATE', 'voiceServerUpdate'],
			['VOICE_CHANNEL_STATUS_UPDATE', 'voiceChannelStatusUpdate'],
			['VOICE_CHANNEL_START_TIME_UPDATE', 'voiceChannelStartTimeUpdate'],
		];
		for (const [type, name] of cases) {
			expect(
				withoutRaw(pipeline.ingest(packet(type, { guild_id: 'g1', id: 'v1', channel_id: 'v1' })))[0]
					?.name,
			).toBe(name);
		}
	});

	it('tracks stage instances', () => {
		const { pipeline } = started();
		pipeline.ingest(
			packet('STAGE_INSTANCE_CREATE', {
				id: 'si1',
				guild_id: 'g1',
				channel_id: 'v1',
				topic: 'Q&A',
			}),
		);
		const update = pipeline.ingest(
			packet('STAGE_INSTANCE_UPDATE', {
				id: 'si1',
				guild_id: 'g1',
				channel_id: 'v1',
				topic: 'AMA',
			}),
		);
		expect(named(update, 'stageInstanceUpdate')?.changes).toEqual(['topic']);
		const end = pipeline.ingest(
			packet('STAGE_INSTANCE_DELETE', { id: 'si1', guild_id: 'g1', channel_id: 'v1' }),
		);
		expect(named(end, 'stageInstanceDelete')?.old).toMatchObject({ topic: 'AMA' });
	});
});

describe('EventPipeline: expressions', () => {
	it('splits an emoji list update into created, updated and deleted emojis', () => {
		const { pipeline } = started();
		const events = withoutRaw(
			pipeline.ingest(
				packet('GUILD_EMOJIS_UPDATE', {
					guild_id: 'g1',
					emojis: [
						{ id: 'e1', name: 'hi' },
						{ id: 'e2', name: 'new' },
					],
				}),
			),
		);
		expect(events.map((event) => [event.name, event.data.id])).toEqual([
			['emojiCreate', 'e2'],
			['emojiUpdate', 'e1'],
		]);
		expect(named(events, 'emojiUpdate')).toMatchObject({
			old: { name: 'wave' },
			changes: ['name'],
		});
		expect(named(events, 'emojiCreate')?.data.guild_id).toBe('g1');

		const deletion = withoutRaw(
			pipeline.ingest(packet('GUILD_EMOJIS_UPDATE', { guild_id: 'g1', emojis: [] })),
		);
		expect(deletion.map((event) => [event.name, event.data.id])).toEqual([
			['emojiDelete', 'e1'],
			['emojiDelete', 'e2'],
		]);
	});

	it('does not guess changes when the previous list is unknown', () => {
		const { pipeline } = started();
		expect(
			withoutRaw(
				pipeline.ingest(
					packet('GUILD_STICKERS_UPDATE', { guild_id: 'g9', stickers: [{ id: 'x' }] }),
				),
			),
		).toEqual([]);
	});

	it('diffs sticker lists too', () => {
		const { pipeline } = started();
		const events = withoutRaw(
			pipeline.ingest(packet('GUILD_STICKERS_UPDATE', { guild_id: 'g1', stickers: [] })),
		);
		expect(events.map((event) => event.name)).toEqual(['stickerDelete']);
	});

	it('tracks soundboard sounds', () => {
		const { pipeline, store } = started();
		pipeline.ingest(
			packet('GUILD_SOUNDBOARD_SOUND_CREATE', { sound_id: 'snd2', guild_id: 'g1', name: 'ding' }),
		);
		expect(store.soundboardSounds.get('g1')).toHaveLength(2);
		const update = pipeline.ingest(
			packet('GUILD_SOUNDBOARD_SOUND_UPDATE', { sound_id: 'snd2', guild_id: 'g1', name: 'dong' }),
		);
		expect(named(update, 'guildSoundboardSoundUpdate')).toMatchObject({
			old: { name: 'ding' },
			changes: ['name'],
		});
		const removal = pipeline.ingest(
			packet('GUILD_SOUNDBOARD_SOUND_DELETE', { sound_id: 'snd2', guild_id: 'g1' }),
		);
		expect(named(removal, 'guildSoundboardSoundDelete')?.old).toMatchObject({ name: 'dong' });
		pipeline.ingest(
			packet('GUILD_SOUNDBOARD_SOUNDS_UPDATE', { guild_id: 'g1', soundboard_sounds: [] }),
		);
		expect(store.soundboardSounds.get('g1')).toEqual([]);
		const answer = pipeline.ingest(
			packet('SOUNDBOARD_SOUNDS', { guild_id: 'g1', soundboard_sounds: [{ sound_id: 'snd9' }] }),
		);
		expect(named(answer, 'soundboardSounds')).toBeDefined();
		expect(store.soundboardSounds.get('g1')).toHaveLength(1);
	});
});

describe('EventPipeline: remaining packets', () => {
	it('keeps previous states of scheduled events, AutoMod rules, integrations, entitlements and subscriptions', () => {
		const { pipeline } = started();
		const cases: Array<[string, string, object, object]> = [
			[
				'GUILD_SCHEDULED_EVENT',
				'guildScheduledEvent',
				{ id: 'ev1', guild_id: 'g1', name: 'Event' },
				{ name: 'Renamed' },
			],
			[
				'AUTO_MODERATION_RULE',
				'autoModerationRule',
				{ id: 'am1', guild_id: 'g1', name: 'Rule' },
				{ name: 'Strict' },
			],
			['INTEGRATION', 'integration', { id: 'i1', guild_id: 'g1', name: 'Bot' }, { name: 'Bot 2' }],
			[
				'ENTITLEMENT',
				'entitlement',
				{ id: 'en1', user_id: 'u1', ends_at: null },
				{ ends_at: '2027-01-01T00:00:00.000Z' },
			],
			['SUBSCRIPTION', 'subscription', { id: 'sub1', user_id: 'u1', status: 0 }, { status: 1 }],
		];
		for (const [type, name, base, change] of cases) {
			expect(named(pipeline.ingest(packet(`${type}_CREATE`, base)), `${name}Create`)).toBeDefined();
			const update = named(
				pipeline.ingest(packet(`${type}_UPDATE`, { ...base, ...change })),
				`${name}Update`,
			);
			expect(update?.changes).toEqual(Object.keys(change));
			expect(
				named(pipeline.ingest(packet(`${type}_DELETE`, base)), `${name}Delete`)?.old,
			).toMatchObject(change);
		}
	});

	it('passes the remaining packets through', () => {
		const { pipeline } = started();
		const cases: Array<[string, string]> = [
			['INVITE_CREATE', 'inviteCreate'],
			['INVITE_DELETE', 'inviteDelete'],
			['GUILD_SCHEDULED_EVENT_USER_ADD', 'guildScheduledEventUserAdd'],
			['GUILD_SCHEDULED_EVENT_USER_REMOVE', 'guildScheduledEventUserRemove'],
			['AUTO_MODERATION_ACTION_EXECUTION', 'autoModerationActionExecution'],
			['APPLICATION_COMMAND_PERMISSIONS_UPDATE', 'applicationCommandPermissionsUpdate'],
			['RESUMED', 'botResumed'],
			['RATE_LIMITED', 'rateLimited'],
			['CHANNEL_INFO', 'channelInfo'],
		];
		for (const [type, name] of cases) {
			expect(withoutRaw(pipeline.ingest(packet(type, { guild_id: 'g1', id: 'x' })))[0]?.name).toBe(
				name,
			);
		}
	});

	it('has a handler for every packet the catalog relies on', () => {
		for (const definition of EVENT_CATALOG) {
			for (const packetType of definition.packets) {
				expect(HANDLED_PACKET_TYPES.has(packetType)).toBe(true);
			}
		}
	});

	it('only emits catalog event names', () => {
		const { pipeline } = started();
		const known = new Set(EVENT_CATALOG.map((definition) => definition.name));
		const events = [
			...pipeline.ingest(packet('MESSAGE_CREATE', { id: 'm', channel_id: 'c1', content: '' })),
			...pipeline.ingest(packet('GUILD_EMOJIS_UPDATE', { guild_id: 'g1', emojis: [] })),
			...pipeline.ingest(
				packet('VOICE_STATE_UPDATE', { guild_id: 'g1', user_id: 'u1', channel_id: null }),
			),
		];
		for (const event of events) {
			expect(known.has(event.name)).toBe(true);
		}
	});
});
