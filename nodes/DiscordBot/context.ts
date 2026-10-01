import type { IExecuteFunctions, INode } from 'n8n-workflow';
import { DiscordInputError } from '../../shared/api/errors';
import { downloadFile as fetchFile } from '../../shared/builders/files';
import type { BuilderReadContext, LoadedFile } from '../../shared/builders/params';
import type { RestLike } from '../../shared/connection/client';
import type {
	ConnectionSummary,
	DiscordConnection,
} from '../../shared/connection/DiscordConnection';
import { parseCredentials, type ConnectionOptions } from '../../shared/connection/options';
import { DiscordConnectionRegistry } from '../../shared/connection/registry';
import { toJson, type JsonObject } from '../../shared/events/json';
import type { InteractionStateStore } from '../../shared/interactions/store';
import type { SendAndWaitState } from '../../shared/sendAndWait/state';

export interface OperationContext extends BuilderReadContext {
	readonly node: INode;
	readonly functions: IExecuteFunctions;
	inputJson(itemIndex: number): JsonObject;
	withRest<T>(fn: (rest: RestLike) => Promise<T>): Promise<T>;
	withGateway<T>(fn: (connection: DiscordConnection) => Promise<T> | T): Promise<T>;
	connectionStatus(): ConnectionSummary;
	/** Interactions received by the bot connection of this credential (ACK state). */
	interactionStore(): InteractionStateStore | undefined;
	/** Send and Wait: process-wide state and the gateway hold keeping the bot online meanwhile. */
	readonly sendAndWait: {
		readonly state: SendAndWaitState;
		hold(key: string, until?: Date): Promise<void>;
	};
}

export async function createOperationContext(
	functions: IExecuteFunctions,
	needsCredentials: boolean,
	registry: DiscordConnectionRegistry = DiscordConnectionRegistry.global(),
): Promise<OperationContext> {
	const options: ConnectionOptions | undefined = needsCredentials
		? parseCredentials(
				await functions.getCredentials('discordBotApi'),
				functions.getNode().credentials?.discordBotApi?.id ?? undefined,
			)
		: undefined;
	const requireOptions = (): ConnectionOptions => {
		if (options === undefined) {
			throw new DiscordInputError('This operation needs the Discord Bot API credential');
		}
		return options;
	};
	return {
		node: functions.getNode(),
		functions,
		getNodeParameter: (name, itemIndex, fallback) =>
			functions.getNodeParameter(name, itemIndex, fallback),
		inputJson: (itemIndex) => toJson(functions.getInputData()[itemIndex]?.json ?? {}),
		binaryFile: async (itemIndex, property): Promise<LoadedFile> => {
			const binary = functions.helpers.assertBinaryData(itemIndex, property);
			const data = await functions.helpers.getBinaryDataBuffer(itemIndex, property);
			return { data, fileName: binary.fileName, mimeType: binary.mimeType };
		},
		downloadFile: async (url) => await fetchFile(functions.helpers, url),
		withRest: async (fn) => await registry.withRest(requireOptions(), fn),
		withGateway: async (fn) => await registry.withGateway(requireOptions(), fn),
		connectionStatus: () => registry.statusOf(requireOptions()),
		interactionStore: () => registry.interactionStore(requireOptions()),
		sendAndWait: {
			state: registry.waits,
			hold: async (key, until) => await registry.holdGateway(requireOptions(), key, until),
		},
	};
}
