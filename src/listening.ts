// The book you are listening to, as a book's page (book.ts) and Home (home.ts) show it and change it: the on-air
// line (since when), how far you are (a bar with the place, the percent and the length), the field for the place you
// have come to with Save place, Finished today and Stop listening; and + Start listening. Each change is saved at
// once and said in the status line, with Undo. Loading and saving live in store.ts. Shelf updates go out once
// the Undo is gone, including Hardcover progress.
import {Text} from './modules/text.js';
import {Book} from './modules/book.js';
import {CATALOG, afterSaving, persist, persistSeriesListening} from './store.js';
import {showIoStatus, spell, buildElement, dateText, STATUS_TIME} from './dom.js';
import type {Child} from './dom.js';
import type {ListeningChange} from './modules/shelf-sync.js';
import {bookMinutes} from './book-list.js';

/**
 * How the page that changed a book draws it again: `render` at once from what it holds, `refresh` once the change
 * is saved, from what is stored.
 */
export interface Redraw {
	render: () => void;
	refresh: () => unknown;
}

/** An icon of the UI's (public/icons/ui/), beside a button's words. */
const icon = (name: string): HTMLElement => buildElement('span', {class: `icon i-${name}`, 'aria-hidden': 'true'});

/**
 * "Listening now, since November 18, 2026", after the on-air dot.
 */
export function onAirLine(b: Book): HTMLElement {
	const r = b.reading;
	return buildElement(
		'p',
		{class: 'readingText'},
		buildElement('span', {class: 'live', 'aria-hidden': 'true'}),
		r?.since ? spell('Listening now, since {date}', {date: dateText(r.since)}) : spell('Listening now'),
	);
}

/**
 * How far you are into a book you are listening to: a bar, then the place, the percent and the length, when its
 * length is known; else the place alone ("At 3:12:45"); nothing when neither is.
 */
export function listeningProgress(b: Book): Child[] {
	const r = b.reading;
	const progress = b.progress();
	const minutes = bookMinutes(b);
	const percent = progress === null ? 0 : Math.floor(progress * 100);
	const place = r?.at === undefined ? '' : Text.formatTimecode(r.at);
	return [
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
	];
}

/**
 * What to do with a book you are listening to: the field for the place you have come to, Save place, Finished
 * today and Stop listening. Their ids end in `key`, so a page with several books has them apart ('' on a book's
 * page: readingAt, readingSave, readingDone, readingStop).
 */
export function listeningControls(id: string, b: Book, page: Redraw, key: string = ''): HTMLElement {
	const r = b.reading;
	const at = buildElement('input', {
		id: 'readingAt' + key,
		type: 'text',
		autocomplete: 'off',
		placeholder: spell('h:mm:ss'),
	});
	at.value = r?.at === undefined ? '' : Text.formatTimecode(r.at);
	return buildElement(
		'div',
		{class: 'readingControls'},
		buildElement('label', {for: 'readingAt' + key}, spell('Place in the book'), ' ', at),
		buildElement(
			'button',
			{
				type: 'button',
				id: 'readingSave' + key,
				class: 'btn readingButton',
				onclick: () => saveReadingPlace(id, at.value, page),
			},
			spell('Save place'),
		),
		buildElement(
			'button',
			{
				type: 'button',
				id: 'readingDone' + key,
				class: 'btn primary readingButton',
				onclick: () => finishReading(id, page),
			},
			icon('check'),
			spell('Finished today'),
		),
		buildElement(
			'button',
			{
				type: 'button',
				id: 'readingStop' + key,
				class: 'btn ghost readingButton',
				onclick: () => stopReading(id, page),
			},
			spell('Stop listening'),
		),
	);
}

/**
 * A book you are listening to now, on its page, as the on-air card: since when, how far you are, the field for
 * the place you have come to, and what to do when you finish it or stop.
 */
export function readingNow(id: string, b: Book, page: Redraw): HTMLElement {
	return buildElement(
		'section',
		{class: 'readingNow'},
		onAirLine(b),
		listeningProgress(b),
		listeningControls(id, b, page),
	);
}

/**
 * A change of what you listen to on its way to your shelves on the other catalogs, by book id: sent once its Undo
 * is gone (`timer`), or at once when the page is left; `before` is the one it took the place of, which its Undo
 * puts back (null for none: Stop listening, or nothing waiting).
 */
type Waiting = {
	change: ListeningChange | null;
	saved: Promise<boolean>;
	before: Waiting | null;
	timer: ReturnType<typeof setTimeout>;
};
const WAITING: Map<string, Waiting> = new Map();
/** The updates sent so far, which the tests await. */
export let SHELF_UPDATES: Promise<unknown> = Promise.resolve();

/**
 * Wait with `change` of a book (null: nothing to send, as Stop listening) until its Undo is gone, in place of any
 * change of it still waiting (so Start listening and then Finished today send only the finish).
 * @returns the waiting change, which its Undo hands back to unwait()
 */
function wait(id: string, change: ListeningChange | null, saved: Promise<boolean>): Waiting {
	const before = WAITING.get(id) || null;
	if (before) clearTimeout(before.timer);
	const pending = before?.change;
	if (
		change?.kind === 'position' &&
		(pending?.kind === 'started' || (pending?.kind === 'position' && pending.started))
	)
		change = {...change, started: true};
	const waiting: Waiting = {change, saved, before, timer: setTimeout(() => send(id), STATUS_TIME)};
	WAITING.set(id, waiting);
	return waiting;
}

/** An undone change sends nothing; the one it took the place of waits again. */
function unwait(id: string, waiting: Waiting) {
	if (WAITING.get(id) !== waiting) return;
	clearTimeout(waiting.timer);
	if (waiting.before) {
		waiting.before.timer = setTimeout(() => send(id), STATUS_TIME);
		WAITING.set(id, waiting.before);
	} else WAITING.delete(id);
}

/** Send a book's waiting change to your shelves on the other catalogs (shelf-updates.ts, loaded only now). */
function send(id: string) {
	const waiting = WAITING.get(id);
	WAITING.delete(id);
	if (!waiting) return;
	clearTimeout(waiting.timer);
	const b = CATALOG.book(id);
	const change = waiting.change;
	if (!b || !change) return;
	const book = b.clone();
	SHELF_UPDATES = SHELF_UPDATES.then(async () => {
		if (!(await waiting.saved)) return;
		const {updateShelves} = await import('./shelf-updates.js');
		await updateShelves(book, change);
	}).catch((exc: unknown) =>
		showIoStatus(spell("Your shelves weren't updated ({error})", {error: Text.errorPhrase(exc)}), true),
	);
}

/** Send every waiting change now (when the page is left, so none is lost); resolves once they are sent. */
export function sendShelfUpdates(): Promise<unknown> {
	for (const id of [...WAITING.keys()]) send(id);
	return SHELF_UPDATES;
}
addEventListener('pagehide', () => void sendShelfUpdates());

/**
 * Change a book's dates listened and whether you are listening to it, and say so with an Undo.
 * @param change what to change on the book; it returns the status line's text, or null to leave it as it was
 * @param shelf what to put on your shelves on the other catalogs once the Undo is gone (null: nothing, and
 *   nothing of the book that is still waiting either)
 */
export function changeReading(
	id: string,
	change: (b: Book) => string | null,
	page: Redraw,
	shelf?: ListeningChange | null,
) {
	// Give each series transition its own save so Undo belongs to the book that triggered it.
	if (CATALOG.book(id)?.series && shelf?.kind !== 'position')
		void afterSaving(() => applyReadingChange(id, change, page, shelf));
	else applyReadingChange(id, change, page, shelf);
}

function applyReadingChange(
	id: string,
	change: (b: Book) => string | null,
	page: Redraw,
	shelf?: ListeningChange | null,
) {
	const b = CATALOG.book(id);
	if (!b) return;
	const wasListened = b.hasListened;
	const before = {read: [...b.read], listened: b.listened, reading: b.reading && Book.readingCopy(b.reading)};
	const message = change(b);
	if (message === null) return;
	page.render();
	const seriesSave =
		b.series && (wasListened !== b.hasListened || (!wasListened && !!before.reading !== !!b.reading))
			? persistSeriesListening()
			: undefined;
	const saved = seriesSave?.saved ?? persist();
	page.refresh();
	if (shelf?.kind === 'finished' && before.reading && !b.reading)
		shelf = {
			...shelf,
			reading: before.reading,
			clearPosition: before.reading.at === undefined && WAITING.get(id)?.change?.kind === 'position',
		};
	const waiting = shelf === undefined ? null : wait(id, shelf, saved);
	showIoStatus(message, false, () => {
		if (waiting) unwait(id, waiting);
		const now = CATALOG.book(id);
		if (!now) return;
		now.read = before.read;
		now.listened = before.listened;
		now.reading = before.reading;
		page.render();
		if (seriesSave) seriesSave.undo();
		else persist();
		page.refresh();
	});
}

/** + Start listening: you are listening to the book now, since today. */
export function startReading(id: string, page: Redraw) {
	changeReading(
		id,
		b => {
			if (b.reading) return null;
			const listened = b.hasListened;
			b.reading = {since: Text.today()};
			b.setListened(listened);
			return spell('Listening to {title} now.', {title: b.title});
		},
		page,
		{kind: 'started'},
	);
}

/**
 * Save place: where you are in the book you are listening to, as typed in its field (empty: not known). A place
 * that can't be read is said, and changes nothing.
 * @param typed what its field holds
 */
export function saveReadingPlace(id: string, typed: string, page: Redraw) {
	const text = typed.trim();
	const at = text ? Text.parseTimecode(text) : undefined;
	if (at === null) {
		showIoStatus(spell('Not a place in the book: {typed}. Use h:mm:ss, as 3:12:45.', {typed: text}), true);
		return;
	}
	changeReading(
		id,
		b => {
			if (!b.reading || b.reading.at === at) return null;
			const reading = {...b.reading, at};
			if (at === undefined) delete reading.at;
			// a place alone or a start alone is enough, but nothing at all would no longer say you are listening to it
			b.reading = Object.keys(reading).length ? reading : {since: Text.today()};
			return at === undefined
				? spell('No place kept in {title}.', {title: b.title})
				: spell('At {at} in {title}.', {at: Text.formatTimecode(at), title: b.title});
		},
		page,
		{kind: 'position'},
	);
}

/** Finished today: today is a date you listened to the book, and you aren't listening to it any more. */
export function finishReading(id: string, page: Redraw) {
	changeReading(
		id,
		b => {
			if (!b.reading) return null;
			b.reading = undefined;
			if (!b.read.includes(Text.today())) b.read = [...b.read, Text.today()].sort();
			b.setListened(true);
			return spell('Finished {title} today.', {title: b.title});
		},
		page,
		{kind: 'finished', date: Text.today()},
	);
}

/**
 * Stop listening: you aren't listening to the book any more, and haven't finished it. Your shelves on the other
 * catalogs are left as they are (but a start still waiting isn't sent).
 */
export function stopReading(id: string, page: Redraw) {
	changeReading(
		id,
		b => {
			if (!b.reading) return null;
			const listened = b.hasListened;
			b.reading = undefined;
			b.setListened(listened);
			return spell('Stopped listening to {title}.', {title: b.title});
		},
		page,
		null,
	);
}

/**
 * + Listened today: today is a date you listened to the book (whether or not you are listening to it now), which
 * goes to your Read shelf on the other catalogs too.
 */
export function listenedToday(id: string, page: Redraw) {
	changeReading(
		id,
		b => {
			if (b.read.includes(Text.today())) return null;
			b.read = [...b.read, Text.today()].sort();
			b.setListened(true);
			return spell('Listened to {title} today.', {title: b.title});
		},
		page,
		{kind: 'finished', date: Text.today()},
	);
}
