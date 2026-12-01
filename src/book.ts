// A book's page (book.html#book=<id>): everything about the book, laid out as a record's sleeve (its cover, title
// and facts; its credits, when you listened to it and where it is elsewhere as liner notes; its editions as a
// table), its + Listened today, + Start listening and where you are in it while you listen to it, and its Edit (the
// Edit page, edit.html#book=<id>) and, under More, Merge. Adding a book is the Edit page's too (edit.html#add), where an address
// from before (book.html#add) goes. The covers and links are book-list.ts's; loading and saving live in store.ts.
import {Text} from './modules/text.js';
import {Edition} from './modules/edition.js';
import {Book} from './modules/book.js';
import {ExternalCatalog} from './modules/external-catalog.js';
import {CatalogRecords} from './modules/catalog-records.js';
import {
	CATALOG,
	persist,
	loadRecords,
	queryCatalog,
	storedBookId,
	afterSaving,
	startPage,
	publisherPageHref,
	bookPageHref,
	seriesPageHref,
	editPageHref,
	namedPlacePageHref,
	hashParts,
	hashText,
	hashOf,
	setAddress,
} from './store.js';
import {showIoStatus, byId, fieldById, spell, spellParts, buildElement, fillElement, joined, dateText} from './dom.js';
import {webLinks, catalogIcon} from './id-fields.js';
import type {Child} from './dom.js';
import {
	authorLinks,
	nameLinks,
	narratorLinks,
	coverImage,
	alsoPublishedAs,
	seriesLine,
	seriesOrder,
	bookCard,
	bookMinutes,
	lengthText,
} from './book-list.js';

// Books and series are known by the ids they are stored under, so a book retitled (here or in another tab)
// is still the one shown or edited.
export let BOOK_FILTER: string | null = null; // the id of the book shown (#book=...), or null
let MERGE_SEARCH: {id: string; q: string; found: string[]; more: number} | null = null; // the book whose Merge was pressed, what was typed to find the other one, and the books found

/**
 * Show what BOOK_FILTER says, once the saves asked for are done and it is read (again, after an
 * edit, or another tab's).
 * @returns once it is drawn
 */
export function refreshView(): Promise<void> {
	return afterSaving(async () => {
		await loadView();
		render();
	});
}

/**
 * Read what the page shows from the stored catalog: the book (and the other books sharing an edition with
 * it, a box set's).
 */
async function loadView(): Promise<void> {
	await resolveAddress();
	if (BOOK_FILTER === null) return;
	await loadRecords({books: [BOOK_FILTER]});
	const b = CATALOG.book(BOOK_FILTER);
	const keys = b ? [...new Set(b.editions.flatMap(ed => ed.idAndIsbnKeys()))] : [];
	if (keys.length) await loadRecords({editionKeys: keys});
}

/**
 * A book named in the address the way addresses had it before (by its title): the id it is stored under,
 * put in the address instead.
 */
async function resolveAddress(): Promise<void> {
	if (BOOK_FILTER === null) return;
	const text = BOOK_FILTER;
	const id = (await storedBookId(text)) ?? text;
	if (id !== text) {
		BOOK_FILTER = id;
		setAddress('replace', addressNow());
	}
}

export function render() {
	const shown = CATALOG.book(BOOK_FILTER);
	// a book in a series links back to it
	const series = shown && shown.series && CATALOG.idFor('series', shown.series);
	const label = shown ? shown.title : spell('No such book');
	fillElement(
		byId('crumbLabel'),
		shown && series
			? [buildElement('a', {href: seriesPageHref(series)}, shown.series as string), ' › ', label]
			: label,
	);
	document.title = spell('{page} — Audiobook Catalog', {page: label});
	SHARED = sharedEditions();
	fillElement(
		byId('results'),
		shown
			? bookDetails(shown)
			: buildElement(
					'p',
					{class: 'empty'},
					spellParts('This book is not in the catalog. {all}', {
						all: buildElement('a', {href: 'books.html'}, spell('All books')),
					}),
				),
	);
}

// ------------------------------------------------------------------ the address
// #book=<id> shows a book, by the id it is stored under, so a link holds when the book is retitled (an
// address from before, with its title, is still understood). #add, from when this page added books, goes to
// the Edit page, which does (with its &series=<id> and &author=<name>).

/** The address's #... -> the book it shows. */
function bookFromHash(hash: string | null): string | null {
	return hashText(hashParts(hash), 'book') || null;
}

/** @returns the address of what is shown now */
function addressNow(): string {
	return hashOf([['book', BOOK_FILTER || '']]);
}

/** Whether the address is one from when this page added books (#add), which the Edit page does now. */
function movedAddress(): boolean {
	if (!hashParts(location.hash).has('add')) return false;
	location.replace('edit.html' + location.hash);
	return true;
}

// Back and forward (and a link to another book, a box set's): show what the address says, from the top of
// the page when it is another book.
function showAddress() {
	if (movedAddress()) return;
	const book = bookFromHash(location.hash);
	if (book === BOOK_FILTER) return refreshView();
	MERGE_SEARCH = null;
	BOOK_FILTER = book;
	if (typeof scrollTo === 'function') scrollTo(0, 0);
	return afterSaving(async () => {
		await loadView();
		render();
	});
}
addEventListener('popstate', showAddress);
addEventListener('hashchange', () => {
	if (addressNow() !== location.hash) showAddress();
});

// ------------------------------------------------------------------ the book's details
// Edition object -> the other books it is also on (a box set), for the book shown.
let SHARED: Map<Edition, Book[]> = new Map();

function sharedEditions(): Map<Edition, Book[]> {
	const byKey: Map<string, [Book, Edition][]> = new Map();
	CATALOG.books.forEach(b =>
		b.editions.forEach(ed =>
			ed.idAndIsbnKeys().forEach(k => {
				let list = byKey.get(k);
				if (!list) byKey.set(k, (list = []));
				list.push([b, ed]);
			}),
		),
	);
	const shared: Map<Edition, Book[]> = new Map();
	CATALOG.books.forEach(b =>
		b.editions.forEach(ed => {
			const others: Set<Book> = new Set();
			for (const k of ed.idAndIsbnKeys())
				for (const [other, x] of byKey.get(k) || []) if (other !== b && x.sameAs(ed)) others.add(other);
			if (others.size) shared.set(ed, [...others]);
		}),
	);
	return shared;
}

/**
 * An id, linking to its page in its external catalog (ExternalCatalog.url); just the id when there is none.
 */
const idLink: (catalog: string, kind: 'book' | 'edition', id: string) => Child = (catalog, kind, id) => {
	const url = ExternalCatalog.url(catalog, kind, id);
	return url ? buildElement('a', {href: url, target: '_blank', rel: 'noopener'}, id) : id;
};

/** An icon of the UI's (public/icons/ui/), beside a button's words. */
const icon = (name: string): HTMLElement => buildElement('span', {class: `icon i-${name}`, 'aria-hidden': 'true'});

/**
 * An edition's ids, each on its own: those several sites share (ASINs) after their site, each linking to the book
 * on its site ("audible.com SAMPLE0001"), its other external ids after their catalog's name, linking there, and
 * its ISBN (Edition.parts()).
 */
function editionIds(ed: Edition): HTMLElement[] {
	return ed.parts().flatMap(([k, label, value]) => {
		if (k.startsWith('sites:'))
			return ed
				.siteIds(k.slice(6))
				.map(([site, id]) => buildElement('span', {class: 'edId'}, site, ' ', idLink(site, 'edition', id)));
		if (k.startsWith('ext:'))
			return [buildElement('span', {class: 'edId'}, spell(label), ' ', idLink(k.slice(4), 'edition', value))];
		if (k === 'isbn') return [buildElement('span', {class: 'edId'}, spell(label), ' ', value)];
		return [];
	});
}

/**
 * A details list (dl) of the rows that have a value.
 */
function detailList(rows: [string, Child | false | undefined][]): HTMLElement {
	return buildElement(
		'dl',
		{class: 'details'},
		rows
			.filter(([, value]) => value && (!Array.isArray(value) || value.length))
			.map(([label, value]) => [buildElement('dt', {}, label), buildElement('dd', {}, value)]),
	);
}

/**
 * A part of the book's page under its heading.
 * @param cls the section's class
 */
function section(cls: string, heading: string, ...children: Child[]): HTMLElement {
	return buildElement('section', {class: cls}, buildElement('h2', {class: 'sectionHead'}, heading), children);
}

/**
 * A book's actions under its title: + Start listening (unless you are), + Listened today (unless you have), Edit
 * (the Edit page for the book), and More, which holds Merge: it opens a search for the other book (mergeSearch).
 * @param id the book's
 */
function bookActions(id: string, b: Book): Child[] {
	const searching = MERGE_SEARCH?.id === id;
	return [
		buildElement(
			'div',
			{class: 'sleeveActions'},
			!b.reading &&
				buildElement(
					'button',
					{type: 'button', class: 'btn accent startReading', onclick: () => startReading(id)},
					spell('+ Start listening'),
				),
			!b.read.includes(Text.today()) &&
				buildElement(
					'button',
					{type: 'button', class: 'btn readToday', onclick: () => readToday(id)},
					spell('+ Listened today'),
				),
			buildElement('a', {class: 'btn edit', href: editPageHref(id, 'book')}, icon('edit'), spell('Edit')),
			buildElement(
				'details',
				{class: 'moreMenu', open: searching},
				buildElement('summary', {class: 'btn ghost'}, icon('more'), spell('More')),
				buildElement(
					'div',
					{class: 'menu'},
					buildElement(
						'button',
						{
							type: 'button',
							class: 'merge',
							'aria-expanded': String(searching),
							onclick: () => toggleMergeSearch(id),
						},
						spell('Merge with another book'),
					),
				),
			),
		),
		searching && mergeSearch(id),
	];
}
/**
 * Merge's search for the book to merge with: what is typed finds books as the books page's search does, and
 * each found links to the duplicates page with the two (which checks they are still the same books).
 * @param id the book's
 */
function mergeSearch(id: string): HTMLDivElement {
	const q = MERGE_SEARCH ? MERGE_SEARCH.q : '';
	return buildElement(
		'div',
		{class: 'mergeSearch'},
		buildElement('label', {for: 'mergeQuery'}, spell('Find the book to merge it with')),
		buildElement('input', {
			type: 'search',
			id: 'mergeQuery',
			value: q,
			placeholder: spell('Title, author, series or ISBN'),
			autocomplete: 'off',
			oninput: (e: Event) => findMergeBooks(id, (e.currentTarget as HTMLInputElement).value),
		}),
		buildElement('ul', {class: 'mergeFound', id: 'mergeFound'}, mergeFoundItems(id)),
	);
}

/**
 * The books Merge's search found, each a link to merging it with book `id`.
 * @param id the book's
 */
function mergeFoundItems(id: string): Child[] {
	if (!MERGE_SEARCH || !MERGE_SEARCH.q.trim()) return [];
	const found = MERGE_SEARCH.found.map(other => CATALOG.book(other)).filter(Boolean) as Book[];
	if (!found.length) return [buildElement('li', {class: 'none'}, spell('No other book matches.'))];
	return [
		...found.map(b =>
			buildElement(
				'li',
				{},
				buildElement(
					'a',
					{
						href: 'duplicates.html#merge=' + [id, b.id as string].map(encodeURIComponent).join(','),
					},
					b.title,
				),
				b.series && ` (${b.series}${b.number ? ' #' + b.number : ''})`,
				b.authors.length > 0 && ' — ' + Text.namesText(b.authors),
			),
		),
		MERGE_SEARCH.more > 0 &&
			buildElement(
				'li',
				{class: 'none'},
				spell('and {count} more; type more to narrow it down.', {count: MERGE_SEARCH.more}),
			),
	];
}

/**
 * Merge on a book's details: opens the search for the book to merge it with, or closes it.
 * @param id the book's
 */
export function toggleMergeSearch(id: string) {
	MERGE_SEARCH = MERGE_SEARCH?.id === id ? null : {id, q: '', found: [], more: 0};
	render();
	if (MERGE_SEARCH) byId('mergeQuery').focus();
}

// How many books Merge's search lists at most.
const MERGE_FOUND_MAX = 20;

/**
 * Find the books matching `q` for Merge's search, from the stored catalog as the books page's search does,
 * and show them; a search typed over meanwhile is dropped.
 * @param id the book being merged
 */
export async function findMergeBooks(id: string, q: string): Promise<void> {
	if (MERGE_SEARCH?.id !== id) return;
	MERGE_SEARCH.q = q;
	const text = q.trim();
	const ids = !text
		? []
		: (await queryCatalog(r => r.indexKeys('books', 'search')))
				.filter(([search, other]) => other !== id && CatalogRecords.searchMatches(String(search), text))
				.map(([, other]) => String(other));
	const shown = ids.slice(0, MERGE_FOUND_MAX);
	if (shown.length) await loadRecords({books: shown});
	if (MERGE_SEARCH?.id !== id || MERGE_SEARCH.q !== q) return;
	MERGE_SEARCH.found = shown.sort((x, y) =>
		(CATALOG.book(x)?.title || '').localeCompare(CATALOG.book(y)?.title || ''),
	);
	MERGE_SEARCH.more = ids.length - shown.length;
	const list = document.getElementById('mergeFound');
	if (list) fillElement(list, mergeFoundItems(id));
}

/**
 * Everything about a book, laid out as a record's sleeve: its cover beside its series and number, title, authors,
 * genres, a few facts and what to do with it; then where you are in it while you listen to it; its liner notes
 * (who made it and where it is set, when you listened to it, and where it is elsewhere), its links, a box set's
 * books, and its editions as a table, a row each.
 */
function bookDetails(b: Book): HTMLElement {
	const id = b.id as string;
	return buildElement(
		'article',
		{class: 'sleeve', 'data-id': id},
		buildElement(
			'div',
			{class: 'sleeveTop'},
			coverImage(b, 'large', 'sleeveCover'),
			buildElement(
				'div',
				{class: 'sleeveHead'},
				b.series && buildElement('p', {class: 'kick'}, seriesLine(b)),
				buildElement('h1', {class: 'bookTitle'}, b.title),
				alsoPublishedAs(b.alternativeTitles(ed => SHARED.has(ed))),
				b.authors.length > 0 && buildElement('p', {class: 'byline'}, authorLinks(b.authors)),
				b.genres.length > 0 &&
					buildElement(
						'p',
						{class: 'genres'},
						b.genres.map(g => buildElement('span', {class: 'pill'}, g)),
					),
				facts(b),
				bookActions(id, b),
			),
		),
		b.reading && readingNow(id, b),
		buildElement('div', {class: 'liner'}, credits(b), listened(b), elsewhere(b)),
		b.links.length > 0 &&
			section(
				'bookLinks',
				spell('Links'),
				buildElement('p', {class: 'weblinks'}, joined(webLinks(b.links, 'weblink'), ' ')),
			),
		boxSetBooks(b),
		editionsTable(b),
	);
}

/**
 * A few facts about a book, each a large value over its label: its length, how many editions, how often you
 * listened to it and when last, and the year it was first released; false when none is known.
 */
function facts(b: Book): HTMLElement | false {
	const minutes = bookMinutes(b);
	const dates = [...b.read].sort();
	const released = b.editions
		.map(ed => ed.released)
		.filter(Boolean)
		.sort()[0];
	const items: [string, string][] = [];
	if (minutes !== null) items.push([spell('Length'), lengthText(minutes)]);
	if (b.editions.length)
		items.push([spell(b.editions.length > 1 ? 'Editions' : 'Edition'), String(b.editions.length)]);
	if (dates.length) {
		const last = dateText(dates[dates.length - 1], 'short');
		items.push(
			dates.length === 1
				? [spell('Listened {date}', {date: last}), spell('Once')]
				: [
						spell('Last {date}', {date: last}),
						dates.length === 2 ? spell('Twice') : spell('{count} times', {count: dates.length}),
					],
		);
	}
	if (released) items.push([spell('First released'), (released as string).slice(0, 4)]);
	return (
		items.length > 0 &&
		buildElement(
			'dl',
			{class: 'facts'},
			items.map(([label, value]) =>
				buildElement('div', {}, buildElement('dt', {}, label), buildElement('dd', {}, value)),
			),
		)
	);
}

/**
 * Who made a book, and where its story is set: its authors, every edition's narrators and publishers, and its
 * places with what each is within.
 */
function credits(b: Book): HTMLElement {
	const narrators = [...new Set(b.editions.flatMap(ed => ed.narrators))];
	const publishers = [...new Set(b.editions.flatMap(ed => ed.publishers))];
	const rows: [string, Child | false][] = [
		[spell('Written by'), b.authors.length > 0 && authorLinks(b.authors)],
		[spell('Narrated by'), narrators.length > 0 && narratorLinks(narrators)],
		[spell('Published by'), publishers.length > 0 && nameLinks(publishers, publisherPageHref)],
		[
			spell('Set in'),
			b.places.length > 0 &&
				joined(
					b.places.map(name => placeLink(name)),
					', ',
				),
		],
	];
	return section(
		'credits',
		spell('Credits'),
		rows.some(([, value]) => value)
			? detailList(rows)
			: buildElement('p', {class: 'hint'}, spell('No credits yet: add them with Edit.')),
	);
}

/**
 * When you listened to a book, newest first, as a timeline, with now on top while you listen to it.
 */
function listened(b: Book): HTMLElement {
	const r = b.reading;
	const items: Child[] = [
		r &&
			buildElement(
				'li',
				{class: 'now'},
				buildElement('b', {}, spell('Listening now')),
				r.since && buildElement('small', {}, spell('Since {date}', {date: dateText(r.since)})),
			),
		...[...b.read]
			.sort()
			.reverse()
			.map(date => buildElement('li', {}, buildElement('b', {}, dateText(date)))),
	];
	return section(
		'listened',
		spell('Listened'),
		items.some(Boolean)
			? buildElement('ol', {class: 'hist'}, items)
			: buildElement('p', {class: 'hint'}, spell('No date listened.')),
	);
}

/**
 * Where a book is in other catalogs: its own ids and its editions' (each once), each a chip with its catalog's
 * mark (only the mark: viewing a book asks no other site for anything), linking to its page there.
 */
function elsewhere(b: Book): HTMLElement | false {
	const seen: Set<string> = new Set();
	const chips: HTMLElement[] = [];
	const chip = (key: string, kind: 'book' | 'edition', id: string) => {
		if (seen.has(`${kind} ${key} ${id}`)) return;
		seen.add(`${kind} ${key} ${id}`);
		const url = ExternalCatalog.url(key, kind, id);
		const name = ExternalCatalog.name(key);
		const inner = [
			catalogIcon(key, false),
			buildElement(
				'span',
				{},
				buildElement('b', {}, kind === 'book' ? spell('{site} book', {site: name}) : name),
				' ',
				id,
			),
		];
		chips.push(
			url
				? buildElement('a', {class: 'cat', href: url, target: '_blank', rel: 'noopener'}, inner)
				: buildElement('span', {class: 'cat'}, inner),
		);
	};
	for (const [key, value] of Object.entries(ExternalCatalog.order(b.external) || {})) chip(key, 'book', value);
	for (const ed of b.editions) for (const [key, value] of ed.externalList()) chip(key, 'edition', value);
	return chips.length > 0 && section('elsewhere', spell('Elsewhere'), buildElement('div', {class: 'cats'}, chips));
}

/**
 * A box set's books (those its edition is also on), as cards in series order; false for a book that is no box set.
 */
function boxSetBooks(b: Book): HTMLElement | false {
	if (!b.isCollection()) return false;
	const books = [...new Set(b.editions.flatMap(ed => SHARED.get(ed) || []))]
		.filter(other => !other.isCollection())
		.sort(seriesOrder);
	return (
		books.length > 0 &&
		section(
			'boxSet',
			spell('In this box set'),
			buildElement(
				'div',
				{class: 'cards'},
				books.map(other => bookCard(other)),
			),
		)
	);
}

/**
 * A book's editions as a table, a row each: its name (its description, else its number), the title it was released
 * under, the other books it is also on (a box set's) and its links; who narrated and published it, when it was
 * released, its length, and its ids. On a phone each row is a card of label and value (styles.css).
 */
function editionsTable(b: Book): HTMLElement | false {
	if (!b.editions.length) return false;
	const head = ['Edition', 'Narrated by', 'Published by', 'Released', 'Length', 'Ids'].map(label => spell(label));
	const rows = b.editions.map((ed, i) => {
		const also = (SHARED.get(ed) || []).map(other =>
			buildElement(
				'a',
				{href: bookPageHref(other.id as string)},
				other.title + (other.number ? ` #${other.number}` : ''),
			),
		);
		const cells: Child[] = [
			[
				buildElement(
					'b',
					{},
					ed.description || (b.editions.length > 1 ? spell('Edition {n}', {n: i + 1}) : spell('Edition')),
				),
				ed.title && buildElement('small', {}, spellParts('Released as {title}', {title: ed.title})),
				also.length > 0 &&
					buildElement('small', {}, spellParts('Also in this edition: {books}', {books: joined(also, ', ')})),
				ed.links.length > 0 && buildElement('small', {}, joined(webLinks(ed.links, 'weblink'), ' ')),
			],
			ed.narrators.length > 0 && narratorLinks(ed.narrators),
			ed.publishers.length > 0 && nameLinks(ed.publishers, publisherPageHref),
			ed.released && dateText(ed.released, 'short'),
			ed.minutes !== undefined && Number.isInteger(ed.minutes) && lengthText(ed.minutes),
			editionIds(ed),
		];
		return buildElement(
			'tr',
			{},
			cells.map((cell, c) =>
				buildElement(
					c ? 'td' : 'th',
					{'data-label': head[c], ...(c ? {class: c === 3 || c === 4 ? 'n' : undefined} : {scope: 'row'})},
					cell,
				),
			),
		);
	});
	return section(
		'editions',
		spell(b.editions.length > 1 ? 'Editions' : 'Edition'),
		buildElement(
			'table',
			{class: 'edTable'},
			buildElement(
				'thead',
				{},
				buildElement(
					'tr',
					{},
					head.map(label => buildElement('th', {scope: 'col'}, label)),
				),
			),
			buildElement('tbody', {}, rows),
		),
	);
}

/**
 * A place on a book's details: a link to its page, with the places it is within after it ("London (England,
 * Earth)"), as the book is set there too.
 */
function placeLink(name: string): Child[] {
	const within = CATALOG.placeAncestors(name);
	return [
		buildElement('a', {href: namedPlacePageHref(name)}, name),
		within.length > 0 && [' ', buildElement('span', {class: 'within'}, `(${within.join(', ')})`)],
	];
}

/**
 * Add today to a book's dates listened, from its details, with an Undo.
 * @param id the book's
 */
export function readToday(id: string) {
	const b = CATALOG.book(id);
	if (!b || b.read.includes(Text.today())) return;
	const before = b.read;
	b.read = [...b.read, Text.today()].sort();
	render();
	persist();
	refreshView();
	showIoStatus(spell('Listened to {title} today.', {title: b.title}), false, () => {
		const now = CATALOG.book(id);
		if (!now) return;
		now.read = before;
		render();
		persist();
		refreshView();
	});
}

/**
 * A book you are listening to now, on its page, as the on-air card: since when, how far you are (a bar, the place
 * and the length, when its length is known), a field for the place you have come to, and what to do when you
 * finish it or stop.
 */
function readingNow(id: string, b: Book): HTMLElement {
	const r = b.reading;
	const at = buildElement('input', {
		id: 'readingAt',
		type: 'text',
		autocomplete: 'off',
		placeholder: spell('h:mm:ss'),
	});
	at.value = r?.at === undefined ? '' : Text.formatTimecode(r.at);
	const progress = b.progress();
	const minutes = bookMinutes(b);
	const percent = progress === null ? 0 : Math.floor(progress * 100);
	const place = r?.at === undefined ? '' : Text.formatTimecode(r.at);
	return buildElement(
		'section',
		{class: 'readingNow'},
		buildElement(
			'p',
			{class: 'readingText'},
			buildElement('span', {class: 'live', 'aria-hidden': 'true'}),
			r?.since ? spell('Listening now, since {date}', {date: dateText(r.since)}) : spell('Listening now'),
		),
		progress !== null &&
			minutes !== null && [
				buildElement(
					'div',
					{
						class: 'scrub',
						role: 'progressbar',
						'aria-valuemin': 0,
						'aria-valuemax': 100,
						'aria-valuenow': percent,
						'aria-label': spell('How far you are'),
					},
					buildElement('span', {style: `width: ${percent}%`}),
				),
				buildElement(
					'p',
					{class: 'times'},
					buildElement('span', {}, place),
					buildElement('span', {}, spell('{percent}%', {percent})),
					buildElement('span', {}, Text.formatTimecode(minutes * 60)),
				),
			],
		progress === null && place && buildElement('p', {class: 'times'}, spell('At {at}', {at: place})),
		buildElement(
			'div',
			{class: 'readingControls'},
			buildElement('label', {for: 'readingAt'}, spell('Place in the book'), ' ', at),
			buildElement(
				'button',
				{type: 'button', id: 'readingSave', class: 'btn readingButton', onclick: () => saveReadingPlace(id)},
				spell('Save place'),
			),
			buildElement(
				'button',
				{
					type: 'button',
					id: 'readingDone',
					class: 'btn primary readingButton',
					onclick: () => finishReading(id),
				},
				icon('check'),
				spell('Finished today'),
			),
			buildElement(
				'button',
				{type: 'button', id: 'readingStop', class: 'btn ghost readingButton', onclick: () => stopReading(id)},
				spell('Stop listening'),
			),
		),
	);
}

/**
 * Change a book's dates listened and whether you are listening to it, from its details, and say so with an Undo.
 * @param change what to change on the book; it returns the status line's text, or null to leave it as it was
 */
function changeReading(id: string, change: (b: Book) => string | null) {
	const b = CATALOG.book(id);
	if (!b) return;
	const before = {read: [...b.read], reading: b.reading && Book.readingCopy(b.reading)};
	const message = change(b);
	if (message === null) return;
	render();
	persist();
	refreshView();
	showIoStatus(message, false, () => {
		const now = CATALOG.book(id);
		if (!now) return;
		now.read = before.read;
		now.reading = before.reading;
		render();
		persist();
		refreshView();
	});
}

/** + Start listening: you are listening to the book now, since today. */
export function startReading(id: string) {
	changeReading(id, b => {
		if (b.reading) return null;
		b.reading = {since: Text.today()};
		return spell('Listening to {title} now.', {title: b.title});
	});
}

/**
 * Save place: where you are in the book you are listening to, as typed in its field (empty: not known). A place
 * that can't be read is said, and changes nothing.
 */
export function saveReadingPlace(id: string) {
	const typed = fieldById('readingAt').value.trim();
	const at = typed ? Text.parseTimecode(typed) : undefined;
	if (at === null) {
		showIoStatus(spell('Not a place in the book: {typed}. Use h:mm:ss, as 3:12:45.', {typed}), true);
		return;
	}
	changeReading(id, b => {
		if (!b.reading || b.reading.at === at) return null;
		const reading = {...b.reading, at};
		if (at === undefined) delete reading.at;
		// a place alone or a start alone is enough, but nothing at all would no longer say you are listening to it
		b.reading = Object.keys(reading).length ? reading : {since: Text.today()};
		return at === undefined
			? spell('No place kept in {title}.', {title: b.title})
			: spell('At {at} in {title}.', {at: Text.formatTimecode(at), title: b.title});
	});
}

/** Finished today: today is a date you listened to the book, and you aren't listening to it any more. */
export function finishReading(id: string) {
	changeReading(id, b => {
		if (!b.reading) return null;
		b.reading = undefined;
		if (!b.read.includes(Text.today())) b.read = [...b.read, Text.today()].sort();
		return spell('Finished {title} today.', {title: b.title});
	});
}

/** Stop listening: you aren't listening to the book any more, and haven't finished it. */
export function stopReading(id: string) {
	changeReading(id, b => {
		if (!b.reading) return null;
		b.reading = undefined;
		return spell('Stopped listening to {title}.', {title: b.title});
	});
}

/** After a save took in what another tab changed (store.ts): the page shows the book as stored now. */
function redraw() {
	refreshView();
}

// The book in the address (a link, a bookmark, or Back from another page).
export const READY = startPage(
	async () => {
		if (movedAddress()) return;
		BOOK_FILTER = bookFromHash(location.hash);
		setAddress('replace', addressNow());
		await afterSaving(async () => {
			await loadView();
			render();
		});
	},
	{refresh: redraw},
);
