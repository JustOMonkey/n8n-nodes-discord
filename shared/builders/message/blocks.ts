import {
	ActionRowBuilder,
	ContainerBuilder,
	FileBuilder,
	MediaGalleryBuilder,
	MediaGalleryItemBuilder,
	SectionBuilder,
	SeparatorBuilder,
	SeparatorSpacingSize,
	TextDisplayBuilder,
	ThumbnailBuilder,
	type MessageActionRowComponentBuilder,
} from 'discord.js';
import { isJsonObject, toJson, type JsonObject } from '../../events/json';
import { buildButton, buildRow } from './components';
import { parseColor } from './embeds';
import { attempt, MessageBuildError } from './errors';
import type { BlockInput, ChildBlockInput } from './types';

export const FLAG_IS_COMPONENTS_V2 = 1 << 15;

const MAX_COMPONENTS = 40;
const MAX_SECTION_TEXTS = 3;
const MAX_GALLERY_ITEMS = 10;
const ATTACHMENT_URL = 'attachment://';

const BLOCK_LABELS: Readonly<Record<BlockInput['type'], string>> = {
	container: 'Container',
	text: 'Text',
	section: 'Section',
	mediaGallery: 'Media Gallery',
	separator: 'Separator',
	buttons: 'Buttons',
	select: 'Select',
	file: 'File',
};

type ChildBuilder =
	| TextDisplayBuilder
	| SectionBuilder
	| MediaGalleryBuilder
	| SeparatorBuilder
	| FileBuilder
	| ActionRowBuilder<MessageActionRowComponentBuilder>;

function textDisplay(content: string, location: string): TextDisplayBuilder {
	if (content.trim() === '') {
		throw new MessageBuildError(location, 'the text is empty');
	}
	return new TextDisplayBuilder().setContent(content);
}

function buildChild(block: ChildBlockInput, location: string): ChildBuilder {
	switch (block.type) {
		case 'text':
			return attempt(location, () => textDisplay(block.content, location));
		case 'section':
			return attempt(location, () => {
				if (block.texts.length === 0 || block.texts.length > MAX_SECTION_TEXTS) {
					throw new MessageBuildError(
						location,
						`${block.texts.length} texts, between 1 and ${MAX_SECTION_TEXTS} required`,
					);
				}
				const section = new SectionBuilder().addTextDisplayComponents(
					block.texts.map((content) => textDisplay(content, location)),
				);
				if (block.accessory.type === 'button') {
					section.setButtonAccessory(buildButton(block.accessory.button, `${location} › Button`));
				} else {
					if (block.accessory.url.trim() === '') {
						throw new MessageBuildError(
							location,
							'a thumbnail URL is required, or pick the Button accessory',
						);
					}
					const thumbnail = new ThumbnailBuilder().setURL(block.accessory.url);
					if (block.accessory.description) thumbnail.setDescription(block.accessory.description);
					if (block.accessory.spoiler) thumbnail.setSpoiler(true);
					section.setThumbnailAccessory(thumbnail);
				}
				return section;
			});
		case 'mediaGallery':
			return attempt(location, () => {
				if (block.items.length === 0 || block.items.length > MAX_GALLERY_ITEMS) {
					throw new MessageBuildError(
						location,
						`${block.items.length} items, between 1 and ${MAX_GALLERY_ITEMS} required`,
					);
				}
				return new MediaGalleryBuilder().addItems(
					block.items.map((item) => {
						const built = new MediaGalleryItemBuilder().setURL(item.url);
						if (item.description) built.setDescription(item.description);
						if (item.spoiler) built.setSpoiler(true);
						return built;
					}),
				);
			});
		case 'separator':
			return attempt(location, () =>
				new SeparatorBuilder()
					.setDivider(block.divider)
					.setSpacing(
						block.spacing === 'large' ? SeparatorSpacingSize.Large : SeparatorSpacingSize.Small,
					),
			);
		case 'buttons':
			return buildRow({ type: 'buttons', buttons: block.buttons }, location);
		case 'select':
			return buildRow({ type: 'select', select: block.select }, location);
		case 'file':
			return attempt(location, () => {
				if (!block.url.startsWith(ATTACHMENT_URL)) {
					throw new MessageBuildError(
						location,
						'use attachment://<file name> of a file uploaded with this message',
					);
				}
				const file = new FileBuilder().setURL(block.url);
				if (block.spoiler) file.setSpoiler(true);
				return file;
			});
	}
}

function addToContainer(container: ContainerBuilder, child: ChildBuilder): void {
	if (child instanceof TextDisplayBuilder) container.addTextDisplayComponents(child);
	else if (child instanceof SectionBuilder) container.addSectionComponents(child);
	else if (child instanceof MediaGalleryBuilder) container.addMediaGalleryComponents(child);
	else if (child instanceof SeparatorBuilder) container.addSeparatorComponents(child);
	else if (child instanceof FileBuilder) container.addFileComponents(child);
	else container.addActionRowComponents(child);
}

/** Every component counts towards Discord's limit of 40, nested ones included. */
export function countComponents(components: JsonObject[]): number {
	return components.reduce((total, component) => {
		const children = Array.isArray(component.components)
			? component.components.filter(isJsonObject)
			: [];
		const accessory = isJsonObject(component.accessory) ? [component.accessory] : [];
		return total + 1 + countComponents([...children, ...accessory]);
	}, 0);
}

function buildContainer(
	block: Extract<BlockInput, { type: 'container' }>,
	location: string,
): ContainerBuilder {
	if (block.children.length === 0) {
		throw new MessageBuildError(location, 'the container is empty');
	}
	const container = attempt(location, () => {
		const builder = new ContainerBuilder();
		if (block.accentColor) builder.setAccentColor(parseColor(block.accentColor, location));
		if (block.spoiler) builder.setSpoiler(true);
		return builder;
	});
	block.children.forEach((child, index) => {
		const childLocation = `${location} › Block ${index + 1} (${BLOCK_LABELS[child.type]})`;
		// The type forbids it, but a JSON-fed or future caller could still nest one.
		if ((child as { type: string }).type === 'container') {
			throw new MessageBuildError(childLocation, 'a container cannot hold another container');
		}
		addToContainer(container, buildChild(child, childLocation));
	});
	return container;
}

export function buildBlocks(blocks: BlockInput[]): JsonObject[] {
	if (blocks.length === 0) {
		throw new MessageBuildError('Blocks', 'add at least one block');
	}
	const topLevel = blocks.map((block, index) => {
		const location = `Block ${index + 1} (${BLOCK_LABELS[block.type]})`;
		return block.type === 'container'
			? buildContainer(block, location)
			: buildChild(block, location);
	});
	const json = topLevel.map((component) => toJson(attempt('Blocks', () => component.toJSON())));
	const count = countComponents(json);
	if (count > MAX_COMPONENTS) {
		throw new MessageBuildError('Blocks', `${count} components, maximum ${MAX_COMPONENTS}`);
	}
	return json;
}
