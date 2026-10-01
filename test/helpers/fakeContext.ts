import type { IExecuteFunctions, INode } from 'n8n-workflow';
import { vi } from 'vitest';
import type { OperationContext } from '../../nodes/DiscordBot/context';
import type {
	ConnectionSummary,
	DiscordConnection,
} from '../../shared/connection/DiscordConnection';
import type { RestLike } from '../../shared/connection/client';
import type { JsonObject } from '../../shared/events/json';
import type { InteractionStateStore } from '../../shared/interactions/store';
import { FakeRest } from './fakeRest';

export const TEST_NODE: INode = {
	id: 'node-1',
	name: 'Discord Bot',
	type: '@justonemonkey/n8n-nodes-discord.discordBot',
	typeVersion: 1,
	position: [0, 0],
	parameters: {},
};

export interface FakeContextOptions {
	rest?: FakeRest;
	items?: JsonObject[];
	status?: ConnectionSummary;
	connection?: Partial<DiscordConnection>;
	files?: Record<string, { data: Buffer; fileName?: string; mimeType?: string }>;
	helpers?: Record<string, unknown>;
	interactions?: InteractionStateStore;
}

/** An OperationContext whose parameters come from a map (same values for every item). */
export function fakeContext(
	parameters: Record<string, unknown>,
	options: FakeContextOptions = {},
): OperationContext {
	const rest = options.rest ?? new FakeRest();
	const items = options.items ?? [{}];
	return {
		node: TEST_NODE,
		functions: { helpers: options.helpers ?? {} } as unknown as IExecuteFunctions,
		getNodeParameter: (name: string, _itemIndex: number, fallback?: unknown) =>
			name in parameters ? parameters[name] : fallback,
		inputJson: (itemIndex: number) => items[itemIndex] ?? {},
		binaryFile: vi.fn(async (_itemIndex: number, property: string) => {
			const file = options.files?.[property];
			if (file === undefined) throw new Error(`No binary property ${property}`);
			return file;
		}),
		downloadFile: vi.fn(async (url: string) => ({ data: Buffer.from(url) })),
		withRest: async <T>(fn: (shared: RestLike) => Promise<T>) =>
			await fn(rest as unknown as RestLike),
		withGateway: async <T>(fn: (connection: DiscordConnection) => Promise<T> | T) =>
			await fn((options.connection ?? {}) as DiscordConnection),
		connectionStatus: () => options.status ?? { state: 'none', subscribers: 0, leases: 0 },
		interactionStore: () => options.interactions,
	};
}
