import { MessageBuildError } from '../builders/message/errors';
import { readBlock, readRow } from '../builders/message/read';
import {
	emptyMessageOptions,
	type BlockInput,
	type ButtonInput,
	type ChildBlockInput,
	type MessageInput,
	type RowInput,
} from '../builders/message/types';
import { objects } from '../events/json';
import type { ParameterSource } from '../builders/params';

/** Link and premium buttons open something else: they never answer a request. */
export function isClickable(button: ButtonInput): boolean {
	return button.style !== 'link' && button.style !== 'premium';
}

type ButtonMapper = (button: ButtonInput, index: number) => ButtonInput;

function mapRow(row: RowInput, visit: (button: ButtonInput) => ButtonInput): RowInput {
	return row.type === 'buttons' ? { type: 'buttons', buttons: row.buttons.map(visit) } : row;
}

function mapChild(block: ChildBlockInput, visit: (button: ButtonInput) => ButtonInput): ChildBlockInput {
	if (block.type === 'buttons') {
		return { type: 'buttons', buttons: block.buttons.map(visit) };
	}
	if (block.type === 'section' && block.accessory.type === 'button') {
		return { ...block, accessory: { type: 'button', button: visit(block.accessory.button) } };
	}
	return block;
}

function mapBlock(block: BlockInput, visit: (button: ButtonInput) => ButtonInput): BlockInput {
	return block.type === 'container'
		? { ...block, children: block.children.map((child) => mapChild(child, visit)) }
		: mapChild(block, visit);
}

/**
 * Applies `fn` to the clickable buttons of a message in the order the workflow shows them: the
 * rows of a classic message, or the blocks of a Components V2 message, containers and section
 * accessories included. The index counts clickable buttons only, and is the answer's output - 1.
 */
export function mapClickableButtons(input: MessageInput, fn: ButtonMapper): MessageInput {
	let index = 0;
	const visit = (button: ButtonInput): ButtonInput => {
		if (!isClickable(button)) {
			return button;
		}
		const next = fn(button, index);
		index += 1;
		return next;
	};
	switch (input.mode) {
		case 'classic':
			return { ...input, rows: input.rows.map((row) => mapRow(row, visit)) };
		case 'componentsV2':
			return { ...input, blocks: input.blocks.map((block) => mapBlock(block, visit)) };
		case 'json':
			throw new MessageBuildError(
				'Send and Wait',
				'Buttons From the Message needs "Build in the Editor"; a JSON message has no buttons the node can list',
			);
	}
}

export function clickableButtons(input: MessageInput): ButtonInput[] {
	const buttons: ButtonInput[] = [];
	mapClickableButtons(input, (button) => {
		buttons.push(button);
		return button;
	});
	return buttons;
}

/**
 * The components of the message in the node parameters, without its files: the webhook that
 * resumes a wait has no input data to read them from, and only needs the buttons.
 */
export function readButtonLayout(source: ParameterSource, itemIndex: number): MessageInput {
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
