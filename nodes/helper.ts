/*
 * Based on n8n-nodes-discord-trigger by katerlol (MIT), https://github.com/katerlol/n8n-discord-trigger.
 */
import type { ILoadOptionsFunctions, INodePropertyOptions } from 'n8n-workflow';
import { ensureBotStarted } from './bot';
import { connectToBot, offLater } from './ipc';

export const CREDENTIAL_NAME = 'discordBotTriggerApi';

export interface ICredentials {
	token: string;
}

const LOGIN_TIMEOUT_MS = 30_000;
const LIST_TIMEOUT_MS = 15_000;
const END_MESSAGE = ' - Close and reopen this node modal once you have made changes.';

export function readCredentials(raw: unknown): ICredentials {
	const value = typeof raw === 'object' && raw !== null ? (raw as { token?: unknown }).token : undefined;
	const token = typeof value === 'string' ? value.trim() : '';
	return { token };
}

/**
 * Asks the bot server to log this token in (once per token) and waits until it is ready.
 * Resolves with 'ready' or 'already'; rejects with a readable reason.
 */
export const connection = async (credentials: ICredentials): Promise<string> => {
	if (!credentials?.token) {
		throw new Error('The bot token is missing in the credential');
	}
	// The bot server of this n8n process, started on first use.
	ensureBotStarted();
	const bot = await connectToBot();
	return await new Promise<string>((resolve, reject) => {
		let settled = false;
		const finish = (fn: () => void): void => {
			if (settled) return;
			settled = true;
			clearTimeout(timeout);
			clearInterval(retry);
			offLater(bot, 'credentials', onAnswer);
			fn();
		};
		const onAnswer = (data: string): void => {
			if (data === 'ready' || data === 'already') finish(() => resolve(data));
			else if (data === 'error') finish(() => reject(new Error('Discord refused the bot token, or the login failed')));
			else if (data === 'missing') finish(() => reject(new Error('The bot token is missing in the credential')));
			// 'login': another node is logging the same bot in; ask again until it is ready.
		};
		const timeout = setTimeout(
			() => finish(() => reject(new Error('Timed out waiting for the Discord bot to log in'))),
			LOGIN_TIMEOUT_MS,
		);
		const retry = setInterval(() => bot.emit('credentials', credentials), 2_000);
		bot.on('credentials', onAnswer);
		bot.emit('credentials', credentials);
	});
};

async function listRequest<T>(event: string, payload: Record<string, unknown>): Promise<T | ''> {
	const bot = await connectToBot();
	return await new Promise<T | ''>((resolve) => {
		const onAnswer = (data: T): void => {
			clearTimeout(timeout);
			offLater(bot, event, onAnswer);
			resolve(data);
		};
		const timeout = setTimeout(() => {
			bot.off(event, onAnswer);
			resolve('');
		}, LIST_TIMEOUT_MS);
		bot.on(event, onAnswer);
		bot.emit(event, payload);
	});
}

async function loggedIn(that: ILoadOptionsFunctions): Promise<ICredentials | INodePropertyOptions[]> {
	const credentials = readCredentials(await that.getCredentials(CREDENTIAL_NAME).catch(() => undefined));
	try {
		await connection(credentials);
		return credentials;
	} catch (error) {
		return [{ name: `${error instanceof Error ? error.message : String(error)}${END_MESSAGE}`, value: 'false' }];
	}
}

export const getChannels = async (that: ILoadOptionsFunctions, guildIds: string[]): Promise<INodePropertyOptions[]> => {
	const credentials = await loggedIn(that);
	if (Array.isArray(credentials)) return credentials;
	const channels = await listRequest<INodePropertyOptions[]>('list:channels', {
		guildIds,
		token: credentials.token,
	});
	if (Array.isArray(channels) && channels.length) return channels;
	return [
		{
			name: channels
				? 'Your Discord server has no text channels, please add at least one text channel' + END_MESSAGE
				: 'Unexpected error' + END_MESSAGE,
			value: 'false',
		},
	];
};

export const getGuilds = async (that: ILoadOptionsFunctions): Promise<INodePropertyOptions[]> => {
	const credentials = await loggedIn(that);
	if (Array.isArray(credentials)) return credentials;
	const guilds = await listRequest<INodePropertyOptions[]>('list:guilds', { token: credentials.token });
	if (Array.isArray(guilds) && guilds.length) return guilds;
	return [
		{
			name: guilds
				? 'Your bot is not part of any guilds. Please add the bot to at least one guild.' + END_MESSAGE
				: 'Unexpected error' + END_MESSAGE,
			value: 'false',
		},
	];
};

export const getRoles = async (that: ILoadOptionsFunctions, guildIds: string[]): Promise<INodePropertyOptions[]> => {
	const credentials = await loggedIn(that);
	if (Array.isArray(credentials)) return credentials;
	const roles = await listRequest<INodePropertyOptions[]>('list:roles', {
		guildIds,
		token: credentials.token,
	});
	if (Array.isArray(roles)) {
		const filtered = roles.filter((role) => role.name !== '@everyone');
		if (filtered.length) return filtered;
		return [
			{
				name:
					'Your Discord server has no roles, please add at least one if you want to restrict the trigger to specific users' +
					END_MESSAGE,
				value: 'false',
			},
		];
	}
	return [{ name: 'Something went wrong' + END_MESSAGE, value: 'false' }];
};
