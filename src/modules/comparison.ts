// The catalog side by side with the books of another source (an Audible or Goodreads export, your Hardcover
// shelf): for each book there, whether it is new here, what an import would fill in, and where both have a
// value and the values differ. Applying it takes only what was picked: the books to import (as an import
// would, through Merger) and the values of the other source to put in place of this catalog's.
import {Text} from './text.js';
import {Series} from './series.js';
import {ExternalCatalog} from './external-catalog.js';
import {Book} from './book.js';
import {Merger} from './merger.js';
import type {Catalog} from './catalog.js';
import type {Phrase} from './text.js';
import type {Edition} from './edition.js';
import type {MergeOptions, MergeReport} from './merger.js';

export type BookField = 't' | 'a' | 's' | 'sn' | 'r';
/** 't' is the title an edition was released under */
export type EditionField = 't' | 'n' | 'p' | 'd' | 'len';

/**
 * How differences() compares a book: `allDates` (an import adds every date read), `gaps` (a value the catalog
 * lacks is a difference too), `editionTitles` (the other source's titles are its editions', so a title the
 * book lacks may be the one an edition of it was released under) and `shared` (Book.sharedEditionTest() of
 * the catalog's books: a box set's edition has the set's title, not its titles').
 */
export type DifferenceOptions = {
	allDates?: boolean;
	gaps?: boolean;
	editionTitles?: boolean;
	shared?: (ed: Edition) => boolean;
};

/** A value both have, or only the other source has where an import doesn't fill it in, that differs. */
export interface Difference {
	/** what picks it: "<incoming place>:<field>" and, for an edition's value, ":<edition place>" */
	key: string;
	field: BookField | EditionField;
	label: string;
	/** the book's place in the catalog's books */
	book: number;
	/** the edition's place in the book's editions, for an edition's value */
	edition: number | null;
	/** this catalog's value as text ('' when it has none) */
	here: string;
	/** the other source's, as text */
	there: string;
	/** the other source's value, as the book or edition keeps it */
	value: string | string[] | number;
	/** external ids of the contributors in the replacement value */
	creditIds?: Record<string, Record<string, string>>;
}

/** A series renamed by applying a comparison: its name was `from`, and is `to`. */
export type SeriesRename = {from: string; to: string};

/** One book of the other source, beside what it is in this catalog. */
export interface ComparedBook {
	/** its place among the incoming books */
	at: number;
	theirs: Book;
	/** new here, has more to give, the same, or can't be added */
	kind: 'new' | 'gains' | 'same' | 'excluded' | 'notAdded';
	/** this catalog's books it is (as they are now) */
	books: Book[];
	/** what importing it adds (a box set's titles, a new book) */
	added: Book[];
	/** what importing it fills in on the books it is, besides their editions */
	gains: Phrase[];
	/** what its edition fills in on theirs, or the edition it adds */
	editionGains: Phrase[];
	differences: Difference[];
	boxSet: boolean;
}

export interface ComparisonResult {
	/** one for each incoming book, in order */
	books: ComparedBook[];
	/** this catalog's books that none of the incoming books are */
	onlyHere: Book[];
	/** a copy of the catalog with every incoming book imported */
	merged: Catalog;
	/** what that import did */
	report: MergeReport;
}

const BOOK_FIELDS: [BookField, string][] = [
	['t', 'Title'],
	['a', 'Authors'],
	['s', 'Series'],
	['sn', 'Number in series'],
	['r', 'Dates listened'],
];
const EDITION_FIELDS: [EditionField, string][] = [
	['n', 'Narrators'],
	['p', 'Publisher'],
	['d', 'Released'],
	['len', 'Length'],
];
/** what an edition's key is called in what an import fills in */
const EDITION_LABELS: Record<string, string> = {
	isbn: 'ISBN',
	n: 'narrators',
	p: 'publisher',
	d: 'release date',
	len: 'length',
	t: 'title',
	desc: 'description',
	img: 'cover',
};

/** Compares the catalog with another source's books, and takes what was picked from them. */
export class Comparison {
	/**
	 * How the catalog and `incoming` compare: each incoming book's place here and what importing it would
	 * do (as catalog.merge would, with `opts`), and the values both have that differ. The catalog is not changed.
	 */
	static compare(catalog: Catalog, incoming: Book[], opts?: MergeOptions): ComparisonResult {
		const merged = catalog.clone();
		const report = Merger.into(merged, incoming, opts);
		const mine = catalog.books,
			count = mine.length;
		const places: Map<Book, number> = new Map(merged.books.map((b, i) => [b, i]));
		const seen = new Set();
		const spellings = Comparison.seriesSpellings(mine);
		const shared = Book.sharedEditionTest(mine);
		const books = report.matches.map((m, at) => {
			const found = m.books.map(b => places.get(b) as number).filter(i => i < count);
			found.forEach(i => seen.add(i));
			const gained = found.map(i =>
				Comparison.gains(mine[i], merged.books[i], found.length > 1 ? merged.books[i].title : ''),
			);
			const gains = gained.flatMap(g => g.book),
				editionGains = gained.flatMap(g => g.editions);
			const differences =
				m.boxSet || !found.length
					? []
					: Comparison.differences(at, found[0], mine[found[0]], m.incoming, spellings, {
							allDates: !!(opts && opts.allDates),
							editionTitles: !!(opts && opts.editionTitles),
							shared,
						});
			const kind: ComparedBook['kind'] =
				m.excluded && !found.length
					? 'excluded'
					: m.notAdded && !found.length
						? 'notAdded'
						: !found.length
							? 'new'
							: gains.length || editionGains.length || m.added.length
								? 'gains'
								: 'same';
			return {
				at,
				theirs: m.incoming,
				kind,
				books: found.map(i => mine[i]),
				added: m.added,
				gains,
				editionGains,
				differences,
				boxSet: m.boxSet,
			};
		});
		return {books, onlyHere: mine.filter((b, i) => !seen.has(i)), merged, report};
	}

	/**
	 * What book `after` (book `before` once imported into) gained, as short lines: the book's ("listened
	 * 2024-03-01", "Hardcover id") and its editions' ("narrators", "another edition (...)"). `title` names
	 * the book, when the lines are about several.
	 */
	static gains(before: Book, after: Book, title: string): {book: Phrase[]; editions: Phrase[]} {
		const P = Text.phrase;
		const lines: Phrase[] = [];
		const editions: Phrase[] = [];
		const dates = after.read.filter(d => !before.read.includes(d));
		if (dates.length) lines.push(P('listened {dates}', {dates: dates.join(', ')}));
		else if (after.hasListened && !before.hasListened) lines.push(P('marked as listened'));
		for (const [key] of Object.entries(after.external))
			if (!before.idOn(key)) lines.push(P('{catalog} id', {catalog: ExternalCatalog.name(key)}));
		after.editions.forEach((ed, i) => {
			const was = before.editions[i];
			if (!was) {
				const details = ed.format() || P('no details');
				editions.push(
					P(before.editions.length ? 'another edition ({details})' : 'an edition ({details})', {details}),
				);
				return;
			}
			const filled = Comparison.editionGains(was, ed);
			const list = Text.joinPhrases(filled, ', ');
			if (filled.length)
				editions.push(before.editions.length > 1 ? P('edition {n}: {filled}', {n: i + 1, filled: list}) : list);
		});
		const named: (list: Phrase[]) => Phrase[] = list =>
			title ? list.map(gain => P('{title}: {gain}', {title, gain})) : list;
		return {book: named(lines), editions: named(editions)};
	}

	/**
	 * What edition `was` gained to become `ed`, as short lines: "Hardcover id", "narrators".
	 */
	static editionGains(was: Edition, ed: Edition): Phrase[] {
		const filled: Phrase[] = [];
		for (const [key] of ed.externalList())
			if (!was.idOn(key)) filled.push(Text.phrase('{catalog} id', {catalog: ExternalCatalog.name(key)}));
		for (const k of Object.keys(EDITION_LABELS) as (keyof typeof EDITION_LABELS)[]) {
			if (was.value(k) === undefined && ed.value(k) !== undefined) filled.push(Text.phrase(EDITION_LABELS[k]));
		}
		return filled;
	}

	/**
	 * The series' names in `books` by Series.norm, as first spelled: an incoming series takes the spelling in use.
	 */
	static seriesSpellings(books: Book[]): Map<string, string> {
		const out: Map<string, string> = new Map();
		for (const b of books) {
			// a name with an empty key ("Series", "!!!") is no spelling of any other
			const k = b.series ? Series.norm(b.series) : '';
			if (b.series && k && !out.has(k)) out.set(k, b.series);
		}
		return out;
	}

	/**
	 * Where `theirs` (incoming book `at`) and `book` (the catalog's book at `place`) differ: the title (one
	 * that is any of the book's titles, Book.hasTitle(), is no difference), authors, series and number, and
	 * the narrators, publisher, release date and length of an edition they both have (as merge pairs them),
	 * and the dates read when the other source has some the book lacks (unless `allDates`, as importing then
	 * adds them). Only a value the other source has counts; an edition's value this catalog lacks (or the
	 * dates read of a book without any) is no difference, as importing fills it in, but a series is not; with
	 * `gaps` they are differences too (`here` is ''). With `editionTitles`, a title the book lacks is also
	 * offered as the title of the edition it found the book by (one with the same id, not a box set's):
	 * "Released as", beside renaming the book.
	 */
	static differences(
		at: number,
		place: number,
		book: Book,
		theirs: Book,
		spellings: Map<string, string>,
		options: DifferenceOptions = {},
	): Difference[] {
		const {allDates = false, gaps = false, editionTitles = false, shared = () => false} = options;
		const out: Difference[] = [];
		const add: (
			field: BookField | EditionField,
			label: string,
			edition: number | null,
			here: string,
			there: string,
			value: string | string[] | number,
			creditIds?: Record<string, Record<string, string>>,
		) => void = (field, label, edition, here, there, value, creditIds) =>
			out.push({
				key: `${at}:${field}${edition === null ? '' : ':' + edition}`,
				field,
				label,
				book: place,
				edition,
				here,
				there,
				value,
				...(creditIds && Object.keys(creditIds).length ? {creditIds} : {}),
			});
		const theirSeries = theirs.series ? spellings.get(Series.norm(theirs.series)) || theirs.series : undefined;
		// Audible's long form of a title ("A Crown of Embers 5: A Spark of Dawn") is the same title, as imports
		// read it, and so is one with a subtitle, or the title an edition of it was released under
		const sameTitle = !Text.norm(theirs.title) || book.hasTitle(theirs.title, shared);
		for (const [field, label] of BOOK_FIELDS) {
			if (field === 't' && !sameTitle) add(field, label, null, book.title, theirs.title, theirs.title);
			if (
				field === 'a' &&
				theirs.authors.length &&
				theirs.authors.map(Text.norm).join('|') !== book.authors.map(Text.norm).join('|')
			) {
				add(
					field,
					label,
					null,
					Text.namesText(book.authors),
					Text.namesText(theirs.authors),
					[...theirs.authors],
					theirs.authorExternal,
				);
			}
			if (field === 's' && theirSeries && Series.norm(book.series || '') !== Series.norm(theirSeries))
				add(field, label, null, book.series || '', theirSeries, theirSeries);
			if (field === 'sn' && theirs.number && String(book.number || '').trim() !== theirs.number.trim())
				add(field, label, null, book.number || '', theirs.number, theirs.number);
			// a book without dates read gains them on importing
			if (
				field === 'r' &&
				(gaps || (!allDates && book.read.length)) &&
				theirs.read.some(d => !book.hasReadDate(d))
			) {
				add(field, label, null, book.read.join(', '), theirs.read.join(', '), [...theirs.read]);
			}
		}
		for (const ed of theirs.editions) {
			let i = book.editions.findIndex(x => x.sameAs(ed));
			if (i < 0 && book.editions.length === 1 && !book.editions[0].conflictsWith(ed)) i = 0;
			if (i < 0) continue;
			const mine = book.editions[i];
			if (
				editionTitles &&
				!sameTitle &&
				mine.sameAs(ed) &&
				(book.isCollection() || !shared(mine)) &&
				Text.norm(mine.title || '') !== Text.norm(theirs.title)
			)
				add('t', 'Released as', i, mine.title || '', theirs.title, theirs.title);
			for (const [field, label] of EDITION_FIELDS) {
				const v = Comparison.editionValue(mine, field),
					w = Comparison.editionValue(ed, field);
				if (w === null || (v === null && !gaps) || (v && v.text === w.text)) continue;
				const ids = field === 'n' ? ed.narratorExternal : field === 'p' ? ed.publisherExternal : undefined;
				if (v === null) {
					add(field, label, i, '', w.text, w.value, ids);
					continue;
				}
				if (field === 'len' && Math.abs((v.value as number) - (w.value as number)) <= 1) continue; // rounding
				if (field !== 'len' && field !== 'd' && Text.norm(v.text) === Text.norm(w.text)) continue;
				add(field, label, i, v.text, w.text, w.value, ids);
			}
		}
		return out;
	}

	/**
	 * An edition's value of `field`, as text and as kept; null when it has none.
	 */
	static editionValue(ed: Edition, field: EditionField): {text: string; value: string | string[] | number} | null {
		if (field === 'n' || field === 'p') {
			const names = field === 'n' ? ed.narrators : ed.publishers;
			return names.length ? {text: Text.namesText(names), value: [...names]} : null;
		}
		if (field === 'len')
			return typeof ed.minutes === 'number' && Number.isInteger(ed.minutes)
				? {text: Text.formatLength(ed.minutes), value: ed.minutes}
				: null;
		return ed.released ? {text: ed.released, value: ed.released} : null;
	}

	/**
	 * Take into `catalog` (changed in place) what was picked of comparing it with `incoming` (compare(),
	 * with the same `opts`): the incoming books whose places are in `take` are imported (the editions of
	 * those that find a book here only when their places are in `editions`, when it is given), and the
	 * differences whose keys are in `patch` get the other source's value. A difference is looked for again
	 * in the catalog as it is now, so one that no longer differs is left alone. A series picked that renames
	 * the series (seriesRenames) is renamed on all its books, keeping its id and info. Returns the import's
	 * report, how many values were changed and the series renamed (from, to).
	 */
	static apply(
		catalog: Catalog,
		incoming: Book[],
		picks: {take: Set<number>; patch: Set<string>; editions?: Set<number>},
		opts?: MergeOptions,
	): {report: MergeReport; patched: number; renamed: SeriesRename[]} {
		const compared = Comparison.compare(catalog, incoming, opts).books;
		const differences = compared.flatMap(b => b.differences).filter(d => picks.patch.has(d.key));
		// worked out before the import, whose new books may be in the series by its new name
		const renames = Comparison.seriesRenames(catalog, compared);
		const editions = picks.editions;
		const withEditions = editions ? (b: Book) => editions.has(incoming.indexOf(b)) : undefined;
		const report = Merger.into(
			catalog,
			incoming.filter((b, i) => picks.take.has(i)),
			{...opts, withEditions},
		);
		const renamed = Comparison.patchAll(catalog, differences, renames);
		return {report, patched: differences.length, renamed};
	}

	/**
	 * The series a picked series value renames, from this catalog's name to the other source's: those whose
	 * books the other source puts in one series only, by another name that no series here has. Otherwise
	 * (some of its books are in another series there, or the name is that of a series here) the value
	 * moves only its own book.
	 * @param compared of one or more comparisons with the catalog as it is
	 * @returns the series' name here to its name there
	 */
	static seriesRenames(catalog: Catalog, compared: ComparedBook[]): Map<string, string> {
		const names = catalog.namesOf('series');
		/** null: its books are in several series there */
		const there: Map<string, string | null> = new Map();
		for (const c of compared) {
			const theirs = c.theirs.series;
			if (!theirs) continue;
			for (const b of c.books) {
				if (!b.series) continue;
				const was = there.get(b.series);
				if (was === undefined) there.set(b.series, theirs);
				else if (was !== null && Series.norm(was) !== Series.norm(theirs)) there.set(b.series, null);
			}
		}
		const out: Map<string, string> = new Map();
		for (const [name, theirs] of there)
			if (theirs !== null && ![...names].some(n => Series.norm(n) === Series.norm(theirs))) out.set(name, theirs);
		return out;
	}

	/**
	 * Put the differences' values in place of the catalog's: a series value that renames the series
	 * (`renames`, seriesRenames) renames it on all its books, keeping its id and info; the others are patched
	 * on their own book. Returns the series renamed.
	 * @param catalog changed in place
	 */
	static patchAll(catalog: Catalog, differences: Difference[], renames: Map<string, string>): SeriesRename[] {
		const renamed: SeriesRename[] = [];
		for (const d of differences) {
			if (d.field !== 's' || !renames.has(d.here) || typeof d.value !== 'string') continue;
			if (!renamed.some(r => r.from === d.here)) renamed.push({from: d.here, to: d.value});
		}
		// the catalog's own books keep their places, as an import only adds books after them
		for (const d of differences)
			if (!(d.field === 's' && renamed.some(r => r.from === d.here))) Comparison.patch(catalog.books, d);
		for (const {from, to} of renamed) catalog.renameEntry('series', from, to);
		return renamed;
	}

	/**
	 * Put a difference's value in place of the book's (or its edition's, and of each copy of that edition
	 * on a box set's other titles).
	 */
	static patch(books: Book[], d: Difference) {
		const book = books[d.book];
		if (d.edition === null) {
			const v = d.value;
			if (d.field === 't' && typeof v === 'string') book.useTitle(v, Book.sharedEditionTest(books));
			if (d.field === 'a' && Array.isArray(v)) {
				book.authors = [...v];
				book.authorExternal = Book.copyCreditIds(d.creditIds);
			}
			if (d.field === 's' && typeof v === 'string') book.series = v;
			if (d.field === 'sn' && typeof v === 'string') book.number = v;
			if (d.field === 'r' && Array.isArray(v)) {
				book.read = [...v];
				if (book.read.length) book.setListened(true);
			}
			return;
		}
		const ed = book.editions[d.edition];
		const copies = books.flatMap(b => b.editions.filter(x => x !== ed && x.sameAs(ed)));
		// the book renamed to the title an edition was released under: the edition has the book's title again
		const value =
			d.field === 't' && typeof d.value === 'string' && Text.norm(d.value) === Text.norm(book.title)
				? undefined
				: d.value;
		for (const x of [ed, ...copies]) {
			x.set(d.field, Array.isArray(value) ? [...value] : value);
			if (d.field === 'n') x.narratorExternal = Book.copyCreditIds(d.creditIds);
			if (d.field === 'p') x.publisherExternal = Book.copyCreditIds(d.creditIds);
		}
	}

	/**
	 * Whether a book is in a part of the catalog: the series `name` (spelled any way Series.norm takes as
	 * the same), or by the author `name` (one of its authors, ignoring case and accents).
	 */
	static scope(kind: 'series' | 'author', name: string): (book: Book) => boolean {
		if (kind === 'series') {
			const series = Series.norm(name);
			return book => Boolean(book.series) && Series.norm(book.series as string) === series;
		}
		const author = Text.norm(name);
		return book => book.authors.some(a => Text.norm(a) === author);
	}

	/**
	 * The book as one line: "Title — Author  [Series #2]".
	 */
	static bookLine(b: Book): string {
		const series = b.series ? `  [${b.series}${b.number ? ' #' + b.number : ''}]` : '';
		return `${b.title} — ${Text.namesText(b.authors)}${series}`;
	}
}
