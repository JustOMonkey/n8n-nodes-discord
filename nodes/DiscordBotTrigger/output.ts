import type {
	IBinaryKeyData,
	IDataObject,
	INodeExecutionData,
	ITriggerFunctions,
} from 'n8n-workflow';
import { describeError } from '../../shared/connection/errors';
import type { FilterContext } from '../../shared/events/context';
import { getString, objects, toDataObject, type JsonObject } from '../../shared/events/json';
import type { NormalizedEvent } from '../../shared/events/types';

export type DownloadHelpers = Pick<
	ITriggerFunctions['helpers'],
	'httpRequest' | 'prepareBinaryData'
>;

export interface TriggerItemOptions {
	downloadAttachments: boolean;
	includeRaw: boolean;
}

export function buildTriggerJson(
	event: NormalizedEvent,
	context: FilterContext,
	includeRaw: boolean,
): IDataObject {
	const json: JsonObject = { event: event.name, data: event.data };
	if (event.old !== undefined) {
		json.old = event.old;
	}
	if (event.changes !== undefined) {
		json.changes = event.changes;
	}
	if (event.partial === true) {
		json.partial = true;
	}
	if (context.guildId !== undefined) {
		json.guild_id = context.guildId;
	}
	if (context.channelIds.length > 0) {
		json.channel_id = context.channelIds[0];
	}
	if (includeRaw) {
		json.raw = { t: event.gatewayType, d: event.source };
	}
	return toDataObject(json);
}

export async function downloadAttachments(
	helpers: DownloadHelpers,
	message: JsonObject,
): Promise<{ binary: IBinaryKeyData; errors: string[] }> {
	const binary: IBinaryKeyData = {};
	const errors: string[] = [];
	for (const [index, attachment] of objects(message.attachments).entries()) {
		const url = getString(attachment, 'url');
		const fileName = getString(attachment, 'filename') ?? `attachment_${index}`;
		if (url === undefined) {
			continue;
		}
		try {
			const body: unknown = await helpers.httpRequest({
				url,
				encoding: 'arraybuffer',
				json: false,
			});
			const buffer = Buffer.isBuffer(body) ? body : Buffer.from(body as ArrayBuffer);
			binary[`attachment_${index}`] = await helpers.prepareBinaryData(
				buffer,
				fileName,
				getString(attachment, 'content_type'),
			);
		} catch (error) {
			errors.push(`${fileName}: ${describeError(error)}`);
		}
	}
	return { binary, errors };
}

export async function buildTriggerItem(
	helpers: DownloadHelpers,
	event: NormalizedEvent,
	context: FilterContext,
	options: TriggerItemOptions,
): Promise<INodeExecutionData> {
	const item: INodeExecutionData = { json: buildTriggerJson(event, context, options.includeRaw) };
	if (!options.downloadAttachments) {
		return item;
	}
	const { binary, errors } = await downloadAttachments(helpers, event.data);
	if (Object.keys(binary).length > 0) {
		item.binary = binary;
	}
	if (errors.length > 0) {
		item.json.attachment_errors = errors;
	}
	return item;
}
