import { describe, expect, it } from 'vitest';
import { buildButton, buildRow, buildSelect } from '../../shared/builders/message/components';
import { MessageBuildError } from '../../shared/builders/message/errors';
import type { SelectInput } from '../../shared/builders/message/types';

const select = (overrides: Partial<SelectInput>): SelectInput => ({
	kind: 'string',
	customId: 'pick',
	options: [],
	defaultValues: [],
	channelTypes: [],
	...overrides,
});

describe('buildButton', () => {
	it('builds an interactive button with a parsed emoji', () => {
		expect(
			buildButton(
				{
					style: 'success',
					label: 'Yes',
					customId: 'vote:yes',
					emoji: '<:party:123456789012345678>',
				},
				'Button',
			).toJSON(),
		).toEqual({
			type: 2,
			style: 3,
			label: 'Yes',
			custom_id: 'vote:yes',
			emoji: { id: '123456789012345678', name: 'party', animated: false },
		});
	});

	it('builds link and premium buttons', () => {
		expect(
			buildButton({ style: 'link', label: 'Docs', url: 'https://n8n.io' }, 'Button').toJSON(),
		).toEqual({
			type: 2,
			style: 5,
			label: 'Docs',
			url: 'https://n8n.io',
		});
		expect(
			buildButton({ style: 'premium', skuId: '123456789012345678' }, 'Button').toJSON(),
		).toEqual({
			type: 2,
			style: 6,
			sku_id: '123456789012345678',
		});
	});

	it('names the button when a required value is missing', () => {
		expect(() => buildButton({ style: 'link', label: 'Docs' }, 'Row 1 › Button 2')).toThrow(
			'Row 1 › Button 2: link buttons need a URL',
		);
		expect(() => buildButton({ style: 'primary', label: 'Go' }, 'Button')).toThrow(
			'Button: a custom ID is required',
		);
	});

	it('wraps discord.js validation errors with the location', () => {
		expect(() =>
			buildButton({ style: 'primary', label: 'x'.repeat(81), customId: 'a' }, 'Row 2 › Button 1'),
		).toThrow(MessageBuildError);
	});
});

describe('buildSelect', () => {
	it('builds a string select with options', () => {
		expect(
			buildSelect(
				select({
					placeholder: 'Choose',
					minValues: 1,
					maxValues: 2,
					options: [
						{ label: 'Red', value: 'red', description: 'Warm', emoji: '🔴', isDefault: true },
						{ label: 'Blue', value: 'blue' },
					],
				}),
				'Select',
			).toJSON(),
		).toEqual({
			type: 3,
			custom_id: 'pick',
			placeholder: 'Choose',
			min_values: 1,
			max_values: 2,
			options: [
				{ label: 'Red', value: 'red', description: 'Warm', emoji: { name: '🔴' }, default: true },
				{ label: 'Blue', value: 'blue' },
			],
		});
	});

	it('builds user and channel selects with default values', () => {
		expect(
			buildSelect(
				select({ kind: 'user', defaultValues: ['123456789012345678'] }),
				'Select',
			).toJSON(),
		).toEqual({
			type: 5,
			custom_id: 'pick',
			default_values: [{ id: '123456789012345678', type: 'user' }],
		});
		expect(
			buildSelect(
				select({ kind: 'channel', channelTypes: [0, 5], defaultValues: ['223456789012345678'] }),
				'Select',
			).toJSON(),
		).toEqual({
			type: 8,
			custom_id: 'pick',
			channel_types: [0, 5],
			default_values: [{ id: '223456789012345678', type: 'channel' }],
		});
	});

	it('requires options for a string select', () => {
		expect(() => buildSelect(select({}), 'Row 1 › Select')).toThrow(
			'Row 1 › Select: add at least one option',
		);
	});
});

describe('buildRow', () => {
	it('limits a row to five buttons', () => {
		const buttons = Array.from({ length: 6 }, (_, index) => ({
			style: 'secondary' as const,
			label: String(index),
			customId: `b${index}`,
		}));
		expect(() => buildRow({ type: 'buttons', buttons }, 'Row 1')).toThrow(
			'Row 1: 6 buttons, maximum 5',
		);
		expect(() => buildRow({ type: 'buttons', buttons: [] }, 'Row 1')).toThrow(
			'Row 1: add at least one button',
		);
	});
});
