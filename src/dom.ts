// What every page draws with: its own text in the spelling the browser prefers, elements built with the DOM API
// (never HTML strings), the page's elements by id, and the status line; and the app's shell (layout.liquid): Skip to
// content, the nav's current link, the theme switch, the phone's More sheet, and opening Search (search.ts).
import {Text} from './modules/text.js';
import type {Phrase, PhraseValue} from './modules/text.js';

// British spelling ("catalogue") when the browser's first English language is a British one, else American.
const BRITISH = (() => {
	try {
		return Text.prefersBritish(navigator.languages || [navigator.language]);
	} catch {
		return false;
	}
})();

/**
 * The page's own text in the spelling this browser prefers (see BRITISH). Every text a page shows goes through
 * it but a book's title, a name or other data, which is never respelled: a sentence holding one is a template,
 * with a `{marker}` where each value goes and the values in `values`, filled in as they are (Text.filled). Never
 * piece a sentence together from parts around a value: the whole sentence is one template. A module's message
 * is a Phrase, its template and values together (Text.phrase), spelled the same way; a value may be one too.
 * Without `values` a text is only respelled, braces and all (the page's own HTML).
 */
export function spell(template: string | Phrase, values?: Record<string, PhraseValue>): string {
	return values || typeof template !== 'string'
		? Text.filled(template, BRITISH, values)
		: Text.spelled(template, BRITISH);
}

/**
 * A template's sentence as children for buildElement() or fillElement() (see spell), where a value may be an
 * element too: spellParts('No books yet. {add} or import some.', {add: buildElement('a', {href}, spell('Add one'))}).
 */
export function spellParts(template: string | Phrase, values: Record<string, Child | Phrase> = {}): Child[] {
	return Text.templateParts<Child>(template, BRITISH, values);
}

/**
 * The first three of `items`, saying how many more there are: "a, b, c and 2 more", spelled (see spell):
 * Text.firstThree for the page.
 */
export function firstThree(items: string[], separator: string = ', '): string {
	const shown = items.slice(0, 3).join(separator);
	return items.length > 3 ? spell('{items} and {count} more', {items: shown, count: items.length - 3}) : shown;
}

// The browser's languages, best first, which dates are written in (Intl): "June 2, 2023", "2 June 2023", ...
const LANGUAGES: readonly string[] = (() => {
	try {
		return [...(navigator.languages || [navigator.language])];
	} catch {
		return [];
	}
})();

/**
 * A date as the catalog keeps it, in words in the browser's language, as much of it as is kept: "June 2, 2023",
 * "February 2024", "2022" (Text.dateInWords).
 * @param month 'short' for "Jun 2, 2023", where room is short
 */
export function dateText(date: string, month: 'long' | 'short' = 'long'): string {
	return Text.dateInWords(date, LANGUAGES, month);
}

/**
 * Dates in words as one list, in the browser's language: "June 2, 2023 and November 20, 2025".
 */
export function datesText(dates: string[], month: 'long' | 'short' = 'long'): string {
	return Text.listInWords(
		dates.map(d => dateText(d, month)),
		LANGUAGES,
	);
}

/**
 * A count with its word, "1 book", "3 books", spelled (see spell): Text.plural for the page.
 */
export function plural(n: number, word: string, many?: string): string {
	return spell(Text.plural(n, word, many));
}

/**
 * How to scroll to something: smoothly, unless the browser asks for less motion.
 */
export function scrollBehavior(): ScrollBehavior {
	return typeof matchMedia === 'function' && matchMedia('(prefers-reduced-motion: reduce)').matches
		? 'auto'
		: 'smooth';
}

/**
 * Minutes listened as hours: "33 hours", or "under an hour" for less than half of one (Insights, Home's This year).
 */
export function hoursText(minutes: number): string {
	const hours = Math.round(minutes / 60);
	return minutes > 0 && hours === 0 ? spell('under an hour') : plural(hours, 'hour');
}

// Attributes of the page's own elements that hold text a reader sees.
const TEXT_ATTRIBUTES = ['title', 'placeholder', 'aria-label', 'alt'];

/**
 * Respell the text in `node` and below, in place (see spell).
 */
function respell(node: Node) {
	for (const child of node.childNodes) {
		if (child.nodeType === Node.TEXT_NODE) child.nodeValue = spell(child.nodeValue || '');
		else if (child.nodeType === Node.ELEMENT_NODE) {
			const el = child as Element;
			for (const name of TEXT_ATTRIBUTES) {
				const value = el.getAttribute(name);
				if (value !== null) el.setAttribute(name, spell(value));
			}
			respell(el);
		}
	}
}

// The page as written is American, so respell it before the page's module finds its elements and
// fills them in; at this point it holds only the page's own text.
if (BRITISH) {
	document.title = spell(document.title);
	respell(document.body);
}

// ------------------------------------------------------------------ the app's shell (layout.liquid)
// The sidebar on a computer (an icon rail on a narrower window), the tab bar on a phone, whose More opens the
// sidebar as a sheet; the theme switch; Search.

// Skip to content moves the focus past the sidebar without following its link: the address's hash says what a
// page shows (a series, a book, a search), so "#main" would change it.
document.querySelector('a.skipLink')?.addEventListener('click', event => {
	event.preventDefault();
	document.getElementById('main')?.focus();
});

/**
 * Mark `href`'s link current in the sidebar and the tab bar, as layout.liquid marks the page's own (the Edit page
 * marks the list it edits from: Books for a book, Authors for an author's books); on a phone, More stands for a page
 * the tab bar has no tab of.
 */
export function markNav(href: string) {
	let inTabs = false;
	for (const link of document.querySelectorAll('nav.pages a'))
		link.classList.toggle('current', link.getAttribute('href') === href);
	for (const link of document.querySelectorAll('nav.tabBar a'))
		inTabs = link.classList.toggle('current', link.getAttribute('href') === href) || inTabs;
	document.getElementById('moreBtn')?.classList.toggle('current', !inTabs);
}

/** The theme the switch picks: the system's (light or dark, as it is set), or always light or dark. */
export type Theme = 'system' | 'light' | 'dark';
/** The localStorage key of the theme picked in this browser (none: the system's); layout.liquid reads it too. */
export const THEME_KEY = 'audiobook-catalog-theme';
/** The browser's bar in each theme: the page's ground (the token --bg), as the theme-color metas say. */
const THEME_COLORS = {light: '#ffffff', dark: '#0f0f11'};

/** @returns the theme picked in this browser */
export function savedTheme(): Theme {
	try {
		const theme = localStorage.getItem(THEME_KEY);
		return theme === 'light' || theme === 'dark' ? theme : 'system';
	} catch {
		return 'system';
	}
}

/**
 * Show the page in `theme`: `data-theme` on <html> (which the tokens' color-scheme follows; none for the system's),
 * the browser's bar in its color, and the switch's button for it pressed. (layout.liquid's script in <head> does the
 * first two before the page is first drawn.)
 */
export function applyTheme(theme: Theme) {
	const root = document.documentElement;
	if (theme === 'system') root.removeAttribute('data-theme');
	else root.setAttribute('data-theme', theme);
	for (const meta of document.querySelectorAll('meta[name="theme-color"]')) {
		const scheme = /dark/.test(meta.getAttribute('media') || '') ? 'dark' : 'light';
		meta.setAttribute('content', THEME_COLORS[theme === 'system' ? scheme : theme]);
	}
	for (const button of document.querySelectorAll<HTMLElement>('.themeSwitch button'))
		button.setAttribute('aria-pressed', String(button.dataset.pick === theme));
}

/**
 * Pick the theme this browser shows the app in, and keep it (the system's is kept as no choice at all).
 */
export function setTheme(theme: Theme) {
	try {
		if (theme === 'system') localStorage.removeItem(THEME_KEY);
		else localStorage.setItem(THEME_KEY, theme);
	} catch {
		/* this page still shows it */
	}
	applyTheme(theme);
}

applyTheme(savedTheme());
for (const button of document.querySelectorAll<HTMLElement>('.themeSwitch button'))
	button.addEventListener('click', () => setTheme((button.dataset.pick || 'system') as Theme));
// a theme picked in another tab is this one's too
addEventListener('storage', (event: StorageEvent) => {
	if (event.key === THEME_KEY || event.key === null) applyTheme(savedTheme());
});

const SIDE = document.getElementById('side');
const MORE = document.getElementById('moreBtn');
const SHADE = document.getElementById('sheetShade');

/** @returns whether the phone's More sheet (the sidebar, opened over the page) is open */
export const sheetOpen = (): boolean => !!SIDE && SIDE.classList.contains('open');

/**
 * Open or close the phone's More sheet: the sidebar over the page, with the pages the tab bar has no tab for, the
 * last backup and the theme switch. While it is open the page behind it can't be reached (`inert`); closing it puts
 * the focus back on More.
 */
export function showSheet(open: boolean) {
	if (!SIDE || !MORE) return;
	SIDE.classList.toggle('open', open);
	MORE.setAttribute('aria-expanded', String(open));
	const main = document.getElementById('main');
	if (open) {
		SHADE?.removeAttribute('hidden');
		main?.setAttribute('inert', '');
	} else {
		SHADE?.setAttribute('hidden', '');
		main?.removeAttribute('inert');
	}
	if (open)
		[...SIDE.querySelectorAll('nav.pages li')]
			.find(li => !li.classList.contains('inTabs'))
			?.querySelector<HTMLElement>('a')
			?.focus();
	else MORE.focus();
}
MORE?.addEventListener('click', () => showSheet(!sheetOpen()));
SHADE?.addEventListener('click', () => showSheet(false));
// a link followed from the sheet to a place on this page (the backups, say) leaves the sheet behind
SIDE?.addEventListener('click', (event: Event) => {
	if (sheetOpen() && (event.target as Element).closest('a')) showSheet(false);
});
// a window made wider than a phone's shows the sidebar beside the page, which must not stay inert
addEventListener('resize', () => {
	if (sheetOpen() && typeof innerWidth === 'number' && innerWidth > 720) showSheet(false);
});

// Search: search.ts, loaded the first time it is opened, from the Search buttons, with / anywhere but in a field,
// or with Ctrl K (⌘K on a Mac).
let SEARCH: Promise<typeof import('./search.js')> | null = null;

/**
 * Open Search (search.ts, loaded the first time).
 * @returns the search module, once it is open
 */
export function openSearch(): Promise<typeof import('./search.js')> {
	if (sheetOpen()) showSheet(false);
	SEARCH ||= import('./search.js').catch(error => {
		SEARCH = null; // tried again the next time
		throw error;
	});
	return SEARCH.then(search => {
		search.openSearch();
		return search;
	});
}
for (const button of document.querySelectorAll('.openSearch')) button.addEventListener('click', () => openSearch());

/** @returns whether keys pressed in `target` are typed into it (a field), rather than shortcuts */
const typesText = (target: EventTarget | null): boolean => {
	const el = target as HTMLElement | null;
	return !!el && (['INPUT', 'TEXTAREA', 'SELECT'].includes(el.tagName) || el.isContentEditable === true);
};

addEventListener('keydown', (event: KeyboardEvent) => {
	if (event.defaultPrevented || event.altKey) return;
	const k = event.key === 'k' || event.key === 'K';
	if (k && (event.ctrlKey || event.metaKey)) {
		event.preventDefault();
		openSearch();
	} else if (event.key === '/' && !event.ctrlKey && !event.metaKey && !typesText(event.target)) {
		event.preventDefault();
		openSearch();
	} else if (event.key === 'Escape' && sheetOpen()) {
		event.preventDefault();
		showSheet(false);
	}
});

/**
 * Something to put in an element: an element, or text (always as text, never read as HTML). Null, undefined,
 * false and '' stand for nothing, so a part shown only sometimes can be `cond && buildElement(...)`; lists are flattened.
 */
export type Child = Node | string | number | null | undefined | false | Child[];

/**
 * The nodes and text of `children`, flattened, without the empty ones.
 */
export function nodes(children: Child[]): (Node | string)[] {
	const out: (Node | string)[] = [];
	for (const c of children) {
		if (Array.isArray(c)) out.push(...nodes(c));
		else if (c !== null && c !== undefined && c !== false && c !== '')
			out.push(typeof c === 'number' ? String(c) : c);
	}
	return out;
}

/**
 * A new element: buildElement('a', {class: 'placeName', href}, name). Attributes are set as given: null, undefined
 * and false leave one out, true sets it empty (checked); a function under an on... name listens to that
 * event (onclick: fn). The children go in in order (see Child).
 */
export function buildElement<K extends keyof HTMLElementTagNameMap>(
	tag: K,
	attrs: Record<string, string | number | boolean | null | undefined | ((e: Event) => void)> = {},
	...children: Child[]
): HTMLElementTagNameMap[K] {
	const el = document.createElement(tag);
	for (const [name, value] of Object.entries(attrs)) {
		if (typeof value === 'function') el.addEventListener(name.slice(2), value);
		else if (value === true) el.setAttribute(name, '');
		else if (value !== null && value !== undefined && value !== false) el.setAttribute(name, String(value));
	}
	el.append(...nodes(children));
	return el;
}

/**
 * Replace what `el` holds with `children` (see Child).
 */
export function fillElement(el: Element, ...children: Child[]) {
	el.replaceChildren(...nodes(children));
}

/**
 * What a page that lists the catalog shows while it is empty (the Library, People, Places, Insights, a series'):
 * one sentence that points to Home, where Start your catalog offers the ways in.
 */
export function emptyCatalog(): HTMLParagraphElement {
	return buildElement(
		'p',
		{class: 'empty'},
		spellParts('Your catalog is empty. {start} on Home: bring in your library, restore a backup or add a book.', {
			start: buildElement('a', {href: 'index.html'}, spell('Start your catalog')),
		}),
	);
}

/**
 * `items` with `separator` between each two, as children for buildElement() or fillElement(): links joined with ', '.
 */
export function joined(items: Child[], separator: string): Child[] {
	return items.flatMap((x, i) => (i ? [separator, x] : [x]));
}

let ioStatusTimer: ReturnType<typeof setTimeout> | undefined;

/** How long the status line shows a message, and so how long its Undo can be pressed. */
export const STATUS_TIME = 5000;

/**
 * Say something on the status line for a few seconds; `isErr` shows it as an error, which stays (with a
 * Dismiss button) until the next message, as it may say something wasn't saved. With `undo`, the line has
 * an Undo button that runs it and clears the line.
 */
export function showIoStatus(msg: string, isErr?: boolean, undo?: () => void) {
	const el = byId('ioStatus');
	const clear = () => {
		clearTimeout(ioStatusTimer);
		fillElement(el);
	};
	fillElement(
		el,
		msg,
		undo && [
			' ',
			buildElement(
				'button',
				{
					type: 'button',
					class: 'undo',
					onclick: () => {
						clear();
						undo();
					},
				},
				spell('Undo'),
			),
		],
		isErr && [' ', buildElement('button', {type: 'button', class: 'dismiss', onclick: clear}, spell('Dismiss'))],
	);
	el.classList.toggle('err', !!isErr);
	clearTimeout(ioStatusTimer);
	if (!isErr) ioStatusTimer = setTimeout(clear, STATUS_TIME);
}

/**
 * The page's element with this id. Throws when there is none, which is a mistake in the page.
 */
export function byId(id: string): HTMLElement {
	const el = document.getElementById(id);
	if (!el) throw new Error(`the page has no #${id}`);
	return el;
}

export type FormField = HTMLInputElement | HTMLSelectElement | HTMLTextAreaElement;

/**
 * The page's form field (an <input>, <select> or <textarea>) with this id, for its value; byId() for anything else.
 */
export function fieldById(id: string): FormField {
	return byId(id) as FormField;
}
