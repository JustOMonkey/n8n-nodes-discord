import type { IDisplayOptions, INodeProperties } from 'n8n-workflow';
import { isJsonObject, objects, type JsonObject } from '../events/json';

export interface ParameterSource {
	getNodeParameter(name: string, itemIndex: number, fallback?: unknown): unknown;
}

export interface LoadedFile {
	data: Buffer;
	fileName?: string;
	mimeType?: string;
}

export interface FileSource {
	binaryFile(itemIndex: number, property: string): Promise<LoadedFile>;
	downloadFile(url: string): Promise<LoadedFile>;
}

export type BuilderReadContext = ParameterSource & FileSource;

/** A non-empty string, untouched (no trimming: whitespace can matter in content). */
export function text(value: unknown): string | undefined {
	return typeof value === 'string' && value.trim() !== '' ? value : undefined;
}

export function integer(value: unknown): number | undefined {
	return typeof value === 'number' && Number.isFinite(value) ? Math.trunc(value) : undefined;
}

export function flag(value: unknown): boolean {
	return value === true;
}

export function record(value: unknown): JsonObject {
	return isJsonObject(value) ? value : {};
}

/** Entries of a fixedCollection: `{ entry: [...] }` → `[...]`. */
export function records(value: unknown, key: string): JsonObject[] {
	return objects(record(value)[key]);
}

/** Adds display conditions (resource / operation…) to every property. */
export function withShow(
	properties: INodeProperties[],
	show: NonNullable<IDisplayOptions['show']>,
): INodeProperties[] {
	return properties.map((property) => ({
		...property,
		displayOptions: {
			...property.displayOptions,
			show: { ...show, ...property.displayOptions?.show },
		},
	}));
}
