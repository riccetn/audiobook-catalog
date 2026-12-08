// A fake of Hardcover's GraphQL API, for the page tests (not a test suite itself).
import assert from 'node:assert/strict';

// The table a query of a kind asks (SeriesInfo, AuthorBySlug, ...).
const TABLES: Record<string, string> = {Series: 'series', Author: 'authors', Publisher: 'publishers'};

/**
 * A stand-in for Hardcover's GraphQL API, answering the queries the page sends from `state`: {shelf
 * (user_books rows), books, editions (rows by id), goodreads ({Goodreads id: Hardcover book id}), series, authors,
 * publishers (lists of rows with a slug), about (what Hardcover says of a series, author or publisher, by id)}.
 * Mutations change `state.shelf`. Built from Hardcover's published schema; the real API is not reached.
 */
export function fakeHardcover(state: any) {
	const sent: {url: string; auth: string; query: string; variables: any}[] = [];
	const fetch = async (url: string, init: any) => {
		const {query, variables} = JSON.parse(init.body);
		sent.push({url, auth: init.headers.authorization, query, variables});
		const answer = (data: unknown) => ({ok: true, status: 200, json: async () => ({data})});
		if (init.headers.authorization !== 'Bearer tok-123')
			return {ok: false, status: 401, json: async () => ({error: 'invalid_token'})};
		// as Hardcover answers it
		if (/_n?i?like|_similar|_regex/.test(query))
			return {
				ok: false,
				status: 403,
				json: async () => ({error: 'ilike and related operations are not permitted on this server.'}),
			};
		const pick = (ids: any[]) => ids.map(id => state.editions[id]).filter(Boolean);
		if (query.startsWith('query { me')) return answer({me: [{id: 42}]});
		if (query.startsWith('query Shelf')) {
			assert.equal(variables.user, 42);
			return answer({user_books: state.shelf.slice(variables.offset, variables.offset + 100)});
		}
		const part = /^query ShelfBy(Series|Author|Books)/.exec(query);
		if (part) {
			assert.equal(variables.user, 42);
			const shelfOf: Record<string, (ub: any) => boolean> = {
				Series: (ub: any) => variables.ids.includes(state.books[ub.book_id]?.featured_book_series?.series?.id),
				Author: (ub: any) =>
					(state.books[ub.book_id]?.contributions || []).some((c: any) =>
						variables.ids.includes(c.author.id),
					),
				Books: (ub: any) => variables.books.includes(ub.book_id),
			};
			return answer({
				user_books: state.shelf.filter(shelfOf[part[1]]).slice(variables.offset, variables.offset + 100),
			});
		}
		if (query.startsWith('query SeriesByName')) {
			const all = Object.values<any>(state.books)
				.map(b => b.featured_book_series?.series)
				.filter(Boolean);
			return answer({
				series: [...new Map(all.filter(s => variables.names.includes(s.name)).map(s => [s.id, s])).values()],
			});
		}
		if (query.startsWith('query AuthorsByName')) {
			const all = Object.values<any>(state.books).flatMap(b => b.contributions.map((c: any) => c.author));
			return answer({
				authors: [...new Map(all.filter(a => variables.names.includes(a.name)).map(a => [a.id, a])).values()],
			});
		}
		// what Hardcover says of some series, authors or publishers: those of the books and the lists, by id
		const info = /^query (Series|Author|Publisher)Info/.exec(query);
		if (info) {
			const table = TABLES[info[1]];
			const rows = [
				...(state[table] || []),
				...Object.values<any>(state.books).flatMap(b =>
					table === 'series'
						? [b.featured_book_series?.series].filter(Boolean)
						: table === 'authors'
							? b.contributions.map((c: any) => c.author)
							: [],
				),
			];
			const byId = new Map(rows.map(row => [String(row.id), row]));
			return answer({
				[table]: variables.ids
					.map((id: any) => byId.get(String(id)))
					.filter(Boolean)
					.map((row: any) => ({...row, ...((state.about || {})[table] || {})[row.id]})),
			});
		}
		if (query.startsWith('query PublishersByName'))
			return answer({
				publishers: (state.publishers || [])
					.filter((row: any) => variables.names.includes(row.name))
					.map(({id, name}: any) => ({id, name})),
			});
		if (query.startsWith('query BookParts')) {
			return answer({
				books: variables.ids
					.map((id: any) => state.books[id])
					.filter(Boolean)
					.map((b: any) => ({
						id: b.id,
						book_series: b.featured_book_series ? [{series: b.featured_book_series.series}] : [],
						contributions: b.contributions,
					})),
			});
		}
		if (query.startsWith('query SearchBooks')) {
			// as Hardcover's search answers: Typesense's hits, each book's document with its id as text
			const q = variables.q.toLowerCase();
			const hits = Object.entries<any>(state.books)
				.filter(([, b]) => b.title.toLowerCase().includes(q))
				.map(([id, b]) => ({
					document: {
						id: String(id),
						title: b.title,
						slug: b.slug || '',
						author_names: (b.contributions || []).map((c: any) => c.author.name),
					},
				}));
			return answer({search: {results: {found: hits.length, hits, page: 1}}});
		}
		if (query.startsWith('query Books'))
			return answer({books: variables.ids.map((id: any) => state.books[id]).filter(Boolean)});
		if (query.startsWith('query Editions')) return answer({editions: pick(variables.ids)});
		if (query.startsWith('query BookBySlug'))
			return answer({
				books: Object.values<any>(state.books)
					.filter(b => b.slug === variables.slug)
					.slice(0, 1),
			});
		const bySlug = /^query (Series|Author|Publisher)BySlug/.exec(query);
		if (bySlug) {
			const table = TABLES[bySlug[1]];
			return answer({
				[table]: (state[table] || []).filter((row: any) => row.slug === variables.slug).slice(0, 1),
			});
		}
		if (query.startsWith('query AudioEditions')) {
			return answer({
				editions: Object.values<any>(state.editions)
					.filter(e => e.book_id === variables.book && e.reading_format_id === 2)
					.slice(0, 1),
			});
		}
		if (query.startsWith('query AudiobookEditions')) {
			return answer({
				editions: Object.values<any>(state.editions)
					.filter(e => variables.books.includes(e.book_id) && e.reading_format_id === 2)
					.sort((a, b) => a.id - b.id),
			});
		}
		if (query.startsWith('query EditionBook')) {
			const e = state.editions[variables.id];
			return answer({editions: e ? [{book_id: e.book_id, book: {title: state.books[e.book_id].title}}] : []});
		}
		if (query.startsWith('query Find')) {
			const all = Object.values<any>(state.editions);
			return answer({
				...(variables.hc ? {byId: pick(variables.hc)} : {}),
				...(variables.asin ? {byAsin: all.filter(e => variables.asin.includes(e.asin))} : {}),
				...(variables.isbn ? {byIsbn: all.filter(e => variables.isbn.includes(e.isbn_13))} : {}),
				...(variables.gr
					? {
							byGoodreads: variables.gr
								.filter((g: any) => state.goodreads[g])
								.map((g: any) => ({book_id: state.goodreads[g], external_id: g})),
						}
					: {}),
			});
		}
		if (query.startsWith('mutation AddBook')) {
			const {book_id, edition_id, status_id} = variables.object;
			if (state.shelf.some((ub: any) => ub.book_id === book_id))
				return answer({insert_user_book: {id: null, error: 'already on a shelf'}});
			const ub = {
				id: 100 + state.shelf.length,
				book_id,
				edition_id: edition_id || null,
				status_id,
				user_book_reads: [],
			};
			state.shelf.push(ub);
			return answer({insert_user_book: {id: ub.id, error: null}});
		}
		if (query.startsWith('mutation UpdateBook')) {
			const ub = state.shelf.find((x: any) => x.id === variables.id);
			if (!ub) return answer({update_user_book: {id: null, error: 'not on your shelves'}});
			Object.assign(ub, variables.object);
			return answer({update_user_book: {id: ub.id, error: null}});
		}
		if (query.startsWith('mutation AddRead')) {
			const id = sent.length;
			const read = {...variables.read};
			if (!read.finished_at) read.id = id;
			state.shelf.find((ub: any) => ub.id === variables.id).user_book_reads.push(read);
			return answer({insert_user_book_read: {id, error: null}});
		}
		if (query.startsWith('mutation UpdateRead')) {
			const read = state.shelf.flatMap((ub: any) => ub.user_book_reads).find((r: any) => r.id === variables.id);
			if (!read) return answer({update_user_book_read: {id: null, error: 'read not found'}});
			for (const key of ['edition_id', 'started_at', 'finished_at', 'progress_pages', 'progress_seconds'])
				read[key] = variables.read[key] ?? null;
			return answer({update_user_book_read: {id: read.id, error: null}});
		}
		throw new Error('unexpected query ' + query);
	};
	// its answers have what the clients read of a Response: ok, status and json()
	return {fetch: fetch as unknown as (url: string, init?: any) => Promise<Response>, sent};
}

/** A small invented Hardcover library: four books (and one merged into another), two of them on the Read shelf. */
export const hardcoverState = (): any => ({
	books: {
		77: {
			id: 77,
			slug: 'tidewater',
			title: 'Tidewater',
			contributions: [{contribution: null, author: {id: 4103, name: 'Ann Vale'}}],
			featured_book_series: {position: 1, series: {id: 3102, name: 'Gull Isle'}},
		},
		78: {
			id: 78,
			slug: 'the-paper-fen',
			title: 'The Paper Fen',
			contributions: [{contribution: null, author: {id: 4103, name: 'Ann Vale'}}],
		},
		79: {id: 79, slug: 'tidewater-2', canonical_id: 77, title: 'Tidewater', contributions: []}, // merged into 77
		80: {
			id: 80,
			title: 'Lantern Hours',
			contributions: [{contribution: null, author: {id: 4104, name: 'R. T. Hale'}}],
		},
		81: {id: 81, title: 'Brine Songs', contributions: [{contribution: null, author: {id: 4103, name: 'Ann Vale'}}]},
	},
	editions: {
		501: {
			id: 501,
			book_id: 77,
			asin: 'B0TIDEWAT1',
			reading_format_id: 2,
			audio_seconds: 36000,
			contributions: [{contribution: 'Narrator', author: {name: 'Hollis Marr'}}],
		},
		601: {id: 601, book_id: 78, reading_format_id: 1, contributions: []},
		801: {id: 801, book_id: 80, asin: 'B0LANTERN1', reading_format_id: 2, contributions: []},
		811: {id: 811, book_id: 81, isbn_13: '9780000000002', reading_format_id: 1, contributions: []},
	},
	goodreads: {4242: 81},
	series: [{id: 3101, slug: 'the-lantern-coast', name: 'The Lantern Coast'}],
	authors: [
		{id: 4101, slug: 'wendell-ashcombe', name: 'Wendell Ashcombe'},
		{id: 4102, slug: 'w-ashcombe', canonical_id: 4101, name: 'W. Ashcombe'},
	],
	publishers: [{id: 5101, slug: 'kestrel-row-audio', name: 'Kestrel Row Audio'}],
	about: {
		series: {3102: {books_count: 4, primary_books_count: 3, is_completed: true}},
		authors: {4103: {bio: 'Ann Vale grew up on a tidal island.', books_count: 3}},
		publishers: {5101: {editions_count: 12}},
	},
	shelf: [
		{id: 1, book_id: 77, edition_id: 501, status_id: 3, user_book_reads: [{finished_at: '2024-03-15'}]},
		{id: 2, book_id: 78, edition_id: 601, status_id: 3, user_book_reads: []},
	],
});
