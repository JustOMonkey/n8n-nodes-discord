import type { IDataObject, JsonObject as N8nJsonObject } from 'n8n-workflow';

/** A payload as received from, or sent to, the Discord API. */
export type JsonObject = { [key: string]: unknown };

/**
 * discord-api-types declares payloads as interfaces, which TypeScript does not treat as
 * index-signature types. Payloads are plain JSON, so this is the one place that says so.
 */
export function toJson(value: object): JsonObject {
	return value as JsonObject;
}

export function toDataObject(value: JsonObject): IDataObject {
	return value as IDataObject;
}

export function isJsonObject(value: unknown): value is JsonObject {
	return typeof value === 'object' && value !== null && !Array.isArray(value);
}

export function getString(source: JsonObject | undefined, key: string): string | undefined {
	const value = source?.[key];
	return typeof value === 'string' ? value : undefined;
}

export function getObject(source: JsonObject | undefined, key: string): JsonObject | undefined {
	const value = source?.[key];
	return isJsonObject(value) ? value : undefined;
}

export function objects(value: unknown): JsonObject[] {
	return Array.isArray(value) ? value.filter(isJsonObject) : [];
}

export function strings(value: unknown): string[] {
	return Array.isArray(value)
		? value.filter((item): item is string => typeof item === 'string')
		: [];
}

export function withoutKeys(source: JsonObject, keys: readonly string[]): JsonObject {
	const result: JsonObject = {};
	for (const [key, value] of Object.entries(source)) {
		if (!keys.includes(key)) {
			result[key] = value;
		}
	}
	return result;
}

/** Discord error bodies are plain JSON; n8n's error classes want its own JSON type. */
export function toErrorBody(value: object): N8nJsonObject {
	return value as unknown as N8nJsonObject;
}
