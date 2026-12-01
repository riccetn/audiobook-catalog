// The Edit page (edit.html#series=<id>; #author=<id> for an author's books; #book=<id> for one book; #add for a
// new book, with &series=<id> or &author=<name> to start it with): a series and every book in it on one page (or
// an author's books, or one book), each book with its fields and its editions, edited in place. Editions are
// merged, split and removed here too (a removed one may be excluded from imports, Exclusions.editionEntries). The
// other catalogs are asked when the page opens (edit-catalogs.ts, loaded with import()): what they have that
// differs is shown on each book to pick, with what they would add and the books none of yours are, and your books
// to put on your shelves there (and their reads), sent when the page saves, once ticked. One book also
// fills in from a catalog's page (Fill in, catalog-lookup.ts, loaded with import()), and is removed here. Nothing
// is saved until Review & save lists every change and Save is pressed: the books are edited as copies (`DRAFTS`),
// and Save puts them in the catalog with saveBook(), then adds the new books picked, renames the series and saves
// its info, and once that is kept sends to the catalogs what was ticked to send.
import {Text} from './modules/text.js';
import type {Phrase} from './modules/text.js';
import {Book} from './modules/book.js';
import {Edition} from './modules/edition.js';
import {Series} from './modules/series.js';
import {Catalog} from './modules/catalog.js';
import {Exclusions} from './modules/exclusions.js';
import {Validator} from './modules/validator.js';
import {ExternalCatalog} from './modules/external-catalog.js';
import {
	CATALOG,
	startPage,
	loadRecords,
	persist,
	queryCatalog,
	storedBookId,
	storedContributorId,
	wholeCatalog,
	valueFromPageHash,
	idFromAddress,
	bookPageHref,
	seriesPageHref,
	creditPageHref,
	openWithStatus,
	hashValue,
	setAddress,
	hashParts,
	hashText,
} from './store.js';
import {spell, plural, byId, fieldById, buildElement, fillElement, showIoStatus} from './dom.js';
import {externalFields, linksField, fillExternalFields, readExternalFields} from './id-fields.js';
import {lookupIdFields, lookupBookId, keyedClients, savedServer, fetchViaProxy} from './connections.js';
import {coverImage, editionText, totalText, readingOptions, READING_CHOICES} from './book-list.js';
import {comboField, newNames, refreshNewNotes} from './combo-box.js';
import type {NewNote} from './combo-box.js';
import type {Child, FormField} from './dom.js';
import type {NamedKind} from './modules/catalog.js';
import type {CatalogRun, CatalogChoice, SendPicks} from './edit-catalogs.js';
import type {CatalogEntry, FieldChoices} from './modules/book-review.js';
import type {NotAudio} from './modules/shelf-sync.js';
import type {Filled} from './modules/catalog-lookup.js';
import type {EntryInfo} from './modules/book-source.js';

/** A book being edited: the book as loaded (`before`, as stored text) and the copy the page changes. */
export type Draft = {id: string; before: Book; book: Book; error: string; added?: NewPick};
/**
 * A new book picked to add (`kind` and its place in the review's fresh or missing books), drafted on the page
 * as its catalog has it (`before`), so it can be changed before it is added.
 */
export type NewPick = {kind: 'fresh' | 'missing'; n: number};
// the ids a new book's editions have on the page, so a field changed is told from the catalog's; never stored
const NEW_EDITION = 'new-edition-';

/**
 * What the page edits, by its kind: a series' books (#series=..., by the series' id, null when the address names
 * no series the catalog has), an author's (#author=..., by the author's id), one book (#book=..., by its id), or a
 * new book being added (#add: what it starts with, the id of the series it is added to and an author's name, each
 * '' when the address names none). `missing` is an author's or book's page whose address names none the catalog
 * has (or while it is looked up): there is nothing to load, ask about or save.
 */
export type Editing =
	| {kind: 'series'; id: string | null}
	| {kind: 'author'; id: string}
	| {kind: 'book'; id: string}
	| {kind: 'add'; series: string; author: string}
	| {kind: 'missing'};
/** What the page edits, from the address. */
export let EDITING: Editing = {kind: 'series', id: null};
/** What the other catalogs said, once asked; null before (or when none can be). */
export let RUN: CatalogRun | null = null;
/** Resolves once the catalogs to ask are shown (on open), and once they have been asked (each time Ask is pressed). */
export let ASKING: Promise<void> = Promise.resolve();
/** The new books picked, by their place in the review's: the catalog (its place) each is added as. */
export let FRESH_PICKS: Map<number, number> = new Map();
/**
 * The missing books picked (the books of the series the catalogs list, by their place in the review's): the
 * catalog (its place) each is added as, and the book as read from it (null while it is being read).
 */
export let MISSING_PICKS: Map<number, {source: number; book: Book | null}> = new Map();
/** The catalogs (by place) whose ids found for the series and its people are kept. */
export let INFO_PICKS: Set<number> = new Set();
/** What is ticked to send to the catalogs asked (their plans' entries, `<group>-<at>`), by catalog; sent on Save. */
export let SEND_PICKS: SendPicks = new Map();
/** The series' books, in series order, as the page has changed them. */
export let DRAFTS: Draft[] = [];
/** The entries Save adds to the exclusions list: the removed editions to keep out of imports. */
export let EXCLUDE: string[] = [];
// what an edition's Merge, Split or Remove has open: "<book place>:<edition place>:<what>"
let OPEN_PANEL: string | null = null;
let REMOVING_SERIES = false; // Remove series was pressed once; the second press removes it
let REMOVING_BOOK = false; // Remove book was pressed once; the second press removes it
/** Whether the page edits books of the catalog by themselves (one book, or a new one), not a series' or author's. */
const oneBook = (): boolean => EDITING.kind === 'book' || EDITING.kind === 'add';
/** The id of the series whose books are shown; null on any other page, and when there is none. */
const seriesId = (): string | null => (EDITING.kind === 'series' ? EDITING.id : null);

// The fields of a book the page edits, besides its ids: [key, label]. The series is edited on an author's
// page and a book's; on a series' page it is the series' own name.
const BOOK_FIELDS: [string, string][] = [
	['t', 'Title'],
	['a', 'Authors'],
	['s', 'Series'],
	['sn', 'Number in the series'],
	['g', 'Genres'],
	['pl', 'Places'],
	['r', 'Listened'],
	// you are listening to it now when either is filled in
	['crs', 'Listening since'],
	['cra', 'Place in the book'],
];
/** The book fields with an input on this page. */
const bookFields = (): [string, string][] => BOOK_FIELDS.filter(([k]) => k !== 's' || EDITING.kind !== 'series');
// The fields of an edition the page edits, besides its ids: [Edition.fields() key, label].
const EDITION_FIELDS: [string, string][] = [
	['t', 'Released as'],
	['n', 'Narrators'],
	['p', 'Publishers'],
	['d', 'Released'],
	['len', 'Length'],
	['isbn', 'ISBN'],
	['desc', 'Description'],
	['links', 'Links'],
];

// ------------------------------------------------------------------ the names the catalog has
/** The kinds of name a field offers the catalog's names of as it is typed in (combo-box.ts). */
type NameKind = 'series' | 'author' | 'narrator' | 'publisher' | 'place';
// The names the catalog has for series, authors, narrators and publishers, which the fields offer as they are
// typed in, and say a name is new when it isn't one of them; read when the page opens, from the series' and
// contributors' indexes alone.
export const FORM_NAMES: Record<NameKind, string[]> = {
	series: [],
	author: [],
	narrator: [],
	publisher: [],
	place: [],
};
let FORM_NAMES_READ = false; // whether FORM_NAMES holds the names, so a name not among them is new
const NEW_NOTES: Record<NameKind, [string, string]> = {
	series: [
		'New series: {names}, added to the catalog when this is saved.',
		'New series: {names}, added to the catalog when this is saved.',
	],
	author: [
		'New author: {names}, added to the catalog when this is saved.',
		'New authors: {names}, added to the catalog when this is saved.',
	],
	narrator: [
		'New narrator: {names}, added to the catalog when this is saved.',
		'New narrators: {names}, added to the catalog when this is saved.',
	],
	publisher: [
		'New publisher: {names}, added to the catalog when this is saved.',
		'New publishers: {names}, added to the catalog when this is saved.',
	],
	place: [
		'New place: {names}, added to the catalog when this is saved.',
		'New places: {names}, added to the catalog when this is saved.',
	],
};
// The book fields and edition fields that offer names: the kind, and whether they hold several
const NAME_FIELDS: Record<string, [NameKind, boolean]> = {
	a: ['author', true],
	s: ['series', false],
	n: ['narrator', true],
	p: ['publisher', true],
	pl: ['place', true],
};
// a name new to the catalog, in Save's status line
const NEW_ENTRY: Record<NameKind, string> = {
	series: 'the series {name}',
	author: 'the author {name}',
	narrator: 'the narrator {name}',
	publisher: 'the publisher {name}',
	place: 'the place {name}',
};
const newNote = (kind: NameKind): NewNote => ({texts: NEW_NOTES[kind], ready: () => FORM_NAMES_READ});

/** @returns once FORM_NAMES holds the stored names, and the ones this page holds */
export async function loadFormNames(): Promise<void> {
	FORM_NAMES_READ = false;
	refreshNewNotes();
	const [keys, series, places] = await queryCatalog(r =>
		Promise.all([r.keys('contributors', 'kindName'), r.keys('series', 'name'), r.keys('places', 'name')]),
	);
	for (const kind of ['author', 'narrator', 'publisher'] as const) {
		const stored = keys.filter(k => Array.isArray(k) && k[0] === kind).map(k => String((k as IDBValidKey[])[1]));
		FORM_NAMES[kind] = [...new Set([...stored, ...CATALOG.namesOf(`${kind}s`)])];
	}
	FORM_NAMES.series = [...new Set([...series.map(k => String(k)), ...CATALOG.namesOf('series')])];
	FORM_NAMES.place = [...new Set([...places.map(k => String(k)), ...CATALOG.namesOf('places')])];
	FORM_NAMES_READ = true;
	refreshNewNotes();
}

/** The publishers the catalog has, which the fields keep whole though a name holds a comma. */
function knownPublishers(): string[] {
	return [...FORM_NAMES.publisher, ...CATALOG.namesOf('publishers')];
}

/** Publishers typed in a field: only commas part them, but a publisher the catalog has stays whole. */
function splitPublishers(text: unknown): string[] {
	return Text.splitPublishers(text, knownPublishers());
}

/** Places typed in a field: parted as publishers are ("Washington, D.C." stays whole when the catalog has it). */
function splitPlaces(text: unknown): string[] {
	return Text.splitPublishers(text, [...FORM_NAMES.place, ...CATALOG.namesOf('places')]);
}

/** How a field of names of a kind is read: places and publishers by commas alone, people as names are. */
const splitterOf = (kind: NameKind): ((text: unknown) => string[]) =>
	kind === 'publisher' ? splitPublishers : kind === 'place' ? splitPlaces : Text.splitNames;

/** What saving `b` adds to the catalog: the names on it the catalog doesn't have yet, as "the author X". */
function newEntries(b: Book): string[] {
	if (!FORM_NAMES_READ) return [];
	const kinds: [NameKind, NamedKind][] = [
		['series', 'series'],
		['author', 'authors'],
		['narrator', 'narrators'],
		['publisher', 'publishers'],
		['place', 'places'],
	];
	return kinds.flatMap(([kind, named]) =>
		newNames(FORM_NAMES[kind], Catalog.namesOn(named)(b).join(', '), true, splitterOf(kind)).map(name =>
			spell(NEW_ENTRY[kind], {name}),
		),
	);
}

// ------------------------------------------------------------------ what a book and an edition show
/**
 * A book's field as the page shows it in its input.
 */
export function bookFieldText(b: Book, key: string): string {
	if (key === 't') return b.title;
	if (key === 'a') return Text.namesText(b.authors);
	if (key === 's') return b.series || '';
	if (key === 'sn') return b.number || '';
	if (key === 'g') return b.genres.join(', ');
	if (key === 'pl') return b.places.join(', ');
	if (key === 'r') return b.read.join(', ');
	if (key === 'crs') return b.reading?.since || '';
	if (key === 'cra') return b.reading?.at === undefined ? '' : Text.formatTimecode(b.reading.at);
	return '';
}

/**
 * What tells an edition from the book's others: the start of its description, else its narrators, else its
 * ids; its publishers, release date and length follow (`meta`).
 */
export function editionName(ed: Edition): {name: string; meta: string[]} {
	const desc = Text.tidy(ed.description || '');
	const ids = [
		...ed.externalList().map(([key, v]) => `${spell(Edition.fieldLabel(key))} ${v}`),
		...(ed.isbn ? [`${spell('ISBN')} ${ed.isbn}`] : []),
	];
	const name = desc
		? desc.length > 90
			? desc.slice(0, 88).replace(/\s+\S*$/, '') + '…'
			: desc
		: ed.narrators.length
			? spell('Narrated by {narrators}', {narrators: Text.namesText(ed.narrators)})
			: ed.title || ids[0] || spell('An edition with nothing to tell it by');
	const meta = [
		...(desc && ed.narrators.length ? [Text.namesText(ed.narrators)] : []),
		...(ed.publishers.length ? [Text.namesText(ed.publishers)] : []),
		...(ed.released ? [ed.released] : []),
		...(ed.minutes !== undefined && Number.isInteger(ed.minutes) ? [Text.formatLength(ed.minutes)] : []),
		...ids,
	];
	return {name, meta};
}

/** The id of a field's input: the book's place, the edition's, and the key (':' is no id's). */
function inputId(i: number, j: number | null, key: string): string {
	return `b${i}${j === null ? '' : 'e' + j}_${key.replace(/[^\w.-]/g, '-')}`;
}

/** The book as loaded that `ed` is an edition of, by its stored id; null for an edition new on the page. */
function editionBefore(d: Draft, ed: Edition): Edition | null {
	return (ed.id !== undefined && d.before.editions.find(x => x.id === ed.id)) || null;
}

// ------------------------------------------------------------------ drawing
/**
 * A labeled input, marked when it differs from the book as loaded, with the other catalogs' values for it
 * (`choices`) to fill it in with. With `names` (a key of NAME_FIELDS), it offers the catalog's names as they
 * are typed, and says which are new; `extra` follows the input (a button of its own).
 */
function field(
	id: string,
	label: string,
	value: string,
	was: string,
	attrs: Record<string, any> = {},
	choices: FieldChoices[] = [],
	{names, extra = []}: {names?: string; extra?: HTMLElement[]} = {},
): HTMLElement {
	// links one per line
	const input = buildElement(attrs['data-key'] === 'links' ? 'textarea' : 'input', {id, ...attrs});
	(input as HTMLInputElement).value = value;
	const onchange = (attrs.onchange as (() => void) | undefined) || (() => {});
	const named = names === undefined ? undefined : NAME_FIELDS[names];
	return buildElement(
		'div',
		{class: value === was ? 'editField' : 'editField changed'},
		buildElement('label', {for: id}, spell(label)),
		named
			? comboField(input as HTMLInputElement, {
					names: () => FORM_NAMES[named[0]],
					multiple: named[1],
					// "&" and "and" are part of many a publisher's name, so only commas part them
					split: named[0] === 'author' || named[0] === 'narrator' ? undefined : splitterOf(named[0]),
					newNote: newNote(named[0]),
					// a name picked is read as if typed
					onPick: onchange,
				})
			: input,
		...extra,
		...choiceChips(id, value, choices, onchange),
	);
}

/** + Listened today beside a book's dates listened: today's date added to the field, which is then read. */
function readTodayButton(input: string, onchange: () => void): HTMLElement {
	return buttonFor(
		'+ Listened today',
		() => {
			const field = fieldById(input);
			const now = field.value.trim();
			if (
				now
					.split(/[,;]/)
					.map(x => x.trim())
					.includes(Text.today())
			)
				return;
			field.value = now ? now.replace(/[,;\s]*$/, '') + ', ' + Text.today() : Text.today();
			onchange();
		},
		input + '-today',
		'editReadToday',
	);
}

/** + Today beside when you started listening to a book: today's date put in the field when it is empty, which is then read. */
function startTodayButton(input: string, onchange: () => void): HTMLElement {
	return buttonFor(
		'+ Today',
		() => {
			const field = fieldById(input);
			if (field.value.trim()) return;
			field.value = Text.today();
			onchange();
		},
		input + '-today',
		'editReadToday',
	);
}

/**
 * The other catalogs' values for a field, each a button that puts it in the field's input (`id`), which is
 * then read as if typed (`onchange`).
 */
function choiceChips(id: string, value: string, choices: FieldChoices[], onchange: () => void): HTMLElement[] {
	const all = choices.flatMap(f => f.choices);
	if (!all.length) return [];
	return [
		buildElement(
			'div',
			{class: 'editChips'},
			...all.map((c, n) =>
				buildElement(
					'button',
					{
						type: 'button',
						class: Text.norm(c.text) === Text.norm(value) ? 'editChip picked' : 'editChip',
						id: `${id}-pick-${n}`,
						title: spell("Use {catalogs}'s value", {catalogs: c.labels.join(spell(' and '))}),
						onclick: () => {
							fieldById(id).value = c.text;
							onchange();
						},
					},
					buildElement(
						'span',
						{class: 'editChipFrom'},
						...c.labels.flatMap(iconOfLabel),
						buildElement('span', {class: 'visuallyHidden'}, c.labels.join(', ')),
					),
					' ',
					c.text,
				),
			),
		),
	];
}

/**
 * What the other catalogs say of a book's field (`ed` null) or of its edition `ed` (at `j` in the book).
 */
function choicesFor(d: Draft, ed: Edition | null, j: number | null, key: string): FieldChoices[] {
	const reviewed = RUN && RUN.review.books.get(d.id);
	if (!reviewed) return [];
	return reviewed.fields.filter(f => {
		if (f.field !== key) return false;
		if (ed === null) return f.editionPlace === null;
		if (f.editionPlace === null) return false;
		return f.edition !== null ? f.edition === ed.id : f.editionPlace === j;
	});
}

// ------------------------------------------------------------------ open and closed cards
/** How many of your books a page shows with every card open: with more, a card opens only when it needs to. */
const ALL_OPEN_UP_TO = 2;
/** Whether the page holds so few books that their cards are all open (one book's page always is). */
const fewBooks = (): boolean => oneBook() || DRAFTS.filter(d => !d.added).length <= ALL_OPEN_UP_TO;

/**
 * Why a book's card is open, whatever the number of books: it was changed, a field of it can't be read, the
 * other catalogs have something for it, or it is a new book. Kept on the card (`data-open-for`), so a card drawn
 * again opens only for a reason it didn't have before.
 */
function openReasons(d: Draft): string[] {
	const reviewed = RUN && RUN.review.books.get(d.id);
	const offers =
		!!reviewed && (reviewed.fields.length > 0 || reviewed.notAudio.length > 0 || offersFor(d).length > 0);
	return [
		...(d.book.text() !== d.before.text() ? ['changed'] : []),
		...(d.error ? ['error'] : []),
		...(offers ? ['offers'] : []),
		...(d.added ? ['new'] : []),
	];
}

/** Note on a book's card why it is open now (as its fields are read, without drawing it again). */
function noteOpenReasons(i: number) {
	const card = document.getElementById(`book-${i}`);
	if (card) card.setAttribute('data-open-for', openReasons(DRAFTS[i]).join(' '));
}

/** Open the cards `el` is in (a book's, an edition's), so what is scrolled to can be seen. */
function openCardsAround(el: Element) {
	for (let at = el.closest('details'); at; at = at.parentElement ? at.parentElement.closest('details') : null)
		at.setAttribute('open', '');
}

/** Expand all and Collapse all: every book's card opened or closed (their editions stay as they are). */
function openAllBooks(open: boolean) {
	for (const card of byId('editBooks').querySelectorAll('details.editBook')) {
		if (open) card.setAttribute('open', '');
		else card.removeAttribute('open');
	}
}

/** A book's card: its summary, its fields and its editions. */
function bookCard(d: Draft, i: number): HTMLElement {
	const b = d.book;
	const changed = b.text() !== d.before.text();
	const reasons = openReasons(d);
	const cover = coverImage(b, 'small');
	const onchange = () => readBookFields(i);
	const fields = bookFields().map(([k, label]) =>
		field(
			inputId(i, null, k),
			label,
			bookFieldText(b, k),
			bookFieldText(d.before, k),
			{'data-book': String(i), onchange, ...(k === 'cra' ? {placeholder: spell('h:mm:ss')} : {})},
			choicesFor(d, null, null, k),
			{
				...(k in NAME_FIELDS ? {names: k} : {}),
				...(k === 'r' ? {extra: [readTodayButton(inputId(i, null, k), onchange)]} : {}),
				...(k === 'crs' ? {extra: [startTodayButton(inputId(i, null, k), onchange)]} : {}),
			},
		),
	);
	const ids = buildElement(
		'div',
		{class: 'formrow extFields', id: inputId(i, null, 'ext'), onchange: () => readBookIds(i)},
		...externalFields(inputId(i, null, 'ext_'), 'book'),
	);
	// a catalog's page typed among the links goes to its id field
	const links = linksField(
		inputId(i, null, 'links'),
		'book',
		group => document.getElementById(inputId(i, null, 'ext_') + group) as FormField | null,
		{
			value: b.links.join('\n'),
			onMoved: () => readBookFields(i),
			attrs: {onchange: () => readBookFields(i)},
		},
	);
	links.classList.toggle('changed', b.links.join(' ') !== d.before.links.join(' '));
	return buildElement(
		'details',
		{
			class: changed ? 'editBook changed' : 'editBook',
			id: `book-${i}`,
			'data-open-for': reasons.join(' '),
			open: fewBooks() || reasons.length > 0,
		},
		buildElement(
			'summary',
			{},
			...(cover ? [cover] : []),
			buildElement(
				'span',
				{class: 'editBookHead'},
				buildElement(
					'span',
					{class: 'editBookTitle'},
					(b.number ? b.number + ' · ' : '') + (b.title || spell('A new book')),
				),
				buildElement(
					'span',
					{class: 'editBookMeta'},
					[
						Text.namesText(b.authors),
						b.read.length ? spell('listened {dates}', {dates: b.read.join(', ')}) : '',
						b.reading ? spell('listening now') : '',
						plural(b.editions.length, 'edition'),
					]
						.filter(Boolean)
						.join(' · '),
				),
			),
			...(changed ? [buildElement('span', {class: 'editPill'}, spell('changed'))] : []),
		),
		buildElement(
			'div',
			{class: 'editBookBody'},
			buildElement(
				'p',
				{class: 'editBookLinks'},
				...(d.added || !d.id ? [] : [buildElement('a', {href: bookPageHref(d.id)}, spell("The book's page"))]),
				...catalogLinks(d),
			),
			buildElement('div', {class: 'editFields'}, ...fields),
			ids,
			links,
			buildElement('p', {class: 'formError', id: `book-${i}-error`}, d.error),
			...catalogFinds(d, i),
			buildElement('h3', {class: 'editEditionsTitle'}, spell('Editions')),
			...b.editions.map((ed, j) => editionCard(d, i, j)),
			...(b.editions.length ? [] : [buildElement('p', {class: 'hint'}, spell('No editions yet.'))]),
			...newEditionOffers(d, i),
			...excludedEditions(d),
			buildElement(
				'button',
				{type: 'button', class: 'editAddEdition', onclick: () => addEdition(i)},
				spell('+ Add an edition'),
			),
		),
	);
}

/** An edition's card: what tells it apart, its fields, and Merge, Split and Remove. */
function editionCard(d: Draft, i: number, j: number): HTMLElement {
	const ed = d.book.editions[j];
	const was = editionBefore(d, ed);
	const wasFields = was ? was.fields() : {};
	const fields = ed.fields();
	const onchange = () => readEditionFields(i, j);
	const ext = Object.keys(fields).filter(k => k.startsWith('ext:'));
	const inputs = [
		...EDITION_FIELDS.map(([k, label]) =>
			field(
				inputId(i, j, k),
				label,
				fields[k] || '',
				wasFields[k] || '',
				{
					'data-key': k,
					onchange,
					// a short name for it, as the book form's: "UK edition", "Full cast"
					...(k === 'desc' ? {placeholder: spell('e.g. UK edition')} : {}),
					...(k === 't' ? {placeholder: spell('the same as the book')} : {}),
					// an edition's page on a catalog typed among its links goes to its id
					...(k === 'links'
						? {placeholder: spell('https://… one per line'), onfocusout: () => editionLinksToIds(i, j)}
						: {}),
				},
				choicesFor(d, ed, j, k),
				k === 'n' || k === 'p' ? {names: k} : {},
			),
		),
		...ext.map(k =>
			field(inputId(i, j, k), Edition.fieldLabel(k.slice(4)), fields[k], wasFields[k] || '', {
				'data-key': k,
				onchange,
			}),
		),
		anotherIdField(i, j, onchange),
	];
	const panel = OPEN_PANEL && OPEN_PANEL.startsWith(`${i}:${j}:`) ? OPEN_PANEL.split(':')[2] : null;
	return buildElement(
		'details',
		{class: was && was.format() === ed.format() ? 'editEdition' : 'editEdition changed', id: `book-${i}-ed-${j}`},
		buildElement('summary', {}, ...editionSummary(d, ed), ...editionMarks(d, j)),
		...editionFinds(d, i, j),
		buildElement('div', {class: 'editFields'}, ...inputs),
		buildElement('p', {class: 'formError', id: `book-${i}-ed-${j}-error`}),
		buildElement(
			'div',
			{class: 'formbtns'},
			// the title it was released under made the book's (the others keep theirs, Book.useTitle)
			...(ed.title && !Book.sameTitle(ed.title, d.book.title)
				? [buttonFor("Use as the book's title", () => useEditionTitle(i, j), `book-${i}-ed-${j}-use-title`)]
				: []),
			...(d.book.editions.length > 1
				? [buttonFor('Merge with…', () => openPanel(i, j, 'merge'), `book-${i}-ed-${j}-merge`)]
				: []),
			buttonFor('Split', () => openPanel(i, j, 'split'), `book-${i}-ed-${j}-split`),
			buttonFor('Remove edition', () => openPanel(i, j, 'remove'), `book-${i}-ed-${j}-remove`, 'removeBook'),
		),
		...(panel === 'merge' ? [mergePanel(i, j)] : []),
		...(panel === 'split' ? [splitPanel(i, j)] : []),
		...(panel === 'remove' ? [removePanel(i, j)] : []),
	);
}

/**
 * An edition's Another id: its address on any catalog, or a bare id with the catalog picked beside it (no
 * address at hand).
 */
function anotherIdField(i: number, j: number, onchange: () => void): HTMLElement {
	const id = inputId(i, j, 'more');
	const catalogs = ExternalCatalog.ALL.filter(def => def.kinds.edition);
	return buildElement(
		'div',
		{class: 'editField editAnotherId'},
		buildElement('label', {for: id}, spell('Another id')),
		buildElement(
			'select',
			{id: inputId(i, j, 'more-catalog'), 'aria-label': spell('Catalog of the id'), onchange},
			buildElement('option', {value: ''}, spell('Catalog: from the address')),
			...catalogs.map(def => {
				// a site of a family several sites share is named by what its ids are called: "ASIN audible.co.uk"
				const shared = ExternalCatalog.siteFamily(def.key);
				return buildElement(
					'option',
					{value: def.key},
					shared ? `${spell(shared.idName)} ${def.key}` : def.name,
				);
			}),
		),
		buildElement('input', {
			id,
			'data-key': 'more',
			placeholder: spell('address, or id + catalog'),
			title: spell("the edition's address, or its id with its catalog picked beside it"),
			onchange,
		}),
	);
}

/** What tells an edition apart, as its card's summary shows it. */
function editionSummary(d: Draft, ed: Edition): HTMLElement[] {
	const {name, meta} = editionName(ed);
	const shared = sharedWith(d, ed);
	return [
		buildElement('span', {class: ed.description ? 'editEdName editEdDesc' : 'editEdName'}, name),
		buildElement('span', {class: 'editEdMeta'}, meta.join(' · ')),
		...(shared ? [buildElement('span', {class: 'editEdShared'}, shared)] : []),
	];
}

function buttonFor(label: string, onclick: () => void, id: string, cls: string = ''): HTMLButtonElement {
	return buildElement('button', {type: 'button', id, ...(cls ? {class: cls} : {}), onclick}, spell(label));
}

/** Which other books of the page have this edition too (a box set's), as a note; '' for none. */
function sharedWith(d: Draft, ed: Edition): string {
	// (a new book's editions are its own copies until it is added)
	if (d.added) return '';
	const drafted = new Set(DRAFTS.map(x => x.id));
	const others = [
		...DRAFTS.filter(x => x !== d && !x.added && x.book.editions.some(y => y.sameAs(ed))).map(x => x.book),
		// the box set's other books not on the page (one book's), which the page loaded with it
		...CATALOG.books.filter(b => !drafted.has(b.id as string) && b.editions.some(y => y.sameAs(ed))),
	];
	if (!others.length) return '';
	return spell('Also on {titles}: a change here changes it there too.', {
		titles: others.map(b => b.title).join(', '),
	});
}

/** Merge with…: the book's other editions this one can be one with (none disagree on an id). */
function mergePanel(i: number, j: number): HTMLElement {
	const b = DRAFTS[i].book;
	const others = b.editions
		.map((ed, k) => k)
		.filter(k => k !== j && Edition.joinable([b.editions[j], b.editions[k]]));
	return buildElement(
		'div',
		{class: 'editInline', id: `book-${i}-ed-${j}-panel`},
		others.length
			? buildElement('p', {}, spell('Merge this edition with:'))
			: buildElement(
					'p',
					{},
					spell(
						'No other edition of this book can be merged with it: their ids differ (two ids in one catalog, or two ISBNs).',
					),
				),
		...others.map(k =>
			buildElement(
				'button',
				{type: 'button', id: `book-${i}-ed-${j}-merge-${k}`, onclick: () => mergeEditions(i, j, k)},
				editionName(b.editions[k]).name,
			),
		),
		buttonFor('Cancel', () => openPanel(i, j, null), `book-${i}-ed-${j}-cancel`),
	);
}

/** Split: the fields that move to a new edition (ticked), and those copied onto both. */
function splitPanel(i: number, j: number): HTMLElement {
	const fields = DRAFTS[i].book.editions[j].fields();
	// its covers and links stay on the edition kept
	const keys = Object.keys(fields).filter(k => !k.startsWith('img:') && k !== 'links');
	const label = (k: string) =>
		k.startsWith('ext:')
			? spell(Edition.fieldLabel(k.slice(4)))
			: spell((EDITION_FIELDS.find(([key]) => key === k) || [k, k])[1]);
	return buildElement(
		'div',
		{class: 'editInline', id: `book-${i}-ed-${j}-panel`},
		buildElement('p', {}, spell('Move to a new edition, or copy onto both:')),
		...keys.map(k =>
			buildElement(
				'div',
				{class: 'editSplitRow'},
				buildElement('span', {}, `${label(k)}: ${fields[k]}`),
				buildElement(
					'select',
					{id: `book-${i}-ed-${j}-split-${k.replace(/[^\w.-]/g, '-')}`, 'data-split': k},
					buildElement('option', {value: 'keep'}, spell('keep here')),
					buildElement('option', {value: 'move'}, spell('move')),
					buildElement('option', {value: 'copy'}, spell('copy onto both')),
				),
			),
		),
		buildElement('p', {class: 'formError', id: `book-${i}-ed-${j}-split-error`}),
		buttonFor('Split', () => splitEdition(i, j), `book-${i}-ed-${j}-split-do`),
		buttonFor('Cancel', () => openPanel(i, j, null), `book-${i}-ed-${j}-cancel`),
	);
}

/** Remove: what it does, and whether imports may bring the edition back. */
function removePanel(i: number, j: number): HTMLElement {
	const ed = DRAFTS[i].book.editions[j];
	const entries = Exclusions.editionEntries(ed);
	return buildElement(
		'div',
		{class: 'editInline', id: `book-${i}-ed-${j}-panel`},
		buildElement('p', {}, spell('Take this edition off the book? Its ids go with it.')),
		...(entries.length
			? [
					buildElement(
						'label',
						{class: 'editCheck'},
						buildElement('input', {type: 'checkbox', id: `book-${i}-ed-${j}-exclude`}),
						' ',
						spell("Don't let imports add it again (the book still matches)"),
					),
				]
			: []),
		buttonFor('Remove', () => removeEdition(i, j), `book-${i}-ed-${j}-remove-do`, 'removeBook'),
		buttonFor('Cancel', () => openPanel(i, j, null), `book-${i}-ed-${j}-cancel`),
	);
}

// ------------------------------------------------------------------ the other catalogs on a book
/** A link opening a catalog's page in a new tab. */
function outLink(href: string, text: string, catalog: string): HTMLAnchorElement {
	return buildElement(
		'a',
		{href, target: '_blank', rel: 'noopener', class: 'editOut'},
		catalogIcon(catalog),
		spell('{text} ↗', {text}),
	);
}

/**
 * A small icon for an external catalog (`catalog`, its key or any of its sites'): its site's favicon (the one its
 * group names, where the site's own is broken), else (when that can't be loaded) its group's mark in its color
 * (any site of a group has the group's), which CSS draws.
 */
export function catalogIcon(catalog: string): HTMLElement {
	const of = ExternalCatalog.groupOf(catalog);
	const group = of?.key || catalog;
	const home = ExternalCatalog.home(catalog);
	const src = of?.favicon || (home && `${home}/favicon.ico`);
	const icon = buildElement('span', {
		class: src ? `catIcon cat-${group} favicon` : `catIcon cat-${group}`,
		'data-mark': of?.mark || group.slice(0, 2),
		...(of ? {style: `--cat: ${of.color}`} : {}),
		'aria-hidden': 'true',
	});
	if (src)
		fillElement(
			icon,
			buildElement('img', {
				src,
				alt: '',
				referrerpolicy: 'no-referrer',
				decoding: 'async',
				onerror: () => {
					icon.classList.remove('favicon');
					fillElement(icon);
				},
			}),
		);
	return icon;
}

/** The icon of the catalog `label` names in this run (by its place), when it is one of them. */
function iconOfLabel(label: string): HTMLElement[] {
	const at = RUN ? RUN.labels.indexOf(label) : -1;
	return RUN && at >= 0 ? [catalogIcon(RUN.keys[at])] : [];
}

/**
 * Where the other catalogs have the book (links to their pages): the book on your shelves there, else the id
 * the book has there or that was found for it; and the catalogs that don't have it.
 */
function catalogLinks(d: Draft): Child[] {
	const run = RUN;
	const reviewed = run && run.review.books.get(d.id);
	if (!run || !reviewed) return [];
	const labels = run.labels;
	const seen: Set<string> = new Set();
	const links: Child[] = [];
	const link = (url: string | null, source: number) => {
		if (!url || seen.has(url)) return;
		seen.add(url);
		links.push(' · ', outLink(url, labels[source], run.keys[source]));
	};
	for (const entry of reviewed.entries) link(entry.url, entry.source);
	const missing: string[] = [];
	run.keys.forEach((key, source) => {
		if (reviewed.entries.some(e => e.source === source && e.url)) return;
		const found = d.book.idOn(key) ? d.book : run.idsFor(d.book, source);
		const id = found && found.idOn(key);
		if (id) link(ExternalCatalog.url(key, 'book', id), source);
		else if (reviewed.notFound.includes(source)) missing.push(labels[source]);
	});
	if (missing.length)
		links.push(
			' · ',
			buildElement(
				'span',
				{class: 'editNotFound'},
				spell('not found on {catalogs}', {catalogs: missing.join(', ')}),
			),
		);
	return links;
}

/**
 * What a catalog would add to a book: its book of yours taken in (`entry`, as an import would, with its
 * edition), else the ids and covers it found for it (`entry` null). `key` names it on the page.
 */
type Offer = {key: string; source: number; entry: CatalogEntry | null; after: Book};
/** The offers last worked out for each draft, with the run and the book (as text) they were worked out from. */
const OFFERS: WeakMap<Draft, {run: CatalogRun; text: string; offers: Offer[]}> = new WeakMap();

/**
 * What the other catalogs would add to the book now, each once: each catalog's book of yours, else (for a
 * catalog with none to take) the ids and covers it found. Worked out from the book as it now is, so what is
 * taken is offered no more.
 */
function offersFor(d: Draft): Offer[] {
	const run = RUN;
	const reviewed = run && run.review.books.get(d.id);
	if (!run || !reviewed) return [];
	// a card asks once for the book and once for each edition: the catalogs' books are merged in once per change
	const now = d.book.text();
	const kept = OFFERS.get(d);
	if (kept && kept.run === run && kept.text === now) return kept.offers;
	const out: Offer[] = [];
	for (const entry of reviewed.entries) {
		const after = run.take(d.book, entry, true);
		if (after && after.text() !== now)
			out.push({key: `${entry.source}-${entry.at}`, source: entry.source, entry, after});
	}
	// a book of that catalog's to take brings its ids too: offered once, there
	for (const source of run.keys.keys()) {
		if (out.some(o => o.source === source)) continue;
		const after = run.idsFor(d.book, source);
		if (after && after.text() !== now) out.push({key: `${source}-ids`, source, entry: null, after});
	}
	OFFERS.set(d, {run, text: now, offers: out});
	return out;
}

/** The edition of `after` (an offer's book) that is `ed`, the book's `j`th: by its id, else by its place. */
function editionIn(after: Book, ed: Edition, j: number): Edition | undefined {
	return ed.id !== undefined ? after.editions.find(x => x.id === ed.id) : after.editions[j];
}

/** The editions an offer would add to the book: those of `after` that are none of the book's. */
function newEditionsOf(d: Draft, after: Book): Edition[] {
	const known = d.book.editions.map((ed, j) => editionIn(after, ed, j));
	return after.editions.filter(ed => !known.includes(ed));
}

/** What an offer changes on the book itself (not its editions), one line each. */
function bookPartChanges(d: Draft, after: Book): string[] {
	return bookChanges(d.book, bookPartOf(d, after));
}

/** The book with an offer's own values (title, people, series, genres, dates listened, ids), its editions as they are. */
function bookPartOf(d: Draft, after: Book): Book {
	const out = after.clone();
	out.id = d.book.id;
	out.editions = d.book.clone().editions;
	return out;
}

/** The book with its `j`th edition as an offer has it. */
function withEditionOf(d: Draft, j: number, now: Edition): Book {
	const out = d.book.clone();
	const was = out.editions[j];
	const ed = now.clone();
	ed.id = was.id;
	out.editions[j] = ed;
	return out;
}

/** What an edition would be changed by, from the catalogs: each offer that changes it, with its lines. */
function editionOffers(d: Draft, j: number): {offer: Offer; lines: string[]; now: Edition}[] {
	const ed = d.book.editions[j];
	const out: {offer: Offer; lines: string[]; now: Edition}[] = [];
	for (const offer of offersFor(d)) {
		const now = editionIn(offer.after, ed, j);
		if (!now || now.format() === ed.format()) continue;
		out.push({offer, lines: editionFieldChanges(ed, now), now});
	}
	return out;
}

/** The notes that an edition may not be an audiobook, as the catalogs say (by the id or ISBN they name, `NotAudio.key`). */
function notAudioOf(d: Draft, ed: Edition): {source: number; note: NotAudio}[] {
	const reviewed = RUN && RUN.review.books.get(d.id);
	if (!reviewed) return [];
	// by the catalog and id together, so another catalog's id with the same digits is not this edition's
	const keys = ed.idAndIsbnKeys();
	return reviewed.notAudio.filter(({note}) => keys.includes(note.key));
}

/** A catalog's line: its icon and what it would change, with Take. */
function offerRow(
	run: CatalogRun,
	id: string,
	source: number,
	text: string,
	take: () => void,
	extra: Child[] = [],
): HTMLElement {
	return buildElement(
		'div',
		{class: 'editTake', id},
		buildElement(
			'span',
			{},
			catalogIcon(run.keys[source]),
			spell('{catalog}: {changes}', {catalog: run.labels[source], changes: text}),
		),
		...extra,
		buttonFor('Take', take, `${id}-do`),
	);
}

/**
 * What the other catalogs would change on the book itself (its ids, dates listened, genres, ...), each with Take;
 * and the editions they would add, each with Add. What they would change on an edition is on its card.
 */
function catalogFinds(d: Draft, i: number): HTMLElement[] {
	const run = RUN;
	if (!run) return [];
	const out: HTMLElement[] = [];
	for (const offer of offersFor(d)) {
		const lines = bookPartChanges(d, offer.after);
		if (lines.length)
			out.push(
				offerRow(run, `book-${i}-take-${offer.key}`, offer.source, lines.join('; '), () => {
					d.book = bookPartOf(d, offer.after);
					renderBook(i);
				}),
			);
	}
	// a note that names none of its editions (as they are now) stays with the book
	const reviewed = run.review.books.get(d.id);
	const placed = new Set(d.book.editions.flatMap(ed => notAudioOf(d, ed).map(x => x.note)));
	for (const {source, note} of reviewed ? reviewed.notAudio : []) {
		if (placed.has(note)) continue;
		// an edition put right with Take names no longer what the note is about
		const fixes = fixOffers(run, d, i, source, note);
		if (!note.fix || fixes.length) out.push(notAudioNote(run, source, note), ...fixes);
	}
	return out;
}

/**
 * What a catalog's note that an edition may not be an audiobook offers to put it right (`NotAudio.fix`), each with
 * Take: the values the edition has of the print book or ebook there taken out, or those taken out and the
 * audiobook edition there filled in. Those that would change nothing (taken already) aren't offered.
 */
function fixOffers(run: CatalogRun, d: Draft, i: number, source: number, note: NotAudio): HTMLElement[] {
	const fix = note.fix;
	if (!fix) return [];
	const out: HTMLElement[] = [];
	const values = Text.joinPhrases(
		fix.values.map(v => v.text),
		', ',
	);
	const taken = fix.values.length ? run.fixEdition(d.book, source, fix, false) : null;
	if (taken)
		out.push(
			offerRow(
				run,
				`book-${i}-fix-${source}-${fix.editionId}-out`,
				source,
				spell(
					fix.empties
						? "that edition's {values} taken out, and with them the edition, as nothing else is left"
						: "that edition's {values} taken out",
					{values},
				),
				() => {
					d.book = taken;
					renderBook(i);
				},
			),
		);
	const filled = fix.audio ? run.fixEdition(d.book, source, fix, true) : null;
	if (filled)
		out.push(
			offerRow(
				run,
				`book-${i}-fix-${source}-${fix.editionId}-in`,
				source,
				spell(
					fix.values.length
						? "that edition's {values} taken out, and the audiobook edition's {fills} put in"
						: "the audiobook edition's {fills} put in",
					{values, fills: Text.joinPhrases(fix.fills, ', ')},
				),
				() => {
					d.book = filled;
					renderBook(i);
				},
				fix.audioUrl ? [' ', outLink(fix.audioUrl, run.labels[source], run.keys[source])] : [],
			),
		);
	else if (!fix.audio && fix.audioEditions > 1)
		out.push(
			buildElement(
				'p',
				{class: 'editNotAudio'},
				spell(
					'{catalog} has {count} audiobook editions of it: give yours its ASIN to fill it in from the one it is.',
					{catalog: run.labels[source], count: fix.audioEditions},
				),
			),
		);
	return out;
}

/** A catalog's note that an edition may not be an audiobook. */
function notAudioNote(run: CatalogRun, source: number, note: NotAudio): HTMLElement {
	return buildElement(
		'p',
		{class: 'editNotAudio'},
		catalogIcon(run.keys[source]),
		note.maybe
			? spell('Maybe not an audiobook: {edition} is {said}.', {edition: note.edition, said: note.said})
			: spell('Maybe not an audiobook: {edition} is {said} on {catalog}.', {
					edition: note.edition,
					said: note.said,
					catalog: run.labels[source],
				}),
		...(note.url ? [' ', outLink(note.url, run.labels[source], run.keys[source])] : []),
	);
}

/** The editions the other catalogs would add to the book, each with Add (an edition listed there may not be yours). */
function newEditionOffers(d: Draft, i: number): HTMLElement[] {
	const run = RUN;
	if (!run) return [];
	const out: HTMLElement[] = [];
	for (const offer of offersFor(d))
		newEditionsOf(d, offer.after).forEach((ed, k) => {
			const id = `book-${i}-new-${offer.key}-${k}`;
			out.push(
				buildElement(
					'div',
					{class: 'editTake editNewEdition', id},
					buildElement(
						'span',
						{},
						catalogIcon(run.keys[offer.source]),
						spell('{catalog} has another edition: {edition}', {
							catalog: run.labels[offer.source],
							edition: editionName(ed).name,
						}),
						buildElement('span', {class: 'editEdMeta'}, ' ', editionText(ed)),
					),
					...coverPreviews(d.book, Book.fromJSON({t: d.book.title, a: d.book.authors, e: [ed.toJSON()]})),
					buttonFor(
						'Add',
						() => {
							d.book = d.book.clone();
							d.book.editions.push(ed.clone());
							renderBook(i);
						},
						`${id}-do`,
					),
				),
			);
		});
	return out;
}

/** In an edition's card: what the catalogs would change on it, each with Take, and their notes that it may not be an audiobook. */
function editionFinds(d: Draft, i: number, j: number): HTMLElement[] {
	const run = RUN;
	if (!run) return [];
	const ed = d.book.editions[j];
	return [
		...editionOffers(d, j).map(({offer, lines, now}) =>
			offerRow(
				run,
				`book-${i}-ed-${j}-take-${offer.key}`,
				offer.source,
				lines.join('; ') || spell('a cover'),
				() => {
					d.book = withEditionOf(d, j, now);
					renderBook(i);
				},
				coverPreviews(
					Book.fromJSON({t: d.book.title, a: d.book.authors, e: [ed.toJSON()]}),
					Book.fromJSON({t: d.book.title, a: d.book.authors, e: [now.toJSON()]}),
				),
			),
		),
		...notAudioOf(d, ed).flatMap(({source, note}) => [
			notAudioNote(run, source, note),
			...fixOffers(run, d, i, source, note),
		]),
	];
}

/** The marks on an edition's summary: what the catalogs would change on it, and whether it may not be an audiobook. */
function editionMarks(d: Draft, j: number): HTMLElement[] {
	const run = RUN;
	if (!run) return [];
	const ed = d.book.editions[j];
	const offers = editionOffers(d, j);
	const notAudio = notAudioOf(d, ed);
	const out: HTMLElement[] = [];
	if (offers.length) {
		const sources = [...new Set(offers.map(o => o.offer.source))];
		out.push(
			buildElement(
				'span',
				{
					class: 'editPill review',
					title: spell('{catalogs} would change it', {catalogs: sources.map(s => run.labels[s]).join(', ')}),
				},
				...sources.map(s => catalogIcon(run.keys[s])),
				spell('to review'),
			),
		);
	}
	if (notAudio.length)
		out.push(
			buildElement(
				'span',
				{class: 'editPill notAudio', title: spell('A catalog says it may not be an audiobook')},
				spell('not audio?'),
			),
		);
	return out;
}

/** The covers taking a catalog's ids would add to the book, to see before taking them. */
function coverPreviews(before: Book, after: Book): HTMLElement[] {
	const before_ = new Set(before.editions.flatMap(ed => Object.values(ed.covers)));
	const added = after.editions.flatMap(ed => Object.entries(ed.covers).filter(([, v]) => !before_.has(v)));
	const images = added
		.map(([catalog, key]) => {
			const only = Book.fromJSON({t: after.title, a: after.authors, e: [{img: {[catalog]: key}}]});
			return coverImage(only, 'small');
		})
		.filter((cover): cover is HTMLElement => cover !== null);
	return images.length ? [buildElement('span', {class: 'editCovers'}, ...images)] : [];
}

/**
 * The editions the catalogs list for the book that you keep out of imports, behind a link: never taken, and
 * not used for the values offered.
 */
function excludedEditions(d: Draft): HTMLElement[] {
	const reviewed = RUN && RUN.review.books.get(d.id);
	if (!RUN || !reviewed) return [];
	const labels = RUN.labels;
	const seen: Set<string> = new Set();
	const rows: HTMLElement[] = [];
	for (const entry of reviewed.entries)
		for (const ed of entry.excluded) {
			const text = editionText(ed);
			if (seen.has(text)) continue;
			seen.add(text);
			const [site, id] = ed.externalList()[0] || [];
			const url = site && id ? ExternalCatalog.url(site, 'edition', id) : null;
			rows.push(
				buildElement(
					'li',
					{},
					spell('{edition} ({catalog})', {edition: text, catalog: labels[entry.source]}),
					...(url ? [' ', outLink(url, ExternalCatalog.name(site as string), site as string)] : []),
				),
			);
		}
	if (!rows.length) return [];
	return [
		buildElement(
			'details',
			{class: 'editExcluded'},
			buildElement('summary', {}, plural(rows.length, 'excluded edition')),
			buildElement(
				'p',
				{class: 'hint'},
				spell(
					'You keep these out of imports: nothing of theirs is taken or offered. Import & export lists them.',
				),
			),
			buildElement('ul', {}, ...rows),
		),
	];
}

// ------------------------------------------------------------------ the other catalogs on the page
/** The catalogs to ask, each ticked unless left out (remembered for the next run), and greyed when it can't be. */
function drawCatalogPicks(choices: CatalogChoice[], setSkipped: (catalog: string, skip: boolean) => void) {
	fillElement(
		byId('catalogPicks'),
		...choices.map(c =>
			buildElement(
				'label',
				{
					class: c.cantAsk ? 'editCheck cant' : 'editCheck',
					title: c.cantAsk ? spell('{catalog} {why}', {catalog: c.label, why: c.cantAsk}) : '',
				},
				buildElement('input', {
					type: 'checkbox',
					id: `catalog-${c.catalog}`,
					checked: !c.skipped && !c.cantAsk,
					disabled: Boolean(c.cantAsk),
					onchange: (e: Event) => setSkipped(c.catalog, !(e.target as HTMLInputElement).checked),
				}),
				' ',
				catalogIcon(c.catalog),
				c.label,
				...(c.cantAsk
					? [buildElement('span', {class: 'editWhy'}, ' ', spell('({why})', {why: c.cantAsk}))]
					: []),
			),
		),
	);
}

/** What the catalogs read, and the ids they found. */
function drawCatalogFound() {
	const run = RUN;
	fillElement(byId('catalogNotes'), ...(run ? run.notes.map(n => buildElement('li', {}, n)) : []));
	if (!run) return fillElement(byId('catalogFound'));
	fillElement(
		byId('catalogFound'),
		...run.review.infoIds.map(({source, ids}) =>
			buildElement(
				'label',
				{class: 'editCheck'},
				buildElement('input', {
					type: 'checkbox',
					id: `info-${source}`,
					checked: INFO_PICKS.has(source),
					onchange: (e: Event) => {
						if ((e.target as HTMLInputElement).checked) INFO_PICKS.add(source);
						else INFO_PICKS.delete(source);
						showChangeCount();
					},
				}),
				' ',
				spell('Keep the ids {catalog} found for {names} (where they have none)', {
					catalog: run.labels[source],
					names: [...new Set(ids.map(x => x.name))].join(', '),
				}),
			),
		),
		...sendPicks(run),
	);
}

/**
 * Your books a catalog asked doesn't have on your shelves there (or lacks dates listened of), each to tick to send it
 * there when the page saves: unticked at first, as sending changes the other catalog.
 */
function sendPicks(run: CatalogRun): HTMLElement[] {
	return run.sendOffers().map(({source, plan, reads, offers}) =>
		buildElement(
			'div',
			{class: 'editSend', id: `send-${source}`},
			buildElement(
				'p',
				{class: 'hint'},
				catalogIcon(run.keys[source]),
				spell(
					reads
						? 'Not on your {catalog} {shelf} shelf, or without their dates listened there: tick a book to send it when you save.'
						: 'Not on your {catalog} {shelf} shelf: tick a book to put it there when you save.',
					{catalog: run.labels[source], shelf: plan.name},
				),
			),
			...offers.map(({group, at, line}) => {
				const key = `${group}-${at}`;
				return buildElement(
					'label',
					{class: 'editCheck'},
					buildElement('input', {
						type: 'checkbox',
						id: `send-${source}-${key}`,
						checked: Boolean(SEND_PICKS.get(source)?.has(key)),
						onchange: (e: Event) => {
							const keys = SEND_PICKS.get(source) || new Set<string>();
							if ((e.target as HTMLInputElement).checked) keys.add(key);
							else keys.delete(key);
							SEND_PICKS.set(source, keys);
							showChangeCount();
						},
					}),
					' ',
					line,
				);
			}),
		),
	);
}

/** The catalog `source` (by place) picks for a new book, when several have it: a select of them. */
function sourceSelect(
	id: string,
	from: {source: number}[],
	picked: number,
	pick: (source: number) => void,
	run: CatalogRun,
): HTMLElement {
	return buildElement(
		'select',
		{id, onchange: (e: Event) => pick(Number((e.target as HTMLSelectElement).value))},
		...from.map(f =>
			buildElement(
				'option',
				{value: String(f.source), selected: f.source === picked},
				spell('as {catalog} has it', {catalog: run.labels[f.source]}),
			),
		),
	);
}

/** A missing book's line: its number and title, and once read its authors. */
function missingLine(entry: {title: string; number?: string}, book: Book | null): string {
	const title = book ? book.title : entry.title;
	const number = book ? book.number || entry.number : entry.number;
	const authors = book && book.authors.length ? book.authors.join(', ') : '';
	return spell(
		number
			? authors
				? '{number}. {title} by {authors}'
				: '{number}. {title}'
			: authors
				? '{title} by {authors}'
				: '{title}',
		{number: number || '', title, authors},
	);
}

/**
 * Pick a missing book to add as `source` has it: read from that catalog first when its comparison didn't
 * (only now that it is to be added). One that can't be read is unticked again, saying why.
 */
async function pickMissing(n: number, source: number) {
	const run = RUN;
	if (!run) return;
	MISSING_PICKS.set(n, {source, book: null});
	dropNew({kind: 'missing', n});
	drawNewBooks();
	let book: Book | null = null,
		problem: Phrase | null = null;
	try {
		book = await run.missingBook(n, source);
		if (!book) problem = Text.phrase("{catalog} doesn't have it after all", {catalog: run.labels[source]});
	} catch (exc) {
		problem = Text.errorPhrase(exc);
	}
	// unticked, or ticked as another catalog's, while it was read
	const now = MISSING_PICKS.get(n);
	if (RUN !== run || !now || now.source !== source || now.book) return;
	if (book) {
		MISSING_PICKS.set(n, {source, book});
		draftNew({kind: 'missing', n}, book);
	} else {
		MISSING_PICKS.delete(n);
		showIoStatus(
			spell("Couldn't read {title} from {catalog}: {problem}", {
				title: run.review.missing[n].title,
				catalog: run.labels[source],
				problem: problem || '',
			}),
			true,
		);
	}
	drawNewBooks();
	showChangeCount();
}

/**
 * Draft a new book picked to add, as its catalog has it (in place of a draft of it as another catalog had it),
 * so its card shows every field.
 */
function draftNew(added: NewPick, theirs: Book) {
	dropNew(added);
	const book = theirs.clone();
	book.id = undefined;
	book.editions.forEach((ed, k) => (ed.id = NEW_EDITION + k));
	DRAFTS.push({id: '', before: book.clone(), book, error: '', added});
}

/** The draft of a new book picked to add; undefined when it is not picked (or not read yet). */
function newDraft(kind: NewPick['kind'], n: number): {d: Draft; i: number} | undefined {
	const i = DRAFTS.findIndex(d => d.added && d.added.kind === kind && d.added.n === n);
	return i < 0 ? undefined : {d: DRAFTS[i], i};
}

/** Drop the draft of a new book no longer picked (what the page has open on a draft after it, too). */
function dropNew(added: NewPick) {
	const found = newDraft(added.kind, added.n);
	if (!found) return;
	DRAFTS.splice(found.i, 1);
	if (OPEN_PANEL && Number(OPEN_PANEL.split(':')[0]) >= found.i) OPEN_PANEL = null;
}

/** Drop the drafts of every new book picked (the catalogs are asked again, or none is). */
function dropAllNew() {
	if (!DRAFTS.some(d => d.added)) return;
	DRAFTS = DRAFTS.filter(d => !d.added);
	OPEN_PANEL = null;
}

/** A new book's draft as it is added: without the ids its editions have only on the page. */
function addedBook(d: Draft): Book {
	const book = d.book.clone();
	book.id = undefined;
	for (const ed of book.editions) if (ed.id && ed.id.startsWith(NEW_EDITION)) ed.id = undefined;
	return book;
}

/** Draw the books again with the new ones among them, as a new book's tick or catalog changed. */
function drawNewBooks() {
	render();
}

/** The mark on a new book's card. */
const newTag = () => buildElement('span', {class: 'editNewTag'}, spell('Not in your catalog'));

/**
 * The books none of yours are, each a card with Add (and which catalog's, when several have it), with the
 * book it is for its place among yours: those on your shelves there, and the books of the series they list,
 * which are read only when ticked.
 */
function newCards(): {book: Book; card: HTMLElement}[] {
	const run = RUN;
	// one book's page adds no others
	if (!run || oneBook()) return [];
	const name = EDITING.kind === 'series' ? shownName() : undefined;
	return [
		...run.review.fresh.map((book, n) => {
			const picked = FRESH_PICKS.get(n);
			const from = book.from.find(f => f.source === picked) || book.from[0];
			const pick = (source: number) => {
				const at = book.from.find(f => f.source === source);
				if (!at) return;
				FRESH_PICKS.set(n, source);
				draftNew({kind: 'fresh', n}, run.sources[source].result.incoming[at.at]);
				drawNewBooks();
				showChangeCount();
			};
			const theirs = run.sources[from.source].result.incoming[from.at];
			const drafted = newDraft('fresh', n);
			const card = buildElement(
				'div',
				{class: picked === undefined ? 'editNew' : 'editNew picked', id: `fresh-${n}`},
				newTag(),
				buildElement(
					'label',
					{class: 'editCheck'},
					buildElement('input', {
						type: 'checkbox',
						id: `fresh-${n}-add`,
						checked: picked !== undefined,
						onchange: (e: Event) => {
							if ((e.target as HTMLInputElement).checked) pick(from.source);
							else {
								FRESH_PICKS.delete(n);
								dropNew({kind: 'fresh', n});
								drawNewBooks();
								showChangeCount();
							}
						},
					}),
					' ',
					spell('Add {book}', {book: from.line}),
				),
				book.from.length > 1
					? sourceSelect(`fresh-${n}-from`, book.from, from.source, pick, run)
					: buildElement(
							'span',
							{class: 'hint'},
							' ',
							spell('({catalog})', {catalog: run.labels[from.source]}),
						),
				// picked, the book's whole form, as the catalog has it, to change before it is added
				...(drafted ? [bookCard(drafted.d, drafted.i)] : []),
			);
			return {book: theirs, card};
		}),
		...run.review.missing.map((entry, n) => {
			const picked = MISSING_PICKS.get(n);
			const from = entry.from.find(f => f.source === picked?.source) || entry.from[0];
			const reading = !!picked && !picked.book;
			const drafted = newDraft('missing', n);
			const book = Book.fromJSON({
				t: entry.title,
				a: [],
				...(name !== undefined ? {s: name} : {}),
				...(entry.number ? {sn: entry.number} : {}),
			});
			const card = buildElement(
				'div',
				{class: picked ? 'editNew picked' : 'editNew', id: `missing-${n}`},
				newTag(),
				buildElement(
					'label',
					{class: 'editCheck'},
					buildElement('input', {
						type: 'checkbox',
						id: `missing-${n}-add`,
						checked: !!picked,
						onchange: (e: Event) => {
							if ((e.target as HTMLInputElement).checked) void pickMissing(n, from.source);
							else {
								MISSING_PICKS.delete(n);
								dropNew({kind: 'missing', n});
								drawNewBooks();
								showChangeCount();
							}
						},
					}),
					' ',
					spell('Add {book}', {book: missingLine(entry, picked?.book || null)}),
				),
				entry.from.length > 1
					? sourceSelect(
							`missing-${n}-from`,
							entry.from,
							from.source,
							source => void pickMissing(n, source),
							run,
						)
					: null,
				from.url ? outLink(from.url, run.labels[from.source], run.keys[from.source]) : null,
				reading
					? buildElement(
							'span',
							{class: 'hint'},
							spell('Reading it from {catalog}…', {catalog: run.labels[from.source]}),
						)
					: null,
				...(drafted ? [bookCard(drafted.d, drafted.i)] : []),
			);
			return {book, card};
		}),
	];
}

/**
 * The catalogs that can be asked, ticked as they were last time, drawn when the page opens. Nothing is asked
 * until Ask the catalogs is pressed, so a small edit doesn't wait on them.
 */
async function showCatalogPicks() {
	const part = comparedPart();
	if (part === undefined) return;
	const catalogs = await import('./edit-catalogs.js');
	drawCatalogPicks(catalogs.catalogChoices(part.kind), catalogs.setSkipped);
}

/**
 * Ask the other catalogs about the books shown: each ticked one that can be asked, in turn. The page holds
 * the whole catalog from then on, as a catalog's book may be one outside the series. On a series' page the
 * series' own info is asked for at the same time (`fillSeries`), so one button asks about both.
 */
export function askCatalogs(): Promise<void> {
	ASKING = (async () => {
		const part = comparedPart();
		if (part === undefined) return;
		// the series' own info is asked of the catalogs at the same time, listed under the series panel
		const series = EDITING.kind === 'series' ? fillSeries() : Promise.resolve();
		try {
			await askAboutBooks(part);
		} finally {
			await series;
		}
	})();
	return ASKING;
}

/** Ask the ticked catalogs about the books shown, and draw what they have. */
async function askAboutBooks(part: {kind: 'series' | 'author'; name: string}): Promise<void> {
	const catalogs = await import('./edit-catalogs.js');
	const choices = catalogs.catalogChoices(part.kind);
	drawCatalogPicks(choices, catalogs.setSkipped);
	byId('askBtn').textContent = spell('Ask again');
	const asked = choices.filter(c => !c.cantAsk && !c.skipped);
	if (!asked.length) {
		RUN = null;
		SEND_PICKS = new Map();
		dropAllNew();
		render();
		drawCatalogFound();
		if (EDITING.kind === 'series') drawSeriesChips();
		fillElement(
			byId('catalogNotes'),
			buildElement(
				'li',
				{},
				spell(
					choices.some(c => !c.cantAsk)
						? 'No catalog is ticked: tick one, and Ask again.'
						: 'No catalog can be asked yet: save your server or a key on Import & export.',
				),
			),
		);
		return;
	}
	await wholeCatalog();
	// one book's page asks about that book only, not the rest of its series or author's
	RUN = await catalogs.runCatalogs(
		part.kind,
		part.name,
		DRAFTS.filter(d => !d.added).map(d => d.id),
		EDITING.kind === 'book',
	);
	FRESH_PICKS = new Map();
	MISSING_PICKS = new Map();
	INFO_PICKS = new Set();
	SEND_PICKS = new Map();
	dropAllNew();
	drawCatalogFound();
	render();
	if (EDITING.kind === 'series') drawSeriesChips();
}

/** The other catalogs' names for the series, under its name. */
function drawSeriesChips() {
	const choices = DRAFTS.flatMap(d => choicesFor(d, null, null, 's'));
	const merged: FieldChoices[] = [];
	for (const f of choices)
		for (const c of f.choices) {
			const had = merged.flatMap(x => x.choices).find(x => Text.norm(x.text) === Text.norm(c.text));
			if (had) had.labels = [...new Set([...had.labels, ...c.labels])];
			else merged.push({...f, choices: [{...c}]});
		}
	fillElement(
		byId('sf_nameChips'),
		...choiceChips('sf_name', fieldById('sf_name').value, merged, () => {
			showChangeCount();
			drawSeriesChips();
		}),
	);
}

/** Draw the books again, and how many changes there are. */
export function render() {
	// your books (where they were when the page opened, so a card doesn't move as its number is typed) and the
	// new ones, in series order
	// (a new book picked is drawn in its new book's card)
	const cards = [
		...DRAFTS.flatMap((d, i) => (d.added ? [] : [{book: d.before, card: bookCard(d, i)}])),
		...newCards(),
	].sort((x, y) => bookOrder(x.book, y.book));
	// a card opened or closed stays so when the books are drawn again (an id added to an edition, say), but a
	// book's opens when it has a reason to it didn't have (changed by a Take, offers from the catalogs asked)
	const list = byId('editBooks');
	const reasonsOf = (el: Element) => (el.getAttribute('data-open-for') || '').split(' ').filter(Boolean);
	const was = new Map(
		[...list.querySelectorAll('details[id]')].map(el => [
			el.getAttribute('id'),
			{open: el.hasAttribute('open'), reasons: reasonsOf(el)},
		]),
	);
	fillElement(list, ...cards.map(c => c.card));
	for (const el of list.querySelectorAll('details[id]')) {
		const before = was.get(el.getAttribute('id'));
		if (!before) continue;
		if (before.open || reasonsOf(el).some(r => !before.reasons.includes(r))) el.setAttribute('open', '');
		else el.removeAttribute('open');
	}
	DRAFTS.forEach((d, k) => fillExternalFields(inputId(k, null, 'ext_'), 'book', d.book.external));
	const own = DRAFTS.filter(d => !d.added).length;
	byId('bookCount').textContent = own ? plural(own, 'book') : '';
	byId('openCloseBtns').hidden = fewBooks();
	showChangeCount();
}

/**
 * Draw the books again after Merge, Split or Remove, or a field that needs inputs of its own: every field
 * read already is in the drafts, so nothing typed is lost; the books' ids are put back in their fields.
 */
function renderBook(i: number) {
	render();
	const card = document.getElementById(`book-${i}`);
	if (card) card.scrollIntoView({block: 'nearest'});
}

function showChangeCount() {
	const n = changes().length;
	byId('changeCount').textContent = n ? plural(n, 'change') : spell('No changes yet');
}

// ------------------------------------------------------------------ reading what is typed
/** The books being looked up on a catalog, by the place of the book they are for: Review & save waits for them. */
const BOOK_LOOKUPS: Map<number, Promise<void>> = new Map();

/**
 * Read a book's ids: on a catalog that can be asked for a book's id (ExternalCatalog.looksUp: Hardcover), the address
 * of the book's page there (or of one of its editions'), which holds no id, is looked up for the book's id first,
 * which then takes its place.
 */
export async function readBookIds(i: number): Promise<void> {
	const asked = ExternalCatalog.groupsFor('book').flatMap(group => {
		const input = document.getElementById(inputId(i, null, 'ext_') + group.key) as HTMLInputElement | null;
		const text = input ? Text.tidy(input.value) : '';
		const lookedUp =
			input !== null &&
			ExternalCatalog.looksUp(group.key, 'book') &&
			ExternalCatalog.siteOf(text) === group.key &&
			!ExternalCatalog.readId(text, 'book', group.key);
		return lookedUp ? [{group, input, text}] : [];
	});
	if (!asked.length) return readBookFields(i);
	// declared first, as its own finally compares with it (which runs after an await, once it is assigned)
	let lookup: Promise<void> | null = null;
	lookup = (async () => {
		let failed = '';
		try {
			for (const {group, input, text} of asked) {
				try {
					const found = await lookupBookId(group.key, text);
					if (Text.tidy(input.value) === text) input.value = found.id;
					if (found.name)
						showIoStatus(
							spell('Found on {catalog}: {title} (book {id}).', {
								catalog: group.name,
								title: found.name,
								id: found.id,
							}),
						);
				} catch (err) {
					failed = spell(
						"Couldn't find the {catalog} book: {error}. Paste the address of its page, or of one of its editions, on {site}, or its id there.",
						{
							catalog: group.name,
							error: Text.errorPhrase(err),
							site: (ExternalCatalog.home(group.key) || group.name).replace(/^https?:\/\/(www\.)?/, ''),
						},
					);
				}
			}
			readBookFields(i);
			const d = DRAFTS[i];
			if (!failed || !d) return;
			d.error = failed;
			byId(`book-${i}-error`).textContent = d.error;
		} finally {
			if (BOOK_LOOKUPS.get(i) === lookup) BOOK_LOOKUPS.delete(i);
		}
	})();
	BOOK_LOOKUPS.set(i, lookup);
	return lookup;
}

/**
 * Read a book's fields into its draft; a field that can't be read is named on the book, and leaves the
 * draft as it was. A book without a title or an author says so, but what is typed is read (a new book's
 * Fill in looks it up by its authors before it has a title).
 */
export function readBookFields(i: number) {
	const d = DRAFTS[i];
	const value = (k: string) => fieldById(inputId(i, null, k)).value;
	const problems: string[] = [];
	const title = Text.tidy(value('t'));
	const authors = Text.splitNames(value('a'));
	if (!title) problems.push(spell('A book needs a title.'));
	if (!authors.length) problems.push(spell('A book needs an author.'));
	const needs = problems.length;
	const {dates, bad} = Text.parseDates(value('r'));
	if (bad.length)
		problems.push(spell('Not a date: {dates}. Use YYYY-MM-DD, or YYYY-MM / YYYY.', {dates: bad.join(', ')}));
	const sinceText = Text.tidy(value('crs')),
		atText = Text.tidy(value('cra'));
	const since = sinceText ? Text.parseDate(sinceText) : undefined,
		at = atText ? Text.parseTimecode(atText) : undefined;
	if (since === null)
		problems.push(spell('Not a date: {dates}. Use YYYY-MM-DD, or YYYY-MM / YYYY.', {dates: sinceText}));
	if (at === null)
		problems.push(spell('Not a place in the book: {typed}. Use h:mm:ss, as 3:12:45.', {typed: atText}));
	const external = readExternalFields(inputId(i, null, 'ext_'), 'book', d.book.external);
	if (external.bad.length)
		problems.push(spell("Not a book's id or address there: {bad}.", {bad: external.bad.join('; ')}));
	d.error = problems.join(' ');
	byId(`book-${i}-error`).textContent = d.error;
	noteOpenReasons(i);
	if (problems.length > needs) return showChangeCount();
	const b = d.book;
	b.title = title;
	b.authors = authors;
	if (EDITING.kind !== 'series') b.series = Text.tidy(value('s')) || undefined;
	const number = Text.tidy(value('sn'));
	b.number = number || undefined;
	b.genres = value('g')
		.split(',')
		.map(x => x.trim())
		.filter(Boolean);
	b.places = splitPlaces(value('pl'));
	b.read = dates;
	b.reading =
		since || at !== undefined
			? Book.readingCopy({since: since || undefined, at: at === null ? undefined : at})
			: undefined;
	b.external = external.ids;
	b.links = Text.parseLinks(value('links'));
	markFields(i);
}

/**
 * An edition's page on a catalog typed among its links (an Audible or Goodreads edition, say) goes to its id
 * field on the card, when that is empty or holds the same id, else to Another id when that is empty; the
 * edition is then read again. Other links stay.
 */
function editionLinksToIds(i: number, j: number) {
	const card = byId(`book-${i}-ed-${j}`);
	const input = (key: string) => card.querySelector(`[data-key="${key}"]`) as HTMLInputElement | null;
	const links = input('links');
	if (!links) return;
	const kept: string[] = [];
	let moved = false;
	for (const line of links.value.split(/\r\n|\r|\n/)) {
		const found = line.trim() ? Edition.idFromAddress(line.trim()) : null;
		const into =
			found &&
			[input(found.field), input('more')].find(
				x => x && (!Text.tidy(x.value) || Text.tidy(x.value) === found.id),
			);
		if (found && into) {
			into.value = into === input('more') ? line.trim() : found.id;
			// an address names its own catalog
			const catalog = document.getElementById(inputId(i, j, 'more-catalog')) as HTMLSelectElement | null;
			if (into === input('more') && catalog) catalog.value = '';
			moved = true;
		} else kept.push(line);
	}
	if (!moved) return;
	links.value = kept.join('\n').trim();
	readEditionFields(i, j);
}

/**
 * Read an edition's fields into the draft: a field that can't be read is named under the edition, and
 * leaves it as it was. Several ISBNs make that many editions.
 */
export function readEditionFields(i: number, j: number) {
	const d = DRAFTS[i];
	const ed = d.book.editions[j];
	const card = byId(`book-${i}-ed-${j}`);
	const typed: Record<string, string> = {};
	for (const [k, v] of Object.entries(ed.fields())) if (k.startsWith('img:')) typed[k] = v; // its covers stay
	const problems: string[] = [];
	for (const input of card.querySelectorAll('[data-key]') as unknown as HTMLInputElement[]) {
		const k = input.getAttribute('data-key') as string;
		if (k !== 'more') {
			typed[k] = input.value;
			continue;
		}
		const text = Text.tidy(input.value);
		if (!text) continue;
		// a bare id is read as the picked catalog's; without one, it must be an address
		const catalog = (document.getElementById(inputId(i, j, 'more-catalog')) as HTMLSelectElement | null)?.value;
		const found = catalog
			? ExternalCatalog.readId(text, 'edition', catalog)
			: ExternalCatalog.fromAddress(text, 'edition');
		if (found && Text.tidy(typed['ext:' + found.catalog] || ''))
			problems.push(
				spell('It has an id on {catalog} already: {text}.', {
					catalog: ExternalCatalog.name(found.catalog),
					text,
				}),
			);
		else if (found) typed['ext:' + found.catalog] = found.id;
		else if (catalog)
			problems.push(
				spell("Not an edition's id on {catalog}: {text}.", {catalog: ExternalCatalog.name(catalog), text}),
			);
		else problems.push(spell("Not an edition's address: {text}. For a bare id, pick its catalog.", {text}));
	}
	// a publisher the edition or the catalog has stays whole, though its name holds a comma
	const read = Edition.fromFields(typed, [...ed.publishers, ...knownPublishers()]);
	if (read.bad.length) problems.push(spell('Not understood: {bad}.', {bad: Text.joinPhrases(read.bad)}));
	if (!problems.length && !read.editions.length)
		problems.push(
			spell('An edition needs something, such as an id or a narrator. To take it off, press Remove edition.'),
		);
	const error = byId(`book-${i}-ed-${j}-error`);
	error.textContent = problems.join(' ');
	if (problems.length) return;
	const [first, ...more] = read.editions;
	first.id = ed.id;
	if (first.title && Book.sameTitle(first.title, d.book.title)) first.title = undefined;
	d.book.editions = [...d.book.editions.slice(0, j), first, ...more, ...d.book.editions.slice(j + 1)];
	for (const [catalog, id] of Object.entries(read.book))
		if (!d.book.idOn(catalog)) d.book.external = {...d.book.external, [catalog]: id};
	// an id typed into Another id, an id emptied, or a second ISBN changes the inputs the edition needs
	const idKeys = (x: Record<string, string>) =>
		Object.keys(x)
			.filter(k => k.startsWith('ext:') && x[k])
			.sort()
			.join(' ');
	const shown = Object.fromEntries(
		[...card.querySelectorAll('[data-key]')].map(el => [el.getAttribute('data-key'), 'x']),
	) as Record<string, string>;
	// (and an id field that held an address shows the id)
	const read_ = first.fields();
	const addressed = Object.keys(typed).some(k => k.startsWith('ext:') && Text.tidy(typed[k]) !== (read_[k] || ''));
	if (more.length || typed.more || addressed || idKeys(read_) !== idKeys(shown)) renderBook(i);
	else {
		fillElement(card.querySelector('summary') as HTMLElement, ...editionSummary(d, first));
		markFields(i);
	}
}

/** Mark a book's card, and its fields, as changed or not, without drawing the fields again. */
function markFields(i: number) {
	const d = DRAFTS[i];
	const card = byId(`book-${i}`);
	card.classList.toggle('changed', d.book.text() !== d.before.text());
	noteOpenReasons(i);
	for (const [k] of bookFields()) {
		const input = fieldById(inputId(i, null, k));
		const box = input.closest('.editField');
		if (box) box.classList.toggle('changed', input.value !== bookFieldText(d.before, k));
	}
	const links = fieldById(inputId(i, null, 'links')).closest('.linksField');
	if (links) links.classList.toggle('changed', d.book.links.join(' ') !== d.before.links.join(' '));
	showChangeCount();
}

// ------------------------------------------------------------------ editions changed
function openPanel(i: number, j: number, what: string | null) {
	OPEN_PANEL = what === null ? null : `${i}:${j}:${what}`;
	renderBook(i);
	const card = document.getElementById(`book-${i}-ed-${j}`);
	if (card) card.setAttribute('open', '');
}

export function mergeEditions(i: number, j: number, k: number) {
	OPEN_PANEL = null;
	try {
		DRAFTS[i].book.mergeEditions([j, k]);
	} catch (exc) {
		showIoStatus(spell(Text.errorPhrase(exc)), true);
		return;
	}
	renderBook(i);
}

export function splitEdition(i: number, j: number) {
	const move: string[] = [],
		copy: string[] = [];
	for (const select of byId(`book-${i}-ed-${j}-panel`).querySelectorAll('select') as unknown as HTMLSelectElement[]) {
		const k = select.getAttribute('data-split') as string;
		if (select.value === 'move') move.push(k);
		if (select.value === 'copy') copy.push(k);
	}
	try {
		DRAFTS[i].book.splitEdition(j, move, copy);
	} catch (exc) {
		byId(`book-${i}-ed-${j}-split-error`).textContent = spell(Text.errorPhrase(exc));
		return;
	}
	OPEN_PANEL = null;
	renderBook(i);
}

export function removeEdition(i: number, j: number) {
	const box = document.getElementById(`book-${i}-ed-${j}-exclude`) as HTMLInputElement | null;
	const ed = DRAFTS[i].book.removeEdition(j);
	if (box && box.checked) EXCLUDE = [...new Set([...EXCLUDE, ...Exclusions.editionEntries(ed)])];
	OPEN_PANEL = null;
	renderBook(i);
}

/**
 * Use as the book's title: the title edition `j` was released under made the book's, and the book's before
 * given to its other editions without one of their own, so each keeps the title it was released under (a box
 * set's edition keeps the set's).
 */
export function useEditionTitle(i: number, j: number) {
	const d = DRAFTS[i];
	const title = d && d.book.editions[j] ? d.book.editions[j].title : undefined;
	if (!title) return;
	d.book.useTitle(title, ed => sharedWith(d, ed) !== '');
	renderBook(i);
}

/** + Add an edition: an empty one, which needs a field filled in before Save. */
function addEdition(i: number) {
	const d = DRAFTS[i];
	d.book.editions = [...d.book.editions, new Edition()];
	renderBook(i);
	const card = document.getElementById(`book-${i}-ed-${d.book.editions.length - 1}`);
	if (card) card.setAttribute('open', '');
}

// ------------------------------------------------------------------ what Save would do
/** A value's change, "was → now", or the new value when there was none. */
const changedFrom = (was: string, now: string): string =>
	was ? spell('{was} → {now}', {was, now: now || spell('(empty)')}) : now;
/** A field's change in Review & save's list: its label (spelled here) and what changed. */
const fieldChange = (label: string, change: string): string =>
	spell('{field}: {change}', {field: spell(label), change});

/**
 * What changed on a book, one line each: its fields, and each edition's (added, removed or changed).
 */
export function bookChanges(before: Book, after: Book, excluded: string[] = []): string[] {
	const out: string[] = [];
	for (const [k, label] of BOOK_FIELDS) {
		const was = bookFieldText(before, k),
			now = bookFieldText(after, k);
		if (was !== now) out.push(fieldChange(label, changedFrom(was, now)));
	}
	const ids = (b: Book) =>
		Object.entries(b.external)
			.map(([k, v]) => `${ExternalCatalog.name(k)} ${v}`)
			.join(', ');
	if (ids(before) !== ids(after)) out.push(fieldChange('Ids', changedFrom(ids(before), ids(after))));
	if (before.links.join(' ') !== after.links.join(' '))
		out.push(fieldChange('Links', changedFrom(before.links.join(' '), after.links.join(' '))));
	const kept = new Set(after.editions.map(ed => ed.id).filter(id => id !== undefined));
	for (const ed of before.editions) {
		if (ed.id !== undefined && kept.has(ed.id)) continue;
		out.push(
			spell(
				Exclusions.editionEntries(ed).some(e => excluded.includes(e))
					? 'Removed edition: {edition}, and kept out of imports'
					: 'Removed edition: {edition}',
				{edition: editionName(ed).name},
			),
		);
	}
	for (const ed of after.editions) {
		const was = ed.id === undefined ? undefined : before.editions.find(x => x.id === ed.id);
		if (!was) {
			out.push(spell('New edition: {edition}', {edition: editionText(ed) || spell('(empty)')}));
			continue;
		}
		if (was.format() === ed.format()) continue;
		out.push(
			spell('Edition {edition}: {changes}', {
				edition: editionName(was).name,
				changes: editionFieldChanges(was, ed).join('; ') || spell('a cover'),
			}),
		);
	}
	return out;
}

/** What changed on an edition, one line per field (a cover alone, none). */
function editionFieldChanges(was: Edition, ed: Edition): string[] {
	const a = was.fields(),
		b = ed.fields();
	return [...new Set([...Object.keys(a), ...Object.keys(b)])]
		.filter(k => !k.startsWith('img:') && (a[k] || '') !== (b[k] || ''))
		.map(k => {
			const label = k.startsWith('ext:')
				? Edition.fieldLabel(k.slice(4))
				: (EDITION_FIELDS.find(([key]) => key === k) || [k, k])[1];
			return fieldChange(label, changedFrom(a[k] || '', b[k] || ''));
		});
}

/** Every change on the page, as [what it is on, the change]. */
export function changes(): [string, string][] {
	const out: [string, string][] = [];
	const id = seriesId();
	const name = id === null ? undefined : CATALOG.nameOf('series', id);
	if (name !== undefined) for (const line of seriesChanges(name)) out.push([name, line]);
	for (const d of DRAFTS)
		if (!d.added)
			for (const line of bookChanges(d.before, d.book, EXCLUDE))
				out.push([d.id ? d.book.title : spell('New book'), line]);
	const run = RUN;
	if (run) {
		// a new book, then what was changed on it before it is added
		const added = (kind: NewPick['kind'], n: number, line: string) => {
			const d = newDraft(kind, n)?.d;
			const changed = d ? bookChanges(d.before, d.book, []) : [];
			out.push([spell('New book'), changed.length ? spell('{book}, changed here', {book: line}) : line]);
			if (d) for (const c of changed) out.push([d.book.title, c]);
		};
		for (const [n, source] of FRESH_PICKS) {
			const from = run.review.fresh[n] && run.review.fresh[n].from.find(f => f.source === source);
			if (from)
				added('fresh', n, spell('{book}, as {catalog} has it', {book: from.line, catalog: run.labels[source]}));
		}
		for (const [n, {source, book}] of MISSING_PICKS)
			if (book && run.review.missing[n])
				added(
					'missing',
					n,
					spell('{book}, as {catalog} has it', {
						book: missingLine(run.review.missing[n], book),
						catalog: run.labels[source],
					}),
				);
		for (const source of INFO_PICKS)
			out.push([run.labels[source], spell('Keep the ids it found for the series and people')]);
		for (const {source, offers} of run.sendOffers()) {
			const keys = SEND_PICKS.get(source);
			for (const {group, at, line} of offers)
				if (keys && keys.has(`${group}-${at}`))
					out.push([run.labels[source], spell('{send}, once saved', {send: line})]);
		}
	}
	return out;
}

/**
 * The name of the series or author whose books are shown, or the book's title (a new book's, '' until it has
 * one); undefined when there is none.
 */
function shownName(): string | undefined {
	const editing = EDITING;
	if (editing.kind === 'author') return CATALOG.nameOf('authors', editing.id);
	if (editing.kind === 'book') return CATALOG.book(editing.id)?.title;
	if (editing.kind === 'add') return DRAFTS.length ? DRAFTS[0].book.title : undefined;
	if (editing.kind === 'missing') return undefined;
	return editing.id === null ? undefined : CATALOG.nameOf('series', editing.id);
}

/**
 * What the other catalogs are asked for: the series or the author shown, whose books they compare, or one book's
 * series (else its first author), of which they compare that book alone; undefined for a new book, which no
 * catalog has yet.
 */
function comparedPart(): {kind: 'series' | 'author'; name: string} | undefined {
	const editing = EDITING;
	if (editing.kind === 'add' || editing.kind === 'missing') return undefined;
	if (editing.kind === 'book') {
		const b = CATALOG.book(editing.id);
		if (!b) return undefined;
		if (b.series) return {kind: 'series', name: b.series};
		return b.authors.length ? {kind: 'author', name: b.authors[0]} : undefined;
	}
	const name = shownName();
	return name === undefined ? undefined : {kind: editing.kind, name};
}

/** The page the Edit page came from: the series', the author's, the book's, or (adding one) its series' or Books. */
function returnHref(): string | null {
	const editing = EDITING;
	if (editing.kind === 'author') return creditPageHref('authors', editing.id);
	if (editing.kind === 'book') return bookPageHref(editing.id);
	if (editing.kind === 'add') return editing.series ? seriesPageHref(editing.series) : 'books.html';
	if (editing.kind === 'missing') return null;
	return editing.id === null ? null : seriesPageHref(editing.id);
}

/** What the series panel changes on the series, one line each. */
function seriesChanges(name: string): string[] {
	const id = seriesId();
	const info = id === null ? undefined : CATALOG.series.get(id);
	const out: string[] = [];
	const newName = Text.tidy(fieldById('sf_name').value);
	if (newName && newName !== name) out.push(spell('Renamed to {name}', {name: newName}));
	const total = fieldById('sf_total').value.trim(),
		wasTotal = info ? totalText(info) : '';
	if (total !== wasTotal) out.push(fieldChange('Books released', total || spell('(empty)')));
	const status = fieldById('sf_status').value,
		wasStatus = info ? String(info.toJSON().status ?? '') : '';
	if (status !== wasStatus) out.push(fieldChange('Status', spell(status || 'unknown')));
	const reading = fieldById('sf_reading').value,
		wasReading = info ? String(info.toJSON().reading ?? '') : '';
	if (reading !== wasReading)
		out.push(
			fieldChange(
				'Your listening',
				Series.isReading(reading) ? spell(READING_CHOICES[reading]) : spell('not set'),
			),
		);
	const note = Text.tidy(fieldById('sf_note').value);
	if (note !== (info ? info.note || '' : '')) out.push(fieldChange('Note', note || spell('(empty)')));
	const ext = readExternalFields('sf_ext_', 'series', info ? info.external : {});
	const shown = (ids: Record<string, string>) => JSON.stringify(ExternalCatalog.order(ids) || {});
	if (ext.bad.length || shown(ext.ids) !== shown(info ? info.external : {}))
		out.push(spell('Its ids in other catalogs'));
	const links = Text.parseLinks(fieldById('sf_links').value).join(' ');
	if (links !== (info ? info.links.join(' ') : '')) out.push(fieldChange('Links', links || spell('(empty)')));
	return out;
}

/**
 * The series as its panel has it, checked as Check would: null and the problem named under the panel when
 * it can't be saved; `entry` null when every field is empty (it then keeps no info).
 */
async function readSeriesPanel(): Promise<{newName: string; entry: Series | null; note: string} | null> {
	const id = seriesId();
	const name = id === null ? undefined : CATALOG.nameOf('series', id);
	if (id === null || name === undefined) return null;
	const showError = (text: string) => {
		byId('seriesFormError').textContent = text;
		return null;
	};
	byId('seriesFormError').textContent = '';
	if (!Text.tidy(fieldById('sf_name').value)) return showError(spell('Give the series a name.'));
	// unchanged, it is kept as it is (Check may find fault with what it had: that is Check's to say)
	if (!seriesChanges(name).length) return {newName: name, entry: CATALOG.series.get(id) ?? null, note: ''};
	// an address that holds a name is looked up on its catalog for the id first
	const lookup = lookupIdFields('sf_ext_', 'series');
	const looked = lookup ? await lookup : {error: '', note: ''};
	if (looked.error) return showError(looked.error);
	const newName = Text.tidy(fieldById('sf_name').value);
	if (!newName) return showError(spell('Give the series a name.'));
	const totalTyped = fieldById('sf_total').value.trim();
	const note = Text.tidy(fieldById('sf_note').value);
	const had = CATALOG.series.get(id);
	const external = readExternalFields('sf_ext_', 'series', had ? had.external : {});
	if (external.bad.length)
		return showError(spell('Not an id or address there: {bad}.', {bad: external.bad.join('; ')}));
	const links = Text.parseLinks(fieldById('sf_links').value);
	const status = fieldById('sf_status').value;
	const reading = fieldById('sf_reading').value;
	// a series needs none of these; with all of them empty, it keeps none
	if (!(totalTyped || status || reading || note || Object.keys(external.ids).length || links.length))
		return {newName, entry: null, note: looked.note};
	// unchecked as typed: the Check below says what is wrong with the total or status; what is left empty is unknown
	const typed: Record<string, unknown> = {
		...(totalTyped ? {total: /^\d+$/.test(totalTyped) ? parseInt(totalTyped, 10) : totalTyped.toLowerCase()} : {}),
		...(status ? {status} : {}),
		...(reading ? {reading} : {}),
		...(note ? {note} : {}),
	};
	if (Object.keys(external.ids).length) typed.ext = ExternalCatalog.order(external.ids);
	if (links.length) typed.links = links;
	const {errors} = Validator.validate(JSON.parse(JSON.stringify(CATALOG.books)), {[name]: typed});
	const problems = errors
		.filter(e => Validator.labelOf(e)?.template === Validator.SERIES_LABEL)
		.map(Validator.unlabeled);
	if (problems.length) return showError(spell(Text.joinPhrases(problems)));
	return {newName, entry: Series.fromJSON(newName, typed), note: looked.note};
}

/** The problems that stop a book from being saved, as Check finds them on its editions. */
function bookProblems(b: Book): string[] {
	const needs = [
		...(b.title ? [] : [spell('A book needs a title.')]),
		...(b.authors.length ? [] : [spell('A book needs an author.')]),
	];
	if (needs.length) return needs;
	if (b.editions.some(ed => !ed.format())) return [spell('An edition is empty: fill it in, or remove it.')];
	const editions = b.editions.length ? {e: JSON.parse(JSON.stringify(b.editions))} : {}; // a book may have none
	// an edition's problem names it by its place, "edition #2: ...", not by the book the form shows
	return Validator.validate([{t: b.title, a: b.authors, ...editions}], {}).errors.map(e => {
		const label = Validator.labelOf(e);
		return label?.template === Validator.EDITION_LABEL
			? spell('edition #{n}: {problem}', {n: label.values.n, problem: Validator.unlabeled(e)})
			: spell(e);
	});
}

// ------------------------------------------------------------------ Review & save
/** Review & save: every change, listed, with Save; nothing when something can't be saved. */
export async function review() {
	const panel = byId('reviewPanel');
	setReviewing(false);
	await Promise.all(BOOK_LOOKUPS.values());
	const unread = unreadField();
	if (unread) return showProblem(unread, spell('Some fields are not understood: they are marked on their books.'));
	for (const [i, d] of DRAFTS.entries()) {
		const problems = bookProblems(d.book);
		byId(`book-${i}-error`).textContent = problems.join('; ');
		if (problems.length)
			return showProblem(
				byId(`book-${i}-error`),
				spell('{title}: {problems}', {title: d.book.title, problems: problems.join('; ')}),
			);
	}
	const series = EDITING.kind === 'series' ? await readSeriesPanel() : null;
	if (EDITING.kind === 'series' && !series) return showProblem(byId('seriesFormError'));
	const name = shownName();
	if (name === undefined) return;
	const lines = changes();
	if (series && series.newName !== name) {
		await loadRecords({seriesNamed: [series.newName]});
		if (CATALOG.nameIds.series.has(series.newName))
			lines.unshift([
				name,
				spell(
					series.entry && CATALOG.seriesInfo(series.newName)
						? 'There is already a series called {name}: these books move into it, and its total, status, listening status, note and ids are replaced by these.'
						: 'There is already a series called {name}: these books move into it.',
					{name: series.newName},
				),
			]);
	}
	fillElement(
		byId('reviewList'),
		...(lines.length
			? lines.map(([on, line]) => buildElement('li', {}, buildElement('b', {}, on), ': ', line))
			: [buildElement('li', {}, spell('Nothing changed.'))]),
	);
	(byId('reviewSaveBtn') as HTMLButtonElement).disabled = !lines.length;
	setReviewing(true);
	panel.scrollIntoView({behavior: 'smooth', block: 'center'});
}

/**
 * Open or close the review: while it is open the fields can't be changed (`inert`), so Save saves what the
 * review lists; Back closes it to edit again.
 */
function setReviewing(open: boolean) {
	byId('reviewPanel').classList.toggle('open', open);
	for (const part of ['seriesPanel', 'bookPanel', 'catalogPanel', 'editBooks', 'saveBar']) {
		if (open) byId(part).setAttribute('inert', '');
		else byId(part).removeAttribute('inert');
	}
}

/** The first problem shown under a book or an edition whose fields can't be read, or null when there is none. */
function unreadField(): HTMLElement | null {
	for (const [i, d] of DRAFTS.entries()) {
		if (d.error) return byId(`book-${i}-error`);
		for (const j of d.book.editions.keys()) {
			const error = document.getElementById(`book-${i}-ed-${j}-error`);
			if (error && error.textContent) return error;
		}
	}
	return null;
}

/** Why Review & save stopped: in the status line, and the problem it names scrolled into view, its cards opened. */
function showProblem(at: HTMLElement, status?: string) {
	if (status) showIoStatus(status, true);
	openCardsAround(at);
	at.scrollIntoView({behavior: 'smooth', block: 'center'});
}

/** Save: the books, the exclusions, then the series' rename and info. */
export async function save() {
	setReviewing(false);
	await Promise.all(BOOK_LOOKUPS.values());
	if (EDITING.kind === 'add') return saveNew();
	const series = EDITING.kind === 'series' ? await readSeriesPanel() : null;
	const name = shownName();
	if ((EDITING.kind === 'series' && !series) || name === undefined) return;
	// a box set's edition changed here changes on its other books too, so they are loaded first
	const keys = [
		...new Set(DRAFTS.filter(d => !d.added).flatMap(d => d.book.editions.flatMap(ed => ed.idAndIsbnKeys()))),
	];
	if (keys.length) await loadRecords({editionKeys: keys});
	let saved = 0,
		others = 0;
	const news = [
		...new Set(DRAFTS.filter(d => d.added || d.book.text() !== d.before.text()).flatMap(d => newEntries(d.book))),
	];
	for (const d of DRAFTS) {
		if (d.added || d.book.text() === d.before.text()) continue;
		if (!CATALOG.book(d.id)) continue; // removed in another tab meanwhile
		others += CATALOG.saveBook(d.id, d.book.clone());
		saved++;
	}
	const excluded = EXCLUDE.length ? CATALOG.addExclusions(EXCLUDE) : 0;
	// the new books picked, as changed on the page from what their catalog has (the page holds the whole catalog
	// once it asked one)
	let added = 0;
	const run = RUN;
	if (run)
		for (const [n, source] of FRESH_PICKS) {
			const d = newDraft('fresh', n)?.d;
			added += (run.addFresh(n, source, d && addedBook(d))?.added || []).length;
		}
	if (run)
		for (const [n, {book}] of MISSING_PICKS) {
			const d = newDraft('missing', n)?.d;
			if (book) added += run.addMissing(d ? addedBook(d) : book).added.length;
		}
	const parts: string[] = [];
	let newId: string | null = null;
	if (series) {
		const renamed = series.newName !== name;
		if (renamed) await loadRecords({seriesNamed: [series.newName]});
		const joins = renamed && CATALOG.nameIds.series.has(series.newName);
		const count = renamed ? CATALOG.renameEntry('series', name, series.newName) : 0;
		newId = CATALOG.idFor('series', series.newName);
		if (series.entry) CATALOG.series.set(newId, series.entry);
		else if (!joins) CATALOG.series.delete(newId);
		if (renamed)
			parts.push(
				spell('Renamed {name} to {newName} on {books}', {
					name,
					newName: series.newName,
					books: plural(count, 'book'),
				}),
			);
	}
	// after the series' own info, which the panel replaces: these fill in only what it lacks
	let infoIds = 0;
	if (run) for (const source of INFO_PICKS) infoIds += run.keepInfoIds(source);
	// not saved: the status line says why, and the page stays, so neither that nor the changes are lost
	if (!(await persist())) return;
	// sent only once the catalog is kept, so what was saved stays even if a catalog stops answering
	const sent = run && [...SEND_PICKS.values()].some(keys => keys.size) ? await run.send(SEND_PICKS) : null;
	parts.push(
		...[
			saved
				? EDITING.kind === 'book'
					? spell('saved {name}', {name})
					: spell('saved {books}', {books: plural(saved, 'book')})
				: '',
			others ? spell('updated the shared edition on {books}', {books: plural(others, 'other book')}) : '',
			added ? spell('added {books}', {books: plural(added, 'book')}) : '',
			excluded ? spell('kept {ids} out of imports', {ids: plural(excluded, 'edition id')}) : '',
			infoIds
				? spell('kept ids found for {entries}', {
						entries: plural(infoIds, 'series or person', 'series and people'),
					})
				: '',
			...(sent ? sent.done : []),
		].filter(Boolean),
	);
	if (newId !== null && newId !== seriesId()) {
		EDITING = {kind: 'series', id: newId};
		setAddress('replace', '#series=' + hashValue(newId));
	}
	await loadShown();
	// its sentences: what was saved (a list of what was done), the series' Hardcover note, the names new to the catalog
	const status = [
		parts.length
			? spell('{done}.', {done: parts.join(', ').replace(/^./, c => c.toUpperCase())})
			: spell('Saved {name}.', {name: series ? series.newName : name}),
		series ? series.note : '',
		news.length ? spell('New in the catalog: {names}.', {names: news.join(', ')}) : '',
		sent && sent.problems.length
			? spell('Not everything went through: {problems}.', {problems: sent.problems.join('; ')})
			: '',
	]
		.filter(Boolean)
		.join(' ');
	showIoStatus(status, Boolean(sent && sent.problems.length));
	const back = returnHref();
	if (back) openWithStatus(back, status);
}

/**
 * Save a new book: it is added to the catalog (with saveBook(), so a box set's edition typed on it fills in
 * from its other books, and changes there too), and its page opens. The page edits it from then on, so a save
 * refused leaves it to save again, not to add twice.
 */
async function saveNew() {
	const d = DRAFTS[0];
	if (EDITING.kind !== 'add' || !d) return;
	const book = d.book.clone();
	book.id = undefined;
	const keys = [...new Set(book.editions.flatMap(ed => ed.idAndIsbnKeys()))];
	if (keys.length) await loadRecords({editionKeys: keys});
	const news = newEntries(book);
	const others = CATALOG.saveBook(null, book);
	// saveBook gave it its id
	const id = String(book.id);
	EDITING = {kind: 'book', id};
	d.id = id;
	d.book = book.clone();
	d.before = book.clone();
	setAddress('replace', '#book=' + hashValue(id));
	if (!(await persist())) return render();
	const status = [
		spell('Added {title}.', {title: book.title}),
		others ? spell('Also updated the shared edition on {books}.', {books: plural(others, 'other book')}) : '',
		news.length ? spell('New in the catalog: {names}.', {names: news.join(', ')}) : '',
	]
		.filter(Boolean)
		.join(' ');
	showIoStatus(status);
	openWithStatus(bookPageHref(id), status);
}

/** Discard: nothing is saved, and the series' (or author's, or book's) page opens again. */
function discard() {
	const back = returnHref();
	if (back === null) return;
	void loadShown();
	location.assign(back);
}

/**
 * Remove series: the first press says what it does, the second takes the series off its books (they keep
 * everything else, but their number in it) and removes it, then goes to every series.
 */
async function removeSeries() {
	const id = seriesId(),
		name = id === null ? undefined : CATALOG.nameOf('series', id);
	if (id === null || name === undefined) return;
	if (changes().length) {
		byId('seriesFormError').textContent = spell('Save or discard the changes first.');
		return;
	}
	const count = CATALOG.booksOf('series', id).length;
	if (!REMOVING_SERIES) {
		REMOVING_SERIES = true;
		byId('seriesFormError').textContent = count
			? spell(
					'This takes {name} off its {books}, which stay in the catalog without a series or a number in it, and removes the series. Press Remove series again to do it.',
					{name, books: plural(count, 'book')},
				)
			: spell('This removes {name}, which no book is in. Press Remove series again to do it.', {name});
		return;
	}
	CATALOG.removeEntry('series', id);
	if (await persist()) location.replace('index.html');
}

/**
 * Remove book: the first press says what it does, the second takes the book out of the catalog and adds it to
 * the exclusions, so imports skip it, then goes to its series' page (or to Books).
 */
async function removeBook() {
	const id = EDITING.kind === 'book' ? EDITING.id : null;
	const b = id === null ? undefined : CATALOG.book(id);
	if (id === null || !b) return;
	if (!REMOVING_BOOK) {
		REMOVING_BOOK = true;
		byId('bookFormError').textContent = spell(
			changes().length
				? 'This takes {title} out of the catalog, and imports will skip it (your changes here are dropped). Press Remove book again to do it.'
				: 'This takes {title} out of the catalog, and imports will skip it. Press Remove book again to do it.',
			{title: b.title},
		);
		return;
	}
	const series = b.series ? CATALOG.nameIds.series.get(b.series) : undefined;
	// a box set's edition is on its titles too (loaded with it), and its title is the set's (Book.alternativeTitles)
	const shared = Book.sharedEditionTest(CATALOG.books);
	const [removed] = CATALOG.books.splice(
		CATALOG.books.findIndex(x => x.id === id),
		1,
	);
	CATALOG.addExclusions(removed.exclusionEntries(shared)); // so the next import does not bring it back
	if (!(await persist())) return;
	openWithStatus(
		series === undefined ? 'books.html' : seriesPageHref(series),
		spell('Removed {title}; imports will skip it.', {title: removed.title}),
	);
}

// ------------------------------------------------------------------ Fill in the series from other catalogs
/**
 * The series' info, asked with the books by Ask the catalogs: asks the catalogs a page may read about the series
 * (entry-fill.ts, loaded only now) and lists under the panel what they have that it lacks, to tick. Asking
 * changes nothing; Add puts the ticked values in the panel's empty fields, which Review & save then lists.
 */
export async function fillSeries(): Promise<void> {
	const id = seriesId();
	const name = id === null ? undefined : CATALOG.nameOf('series', id);
	if (id === null || name === undefined) return;
	const had = CATALOG.series.get(id);
	// what the panel holds now: a field that can't be read counts as empty, and Review & save says what is wrong with it
	const current = (): EntryInfo => {
		const total = fieldById('sf_total').value.trim().toLowerCase(),
			status = fieldById('sf_status').value;
		return {
			...(total ? {total: /^\d+$/.test(total) ? parseInt(total, 10) : ('many' as const)} : {}),
			...(status === 'ongoing' || status === 'complete' ? {status} : {}),
			external: readExternalFields('sf_ext_', 'series', had ? had.external : {}).ids,
			links: Text.parseLinks(fieldById('sf_links').value),
		};
	};
	const {fillEntry, addedText} = await import('./entry-fill.js');
	const {skipped} = await import('./edit-catalogs.js');
	await fillEntry({
		skip: skipped(),
		kind: 'series',
		name,
		current,
		books: DRAFTS.map(d => d.book),
		box: byId('sf_fill'),
		still: () => seriesId() === id && !byId('seriesPanel').hidden,
		onAdd: (info, added) => {
			fieldById('sf_total').value = info.total === undefined ? '' : String(info.total);
			fieldById('sf_status').value = info.status || '';
			fillExternalFields('sf_ext_', 'series', info.external);
			fieldById('sf_links').value = info.links.join('\n');
			showChangeCount();
			showIoStatus(addedText(added));
		},
	});
}

// ------------------------------------------------------------------ Fill in from another catalog
// One book's Fill in: the book a pasted address, id or ISBN names (or a title typed, found on AudiobookDB),
// looked up in the catalogs a page may read (catalog-lookup.ts), fills in the book's empty fields only, so
// nothing typed is lost. The lookup and the catalogs it asks are loaded only when it is used.
let FILLING: string | null = null; // what is being looked up, so pressing again doesn't ask twice

/** What Fill in says it filled in, by what CatalogLookup.fill names. */
const FILLED: Record<Filled, string> = {
	title: 'title',
	authors: 'authors',
	series: 'series',
	number: 'number in the series',
	genres: 'genres',
	id: "the book's id in another catalog",
	ids: "the book's ids in other catalogs",
	edition: 'an edition',
};

/** Fill in: look up what is typed in its field, and fill the book's gaps from it. */
export async function fillFromCatalog() {
	const field = fieldById('fillFrom'),
		text = field.value.trim();
	const d = DRAFTS[0];
	if (!text || FILLING === text || !oneBook() || !d) return;
	FILLING = text;
	showIoStatus(spell('Looking it up…'));
	try {
		const [{CatalogLookup}, {CatalogConnectors}] = await Promise.all([
			import('./modules/catalog-lookup.js'),
			import('./modules/catalog-connectors.js'),
		]);
		const server = savedServer();
		const found = await new CatalogLookup(
			url => fetch(url),
			keyedClients(CatalogConnectors.CLIENTS),
			server ? route => fetchViaProxy(route, server) : null,
		).find(text, d.book.authors);
		// the page started again meanwhile (another tab's save)
		if (DRAFTS[0] !== d) return;
		const b = d.book.clone();
		const filled = CatalogLookup.fill(b, found.book, {publishers: knownPublishers()}).map(what =>
			spell(FILLED[what]),
		);
		d.book = b;
		byId('bookFormError').textContent = '';
		const values = {
			catalogs: found.sources.join(spell(' and ')),
			filled: filled.join(', '),
			notes: Text.joinPhrases(found.notes),
		};
		showIoStatus(
			spell(
				filled.length
					? found.notes.length
						? 'Filled in from {catalogs}: {filled}. ({notes}.)'
						: 'Filled in from {catalogs}: {filled}.'
					: found.notes.length
						? 'Found on {catalogs}, but the book already has all it gives. ({notes}.)'
						: 'Found on {catalogs}, but the book already has all it gives.',
				values,
			),
		);
		if (field.value.trim() === text) field.value = '';
		if (!filled.length) return;
		renderBook(0);
		// read again as drawn, so what it said the book lacked goes
		readBookFields(0);
	} catch (err) {
		showIoStatus('');
		byId('bookFormError').textContent = spell("Couldn't fill in the book: {error}.", {
			error: Text.errorPhrase(err),
		});
	} finally {
		if (FILLING === text) FILLING = null;
	}
}

// ------------------------------------------------------------------ loading
/** Mark the nav bar's link to the list the page edits from as current: Books for a book, Authors for an author's. */
function markNav(href: string) {
	for (const link of document.querySelectorAll('nav.pages a'))
		link.classList.toggle('current', link.getAttribute('href') === href);
}

/** Load the series' or the author's books, and draw them as stored. */
export async function loadShown() {
	if (EDITING.kind === 'author') await loadAuthor();
	else if (EDITING.kind === 'book') await loadBook();
	else if (EDITING.kind === 'add') await loadNew();
	else if (EDITING.kind === 'series') await loadSeries();
}

/** The order of the books shown: by series number (an author's by series first, then number). */
function bookOrder(x: Book, y: Book): number {
	if (EDITING.kind !== 'author') return Book.bySeriesNumber(x, y);
	return (
		(x.series || '\uffff').localeCompare(y.series || '\uffff') ||
		Book.bySeriesNumber(x, y) ||
		x.title.localeCompare(y.title)
	);
}

/** Start the drafts from the books as they are now, nothing picked from the other catalogs. */
function startDrafts(books: Book[]) {
	EXCLUDE = [];
	OPEN_PANEL = null;
	FRESH_PICKS = new Map();
	MISSING_PICKS = new Map();
	INFO_PICKS = new Set();
	setReviewing(false);
	DRAFTS = books.map(b => ({id: b.id as string, before: b.clone(), book: b.clone(), error: ''}));
	render();
	drawCatalogFound();
}

/** Load the series and its books, and draw them as stored. */
export async function loadSeries() {
	const id = seriesId();
	if (id === null) return;
	await loadRecords({seriesBooks: [id], series: [id]});
	const name = CATALOG.nameOf('series', id);
	if (name === undefined) {
		byId('subtitle').textContent = spell('There is no such series in the catalog.');
		DRAFTS = [];
		render();
		return;
	}
	const info = CATALOG.series.get(id);
	document.title = spell('Edit {name} · Audiobook Catalog', {name});
	byId('subtitle').textContent = name;
	byId('backLink').setAttribute('href', seriesPageHref(id));
	byId('backLink').textContent = spell('← {name}', {name});
	fieldById('sf_name').value = name;
	fieldById('sf_total').value = info ? totalText(info) : '';
	fieldById('sf_status').value = info ? String(info.toJSON().status ?? '') : '';
	fieldById('sf_reading').value = info ? String(info.toJSON().reading ?? '') : '';
	fieldById('sf_note').value = info ? info.note || '' : '';
	fillExternalFields('sf_ext_', 'series', info ? info.external : {});
	fieldById('sf_links').value = info ? info.links.join('\n') : '';
	byId('seriesFormError').textContent = '';
	fillElement(byId('sf_fill'));
	REMOVING_SERIES = false;
	startDrafts(CATALOG.booksOf('series', id).slice().sort(bookOrder));
	drawSeriesChips();
}

/** Load the author's books (those that credit them as an author), and draw them as stored, by series. */
export async function loadAuthor() {
	if (EDITING.kind !== 'author') return;
	const id = EDITING.id;
	const credited = await queryCatalog(r => r.allKeys('credits', 'byTitle', r.keyRange.bound([id], [id, []])));
	await loadRecords({books: credited.map(key => (key as IDBValidKey[])[1] as string), contributors: [id]});
	const name = CATALOG.nameOf('authors', id);
	if (name === undefined) {
		byId('subtitle').textContent = spell('There is no such author in the catalog.');
		DRAFTS = [];
		render();
		return;
	}
	document.title = spell("Edit {name}'s books · Audiobook Catalog", {name});
	byId('subtitle').textContent = name;
	byId('backLink').setAttribute('href', creditPageHref('authors', id));
	byId('backLink').textContent = spell('← {name}', {name});
	startDrafts(CATALOG.booksOf('authors', id).slice().sort(bookOrder));
}

/**
 * Load the book, and the other books its editions are on (a box set's, which a change to the edition changes
 * too), and draw it as stored.
 */
export async function loadBook() {
	if (EDITING.kind !== 'book') return;
	const id = EDITING.id;
	await loadRecords({books: [id]});
	const had = CATALOG.book(id);
	const keys = had ? [...new Set(had.editions.flatMap(ed => ed.idAndIsbnKeys()))] : [];
	if (keys.length) await loadRecords({editionKeys: keys});
	const b = CATALOG.book(id);
	if (!b) {
		byId('subtitle').textContent = spell('There is no such book in the catalog.');
		byId('bookPanel').hidden = true;
		DRAFTS = [];
		render();
		return;
	}
	document.title = spell('Edit {title} · Audiobook Catalog', {title: b.title});
	byId('subtitle').textContent = b.title;
	byId('backLink').setAttribute('href', bookPageHref(id));
	byId('backLink').textContent = spell('← {name}', {name: b.title});
	byId('bookFormError').textContent = '';
	REMOVING_BOOK = false;
	startDrafts([b]);
}

/**
 * Start a new book, with what the address says: in the series named, by the author named, else by the authors
 * every book of the series has (its co-authors on some books left out).
 */
export async function loadNew() {
	const start = EDITING.kind === 'add' ? EDITING : {series: '', author: ''};
	if (start.series) await loadRecords({seriesBooks: [start.series], series: [start.series]});
	const series = start.series ? CATALOG.nameOf('series', start.series) || '' : '';
	const books = series ? CATALOG.books.filter(b => b.series === series) : [];
	const authors = start.author
		? [start.author]
		: books.length
			? books[0].authors.filter(a => books.every(b => b.authors.includes(a)))
			: [];
	document.title = spell('Add a book · Audiobook Catalog');
	byId('subtitle').textContent = spell('A new book');
	byId('backLink').setAttribute('href', returnHref() || 'books.html');
	byId('backLink').textContent = series ? spell('← {name}', {name: series}) : spell('← All books');
	byId('bookFormError').textContent = '';
	startDrafts([]);
	const book = new Book({title: '', authors});
	if (series) book.series = series;
	DRAFTS = [{id: '', before: new Book({title: '', authors: []}), book, error: ''}];
	render();
}

fillElement(byId('sf_reading'), readingOptions(spell('not set')));
for (const field of ['sf_name', 'sf_total', 'sf_status', 'sf_reading', 'sf_note'])
	byId(field).addEventListener('change', showChangeCount);
fillElement(byId('sf_ext'), ...externalFields('sf_ext_', 'series'));
byId('sf_ext').addEventListener('change', showChangeCount);
fillElement(
	byId('sf_linksBox'),
	linksField('sf_links', 'series', group => document.getElementById('sf_ext_' + group) as FormField | null, {
		onMoved: showChangeCount,
		attrs: {onchange: showChangeCount},
	}),
);
byId('seriesRemoveBtn').addEventListener('click', removeSeries);
byId('bookRemoveBtn').addEventListener('click', removeBook);
byId('fillFromBtn').addEventListener('click', () => void fillFromCatalog());
// Enter looks it up
byId('fillFrom').addEventListener('keydown', e => {
	if ((e as KeyboardEvent).key !== 'Enter') return;
	e.preventDefault();
	void fillFromCatalog();
});
byId('reviewBtn').addEventListener('click', review);
byId('reviewSaveBtn').addEventListener('click', save);
byId('reviewBackBtn').addEventListener('click', () => setReviewing(false));
byId('askBtn').addEventListener('click', () => void askCatalogs());
byId('discardBtn').addEventListener('click', discard);
byId('openAllBtn').addEventListener('click', () => openAllBooks(true));
byId('closeAllBtn').addEventListener('click', () => openAllBooks(false));

/** After a save took in what another tab changed (store.ts): the page shows the books as stored now. */
function refresh() {
	if (!changes().length) void loadShown();
}

export const READY = startPage(
	async () => {
		const author = valueFromPageHash(location.hash, 'author');
		const book = valueFromPageHash(location.hash, 'book');
		const parts = hashParts(location.hash);
		if (parts.has('add') || book !== null) {
			const adding = parts.has('add');
			markNav('books.html');
			byId('seriesPanel').hidden = true;
			byId('bookPanel').hidden = false;
			byId('eyebrow').textContent = spell(adding ? 'Add a book' : 'Edit book');
			byId('editBooksHead').hidden = true;
			if (adding) {
				EDITING = {kind: 'add', series: hashText(parts, 'series'), author: hashText(parts, 'author')};
				byId('catalogPanel').hidden = true;
				byId('bookRemoveBtn').hidden = true;
			} else {
				const asked = book as string;
				EDITING = {kind: 'missing'};
				// by its id, or by its title from an older link
				const id = await storedBookId(asked);
				if (id === null) {
					byId('subtitle').textContent = spell('There is no such book in the catalog.');
					byId('bookPanel').hidden = true;
					return;
				}
				EDITING = {kind: 'book', id};
				if (id !== asked) setAddress('replace', '#book=' + hashValue(id));
			}
		} else if (author !== null) {
			markNav('authors.html');
			byId('seriesPanel').hidden = true;
			byId('eyebrow').textContent = spell("Edit an author's books");
			EDITING = {kind: 'missing'};
			// by its id, or by name from an older link
			const id = await storedContributorId('author', author);
			if (id === null) {
				byId('subtitle').textContent = spell('No author to edit: open one from their page.');
				return;
			}
			EDITING = {kind: 'author', id};
		} else {
			const value = valueFromPageHash(location.hash, 'series');
			if (value !== null) await loadRecords({series: [value], seriesNamed: [value]});
			EDITING = {kind: 'series', id: idFromAddress('series', value)};
			if (EDITING.id === null) {
				byId('subtitle').textContent = spell('No series to edit: open one from its page.');
				return;
			}
		}
		await loadShown();
		void loadFormNames();
		ASKING = showCatalogPicks();
	},
	{refresh},
);
