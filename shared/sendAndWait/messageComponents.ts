import { MessageBuildError } from '../builders/message/errors';
import { readBlock, readRow } from '../builders/message/read';
import {
	emptyMessageOptions,
	type BlockInput,
	type ButtonInput,
	type ChildBlockInput,
	type MessageInput,
	type RowInput,
	type SelectInput,
} from '../builders/message/types';
import type { ParameterSource } from '../builders/params';
import { objects } from '../events/json';

/** A component of the message that can answer the request. */
export type AnswerComponent =
	| { kind: 'button'; button: ButtonInput }
	| { kind: 'select'; select: SelectInput };

export interface ComponentRewrite {
	button(button: ButtonInput, index: number): ButtonInput;
	select(select: SelectInput, index: number): SelectInput;
}

/** Link and premium buttons open something else: they never answer a request. */
export function isClickable(button: ButtonInput): boolean {
	return button.style !== 'link' && button.style !== 'premium';
}

type Visit = {
	button(button: ButtonInput): ButtonInput;
	select(select: SelectInput): SelectInput;
};

function mapRow(row: RowInput, visit: Visit): RowInput {
	return row.type === 'buttons'
		? { type: 'buttons', buttons: row.buttons.map((button) => visit.button(button)) }
		: { type: 'select', select: visit.select(row.select) };
}

function mapChild(block: ChildBlockInput, visit: Visit): ChildBlockInput {
	if (block.type === 'buttons') {
		return { type: 'buttons', buttons: block.buttons.map((button) => visit.button(button)) };
	}
	if (block.type === 'select') {
		return { type: 'select', select: visit.select(block.select) };
	}
	if (block.type === 'section' && block.accessory.type === 'button') {
		return {
			...block,
			accessory: { type: 'button', button: visit.button(block.accessory.button) },
		};
	}
	return block;
}

function mapBlock(block: BlockInput, visit: Visit): BlockInput {
	return block.type === 'container'
		? { ...block, children: block.children.map((child) => mapChild(child, visit)) }
		: mapChild(block, visit);
}

/**
 * Applies the rewrite to every component that can answer, in the order the workflow shows them:
 * the rows of a classic message, or the blocks of a Components V2 message, containers and section
 * buttons included. The index counts answering components only (links and premium buttons do
 * not), and is the answer's output - 1.
 */
export function mapAnswerComponents(input: MessageInput, rewrite: ComponentRewrite): MessageInput {
	let index = 0;
	const visit: Visit = {
		button: (button) => {
			if (!isClickable(button)) {
				return button;
			}
			const next = rewrite.button(button, index);
			index += 1;
			return next;
		},
		select: (select) => {
			const next = rewrite.select(select, index);
			index += 1;
			return next;
		},
	};
	switch (input.mode) {
		case 'classic':
			return { ...input, rows: input.rows.map((row) => mapRow(row, visit)) };
		case 'componentsV2':
			return { ...input, blocks: input.blocks.map((block) => mapBlock(block, visit)) };
		case 'json':
			throw new MessageBuildError(
				'Send and Wait',
				'Message Components needs "Build in the Editor"; a JSON message has no components the node can list',
			);
	}
}

export function answerComponents(input: MessageInput): AnswerComponent[] {
	const found: AnswerComponent[] = [];
	mapAnswerComponents(input, {
		button: (button) => {
			found.push({ kind: 'button', button });
			return button;
		},
		select: (select) => {
			found.push({ kind: 'select', select });
			return select;
		},
	});
	return found;
}

/**
 * The components of the message in the node parameters, without its files: the webhook that
 * resumes a wait has no input data to read them from, and only needs the components.
 */
export function readComponentLayout(source: ParameterSource, itemIndex: number): MessageInput {
	const get = (name: string, fallback: unknown): unknown =>
		source.getNodeParameter(name, itemIndex, fallback);
	const base = { files: [], options: emptyMessageOptions() };
	if (get('messageMode', 'ui') === 'json') {
		return { mode: 'json', payload: {}, ...base };
	}
	if (get('componentsV2', false) === true) {
		return {
			mode: 'componentsV2',
			blocks: objects(get('blocks.block', [])).map(readBlock),
			...base,
		};
	}
	return {
		mode: 'classic',
		embeds: [],
		rows: objects(get('rows.row', [])).map(readRow),
		...base,
	};
}
