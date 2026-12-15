// A title in the catalog: its authors, series and number in it, genres, the dates you read it, its ids
// in external catalogs (Hardcover's and Goodreads' book, which every edition of it is an edition of) and
// its editions. Its keys determine which records imports match to the same book.
import {Text, PhraseError} from './text.js';
import {Edition} from './edition.js';
import {Series} from './series.js';
import {ExternalCatalog} from './external-catalog.js';
import {Cover} from './cover.js';
import type {Unchecked, StoredField} from './text.js';

/** What a new Book is made of; all but the title and authors is optional. */
export interface BookInit {
	title?: string;
	authors?: string[];
	/** external contributor ids carried while an import is matched; saved on contributor info after merge */
	authorExternal?: Record<string, Record<string, string>>;
	/** the series' name */
	series?: string;
	/** number in the series, as text: "3", "2.5", or a box set's range "4-6" */
	number?: string;
	genres?: string[];
	/** where its story takes place: the names of its places (a world, or a place in one) */
	places?: string[];
	/** dates listened, oldest first: "2024-03-15", "2024-03" or "2024" */
	read?: string[];
	/** whether the book has been listened to when there are no dates */
	listened?: boolean;
	/** whether you are listening to it now, and how far you have come; none: you aren't */
	reading?: Reading;
	/** its ids by external catalog: {"hardcover": "77", "goodreads": "1234"} */
	external?: Record<string, string>;
	/** web addresses of other pages about it (its publisher's page, say), in the order typed */
	links?: string[];
	/** a custom cover image used before catalog covers */
	coverUrl?: string;
	editions?: Edition[];
	/** the id it is stored under in this browser, which never changes (see CatalogRecords) */
	id?: string;
}

/**
 * A book you are listening to now: since when, and where in it you are. Either may be unknown, not both.
 */
export interface Reading {
	/** the date you started: "2024-03-15", "2024-03" or "2024" */
	since?: string;
	/** where you are in it, in seconds from its start (Text.parseTimecode) */
	at?: number;
}

/**
 * Which book's value Book.merge() keeps, as an index into the books merged; by default the first that has one.
 * For `external`, the picked book's ids come first, and the others add the catalogs it has no id in.
 */
export type Picks = {title?: number; authors?: number; series?: number; external?: number; joinEditions?: boolean};

const TRAILING_BOOK_N = new RegExp(',?\\s*' + Text.WORD_START + 'book\\s*\\d+\\s*$', 'iu');
// A part after a colon that says the book holds several ("Books 1-3", "The Complete Trilogy"), so it is no
// mere subtitle: a title without it would be the first book's, or the series'.
const SEVERAL = new RegExp(
	Text.WORD_START + '(?:books|volumes|vols|collection|box(?:ed)?[\\s-]*set|omnibus|trilogy|series|complete|\\d)',
	'iu',
);
// The stored keys that hold a text that may be missing, and the field each is kept in (a title is always there).
const TEXT_FIELDS: Record<string, 'series' | 'number'> = {s: 'series', sn: 'number'};

// How each stored key is read onto a book's field (Text.setStored).
const BOOK_FIELDS: Record<string, StoredField<Book>> = {
	uid: [Text.nonEmpty, (b, v) => (b.id = v)],
	t: [Text.nonEmpty, (b, v) => (b.title = v ?? '')],
	a: [Text.isNameList, (b, v) => (b.authors = v ? [...v] : [])],
	s: [Text.nonEmpty, (b, v) => (b.series = v)],
	sn: [Text.nonEmpty, (b, v) => (b.number = v)],
	g: [v => Array.isArray(v) && v.every(Text.nonEmpty), (b, v) => (b.genres = v ? [...v] : [])],
	pl: [Text.isNameList, (b, v) => (b.places = v ? [...v] : [])],
	r: [
		v => Array.isArray(v) && v.length > 0 && v.every(d => typeof d === 'string'),
		(b, v) => (b.read = v ? [...v] : []),
	],
	ls: [v => typeof v === 'boolean', (b, v) => (b.listened = v)],
	cr: [v => Book.isReading(v), (b, v) => (b.reading = v ? Book.readingCopy(v as Reading) : undefined)],
	ext: [ExternalCatalog.isIds, (b, v) => (b.external = v ? {...v} : {})],
	links: [Text.isNameList, (b, v) => (b.links = v ? [...v] : [])],
	coverUrl: [Cover.isUrl, (b, v) => (b.coverUrl = v)],
	e: [
		v => Array.isArray(v) && v.length > 0 && v.every(Text.isObject),
		(b, v) => (b.editions = v ? v.map(Edition.fromJSON) : []),
	],
};

/** A title in the catalog. */
export class Book {
	/**
	 * The editions of a stored book that are objects.
	 */
	static storedEditions(rec: Unchecked): Record<string, any>[] {
		return rec && Array.isArray(rec.e) ? rec.e.filter(Text.isObject) : [];
	}

	/** the keys of a stored book, in order */
	static KEYS = ['t', 'a', 's', 'sn', 'g', 'pl', 'r', 'ls', 'cr', 'ext', 'links', 'coverUrl', 'e'];
	// The key a backup keeps the book's id under, before the others. It is not one of KEYS, as it says which
	// record the book is, not what the book is: text() and the comparisons built on it leave it out.
	static ID_KEY = 'uid';

	/** the id it is stored under (CatalogRecords gives one to a book that has none) */
	id: string | undefined;
	title: string;
	authors: string[];
	authorExternal: Record<string, Record<string, string>>;
	series: string | undefined;
	number: string | undefined;
	genres: string[];
	/** where its story takes place: its places' names (a place in a world implies the world, Catalog.placeAncestors) */
	places: string[];
	/** dates listened */
	read: string[];
	/** explicit listening history for an undated book, when it differs from the legacy default */
	listened: boolean | undefined;
	/** whether you are listening to it now (again, when it has dates listened), and where in it you are */
	reading: Reading | undefined;
	/** its ids by external catalog */
	external: Record<string, string>;
	/** web addresses of other pages about it, which name nothing imports match by */
	links: string[];
	coverUrl: string | undefined;
	editions: Edition[];
	/** what the stored book holds that is not a book's value (the Check reports it) */
	extra: Record<string, unknown>;

	constructor({
		title = '',
		authors = [],
		authorExternal = {},
		series,
		number,
		genres = [],
		places = [],
		read = [],
		listened,
		reading,
		external = {},
		links = [],
		coverUrl,
		editions = [],
		id,
	}: BookInit = {}) {
		this.id = id;
		this.title = title;
		this.authors = [...authors];
		this.authorExternal = Book.copyCreditIds(authorExternal);
		this.series = series;
		this.number = number;
		this.genres = [...genres];
		this.places = [...places];
		this.read = [...read];
		this.listened = listened;
		this.reading = reading && Book.readingCopy(reading);
		this.external = {...external};
		this.links = [...links];
		this.coverUrl = coverUrl;
		this.editions = [...editions];
		this.extra = {};
	}

	/**
	 * A book from the way it is stored. A value that is not what its key holds, and a key a book has not, is
	 * kept aside as it is and written back by toJSON(), so the Check still reports it. Throws when it is
	 * not an object.
	 */
	static fromJSON(json: Unchecked): Book {
		if (!Text.isObject(json)) throw new PhraseError('a book is not an object');
		const book = new Book();
		for (const [k, v] of Object.entries(json)) book.set(k, v);
		return book;
	}

	/**
	 * A book made of what another catalog or an export holds, in the stored form, tidied the way the catalog
	 * keeps it (tidyJSON()).
	 */
	static fromRecord(rec: Unchecked): Book {
		return Book.fromJSON(Book.tidyJSON(rec));
	}

	/**
	 * Set the value of one of the stored book's keys (as fromJSON() reads it).
	 */
	set(key: string, v: unknown) {
		Text.setStored(this, BOOK_FIELDS, key, v);
	}

	/**
	 * The value one of the stored book's keys has, as toJSON() writes it; undefined when it has none.
	 */
	value(key: string): unknown {
		let v: unknown;
		if (key === Book.ID_KEY) v = this.id;
		else if (key === 't') v = this.title || undefined;
		else if (key === 'a') v = this.authors.length ? [...this.authors] : undefined;
		else if (key === 'g') v = this.genres.length ? [...this.genres] : undefined;
		else if (key === 'pl') v = this.places.length ? [...this.places] : undefined;
		else if (key === 'r') v = this.read.length ? [...this.read] : undefined;
		else if (key === 'ls') v = this.listened;
		else if (key === 'cr') v = this.reading && Book.readingCopy(this.reading);
		else if (key === 'ext') v = ExternalCatalog.order(this.external) || undefined;
		else if (key === 'links') v = this.links.length ? [...this.links] : undefined;
		else if (key === 'coverUrl') v = this.coverUrl;
		else if (key === 'e') v = this.editions.length ? this.editions.map(ed => ed.toJSON()) : undefined;
		else if (Object.hasOwn(TEXT_FIELDS, key)) v = this[TEXT_FIELDS[key]];
		return v === undefined ? this.extra[key] : v;
	}

	/** @returns the book as it is stored, its keys in the usual order */
	toJSON(): Record<string, unknown> {
		return Text.storedJSON([Book.ID_KEY, ...Book.KEYS], k => this.value(k), this.extra);
	}

	/** @returns a copy, sharing nothing with this one */
	clone(): Book {
		const copy = Book.fromJSON(JSON.parse(JSON.stringify(this)));
		copy.authorExternal = Book.copyCreditIds(this.authorExternal);
		copy.editions = this.editions.map(ed => ed.clone());
		return copy;
	}

	static copyCreditIds(ids: Record<string, Record<string, string>> = {}): Record<string, Record<string, string>> {
		return Object.fromEntries(Object.entries(ids).map(([name, values]) => [name, {...values}]));
	}

	/**
	 * The book as text that ignores the order of its dates read, and anything that is not a book's or an
	 * edition's value, for "did it change?".
	 */
	text(): string {
		const j = this.toJSON();
		const edition: (ed: unknown) => unknown = ed =>
			Text.isObject(ed) ? Edition.KEYS.filter(k => ed[k] !== undefined).map(k => [k, ed[k]]) : ed;
		return JSON.stringify(
			Book.KEYS.filter(k => j[k] !== undefined).map(k =>
				k === 'e' && Array.isArray(j.e)
					? [k, j.e.map(edition)]
					: k === 'r' && Array.isArray(j.r)
						? [k, [...j.r].sort()]
						: [k, j[k]],
			),
		);
	}

	/**
	 * Put its editions in order of release, earliest first (a release known only by its year or month before
	 * the dated ones in it), and those without a release date last; editions that tie keep their order.
	 */
	sortEditions() {
		// '~' sorts after every date, so the undated go last; sort() is stable, so ties keep their order
		const keyed = this.editions.map(ed => ({ed, date: Text.parseDate(ed.released) || '~'}));
		keyed.sort((x, y) => (x.date < y.date ? -1 : x.date > y.date ? 1 : 0));
		this.editions = keyed.map(k => k.ed);
	}

	// ------------------------------------------------------------------ its editions, changed
	/**
	 * Make the editions at `places` one (Edition.join: the first, filled in from the others), at the first's
	 * place. Throws when they disagree on an id (Edition.joinable), as two ASINs on one site are two editions.
	 * @returns the joined edition
	 */
	mergeEditions(places: number[]): Edition {
		const picked = [...new Set(places)].sort((a, b) => a - b).map(at => this.editionAt(at));
		if (!Edition.joinable(picked))
			throw new PhraseError('These editions have different ids, so they are not one edition.');
		const joined = Edition.join(picked);
		const first = picked[0];
		this.editions = this.editions
			.filter(ed => ed === first || !picked.includes(ed))
			.map(ed => (ed === first ? joined : ed));
		return joined;
	}

	/**
	 * Split the edition at `at` in two: the fields named in `move` (keys of Edition.fields(), such as
	 * 'ext:audible.com', 'isbn' or 'n') go to a new edition after it, and those in `copy` are on both.
	 * Throws when either would be left with nothing that names an edition.
	 * @returns the new edition
	 */
	splitEdition(at: number, move: string[], copy: string[] = []): Edition {
		const ed = this.editionAt(at);
		const fields = ed.fields();
		const kept: Record<string, string> = {},
			moved: Record<string, string> = {};
		for (const [k, v] of Object.entries(fields)) {
			if (move.includes(k)) moved[k] = v;
			else kept[k] = v;
			if (copy.includes(k)) moved[k] = kept[k] = v;
		}
		const [left] = Edition.fromFields(kept, ed.publishers).editions,
			[right] = Edition.fromFields(moved, ed.publishers).editions;
		if (!left || !right)
			throw new PhraseError('Each edition needs something of its own, such as an id or a narrator.');
		// the edition keeps its stored id, and the new one is stored as a new edition
		if (ed.id !== undefined) left.id = ed.id;
		this.editions = [...this.editions.slice(0, at), left, right, ...this.editions.slice(at + 1)];
		return right;
	}

	/**
	 * Take the edition at `at` off the book.
	 * @returns the edition taken off
	 */
	removeEdition(at: number): Edition {
		const ed = this.editionAt(at);
		this.editions = this.editions.filter(x => x !== ed);
		return ed;
	}

	/** The edition at `at`; throws when there is none. */
	editionAt(at: number): Edition {
		const ed = this.editions[at];
		if (!ed) throw new PhraseError('{title} has no edition {n}', {title: this.title, n: at + 1});
		return ed;
	}

	// ------------------------------------------------------------------ what it is
	/**
	 * Its own id in an external catalog ("hardcover"), or null; its editions have ids of their own.
	 */
	idOn(catalog: string): string | null {
		return ExternalCatalog.idIn(this.external, catalog);
	}

	/**
	 * Its editions' ids of one family (ExternalCatalog.family): 'asin' (of every site), 'goodreads' or 'hardcover'.
	 */
	ids(family: string): string[] {
		return [...new Set(this.editions.flatMap(ed => ed.ids(family)))];
	}

	/** @returns the ISBNs of all its editions, without repeats */
	isbns(): string[] {
		return [...new Set(this.editions.flatMap(ed => ed.isbns()))];
	}

	/** @returns the narrators of its editions, without repeats, e.g. ["Ann Vale", "R. T. Hale"] */
	narrators(): string[] {
		return [...new Set(this.editions.flatMap(ed => ed.narrators))];
	}

	/** @returns the first author, as matching compares them (firstAuthor()) */
	authorKey(): string {
		return Book.firstAuthor(this.authors);
	}

	/** Whether it is a collection of several titles of its series (a box set): its number is a range. */
	isCollection() {
		return !!(this.series && Series.range(this.number));
	}

	/**
	 * [first, last] of a box set's series range ("1-3" -> [1, 3]), or null for a single title or no series.
	 */
	boxRange(): [number, number] | null {
		const range = this.series ? Series.wholeRange(this.number) : null;
		return range && range[1] - range[0] < Series.BOX_MAX ? range : null;
	}

	/** Whether this collection covers an individual title in the same series. */
	containsTitle(book: Book): boolean {
		if (!this.series || !book.series || this.authorKey() !== book.authorKey()) return false;
		if (Series.norm(this.series) !== Series.norm(book.series)) return false;
		const range = Series.range(this.number);
		const number = Series.bounds(book.number);
		return !!(range && number && number[0] === number[1] && number[0] >= range[0] && number[0] <= range[1]);
	}

	// ------------------------------------------------------------------ reading it now
	/**
	 * Whether a stored value is what a book's `cr` holds: an object with a start date (`since`, as
	 * Text.parseDate() writes it) or a place in the book (`at`, whole seconds), or both, and nothing else.
	 */
	static isReading(v: unknown): boolean {
		if (!Text.isObject(v)) return false;
		const keys = Object.keys(v);
		if (!keys.length || keys.some(k => k !== 'since' && k !== 'at')) return false;
		if ('since' in v && !(typeof v.since === 'string' && Text.parseDate(v.since) === v.since)) return false;
		if ('at' in v && !(Number.isInteger(v.at) && (v.at as number) >= 0)) return false;
		return true;
	}

	/** @returns a copy of a Reading with only the values it has, in the stored order */
	static readingCopy(r: Reading): Reading {
		const out: Reading = {};
		if (r.since !== undefined) out.since = r.since;
		if (r.at !== undefined) out.at = r.at;
		return out;
	}

	/**
	 * A book's length in minutes from its editions' lengths: known only when its editions with a length all have
	 * the same one (two narrations of different lengths would each give another answer); else null.
	 * @param minutes its editions' lengths, undefined where an edition has none
	 */
	static oneLength(minutes: (number | undefined)[]): number | null {
		const lengths = [...new Set(minutes.filter(m => m !== undefined && m > 0))];
		return lengths.length === 1 ? (lengths[0] as number) : null;
	}

	/** Its length in minutes, when its editions agree on one (Book.oneLength); else null. */
	oneLength(): number | null {
		return Book.oneLength(this.editions.map(ed => ed.minutes));
	}

	/**
	 * How far into the book you are, from 0 to 1, by its length (oneLength()); null when that isn't known.
	 */
	progress(): number | null {
		const at = this.reading?.at;
		const length = this.oneLength();
		if (at === undefined || length === null) return null;
		return Math.min(1, at / (length * 60));
	}

	/** Legacy undated books were listened to unless they were in progress on their first listen. */
	static hasListened(book: Pick<BookInit, 'read' | 'reading' | 'listened'>): boolean {
		return !!book.read?.length || (book.listened ?? !book.reading);
	}

	/** Whether you have finished the book at least once. */
	get hasListened(): boolean {
		return Book.hasListened(this);
	}

	/** Record the listening history after updating dates and current progress. */
	setListened(listened: boolean) {
		// Dates establish a listen on their own. Keep undated history explicit across start and stop.
		if (this.read.length || (listened && !this.reading)) this.listened = undefined;
		else if (this.hasListened !== listened) this.listened = listened;
	}

	/** Whether you are listening to it now and have yet to finish it once. */
	firstReading(): boolean {
		return !!this.reading && !this.hasListened;
	}

	/**
	 * Whether it has the date read `date`: the same date, or a less exact one it falls in ("2024-03" has
	 * "2024-03-15"), or a more exact one in it ("2024-03-15" has "2024-03").
	 */
	hasReadDate(date: string): boolean {
		return this.read.some(d => d === date || date.startsWith(d + '-') || d.startsWith(date + '-'));
	}

	/**
	 * The titles its editions were released under besides its own (a UK edition's, say), each once and in
	 * the editions' order. An edition that `shared` says is also on other books is a box set's, and its title
	 * the set's: only the set's own book (isCollection()) has it, never one of its titles.
	 * @param shared Book.sharedEditionTest() of the books it is among
	 */
	alternativeTitles(shared: (ed: Edition) => boolean = () => false): string[] {
		const seen = new Set([Text.norm(this.title)]);
		const out: string[] = [];
		for (const ed of this.editions) {
			const k = Text.norm(ed.title || '');
			if (!k || seen.has(k) || (!this.isCollection() && shared(ed))) continue;
			seen.add(k);
			out.push(ed.title as string);
		}
		return out;
	}

	/**
	 * Make `title` its own title (in place). When it is the title one of its editions was released under,
	 * that edition loses it (it has the book's title now) and the editions without one of their own keep the
	 * title they were released under, the book's before: every edition keeps its title. A box set's edition
	 * (`shared`) is left as it is, as its title is the set's.
	 */
	useTitle(title: string, shared: (ed: Edition) => boolean = () => false) {
		const was = this.title,
			wanted = Text.norm(title);
		const own = this.editions.filter(ed => !shared(ed));
		if (wanted !== Text.norm(was) && own.some(ed => Text.norm(ed.title || '') === wanted))
			for (const ed of own) {
				if (Text.norm(ed.title || '') === wanted) ed.title = undefined;
				else if (!ed.title && was) ed.title = was;
			}
		this.title = title;
	}

	/**
	 * Whether `title` is one of its titles (its own or an edition's, alternativeTitles()), forgiving
	 * Audible's long form ("A Crown of Embers 5: A Spark of Dawn"), a trailing "Book 2" and a subtitle
	 * ("The Lantern Keeper: A Novel") on either.
	 */
	hasTitle(title: string, shared?: (ed: Edition) => boolean): boolean {
		return [this.title, ...this.alternativeTitles(shared)].some(t => Book.sameTitle(t, title));
	}

	/**
	 * Whether two titles name the same book: they are the same (norm()), or one is a shorter form of the
	 * other (titleForms(): without Audible's series part, a trailing "Book 2" or a subtitle).
	 */
	static sameTitle(x: string, y: string): boolean {
		const a = Text.norm(x),
			b = Text.norm(y);
		return !!a && !!b && (a === b || Book.titleForms(x).includes(b) || Book.titleForms(y).includes(a));
	}

	/**
	 * A title and the shorter forms of it that name the same book (norm()), each once: the part after the
	 * last colon ("A Crown of Embers 5: A Spark of Dawn" -> "a spark of dawn"), the part before the first
	 * colon when the rest is a subtitle ("The Lantern Keeper: A Novel" -> "the lantern keeper", but never a
	 * box set's "Lanterns: Books 1-3"), and the title without a trailing "Book 2".
	 */
	static titleForms(title: string): string[] {
		const forms = [title];
		if (title.includes(':')) {
			forms.push(title.slice(title.lastIndexOf(':') + 1));
			const subtitle = title.slice(title.indexOf(':') + 1);
			if (!SEVERAL.test(subtitle)) forms.push(title.slice(0, title.indexOf(':')));
		}
		forms.push(title.replace(TRAILING_BOOK_N, ''));
		return [...new Set(forms.map(Text.norm).filter(Boolean))];
	}

	/**
	 * Identity keys, strongest first: its editions' external ids (ASINs, Goodreads and Hardcover ids), then
	 * its own (another edition of it), then series, then title, then the titles its editions were released
	 * under (alternativeTitles(), with `shared`).
	 */
	keys(shared?: (ed: Edition) => boolean): string[] {
		const keys = [];
		for (const id of new Set(this.editions.flatMap(ed => ed.idKeys()))) keys.push(Text.key('ext', id));
		for (const [catalog, id] of Object.entries(ExternalCatalog.order(this.external) || {}))
			keys.push(Text.key('book', catalog, id));
		// a title or series of only punctuation or symbols has an empty key, which must not match anything
		if (this.series && this.number && Series.norm(this.series))
			keys.push(Text.key('series', this.authorKey(), Series.norm(this.series), this.number.trim()));
		if (Text.norm(this.title)) keys.push(Text.key('title', Text.norm(this.title), this.authorKey()));
		for (const t of this.alternativeTitles(shared)) keys.push(Text.key('title', Text.norm(t), this.authorKey()));
		return keys;
	}

	/**
	 * Keys used to *find* an incoming book among existing books, with forgiving title variants of each of
	 * its titles (titleForms()): "A Crown of Embers 5: A Spark of Dawn" -> "A Spark of Dawn", "X, Book 1" ->
	 * "X", "X: A Novel" -> "X". One-directional (long incoming vs short existing) so a boxed set is never
	 * mistaken for its first book.
	 */
	lookupKeys(shared?: (ed: Edition) => boolean): string[] {
		const keys = this.keys(shared);
		const author = this.authorKey();
		for (const title of [this.title, ...this.alternativeTitles(shared)])
			for (const v of Book.titleForms(title)) {
				const k = Text.key('title', v, author);
				if (!keys.includes(k)) keys.push(k);
			}
		return keys;
	}

	/**
	 * The exclusions list entries that keep it out of later imports once removed: the ids of its editions that
	 * the list keeps (ExternalCatalog.EXCLUDING: ASINs, Goodreads and Hardcover edition ids), and "Title | Author" for each of its titles (its own and
	 * its editions', alternativeTitles() with `shared`; for books with no ids). '#' and '|' would break the
	 * line, and matching ignores punctuation anyway, so they are dropped.
	 */
	exclusionEntries(shared?: (ed: Edition) => boolean): string[] {
		const clean: (v: unknown) => string = v => Text.tidy(String(v || '').replace(/[#|]/g, ' '));
		const entries = [];
		for (const family of ExternalCatalog.EXCLUDING)
			for (const id of this.ids(family.key)) {
				const entry = ExternalCatalog.exclusionEntry(family.key, id);
				if (entry) entries.push(entry);
			}
		const authors = clean(Text.namesText(this.authors));
		for (const title of [this.title, ...this.alternativeTitles(shared)])
			if (clean(title) && authors) entries.push(`${clean(title)} | ${authors}`);
		return entries;
	}

	/**
	 * The first author, cut as before authors were a list (a name with a comma in it is cut there), so keys
	 * made from it, like those of "Not duplicates" marks, stay the same.
	 * @param authors a list of names, or names as text
	 */
	static firstName(authors: unknown): string {
		return String((Array.isArray(authors) ? authors[0] : authors) || '').split(/,| and | & /)[0];
	}

	/**
	 * The first author as matching compares them (norm()).
	 * @param authors a list of names, or names as text
	 */
	static firstAuthor(authors: unknown): string {
		return Text.norm(Book.firstName(authors));
	}

	/**
	 * Order of books in a series: by number ("2", "2.5"), unnumbered ones after them, and collections ("4-6")
	 * last, by their first and then last number; then by title.
	 */
	static bySeriesNumber(x: Book, y: Book): number {
		const n = (b: Book) => {
			const v = parseFloat(b.number || '');
			return Number.isFinite(v) ? v : Infinity;
		};
		const last = (b: Book) => (Series.range(b.number) || [0, 0])[1];
		return (
			Number(x.isCollection()) - Number(y.isCollection()) ||
			n(x) - n(y) ||
			last(x) - last(y) ||
			x.title.localeCompare(y.title)
		);
	}

	/**
	 * A test of whether an edition is also on another of `books` (a box set's edition, on each of its
	 * titles): it shares an external id or ISBN with an edition of another book.
	 */
	static sharedEditionTest(books: Book[]): (ed: Edition) => boolean {
		const owners: Map<string, number> = new Map();
		for (const b of books)
			for (const id of new Set(b.editions.flatMap(ed => ed.idAndIsbnKeys())))
				owners.set(id, (owners.get(id) || 0) + 1);
		return ed => ed.idAndIsbnKeys().some(id => (owners.get(id) || 0) > 1);
	}

	/**
	 * One book made of several entries for the same title. `pick` says, for the title, the authors, the
	 * series (and its number) and the external ids, which entry's value to keep, as an index into
	 * `books`; by default the first entry that has one. Genres, places, dates read and links are combined, and so are
	 * editions: an edition that shares an ASIN, Goodreads id or ISBN with one already kept fills in what it
	 * lacks, the others are added. With `pick.joinEditions`, editions that do not disagree on an ASIN or
	 * Goodreads id become one edition (see Edition.joinable).
	 */
	static merge(books: Book[], pick: Picks = {}): Book {
		const from: (
			field: 'title' | 'authors' | 'series' | 'external',
			has: (b: Book) => boolean,
		) => Book | undefined = (field, has) => {
			const i = pick[field];
			return i !== undefined && Number.isInteger(i) && books[i] && has(books[i]) ? books[i] : books.find(has);
		};
		const out = new Book();
		// the merged book is the first one that has an id, so its record stays
		const kept = books.find(b => b.id);
		if (kept) out.id = kept.id;
		const title = from('title', b => b.title !== '');
		if (title) out.title = title.title;
		const authors = from('authors', b => b.authors.length > 0);
		if (authors) out.authors = [...authors.authors];
		out.authorExternal = Object.assign({}, ...books.map(b => Book.copyCreditIds(b.authorExternal)));
		const series = from('series', b => !!b.series);
		if (series) {
			out.series = series.series;
			if (series.number) out.number = series.number;
		}
		out.genres = [...new Set(books.flatMap(b => b.genres))];
		out.places = [...new Set(books.flatMap(b => b.places))];
		out.read = [...new Set(books.flatMap(b => b.read))].sort();
		// the first book you are reading's place in it: the books merged are one, read once at a time
		const reading = books.find(b => b.reading);
		if (reading) out.reading = Book.readingCopy(reading.reading as Reading);
		out.setListened(books.some(b => b.hasListened));
		const external = from('external', b => Object.keys(b.external).length > 0);
		for (const b of external ? [external, ...books] : books) {
			for (const [catalog, id] of Object.entries(b.external)) if (!out.idOn(catalog)) out.external[catalog] = id;
		}
		out.links = [...new Set(books.flatMap(b => b.links))];
		out.coverUrl = books.find(b => b.coverUrl)?.coverUrl;
		const editions: Edition[] = [];
		for (const ed of books.flatMap(b => b.editions)) {
			const same = editions.find(x => x.sameAs(ed));
			if (same) same.fillFrom(ed);
			else editions.push(ed.clone());
		}
		out.editions = pick.joinEditions && Edition.joinable(editions) ? [Edition.join(editions)] : editions;
		return out;
	}

	// ------------------------------------------------------------------ as stored
	// These helpers work on the name-keyed JSON that Check validates.

	/**
	 * Take the series out of the title of a stored book imported before titles were split ("Title: Series,
	 * Book 3"). A book without a series gets the one in its title; a book that already has that series only
	 * loses it from the title (and gains the number if it had none). A different series or number is never
	 * changed; then the title stays as it is.
	 */
	static fixSeriesTitle<T>(rec: T): T {
		if (!Text.isObject(rec) || typeof rec.t !== 'string') return rec;
		const split = Series.splitTitle(rec.t);
		if (!split || !split[0]) return rec;
		const [t, s, sn] = split;
		if (!rec.s && !rec.sn) return {...rec, t, s, sn};
		if (typeof rec.s !== 'string' || Series.norm(rec.s) !== Series.norm(s)) return rec;
		if (rec.sn && Number(rec.sn) !== Number(sn)) return rec;
		return {...rec, t, ...(rec.sn ? {} : {sn})};
	}

	/**
	 * A copy of a stored book with tidy text in every value, and one edition per ISBN (an import's edition may
	 * list several, Edition.splitIsbns); no editions is no `e`.
	 */
	static tidyJSON(rec: Unchecked): Unchecked {
		if (!Text.isObject(rec)) return rec;
		const out = {...rec};
		if (Array.isArray(out.e))
			out.e = out.e.flatMap((ed: Unchecked) => (Text.isObject(ed) ? Edition.splitIsbns(ed) : [ed]));
		if (Array.isArray(out.e) && !out.e.length) delete out.e;
		ExternalCatalog.tidyStored(out, ['t', 's', 'sn']);
		if (Array.isArray(out.a)) out.a = Text.tidyNames(out.a);
		if (Array.isArray(out.pl)) {
			out.pl = Text.tidyList(out.pl).filter((x: unknown) => x !== '');
			if (!out.pl.length) delete out.pl;
		}
		if (Array.isArray(out.g)) {
			out.g = out.g
				.map((x: unknown) => (typeof x === 'string' ? Text.tidy(x) : x))
				.filter((x: unknown) => x !== '');
		}
		if (Array.isArray(out.r)) {
			out.r = out.r.map((x: unknown) => (typeof x === 'string' ? Text.tidy(x) : x));
		}
		if (Text.isObject(out.cr) && typeof out.cr.since === 'string')
			out.cr = {...out.cr, since: Text.tidy(out.cr.since)};
		if (Array.isArray(out.e)) out.e = out.e.map(Edition.tidyJSON);
		return out;
	}
}
