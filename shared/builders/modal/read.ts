import { isJsonObject, objects, type JsonObject } from '../../events/json';
import { MessageBuildError } from '../message/errors';
import { flag, integer, records, text, type ParameterSource } from '../params';
import { buildModal } from './build';
import type { ModalFieldInput, ModalFieldKind } from './types';

const KINDS: readonly ModalFieldKind[] = [
	'shortText',
	'paragraph',
	'stringSelect',
	'userSelect',
	'roleSelect',
	'mentionableSelect',
	'channelSelect',
	'fileUpload',
	'radioGroup',
	'checkboxGroup',
	'checkbox',
	'textDisplay',
];

function readField(entry: JsonObject): ModalFieldInput {
	const kind = KINDS.find((candidate) => candidate === entry.kind) ?? 'shortText';
	const field: ModalFieldInput = {
		kind,
		required: entry.required !== false,
		choices: records(entry.choices, 'choice').map((choice) => ({
			label: text(choice.label) ?? '',
			value: text(choice.value) ?? '',
			...(text(choice.description) ? { description: text(choice.description) } : {}),
			...(flag(choice.isDefault) ? { isDefault: true } : {}),
		})),
		channelTypes: Array.isArray(entry.channelTypes)
			? entry.channelTypes.filter((type): type is number => typeof type === 'number')
			: [],
	};
	const optional: Partial<ModalFieldInput> = {
		label: text(entry.label),
		description: text(entry.description),
		customId: text(entry.customId),
		placeholder: text(entry.placeholder),
		minLength: integer(entry.minLength),
		maxLength: integer(entry.maxLength),
		value: text(entry.value),
		minValues: integer(entry.minValues),
		maxValues: integer(entry.maxValues),
		content: text(entry.content),
		checked: kind === 'checkbox' ? flag(entry.checked) : undefined,
	};
	for (const [key, value] of Object.entries(optional)) {
		if (value !== undefined) Object.assign(field, { [key]: value });
	}
	return field;
}

function parseModalJson(raw: unknown): JsonObject {
	if (isJsonObject(raw)) return raw;
	let parsed: unknown;
	let failure: string | undefined;
	if (typeof raw === 'string') {
		try {
			parsed = JSON.parse(raw);
		} catch (error) {
			failure = error instanceof Error ? error.message : String(error);
		}
	}
	if (failure !== undefined) {
		throw new MessageBuildError('Modal JSON', failure);
	}
	if (!isJsonObject(parsed)) {
		throw new MessageBuildError('Modal JSON', 'the modal must be a JSON object');
	}
	return parsed;
}

export function readModal(
	context: ParameterSource,
	itemIndex: number,
	overrides: { customId?: string } = {},
): JsonObject {
	const get = (name: string, fallback: unknown): unknown =>
		context.getNodeParameter(name, itemIndex, fallback);
	if (get('modalMode', 'ui') === 'json') {
		const modal = parseModalJson(get('modalJson', '{}'));
		return overrides.customId === undefined ? modal : { ...modal, custom_id: overrides.customId };
	}
	return buildModal({
		title: text(get('modalTitle', '')) ?? '',
		customId: overrides.customId ?? text(get('modalCustomId', '')) ?? '',
		fields: objects(get('modalFields.field', [])).map(readField),
	});
}
