import { describe, expect, it } from 'vitest';
import { hydrationNonce } from '../../shared/events/handlers/members';
import { EventPipeline } from '../../shared/events/pipeline';
import { EntityStore, scopedKey } from '../../shared/events/store';
import type { NormalizedEvent } from '../../shared/events/types';
import { guildCreatePacket, packet, readyPacket } from '../helpers/packets';

/** GUILD_CREATE as Discord sends it without the Presence intent: only the bot and voice users. */
function realisticGuildCreate() {
	return guildCreatePacket('g1', {
		member_count: 3,
		members: [{ user: { id: 'bot', bot: true }, roles: [] }],
		voice_states: [],
		presences: [],
	});
}

function started() {
	const store = new EntityStore({ messagesPerChannel: 10, messageLifetimeMs: 0 });
	const pipeline = new EventPipeline(store);
	pipeline.ingest(readyPacket(['g1']));
	pipeline.ingest(realisticGuildCreate());
	return { store, pipeline };
}

const names = (events: NormalizedEvent[]) => events.map((event) => event.name);

function hydrationChunk(nonce: string) {
	return packet('GUILD_MEMBERS_CHUNK', {
		guild_id: 'g1',
		nonce,
		chunk_index: 0,
		chunk_count: 1,
		members: [
			{ user: { id: 'u1' }, roles: ['r1'], nick: null },
			{ user: { id: 'u2' }, roles: [], nick: null },
		],
	});
}

describe('member hydration', () => {
	it('builds a nonce within the 32 characters Discord accepts', () => {
		expect(hydrationNonce('123456789012345678')).toBe('n8n-hydrate-123456789012345678');
		expect(hydrationNonce('1234567890123456789').length).toBeLessThanOrEqual(32);
	});

	it('stores hydration chunks without emitting member chunk events', () => {
		const { store, pipeline } = started();
		expect(names(pipeline.ingest(hydrationChunk(hydrationNonce('g1'))))).toEqual(['raw']);
		expect(store.members.get(scopedKey('g1', 'u1'))).toMatchObject({
			roles: ['r1'],
			guild_id: 'g1',
		});
	});

	it('still emits chunks requested by someone else', () => {
		const { pipeline } = started();
		expect(names(pipeline.ingest(hydrationChunk('other')))).toEqual(['guildMembersChunk', 'raw']);
	});

	it('detects the first role change of a member loaded by hydration', () => {
		const { pipeline } = started();
		pipeline.ingest(hydrationChunk(hydrationNonce('g1')));
		const events = pipeline.ingest(
			packet('GUILD_MEMBER_UPDATE', {
				guild_id: 'g1',
				user: { id: 'u1' },
				roles: ['r1', 'r2'],
				nick: null,
			}),
		);
		expect(events.find((event) => event.name === 'memberRoleAdded')?.data.role_id).toBe('r2');
	});
});
