// An edition of a book: the title it was released under when that is not the book's (a UK edition's, say), its ids in external catalogs (an ASIN per Audible and Amazon site, Goodreads,
// Hardcover, Open Library, ...; see ExternalCatalog), its ISBN, narrators, publishers, release date, length and your own
// description of it ("UK edition"), and the key of its cover in a catalog that keeps one (Cover). A box set is one edition on each of its titles, linked by the ids the
// copies share (sameAs).
import {Text, PhraseError} from './text.js';
import {Isbn} from './isbn.js';
import {ExternalCatalog} from './external-catalog.js';
import {Cover} from './cover.js';
import type {Unchecked, StoredField, Phrase} from './text.js';

/** the keys of an edition as it is stored */
export type EditionKey = 't' | 'ext' | 'isbn' | 'n' | 'p' | 'd' | 'len' | 'desc' | 'links' | 'img';

/** One value of an edition: its key ('ext:' and the catalog, 'isbn', 'p', 'd') and how it reads ("ISBN 978…"). */
export type EditionValue = {key: string; text: Phrase};

/** What a new Edition is made of; every part is optional. */
export interface EditionInit {
	/** the title it was released under, when that is not the book's (a box set's edition: the set's) */
	title?: string;
	/** its ids by external catalog: {"audible.com": "B0…", "goodreads": "4242", "hardcover": "501"} */
	external?: Record<string, string>;
	/** one ISBN, the 13-digit form (another ISBN is another edition) */
	isbn?: string;
	narrators?: string[];
	/** external contributor ids carried while an import is matched; saved on contributor info after merge */
	narratorExternal?: Record<string, Record<string, string>>;
	/** most often one; a title published by several together names each */
	publishers?: string[];
	publisherExternal?: Record<string, Record<string, string>>;
	/** release date: "2021-05-04", "2021-05" or "2021" */
	released?: string;
	/** length in whole minutes */
	minutes?: number;
	/** your own description of the edition ("UK edition") */
	description?: string;
	/** web addresses of other pages about it (its publisher's page, say), in the order typed */
	links?: string[];
	/** the key of its cover by catalog: {"audiobookdb": "<the image's hash>"} */
	covers?: Record<string, string>;
	/** the id it is stored under in this browser, which never changes; a box set's copies share it */
	id?: string;
}

// The catalogs with ids of their own (not a site of a family whose ids several sites share, which format() writes
// as one part: "ASIN audible.com B0X"), as format() names them: "Open Library OL1M" (an edition's id), "Hardcover
// book 77" (the book's); a catalog's other word ("gr") is read too.
const OTHER_CATALOGS = ExternalCatalog.ALL.filter(def => !ExternalCatalog.siteFamily(def.key));
const CATALOG_LABEL = `(?:${OTHER_CATALOGS.map(def => Text.escapeRegExp(def.name).replace(/ /g, '\\s+')).join('|')})(?:\\s+(?:book|edition))?(?:\\s+id)?`;
const ID_LABELS = [
	...ExternalCatalog.SITE_FAMILIES.map(family => Text.escapeRegExp(family.idName)),
	CATALOG_LABEL,
	...OTHER_CATALOGS.flatMap(def => (def.alias ? [Text.escapeRegExp(def.alias)] : [])),
].join('|');
const EDITION_PART = new RegExp(
	`^(title|${ID_LABELS}|isbns?|publishers?|released?|length|narrated\\s+by|narrators?|description|links?)\\b:?\\s*(.*)$`,
	'i',
);

// How each stored key is read onto an edition's field (Text.setStored).
const EDITION_FIELDS: Record<string, StoredField<Edition>> = {
	uid: [Text.nonEmpty, (ed, v) => (ed.id = v)],
	t: [Text.nonEmpty, (ed, v) => (ed.title = v)],
	ext: [ExternalCatalog.isIds, (ed, v) => (ed.external = v ? {...v} : {})],
	isbn: [Text.nonEmpty, (ed, v) => (ed.isbn = v)],
	n: [Text.isNameList, (ed, v) => (ed.narrators = v ? [...v] : [])],
	p: [Text.isNameList, (ed, v) => (ed.publishers = v ? [...v] : [])],
	d: [Text.nonEmpty, (ed, v) => (ed.released = v)],
	len: [v => typeof v === 'number', (ed, v) => (ed.minutes = v)],
	desc: [Text.nonEmpty, (ed, v) => (ed.description = v)],
	links: [Text.isNameList, (ed, v) => (ed.links = v ? [...v] : [])],
	img: [Cover.isKeys, (ed, v) => (ed.covers = v ? {...v} : {})],
};
/** whether a catalog is a site of a family whose ids several sites share (an ASIN's) */
const isSite: (key: string) => boolean = key => ExternalCatalog.siteFamily(key) !== null;

/** An edition of a book. */
export class Edition {
	/** the keys of a stored edition, in order */
	static KEYS: EditionKey[] = ['t', 'ext', 'isbn', 'n', 'p', 'd', 'len', 'desc', 'links', 'img'];
	// The key a backup keeps the edition's id under, before the others; like Book.ID_KEY it is not one of KEYS.
	// ("id" was an edition's ASIN before ASINs were kept by site; see fixIds.)
	static ID_KEY = 'uid';
	// The fields of the page's edition editor: [key, the label parse() reads, the label the page shows].
	// 'ext' stands for the external ids, a field for each catalog (fieldLabel()).
	static FIELDS: [EditionKey, string, string][] = [
		['t', 'Title', 'Title'],
		['desc', 'Description', 'Description'],
		['n', 'Narrated by', 'Narrators'],
		['ext', '', 'Ids'],
		['isbn', 'ISBN', 'ISBN'],
		['p', 'Publisher', 'Publishers'],
		['d', 'Released', 'Released'],
		['len', 'Length', 'Length'],
		['links', 'Links', 'Links'],
	];

	/** the id it is stored under (CatalogRecords gives one to an edition that has none) */
	id: string | undefined;
	/** the title it was released under, when that is not the book's */
	title: string | undefined;
	/** its ids by external catalog */
	external: Record<string, string>;
	isbn: string | undefined;
	narrators: string[];
	narratorExternal: Record<string, Record<string, string>>;
	publishers: string[];
	publisherExternal: Record<string, Record<string, string>>;
	released: string | undefined;
	minutes: number | undefined;
	description: string | undefined;
	/** web addresses of other pages about it, which name nothing imports match by */
	links: string[];
	/** the key of its cover by catalog (Cover.addresses() makes the address) */
	covers: Record<string, string>;
	/** what the stored edition holds that is not an edition's value (the Check reports it) */
	extra: Record<string, unknown>;

	constructor({
		title,
		external = {},
		isbn,
		narrators = [],
		narratorExternal = {},
		publishers = [],
		publisherExternal = {},
		released,
		minutes,
		description,
		links = [],
		covers = {},
		id,
	}: EditionInit = {}) {
		this.id = id;
		this.title = title;
		this.external = {...external};
		this.isbn = isbn;
		this.narrators = [...narrators];
		this.narratorExternal = Edition.copyCreditIds(narratorExternal);
		this.publishers = [...publishers];
		this.publisherExternal = Edition.copyCreditIds(publisherExternal);
		this.released = released;
		this.minutes = minutes;
		this.description = description;
		this.links = [...links];
		this.covers = {...covers};
		this.extra = {};
	}

	/**
	 * An edition from the way it is stored (`{t, ext, isbn, n, p, d, len, desc, links, img}`), in the current format. A
	 * value that is not what its key holds, and a key an edition has not, is kept aside as it is and written
	 * back by toJSON(), so the Check still reports it. Throws when it is not an object.
	 */
	static fromJSON(json: Unchecked): Edition {
		if (!Text.isObject(json)) throw new PhraseError('an edition is not an object');
		const ed = new Edition();
		for (const [k, v] of Object.entries(json)) ed.set(k, v);
		return ed;
	}

	/**
	 * Set the value of one of the stored edition's keys (as fromJSON() reads it).
	 */
	set(key: string, v: unknown) {
		Text.setStored(this, EDITION_FIELDS, key, v);
	}

	/**
	 * The value one of the stored edition's keys has, as toJSON() writes it; undefined when it has none.
	 */
	value(key: string): unknown {
		let v: unknown;
		if (key === Edition.ID_KEY) v = this.id;
		else if (key === 'ext') v = ExternalCatalog.order(this.external) || undefined;
		else if (key === 'n') v = this.narrators.length ? [...this.narrators] : undefined;
		else if (key === 'p') v = this.publishers.length ? [...this.publishers] : undefined;
		else if (key === 'len') v = this.minutes;
		else if (key === 'links') v = this.links.length ? [...this.links] : undefined;
		else if (key === 'img') v = Object.keys(this.covers).length ? {...this.covers} : undefined;
		else if (Object.hasOwn(TEXT_FIELDS, key)) v = this[TEXT_FIELDS[key]];
		return v === undefined ? this.extra[key] : v;
	}

	/** @returns the edition as it is stored, its keys in the usual order */
	toJSON(): Record<string, unknown> {
		return Text.storedJSON([Edition.ID_KEY, ...Edition.KEYS], k => this.value(k), this.extra);
	}

	/** @returns a copy, sharing nothing with this one */
	clone(): Edition {
		const copy = Edition.fromJSON(JSON.parse(JSON.stringify(this)));
		copy.narratorExternal = Edition.copyCreditIds(this.narratorExternal);
		copy.publisherExternal = Edition.copyCreditIds(this.publisherExternal);
		return copy;
	}

	static copyCreditIds(ids: Record<string, Record<string, string>> = {}): Record<string, Record<string, string>> {
		return Object.fromEntries(Object.entries(ids).map(([name, values]) => [name, {...values}]));
	}

	// ------------------------------------------------------------------ ids
	/**
	 * Its external ids as [catalog, id] pairs in the usual order, e.g. [["audible.com", "B0X"], ["goodreads", "4242"]].
	 */
	externalList(): [string, string][] {
		return Object.entries(ExternalCatalog.order(this.external) || {}) as [string, string][];
	}

	/**
	 * Its id in one external catalog ("audible.com", "goodreads"), or null.
	 */
	idOn(catalog: string): string | null {
		return ExternalCatalog.idIn(this.external, catalog);
	}

	/**
	 * Its ids of the families several sites share (ASINs) as [site, id] pairs in the usual order, e.g.
	 * [["audible.com", "B0X"], ["amazon.com", "B0Y"]].
	 * @param family only that family's (ExternalCatalog.SITE_FAMILIES), when given
	 */
	siteIds(family?: string): [string, string][] {
		return this.externalList().filter(([key]) => {
			const of = ExternalCatalog.siteFamily(key);
			return of !== null && (family === undefined || of.key === family);
		});
	}

	/**
	 * Its ids of one family (ExternalCatalog.family), each once: 'asin' gives the ASINs of every site.
	 */
	ids(family: string): string[] {
		return [
			...new Set(
				this.externalList()
					.filter(([key]) => ExternalCatalog.family(key) === family)
					.map(([, v]) => v),
			),
		];
	}

	/**
	 * Its external ids as matching compares them, each once: "asin B0X" (whichever site), "goodreads 4242".
	 */
	idKeys(): string[] {
		return [...new Set(this.externalList().map(([key, v]) => ExternalCatalog.family(key) + ' ' + v))];
	}

	/**
	 * idKeys() and its ISBN as "isbn 978…": what the editions index finds it by, and what tells a box set's
	 * copies of it on other books.
	 */
	idAndIsbnKeys(): string[] {
		return [...this.idKeys(), ...this.isbns().map(x => 'isbn ' + x)];
	}

	/** @returns the ISBN, 13-digit, in a list; [] when there is none (or not a valid one) */
	isbns(): string[] {
		const isbn = this.isbn ? Isbn.parse(this.isbn) : null;
		return isbn ? [isbn] : [];
	}

	/**
	 * Whether both editions have an external id in common (an ASIN counts whatever site it is on).
	 */
	sharesId(other: Edition): boolean {
		const theirs = other.idKeys();
		return this.idKeys().some(k => theirs.includes(k));
	}

	/**
	 * Whether the editions disagree on an id, so they cannot be one edition: another id in the same
	 * catalog (another ASIN on the same site, another Goodreads or Hardcover id), or another ISBN.
	 */
	conflictsWith(other: Edition): boolean {
		if (this.externalList().some(([key, v]) => other.idOn(key) !== null && other.idOn(key) !== v)) return true;
		const a = this.isbns(),
			b = other.isbns();
		return a.length > 0 && b.length > 0 && a[0] !== b[0];
	}

	/**
	 * Whether two editions are the same edition: they share an external id (an ASIN on any site) or the
	 * ISBN, and disagree on none of them. A box set is one edition listed on each of its titles.
	 */
	sameAs(other: Edition): boolean {
		if (this.conflictsWith(other)) return false;
		if (this.sharesId(other)) return true;
		const isbns = other.isbns();
		return this.isbns().some(isbn => isbns.includes(isbn));
	}

	/**
	 * Give this edition (in place) what `from` has and it lacks, including the ids of catalogs it has none
	 * in, and the links it hasn't. Nothing it has is changed. Returns what it gained: its keys, and "ext:" and the catalog for each id.
	 */
	fillFrom(from: Edition): string[] {
		const gained: string[] = [];
		for (const k of Edition.KEYS) {
			if (k === 'links') {
				// links are combined, each once
				const more = from.links.filter(x => !this.links.includes(x));
				if (!more.length || 'links' in this.extra) continue;
				this.links = [...this.links, ...more];
				gained.push(k);
				continue;
			}
			if (k === 'ext') {
				for (const [key, v] of from.externalList()) {
					// ids kept aside because they aren't ids stay as they are, for the Check to report
					if (this.idOn(key) !== null || 'ext' in this.extra) continue;
					this.external = {...this.external, [key]: v};
					gained.push('ext:' + key);
				}
				continue;
			}
			const theirs = from.value(k);
			if (theirs === undefined) continue;
			if (this.value(k) === undefined) {
				this.set(k, JSON.parse(JSON.stringify(theirs)));
				gained.push(k);
			}
		}
		this.narratorExternal = {...this.narratorExternal, ...Edition.copyCreditIds(from.narratorExternal)};
		this.publisherExternal = {...this.publisherExternal, ...Edition.copyCreditIds(from.publisherExternal)};
		return gained;
	}

	/**
	 * The values this edition has that `other` has too: its ids under the same catalog or family (an ASIN of any
	 * site), the ISBN, the publishers and the release date, as the key withoutValues() takes ('ext:' and the
	 * catalog, 'isbn', 'p', 'd') and how it reads. What an edition holds of another one: of a print book's, say,
	 * when an import took that for the audiobook.
	 */
	sharedValues(other: Edition): EditionValue[] {
		const out: EditionValue[] = [];
		const theirs = other.idKeys();
		for (const [key, id] of this.externalList()) {
			const family = ExternalCatalog.family(key);
			if (theirs.includes(family + ' ' + id))
				out.push({
					key: 'ext:' + key,
					text: Text.phrase('{name} {id}', {name: ExternalCatalog.idName(family), id}),
				});
		}
		const isbn = this.isbns()[0];
		if (isbn && other.isbns()[0] === isbn) out.push({key: 'isbn', text: Text.phrase('ISBN {isbn}', {isbn})});
		const names = (list: string[]) => list.map(Text.norm).sort().join('\n');
		if (this.publishers.length && names(this.publishers) === names(other.publishers))
			out.push({key: 'p', text: Text.phrase('publisher {names}', {names: this.publishers.join(', ')})});
		if (this.released && this.released === other.released)
			out.push({key: 'd', text: Text.phrase('released {date}', {date: this.released})});
		return out;
	}

	/**
	 * Take the values `keys` name (sharedValues()' keys) out of this edition, in place.
	 */
	withoutValues(keys: string[]) {
		for (const key of keys) {
			if (key.startsWith('ext:')) {
				const external = {...this.external};
				delete external[key.slice(4)];
				this.external = external;
			} else if (key === 'isbn') this.isbn = undefined;
			else if (key === 'p') this.publishers = [];
			else if (key === 'd') this.released = undefined;
		}
	}

	/** Whether it holds nothing but its stored id and covers, which is no edition (the Check says so). */
	isEmpty(): boolean {
		return !Object.keys(this.toJSON()).some(k => k !== Edition.ID_KEY && k !== 'img');
	}

	/**
	 * Whether several editions could all be one edition: none disagree with another on an id. The usual
	 * case is one book imported twice, once with its Audible ASIN and once with its Goodreads id.
	 */
	static joinable(editions: Edition[]): boolean {
		return editions.length > 1 && editions.every((x, i) => editions.slice(i + 1).every(y => !x.conflictsWith(y)));
	}

	/**
	 * Editions made into one: the first, filled in from the others (nothing it has is changed).
	 */
	static join(editions: Edition[]): Edition {
		const out = editions[0].clone();
		for (const ed of editions.slice(1)) out.fillFrom(ed);
		return out;
	}

	// ------------------------------------------------------------------ as text
	/**
	 * The parts of the edition as format() writes them, as [key, label, value] (the description has no
	 * label): the ids several sites share (ASINs) are one part ('sites:asin'), each other external id one of its
	 * own ('ext:goodreads'), so the page can turn them into links.
	 */
	parts(): [string, string, string][] {
		const parts: [string, string, string][] = [];
		if (this.title) parts.push(['t', 'Title', this.title]);
		if (this.description) parts.push(['desc', '', this.description]);
		if (this.narrators.length) parts.push(['n', 'Narrated by', Text.namesText(this.narrators)]);
		for (const family of ExternalCatalog.SITE_FAMILIES)
			if (this.siteIds(family.key).length)
				parts.push(['sites:' + family.key, family.idName, this.siteIdsText(family.key)]);
		for (const [key, v] of this.externalList())
			if (!isSite(key)) parts.push(['ext:' + key, ExternalCatalog.name(key), v]);
		if (this.isbn) parts.push(['isbn', 'ISBN', this.isbn]);
		if (this.publishers.length)
			parts.push(['p', this.publishers.length > 1 ? 'Publishers' : 'Publisher', Text.namesText(this.publishers)]);
		if (this.released) parts.push(['d', 'Released', this.released]);
		if (this.minutes !== undefined && Number.isInteger(this.minutes))
			parts.push(['len', 'Length', Text.formatLength(this.minutes)]);
		if (this.links.length) parts.push(['links', this.links.length > 1 ? 'Links' : 'Link', this.links.join(' ')]);
		return parts;
	}

	/**
	 * The edition as one line of text, the way the page shows it: "Title The Keeper of Lanterns; UK edition; Narrated by Ann Vale; ASIN
	 * audible.com B0X, amazon.com B0Y; Goodreads 4242; ISBN 9780000000002; Publisher Gull Audio; Released 2021-05;
	 * Length 10h 42m" (what parse() reads).
	 */
	format(): string {
		return this.parts()
			.map(([, label, value]) => (label ? `${label} ${value}` : value))
			.join('; ');
	}

	/**
	 * @returns a family's ids as text, each after its site: "audible.com B0X, amazon.com B0Y" (what parseSiteIds() reads)
	 */
	siteIdsText(family: string): string {
		return this.siteIds(family)
			.map(([site, v]) => `${site} ${v}`)
			.join(', ');
	}

	/**
	 * The edition as the text of each of the editor's fields, e.g. {'ext:audible.com': 'B0X', 'ext:goodreads':
	 * '4242', len: '10h 42m', n: 'Ann Vale, Bo Reed', ...}: each external catalog's id has a field of its own,
	 * `ext:` and the catalog, and so has each cover's key, `img:` and the catalog (the editor shows none, but
	 * keeps them).
	 */
	fields(): Record<string, string> {
		const fields: Record<string, string> = Object.fromEntries(
			this.parts()
				.filter(([k]) => !k.startsWith('sites:') && !k.startsWith('ext:'))
				.map(([k, , value]) => [k, value]),
		);
		// one per line, as the field shows them
		if (this.links.length) fields.links = this.links.join('\n');
		for (const [key, v] of this.externalList()) fields['ext:' + key] = v;
		for (const [catalog, v] of Object.entries(this.covers)) fields['img:' + catalog] = v;
		return fields;
	}

	/**
	 * The editor's label for a catalog's id field: an Audible or Amazon site for an ASIN ("audible.co.uk"),
	 * else the catalog and "edition" ("Hardcover edition").
	 */
	static fieldLabel(catalog: string): string {
		return isSite(catalog) ? catalog : `${ExternalCatalog.name(catalog)} edition`;
	}

	/**
	 * Read the ids of a family several sites share (ASINs) written as siteIdsText() writes them, "audible.com B0X,
	 * amazon.com B0Y": each id after (or before) the site it belongs to, or as the address of its page there. An id
	 * without a site is `site`'s (by default the family's usual site's: audible.com's, as before ASINs were kept by
	 * site). Returns {ids (an object of site -> id, null when there are none), bad (what could not be read, e.g. a
	 * second id for one site)}.
	 * @param family the family's key (ExternalCatalog.SITE_FAMILIES)
	 */
	static parseSiteIds(
		family: string,
		text: unknown,
		site?: string,
	): {ids: Record<string, string> | null; bad: string[]} {
		const found: [string | null, string][] = []; // [site or null, id]
		const bad: string[] = [];
		const tokens = String(text || '')
			.split(/[\s,;]+/)
			.map(x => x.replace(/^[([]+|[)\]:]+$/g, ''))
			.filter(Boolean);
		const sites = ExternalCatalog.familyOf(family).sites;
		if (!sites) return {ids: null, bad: tokens};
		const listed = ExternalCatalog.ALL.filter(def => def.family === family).map(def => def.key);
		const siteOf = (t: string) => {
			const s = t.toLowerCase().replace(/^www\./, '');
			return sites.site.test(s) ? s : null;
		};
		// an id as typed (an ASIN: ten letters and digits, a shorter one, from a hand-made catalog, taken as it is,
		// at least one a digit, so a word ("none", "audible") is none)
		const typed = new RegExp(`^(?:${sites.id})$`);
		const isId = (t: string) => typed.test(t);
		// an address on one of the sites that names no id
		const onSite = (t: string) => {
			const m = /^(?:https?:\/\/)?([^/]+)\//.exec(t);
			return m !== null && siteOf(m[1]) !== null;
		};
		for (let i = 0; i < tokens.length; i++) {
			const t = tokens[i],
				s = siteOf(t);
			const url = ExternalCatalog.fromAddress(t, 'edition', listed);
			if (url) found.push([url.catalog, url.id]);
			else if (onSite(t)) bad.push(t);
			else if (s && i + 1 < tokens.length && isId(tokens[i + 1])) found.push([s, tokens[++i].toUpperCase()]);
			else if (s && found.length && found[found.length - 1][0] === null && isId(tokens[i - 1]))
				found[found.length - 1][0] = s;
			else if (isId(t)) found.push([null, t.toUpperCase()]);
			else bad.push(t);
		}
		const ids: Record<string, string> = {};
		for (const [s, v] of found) {
			const at = s || site || sites.default;
			if (ids[at] && ids[at] !== v) bad.push(`${at} ${v}`);
			else ids[at] = v;
		}
		return {ids: ExternalCatalog.order(ids) as Record<string, string> | null, bad};
	}

	/**
	 * The id a pasted address names, and the edition's field it belongs in: {field: 'ext:audible.co.uk',
	 * id: 'B0X'} for a book's page on an Audible or Amazon site (each site has a field of its own), {field:
	 * 'ext:goodreads', id: '12345'} for its page on Goodreads, {field: 'ext:hardcover', id: '501'} for an
	 * edition's page on Hardcover. null for anything else: an id, or a Hardcover book's address, which names
	 * the book, not the edition.
	 */
	static idFromAddress(text: unknown): {field: string; id: string} | null {
		const found = ExternalCatalog.fromAddress(text, 'edition');
		return found ? {field: 'ext:' + found.catalog, id: found.id} : null;
	}

	/**
	 * Read editions written one per line as format() writes them. Parts are separated by ';' and
	 * start with their label; a bare ISBN, date or length is recognized without one, and other text
	 * without a label is the edition's description (one per edition). A line with several ISBNs is that
	 * many editions (splitIsbns). "Hardcover book 123" names the book, not the edition. The address of an
	 * edition's page in an external catalog (hardcover.app/books/the-salt-road/editions/501, with or
	 * without the label) gives its id, and the address of a book's page the book's.
	 * Returns {editions, bad (the parts that could not be read), book (the book's external ids found)}.
	 * @param known publishers' names kept whole though they hold a comma (Text.splitPublishers)
	 */
	static parse(
		text: unknown,
		known: Iterable<string> = [],
	): {editions: Edition[]; bad: string[]; book: Record<string, string>} {
		const editions: Edition[] = [];
		const bad: string[] = [];
		const book: Record<string, string> = {};
		const put: (found: {catalog: string; id: string}, ext: Record<string, string>, part: string) => void = (
			{catalog, id},
			ext,
			part,
		) => {
			if (ext[catalog] && ext[catalog] !== id) bad.push(part);
			else ext[catalog] = id;
		};
		for (const line of String(text || '').split(/\r\n|\r|\n/)) {
			// a stored edition once splitIsbns() has made one per ISBN: until then `isbn` is a list
			const ed: Record<string, any> = {};
			const ext: Record<string, string> = {};
			for (const part of line
				.split(';')
				.map(x => Text.tidy(x))
				.filter(Boolean)) {
				// an edition's address names the edition, a book's address the book
				const edition = ExternalCatalog.fromAddress(part, 'edition');
				const ofBook = edition ? null : ExternalCatalog.fromAddress(part, 'book');
				if (edition) {
					put(edition, ext, part);
					continue;
				}
				if (ofBook) {
					if (!book[ofBook.catalog]) book[ofBook.catalog] = ofBook.id;
					continue;
				}
				// another page there (a book's by its name, say) names nothing the edition keeps
				if (ExternalCatalog.siteOf(part)) {
					bad.push(part);
					continue;
				}
				const m = EDITION_PART.exec(part);
				const label = m ? m[1].toLowerCase().replace(/\s+id$/, '') : '',
					value = m ? m[2].trim() : part;
				const isbns = Isbn.parseList(value),
					date = Text.parseDate(value),
					minutes = Text.parseLength(value);
				const allIsbns = isbns.isbns.length > 0 && !isbns.bad.length;
				let field: string | null = null;
				let v: any = null;
				const shared = ExternalCatalog.SITE_FAMILIES.find(family => family.idName.toLowerCase() === label);
				if (shared) {
					const read = Edition.parseSiteIds(shared.key, value);
					if (
						read.bad.length ||
						!read.ids ||
						Object.entries(read.ids).some(([site, x]) => ext[site] && ext[site] !== x)
					) {
						bad.push(part);
						continue;
					}
					Object.assign(ext, read.ids);
					continue;
				}
				const named = ExternalCatalog.byLabel(label);
				if (named) {
					const catalog = named.key,
						kind = /\sbook$/.test(label) ? 'book' : 'edition';
					const found = ExternalCatalog.readId(value, kind, catalog);
					if (!found) {
						bad.push(part);
						continue;
					}
					if (kind === 'book') {
						if (!book[catalog]) book[catalog] = found.id;
					} else put(found, ext, part);
					continue;
				}
				if (label === 'title') [field, v] = ['t', ed.t ? null : value];
				else if (label.startsWith('publisher'))
					[field, v] = [
						'p',
						Text.splitPublishers(value, known).length ? Text.splitPublishers(value, known) : null,
					];
				else if (label.startsWith('narrat'))
					[field, v] = ['n', Text.splitNames(value).length ? Text.splitNames(value) : null];
				else if (label === 'description') [field, v] = ['desc', ed.desc ? null : value];
				else if (label.startsWith('link')) [field, v] = ['links', Text.parseLinks(value)];
				else if (label.startsWith('releas')) [field, v] = ['d', date];
				else if (label === 'length') [field, v] = ['len', minutes];
				else if (label.startsWith('isbn') || (!label && allIsbns))
					[field, v] = ['isbn', allIsbns ? isbns.isbns : null];
				else if (!label && date) [field, v] = ['d', date];
				else if (!label && minutes) [field, v] = ['len', minutes];
				else if (!label && !ed.desc) [field, v] = ['desc', value];
				if (!v) {
					bad.push(part);
					continue;
				}
				if (field === 'isbn') ed.isbn = [...new Set([...(ed.isbn || []), ...v])];
				else if (field === 'links') ed.links = Text.tidyLinks([...(ed.links || []), ...v]);
				else if (field) ed[field] = v;
			}
			if (Object.keys(ext).length) ed.ext = ExternalCatalog.order(ext);
			if (Object.keys(ed).length) editions.push(...Edition.splitIsbns(Edition.order(ed)).map(Edition.fromJSON));
		}
		return {editions, bad, book};
	}

	/**
	 * Read one edition from the editor's fields (as fields() gives them), checking each the way parse()
	 * checks a part with that label. Each field is read on its own, so a description or narrator list may
	 * hold a ';'. An external catalog's field holds an id or the address of the edition's page there (an
	 * Audible or Amazon page names its own site); the address of a book's page names the book. Several ISBNs
	 * make that many editions (splitIsbns); the first keeps the covers' keys (`img:`, which the editor doesn't show). Returns {editions (none when every field is empty), bad (the
	 * fields that could not be read, as "Label {value}" with the value typed), book (the book's external ids found)}.
	 * @param known publishers' names kept whole though they hold a comma (Text.splitPublishers): the edition's own, the catalog's
	 */
	static fromFields(
		fields: Record<string, string | undefined>,
		known: Iterable<string> = [],
	): {
		editions: Edition[];
		bad: Phrase[];
		book: Record<string, string>;
	} {
		// a stored edition once splitIsbns() has made one per ISBN: until then `isbn` is a list
		const ed: Record<string, any> = {};
		const ext: Record<string, string> = {};
		const bad: Phrase[] = [];
		const book: Record<string, string> = {};
		const img: Record<string, string> = {};
		for (const [k, text] of Object.entries(fields)) {
			const catalog = k.startsWith('img:') ? k.slice(4) : null,
				value = Text.tidy(String(text || ''));
			if (catalog && value && Cover.isKey(catalog, value)) img[catalog] = value;
		}
		for (const [k, text] of Object.entries(fields)) {
			const catalog = k.startsWith('ext:') ? k.slice(4) : null,
				value = Text.tidy(String(text || ''));
			if (!catalog || !value) continue;
			const shared = ExternalCatalog.siteFamily(catalog);
			const label = shared ? `${shared.idName} ${catalog}` : Edition.fieldLabel(catalog);
			// the id, or an address: of the edition on this catalog, or (for an ASIN) on another site, or of the book
			const found =
				ExternalCatalog.readId(value, 'edition', catalog) ||
				[ExternalCatalog.fromAddress(value, 'edition')].find(
					x => x && ExternalCatalog.family(x.catalog) === ExternalCatalog.family(catalog),
				) ||
				null;
			const ofBook = found ? null : ExternalCatalog.fromAddress(value, 'book', [catalog]);
			if (ofBook) {
				if (!book[catalog]) book[catalog] = ofBook.id;
				continue;
			}
			if (!found || (ext[found.catalog] && ext[found.catalog] !== found.id)) {
				bad.push(Text.phrase(`${label} {value}`, {value}));
				continue;
			}
			ext[found.catalog] = found.id;
		}
		for (const [k, label, shown] of Edition.FIELDS) {
			// links one per line, each tidied as an address is, not spaced out as text
			if (k === 'links') {
				const links = Text.parseLinks(String(fields[k] || ''));
				if (links.length) ed.links = links;
				continue;
			}
			const value = Text.tidy(String(fields[k] || ''));
			if (!value || k === 'ext') continue;
			// a title or description is read as it is, a ';' and all
			if (k === 't' || k === 'desc') {
				ed[k] = value;
				continue;
			}
			if (k === 'n' || k === 'p') {
				ed[k] = k === 'n' ? Text.splitNames(value) : Text.splitPublishers(value, known);
				if (!ed[k].length) delete ed[k];
				continue;
			}
			const read = Edition.parse(`${label} ${value.replace(/;/g, ',')}`);
			// each field's own values: ISBNs, a list of narrators, a text
			const got: any[] = read.editions.flatMap(x =>
				k === 'isbn' ? x.isbns() : x.value(k) !== undefined ? [x.value(k)] : [],
			);
			if (read.bad.length || !got.length) bad.push(Text.phrase(`${shown} {value}`, {value}));
			else ed[k] = k === 'isbn' ? got : got[0];
		}
		if (Object.keys(ext).length) ed.ext = ExternalCatalog.order(ext);
		// a cover alone is no edition
		if (Object.keys(ed).length && Object.keys(img).length) ed.img = img;
		return {
			editions: Object.keys(ed).length ? Edition.splitIsbns(Edition.order(ed)).map(Edition.fromJSON) : [],
			bad,
			book,
		};
	}

	// ------------------------------------------------------------------ as stored
	// What follows works on editions as they are stored, which may not be right at all (a backup from
	// before version 2 is brought to the current format by BackupV1 first).

	/**
	 * A stored edition with its keys in the usual order (unknown keys last, for the Check to report).
	 */
	static order<T extends Unchecked>(ed: T): T {
		const from = ed as Record<string, any>;
		const out: Record<string, any> = {};
		for (const k of [Edition.ID_KEY, ...Edition.KEYS]) if (from[k] !== undefined) out[k] = from[k];
		for (const k of Object.keys(from)) if (!(k in out)) out[k] = from[k];
		return out as T;
	}

	/**
	 * A stored edition as editions with one ISBN each, since an ISBN names one edition: "isbn": "978-0-441-01359-3"
	 * becomes "9780441013593", and an edition with several (a list, from before one ISBN per edition, or
	 * comma separated) keeps the first, each other one becoming an edition of its own with just that ISBN.
	 * An empty value drops the key; what is not an ISBN is kept, tidied, for the Check to report.
	 */
	static splitIsbns(ed: Unchecked): Unchecked[] {
		if (!Text.isObject(ed) || !('isbn' in ed) || (typeof ed.isbn !== 'string' && !Array.isArray(ed.isbn)))
			return [ed];
		const {isbn, ...rest} = ed;
		const parts: unknown[] = [];
		for (const x of Array.isArray(isbn) ? isbn : [isbn]) {
			if (typeof x !== 'string') {
				parts.push(x);
				continue;
			}
			if (!x.trim()) continue;
			const {isbns, bad} = Isbn.parseList(x);
			parts.push(...(bad.length ? [Text.tidy(x)] : isbns));
		}
		const unique = parts.filter((x, i) => typeof x !== 'string' || parts.indexOf(x) === i);
		if (!unique.length) return Object.keys(rest).length ? [rest] : [];
		return [Edition.order({...rest, isbn: unique[0]}), ...unique.slice(1).map(x => ({isbn: x}))];
	}

	/**
	 * A copy of a stored edition with tidy text in every value, and its ISBN in the 13-digit form.
	 */
	static tidyJSON(ed: Unchecked): Unchecked {
		if (!Text.isObject(ed)) return ed;
		const out: Record<string, any> = {...ed};
		ExternalCatalog.tidyStored(out, ['t', 'd', 'desc']);
		if (Array.isArray(out.n)) out.n = Text.tidyNames(out.n);
		// a publisher's name is tidied, not spaced out as a person's initials are
		if (Array.isArray(out.p)) out.p = Text.tidyList(out.p);
		// the 13-digit form; anything that is not an ISBN is kept (tidied) for the Check to report
		if (typeof out.isbn === 'string') out.isbn = Isbn.parse(out.isbn) || Text.tidy(out.isbn);
		return out;
	}
}

// The stored keys that hold a text, and the field each is kept in.
const TEXT_FIELDS: Record<string, 'title' | 'isbn' | 'released' | 'description'> = {
	t: 'title',
	isbn: 'isbn',
	d: 'released',
	desc: 'description',
};
