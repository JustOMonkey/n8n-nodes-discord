import type { IExecuteFunctions, INodeExecutionData } from 'n8n-workflow';
import { describe, expect, it, vi } from 'vitest';
import { resourceProperties, runOperations } from '../../nodes/DiscordBot/router';
import type { ResourceDefinition } from '../../nodes/DiscordBot/types';
import { DiscordInputError } from '../../shared/api/errors';
import { fakeContext, TEST_NODE } from '../helpers/fakeContext';

const resources: ResourceDefinition[] = [
	{
		value: 'test',
		name: 'Test',
		operations: [
			{
				value: 'echo',
				name: 'Echo',
				action: 'Echo the item',
				description: 'Echo',
				needsCredentials: false,
				properties: [],
				execute: async (context, itemIndex) => {
					const value = context.getNodeParameter('value', itemIndex, '') as string;
					if (value === 'fail')
						throw new DiscordInputError('Value must not be fail', 'Pick another value');
					return [{ json: { value, index: itemIndex } }, { json: { extra: true } }];
				},
			},
		],
	},
];

function functions(values: string[], continueOnFail = false): IExecuteFunctions {
	return {
		getInputData: () => values.map((value): INodeExecutionData => ({ json: { value } })),
		getNodeParameter: (name: string, itemIndex: number) =>
			name === 'resource' ? 'test' : name === 'operation' ? 'echo' : values[itemIndex],
		continueOnFail: () => continueOnFail,
		getNode: () => TEST_NODE,
	} as unknown as IExecuteFunctions;
}

const contextFactory = vi.fn(
	async (fn: IExecuteFunctions) =>
		({ ...fakeContext({}), getNodeParameter: fn.getNodeParameter }) as never,
);

describe('runOperations', () => {
	it('runs the operation for every item and pairs every output', async () => {
		const [output] = await runOperations(functions(['a', 'b']), resources, contextFactory);
		expect(output).toEqual([
			{ json: { value: 'a', index: 0 }, pairedItem: { item: 0 } },
			{ json: { extra: true }, pairedItem: { item: 0 } },
			{ json: { value: 'b', index: 1 }, pairedItem: { item: 1 } },
			{ json: { extra: true }, pairedItem: { item: 1 } },
		]);
	});

	it('turns failures into n8n errors pointing at the item', async () => {
		await expect(
			runOperations(functions(['a', 'fail']), resources, contextFactory),
		).rejects.toMatchObject({
			message: 'Value must not be fail',
			description: 'Pick another value',
			context: { itemIndex: 1 },
		});
	});

	it('keeps going with continueOnFail', async () => {
		const [output] = await runOperations(functions(['fail', 'b'], true), resources, contextFactory);
		expect(output[0]).toEqual({
			json: { error: 'Value must not be fail', description: 'Pick another value' },
			pairedItem: { item: 0 },
		});
		expect(output[1].json).toEqual({ value: 'b', index: 1 });
	});

	it('rejects an unknown operation', async () => {
		const fn = functions(['a']);
		fn.getNodeParameter = (() => 'nope') as unknown as IExecuteFunctions['getNodeParameter'];
		await expect(runOperations(fn, resources, contextFactory)).rejects.toThrow(
			'Unsupported operation nope › nope',
		);
	});
});

describe('default operation', () => {
	const operation = (value: string, name: string) => ({
		value,
		name,
		action: name,
		description: name,
		needsCredentials: true,
		properties: [],
		execute: async () => ({ json: {} }),
	});
	const operations = [operation('send', 'Send'), operation('get', 'Get'), operation('ban', 'Ban')];

	it('keeps the first operation alphabetically, so saved workflows do not change operation', () => {
		const selector = resourceProperties({ value: 'r', name: 'R', operations })[0];
		expect(selector.default).toBe('ban');
	});

	it('uses the default a resource names', () => {
		const selector = resourceProperties({
			value: 'r',
			name: 'R',
			operations,
			defaultOperation: 'get',
		})[0];
		expect(selector.default).toBe('get');
	});
});
