import { runInNewContext } from 'node:vm';
import { WAIT_INDEFINITELY } from 'n8n-workflow';
import { describe, expect, it } from 'vitest';
import { DiscordBot } from '../../nodes/DiscordBot/DiscordBot.node';
import {
	readWaitConfig,
	waitComponents,
	withWaitComponents,
} from '../../nodes/DiscordBot/resources/message/sendAndWait/config';
import { sendAndWaitOutputs } from '../../nodes/DiscordBot/resources/message/sendAndWait/description';
import { decodeWaitCustomId } from '../../shared/sendAndWait/codec';

const HEX_64 = 'ab'.repeat(32);
const target = {
	executionId: '42',
	nodeId: '2b0e5c39-1f0e-4b8e-9a52-0c8a57f1c0de',
	signature: HEX_64,
};
const source = (parameters: Record<string, unknown>) => ({
	getNodeParameter: (name: string, _itemIndex: number, fallback?: unknown) =>
		name in parameters ? parameters[name] : fallback,
});
const customIds = (row: Record<string, unknown>) =>
	(row.components as Array<{ custom_id: string }>).map((component) => component.custom_id);

describe('readWaitConfig', () => {
	it('defaults to Approve and Decline without time limit, for everyone', () => {
		expect(readWaitConfig(source({}), 0)).toEqual({
			responseType: 'approval',
			choices: [
				{ code: '0', value: 'approve', label: 'Approve', style: 'success' },
				{ code: '1', value: 'decline', label: 'Decline', style: 'danger' },
			],
			formButtonLabel: 'Respond',
			allowedUserIds: [],
			allowedRoleIds: [],
			notAllowedMessage: 'You are not allowed to answer this request',
			afterResponse: 'disable',
			waitTill: WAIT_INDEFINITELY,
		});
	});

	it('reads custom buttons, select options, people allowed and the time limit', () => {
		const config = readWaitConfig(
			source({
				responseType: 'customButtons',
				'choices.choice': [
					{ label: 'Ship it', value: 'ship', style: 'success', emoji: '🚀' },
					{ label: '', style: 'secondary' },
				],
				allowedRoleIds: '223456789012345678, 323456789012345678',
				limitWaitTime: true,
				waitAmount: 2,
				waitUnit: 'hours',
			}),
			0,
			1_000,
		);
		expect(config.choices).toEqual([
			{ code: '0', value: 'ship', label: 'Ship it', style: 'success', emoji: '🚀' },
			{ code: '1', value: 'Button 2', label: 'Button 2', style: 'secondary' },
		]);
		expect(config.allowedRoleIds).toEqual(['223456789012345678', '323456789012345678']);
		expect(config.waitTill).toEqual(new Date(1_000 + 2 * 3_600_000));
		const select = readWaitConfig(
			source({
				responseType: 'select',
				'selectChoices.choice': [{ label: 'Red', value: 'red' }, { label: 'Blue' }],
			}),
			0,
		);
		expect(select.choices).toEqual([
			{ code: '0', value: 'red', label: 'Red' },
			{ code: '1', value: 'Blue', label: 'Blue' },
		]);
	});

	it('limits the number of buttons', () => {
		const six = Array.from({ length: 6 }, (_, index) => ({ label: String(index) }));
		expect(() =>
			readWaitConfig(source({ responseType: 'customButtons', 'choices.choice': six }), 0),
		).toThrow('Send and Wait: 6 buttons, between 1 and 5 required');
	});
});

describe('waitComponents', () => {
	it('encodes each answer in the custom ID of its button', () => {
		const row = waitComponents(readWaitConfig(source({}), 0), target);
		expect(customIds(row).map((customId) => decodeWaitCustomId(customId)?.choice)).toEqual([
			'0',
			'1',
		]);
		expect(row).toMatchObject({
			type: 1,
			components: [
				{ type: 2, style: 3, label: 'Approve' },
				{ type: 2, style: 4, label: 'Decline' },
			],
		});
	});

	it('builds a select whose option values are the answer positions', () => {
		const row = waitComponents(
			readWaitConfig(
				source({
					responseType: 'select',
					selectPlaceholder: 'Pick',
					'selectChoices.choice': [{ label: 'Red', value: 'red' }],
				}),
				0,
			),
			target,
		);
		expect(row).toMatchObject({
			type: 1,
			components: [
				{
					type: 3,
					placeholder: 'Pick',
					min_values: 1,
					max_values: 1,
					options: [{ label: 'Red', value: '0' }],
				},
			],
		});
		expect(decodeWaitCustomId(customIds(row)[0])?.choice).toBe('s');
	});

	it('opens the form with one button', () => {
		const row = waitComponents(
			readWaitConfig(source({ responseType: 'form', formButtonLabel: 'Fill in' }), 0),
			target,
		);
		expect(row).toMatchObject({ components: [{ type: 2, label: 'Fill in' }] });
		expect(decodeWaitCustomId(customIds(row)[0])?.choice).toBe('f');
	});

	it('keeps every custom ID within 100 characters for realistic IDs', () => {
		const row = waitComponents(
			readWaitConfig(
				source({ responseType: 'customButtons', 'choices.choice': [{ label: 'A' }] }),
				0,
			),
			{ ...target, executionId: '9999999999' },
		);
		expect(customIds(row)[0].length).toBeLessThanOrEqual(100);
	});
});

describe('withWaitComponents', () => {
	const row = { type: 1, components: [] };

	it('adds the answer row to classic and Components V2 messages', () => {
		expect(withWaitComponents({ body: { content: 'Deploy?' }, files: [] }, row).body).toEqual({
			content: 'Deploy?',
			components: [row],
		});
		const v2 = withWaitComponents(
			{ body: { flags: 1 << 15, components: [{ type: 10, content: 'Deploy?' }] }, files: [] },
			row,
		);
		expect(v2.body.components).toEqual([{ type: 10, content: 'Deploy?' }, row]);
	});

	it('refuses a classic message that already has five rows', () => {
		const five = Array.from({ length: 5 }, () => ({ type: 1, components: [] }));
		expect(() => withWaitComponents({ body: { components: five }, files: [] }, row)).toThrow(
			'Send and Wait: the message already has 5 rows',
		);
	});
});

describe('Send and Wait outputs', () => {
	const names = (outputs: Array<{ displayName?: string }>) =>
		outputs.map((output) => output.displayName);

	it('puts Timeout first, then one output per answer', () => {
		expect(names(sendAndWaitOutputs({ resource: 'message', operation: 'sendAndWait' }))).toEqual([
			'Timeout',
			'Approve',
			'Decline',
		]);
		expect(
			names(
				sendAndWaitOutputs({
					resource: 'message',
					operation: 'sendAndWait',
					responseType: 'customButtons',
					choices: { choice: [{ label: 'Yes' }, { label: '' }] },
				}),
			),
		).toEqual(['Timeout', 'Yes', 'Button 2']);
		expect(
			names(
				sendAndWaitOutputs({ resource: 'message', operation: 'sendAndWait', responseType: 'form' }),
			),
		).toEqual(['Timeout', 'Submitted']);
		expect(sendAndWaitOutputs({ resource: 'message', operation: 'send' })).toEqual([
			{ type: 'main' },
		]);
	});

	it('is evaluated by n8n from the node description', () => {
		const outputs = String(new DiscordBot().description.outputs);
		// A fresh context proves the function uses nothing outside its own source.
		const evaluate = ($parameter: object): unknown =>
			runInNewContext(outputs.slice(3, -2), { $parameter });
		expect(
			evaluate({
				resource: 'message',
				operation: 'sendAndWait',
				responseType: 'select',
				selectChoices: { choice: [{ label: 'Red' }] },
			}),
		).toEqual([
			{ type: 'main', displayName: 'Timeout' },
			{ type: 'main', displayName: 'Red' },
		]);
	});
});
