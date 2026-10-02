import type { GatewayDispatchPayload } from 'discord.js';
import { packet } from './packets';

/** Interaction token of the fixtures (a neutral name, so lint does not take it for a secret). */
export const CODE = 'code-1';

type Fixture = Record<string, unknown>;

function base(overrides: object): Fixture {
	return {
		id: 'i1',
		token: CODE,
		application_id: 'app',
		guild_id: 'g1',
		channel_id: 'c1',
		locale: 'fr',
		member: { user: { id: 'u1', username: 'alice' }, roles: ['r1'] },
		...overrides,
	};
}

/** The message carrying the components, as Discord sends it with component interactions. */
export function componentMessage(customId: string): Fixture {
	return {
		id: 'm1',
		channel_id: 'c1',
		content: 'Vote',
		flags: 0,
		components: [
			{ type: 1, components: [{ type: 2, style: 3, label: 'Yes', custom_id: customId }] },
		],
	};
}

export function buttonInteraction(customId: string, overrides: object = {}): Fixture {
	return base({
		type: 3,
		message: componentMessage(customId),
		data: { custom_id: customId, component_type: 2 },
		...overrides,
	});
}

export function selectInteraction(
	customId: string,
	values: string[],
	componentType = 3,
	overrides: object = {},
): Fixture {
	return base({
		type: 3,
		message: componentMessage(customId),
		data: { custom_id: customId, component_type: componentType, values, resolved: {} },
		...overrides,
	});
}

export function modalInteraction(
	customId: string,
	components: object[],
	overrides: object = {},
): Fixture {
	return base({
		type: 5,
		message: componentMessage('open-form'),
		data: { custom_id: customId, components },
		...overrides,
	});
}

export function slashInteraction(
	name: string,
	options: object[] = [],
	overrides: object = {},
): Fixture {
	return base({ type: 2, data: { id: 'cmd1', name, type: 1, options, resolved: {} }, ...overrides });
}

export function autocompleteInteraction(
	name: string,
	options: object[],
	overrides: object = {},
): Fixture {
	return base({ type: 4, data: { id: 'cmd1', name, type: 1, options }, ...overrides });
}

export function userCommandInteraction(
	name: string,
	targetId = 'u2',
	overrides: object = {},
): Fixture {
	return base({
		type: 2,
		data: {
			id: 'cmd2',
			name,
			type: 2,
			target_id: targetId,
			resolved: {
				users: { [targetId]: { id: targetId, username: 'bob' } },
				members: { [targetId]: { roles: [] } },
			},
		},
		...overrides,
	});
}

export function messageCommandInteraction(
	name: string,
	targetId = 'm9',
	overrides: object = {},
): Fixture {
	return base({
		type: 2,
		data: {
			id: 'cmd3',
			name,
			type: 3,
			target_id: targetId,
			resolved: { messages: { [targetId]: { id: targetId, content: 'hello' } } },
		},
		...overrides,
	});
}

export function interactionPacket(interaction: object): GatewayDispatchPayload {
	return packet('INTERACTION_CREATE', interaction);
}
