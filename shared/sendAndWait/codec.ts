import { DiscordInputError } from '../api/errors';

export const WAIT_PREFIX = 'n8nw:';

/** Choice of the button opening a Send and Wait form: the router shows the modal itself. */
export const OPEN_FORM_CHOICE = 'f';

const MAX_CUSTOM_ID = 100;
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const CHOICE = /^[a-z0-9]{1,8}$/;
const HEX_SIGNATURE = /^[0-9a-f]{64}$/;
const BASE36 = /^[0-9a-z]+$/;
const RAW_MARK = '~';

export interface ResumeTarget {
	executionId: string;
	nodeId: string;
	/** HMAC of the resume URL, hexadecimal, as n8n puts it in `?signature=`. */
	signature: string;
}

export interface WaitCustomId extends ResumeTarget {
	choice: string;
}

function encodeRaw(text: string): string {
	return `${RAW_MARK}${Buffer.from(text).toString('base64url')}`;
}

function decodeRaw(text: string): string {
	return Buffer.from(text.slice(RAW_MARK.length), 'base64url').toString();
}

function encodeExecutionId(id: string): string {
	return /^\d+$/.test(id) ? BigInt(id).toString(36) : encodeRaw(id);
}

function decodeExecutionId(text: string): string | undefined {
	if (text.startsWith(RAW_MARK)) return decodeRaw(text);
	if (!BASE36.test(text)) return undefined;
	return [...text]
		.reduce((value, digit) => value * BigInt(36) + BigInt(parseInt(digit, 36)), BigInt(0))
		.toString();
}

function encodeNodeId(id: string): string {
	return UUID.test(id)
		? Buffer.from(id.replace(/-/g, ''), 'hex').toString('base64url')
		: encodeRaw(id);
}

function decodeNodeId(text: string): string | undefined {
	if (text.startsWith(RAW_MARK)) return decodeRaw(text);
	const hex = Buffer.from(text, 'base64url').toString('hex');
	if (hex.length !== 32) return undefined;
	return `${hex.slice(0, 8)}-${hex.slice(8, 12)}-${hex.slice(12, 16)}-${hex.slice(16, 20)}-${hex.slice(20)}`;
}

/** `n8nw:{execution base36}:{node id base64url}:{choice}:{signature base64url}` (≈ 80 characters). */
export function encodeWaitCustomId(target: ResumeTarget, choice: string): string {
	if (!CHOICE.test(choice)) {
		throw new DiscordInputError(`Invalid Send and Wait choice "${choice}"`);
	}
	if (!HEX_SIGNATURE.test(target.signature)) {
		throw new DiscordInputError('The resume URL of n8n has an unexpected signature');
	}
	const customId = `${WAIT_PREFIX}${[
		encodeExecutionId(target.executionId),
		encodeNodeId(target.nodeId),
		choice,
		Buffer.from(target.signature, 'hex').toString('base64url'),
	].join(':')}`;
	if (customId.length > MAX_CUSTOM_ID) {
		throw new DiscordInputError(
			`The Send and Wait button ID is ${customId.length} characters, Discord allows ${MAX_CUSTOM_ID}`,
			'Report it with the n8n version you use',
		);
	}
	return customId;
}

export function decodeWaitCustomId(customId: string): WaitCustomId | undefined {
	if (!customId.startsWith(WAIT_PREFIX)) return undefined;
	const parts = customId.slice(WAIT_PREFIX.length).split(':');
	if (parts.length !== 4) return undefined;
	const [execution, node, choice, signature] = parts;
	const executionId = decodeExecutionId(execution);
	const nodeId = decodeNodeId(node);
	const hex = Buffer.from(signature, 'base64url').toString('hex');
	if (
		executionId === undefined ||
		nodeId === undefined ||
		!CHOICE.test(choice) ||
		!HEX_SIGNATURE.test(hex)
	) {
		return undefined;
	}
	return { executionId, nodeId, choice, signature: hex };
}

/** Splits the URL from getSignedResumeUrl() into the waiting base URL and the resume target. */
export function parseResumeUrl(url: string): { baseUrl: string; target: ResumeTarget } {
	const parsed = new URL(url);
	const signature = parsed.searchParams.get('signature') ?? '';
	const segments = parsed.pathname.split('/');
	const nodeId = decodeURIComponent(segments.pop() ?? '');
	const executionId = segments.pop() ?? '';
	if (!HEX_SIGNATURE.test(signature) || executionId === '' || nodeId === '') {
		throw new DiscordInputError(
			'n8n returned an unexpected resume URL',
			'Send and Wait needs n8n 2.41 or later',
		);
	}
	return {
		baseUrl: `${parsed.origin}${segments.join('/')}`,
		target: { executionId, nodeId, signature },
	};
}

/** The URL n8n signed: same path and query, so the signature check passes. */
export function resumeUrl(baseUrl: string, target: ResumeTarget): string {
	return `${baseUrl.replace(/\/+$/, '')}/${target.executionId}/${encodeURIComponent(target.nodeId)}?signature=${target.signature}`;
}

export function waitKey(target: Pick<ResumeTarget, 'executionId' | 'nodeId'>): string {
	return `${target.executionId}:${target.nodeId}`;
}

/** Waiting webhook URL rebuilt like n8n: WEBHOOK_URL (or the instance URL) + N8N_ENDPOINT_WEBHOOK_WAIT. */
export function fallbackWaitingBaseUrl(
	instanceBaseUrl: string,
	env: Record<string, string | undefined> = process.env,
): string {
	const webhookUrl = (env.WEBHOOK_URL ?? '').trim().replace(/^["']|["']$/g, '');
	const base = (webhookUrl === '' ? instanceBaseUrl : webhookUrl).replace(/\/+$/, '');
	return `${base}/${env.N8N_ENDPOINT_WEBHOOK_WAIT || 'webhook-waiting'}`;
}
