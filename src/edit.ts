// The Edit page (edit.html#series=<id>; #author=<id> for an author's books; #book=<id> for one book; #add for a
// new book, with &series=<id> or &author=<name> to start it with), the Workbench: a series and every book in it on
// one page (or an author's books, or one book), each book with its fields and its editions, edited in place. A bar
// on top holds Discard, the catalogs to ask and the changes with Review & save; the rail lists what there is to
// edit (the series, its books, the books the catalogs found), and the panel of the one picked shows beside it
// (every book's panel is on the page, the others hidden, so what is typed is read and saved alike). Editions are
// merged, split and removed here too (a removed one may be excluded from imports, Exclusions.editionEntries). The
// other catalogs are asked on request (edit-catalogs.ts, loaded with import()): what they have that
// differs is shown on each book to pick, with what they would add and the books none of yours are, and your books
// to put on your shelves there (and their reads), sent when the page saves, once ticked. One book also
// fills in from a catalog's page (Fill in, catalog-lookup.ts, loaded with import()), and is removed here. Nothing
// is saved until Review & save lists every change and Save is pressed: the books are edited as copies (`DRAFTS`),
// and Save puts them in the catalog with saveBook(), then adds the new books picked, renames the series and saves
// its info, and once that is kept sends to the catalogs what was ticked to send.
import {Text} from './modules/text.js';
import type {Phrase} from './modules/text.js';
import {Book} from './modules/book.js';
import {Cover} from './modules/cover.js';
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
	whenSaved,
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
	hashOf,
} from './store.js';
import {
	spell,
	spellParts,
	plural,
	byId,
	fieldById,
	buildElement,
	fillElement,
	joined,
	showIoStatus,
	markNav,
	scrollBehavior,
} from './dom.js';
import {
	externalFields,
	linksField,
	fillExternalFields,
	readExternalFields,
	catalogIcon,
	showFilledIds,
	idMenu,
} from './id-fields.js';
import {lookupIdFields, lookupBookId, keyedClients, savedServer, fetchViaProxy} from './connections.js';
import type {FieldId} from './connections.js';
import {coverImage, editionText, totalText, seriesStatusOptions, seriesStatusLabel} from './book-list.js';
import {comboField, newNames, refreshNewNotes} from './combo-box.js';
import type {NewNote} from './combo-box.js';
import type {Child, FormField} from './dom.js';
import type {NamedKind} from './modules/catalog.js';
import type {CatalogRun, CatalogChoice, SendPicks, Offer} from './edit-catalogs.js';
import type {FieldChoices, ValueChoice} from './modules/book-review.js';
import type {NotAudio, InfoId} from './modules/shelf-sync.js';
import type {Filled} from './modules/catalog-lookup.js';
import type {EntryInfo} from './modules/book-source.js';
import type {CatalogClient} from './modules/catalog-client.js';

/** A book being edited: the book as loaded (`before`, as stored text) and the copy the page changes. */
export type Draft = {
	id: string;
	before: Book;
	book: Book;
	error: string;
	// Unparsed text belongs to this draft too. A redraw must never quietly discard it.
	invalid?: Map<string, string>;
	editionErrors?: Map<string | Edition, {message: string; values: Record<string, string>}>;
	added?: NewPick;
};
/**
 * A new book picked to add (`kind` and its place in the review's fresh or missing books), drafted on the page
 * as its catalog has it (`before`), so it can be changed before it is added.
 */
export type NewPick = {kind: 'fresh' | 'missing'; n: number};
// the ids a new book's editions have on the page, so a field changed is told from the catalog's; never stored
const NEW_EDITION = 'new-edition-';
let nextEdition = 0;
function identifyEditions(book: Book) {
	for (const ed of book.editions) ed.id ??= NEW_EDITION + ++nextEdition;
}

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
/** Individual series and contributor suggestions, by source and entry in that source. */
export let INFO_PICKS: Set<string> = new Set();
/** What is ticked to send to the catalogs asked (their plans' entries, `<group>-<at>`), by catalog; sent on Save. */
export let SEND_PICKS: SendPicks = new Map();
/** The series' books, in series order, as the page has changed them. */
export let DRAFTS: Draft[] = [];
/** The entries Save adds to the exclusions list: the removed editions to keep out of imports. */
export let EXCLUDE: string[] = [];
// what an edition's Merge, Split or Remove has open: "<book place>:<edition place>:<what>"
let OPEN_PANEL: string | null = null;
/**
 * The entry of the rail whose panel is shown (`RailEntry.key`): 'series', 'book-<id>' for a book of yours,
 * 'fresh-<n>' or 'missing-<n>' for a book the catalogs found, 'catalogs' for what else they found; '' for the
 * first. One book's page has no rail, and shows its panels all.
 */
export let PICKED = '';
/** What the rail lists, in its order, as last drawn. */
let ENTRIES: RailEntry[] = [];
// the id fields shown though empty (revealed with Add an id, or typed into), by book and for the series
const IDS_SHOWN: WeakMap<Draft, Set<string>> = new WeakMap();
let SERIES_IDS_SHOWN: Set<string> = new Set();
/** The id fields of a book shown though empty. */
function idsShown(d: Draft): Set<string> {
	const had = IDS_SHOWN.get(d);
	if (had) return had;
	const shown: Set<string> = new Set();
	IDS_SHOWN.set(d, shown);
	return shown;
}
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
	['coverUrl', 'Cover image URL'],
	['ls', 'Listening status'],
	['r', 'Listened'],
	// you are listening to it now when either is filled in
	['crs', 'Listening since'],
	['cra', 'Place in the book'],
];
/** The book fields with an input on this page. */
const bookFields = (): [string, string][] => BOOK_FIELDS.filter(([k]) => k !== 's' || EDITING.kind !== 'series');
// The sections of a book's panel its fields are in, by their keys: the book itself, and your listening to it.
const BOOK_SECTIONS: [string, string[]][] = [
	['Book', ['t', 'a', 's', 'sn', 'g', 'pl', 'coverUrl']],
	['Listening', ['ls', 'r', 'crs', 'cra']],
];
// The fields of an edition the page edits, besides its ids: [Edition.fields() key, label].
const EDITION_FIELDS: [string, string][] = [
	['t', 'Released as'],
	['n', 'Narrators'],
	['p', 'Publishers'],
	['d', 'Released'],
	['len', 'Length'],
	['isbn', 'ISBN'],
	['desc', 'Description'],
	['img', 'Cover URL'],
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
	if (key === 'coverUrl') return b.coverUrl || '';
	if (key === 'ls') return b.hasListened ? 'listened' : 'unlistened';
	if (key === 'r') return b.read.join(', ');
	if (key === 'crs') return b.reading?.since || '';
	if (key === 'cra') return b.reading?.at === undefined ? '' : Text.formatTimecode(b.reading.at);
	return '';
}

const listeningStatusText = (value: string): string => spell(value === 'listened' ? 'Listened' : 'Not yet listened');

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
const redrawChoices = new WeakMap<Element, () => void>();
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
	choices?: () => FieldChoices[],
	{
		names,
		extra = [],
		onChoice,
	}: {names?: string; extra?: HTMLElement[]; onChoice?: (choice: ValueChoice) => void} = {},
): HTMLElement {
	// links one per line
	const input = buildElement(attrs['data-key'] === 'links' ? 'textarea' : 'input', {id, ...attrs});
	(input as HTMLInputElement).value = value;
	const onchange = (attrs.onchange as (() => void) | undefined) || (() => {});
	const named = names === undefined ? undefined : NAME_FIELDS[names];
	const chips = buildElement('div', {class: 'editSuggestions'});
	if (choices) {
		const draw = () => {
			const rows = choiceChips(id, input.value, choices(), choice => {
				onChoice?.(choice);
				onchange();
			});
			if (chips.innerHTML !== rows.map(x => x.outerHTML).join('')) fillElement(chips, ...rows);
		};
		redrawChoices.set(input, draw);
		input.addEventListener('change', () => markChips(chips, input.value));
		draw();
	}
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
		choices ? chips : null,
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

/** What a catalog's value under a field says it does: Use, or (the value the field holds) In use. */
function useLabel(picked: boolean): Child[] {
	return picked
		? [buildElement('span', {class: 'icon i-check', 'aria-hidden': 'true'}), spell('In use')]
		: [spell('Use')];
}

/** Mark which of a field's values (choiceChips()) the field holds now. */
function markChips(box: Element, value: string) {
	for (const chip of box.querySelectorAll('.editChip')) {
		const picked = Text.norm(chip.querySelector('.editChipText')?.textContent || '') === Text.norm(value);
		chip.classList.toggle('picked', picked);
		const use = chip.querySelector('.editChipUse');
		if (use) fillElement(use, ...useLabel(picked));
	}
}

/**
 * The other catalogs' values for a field, under it: each a line with the catalogs that have it, the value, and Use,
 * which puts it in the field's input (`id`), then read as if typed (`onchange`). The one the field holds says so.
 */
function choiceChips(
	id: string,
	value: string,
	choices: FieldChoices[],
	onChoice: (choice: ValueChoice) => void,
): HTMLElement[] {
	const all = choices.flatMap(f => f.choices);
	if (!all.length) return [];
	const box = buildElement(
		'div',
		{class: 'editChips'},
		...all.map((c, n) => {
			const picked = Text.norm(c.text) === Text.norm(value);
			return buildElement(
				'button',
				{
					type: 'button',
					class: picked ? 'editChip picked' : 'editChip',
					id: `${id}-pick-${n}`,
					title: spell("Use {catalogs}'s value", {catalogs: c.labels.join(spell(' and '))}),
					onclick: () => {
						fieldById(id).value = c.text;
						markChips(box, c.text);
						onChoice(c);
					},
				},
				buildElement(
					'span',
					{class: 'editChipFrom'},
					...c.labels.flatMap(iconOfLabel),
					buildElement('span', {class: 'visuallyHidden'}, c.labels.join(', ')),
				),
				' ',
				buildElement('span', {class: 'editChipText'}, c.text),
				' ',
				buildElement('span', {class: 'editChipUse'}, ...useLabel(picked)),
			);
		}),
	);
	return [box];
}

/**
 * What the other catalogs say of a book's field (`ed` null) or of its edition `ed` (at `j` in the book).
 */
function choicesFor(d: Draft, ed: Edition | null, j: number | null, key: string): FieldChoices[] {
	const reviewed = RUN && RUN.forBook(d.id);
	if (!reviewed) return [];
	return reviewed.fields.filter(f => {
		if (f.field !== key) return false;
		if (ed === null) return f.editionPlace === null;
		if (f.editionPlace === null) return false;
		return f.edition !== null ? f.edition === ed.id : f.editionPlace === j;
	});
}

// ------------------------------------------------------------------ a book's panel
/**
 * What the rail marks on a book: whether it changed, whether a field of it can't be read, and the catalogs (by
 * place) that have something for it once asked (a value its field doesn't hold now, a note that an edition may
 * not be an audiobook, something to take).
 */
function bookMarks(d: Draft): {changed: boolean; error: boolean; finds: number[]} {
	const run = RUN;
	const reviewed = run && run.forBook(d.id);
	const finds = new Set<number>();
	if (run && reviewed) {
		const now = (f: FieldChoices): string => {
			if (f.editionPlace === null) return bookFieldText(d.book, f.field);
			const ed =
				f.edition !== null ? d.book.editions.find(x => x.id === f.edition) : d.book.editions[f.editionPlace];
			return ed ? ed.fields()[f.field] || '' : '';
		};
		for (const f of reviewed.fields)
			for (const c of f.choices)
				if (Text.norm(c.text) !== Text.norm(now(f)))
					for (const label of c.labels) finds.add(run.labels.indexOf(label));
		for (const n of [...reviewed.notAudio, ...reviewed.conflicts]) finds.add(n.source);
		for (const o of offersFor(d)) finds.add(o.source);
	}
	return {
		changed: d.book.text() !== d.before.text(),
		error: !!d.error || !!d.editionErrors?.size,
		finds: [...finds].filter(s => s >= 0).sort((x, y) => x - y),
	};
}

/** A book's line under its title: its number in the series (an author's book, its series too) and its editions. */
function bookLine(b: Book): string {
	const editions = b.editions.length ? plural(b.editions.length, 'edition') : spell('no editions yet');
	if (!b.editions.length && !b.number && (EDITING.kind === 'series' || !b.series)) return spell('No editions yet');
	if (EDITING.kind === 'series' || !b.series)
		return b.number ? spell('Book {number}, {editions}', {number: b.number, editions}) : editions;
	return b.number
		? spell('{series}, book {number}, {editions}', {series: b.series, number: b.number, editions})
		: spell('{series}, {editions}', {series: b.series, editions});
}

/** A section of a panel: its heading and what it holds (its class `fs-<end of the heading's id>`: `fs-links`). */
function panelSection(head: string, id: string, ...children: Child[]): HTMLElement {
	return buildElement(
		'section',
		{class: `fs fs-${id.replace(/^.*-/, '')}`, 'aria-labelledby': id},
		buildElement('h3', {class: 'fsHead', id}, spell(head)),
		...children,
	);
}

/**
 * A book's panel: its title, number and editions with a link to its page, then its fields in sections (the book,
 * your listening, its ids in other catalogs with what they found, its links), and its editions. A book of yours is
 * a panel of the page (`wPanel`, picked in the rail by its `data-entry`); a new book's is in the panel of its
 * catalog's book.
 */
function bookCard(d: Draft, i: number): HTMLElement {
	const b = d.book;
	const onchange = () => readBookFields(i);
	const statusId = inputId(i, null, 'ls');
	const status = buildElement(
		'select',
		{id: statusId, onchange, disabled: !!b.read.length},
		['listened', 'unlistened'].map(value => buildElement('option', {value}, listeningStatusText(value))),
	);
	status.value = bookFieldText(b, 'ls');
	const statusField = buildElement(
		'div',
		{class: status.value === bookFieldText(d.before, 'ls') ? 'editField' : 'editField changed'},
		buildElement('label', {for: statusId}, spell('Listening status')),
		status,
	);
	const fieldOf = (k: string, label: string) =>
		field(
			inputId(i, null, k),
			label,
			bookFieldText(b, k),
			bookFieldText(d.before, k),
			{
				'data-book': String(i),
				onchange,
				...(k === 'cra' ? {placeholder: spell('h:mm:ss')} : {}),
				...(k === 'coverUrl' ? {type: 'url', placeholder: 'https://…'} : {}),
			},
			() => choicesFor(d, null, null, k),
			{
				...(k in NAME_FIELDS ? {names: k} : {}),
				...(k === 'a'
					? {onChoice: (c: ValueChoice) => (d.book.authorExternal = Book.copyCreditIds(c.creditIds))}
					: {}),
				...(k === 'r' ? {extra: [readTodayButton(inputId(i, null, k), onchange)]} : {}),
				...(k === 'crs' ? {extra: [startTodayButton(inputId(i, null, k), onchange)]} : {}),
			},
		);
	const shown = bookFields();
	const sections = BOOK_SECTIONS.map(([head, keys], n) =>
		panelSection(
			head,
			`book-${i}-head-${n}`,
			buildElement(
				'div',
				{class: 'fg editFields'},
				...shown
					.filter(([k]) => keys.includes(k))
					.map(([k, label]) => (k === 'ls' ? statusField : fieldOf(k, label))),
			),
		),
	);
	const prefix = inputId(i, null, 'ext_');
	const ids = buildElement(
		'div',
		{
			class: 'idFields extFields',
			id: inputId(i, null, 'ext'),
			onchange: () => readBookIds(i),
			// an address left in another catalog's field moves to that one's, which then shows
			onfocusout: () => {
				showFilledIds(prefix, 'book', idsShown(d));
				// A pasted URL may have moved to another catalog after the change event.
				if (d.invalid?.size && !BOOK_LOOKUPS.has(d)) readBookFields(i);
			},
		},
		...externalFields(prefix, 'book', [], {marks: true}),
	);
	// a catalog's page typed among the links goes to its id field
	const links = linksField(
		inputId(i, null, 'links'),
		'book',
		group => document.getElementById(prefix + group) as FormField | null,
		{
			value: b.links.join('\n'),
			onMoved: () => {
				showFilledIds(prefix, 'book', idsShown(d));
				readBookFields(i);
			},
			attrs: {onchange: () => readBookFields(i)},
		},
	);
	links.classList.toggle('changed', b.links.join(' ') !== d.before.links.join(' '));

	return buildElement(
		'section',
		{
			class: d.added ? 'editBook' : 'editBook wPanel',
			id: `book-${i}`,
			'aria-labelledby': `book-${i}-title`,
			...(d.added ? {} : {'data-entry': entryKey(d)}),
		},
		buildElement(
			'div',
			// (a new book being added is named by the bar on top)
			{class: 'wh', hidden: EDITING.kind === 'add'},
			buildElement(
				'div',
				{class: 'whText'},
				buildElement('h2', {class: 'whTitle', id: `book-${i}-title`}, b.title || spell('A new book')),
				buildElement('p', {class: 'whSub', id: `book-${i}-sub`}, bookLine(b)),
			),
			...(d.added || !d.id
				? []
				: [
						buildElement(
							'a',
							{class: 'btn ghost whOpen', href: bookPageHref(d.id)},
							spell('Open its page'),
							buildElement('span', {class: 'icon i-next', 'aria-hidden': 'true'}),
						),
					]),
		),
		buildElement('p', {class: 'formError', id: `book-${i}-error`}, d.error),
		...sections,
		panelSection(
			'In other catalogs',
			`book-${i}-head-ids`,
			ids,
			buildElement('div', {class: 'idMore'}, idMenu(prefix, 'book', idsShown(d), ids)),
			suggestionSlot(`book-${i}-offers`, bookOffers(d, i)),
		),
		panelSection('Links', `book-${i}-head-links`, links),
		panelSection(
			'Editions',
			`book-${i}-head-editions`,
			...b.editions.map((ed, j) => editionCard(d, i, j)),
			...(b.editions.length ? [] : [buildElement('p', {class: 'hint'}, spell('No editions yet.'))]),
			suggestionSlot(`book-${i}-more-offers`, newEditionOffers(d, i)),
			suggestionSlot(`book-${i}-excluded`, excludedEditions(d)),
			buildElement(
				'button',
				{type: 'button', class: 'editAddEdition', onclick: () => addEdition(i)},
				spell('+ Add an edition'),
			),
		),
	);
}

/**
 * An edition's card, closed at first: its summary line (what tells it apart, and what the catalogs say of it), then
 * what they would change on it, its fields, its ids (those it has, and Add an id for another), and Merge, Split and
 * Remove.
 */
function editionCard(d: Draft, i: number, j: number): HTMLElement {
	const ed = d.book.editions[j];
	const was = editionBefore(d, ed);
	const wasFields = was ? was.fields() : {};
	const fields = ed.fields();
	const onchange = () => readEditionFields(i, j);
	const ext = Object.keys(fields).filter(k => k.startsWith('ext:'));
	const fieldOf = ([k, label]: [string, string]) =>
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
				...(k === 'img' ? {type: 'url', placeholder: 'https://…'} : {}),
				// an edition's page on a catalog typed among its links goes to its id
				...(k === 'links'
					? {placeholder: spell('https://… one per line'), onfocusout: () => editionLinksToIds(i, j)}
					: {}),
			},
			() => choicesFor(d, d.book.editions[j], j, k),
			k === 'n' || k === 'p'
				? {
						names: k,
						onChoice: c => {
							const ids = Edition.copyCreditIds(c.creditIds);
							const current = d.book.editions[j];
							if (k === 'n') current.narratorExternal = ids;
							else current.publisherExternal = ids;
						},
					}
				: {},
		);
	// its ids: those it has, and Another id behind Add an id
	const another = anotherIdField(i, j, onchange);
	another.hidden = true;
	const addId = buttonFor(
		'+ Add an id',
		() => {
			another.hidden = false;
			addId.hidden = true;
			document.getElementById(inputId(i, j, 'more'))?.focus();
		},
		`book-${i}-ed-${j}-add-id`,
		'btn small ghost addIdBtn',
	);
	const ids = [
		...ext.map(k =>
			field(inputId(i, j, k), Edition.fieldLabel(k.slice(4)), fields[k], wasFields[k] || '', {
				'data-key': k,
				onchange,
			}),
		),
		another,
	];
	const panel = OPEN_PANEL && OPEN_PANEL.startsWith(`${i}:${j}:`) ? OPEN_PANEL.split(':')[2] : null;
	return buildElement(
		'details',
		{
			class: was && !editionFieldChanges(was, ed).length ? 'editEdition' : 'editEdition changed',
			id: `book-${i}-ed-${j}`,
			'data-edition': JSON.stringify([d.id || d.added, ed.id]),
		},
		buildElement('summary', {}, ...editionSummary(d, ed), ...editionMarks(d, j)),
		buildElement(
			'div',
			{class: 'edBody'},
			suggestionSlot(`book-${i}-ed-${j}-offers`, editionFinds(d, i, j)),
			buildElement(
				'div',
				{class: 'fg editFields'},
				...EDITION_FIELDS.filter(([k]) => k !== 'links').map(fieldOf),
			),
			buildElement('h4', {class: 'edHead'}, spell('Its ids')),
			buildElement('div', {class: 'fg editFields edIds'}, ...ids),
			buildElement('div', {class: 'idMore'}, addId),
			...EDITION_FIELDS.filter(([k]) => k === 'links').map(fieldOf),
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
		),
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
	const keys = Object.keys(fields).filter(k => k !== 'img' && k !== 'links');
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
	const reviewed = run && run.forBook(d.id);
	if (!run || !reviewed) return [];
	const labels = run.labels;
	const seen: Set<string> = new Set();
	const links: Child[] = [];
	const link = (url: string | null, source: number) => {
		if (!url || seen.has(url)) return;
		seen.add(url);
		links.push(outLink(url, labels[source], run.keys[source]));
	};
	for (const entry of reviewed.entries) link(entry.url, entry.source);
	const missing: string[] = [];
	run.keys.forEach((key, source) => {
		if (reviewed.entries.some(e => e.source === source && e.url)) return;
		const found = d.book.idOn(key) ? d.book : run.stale(d.id, source) ? null : run.idsFor(d.book, source);
		const id = found && found.idOn(key);
		if (id) link(ExternalCatalog.url(key, 'book', id), source);
		else if (reviewed.notFound.includes(source)) missing.push(labels[source]);
	});
	if (missing.length)
		links.push(
			buildElement(
				'span',
				{class: 'editNotFound'},
				spell('not found on {catalogs}', {catalogs: missing.join(', ')}),
			),
		);
	const paused = labels.filter((_, s) => run.stale(d.id, s));
	if (paused.length)
		links.push(
			buildElement(
				'span',
				{class: 'editNotFound'},
				spell('Ids changed. Ask again for suggestions from {catalogs}.', {catalogs: paused.join(', ')}),
			),
		);
	return joined(links, ' · ');
}

function offersFor(d: Draft): Offer[] {
	return RUN?.offersFor(d.book) ?? [];
}

/** Resolve an action against the current draft. Never install a copy captured while drawing the button. */
function takeOffer(d: Draft, i: number, run: CatalogRun, offer: Offer, apply: (after: Book) => Book) {
	if (DRAFTS[i] !== d || RUN !== run || run.stale(d.id, offer.source)) return;

	const latest = offersFor(d).find(o => o.key === offer.key);
	if (!latest) return;
	d.book = apply(latest.after);
	identifyEditions(d.book);
	run.update(d.book, true, d.invalid);
	renderBook(i);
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
	if (d.editionErrors?.has(ed.id ?? ed)) return [];
	const out: {offer: Offer; lines: string[]; now: Edition}[] = [];
	for (const offer of offersFor(d)) {
		const now = editionIn(offer.after, ed, j);
		if (!now) continue;
		const lines = editionFieldChanges(ed, now);
		if (lines.length) out.push({offer, lines, now});
	}
	return out;
}

/** The notes that an edition may not be an audiobook, as the catalogs say (by the id or ISBN they name, `NotAudio.key`). */
function notAudioOf(d: Draft, ed: Edition): {source: number; note: NotAudio}[] {
	const reviewed = RUN && RUN.forBook(d.id);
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

function suggestionSlot(id: string, children: HTMLElement[]) {
	return buildElement('div', {class: 'editSuggestions', id}, ...children);
}

function bookOffers(d: Draft, i: number) {
	const links = catalogLinks(d);
	return [...(links.length ? [buildElement('p', {class: 'editBookLinks'}, ...links)] : []), ...catalogFinds(d, i)];
}

/** Refresh only changed suggestions. Unchanged buttons survive the blur before their click. */
function refreshOffers(d: Draft, i: number) {
	const refresh = (id: string, rows: HTMLElement[]) => {
		const box = byId(id);
		if (box.innerHTML !== rows.map(row => row.outerHTML).join('')) fillElement(box, ...rows);
	};
	refresh(`book-${i}-offers`, bookOffers(d, i));
	refresh(`book-${i}-more-offers`, newEditionOffers(d, i));
	d.book.editions.forEach((ed, j) => {
		refresh(`book-${i}-ed-${j}-offers`, editionFinds(d, i, j));
		fillElement(
			byId(`book-${i}-ed-${j}`).querySelector('summary')!,
			...editionSummary(d, ed),
			...editionMarks(d, j),
		);
	});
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
					takeOffer(d, i, run, offer, after => bookPartOf(d, after));
				}),
			);
	}
	// a note that names none of its editions (as they are now) stays with the book
	const reviewed = run.forBook(d.id);
	for (const {source, id, title} of reviewed?.conflicts ?? []) {
		const site = run.keys[source];
		const url = ExternalCatalog.url(site, 'book', id);
		out.push(
			buildElement(
				'p',
				{class: 'editNotAudio'},
				spell('Check the {catalog} id. You have {mine}. A possible match for “{title}” has id {id}.', {
					catalog: run.labels[source],
					mine: d.book.idOn(site) ?? '',
					title,
					id,
				}),
				url ? outLink(url, run.labels[source], site) : null,
			),
		);
	}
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
					if (RUN !== run || DRAFTS[i] !== d || run.stale(d.id, source)) return;
					const fixed = run.fixEdition(d.book, source, fix, false);
					if (!fixed) return;
					d.book = fixed;
					run.update(d.book, true);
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
					if (RUN !== run || DRAFTS[i] !== d || run.stale(d.id, source)) return;
					const fixed = run.fixEdition(d.book, source, fix, true);
					if (!fixed) return;
					d.book = fixed;
					run.update(d.book, true);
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
							takeOffer(d, i, run, offer, after => {
								const current = newEditionsOf(d, after).find(
									x => JSON.stringify(x) === JSON.stringify(ed),
								);
								if (current) d.book.editions.push(current.clone());
								return d.book;
							});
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
				lines.join('; '),
				() => {
					takeOffer(d, i, run, offer, after => {
						const current = d.book.editions[j];
						if (!current || ed.id !== current.id || d.editionErrors?.has(current.id ?? current))
							return d.book;
						const suggested = editionIn(after, current, j);
						return suggested ? withEditionOf(d, j, suggested) : d.book;
					});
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
	const kept = new Set(before.editions.map(ed => ed.coverUrl));
	const added = new Set(after.editions.map(ed => ed.coverUrl).filter(url => url && !kept.has(url)));
	const images = [...added].map(img =>
		coverImage(Book.fromJSON({t: after.title, a: after.authors, e: [{img}]}), 'small'),
	);
	return images.length ? [buildElement('span', {class: 'editCovers'}, ...images)] : [];
}

/**
 * The editions the catalogs list for the book that you keep out of imports, behind a link: never taken, and
 * not used for the values offered.
 */
function excludedEditions(d: Draft): HTMLElement[] {
	const reviewed = RUN && RUN.forBook(d.id);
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
				spell('You keep these out of imports: nothing of theirs is taken or offered. Tidy up lists them.'),
			),
			buildElement('ul', {}, ...rows),
		),
	];
}

// ------------------------------------------------------------------ the other catalogs on the page
/**
 * The catalogs to ask, in the bar on top: each its mark (its site's icon) to tick, ticked unless left out
 * (remembered for the next run), dimmed when unticked or when it can't be asked, which its tooltip says why.
 */
function drawCatalogPicks(choices: CatalogChoice[], setSkipped: (catalog: string, skip: boolean) => void) {
	fillElement(
		byId('catalogPicks'),
		...choices.map(c =>
			buildElement(
				'label',
				{
					class: c.cantAsk ? 'askPick editCheck cant' : 'askPick editCheck',
					title: c.cantAsk
						? spell('{catalog} {why}', {catalog: c.label, why: c.cantAsk})
						: spell('Ask {catalog}', {catalog: c.label}),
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
				buildElement('span', {class: 'askName'}, c.label),
				...(c.cantAsk
					? [buildElement('span', {class: 'editWhy'}, ' ', spell('({why})', {why: c.cantAsk}))]
					: []),
			),
		),
	);
}

/**
 * Before the catalogs are asked: how many can't be, in one line under the bar, with why behind Why (each dimmed
 * mark's tooltip says its own); nothing when every one can be.
 */
function noteCantAsk(choices: CatalogChoice[]) {
	const cant = choices.filter(c => c.cantAsk);
	if (!cant.length) return fillElement(byId('catalogNotes'));
	fillElement(
		byId('catalogNotes'),
		buildElement(
			'li',
			{class: 'wCant'},
			buildElement(
				'details',
				{class: 'wWhy', id: 'catalogWhy'},
				buildElement(
					'summary',
					{},
					buildElement(
						'span',
						{},
						cant.length === 1
							? spell("1 catalog can't be asked yet")
							: spell("{count} catalogs can't be asked yet", {count: cant.length}),
					),
					' ',
					buildElement('span', {class: 'wWhyLabel'}, spell('Why')),
				),
				buildElement(
					'ul',
					{},
					...cant.map(c =>
						buildElement('li', {}, spell('{catalog} {why}.', {catalog: c.label, why: c.cantAsk})),
					),
				),
			),
		),
	);
}

type InfoOffer = {key: string; source: number; entry: InfoId; label: string; line: string};

/** The same eligible values feed the checkboxes, review and save. Series fields take precedence. */
function infoOffers(run: CatalogRun): InfoOffer[] {
	const kinds = {
		series: 'Series',
		authors: 'Author',
		narrators: 'Narrator',
		publishers: 'Publisher',
		places: 'Place',
	};
	const series = seriesId();
	const names = new Map<NamedKind, Set<string>>();
	const shown = new Set(DRAFTS.map(d => d.id));
	const inCatalog = (kind: NamedKind, name: string) => {
		if (!names.has(kind)) {
			const on = Catalog.namesOn(kind);
			names.set(
				kind,
				new Set([
					...CATALOG.books.filter(b => !shown.has(b.id ?? '')).flatMap(on),
					...DRAFTS.flatMap(d => on(d.book)),
					...[...CATALOG.infoMap(kind).values()].map(x => x.name),
				]),
			);
		}
		return names.get(kind)?.has(name);
	};
	return run.review.infoIds.flatMap(({source, ids}) =>
		ids.flatMap((found, at) => {
			const site = found.catalog ?? run.keys[source];
			const matches = DRAFTS.filter(d => !d.added && Catalog.namesOn(found.kind)(d.book).includes(found.name));
			if (matches.length && matches.every(d => run.stale(d.id, source))) return [];
			const panel =
				series !== null &&
				found.kind === 'series' &&
				(found.name === run.part.name || found.name === shownName());
			const name = panel ? Text.tidy(fieldById('sf_name').value) : found.name;
			if (!name || (!panel && !inCatalog(found.kind, name))) return [];
			const current = panel ? seriesLookupInfo(series) : undefined;
			const existing = current?.external[site];
			if (existing && existing !== found.id) return [];
			const total = current?.total === undefined ? found.total : undefined;
			if (existing && total === undefined) return [];
			const entry = {...found, name, total};
			const values = [
				...(!existing
					? [spell('{catalog} id {id}', {catalog: found.catalog ?? run.labels[source], id: found.id})]
					: []),
				...(total !== undefined ? [spell('{count} books released', {count: total})] : []),
			];
			const label = spell('{kind} · {name}', {kind: spell(kinds[found.kind]), name});
			return [{key: `${source}-${at}`, source, entry, label, line: values.join(', ')}];
		}),
	);
}

function infoRows(run: CatalogRun) {
	const offers = infoOffers(run);
	for (const key of INFO_PICKS) if (!offers.some(o => o.key === key)) INFO_PICKS.delete(key);
	return offers.map(({key, source, label, line}) =>
		buildElement(
			'label',
			{class: 'editCheck editInfo'},
			buildElement('input', {
				type: 'checkbox',
				id: `info-${key}`,
				checked: INFO_PICKS.has(key),
				onchange: (e: Event) => {
					if ((e.target as HTMLInputElement).checked) INFO_PICKS.add(key);
					else INFO_PICKS.delete(key);
					showChangeCount();
				},
			}),
			catalogIcon(run.keys[source]),
			buildElement('span', {}, buildElement('b', {}, label), ' · ', line),
		),
	);
}

/**
 * What the catalogs found beyond the books, in its panel: the ids they found for the series and people, to keep,
 * and your books to put on your shelves there, to send; empty when there is none (or they weren't asked).
 */
function drawCatalogFound() {
	const run = RUN;
	if (!run) return fillElement(byId('catalogFound'));
	const infos = infoRows(run);
	const sends = sendPicks(run);
	fillElement(
		byId('catalogFound'),
		...(infos.length ? [panelSection('Ids found', 'foundIdsHead', ...infos)] : []),
		...(sends.length ? [panelSection('Your shelves there', 'foundSendHead', ...sends)] : []),
	);
}

/**
 * Your books a catalog asked doesn't have on your shelves there (or lacks dates listened of), each to tick to send it
 * there when the page saves: unticked at first, as sending changes the other catalog.
 */
function pruneSends(run: CatalogRun) {
	const available = run.sendOffers();
	for (const [source, keys] of SEND_PICKS) {
		const offers = available.find(x => x.source === source)?.offers ?? [];
		for (const key of keys) if (!offers.some(o => key === `${o.group}-${o.at}`)) keys.delete(key);
	}
}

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
	const pending = {source, book: null};
	MISSING_PICKS.set(n, pending);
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
	if (RUN !== run || now !== pending) return;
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
	if (added.kind === 'missing' && !book.read.length) book.setListened(false);
	book.id = undefined;
	for (const ed of book.editions) ed.id = undefined;
	identifyEditions(book);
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
	BOOK_LOOKUPS.delete(found.d);
	DRAFTS.splice(found.i, 1);
	if (OPEN_PANEL && Number(OPEN_PANEL.split(':')[0]) >= found.i) OPEN_PANEL = null;
}

/** Keep selected books across Ask again by their original source identity, never by row number. */
function retainAdditions(next: CatalogRun | null): boolean {
	const prior = RUN;
	if (!prior || (!FRESH_PICKS.size && !MISSING_PICKS.size)) return true;
	if (!next) return false;
	const fresh: typeof FRESH_PICKS = new Map();
	const missing: typeof MISSING_PICKS = new Map();
	const moves = new Map<Draft, NewPick>();
	for (const [n, old] of FRESH_PICKS) {
		const source = next.keys.indexOf(prior.keys[old]);
		const draft = newDraft('fresh', n)?.d;
		if (source < 0 || !draft) return false;
		const key = next.keys[source];
		const same = (book: Book) => {
			const id = draft.before.idOn(key);
			if (id) return id === book.idOn(key);
			return draft.before.text() === book.text();
		};
		const at = next.review.fresh.findIndex(b =>
			b.from.some(f => f.source === source && same(next.sources[source].result.incoming[f.at])),
		);
		if (at < 0 || fresh.has(at)) return false;
		fresh.set(at, source);
		moves.set(draft, {kind: 'fresh', n: at});
	}
	for (const [n, pick] of MISSING_PICKS) {
		const source = next.keys.indexOf(prior.keys[pick.source]);
		const draft = newDraft('missing', n)?.d;
		const previous = prior.review.missing[n];
		const old = previous.from.find(f => f.source === pick.source);
		if (source < 0 || !draft || !old) return false;
		const at = next.review.missing.findIndex(b =>
			b.from.some(
				f =>
					f.source === source &&
					(old.url ? f.url === old.url : b.title === previous.title && b.number === previous.number),
			),
		);
		if (at < 0 || missing.has(at)) return false;
		missing.set(at, {...pick, source});
		moves.set(draft, {kind: 'missing', n: at});
	}
	const selected = PICKED;
	for (const [d, added] of moves) {
		if (selected === `${d.added!.kind}-${d.added!.n}`) PICKED = `${added.kind}-${added.n}`;
		d.added = added;
	}
	FRESH_PICKS = fresh;
	MISSING_PICKS = missing;
	return true;
}

/** A draft as it is saved: without the ids its editions have only on the page. */
function savedDraft(d: Draft): Book {
	const book = d.book.clone();
	for (const ed of book.editions) if (ed.id && ed.id.startsWith(NEW_EDITION)) ed.id = undefined;
	return book;
}

/** Draw the books again with the new ones among them, as a new book's tick or catalog changed. */
function drawNewBooks() {
	render();
}

/** The mark on a new book's card. */
const newTag = () => buildElement('span', {class: 'editNewTag'}, spell('Not in your catalog'));
/** What ticking a new book does, in its panel until it is ticked. */
const newHint = () =>
	buildElement(
		'p',
		{class: 'hint newHint'},
		spell('Tick it to see it here as the catalog has it, to change before it is added when you save.'),
	);

/** Tick or untick the new book `n` of the review's fresh ones, to add as `source` has it. */
function pickFresh(n: number, source: number | null) {
	const run = RUN;
	const book = run && run.review.fresh[n];
	if (!run || !book) return;
	const at = source === null ? undefined : book.from.find(f => f.source === source);
	if (source === null || !at) {
		FRESH_PICKS.delete(n);
		dropNew({kind: 'fresh', n});
	} else {
		FRESH_PICKS.set(n, source);
		draftNew({kind: 'fresh', n}, run.resolveCredits(run.sources[source].result.incoming[at.at]));
	}
	drawNewBooks();
	showChangeCount();
}

/** Untick the missing book `n` (the books of the series the catalogs list). */
function unpickMissing(n: number) {
	MISSING_PICKS.delete(n);
	dropNew({kind: 'missing', n});
	drawNewBooks();
	showChangeCount();
}

/**
 * The tick of a new book: in its panel (`<key>-add`), saying what it adds, and in the rail (`<key>-tick`); both do
 * the same.
 */
function newTick(key: string, checked: boolean, line: string, onchange: (on: boolean) => void): HTMLElement {
	return buildElement(
		'label',
		{class: 'editCheck newAdd'},
		buildElement('input', {
			type: 'checkbox',
			id: `${key}-add`,
			checked,
			onchange: (e: Event) => onchange((e.target as HTMLInputElement).checked),
		}),
		' ',
		spell('Add {book}', {book: line}),
	);
}

/**
 * The books none of yours are, each a panel with Add (and which catalog's, when several have it), with the
 * book it is for its place among yours, and its entry in the rail: those on your shelves there, and the books of
 * the series they list, which are read only when ticked.
 */
function newCards(): {book: Book; card: HTMLElement; entry: RailEntry}[] {
	const run = RUN;
	// one book's page adds no others
	if (!run || oneBook()) return [];
	const name = EDITING.kind === 'series' ? shownName() : undefined;
	const on = (from: {source: number}[]) =>
		spell('On {catalogs}, not yours', {catalogs: [...new Set(from.map(f => run.labels[f.source]))].join(', ')});
	return [
		...run.review.fresh.map((book, n) => {
			const picked = FRESH_PICKS.get(n);
			const from = book.from.find(f => f.source === picked) || book.from[0];
			const theirs = run.sources[from.source].result.incoming[from.at];
			const drafted = newDraft('fresh', n);
			const key = `fresh-${n}`;
			const toggle = (add: boolean) => pickFresh(n, add ? from.source : null);
			const card = buildElement(
				'div',
				{class: picked === undefined ? 'editNew wPanel' : 'editNew wPanel picked', id: key, 'data-entry': key},
				newTag(),
				newTick(key, picked !== undefined, from.line, toggle),
				book.from.length > 1
					? sourceSelect(`${key}-from`, book.from, from.source, source => pickFresh(n, source), run)
					: buildElement(
							'span',
							{class: 'hint'},
							' ',
							spell('({catalog})', {catalog: run.labels[from.source]}),
						),
				// picked, the book's whole form, as the catalog has it, to change before it is added
				...(drafted ? [bookCard(drafted.d, drafted.i)] : [newHint()]),
			);
			const entry: RailEntry = {
				key,
				kind: 'new',
				title: (drafted && drafted.d.book.title) || theirs.title,
				sub: picked === undefined ? on(book.from) : spell('Added when you save'),
				number: (drafted?.d.book ?? theirs).number || '',
				tick: {checked: picked !== undefined, onchange: toggle},
				...(drafted ? {draft: drafted.i} : {}),
			};
			return {book: drafted?.d.book ?? theirs, card, entry};
		}),
		...run.review.missing.map((missing, n) => {
			const picked = MISSING_PICKS.get(n);
			const from = missing.from.find(f => f.source === picked?.source) || missing.from[0];
			const reading = !!picked && !picked.book;
			const drafted = newDraft('missing', n);
			const key = `missing-${n}`;
			const book = Book.fromJSON({
				t: missing.title,
				a: [],
				...(name !== undefined ? {s: name} : {}),
				...(missing.number ? {sn: missing.number} : {}),
			});
			const toggle = (add: boolean) => (add ? void pickMissing(n, from.source) : unpickMissing(n));
			const card = buildElement(
				'div',
				{class: picked ? 'editNew wPanel picked' : 'editNew wPanel', id: key, 'data-entry': key},
				newTag(),
				newTick(key, !!picked, missingLine(missing, picked?.book || null), toggle),
				missing.from.length > 1
					? sourceSelect(`${key}-from`, missing.from, from.source, source => void pickMissing(n, source), run)
					: null,
				from.url ? outLink(from.url, run.labels[from.source], run.keys[from.source]) : null,
				reading
					? buildElement(
							'span',
							{class: 'hint'},
							spell('Reading it from {catalog}…', {catalog: run.labels[from.source]}),
						)
					: null,
				...(drafted ? [bookCard(drafted.d, drafted.i)] : picked ? [] : [newHint()]),
			);
			const entry: RailEntry = {
				key,
				kind: 'new',
				title: (drafted && drafted.d.book.title) || (picked?.book ? picked.book.title : missing.title),
				sub: picked ? spell('Added when you save') : on(missing.from),
				number: (drafted?.d.book ?? book).number || '',
				tick: {checked: !!picked, onchange: toggle},
				...(drafted ? {draft: drafted.i} : {}),
			};
			return {book: drafted?.d.book ?? book, card, entry};
		}),
	];
}

// ------------------------------------------------------------------ the rail
/**
 * An entry of the rail, which picks the panel it stands for (`key`, the panel's `data-entry`): the series' details,
 * a book of yours (`draft`, its place in DRAFTS), a new book the catalogs found (with its tick, and once ticked its
 * draft), what else the catalogs found.
 */
type RailEntry = {
	key: string;
	kind: 'series' | 'book' | 'new' | 'found';
	title: string;
	sub: string;
	number?: string;
	draft?: number;
	listing?: Book;
	tick?: {checked: boolean; onchange: (on: boolean) => void};
};

/** The rail's key of a book of yours. */
const entryKey = (d: Draft): string => `book-${d.id}`;

/** A book of yours in the rail: its title, and its number in the series (an author's, its series too). */
function bookEntry(d: Draft, i: number): RailEntry {
	const b = d.book;
	const sub =
		EDITING.kind === 'series' || !b.series
			? b.number
				? spell('Book {number}', {number: b.number})
				: EDITING.kind === 'series'
					? spell('No number')
					: spell('In no series')
			: b.number
				? spell('{series}, book {number}', {series: b.series, number: b.number})
				: b.series;
	return {
		key: entryKey(d),
		kind: 'book',
		title: b.title || spell('A new book'),
		sub,
		number: b.number || '',
		draft: i,
	};
}

/** Whether the page shows a rail: a series' or an author's books, not one book's. */
const hasRail = (): boolean => (EDITING.kind === 'series' && seriesId() !== null) || EDITING.kind === 'author';

/** Where + Add a book goes from the rail: a new book in the series, or by the author. */
function addBookHref(): string {
	const editing = EDITING;
	if (editing.kind === 'author')
		return (
			'edit.html' +
			hashOf([
				['add', true],
				['author', CATALOG.nameOf('authors', editing.id) || ''],
			])
		);
	return (
		'edit.html' +
		hashOf([
			['add', true],
			['series', seriesId() || ''],
		])
	);
}

/** + Add a book leaves the page: not while there are changes, which would be lost. */
function addBookClick(e: Event) {
	if (!changes().length) return;
	e.preventDefault();
	showIoStatus(spell('Save or discard your changes first: adding a book leaves this page.'), true);
}

/** The rail's art for an entry: the book's small cover, else a slot with its number or an icon. */
function entryArt(entry: RailEntry): HTMLElement {
	const d = entry.draft === undefined ? undefined : DRAFTS[entry.draft];
	if (entry.kind === 'book' && d) return coverImage(d.book, 'small', 'railCover');
	const icon = entry.kind === 'series' ? 'gear' : entry.kind === 'found' ? 'sync' : '';
	return buildElement(
		'span',
		{class: entry.kind === 'new' ? 'railSlot ghost' : 'railSlot', 'aria-hidden': 'true'},
		icon ? buildElement('span', {class: `icon i-${icon}`}) : entry.number || '?',
	);
}

/**
 * Draw the rail (and on a narrow window, the picker that stands for it): the series' details, a heading with how
 * many books, each book (yours, and those the catalogs found, dashed with their tick) in series order, + Add a
 * book, and what else the catalogs found.
 */
function drawRail(books: RailEntry[], changed?: number) {
	// Keep other buttons attached to their entries when a field loses focus on the way to a click.
	const reuse = changed !== undefined;
	const id = seriesId();
	const name = id === null ? undefined : CATALOG.nameOf('series', id);
	const found = byId('catalogFound').hasChildNodes();
	ENTRIES = [
		...(EDITING.kind === 'series' && name !== undefined
			? [{key: 'series', kind: 'series' as const, title: name, sub: spell('Series details')}]
			: []),
		...books,
		...(found
			? [{key: 'catalogs', kind: 'found' as const, title: spell('From the catalogs'), sub: foundText()}]
			: []),
	];
	const rail = hasRail();
	byId('editRail').hidden = !rail;
	byId('railPickerBox').hidden = !rail;
	byId('workbench').classList.toggle('withRail', rail);
	if (!rail) {
		ENTRIES = [];
		fillElement(byId('railList'));
		fillElement(byId('railPicker'));
		return applyPick();
	}
	const own = DRAFTS.filter(d => !d.added).length;
	const row = (entry: RailEntry) => {
		if (reuse && entry.draft !== changed && entry.kind !== 'found') {
			const old = document.getElementById(`rail-${entry.key}`)?.parentElement;
			if (old) return old;
		}
		const finds = entry.draft === undefined || !RUN ? [] : bookMarks(DRAFTS[entry.draft]).finds;
		return buildElement(
			'li',
			{class: entry.kind === 'new' ? 'rl ghost' : 'rl'},
			buildElement(
				'button',
				{type: 'button', class: 'railPick', id: `rail-${entry.key}`, onclick: () => pick(entry.key, true)},
				entryArt(entry),
				buildElement(
					'span',
					{class: 'railText'},
					buildElement('b', {class: 'railTitle'}, entry.title),
					buildElement('small', {}, entry.sub),
				),
				buildElement(
					'span',
					{class: 'railMarks'},
					...(finds.length && RUN
						? [
								buildElement(
									'span',
									{class: 'railFinds', title: spell('The catalogs have something for it')},
									...finds.map(s => catalogIcon((RUN as CatalogRun).keys[s])),
									buildElement('span', {class: 'visuallyHidden'}, spell('to review')),
								),
							]
						: []),
					buildElement('span', {class: 'cdot'}),
				),
			),
			...(entry.tick
				? [
						buildElement('input', {
							type: 'checkbox',
							class: 'railTick',
							id: `${entry.key}-tick`,
							checked: entry.tick.checked,
							'aria-label': spell('Add {title} when you save', {title: entry.title}),
							onchange: (e: Event) => entry.tick?.onchange((e.target as HTMLInputElement).checked),
						}),
					]
				: []),
		);
	};
	const addRow = buildElement(
		'li',
		{class: 'rl add'},
		buildElement(
			'a',
			{class: 'railPick', id: 'railAdd', href: addBookHref(), onclick: addBookClick},
			buildElement(
				'span',
				{class: 'railSlot plain', 'aria-hidden': 'true'},
				buildElement('span', {class: 'icon i-plus'}),
			),
			buildElement('span', {class: 'railText'}, buildElement('b', {}, spell('Add a book'))),
		),
	);
	const of = (...kinds: RailEntry['kind'][]) => ENTRIES.filter(e => kinds.includes(e.kind)).map(row);
	fillElement(
		byId('railList'),
		...of('series'),
		buildElement('li', {class: 'rh', id: 'bookCount'}, own ? plural(own, 'book') : spell('No books')),
		...of('book', 'new'),
		addRow,
		...of('found'),
	);
	byId('railPickerAdd').setAttribute('href', addBookHref());
	applyPick();
}

/** What the catalogs found beyond the books, as its rail entry says. */
function foundText(): string {
	const run = RUN;
	if (!run) return '';
	const send = run.sendOffers().reduce((n, x) => n + x.offers.length, 0);
	const ids = !!document.getElementById('foundIdsHead');
	if (send && ids) return spell('{count} to send, ids to keep', {count: send});
	return send ? spell('{count} to send to your shelves', {count: send}) : spell('Ids to keep');
}

/**
 * Show the panel of the entry picked (the first, when the one picked is gone) and hide the others; mark it in the
 * rail and the picker. One book's page shows its panels all. With `scroll`, a panel whose top is above the window
 * is scrolled to.
 */
function applyPick(scroll = false) {
	const panels = [...document.querySelectorAll('.wPanel')] as HTMLElement[];
	if (!ENTRIES.length) {
		for (const panel of panels)
			panel.hidden = panel.id === 'seriesPanel' || panel.id === 'foundPanel' ? panel.hidden : false;
		byId('foundPanel').hidden = !oneBook() || !byId('catalogFound').hasChildNodes();
		return;
	}
	if (!ENTRIES.some(e => e.key === PICKED)) PICKED = ENTRIES[0].key;
	for (const panel of panels) panel.hidden = panel.getAttribute('data-entry') !== PICKED;
	for (const entry of ENTRIES) {
		const button = document.getElementById(`rail-${entry.key}`);
		if (!button) continue;
		button.setAttribute('aria-current', String(entry.key === PICKED));
		button.parentElement?.classList.toggle('on', entry.key === PICKED);
	}
	fieldById('railPicker').value = PICKED;
	if (!scroll) return;
	const shown = panels.find(panel => !panel.hidden);
	if (shown && shown.getBoundingClientRect().top < 0) shown.scrollIntoView({block: 'start'});
}

/** Pick an entry of the rail: its panel shows in place of the one shown. */
export function pick(key: string, scroll = false) {
	PICKED = key;
	applyPick(scroll);
}

/**
 * Mark the rail's entries (and the picker's) as their books are now: a dot for one changed, one with a field that
 * can't be read; the series' when its panel changed.
 */
function markRail() {
	if (!ENTRIES.length) return;
	const id = seriesId();
	const name = id === null ? undefined : CATALOG.nameOf('series', id);
	const options: HTMLElement[] = [];
	for (const entry of ENTRIES) {
		const d = entry.draft === undefined ? undefined : DRAFTS[entry.draft];
		const marks = d ? bookMarks(d) : null;
		const changed =
			entry.kind === 'series'
				? name !== undefined && seriesChanges(name).length > 0
				: !!marks && (marks.changed || (!!d?.added && bookChanges(d.before, d.book).length > 0));
		const error = !!marks && marks.error;
		const title = d ? d.book.title || spell('A new book') : entry.title;
		const button = document.getElementById(`rail-${entry.key}`);
		if (button) {
			const li = button.parentElement as HTMLElement;
			li.classList.toggle('changed', changed);
			li.classList.toggle('err', error);
			const dot = button.querySelector('.cdot');
			if (dot)
				fillElement(
					dot,
					error || changed
						? buildElement(
								'span',
								{class: 'visuallyHidden'},
								error ? spell("a field can't be read") : spell('changed'),
							)
						: null,
				);
			const shown = button.querySelector('.railTitle');
			if (shown) shown.textContent = title;
		}
		const number = entry.kind === 'book' || entry.kind === 'new' ? entry.number || '' : '';
		options.push(
			buildElement(
				'option',
				{value: entry.key},
				error
					? spell(number ? "{number}. {title}, a field can't be read" : "{title}, a field can't be read", {
							number,
							title,
						})
					: changed
						? spell(number ? '{number}. {title}, changed' : '{title}, changed', {number, title})
						: entry.kind === 'new'
							? spell(number ? '{number}. {title}, not yours' : '{title}, not yours', {number, title})
							: entry.kind === 'series'
								? spell('{name}: series details', {name: title})
								: spell(number ? '{number}. {title}' : '{title}', {number, title}),
			),
		);
	}
	fillElement(byId('railPicker'), ...options);
	fieldById('railPicker').value = PICKED;
}

/**
 * The catalogs that can be asked, ticked as they were last time, drawn when the page opens. Nothing is asked
 * until Ask the catalogs is pressed, so a small edit doesn't wait on them.
 */
async function showCatalogPicks() {
	const part = comparedPart();
	if (part === undefined) return;
	const catalogs = await import('./edit-catalogs.js');
	const choices = catalogs.catalogChoices(part.kind);
	drawCatalogPicks(choices, catalogs.setSkipped);
	if (!RUN) noteCantAsk(choices);
}

/**
 * Compare the books shown, then look up the series with the same clients. Apply both results together.
 */
export function askCatalogs(): Promise<void> {
	const button = byId('askBtn') as HTMLButtonElement;
	if (button.disabled) return ASKING;
	button.disabled = true;
	button.textContent = spell('Asking…');
	ASKING = (async () => {
		await waitForIds();
		const unread = unreadField();
		if (unread) return showProblem(unread, spell('Correct the marked fields before asking the catalogs.'));
		const revision = INPUT_REVISION;
		const part = comparedPart();
		if (part === undefined) return;
		const catalogs = await import('./edit-catalogs.js');
		const choices = catalogs.catalogChoices(part.kind);
		const skip = catalogs.skipped();
		const clients = catalogs.catalogReaders(part.kind, choices);
		if (clients.size) {
			// An incoming book might match one outside the part shown.
			await wholeCatalog();
			await whenSaved();
		}
		const editing = EDITING;
		const drafts = DRAFTS;
		const id = seriesId();
		const foundIds: FieldId[] = [];
		const booksById = new Map(drafts.filter(d => !d.added).map(d => [d.id, d.book.clone()]));
		const books = [...booksById.values()];
		const ids = [...booksById.keys()];
		const still = () => EDITING === editing && DRAFTS === drafts;
		const snapshot = () =>
			JSON.stringify([
				drafts.map(d => [d.book.text(), d.error, d.editionErrors?.size]),
				id === null ? null : seriesChanges(shownName() ?? ''),
				id === null ? null : seriesLookupInfo(id),
			]);
		const requested = snapshot();
		try {
			if (id !== null) {
				const ext = readExternalFields('sf_ext_', 'series');
				const lookup = await lookupIdFields('sf_ext_', 'series', {
					clients,
					onFound: found => foundIds.push(found),
				});
				if (!still()) return;
				if (ext.bad.length || lookup?.error) {
					const error = byId('seriesFormError');
					error.textContent =
						lookup?.error || spell('Not an id or address there: {bad}.', {bad: ext.bad.join('; ')});
					return showProblem(error);
				}
				byId('seriesFormError').textContent = '';
			}
			if (!still()) return;
			const info = id === null ? null : seriesLookupInfo(id);
			if (info)
				for (const {catalog, slug, id} of foundIds)
					if (info.external[catalog] === slug) info.external[catalog] = id;
			let run: CatalogRun | null = null;
			if (clients.size) {
				const catalog = CATALOG.clone();
				catalog.books = catalog.books.map(b => (b.id && booksById.get(b.id)) || b);
				if (id !== null && info) {
					const name = catalog.nameOf('series', id);
					if (name !== undefined && name !== part.name) catalog.renameEntry('series', name, part.name);
					catalog.series.set(
						catalog.idFor('series', part.name),
						new Series(part.name, {...info, status: seriesFormStatus()}),
					);
				}
				const scope = editing.kind === 'book' ? {...part, books: ids} : part;
				run = await catalogs.runCatalogs(catalog, scope, ids, choices, clients);
			}
			if (!still()) return;
			const drawSeries =
				id !== null && info
					? await prepareSeriesFill(id, part.name, info, run?.lookupBooks(books) ?? books, skip, [
							...clients.values(),
						])
					: null;
			if (!still()) return;
			if (
				snapshot() !== requested ||
				revision !== INPUT_REVISION ||
				(byId('reviewPanel') as HTMLDialogElement).open
			) {
				showIoStatus(spell('Your edits changed during the search. Ask again for updated suggestions.'));
				return;
			}
			if (!retainAdditions(run)) {
				showIoStatus(
					spell(
						'A selected new book was missing from the new results. Kept the previous results and your edits. Save or untick that book before asking again.',
					),
					true,
				);
				return;
			}
			for (const found of foundIds) found.apply();
			drawSeries?.();
			showCatalogResults(run, choices);
			drawCatalogPicks(catalogs.catalogChoices(part.kind), catalogs.setSkipped);
		} finally {
			for (const client of clients.values()) client.readCache = null;
		}
	})()
		.catch(error =>
			showIoStatus(spell("Couldn't ask the catalogs: {error}", {error: Text.errorPhrase(error)}), true),
		)
		.finally(() => {
			button.disabled = false;
			button.textContent = spell('Ask again');
		});
	return ASKING;
}

/** Replace the suggestions and their picks after the catalogs have answered. */
function showCatalogResults(run: CatalogRun | null, choices: CatalogChoice[]) {
	RUN = run;
	INFO_PICKS = new Set();
	SEND_PICKS = new Map();
	const notes = run?.notes ?? [
		spell(
			choices.some(c => !c.cantAsk)
				? 'No catalog is ticked: tick one, and Ask again.'
				: 'No catalog can be asked yet: save your server or a key on Import & sync.',
		),
	];
	fillElement(byId('catalogNotes'), ...notes.map(n => buildElement('li', {}, n)));
	render();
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
			seriesFieldsChanged();
			drawSeriesChips();
		}),
	);
}

/** Draw the books again, the rail with them, and how many changes there are. */
export function render() {
	for (const d of DRAFTS) identifyEditions(d.book);
	if (RUN) {
		for (const d of DRAFTS) RUN.update(d.book, false, d.invalid);
		if (seriesId() !== null) drawSeriesChips();
		pruneSends(RUN);
	}
	// Sort the view only. Input names and selection stay bound to the same draft.
	const items = [
		...DRAFTS.flatMap((d, i) => (d.added ? [] : [{book: d.book, card: bookCard(d, i), entry: bookEntry(d, i)}])),
		...newCards(),
	].sort((x, y) => bookOrder(x.book, y.book));
	// an edition's card opened or closed stays so when the books are drawn again (an id added to it, say)
	const list = byId('editBooks');
	const was = new Map(
		[...list.querySelectorAll('details[id]')].map(el => [el.getAttribute('data-edition'), el.hasAttribute('open')]),
	);
	fillElement(list, ...items.map(c => c.card));
	for (const el of list.querySelectorAll('details[id]')) {
		const open = was.get(el.getAttribute('data-edition'));
		if (open === undefined) continue;
		if (open) el.setAttribute('open', '');
		else el.removeAttribute('open');
	}
	DRAFTS.forEach((d, k) => {
		fillExternalFields(inputId(k, null, 'ext_'), 'book', d.book.external);
		for (const [key, text] of d.invalid ?? []) {
			const input = fieldById(inputId(k, null, key));
			input.value = text;
			input.setAttribute('aria-invalid', 'true');
		}
		d.book.editions.forEach((ed, j) => {
			const error = d.editionErrors?.get(ed.id ?? ed);
			if (!error) return;
			byId(`book-${k}-ed-${j}-error`).textContent = error.message;
			for (const [key, text] of Object.entries(error.values)) {
				const input = document.getElementById(inputId(k, j, key)) as FormField | null;
				if (input) input.value = text;
			}
			if (error.values.more) showAnotherId(k, j);
		});
		showFilledIds(inputId(k, null, 'ext_'), 'book', idsShown(d));
	});
	drawCatalogFound();
	drawRail(items.map(({entry, book}) => (entry.draft === undefined ? {...entry, listing: book} : entry)));
	showChangeCount();
}

/**
 * Draw the books again after Merge, Split or Remove, or a field that needs inputs of its own: every field
 * read already is in the drafts, so nothing typed is lost; the books' ids are put back in their fields. The
 * panel picked stays.
 */
function renderBook(_i: number) {
	render();
}

/** The series form can fill an id or a total that was also offered in From the catalogs. */
function seriesFieldsChanged() {
	if (RUN) {
		drawCatalogFound();
		drawRail(ENTRIES.filter(e => e.kind === 'new' || e.kind === 'book'));
	}
	showChangeCount();
}

function showChangeCount() {
	const n = changes().length;
	byId('changeCount').textContent = n ? plural(n, 'change') : spell('No changes yet');
	byId('saveBar').classList.toggle('has', n > 0);
	markRail();
}

// ------------------------------------------------------------------ reading what is typed
/** The books being looked up on a catalog, keyed by draft so removing another row cannot redirect a response. */
const BOOK_LOOKUPS = new Map<Draft, Promise<void>>();

async function waitForIds() {
	while (BOOK_LOOKUPS.size) await Promise.all(BOOK_LOOKUPS.values());
}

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
		return lookedUp ? [{group, text}] : [];
	});
	const draft = DRAFTS[i];
	BOOK_LOOKUPS.delete(draft);
	// Commit independent fields now, including the text of an unresolved address.
	readBookFields(i);
	if (!asked.length) return;
	const lookup = Promise.resolve()
		.then(async () => {
			for (const {group, text} of asked) {
				const current = () => {
					const at = DRAFTS.indexOf(draft);
					if (BOOK_LOOKUPS.get(draft) !== lookup || at < 0) return null;
					const input = fieldById(inputId(at, null, 'ext_' + group.key));
					return Text.tidy(input.value) === text ? {input, at} : null;
				};
				try {
					const found = await lookupBookId(group.key, text);
					const live = current();
					if (!live) continue;
					live.input.value = found.id;
					readBookFields(live.at);
					if (found.name)
						showIoStatus(
							spell('Found on {catalog}: {title} (book {id}).', {
								catalog: group.name,
								title: found.name,
								id: found.id,
							}),
						);
				} catch (err) {
					const live = current();
					if (!live) continue;
					draft.error = spell(
						"Couldn't find the {catalog} book: {error}. Paste the address of its page, or of one of its editions, on {site}, or its id there.",
						{
							catalog: group.name,
							error: Text.errorPhrase(err),
							site: (ExternalCatalog.home(group.key) || group.name).replace(/^https?:\/\/(www\.)?/, ''),
						},
					);
					byId(`book-${live.at}-error`).textContent = draft.error;
				}
			}
		})
		.finally(() => {
			if (BOOK_LOOKUPS.get(draft) === lookup) BOOK_LOOKUPS.delete(draft);
		});
	BOOK_LOOKUPS.set(draft, lookup);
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
	const coverUrl = value('coverUrl').trim();
	const badCoverUrl = !!coverUrl && !Cover.isUrl(coverUrl);
	if (badCoverUrl) problems.push(spell('Enter an HTTP or HTTPS URL for the cover image.'));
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
	// the fields that can't be read are marked, so Review & save can take you to the first
	const invalid = (k: string, bad: boolean) => {
		const input = fieldById(inputId(i, null, k));
		if (bad) {
			input.setAttribute('aria-invalid', 'true');
			d.invalid?.set(k, input.value);
		} else input.removeAttribute('aria-invalid');
	};
	d.invalid = new Map();
	invalid('t', !title);
	invalid('a', !authors.length);
	invalid('r', bad.length > 0);
	invalid('crs', since === null);
	invalid('cra', at === null);
	invalid('coverUrl', badCoverUrl);
	for (const g of ExternalCatalog.groupsFor('book')) {
		const input = document.getElementById(inputId(i, null, 'ext_' + g.key)) as HTMLInputElement | null;
		const text = input ? Text.tidy(input.value) : '';
		if (!input) continue;
		const key = 'ext_' + g.key;
		const failed = !!text && !ExternalCatalog.readId(text, 'book', g.key);
		invalid(key, failed);
		if (text || ExternalCatalog.fieldText(d.book.external, 'book', g.key)) idsShown(d).add(g.key);
		if (failed) {
			for (const site of ExternalCatalog.keysOf(g.key))
				if (d.book.external[site]) external.ids[site] = d.book.external[site];
		}
	}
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
	if (!bad.length) b.read = dates;
	const start = since === null ? b.reading?.since : since;
	const position = at === null ? b.reading?.at : at;
	b.reading = start || position !== undefined ? Book.readingCopy({since: start, at: position}) : undefined;
	const status = fieldById(inputId(i, null, 'ls'));
	if (!bad.length) b.setListened(dates.length > 0 || status.value === 'listened');
	status.value = bookFieldText(b, 'ls');
	status.disabled = b.read.length > 0;
	b.external = external.ids;
	b.links = Text.parseLinks(value('links'));
	if (!badCoverUrl) b.coverUrl = coverUrl || undefined;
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

function showAnotherId(i: number, j: number) {
	const box = fieldById(inputId(i, j, 'more')).closest('.editAnotherId') as HTMLElement | null;
	if (box) box.hidden = false;
	byId(`book-${i}-ed-${j}-add-id`).hidden = true;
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
	if (Text.tidy(fieldById(inputId(i, j, 'more')).value)) showAnotherId(i, j);
	const identity = ed.id ?? ed;
	if (problems.length) {
		const values: Record<string, string> = {};
		for (const input of card.querySelectorAll('[data-key]') as unknown as HTMLInputElement[])
			values[input.getAttribute('data-key')!] = input.value;
		values['more-catalog'] = fieldById(inputId(i, j, 'more-catalog')).value;
		(d.editionErrors ??= new Map()).set(identity, {values, message: problems.join(' ')});
		return markFields(i);
	}
	d.editionErrors?.delete(identity);
	const [first, ...more] = read.editions;
	first.id = ed.id;
	first.narratorExternal = ed.narratorExternal;
	first.publisherExternal = ed.publisherExternal;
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
		fillElement(card.querySelector('summary') as HTMLElement, ...editionSummary(d, first), ...editionMarks(d, j));
		markFields(i);
	}
}

/**
 * Mark a book's panel, and its fields, as changed or not, without drawing the fields again; its heading says what
 * it is now.
 */
function markFields(i: number) {
	const d = DRAFTS[i];
	const card = byId(`book-${i}`);
	if (RUN) {
		if (RUN.update(d.book, false, d.invalid)) {
			pruneSends(RUN);
			for (const box of card.querySelectorAll('.editField')) {
				const input = box.querySelector('input') ?? box.querySelector('textarea');
				if (input) redrawChoices.get(input)?.();
			}
			fillElement(byId(`book-${i}-excluded`), ...excludedEditions(d));
			if (seriesId() !== null) drawSeriesChips();
		}
		drawCatalogFound();
		refreshOffers(d, i);
	}
	card.classList.toggle('changed', d.book.text() !== d.before.text());
	byId(`book-${i}-title`).textContent = d.book.title || spell('A new book');
	byId(`book-${i}-sub`).textContent = bookLine(d.book);
	for (const [k] of bookFields()) {
		const input = fieldById(inputId(i, null, k));
		const box = input.closest('.editField');
		if (box) box.classList.toggle('changed', input.value !== bookFieldText(d.before, k));
	}
	const links = fieldById(inputId(i, null, 'links')).closest('.linksField');
	if (links) links.classList.toggle('changed', d.book.links.join(' ') !== d.before.links.join(' '));
	if (ENTRIES.length) {
		const books = ENTRIES.filter(e => e.kind === 'book' || e.kind === 'new');
		const bookOf = (e: RailEntry) => (e.draft === undefined ? e.listing! : DRAFTS[e.draft].book);
		const entries = books.map(e =>
			e.draft !== i
				? e
				: e.kind === 'new'
					? {...e, title: d.book.title, number: d.book.number || ''}
					: bookEntry(d, i),
		);
		drawRail(
			entries.sort((x, y) => bookOrder(bookOf(x), bookOf(y))),
			i,
		);
	}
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
	DRAFTS[i].editionErrors?.delete(ed.id ?? ed);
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
		if (was !== now)
			out.push(
				fieldChange(
					label,
					k === 'ls'
						? changedFrom(listeningStatusText(was), listeningStatusText(now))
						: changedFrom(was, now),
				),
			);
	}
	const ids = (b: Book) =>
		Object.entries(ExternalCatalog.order(b.external) ?? {})
			.filter(([k]) => before.external[k] !== after.external[k])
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
		const changes = editionFieldChanges(was, ed);
		if (!changes.length) continue;
		out.push(
			spell('Edition {edition}: {changes}', {
				edition: editionName(was).name,
				changes: changes.join('; '),
			}),
		);
	}
	return out;
}

/** What changed on an edition, one line per field. */
function editionFieldChanges(was: Edition, ed: Edition): string[] {
	const a = was.fields(),
		b = ed.fields();
	return [...new Set([...Object.keys(a), ...Object.keys(b)])]
		.filter(k => (a[k] || '') !== (b[k] || ''))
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
		if (INFO_PICKS.size)
			for (const {key, label, line} of infoOffers(run)) if (INFO_PICKS.has(key)) out.push([label, line]);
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
		const b = DRAFTS[0]?.book;
		if (!b) return undefined;
		if (b.series) return {kind: 'series', name: b.series};
		return b.authors.length ? {kind: 'author', name: b.authors[0]} : undefined;
	}
	const name = shownName();
	return name === undefined
		? undefined
		: {kind: editing.kind, name: editing.kind === 'series' ? Text.tidy(fieldById('sf_name').value) || name : name};
}

/** The page the Edit page came from: the series', the author's, the book's, or (adding one) its series' or the Library's books. */
function returnHref(): string | null {
	const editing = EDITING;
	if (editing.kind === 'author') return creditPageHref('authors', editing.id);
	if (editing.kind === 'book') return bookPageHref(editing.id);
	if (editing.kind === 'add') return editing.series ? seriesPageHref(editing.series) : 'library.html#view=books';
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
		wasStatus = info?.status ?? '';
	if (status !== wasStatus) out.push(fieldChange('Series status', seriesStatusLabel(seriesFormStatus())));
	const note = Text.tidy(fieldById('sf_note').value);
	if (note !== (info ? info.note || '' : '')) out.push(fieldChange('Note', note || spell('(empty)')));
	const ext = readExternalFields('sf_ext_', 'series', info ? info.external : {});
	const shown = (ids: Record<string, string>) => JSON.stringify(ExternalCatalog.order(ids) || {});
	const before = info?.external ?? {};
	if (ext.bad.length) out.push(spell('Check the series ids'));
	if (shown(ext.ids) !== shown(before))
		for (const key of new Set([...Object.keys(before), ...Object.keys(ext.ids)]))
			if (before[key] !== ext.ids[key])
				out.push(fieldChange(ExternalCatalog.name(key), changedFrom(before[key] || '', ext.ids[key] || '')));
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
	// a series needs none of these; with all of them empty, it keeps none
	if (!(totalTyped || status || note || Object.keys(external.ids).length || links.length))
		return {newName, entry: null, note: looked.note};
	// unchecked as typed: the Check below says what is wrong with the total or status; what is left empty is unknown
	const typed: Record<string, unknown> = {
		...(totalTyped ? {total: /^\d+$/.test(totalTyped) ? parseInt(totalTyped, 10) : totalTyped.toLowerCase()} : {}),
		...(status ? {status} : {}),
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
	setReviewing(false);
	await waitForIds();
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
	if ([...MISSING_PICKS.values()].some(p => !p.book))
		return showIoStatus(spell('A selected book is still loading. Review once it has arrived.'), true);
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
}

/**
 * Open or close the review, a sheet over the page: while it is open the page can't be changed (`inert`, as a
 * modal dialog makes it), so Save saves what the review lists; Back (or Esc) closes it to edit again.
 */
function setReviewing(open: boolean) {
	const dialog = byId('reviewPanel') as HTMLDialogElement;
	for (const part of ['workTop', 'catalogNotes', 'workbench']) {
		if (open) byId(part).setAttribute('inert', '');
		else byId(part).removeAttribute('inert');
	}
	if (open && !dialog.open) dialog.showModal();
	if (!open && dialog.open) dialog.close();
}

/** The first problem shown under a book or an edition whose fields can't be read, or null when there is none. */
function unreadField(): HTMLElement | null {
	for (const [i, d] of DRAFTS.entries()) {
		if (d.error) return byId(`book-${i}-error`);
		for (const j of d.book.editions.keys()) {
			const ed = d.book.editions[j];
			if (d.editionErrors?.has(ed.id ?? ed)) return byId(`book-${i}-ed-${j}-error`);
		}
	}
	return null;
}

/** Open the cards `el` is in (an edition's), so what is scrolled to can be seen. */
function openCardsAround(el: Element) {
	for (let at = el.closest('details'); at; at = at.parentElement ? at.parentElement.closest('details') : null)
		at.setAttribute('open', '');
}

/**
 * Why Review & save stopped: in the status line, and the problem it names shown: its panel picked, the cards it
 * is in opened, and the first field of the book that can't be read (else the problem) scrolled into view.
 */
function showProblem(at: HTMLElement, status?: string) {
	if (status) showIoStatus(status, true);
	const panel = at.closest('.wPanel');
	if (panel && ENTRIES.length) pick(panel.getAttribute('data-entry') || '');
	openCardsAround(at);
	const book = /^book-\d+-error$/.test(at.id) ? at.closest('.editBook') : null;
	const field = book ? (book.querySelector('[aria-invalid="true"]') as HTMLElement | null) : null;
	(field || at).scrollIntoView({behavior: scrollBehavior(), block: 'center'});
	if (field) field.focus({preventScroll: true});
}

/** Send changed listening positions after Save and include the results in its status line. */
async function syncPositions(books: Book[]) {
	const linked = books.filter(book => book.idOn('hardcover'));
	const messages: string[] = [];
	let error = false;
	if (linked.length) {
		const {shelfUpdateStatus} = await import('./shelf-updates.js');
		for (const book of linked) {
			const status = await shelfUpdateStatus(book, {kind: 'position'});
			if (!status) continue;
			messages.push(status.message);
			error ||= status.error;
		}
	}
	return {messages, error};
}

/** Save: the books, the exclusions, then the series' rename and info. */
export async function save() {
	setReviewing(false);
	await waitForIds();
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
	const selectedInfo = RUN && INFO_PICKS.size ? infoOffers(RUN).filter(o => INFO_PICKS.has(o.key)) : [];
	const positions: Book[] = [];
	for (const d of DRAFTS) {
		if (d.added || d.book.text() === d.before.text()) continue;
		if (!CATALOG.book(d.id)) continue; // removed in another tab meanwhile
		const book = savedDraft(d);
		others += CATALOG.saveBook(d.id, book);
		if (book.reading?.at !== d.before.reading?.at) positions.push(book);
		saved++;
	}
	const excluded = EXCLUDE.length ? CATALOG.addExclusions(EXCLUDE) : 0;
	// the new books picked, as changed on the page from what their catalog has (the page holds the whole catalog
	// once it asked one)
	const addedBooks: Book[] = [];
	const run = RUN;
	if (run)
		for (const [n, source] of FRESH_PICKS) {
			const d = newDraft('fresh', n)?.d;
			addedBooks.push(...(run.addFresh(n, source, d && savedDraft(d))?.added || []));
		}
	if (run)
		for (const [n, {book}] of MISSING_PICKS) {
			const d = newDraft('missing', n)?.d;
			if (book) addedBooks.push(...run.addMissing(d ? savedDraft(d) : book).added);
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
	if (run)
		for (const source of run.keys.keys()) {
			const picked = selectedInfo.filter(o => o.source === source).map(o => o.entry);
			if (picked.length) infoIds += run.keepInfoIds(source, picked);
		}
	// not saved: the status line says why, and the page stays, so neither that nor the changes are lost
	if (!(await persist())) return;
	// sent only once the catalog is kept, so what was saved stays even if a catalog stops answering
	if (run) pruneSends(run);
	const sent = run && [...SEND_PICKS.values()].some(keys => keys.size) ? await run.send(SEND_PICKS) : null;
	const progress = await syncPositions([...positions, ...addedBooks.filter(book => book.reading?.at !== undefined)]);
	const added = addedBooks.length;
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
		...progress.messages,
	]
		.filter(Boolean)
		.join(' ');
	showIoStatus(status, progress.error || Boolean(sent && sent.problems.length));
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
	const book = savedDraft(d);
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
	setAddress('replace', '#book=' + hashValue(id));
	if (!(await persist())) return render();
	d.before = book.clone();
	const progress = await syncPositions(book.reading?.at === undefined ? [] : [book]);
	const status = [
		spell('Added {title}.', {title: book.title}),
		others ? spell('Also updated the shared edition on {books}.', {books: plural(others, 'other book')}) : '',
		...progress.messages,
		news.length ? spell('New in the catalog: {names}.', {names: news.join(', ')}) : '',
	]
		.filter(Boolean)
		.join(' ');
	showIoStatus(status, progress.error);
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
	if (await persist()) location.replace('library.html');
}

/**
 * Remove book: the first press says what it does, the second takes the book out of the catalog and adds it to
 * the exclusions, so imports skip it, then goes to its series' page (or to the Library's books).
 */
async function removeBook() {
	const id = EDITING.kind === 'book' ? EDITING.id : null;
	const b = id === null ? undefined : CATALOG.book(id);
	if (id === null || !b) return;
	if (!REMOVING_BOOK) {
		REMOVING_BOOK = true;
		byId('bookRemoveNote').textContent = spell(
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
		series === undefined ? 'library.html#view=books' : seriesPageHref(series),
		spell('Removed {title}; imports will skip it.', {title: removed.title}),
	);
}

// ------------------------------------------------------------------ Fill in the series from other catalogs
function seriesFormStatus() {
	const status = fieldById('sf_status').value;
	return Series.isStatus(status) ? status : undefined;
}

/** What the series panel currently has for catalog lookups. */
function seriesLookupInfo(id: string): EntryInfo {
	const total = fieldById('sf_total').value.trim().toLowerCase();
	const status = Series.releaseOf(seriesFormStatus());
	return {
		...(total === 'many' ? {total} : /^\d+$/.test(total) ? {total: Number(total)} : {}),
		...(status ? {status} : {}),
		external: readExternalFields('sf_ext_', 'series', CATALOG.series.get(id)?.external).ids,
		links: Text.parseLinks(fieldById('sf_links').value),
	};
}

/**
 * Prepare the suggestions for the series panel. Add puts the ticked values in its empty fields.
 */
async function prepareSeriesFill(
	id: string,
	name: string,
	info: EntryInfo,
	books: Book[],
	skip: Set<string>,
	clients: CatalogClient[],
): Promise<() => void> {
	const {prepareEntryFill, addedText} = await import('./entry-fill.js');
	return prepareEntryFill(
		{
			skip,
			kind: 'series',
			name,
			current: () => seriesLookupInfo(id),
			books,
			box: byId('sf_fill'),
			still: () => seriesId() === id,
			onAdd: (info, added) => {
				fieldById('sf_total').value = info.total === undefined ? '' : String(info.total);
				fieldById('sf_status').value =
					Series.statusFor(info.status, Series.listeningOf(seriesFormStatus())) ?? '';
				fillExternalFields('sf_ext_', 'series', info.external);
				showFilledIds('sf_ext_', 'series', SERIES_IDS_SHOWN);
				fieldById('sf_links').value = info.links.join('\n');
				seriesFieldsChanged();
				showIoStatus(addedText(added));
			},
		},
		clients,
		info,
	);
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

/** Load contributor records that can match this lookup by catalog id or by name. */
async function loadCreditMatches(book: Book) {
	const credits = [
		['author', book.authorExternal],
		...book.editions.flatMap(ed => [
			['narrator', ed.narratorExternal] as const,
			['publisher', ed.publisherExternal] as const,
		]),
	] as const;
	const matches = credits.flatMap(([kind, refs]) =>
		Object.entries(refs).flatMap(([name, ids]) =>
			Object.entries(ids).map(([source, id]) => ({kind, name, key: source + ' ' + id})),
		),
	);
	if (!matches.length) return;
	const ids = await queryCatalog(async r =>
		(
			await Promise.all(
				matches.map(async ({kind, name, key}) => {
					const [sameId, sameName] = await Promise.all([
						r.all('contributors', 'externalKeys', key),
						r.allKeys('contributors', 'kindName', [kind, name]),
					]);
					return [...sameId.filter(c => c.kind === kind).map(c => c.id), ...sameName.map(String)];
				}),
			)
		).flat(),
	);
	await loadRecords({contributors: [...new Set(ids)]});
}

/** Fill in: look up what is typed in its field, and fill the book's gaps from it. */
export async function fillFromCatalog() {
	const revision = INPUT_REVISION;
	const field = fieldById('fillFrom'),
		text = field.value.trim();
	const d = DRAFTS[0];
	if (!text || FILLING === text || !oneBook() || !d) return;
	FILLING = text;
	showIoStatus(spell('Looking it up…'));
	try {
		const [{CatalogLookup}, {CatalogConnectors}, {Merger}] = await Promise.all([
			import('./modules/catalog-lookup.js'),
			import('./modules/catalog-connectors.js'),
			import('./modules/merger.js'),
		]);
		const server = savedServer();
		const found = await new CatalogLookup(
			url => fetch(url),
			keyedClients(CatalogConnectors.CLIENTS),
			server ? route => fetchViaProxy(route, server) : null,
		).find(text, d.book.authors);
		await loadCreditMatches(found.book);
		// the page started again meanwhile (another tab's save)
		if (DRAFTS[0] !== d || FILLING !== text || field.value.trim() !== text) return;
		if (revision !== INPUT_REVISION || (byId('reviewPanel') as HTMLDialogElement).open)
			return showIoStatus(spell('Your edits changed during the search. Press Fill in again.'));
		Merger.creditResolver(CATALOG)(found.book);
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
		d.invalid?.delete('t');
		d.invalid?.delete('a');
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
	BOOK_LOOKUPS.clear();
	RUN = null;
	SEND_PICKS = new Map();
	EXCLUDE = [];
	OPEN_PANEL = null;
	FRESH_PICKS = new Map();
	MISSING_PICKS = new Map();
	INFO_PICKS = new Set();
	setReviewing(false);
	DRAFTS = books.map(b => ({id: b.id as string, before: b.clone(), book: b.clone(), error: ''}));
	render();
}

/** Load the series and its books, and draw them as stored. */
export async function loadSeries() {
	const id = seriesId();
	if (id === null) return;
	await loadRecords({seriesBooks: [id], series: [id]});
	const name = CATALOG.nameOf('series', id);
	if (name === undefined) {
		nothingToEdit(spell('There is no such series in the catalog.'));
		DRAFTS = [];
		render();
		return;
	}
	const info = CATALOG.series.get(id);
	document.title = spell('Edit {name} · Audiobook Catalog', {name});
	byId('subtitle').textContent = spell('Editing {name}', {name});
	byId('seriesPanelTitle').textContent = name;
	byId('seriesPageLink').setAttribute('href', seriesPageHref(id));
	fieldById('sf_name').value = name;
	fieldById('sf_total').value = info ? totalText(info) : '';
	fieldById('sf_status').value = info?.status ?? '';
	fieldById('sf_note').value = info ? info.note || '' : '';
	fillExternalFields('sf_ext_', 'series', info ? info.external : {});
	fieldById('sf_links').value = info ? info.links.join('\n') : '';
	SERIES_IDS_SHOWN = new Set();
	showFilledIds('sf_ext_', 'series', SERIES_IDS_SHOWN);
	byId('seriesFormError').textContent = '';
	fillElement(byId('sf_fill'));
	REMOVING_SERIES = false;
	const books = CATALOG.booksOf('series', id).slice().sort(bookOrder);
	byId('seriesPanelSub').textContent = spell('Series details, {books}', {books: plural(books.length, 'book')});
	startDrafts(books);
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
		nothingToEdit(spell('There is no such author in the catalog.'));
		DRAFTS = [];
		render();
		return;
	}
	document.title = spell("Edit {name}'s books · Audiobook Catalog", {name});
	byId('subtitle').textContent = spell("Editing {name}'s books", {name});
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
		nothingToEdit(spell('There is no such book in the catalog.'));
		DRAFTS = [];
		render();
		return;
	}
	document.title = spell('Edit {title} · Audiobook Catalog', {title: b.title});
	byId('subtitle').textContent = spell('Editing {title}', {title: b.title});
	byId('bookFormError').textContent = '';
	byId('bookRemoveNote').textContent = '';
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
	byId('subtitle').textContent = series ? spell('Adding a book to {series}', {series}) : spell('Adding a book');
	byId('bookFormError').textContent = '';
	startDrafts([]);
	const book = new Book({title: '', authors, listened: false});
	if (series) book.series = series;
	DRAFTS = [{id: '', before: new Book({title: '', listened: false}), book, error: ''}];
	render();
}

// An input event precedes change. Do not redraw over text still being typed during a request.
let INPUT_REVISION = 0;
byId('workbench').addEventListener('input', () => INPUT_REVISION++);
fillElement(byId('sf_status'), seriesStatusOptions());
for (const field of ['sf_name', 'sf_total', 'sf_status', 'sf_note'])
	byId(field).addEventListener('change', seriesFieldsChanged);
byId('sf_name').addEventListener('change', drawSeriesChips);
fillElement(byId('sf_ext'), ...externalFields('sf_ext_', 'series', [], {marks: true}));
byId('sf_ext').addEventListener('change', seriesFieldsChanged);
// an address left in another catalog's field moves to that one's, which then shows
byId('sf_ext').addEventListener('focusout', () => showFilledIds('sf_ext_', 'series', SERIES_IDS_SHOWN));
fillElement(byId('sf_extMore'), idMenu('sf_ext_', 'series', SERIES_IDS_SHOWN, byId('sf_ext')));
fillElement(
	byId('sf_linksBox'),
	linksField('sf_links', 'series', group => document.getElementById('sf_ext_' + group) as FormField | null, {
		onMoved: () => {
			showFilledIds('sf_ext_', 'series', SERIES_IDS_SHOWN);
			seriesFieldsChanged();
		},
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
// Esc closes the review as Back does; so does a click beside it (on the dimmed page)
byId('reviewPanel').addEventListener('close', () => setReviewing(false));
byId('reviewPanel').addEventListener('click', e => {
	if (e.target === e.currentTarget) setReviewing(false);
});
byId('askBtn').addEventListener('click', () => void askCatalogs());
byId('discardBtn').addEventListener('click', discard);
byId('railPicker').addEventListener('change', () => pick(fieldById('railPicker').value, true));
byId('railPickerAdd').addEventListener('click', addBookClick);

/**
 * An address that names nothing to edit: the bar says so, the line under it where to look instead, and there is
 * nothing below them.
 */
function nothingToEdit(text: string) {
	byId('subtitle').textContent = text;
	for (const part of ['workbench', 'catalogPanel', 'saveBar', 'bookPanel']) byId(part).hidden = true;
	fillElement(
		byId('catalogNotes'),
		buildElement(
			'li',
			{},
			spellParts('It may have been renamed or removed: look for it in the {library}, or search with /.', {
				library: buildElement('a', {href: 'library.html'}, spell('Library')),
			}),
		),
	);
}

/** After a save took in what another tab changed (store.ts): the page shows the books as stored now. */
function refresh() {
	if (!changes().length && !unreadField()) void loadShown();
}

export const READY = startPage(
	async () => {
		const author = valueFromPageHash(location.hash, 'author');
		const book = valueFromPageHash(location.hash, 'book');
		const parts = hashParts(location.hash);
		// what the address doesn't edit is hidden (the rail, until it is drawn, and what else is the page's for a kind)
		for (const part of ['editRail', 'railPickerBox', 'foundPanel', 'bookRemove', 'bookPanel'])
			byId(part).hidden = true;
		if (parts.has('add') || book !== null) {
			const adding = parts.has('add');
			byId('seriesPanel').hidden = true;
			byId('bookPanel').hidden = false;
			if (adding) {
				EDITING = {kind: 'add', series: hashText(parts, 'series'), author: hashText(parts, 'author')};
				byId('catalogPanel').hidden = true;
				byId('bookRemoveBtn').hidden = true;
			} else {
				const asked = book as string;
				EDITING = {kind: 'missing'};
				// by its id, or by its title from an older link
				const id = await storedBookId(asked);
				if (id === null) return nothingToEdit(spell('There is no such book in the catalog.'));
				EDITING = {kind: 'book', id};
				byId('bookRemove').hidden = false;
				if (id !== asked) setAddress('replace', '#book=' + hashValue(id));
			}
		} else if (author !== null) {
			markNav('people.html');
			byId('seriesPanel').hidden = true;
			EDITING = {kind: 'missing'};
			// by its id, or by name from an older link
			const id = await storedContributorId('author', author);
			if (id === null) return nothingToEdit(spell('No author to edit: open one from their page.'));
			EDITING = {kind: 'author', id};
		} else {
			const value = valueFromPageHash(location.hash, 'series');
			if (value !== null) await loadRecords({series: [value], seriesNamed: [value]});
			EDITING = {kind: 'series', id: idFromAddress('series', value)};
			if (EDITING.id === null) return nothingToEdit(spell('No series to edit: open one from its page.'));
		}
		await loadShown();
		void loadFormNames();
		ASKING = showCatalogPicks();
	},
	{refresh, canRefresh: () => !changes().length && !unreadField()},
);
