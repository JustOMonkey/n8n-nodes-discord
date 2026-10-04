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

const SELECT_OPTIONS = { option: [{ label: 'A', value: 'a' }] };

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
					{ style: 'danger', label: 'No' },
				],
			},
		},
		{
			rowType: 'select',
			selectKind: 'string',
			selectCustomId: 'menu',
			placeholder: 'Environment',
			options: SELECT_OPTIONS,
		},
		{
			rowType: 'select',
			selectKind: 'role',
			selectCustomId: 'roles',
		},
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
					{
						blockType: 'select',
						selectKind: 'string',
						selectCustomId: 'region',
						placeholder: 'Region',
						options: SELECT_OPTIONS,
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

const TARGET = { responseType: 'messageComponents' };

describe('Send and Wait › Message Components: answers', () => {
	const labels = (parameters: Record<string, unknown>) =>
		readWaitConfig(fakeContext(parameters), 0).choices.map((entry) => entry.label);
	const outputs = (parameters: Record<string, unknown>) =>
		sendAndWaitOutputs({
			resource: 'message',
			operation: 'sendAndWait',
			responseType: 'messageComponents',
			messageMode: parameters.messageMode,
			componentsV2: parameters.componentsV2,
			rows: { row: parameters['rows.row'] } as never,
			blocks: { block: parameters['blocks.block'] } as never,
		}).map((output) => output.displayName);

	it('lists the buttons and select menus of a classic message, skipping links', () => {
		expect(labels({ ...CLASSIC, ...TARGET })).toEqual(['Yes', 'No', 'Environment', 'Select 4']);
	});

	it('lists the buttons and select menus of Components V2 blocks, containers and section buttons', () => {
		expect(labels({ ...V2, ...TARGET })).toEqual(['Restart', 'Later', 'Region', 'Stop']);
	});

	it('gives the node the same outputs as the answers, Timeout first', () => {
		for (const message of [CLASSIC, V2]) {
			expect(outputs({ ...message, ...TARGET })).toEqual([
				'Timeout',
				...labels({ ...message, ...TARGET }),
			]);
		}
	});

	it('keeps the value of a component: its custom ID, else its label', () => {
		const choices = readWaitConfig(fakeContext({ ...CLASSIC, ...TARGET }), 0).choices;
		expect(choices.map((entry) => entry.value)).toEqual(['vote:yes', 'No', 'menu', 'roles']);
		expect(choices.map((entry) => entry.kind)).toEqual(['button', 'button', 'select', 'select']);
	});

	it('codes the answers clear of the form and select codes, even past the 15th', () => {
		const buttons = Array.from({ length: 20 }, (_value, index) => ({
			style: 'primary',
			label: `B${index}`,
		}));
		const rows = Array.from({ length: 4 }, (_value, row) => ({
			rowType: 'buttons',
			buttons: { button: buttons.slice(row * 5, row * 5 + 5) },
		}));
		const codes = readWaitConfig(
			fakeContext({ ...CLASSIC, 'rows.row': rows, ...TARGET }),
			0,
		).choices.map((entry) => entry.code);
		expect(codes).toHaveLength(20);
		expect(new Set(codes).size).toBe(20);
		expect(codes).not.toContain('f');
		expect(codes).not.toContain('s');
	});

	it('refuses a message without any component that can answer', () => {
		expect(() =>
			readWaitConfig(
				fakeContext({
					...CLASSIC,
					'rows.row': [
						{
							rowType: 'buttons',
							buttons: { button: [{ style: 'link', label: 'Docs', url: 'https://example.com' }] },
						},
					],
					...TARGET,
				}),
				0,
			),
		).toThrow('0 buttons and select menus in the message');
		expect(() =>
			readWaitConfig(
				fakeContext({
					...V2,
					'blocks.block': [{ blockType: 'text', textContent: 'Nothing to press' }],
					...TARGET,
				}),
				0,
			),
		).toThrow('0 buttons and select menus in the message');
	});

	it('refuses a JSON message, which has no components the node can list', () => {
		expect(() => readWaitConfig(fakeContext({ messageMode: 'json', ...TARGET }), 0)).toThrow(
			'needs "Build in the Editor"',
		);
		expect(outputs({ messageMode: 'json', ...TARGET })).toEqual(['Timeout']);
	});
});

describe('Send and Wait › Message Components: sending', () => {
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

	const choiceOf = (customId: string | undefined) => decodeWaitCustomId(customId ?? '')?.choice;

	interface Item {
		custom_id?: string;
		style?: number;
		url?: string;
		components?: Item[];
		accessory?: Item;
	}

	const buttonRows = [
		{
			rowType: 'buttons',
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
			options: SELECT_OPTIONS,
		},
	];

	it('gives each button and select menu of a classic message the ID that resumes the run, adding no row', async () => {
		const { rest, done } = run({ ...CLASSIC, 'rows.row': buttonRows, ...TARGET });
		await done;
		const sent = rest.calls[0].body as { components: Array<{ components: Item[] }> };
		expect(sent.components).toHaveLength(2);
		const [yes, docs, other] = sent.components[0].components;
		expect(decodeWaitCustomId(yes.custom_id ?? '')).toMatchObject({
			choice: 'c0',
			executionId: '42',
		});
		expect(docs).toMatchObject({ style: 5, url: 'https://example.com' });
		expect(docs.custom_id).toBeUndefined();
		expect(choiceOf(other.custom_id)).toBe('c1');
		expect(choiceOf(sent.components[1].components[0].custom_id)).toBe('c2');
	});

	it('does the same inside a Components V2 container, for sections, selects and blocks after it', async () => {
		const { rest, done } = run({ ...V2, ...TARGET });
		await done;
		const sent = rest.calls[0].body as { components: Item[] };
		const container = sent.components[1];
		expect(choiceOf(container.components?.[1].accessory?.custom_id)).toBe('c0');
		expect(choiceOf(container.components?.[2].components?.[0].custom_id)).toBe('c1');
		expect(choiceOf(container.components?.[3].components?.[0].custom_id)).toBe('c2');
		expect(choiceOf(sent.components[2].components?.[0].custom_id)).toBe('c3');
		expect(sent.components).toHaveLength(3);
	});

	it('fails before sending when the message has nothing that can answer', async () => {
		const { rest, done } = run({ ...CLASSIC, 'rows.row': [], ...TARGET });
		await expect(done).rejects.toThrow('0 buttons and select menus');
		expect(rest.calls).toEqual([]);
	});
});

describe('Send and Wait › Message Components: resuming', () => {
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

	async function resume(parameters: Record<string, unknown>, choice: string, data: object = {}) {
		const interaction = buttonInteraction('n8nw:x', {
			data: { custom_id: 'n8nw:x', component_type: 2, ...data },
		});
		registry.interactionStore(options)?.add({
			id: String(interaction.id),
			token: String(interaction.token),
			applicationId: 'app',
			kind: 'button',
		});
		return await sendAndWaitWebhook(
			{
				getBodyData: () => ({ choice, interaction }),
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
	}

	it('resumes on the output of the clicked button of the message', async () => {
		const result = await resume({ ...V2, ...TARGET }, 'c1');
		// Outputs: Timeout, Restart, Later, Region, Stop → the code c1 is Later.
		expect(result.workflowData?.findIndex((output) => output.length > 0)).toBe(2);
		expect(result.workflowData?.[2][0].json).toMatchObject({
			choice: 'Later',
			label: 'Later',
			values: [],
		});
		expect(result.workflowData).toHaveLength(5);
	});

	it('resumes on the select menu with the options picked in it', async () => {
		const result = await resume({ ...V2, ...TARGET }, 'c2', {
			component_type: 3,
			values: ['a', 'b'],
		});
		expect(result.workflowData?.findIndex((output) => output.length > 0)).toBe(3);
		expect(result.workflowData?.[3][0].json).toMatchObject({
			choice: 'region',
			label: 'Region',
			values: ['a', 'b'],
		});
	});

	it('refuses a code that matches no component of the message', async () => {
		const result = await resume({ ...V2, ...TARGET }, 'c9');
		expect(result.workflowData).toBeUndefined();
		expect(result.webhookResponse).toMatchObject({ accepted: false });
	});
});

describe('Send and Wait › Message Components: names', () => {
	it('names a button without label by its position among the answers', () => {
		const rows = [
			{
				rowType: 'buttons',
				buttons: {
					button: [
						{ style: 'success', label: 'Yes' },
						{ style: 'danger', emoji: '❌' },
					],
				},
			},
		];
		const config = readWaitConfig(fakeContext({ ...CLASSIC, 'rows.row': rows, ...TARGET }), 0);
		expect(config.choices.map((entry) => entry.label)).toEqual(['Yes', 'Button 2']);
		expect(
			sendAndWaitOutputs({
				resource: 'message',
				operation: 'sendAndWait',
				responseType: 'messageComponents',
				rows: { row: rows } as never,
			}).map((output) => output.displayName),
		).toEqual(['Timeout', 'Yes', 'Button 2']);
	});
});
