import { GatewayDispatchEvents as G, GatewayIntentBits as I } from 'discord.js';
import {
	CATEGORY_OF,
	DERIVED_EVENTS,
	KEPT_PREFIXES,
	LABEL_OVERRIDES,
	type EventCategory,
	type EventKind,
} from './categories';

export type FilterKey =
	| 'guild'
	| 'channel'
	| 'user'
	| 'role'
	| 'ignoreBots'
	| 'ignoreWebhooks'
	| 'ignoreSystem'
	| 'scope'
	| 'content'
	| 'mentionsBot'
	| 'hasAttachments'
	| 'emoji'
	| 'auditAction'
	| 'channelType'
	| 'gatewayType';

export interface EventDefinition {
	/** Stable identifier stored in workflows (the discord.js event name when one exists). */
	readonly name: string;
	/** Label inside its category, e.g. "Created"; computed events end with "(derived)". */
	readonly displayName: string;
	readonly category: EventCategory;
	/** `derived` events are computed by this package instead of being one Discord packet. */
	readonly kind: EventKind;
	readonly description: string;
	/** Gateway packets that can produce the event (empty for connection and raw events). */
	readonly packets: readonly G[];
	/** Discord sends the packets when any of these intents is enabled; empty means none needed. */
	readonly intents: readonly I[];
	readonly filters: readonly FilterKey[];
}

/** An entry as written below; its category, kind and final label are computed from its name. */
interface EventSource {
	readonly name: string;
	/** "Old category: Label", turned into the final label by `labelOf`. */
	readonly displayName: string;
	readonly description: string;
	readonly packets: readonly G[];
	readonly intents: readonly I[];
	readonly filters: readonly FilterKey[];
}

const MESSAGE_INTENTS = [I.GuildMessages, I.DirectMessages];
const REACTION_INTENTS = [I.GuildMessageReactions, I.DirectMessageReactions];
const POLL_INTENTS = [I.GuildMessagePolls, I.DirectMessagePolls];
const TYPING_INTENTS = [I.GuildMessageTyping, I.DirectMessageTyping];

const MESSAGE_FILTERS: FilterKey[] = [
	'guild',
	'channel',
	'user',
	'role',
	'ignoreBots',
	'ignoreWebhooks',
	'ignoreSystem',
	'scope',
	'content',
	'mentionsBot',
	'hasAttachments',
];
const MESSAGE_REF_FILTERS: FilterKey[] = ['guild', 'channel', 'scope'];
const REACTION_FILTERS: FilterKey[] = [
	'guild',
	'channel',
	'user',
	'role',
	'ignoreBots',
	'scope',
	'emoji',
];
const MEMBER_FILTERS: FilterKey[] = ['guild', 'user', 'role', 'ignoreBots'];
const VOICE_FILTERS: FilterKey[] = ['guild', 'channel', 'user', 'role', 'ignoreBots'];
const CHANNEL_FILTERS: FilterKey[] = ['guild', 'channel', 'channelType'];
const GUILD_FILTERS: FilterKey[] = ['guild'];
const GUILD_CHANNEL_FILTERS: FilterKey[] = ['guild', 'channel'];
const GUILD_USER_FILTERS: FilterKey[] = ['guild', 'user'];
const INTERACTION_FILTERS: FilterKey[] = ['guild', 'channel', 'user', 'role', 'scope'];

function event(
	name: string,
	displayName: string,
	description: string,
	packets: readonly G[],
	intents: readonly I[],
	filters: readonly FilterKey[],
): EventSource {
	return { name, displayName, description, packets, intents, filters };
}

/** An event computed by this package; it must also be listed in DERIVED_EVENTS. */
const derivedEvent = event;

const SOURCES: readonly EventSource[] = [
	// Message
	event(
		'messageCreate',
		'Message: Created',
		'A message was sent in a channel, thread or DM',
		[G.MessageCreate],
		MESSAGE_INTENTS,
		MESSAGE_FILTERS,
	),
	event(
		'messageUpdate',
		'Message: Updated',
		'A message was edited; the previous version is included when cached',
		[G.MessageUpdate],
		MESSAGE_INTENTS,
		MESSAGE_FILTERS,
	),
	event(
		'messageDelete',
		'Message: Deleted',
		'A message was deleted; its content is included when cached',
		[G.MessageDelete],
		MESSAGE_INTENTS,
		MESSAGE_REF_FILTERS,
	),
	event(
		'messageDeleteBulk',
		'Message: Bulk Deleted',
		'Several messages were deleted at once',
		[G.MessageDeleteBulk],
		[I.GuildMessages],
		GUILD_CHANNEL_FILTERS,
	),
	event(
		'messageReactionAdd',
		'Message: Reaction Added',
		'A user reacted to a message',
		[G.MessageReactionAdd],
		REACTION_INTENTS,
		REACTION_FILTERS,
	),
	event(
		'messageReactionRemove',
		'Message: Reaction Removed',
		'A user removed a reaction',
		[G.MessageReactionRemove],
		REACTION_INTENTS,
		REACTION_FILTERS,
	),
	event(
		'messageReactionRemoveAll',
		'Message: All Reactions Removed',
		'Every reaction was removed from a message',
		[G.MessageReactionRemoveAll],
		REACTION_INTENTS,
		MESSAGE_REF_FILTERS,
	),
	event(
		'messageReactionRemoveEmoji',
		'Message: Emoji Reactions Removed',
		'Every reaction with one emoji was removed from a message',
		[G.MessageReactionRemoveEmoji],
		REACTION_INTENTS,
		[...MESSAGE_REF_FILTERS, 'emoji'],
	),
	event(
		'messagePollVoteAdd',
		'Message: Poll Vote Added',
		'A user voted in a poll',
		[G.MessagePollVoteAdd],
		POLL_INTENTS,
		['guild', 'channel', 'user', 'scope'],
	),
	event(
		'messagePollVoteRemove',
		'Message: Poll Vote Removed',
		'A user removed a poll vote',
		[G.MessagePollVoteRemove],
		POLL_INTENTS,
		['guild', 'channel', 'user', 'scope'],
	),
	event(
		'typingStart',
		'Message: Typing Started',
		'A user started typing',
		[G.TypingStart],
		TYPING_INTENTS,
		['guild', 'channel', 'user', 'role', 'ignoreBots', 'scope'],
	),
	event(
		'channelPinsUpdate',
		'Message: Pins Updated',
		'A message was pinned or unpinned',
		[G.ChannelPinsUpdate],
		[I.Guilds, I.DirectMessages],
		MESSAGE_REF_FILTERS,
	),
	derivedEvent(
		'messageMentionsBot',
		'Message: Bot Mentioned',
		'A message mentioning the bot was sent',
		[G.MessageCreate],
		MESSAGE_INTENTS,
		MESSAGE_FILTERS,
	),
	derivedEvent(
		'dmReceived',
		'Message: Direct Message Received',
		'A direct message was sent to the bot',
		[G.MessageCreate],
		[I.DirectMessages],
		['user', 'ignoreBots', 'content', 'hasAttachments'],
	),
	// Member
	event(
		'guildMemberAdd',
		'Member: Joined',
		'A user joined a server',
		[G.GuildMemberAdd],
		[I.GuildMembers],
		MEMBER_FILTERS,
	),
	event(
		'guildMemberUpdate',
		'Member: Updated',
		'Roles, nickname, avatar, timeout, boost or onboarding state changed',
		[G.GuildMemberUpdate],
		[I.GuildMembers],
		MEMBER_FILTERS,
	),
	event(
		'guildMemberRemove',
		'Member: Left',
		'A member left or was kicked or banned; the member is included when cached',
		[G.GuildMemberRemove],
		[I.GuildMembers],
		['guild', 'user', 'ignoreBots'],
	),
	event(
		'guildMembersChunk',
		'Member: Members Chunk Received',
		'A batch of members answering a member request',
		[G.GuildMembersChunk],
		[],
		GUILD_FILTERS,
	),
	derivedEvent(
		'memberRoleAdded',
		'Member: Role Added',
		'A role was added to a member (one item per role)',
		[G.GuildMemberUpdate],
		[I.GuildMembers],
		MEMBER_FILTERS,
	),
	derivedEvent(
		'memberRoleRemoved',
		'Member: Role Removed',
		'A role was removed from a member (one item per role)',
		[G.GuildMemberUpdate],
		[I.GuildMembers],
		MEMBER_FILTERS,
	),
	derivedEvent(
		'memberTimeout',
		'Member: Timed Out',
		'A member received a timeout',
		[G.GuildMemberUpdate],
		[I.GuildMembers],
		MEMBER_FILTERS,
	),
	derivedEvent(
		'memberBoostStart',
		'Member: Started Boosting',
		'A member started boosting the server',
		[G.GuildMemberUpdate],
		[I.GuildMembers],
		MEMBER_FILTERS,
	),
	derivedEvent(
		'memberBoostEnd',
		'Member: Stopped Boosting',
		'A member stopped boosting the server',
		[G.GuildMemberUpdate],
		[I.GuildMembers],
		MEMBER_FILTERS,
	),
	derivedEvent(
		'memberNicknameChanged',
		'Member: Nickname Changed',
		'The server nickname of a member changed',
		[G.GuildMemberUpdate],
		[I.GuildMembers],
		MEMBER_FILTERS,
	),
	event(
		'presenceUpdate',
		'Member: Presence Updated',
		'Status, activity or client of a member changed',
		[G.PresenceUpdate],
		[I.GuildPresences],
		MEMBER_FILTERS,
	),
	// Bot
	event(
		'userUpdate',
		'Bot: Profile Updated',
		'The bot user name, avatar or banner changed',
		[G.UserUpdate],
		[],
		[],
	),
	event(
		'botReady',
		'Bot: Ready',
		'The bot is connected and ready (also fires once when a workflow starts on a connection that is already up); an active trigger of any event keeps the bot online, this one says so',
		[G.Ready],
		[],
		[],
	),
	event(
		'botResumed',
		'Bot: Resumed',
		'The gateway session resumed after a short interruption, without missing events',
		[G.Resumed],
		[],
		[],
	),
	derivedEvent(
		'botReconnecting',
		'Bot: Reconnecting',
		'Discord asked the bot to reconnect, or the connection was lost; the library reconnects by itself',
		[],
		[],
		[],
	),
	derivedEvent(
		'botDisconnected',
		'Bot: Disconnected',
		'The gateway connection was closed; the library reconnects by itself unless the close was fatal',
		[],
		[],
		[],
	),
	derivedEvent(
		'botInvalidSession',
		'Bot: Invalid Session',
		'Discord invalidated the gateway session; n8n reactivates the workflow',
		[],
		[],
		[],
	),
	derivedEvent(
		'botError',
		'Bot: Error',
		'The gateway connection reported an error',
		[],
		[],
		[],
	),
	event(
		'rateLimited',
		'Bot: Rate Limited',
		'Discord rate limited a gateway request of the bot, such as a member chunk request',
		[G.RateLimited],
		[],
		[],
	),
	// Server
	event(
		'guildCreate',
		'Server: Bot Added',
		'The bot joined a server',
		[G.GuildCreate],
		[I.Guilds],
		GUILD_FILTERS,
	),
	event(
		'guildDelete',
		'Server: Bot Removed',
		'The bot left or was removed from a server',
		[G.GuildDelete],
		[I.Guilds],
		GUILD_FILTERS,
	),
	event(
		'guildUpdate',
		'Server: Updated',
		'Server settings changed',
		[G.GuildUpdate],
		[I.Guilds],
		GUILD_FILTERS,
	),
	event(
		'guildAvailable',
		'Server: Available Again',
		'A server came back after a Discord outage',
		[G.GuildCreate],
		[I.Guilds],
		GUILD_FILTERS,
	),
	event(
		'guildUnavailable',
		'Server: Unavailable',
		'A server became unavailable because of a Discord outage',
		[G.GuildDelete],
		[I.Guilds],
		GUILD_FILTERS,
	),
	event(
		'guildBanAdd',
		'Server: Member Banned',
		'A user was banned',
		[G.GuildBanAdd],
		[I.GuildModeration],
		GUILD_USER_FILTERS,
	),
	event(
		'guildBanRemove',
		'Server: Member Unbanned',
		'A user was unbanned',
		[G.GuildBanRemove],
		[I.GuildModeration],
		GUILD_USER_FILTERS,
	),
	event(
		'guildAuditLogEntryCreate',
		'Server: Audit Log Entry Created',
		'An action was written to the audit log (needs the View Audit Log permission)',
		[G.GuildAuditLogEntryCreate],
		[I.GuildModeration],
		['guild', 'user', 'auditAction'],
	),
	event(
		'guildIntegrationsUpdate',
		'Server: Integrations Updated',
		'The integrations of a server changed',
		[G.GuildIntegrationsUpdate],
		[I.GuildIntegrations],
		GUILD_FILTERS,
	),
	event(
		'integrationCreate',
		'Server: Integration Created',
		'An integration was added to a server',
		[G.IntegrationCreate],
		[I.GuildIntegrations],
		GUILD_FILTERS,
	),
	event(
		'integrationUpdate',
		'Server: Integration Updated',
		'An integration was updated',
		[G.IntegrationUpdate],
		[I.GuildIntegrations],
		GUILD_FILTERS,
	),
	event(
		'integrationDelete',
		'Server: Integration Deleted',
		'An integration was removed',
		[G.IntegrationDelete],
		[I.GuildIntegrations],
		GUILD_FILTERS,
	),
	event(
		'applicationCommandPermissionsUpdate',
		'Server: Command Permissions Updated',
		'The permissions of an application command changed',
		[G.ApplicationCommandPermissionsUpdate],
		[],
		GUILD_FILTERS,
	),
	// Role
	event(
		'roleCreate',
		'Role: Created',
		'A role was created',
		[G.GuildRoleCreate],
		[I.Guilds],
		['guild', 'role'],
	),
	event(
		'roleUpdate',
		'Role: Updated',
		'A role was changed',
		[G.GuildRoleUpdate],
		[I.Guilds],
		['guild', 'role'],
	),
	event(
		'roleDelete',
		'Role: Deleted',
		'A role was deleted',
		[G.GuildRoleDelete],
		[I.Guilds],
		['guild', 'role'],
	),
	// Channel
	event(
		'channelCreate',
		'Channel: Created',
		'A channel or category was created',
		[G.ChannelCreate],
		[I.Guilds],
		CHANNEL_FILTERS,
	),
	event(
		'channelUpdate',
		'Channel: Updated',
		'A channel or category was changed',
		[G.ChannelUpdate],
		[I.Guilds],
		CHANNEL_FILTERS,
	),
	event(
		'channelDelete',
		'Channel: Deleted',
		'A channel or category was deleted',
		[G.ChannelDelete],
		[I.Guilds],
		CHANNEL_FILTERS,
	),
	event(
		'channelInfo',
		'Channel: Info',
		'Discord answered a request for channel information of the bot, such as voice channel status',
		[G.ChannelInfo],
		[],
		['guild'],
	),
	event(
		'webhooksUpdate',
		'Channel: Webhooks Updated',
		'The webhooks of a channel changed',
		[G.WebhooksUpdate],
		[I.GuildWebhooks],
		GUILD_CHANNEL_FILTERS,
	),
	// Thread
	event(
		'threadCreate',
		'Thread: Created',
		'A thread or forum post was created',
		[G.ThreadCreate],
		[I.Guilds],
		CHANNEL_FILTERS,
	),
	event(
		'threadUpdate',
		'Thread: Updated',
		'A thread was changed, archived or locked',
		[G.ThreadUpdate],
		[I.Guilds],
		CHANNEL_FILTERS,
	),
	event(
		'threadDelete',
		'Thread: Deleted',
		'A thread was deleted',
		[G.ThreadDelete],
		[I.Guilds],
		CHANNEL_FILTERS,
	),
	event(
		'threadListSync',
		'Thread: List Synced',
		'The bot gained access to a channel and received its active threads',
		[G.ThreadListSync],
		[I.Guilds],
		GUILD_FILTERS,
	),
	event(
		'threadMemberUpdate',
		'Thread: Bot Membership Updated',
		'The thread membership of the bot changed',
		[G.ThreadMemberUpdate],
		[I.Guilds],
		GUILD_CHANNEL_FILTERS,
	),
	event(
		'threadMembersUpdate',
		'Thread: Members Updated',
		'Users were added to or removed from a thread',
		[G.ThreadMembersUpdate],
		[I.GuildMembers],
		GUILD_CHANNEL_FILTERS,
	),
	// Voice
	event(
		'voiceStateUpdate',
		'Voice: State Updated',
		'A member joined, left, moved, muted, deafened, streamed or started video',
		[G.VoiceStateUpdate],
		[I.GuildVoiceStates],
		VOICE_FILTERS,
	),
	derivedEvent(
		'voiceJoin',
		'Voice: Member Joined Channel',
		'A member joined a voice channel',
		[G.VoiceStateUpdate],
		[I.GuildVoiceStates],
		VOICE_FILTERS,
	),
	derivedEvent(
		'voiceLeave',
		'Voice: Member Left Channel',
		'A member left a voice channel',
		[G.VoiceStateUpdate],
		[I.GuildVoiceStates],
		VOICE_FILTERS,
	),
	derivedEvent(
		'voiceMove',
		'Voice: Member Moved Channel',
		'A member moved to another voice channel',
		[G.VoiceStateUpdate],
		[I.GuildVoiceStates],
		VOICE_FILTERS,
	),
	derivedEvent(
		'streamStart',
		'Voice: Stream Started',
		'A member started streaming (Go Live)',
		[G.VoiceStateUpdate],
		[I.GuildVoiceStates],
		VOICE_FILTERS,
	),
	derivedEvent(
		'streamEnd',
		'Voice: Stream Ended',
		'A member stopped streaming',
		[G.VoiceStateUpdate],
		[I.GuildVoiceStates],
		VOICE_FILTERS,
	),
	event(
		'voiceChannelEffectSend',
		'Voice: Effect Sent',
		'An emoji or soundboard effect was sent in a voice channel',
		[G.VoiceChannelEffectSend],
		[I.GuildVoiceStates],
		['guild', 'channel', 'user', 'emoji'],
	),
	event(
		'voiceServerUpdate',
		'Voice: Server Updated',
		'The voice server of a server changed',
		[G.VoiceServerUpdate],
		[],
		GUILD_FILTERS,
	),
	event(
		'voiceChannelStatusUpdate',
		'Voice: Channel Status Updated',
		'The status text of a voice channel changed',
		[G.VoiceChannelStatusUpdate],
		[I.Guilds],
		GUILD_CHANNEL_FILTERS,
	),
	event(
		'voiceChannelStartTimeUpdate',
		'Voice: Channel Start Time Updated',
		'A voice channel session started or ended',
		[G.VoiceChannelStartTimeUpdate],
		[I.Guilds],
		GUILD_CHANNEL_FILTERS,
	),
	// Stage
	event(
		'stageInstanceCreate',
		'Stage: Started',
		'A stage went live',
		[G.StageInstanceCreate],
		[I.Guilds],
		GUILD_CHANNEL_FILTERS,
	),
	event(
		'stageInstanceUpdate',
		'Stage: Updated',
		'A live stage changed',
		[G.StageInstanceUpdate],
		[I.Guilds],
		GUILD_CHANNEL_FILTERS,
	),
	event(
		'stageInstanceDelete',
		'Stage: Ended',
		'A stage ended',
		[G.StageInstanceDelete],
		[I.Guilds],
		GUILD_CHANNEL_FILTERS,
	),
	// Expression
	event(
		'emojiCreate',
		'Expression: Emoji Created',
		'A custom emoji was added',
		[G.GuildEmojisUpdate],
		[I.GuildExpressions],
		GUILD_FILTERS,
	),
	event(
		'emojiUpdate',
		'Expression: Emoji Updated',
		'A custom emoji was changed',
		[G.GuildEmojisUpdate],
		[I.GuildExpressions],
		GUILD_FILTERS,
	),
	event(
		'emojiDelete',
		'Expression: Emoji Deleted',
		'A custom emoji was removed',
		[G.GuildEmojisUpdate],
		[I.GuildExpressions],
		GUILD_FILTERS,
	),
	event(
		'stickerCreate',
		'Expression: Sticker Created',
		'A sticker was added',
		[G.GuildStickersUpdate],
		[I.GuildExpressions],
		GUILD_FILTERS,
	),
	event(
		'stickerUpdate',
		'Expression: Sticker Updated',
		'A sticker was changed',
		[G.GuildStickersUpdate],
		[I.GuildExpressions],
		GUILD_FILTERS,
	),
	event(
		'stickerDelete',
		'Expression: Sticker Deleted',
		'A sticker was removed',
		[G.GuildStickersUpdate],
		[I.GuildExpressions],
		GUILD_FILTERS,
	),
	event(
		'guildSoundboardSoundCreate',
		'Expression: Soundboard Sound Created',
		'A soundboard sound was added',
		[G.GuildSoundboardSoundCreate],
		[I.GuildExpressions],
		GUILD_FILTERS,
	),
	event(
		'guildSoundboardSoundUpdate',
		'Expression: Soundboard Sound Updated',
		'A soundboard sound was changed',
		[G.GuildSoundboardSoundUpdate],
		[I.GuildExpressions],
		GUILD_FILTERS,
	),
	event(
		'guildSoundboardSoundDelete',
		'Expression: Soundboard Sound Deleted',
		'A soundboard sound was removed',
		[G.GuildSoundboardSoundDelete],
		[I.GuildExpressions],
		GUILD_FILTERS,
	),
	event(
		'guildSoundboardSoundsUpdate',
		'Expression: Soundboard Sounds Updated',
		'Several soundboard sounds changed at once',
		[G.GuildSoundboardSoundsUpdate],
		[I.GuildExpressions],
		GUILD_FILTERS,
	),
	event(
		'soundboardSounds',
		'Expression: Soundboard Sounds Received',
		'The answer to a soundboard sounds request',
		[G.SoundboardSounds],
		[],
		GUILD_FILTERS,
	),
	// Invite
	event(
		'inviteCreate',
		'Invite: Created',
		'An invite was created',
		[G.InviteCreate],
		[I.GuildInvites],
		['guild', 'channel', 'user'],
	),
	event(
		'inviteDelete',
		'Invite: Deleted',
		'An invite was deleted or expired',
		[G.InviteDelete],
		[I.GuildInvites],
		GUILD_CHANNEL_FILTERS,
	),
	// Scheduled Event
	event(
		'guildScheduledEventCreate',
		'Scheduled Event: Created',
		'A scheduled event was created',
		[G.GuildScheduledEventCreate],
		[I.GuildScheduledEvents],
		GUILD_CHANNEL_FILTERS,
	),
	event(
		'guildScheduledEventUpdate',
		'Scheduled Event: Updated',
		'A scheduled event was changed, started or ended',
		[G.GuildScheduledEventUpdate],
		[I.GuildScheduledEvents],
		GUILD_CHANNEL_FILTERS,
	),
	event(
		'guildScheduledEventDelete',
		'Scheduled Event: Deleted',
		'A scheduled event was deleted',
		[G.GuildScheduledEventDelete],
		[I.GuildScheduledEvents],
		GUILD_CHANNEL_FILTERS,
	),
	event(
		'guildScheduledEventUserAdd',
		'Scheduled Event: User Subscribed',
		'A user subscribed to a scheduled event',
		[G.GuildScheduledEventUserAdd],
		[I.GuildScheduledEvents],
		GUILD_USER_FILTERS,
	),
	event(
		'guildScheduledEventUserRemove',
		'Scheduled Event: User Unsubscribed',
		'A user unsubscribed from a scheduled event',
		[G.GuildScheduledEventUserRemove],
		[I.GuildScheduledEvents],
		GUILD_USER_FILTERS,
	),
	// AutoMod
	event(
		'autoModerationRuleCreate',
		'AutoMod: Rule Created',
		'An AutoMod rule was created',
		[G.AutoModerationRuleCreate],
		[I.AutoModerationConfiguration],
		GUILD_FILTERS,
	),
	event(
		'autoModerationRuleUpdate',
		'AutoMod: Rule Updated',
		'An AutoMod rule was changed',
		[G.AutoModerationRuleUpdate],
		[I.AutoModerationConfiguration],
		GUILD_FILTERS,
	),
	event(
		'autoModerationRuleDelete',
		'AutoMod: Rule Deleted',
		'An AutoMod rule was deleted',
		[G.AutoModerationRuleDelete],
		[I.AutoModerationConfiguration],
		GUILD_FILTERS,
	),
	event(
		'autoModerationActionExecution',
		'AutoMod: Action Executed',
		'AutoMod blocked, flagged or timed out something',
		[G.AutoModerationActionExecution],
		[I.AutoModerationExecution],
		['guild', 'channel', 'user', 'content'],
	),
	// Monetization
	event(
		'entitlementCreate',
		'Monetization: Entitlement Created',
		'A user or server gained an entitlement',
		[G.EntitlementCreate],
		[],
		GUILD_USER_FILTERS,
	),
	event(
		'entitlementUpdate',
		'Monetization: Entitlement Updated',
		'An entitlement was renewed or ended',
		[G.EntitlementUpdate],
		[],
		GUILD_USER_FILTERS,
	),
	event(
		'entitlementDelete',
		'Monetization: Entitlement Deleted',
		'An entitlement was deleted',
		[G.EntitlementDelete],
		[],
		GUILD_USER_FILTERS,
	),
	event(
		'subscriptionCreate',
		'Monetization: Subscription Created',
		'A user subscribed to a SKU',
		[G.SubscriptionCreate],
		[],
		['user'],
	),
	event(
		'subscriptionUpdate',
		'Monetization: Subscription Updated',
		'A subscription changed',
		[G.SubscriptionUpdate],
		[],
		['user'],
	),
	event(
		'subscriptionDelete',
		'Monetization: Subscription Deleted',
		'A subscription was deleted',
		[G.SubscriptionDelete],
		[],
		['user'],
	),
	// Interactions
	event(
		'buttonClick',
		'Interaction: Button Clicked',
		'A user clicked a button of a message sent by the bot',
		[G.InteractionCreate],
		[],
		INTERACTION_FILTERS,
	),
	event(
		'selectMenu',
		'Interaction: Select Menu Used',
		'A user picked values in a string, user, role, mentionable or channel select menu of the bot',
		[G.InteractionCreate],
		[],
		INTERACTION_FILTERS,
	),
	event(
		'modalSubmit',
		'Interaction: Modal Submitted',
		'A user submitted a modal shown by the bot',
		[G.InteractionCreate],
		[],
		INTERACTION_FILTERS,
	),
	event(
		'slashCommand',
		'Command: Slash',
		'A user used a slash command of the bot, or is typing an autocomplete option of it',
		[G.InteractionCreate],
		[],
		INTERACTION_FILTERS,
	),
	event(
		'userCommand',
		'Command: User Context',
		'A user used a user context menu command of the bot',
		[G.InteractionCreate],
		[],
		INTERACTION_FILTERS,
	),
	event(
		'messageCommand',
		'Command: Message Context',
		'A user used a message context menu command of the bot',
		[G.InteractionCreate],
		[],
		INTERACTION_FILTERS,
	),
	// Raw
	event(
		'raw',
		'Raw: Any Gateway Event',
		'Every gateway packet as received, including types without a dedicated event',
		[],
		[],
		['gatewayType', 'guild', 'channel'],
	),
];

/** "Member: Joined" → "Joined" (the category is chosen first), "Member Joined" inside Server. */
function labelOf(source: EventSource, category: EventCategory): string {
	const separator = source.displayName.indexOf(': ');
	const prefix = source.displayName.slice(0, separator);
	const base = source.displayName.slice(separator + 2);
	const label =
		LABEL_OVERRIDES[source.name] ??
		(category === 'guild' && KEPT_PREFIXES.has(prefix) ? `${prefix} ${base}` : base);
	return DERIVED_EVENTS.has(source.name) ? `${label} (derived)` : label;
}

function kindOf(name: string, category: EventCategory): EventKind {
	if (name === 'raw') return 'raw';
	if (category === 'interaction') return 'interaction';
	return DERIVED_EVENTS.has(name) ? 'derived' : 'gateway';
}

export const EVENT_CATALOG: readonly EventDefinition[] = SOURCES.map((source) => {
	const category = CATEGORY_OF[source.name];
	if (category === undefined) {
		throw new Error(`The event ${source.name} has no category`);
	}
	return {
		name: source.name,
		displayName: labelOf(source, category),
		category,
		kind: kindOf(source.name, category),
		description: source.description,
		packets: source.packets,
		intents: source.intents,
		filters: source.filters,
	};
});

export function eventsInCategory(category: EventCategory): EventDefinition[] {
	return EVENT_CATALOG.filter((definition) => definition.category === category);
}

const BY_NAME = new Map(EVENT_CATALOG.map((definition) => [definition.name, definition]));

export function getEventDefinition(name: string): EventDefinition | undefined {
	return BY_NAME.get(name);
}

export function eventsWithFilter(key: FilterKey): string[] {
	return EVENT_CATALOG.filter((definition) => definition.filters.includes(key)).map(
		(definition) => definition.name,
	);
}

/** Events Discord only sends when this one (privileged) intent is enabled. */
export function eventsRequiring(intent: I): string[] {
	return EVENT_CATALOG.filter(
		(definition) =>
			definition.intents.length > 0 && definition.intents.every((required) => required === intent),
	).map((definition) => definition.name);
}
