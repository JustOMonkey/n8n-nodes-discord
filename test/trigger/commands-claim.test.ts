import type { ITriggerFunctions } from 'n8n-workflow';
import { describe, expect, it, vi } from 'vitest';
import { interactionOutputs, triggerProperties } from '../../nodes/DiscordBotTrigger/description';
import { createCommandClaim, readCommandSettings } from '../../nodes/DiscordBotTrigger/commands';
import { readInteractionSettings } from '../../nodes/DiscordBotTrigger/interactions';
import type { FilterContext } from '../../shared/events/context';
import { parseFilters } from '../../shared/events/filters';
import {
	autocompleteInteraction,
	slashInteraction,
	userCommandInteraction,
} from '../helpers/interactions';

function trigger(parameters: Record<string, unknown>): ITriggerFunctions {
	return {
		getNodeParameter: (name: string, fallback?: unknown) =>
			name in parameters ? parameters[name] : fallback,
		helpers: {},
	} as unknown as ITriggerFunctions;
}

const CONTEXT: FilterContext = {
	gatewayType: 'INTERACTION_CREATE',
	guildId: 'g1',
	channelIds: ['c1'],
	userId: 'u1',
	roleIds: [],
	isBot: false,
	isWebhook: false,
	isSystem: false,
	isSelf: false,
	isDm: false,
	attachmentCount: 0,
	mentionsBot: false,
};

const CONFIG = {
	event: 'slashCommand',
	commandMode: 'register',
	commandName: 'config',
	commandDescription: 'Edit the config',
	commandOptionsMode: 'json',
	commandOptionsJson: JSON.stringify([
		{
			type: 1,
			name: 'set',
			description: 'Set',
			options: [
				{ type: 3, name: 'key', description: 'Key', autocomplete: true, n8n_suggestions: ['theme', 'lang'] },
				{ type: 3, name: 'value', description: 'Value', autocomplete: true },
			],
		},
		{ type: 1, name: 'get', description: 'Get' },
	]),
	routing: 'rules',
	'rules.rule': [
		{ outputName: 'Set', operator: 'equals', value: 'config set', ack: 'default' },
		{ outputName: 'Get', operator: 'equals', value: 'config get', ack: 'default' },
	],
	autocompleteOutput: true,
};

async function claimFor(parameters: Record<string, unknown>) {
	const fake = trigger(parameters);
	const command = readCommandSettings(fake, String(parameters.event));
	const settings = await readInteractionSettings(fake, String(parameters.event), {});
	const emit = vi.fn();
	const claim = createCommandClaim({
		settings,
		command,
		testMode: false,
		scope: parseFilters({}, ['guild', 'channel', 'scope'], false),
		permissions: parseFilters({}, ['user', 'role'], false),
		emit,
	});
	return { claim, emit, command, settings };
}

describe('trigger outputs for commands', () => {
	it('adds an Autocomplete output after the rules and the fallback', () => {
		expect(
			interactionOutputs({
				event: 'slashCommand',
				routing: 'rules',
				rules: { rule: [{ outputName: 'Set' }, { outputName: 'Get' }] },
				fallback: true,
				autocompleteOutput: true,
			}).map((output) => output.displayName),
		).toEqual(['Set', 'Get', 'Fallback', 'Autocomplete']);
	});

	it('names the only other output Command, and keeps a single plain output otherwise', () => {
		expect(
			interactionOutputs({ event: 'slashCommand', routing: 'single', autocompleteOutput: true }),
		).toEqual([
			{ type: 'main', displayName: 'Command' },
			{ type: 'main', displayName: 'Autocomplete' },
		]);
		expect(interactionOutputs({ event: 'slashCommand', routing: 'single' })).toEqual([
			{ type: 'main' },
		]);
		expect(interactionOutputs({ event: 'userCommand', autocompleteOutput: true })).toEqual([
			{ type: 'main' },
		]);
	});
});

describe('trigger parameters for commands', () => {
	const property = (name: string, event: string) =>
		triggerProperties.filter(
			(candidate) =>
				candidate.name === name &&
				(candidate.displayOptions?.show?.event as string[] | undefined)?.includes(event),
		);

	it('has one acknowledge parameter per kind of event, defaulting to the right answer', () => {
		expect(property('ack', 'buttonClick')[0].default).toBe('deferUpdate');
		expect(property('ack', 'slashCommand')[0].default).toBe('deferReply');
		expect(property('ack', 'slashCommand')).toHaveLength(1);
		expect(property('ack', 'buttonClick')).toHaveLength(1);
	});

	it('shows the command definition only for command events', () => {
		expect(property('commandName', 'slashCommand')).toHaveLength(1);
		expect(property('commandName', 'buttonClick')).toHaveLength(0);
		expect(property('autocompleteOutput', 'slashCommand')).toHaveLength(1);
		expect(property('autocompleteOutput', 'userCommand')).toHaveLength(0);
	});
});

describe('readCommandSettings', () => {
	it('builds the command and finds the autocomplete sources', () => {
		const settings = readCommandSettings(trigger(CONFIG), 'slashCommand');
		expect(settings.mode).toBe('register');
		expect(settings.name).toBe('config');
		expect(settings.guildIds).toEqual([]);
		expect(settings.built?.body.name).toBe('config');
		expect([...settings.sources.keys()]).toHaveLength(2);
	});

	it('routes an existing command without building a definition', () => {
		const settings = readCommandSettings(
			trigger({ event: 'slashCommand', commandMode: 'existing', commandName: ' ping ' }),
			'slashCommand',
		);
		expect(settings).toMatchObject({ mode: 'existing', name: 'ping' });
		expect(settings.built).toBeUndefined();
	});

	it('lists the servers of a server scope', () => {
		const settings = readCommandSettings(
			trigger({
				...CONFIG,
				commandScope: 'guilds',
				commandGuildIds: '111111111111111111, 222222222222222222',
				commandDeleteOnDeactivate: true,
			}),
			'slashCommand',
		);
		expect(settings.guildIds).toEqual(['111111111111111111', '222222222222222222']);
		expect(settings.deleteOnDeactivate).toBe(true);
	});

	it('fails clearly on an empty server list, an empty name and a missing Autocomplete output', () => {
		expect(() =>
			readCommandSettings(trigger({ ...CONFIG, commandScope: 'guilds', commandGuildIds: ' ' }), 'slashCommand'),
		).toThrow(/at least one server/i);
		expect(() =>
			readCommandSettings(trigger({ ...CONFIG, commandName: ' ' }), 'slashCommand'),
		).toThrow(/Command Name/);
		expect(() =>
			readCommandSettings(trigger({ ...CONFIG, autocompleteOutput: false }), 'slashCommand'),
		).toThrow(/Autocomplete Output/);
	});
});

describe('command claim', () => {
	it('claims its own command and subcommands only', async () => {
		const { claim } = await claimFor(CONFIG);
		expect(claim.match('config set', 'command')).toMatchObject({ output: 0 });
		expect(claim.match('config get', 'command')).toMatchObject({ output: 1 });
		expect(claim.match('configure', 'command')).toBeUndefined();
		expect(claim.match('ping', 'command')).toBeUndefined();
	});

	it('sends autocomplete to the extra output and defers command replies by default', async () => {
		const { claim, settings } = await claimFor(CONFIG);
		const set = claim.match('config set', 'autocomplete');
		expect(set).toMatchObject({ output: settings.routes.outputCount });
		expect(claim.ackFor(claim.match('config get', 'command')!, slashInteraction('config'))).toEqual({
			type: 'deferReply',
			ephemeral: false,
		});
	});

	it('answers static suggestions itself and leaves the others to the workflow', async () => {
		const { claim } = await claimFor(CONFIG);
		const match = claim.match('config set', 'autocomplete')!;
		const key = autocompleteInteraction('config', [
			{ type: 1, name: 'set', options: [{ type: 3, name: 'key', value: 'TH', focused: true }] },
		]);
		expect(claim.ackFor(match, key)).toEqual({
			type: 'autocomplete',
			choices: [{ name: 'theme', value: 'theme' }],
		});
		const value = autocompleteInteraction('config', [
			{ type: 1, name: 'set', options: [{ type: 3, name: 'value', value: 'x', focused: true }] },
		]);
		expect(claim.ackFor(match, value)).toEqual({ type: 'autocompleteWorkflow', afterMs: 2500 });
	});

	it('claims a context menu command by its exact name, spaces included', async () => {
		const { claim } = await claimFor({
			event: 'userCommand',
			commandMode: 'register',
			commandName: 'Report user',
		});
		expect(claim.match('Report user', 'userContext')).toMatchObject({ output: 0 });
		expect(claim.match('Report', 'userContext')).toBeUndefined();
		expect(claim.ackFor(claim.match('Report user', 'userContext')!, userCommandInteraction('Report user'))).toEqual({
			type: 'deferReply',
			ephemeral: false,
		});
	});

	it('delivers items to the output the router chose', async () => {
		const { claim, emit } = await claimFor(CONFIG);
		claim.deliver({
			event: { name: 'slashCommand', gatewayType: 'INTERACTION_CREATE', data: slashInteraction('config'), source: {} },
			context: CONTEXT,
			output: 1,
			params: {},
			ack: 'deferred_reply',
		});
		expect(emit).toHaveBeenCalledWith(1, expect.objectContaining({ json: expect.objectContaining({ type: 'command' }) }));
	});
});
