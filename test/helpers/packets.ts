import type { GatewayDispatchPayload } from 'discord.js';

/** Builds a gateway dispatch packet; fixtures only carry the fields a test needs. */
export function packet(t: string, d: object): GatewayDispatchPayload {
	return { op: 0, s: 1, t, d } as unknown as GatewayDispatchPayload;
}

export function readyPacket(guildIds: string[]): GatewayDispatchPayload {
	return packet('READY', {
		v: 10,
		user: { id: 'bot', username: 'Bot', bot: true },
		guilds: guildIds.map((id) => ({ id, unavailable: true })),
		session_id: 'session',
		resume_gateway_url: 'wss://gateway.discord.gg',
		application: { id: 'app', flags: 0 },
	});
}

export function guildCreatePacket(id: string, overrides: object = {}): GatewayDispatchPayload {
	return packet('GUILD_CREATE', {
		id,
		name: `Guild ${id}`,
		roles: [{ id: 'r1', name: 'Mod' }],
		emojis: [{ id: 'e1', name: 'wave' }],
		stickers: [{ id: 'st1', name: 'hello' }],
		channels: [
			{ id: 'cat1', type: 4, name: 'Text' },
			{ id: 'c1', type: 0, name: 'general', parent_id: 'cat1' },
			{ id: 'v1', type: 2, name: 'Voice', parent_id: 'cat1' },
			{ id: 'v2', type: 2, name: 'Voice 2' },
		],
		threads: [{ id: 't1', type: 11, name: 'thread', parent_id: 'c1' }],
		members: [
			{
				user: { id: 'u1', username: 'alice' },
				roles: ['r1'],
				nick: null,
				premium_since: null,
				communication_disabled_until: null,
			},
		],
		voice_states: [{ user_id: 'u1', channel_id: 'v1', self_stream: false }],
		presences: [{ user: { id: 'u1' }, status: 'online', activities: [] }],
		stage_instances: [],
		guild_scheduled_events: [{ id: 'ev1', guild_id: id, name: 'Event' }],
		soundboard_sounds: [{ sound_id: 'snd1', guild_id: id, name: 'boom' }],
		...overrides,
	});
}
