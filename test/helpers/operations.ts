import { expect } from 'vitest';
import type { OperationDefinition, ResourceDefinition } from '../../nodes/DiscordBot/types';
import { fakeContext, type FakeContextOptions } from './fakeContext';
import { FakeRest, type RecordedCall } from './fakeRest';

export const GUILD = '111111111111111111';
export const CHANNEL = '222222222222222222';
export const USER = '333333333333333333';
export const ROLE = '444444444444444444';

export const IN_GUILD = { guild: { mode: 'id', value: GUILD } };
export const MEMBER = { member: { mode: 'id', value: USER } };
export const THE_ROLE = { role: { mode: 'id', value: ROLE } };

export function operationOf(resource: ResourceDefinition, value: string): OperationDefinition {
	const operation = resource.operations.find((candidate) => candidate.value === value);
	if (operation === undefined) {
		throw new Error(`No operation ${resource.value} › ${value}`);
	}
	return operation;
}

export async function runOperation(
	resource: ResourceDefinition,
	value: string,
	parameters: Record<string, unknown>,
	rest: FakeRest = new FakeRest(),
	options: FakeContextOptions = {},
) {
	const result = await operationOf(resource, value).execute(
		fakeContext(parameters, { ...options, rest }),
		0,
	);
	return { rest, result };
}

export interface CallCase {
	operation: string;
	parameters: Record<string, unknown>;
	call: RecordedCall;
	/** What Discord answers; the default is an empty object. */
	reply?: unknown;
}

/** Runs one case and checks the single REST call it made. */
export async function expectCall(resource: ResourceDefinition, entry: CallCase): Promise<void> {
	const rest = new FakeRest().respond(entry.call.method, entry.call.route, entry.reply ?? {});
	await runOperation(resource, entry.operation, entry.parameters, rest);
	expect(rest.calls).toEqual([entry.call]);
}
