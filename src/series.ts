// A series' page (series.html#series=<id>): a band tinted with the series' colors (its covers fanned, its name,
// authors, how much of it you have, where you are with it, Edit and + Add a book, its pages elsewhere), then its
// books as a tracklist, a row each in order, with a dashed row for each number you don't have, and its box sets
// after. #standalone is the same page for the books in no series. The list of every series is the Library's
// (library.html, library.ts); the book cards and covers are book-list.ts's; loading and saving live in store.ts.
import {Series} from './modules/series.js';
import type {SeriesReading} from './modules/series.js';
import {Cover} from './modules/cover.js';
import type {Book} from './modules/book.js';
import {
	CATALOG,
	loadRecords,
	queryCatalog,
	afterSaving,
	startPage,
	idFromAddress,
	bookPageHref,
	editPageHref,
	hashParts,
	hashText,
	hashOf,
	setAddress,
	persist,
} from './store.js';
import {byId, fieldById, spell, spellParts, plural, buildElement, fillElement, showIoStatus, datesText} from './dom.js';
import type {Child} from './dom.js';
import {
	BookList,
	STANDALONE,
	readOrdered,
	readingOptions,
	seriesLinks,
	totalText,
	watchCoversBox,
	showEmptyCatalog,
	seriesOrder,
	coverImage,
	movingCover,
	authorLinks,
	bookMinutes,
	lengthText,
	showMoreButton,
} from './book-list.js';

// Series are known by the ids they are stored under, so a series renamed (here or in another tab) is still the one shown.
export let SERIES_FILTER: string | null = null; // the id of the series shown, STANDALONE, or null when the address names none

// The page holds only what it shows, read from the stored catalog by loadView(): the books of the series shown
// (50 at a time, as Show more draws more), and its record.
const LIST = new BookList(() => true);
export let TOTAL_BOOKS = 0;
// How many covers the band fans out at most.
const FANNED = 3;

/** @returns the name of the series SERIES_FILTER shows, if it shows one */
function shownSeriesName(): string | null {
	return SERIES_FILTER === null || SERIES_FILTER === STANDALONE
		? null
		: (CATALOG.nameOf('series', SERIES_FILTER) ?? null);
}

/**
 * Show what SERIES_FILTER says, once the saves asked for are done and it is read.
 * @returns once it is drawn
 */
function showView(): Promise<void> {
	return afterSaving(async () => {
		await loadView();
		render();
	});
}

/**
 * Read what the page shows from the stored catalog: the books of the series shown (at least `showing` of them, so
 * a redraw after an edit shows as many as before), and the series' record.
 */
async function loadView(showing: number = 0): Promise<void> {
	await resolveAddress();
	TOTAL_BOOKS = await queryCatalog(r => r.count('books'));
	const series = SERIES_FILTER;
	if (series === null) return;
	await LIST.show(await queryCatalog(r => readOrdered(r, series)), showing);
	if (series !== STANDALONE) await loadRecords({series: [series]});
}

/**
 * A series named in the address the way addresses had it before (by its name): the id it is stored under,
 * put in the address instead.
 */
async function resolveAddress(): Promise<void> {
	if (SERIES_FILTER === null || SERIES_FILTER === STANDALONE) return;
	const text = SERIES_FILTER;
	const id = await queryCatalog(async r => {
		if (await r.count('series', undefined, text)) return text;
		const [rec] = await r.all('series', 'name', text);
		return rec ? rec.id : text;
	});
	if (id !== text) {
		SERIES_FILTER = id;
		setAddress('replace', addressNow());
	}
}

/**
 * Read what the page shows again from the stored catalog, once the saves asked for are done (after an
 * edit, or another tab's), keeping as many books shown as there were.
 */
export function refreshView(): Promise<void> {
	return afterSaving(async () => {
		await loadView(LIST.showing);
		render();
	});
}

// The Show more button at the end of a series' books.
export const showMore = () => LIST.showMore(render);

export function render() {
	if (!TOTAL_BOOKS && !CATALOG.books.length) {
		showEmptyCatalog();
		byId('seriesReadingBox').hidden = true;
		byId('seriesEdit').hidden = true;
		return;
	}
	const standalone = SERIES_FILTER === STANDALONE;
	const name = shownSeriesName();
	const label = standalone ? spell('Standalone books') : name || spell('No such series');
	byId('pageTitle').textContent = label;
	document.title = spell('{page} — Audiobook Catalog', {page: label});
	const books = LIST.books().filter(b => (standalone ? !b.series : b.series === name));
	renderBand(name, books);
	fillElement(byId('results'), tracklist(name, books));
}

/**
 * The series' band: tinted with its covers' palette, its covers fanned, its authors, how much of it you have,
 * where you are with it, Edit, + Add a book and its pages elsewhere. The Standalone books' has no tint, no
 * listening status and no Edit, as they are no series.
 */
function renderBand(name: string | null, books: Book[]) {
	const standalone = SERIES_FILTER === STANDALONE;
	const info = name !== null ? CATALOG.seriesInfo(name) : undefined;
	const band = byId('seriesBand');
	if (name !== null && SERIES_FILTER !== null)
		band.setAttribute('style', `--tint: ${Cover.palette(SERIES_FILTER).bg}`);
	else band.removeAttribute('style');
	const fanned = [...books.filter(b => !b.isCollection()), ...books.filter(b => b.isCollection())].slice(0, FANNED);
	const fan = byId('seriesFan');
	fan.className = `fan fan-${fanned.length}`;
	fillElement(
		fan,
		fanned.map(b => coverImage(b, 'large', 'fanned')),
	);
	const authors = standalone ? [] : [...new Set(books.flatMap(b => b.authors))];
	fillElement(byId('seriesAuthors'), authorLinks(authors));
	byId('seriesAuthors').hidden = !authors.length;
	byId('subtitle').textContent = standalone
		? plural(LIST.ids.length, 'standalone book')
		: name !== null
			? seriesText(name)
			: '';

	const reading = info?.reading ?? '';
	const box = byId('seriesReadingBox');
	box.hidden = name === null;
	box.className = reading ? `seriesReading pill ${reading}` : 'seriesReading pill';
	fieldById('seriesReading').value = reading;
	const edit = byId('seriesEdit');
	edit.hidden = name === null;
	if (name !== null && SERIES_FILTER !== null) edit.setAttribute('href', editPageHref(SERIES_FILTER));
	// books are added to the series shown, starting in it
	byId('toggleAdd').setAttribute(
		'href',
		'edit.html' +
			hashOf([
				['add', true],
				['series', (name !== null && SERIES_FILTER) || ''],
			]),
	);
	const links = info ? seriesLinks(info) : [];
	fillElement(byId('seriesLinks'), links);
	byId('seriesLinks').hidden = !links.length;
	// the series' note goes with its missing books, when it has some (tracklist)
	const note = info && info.note && !(CATALOG.missing(name as string) || []).length ? info.note : '';
	byId('seriesNote').textContent = note;
	byId('seriesNote').hidden = !note;
}

/**
 * What a series' band says of it under its name: how many of its titles you have, of how many released, and
 * whether its author means to write more: "4 of 5 books, ongoing". A box set is no title more.
 * @param name the series'
 */
function seriesText(name: string): string {
	const books = CATALOG.seriesBooks(name);
	const info = CATALOG.seriesInfo(name);
	const owned = Series.owned(books);
	const total = totalText(info);
	const status = info?.status;
	if (!books.length) return total ? spell('No books yet, {total} released', {total}) : spell('No books yet');
	// a total kept as typed, not a number, is said as it is
	const values = {owned, books: /^\d+$/.test(total) ? plural(Number(total), 'book') : total};
	if (total)
		return status === 'complete'
			? spell('{owned} of {books}, complete', values)
			: status === 'ongoing'
				? spell('{owned} of {books}, ongoing', values)
				: spell('{owned} of {books}', values);
	const counted = {books: plural(owned, 'book')};
	return status === 'complete'
		? spell('{books}, complete', counted)
		: status === 'ongoing'
			? spell('{books}, ongoing', counted)
			: spell('{books}', counted);
}

/**
 * The series' books as a tracklist: a row each in order, a dashed row for each number missing (up to its released
 * total, the first with the series' note), then its box sets; or the Standalone books by title, without numbers.
 * Then Show more, when not every book is shown yet.
 */
function tracklist(name: string | null, books: Book[]): Child[] {
	const standalone = SERIES_FILTER === STANDALONE;
	const sorted = standalone ? books : [...books].sort(seriesOrder);
	const titles = sorted.filter(b => standalone || !b.isCollection()),
		sets = sorted.filter(b => !standalone && b.isCollection());
	const missing = (name !== null && CATALOG.missing(name)) || [];
	const note = (name !== null && CATALOG.seriesInfo(name)?.note) || '';
	const rows: HTMLLIElement[] = [];
	let gap = 0;
	const gapRows = (below: number) => {
		while (gap < missing.length && missing[gap] < below) rows.push(gapRow(missing[gap], gap++ ? '' : note));
	};
	for (const b of titles) {
		const n = parseFloat(b.number || '');
		if (!Number.isNaN(n)) gapRows(n);
		rows.push(trackRow(b, standalone));
	}
	// the numbers after the last book shown, once every book is
	if (!LIST.rest) gapRows(Infinity);
	if (!rows.length && !sets.length)
		return [
			buildElement(
				'p',
				{class: 'empty'},
				name === null
					? standalone
						? spell('No books outside a series.')
						: spellParts(
								'There is no such series in the catalog: it may have been renamed or removed. Look for it among {all}.',
								{all: buildElement('a', {href: 'library.html'}, spell('all series'))},
							)
					: spell('No books in {series} yet: + Add a book adds one.', {series: name}),
			),
		];
	return [
		rows.length > 0 && buildElement('ol', {class: standalone ? 'tracklist plain' : 'tracklist'}, rows),
		sets.length > 0 && [
			buildElement('h2', {class: 'trackHead'}, spell(sets.length > 1 ? 'Box sets' : 'Box set')),
			buildElement(
				'ol',
				{class: 'tracklist sets'},
				sets.map(b => trackRow(b, false)),
			),
		],
		showMoreButton(LIST.rest, showMore),
	];
}

/**
 * A book's row in the tracklist: its number, its small cover, its title (a link to its page), its length and when
 * you listened to it (or how far you are into it, now), and a check when you have listened to it; a Standalone
 * book's names its authors too, and has no number.
 */
function trackRow(b: Book, standalone: boolean): HTMLLIElement {
	const id = b.id as string;
	const href = bookPageHref(id);
	const cover = coverImage(b, 'small', 'track');
	const leaving = movingCover(cover);
	return buildElement(
		'li',
		{class: b.reading ? 'track on' : 'track', 'data-id': id},
		!standalone && buildElement('span', {class: 'trackNum'}, b.number || '•'),
		buildElement('a', {class: 'coverLink', href, tabindex: -1, 'aria-hidden': 'true', onclick: leaving}, cover),
		buildElement(
			'div',
			{class: 'trackInfo'},
			buildElement('a', {class: 'trackTitle', href, onclick: leaving}, b.title),
			standalone && b.authors.length > 0 && buildElement('span', {class: 'trackMeta'}, authorLinks(b.authors)),
			buildElement('span', {class: 'trackMeta'}, trackText(b)),
		),
		buildElement(
			'span',
			{class: 'trackMark'},
			b.reading
				? buildElement('span', {class: 'live', 'aria-hidden': 'true'})
				: b.read.length > 0 && buildElement('span', {class: 'icon i-check', 'aria-hidden': 'true'}),
		),
	);
}

/**
 * What a book's row says under its title: its length and when you listened to it ("10 h 42 m, listened Jun 2, 2023
 * and Nov 20, 2025"), or that you are listening to it now and how far you are.
 */
function trackText(b: Book): string {
	if (b.reading) {
		const progress = b.progress();
		return progress === null
			? spell('Listening now')
			: spell('Listening now, {percent}%', {percent: Math.floor(progress * 100)});
	}
	const minutes = bookMinutes(b);
	const values = {length: minutes === null ? '' : lengthText(minutes), dates: datesText(b.read, 'short')};
	if (b.read.length)
		return minutes === null ? spell('Listened {dates}', values) : spell('{length}, listened {dates}', values);
	return minutes === null ? spell('No date listened') : spell('{length}, no date listened', values);
}

/**
 * A dashed row for a number of the series you don't have: "Book 5, not in your catalog", with the series' note.
 */
function gapRow(n: number, note: string): HTMLLIElement {
	return buildElement(
		'li',
		{class: 'track gap'},
		buildElement('span', {class: 'trackNum'}, String(n)),
		buildElement('span', {class: 'coverSlot', 'aria-hidden': 'true'}),
		buildElement(
			'div',
			{class: 'trackInfo'},
			buildElement('span', {class: 'trackTitle'}, spell('Book {number}', {number: n})),
			buildElement('span', {class: 'trackMeta'}, spell('Not in your catalog')),
			note && buildElement('span', {class: 'trackMeta trackNote'}, note),
		),
		buildElement('span', {class: 'trackMark'}),
	);
}

// ------------------------------------------------------------------ the address
// #series=<id> shows a series, by the id it is stored under, so a link holds when it is renamed (an address from
// before, with its name, is still understood); #standalone the books in no series. An address naming neither goes
// to the Library's list of every series. index.html showed a series' page before; its addresses for one come here.

/**
 * The address's #... -> the series it shows (an id, a name from before, or STANDALONE); null when it names none.
 */
function seriesFromHash(hash: string | null): string | null {
	const p = hashParts(hash);
	if (p.has('standalone')) return STANDALONE;
	const series = hashText(p, 'series');
	// by id, or by a name as addresses had them before (loadView finds the id then)
	return series ? (idFromAddress('series', series) ?? series) : null;
}

/** @returns the address of what is shown now */
function addressNow(): string {
	return hashOf(SERIES_FILTER === STANDALONE ? [['standalone', true]] : [['series', SERIES_FILTER || '']]);
}

/**
 * Show a series (an id, or STANDALONE), recorded in the address: a new history entry, so Back returns to the one
 * before. Going to another series starts at the top of the page.
 * @returns once it is drawn
 */
export function openSeries(series: string): Promise<void> {
	const moved = series !== SERIES_FILTER;
	SERIES_FILTER = series;
	const drawn = showView();
	if (addressNow() !== location.hash) setAddress('push', addressNow());
	if (moved && typeof scrollTo === 'function') scrollTo(0, 0);
	return drawn;
}

// Back and forward (and an address typed, pasted or followed): show what the address says, or, when it names no
// series, the list of every series.
function showAddress() {
	const series = seriesFromHash(location.hash);
	if (series === null) {
		location.replace('library.html');
		return;
	}
	SERIES_FILTER = series;
	showView();
}
addEventListener('popstate', showAddress);
addEventListener('hashchange', showAddress);

fillElement(byId('seriesReading'), readingOptions(spell('No listening status')));
byId('seriesReading').addEventListener('change', () => setReading(fieldById('seriesReading').value));

/** What the series' page says when you say where you are with it. */
const READING_SAVED: Record<SeriesReading, string> = {
	reading: 'Listening to {series} now.',
	waiting: 'Waiting for the next book of {series}.',
	paused: 'Paused {series}, to come back to it.',
	planned: 'Meaning to start {series}.',
	finished: 'Finished {series}.',
	dropped: 'Dropped {series}.',
};

/**
 * Where you are with the series shown, as its picker in the band says ('' for not set): saved at once, with Undo.
 */
export function setReading(value: string) {
	const id = SERIES_FILTER;
	const name = shownSeriesName();
	if (id === null || name === null) return;
	const reading = Series.isReading(value) ? value : undefined;
	const before = CATALOG.series.get(id)?.reading;
	if (reading === before) return;
	const put = (to: SeriesReading | undefined) => {
		const info = CATALOG.series.get(id) || new Series(name);
		info.reading = to;
		// a series left with no info keeps none, as the Edit page leaves it
		if (Object.keys(info.toJSON()).length) CATALOG.series.set(id, info);
		else CATALOG.series.delete(id);
		persist();
		refreshView();
	};
	put(reading);
	showIoStatus(
		spell(reading ? READING_SAVED[reading] : 'No listening status for {series}.', {series: name}),
		false,
		() => put(before),
	);
}
watchCoversBox(() => render());

// The page starts on what the address shows (a link, a bookmark, or Back from another page); an address naming no
// series goes to the list of them.
const START = seriesFromHash(location.hash);
if (START === null) location.replace('library.html');
export const READY =
	START === null
		? Promise.resolve()
		: startPage(
				async () => {
					SERIES_FILTER = seriesFromHash(location.hash);
					const drawn = showView();
					setAddress('replace', addressNow());
					await drawn;
				},
				{refresh: () => refreshView()},
			);
