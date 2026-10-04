import { WAIT_INDEFINITELY } from 'n8n-workflow';
import { DiscordInputError } from '../../../../../shared/api/errors';
import {
	countComponents,
	FLAG_IS_COMPONENTS_V2,
} from '../../../../../shared/builders/message/blocks';
import { buildButton, buildSelect } from '../../../../../shared/builders/message/components';
import { MessageBuildError } from '../../../../../shared/builders/message/errors';
import type { BuiltMessage, ButtonStyleName } from '../../../../../shared/builders/message/types';
import { integer, text, type ParameterSource } from '../../../../../shared/builders/params';
import {
	answerComponents,
	readComponentLayout,
} from '../../../../../shared/sendAndWait/messageComponents';
import { parseIdList } from '../../../../../shared/events/filters';
import { objects, toJson, type JsonObject } from '../../../../../shared/events/json';
import {
	encodeWaitCustomId,
	OPEN_FORM_CHOICE,
	type ResumeTarget,
} from '../../../../../shared/sendAndWait/codec';

export type ResponseType = 'approval' | 'customButtons' | 'messageComponents' | 'select' | 'form';
export type AfterResponse = 'disable' | 'delete' | 'nothing';

export interface WaitChoice {
	/** Carried by the custom ID (buttons) or the select option value. */
	readonly code: string;
	/** Returned to the workflow as $json.choice. */
	readonly value: string;
	readonly label: string;
	readonly style?: ButtonStyleName;
	readonly emoji?: string;
	readonly description?: string;
	/** Message Components: a select menu answers with the options picked in it. */
	readonly kind?: 'button' | 'select';
}

export interface WaitConfig {
	readonly responseType: ResponseType;
	/** Answers in output order; output 0 is Timeout. */
	readonly choices: WaitChoice[];
	readonly selectPlaceholder?: string;
	readonly formButtonLabel: string;
	readonly allowedUserIds: string[];
	readonly allowedRoleIds: string[];
	readonly notAllowedMessage: string;
	readonly afterResponse: AfterResponse;
	/** WAIT_INDEFINITELY without time limit. */
	readonly waitTill: Date;
}

export const SELECT_CHOICE = 's';
export const FORM_OPEN = OPEN_FORM_CHOICE;
export const FORM_SUBMIT = 'm';
export const DEFAULT_NOT_ALLOWED = 'You are not allowed to answer this request';

/**
 * n8n 2.41+ derives a "Human in the Loop" tool for AI agents from every node offering Send and
 * Wait (type `…discordBotHitlTool`): approval only, a `message` parameter, one AI tool output.
 */
export function isHitlTool(nodeType: string): boolean {
	return nodeType.endsWith('HitlTool');
}

const RESPONSE_TYPES: readonly ResponseType[] = [
	'approval',
	'customButtons',
	'messageComponents',
	'select',
	'form',
];
const AFTER_RESPONSES: readonly AfterResponse[] = ['disable', 'delete', 'nothing'];
const BUTTON_STYLES: readonly ButtonStyleName[] = ['primary', 'secondary', 'success', 'danger'];
const WAIT_UNITS = ['minutes', 'hours', 'days'] as const;
const UNIT_MS: Readonly<Record<(typeof WAIT_UNITS)[number], number>> = {
	minutes: 60_000,
	hours: 3_600_000,
	days: 86_400_000,
};
const MAX_BUTTONS = 5;
const MAX_MESSAGE_COMPONENTS = 25;
const MAX_OPTIONS = 25;
const MAX_ROWS = 5;
const MAX_COMPONENTS = 40;

function pick<T extends string>(allowed: readonly T[], value: unknown, fallback: T): T {
	return allowed.find((candidate) => candidate === value) ?? fallback;
}

function label(value: unknown, fallback: string): string {
	return text(value)?.trim() ?? fallback;
}

function choice(fields: {
	code: string;
	value: string;
	label: string;
	style?: ButtonStyleName;
	emoji?: string;
	description?: string;
	kind?: 'button' | 'select';
}): WaitChoice {
	return Object.fromEntries(
		Object.entries(fields).filter(([, entry]) => entry !== undefined),
	) as unknown as WaitChoice;
}

function readChoices(
	get: (name: string, fallback: unknown) => unknown,
	responseType: ResponseType,
	source: ParameterSource,
	itemIndex: number,
): WaitChoice[] {
	switch (responseType) {
		case 'messageComponents': {
			// One answer per button and select menu of the message, in the order of the editor.
			const found = answerComponents(readComponentLayout(source, itemIndex));
			if (found.length === 0 || found.length > MAX_MESSAGE_COMPONENTS) {
				throw new MessageBuildError(
					'Send and Wait',
					`${found.length} buttons and select menus in the message, between 1 and ${MAX_MESSAGE_COMPONENTS} required (Link and Premium buttons do not count)`,
				);
			}
			return found.map((component, index) => {
				// "c" keeps the code clear of the codes of the form and of the select response type.
				const code = `c${index.toString(36)}`;
				if (component.kind === 'select') {
					const name = label(component.select.placeholder, `Select ${index + 1}`);
					return choice({
						code,
						value: text(component.select.customId) ?? name,
						label: name,
						kind: 'select',
					});
				}
				const name = label(component.button.label, `Button ${index + 1}`);
				return choice({
					code,
					value: text(component.button.customId) ?? name,
					label: name,
					style: pick(BUTTON_STYLES, component.button.style, 'primary'),
					emoji: component.button.emoji,
					kind: 'button',
				});
			});
		}
		case 'customButtons': {
			const entries = objects(get('choices.choice', []));
			if (entries.length === 0 || entries.length > MAX_BUTTONS) {
				throw new MessageBuildError(
					'Send and Wait',
					`${entries.length} buttons, between 1 and ${MAX_BUTTONS} required`,
				);
			}
			return entries.map((entry, index) => {
				const name = label(entry.label, `Button ${index + 1}`);
				return choice({
					code: index.toString(36),
					value: text(entry.value) ?? name,
					label: name,
					style: pick(BUTTON_STYLES, entry.style, 'primary'),
					emoji: text(entry.emoji),
				});
			});
		}
		case 'select': {
			const entries = objects(get('selectChoices.choice', []));
			if (entries.length === 0 || entries.length > MAX_OPTIONS) {
				throw new MessageBuildError(
					'Send and Wait',
					`${entries.length} options, between 1 and ${MAX_OPTIONS} required`,
				);
			}
			return entries.map((entry, index) => {
				const name = label(entry.label, `Option ${index + 1}`);
				return choice({
					code: String(index),
					value: text(entry.value) ?? name,
					label: name,
					description: text(entry.description),
					emoji: text(entry.emoji),
				});
			});
		}
		case 'form':
			return [{ code: FORM_SUBMIT, value: 'submit', label: 'Submitted' }];
		default:
			return [
				{
					code: '0',
					value: 'approve',
					label: label(get('approveLabel', 'Approve'), 'Approve'),
					style: 'success',
				},
				{
					code: '1',
					value: 'decline',
					label: label(get('declineLabel', 'Decline'), 'Decline'),
					style: 'danger',
				},
			];
	}
}

function readWaitTill(get: (name: string, fallback: unknown) => unknown, now: number): Date {
	if (get('limitWaitTime', false) !== true) {
		return WAIT_INDEFINITELY;
	}
	const amount = integer(get('waitAmount', 1)) ?? 1;
	if (amount < 1) {
		throw new DiscordInputError('Wait Amount must be at least 1');
	}
	return new Date(now + amount * UNIT_MS[pick(WAIT_UNITS, get('waitUnit', 'hours'), 'hours')]);
}

export function readWaitConfig(
	source: ParameterSource,
	itemIndex: number,
	now = Date.now(),
): WaitConfig {
	const get = (name: string, fallback: unknown): unknown =>
		source.getNodeParameter(name, itemIndex, fallback);
	const responseType = pick(RESPONSE_TYPES, get('responseType', 'approval'), 'approval');
	const placeholder = text(get('selectPlaceholder', ''));
	return {
		responseType,
		choices: readChoices(get, responseType, source, itemIndex),
		...(placeholder === undefined ? {} : { selectPlaceholder: placeholder }),
		formButtonLabel: label(get('formButtonLabel', 'Respond'), 'Respond'),
		allowedUserIds: parseIdList(get('allowedUserIds', '')),
		allowedRoleIds: parseIdList(get('allowedRoleIds', '')),
		notAllowedMessage: label(get('notAllowedMessage', DEFAULT_NOT_ALLOWED), DEFAULT_NOT_ALLOWED),
		afterResponse: pick(AFTER_RESPONSES, get('afterResponse', 'disable'), 'disable'),
		waitTill: readWaitTill(get, now),
	};
}

/** The action row answering the request; each custom ID resumes this execution. */
export function waitComponents(config: WaitConfig, target: ResumeTarget): JsonObject {
	switch (config.responseType) {
		case 'select':
			return {
				type: 1,
				components: [
					toJson(
						buildSelect(
							{
								kind: 'string',
								customId: encodeWaitCustomId(target, SELECT_CHOICE),
								placeholder: config.selectPlaceholder,
								minValues: 1,
								maxValues: 1,
								options: config.choices.map((entry) => ({
									label: entry.label,
									value: entry.code,
									description: entry.description,
									emoji: entry.emoji,
								})),
								defaultValues: [],
								channelTypes: [],
							},
							'Send and Wait › Select',
						).toJSON(),
					),
				],
			};
		case 'form':
			return {
				type: 1,
				components: [
					toJson(
						buildButton(
							{
								style: 'primary',
								label: config.formButtonLabel,
								customId: encodeWaitCustomId(target, FORM_OPEN),
							},
							'Send and Wait › Button',
						).toJSON(),
					),
				],
			};
		default:
			return {
				type: 1,
				components: config.choices.map((entry, index) =>
					toJson(
						buildButton(
							{
								style: entry.style ?? 'primary',
								label: entry.label,
								emoji: entry.emoji,
								customId: encodeWaitCustomId(target, entry.code),
							},
							`Send and Wait › Button ${index + 1}`,
						).toJSON(),
					),
				),
			};
	}
}

/** Appends the answer row to a built message, within Discord's limits. */
export function withWaitComponents(built: BuiltMessage, row: JsonObject): BuiltMessage {
	const components = [...objects(built.body.components), row];
	const flags = typeof built.body.flags === 'number' ? built.body.flags : 0;
	if ((flags & FLAG_IS_COMPONENTS_V2) !== 0) {
		const count = countComponents(components);
		if (count > MAX_COMPONENTS) {
			throw new MessageBuildError(
				'Send and Wait',
				`${count} components with the answer, maximum ${MAX_COMPONENTS}`,
			);
		}
	} else if (components.length > MAX_ROWS) {
		throw new MessageBuildError(
			'Send and Wait',
			`the message already has ${MAX_ROWS} rows; remove one to make room for the answer`,
		);
	}
	return { body: { ...built.body, components }, files: built.files };
}
