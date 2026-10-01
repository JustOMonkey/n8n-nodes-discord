import { ComponentType, InteractionType } from 'discord.js';
import { getObject, getString, objects, strings, type JsonObject } from '../events/json';

export const INTERACTION_EVENTS = ['buttonClick', 'selectMenu', 'modalSubmit'] as const;

export type InteractionEventName = (typeof INTERACTION_EVENTS)[number];

const EVENT_NAMES: ReadonlySet<string> = new Set(INTERACTION_EVENTS);

export function isInteractionEvent(name: string): name is InteractionEventName {
	return EVENT_NAMES.has(name);
}

export type InteractionKind =
	| 'button'
	| 'stringSelect'
	| 'userSelect'
	| 'roleSelect'
	| 'mentionableSelect'
	| 'channelSelect'
	| 'modal';

const SELECT_KINDS: Readonly<Partial<Record<number, InteractionKind>>> = {
	[ComponentType.StringSelect]: 'stringSelect',
	[ComponentType.UserSelect]: 'userSelect',
	[ComponentType.RoleSelect]: 'roleSelect',
	[ComponentType.MentionableSelect]: 'mentionableSelect',
	[ComponentType.ChannelSelect]: 'channelSelect',
};

/** Kind of a component or modal interaction; undefined for commands, autocomplete and pings. */
export function interactionKind(interaction: JsonObject): InteractionKind | undefined {
	if (interaction.type === InteractionType.ModalSubmit) {
		return 'modal';
	}
	if (interaction.type !== InteractionType.MessageComponent) {
		return undefined;
	}
	const componentType = getObject(interaction, 'data')?.component_type;
	if (componentType === ComponentType.Button) {
		return 'button';
	}
	return typeof componentType === 'number' ? SELECT_KINDS[componentType] : undefined;
}

export function interactionEventName(interaction: JsonObject): InteractionEventName | undefined {
	const kind = interactionKind(interaction);
	if (kind === undefined) {
		return undefined;
	}
	if (kind === 'button') {
		return 'buttonClick';
	}
	return kind === 'modal' ? 'modalSubmit' : 'selectMenu';
}

export function interactionCustomId(interaction: JsonObject): string | undefined {
	return getString(getObject(interaction, 'data'), 'custom_id');
}

/**
 * Answers of a modal by custom ID: text inputs and radio groups give a string (or null),
 * selects, checkbox groups and file uploads a list, a checkbox a boolean.
 */
export function flattenModalFields(components: unknown): JsonObject {
	const fields: JsonObject = {};
	const visit = (component: JsonObject): void => {
		const wrapped = getObject(component, 'component');
		if (wrapped) {
			visit(wrapped);
			return;
		}
		const children = objects(component.components);
		if (children.length > 0) {
			children.forEach(visit);
			return;
		}
		const customId = getString(component, 'custom_id');
		if (customId === undefined) {
			return;
		}
		if (Array.isArray(component.values)) {
			fields[customId] = strings(component.values);
		} else if ('value' in component) {
			fields[customId] = component.value === undefined ? null : component.value;
		}
	};
	objects(components).forEach(visit);
	return fields;
}

/** The item a Discord Bot Trigger emits for an interaction (spec Phase 2 §7.4). */
export function interactionItem(
	eventName: string,
	interaction: JsonObject,
	info: { params: Record<string, string>; ack: string },
): JsonObject {
	const data = getObject(interaction, 'data') ?? {};
	const member = getObject(interaction, 'member');
	const kind = interactionKind(interaction);
	return {
		event: eventName,
		type: kind ?? null,
		custom_id: getString(data, 'custom_id') ?? null,
		params: info.params,
		values: strings(data.values),
		fields: kind === 'modal' ? flattenModalFields(data.components) : {},
		resolved: getObject(data, 'resolved') ?? {},
		user: getObject(member, 'user') ?? getObject(interaction, 'user') ?? null,
		member: member ?? null,
		guild_id: getString(interaction, 'guild_id') ?? null,
		channel_id:
			getString(interaction, 'channel_id') ??
			getString(getObject(interaction, 'channel'), 'id') ??
			null,
		message: getObject(interaction, 'message') ?? null,
		locale: getString(interaction, 'locale') ?? null,
		ack: info.ack,
		interaction,
		_interaction: {
			id: getString(interaction, 'id') ?? '',
			token: getString(interaction, 'token') ?? '',
			application_id: getString(interaction, 'application_id') ?? '',
		},
	};
}
