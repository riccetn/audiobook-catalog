// The Library (library.html): everything in the catalog, in two views of one page, searched and filtered. The
// series view (the first) shows a card per series (its first covers fanned on its colors, its name and authors, a
// strip with a mark per number, solid for those you have and dotted for those you lack, and its pills), and one for
// the books in no series, each linking to its page (series.html, series.ts); the books view (#view=books) every
// book, 50 at a time, as a grid of covers or a list of cards, grouped by series or (sorted) as one list. The view
// menu picks the grid or the list, and whether covers are fetched from other catalogs. The book cards, tiles and
// covers are book-list.ts's; loading and saving live in store.ts.
import {Series} from './modules/series.js';
import {Cover} from './modules/cover.js';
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
	seriesPageHref,
	standalonePageHref,
	hashParts,
	hashText,
	hashOf,
	setAddress,
} from './store.js';
import {byId, fieldById, spell, plural, buildElement, fillElement, joined} from './dom.js';
import type {Child} from './dom.js';
import {
	BookList,
	bookGroups,
	readOrdered,
	SERIES_LISTENING_LABELS,
	statusPill,
	coverImage,
	watchCoversBox,
	showEmptyCatalog,
	showMoreButton,
} from './book-list.js';
import type {Layout} from './book-list.js';

/** The Library's views: the series (the first), or every book. */
export type View = 'series' | 'books';
export let VIEW: View = 'series';

// ------------------------------------------------------------------ what each view reads
// The page holds only what it shows, read from the stored catalog by loadView(). The series view: every series'
// record (and their authors' names), and of the series shown (a page at a time, as Show more shows more) the
// first three books, whose covers its card fans out. The books view: the ids of the books the search and filters
// find, in the order they are listed, of which the first are drawn (Show more draws more).

/**
 * The series view's rows: every series (with books or not), the names of their authors, and how many books are in
 * no series.
 */
export type Overview = {series: SeriesRecord[]; authors: Map<string, string>; standalone: number};
let OVERVIEW: Overview = {series: [], authors: new Map(), standalone: 0};
/**
 * What a series' card shows of its books, by the series' id (STANDALONE for the books in no series): the ids of
 * the first three (titles before box sets), whose covers it fans out, and how many box sets it has.
 */
const FANS: Map<string, {ids: string[]; sets: number}> = new Map();
// The id FANS keeps the books in no series under.
const STANDALONE = '';
// How many series cards the view draws at a time; Show more draws more.
export const SERIES_PAGE = 24;
let SERIES_SHOWN = SERIES_PAGE;
// How many covers a card fans out at most.
const FANNED = 3;

// Sorted by date, a series' books need not stay together.
const LIST = new BookList(() => !fieldById('sortBy').value);
export let TOTAL_BOOKS = 0;
let TOTAL_SERIES = 0;
/** the books view's filters' choices */
let FILTER_CHOICES: {authors: string[]; genres: string[]; years: string[]} = {authors: [], genres: [], years: []};

// The reading filter's value for the series with no listening status (where you are with them).
const NO_READING = 'none';
// Non-year values of the listening filter. Their address values are also their index keys.
const UNDATED = '__undated__';
const READING = '__reading__';
const UNLISTENED = '__unlistened__';
const READ_FILTER = new Map([
	[UNDATED, CatalogRecords.UNDATED],
	[READING, CatalogRecords.READING],
	[UNLISTENED, CatalogRecords.UNLISTENED],
]);
// Each view's filters (the Missing books chip is a toggle; the others are selects).
const FILTERS: Record<View, string[]> = {
	series: ['missingFilter', 'readingFilter'],
	books: ['authorFilter', 'genreFilter', 'readFilter', 'sortBy'],
};

/** @returns whether the Missing books chip is on */
const missingOn = (): boolean => byId('missingFilter').getAttribute('aria-pressed') === 'true';

// ------------------------------------------------------------------ grid or list, kept in this browser
const LAYOUT_KEY = 'audiobook-catalog-library-layout';
/** @returns how the books and series are laid out: as covers (the first) or as a list, as picked in this browser */
function savedLayout(): Layout {
	try {
		return localStorage.getItem(LAYOUT_KEY) === 'list' ? 'list' : 'grid';
	} catch {
		return 'grid';
	}
}
export let LAYOUT: Layout = savedLayout();

/** Show the view menu's choice: Grid or List pressed, and the menu's own chip saying which. */
function showLayout() {
	byId('layoutGrid').setAttribute('aria-pressed', String(LAYOUT === 'grid'));
	byId('layoutList').setAttribute('aria-pressed', String(LAYOUT === 'list'));
	byId('layoutIcon').className = `icon i-${LAYOUT}`;
	byId('layoutLabel').textContent = spell(LAYOUT === 'grid' ? 'Grid' : 'List');
}

/**
 * Lay the Library out as a grid of covers or as a list, kept in this browser, and draw it again.
 * @returns once it is drawn
 */
export function setLayout(layout: Layout): Promise<void> {
	LAYOUT = layout;
	try {
		localStorage.setItem(LAYOUT_KEY, layout);
	} catch {
		/* the choice holds on this page, just not the next time */
	}
	showLayout();
	(byId('viewMenu') as HTMLDetailsElement).open = false;
	return refreshView();
}

// ------------------------------------------------------------------ reading
/**
 * The series view's rows (see Overview), without reading any book.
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
 * Of each series in `ids` whose card the page doesn't have yet, which books its card fans out and how many box
 * sets it has, from the series' index alone (see FANS).
 */
async function readFans(r: CatalogReader, ids: string[]): Promise<void> {
	for (const id of ids) {
		if (FANS.has(id)) continue;
		const keys =
			id === STANDALONE
				? (await r.indexKeys('books', 'standalone')).map(([, book]) => ({key: [] as unknown[], book}))
				: (await r.indexKeys('books', 'bySeries', r.keyRange.bound([id], [id, []]))).map(([key, book]) => ({
						key: key as unknown[],
						book,
					}));
		// the index puts the titles first, then the box sets
		FANS.set(id, {
			ids: keys.slice(0, FANNED).map(x => String(x.book)),
			sets: keys.filter(x => x.key[1] === 1).length,
		});
	}
}

/**
 * The books view's filters' choices, from the stored catalog: its authors, genres and the years books were
 * listened to in.
 */
async function readFilterChoices(r: CatalogReader): Promise<typeof FILTER_CHOICES> {
	// the authors' names are the keys of an index, so no record is read for them
	const authors = (await r.indexKeys('contributors', 'kindName', r.keyRange.bound(['author'], ['author', []]))).map(
		([key]) => String((key as IDBValidKey[])[1]),
	);
	const years = ((await r.keys('books', 'readYears')) as string[]).filter(y => /^\d{4}$/.test(y));
	return {
		authors: uniqueSorted(authors),
		genres: uniqueSorted((await r.keys('books', 'genres')) as string[]),
		years: uniqueSorted(years).reverse(),
	};
}

function uniqueSorted(arr: string[]) {
	return [...new Set(arr)].sort((a, b) => a.localeCompare(b));
}

function populateFilters() {
	const {authors, genres, years} = FILTER_CHOICES;
	const aSel = fieldById('authorFilter');
	const gSel = fieldById('genreFilter');
	const rSel = fieldById('readFilter');
	const aCur = aSel.value,
		gCur = gSel.value,
		rCur = rSel.value;
	const option: (value: string, text: string) => HTMLOptionElement = (value, text) =>
		buildElement('option', {value}, text);
	fillElement(
		aSel,
		option('', spell('All authors')),
		authors.map(a => option(a, a)),
	);
	fillElement(
		gSel,
		option('', spell('All genres')),
		genres.map(g => option(g, g)),
	);
	fillElement(
		rSel,
		option('', spell('Any listening status')),
		option(UNLISTENED, spell('Not yet listened')),
		option(READING, spell('Listening now')),
		years.map(y => option(y, spell('Listened in {year}', {year: y}))),
		option(UNDATED, spell('Listened, date unknown')),
	);
	aSel.value = aCur;
	gSel.value = gCur;
	rSel.value = rCur;
}

/**
 * The ids of the books the books view shows, in the order it shows them (readOrdered's, or newest first when
 * sorted). The search and the filters narrow them, by the indexes for them; only the indexes' keys are read.
 */
async function readListed(r: CatalogReader): Promise<string[]> {
	const q = fieldById('q').value.trim();
	const author = fieldById('authorFilter').value;
	const genre = fieldById('genreFilter').value;
	const read = fieldById('readFilter').value;
	let only: Set<string> | null = null;
	const narrow: (ids: IDBValidKey[]) => void = ids => {
		const found = new Set(ids.map(String));
		only = only ? new Set([...only].filter(id => found.has(id))) : found;
	};
	if (author) {
		const [rec] = await r.all('contributors', 'kindName', ['author', author]);
		narrow(
			rec
				? (await r.allKeys('credits', 'byTitle', r.keyRange.bound([rec.id], [rec.id, []]))).map(
						key => (key as IDBValidKey[])[1],
					)
				: [],
		);
	}
	if (genre) narrow(await r.allKeys('books', 'genres', genre));
	if (read) narrow(await r.allKeys('books', 'readYears', READ_FILTER.get(read) ?? read));
	// an ISBN matches however it is typed: with hyphens, or as the ISBN-10 of the same edition
	if (q)
		narrow(
			(await r.indexKeys('books', 'search'))
				.filter(([text]) => CatalogRecords.searchMatches(String(text), q))
				.map(([, id]) => id),
		);
	const listed = await readOrdered(r, null, only);
	const sort = fieldById('sortBy').value;
	if (!sort) return listed;
	// newest first: by the latest date listened (books without one keep series order, after those with one), or
	// by place in the catalog, where an import or a new book goes last
	const order = (await r.indexKeys('books', sort === 'read' ? 'byLastRead' : 'byPosition'))
		.map(([, id]) => String(id))
		.reverse();
	const rank = new Map(order.map((id, i) => [id, i]));
	return [...listed].sort((x, y) => (rank.get(x) ?? order.length) - (rank.get(y) ?? order.length));
}

/**
 * Read what the view shows from the stored catalog (at least `showing` of the books, so a redraw after an edit
 * shows as many as before).
 */
async function loadView(showing: number = 0): Promise<void> {
	TOTAL_BOOKS = await queryCatalog(r => r.count('books'));
	TOTAL_SERIES = await queryCatalog(r => r.count('series'));
	if (VIEW === 'books') {
		await LIST.show(await queryCatalog(readListed), showing);
		return;
	}
	OVERVIEW = await queryCatalog(readOverview);
	FANS.clear();
	await loadFans();
}

/**
 * Read the fans of the series cards shown (see FANS), and, when the cards show covers, those books.
 */
async function loadFans(): Promise<void> {
	const {rows, standalone} = seriesRows();
	const ids = [...rows.slice(0, SERIES_SHOWN).map(x => x.rec.id), ...(standalone ? [STANDALONE] : [])];
	await queryCatalog(r => readFans(r, ids));
	if (LAYOUT === 'grid') await loadRecords({books: ids.flatMap(id => FANS.get(id)?.ids || [])});
}

/**
 * Show what the search and filters say, from the first page, once the saves asked for are done and it is read.
 * @returns once it is drawn
 */
function showView(): Promise<void> {
	showFilterCount();
	SERIES_SHOWN = SERIES_PAGE;
	return afterSaving(async () => {
		await loadView();
		render();
	});
}

/**
 * Read what the page shows again from the stored catalog, once the saves asked for are done (after another
 * tab's), keeping as many shown as there were.
 */
export function refreshView(): Promise<void> {
	return afterSaving(async () => {
		FILTER_CHOICES = await queryCatalog(readFilterChoices);
		populateFilters();
		await loadView(LIST.showing);
		render();
	});
}

/** The Show more button at the end of a view: more series, or more books. */
export function showMore(): Promise<void> {
	if (VIEW === 'books') return LIST.showMore(render);
	return afterSaving(async () => {
		SERIES_SHOWN += SERIES_PAGE;
		await loadFans();
		render();
	});
}

// ------------------------------------------------------------------ the series view
/**
 * A series' row of the series view: its record, its info, and its authors by name.
 */
type SeriesRow = {rec: SeriesRecord; info: Series | undefined; authors: {id: string; name: string}[]};

/**
 * The series the search and filters find, by name, and whether the Standalone card is shown too (not when a
 * filter is on, as those books are no series).
 */
function seriesRows(): {rows: SeriesRow[]; standalone: boolean; filtered: boolean} {
	const q = fieldById('q').value.trim().toLowerCase();
	let rows: SeriesRow[] = OVERVIEW.series
		.map(rec => ({
			rec,
			info: CatalogRecords.seriesOf(rec),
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
	const onlyMissing = missingOn();
	if (onlyMissing) rows = rows.filter(({rec}) => (rec.missing || []).length);
	const status = fieldById('readingFilter').value;
	if (status)
		rows = rows.filter(({info}) =>
			Series.isRelease(status)
				? Series.releaseOf(info?.status) === status
				: (Series.listeningOf(info?.status) ?? NO_READING) === status,
		);
	const filtered = onlyMissing || !!status;
	return {rows, standalone: !filtered && OVERVIEW.standalone > 0 && (!q || 'standalone'.includes(q)), filtered};
}

/**
 * What a series' card says of how much of it you have: "4 of 5, book 5 missing", "2 of 2", "3 books and a box
 * set, total unknown"; "No books yet" for one without books.
 */
function seriesAmount(row: SeriesRow, sets: number): string {
	const {rec, info} = row;
	const total = String(info?.toJSON().total ?? '');
	const missing = rec.missing || [];
	if (!rec.bookCount) return total ? spell('No books yet, {total} released', {total}) : spell('No books yet');
	if (total) {
		const values = {owned: rec.owned, total, numbers: Series.numbersText(missing)};
		if (!missing.length) return spell('{owned} of {total}', values);
		return missing.length > 1
			? spell('{owned} of {total}, books {numbers} missing', values)
			: spell('{owned} of {total}, book {numbers} missing', values);
	}
	const values = {books: plural(rec.owned, 'book'), sets: plural(sets, 'box set')};
	return sets ? spell('{books} and {sets}, total unknown', values) : spell('{books}, total unknown', values);
}

/**
 * A series' strip, a mark per number: solid for those you have, dotted for those you lack (up to its total; only
 * those you have when it has none, or more than a strip has room for).
 */
function strip(rec: SeriesRecord): HTMLElement | false {
	const missing = new Set(rec.missing || []);
	const count = typeof rec.total === 'number' && rec.total <= STRIP_MAX ? rec.total : Math.min(rec.owned, STRIP_MAX);
	if (!count) return false;
	return buildElement(
		'span',
		{class: 'strip', 'aria-hidden': 'true'},
		Array.from({length: count}, (_, i) => buildElement('i', missing.has(i + 1) ? {class: 'miss'} : {})),
	);
}
// The most marks a strip has room for.
const STRIP_MAX = 30;

/**
 * A series' card: its first covers fanned out on its colors (in the grid), its name and authors, its strip, how
 * much of it you have, and where you are with it and whether its author means to write more, as pills.
 */
function seriesCard(row: SeriesRow): HTMLElement {
	const {rec, info, authors} = row;
	const href = seriesPageHref(rec.id);
	const fan = FANS.get(rec.id);
	return buildElement(
		'article',
		{class: 'seriesCard', style: `--tint: ${Cover.palette(rec.id).bg}`, 'data-id': rec.id},
		LAYOUT === 'grid' && cardArt(href, fan ? fan.ids : []),
		buildElement(
			'div',
			{class: 'cardText'},
			buildElement('h2', {class: 'cardName'}, buildElement('a', {href}, rec.name)),
			authors.length > 0 &&
				buildElement(
					'p',
					{class: 'cardBy'},
					joined(
						authors.map(a => buildElement('a', {href: creditPageHref('authors', a.id)}, a.name)),
						', ',
					),
				),
			strip(rec),
			buildElement('p', {class: 'cardAmount'}, seriesAmount(row, fan ? fan.sets : 0)),
			info?.status && buildElement('p', {class: 'cardPills'}, statusPill(info.status)),
		),
	);
}

/**
 * A card's art: the covers of its first books (`ids`, those the page holds) fanned out, linking to its page.
 */
function cardArt(href: string, ids: string[]): HTMLElement {
	const books = ids.map(id => CATALOG.book(id)).filter(b => b !== undefined);
	return buildElement(
		'a',
		{class: 'cardArt', href, tabindex: -1, 'aria-hidden': 'true'},
		buildElement(
			'span',
			{class: `fan fan-${books.length}`},
			books.map(b => coverImage(b, 'small', 'fanned')),
		),
	);
}

/**
 * The card of the books in no series, which opens their page.
 */
function standaloneCard(): HTMLElement {
	const href = standalonePageHref();
	return buildElement(
		'article',
		{class: 'seriesCard standalone'},
		LAYOUT === 'grid' && cardArt(href, FANS.get(STANDALONE)?.ids || []),
		buildElement(
			'div',
			{class: 'cardText'},
			buildElement('h2', {class: 'cardName'}, buildElement('a', {href}, spell('Standalone'))),
			buildElement('p', {class: 'cardBy'}, spell('Books in no series')),
			buildElement('p', {class: 'cardAmount'}, plural(OVERVIEW.standalone, 'book')),
		),
	);
}

function renderSeries() {
	const {rows, standalone, filtered} = seriesRows();
	const shown = rows.slice(0, SERIES_SHOWN);
	const more = rows.length - shown.length;
	// the Standalone card is a card too, so the count names it rather than leave a card uncounted
	const values = {
		series: plural(rows.length, 'series', 'series'),
		books: plural(OVERVIEW.standalone, 'standalone book'),
		count: shown.length,
	};
	byId('resultCount').textContent = more
		? spell('{count} of {series} shown', values)
		: standalone
			? spell('{series} and {books}', values)
			: spell('{series}', values);
	const out: Child[] = [];
	if (!rows.length && !standalone)
		out.push(
			buildElement(
				'p',
				{class: 'empty'},
				spell(
					missingOn() && !fieldById('readingFilter').value
						? 'No series with missing books.'
						: filtered
							? 'No series match your filters. Clear one to see more.'
							: 'No series match your search. Try part of a name, or look among the books.',
				),
			),
		);
	out.push(
		buildElement(
			'div',
			{class: LAYOUT === 'grid' ? 'seriesCards' : 'seriesCards rows'},
			shown.map(row => seriesCard(row)),
			// the books in no series come after every series, once they are all shown
			standalone && !more && standaloneCard(),
		),
	);
	out.push(showMoreButton(more, () => void showMore()));
	fillElement(byId('results'), out);
}

// ------------------------------------------------------------------ the books view
function renderBooks() {
	const books = LIST.books();
	const more = LIST.rest;
	byId('resultCount').textContent =
		more > 0
			? spell('{count} of {total} shown', {count: books.length, total: books.length + more})
			: spell('{count} shown', {count: books.length});
	fillElement(
		byId('results'),
		books.length
			? bookGroups(books, {
					sorted: !!fieldById('sortBy').value,
					more,
					onMore: () => void showMore(),
					q: fieldById('q').value.trim(),
					layout: LAYOUT,
				})
			: buildElement('p', {class: 'empty'}, spell('No books match. Try clearing a filter.')),
	);
}

export function render() {
	// a new book starts with the author picked
	byId('toggleAdd').setAttribute(
		'href',
		'edit.html' +
			hashOf([
				['add', true],
				['author', VIEW === 'books' ? fieldById('authorFilter').value : ''],
			]),
	);
	if (!TOTAL_BOOKS && !CATALOG.books.length && (VIEW === 'books' || !OVERVIEW.series.length)) {
		showEmptyCatalog();
		return;
	}
	byId('subtitle').textContent = spell('{books} and {series}', {
		books: plural(TOTAL_BOOKS, 'audiobook'),
		series: plural(TOTAL_SERIES, 'series', 'series'),
	});
	if (VIEW === 'books') renderBooks();
	else renderSeries();
}

// ------------------------------------------------------------------ the controls
/**
 * Show the controls of the view shown: its button pressed, its search box's words, and only its filters; each
 * filter that is on looks so.
 */
function showControls() {
	byId('viewSeries').setAttribute('aria-pressed', String(VIEW === 'series'));
	byId('viewBooks').setAttribute('aria-pressed', String(VIEW === 'books'));
	byId('q').setAttribute(
		'placeholder',
		spell(VIEW === 'books' ? 'Search title, author, series, genre, ISBN…' : 'Search series and authors…'),
	);
	for (const view of ['series', 'books'] as View[])
		for (const id of FILTERS[view]) {
			const chip = byId(id).closest('.chip') as HTMLElement;
			chip.hidden = view !== VIEW;
			chip.classList.toggle('on', id === 'missingFilter' ? missingOn() : !!fieldById(id).value);
		}
	byId('filtersBtn').setAttribute('aria-controls', FILTERS[VIEW].join(' '));
}

/**
 * On a phone the filters fold away behind a button (styles.css), which says how many of them are on.
 */
function showFilterCount() {
	showControls();
	const on = FILTERS[VIEW].filter(id => (id === 'missingFilter' ? missingOn() : fieldById(id).value)).length;
	byId('filtersBtn').textContent = on ? spell('Filters · {count}', {count: on}) : spell('Filters');
}

// ------------------------------------------------------------------ the address
// What is shown lives in the address after the #, so a search can be linked to, bookmarked and reloaded, and the
// browser's back and forward buttons step through what you looked at:
//   (nothing)   every series     #q=gull&missing   ...searched, only series with gaps
//   #reading=waiting              only the series you are waiting for the next book of (none: those with no listening status)
//   #view=books&q=gull&author=...&genre=...&read=2024 (or read=undated, or read=reading)&sort=read   the books
// The series and the books were pages of their own (index.html and books.html), whose addresses come here.

/** The series filter values use the existing `reading` address parameter. */
const readingFilterValue = (value: string): string =>
	Series.isReading(value) || Series.isRelease(value) || value === NO_READING ? value : '';

/** @returns the address of what is shown now */
function addressNow(): string {
	const val = (id: string) => fieldById(id).value;
	const q: [string, string] = ['q', val('q').trim()];
	if (VIEW === 'series') return hashOf([q, ['missing', missingOn()], ['reading', val('readingFilter')]]);
	const read = val('readFilter');
	return hashOf([
		['view', 'books'],
		q,
		['author', val('authorFilter')],
		['genre', val('genreFilter')],
		['read', READ_FILTER.get(read) ?? read],
		['sort', val('sortBy')],
	]);
}

/**
 * Put what the address says in the view, the search box and the filters, and show it.
 * @returns once it is drawn
 */
function showAddress(): Promise<void> {
	const p = hashParts(location.hash);
	VIEW = hashText(p, 'view') === 'books' ? 'books' : 'series';
	// the address's search is trimmed; leave the box alone when it already says that, or a space being typed is lost
	const box = fieldById('q');
	if (box.value.trim() !== hashText(p, 'q')) box.value = hashText(p, 'q');
	byId('missingFilter').setAttribute('aria-pressed', String(VIEW === 'series' && p.get('missing') === true));
	fieldById('readingFilter').value = VIEW === 'series' ? readingFilterValue(hashText(p, 'reading')) : '';
	const books = VIEW === 'books';
	fieldById('authorFilter').value = books ? hashText(p, 'author') : '';
	fieldById('genreFilter').value = books ? hashText(p, 'genre') : '';
	const read = books ? hashText(p, 'read') : '';
	fieldById('readFilter').value = [...READ_FILTER].find(([, key]) => key === read)?.[0] ?? read;
	fieldById('sortBy').value = books && ['read', 'added'].includes(hashText(p, 'sort')) ? hashText(p, 'sort') : '';
	if (addressNow() !== location.hash) setAddress('replace', addressNow());
	return showView();
}

/**
 * Show the series or the books, the search kept: a new history entry, so Back returns to the view before.
 * @returns once it is drawn
 */
export function setView(view: View): Promise<void> {
	if (view === VIEW) return Promise.resolve();
	const q = fieldById('q').value.trim();
	setAddress('push', hashOf([...(view === 'books' ? [['view', 'books'] as [string, string]] : []), ['q', q]]));
	if (typeof scrollTo === 'function') scrollTo(0, 0);
	return showAddress();
}

// Back and forward (and an address typed, pasted or followed): show what the address says.
addEventListener('popstate', () => void showAddress());
addEventListener('hashchange', () => {
	if (addressNow() !== location.hash) void showAddress();
});

/** A filter changed: a new history entry, and the view from its first page. */
function filterChanged() {
	setAddress('push', addressNow());
	void showView();
}
for (const id of [...FILTERS.series, ...FILTERS.books].filter(id => id !== 'missingFilter'))
	byId(id).addEventListener('change', filterChanged);
byId('missingFilter').addEventListener('click', () => {
	byId('missingFilter').setAttribute('aria-pressed', String(!missingOn()));
	filterChanged();
});
fillElement(
	byId('readingFilter'),
	buildElement('option', {value: ''}, spell('Any series status')),
	buildElement('option', {value: 'ongoing'}, spell('Any ongoing')),
	buildElement('option', {value: 'complete'}, spell('Any complete')),
	Series.READINGS.map(reading => buildElement('option', {value: reading}, spell(SERIES_LISTENING_LABELS[reading]))),
	buildElement('option', {value: NO_READING}, spell('No listening status')),
);
byId('viewSeries').addEventListener('click', () => void setView('series'));
byId('viewBooks').addEventListener('click', () => void setView('books'));
byId('layoutGrid').addEventListener('click', () => void setLayout('grid'));
byId('layoutList').addEventListener('click', () => void setLayout('list'));
showLayout();
// Typing a search is one step back, however many letters it took: the first change of the search adds a history
// entry, the rest of the typing updates it. On a phone the filters fold away behind the Filters button.
byId('filtersBtn').addEventListener('click', () => {
	const open = byId('controls').classList.toggle('filtersOpen');
	byId('filtersBtn').setAttribute('aria-expanded', String(open));
});
byId('q').addEventListener('input', () => {
	const typing = !!(history.state && history.state.search);
	setAddress(typing ? 'replace' : 'push', addressNow(), {search: true});
	void showView();
});
watchCoversBox(() => render());

// The view, search and filters in the address (a link, a bookmark, or Back from another page), once the filters
// have their options.
export const READY = startPage(
	async () => {
		FILTER_CHOICES = await queryCatalog(readFilterChoices);
		populateFilters();
		await showAddress();
	},
	{refresh: () => refreshView()},
);
