import type { ResourceDefinition } from '../types';
import { utilityResource } from './utility';

/** Every resource of the Discord Bot node, in display order. */
export const RESOURCES: readonly ResourceDefinition[] = [utilityResource];
