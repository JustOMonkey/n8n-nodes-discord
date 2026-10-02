import { GatewayDispatchEvents, GatewayIntentBits } from 'discord.js';
import { describe, expect, it } from 'vitest';
import {
	EVENT_CATALOG,
	eventsRequiring,
	eventsWithFilter,
	getEventDefinition,
} from '../../shared/events/catalog';

describe('EVENT_CATALOG', () => {
	it('lists the interaction events without intents', () => {
		for (const name of ['buttonClick', 'selectMenu', 'modalSubmit']) {
			expect(getEventDefinition(name)).toMatchObject({
				packets: ['INTERACTION_CREATE'],
				intents: [],
				filters: ['guild', 'channel', 'user', 'role', 'scope'],
				derived: false,
			});
		}
	});

	it('defines 101 events with unique names and labels', () => {
		expect(EVENT_CATALOG).toHaveLength(101);
		expect(new Set(EVENT_CATALOG.map((definition) => definition.name)).size).toBe(101);
		expect(new Set(EVENT_CATALOG.map((definition) => definition.displayName)).size).toBe(101);
	});

	it('prefixes every label with its category', () => {
		for (const definition of EVENT_CATALOG) {
			expect(definition.displayName).toMatch(/^[A-Z][A-Za-z ]+: [A-Z]/);
		}
	});

	it('only references real gateway packets', () => {
		const known = new Set<string>(Object.values(GatewayDispatchEvents));
		for (const definition of EVENT_CATALOG) {
			for (const packetType of definition.packets) {
				expect(known.has(packetType)).toBe(true);
			}
		}
	});

	it('covers every gateway packet except those handled elsewhere', () => {
		const covered = new Set<string>(EVENT_CATALOG.flatMap((definition) => definition.packets));
		const handledElsewhere = new Set(['READY', 'RESUMED', 'RATE_LIMITED', 'CHANNEL_INFO']);
		const missing = Object.values(GatewayDispatchEvents).filter(
			(packetType) => !covered.has(packetType) && !handledElsewhere.has(packetType),
		);
		expect(missing).toEqual([]);
	});

	it('only leaves connection and raw events without packets', () => {
		const packetless = EVENT_CATALOG.filter((definition) => definition.packets.length === 0)
			.map((definition) => definition.name)
			.sort();
		expect(packetless).toEqual(['connectionStatus', 'raw']);
	});

	it('flags the derived events', () => {
		const derived = EVENT_CATALOG.filter((definition) => definition.derived)
			.map((definition) => definition.name)
			.sort();
		expect(derived).toEqual([
			'dmReceived',
			'memberBoostEnd',
			'memberBoostStart',
			'memberNicknameChanged',
			'memberRoleAdded',
			'memberRoleRemoved',
			'memberTimeout',
			'messageMentionsBot',
			'streamEnd',
			'streamStart',
			'voiceJoin',
			'voiceLeave',
			'voiceMove',
		]);
	});

	it('finds events by name', () => {
		expect(getEventDefinition('messageCreate')?.displayName).toBe('Message: Created');
		expect(getEventDefinition('nope')).toBeUndefined();
	});

	it('lists the events that only a privileged intent enables', () => {
		const members = eventsRequiring(GatewayIntentBits.GuildMembers);
		expect(members).toContain('guildMemberAdd');
		expect(members).toContain('memberRoleAdded');
		expect(members).toContain('threadMembersUpdate');
		expect(members).not.toContain('messageCreate');
		expect(members).not.toContain('guildMembersChunk');
		expect(eventsRequiring(GatewayIntentBits.GuildPresences)).toEqual(['presenceUpdate']);
	});

	it('lists the events supporting a filter, in catalog order', () => {
		expect(eventsWithFilter('content')).toEqual([
			'messageCreate',
			'messageUpdate',
			'messageMentionsBot',
			'dmReceived',
			'autoModerationActionExecution',
		]);
	});
});
