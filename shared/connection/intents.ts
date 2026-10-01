import { GatewayIntentBits } from 'discord.js';
import type { PrivilegedIntents } from './options';

/** Always requested, so adding a trigger never forces a reconnection with new intents. */
export const NON_PRIVILEGED_INTENTS: readonly GatewayIntentBits[] = [
	GatewayIntentBits.Guilds,
	GatewayIntentBits.GuildModeration,
	GatewayIntentBits.GuildExpressions,
	GatewayIntentBits.GuildIntegrations,
	GatewayIntentBits.GuildWebhooks,
	GatewayIntentBits.GuildInvites,
	GatewayIntentBits.GuildVoiceStates,
	GatewayIntentBits.GuildMessages,
	GatewayIntentBits.GuildMessageReactions,
	GatewayIntentBits.GuildMessageTyping,
	GatewayIntentBits.DirectMessages,
	GatewayIntentBits.DirectMessageReactions,
	GatewayIntentBits.DirectMessageTyping,
	GatewayIntentBits.GuildScheduledEvents,
	GatewayIntentBits.AutoModerationConfiguration,
	GatewayIntentBits.AutoModerationExecution,
	GatewayIntentBits.GuildMessagePolls,
	GatewayIntentBits.DirectMessagePolls,
];

export function computeIntents(privileged: PrivilegedIntents): number {
	let bits = NON_PRIVILEGED_INTENTS.reduce((accumulator, intent) => accumulator | intent, 0);
	if (privileged.guildMembers) {
		bits |= GatewayIntentBits.GuildMembers;
	}
	if (privileged.guildPresences) {
		bits |= GatewayIntentBits.GuildPresences;
	}
	if (privileged.messageContent) {
		bits |= GatewayIntentBits.MessageContent;
	}
	return bits;
}
