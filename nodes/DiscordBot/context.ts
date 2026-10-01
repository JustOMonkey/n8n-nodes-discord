import type { IExecuteFunctions, INode } from 'n8n-workflow';
import { DiscordInputError } from '../../shared/api/errors';
import type { BuilderReadContext, LoadedFile } from '../../shared/builders/params';
import type { RestLike } from '../../shared/connection/client';
import type {
	ConnectionSummary,
	DiscordConnection,
} from '../../shared/connection/DiscordConnection';
import { parseCredentials, type ConnectionOptions } from '../../shared/connection/options';
import { DiscordConnectionRegistry } from '../../shared/connection/registry';
import { isJsonObject, toJson, type JsonObject } from '../../shared/events/json';

export interface OperationContext extends BuilderReadContext {
	readonly node: INode;
	readonly functions: IExecuteFunctions;
	inputJson(itemIndex: number): JsonObject;
	withRest<T>(fn: (rest: RestLike) => Promise<T>): Promise<T>;
	withGateway<T>(fn: (connection: DiscordConnection) => Promise<T> | T): Promise<T>;
	connectionStatus(): ConnectionSummary;
}

function contentType(headers: unknown): string | undefined {
	if (!isJsonObject(headers)) return undefined;
	const value = headers['content-type'];
	return typeof value === 'string' ? value.split(';')[0].trim() : undefined;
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
		downloadFile: async (url): Promise<LoadedFile> => {
			const response: unknown = await functions.helpers.httpRequest({
				url,
				encoding: 'arraybuffer',
				json: false,
				returnFullResponse: true,
			});
			const body = isJsonObject(response) ? response.body : response;
			const data = Buffer.isBuffer(body) ? body : Buffer.from(body as ArrayBuffer);
			return { data, mimeType: isJsonObject(response) ? contentType(response.headers) : undefined };
		},
		withRest: async (fn) => await registry.withRest(requireOptions(), fn),
		withGateway: async (fn) => await registry.withGateway(requireOptions(), fn),
		connectionStatus: () => registry.statusOf(requireOptions()),
	};
}
