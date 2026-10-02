import type { ResourceDefinition } from '../types';
import { botResource } from './bot';
import { commandResource } from './command';
import { guildResource } from './guild';
import { interactionResource } from './interaction';
import { memberResource } from './member';
import { messageResource } from './message';
import { roleResource } from './role';
import { userResource } from './user';
import { utilityResource } from './utility';

/** Every resource of the Discord Bot node, in display order. */
export const RESOURCES: readonly ResourceDefinition[] = [
	botResource,
	commandResource,
	guildResource,
	interactionResource,
	memberResource,
	messageResource,
	roleResource,
	userResource,
	utilityResource,
];
