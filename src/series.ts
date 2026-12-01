// The series page (index.html): every series, and a series' own page (its books, and editing or removing it).
// The book cards and lists are book-list.ts's; loading and saving live in store.ts.
import {Series} from './modules/series.js';
import type {SeriesReading} from './modules/series.js';
import {CatalogRecords} from './modules/catalog-records.js';
import type {SeriesRecord} from './modules/catalog-records.js';
import type {CatalogReader} from './modules/catalog-database.js';
import {
	CATALOG,
	loadRecords,
	queryCatalog,
	afterSaving,
	startPage,
	creditPageHref,
	idFromAddress,
	seriesPageHref,
	standalonePageHref,
	editPageHref,
	hashParts,
	hashText,
	hashOf,
	setAddress,
	persist,
} from './store.js';
import {byId, fieldById, spell, plural, buildElement, fillElement, joined, showIoStatus} from './dom.js';
import type {Child} from './dom.js';
import {
	BookList,
	STANDALONE,
	bookGroups,
	readOrdered,
	statusTag,
	readingTag,
	readingOptions,
	seriesLinks,
	totalText,
	watchCoversBox,
	showEmptyCatalog,
	showBackupNudge,
	watchSearchAndFilters,
	showFilterCount,
} from './book-list.js';

// Series are known by the ids they are stored under, so a series renamed (here or in another tab) is still the one shown.
export let SERIES_FILTER: string | null = null; // the id of the series shown, STANDALONE, or null for every series

// The page holds only what it shows, read from the stored catalog by loadView(): every series' row, or the
// books of the series shown.
/**
 * The series' rows: every series (with books or not), the names of their authors, and how many books are in no series.
 */
export type Overview = {series: SeriesRecord[]; authors: Map<string, string>; standalone: number};
let OVERVIEW: Overview = {series: [], authors: new Map(), standalone: 0};
const FILTERS = ['missingFilter', 'readingFilter']; // what folds away on a phone
// The reading filter's value for the series with no listening status (where you are with them).
const NO_READING = 'none';
const LIST = new BookList(() => true);
export let TOTAL_BOOKS = 0;

/** @returns the name of the series SERIES_FILTER shows, if it shows one */
function shownSeriesName(): string | null {
	return SERIES_FILTER === null || SERIES_FILTER === STANDALONE
		? null
		: (CATALOG.nameOf('series', SERIES_FILTER) ?? null);
}

/**
 * Show what SERIES_FILTER and the search say, once the saves asked for are done and it is read.
 * @returns once it is drawn
 */
function showView(): Promise<void> {
	// a series shown on its own has nothing to search
	byId('controls').style.display = SERIES_FILTER === null ? '' : 'none';
	showFilterCount(FILTERS);
	return afterSaving(async () => {
		await loadView();
		render();
	});
}

/**
 * Read what the page shows from the stored catalog: every series' row, or the books of the series shown
 * (at least `showing` of them, so a redraw after an edit shows as many as before).
 */
async function loadView(showing: number = 0): Promise<void> {
	await resolveAddress();
	TOTAL_BOOKS = await queryCatalog(r => r.count('books'));
	if (SERIES_FILTER === null) {
		OVERVIEW = await queryCatalog(readOverview);
		return;
	}
	const series = SERIES_FILTER;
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
 * The series' rows (see Overview), without reading any book.
 */
async function readOverview(r: CatalogReader): Promise<Overview> {
	const series = await r.all('series', 'byName');
	const people = await r.get('contributors', [...new Set(series.flatMap(s => s.authorIds))]);
	return {
		series,
		authors: new Map(people.map(c => [c.id, c.name])),
		standalone: await r.count('books', 'standalone'),
	};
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
	// a series shown on its own is edited from beside its + Add a book; the Standalone books are no series
	const editBtn = byId('seriesEdit');
	editBtn.hidden = true;
	byId('seriesReadingBox').hidden = true;
	if (!TOTAL_BOOKS && !CATALOG.books.length) {
		showEmptyCatalog();
		return;
	}
	const name = shownSeriesName();
	const label =
		SERIES_FILTER === null
			? null
			: SERIES_FILTER === STANDALONE
				? spell('Standalone books')
				: name || spell('No such series');
	byId('crumb').classList.toggle('show', label !== null);
	byId('crumbLabel').textContent = label || '';
	document.title = label ? spell('{page} — Audiobook Catalog', {page: label}) : spell('Audiobook Catalog');
	// books are added to a series shown, starting in it
	byId('toggleAdd').style.display = SERIES_FILTER === null ? 'none' : '';
	byId('toggleAdd').setAttribute(
		'href',
		'edit.html' +
			hashOf([
				['add', true],
				['series', (name !== null && SERIES_FILTER) || ''],
			]),
	);
	if (SERIES_FILTER === null) {
		renderOverview();
		return;
	}
	if (name !== null) {
		editBtn.hidden = false;
		editBtn.setAttribute('href', editPageHref(SERIES_FILTER));
		byId('seriesReadingBox').hidden = false;
		fieldById('seriesReading').value = CATALOG.seriesInfo(name)?.reading ?? '';
	}

	const books = LIST.books().filter(b => (SERIES_FILTER === STANDALONE ? !b.series : b.series === name));
	byId('subtitle').textContent =
		SERIES_FILTER === STANDALONE ? standaloneText() : name !== null ? seriesText(name) : '';
	byId('resultCount').textContent = '';
	fillElement(
		byId('results'),
		books.length
			? bookGroups(books, {more: LIST.rest, onMore: () => showMore()})
			: buildElement(
					'p',
					{class: 'empty'},
					name === null
						? spell('No books in this series.')
						: spell('No books in {series} yet.', {series: name}),
				),
	);
}

/**
 * What a series' page says of it under the heading: how many of its titles you own, of how many released, and
 * which are missing, as its row on the overview does.
 * @param name the series'
 */
function seriesText(name: string): string {
	const books = CATALOG.seriesBooks(name);
	const owned = Series.owned(books);
	const total = totalText(CATALOG.seriesInfo(name));
	const missing = CATALOG.missing(name) || [];
	if (!books.length) return total ? spell('No books yet, {total} released', {total}) : spell('No books yet');
	if (!total) return spell('{owned} owned', {owned});
	return missing.length
		? spell('{owned} owned of {total} — missing {numbers}', {owned, total, numbers: Series.numberList(missing)})
		: spell('{owned} owned of {total}', {owned, total});
}

/** @returns what the Standalone page says under its heading: how many books are in no series */
const standaloneText = (): string => plural(LIST.ids.length, 'standalone book');

/**
 * A series' info, from its record; undefined when it has none.
 */
const seriesInfoOf = (rec: SeriesRecord): Series | undefined =>
	CatalogRecords.hasInfo('series', rec)
		? new Series(rec.name, {
				total: rec.total,
				status: rec.status,
				reading: rec.reading,
				note: rec.note,
				external: rec.external,
				links: rec.links,
			})
		: undefined;

function renderOverview() {
	const q = fieldById('q').value.trim().toLowerCase();
	let rows = OVERVIEW.series
		.map(rec => ({
			rec,
			info: seriesInfoOf(rec),
			authors: [...new Set(rec.authorIds)]
				.filter(id => OVERVIEW.authors.has(id))
				.map(id => ({id, name: OVERVIEW.authors.get(id) as string}))
				.sort((x, y) => x.name.localeCompare(y.name)),
		}))
		.sort((x, y) => x.rec.name.localeCompare(y.rec.name));
	if (q)
		rows = rows.filter(({rec, authors}) =>
			[rec.name, ...authors.map(a => a.name)].join(' ').toLowerCase().includes(q),
		);
	const onlyMissing = fieldById('missingFilter').value === 'missing';
	if (onlyMissing) rows = rows.filter(({rec}) => (rec.missing || []).length);
	const reading = fieldById('readingFilter').value;
	if (reading) rows = rows.filter(({rec}) => (rec.reading ?? NO_READING) === reading);
	const filtered = onlyMissing || !!reading;

	byId('subtitle').textContent = spell('{series} series across {books} audiobooks — open a series to see its books', {
		series: OVERVIEW.series.length,
		books: TOTAL_BOOKS,
	});
	// the Standalone row is a row too, so the count names it rather than leave a row uncounted
	const showStandalone = !filtered && (!q || 'standalone'.includes(q));
	byId('resultCount').textContent = showStandalone
		? spell('{count} series and the standalone books shown', {count: rows.length})
		: spell('{count} series shown', {count: rows.length});

	const out: Child[] = [];
	if (rows.length === 0 && !showStandalone) {
		out.push(
			buildElement(
				'p',
				{class: 'empty'},
				spell(
					onlyMissing && !reading
						? 'No series with missing books.'
						: filtered
							? 'No series match your filters.'
							: 'No series match your search.',
				),
			),
		);
	}

	rows.forEach(({rec, info, authors}) => {
		const missing = rec.missing;
		out.push(
			buildElement(
				'div',
				{class: 'srow'},
				buildElement(
					'div',
					{class: 'srow-head'},
					buildElement('a', {class: 'srow-title', href: seriesPageHref(rec.id)}, rec.name),
					' ',
					buildElement(
						'span',
						{class: 'srow-owned'},
						rec.bookCount
							? totalText(info)
								? spell('{owned} owned of {total}', {owned: rec.owned, total: totalText(info)})
								: spell('{owned} owned', {owned: rec.owned})
							: totalText(info)
								? spell('no books yet, {total} released', {total: totalText(info)})
								: spell('no books yet'),
					),
				),
				buildElement(
					'div',
					{class: 'srow-foot'},
					buildElement(
						'span',
						{class: 'tag'},
						joined(
							authors.map(a => buildElement('a', {href: creditPageHref('authors', a.id)}, a.name)),
							', ',
						),
					),
					info && [statusTag(info.status), readingTag(info.reading), seriesLinks(info)],
					missing &&
						missing.length > 0 && [
							' ',
							buildElement(
								'span',
								{class: 'missing'},
								spell('missing {numbers}', {numbers: Series.numberList(missing)}),
							),
						],
				),
				info && info.note && buildElement('p', {class: 'srow-note'}, info.note),
			),
		);
	});

	if (showStandalone) {
		out.push(
			buildElement(
				'div',
				{class: 'srow'},
				buildElement(
					'div',
					{class: 'srow-head'},
					buildElement('a', {class: 'srow-title', href: standalonePageHref()}, spell('Standalone')),
					' ',
					buildElement('span', {class: 'srow-owned'}, spell('{owned} owned', {owned: OVERVIEW.standalone})),
				),
			),
		);
	}

	fillElement(byId('results'), out);
}

// ------------------------------------------------------------------ the address
// What is shown lives in the address after the #, so a series or a search can be linked to, bookmarked and
// reloaded, and the browser's back and forward buttons step through what you looked at:
//   (nothing)   every series     #q=gull&missing   ...searched, only series with gaps
//   #reading=waiting              only the series you are waiting for the next book of (none: those with no listening status)
//   #series=<id>, #standalone    a series' books
// A series is named by the id it is stored under, so a link holds when it is renamed; an address from
// before, with its name, is still understood. This page showed all books and each book's details too,
// and its addresses for them (#books..., #book=<id>) go to the books page and the book's page.

/**
 * Where an address of this page from before goes now: the books page or a book's page; null when it is this page's.
 */
export function movedAddress(hash: string): string | null {
	const p = hashParts(hash);
	const book = hashText(p, 'book');
	if (book) return 'book.html' + hashOf([['book', book]]);
	if (!p.has('books')) return null;
	return 'books.html' + hashOf(['q', 'author', 'genre', 'read', 'sort'].map(k => [k, hashText(p, k)]));
}

/**
 * The address's #... -> what it shows; anything it does not understand is ignored.
 */
function stateFromHash(hash: string | null): {series: string | null; q: string; missing: boolean; reading: string} {
	const p = hashParts(hash);
	const series = hashText(p, 'series');
	// by id, or by a name as addresses had them before (loadView finds the id then)
	return {
		series: p.has('standalone') ? STANDALONE : series ? (idFromAddress('series', series) ?? series) : null,
		q: hashText(p, 'q'),
		missing: p.get('missing') === true,
		reading: readingFilterValue(hashText(p, 'reading')),
	};
}

/** @returns the reading filter's value an address's `reading` names: '' for one it doesn't have */
const readingFilterValue = (value: string): string => (Series.isReading(value) || value === NO_READING ? value : '');

/** @returns the address of what is shown now */
function addressNow(): string {
	return hashOf(
		SERIES_FILTER === STANDALONE
			? [['standalone', true]]
			: SERIES_FILTER !== null
				? [['series', SERIES_FILTER]]
				: [
						['q', fieldById('q').value.trim()],
						['missing', fieldById('missingFilter').value === 'missing'],
						['reading', fieldById('readingFilter').value],
					],
	);
}

/**
 * Show a series (an id, STANDALONE) or every series, recorded in the address: a new history entry, so Back
 * returns here. Going to another series starts at the top of the page.
 * @returns once it is drawn
 */
export function openSeries(series: string | null): Promise<void> {
	const moved = series !== SERIES_FILTER;
	SERIES_FILTER = series;
	const drawn = showView();
	if (addressNow() !== location.hash) setAddress('push', addressNow());
	if (moved && typeof scrollTo === 'function') scrollTo(0, 0);
	return drawn;
}

// Back and forward (and an address typed, pasted or followed): show what the address says. The browser puts
// the scroll position back itself, as the page is redrawn before this returns.
function showAddress() {
	const moved = movedAddress(location.hash);
	if (moved) {
		location.replace(moved);
		return;
	}
	const st = stateFromHash(location.hash);
	const box = fieldById('q');
	// the address's search is trimmed; leave the box alone when it already says that, or a space being typed is lost
	if (box.value.trim() !== st.q) box.value = st.q;
	fieldById('missingFilter').value = st.missing ? 'missing' : '';
	fieldById('readingFilter').value = st.reading;
	SERIES_FILTER = st.series;
	showView();
}
addEventListener('popstate', showAddress);
addEventListener('hashchange', showAddress);

for (const filter of ['missingFilter', 'readingFilter'])
	byId(filter).addEventListener('change', () => {
		setAddress('push', addressNow());
		showView();
	});
fillElement(
	byId('readingFilter'),
	readingOptions(spell('Any listening'), [[NO_READING, spell('No listening status')]]),
);
fillElement(byId('seriesReading'), readingOptions(spell('not set')));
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
 * Where you are with the series shown, as its picker on the series' page says ('' for not set): saved at once,
 * with Undo.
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
watchSearchAndFilters(addressNow, showView);
watchCoversBox(() => render());

// After a save took in what another tab changed (store.ts): the page shows what is stored now.
function redraw() {
	refreshView();
}

// An address from when this page showed the books too goes where they are now; the page starts on what the
// address shows (a link, a bookmark, or Back from another page).
const MOVED = movedAddress(location.hash);
if (MOVED) location.replace(MOVED);
export const READY = MOVED
	? Promise.resolve()
	: startPage(
			async () => {
				const st = stateFromHash(location.hash);
				fieldById('q').value = st.q;
				fieldById('missingFilter').value = st.missing ? 'missing' : '';
				fieldById('readingFilter').value = st.reading;
				SERIES_FILTER = st.series;
				const drawn = showView();
				setAddress('replace', addressNow());
				await drawn;
				await showBackupNudge();
			},
			{refresh: redraw},
		);
