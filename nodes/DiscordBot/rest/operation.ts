import type { RequestData } from 'discord.js';
import type { INodeProperties } from 'n8n-workflow';
import { DiscordInputError } from '../../../shared/api/errors';
import { collectPages, type PageRequest } from '../../../shared/api/paginate';
import { text } from '../../../shared/builders/params';
import type { RestLike } from '../../../shared/connection/client';
import { isJsonObject, objects, type JsonObject } from '../../../shared/events/json';
import type { OperationContext } from '../context';
import { returnAllProperties } from '../resources/message/read';
import type { ItemOutput, OperationDefinition } from '../types';

export type HttpMethod = 'GET' | 'POST' | 'PUT' | 'PATCH' | 'DELETE';

export interface RestRequest {
	method: HttpMethod;
	route: `/${string}`;
	body?: unknown;
	query?: Record<string, string | number | boolean | undefined>;
	/** Echoed in `{ success: true, … }` when Discord answers with no content. */
	ids?: JsonObject;
}

const MAX_REASON = 512;

export const REASON: INodeProperties = {
	displayName: 'Reason',
	name: 'reason',
	type: 'string',
	default: '',
	description: 'Shown in the server audit log (512 characters at most)',
};

export function readReason(context: OperationContext, itemIndex: number): string | undefined {
	const reason = text(context.getNodeParameter('reason', itemIndex, ''))?.trim();
	if (reason === undefined) {
		return undefined;
	}
	if (reason.length > MAX_REASON) {
		throw new DiscordInputError(`Reason: ${reason.length} characters, the maximum is ${MAX_REASON}`);
	}
	return reason;
}

function toQuery(query: NonNullable<RestRequest['query']>): URLSearchParams {
	const params = new URLSearchParams();
	for (const [key, value] of Object.entries(query)) {
		if (value !== undefined) {
			params.set(key, String(value));
		}
	}
	return params;
}

export async function perform(
	rest: RestLike,
	request: RestRequest,
	reason?: string,
): Promise<unknown> {
	const options: RequestData = {};
	if (request.body !== undefined) options.body = request.body;
	if (request.query !== undefined) {
		const query = toQuery(request.query);
		if (query.size > 0) options.query = query;
	}
	if (reason !== undefined) options.reason = reason;
	switch (request.method) {
		case 'GET':
			return await rest.get(request.route, options);
		case 'POST':
			return await rest.post(request.route, options);
		case 'PUT':
			return await rest.put(request.route, options);
		case 'PATCH':
			return await rest.patch(request.route, options);
		case 'DELETE':
			return await rest.delete(request.route, options);
	}
}

function isEmpty(response: unknown): boolean {
	return (
		response === undefined ||
		response === null ||
		response instanceof ArrayBuffer ||
		ArrayBuffer.isView(response) ||
		(isJsonObject(response) && Object.keys(response).length === 0)
	);
}

/** A list gives one item per element, an object one item, and no content `{ success: true, … }`. */
export function defaultOutput(response: unknown, request: RestRequest): ItemOutput[] {
	if (Array.isArray(response)) {
		return objects(response).map((json) => ({ json }));
	}
	if (!isEmpty(response) && isJsonObject(response)) {
		return [{ json: response }];
	}
	return [{ json: { success: true, ...request.ids } }];
}

export interface RestOperationConfig {
	value: string;
	name: string;
	action: string;
	description: string;
	properties?: INodeProperties[];
	/** Adds the Reason parameter and sends it as the audit log reason. */
	audit?: boolean;
	request(context: OperationContext, itemIndex: number): RestRequest | Promise<RestRequest>;
	/** Replaces the default output. */
	output?(response: unknown, request: RestRequest): ItemOutput | ItemOutput[];
}

export function restOperation(config: RestOperationConfig): OperationDefinition {
	return {
		value: config.value,
		name: config.name,
		action: config.action,
		description: config.description,
		needsCredentials: true,
		properties: [...(config.properties ?? []), ...(config.audit === true ? [REASON] : [])],
		execute: async (context, itemIndex) => {
			const request = await config.request(context, itemIndex);
			const reason = config.audit === true ? readReason(context, itemIndex) : undefined;
			const response = await context.withRest(
				async (rest) => await perform(rest, request, reason),
			);
			return (config.output ?? defaultOutput)(response, request);
		},
	};
}

export interface ListConfig {
	value: string;
	name: string;
	action: string;
	description: string;
	properties?: INodeProperties[];
	/** Largest page Discord accepts. */
	pageSize: number;
	/** The request for one page; `cursor` comes from `nextCursor` (undefined for the first page). */
	page(
		context: OperationContext,
		itemIndex: number,
		cursor: string | undefined,
		size: number,
	): RestRequest | Promise<RestRequest>;
	nextCursor(page: JsonObject[]): string | undefined;
	/** Picks the list inside the response; the default is the response itself. */
	pick?(response: unknown): unknown;
}

export function pageRequest(
	context: OperationContext,
	itemIndex: number,
	pageSize: number,
): PageRequest {
	return {
		returnAll: context.getNodeParameter('returnAll', itemIndex, false) === true,
		limit: Number(context.getNodeParameter('limit', itemIndex, 50)),
		pageSize,
	};
}

export function listOperation(config: ListConfig): OperationDefinition {
	return {
		value: config.value,
		name: config.name,
		action: config.action,
		description: config.description,
		needsCredentials: true,
		properties: [...(config.properties ?? []), ...returnAllProperties(config.pageSize * 10)],
		execute: async (context, itemIndex) => {
			const items = await context.withRest(
				async (rest) =>
					await collectPages<JsonObject>(
						pageRequest(context, itemIndex, config.pageSize),
						async (cursor, size) => {
							const request = await config.page(context, itemIndex, cursor, size);
							const response = await perform(rest, request);
							return objects(config.pick === undefined ? response : config.pick(response));
						},
						config.nextCursor,
					),
			);
			return items.map((json) => ({ json }));
		},
	};
}
