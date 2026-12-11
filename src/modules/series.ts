// A series: what you keep about it (its series info: how many books are out, whether it is complete, where you
// are with it (listening now, waiting for the next book, ...), a note, its ids in external catalogs and links to other pages about it), and what goes for every series: names that are spelled differently but are one
// series, numbers and box sets' ranges ("4-6"), and a series written into a title ("Title (Series, #3)").
import {Text, PhraseError} from './text.js';
import {ExternalCatalog} from './external-catalog.js';
import type {Book} from './book.js';
import type {Unchecked} from './text.js';

export type SeriesRelease = 'ongoing' | 'complete';
const LISTENING = ['reading', 'paused', 'planned', 'dropped'] as const;
type OpenListening = (typeof LISTENING)[number];
export type SeriesReading = OpenListening | 'waiting' | 'finished';
/** One state records both listening progress and whether more books are expected. */
export type SeriesStatus = SeriesRelease | SeriesReading | `${OpenListening}-${SeriesRelease}`;

// "Title: Series, Book 3" (also "Volume 3", "Vol. 3", "#3" or "Book Three"). The title takes the last
// colon, so a subtitle stays with it; a series name with a colon in it loses its first part.
const NUMBER_WORDS = [
	'zero',
	'one',
	'two',
	'three',
	'four',
	'five',
	'six',
	'seven',
	'eight',
	'nine',
	'ten',
	'eleven',
	'twelve',
	'thirteen',
	'fourteen',
	'fifteen',
	'sixteen',
	'seventeen',
	'eighteen',
	'nineteen',
	'twenty',
];
const COLON_SERIES = new RegExp(
	'^(.+):\\s*(.+?)\\s*,\\s*(?:book|volume|vol\\.?|#)\\s*(\\d+(?:\\.\\d+)?|' + NUMBER_WORDS.join('|') + ')\\s*$',
	'i',
);
// "Title (Series, #3)", as Goodreads writes it.
const PAREN = /^(.*?)\s*\(([^()]+)\)\s*$/;
const SERIES_MARKER = new RegExp(
	'(#|' + Text.WORD_START + 'book(?![\\p{L}\\p{N}_])|' + Text.WORD_START + 'vol(?![\\p{L}\\p{N}_]))',
	'iu',
);
// A series number, or a box set's range ("#1-3", "#1–3").
const PAREN_NUMBER = /\d+(?:\.\d+)?(?:\s*[-–]\s*\d+(?:\.\d+)?)?/;
const rangeText: (text: string) => string = text => text.replace(/\s*[-–]\s*/, '-');

/** A series, by its name (as the books' `series` have it), with what you keep about it. */
export class Series {
	static RELEASES: readonly SeriesRelease[] = ['ongoing', 'complete'];
	static READINGS: readonly SeriesReading[] = ['reading', 'waiting', 'paused', 'planned', 'finished', 'dropped'];
	static STATUSES: readonly SeriesStatus[] = [
		...Series.RELEASES,
		...Series.READINGS,
		...Series.RELEASES.flatMap(release => LISTENING.map(listening => `${listening}-${release}` as const)),
	];
	// The keys of a series' entry in the stored series info, in order.
	static KEYS = ['total', 'status', 'note', 'ext', 'links'];
	// A series number: "3", "2.5", or a box set's range "4-6" (bounds() reads one).
	static NUMBER = /^(\d+(?:\.\d+)?)(?:-(\d+(?:\.\d+)?))?$/;
	// A box set of more than BOX_MAX titles is taken for a typo.
	static BOX_MAX = 30;
	// A total released above TOTAL_MAX is taken for a typo ("3000000" for "3"): no missing numbers are listed for it.
	static TOTAL_MAX = 1000;

	name: string;
	/** the number of books released so far */
	total: number | 'many' | undefined;
	status: SeriesStatus | undefined;
	note: string | undefined;
	/** its ids by external catalog: {"goodreads": "123", "hardcover": "the-lantern-coast"} */
	external: Record<string, string>;
	/** web addresses of other pages about it (its publisher's page of the series, say), in the order typed */
	links: string[];
	/** what the stored entry holds that is not a series' info (the Check reports it) */
	extra: Record<string, unknown>;

	constructor(
		name: string,
		{
			total,
			status,
			note,
			external = {},
			links = [],
		}: {
			total?: number | 'many';
			status?: SeriesStatus;
			note?: string;
			external?: Record<string, string>;
			links?: string[];
		} = {},
	) {
		this.name = name;
		this.total = total;
		this.status = status;
		this.note = note;
		this.external = {...external};
		this.links = [...links];
		this.extra = {};
	}

	/**
	 * A series from its entry in the stored series info. A value that is not what its field holds is kept
	 * aside, as it is, and written back by toJSON(), so the Check still reports it. Throws when the entry
	 * is not an object.
	 */
	static fromJSON(name: string, json: Unchecked): Series {
		if (!Text.isObject(json))
			throw new PhraseError('the series info of {name} is not an object', {name: Text.repr(name)});
		const series = new Series(name);
		for (const [k, v] of Object.entries(json)) {
			if (k === 'total' && (typeof v === 'number' || v === 'many')) series.total = v;
			else if (k === 'status' && Series.isStatus(v)) series.status = v;
			else if (
				k === 'reading' &&
				Series.isReading(v) &&
				(json.status === undefined || Series.isStatus(json.status))
			)
				continue; // Older series-info files.
			else if (k === 'note' && typeof v === 'string') series.note = v;
			else if (k === 'ext' && ExternalCatalog.isIds(v)) series.external = {...v};
			else if (k === 'links' && Array.isArray(v) && v.length && v.every(x => typeof x === 'string' && x.trim()))
				series.links = [...v];
			else series.extra[k] = v;
		}
		if (!('status' in series.extra)) series.status = Series.statusFromLegacy(series.status, json.reading);
		return series;
	}

	static isStatus(value: unknown): value is SeriesStatus {
		return (Series.STATUSES as readonly unknown[]).includes(value);
	}

	static isReading(value: unknown): value is SeriesReading {
		return (Series.READINGS as readonly unknown[]).includes(value);
	}

	static isRelease(value: unknown): value is SeriesRelease {
		return (Series.RELEASES as readonly unknown[]).includes(value);
	}

	/** Both old caught-up states described having listened to every available book. */
	static statusFromLegacy(status: SeriesStatus | undefined, reading: unknown): SeriesStatus | undefined {
		if (!Series.isReading(reading) || (status && !Series.isRelease(status))) return status;
		return Series.statusFor(status, reading);
	}

	static statusFor(release: SeriesRelease | undefined, reading: SeriesReading | undefined): SeriesStatus | undefined {
		if (!reading) return release;
		if (reading === 'waiting' || reading === 'finished')
			return release ? (release === 'ongoing' ? 'waiting' : 'finished') : reading;
		return release ? `${reading}-${release}` : reading;
	}

	static releaseOf(status: SeriesStatus | undefined): SeriesRelease | undefined {
		if (status === 'waiting') return 'ongoing';
		if (status === 'finished') return 'complete';
		return Series.RELEASES.find(release => status === release || status?.endsWith(`-${release}`));
	}

	static listeningOf(status: SeriesStatus | undefined): SeriesReading | undefined {
		const listening = status?.split('-')[0];
		return Series.isReading(listening) ? listening : undefined;
	}

	/** @returns the entry as the stored series info keeps it */
	toJSON(): Record<string, unknown> {
		const fields: Record<string, unknown> = {
			total: this.total,
			status: this.status,
			note: this.note,
			ext: ExternalCatalog.order(this.external) || undefined,
			links: this.links.length ? [...this.links] : undefined,
		};
		return Text.storedJSON(Series.KEYS, k => fields[k], this.extra);
	}

	/**
	 * The series numbers from 1 to the total released that none of `books` covers, e.g. [3, 5] (see missingNumbers).
	 * @param books the series' books
	 */
	missing(books: Book[]): number[] | null {
		return Series.missingNumbers(books, this.total);
	}

	// ------------------------------------------------------------------ names and numbers
	/**
	 * Key under which two series names count as the same series ('Ember Coast' == 'The Ember-Coast series').
	 */
	static norm(name: unknown): string {
		return Series.key(Text.norm(name));
	}

	/**
	 * The series key of a name already normalized: no leading "the", no word "series", no spaces.
	 */
	static key(n: string): string {
		return n
			.replace(/^the /, '')
			.replace(/(^| )series(?= |$)/g, ' ')
			.replace(/ /g, '');
	}

	/**
	 * [first, last] of a series number that is a range ("4-6" -> [4, 6]), or null for one number or none.
	 */
	static range(number: unknown): [number, number] | null {
		const b = Series.bounds(number);
		return b && b[0] < b[1] ? b : null;
	}

	/**
	 * [first, last] of a series number ("4-6" -> [4, 6], "2.5" -> [2.5, 2.5]), or null when it is none.
	 */
	static bounds(number: unknown): [number, number] | null {
		const m = Series.NUMBER.exec(String(number || '').trim());
		return m ? [Number(m[1]), Number(m[2] ?? m[1])] : null;
	}

	/**
	 * [first, last] of a range of whole numbers ("1-3" -> [1, 3]), a box set's; null for anything else.
	 */
	static wholeRange(number: unknown): [number, number] | null {
		const r = Series.range(number);
		return r && Number.isInteger(r[0]) && Number.isInteger(r[1]) ? r : null;
	}

	/**
	 * How many titles of a series `books` (the series' books) hold: a box set kept as its own book beside
	 * its titles adds none, and one without them adds the numbers it covers that no title has. A range of more
	 * than BOX_MAX titles is taken for a typo (Check warns of it) and counts as one title, so "1-3000000" can't
	 * make the count, and every save that works it out, run through millions of numbers.
	 */
	static owned(books: Book[]): number {
		const titles = books.filter(b => !b.isCollection());
		const numbers = new Set(titles.map(b => String(b.number || '').trim()));
		let count = titles.length;
		for (const b of books.filter(b => b.isCollection())) {
			const [from, to] = Series.range(b.number) as [number, number]; // a collection's number is a range
			if (to - from >= Series.BOX_MAX) {
				count++;
				continue;
			}
			for (let n = Math.ceil(from); n <= to; n++)
				if (!numbers.has(String(n))) {
					numbers.add(String(n));
					count++;
				}
		}
		return count;
	}

	/**
	 * Numbers as a list, runs joined: [3, 5, 6, 7] -> "#3, #5–7".
	 */
	static numberList(nums: number[]): string {
		const runs: [number, number][] = [];
		nums.forEach(n => {
			const last = runs[runs.length - 1];
			if (last && n === last[1] + 1) last[1] = n;
			else runs.push([n, n]);
		});
		return runs.map(([a, b]) => (a === b ? `#${a}` : `#${a}–${b}`)).join(', ');
	}

	/**
	 * Series numbers as words read them, runs joined: "5", "5, 7–9" (numberList without its #s).
	 */
	static numbersText(nums: number[]): string {
		return Series.numberList(nums).replace(/#/g, '');
	}

	/**
	 * The series numbers from 1 to `total` that none of `books` covers, e.g. [3, 5]. A boxed set
	 * ("4-6") covers each number in it; a novella such as "2.5" covers none, so it does not hide a
	 * missing book 2. Returns null when `total` is not a count (e.g. "many" or no series info), or is over
	 * TOTAL_MAX, which is taken for a typo (Check warns of it), so it never lists millions of numbers.
	 */
	static missingNumbers(books: readonly {number?: string}[], total: unknown): number[] | null {
		if (typeof total !== 'number' || !(Number.isInteger(total) && total > 0)) return null;
		if (total > Series.TOTAL_MAX) return null;
		const owned = new Set();
		for (const b of books) {
			const range = Series.bounds(b.number);
			if (!range || !range.every(Number.isInteger)) continue;
			for (let n = range[0]; n <= Math.min(range[1], total); n++) owned.add(n);
		}
		const missing = [];
		for (let n = 1; n <= total; n++) if (!owned.has(n)) missing.push(n);
		return missing;
	}

	/**
	 * The name an import gives a box set's title it doesn't know yet: "Ember, Book 2".
	 */
	static boxSetTitle(series: string, number: number | string): string {
		return `${series}, Book ${number}`;
	}

	// ------------------------------------------------------------------ a series in a title
	/**
	 * "Frosted (Blaze, #6; Dana O'Hare, #1)" -> ["Frosted", "Blaze", "6"]; a box set's "(Ember, #1-3)" gives "1-3".
	 */
	static parseTitle(raw: string): [string, string | null, string | null] {
		const m = PAREN.exec(raw.trim());
		if (!m) return [raw.trim(), null, null];
		const clean = m[1].trim(),
			inner = m[2].trim();
		const first = inner.split(';')[0].trim(); // only the first series when several are listed
		const comma = first.lastIndexOf(',');
		const name = comma >= 0 ? first.slice(0, comma) : '';
		const tail = comma >= 0 ? first.slice(comma + 1) : first;
		if (name && SERIES_MARKER.test(tail)) {
			const num = PAREN_NUMBER.exec(tail);
			return [clean, name.trim(), num ? rangeText(num[0]) : null];
		}
		const m2 = new RegExp('^(.*?)\\s*#\\s*(' + PAREN_NUMBER.source + ')$').exec(first);
		if (m2) return [clean, m2[1].trim(), rangeText(m2[2])];
		return [clean, first, null];
	}

	/**
	 * "Title: Series, Book 3" -> ["Title", "Series", "3"], or null.
	 */
	static parseColonTitle(raw: string): [string, string, string] | null {
		const m = COLON_SERIES.exec(raw);
		if (!m) return null;
		const word = NUMBER_WORDS.indexOf(m[3].toLowerCase());
		return [m[1].trim(), m[2].trim(), word >= 0 ? String(word) : m[3]];
	}

	/**
	 * Split a series and number off a title written as "Title: Series, Book 3" or "Title (Series, #3)".
	 * Returns [title, series, number], or null when the title names no series with a number.
	 */
	static splitTitle(raw: string): [string, string | null, string | null] | null {
		raw = Text.tidy(raw);
		const colon = Series.parseColonTitle(raw);
		if (colon) return colon;
		if (!PAREN.test(raw)) return null;
		const parts = Series.parseTitle(raw);
		return parts[1] && parts[2] ? parts : null;
	}
}
