import { GatewayDispatchEvents, GatewayIntentBits } from 'discord.js';
import { describe, expect, it } from 'vitest';
import { CATEGORIES } from '../../shared/events/categories';
import {
	EVENT_CATALOG,
	eventsInCategory,
	eventsRequiring,
	eventsWithFilter,
	getEventDefinition,
} from '../../shared/events/catalog';

const kinds = (kind: string) => EVENT_CATALOG.filter((definition) => definition.kind === kind);

describe('EVENT_CATALOG', () => {
	it('lists the interaction events without intents', () => {
		for (const name of ['buttonClick', 'selectMenu', 'modalSubmit']) {
			expect(getEventDefinition(name)).toMatchObject({
				packets: ['INTERACTION_CREATE'],
				intents: [],
				filters: ['guild', 'channel', 'user', 'role', 'scope'],
				kind: 'interaction',
				category: 'interaction',
			});
		}
	});

	it('defines 108 events with unique names', () => {
		expect(EVENT_CATALOG).toHaveLength(108);
		expect(new Set(EVENT_CATALOG.map((definition) => definition.name)).size).toBe(108);
	});

	it('counts the events by kind', () => {
		expect(kinds('gateway')).toHaveLength(76);
		expect(kinds('derived')).toHaveLength(25);
		expect(kinds('interaction')).toHaveLength(6);
		expect(kinds('raw')).toHaveLength(1);
	});

	it('puts every event in a known category, with a label unique inside it', () => {
		const known = new Set<string>(CATEGORIES.map((category) => category.value));
		for (const definition of EVENT_CATALOG) {
			expect(known.has(definition.category), definition.name).toBe(true);
		}
		for (const category of CATEGORIES) {
			const events = eventsInCategory(category.value);
			expect(events.length, category.value).toBeGreaterThan(0);
			expect(new Set(events.map((definition) => definition.displayName)).size, category.value).toBe(
				events.length,
			);
		}
	});

	it('labels events inside their category, without the old "Category:" prefix', () => {
		for (const definition of EVENT_CATALOG) {
			expect(definition.displayName, definition.name).not.toContain(':');
			expect(definition.displayName, definition.name).toMatch(/^[A-Z]/);
		}
		expect(getEventDefinition('messageCreate')?.displayName).toBe('Created');
		expect(getEventDefinition('guildMemberAdd')?.displayName).toBe('Member Joined');
		expect(getEventDefinition('guildUpdate')?.displayName).toBe('Updated');
		expect(getEventDefinition('roleCreate')?.displayName).toBe('Role Created');
	});

	it('marks derived events, and only them, with "(derived)"', () => {
		for (const definition of EVENT_CATALOG) {
			expect(definition.displayName.endsWith(' (derived)'), definition.name).toBe(
				definition.kind === 'derived',
			);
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

	it('covers every gateway packet', () => {
		const covered = new Set<string>(EVENT_CATALOG.flatMap((definition) => definition.packets));
		const missing = Object.values(GatewayDispatchEvents).filter(
			(packetType) => !covered.has(packetType),
		);
		expect(missing).toEqual([]);
	});

	it('gives every gateway event a packet of its own name', () => {
		for (const definition of kinds('gateway')) {
			expect(definition.packets, definition.name).toHaveLength(1);
		}
	});

	it('only leaves raw and the connection events without packets', () => {
		const packetless = EVENT_CATALOG.filter((definition) => definition.packets.length === 0)
			.map((definition) => definition.name)
			.sort();
		expect(packetless).toEqual([
			'botDisconnected',
			'botError',
			'botInvalidSession',
			'botReconnecting',
			'raw',
		]);
	});

	it('flags the derived events', () => {
		expect(
			kinds('derived')
				.map((definition) => definition.name)
				.sort(),
		).toEqual([
			'botDisconnected',
			'botError',
			'botInvalidSession',
			'botReconnecting',
			'dmReceived',
			'emojiCreate',
			'emojiDelete',
			'emojiUpdate',
			'guildAvailable',
			'guildUnavailable',
			'memberBoostEnd',
			'memberBoostStart',
			'memberNicknameChanged',
			'memberRoleAdded',
			'memberRoleRemoved',
			'memberTimeout',
			'messageMentionsBot',
			'stickerCreate',
			'stickerDelete',
			'stickerUpdate',
			'streamEnd',
			'streamStart',
			'voiceJoin',
			'voiceLeave',
			'voiceMove',
		]);
	});

	it('finds events by name', () => {
		expect(getEventDefinition('messageCreate')?.category).toBe('message');
		expect(getEventDefinition('connectionStatus')).toBeUndefined();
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
