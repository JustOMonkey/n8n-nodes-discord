import type { IDataObject, INodeExecutionData, ITriggerFunctions } from 'n8n-workflow';
import { DiscordInputError } from '../../shared/api/errors';
import { downloadFile } from '../../shared/builders/files';
import { buildMessage } from '../../shared/builders/message/build';
import { readMessageInput } from '../../shared/builders/message/read';
import { readModal } from '../../shared/builders/modal/read';
import { text, type BuilderReadContext } from '../../shared/builders/params';
import { matchesFilters, type TriggerFilters } from '../../shared/events/filters';
import { objects, toDataObject } from '../../shared/events/json';
import { interactionItem, isCommandEvent } from '../../shared/interactions/payload';
import type { AckPlan, DeferKind, InteractionClaim } from '../../shared/interactions/router';
import {
	buildRouteTable,
	matchRoute,
	type AckOverride,
	type RouteTable,
	type RuleOperator,
} from '../../shared/interactions/rules';

const OPERATORS: readonly RuleOperator[] = ['equals', 'startsWith', 'template', 'regex'];
const OVERRIDES: readonly AckOverride[] = [
	'default',
	'deferUpdate',
	'deferReply',
	'deferReplyEphemeral',
	'workflow',
];
const DEFER_KINDS: readonly DeferKind[] = ['deferUpdate', 'deferReply', 'deferReplyEphemeral'];
const AUTO_DEFER_MS = { minimum: 500, maximum: 2900, standard: 2500 };

function pick<T extends string>(allowed: readonly T[], value: unknown, fallback: T): T {
	return allowed.find((candidate) => candidate === value) ?? fallback;
}

export interface InteractionSettings {
	readonly routes: RouteTable;
	readonly ack: AckPlan;
	readonly autoDefer: { readonly afterMs: number; readonly then: DeferKind };
	readonly notAllowedReply?: string;
}

/** Trigger parameters seen by the message and modal readers: no input item, static values. */
function builderContext(trigger: ITriggerFunctions): BuilderReadContext {
	return {
		getNodeParameter: (name, _itemIndex, fallback) => trigger.getNodeParameter(name, fallback),
		binaryFile: async () => {
			throw new DiscordInputError('A trigger has no input data: attach the files from a URL');
		},
		downloadFile: async (url) => await downloadFile(trigger.helpers, url),
	};
}

function autoDeferDelay(value: unknown): number {
	return typeof value === 'number' && Number.isFinite(value)
		? Math.min(AUTO_DEFER_MS.maximum, Math.max(AUTO_DEFER_MS.minimum, value))
		: AUTO_DEFER_MS.standard;
}

async function readAckPlan(
	trigger: ITriggerFunctions,
	eventName: string,
	autoDefer: InteractionSettings['autoDefer'],
): Promise<AckPlan> {
	const command = isCommandEvent(eventName);
	const ephemeral = command
		? trigger.getNodeParameter('ackEphemeral', false) === true
		: trigger.getNodeParameter('ackEphemeral', true) !== false;
	switch (trigger.getNodeParameter('ack', command ? 'deferReply' : 'deferUpdate')) {
		case 'deferReply':
			return { type: 'deferReply', ephemeral };
		case 'reply':
			return {
				type: 'reply',
				ephemeral,
				message: buildMessage(await readMessageInput(builderContext(trigger), 0)),
			};
		case 'modal':
			if (eventName === 'modalSubmit') {
				throw new DiscordInputError(
					'A modal cannot answer a modal submission',
					'Choose another Acknowledge option',
				);
			}
			return { type: 'modal', modal: readModal(builderContext(trigger), 0) };
		case 'workflow':
			return { type: 'workflow', afterMs: autoDefer.afterMs, then: autoDefer.then };
		default:
			return { type: 'deferUpdate' };
	}
}

/** Routing, acknowledgement and replies of an interaction trigger, checked at activation. */
export async function readInteractionSettings(
	trigger: ITriggerFunctions,
	eventName: string,
	options: IDataObject,
): Promise<InteractionSettings> {
	const rules = objects(trigger.getNodeParameter('rules.rule', [])).map((rule) => ({
		name: text(rule.outputName) ?? '',
		operator: pick(OPERATORS, rule.operator, 'equals'),
		value: typeof rule.value === 'string' ? rule.value : '',
		ack: pick(OVERRIDES, rule.ack, 'default'),
	}));
	const routes = buildRouteTable(
		trigger.getNodeParameter('routing', 'single') === 'rules' ? 'rules' : 'single',
		rules,
		trigger.getNodeParameter('fallback', false) === true,
	);
	const autoDefer = {
		afterMs: autoDeferDelay(options.autoDeferMs),
		then: pick(DEFER_KINDS, options.autoDeferType, 'deferUpdate'),
	};
	const notAllowedReply = text(options.notAllowedReply);
	return {
		routes,
		ack: await readAckPlan(trigger, eventName, autoDefer),
		autoDefer,
		...(notAllowedReply === undefined ? {} : { notAllowedReply }),
	};
}

export function overridePlan(override: AckOverride, settings: InteractionSettings): AckPlan {
	switch (override) {
		case 'deferUpdate':
			return { type: 'deferUpdate' };
		case 'deferReply':
			return { type: 'deferReply', ephemeral: false };
		case 'deferReplyEphemeral':
			return { type: 'deferReply', ephemeral: true };
		case 'workflow':
			return {
				type: 'workflow',
				afterMs: settings.autoDefer.afterMs,
				then: settings.autoDefer.then,
			};
		default:
			return settings.ack;
	}
}

export interface ClaimOptions {
	readonly settings: InteractionSettings;
	readonly testMode: boolean;
	/** Server, channel and DM filters: which interactions the trigger claims. */
	readonly scope: TriggerFilters;
	/** User and role filters: who may use them. */
	readonly permissions: TriggerFilters;
	emit(output: number, item: INodeExecutionData): void;
}

export function createClaim(options: ClaimOptions): InteractionClaim {
	const { settings } = options;
	return {
		testMode: options.testMode,
		inScope: (context) => matchesFilters(context, options.scope),
		match: (customId) => matchRoute(settings.routes, customId),
		allowed: (context) => matchesFilters(context, options.permissions),
		notAllowedReply: settings.notAllowedReply,
		ackFor: (match) => overridePlan(match.ack, settings),
		deliver: (delivery) => {
			const json = interactionItem(delivery.event.name, delivery.event.data, {
				params: delivery.params,
				ack: delivery.ack,
			});
			options.emit(delivery.output, { json: toDataObject(json) });
		},
	};
}

/** One array per trigger output; the item goes to the output of its rule. */
export function outputsWith(
	output: number,
	count: number,
	item: INodeExecutionData,
): INodeExecutionData[][] {
	return Array.from({ length: Math.max(count, output + 1) }, (_, index) =>
		index === output ? [item] : [],
	);
}
