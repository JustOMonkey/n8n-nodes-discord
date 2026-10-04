import type { IWebhookFunctions } from 'n8n-workflow';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { messageResource } from '../../nodes/DiscordBot/resources/message';
import { readWaitConfig } from '../../nodes/DiscordBot/resources/message/sendAndWait/config';
import { sendAndWaitOutputs } from '../../nodes/DiscordBot/resources/message/sendAndWait/description';
import { sendAndWaitWebhook } from '../../nodes/DiscordBot/resources/message/sendAndWait/webhook';
import type { ItemOutput, OperationDefinition } from '../../nodes/DiscordBot/types';
import { parseCredentials } from '../../shared/connection/options';
import { DiscordConnectionRegistry } from '../../shared/connection/registry';
import { decodeWaitCustomId } from '../../shared/sendAndWait/codec';
import { SendAndWaitState } from '../../shared/sendAndWait/state';
import { FakeGatewayClient } from '../helpers/fakeClient';
import { fakeContext } from '../helpers/fakeContext';
import { FakeRest } from '../helpers/fakeRest';
import { buttonInteraction } from '../helpers/interactions';

const HEX_64 = 'ab'.repeat(32);
const NODE_ID = '2b0e5c39-1f0e-4b8e-9a52-0c8a57f1c0de';
const RESUME_URL = `http://localhost:5678/webhook-waiting/42/${NODE_ID}?signature=${HEX_64}`;
const CHANNEL = '222222222222222222';

const CLASSIC = {
	messageMode: 'ui',
	componentsV2: false,
	content: 'Pick one',
	'rows.row': [
		{
			rowType: 'buttons',
			buttons: {
				button: [
					{ style: 'success', label: 'Yes', customId: 'vote:yes' },
					{ style: 'link', label: 'Docs', url: 'https://example.com' },
					{ style: 'danger', label: '' },
				],
			},
		},
		{ rowType: 'select', selectKind: 'string', selectCustomId: 'menu' },
	],
};

const V2 = {
	messageMode: 'ui',
	componentsV2: true,
	'blocks.block': [
		{ blockType: 'text', textContent: 'Top' },
		{
			blockType: 'container',
			children: {
				block: [
					{ blockType: 'text', textContent: 'Inside' },
					{
						blockType: 'section',
						sectionText1: 'Server',
						accessoryType: 'button',
						accessoryStyle: 'primary',
						accessoryLabel: 'Restart',
					},
					{
						blockType: 'buttons',
						buttons: {
							button: [
								{ style: 'secondary', label: 'Later' },
								{ style: 'premium', skuId: '123456789012345678' },
							],
						},
					},
				],
			},
		},
		{
			blockType: 'buttons',
			buttons: { button: [{ style: 'danger', label: 'Stop' }] },
		},
	],
};

const TARGET = { responseType: 'messageButtons' };

describe('Send and Wait › Message Buttons: answers', () => {
	const labels = (parameters: Record<string, unknown>) =>
		readWaitConfig(fakeContext(parameters), 0).choices.map((entry) => entry.label);
	const outputs = (parameters: Record<string, unknown>) =>
		sendAndWaitOutputs({
			resource: 'message',
			operation: 'sendAndWait',
			responseType: 'messageButtons',
			messageMode: parameters.messageMode,
			componentsV2: parameters.componentsV2,
			rows: { row: parameters['rows.row'] } as never,
			blocks: { block: parameters['blocks.block'] } as never,
		}).map((output) => output.displayName);

	it('lists the clickable buttons of a classic message, skipping links and selects', () => {
		expect(labels({ ...CLASSIC, ...TARGET })).toEqual(['Yes', 'Button 2']);
	});

	it('lists the buttons of Components V2 blocks, containers and section accessories included', () => {
		expect(labels({ ...V2, ...TARGET })).toEqual(['Restart', 'Later', 'Stop']);
	});

	it('gives the node the same outputs as the answers, Timeout first', () => {
		for (const message of [CLASSIC, V2]) {
			expect(outputs({ ...message, ...TARGET })).toEqual([
				'Timeout',
				...labels({ ...message, ...TARGET }),
			]);
		}
	});

	it('keeps the value of a button: its custom ID, else its label', () => {
		const values = readWaitConfig(fakeContext({ ...CLASSIC, ...TARGET }), 0).choices.map(
			(entry) => entry.value,
		);
		expect(values).toEqual(['vote:yes', 'Button 2']);
	});

	it('refuses a message without a clickable button', () => {
		expect(() =>
			readWaitConfig(
				fakeContext({ ...CLASSIC, 'rows.row': [{ rowType: 'select' }], ...TARGET }),
				0,
			),
		).toThrow('0 clickable buttons in the message');
		expect(() =>
			readWaitConfig(
				fakeContext({
					...V2,
					'blocks.block': [{ blockType: 'text', textContent: 'No button' }],
					...TARGET,
				}),
				0,
			),
		).toThrow('0 clickable buttons in the message');
	});

	it('refuses a JSON message, which has no buttons the node can list', () => {
		expect(() => readWaitConfig(fakeContext({ messageMode: 'json', ...TARGET }), 0)).toThrow(
			'needs "Build in the Editor"',
		);
		expect(outputs({ messageMode: 'json', ...TARGET })).toEqual(['Timeout']);
	});
});

describe('Send and Wait › Message Buttons: sending', () => {
	const sendAndWait = (): OperationDefinition => {
		const found = messageResource.operations.find((candidate) => candidate.value === 'sendAndWait');
		if (found === undefined) throw new Error('missing sendAndWait');
		return found;
	};

	function run(parameters: Record<string, unknown>) {
		const rest = new FakeRest();
		const context = fakeContext(
			{
				target: 'channel',
				channel: { __rl: true, mode: 'id', value: CHANNEL },
				...parameters,
			},
			{
				rest,
				waits: new SendAndWaitState(vi.fn()),
				functions: {
					getSignedResumeUrl: () => RESUME_URL,
					putExecutionToWait: vi.fn(async () => undefined),
				},
			},
		);
		return { rest, done: sendAndWait().execute(context, 0) as Promise<ItemOutput> };
	}

	interface Sent {
		components: Array<{
			type: number;
			components: Array<{
				type: number;
				style?: number;
				custom_id?: string;
				url?: string;
				components?: Array<{ custom_id?: string }>;
				accessory?: { custom_id?: string };
			}>;
		}>;
	}

	it('gives each clickable button of a classic message the ID that resumes the run, adding no row', async () => {
		const rows = [
			{
				...CLASSIC['rows.row'][0],
				buttons: {
					button: [
						{ style: 'success', label: 'Yes', customId: 'vote:yes' },
						{ style: 'link', label: 'Docs', url: 'https://example.com' },
						{ style: 'danger', label: 'No' },
					],
				},
			},
			{
				rowType: 'select',
				selectKind: 'string',
				selectCustomId: 'menu',
				options: { option: [{ label: 'A', value: 'a' }] },
			},
		];
		const { rest, done } = run({ ...CLASSIC, 'rows.row': rows, ...TARGET });
		await done;
		const sent = rest.calls[0].body as Sent;
		expect(sent.components).toHaveLength(2);
		const [yes, docs, other] = sent.components[0].components;
		expect(decodeWaitCustomId(yes.custom_id ?? '')).toMatchObject({
			choice: '0',
			executionId: '42',
		});
		expect(docs).toMatchObject({ style: 5, url: 'https://example.com' });
		expect(docs.custom_id).toBeUndefined();
		expect(decodeWaitCustomId(other.custom_id ?? '')).toMatchObject({ choice: '1' });
	});

	it('does the same inside a Components V2 container, for sections and for blocks after it', async () => {
		const { rest, done } = run({ ...V2, ...TARGET });
		await done;
		const sent = rest.calls[0].body as { components: Array<Record<string, unknown>> };
		const container = sent.components[1] as unknown as {
			components: Array<{
				accessory?: { custom_id?: string };
				components?: Array<{ custom_id?: string }>;
			}>;
		};
		const choiceOf = (customId: string | undefined) => decodeWaitCustomId(customId ?? '')?.choice;
		expect(choiceOf(container.components[1].accessory?.custom_id)).toBe('0');
		expect(choiceOf(container.components[2].components?.[0].custom_id)).toBe('1');
		const after = sent.components[2] as unknown as { components: Array<{ custom_id?: string }> };
		expect(choiceOf(after.components[0].custom_id)).toBe('2');
		expect(sent.components).toHaveLength(3);
	});

	it('fails before sending when the message has no clickable button', async () => {
		const { rest, done } = run({ ...CLASSIC, 'rows.row': [], ...TARGET });
		await expect(done).rejects.toThrow('0 clickable buttons');
		expect(rest.calls).toEqual([]);
	});
});

describe('Send and Wait › Message Buttons: resuming', () => {
	let registry: DiscordConnectionRegistry;
	const options = parseCredentials({ botToken: 'token' });

	beforeEach(async () => {
		registry = new DiscordConnectionRegistry({
			createClient: () => new FakeGatewayClient(new FakeRest() as never),
		});
		await registry.withRest(options, async () => undefined);
	});

	afterEach(async () => {
		await registry.closeAll();
	});

	it('resumes on the output of the clicked button of the message', async () => {
		const interaction = buttonInteraction('n8nw:x');
		registry.interactionStore(options)?.add({
			id: String(interaction.id),
			token: String(interaction.token),
			applicationId: 'app',
			kind: 'button',
		});
		const parameters: Record<string, unknown> = { ...V2, ...TARGET };
		const result = await sendAndWaitWebhook(
			{
				getBodyData: () => ({ choice: '1', interaction }),
				getNodeParameter: (name: string, fallback?: unknown) =>
					name in parameters ? parameters[name] : fallback,
				getCredentials: async () => ({ botToken: 'token' }),
				getNode: () => ({
					id: 'node-1',
					name: 'Discord Bot',
					type: '@justonemonkey/n8n-nodes-discord.discordBot',
					typeVersion: 1,
					position: [0, 0],
					parameters: {},
				}),
			} as unknown as IWebhookFunctions,
			registry,
		);
		// Outputs: Timeout, Restart, Later, Stop → the code 1 is Later.
		expect(result.workflowData?.findIndex((output) => output.length > 0)).toBe(2);
		expect(result.workflowData?.[2][0].json).toMatchObject({ choice: 'Later', label: 'Later' });
		expect(result.workflowData).toHaveLength(4);
	});
});
