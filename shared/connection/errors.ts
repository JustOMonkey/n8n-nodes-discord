import { GatewayCloseCodes } from 'discord.js';
import { NodeOperationError, type INode } from 'n8n-workflow';

/** A connection problem with a message for the logs and a hint for the n8n user. */
export class DiscordConnectionError extends Error {
	constructor(
		message: string,
		readonly code: string,
		readonly hint: string,
	) {
		super(message);
		this.name = 'DiscordConnectionError';
	}
}

const PORTAL_HINT = 'Discord Developer Portal → your application → Bot';

const FATAL_CLOSE_CODES: Readonly<Partial<Record<number, { message: string; hint: string }>>> = {
	[GatewayCloseCodes.AuthenticationFailed]: {
		message: 'Discord rejected the bot token',
		hint: `Reset the token in the ${PORTAL_HINT} → Reset Token, then update the credential.`,
	},
	[GatewayCloseCodes.InvalidShard]: {
		message: 'Discord rejected the shard configuration',
		hint: 'Restart n8n; if it persists, report it with the n8n logs.',
	},
	[GatewayCloseCodes.ShardingRequired]: {
		message: 'Discord requires sharding for this bot',
		hint: 'Restart n8n so the connection is recreated with automatic sharding.',
	},
	[GatewayCloseCodes.InvalidAPIVersion]: {
		message: 'Discord rejected the gateway API version',
		hint: 'Update this community node package.',
	},
	[GatewayCloseCodes.InvalidIntents]: {
		message: 'Discord rejected the gateway intents',
		hint: 'Untick the privileged intents in the credential, save, and reactivate the workflow.',
	},
	[GatewayCloseCodes.DisallowedIntents]: {
		message: 'A privileged intent ticked in the credential is not enabled for this bot',
		hint: `Enable it in the ${PORTAL_HINT} → Privileged Gateway Intents, or untick it in the credential.`,
	},
};

export function fatalCloseError(code: number): DiscordConnectionError | undefined {
	const entry = FATAL_CLOSE_CODES[code];
	return entry
		? new DiscordConnectionError(
				`${entry.message} (close code ${code})`,
				`close-${code}`,
				entry.hint,
			)
		: undefined;
}

export function describeError(error: unknown): string {
	return error instanceof Error ? error.message : String(error);
}

function errorCode(error: unknown): string | undefined {
	if (typeof error === 'object' && error !== null && 'code' in error) {
		return String(error.code);
	}
	return undefined;
}

export function loginError(error: unknown): DiscordConnectionError {
	if (errorCode(error) === 'TokenInvalid') {
		const authentication = fatalCloseError(GatewayCloseCodes.AuthenticationFailed);
		if (authentication) {
			return authentication;
		}
	}
	return new DiscordConnectionError(
		`Discord login failed: ${describeError(error)}`,
		'login-failed',
		'Check the bot token and that n8n can reach discord.com.',
	);
}

export function toConnectionError(error: unknown): DiscordConnectionError {
	return error instanceof DiscordConnectionError
		? error
		: new DiscordConnectionError(
				describeError(error),
				'unexpected',
				'See the n8n logs for details.',
			);
}

export type Settled = { ok: true } | { ok: false; error: DiscordConnectionError };

/** Awaits a promise without throwing, so callers can clean up before reporting the error. */
export async function settle(promise: Promise<unknown>): Promise<Settled> {
	return await promise.then(
		(): Settled => ({ ok: true }),
		(error: unknown): Settled => ({ ok: false, error: toConnectionError(error) }),
	);
}

export function connectionNodeError(node: INode, error: unknown): NodeOperationError {
	if (error instanceof DiscordConnectionError) {
		return new NodeOperationError(node, error.message, { description: error.hint });
	}
	return new NodeOperationError(node, describeError(error));
}
