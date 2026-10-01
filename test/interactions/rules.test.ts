import { describe, expect, it } from 'vitest';
import {
	buildRouteTable,
	compileTemplate,
	matchRoute,
	type RuleInput,
} from '../../shared/interactions/rules';

const rule = (operator: RuleInput['operator'], value: string, name = ''): RuleInput => ({
	name,
	operator,
	value,
	ack: 'default',
});

describe('compileTemplate (Review Focus 4)', () => {
	it('captures named parts lazily and matches literal parts as typed', () => {
		const pattern = compileTemplate('ticket.close(1):{id}');
		expect(pattern.exec('ticket.close(1):42')?.groups).toEqual({ id: '42' });
		expect(pattern.test('ticketXclose(1):42')).toBe(false);
		expect(compileTemplate('vote:{choice}:{id}').exec('vote:yes:42:extra')?.groups).toEqual({
			choice: 'yes',
			id: '42:extra',
		});
		expect(compileTemplate('vote:{choice}').test('vote:')).toBe(false);
		expect(compileTemplate('vote:{choice}').test('xvote:yes')).toBe(false);
	});

	it('rejects invalid and repeated parameter names', () => {
		expect(() => compileTemplate('a:{bad-name}', 'Rule 2')).toThrow(
			'Rule 2: "{bad-name}" is not a valid parameter name',
		);
		expect(() => compileTemplate('{id}:{id}')).toThrow(
			'Template: the parameter {id} appears twice',
		);
	});
});

describe('buildRouteTable', () => {
	it('names outputs and adds the fallback last', () => {
		const table = buildRouteTable(
			'rules',
			[rule('equals', 'vote:yes', 'Yes'), rule('equals', 'vote:no')],
			true,
		);
		expect(table.rules.map((entry) => entry.name)).toEqual(['Yes', 'Rule 2']);
		expect(table.fallbackOutput).toBe(2);
		expect(table.outputCount).toBe(3);
		expect(buildRouteTable('single', [], false)).toEqual({
			mode: 'single',
			rules: [],
			outputCount: 1,
		});
	});

	it('explains invalid rules', () => {
		expect(() => buildRouteTable('rules', [rule('equals', '')], false)).toThrow(
			'Rule 1: the value is empty',
		);
		expect(() => buildRouteTable('rules', [rule('regex', '(')], false)).toThrow(
			/^Rule 1: invalid regular expression/,
		);
		expect(() => buildRouteTable('rules', [], false)).toThrow(
			'Add at least one routing rule, or turn on the fallback output',
		);
	});
});

describe('matchRoute', () => {
	const table = buildRouteTable(
		'rules',
		[
			rule('regex', '^vote:(?<choice>\\w+)$'),
			rule('startsWith', 'vote:'),
			rule('template', 'vote:{choice}'),
			rule('equals', 'vote:yes'),
		],
		true,
	);

	it('prefers equals, then template, then starts with, then regex', () => {
		expect(matchRoute(table, 'vote:yes')).toEqual({
			output: 3,
			rank: 1,
			params: {},
			ack: 'default',
		});
		expect(matchRoute(table, 'vote:no')).toEqual({
			output: 2,
			rank: 2,
			params: { choice: 'no' },
			ack: 'default',
		});
	});

	it('uses regex groups as parameters and falls back last', () => {
		const regexOnly = buildRouteTable('rules', [rule('regex', '^ticket-(?<id>\\d+)$')], false);
		expect(matchRoute(regexOnly, 'ticket-7')?.params).toEqual({ id: '7' });
		expect(matchRoute(regexOnly, 'other')).toBeUndefined();
		expect(matchRoute(table, 'other')).toEqual({
			output: 4,
			rank: 5,
			params: {},
			ack: 'default',
		});
	});

	it('routes everything to the single output', () => {
		expect(matchRoute(buildRouteTable('single', [], false), 'anything')).toEqual({
			output: 0,
			rank: 5,
			params: {},
			ack: 'default',
		});
	});

	it('keeps the first rule among equally specific ones', () => {
		const twice = buildRouteTable(
			'rules',
			[rule('startsWith', 'a'), rule('startsWith', 'ab')],
			false,
		);
		expect(matchRoute(twice, 'abc')?.output).toBe(0);
	});
});
