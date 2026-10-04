import { GatewayDispatchEvents } from 'discord.js';
import { scopedKey } from '../store';
import { passThrough, storeCreated, storeRemoved, storeUpdated, type HandlerMap } from './helpers';

export const miscHandlers: HandlerMap = {
	[GatewayDispatchEvents.Resumed]: passThrough('botResumed'),
	[GatewayDispatchEvents.RateLimited]: passThrough('rateLimited'),
	[GatewayDispatchEvents.ChannelInfo]: passThrough('channelInfo'),
	[GatewayDispatchEvents.InviteCreate]: passThrough('inviteCreate'),
	[GatewayDispatchEvents.InviteDelete]: passThrough('inviteDelete'),
	[GatewayDispatchEvents.GuildScheduledEventCreate]: (packet, { store }) =>
		storeCreated(store.scheduledEvents, packet.d.id, 'guildScheduledEventCreate', packet, packet.d),
	[GatewayDispatchEvents.GuildScheduledEventUpdate]: (packet, { store }) =>
		storeUpdated(store.scheduledEvents, packet.d.id, 'guildScheduledEventUpdate', packet, packet.d),
	[GatewayDispatchEvents.GuildScheduledEventDelete]: (packet, { store }) =>
		storeRemoved(store.scheduledEvents, packet.d.id, 'guildScheduledEventDelete', packet, packet.d),
	[GatewayDispatchEvents.GuildScheduledEventUserAdd]: passThrough('guildScheduledEventUserAdd'),
	[GatewayDispatchEvents.GuildScheduledEventUserRemove]: passThrough(
		'guildScheduledEventUserRemove',
	),
	[GatewayDispatchEvents.AutoModerationRuleCreate]: (packet, { store }) =>
		storeCreated(store.autoModRules, packet.d.id, 'autoModerationRuleCreate', packet, packet.d),
	[GatewayDispatchEvents.AutoModerationRuleUpdate]: (packet, { store }) =>
		storeUpdated(store.autoModRules, packet.d.id, 'autoModerationRuleUpdate', packet, packet.d),
	[GatewayDispatchEvents.AutoModerationRuleDelete]: (packet, { store }) =>
		storeRemoved(store.autoModRules, packet.d.id, 'autoModerationRuleDelete', packet, packet.d),
	[GatewayDispatchEvents.AutoModerationActionExecution]: passThrough(
		'autoModerationActionExecution',
	),
	[GatewayDispatchEvents.IntegrationCreate]: (packet, { store }) =>
		storeCreated(
			store.integrations,
			scopedKey(packet.d.guild_id, packet.d.id),
			'integrationCreate',
			packet,
			packet.d,
		),
	[GatewayDispatchEvents.IntegrationUpdate]: (packet, { store }) =>
		storeUpdated(
			store.integrations,
			scopedKey(packet.d.guild_id, packet.d.id),
			'integrationUpdate',
			packet,
			packet.d,
		),
	[GatewayDispatchEvents.IntegrationDelete]: (packet, { store }) =>
		storeRemoved(
			store.integrations,
			scopedKey(packet.d.guild_id, packet.d.id),
			'integrationDelete',
			packet,
			packet.d,
		),
	[GatewayDispatchEvents.EntitlementCreate]: (packet, { store }) =>
		storeCreated(store.entitlements, packet.d.id, 'entitlementCreate', packet, packet.d),
	[GatewayDispatchEvents.EntitlementUpdate]: (packet, { store }) =>
		storeUpdated(store.entitlements, packet.d.id, 'entitlementUpdate', packet, packet.d),
	[GatewayDispatchEvents.EntitlementDelete]: (packet, { store }) =>
		storeRemoved(store.entitlements, packet.d.id, 'entitlementDelete', packet, packet.d),
	[GatewayDispatchEvents.SubscriptionCreate]: (packet, { store }) =>
		storeCreated(store.subscriptions, packet.d.id, 'subscriptionCreate', packet, packet.d),
	[GatewayDispatchEvents.SubscriptionUpdate]: (packet, { store }) =>
		storeUpdated(store.subscriptions, packet.d.id, 'subscriptionUpdate', packet, packet.d),
	[GatewayDispatchEvents.SubscriptionDelete]: (packet, { store }) =>
		storeRemoved(store.subscriptions, packet.d.id, 'subscriptionDelete', packet, packet.d),
	[GatewayDispatchEvents.ApplicationCommandPermissionsUpdate]: passThrough(
		'applicationCommandPermissionsUpdate',
	),
};
