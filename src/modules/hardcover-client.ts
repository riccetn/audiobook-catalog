// Hardcover's GraphQL API: asking it, the queries, and its addresses. Hardcover allows browser requests (its
// API answers with open CORS headers), so the page asks it itself, with your personal token, which the
// page keeps in this browser only. The client only ever reaches Hardcover through the fetch it is given,
// so the tests give it a fake. Queries stay within three levels of nesting, which Hardcover plans to enforce.
import {Text, PhraseError} from './text.js';
import {CatalogClient} from './catalog-client.js';
import type {Unchecked, Phrase} from './text.js';
import type {Step, CatalogFetch, Pause} from './catalog-client.js';
import type {ExternalKind} from './external-catalog.js';
/** your ids to find on Hardcover */
export type HardcoverLookups = {hc?: unknown[]; asin?: unknown[]; isbn?: unknown[]; gr?: unknown[]};
/**
 * A Hardcover edition id (or null) and book id, and for an edition Hardcover has as a print book or an ebook,
 * its id and what it is (`other`: {id, said}, see HardcoverClient.notAudio()).
 */
export type HardcoverHit = {hc: string | null; hcb: string; other?: {id: string; said: string}};
/** Your ids (Hardcover edition ids, ASINs, ISBNs, Goodreads ids) -> what Hardcover has for them. */
export type HardcoverFound = {
	hc: Map<string, HardcoverHit>;
	asin: Map<string, HardcoverHit>;
	isbn: Map<string, HardcoverHit>;
	gr: Map<string, HardcoverHit>;
};

// Hardcover's own ids, as books keep them (a book's Hardcover id, an edition's).
const HARDCOVER_ID = /^\d+$/;
const PAGE = 100; // shelf entries per request
const BATCH = 50; // ids per lookup

/** Asks Hardcover's API, one request at a time. */
export class HardcoverClient extends CatalogClient {
	static CATALOG = 'hardcover';
	static LABEL = 'Hardcover';
	static ID = HARDCOVER_ID;
	static KEY_NAME = 'API token';
	static KEY_WORD = 'token';
	static KEY_STORAGE = 'audiobook-catalog-hardcover-token';
	static KEY_HELP =
		'Paste an API token from hardcover.app/account/api (scopes read:me, read:catalog, read:library and write:library) and save it; it is kept in this browser only (never in a backup).';
	static PAUSE_MS = 1000; // Hardcover allows 60 requests a minute
	static API = 'https://api.hardcover.app/v1/graphql';
	// Hardcover's shelves (user_books.status_id): only "Read" is a finished book.
	static STATUSES: Record<number, string> = {
		1: 'Want to Read',
		2: 'Currently Reading',
		3: 'Read',
		4: 'Paused',
		5: 'Did Not Finish',
		6: 'Ignored',
	};
	static READ = 3;
	static CURRENTLY_READING = 2;
	static AUDIO = 2; // editions.reading_format_id of an audiobook
	// the other reading formats (3, "both", is left alone, as it may be an audiobook)
	static NOT_AUDIO: Record<number, string> = {1: 'a print book', 4: 'an ebook'};
	static PAGE = PAGE;
	static BATCH = BATCH;
	static QUERIES = {
		me: 'query { me { id } }',
		shelf: `query Shelf($user: Int!, $offset: Int!) {
	user_books(where: {user_id: {_eq: $user}}, order_by: {id: asc}, limit: ${PAGE}, offset: $offset) {
		id book_id edition_id status_id
		user_book_reads(order_by: {id: asc}) { finished_at edition_id }
	}
}`,
		// the part of your shelves of some series or authors (by their ids), or of some books; Hardcover refuses
		// _ilike and its kin, so a name can only be matched as it is (seriesByName, authorsByName)
		shelfBySeries: `query ShelfBySeries($user: Int!, $offset: Int!, $ids: [Int!]) {
	user_books(where: {user_id: {_eq: $user}, book: {book_series: {series_id: {_in: $ids}}}}, order_by: {id: asc}, limit: ${PAGE}, offset: $offset) {
		id book_id edition_id status_id
		user_book_reads(order_by: {id: asc}) { finished_at edition_id }
	}
}`,
		shelfByAuthor: `query ShelfByAuthor($user: Int!, $offset: Int!, $ids: [Int!]) {
	user_books(where: {user_id: {_eq: $user}, book: {contributions: {author_id: {_in: $ids}}}}, order_by: {id: asc}, limit: ${PAGE}, offset: $offset) {
		id book_id edition_id status_id
		user_book_reads(order_by: {id: asc}) { finished_at edition_id }
	}
}`,
		shelfByBooks: `query ShelfByBooks($user: Int!, $offset: Int!, $books: [Int!]) {
	user_books(where: {user_id: {_eq: $user}, book_id: {_in: $books}}, order_by: {id: asc}, limit: ${PAGE}, offset: $offset) {
		id book_id edition_id status_id
		user_book_reads(order_by: {id: asc}) { id edition_id started_at finished_at progress_pages progress_seconds }
	}
}`,
		// a title search: Hardcover's own search (Typesense), whose `results` are its hits with their documents
		searchBooks: `query SearchBooks($q: String!) { search(query: $q, query_type: "Book", per_page: 25) { results } }`,
		seriesByName: `query SeriesByName($names: [String!]) { series(where: {name: {_in: $names}}) { id name } }`,
		authorsByName: `query AuthorsByName($names: [String!]) { authors(where: {name: {_in: $names}}) { id name } }`,
		// the series and authors of some books, to find a series' or author's id from your books of it
		bookParts: `query BookParts($ids: [Int!]) {
	books(where: {id: {_in: $ids}}) {
		id
		book_series { series { id name } }
		contributions { author { id name } }
	}
}`,
		books: `query Books($ids: [Int!]) {
	books(where: {id: {_in: $ids}}) {
		id title
		contributions { contribution author { id name } }
		featured_book_series { position series { name } }
	}
}`,
		editions: `query Editions($ids: [Int!]) {
	editions(where: {id: {_in: $ids}}) {
		id book_id asin isbn_13 isbn_10 release_date audio_seconds reading_format_id
		image { url } cached_image
		publisher { id name }
		contributions { contribution author { id name } }
	}
}`,
		addBook: `mutation AddBook($object: UserBookCreateInput!) { insert_user_book(object: $object) { id error } }`,
		// moves a book on your shelves to another (its status), as you start or finish listening to it
		updateBook: `mutation UpdateBook($id: Int!, $object: UserBookUpdateInput!) { update_user_book(id: $id, object: $object) { id error } }`,
		bookBySlug: `query BookBySlug($slug: String!) {
	books(where: {slug: {_eq: $slug}}, limit: 1) { id canonical_id title }
}`,
		// a series, author (narrators are authors there) or publisher by the name in its page's address
		seriesBySlug: `query SeriesBySlug($slug: String!) {
	series(where: {slug: {_eq: $slug}}, limit: 1) { id canonical_id name }
}`,
		authorBySlug: `query AuthorBySlug($slug: String!) {
	authors(where: {slug: {_eq: $slug}}, limit: 1) { id canonical_id name }
}`,
		publisherBySlug: `query PublisherBySlug($slug: String!) {
	publishers(where: {slug: {_eq: $slug}}, limit: 1) { id canonical_id name }
}`,
		// what Hardcover says of some series, authors (narrators are authors there) or publishers, by their ids
		// (a publisher's is a bigint), and the publishers of a name
		seriesInfo: `query SeriesInfo($ids: [Int!]) {
	series(where: {id: {_in: $ids}}) { id canonical_id name books_count primary_books_count is_completed }
}`,
		authorInfo: `query AuthorInfo($ids: [Int!]) {
authors(where: {id: {_in: $ids}}) { id canonical_id name bio books_count image { url } cached_image }
}`,
		publisherInfo: `query PublisherInfo($ids: [bigint!]) {
	publishers(where: {id: {_in: $ids}}) { id canonical_id name editions_count }
}`,
		publishersByName: `query PublishersByName($names: [String!]) { publishers(where: {name: {_in: $names}}) { id name } }`,
		// a book's audiobook editions, for a book named without one
		audioEditions: `query AudioEditions($book: Int!) {
	editions(where: {book_id: {_eq: $book}, reading_format_id: {_eq: 2}}, order_by: {id: asc}, limit: 1) {
		id book_id asin isbn_13 isbn_10 release_date audio_seconds reading_format_id
		image { url } cached_image
		publisher { id name }
		contributions { contribution author { id name } }
	}
}`,
		// the audiobook editions of several books
		audiobookEditions: `query AudiobookEditions($books: [Int!]) {
	editions(where: {book_id: {_in: $books}, reading_format_id: {_eq: 2}}, order_by: {id: asc}) {
		id book_id asin isbn_13 isbn_10 release_date audio_seconds reading_format_id
		image { url } cached_image
		publisher { id name }
		contributions { contribution author { id name } }
	}
}`,
		editionBook: `query EditionBook($id: Int!) {
	editions(where: {id: {_eq: $id}}) { book_id book { title } }
}`,
		addRead: `mutation AddRead($id: Int!, $read: DatesReadInput!) { insert_user_book_read(user_book_id: $id, user_book_read: $read) { id error } }`,
		updateRead: `mutation UpdateRead($id: Int!, $read: DatesReadInput!) { update_user_book_read(id: $id, object: $read) { id error } }`,
	};

	headers: Record<string, string>;
	/** whose shelves they are, once Hardcover said */
	user: number | undefined;

	/**
	 * A client that asks Hardcover through `get` (a fetch) with `key` (your token), calling `pause(gap)` between
	 * requests. `headers` are added to each request.
	 */
	constructor(get: CatalogFetch, key: string, pause: Pause, gap?: number, headers?: Record<string, string>) {
		super(get, key, pause, gap);
		this.headers = headers || {};
		this.user = undefined;
	}

	/**
	 * Ask Hardcover one query (with its variables) and return the answer's `data`. Throws with a short
	 * reason when Hardcover says no.
	 */
	async ask(query: string, variables?: Record<string, unknown>): Promise<Unchecked> {
		await this.waitTurn();
		const res = await this.get(HardcoverClient.API, {
			method: 'POST',
			body: JSON.stringify({query, variables: variables || {}}),
			headers: {
				'content-type': 'application/json',
				authorization: `Bearer ${this.key}`,
				...this.headers,
			},
		});
		let json = null;
		try {
			json = await res.json();
		} catch {
			/* reported below */
		}
		if (res.status === 401)
			throw new Error(
				'Hardcover refused your token (expired, or missing a scope? make a new one at hardcover.app/account/api)',
			);
		if (res.status === 429) throw new PhraseError("Hardcover's rate limit was reached; try again later");
		if (!res.ok || !json)
			throw json && json.error
				? new PhraseError('Hardcover answered {status} ({error})', {
						status: res.status,
						error: String(json.error),
					})
				: new PhraseError('Hardcover answered {status}', {status: res.status});
		if (Array.isArray(json.errors) && json.errors.length)
			throw new PhraseError('Hardcover: {errors}', {
				errors: json.errors.map((e: any) => e && e.message).join('; '),
			});
		return json.data || {};
	}

	/**
	 * Every book on your Hardcover shelves (user_books rows, with their reads).
	 */
	async shelf(step: Step): Promise<Unchecked[]> {
		return this.shelfPages(HardcoverClient.QUERIES.shelf, {}, step);
	}

	/**
	 * The entries on your Hardcover shelves of books in these Hardcover series, or by these authors.
	 */
	async shelfOf(kind: 'series' | 'author', ids: number[], step: Step): Promise<Unchecked[]> {
		const shelf: Unchecked[] = [];
		const query = kind === 'series' ? HardcoverClient.QUERIES.shelfBySeries : HardcoverClient.QUERIES.shelfByAuthor;
		for (let i = 0; i < ids.length; i += BATCH)
			shelf.push(...(await this.shelfPages(query, {ids: ids.slice(i, i + BATCH)}, step)));
		return shelf;
	}

	/**
	 * The Hardcover series or authors named exactly one of `names`, as {id, name} rows.
	 */
	async named(kind: 'series' | 'author', names: string[]): Promise<Unchecked[]> {
		if (!names.length) return [];
		return this.readOnce(`named:${kind}:${JSON.stringify(names)}`, async () => {
			const data = await this.ask(
				kind === 'series' ? HardcoverClient.QUERIES.seriesByName : HardcoverClient.QUERIES.authorsByName,
				{names},
			);
			const rows = kind === 'series' ? data.series : data.authors;
			return Array.isArray(rows) ? rows.filter(Text.isObject) : [];
		});
	}

	/**
	 * The series and authors of these Hardcover books, as {id, book_series, contributions} rows.
	 */
	async bookParts(ids: number[], step: Step): Promise<Unchecked[]> {
		const rows = await this.readRows('bookParts', ids, async missing => {
			const found = new Map<number, Unchecked>();
			for (let i = 0; i < missing.length; i += BATCH) {
				step(Text.phrase('Finding the series or author on Hardcover'), i, missing.length);
				const {books} = await this.ask(HardcoverClient.QUERIES.bookParts, {ids: missing.slice(i, i + BATCH)});
				for (const book of Array.isArray(books) ? books.filter(Text.isObject) : []) found.set(book.id, book);
			}
			return found;
		});
		return [...rows.values()];
	}

	/**
	 * The entries on your Hardcover shelves of these Hardcover books.
	 */
	async shelfOfBooks(books: number[], step: Step): Promise<Unchecked[]> {
		const shelf: Unchecked[] = [];
		for (let i = 0; i < books.length; i += BATCH)
			shelf.push(
				...(await this.shelfPages(
					HardcoverClient.QUERIES.shelfByBooks,
					{books: books.slice(i, i + BATCH)},
					step,
				)),
			);
		return shelf;
	}

	/**
	 * Your shelves' entries a shelf query (with `variables`) answers, a page at a time.
	 */
	async shelfPages(query: string, variables: Record<string, unknown>, step: Step): Promise<Unchecked[]> {
		if (this.user === undefined) {
			const me = await this.ask(HardcoverClient.QUERIES.me);
			const user = Array.isArray(me.me) && me.me[0] && me.me[0].id;
			if (!Number.isInteger(user)) throw new PhraseError('Hardcover did not say who the token belongs to');
			this.user = user;
		}
		const shelf = [];
		for (let offset = 0; ; offset += PAGE) {
			const page = (await this.ask(query, {...variables, user: this.user, offset})).user_books || [];
			shelf.push(...page);
			step(Text.phrase('Reading your Hardcover shelves: {count} books', {count: shelf.length}));
			if (page.length < PAGE) return shelf;
		}
	}

	/**
	 * Hardcover rows (`kind` 'books' or 'editions') by id, asked in batches; `doing` is the progress step's text.
	 */
	async rows(
		kind: 'books' | 'editions',
		ids: unknown[],
		step: Step,
		doing?: Phrase,
	): Promise<Map<unknown, Unchecked>> {
		const rows = new Map();
		for (let i = 0; i < ids.length; i += BATCH) {
			step(
				doing ||
					Text.phrase(
						kind === 'books'
							? 'Reading the books on your Read shelf'
							: 'Reading the editions on your Read shelf',
					),
				i,
				ids.length,
			);
			for (const row of (await this.ask(HardcoverClient.QUERIES[kind], {ids: ids.slice(i, i + BATCH)}))[kind] ||
				[])
				rows.set(row.id, row);
		}
		return rows;
	}

	/**
	 * The audiobook editions of these Hardcover books, by book id, in the order of their ids.
	 */
	async audioEditionsOf(books: number[], step: Step): Promise<Map<number, Unchecked[]>> {
		const out: Map<number, Unchecked[]> = new Map();
		for (let i = 0; i < books.length; i += BATCH) {
			step(Text.phrase('Finding their audiobook editions on Hardcover'), i, books.length);
			const rows = (await this.ask(HardcoverClient.QUERIES.audiobookEditions, {books: books.slice(i, i + BATCH)}))
				.editions;
			for (const row of Array.isArray(rows) ? rows.filter(Text.isObject) : [])
				if (row.reading_format_id === HardcoverClient.AUDIO) {
					const list = out.get(row.book_id) || [];
					out.set(row.book_id, [...list, row]);
				}
		}
		return out;
	}

	/**
	 * The Hardcover ids of your editions' ASINs, ISBNs and Goodreads ids (see matches()).
	 */
	async find(lookups: HardcoverLookups, step: Step): Promise<HardcoverFound> {
		const found: HardcoverFound = {hc: new Map(), asin: new Map(), isbn: new Map(), gr: new Map()};
		const longest = Math.max(0, ...Object.values(lookups).map(l => l.length));
		for (let i = 0; i < longest; i += BATCH) {
			step(Text.phrase('Finding your books on Hardcover'), i, longest);
			const slice = Object.fromEntries(Object.entries(lookups).map(([k, l]) => [k, l.slice(i, i + BATCH)]));
			const q = HardcoverClient.findQuery(slice);
			if (!q) continue;
			const matches = HardcoverClient.matches(await this.ask(q.query, q.variables));
			for (const k of Object.keys(found) as (keyof HardcoverFound)[])
				for (const [id, hit] of matches[k]) if (!found[k].has(id)) found[k].set(id, hit);
		}
		return found;
	}

	/**
	 * The query that finds Hardcover editions and books for your editions' ids: by Hardcover edition id,
	 * ASIN, ISBN-13 and Goodreads id (Hardcover's mapping of Goodreads books), only the parts with ids.
	 * Returns {query, variables}, or null when there is nothing to look up.
	 */
	static findQuery(ids: HardcoverLookups): {query: string; variables: Record<string, unknown[]>} | null {
		const parts: string[] = [];
		const vars: string[] = [];
		const variables: Record<string, unknown[]> = {};
		const fields = 'id book_id asin isbn_13 reading_format_id';
		const add: (name: string, type: string, list: unknown[] | undefined, part: string) => void = (
			name,
			type,
			list,
			part,
		) => {
			if (!list || !list.length) return;
			vars.push(`$${name}: ${type}`);
			variables[name] = list;
			parts.push(part);
		};
		add('hc', '[Int!]', ids.hc, `byId: editions(where: {id: {_in: $hc}}) { ${fields} }`);
		add('asin', '[String!]', ids.asin, `byAsin: editions(where: {asin: {_in: $asin}}) { ${fields} }`);
		add('isbn', '[String!]', ids.isbn, `byIsbn: editions(where: {isbn_13: {_in: $isbn}}) { ${fields} }`);
		add(
			'gr',
			'[String!]',
			ids.gr,
			'byGoodreads: book_mappings(where: {platform: {name: {_eq: "Goodreads"}}, external_id: {_in: $gr}}) { book_id external_id }',
		);
		if (!parts.length) return null;
		return {query: `query Find(${vars.join(', ')}) {\n  ${parts.join('\n  ')}\n}`, variables};
	}

	/**
	 * What a Find query answered, as the Hardcover ids of each of your ids: {hc, asin, isbn, gr}, Maps of
	 * your id -> {hc (null when only the book is known, or the edition is not an audiobook), hcb, other (the
	 * edition, when Hardcover has it as a print book or an ebook)}. An ISBN or Goodreads id names a book, but
	 * its edition is often the print one, so only an audiobook edition counts, and an ASIN's only when it isn't
	 * a print book's or an ebook's.
	 */
	static matches(data: Unchecked): HardcoverFound {
		const out: HardcoverFound = {hc: new Map(), asin: new Map(), isbn: new Map(), gr: new Map()};
		const list: (name: string) => Record<string, any>[] = name =>
			data && Array.isArray(data[name]) ? data[name].filter(Text.isObject) : [];
		const audio = (ed: Record<string, any>) => ed.reading_format_id === HardcoverClient.AUDIO;
		const hit: (ed: Record<string, any>, hc: string | null) => HardcoverHit = (ed, hc) => {
			const said = HardcoverClient.notAudio(ed);
			return {hc, hcb: String(ed.book_id), ...(said ? {other: {id: String(ed.id), said}} : {})};
		};
		const put: (map: Map<string, HardcoverHit>, k: string, v: HardcoverHit) => void = (map, k, v) => {
			const had = map.get(k);
			if (!had || (!had.hc && v.hc) || (had.other && !v.other)) map.set(k, v);
		};
		for (const ed of list('byId')) put(out.hc, String(ed.id), hit(ed, String(ed.id)));
		// an ASIN can be a Kindle edition's, so a print book's or an ebook's only names the book, as an ISBN does
		for (const ed of list('byAsin'))
			if (ed.asin) put(out.asin, ed.asin, hit(ed, HardcoverClient.notAudio(ed) ? null : String(ed.id)));
		for (const ed of list('byIsbn'))
			if (ed.isbn_13) put(out.isbn, ed.isbn_13, hit(ed, audio(ed) ? String(ed.id) : null));
		for (const m of list('byGoodreads'))
			if (m.external_id) put(out.gr, String(m.external_id), {hc: null, hcb: String(m.book_id)});
		return out;
	}

	/**
	 * What a Hardcover edition is when it isn't an audiobook: "a print book" or "an ebook"; null for an
	 * audiobook, or when Hardcover doesn't say.
	 * @param edition a row of Hardcover's editions
	 */
	static notAudio(edition: unknown): string | null {
		const format = Text.isObject(edition) ? edition.reading_format_id : null;
		return (typeof format === 'number' && HardcoverClient.NOT_AUDIO[format]) || null;
	}

	// ------------------------------------------------------------------ tokens and addresses
	/**
	 * A token as Hardcover shows it ("Bearer eyJ..."), without the "Bearer" and spacing; '' when there is none.
	 */
	static cleanKey(t: unknown): string {
		return String(t || '')
			.trim()
			.replace(/^bearer\s+/i, '')
			.trim();
	}

	/**
	 * CatalogClient.lookupId for Hardcover: a book by the address of its page or of one of its editions' (bookId),
	 * a series, author, narrator or publisher by the name in its page's address (idBySlug).
	 */
	static async lookupId(
		client: CatalogClient,
		kind: ExternalKind,
		text: string,
	): Promise<{id: string; name?: string} | null> {
		const hardcover = client as HardcoverClient;
		if (kind === 'edition' || kind === 'place') return null;
		if (kind !== 'book') return HardcoverClient.idBySlug(hardcover, kind, text);
		const found = await HardcoverClient.bookId(hardcover, text);
		return {id: found.id, name: found.title};
	}

	/**
	 * What an address on Hardcover names: {book} for hardcover.app/id/book/77; {edition, slug} for an
	 * edition's page, hardcover.app/books/the-salt-road/editions/501 (or {edition} for /id/edition/501); {slug}
	 * for a book's page, hardcover.app/books/the-salt-road, which only Hardcover can turn into the book's id
	 * (bookId). The ids are text, as books and editions keep them. The scheme, "www." and anything after the id
	 * may be there or not. null when it is not such an address.
	 */
	static parseUrl(text: unknown): {book?: string; edition?: string; slug?: string} | null {
		const m = /^(?:https?:\/\/)?(?:www\.)?hardcover\.app(\/[^?#\s]*)?(?:[?#]\S*)?$/i.exec(
			String(text || '').trim(),
		);
		if (!m) return null;
		const [first, second, third, fourth] = (m[1] || '').split('/').filter(Boolean);
		const id = (x: string | undefined) => (HARDCOVER_ID.test(x || '') ? x : null);
		if (first === 'id' && id(third)) {
			if (/^books?$/.test(second)) return {book: third};
			if (/^editions?$/.test(second)) return {edition: third};
		}
		if (first === 'books' && second) {
			if (third === 'editions') return id(fourth) ? {edition: fourth, slug: second} : null;
			return {slug: second};
		}
		return null;
	}

	/**
	 * The Hardcover book that `text` names (a book id, or an address as parseUrl() reads it), asking
	 * Hardcover through `client` only when the address doesn't hold the book's id: a book's page by its slug,
	 * an edition by the edition's book. Returns {id, title (when Hardcover was asked)}; throws with a short
	 * reason when it is not an address of a book or edition, or Hardcover has no such book.
	 * @param client null when `text` is sure to hold the book's id
	 */
	static async bookId(client: HardcoverClient | null, text: unknown): Promise<{id: string; title?: string}> {
		const value = String(text || '').trim();
		if (HARDCOVER_ID.test(value)) return {id: value};
		const url = HardcoverClient.parseUrl(value);
		if (!url)
			throw new PhraseError('not a Hardcover book id, or the address of a book or edition on hardcover.app');
		if (url.book) return {id: url.book};
		if (!client) throw new PhraseError('finding the book of this address needs Hardcover');
		if (url.edition) {
			const [edition] =
				(await client.ask(HardcoverClient.QUERIES.editionBook, {id: Number(url.edition)})).editions || [];
			if (!Text.isObject(edition) || !Number.isInteger(edition.book_id))
				throw new PhraseError('Hardcover has no edition {id}', {id: url.edition});
			return {
				id: String(edition.book_id),
				title: Text.isObject(edition.book) && typeof edition.book.title === 'string' ? edition.book.title : '',
			};
		}
		const [book] = (await client.ask(HardcoverClient.QUERIES.bookBySlug, {slug: url.slug})).books || [];
		if (!Text.isObject(book) || !Number.isInteger(book.id))
			throw new PhraseError('Hardcover has no book at {address}', {address: `hardcover.app/books/${url.slug}`});
		// a book merged into another one lives on as that one
		return {
			id: String(Number.isInteger(book.canonical_id) ? book.canonical_id : book.id),
			title: typeof book.title === 'string' ? book.title : '',
		};
	}

	/**
	 * The number of the Hardcover series, author (a narrator is one there) or publisher whose page's address
	 * has `slug` in it (hardcover.app/authors/ann-vale), as {id, name}; null when Hardcover has none. Throws
	 * with a short reason when Hardcover can't be asked.
	 */
	static async idBySlug(
		client: HardcoverClient,
		kind: 'series' | 'author' | 'narrator' | 'publisher',
		slug: string,
	): Promise<{id: string; name: string} | null> {
		const [query, table] =
			kind === 'series'
				? [HardcoverClient.QUERIES.seriesBySlug, 'series']
				: kind === 'publisher'
					? [HardcoverClient.QUERIES.publisherBySlug, 'publishers']
					: [HardcoverClient.QUERIES.authorBySlug, 'authors'];
		const [row] = (await client.readOnce(`slug:${table}:${slug}`, () => client.ask(query, {slug})))[table] || [];
		// a publisher's id is a bigint, which Hardcover may send as text
		const number = (x: unknown) =>
			Number.isInteger(x) || (typeof x === 'string' && HARDCOVER_ID.test(x)) ? String(x) : null;
		if (!Text.isObject(row) || !number(row.id)) return null;
		// one merged into another lives on as that one
		return {
			id: (number(row.canonical_id) || number(row.id)) as string,
			name: typeof row.name === 'string' ? row.name : '',
		};
	}
}
