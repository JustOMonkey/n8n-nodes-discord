import { FLAG_IS_COMPONENTS_V2 } from '../builders/message/blocks';
import {
	getObject,
	getString,
	isJsonObject,
	objects,
	strings,
	type JsonObject,
} from '../events/json';

/** Buttons and the five select menus. */
const INTERACTIVE_TYPES = new Set([2, 3, 5, 6, 7, 8]);
const LINK_STYLE = 5;
const MAX_CONTENT = 2000;

export function disableComponents(components: unknown): JsonObject[] {
	return objects(components).map((component) => {
		const next: JsonObject = { ...component };
		const isLink = component.type === 2 && component.style === LINK_STYLE;
		if (typeof component.type === 'number' && INTERACTIVE_TYPES.has(component.type) && !isLink) {
			next.disabled = true;
		}
		if (Array.isArray(component.components)) {
			next.components = disableComponents(component.components);
		}
		if (isJsonObject(component.accessory)) {
			next.accessory = disableComponents([component.accessory])[0];
		}
		return next;
	});
}

/** Edit closing a request message: components disabled and, optionally, the answer line. */
export function closedMessage(message: JsonObject, line?: string): JsonObject {
	const components = disableComponents(message.components);
	if (line === undefined) {
		return { components };
	}
	const flags = typeof message.flags === 'number' ? message.flags : 0;
	if ((flags & FLAG_IS_COMPONENTS_V2) !== 0) {
		return {
			components: [...components, { type: 10, content: line }],
			allowed_mentions: { parse: [] },
		};
	}
	const content = getString(message, 'content') ?? '';
	const head =
		content === '' ? '' : `${content.slice(0, Math.max(0, MAX_CONTENT - line.length - 1))}\n`;
	return { content: `${head}${line}`, components, allowed_mentions: { parse: [] } };
}

export interface AnswerRights {
	allowedUserIds: string[];
	allowedRoleIds: string[];
}

export function answererOf(interaction: JsonObject): {
	user?: JsonObject;
	userId: string;
	roles: string[];
} {
	const member = getObject(interaction, 'member');
	const user = getObject(member, 'user') ?? getObject(interaction, 'user');
	return { user, userId: getString(user, 'id') ?? '', roles: strings(member?.roles) };
}

/** With no user nor role listed, everyone may answer. */
export function canAnswer(rights: AnswerRights, interaction: JsonObject): boolean {
	if (rights.allowedUserIds.length === 0 && rights.allowedRoleIds.length === 0) {
		return true;
	}
	const { userId, roles } = answererOf(interaction);
	return (
		rights.allowedUserIds.includes(userId) ||
		roles.some((role) => rights.allowedRoleIds.includes(role))
	);
}
