import { describe, expect, it } from 'vitest';
import { buildContext } from '../../shared/events/context';
import type { JsonObject } from '../../shared/events/json';
import { EntityStore } from '../../shared/events/store';
import type { NormalizedEvent } from '../../shared/events/types';

function storeWithChannels(): EntityStore {
	const store = new EntityStore({ messagesPerChannel: 10, messageLifetimeMs: 0 });
	store.selfUserId = 'bot';
	store.channels.set('cat1', { id: 'cat1', type: 4 });
	store.channels.set('c1', { id: 'c1', type: 0, parent_id: 'cat1' });
	store.channels.set('t1', { id: 't1', type: 11, parent_id: 'c1' });
	return store;
}

const event = (
	name: string,
	data: JsonObject,
	gatewayType = 'MESSAGE_CREATE',
): NormalizedEvent => ({
	name,
	gatewayType,
	data,
	source: data,
});

describe('buildContext', () => {
	it('extracts the facts of a message', () => {
		const context = buildContext(
			event('messageCreate', {
				guild_id: 'g1',
				channel_id: 't1',
				channel_type: 11,
				author: { id: 'u1', bot: false },
				member: { roles: ['r1'] },
				content: 'hi <@bot>',
				mentions: [{ id: 'bot' }],
				attachments: [{ id: 'a1' }],
				type: 0,
			}),
			storeWithChannels(),
		);
		expect(context).toMatchObject({
			gatewayType: 'MESSAGE_CREATE',
			guildId: 'g1',
			channelIds: ['t1', 'c1', 'cat1'],
			channelType: 11,
			userId: 'u1',
			roleIds: ['r1'],
			isBot: false,
			isWebhook: false,
			isSystem: false,
			isSelf: false,
			isDm: false,
			content: 'hi <@bot>',
			attachmentCount: 1,
			mentionsBot: true,
		});
	});

	it('flags system messages, webhooks, bots and the bot itself', () => {
		const store = storeWithChannels();
		expect(
			buildContext(
				event('messageCreate', { channel_id: 'c1', type: 7, author: { id: 'u1' } }),
				store,
			).isSystem,
		).toBe(true);
		expect(
			buildContext(
				event('messageCreate', { channel_id: 'c1', type: 19, author: { id: 'u1' } }),
				store,
			).isSystem,
		).toBe(false);
		expect(
			buildContext(
				event('messageCreate', { channel_id: 'c1', webhook_id: 'w1', author: { id: 'w1' } }),
				store,
			).isWebhook,
		).toBe(true);
		expect(
			buildContext(
				event('messageCreate', { channel_id: 'c1', author: { id: 'u2', bot: true } }),
				store,
			).isBot,
		).toBe(true);
		expect(
			buildContext(event('messageCreate', { channel_id: 'c1', author: { id: 'bot' } }), store)
				.isSelf,
		).toBe(true);
	});

	it('treats a message without server as a DM', () => {
		const context = buildContext(
			event('dmReceived', { channel_id: 'dm1', author: { id: 'u1' } }),
			storeWithChannels(),
		);
		expect(context.isDm).toBe(true);
		expect(context.guildId).toBeUndefined();
	});

	it('uses the entity id for server and channel events', () => {
		const store = storeWithChannels();
		expect(
			buildContext(event('guildUpdate', { id: 'g1', name: 'x' }, 'GUILD_UPDATE'), store).guildId,
		).toBe('g1');
		const channel = buildContext(
			event(
				'channelUpdate',
				{ id: 'c1', guild_id: 'g1', parent_id: 'cat1', type: 0 },
				'CHANNEL_UPDATE',
			),
			store,
		);
		expect(channel.channelIds).toEqual(['c1', 'cat1']);
		expect(channel.channelType).toBe(0);
	});

	it('uses the changed role for role events', () => {
		const store = storeWithChannels();
		expect(
			buildContext(
				event('roleUpdate', { guild_id: 'g1', role: { id: 'r5' } }, 'GUILD_ROLE_UPDATE'),
				store,
			).roleIds,
		).toEqual(['r5']);
		expect(
			buildContext(
				event('roleDelete', { guild_id: 'g1', role_id: 'r6' }, 'GUILD_ROLE_DELETE'),
				store,
			).roleIds,
		).toEqual(['r6']);
		expect(
			buildContext(
				event(
					'memberRoleAdded',
					{ guild_id: 'g1', user: { id: 'u1' }, roles: ['r1', 'r7'], role_id: 'r7' },
					'GUILD_MEMBER_UPDATE',
				),
				store,
			).roleIds,
		).toEqual(['r7']);
		expect(
			buildContext(
				event(
					'guildMemberUpdate',
					{ guild_id: 'g1', user: { id: 'u1' }, roles: ['r1', 'r7'] },
					'GUILD_MEMBER_UPDATE',
				),
				store,
			).roleIds,
		).toEqual(['r1', 'r7']);
	});

	it('includes the previous channel of voice moves', () => {
		const context = buildContext(
			event(
				'voiceMove',
				{ guild_id: 'g1', user_id: 'u1', channel_id: 'v2', previous_channel_id: 'v1' },
				'VOICE_STATE_UPDATE',
			),
			storeWithChannels(),
		);
		expect(context.channelIds).toEqual(['v2', 'v1']);
		expect(context.userId).toBe('u1');
	});

	it('reads emojis, audit actions and connection statuses', () => {
		const store = storeWithChannels();
		expect(
			buildContext(
				event('messageReactionAdd', {
					channel_id: 'c1',
					user_id: 'u1',
					emoji: { id: null, name: '👍' },
				}),
				store,
			).emoji,
		).toEqual({ id: undefined, name: '👍' });
		expect(
			buildContext(
				event('guildAuditLogEntryCreate', { guild_id: 'g1', user_id: 'u1', action_type: 22 }),
				store,
			).auditActionType,
		).toBe(22);
		expect(
			buildContext(event('connectionStatus', { status: 'reconnecting' }, ''), store)
				.connectionStatus,
		).toBe('reconnecting');
	});
});

describe('buildContext: events about the bot itself', () => {
	it('does not treat the bot thread membership update as caused by the bot', () => {
		const context = buildContext(
			event(
				'threadMemberUpdate',
				{ id: 't1', guild_id: 'g1', user_id: 'bot', join_timestamp: 'x' },
				'THREAD_MEMBER_UPDATE',
			),
			storeWithChannels(),
		);
		expect(context.isSelf).toBe(false);
		expect(context.channelIds).toEqual(['t1', 'c1', 'cat1']);
	});
});
