// Home (index.html), where the app opens: the book you are listening to now, as the on-air card (its cover, where
// you are on a bar, Save place, Finished today and Stop listening, which listening.ts shares with a book's page);
// the next book of each series you are listening to; the books missing from the series you listen to or wait on;
// and what you finished last, as covers; and a line of this year's listens, which links to Insights. An empty
// catalog opens on Start your catalog, the three ways in. It reads the series' records and only the books it shows
// (and, for This year, the books listened to this year and their editions). Addresses of
// the list of every series it was before (#q=..., #missing, #reading=...) go to the Library, and those of the pages
// it showed before that (#series=..., #book=..., #books...) to where they are now. Loading and saving live in store.ts.
import {Series} from './modules/series.js';
import {CatalogRecords} from './modules/catalog-records.js';
import type {SeriesRecord} from './modules/catalog-records.js';
import {CatalogStats} from './modules/catalog-stats.js';
import type {YearListens} from './modules/catalog-stats.js';
import type {CatalogReader} from './modules/catalog-database.js';
import type {Book} from './modules/book.js';
import {
	CATALOG,
	loadRecords,
	queryCatalog,
	afterSaving,
	startPage,
	bookPageHref,
	seriesPageHref,
	editPageHref,
	hashParts,
	hashText,
	hashOf,
} from './store.js';
import {byId, spell, spellParts, plural, hoursText, buildElement, fillElement, dateText} from './dom.js';
import type {Child} from './dom.js';
import {coverImage, movingCover, drawnCover, seriesLine, byLine, bookTile} from './book-list.js';
import {catalogIcon} from './id-fields.js';
import {onAirLine, listeningProgress, listeningControls, startReading} from './listening.js';
import type {Redraw} from './listening.js';

/** How many books Recently finished shows: the last ones you listened to, a page of them. */
export const RECENT = 10;

/**
 * What Home shows, read from the stored catalog: how many books and series there are, the ids of the books you
 * are listening to, the next book of each series you are listening to, the series you listen to or wait on that
 * lack books (by number, or that have no total), the books you listened to last, latest first, and this year's
 * listens (null when no book has a date listened).
 */
export type HomeView = {
	books: number;
	series: number;
	listening: string[];
	upNext: {series: SeriesRecord; book: string}[];
	missing: {series: SeriesRecord; numbers: number[]}[];
	recent: string[];
	year: YearListens | null;
};
export let VIEW: HomeView = {books: 0, series: 0, listening: [], upNext: [], missing: [], recent: [], year: null};

/**
 * The book of a series to listen to next: the first numbered title after the latest one you have listened to or
 * are listening to (a box set counts by its last number), unless you are listening to it already; the first title
 * when you have listened to none. Null when the series has no such book.
 * @param keys the series' books as its bySeries index has them ([seriesId, isCollection, numberKey, numberEnd,
 * sortTitle, id], and the id), in its order
 * @param heard the ids of the books with a date listened, or that you are listening to now
 * @param listening the ids of the books you are listening to now
 */
export function nextInSeries(
	keys: [IDBValidKey, IDBValidKey][],
	heard: Set<string>,
	listening: Set<string>,
): string | null {
	const numbered = keys
		.map(([key, id]) => ({key: key as [string, number, number, number], id: String(id)}))
		.filter(x => x.key[2] !== CatalogRecords.UNNUMBERED);
	let latest = -Infinity;
	for (const x of numbered) if (heard.has(x.id)) latest = Math.max(latest, x.key[3]);
	const next = numbered.find(x => x.key[1] === 0 && x.key[2] > latest && !listening.has(x.id));
	return next ? next.id : null;
}

/**
 * What Home shows (see HomeView), from the indexes' keys and the series' records, without reading any book.
 */
async function readHome(r: CatalogReader): Promise<HomeView> {
	const series = (await r.all('series', 'byName')).map(record => CatalogRecords.withSeriesStatus(record));
	const listening = (await r.allKeys('books', 'readYears', CatalogRecords.READING)).map(String);
	const undated = (await r.allKeys('books', 'readYears', CatalogRecords.UNDATED)).map(String);
	const dated = (await r.indexKeys('books', 'byLastRead')).map(([, id]) => String(id));
	const heard = new Set([...dated, ...undated, ...listening]);
	const now = new Set(listening);
	const upNext: HomeView['upNext'] = [];
	for (const s of series.filter(x => Series.listeningOf(x.status) === 'reading')) {
		const keys = await r.indexKeys('books', 'bySeries', r.keyRange.bound([s.id], [s.id, []]));
		const book = nextInSeries(keys, heard, now);
		if (book !== null) upNext.push({series: s, book});
	}
	const missing = series
		.filter(s => {
			const listening = Series.listeningOf(s.status);
			return (listening === 'reading' || listening === 'waiting') && (s.missing?.length || s.total === undefined);
		})
		.map(s => ({series: s, numbers: s.missing || []}));
	return {
		books: await r.count('books'),
		series: series.length,
		listening,
		upNext,
		missing,
		recent: [...dated].reverse().slice(0, RECENT),
		year: dated.length ? await CatalogStats.readYear(r, String(new Date().getFullYear())) : null,
	};
}

/**
 * Read what Home shows from the stored catalog, and the books it shows.
 */
async function loadView(): Promise<void> {
	VIEW = await queryCatalog(readHome);
	await loadRecords({books: [...VIEW.listening, ...VIEW.upNext.map(x => x.book), ...VIEW.recent]});
}

/**
 * Read what Home shows again from the stored catalog, once the saves asked for are done (after a change here, or
 * another tab's).
 * @returns once it is drawn
 */
export function refreshView(): Promise<void> {
	return afterSaving(async () => {
		await loadView();
		render();
	});
}

/** How listening.ts draws Home again after a change of what you listen to. */
const PAGE: Redraw = {render: () => render(), refresh: () => refreshView()};

/** The books of `ids` that the page holds, in that order. */
const booksOf = (ids: string[]): Book[] => ids.map(id => CATALOG.book(id)).filter(b => b !== undefined);

export function render() {
	const year = byId('homeYear');
	if (!VIEW.books && !CATALOG.books.length) {
		byId('subtitle').textContent = spell('Your catalog is empty');
		year.hidden = true;
		fillElement(byId('results'), startCatalog());
		return;
	}
	byId('subtitle').textContent = spell('{books} and {series}', {
		books: plural(VIEW.books, 'audiobook'),
		series: plural(VIEW.series, 'series', 'series'),
	});
	year.hidden = !VIEW.year;
	if (VIEW.year) fillElement(year, yearLine(VIEW.year));
	fillElement(
		byId('results'),
		listeningNow(),
		buildElement('div', {class: 'homeCols'}, upNext(), missingBooks()),
		recentlyFinished(),
	);
}

/**
 * This year's listens and the hours they took where the length is known, as a link to Insights.
 */
function yearLine(y: YearListens): HTMLElement {
	return buildElement(
		'a',
		{href: 'insights.html'},
		buildElement('span', {class: 'icon i-insights', 'aria-hidden': 'true'}),
		!y.listens
			? spell('This year: no listens with a date yet')
			: y.minutes > 0
				? spell('This year: {listens}, {hours}', {
						listens: plural(y.listens, 'listen'),
						hours: hoursText(y.minutes),
					})
				: spell('This year: {listens}', {listens: plural(y.listens, 'listen')}),
	);
}

/**
 * An empty catalog's Home: Start your catalog, with its three ways in, each a card: your library from another
 * catalog (with their marks, the catalogs Import & sync has, which the page's template names), a backup or another
 * device's catalog, or a book by hand.
 */
function startCatalog(): HTMLElement {
	const marks = (byId('results').getAttribute('data-catalogs') || '').split(' ').filter(Boolean);
	const card = (id: string, href: string, title: string, about: string, ...more: Child[]): HTMLElement =>
		buildElement(
			'a',
			{class: 'startCard', id, href},
			buildElement('span', {class: 'startTitle'}, title),
			buildElement('span', {class: 'startAbout'}, about),
			more,
		);
	return buildElement(
		'section',
		{class: 'startCatalog', 'aria-labelledby': 'startHead'},
		buildElement('h2', {class: 'startHead', id: 'startHead'}, spell('Start your catalog')),
		buildElement(
			'p',
			{class: 'lede'},
			spell('It lives in this browser. Pick a way in; you can add the others later.'),
		),
		buildElement(
			'div',
			{class: 'startCards'},
			card(
				'startImport',
				'import.html#catalogs',
				spell('Bring in your library'),
				spell('An export or your shelves from another catalog, compared with yours before anything is added'),
				marks.length > 0 &&
					buildElement(
						'span',
						{class: 'startMarks'},
						marks.map(m => catalogIcon(m, false)),
					),
			),
			card(
				'startRestore',
				'import.html#backupPanel',
				spell('Restore or sync'),
				spell('A backup file, or your catalog from another device'),
			),
			card(
				'startAdd',
				'edit.html#add',
				spell('Add a book'),
				spell('By hand, or filled in from its address or ISBN'),
			),
		),
	);
}

/**
 * A part of Home under its heading, and a link at the heading's end when given.
 * @param cls its class
 */
function part(cls: string, heading: string, link: Child, ...children: Child[]): HTMLElement {
	return buildElement(
		'section',
		{class: `homePart ${cls}`},
		buildElement('h2', {class: 'homeHead'}, buildElement('span', {}, heading), link),
		children,
	);
}

/** A quiet line where a part of Home has nothing to show. */
const quiet = (...children: Child[]): HTMLElement => buildElement('p', {class: 'homeQuiet'}, children);

/**
 * The books you are listening to now, each as the on-air card (the last one started first; there is mostly one);
 * when there is none, a quiet line that points to the Library.
 */
function listeningNow(): Child {
	// a book finished or stopped here is gone at once, before it is read again
	const books = booksOf(VIEW.listening)
		.filter(b => b.reading)
		.sort((x, y) => (y.reading?.since || '').localeCompare(x.reading?.since || ''));
	if (!books.length)
		return buildElement(
			'section',
			{class: 'nowCard idle'},
			buildElement('p', {class: 'readingText'}, spell('Not listening to a book now')),
			quiet(
				spellParts('Find the next one in the {library}, and press + Start listening on its page.', {
					library: buildElement('a', {href: 'library.html'}, spell('Library')),
				}),
			),
		);
	return books.map((b, i) => nowCard(b, i));
}

/**
 * A book you are listening to, as Home's on-air card: its cover, since when, its title, series and number, who
 * wrote and narrates it, how far you are, and the place's field with Save place, Finished today and Stop listening.
 * @param i its place among them, which its fields' ids end in
 */
function nowCard(b: Book, i: number): HTMLElement {
	const id = b.id as string;
	const href = bookPageHref(id);
	const cover = coverImage(b, 'large', 'nowCover');
	const leaving = movingCover(cover);
	const by = byLine(b);
	return buildElement(
		'section',
		{class: 'nowCard', style: `--tint: ${drawnCover(b).bg}`, 'data-id': id},
		buildElement('a', {class: 'coverLink', href, tabindex: -1, 'aria-hidden': 'true', onclick: leaving}, cover),
		buildElement(
			'div',
			{class: 'nowText'},
			onAirLine(b),
			buildElement('h2', {class: 'nowTitle'}, buildElement('a', {href, onclick: leaving}, b.title)),
			b.series && buildElement('p', {class: 'nowMeta'}, seriesLine(b)),
			by.length > 0 && buildElement('p', {class: 'nowMeta'}, by),
			listeningProgress(b),
			listeningControls(id, b, PAGE, `-${i}`),
		),
	);
}

/**
 * A row of Home's lists: what it shows on the left (a small cover, or a dashed slot), its title and a line under
 * it, and an action on the right.
 */
function row(left: Child, title: Child, about: Child, action: Child): HTMLElement {
	return buildElement(
		'li',
		{class: 'homeRow'},
		left,
		buildElement(
			'div',
			{class: 'homeRowText'},
			buildElement('span', {class: 'homeRowTitle'}, title),
			buildElement('span', {class: 'homeRowMeta'}, about),
		),
		action,
	);
}

/**
 * The next book of each series you are listening to (see nextInSeries), with + Start listening.
 */
function upNext(): HTMLElement {
	const rows = VIEW.upNext.flatMap(({book}) => {
		const b = CATALOG.book(book);
		if (!b || b.reading) return [];
		const id = b.id as string;
		const href = bookPageHref(id);
		const cover = coverImage(b, 'small', 'rowCover');
		const leaving = movingCover(cover);
		return [
			row(
				buildElement(
					'a',
					{class: 'coverLink', href, tabindex: -1, 'aria-hidden': 'true', onclick: leaving},
					cover,
				),
				buildElement('a', {href, onclick: leaving}, b.title),
				seriesLine(b),
				buildElement(
					'button',
					{type: 'button', class: 'btn small startNext', onclick: () => startReading(id, PAGE)},
					spell('+ Start listening'),
				),
			),
		];
	});
	return part(
		'upNext',
		spell('Up next in your series'),
		null,
		rows.length
			? buildElement('ul', {class: 'homeRows'}, rows)
			: quiet(spell('Set a series to Listening on its page, and its next book shows here.')),
	);
}

/**
 * The series you are listening to or waiting on that lack books: the numbers up to their total you don't have
 * (with the series' note), or no total at all. Ask the catalogs opens the series' Edit page, which asks them.
 */
function missingBooks(): HTMLElement {
	const rows = VIEW.missing.map(({series, numbers}) => {
		const name = buildElement('a', {href: seriesPageHref(series.id)}, series.name);
		return row(
			buildElement('span', {class: 'slot', 'aria-hidden': 'true'}, numbers.length ? String(numbers[0]) : '?'),
			numbers.length
				? spellParts(numbers.length > 1 ? '{series}, books {numbers}' : '{series}, book {numbers}', {
						series: name,
						numbers: Series.numbersText(numbers),
					})
				: name,
			numbers.length ? series.note || spell('Not in your catalog') : spell('How many books? No total yet'),
			buildElement(
				'a',
				{class: 'btn small', href: editPageHref(series.id), title: spell('Ask the other catalogs about it')},
				spell('Ask the catalogs'),
			),
		);
	});
	return part(
		'missingBooks',
		spell('Missing from your series'),
		null,
		rows.length
			? buildElement('ul', {class: 'homeRows'}, rows)
			: quiet(spell('No books missing from the series you listen to or wait on.')),
	);
}

/**
 * The books you listened to last, latest first, as covers with the date in words.
 */
function recentlyFinished(): HTMLElement {
	const books = booksOf(VIEW.recent);
	return part(
		'recent',
		spell('Recently finished'),
		books.length > 0 &&
			buildElement(
				'a',
				{
					class: 'homeAll',
					href:
						'library.html' +
						hashOf([
							['view', 'books'],
							['sort', 'read'],
						]),
				},
				spell('All you listened to'),
			),
		books.length
			? buildElement(
					'div',
					{class: 'shelf'},
					books.map(b => bookTile(b, [[dateText([...b.read].sort()[b.read.length - 1] || '')]])),
				)
			: quiet(spell("No dates listened yet: + Listened today on a book's page adds one.")),
	);
}

// ------------------------------------------------------------------ the address
// Home has no address of its own. It was the list of every series (#q=gull&missing&reading=waiting), whose
// addresses go to the Library now; and before that it showed a series (#series=<id or name>, #standalone), every
// book (#books&q=...) and a book (#book=<id>), whose addresses go to their pages.

/**
 * Where an address of index.html from before goes now: the Library, a series' page or a book's page; null when
 * it is Home's.
 */
export function movedAddress(hash: string): string | null {
	const p = hashParts(hash);
	if (p.has('standalone')) return 'series.html' + hashOf([['standalone', true]]);
	const series = hashText(p, 'series');
	if (series) return 'series.html' + hashOf([['series', series]]);
	const book = hashText(p, 'book');
	if (book) return 'book.html' + hashOf([['book', book]]);
	if (p.has('books'))
		return (
			'library.html' +
			hashOf([
				['view', 'books'],
				...['q', 'author', 'genre', 'read', 'sort'].map(k => [k, hashText(p, k)] as [string, string]),
			])
		);
	if (['q', 'missing', 'reading'].some(k => p.has(k)))
		return (
			'library.html' +
			hashOf([
				['q', hashText(p, 'q')],
				['missing', p.get('missing') === true],
				['reading', hashText(p, 'reading')],
			])
		);
	return null;
}

// An address followed here from before (a bookmark, a link): where it goes now.
addEventListener('hashchange', () => {
	const moved = movedAddress(location.hash);
	if (moved) location.replace(moved);
});

const MOVED = movedAddress(location.hash);
if (MOVED) location.replace(MOVED);
export const READY = MOVED
	? Promise.resolve()
	: startPage(
			async () => {
				await afterSaving(async () => {
					await loadView();
					render();
				});
			},
			{refresh: () => refreshView()},
		);
