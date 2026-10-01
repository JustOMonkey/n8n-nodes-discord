import type { ResourceDefinition } from '../types';
import { botResource } from './bot';
import { messageResource } from './message';
import { utilityResource } from './utility';

/** Every resource of the Discord Bot node, in display order. */
export const RESOURCES: readonly ResourceDefinition[] = [
	botResource,
	messageResource,
	utilityResource,
];
