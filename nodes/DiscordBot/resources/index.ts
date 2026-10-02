import type { ResourceDefinition } from '../types';
import { botResource } from './bot';
import { commandResource } from './command';
import { interactionResource } from './interaction';
import { messageResource } from './message';
import { roleResource } from './role';
import { userResource } from './user';
import { utilityResource } from './utility';

/** Every resource of the Discord Bot node, in display order. */
export const RESOURCES: readonly ResourceDefinition[] = [
	botResource,
	commandResource,
	interactionResource,
	messageResource,
	roleResource,
	userResource,
	utilityResource,
];
