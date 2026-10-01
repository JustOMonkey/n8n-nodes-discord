import { createHash } from 'node:crypto';
import { ActivityType, type PresenceData, type PresenceStatusData } from 'discord.js';
import type { ICredentialDataDecryptedObject } from 'n8n-workflow';

export interface PrivilegedIntents {
	guildMembers: boolean;
	guildPresences: boolean;
	messageContent: boolean;
}

export interface ConnectionOptions {
	token: string;
	/** n8n credential the options come from; tells an edited credential from a second one. */
	credentialId?: string;
	privilegedIntents: PrivilegedIntents;
	presence: PresenceData;
	messageCacheSize: number;
	messageCacheLifetimeSeconds: number;
}

export const DEFAULT_MESSAGE_CACHE_SIZE = 100;
export const DEFAULT_MESSAGE_CACHE_LIFETIME_SECONDS = 3600;

const ACTIVITY_TYPES: Readonly<Partial<Record<string, ActivityType>>> = {
	playing: ActivityType.Playing,
	streaming: ActivityType.Streaming,
	listening: ActivityType.Listening,
	watching: ActivityType.Watching,
	competing: ActivityType.Competing,
	custom: ActivityType.Custom,
};

const STATUSES: readonly PresenceStatusData[] = ['online', 'idle', 'dnd', 'invisible'];

function readString(raw: ICredentialDataDecryptedObject, key: string): string {
	const value = raw[key];
	return typeof value === 'string' ? value.trim() : '';
}

function readCount(raw: ICredentialDataDecryptedObject, key: string, fallback: number): number {
	const value = raw[key];
	return typeof value === 'number' && Number.isFinite(value) && value >= 0
		? Math.floor(value)
		: fallback;
}

/** Presence from `presenceStatus`, `activityType`, `activityName`, `activityUrl` (credential or node). */
export function presenceFromSettings(raw: ICredentialDataDecryptedObject): PresenceData {
	const statusValue = readString(raw, 'presenceStatus');
	const presence: PresenceData = {
		status: STATUSES.find((status) => status === statusValue) ?? 'online',
	};
	const type = ACTIVITY_TYPES[readString(raw, 'activityType')];
	const text = readString(raw, 'activityName');
	if (type === undefined || text === '') {
		return presence;
	}
	if (type === ActivityType.Custom) {
		return { ...presence, activities: [{ name: 'Custom Status', state: text, type }] };
	}
	const url = readString(raw, 'activityUrl');
	if (type === ActivityType.Streaming && url !== '') {
		return { ...presence, activities: [{ name: text, type, url }] };
	}
	return { ...presence, activities: [{ name: text, type }] };
}

export function parseCredentials(
	raw: ICredentialDataDecryptedObject,
	credentialId?: string,
): ConnectionOptions {
	return {
		token: readString(raw, 'botToken'),
		credentialId,
		privilegedIntents: {
			guildMembers: raw.intentGuildMembers === true,
			guildPresences: raw.intentGuildPresences === true,
			messageContent: raw.intentMessageContent === true,
		},
		presence: presenceFromSettings(raw),
		messageCacheSize: readCount(raw, 'messageCacheSize', DEFAULT_MESSAGE_CACHE_SIZE),
		messageCacheLifetimeSeconds: readCount(
			raw,
			'messageCacheLifetime',
			DEFAULT_MESSAGE_CACHE_LIFETIME_SECONDS,
		),
	};
}

/** Registry key for a token: the token itself never leaves the credential. */
export function connectionKey(token: string): string {
	return createHash('sha256').update(token).digest('hex');
}

/** Every setting except the token, to detect credentials sharing a token but not their settings. */
export function optionsFingerprint(options: ConnectionOptions): string {
	return JSON.stringify({
		privilegedIntents: options.privilegedIntents,
		presence: options.presence,
		messageCacheSize: options.messageCacheSize,
		messageCacheLifetimeSeconds: options.messageCacheLifetimeSeconds,
	});
}
