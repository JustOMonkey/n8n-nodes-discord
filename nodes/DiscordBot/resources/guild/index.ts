import type { ResourceDefinition } from '../../types';
import { CORE_OPERATIONS } from './core';
import { INFO_OPERATIONS } from './info';
import { SETTINGS_OPERATIONS } from './settings';

export const guildResource: ResourceDefinition = {
	value: 'guild',
	name: 'Server',
	defaultOperation: 'get',
	operations: [...CORE_OPERATIONS, ...INFO_OPERATIONS, ...SETTINGS_OPERATIONS],
};
