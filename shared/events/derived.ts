import { getString, isJsonObject, strings, type JsonObject } from './json';
import type { NormalizedEvent } from './types';

function derive(base: NormalizedEvent, name: string, data: JsonObject): NormalizedEvent {
	return {
		name,
		gatewayType: base.gatewayType,
		data,
		source: base.source,
		old: base.old,
		changes: base.changes,
		partial: base.partial,
	};
}

function isFuture(timestamp: unknown, now: number): boolean {
	return typeof timestamp === 'string' && Date.parse(timestamp) > now;
}

export function mentionsUser(message: JsonObject, userId: string): boolean {
	const mentions = message.mentions;
	return (
		Array.isArray(mentions) &&
		mentions.some((mention) => isJsonObject(mention) && mention.id === userId)
	);
}

function deriveMemberEvents(event: NormalizedEvent, now: number): NormalizedEvent[] {
	const old = event.old;
	if (!old) {
		// Without the previous member we cannot tell what changed.
		return [];
	}
	const next = event.data;
	const results: NormalizedEvent[] = [];
	const oldRoles = strings(old.roles);
	const newRoles = strings(next.roles);
	for (const roleId of newRoles.filter((role) => !oldRoles.includes(role))) {
		results.push(derive(event, 'memberRoleAdded', { ...next, role_id: roleId }));
	}
	for (const roleId of oldRoles.filter((role) => !newRoles.includes(role))) {
		results.push(derive(event, 'memberRoleRemoved', { ...next, role_id: roleId }));
	}
	if (
		isFuture(next.communication_disabled_until, now) &&
		next.communication_disabled_until !== old.communication_disabled_until
	) {
		results.push(derive(event, 'memberTimeout', next));
	}
	const oldBoost = old.premium_since ?? null;
	const newBoost = next.premium_since ?? null;
	if (oldBoost === null && newBoost !== null) {
		results.push(derive(event, 'memberBoostStart', next));
	}
	if (oldBoost !== null && newBoost === null) {
		results.push(derive(event, 'memberBoostEnd', next));
	}
	if ((old.nick ?? null) !== (next.nick ?? null)) {
		results.push(derive(event, 'memberNicknameChanged', next));
	}
	return results;
}

function deriveVoiceEvents(event: NormalizedEvent): NormalizedEvent[] {
	const previousChannel = getString(event.old ?? undefined, 'channel_id') ?? null;
	const channel = getString(event.data, 'channel_id') ?? null;
	const withPrevious = { ...event.data, previous_channel_id: previousChannel };
	const results: NormalizedEvent[] = [];
	if (previousChannel === null && channel !== null) {
		results.push(derive(event, 'voiceJoin', event.data));
	} else if (previousChannel !== null && channel === null) {
		results.push(derive(event, 'voiceLeave', withPrevious));
	} else if (previousChannel !== null && channel !== null && previousChannel !== channel) {
		results.push(derive(event, 'voiceMove', withPrevious));
	}
	const wasStreaming = event.old?.self_stream === true;
	const isStreaming = channel !== null && event.data.self_stream === true;
	if (!wasStreaming && isStreaming) {
		results.push(derive(event, 'streamStart', event.data));
	}
	if (wasStreaming && !isStreaming) {
		results.push(derive(event, 'streamEnd', withPrevious));
	}
	return results;
}

function deriveMessageEvents(event: NormalizedEvent, selfUserId: string | null): NormalizedEvent[] {
	const results: NormalizedEvent[] = [];
	if (getString(event.data, 'guild_id') === undefined) {
		results.push(derive(event, 'dmReceived', event.data));
	}
	if (selfUserId !== null && mentionsUser(event.data, selfUserId)) {
		results.push(derive(event, 'messageMentionsBot', event.data));
	}
	return results;
}

export function deriveEvents(
	event: NormalizedEvent,
	selfUserId: string | null,
	now: number = Date.now(),
): NormalizedEvent[] {
	switch (event.name) {
		case 'guildMemberUpdate':
			return deriveMemberEvents(event, now);
		case 'voiceStateUpdate':
			return deriveVoiceEvents(event);
		case 'messageCreate':
			return deriveMessageEvents(event, selfUserId);
		default:
			return [];
	}
}
