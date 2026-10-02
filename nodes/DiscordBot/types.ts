import type { IBinaryKeyData, INodeProperties } from 'n8n-workflow';
import type { JsonObject } from '../../shared/events/json';
import type { OperationContext } from './context';

export interface ItemOutput {
	json: JsonObject;
	binary?: IBinaryKeyData;
}

export interface OperationDefinition {
	readonly value: string;
	readonly name: string;
	/** Label in the n8n nodes panel, e.g. "Send a message". */
	readonly action: string;
	readonly description: string;
	/** Utility operations work without the Discord credential. */
	readonly needsCredentials: boolean;
	/** Parameters of this operation; resource / operation display conditions are added for you. */
	readonly properties: INodeProperties[];
	execute(context: OperationContext, itemIndex: number): Promise<ItemOutput | ItemOutput[]>;
}

export interface ResourceDefinition {
	readonly value: string;
	readonly name: string;
	readonly operations: readonly OperationDefinition[];
	/** The operation a new node opens on; absent means the first one alphabetically. */
	readonly defaultOperation?: string;
}
