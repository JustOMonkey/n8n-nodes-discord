import { describe, expect, it } from 'vitest';
import { commandResource } from '../../nodes/DiscordBot/resources/command';
import { FakeRest } from '../helpers/fakeRest';
import { fakeContext } from '../helpers/fakeContext';

const COMMANDS = '/applications/app/commands';
const GUILD = '111111111111111111';

function run(operation: string, parameters: Record<string, unknown>, rest = new FakeRest()) {
	rest.respond('GET', '/applications/@me', { id: 'app' });
	const definition = commandResource.operations.find((candidate) => candidate.value === operation);
	if (definition === undefined) throw new Error(`No operation ${operation}`);
	return { rest, result: definition.execute(fakeContext(parameters, { rest }), 0) };
}

const SLASH = {
	commandType: 'slash',
	commandName: 'ping',
	commandDescription: 'Ping',
	commandOptionsMode: 'ui',
};

describe('Command resource', () => {
	it('lists the six operations', () => {
		expect(commandResource.operations.map((operation) => operation.value).sort()).toEqual([
			'create',
			'delete',
			'edit',
			'get',
			'getMany',
			'overwriteAll',
		]);
	});

	it('creates a global command and returns it', async () => {
		const rest = new FakeRest().respond('POST', COMMANDS, { id: 'c1', name: 'ping' });
		const { result } = run('create', { ...SLASH, commandScope: 'global' }, rest);
		expect(await result).toEqual({ json: { id: 'c1', name: 'ping' } });
		expect(rest.calls.find((call) => call.method === 'POST')?.body).toEqual({
			type: 1,
			name: 'ping',
			description: 'Ping',
		});
	});

	it('creates a context menu command in one server', async () => {
		const rest = new FakeRest().respond('POST', `/applications/app/guilds/${GUILD}/commands`, {
			id: 'c2',
		});
		const { result } = run(
			'create',
			{
				commandType: 'user',
				commandName: 'Report user',
				commandScope: 'guild',
				guild: { mode: 'id', value: GUILD },
			},
			rest,
		);
		await result;
		expect(rest.calls.find((call) => call.method === 'POST')).toMatchObject({
			route: `/applications/app/guilds/${GUILD}/commands`,
			body: { type: 2, name: 'Report user' },
		});
	});

	it('rejects a definition Discord would refuse before calling it', async () => {
		const { result } = run('create', { ...SLASH, commandName: 'Ping', commandScope: 'global' });
		await expect(result).rejects.toThrow(/lowercase/);
	});

	it('needs a server when the scope is Server', async () => {
		const { result } = run('create', { ...SLASH, commandScope: 'guild', guild: { mode: 'list', value: '' } });
		await expect(result).rejects.toThrow(/server/i);
	});

	it('edits a command without sending its type', async () => {
		const rest = new FakeRest().respond('PATCH', `${COMMANDS}/222222222222222222`, { id: '2' });
		const { result } = run(
			'edit',
			{ ...SLASH, commandScope: 'global', commandId: '222222222222222222' },
			rest,
		);
		await result;
		expect(rest.calls.find((call) => call.method === 'PATCH')?.body).toEqual({
			name: 'ping',
			description: 'Ping',
			// What the node leaves empty is cleared explicitly, a PATCH keeps the rest.
			options: [],
			default_member_permissions: null,
			nsfw: false,
			name_localizations: null,
			description_localizations: null,
			contexts: null,
			integration_types: null,
		});
	});

	it('gets, lists and deletes commands', async () => {
		const rest = new FakeRest()
			.respond('GET', `${COMMANDS}/222222222222222222`, { id: '2', name: 'ping' })
			.respond('GET', COMMANDS, [{ id: '1' }, { id: '2' }]);
		expect(await run('get', { commandScope: 'global', commandId: '222222222222222222' }, rest).result).toEqual({
			json: { id: '2', name: 'ping' },
		});
		expect(await run('getMany', { commandScope: 'global', withLocalizations: true }, rest).result).toEqual([
			{ json: { id: '1' } },
			{ json: { id: '2' } },
		]);
		expect(rest.calls.find((call) => call.method === 'GET' && call.route === COMMANDS)?.query).toEqual({
			with_localizations: 'true',
		});
		expect(await run('delete', { commandScope: 'global', commandId: '222222222222222222' }, rest).result).toEqual({
			json: { success: true, id: '222222222222222222' },
		});
		expect(rest.calls.some((call) => call.method === 'DELETE' && call.route === `${COMMANDS}/222222222222222222`)).toBe(true);
	});

	it('refuses an invalid command ID', async () => {
		const { result } = run('get', { commandScope: 'global', commandId: 'nope' });
		await expect(result).rejects.toThrow(/Command ID/);
	});

	it('overwrites all commands only after the confirmation and validates each entry', async () => {
		const entries = JSON.stringify([
			{ name: 'ping', description: 'Ping' },
			{ type: 2, name: 'Report user' },
		]);
		const unconfirmed = run('overwriteAll', {
			commandScope: 'global',
			commandsJson: entries,
			confirmOverwrite: false,
		});
		await expect(unconfirmed.result).rejects.toThrow(/confirm/i);
		expect(unconfirmed.rest.calls.some((call) => call.method === 'PUT')).toBe(false);

		const rest = new FakeRest().respond('PUT', COMMANDS, [{ id: '1' }, { id: '2' }]);
		const confirmed = run(
			'overwriteAll',
			{ commandScope: 'global', commandsJson: entries, confirmOverwrite: true },
			rest,
		);
		expect(await confirmed.result).toEqual([{ json: { id: '1' } }, { json: { id: '2' } }]);
		expect(rest.calls.find((call) => call.method === 'PUT')?.body).toEqual([
			{ name: 'ping', description: 'Ping' },
			{ type: 2, name: 'Report user' },
		]);

		const bad = run('overwriteAll', {
			commandScope: 'global',
			commandsJson: JSON.stringify([{ name: 'Bad Name', description: 'x' }]),
			confirmOverwrite: true,
		});
		await expect(bad.result).rejects.toThrow(/Command 1/);
	});
});
