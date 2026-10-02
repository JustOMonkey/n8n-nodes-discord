import type { JsonObject } from '../events/json';

export interface WaitForm {
	modal: JsonObject;
	allowedUserIds: string[];
	allowedRoleIds: string[];
	notAllowedMessage: string;
}

export interface PostResult {
	status: number;
	contentType: string;
	body: unknown;
}

export type Poster = (url: string, body: JsonObject) => Promise<PostResult>;

const POST_TIMEOUT_MS = 15_000;
/** setTimeout accepts at most ~24.8 days. */
const MAX_TIMER_MS = 2_147_483_647;

/** POSTs a Send and Wait answer to the waiting webhook of this n8n instance. */
export const fetchPoster: Poster = async (url, body) => {
	const response = await fetch(url, {
		method: 'POST',
		headers: { 'content-type': 'application/json' },
		body: JSON.stringify(body),
		signal: AbortSignal.timeout(POST_TIMEOUT_MS),
	});
	const contentType = response.headers.get('content-type') ?? '';
	const text = await response.text();
	let parsed: unknown = text;
	if (contentType.includes('application/json')) {
		try {
			parsed = JSON.parse(text);
		} catch {
			parsed = text;
		}
	}
	return { status: response.status, contentType, body: parsed };
};

interface Hold {
	readonly release: () => void;
	timer?: ReturnType<typeof setTimeout>;
}

/** Process-wide Send and Wait state: where n8n waits for answers, open forms, gateway holds. */
export class SendAndWaitState {
	private baseUrl: { url: string; exact: boolean } | undefined;

	private readonly forms = new Map<string, { form: WaitForm; expiresAt?: number }>();

	private readonly holds = new Map<string, Hold>();

	private readonly queues = new Map<string, Promise<void>>();

	constructor(
		readonly post: Poster = fetchPoster,
		private readonly now: () => number = Date.now,
	) {}

	/** The URL of a Send and Wait execution is exact; one guessed by a trigger never replaces it. */
	setWaitingBaseUrl(url: string, exact: boolean): void {
		if (this.baseUrl?.exact === true && !exact) {
			return;
		}
		this.baseUrl = { url: url.replace(/\/+$/, ''), exact };
	}

	waitingBaseUrl(): string | undefined {
		return this.baseUrl?.url;
	}

	rememberForm(key: string, form: WaitForm, until?: Date): void {
		this.forms.set(key, { form, expiresAt: until?.getTime() });
	}

	form(key: string): WaitForm | undefined {
		const stored = this.forms.get(key);
		if (stored === undefined) {
			return undefined;
		}
		if (stored.expiresAt !== undefined && stored.expiresAt < this.now()) {
			this.forms.delete(key);
			return undefined;
		}
		return stored.form;
	}

	/** Keeps the gateway connected (lease `release`) until the answer, the deadline or release(). */
	hold(key: string, release: () => void, until?: Date): void {
		this.release(key);
		const hold: Hold = { release };
		if (until !== undefined) {
			const delay = Math.min(Math.max(0, until.getTime() - this.now()), MAX_TIMER_MS);
			hold.timer = setTimeout(() => this.release(key), delay);
			hold.timer.unref();
		}
		this.holds.set(key, hold);
	}

	release(key: string): void {
		const hold = this.holds.get(key);
		if (hold === undefined) {
			return;
		}
		this.holds.delete(key);
		this.forms.delete(key);
		if (hold.timer !== undefined) {
			clearTimeout(hold.timer);
		}
		hold.release();
	}

	/**
	 * Runs the tasks of one request one at a time: a second click waits until n8n answered the
	 * first, so it sees the execution already resumed instead of racing it.
	 */
	async exclusive<T>(key: string, task: () => Promise<T>): Promise<T> {
		const previous = this.queues.get(key) ?? Promise.resolve();
		let finish: () => void = () => undefined;
		const current = previous.then(
			async () =>
				await new Promise<void>((resolve) => {
					finish = resolve;
				}),
		);
		this.queues.set(key, current);
		await previous;
		try {
			return await task();
		} finally {
			finish();
			if (this.queues.get(key) === current) {
				this.queues.delete(key);
			}
		}
	}

	get holdCount(): number {
		return this.holds.size;
	}
}
