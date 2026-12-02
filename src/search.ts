// Search, on every page (dom.ts loads this with import() the first time it is opened: the Search buttons, / or
// Ctrl K): a dialog with a field, and what it finds in the catalog as you type, grouped: books, series, people
// (authors, narrators and publishers, with their role), places, and the actions it can go to. It asks the stored
// catalog through its indexes (the books' titles and search text, the series', people's and places' names) and
// reads only the records it shows, never the whole catalog.
import {Text} from './modules/text.js';
import {CatalogRecords} from './modules/catalog-records.js';
import type {CatalogReader} from './modules/catalog-database.js';
import type {ContributorKind} from './modules/contributor.js';
import {queryCatalog, bookPageHref, seriesPageHref, creditPageHref, placePageHref} from './store.js';
import {CREDIT_KINDS} from './credit-kinds.js';
import {buildElement, fillElement, spell, spellParts, plural, firstThree} from './dom.js';
import type {Child} from './dom.js';

/** One thing Search found, as it lists it. */
export interface Hit {
	/** its name, the title of a book */
	name: string;
	/** a line about it: a book's series and number, a person's role and books */
	about: string;
	href: string;
	/** the icon beside it (an .i-<icon> of the icon set) */
	icon: string;
}

/** What Search found, by group, in the order it lists them. */
export interface Found {
	books: Hit[];
	series: Hit[];
	people: Hit[];
	places: Hit[];
	actions: Hit[];
}

/** How many of each it lists at most: a few, as more is what the lists' own searches are for. */
export const SHOWN = {books: 5, series: 4, people: 5, places: 3};

/** Each group's heading, in the order they are listed. */
const GROUPS: [keyof Found, string][] = [
	['books', 'Books'],
	['series', 'Series'],
	['people', 'People'],
	['places', 'Places'],
	['actions', 'Actions'],
];

/** The pages Search can go to by what they do, with the words they are found by besides their name. */
const ACTIONS: (Hit & {words: string})[] = [
	{
		name: 'Add a book',
		about: 'Fill it in from its address or ISBN',
		href: 'edit.html#add',
		icon: 'plus',
		words: 'new',
	},
	{
		name: 'Export a backup',
		about: 'Backups, on Import & sync',
		href: 'import.html#backupPanel',
		icon: 'sync',
		words: 'download save',
	},
	{
		name: 'Sync now',
		about: 'Sync between devices, on Import & sync',
		href: 'import.html#syncPanel',
		icon: 'sync',
		words: 'devices phone',
	},
	{name: 'Add a place', about: 'Where a story takes place', href: 'place.html#new', icon: 'place', words: 'new'},
];

/** The icon of each kind of person. */
const PEOPLE_ICONS = {author: 'people', narrator: 'mic', publisher: 'building'};

/**
 * The keys of the records whose name holds what was typed (`typed`, as CatalogRecords.sortKey() has it), from an
 * index's keys ([indexKey, key] pairs, as CatalogReader.indexKeys() gives them) whose part `at` is the name as
 * sortKey() has it: the best matches first (Text.matchRank), and in the index's order within each.
 */
function matching(keys: [IDBValidKey, IDBValidKey][], at: number, typed: string): string[] {
	const ranked: [number, string][] = [];
	for (const [key, id] of keys) {
		const rank = Text.matchRank(String((key as IDBValidKey[])[at]), typed);
		if (rank >= 0) ranked.push([rank, String(id)]);
	}
	return ranked.sort((x, y) => x[0] - y[0]).map(([, id]) => id);
}

/**
 * What the catalog has for `q`: the books whose title holds it (else those the books' own search finds it in: an
 * author, a narrator, an ISBN, an id), the series, people and places whose name holds it, and the actions; at most
 * SHOWN of each. With nothing typed, only the actions. Reads the indexes' keys, then only the records it lists and
 * the names their lines give.
 */
export async function findAll(r: CatalogReader, q: string): Promise<Found> {
	const typed = CatalogRecords.sortKey(q);
	const words = Text.norm(q);
	// an action by the start of a word of it ("back" finds Export a backup; "or" finds none)
	const actions = ACTIONS.filter(a => {
		const rank = Text.matchRank(Text.norm(`${a.name} ${a.words}`), words);
		return !words || (rank >= 0 && rank <= 1);
	}).map(({name, about, href, icon}) => ({name: spell(name), about: spell(about), href, icon}));
	if (!typed) return {books: [], series: [], people: [], places: [], actions};

	const titles = await r.indexKeys('books', 'byTitle');
	let bookIds = matching(titles, 0, typed);
	if (!bookIds.length) {
		const found = new Set(
			(await r.indexKeys('books', 'search'))
				.filter(([text]) => CatalogRecords.searchMatches(String(text), q.trim()))
				.map(([, id]) => String(id)),
		);
		bookIds = titles.map(([, id]) => String(id)).filter(id => found.has(id));
	}
	const books = await r.get('books', bookIds.slice(0, SHOWN.books));
	const series = await r.get(
		'series',
		matching(await r.indexKeys('series', 'byName'), 0, typed).slice(0, SHOWN.series),
	);
	const people = await r.get(
		'contributors',
		matching(await r.indexKeys('contributors', 'byName'), 1, typed).slice(0, SHOWN.people),
	);
	const places = await r.get(
		'places',
		matching(await r.indexKeys('places', 'byName'), 0, typed).slice(0, SHOWN.places),
	);

	// the names their lines give: the books' series and authors, the series' authors, the places' parents
	const names = new Map<string, string>();
	const known = (recs: {id: string; name: string}[]) => recs.forEach(rec => names.set(rec.id, rec.name));
	known([...series, ...people, ...places]);
	const lacking = (ids: (string | undefined)[]) =>
		[...new Set(ids)].filter((id): id is string => id !== undefined && !names.has(id));
	known(await r.get('series', lacking(books.map(b => b.seriesId))));
	known(await r.get('contributors', lacking([...books, ...series].flatMap(rec => rec.authorIds.slice(0, 3)))));
	known(await r.get('places', lacking(places.flatMap(p => p.parentIds || []))));
	const named = (ids: string[]) => ids.map(id => names.get(id)).filter(x => x !== undefined);

	return {
		books: books.map(b => {
			const inSeries = b.seriesId !== undefined ? names.get(b.seriesId) : undefined;
			return {
				name: b.title,
				about:
					inSeries === undefined
						? firstThree(named(b.authorIds))
						: b.number
							? spell(b.isCollection ? '{series}, books {number}' : '{series}, book {number}', {
									series: inSeries,
									number: b.number,
								})
							: inSeries,
				href: bookPageHref(b.id),
				icon: 'library',
			};
		}),
		series: series.map(s => {
			const authors = named(s.authorIds);
			const books = plural(s.bookCount, 'book');
			return {
				name: s.name,
				about: authors.length ? spell('{authors}, {books}', {authors: firstThree(authors), books}) : books,
				href: seriesPageHref(s.id),
				icon: 'list',
			};
		}),
		people: people.map(c => ({
			name: c.name,
			about: spell(CREDIT_KINDS[c.kind].texts.found, {books: plural(c.bookCount, 'book')}),
			href: creditPageHref(`${c.kind}s` as ContributorKind, c.id),
			icon: PEOPLE_ICONS[c.kind],
		})),
		places: places.map(p => {
			const within = named(p.parentIds || []);
			return {
				name: p.name,
				about: within.length
					? spell('In {places}', {places: firstThree(within)})
					: spell('{books} set there', {books: plural(p.bookCount, 'book')}),
				href: placePageHref(p.id),
				icon: 'place',
			};
		}),
		actions,
	};
}

// ------------------------------------------------------------------ the dialog
let DIALOG: HTMLDialogElement | null = null;
let INPUT: HTMLInputElement;
let RESULTS: HTMLElement;
let SAID: HTMLElement;
/** The options listed, in order, and the one Enter opens. */
let OPTIONS: HTMLElement[] = [];
let ACTIVE = -1;
/** The number of the last search asked, so an earlier one's answer never replaces a later one's. */
let ASKED = 0;
/** The last search asked, once it is drawn (tests wait on it). */
export let SEARCHING: Promise<void> = Promise.resolve();

/** `name` with each place it holds what was typed marked (<mark>), as Text.matchParts finds them. */
function marked(name: string, q: string): Child[] {
	let parts = Text.matchParts(name, q);
	// "the salt road" finds The Salt Road and Salt Road alike, as sortKey() reads it
	if (parts.length === 1 && !parts[0][1]) parts = Text.matchParts(name, q.trim().replace(/^(the|an?)\s+/i, ''));
	return parts.map(([text, hit]) => (hit ? buildElement('mark', {}, text) : text));
}

/** Make `i` the option Enter opens (the first is, at first), and show it. */
function setActive(i: number) {
	ACTIVE = OPTIONS.length ? (i + OPTIONS.length) % OPTIONS.length : -1;
	OPTIONS.forEach((option, n) => option.setAttribute('aria-selected', String(n === ACTIVE)));
	const active = OPTIONS[ACTIVE];
	if (active) {
		INPUT.setAttribute('aria-activedescendant', active.id);
		active.scrollIntoView({block: 'nearest'});
	} else INPUT.removeAttribute('aria-activedescendant');
}

/** Draw what was found for `q`. */
function draw(found: Found, q: string) {
	OPTIONS = [];
	const option = (hit: Hit): HTMLElement => {
		const n = OPTIONS.length;
		const el = buildElement(
			'a',
			{
				class: 'pr',
				role: 'option',
				id: `searchOption${n}`,
				href: hit.href,
				'aria-selected': 'false',
				onclick: closeSearch,
				onmousemove: () => {
					if (ACTIVE !== n) setActive(n);
				},
			},
			buildElement(
				'span',
				{class: 'ico'},
				buildElement('span', {class: `icon i-${hit.icon}`, 'aria-hidden': 'true'}),
			),
			buildElement(
				'span',
				{class: 'prText'},
				buildElement('span', {class: 'prName'}, marked(hit.name, q)),
				buildElement('small', {}, hit.about),
			),
			buildElement('kbd', {class: 'prEnter', 'aria-hidden': 'true'}, 'Enter'),
		);
		OPTIONS.push(el);
		return el;
	};
	const groups = GROUPS.filter(([key]) => found[key].length).map(([key, label]) =>
		buildElement(
			'div',
			{class: 'pgroup', role: 'group', 'aria-labelledby': `searchGroup-${key}`},
			buildElement('p', {class: 'pg', id: `searchGroup-${key}`}, spell(label)),
			found[key].map(option),
		),
	);
	const things = OPTIONS.length - found.actions.length;
	fillElement(
		RESULTS,
		q.trim() &&
			!things &&
			buildElement(
				'p',
				{class: 'searchNone'},
				spell('Nothing in the catalog matches {q}. Try part of a title or a name.', {q: q.trim()}),
			),
		groups,
	);
	SAID.textContent = q.trim()
		? things
			? spell('{found} found', {found: plural(things, 'result')})
			: spell('Nothing found')
		: '';
	setActive(0);
}

/**
 * Search for `q` and list what it finds, once the saves asked for are done (queryCatalog).
 * @returns once it is drawn
 */
export function runSearch(q: string): Promise<void> {
	const asked = ++ASKED;
	SEARCHING = queryCatalog(r => findAll(r, q)).then(
		found => {
			if (asked === ASKED) draw(found, q);
		},
		error => {
			if (asked !== ASKED) return;
			OPTIONS = [];
			setActive(-1);
			fillElement(
				RESULTS,
				buildElement(
					'p',
					{class: 'searchNone'},
					spell("Couldn't search the catalog: {error}.", {error: Text.errorPhrase(error)}),
				),
			);
		},
	);
	return SEARCHING;
}

/** Go to the option Enter opens, closing the dialog (which a place on this page needs). */
function openActive() {
	const active = OPTIONS[ACTIVE];
	if (!active) return;
	closeSearch();
	location.assign(active.getAttribute('href') as string);
}

/** The dialog, made the first time Search opens. */
function build(): HTMLDialogElement {
	INPUT = buildElement('input', {
		type: 'search',
		id: 'searchInput',
		class: 'searchInput',
		role: 'combobox',
		'aria-label': spell('Search the catalog'),
		'aria-autocomplete': 'list',
		'aria-expanded': 'true',
		'aria-controls': 'searchResults',
		autocomplete: 'off',
		spellcheck: 'false',
		placeholder: spell('Books, series, people, places'),
		oninput: () => runSearch(INPUT.value),
		onkeydown: (event: Event) => {
			const key = (event as KeyboardEvent).key;
			if (key === 'ArrowDown' || key === 'ArrowUp') setActive(ACTIVE + (key === 'ArrowDown' ? 1 : -1));
			else if (key === 'Enter') openActive();
			else if (key === 'Escape') closeSearch();
			else return;
			event.preventDefault();
		},
	});
	RESULTS = buildElement('div', {
		class: 'searchResults',
		id: 'searchResults',
		role: 'listbox',
		'aria-label': spell('Found'),
	});
	SAID = buildElement('p', {class: 'visuallyHidden', role: 'status'});
	const dialog = buildElement(
		'dialog',
		{
			class: 'searchDialog',
			id: 'searchDialog',
			'aria-label': spell('Search'),
			'aria-modal': 'true',
			// a click beside the box (on the dimmed page) closes it
			onclick: (event: Event) => {
				if (event.target === dialog) closeSearch();
			},
		},
		buildElement(
			'div',
			{class: 'pal'},
			buildElement(
				'div',
				{class: 'pin'},
				buildElement('span', {class: 'icon i-search', 'aria-hidden': 'true'}),
				INPUT,
				buildElement(
					'button',
					{type: 'button', class: 'searchClose', onclick: closeSearch, title: spell('Close (Esc)')},
					buildElement('span', {class: 'icon i-x', 'aria-hidden': 'true'}),
					buildElement('span', {class: 'visuallyHidden'}, spell('Close')),
				),
			),
			RESULTS,
			SAID,
			buildElement(
				'p',
				{class: 'searchKeys', 'aria-hidden': 'true'},
				spellParts('{keys} to move, {enter} to open, {esc} to close', {
					keys: buildElement('kbd', {}, '↑↓'),
					enter: buildElement('kbd', {}, 'Enter'),
					esc: buildElement('kbd', {}, 'Esc'),
				}),
			),
		),
	);
	return dialog;
}

/**
 * Open the dialog (made the first time), with the field focused and what it held still found.
 */
export function openSearch() {
	if (!DIALOG) {
		DIALOG = build();
		document.body.append(DIALOG);
	}
	if (!DIALOG.open) DIALOG.showModal();
	INPUT.focus();
	INPUT.select();
	runSearch(INPUT.value);
}

/** Close the dialog; the focus goes back to where it was. */
export function closeSearch() {
	if (DIALOG && DIALOG.open) DIALOG.close();
}

/** @returns whether the dialog is open */
export const searchOpen = (): boolean => !!DIALOG && DIALOG.open;
