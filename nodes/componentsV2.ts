/**
 * Builds a Discord Components V2 message (containers, text, separators, galleries, sections) from
 * the Discord Interaction node parameters, as raw API JSON sent through the REST API.
 */

/** MessageFlags.IsComponentsV2: content and embeds are not allowed with it. */
export const IS_COMPONENTS_V2 = 1 << 15;

const ComponentType = {
    Section: 9,
    TextDisplay: 10,
    Thumbnail: 11,
    MediaGallery: 12,
    Separator: 14,
    Container: 17,
} as const;

export interface V2Block {
    type?: 'text' | 'separator' | 'gallery' | 'section' | 'json';
    text?: string;
    divider?: boolean;
    spacing?: 'small' | 'large';
    urls?: string;
    spoiler?: boolean;
    thumbnailUrl?: string;
    json?: string | object;
}

export interface V2Parameters {
    useContainer?: boolean;
    accentColor?: string;
    containerSpoiler?: boolean;
    blocks?: { block?: V2Block[] };
    mentionRoles?: string[] | string;
}

export interface V2File {
    name: string;
    data: Buffer;
}

export interface V2Message {
    flags: number;
    components: unknown[];
    files: V2File[];
}

export function buildComponentsV2(parameters: V2Parameters): V2Message {
    const files: V2File[] = [];

    // A data: URL becomes an attachment the component points at.
    const media = (url: string): string => {
        const match = /^data:([a-z]+)\/([a-z0-9.+-]+);base64,(.*)$/is.exec(url.trim());
        if (!match) return url.trim();
        const name = `media-${files.length + 1}.${match[2].replace('jpeg', 'jpg').replace(/\+.*$/, '')}`;
        files.push({ name, data: Buffer.from(match[3], 'base64') });
        return `attachment://${name}`;
    };

    const children: unknown[] = [];
    for (const block of parameters.blocks?.block ?? []) {
        switch (block.type ?? 'text') {
            case 'text':
                if (block.text?.trim()) children.push(textDisplay(block.text));
                break;

            case 'separator':
                children.push({
                    type: ComponentType.Separator,
                    divider: block.divider ?? true,
                    spacing: block.spacing === 'large' ? 2 : 1,
                });
                break;

            case 'gallery': {
                const items = splitUrls(block.urls).map((url) => ({
                    media: { url: media(url) },
                    spoiler: block.spoiler ?? false,
                }));
                if (items.length > 10) throw new Error('A media gallery holds at most 10 images');
                if (items.length) children.push({ type: ComponentType.MediaGallery, items });
                break;
            }

            case 'section': {
                if (!block.text?.trim()) break;
                const text = textDisplay(block.text);
                if (block.thumbnailUrl?.trim()) {
                    children.push({
                        type: ComponentType.Section,
                        components: [text],
                        accessory: {
                            type: ComponentType.Thumbnail,
                            media: { url: media(block.thumbnailUrl) },
                            spoiler: block.spoiler ?? false,
                        },
                    });
                } else children.push(text);
                break;
            }

            case 'json': {
                const parsed = typeof block.json === 'string' ? JSON.parse(block.json || 'null') : block.json;
                if (Array.isArray(parsed)) children.push(...parsed);
                else if (parsed) children.push(parsed);
                break;
            }
        }
    }

    const mentions = toList(parameters.mentionRoles).map((role) => `<@&${role}>`).join(' ');
    if (mentions) children.push(textDisplay(mentions));

    if (!children.length) throw new Error('The Components V2 message has no content: add at least one block');

    let components = children;
    if (parameters.useContainer ?? true) {
        const container: Record<string, unknown> = {
            type: ComponentType.Container,
            components: children,
            spoiler: parameters.containerSpoiler ?? false,
        };
        const color = parseColor(parameters.accentColor);
        if (color !== undefined) container.accent_color = color;
        components = [container];
    }

    return { flags: IS_COMPONENTS_V2, components, files };
}

function textDisplay(content: string) {
    return { type: ComponentType.TextDisplay, content };
}

function splitUrls(urls: string | undefined): string[] {
    // One URL per line, or comma separated; a data: URL holds a comma of its own, so keep its line whole.
    return (urls ?? '')
        .split(/\r?\n/)
        .flatMap((line) => (line.trim().startsWith('data:') ? [line] : line.split(',')))
        .map((url) => url.trim())
        .filter((url) => url !== '');
}

function toList(value: string[] | string | undefined): string[] {
    if (Array.isArray(value)) return value.filter((item) => item);
    return (value ?? '').split(',').map((item) => item.trim()).filter((item) => item);
}

/** '#5865F2' or '5865F2' → 0x5865F2; empty or invalid → no accent color. */
function parseColor(color: string | undefined): number | undefined {
    const hex = (color ?? '').trim().replace(/^#/, '');
    return /^[0-9a-f]{6}$/i.test(hex) ? parseInt(hex, 16) : undefined;
}
