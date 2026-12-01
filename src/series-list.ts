// The series list (index.html): every series, searched and filtered, each linking to its own page (series.html,
// series.ts). Loading and saving live in store.ts.
import {Series} from './modules/series.js';
import {CatalogRecords} from './modules/catalog-records.js';
import type {SeriesRecord} from './modules/catalog-records.js';
import type {CatalogReader} from './modules/catalog-database.js';
import {
	CATALOG,
	queryCatalog,
	afterSaving,
	startPage,
	creditPageHref,
	seriesPageHref,
	standalonePageHref,
	hashParts,
	hashText,
	hashOf,
	setAddress,
} from './store.js';
import {byId, fieldById, spell, buildElement, fillElement, joined} from './dom.js';
import type {Child} from './dom.js';
import {
	statusTag,
	readingTag,
	readingOptions,
	seriesLinks,
	totalText,
	showEmptyCatalog,
	watchSearchAndFilters,
	showFilterCount,
} from './book-list.js';

// The page holds only what it shows, read from the stored catalog by loadView(): every series' row.
/**
 * The series' rows: every series (with books or not), the names of their authors, and how many books are in no series.
 */
export type Overview = {series: SeriesRecord[]; authors: Map<string, string>; standalone: number};
let OVERVIEW: Overview = {series: [], authors: new Map(), standalone: 0};
const FILTERS = ['missingFilter', 'readingFilter']; // what folds away on a phone
// The reading filter's value for the series with no listening status (where you are with them).
const NO_READING = 'none';
export let TOTAL_BOOKS = 0;

/**
 * Show what the search and filters say, once the saves asked for are done and it is read.
 * @returns once it is drawn
 */
function showView(): Promise<void> {
	showFilterCount(FILTERS);
	return afterSaving(async () => {
		await loadView();
		render();
	});
}

/**
 * Read what the page shows from the stored catalog: every series' row.
 */
async function loadView(): Promise<void> {
	TOTAL_BOOKS = await queryCatalog(r => r.count('books'));
	OVERVIEW = await queryCatalog(readOverview);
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
 * Read what the page shows again from the stored catalog, once the saves asked for are done (after another
 * tab's edit).
 */
export function refreshView(): Promise<void> {
	return afterSaving(async () => {
		await loadView();
		render();
	});
}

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

export function render() {
	if (!TOTAL_BOOKS && !CATALOG.books.length) {
		showEmptyCatalog();
		return;
	}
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
// What is shown lives in the address after the #, so a search can be linked to, bookmarked and reloaded, and the
// browser's back and forward buttons step through what you looked at:
//   (nothing)   every series     #q=gull&missing   ...searched, only series with gaps
//   #reading=waiting              only the series you are waiting for the next book of (none: those with no listening status)
// A series' own page is series.html#series=<id> (and #standalone); this page showed it before, and its addresses
// for it (#series=<id or name>, #standalone) go there now, as its addresses for all books and each book
// (#books..., #book=<id>), from when it showed those too, go to the books page and the book's page.

/**
 * Where an address of this page from before goes now: a series' page, the books page or a book's page; null when
 * it is this page's.
 */
export function movedAddress(hash: string): string | null {
	const p = hashParts(hash);
	if (p.has('standalone')) return 'series.html' + hashOf([['standalone', true]]);
	const series = hashText(p, 'series');
	if (series) return 'series.html' + hashOf([['series', series]]);
	const book = hashText(p, 'book');
	if (book) return 'book.html' + hashOf([['book', book]]);
	if (!p.has('books')) return null;
	return 'books.html' + hashOf(['q', 'author', 'genre', 'read', 'sort'].map(k => [k, hashText(p, k)]));
}

/**
 * The address's #... -> what it shows; anything it does not understand is ignored.
 */
function stateFromHash(hash: string | null): {q: string; missing: boolean; reading: string} {
	const p = hashParts(hash);
	return {
		q: hashText(p, 'q'),
		missing: p.get('missing') === true,
		reading: readingFilterValue(hashText(p, 'reading')),
	};
}

/** @returns the reading filter's value an address's `reading` names: '' for one it doesn't have */
const readingFilterValue = (value: string): string => (Series.isReading(value) || value === NO_READING ? value : '');

/** @returns the address of what is shown now */
function addressNow(): string {
	return hashOf([
		['q', fieldById('q').value.trim()],
		['missing', fieldById('missingFilter').value === 'missing'],
		['reading', fieldById('readingFilter').value],
	]);
}

/** Put what the address says in the search box and the filters. */
function showState(st: {q: string; missing: boolean; reading: string}) {
	const box = fieldById('q');
	// the address's search is trimmed; leave the box alone when it already says that, or a space being typed is lost
	if (box.value.trim() !== st.q) box.value = st.q;
	fieldById('missingFilter').value = st.missing ? 'missing' : '';
	fieldById('readingFilter').value = st.reading;
}

// Back and forward (and an address typed, pasted or followed): show what the address says. The browser puts
// the scroll position back itself, as the page is redrawn before this returns.
function showAddress() {
	const moved = movedAddress(location.hash);
	if (moved) {
		location.replace(moved);
		return;
	}
	showState(stateFromHash(location.hash));
	showView();
}
addEventListener('popstate', showAddress);
addEventListener('hashchange', showAddress);

for (const filter of FILTERS)
	byId(filter).addEventListener('change', () => {
		setAddress('push', addressNow());
		showView();
	});
fillElement(
	byId('readingFilter'),
	readingOptions(spell('Any listening'), [[NO_READING, spell('No listening status')]]),
);
watchSearchAndFilters(addressNow, showView);

// An address from when this page showed a series' books, or every book, goes where they are now; the page starts
// on what the address shows (a link, a bookmark, or Back from another page).
const MOVED = movedAddress(location.hash);
if (MOVED) location.replace(MOVED);
export const READY = MOVED
	? Promise.resolve()
	: startPage(
			async () => {
				showState(stateFromHash(location.hash));
				const drawn = showView();
				setAddress('replace', addressNow());
				await drawn;
			},
			{refresh: () => refreshView()},
		);
