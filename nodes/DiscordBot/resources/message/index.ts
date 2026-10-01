import type { ResourceDefinition } from '../../types';
import { deleteMany, edit, forward, remove, reply, send } from './write';

export const messageResource: ResourceDefinition = {
	value: 'message',
	name: 'Message',
	operations: [send, reply, forward, edit, remove, deleteMany],
};
