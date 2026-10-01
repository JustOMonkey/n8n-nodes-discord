import { describe, expect, it } from 'vitest';
import { buildModal } from '../../shared/builders/modal/build';
import { readModal } from '../../shared/builders/modal/read';
import type { ModalFieldInput } from '../../shared/builders/modal/types';
import type { BuilderReadContext } from '../../shared/builders/params';

const field = (overrides: Partial<ModalFieldInput>): ModalFieldInput => ({
	kind: 'shortText',
	required: true,
	choices: [],
	channelTypes: [],
	...overrides,
});

describe('buildModal', () => {
	it('wraps inputs in labels and keeps text displays', () => {
		expect(
			buildModal({
				title: 'Report a bug',
				customId: 'bug-report',
				fields: [
					field({ kind: 'textDisplay', content: 'Please describe the bug' }),
					field({
						label: 'Title',
						customId: 'title',
						placeholder: 'Short title',
						minLength: 5,
						maxLength: 80,
					}),
					field({
						kind: 'paragraph',
						label: 'Steps',
						description: 'How to reproduce',
						customId: 'steps',
						required: false,
					}),
				],
			}),
		).toEqual({
			title: 'Report a bug',
			custom_id: 'bug-report',
			components: [
				{ type: 10, content: 'Please describe the bug' },
				{
					type: 18,
					label: 'Title',
					component: {
						type: 4,
						custom_id: 'title',
						style: 1,
						required: true,
						placeholder: 'Short title',
						min_length: 5,
						max_length: 80,
					},
				},
				{
					type: 18,
					label: 'Steps',
					description: 'How to reproduce',
					component: { type: 4, custom_id: 'steps', style: 2, required: false },
				},
			],
		});
	});

	it('builds every choice field', () => {
		const choices = [
			{ label: 'Low', value: 'low' },
			{ label: 'High', value: 'high', description: 'Urgent', isDefault: true },
		];
		const components = buildModal({
			title: 'Triage',
			customId: 'triage',
			fields: [
				field({ kind: 'stringSelect', label: 'Priority', customId: 'priority', choices }),
				field({ kind: 'radioGroup', label: 'Impact', customId: 'impact', choices }),
				field({
					kind: 'checkboxGroup',
					label: 'Areas',
					customId: 'areas',
					choices,
					minValues: 1,
					maxValues: 2,
				}),
				field({ kind: 'checkbox', label: 'Confirm', customId: 'confirm', checked: true }),
				field({ kind: 'fileUpload', label: 'Logs', customId: 'logs', minValues: 1, maxValues: 3 }),
			],
		}).components as Array<{ component: { type: number } }>;
		expect(components.map((label) => label.component.type)).toEqual([3, 21, 22, 23, 19]);
		expect(components[1].component).toEqual({
			type: 21,
			custom_id: 'impact',
			required: true,
			options: [
				{ label: 'Low', value: 'low' },
				{ label: 'High', value: 'high', description: 'Urgent', default: true },
			],
		});
	});

	it('builds the entity selects', () => {
		const components = buildModal({
			title: 'Assign',
			customId: 'assign',
			fields: [
				field({ kind: 'userSelect', label: 'User', customId: 'user' }),
				field({ kind: 'roleSelect', label: 'Role', customId: 'role' }),
				field({ kind: 'mentionableSelect', label: 'Who', customId: 'who' }),
				field({ kind: 'channelSelect', label: 'Channel', customId: 'channel', channelTypes: [0] }),
			],
		}).components as Array<{ component: { type: number; channel_types?: number[] } }>;
		expect(components.map((label) => label.component.type)).toEqual([5, 6, 7, 8]);
		expect(components[3].component.channel_types).toEqual([0]);
	});

	it('locates modal errors', () => {
		expect(() => buildModal({ title: 'x', customId: 'm', fields: [] })).toThrow(
			'Modal: add at least one field',
		);
		expect(() =>
			buildModal({
				title: 'x',
				customId: 'm',
				fields: Array.from({ length: 6 }, (_, index) =>
					field({ label: 'L', customId: `f${index}` }),
				),
			}),
		).toThrow('Modal: 6 fields, maximum 5');
		expect(() =>
			buildModal({ title: 'x', customId: 'm', fields: [field({ customId: 'a' })] }),
		).toThrow('Field 1 (Short Text): a label is required');
		expect(() =>
			buildModal({
				title: 'x',
				customId: 'm',
				fields: [field({ kind: 'stringSelect', label: 'Pick', customId: 'p' })],
			}),
		).toThrow('Field 1 (String Select): add at least one choice');
	});
});

describe('readModal', () => {
	const context = (parameters: Record<string, unknown>): BuilderReadContext => ({
		getNodeParameter: (name: string, _itemIndex: number, fallback?: unknown) =>
			name in parameters ? parameters[name] : fallback,
		binaryFile: async () => ({ data: Buffer.from('') }),
		downloadFile: async () => ({ data: Buffer.from('') }),
	});

	it('builds the modal described in the editor', () => {
		const modal = readModal(
			context({
				modalMode: 'ui',
				modalTitle: 'Feedback',
				modalCustomId: 'feedback',
				'modalFields.field': [
					{
						kind: 'radioGroup',
						label: 'Rating',
						customId: 'rating',
						required: true,
						choices: {
							choice: [
								{ label: 'Good', value: 'good' },
								{ label: 'Bad', value: 'bad' },
							],
						},
					},
				],
			}),
			0,
		);
		expect(modal).toMatchObject({
			title: 'Feedback',
			custom_id: 'feedback',
			components: [{ type: 18, label: 'Rating' }],
		});
	});

	it('lets the caller set the custom ID', () => {
		const ui = context({
			modalMode: 'ui',
			modalTitle: 'Form',
			'modalFields.field': [{ kind: 'shortText', label: 'Name', customId: 'name', required: true }],
		});
		expect(readModal(ui, 0, { customId: 'n8nw:x' })).toMatchObject({ custom_id: 'n8nw:x' });
		const json = context({
			modalMode: 'json',
			modalJson: '{"title":"T","custom_id":"c","components":[]}',
		});
		expect(readModal(json, 0, { customId: 'n8nw:y' })).toMatchObject({ custom_id: 'n8nw:y' });
	});

	it('accepts a JSON modal', () => {
		expect(
			readModal(
				context({ modalMode: 'json', modalJson: '{"title":"T","custom_id":"c","components":[]}' }),
				0,
			),
		).toEqual({
			title: 'T',
			custom_id: 'c',
			components: [],
		});
		expect(() => readModal(context({ modalMode: 'json', modalJson: '[]' }), 0)).toThrow(
			'Modal JSON: the modal must be a JSON object',
		);
	});
});
