// What the pages that show books share (Home, index.html and home.ts; the Library, library.html and library.ts; a
// series' page, series.html and series.ts; a book's page, book.html and book.ts; and the people's and places' pages):
// the book cards and tiles and their drawn covers, the lists of books grouped by series, and the links on them.
import {Text} from './modules/text.js';
import {Book} from './modules/book.js';
import type {Edition} from './modules/edition.js';
import {Series} from './modules/series.js';
import type {SeriesReading} from './modules/series.js';
import {CatalogRecords} from './modules/catalog-records.js';
import {Cover} from './modules/cover.js';
import type {CoverSize, DrawnCover} from './modules/cover.js';
import type {CatalogReader} from './modules/catalog-database.js';
import {
	CATALOG,
	loadRecords,
	afterSaving,
	authorPageHref,
	narratorPageHref,
	bookPageHref,
	seriesPageHref,
	standalonePageHref,
} from './store.js';
import {byId, spell, spellParts, plural, buildElement, fillElement, joined, datesText, dateText} from './dom.js';
import {externalLinks, webLinks} from './id-fields.js';
import type {Child} from './dom.js';

// How many books a list draws at a time; Show more draws more.
const PAGE_SIZE = 50;
// The series filter's value for the books in no series.
export const STANDALONE = '__standalone__';

/**
 * Names, each a link to the address `href` gives it, joined with commas.
 */
export const nameLinks: (names: string[], href: (name: string) => string) => Child[] = (names, href) =>
	joined(
		names.map(x => buildElement('a', {href: href(x)}, x)),
		', ',
	);
/**
 * Authors' names, each a link to their page.
 */
export const authorLinks: (names: string[]) => Child[] = names => nameLinks(names, authorPageHref);
/**
 * Narrators' names, each a link to their page.
 */
export const narratorLinks: (names: string[]) => Child[] = names => nameLinks(names, narratorPageHref);
/**
 * A series' status, as a tag after a space; nothing when the status is unknown.
 */
export const statusTag = (status: string | undefined): Child[] =>
	status
		? [
				' ',
				buildElement(
					'span',
					{class: `status ${status}`},
					spell(status === 'complete' ? 'complete' : 'ongoing'),
				),
			]
		: [];
/** Where you are with a series, as its field and the filters offer it. */
export const READING_CHOICES: Record<SeriesReading, string> = {
	reading: 'Listening now',
	waiting: 'Waiting for the next book',
	paused: 'Paused, to come back to',
	planned: 'Meaning to start it',
	finished: 'Finished it',
	dropped: 'Dropped it',
};
/** Where you are with a series, as its tag says it. */
const READING_TAGS: Record<SeriesReading, string> = {
	reading: 'listening now',
	waiting: 'waiting for more',
	paused: 'paused',
	planned: 'to listen to',
	finished: 'finished',
	dropped: 'dropped',
};
/**
 * Where you are with a series, as a tag after a space; nothing when it isn't set.
 */
export const readingTag = (reading: SeriesReading | undefined): Child[] =>
	reading
		? [
				' ',
				buildElement(
					'span',
					{class: `status mine mine-${reading}`, title: spell(READING_CHOICES[reading])},
					spell(READING_TAGS[reading]),
				),
			]
		: [];
/** Where you are with a series, as its pill says it, in a word. */
const READING_PILLS: Record<SeriesReading, string> = {
	reading: 'Listening',
	waiting: 'Waiting',
	paused: 'Paused',
	planned: 'Planned',
	finished: 'Finished',
	dropped: 'Dropped',
};
/**
 * Where you are with a series, as a pill in its hue with its dot ("Listening"); nothing when it isn't set.
 */
export const readingPill = (reading: SeriesReading | undefined): HTMLElement | false =>
	!!reading &&
	buildElement(
		'span',
		{class: `pill ${reading}`, title: spell(READING_CHOICES[reading])},
		buildElement('span', {class: 'dot', 'aria-hidden': 'true'}),
		spell(READING_PILLS[reading]),
	);
/**
 * Whether a series' author means to write more, as a plain pill ("Ongoing", "Complete"); nothing when unknown.
 */
export const statusPill = (status: string | undefined): HTMLElement | false =>
	!!status && buildElement('span', {class: 'pill'}, spell(status === 'complete' ? 'Complete' : 'Ongoing'));
/**
 * The options of a field of where you are with a series: `first` (its value '', as it says), each of
 * Series.READINGS, then the `last` ones given ([value, text]).
 */
export const readingOptions = (first: string, last: [string, string][] = []): HTMLOptionElement[] =>
	[['', first] as [string, string], ...Series.READINGS.map(r => [r, spell(READING_CHOICES[r])]), ...last].map(
		([value, text]) => buildElement('option', {value}, text),
	);
/** the series' pages in external catalogs, then its other links (by their sites' names) */
export const seriesLinks: (info: Series) => Child[] = info =>
	[...externalLinks(info.external, 'series'), ...webLinks(info.links)].map(a => [' ', a]);
/**
 * A series' released total as its info has it (as typed, should it not be a number).
 */
export const totalText = (info: Series | undefined): string => String(info?.toJSON().total ?? '');

/**
 * A series' books by number, unnumbered ones first, and its collections (box sets, "1-3") last.
 */
export function seriesOrder(a: Book, b: Book): number {
	const last = (x: Book) => (Series.range(x.number) || [0, 0])[1];
	return (
		Number(a.isCollection()) - Number(b.isCollection()) ||
		(parseFloat(a.number || '') || 0) - (parseFloat(b.number || '') || 0) ||
		last(a) - last(b)
	);
}

/**
 * "3 owned + 1 box set": a box set kept as its own book is not one more title.
 */
function ownedText(books: Book[]): string {
	const sets = books.filter(b => b.isCollection()).length;
	return sets
		? spell('{owned} owned + {sets}', {owned: Series.owned(books), sets: plural(sets, 'box set')})
		: spell('{owned} owned', {owned: Series.owned(books)});
}

/**
 * An edition as one line, as Edition.format() writes it but with its labels spelled for the page.
 */
export function editionText(ed: Edition): string {
	return ed
		.parts()
		.map(([, label, value]) => (label ? `${spell(label)} ${value}` : value))
		.join('; ');
}

/**
 * The narrators of a book's editions, each edition's together, as links: [[Ann Vale, Bo Reed], [Cy Hale]].
 */
function narratorGroups(b: Book): Child[][] {
	return [
		...new Map(
			b.editions.filter(ed => ed.narrators.length).map(ed => [Text.namesText(ed.narrators), ed.narrators]),
		).values(),
	].map(narratorLinks);
}

/**
 * Who wrote a book and who narrates it, as links: "Ann Vale, narrated by Bo Reed / Cy Hale" (each edition's
 * narrators together); nothing when it names neither.
 */
export function byLine(b: Book): Child[] {
	const narrators = joined(narratorGroups(b), ' / ');
	if (b.authors.length && narrators.length)
		return spellParts('{authors}, narrated by {narrators}', {authors: authorLinks(b.authors), narrators});
	if (b.authors.length) return authorLinks(b.authors);
	return narrators.length ? spellParts('Narrated by {narrators}', {narrators}) : [];
}

/**
 * A book's series and number, its series a link to the series' page: "The Lantern Coast, book 1", a box set's
 * "The Orchard Cycle, books 2-3"; nothing for a book in no series.
 */
export function seriesLine(b: Book): Child[] {
	if (!b.series) return [];
	const series = buildElement('a', {href: seriesPageHref(CATALOG.idFor('series', b.series))}, b.series);
	if (!b.number) return [series];
	return spellParts(b.isCollection() ? '{series}, books {number}' : '{series}, book {number}', {
		series,
		number: b.number,
	});
}

/**
 * A length in words, "10 h 42 m", "45 m".
 */
export function lengthText(minutes: number): string {
	const values = {hours: Math.floor(minutes / 60), minutes: minutes % 60};
	if (!values.hours) return spell('{minutes} m', values);
	return values.minutes ? spell('{hours} h {minutes} m', values) : spell('{hours} h', values);
}

/**
 * A book's length in minutes: its first edition's with one (editions are kept earliest first), or null.
 */
export function bookMinutes(b: Book): number | null {
	const ed = b.editions.find(x => x.minutes !== undefined && Number.isInteger(x.minutes) && x.minutes > 0);
	return ed ? (ed.minutes as number) : null;
}

// Covers come from Amazon and Open Library, which then learn the ids asked for, so fetching them can be turned off
// (Covers from other catalogs); the choice is this browser's. Every book has its drawn cover whatever the choice.
const COVERS_KEY = 'audiobook-catalog-covers';
/** @returns whether books show the covers other catalogs have (they do unless turned off) */
function coversShown(): boolean {
	try {
		return localStorage.getItem(COVERS_KEY) !== 'off';
	} catch {
		return true;
	}
}

/**
 * The Covers from other catalogs box of a list: ticked as the choice is, which it changes, and then the list is
 * drawn again.
 */
export function watchCoversBox(redraw: () => void) {
	const box = byId('showCovers') as HTMLInputElement;
	box.checked = coversShown();
	box.addEventListener('change', () => {
		try {
			localStorage.setItem(COVERS_KEY, box.checked ? 'on' : 'off');
		} catch {
			/* the choice holds on this page, just not the next time */
		}
		redraw();
	});
}

/**
 * How a book's cover is drawn (Cover.drawn): by its series' id, so its books match.
 */
export function drawnCover(b: Book): DrawnCover {
	return Cover.drawn({
		id: b.id,
		title: b.title,
		author: b.authors[0],
		series: b.series ? (CATALOG.nameIds.series.get(b.series) ?? b.series) : undefined,
		number: b.number,
	});
}

/**
 * A drawn cover's colors and the place of its circle, as the custom properties its CSS draws it with.
 */
export const coverStyle = (d: DrawnCover): string =>
	`--cover-bg: ${d.bg}; --cover-fg: ${d.fg}; --cover-motif: ${d.motif}; --cover-x: ${d.x}%; --cover-y: ${d.y}%`;

/**
 * A book's cover: always its drawn one (Cover.drawn: its palette, and its number, title and first author as type,
 * which CSS sizes to the cover, showing only the number on a small one), and over it, when covers are fetched,
 * the first of Cover.addresses that loads, faded in once it has (the picture kept hidden until then, so a broken
 * or blank one never shows; when none loads, the drawn cover stays). It pictures what is written beside it, so
 * screen readers pass it over.
 * @param size the size of picture to ask for: 'small' for a list, 'large' for a book's page
 * @param cls more classes, for its size on the page ('card', 'track', 'fanned', 'sleeveCover')
 */
export function coverImage(b: Book, size: CoverSize, cls: string = ''): HTMLElement {
	const d = drawnCover(b);
	const slot = buildElement(
		'span',
		{class: `cover drawn ${size}${cls ? ' ' + cls : ''}`, style: coverStyle(d), 'aria-hidden': 'true'},
		d.number && buildElement('span', {class: 'coverNumber'}, d.number),
		buildElement('span', {class: 'coverTitle'}, d.title),
		d.author && buildElement('span', {class: 'coverAuthor'}, d.author),
	);
	const addresses = coversShown() ? Cover.addresses(b, size) : [];
	if (!addresses.length) return slot;
	let at = 0;
	const next = () => {
		if (++at < addresses.length) img.setAttribute('src', addresses[at]);
		else slot.classList.add('missing');
	};
	const img = buildElement('img', {
		src: addresses[0],
		alt: '',
		loading: 'lazy',
		decoding: 'async',
		referrerpolicy: 'no-referrer',
		onload: () => {
			if (Cover.isCover(img.naturalWidth, img.naturalHeight)) slot.classList.add('loaded');
			else next();
		},
		onerror: next,
	}) as HTMLImageElement;
	slot.append(img);
	return slot;
}

/**
 * What a link to a book's page does as it is followed: its cover (the card's or row's) takes the name the book's
 * page gives its own cover (styles.css), so the browser moves the one into the other; no other cover on the page
 * keeps it. (When less motion is asked for, CSS names none.)
 */
export function movingCover(cover: HTMLElement): () => void {
	return () => {
		for (const other of document.querySelectorAll('.cover.moving')) other.classList.remove('moving');
		cover.classList.add('moving');
	};
}

/**
 * "Also published as The Keeper of Lanterns, Lanterns in the Dark": the titles a book's editions were
 * released under besides its own (Book.alternativeTitles), or nothing when there are none.
 */
export function alsoPublishedAs(titles: string[]): HTMLDivElement | false {
	return (
		titles.length > 0 &&
		buildElement(
			'div',
			{class: 'alsoTitled'},
			spellParts('Also published as {titles}', {
				titles: joined(
					titles.map(t => buildElement('cite', {}, t)),
					', ',
				),
			}),
		)
	);
}

/**
 * A book in a list: its cover, and only what tells it apart (its title, authors, narrators and when you listened
 * to it, in words); its title and cover link to its page. `withSeries` names its series too, in a list not grouped
 * by series. When the search `q` finds it by a title one of its editions was released under, that title is shown
 * too.
 * @param q what was searched for
 * @param shared Book.sharedEditionTest() of the books listed
 */
export function bookCard(
	b: Book,
	withSeries: boolean = false,
	q: string = '',
	shared: (ed: Edition) => boolean = () => false,
): HTMLDivElement {
	const id = b.id as string;
	const href = bookPageHref(id);
	const found = foundBy(b, q, shared);
	const cover = coverImage(b, 'small', 'card');
	const leaving = movingCover(cover);
	const by = byLine(b);
	return buildElement(
		'div',
		{class: 'book', 'data-id': id},
		buildElement('a', {class: 'coverLink', href, tabindex: -1, 'aria-hidden': 'true', onclick: leaving}, cover),
		buildElement(
			'div',
			{class: 'info'},
			buildElement('div', {class: 'title'}, buildElement('a', {href, onclick: leaving}, b.title)),
			alsoPublishedAs(found),
			withSeries && b.series && buildElement('div', {class: 'meta'}, seriesLine(b)),
			by.length > 0 && buildElement('div', {class: 'meta'}, by),
			b.read.length > 0 &&
				buildElement('div', {class: 'read'}, spell('Listened {dates}', {dates: datesText(b.read)})),
			b.reading && buildElement('div', {class: 'reading'}, readingText(b)),
		),
	);
}

/**
 * A book as a tile of a cover grid: its cover, its title (both linking to its page), and `lines` under it (each
 * left out when empty).
 */
export function bookTile(b: Book, lines: Child[][] = []): HTMLDivElement {
	const id = b.id as string;
	const href = bookPageHref(id);
	const cover = coverImage(b, 'small', 'tileCover');
	const leaving = movingCover(cover);
	return buildElement(
		'div',
		{class: b.reading ? 'tile on' : 'tile', 'data-id': id},
		buildElement('a', {class: 'coverLink', href, tabindex: -1, 'aria-hidden': 'true', onclick: leaving}, cover),
		buildElement('a', {class: 'tileTitle', href, onclick: leaving}, b.title),
		lines.filter(line => line.length > 0).map(line => buildElement('div', {class: 'tileMeta'}, line)),
	);
}

/**
 * A book's tile in a list of books: its cover and title, then (`withSeries`, in a list not grouped by series) its
 * series and number, its authors, and when you listened to it, or how far you are now. When the search `q` finds
 * it by a title one of its editions was released under, that title is shown too.
 * @param shared Book.sharedEditionTest() of the books listed
 */
export function listTile(
	b: Book,
	withSeries: boolean = false,
	q: string = '',
	shared: (ed: Edition) => boolean = () => false,
): HTMLDivElement {
	const found = foundBy(b, q, shared);
	return bookTile(b, [
		found.length ? [alsoPublishedAs(found)] : [],
		withSeries ? seriesLine(b) : [],
		authorLinks(b.authors),
		listenedLine(b),
	]);
}

/**
 * When you listened to a book, in short words ("Listened Jun 2, 2023"), or, while you listen to it, how far you are
 * after the on-air dot ("Listening now, 57%"); nothing when neither is known.
 */
export function listenedLine(b: Book): Child[] {
	const progress = b.progress();
	if (b.reading)
		return [
			buildElement('span', {class: 'live', 'aria-hidden': 'true'}),
			progress === null
				? spell('Listening now')
				: spell('Listening now, {percent}%', {percent: Math.floor(progress * 100)}),
		];
	return b.read.length ? [spell('Listened {dates}', {dates: datesText(b.read, 'short')})] : [];
}

/**
 * The titles a book's editions were released under besides its own that hold what was searched for (`q`), when
 * its own title doesn't.
 * @param shared Book.sharedEditionTest() of the books listed
 */
function foundBy(b: Book, q: string, shared: (ed: Edition) => boolean): string[] {
	const wanted = q.trim().toLowerCase();
	return wanted
		? b
				.alternativeTitles(shared)
				.filter(t => t.toLowerCase().includes(wanted) && !b.title.toLowerCase().includes(wanted))
		: [];
}

/**
 * That you are listening to a book now, with since when and where in it you are, as far as they are known:
 * "Listening now since November 20, 2026, at 3:12:45 (42%)". Empty when you aren't.
 */
export function readingText(b: Book): string {
	const r = b.reading;
	if (!r) return '';
	const progress = b.progress();
	const values = {
		since: r.since ? dateText(r.since) : '',
		at: r.at === undefined ? '' : Text.formatTimecode(r.at),
		percent: progress === null ? 0 : Math.floor(progress * 100),
	};
	if (r.since && r.at !== undefined)
		return progress === null
			? spell('Listening now since {since}, at {at}', values)
			: spell('Listening now since {since}, at {at} ({percent}%)', values);
	if (r.since) return spell('Listening now since {since}', values);
	return progress === null
		? spell('Listening now, at {at}', values)
		: spell('Listening now, at {at} ({percent}%)', values);
}

/**
 * The ids of the books in a list, in the order it shows them: the series by name, each in reading order
 * (box sets last), then the books in no series by title; only `series`' (a series' id, or STANDALONE), and
 * only those in `only`, when given. Only the indexes' keys are read, not the books.
 */
export async function readOrdered(
	r: CatalogReader,
	series: string | null,
	only: Set<string> | null = null,
): Promise<string[]> {
	const names: Map<string, string> = new Map(
		(await r.indexKeys('series', 'name')).map(([name, id]) => [String(id), String(name)]),
	);
	const numbered = (n: unknown) => (n === CatalogRecords.UNNUMBERED ? 0 : Number(n));
	const inSeries =
		series === STANDALONE
			? []
			: (await r.indexKeys('books', 'bySeries'))
					.map(([key, id]) => ({id: String(id), key: key as any[]}))
					.filter(x => series === null || x.key[0] === series);
	// as seriesOrder() puts a series' books
	inSeries.sort(
		(x, y) =>
			(names.get(x.key[0]) || '').localeCompare(names.get(y.key[0]) || '') ||
			(x.key[0] < y.key[0] ? -1 : x.key[0] > y.key[0] ? 1 : 0) ||
			x.key[1] - y.key[1] ||
			numbered(x.key[2]) - numbered(y.key[2]) ||
			numbered(x.key[3]) - numbered(y.key[3]),
	);
	const standalone =
		series === null || series === STANDALONE
			? (await r.indexKeys('books', 'standalone')).map(([, id]) => String(id))
			: [];
	const ids = [...inSeries.map(x => x.id), ...standalone];
	return only ? ids.filter(id => only.has(id)) : ids;
}

/**
 * The books a list shows, by id in the order it shows them (`ids`), of which the first `showing` are loaded
 * (each with every book of its series, as the series' heading counts them) and drawn.
 */
export class BookList {
	ids: string[];
	showing: number;
	together: () => boolean;

	/** @param together whether a series' books stay together, so one isn't split between two pages */
	constructor(together: () => boolean) {
		this.ids = [];
		this.showing = 0;
		this.together = together;
	}

	/**
	 * List `ids`, loading the first of them: at least `showing`, so a redraw after an edit shows as many as before.
	 */
	async show(ids: string[], showing: number = 0): Promise<void> {
		this.ids = ids;
		this.showing = 0;
		await this.more(Math.max(showing, PAGE_SIZE));
	}

	/**
	 * Load `count` more of the books listed, or a few more, so a series' books aren't split between two pages.
	 */
	async more(count: number = PAGE_SIZE): Promise<void> {
		const listed = this.ids;
		let end = Math.min(listed.length, this.showing + count);
		const ids = listed.slice(this.showing, end);
		await loadRecords({books: ids});
		const seriesOf: (id: string) => string | undefined = id => {
			const b = CATALOG.book(id);
			return b && b.series;
		};
		const series = [...new Set(ids.map(seriesOf))]
			.filter(x => x !== undefined)
			.map(name => CATALOG.nameIds.series.get(name as string));
		if (series.length) await loadRecords({seriesBooks: series.filter(Boolean) as string[]});
		// the rest of the last series shown, which is loaded now
		const last = ids.length ? seriesOf(ids[ids.length - 1]) : undefined;
		while (this.together() && last !== undefined && end < listed.length && seriesOf(listed[end]) === last) end++;
		this.showing = end;
	}

	/**
	 * The Show more button's: load more of the books listed, once the saves asked for are done, then draw.
	 * @returns once it is drawn
	 */
	showMore(render: () => void): Promise<void> {
		return afterSaving(async () => {
			await this.more();
			render();
		});
	}

	/** @returns how many books listed are not shown yet */
	get rest(): number {
		return this.ids.length - this.showing;
	}

	/**
	 * The books shown, as loaded (one removed meanwhile is gone).
	 */
	books(): Book[] {
		return this.ids
			.slice(0, this.showing)
			.map(id => CATALOG.book(id))
			.filter(Boolean) as Book[];
	}
}

/** How a list of books is laid out: a grid of covers, or a list of cards, a line each. */
export type Layout = 'grid' | 'list';

/**
 * Books as a list draws them: grouped by series, each under its heading (what is kept about it), then the books
 * in no series; or, `sorted`, one list with each book's series. Each book a tile of a cover grid, or (`layout`
 * 'list') a card in a list. Then a Show more button that calls `onMore`, when `more` books are not shown yet. A book
 * the search `q` found by a title one of its editions was released under shows that title.
 */
export function bookGroups(
	books: Book[],
	{
		sorted = false,
		more = 0,
		onMore = () => {},
		q = '',
		layout = 'list',
	}: {
		sorted?: boolean;
		more?: number;
		onMore?: () => void;
		q?: string;
		layout?: Layout;
	} = {},
): Child[] {
	const out: Child[] = [];
	const shared = q ? Book.sharedEditionTest(CATALOG.books) : () => false;
	const grid = layout === 'grid';
	const card: (b: Book, withSeries?: boolean) => HTMLDivElement = (b, withSeries = false) =>
		grid ? listTile(b, withSeries, q, shared) : bookCard(b, withSeries, q, shared);
	const listClass = grid ? 'tiles' : 'cards';
	if (sorted)
		out.push(
			buildElement(
				'div',
				{class: listClass},
				books.map(b => card(b, true)),
			),
		);
	else {
		const groups: Map<string, Book[]> = new Map();
		const standalone: Book[] = [];
		books.forEach(b => {
			if (!b.series) {
				standalone.push(b);
				return;
			}
			const group = groups.get(b.series);
			if (group) group.push(b);
			else groups.set(b.series, [b]);
		});
		[...groups.keys()]
			.sort((a, b) => a.localeCompare(b))
			.forEach(name => {
				const group = (groups.get(name) as Book[]).sort(seriesOrder);
				const info = CATALOG.seriesInfo(name);
				const note: string[] = [];
				if (info) {
					const missing = CATALOG.missing(name);
					if (totalText(info)) note.push(spell('{total} released total', {total: totalText(info)}));
					if (missing && missing.length)
						note.push(spell('missing {numbers}', {numbers: Series.numberList(missing)}));
					if (info.note) note.push(info.note);
				}
				const id = CATALOG.idFor('series', name);
				out.push(
					buildElement(
						'div',
						{class: 'series-group'},
						buildElement(
							'p',
							{class: 'series-title'},
							buildElement('a', {href: seriesPageHref(id)}, name),
							' ',
							buildElement('span', {class: 'n'}, ownedText(group)),
							info && [statusTag(info.status), readingTag(info.reading), seriesLinks(info)],
						),
						note.length > 0 && buildElement('p', {class: 'series-note'}, note.join(' — ')),
						buildElement(
							'div',
							{class: listClass},
							group.map(b => card(b)),
						),
					),
				);
			});
		if (standalone.length) {
			standalone.sort((x, y) => x.title.localeCompare(y.title));
			out.push(
				buildElement(
					'div',
					{class: 'series-group'},
					buildElement(
						'p',
						{class: 'series-title'},
						spellParts('{standalone} {count}', {
							standalone: buildElement('a', {href: standalonePageHref()}, spell('Standalone')),
							count: buildElement('span', {class: 'n'}, plural(standalone.length, 'book')),
						}),
					),
					buildElement(
						'div',
						{class: listClass},
						standalone.map(b => card(b)),
					),
				),
			);
		}
	}
	out.push(showMoreButton(more, onMore));
	return out;
}

/**
 * A list's Show more button, which calls `onMore`, when `more` books are not shown yet; else nothing.
 */
export function showMoreButton(more: number, onMore: () => void): HTMLElement | false {
	return (
		more > 0 &&
		buildElement(
			'p',
			{class: 'more'},
			buildElement(
				'button',
				{type: 'button', id: 'showMore', class: 'btn', onclick: onMore},
				spell('Show {count} more', {count: Math.min(more, PAGE_SIZE)}),
			),
		)
	);
}

// A new catalog, with nothing in it yet: where books come from.
export function showEmptyCatalog() {
	byId('subtitle').textContent = spell('Your catalog is empty');
	// a list's count, where the page has one (a series' page has none)
	const count = document.getElementById('resultCount');
	if (count) count.textContent = '';
	fillElement(
		byId('results'),
		buildElement(
			'p',
			{class: 'empty'},
			spellParts(
				'No books yet. {add}, import your library from another catalog on {import}, or restore a backup there.',
				{
					add: buildElement('a', {href: 'edit.html#add'}, spell('Add one')),
					import: buildElement('a', {href: 'import.html'}, spell('Import & export')),
				},
			),
		),
	);
}
