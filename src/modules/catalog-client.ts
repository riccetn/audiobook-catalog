// What every client of an external catalog's API shares: the fetch and pause it is given (so the tests give it
// fakes), the wait between requests, and your key for that catalog. A key (Hardcover calls its key a token) is
// kept in this browser only, never in a backup; store.ts reads and saves it by the client class's KEY_STORAGE,
// and the Import & sync page shows its field by the class's KEY_NAME and KEY_HELP, so no page names a catalog.
import {Text} from './text.js';
import type {Phrase} from './text.js';
import type {ExternalKind} from './external-catalog.js';

/** reports a run's progress */
export type Step = (text: Phrase, done?: number, total?: number) => void;
/**
 * Asks a catalog: `address` is its API's address, or for a catalog asked through the catalog proxy the route
 * (`audiobookdb/<path>`). Through the proxy, `init.key` is your key for the catalog, and `init.body` makes it a POST.
 */
export type CatalogFetch = (
	address: string,
	init?: {method?: string; body?: string; headers?: Record<string, string>; key?: string},
) => Promise<Response>;
/** waits `ms` milliseconds */
export type Pause = (ms: number) => Promise<unknown>;
/**
 * A client class, as the pages make one (store.ts catalogClient): its constructor and what it says of its catalog.
 */
export type ClientClass<C extends CatalogClient = CatalogClient> = (new (
	get: CatalogFetch,
	key: string,
	pause: Pause,
	gap?: number,
) => C) &
	Omit<typeof CatalogClient, 'prototype'>;

/** Asks one external catalog's API, one request at a time; a subclass says how (ask) and what it asks. */
export class CatalogClient {
	/** Its catalog's key in ExternalCatalog ('hardcover'); also the prefix of its fields on Import & sync. */
	static CATALOG = '';
	/** Its catalog's name, as the page says it ('Hardcover'). */
	static LABEL = '';
	/** The ids the catalog gives books, series and people. */
	static ID = /^$/;
	/** What the catalog calls your key ('API token' on Hardcover). */
	static KEY_NAME = 'API key';
	/** What the buttons of the key's row on Import & sync call it ('token'). */
	static KEY_WORD = 'key';
	/** Where this browser keeps your key (localStorage). */
	static KEY_STORAGE = '';
	/** Where this browser keeps the username, for a catalog that requires one for shelf sync. */
	static USERNAME_STORAGE = '';
	/** What the page says where no key is saved: where to make one, and what it is for. */
	static KEY_HELP = '';
	/** Whether nothing can be asked without your key (else only your shelves need it). */
	static KEY_NEEDED = true;
	/** Whether the catalog is asked through the catalog proxy, as its API doesn't answer web pages. */
	static VIA_PROXY = false;
	/** Milliseconds between requests, as the catalog allows. */
	static PAUSE_MS = 1000;

	/**
	 * A key as it was pasted, tidied the way the catalog takes it; '' when there is none.
	 */
	static cleanKey(key: unknown): string {
		return Text.tidy(String(key || ''));
	}

	/**
	 * The id of the `kind` of thing that `text` names without holding it, asked of the catalog through `client`: the
	 * address of a book's page by its name, or for a series or person the fallback id it is kept by (the name in
	 * its page's address). Returns {id, name (what the catalog calls it)}, or null when the catalog has none; throws
	 * with a short reason when it can't be asked. The pages call it only for the kinds the catalog's definition
	 * lists (CatalogDefinition.lookups), so a client of a catalog that lists none leaves it as it is.
	 */
	static async lookupId(
		_client: CatalogClient,
		_kind: ExternalKind,
		_text: string,
	): Promise<{id: string; name?: string} | null> {
		return null;
	}

	get: CatalogFetch;
	key: string;
	username = '';
	pause: Pause;
	gap: number;
	asked: number;
	/** Read results shared by the comparison and entry lookup during one Edit page request. */
	readCache: Map<string, unknown> | null = null;

	/**
	 * A client that asks through `get`, with `key` (your key, '' for none), calling `pause(gap)` between requests.
	 * @param gap milliseconds between requests; the class's PAUSE_MS when left out
	 */
	constructor(get: CatalogFetch, key: string, pause: Pause, gap?: number) {
		const of = this.kind;
		this.get = get;
		this.key = of.cleanKey(key);
		this.pause = pause;
		this.gap = gap === undefined ? of.PAUSE_MS : gap;
		this.asked = 0;
	}

	/** @returns the client's class, with what it says of its catalog */
	get kind(): typeof CatalogClient {
		return this.constructor as typeof CatalogClient;
	}

	/** @returns its catalog's name, as the page says it */
	get label(): string {
		return this.kind.LABEL;
	}

	/** Wait between one request and the next (not before the first). */
	async waitTurn() {
		if (this.asked++) await this.pause(this.gap);
	}

	protected async readOnce<T>(key: string, load: () => Promise<T>): Promise<T> {
		const cache = this.readCache;
		if (!cache) return load();
		if (!cache.has(key)) cache.set(key, load());
		return cache.get(key) as Promise<T>;
	}

	/** Reuse rows already fetched, including absent ids, even when the next batch has different members. */
	protected async readRows<K extends string | number, V>(
		group: string,
		ids: K[],
		load: (ids: K[]) => Promise<Map<K, V>>,
	): Promise<Map<K, V>> {
		const cache = this.readCache;
		if (!cache) return load(ids);
		const key = (id: K) => `${group}:${id}`;
		const missing = [...new Set(ids)].filter(id => !cache.has(key(id)));
		if (missing.length) {
			const rows = load(missing);
			for (const id of missing) cache.set(key(id), rows);
		}
		const rows = new Map<K, V>();
		const found = await Promise.all(
			ids.map(async id => (await (cache.get(key(id)) as Promise<Map<K, V>>)).get(id)),
		);
		for (const [i, id] of ids.entries()) {
			const row = found[i];
			if (row !== undefined) rows.set(id, row);
		}
		return rows;
	}

	/**
	 * Step `step` through `items`, asking `ask` of each, with how far it has got.
	 */
	static async each<T, U>(items: T[], text: Phrase, step: Step, ask: (item: T) => Promise<U>): Promise<U[]> {
		const out: U[] = [];
		for (let i = 0; i < items.length; i++) {
			step(text, i, items.length);
			out.push(await ask(items[i]));
		}
		return out;
	}
}
