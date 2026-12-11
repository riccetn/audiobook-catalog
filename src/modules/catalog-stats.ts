// How complete the catalog is: for books, editions, series and people, how many lack each value worth having
// (an external id, a length, a release date, a bio, ...), and how many have an id in each external catalog.
// It only reads the catalog; Tidy up's Gaps (tidy-gaps.ts) draws what it gives. And your listening, as Insights
// (insights.ts) and Home's This year line show it: the listens with a date by year, the hours listened where the
// length is known, and the narrators, authors and genres of the books you listened to, read from the stored
// catalog's indexes and the few records they need (readListening), never the whole catalog.
import {Catalog} from './catalog.js';
import {Contributor} from './contributor.js';
import {ExternalCatalog} from './external-catalog.js';
import {Book} from './book.js';
import {Series} from './series.js';
import type {SeriesStatus} from './series.js';
import {CatalogRecords} from './catalog-records.js';
import type {CatalogReader} from './catalog-database.js';
import type {Edition} from './edition.js';
import type {NamedKind} from './catalog.js';
import type {CatalogGroup} from './external-catalog.js';

/** what a section counts */
export type StatKind = 'books' | 'editions' | NamedKind;
/**
 * Something a row counts: what its page is known by (a book's id for a book and its editions, else the series'
 * or person's id) and what the page shows it as.
 */
export type StatEntry = {id: string; name: string};
/** one value (`label` says what has it: "With genres"), and the entries without it */
export type StatRow = {key: string; label: string; missing: StatEntry[]};
export type StatSection = {kind: StatKind; label: string; total: number; rows: StatRow[]};
/** how many of each kind have an id in a catalog */
export type CatalogCount = {group: CatalogGroup; counts: Record<StatKind, number>};

/**
 * A book as its listens are counted: its dates listened ("2024-03-15", "2024-03" or "2024"), and its length in
 * minutes (its editions' one length, Book.oneLength), null when it isn't known.
 */
export type Listened = {read: string[]; minutes: number | null};
/**
 * A year's listens (each date listened in it, a partial one too) and the minutes they took where the book's length
 * is known; `unknown` the listens whose length isn't.
 */
export type YearListens = {year: string; listens: number; minutes: number; unknown: number};
/** A name (a narrator's, an author's, a genre) and how many books listened to have it; a person's id too. */
export type Tally = {name: string; books: number; id?: string};
/** Every listen with a date, by year, and the books listened to by narrator, author and genre (readListening). */
export type Listening = {
	/** all the years together */
	all: YearListens;
	/** from the first year with a listen to the last (and the year asked for, when later), every year between */
	years: YearListens[];
	/** the year asked for (the one it is now) */
	thisYear: YearListens;
	/** how many books there are, and how many count as listened to: all but box sets and first listens */
	books: number;
	listened: number;
	/** the books with a date listened */
	dated: number;
	narrators: Tally[];
	authors: Tally[];
	genres: Tally[];
};

/** One kind of thing in the catalog, with each value a row checks. */
export interface Counted<T> {
	entry: StatEntry;
	value: T;
	/** every id it has, by catalog (a book's own and its editions') */
	external: Record<string, string>[];
}

const hasAny: (ids: Record<string, string>[]) => boolean = ids => ids.some(x => Object.keys(x).length > 0);

export class CatalogStats {
	/** the sections, in the order the page shows them */
	static KINDS: StatKind[] = ['books', 'editions', 'series', 'authors', 'narrators', 'publishers', 'places'];
	static LABELS: Record<StatKind, string> = {
		books: 'Books',
		editions: 'Editions',
		series: 'Series',
		authors: 'Authors',
		narrators: 'Narrators',
		publishers: 'Publishers',
		places: 'Places',
	};

	catalog: Catalog;
	books: Counted<Book>[];
	/** each edition once: a box set's copies share an id */
	editions: Counted<Edition>[];

	/**
	 * @param catalog the whole catalog
	 */
	constructor(catalog: Catalog) {
		this.catalog = catalog;
		this.books = catalog.books.map(b => ({
			entry: {id: b.id || '', name: b.title},
			value: b,
			external: [b.external, ...b.editions.map(ed => ed.external)],
		}));
		this.editions = [];
		const seen = new Set();
		for (const b of catalog.books) {
			for (const ed of b.editions) {
				if (ed.id && seen.has(ed.id)) continue;
				if (ed.id) seen.add(ed.id);
				this.editions.push({
					entry: {id: b.id || '', name: ed.title || b.title},
					value: ed,
					external: [ed.external],
				});
			}
		}
	}

	/**
	 * The series, authors, narrators, publishers or places, each with its info (undefined when it has none), by name.
	 */
	named(
		kind: NamedKind,
	): Counted<{total?: unknown; status?: SeriesStatus; bio?: string; external: Record<string, string>} | undefined>[] {
		const byName = new Map([...this.catalog.infoMap(kind).values()].map(info => [info.name, info]));
		return [...this.catalog.namesOf(kind)]
			.sort((x, y) => x.localeCompare(y))
			.map(name => {
				const info = byName.get(name);
				return {
					entry: {id: this.catalog.idFor(kind, name), name},
					value: info,
					external: info ? [info.external] : [],
				};
			});
	}

	/**
	 * Each kind's section: how many there are, and per value the ones without it.
	 */
	sections(): StatSection[] {
		/**
		 * @param checks key, label (what has the value: "With genres") and whether it has the value
		 */
		const section = <T>(
			kind: StatKind,
			all: Counted<T>[],
			checks: [string, string, (x: Counted<T>) => boolean][],
		): StatSection => ({
			kind,
			label: CatalogStats.LABELS[kind],
			total: all.length,
			rows: checks.map(([key, label, has]) => ({
				key,
				label,
				missing: all.filter(x => !has(x)).map(x => x.entry),
			})),
		});
		const external: [string, string, (x: Counted<any>) => boolean] = [
			'external',
			'With an external catalog id',
			x => hasAny(x.external),
		];
		return [
			section('books', this.books, [
				external,
				['editions', 'With editions', x => x.value.editions.length > 0],
				['genres', 'With genres', x => x.value.genres.length > 0],
				['places', 'With a place', x => x.value.places.length > 0],
				// a book without a date listened has an unknown date, not none: you may well have listened to it (but
				// not one you are listening to for the first time)
				['read', 'With a date listened', x => x.value.read.length > 0 || !!x.value.reading],
			]),
			section('editions', this.editions, [
				external,
				...ExternalCatalog.SITE_FAMILIES.map((family): [string, string, (x: Counted<any>) => boolean] => [
					family.key,
					`With ${/^[AEIOU]/.test(family.idName) ? 'an' : 'a'} ${family.idName}`,
					x => Boolean(x.value.ids(family.key).length),
				]),
				['isbn', 'With an ISBN', x => Boolean(x.value.isbn)],
				['narrators', 'With narrators', x => x.value.narrators.length > 0],
				['publisher', 'With a publisher', x => x.value.publishers.length > 0],
				['released', 'With a release date', x => Boolean(x.value.released)],
				['minutes', 'With a length', x => x.value.minutes !== undefined],
				['description', 'With a description', x => Boolean(x.value.description)],
			]),
			section('series', this.named('series'), [
				external,
				['total', 'With a number of books', x => x.value?.total !== undefined],
				['status', 'With a known release status', x => Series.releaseOf(x.value?.status) !== undefined],
			]),
			...Contributor.KINDS.map(kind =>
				section(kind, this.named(kind), [external, ['bio', 'With a bio', x => Boolean(x.value?.bio)]]),
			),
			section('places', this.named('places'), [external]),
		];
	}

	/**
	 * How many of each kind have an id in each external catalog (a form field's catalogs together: every
	 * Audible site is Audible), in the usual order; a book counts its editions' ids too.
	 */
	byCatalog(): CatalogCount[] {
		const kinds: [StatKind, Counted<unknown>[]][] = [
			['books', this.books],
			['editions', this.editions],
			...Catalog.NAMED_KINDS.map(kind => [kind, this.named(kind)] as [StatKind, Counted<unknown>[]]),
		];
		return ExternalCatalog.GROUPS.map(group => {
			const inGroup: (x: Counted<unknown>) => boolean = x =>
				x.external.some(ids => Object.keys(ids).some(k => ExternalCatalog.groupOf(k)?.key === group.key));
			return {
				group,
				counts: Object.fromEntries(kinds.map(([kind, all]) => [kind, all.filter(inGroup).length])) as Record<
					StatKind,
					number
				>,
			};
		});
	}

	// ------------------------------------------------------------------ listening
	/**
	 * The listens of `books` with a date, by year: each date listened counts (a book listened to twice counts
	 * twice), a partial one in its year ("2024-03" and "2024" in 2024), and each takes the book's length where it
	 * is known. `years` runs from the first year with a listen to the last, or to `year` when that is later, with
	 * every year between, so a year without one shows as none.
	 * @param year the year it is now ("2026")
	 */
	static listens(books: Listened[], year: string): Pick<Listening, 'all' | 'years' | 'thisYear'> {
		const none = (y: string): YearListens => ({year: y, listens: 0, minutes: 0, unknown: 0});
		const byYear: Map<string, YearListens> = new Map();
		const all = none('');
		for (const b of books)
			for (const date of b.read) {
				const y = date.slice(0, 4);
				if (!/^\d{4}$/.test(y)) continue;
				const sum = byYear.get(y) || none(y);
				byYear.set(y, sum);
				for (const s of [sum, all]) {
					s.listens++;
					if (b.minutes === null) s.unknown++;
					else s.minutes += b.minutes;
				}
			}
		const known = [...byYear.keys()].sort();
		const years: YearListens[] = [];
		if (known.length) {
			const last = Math.max(Number(known[known.length - 1]), /^\d{4}$/.test(year) ? Number(year) : 0);
			for (let y = Number(known[0]); y <= last; y++) years.push(byYear.get(String(y)) || none(String(y)));
		}
		return {all, years, thisYear: byYear.get(year) || none(year)};
	}

	/**
	 * How many books each name has, from pairs of a name (or a person's id) and a book: each book once per name,
	 * leaving out the books `leftOut` names; most books first, then by name.
	 * @param pairs [name, book id]
	 * @param leftOut the books that don't count
	 * @param nameOf the name to show for a key (a person's, by their id), when the key isn't one
	 */
	static tally(
		pairs: Iterable<[string, string]>,
		leftOut: Set<string> = new Set(),
		nameOf?: (key: string) => string | undefined,
	): Tally[] {
		const books: Map<string, Set<string>> = new Map();
		for (const [key, book] of pairs) {
			if (leftOut.has(book)) continue;
			const set = books.get(key) || new Set();
			books.set(key, set.add(book));
		}
		return [...books]
			.flatMap(([key, set]): Tally[] => {
				if (!nameOf) return [{name: key, books: set.size}];
				const name = nameOf(key);
				return name === undefined ? [] : [{name, books: set.size, id: key}];
			})
			.sort((x, y) => y.books - x.books || x.name.localeCompare(y.name));
	}

	/**
	 * The books stored under `ids` as their listens are counted: their dates listened and their length, from their
	 * records and their editions' (nothing else is read).
	 */
	static async readListened(r: CatalogReader, ids: IDBValidKey[]): Promise<Listened[]> {
		const books = await r.get('books', ids);
		const editions = new Map(
			(await r.get('editions', [...new Set(books.flatMap(b => b.editionIds))])).map(ed => [ed.id, ed]),
		);
		return books.map(b => ({
			read: b.read,
			minutes: Book.oneLength(b.editionIds.map(id => editions.get(id)?.minutes)),
		}));
	}

	/**
	 * This year's listens (Home's line): the books the `readYears` index has in `year`, and only those.
	 */
	static async readYear(r: CatalogReader, year: string): Promise<YearListens> {
		const ids = await r.allKeys('books', 'readYears', year);
		return CatalogStats.listens(await CatalogStats.readListened(r, ids), year).thisYear;
	}

	/**
	 * Your listening, as Insights shows it, read from the stored catalog without holding it: the books with a date
	 * listened (the `byLastRead` index's) with their editions, for the listens and their hours; and the keys of the
	 * indexes for the rest: the books listened to are every book but box sets (whose titles count) and those you are
	 * listening to for the first time (the `readYears` index's "reading" without a date: a book without one is
	 * listened to, its date unknown), counted by narrator and author by the credits' keys (with the names of the
	 * people's `kindName` keys) and by genre by the `genres` index's.
	 * @param year the year it is now ("2026")
	 */
	static async readListening(r: CatalogReader, year: string): Promise<Listening> {
		const datedIds = await r.allKeys('books', 'byLastRead');
		const dated = new Set(datedIds.map(String));
		const leftOut = new Set(
			(await r.allKeys('books', 'readYears', CatalogRecords.READING)).map(String).filter(id => !dated.has(id)),
		);
		for (const [key, id] of await r.indexKeys('books', 'bySeries'))
			if ((key as IDBValidKey[])[1] === 1) leftOut.add(String(id));
		const books = await r.count('books');
		const people: Map<string, {kind: string; name: string}> = new Map(
			(await r.indexKeys('contributors', 'kindName')).map(([key, id]) => {
				const [kind, name] = key as string[];
				return [String(id), {kind, name}];
			}),
		);
		const credits = (await r.allKeys('credits', undefined)) as [string, string][];
		const ofKind = (kind: string) =>
			CatalogStats.tally(credits, leftOut, id => {
				const p = people.get(id);
				return p && p.kind === kind ? p.name : undefined;
			});
		const genres = (await r.indexKeys('books', 'genres')).map(([g, id]): [string, string] => [
			String(g),
			String(id),
		]);
		return {
			...CatalogStats.listens(await CatalogStats.readListened(r, datedIds), year),
			books,
			listened: books - leftOut.size,
			dated: dated.size,
			narrators: ofKind('narrator'),
			authors: ofKind('author'),
			genres: CatalogStats.tally(genres, leftOut),
		};
	}
}
