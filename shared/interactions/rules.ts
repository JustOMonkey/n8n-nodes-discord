import { DiscordInputError } from '../api/errors';

export type RuleOperator = 'equals' | 'startsWith' | 'template' | 'regex';

export type AckOverride =
	| 'default'
	| 'deferUpdate'
	| 'deferReply'
	| 'deferReplyEphemeral'
	| 'workflow';

export interface RuleInput {
	name: string;
	operator: RuleOperator;
	value: string;
	ack: AckOverride;
}

export interface RouteRule extends RuleInput {
	/** Index of the trigger output this rule sends to. */
	output: number;
	rank: number;
	pattern?: RegExp;
}

export interface RouteTable {
	mode: 'single' | 'rules';
	rules: RouteRule[];
	fallbackOutput?: number;
	outputCount: number;
}

export interface RouteMatch {
	output: number;
	/** Lower is more specific; decides which trigger owns an interaction. */
	rank: number;
	params: Record<string, string>;
	ack: AckOverride;
}

export const RANKS: Readonly<Record<RuleOperator | 'fallback', number>> = {
	equals: 1,
	template: 2,
	startsWith: 3,
	regex: 4,
	fallback: 5,
};

const PLACEHOLDER = /\{([^{}]*)\}/g;
const PARAMETER_NAME = /^[A-Za-z_][A-Za-z0-9_]*$/;

function escapeRegExp(text: string): string {
	return text.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

/** `vote:{choice}:{id}` → `/^vote:(?<choice>.+?):(?<id>.+?)$/`; the other parts match as typed. */
export function compileTemplate(template: string, location = 'Template'): RegExp {
	const names = new Set<string>();
	let source = '^';
	let last = 0;
	for (const match of template.matchAll(PLACEHOLDER)) {
		const name = match[1];
		if (!PARAMETER_NAME.test(name)) {
			throw new DiscordInputError(
				`${location}: "{${name}}" is not a valid parameter name`,
				'Use letters, digits and underscores, e.g. {ticket_id}',
			);
		}
		if (names.has(name)) {
			throw new DiscordInputError(`${location}: the parameter {${name}} appears twice`);
		}
		names.add(name);
		const start = match.index ?? 0;
		source += `${escapeRegExp(template.slice(last, start))}(?<${name}>.+?)`;
		last = start + match[0].length;
	}
	return new RegExp(`${source}${escapeRegExp(template.slice(last))}$`);
}

function compileRule(rule: RuleInput, index: number): RouteRule {
	const location = `Rule ${index + 1}`;
	if (rule.value === '') {
		throw new DiscordInputError(`${location}: the value is empty`);
	}
	const compiled: RouteRule = {
		...rule,
		name: rule.name.trim() === '' ? location : rule.name.trim(),
		output: index,
		rank: RANKS[rule.operator],
	};
	if (rule.operator === 'template') {
		return { ...compiled, pattern: compileTemplate(rule.value, location) };
	}
	if (rule.operator !== 'regex') {
		return compiled;
	}
	let pattern: RegExp | undefined;
	let failure = 'unknown error';
	try {
		pattern = new RegExp(rule.value);
	} catch (error) {
		failure = error instanceof Error ? error.message : String(error);
	}
	if (pattern === undefined) {
		throw new DiscordInputError(`${location}: invalid regular expression (${failure})`);
	}
	return { ...compiled, pattern };
}

export function buildRouteTable(
	mode: 'single' | 'rules',
	rules: RuleInput[],
	fallback: boolean,
): RouteTable {
	if (mode === 'single') {
		return { mode, rules: [], outputCount: 1 };
	}
	const compiled = rules.map((rule, index) => compileRule(rule, index));
	if (compiled.length === 0 && !fallback) {
		throw new DiscordInputError('Add at least one routing rule, or turn on the fallback output');
	}
	return {
		mode,
		rules: compiled,
		fallbackOutput: fallback ? compiled.length : undefined,
		outputCount: compiled.length + (fallback ? 1 : 0),
	};
}

function testRule(rule: RouteRule, customId: string): Record<string, string> | undefined {
	switch (rule.operator) {
		case 'equals':
			return customId === rule.value ? {} : undefined;
		case 'startsWith':
			return customId.startsWith(rule.value) ? {} : undefined;
		default: {
			const match = rule.pattern?.exec(customId);
			return match ? { ...match.groups } : undefined;
		}
	}
}

/**
 * The most specific matching rule (equals → template → starts with → regex, then rule order),
 * else the fallback output; single-output triggers take every interaction in their scope.
 */
export function matchRoute(table: RouteTable, customId: string): RouteMatch | undefined {
	if (table.mode === 'single') {
		return { output: 0, rank: RANKS.fallback, params: {}, ack: 'default' };
	}
	let best: RouteMatch | undefined;
	for (const rule of table.rules) {
		const params = testRule(rule, customId);
		if (params !== undefined && (best === undefined || rule.rank < best.rank)) {
			best = { output: rule.output, rank: rule.rank, params, ack: rule.ack };
		}
	}
	if (best !== undefined) {
		return best;
	}
	return table.fallbackOutput === undefined
		? undefined
		: { output: table.fallbackOutput, rank: RANKS.fallback, params: {}, ack: 'default' };
}
