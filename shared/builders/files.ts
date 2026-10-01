import type { IExecuteFunctions } from 'n8n-workflow';
import { isJsonObject } from '../events/json';
import type { LoadedFile } from './params';

export type HttpHelpers = Pick<IExecuteFunctions['helpers'], 'httpRequest'>;

function contentType(headers: unknown): string | undefined {
	if (!isJsonObject(headers)) return undefined;
	const value = headers['content-type'];
	return typeof value === 'string' ? value.split(';')[0].trim() : undefined;
}

/** Downloads a file for a message (action or trigger) with n8n's HTTP helper. */
export async function downloadFile(helpers: HttpHelpers, url: string): Promise<LoadedFile> {
	const response: unknown = await helpers.httpRequest({
		url,
		encoding: 'arraybuffer',
		json: false,
		returnFullResponse: true,
	});
	const body = isJsonObject(response) ? response.body : response;
	const data = Buffer.isBuffer(body) ? body : Buffer.from(body as ArrayBuffer);
	return { data, mimeType: isJsonObject(response) ? contentType(response.headers) : undefined };
}
