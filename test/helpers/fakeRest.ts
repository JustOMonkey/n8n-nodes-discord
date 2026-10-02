import type { RawFile, RequestData } from 'discord.js';

export type HttpMethod = 'GET' | 'POST' | 'PUT' | 'PATCH' | 'DELETE';

export interface RecordedCall {
	method: HttpMethod;
	route: string;
	body?: unknown;
	files?: RawFile[];
	query?: Record<string, string>;
	reason?: string;
}

type Reply = unknown | ((call: RecordedCall) => unknown);

interface Responder {
	method: HttpMethod;
	route: string | RegExp;
	reply: Reply;
}

/** Records REST calls and answers them from canned replies; unknown calls resolve to `{}`. */
export class FakeRest {
	readonly calls: RecordedCall[] = [];

	private readonly responders: Responder[] = [];

	respond(method: HttpMethod, route: string | RegExp, reply: Reply): this {
		this.responders.push({ method, route, reply });
		return this;
	}

	async get(route: string, options?: RequestData): Promise<unknown> {
		return await this.handle('GET', route, options);
	}

	async post(route: string, options?: RequestData): Promise<unknown> {
		return await this.handle('POST', route, options);
	}

	async put(route: string, options?: RequestData): Promise<unknown> {
		return await this.handle('PUT', route, options);
	}

	async patch(route: string, options?: RequestData): Promise<unknown> {
		return await this.handle('PATCH', route, options);
	}

	async delete(route: string, options?: RequestData): Promise<unknown> {
		return await this.handle('DELETE', route, options);
	}

	private async handle(method: HttpMethod, route: string, options?: RequestData): Promise<unknown> {
		const call: RecordedCall = { method, route };
		if (options?.body !== undefined) call.body = options.body;
		if (options?.files !== undefined) call.files = options.files;
		if (options?.query !== undefined) call.query = Object.fromEntries(options.query.entries());
		if (options?.reason !== undefined) call.reason = options.reason;
		this.calls.push(call);
		const responder = [...this.responders]
			.reverse()
			.find(
				(candidate) =>
					candidate.method === method &&
					(typeof candidate.route === 'string'
						? candidate.route === route
						: candidate.route.test(route)),
			);
		if (responder === undefined) {
			return {};
		}
		const reply = responder.reply;
		if (reply instanceof Error) {
			throw reply;
		}
		return typeof reply === 'function'
			? (reply as (recorded: RecordedCall) => unknown)(call)
			: reply;
	}
}
