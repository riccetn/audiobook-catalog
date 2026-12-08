// The merge that adds imported books to the catalog without clobbering hand edits: what an import finds
// already there only gains what it lacks. Box sets are kept both as their own book and as their titles.
import {Text} from './text.js';
import {Edition} from './edition.js';
import {Book} from './book.js';
import {Series} from './series.js';
import {Exclusions} from './exclusions.js';
import {ExternalCatalog} from './external-catalog.js';
import {Contributor} from './contributor.js';
import type {ContributorKind} from './contributor.js';
import type {Catalog} from './catalog.js';

/** What merge() did: the books (as added, or the existing book) on each list. */
export interface MergeReport {
	added: Book[];
	/** books that gained an id on one of their editions, by the id's family (ExternalCatalog.family: "asin", "goodreads") */
	idsFilled: Record<string, Book[]>;
	isbnsFilled: Book[];
	/** a narrator, publisher, release date, length or description */
	detailsFilled: Book[];
	editionsAdded: Book[];
	datesFilled: Book[];
	excluded: Book[];
	notAdded: Book[];
	boxSets: {title: string; authors: string[]; titles: number; added: number}[];
	matched: number;
	/** what became of each incoming book, in order */
	matches: MergeMatch[];
}

/**
 * What became of one incoming book in merge(): the books it found (the book it matched first,
 * then any it gave dates read to, as a box set's titles), the books it added, and whether it was refused.
 */
export interface MergeMatch {
	incoming: Book;
	books: Book[];
	added: Book[];
	/** on the exclusion list */
	excluded: boolean;
	/** not addable (MergeOptions.addable) */
	notAdded: boolean;
	/** kept as its own book and as its titles */
	boxSet: boolean;
}

export interface MergeOptions {
	/** add every incoming date read the book lacks, not only to a book with none */
	allDates?: boolean;
	/**
	 * the incoming books' titles are their editions' (an Audible site's, a
	 *   Goodreads edition's), not the work's: Compare offers one the book lacks as its edition's title (Comparison)
	 */
	editionTitles?: boolean;
	/** whether an unmatched book may be added */
	addable?: (book: Book) => boolean;
	/**
	 * whether a book that finds one here may fill in its editions or add
	 *   one (by default it may); its editions still find the book, and a box set's still find its titles
	 */
	withEditions?: (book: Book) => boolean;
}

// Which report list a book goes on when one of its editions (or the book) gains a value: an edition's key,
// or "ext:" and the catalog of an id (Edition.fillFrom), which goes on its family's list.
const filledReport: (report: MergeReport, gained: string) => Book[] = (report, gained) => {
	if (gained === 'isbn') return report.isbnsFilled;
	if (!gained.startsWith('ext:')) return report.detailsFilled;
	return (report.idsFilled[ExternalCatalog.family(gained.slice(4))] ||= []);
};

/** The id a book has in a catalog whose book ids find books (ExternalCatalog.BOOK_MATCHING), as [catalog, id]; null for none. */
const matchingId: (book: Book) => [string, string] | null = book => {
	for (const catalog of ExternalCatalog.BOOK_MATCHING) {
		const id = book.idOn(catalog);
		if (id) return [catalog, id];
	}
	return null;
};

/** Adds books to a list of books, the way imports do. */
export class Merger {
	books: Book[];
	exclusions: Exclusions;
	opts: MergeOptions;

	/**
	 * @param books the books to add to; changed in place
	 * @param exclusions what must never be added
	 */
	constructor(books: Book[], exclusions?: Exclusions, opts?: MergeOptions) {
		this.books = books;
		this.exclusions = exclusions || new Exclusions();
		this.opts = opts || {};
	}

	/**
	 * Add books to a catalog the way imports do (merge()), never adding one its exclusions list covers.
	 */
	static into(catalog: Catalog, incoming: Book[], opts?: MergeOptions): MergeReport {
		const report = new Merger(catalog.books, catalog.exclusions, opts).merge(
			incoming,
			Merger.creditResolver(catalog),
		);
		catalog.keepImportedCreditIds([...report.added, ...report.matches.flatMap(m => m.books)]);
		return report;
	}

	/** Resolve a source book's credits against the catalog and any earlier books handled by this resolver. */
	static creditResolver(catalog: Catalog): (book: Book) => void {
		const known = (kind: ContributorKind) => {
			const info = catalog.infoByName(kind);
			return new Map([...catalog.namesOf(kind)].map(name => [name, info.get(name)?.external || {}]));
		};
		const authors = known('authors'),
			narrators = known('narrators'),
			publishers = known('publishers');
		return (book: Book) => {
			[book.authors, book.authorExternal] = Merger.creditNames(authors, book.authors, book.authorExternal);
			for (const ed of book.editions) {
				[ed.narrators, ed.narratorExternal] = Merger.creditNames(narrators, ed.narrators, ed.narratorExternal);
				[ed.publishers, ed.publisherExternal] = Merger.creditNames(
					publishers,
					ed.publishers,
					ed.publisherExternal,
				);
			}
		};
	}

	/** Resolve ids before names. Qualify an exact namesake because storage requires a unique name per credit kind. */
	private static creditNames(
		known: Map<string, Record<string, string>>,
		names: string[],
		refs: Record<string, Record<string, string>>,
	): [string[], Record<string, Record<string, string>>] {
		const credits = new Map<string, Record<string, string>>();
		for (const name of names) {
			const ids = Object.entries(Object.hasOwn(refs, name) ? refs[name] : {});
			const byId = ids.length
				? [...known].find(([, saved]) => ids.some(([source, id]) => saved[source] === id))
				: undefined;
			const saved = known.get(name) || {};
			const conflict = ids.find(([source, id]) => saved[source] && saved[source] !== id);
			let canonical = byId?.[0] ?? name;
			if (!byId && conflict) {
				const [source, id] = conflict;
				const qualified = name + Contributor.idQualifier(source, id);
				canonical = qualified;
				for (let n = 2; known.has(canonical); n++) canonical = `${qualified} ${n}`;
			}
			const external = {...Object.fromEntries(ids), ...known.get(canonical)};
			known.set(canonical, external);
			credits.set(canonical, {
				...credits.get(canonical),
				...Object.fromEntries(ids.filter(([source, id]) => external[source] === id)),
			});
		}
		return [[...credits.keys()], Object.fromEntries(credits)];
	}

	/**
	 * Append incoming books that are not among the books yet. An existing book always wins, except that it
	 * gains dates read when it has none, and the editions it lacks:
	 * - an incoming edition with the same ASIN, Goodreads id or ISBN as one of the book's editions fills in
	 *   what that edition is missing (and so does every copy of it on a box set's other titles);
	 * - otherwise, when the book has one edition of its own that does not disagree on the ASIN or
	 *   Goodreads id, that edition is filled in (a Goodreads export finding the book an Audible import added);
	 * - otherwise the incoming edition is added as another edition of the book.
	 * A book of another Hardcover book that finds a book by a box set's edition is the box set: its dates
	 * read go to every title the edition is on. Series names are folded onto the spelling already in use.
	 * ISBNs never make two books the same: one ISBN may be on several books (a boxed set's ISBN on each
	 * book in it).
	 * Options: `allDates` adds every incoming date read the book lacks, not only to a book with none (for
	 * sources that keep every read, like Hardcover; a date counts as there when the book has it or the month
	 * or year it falls in); `addable(book)` says whether an unmatched book may be added (others only fill
	 * in a book they match, and go on `notAdded`).
	 * A box set with a series range ("1-3") and an id or ISBN is kept as its own book and becomes its titles
	 * too (see mergeBoxSet below); so is a book of another Hardcover book found by a box set's edition.
	 * Returns {added, idsFilled, isbnsFilled, detailsFilled, editionsAdded,
	 * datesFilled, excluded, notAdded, boxSets, matched}: books that gained an id by its family (an ASIN, a Goodreads
	 * id), ISBNs, a narrator, publisher, release date or length, a new edition, dates read; box sets
	 * kept as their own book and their titles ({title, authors, titles: how many you had, added: how many were added}).
	 * The incoming books are copied, never changed or added themselves.
	 */
	merge(incoming: Book[], nameCredits?: (book: Book) => void): MergeReport {
		const existing = this.books,
			exclusions = this.exclusions,
			opts = this.opts;
		const report: MergeReport = {
			added: [],
			idsFilled: {},
			isbnsFilled: [],
			detailsFilled: [],
			editionsAdded: [],
			datesFilled: [],
			excluded: [],
			notAdded: [],
			boxSets: [],
			matched: 0,
			matches: [],
		};

		const index: Map<string, number> = new Map();
		const indexKey = (k: string, i: number) => {
			if (!index.has(k)) index.set(k, i);
		};
		// Every edition by its ids and ISBN (Edition.idAndIsbnKeys), and the books by their own ids in the catalogs
		// whose book ids find books (ExternalCatalog.BOOK_MATCHING: Hardcover's), so
		// finding an edition's copies or such a book doesn't read every book for each incoming one (which
		// made an import take time in the square of the catalog's size). Entries are only ever added: an
		// edition only gains ids, and one a book no longer has is checked for where it is used.
		const editionsByKey: Map<string, Set<Edition>> = new Map();
		const bookOf: Map<Edition, number> = new Map();
		const byBookId: Map<string, Set<number>> = new Map();
		// the books by title (their own) and first author, as a box set is found by its title
		const byTitle: Map<string, Set<number>> = new Map();
		const titleKey = (b: Book) => Text.key('title', Text.norm(b.title), b.authorKey());
		const addTo: <T>(map: Map<string, Set<T>>, key: string, value: T) => void = (map, key, value) => {
			const set = map.get(key);
			if (set) set.add(value);
			else map.set(key, new Set([value]));
		};
		// a box set's edition is on each of its titles, and its title is the set's (Book.alternativeTitles)
		const shared = Book.sharedEditionTest(existing);
		const indexBook = (i: number) => {
			const book = existing[i];
			book.keys(shared).forEach(k => indexKey(k, i));
			for (const ed of book.editions) {
				bookOf.set(ed, i);
				for (const k of ed.idAndIsbnKeys()) addTo(editionsByKey, k, ed);
			}
			for (const catalog of ExternalCatalog.BOOK_MATCHING) {
				const id = book.idOn(catalog);
				if (id) addTo(byBookId, Text.key(catalog, id), i);
			}
			addTo(byTitle, titleKey(book), i);
		};
		existing.forEach((b, i) => indexBook(i));

		// a name of only punctuation, or just "Series", has an empty key, which no other name may be folded onto
		const canonical: Map<string, string> = new Map();
		for (const b of existing) {
			const k = b.series ? Series.norm(b.series) : '';
			if (b.series && k && !canonical.has(k)) canonical.set(k, b.series);
		}

		// [book index, edition] of every edition on any book that is the same as `ed` (Edition.sameAs, which
		// needs an id or ISBN in common), in the books' order and each book's editions' order
		const holdersOf: (ed: Edition) => [number, Edition][] = ed => {
			const found: Set<Edition> = new Set();
			for (const k of ed.idAndIsbnKeys()) for (const x of editionsByKey.get(k) || []) found.add(x);
			const out: [number, Edition][] = [];
			for (const x of found) {
				const i = bookOf.get(x) as number;
				if (existing[i].editions.includes(x) && x.sameAs(ed)) out.push([i, x]);
			}
			return out.sort(
				([i, x], [j, y]) => i - j || existing[i].editions.indexOf(x) - existing[j].editions.indexOf(y),
			);
		};
		// [book index, edition] of every copy of an edition, on any book, other than the edition itself
		const copiesOf: (ed: Edition) => [number, Edition][] = ed => holdersOf(ed).filter(([, x]) => x !== ed);
		// the books on each report list, so noting one is quick however many there are
		const noted: Map<Book[], Set<Book>> = new Map();
		const onList: (list: Book[]) => Set<Book> = list => {
			let set = noted.get(list);
			if (!set) noted.set(list, (set = new Set(list)));
			return set;
		};
		const addToReport: (book: Book) => void = book => {
			report.added.push(book);
			onList(report.added).add(book);
		};
		const note: (list: Book[], book: Book) => void = (list, book) => {
			const set = onList(list);
			if (set.has(book) || onList(report.added).has(book)) return;
			list.push(book);
			set.add(book);
		};
		const giveDates: (reader: Book, rec: Book) => void = (reader, rec) => {
			if (rec.read.length && reader.value('r') === undefined) {
				reader.read = [...rec.read];
				note(report.datesFilled, reader);
			} else if (opts.allDates && rec.read.length && reader.read.length) {
				const more = rec.read.filter(d => !reader.hasReadDate(d));
				if (more.length) {
					reader.read = [...new Set([...reader.read, ...more])].sort();
					note(report.datesFilled, reader);
				}
			}
		};
		// Give book `i` (one title of a box set, whose titles are `set`) the set's edition `ed`: it fills in
		// the copy the book has (by an id, or the one edition it shares with another title of the set that
		// does not disagree, as when Goodreads' box set finds the one an Audible import split), else is added
		// beside the book's own editions, which are other editions and never filled in.
		const giveBoxEdition: (i: number, ed: Edition, set: number[]) => void = (i, ed, set) => {
			const book = existing[i];
			const shared = book.editions.filter(
				x => !x.conflictsWith(ed) && copiesOf(x).some(([j]) => j !== i && set.includes(j)),
			);
			const target = book.editions.find(x => x.sameAs(ed)) || (shared.length === 1 ? shared[0] : undefined);
			if (target) {
				for (const field of target.fillFrom(ed)) note(filledReport(report, field), book);
			} else {
				book.editions = [...book.editions, ed.clone()];
				note(report.editionsAdded, book);
			}
			indexBook(i);
		};
		// An edition of a box set's own book: the set's edition, described by the set's title when it has no description.
		const setEdition: (ed: Edition, title: string) => Edition = (ed, title) => {
			const copy = ed.clone();
			if (!copy.description && title) copy.description = title;
			return copy;
		};

		/**
		 * An incoming box set (a series and a range, "1-3") is kept as its own title, and each number is a title
		 * too, found by author, series and number (or by already holding the set's edition), or else added. The
		 * set and every title get the set's edition, and the set's dates read when they have none. The set is
		 * found by holding its edition without being one title of the series, by its title, or by author, series
		 * and range. Returns the places of the books found, or null when nothing ties the titles together, and
		 * the set then merges as any other book.
		 */
		const mergeBoxSet: (rec: Book, original: Book, range: [number, number]) => number[] | null = (
			rec,
			original,
			[lo, hi],
		) => {
			// without an id or ISBN there is nothing to tie the titles together, so the set stays one book
			if (!rec.editions.some(ed => ed.idKeys().length || ed.isbns().length)) return null;
			const editions = rec.editions.map(ed => setEdition(ed, rec.title));
			const author = rec.authorKey(),
				series = Series.norm(rec.series);
			const ownsSet = (b: Book) => b.editions.some(x => editions.some(ed => x.sharesId(ed) && x.sameAs(ed)));
			// the books holding one of the set's editions (the only ones ownsSet() may be true of), in order
			const owners = () =>
				[...new Set(editions.flatMap(ed => holdersOf(ed).map(([i]) => i)))]
					.sort((i, j) => i - j)
					.filter(i => ownsSet(existing[i]));
			const titleNumber = (b: Book) =>
				b.authorKey() === author &&
				Series.norm(b.series || '') === series &&
				/^\d+$/.test(String(b.number || '').trim())
					? Number(String(b.number).trim())
					: null;
			const titles: number[] = [];
			const excluded = exclusions.covers(rec);
			let added = 0;
			// whether `book` (the set or one of its titles) may be added; a refused one goes on its report list
			const add: (book: Book, isSet: boolean) => boolean = (book, isSet) => {
				if (excluded || (!isSet && exclusions.covers(book))) {
					report.excluded.push(book);
					return false;
				}
				if (opts.addable && !opts.addable(original)) {
					report.notAdded.push(book);
					return false;
				}
				existing.push(book);
				addToReport(book);
				indexBook(existing.length - 1);
				return true;
			};
			const copy = (book: Book) => {
				book.authorExternal = Book.copyCreditIds(rec.authorExternal);
				book.genres = [...rec.genres];
				book.read = [...rec.read];
				book.editions = editions.map(ed => ed.clone());
				return book;
			};
			const rangeKey = Text.key('series', author, series, String(rec.number).trim());
			const named = [...(byTitle.get(titleKey(rec)) || [])].filter(
				i => Text.norm(existing[i].title) === Text.norm(rec.title) && existing[i].authorKey() === author,
			);
			const setAt = [...owners().filter(i => titleNumber(existing[i]) === null), ...named];
			let setIndex = setAt.length ? Math.min(...setAt) : -1;
			const atRange = index.get(rangeKey);
			if (setIndex < 0 && atRange !== undefined) setIndex = atRange;
			const setFound = setIndex >= 0;
			for (let n = lo; n <= hi; n++) {
				let i = owners().find(i => titleNumber(existing[i]) === n) ?? -1;
				if (i < 0) i = index.get(Text.key('series', author, series, String(n))) ?? -1;
				if (i >= 0 && i !== setIndex) {
					titles.push(i);
					continue;
				}
				// (a box set has a series)
				const title = new Book({
					title: Series.boxSetTitle(String(rec.series), n),
					authors: rec.authors,
					series: rec.series,
					number: String(n),
				});
				if (add(copy(title), false)) added++;
			}
			const set = new Book({
				title: rec.title,
				authors: rec.authors,
				series: rec.series,
				number: String(rec.number).trim(),
			});
			if (!setFound && add(copy(set), true)) setIndex = existing.length - 1;
			const found = setFound ? [...titles, setIndex] : titles;
			if (found.length) report.matched++;
			const before = found.map(i => JSON.stringify(existing[i]));
			for (const i of found) {
				for (const ed of editions) giveBoxEdition(i, ed, found);
				giveDates(existing[i], rec);
			}
			// every copy of the set's edition ends up with all it is known by
			for (const ed of editions) {
				const copies = holdersOf(ed);
				for (const [, x] of copies) for (const [, y] of copies) x.fillFrom(y);
				copies.forEach(([i]) => indexBook(i));
			}
			const changed = found.filter((i, j) => JSON.stringify(existing[i]) !== before[j]).length;
			if (added || changed || (!setFound && setIndex >= 0))
				report.boxSets.push({title: rec.title, authors: rec.authors, titles: titles.length, added});
			return found;
		};

		for (const original of incoming) {
			const counts = [report.added.length, report.excluded.length, report.notAdded.length];
			const rec = original.clone();
			nameCredits?.(rec);
			const compared = nameCredits ? rec.clone() : original;
			const record: (found: number[], boxSet: boolean) => void = (found, boxSet) =>
				report.matches.push({
					incoming: compared,
					books: found.map(i => existing[i]),
					added: report.added.slice(counts[0]),
					excluded: report.excluded.length > counts[1],
					notAdded: report.notAdded.length > counts[2],
					boxSet,
				});
			// an edition the exclusions keep out is left out, but its book still matches by its other editions,
			// its Hardcover id or its title; one whose every edition is kept out is never added
			const editionCount = rec.editions.length;
			rec.editions = rec.editions.filter(ed => !exclusions.coversEdition(ed));
			const allExcluded = editionCount > 0 && !rec.editions.length;
			if (rec.series) {
				const k = Series.norm(rec.series);
				if (k) {
					if (!canonical.has(k)) canonical.set(k, rec.series);
					rec.series = canonical.get(k);
				}
			}
			const range = rec.boxRange();
			const inSet = range && mergeBoxSet(rec, original, range);
			if (inSet) {
				record(inSet, true);
				continue;
			}

			const hit = rec.lookupKeys().find(k => index.has(k));
			if (hit !== undefined) {
				let match = index.get(hit) as number,
					book = existing[match];
				report.matched++;
				// A box set's edition is on each of its titles and on the set's own book, and its id finds the first
				// of them, which is seldom the set (sorted last): the book is the one with the incoming book's id or
				// title, else the set's own book.
				const byEdition = book.editions.find(x => x.idKeys().some(id => Text.key('ext', id) === hit));
				const holders = byEdition ? [...new Set([match, ...copiesOf(byEdition).map(([i]) => i)])] : [];
				if (holders.length > 1) {
					const ids = Object.entries(rec.external);
					const pick =
						holders.find(i => ids.some(([catalog, id]) => existing[i].idOn(catalog) === id)) ??
						holders.find(i => existing[i].hasTitle(rec.title, shared)) ??
						holders.find(i => existing[i].isCollection());
					if (pick !== undefined) {
						match = pick;
						book = existing[pick];
					}
				}
				// A book of another Hardcover book that finds a book by a box set's edition finds the book that is
				// that Hardcover book, when there is one: the set kept as its own book, or another of its titles.
				const [at, own] = matchingId(rec) || ['', ''];
				if (own && book.idOn(at) !== own) {
					const set = [...(byBookId.get(Text.key(at, own)) || [])]
						.sort((i, j) => i - j)
						.find(
							i =>
								i !== match &&
								existing[i].idOn(at) === own &&
								existing[i].editions.some(x => rec.editions.some(ed => x.sameAs(ed))),
						);
					if (set !== undefined) {
						match = set;
						book = existing[set];
					}
				}
				const isSet = book.isCollection();
				// A Hardcover book other than this one, found by a box set's edition, is the box set: reading it
				// was reading each of its titles, and so is reading a set kept as its own book.
				const boxSet = !!(own && book.idOn(at) && own !== book.idOn(at));
				const setEditions: Edition[] = [];
				const readers = new Set([match]);
				// an edition picked on Goodreads or Hardcover may be one picked at random, so it can be left out
				const withEditions = !opts.withEditions || opts.withEditions(original);
				for (const ed of rec.editions) {
					const own = book.editions;
					let target = own.find(x => x.sameAs(ed));
					if (!target && own.length === 1 && !own[0].conflictsWith(ed) && !copiesOf(own[0]).length)
						target = own[0];
					if (target) {
						const copies = copiesOf(target);
						if (boxSet || isSet) copies.forEach(([i]) => readers.add(i));
						if (boxSet && copies.length) setEditions.push(target);
						if (!withEditions) continue;
						for (const field of target.fillFrom(ed)) note(filledReport(report, field), book);
						for (const [i, copy] of copies) {
							copy.fillFrom(target);
							indexBook(i);
						}
					} else if (!withEditions) {
						continue;
					} else if (own.length) {
						book.editions = [...own, ed.clone()];
						note(report.editionsAdded, book);
					} else {
						// a book without editions just gains the ids it lacked, as before editions existed
						const first = new Edition();
						book.editions = [first];
						for (const field of first.fillFrom(ed)) note(filledReport(report, field), book);
					}
					indexBook(match);
				}
				// the book's own external ids it lacks (Hardcover's or Goodreads' book)
				for (const [catalog, id] of Object.entries(rec.external)) {
					if (book.idOn(catalog)) continue;
					book.external = {...book.external, [catalog]: id};
					note(filledReport(report, 'ext:' + catalog), book);
					indexBook(match);
				}
				for (const i of readers) giveDates(existing[i], rec);
				// the box set is kept as its own book beside its titles when they are numbers in a row of one
				// series, so it can be their collection ("1-3")
				const titles = [...readers].map(i => existing[i]),
					number = setEditions.length ? Merger.collectionNumber(titles) : null;
				if (number && (!rec.series || Series.norm(rec.series) === Series.norm(titles[0].series))) {
					const set = rec.clone();
					set.series = titles[0].series;
					set.number = number;
					set.editions = setEditions.map(ed => setEdition(ed, rec.title));
					if (exclusions.covers(set)) report.excluded.push(set);
					else if (opts.addable && !opts.addable(original)) report.notAdded.push(set);
					else {
						existing.push(set);
						addToReport(set);
						indexBook(existing.length - 1);
						report.boxSets.push({title: set.title, authors: set.authors, titles: titles.length, added: 0});
					}
				}
				record([match, ...[...readers].filter(i => i !== match)], false);
				continue;
			}
			if (exclusions.covers(rec) || allExcluded) report.excluded.push(rec);
			else if (opts.addable && !opts.addable(original)) report.notAdded.push(rec);
			else {
				existing.push(rec);
				addToReport(rec);
				indexBook(existing.length - 1);
			}
			record([], false);
		}
		return report;
	}

	/**
	 * Keep each box set in `books` both as its own book and as its titles (changes `books` in place, never
	 * changing a value it has): a set kept as one book (a series range, "1-3", and an id or ISBN) gains its
	 * titles the way an import of it would add them, and titles that share an edition, numbers in a row of one
	 * series, gain the set as its own book (named by the edition's description, else "Series, Books 1-3"),
	 * with the dates read they all have. Nothing `exclusions` covers is added.
	 * Returns merge()'s report, whose `added` are the titles and sets added.
	 */
	static boxSets(books: Book[], exclusions?: Exclusions): MergeReport {
		exclusions = exclusions || new Exclusions();
		const report = new Merger(books, exclusions).merge(books.filter(b => b.isCollection()));
		const done = new Set();
		// every edition by its ids and ISBN, in the books' order, so its copies are found without reading every book
		const byKey: Map<string, [Book, Edition][]> = new Map();
		const place: Map<Book, number> = new Map();
		const keep = (x: Book) => {
			place.set(x, place.size);
			for (const y of x.editions)
				for (const k of y.idAndIsbnKeys()) {
					const list = byKey.get(k);
					if (list) list.push([x, y]);
					else byKey.set(k, [[x, y]]);
				}
		};
		books.forEach(keep);
		for (const b of [...books]) {
			for (const ed of b.editions) {
				if (done.has(ed) || !ed.idKeys().length) continue;
				const copies = [...new Set(ed.idAndIsbnKeys().flatMap(k => byKey.get(k) || []))]
					.filter(([, y]) => y.sameAs(ed))
					.sort(
						([x, y], [z, w]) =>
							(place.get(x) as number) - (place.get(z) as number) ||
							x.editions.indexOf(y) - z.editions.indexOf(w),
					);
				copies.forEach(([, y]) => done.add(y));
				const holders = [...new Set(copies.map(([x]) => x))];
				const number = holders.some(x => x.isCollection()) ? null : Merger.collectionNumber(holders);
				if (!number) continue;
				const first = holders.find(x => x.number === number.split('-')[0]) || holders[0];
				const dates = holders.every(x => x.read.length)
					? first.read.filter(d => holders.every(x => x.read.includes(d)))
					: [];
				const set = new Book({
					title: ed.description || `${first.series}, Books ${number}`,
					authors: first.authors,
					series: first.series,
					number,
					read: dates,
					editions: [ed.clone()],
				});
				if (exclusions.covers(set)) {
					report.excluded.push(set);
					continue;
				}
				books.push(set);
				keep(set);
				report.added.push(set);
				report.boxSets.push({title: set.title, authors: set.authors, titles: holders.length, added: 0});
			}
		}
		return report;
	}

	/**
	 * "1-3" when `books` are titles 1, 2 and 3 of one series, by one first author; else null.
	 */
	static collectionNumber(books: Book[]): string | null {
		if (books.length < 2) return null;
		const series = Series.norm(books[0].series || ''),
			author = books[0].authorKey();
		const numbers = books
			.map(b =>
				series &&
				Series.norm(b.series || '') === series &&
				b.authorKey() === author &&
				/^\d+$/.test(String(b.number || '').trim())
					? Number(String(b.number).trim())
					: NaN,
			)
			.sort((x, y) => x - y);
		if (numbers.some((n, i) => Number.isNaN(n) || (i && n !== numbers[i - 1] + 1))) return null;
		return `${numbers[0]}-${numbers[numbers.length - 1]}`;
	}
}
