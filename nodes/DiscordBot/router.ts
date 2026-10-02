import {
	NodeOperationError,
	type IExecuteFunctions,
	type INodeExecutionData,
	type INodeProperties,
} from 'n8n-workflow';
import { toNodeError } from '../../shared/api/errors';
import { withShow } from '../../shared/builders/params';
import { toDataObject } from '../../shared/events/json';
import { createOperationContext, type OperationContext } from './context';
import type { ItemOutput, OperationDefinition, ResourceDefinition } from './types';

export type ContextFactory = (
	functions: IExecuteFunctions,
	needsCredentials: boolean,
) => Promise<OperationContext>;

export function findOperation(
	resources: readonly ResourceDefinition[],
	resource: string,
	operation: string,
): OperationDefinition | undefined {
	return resources
		.find((candidate) => candidate.value === resource)
		?.operations.find((candidate) => candidate.value === operation);
}

/** The operation selector of a resource plus the parameters of each of its operations. */
export function resourceProperties(resource: ResourceDefinition): INodeProperties[] {
	const sorted = [...resource.operations].sort((a, b) => a.name.localeCompare(b.name));
	// A resource opens on a read, never on a write or a deletion that happens to sort first.
	const defaultOperation =
		(
			sorted.find((operation) => operation.value === 'get') ??
			sorted.find((operation) => operation.value === 'getMany') ??
			sorted[0]
		)?.value ?? '';
	return [
		{
			displayName: 'Operation',
			name: 'operation',
			type: 'options',
			noDataExpression: true,
			displayOptions: { show: { resource: [resource.value] } },
			options: sorted.map((operation) => ({
				name: operation.name,
				value: operation.value,
				action: operation.action,
				description: operation.description,
			})),
			default: defaultOperation,
		},
		...resource.operations.flatMap((operation) =>
			withShow(operation.properties, { resource: [resource.value], operation: [operation.value] }),
		),
	];
}

export async function runOperations(
	functions: IExecuteFunctions,
	resources: readonly ResourceDefinition[],
	createContext: ContextFactory = createOperationContext,
): Promise<INodeExecutionData[][]> {
	const items = functions.getInputData();
	const resource = String(functions.getNodeParameter('resource', 0));
	const operationName = String(functions.getNodeParameter('operation', 0));
	const operation = findOperation(resources, resource, operationName);
	if (operation === undefined) {
		throw new NodeOperationError(
			functions.getNode(),
			`Unsupported operation ${resource} › ${operationName}`,
		);
	}
	const context = await createContext(functions, operation.needsCredentials);
	const output: INodeExecutionData[] = [];
	for (let itemIndex = 0; itemIndex < items.length; itemIndex += 1) {
		let produced: ItemOutput[] = [];
		let failed = false;
		let failure: unknown;
		try {
			const result = await operation.execute(context, itemIndex);
			produced = Array.isArray(result) ? result : [result];
		} catch (error) {
			failed = true;
			failure = error;
		}
		if (failed) {
			const nodeError = toNodeError(functions.getNode(), failure, itemIndex);
			if (!functions.continueOnFail()) {
				throw nodeError;
			}
			output.push({
				json: { error: nodeError.message, description: nodeError.description ?? null },
				pairedItem: { item: itemIndex },
			});
			continue;
		}
		for (const entry of produced) {
			output.push({
				json: toDataObject(entry.json),
				...(entry.binary ? { binary: entry.binary } : {}),
				pairedItem: { item: itemIndex },
			});
		}
	}
	return [output];
}
