import type { IWebhookFunctions } from 'n8n-workflow';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { DiscordBot } from '../../nodes/DiscordBot/DiscordBot.node';
import { sendAndWaitWebhook } from '../../nodes/DiscordBot/resources/message/sendAndWait/webhook';
import { parseCredentials } from '../../shared/connection/options';
import { DiscordConnectionRegistry } from '../../shared/connection/registry';
import { FakeGatewayClient } from '../helpers/fakeClient';
import { FakeRest } from '../helpers/fakeRest';
import {
	buttonInteraction,
	CODE,
	modalInteraction,
	selectInteraction,
} from '../helpers/interactions';

const options = parseCredentials({ botToken: 'token' });
let rest: FakeRest;
let registry: DiscordConnectionRegistry;

beforeEach(async () => {
	rest = new FakeRest();
	registry = new DiscordConnectionRegistry({
		createClient: () => new FakeGatewayClient(rest as never),
	});
	// A REST call opens the connection whose router records the interactions it receives.
	await registry.withRest(options, async () => undefined);
});

afterEach(async () => {
	await registry.closeAll();
});

/** Records the interaction as the router does before posting it to n8n. */
function received(interaction: Record<string, unknown>): Record<string, unknown> {
	registry.interactionStore(options)?.add({
		id: String(interaction.id),
		token: String(interaction.token),
		applicationId: 'app',
		kind: 'button',
	});
	return interaction;
}

function webhook(
	parameters: Record<string, unknown>,
	body: Record<string, unknown>,
	type = '@justonemonkey/n8n-nodes-discord.discordBot',
) {
	return {
		getBodyData: () => body,
		getNodeParameter: (name: string, fallback?: unknown) =>
			name in parameters ? parameters[name] : fallback,
		getCredentials: async () => ({ botToken: 'token' }),
		getNode: () => ({
			id: 'node-1',
			name: 'Discord Bot',
			type,
			typeVersion: 1,
			position: [0, 0],
			parameters: {},
		}),
	} as unknown as IWebhookFunctions;
}

const outputOf = (data: unknown[][] | undefined) => data?.findIndex((output) => output.length > 0);

describe('Send and Wait webhook', () => {
	it('resumes on the output of the answer and tells the router how to close the request (final review)', async () => {
		const interaction = received(buttonInteraction('n8nw:x'));
		const result = await sendAndWaitWebhook(webhook({}, { choice: '1', interaction }), registry);
		expect(outputOf(result.workflowData)).toBe(2);
		expect(result.workflowData?.[2][0].json).toMatchObject({
			choice: 'decline',
			label: 'Decline',
			approved: false,
			user: { id: 'u1' },
		});
		// n8n answers only once the execution really resumed: the router edits the message then,
		// so two clicks can never both edit it.
		expect(rest.calls).toEqual([]);
		expect(result.webhookResponse).toEqual({
			accepted: true,
			close: {
				channel_id: 'c1',
				message_id: 'm1',
				body: {
					content: 'Vote\n✅ Decline — by <@u1>',
					components: [
						{
							type: 1,
							components: [
								{ type: 2, style: 3, label: 'Yes', custom_id: 'n8nw:x', disabled: true },
							],
						},
					],
					allowed_mentions: { parse: [] },
				},
			},
		});
	});

	it('refuses an answer the bot did not receive (Review Focus 1)', async () => {
		const forged = buttonInteraction('n8nw:x', {
			id: 'forged',
			member: { user: { id: 'boss' }, roles: [] },
		});
		expect(
			await sendAndWaitWebhook(webhook({}, { choice: '0', interaction: forged }), registry),
		).toEqual({
			webhookResponse: { accepted: false, message: 'This answer could not be verified' },
		});
		const genuine = received(buttonInteraction('n8nw:x', { id: 'i3' }));
		const tampered = { ...genuine, token: `${CODE}-guessed` };
		const result = await sendAndWaitWebhook(
			webhook({}, { choice: '0', interaction: tampered }),
			registry,
		);
		expect(result.workflowData).toBeUndefined();
		expect(rest.calls).toEqual([]);
	});

	it('refuses people who may not answer, without resuming', async () => {
		const interaction = received(buttonInteraction('n8nw:x'));
		const result = await sendAndWaitWebhook(
			webhook(
				{ allowedRoleIds: 'r9', notAllowedMessage: 'Managers only' },
				{ choice: '0', interaction },
			),
			registry,
		);
		expect(result).toEqual({ webhookResponse: { accepted: false, message: 'Managers only' } });
	});

	it('maps select values and form fields to their outputs', async () => {
		const select = received(selectInteraction('n8nw:x', ['1'], 3, { id: 'i4' }));
		const picked = await sendAndWaitWebhook(
			webhook(
				{
					responseType: 'select',
					'selectChoices.choice': [
						{ label: 'Red', value: 'red' },
						{ label: 'Blue', value: 'blue' },
					],
					afterResponse: 'nothing',
				},
				{ choice: 's', interaction: select },
			),
			registry,
		);
		expect(outputOf(picked.workflowData)).toBe(2);
		expect(picked.workflowData?.[2][0].json).toMatchObject({
			choice: 'blue',
			label: 'Blue',
			values: ['blue'],
		});
		const form = received(
			modalInteraction(
				'n8nw:x',
				[{ type: 18, component: { type: 4, custom_id: 'reason', value: 'Hotfix' } }],
				{ id: 'i5' },
			),
		);
		const submitted = await sendAndWaitWebhook(
			webhook(
				{ responseType: 'form', afterResponse: 'nothing' },
				{ choice: 'm', interaction: form },
			),
			registry,
		);
		expect(outputOf(submitted.workflowData)).toBe(1);
		expect(submitted.workflowData?.[1][0].json).toMatchObject({
			choice: 'submit',
			fields: { reason: 'Hotfix' },
		});
		expect(rest.calls).toEqual([]);
	});

	it('asks to delete the message, add the answer to a Components V2 message, or do nothing', async () => {
		const deleted = received(buttonInteraction('n8nw:x', { id: 'i6' }));
		const removal = await sendAndWaitWebhook(
			webhook({ afterResponse: 'delete' }, { choice: '0', interaction: deleted }),
			registry,
		);
		expect(removal.webhookResponse).toEqual({
			accepted: true,
			close: { channel_id: 'c1', message_id: 'm1', delete: true },
		});
		const v2 = received(
			buttonInteraction('n8nw:x', {
				id: 'i7',
				message: {
					id: 'm2',
					channel_id: 'c1',
					flags: 1 << 15,
					components: [
						{ type: 10, content: 'Deploy?' },
						{ type: 1, components: [{ type: 2, style: 3, custom_id: 'n8nw:x' }] },
					],
				},
			}),
		);
		const answered = await sendAndWaitWebhook(
			webhook({}, { choice: '0', interaction: v2 }),
			registry,
		);
		expect(answered.webhookResponse).toMatchObject({
			close: {
				message_id: 'm2',
				body: {
					components: [
						{ type: 10, content: 'Deploy?' },
						{ type: 1, components: [{ type: 2, style: 3, custom_id: 'n8nw:x', disabled: true }] },
						{ type: 10, content: '✅ Approve — by <@u1>' },
					],
					allowed_mentions: { parse: [] },
				},
			},
		});
		const untouched = received(buttonInteraction('n8nw:x', { id: 'i8' }));
		const kept = await sendAndWaitWebhook(
			webhook({ afterResponse: 'nothing' }, { choice: '0', interaction: untouched }),
			registry,
		);
		expect(kept.webhookResponse).toEqual({ accepted: true });
		expect(rest.calls).toEqual([]);
	});

	it('answers the AI agent on its single output when used as a Human in the Loop tool (final review)', async () => {
		const hitl = '@justonemonkey/n8n-nodes-discord.discordBotHitlTool';
		const approve = received(buttonInteraction('n8nw:x', { id: 'i9' }));
		const approved = await sendAndWaitWebhook(
			webhook({}, { choice: '0', interaction: approve }, hitl),
			registry,
		);
		expect(approved.workflowData).toHaveLength(1);
		expect(approved.workflowData?.[0][0].json).toMatchObject({ approved: true, choice: 'approve' });
		const decline = received(buttonInteraction('n8nw:x', { id: 'i10' }));
		const declined = await sendAndWaitWebhook(
			webhook({}, { choice: '1', interaction: decline }, hitl),
			registry,
		);
		expect(declined.workflowData?.[0][0].json).toMatchObject({ approved: false });
	});

	it('declares the waiting webhook n8n resumes', () => {
		expect(new DiscordBot().description.webhooks).toEqual([
			{
				name: 'default',
				httpMethod: 'POST',
				responseMode: 'onReceived',
				responseData: '',
				path: '={{ $nodeId }}',
				restartWebhook: true,
				isFullPath: true,
			},
		]);
	});
});
