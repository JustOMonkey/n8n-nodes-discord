import type { INodeProperties } from 'n8n-workflow';
import { DiscordInputError } from '../../../shared/api/errors';
import { parseSnowflake } from '../../../shared/api/resolvers';
import { record } from '../../../shared/builders/params';
import { parseJsonValue } from '../../../shared/commands/definition';
import { parseIdList } from '../../../shared/events/filters';
import { isJsonObject, type JsonObject } from '../../../shared/events/json';
import type { OperationContext } from '../context';
import { readImage } from './images';

/** One field of a request body, offered in an Update Fields (or Fields) collection. */
export interface BodyField {
	readonly property: INodeProperties;
	/** Body key; the parameter name when absent. */
	readonly key?: string;
	/** Whether an added but empty value is sent as null (to clear it). */
	readonly nullable?: boolean;
	/** Custom conversion, possibly writing several keys. */
	write?(
		body: JsonObject,
		value: unknown,
		context: OperationContext,
		itemIndex: number,
	): void | Promise<void>;
}

export interface FieldsSpec {
	readonly property: INodeProperties;
	read(context: OperationContext, itemIndex: number): Promise<JsonObject>;
}

export function plain(property: INodeProperties, key?: string, nullable = false): BodyField {
	return { property, ...(key === undefined ? {} : { key }), nullable };
}

function textProperty(name: string, displayName: string, description?: string): INodeProperties {
	return {
		displayName,
		name,
		type: 'string',
		default: '',
		...(description === undefined ? {} : { description }),
	};
}

/** A Discord ID; empty clears it (null). */
export function idField(
	name: string,
	displayName: string,
	key: string,
	description?: string,
): BodyField {
	return {
		property: textProperty(name, displayName, description),
		write: (body, value) => {
			const raw = String(value ?? '').trim();
			body[key] = raw === '' ? null : parseSnowflake(raw, displayName);
		},
	};
}

/** Comma-separated Discord IDs (or an array from an expression). */
export function idListField(
	name: string,
	displayName: string,
	key: string,
	description?: string,
): BodyField {
	return {
		property: textProperty(name, displayName, description ?? 'Comma-separated IDs'),
		write: (body, value) => {
			body[key] = parseIdList(value).map((id) => parseSnowflake(id, displayName));
		},
	};
}

/** A date and time; empty clears it (null). */
export function dateTimeField(
	name: string,
	displayName: string,
	key: string,
	description?: string,
): BodyField {
	return {
		property: {
			displayName,
			name,
			type: 'dateTime',
			default: '',
			...(description === undefined ? {} : { description }),
		},
		write: (body, value) => {
			const raw = String(value ?? '').trim();
			if (raw === '') {
				body[key] = null;
				return;
			}
			const date = new Date(raw);
			if (Number.isNaN(date.getTime())) {
				throw new DiscordInputError(`${displayName}: "${raw}" is not a date`);
			}
			body[key] = date.toISOString();
		},
	};
}

/** An image (binary property, URL or data URI); empty removes it (null). */
export function imageField(
	name: string,
	displayName: string,
	key: string,
	description?: string,
): BodyField {
	return {
		property: textProperty(
			name,
			displayName,
			description ?? 'Binary property name, image URL or data URI; PNG, JPEG, GIF or WebP',
		),
		write: async (body, value, context, itemIndex) => {
			body[key] = await readImage(context, itemIndex, value);
		},
	};
}

/** A JSON array or object typed in the node. */
export function jsonField(
	name: string,
	displayName: string,
	key: string,
	shape: 'array' | 'object',
	description?: string,
): BodyField {
	const property: INodeProperties = {
		displayName,
		name,
		type: 'json',
		default: '{}',
		...(description === undefined ? {} : { description }),
	};
	if (shape === 'array') {
		property.default = '[]';
	}
	return {
		property,
		write: (body, value) => {
			const parsed = parseJsonValue(value, displayName);
			const valid = shape === 'array' ? Array.isArray(parsed) : isJsonObject(parsed);
			if (!valid) {
				throw new DiscordInputError(`${displayName} must be a JSON ${shape}`);
			}
			body[key] = parsed as JsonObject[string];
		},
	};
}

const ADDITIONAL_BODY: INodeProperties = {
	displayName: 'Additional Body (JSON)',
	name: 'additionalBody',
	type: 'json',
	default: '{}',
	description:
		'Extra fields of the Discord request body, merged last; use it for fields this form does not offer',
};

/**
 * A collection of optional body fields. Only the fields the user added are sent; an added empty
 * nullable field is sent as null, so a value can be cleared.
 */
export function fieldsSpec(
	name: string,
	label: string,
	fields: readonly BodyField[],
	options: { allowEmpty?: boolean } = {},
): FieldsSpec {
	const properties = [...fields.map((field) => field.property), ADDITIONAL_BODY].sort((a, b) =>
		a.displayName.localeCompare(b.displayName),
	);
	return {
		property: {
			displayName: label,
			name,
			type: 'collection',
			placeholder: 'Add Field',
			default: {},
			options: properties as never,
		},
		read: async (context, itemIndex) => {
			const raw = record(context.getNodeParameter(name, itemIndex, {}));
			const body: JsonObject = {};
			for (const field of fields) {
				const fieldName = field.property.name;
				if (!(fieldName in raw)) {
					continue;
				}
				const value = raw[fieldName];
				if (field.write !== undefined) {
					await field.write(body, value, context, itemIndex);
				} else {
					body[field.key ?? fieldName] =
						value === '' && field.nullable === true ? null : (value as JsonObject[string]);
				}
			}
			if (raw.additionalBody !== undefined) {
				const extra = parseJsonValue(raw.additionalBody, 'Additional Body (JSON)');
				if (!isJsonObject(extra)) {
					throw new DiscordInputError('Additional Body (JSON) must be a JSON object');
				}
				Object.assign(body, extra);
			}
			if (options.allowEmpty !== true && Object.keys(body).length === 0) {
				throw new DiscordInputError(
					`${label}: add at least one field`,
					'Use the Add Field button to pick what to change',
				);
			}
			return body;
		},
	};
}
