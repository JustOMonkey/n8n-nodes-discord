import { Routes, type RawFile } from 'discord.js';
import type { BuiltMessage } from '../../../../shared/builders/message/types';
import type { RestLike } from '../../../../shared/connection/client';
import { isJsonObject, toJson, type JsonObject } from '../../../../shared/events/json';
import { parseSnowflake } from '../../../../shared/api/resolvers';

export function messageJson(value: unknown): JsonObject {
	return isJsonObject(value) ? value : toJson({ value });
}

function filesOption(files: RawFile[]): { files?: RawFile[] } {
	return files.length > 0 ? { files } : {};
}

export async function sendBuilt(
	rest: RestLike,
	channelId: string,
	built: BuiltMessage,
	extra: JsonObject = {},
): Promise<JsonObject> {
	return messageJson(
		await rest.post(Routes.channelMessages(channelId), {
			body: { ...built.body, ...extra },
			...filesOption(built.files),
		}),
	);
}

export async function patchBuilt(
	rest: RestLike,
	channelId: string,
	messageId: string,
	built: BuiltMessage,
): Promise<JsonObject> {
	return messageJson(
		await rest.patch(Routes.channelMessage(channelId, messageId), {
			body: built.body,
			...filesOption(built.files),
		}),
	);
}

/** Direct messages go through a DM channel the bot opens with the user. */
export async function openDmChannel(rest: RestLike, user: string): Promise<string> {
	const channel = messageJson(
		await rest.post(Routes.userChannels(), {
			body: { recipient_id: parseSnowflake(user, 'User') },
		}),
	);
	return String(channel.id);
}
