// People (people.html): the authors, narrators and publishers, a tab each (#authors, the first; #narrators;
// #publishers), everyone of the kind in the catalog (whether or not a book credits them still), searched by name:
// each their photo or monogram, their name, linking to their own page (author.html, narrator.html, publisher.html:
// credit.ts), how many books they have, and when the same name is another kind too, which. It reads only the
// records of the kind shown (each keeps how many books it has), and the other kinds' names from an index.
// authors.html, narrators.html and publishers.html were their lists before (moved.ts sends their addresses here).
// Loading lives in store.ts.
import type {CatalogReader} from './modules/catalog-database.js';
import type {CreditKind as Kind} from './modules/catalog-records.js';
import {startPage, afterSaving, queryCatalog, creditPageHref, hashParts} from './store.js';
import {byId, fieldById, spell, plural, buildElement, fillElement, emptyCatalog} from './dom.js';
import {CREDIT_KINDS, avatar, portraitCredit} from './credit-kinds.js';
import type {CreditKind} from './credit-kinds.js';
import type {Portrait} from './modules/portrait.js';

/** The kinds, in the order of their tabs. */
const KINDS: Kind[] = ['author', 'narrator', 'publisher'];
export let KIND: CreditKind = CREDIT_KINDS.author;
/**
 * Someone of the kind shown: their name, how many books they have (and box sets, which `books` leaves out), and
 * the other kinds their name is too.
 */
export type Person = {
	id: string;
	name: string;
	photo?: string;
	portrait?: Portrait;
	books: number;
	boxSets: number;
	also: Kind[];
};
let LIST: Person[] = [];
/** how many there are of each kind, for the tabs */
let COUNTS: Record<Kind, number> = {author: 0, narrator: 0, publisher: 0};
let TOTAL_BOOKS = 0; // how many books the catalog has, for the subtitle

/** What someone's line says, by the other kinds their name is too (sorted, joined by a space). */
const ALSO: Record<string, string> = {
	'': '{books}',
	author: '{books}, writes too',
	narrator: '{books}, narrates too',
	publisher: '{books}, publishes too',
	'author narrator': '{books}, writes and narrates too',
	'author publisher': '{books}, writes and publishes too',
	'narrator publisher': '{books}, narrates and publishes too',
};

/** How many books someone has: "3 books", with the box sets kept beside their titles apart, "3 books + 1 box set". */
function booksText(x: Person): string {
	const values = {books: plural(x.books, 'book'), sets: plural(x.boxSets, 'box set')};
	if (x.books && x.boxSets) return spell('{books} + {sets}', values);
	if (x.boxSets) return values.sets;
	return x.books ? values.books : spell('No books yet');
}

export function render() {
	for (const kind of KINDS) {
		const tab = byId(`tab-${kind}`);
		if (kind === KIND.one) tab.setAttribute('aria-current', 'true');
		else tab.removeAttribute('aria-current');
		byId(`count-${kind}`).textContent = String(COUNTS[kind]);
	}
	byId('q').setAttribute('placeholder', spell(KIND.texts.search));
	const q = fieldById('q').value.trim().toLowerCase();
	const shown = q ? LIST.filter(x => x.name.toLowerCase().includes(q)) : LIST;
	byId('subtitle').textContent = spell('{people} across {books}', {
		people: plural(LIST.length, KIND.one, KIND.many),
		books: plural(TOTAL_BOOKS, 'audiobook'),
	});
	fillElement(
		byId('creditBody'),
		shown.length
			? buildElement(
					'ul',
					{class: 'people'},
					shown.map(x =>
						buildElement(
							'li',
							{class: 'person'},
							avatar(x.name, '', x.photo, x.portrait),
							buildElement('a', {class: 'personName', href: creditPageHref(KIND.infoKey, x.id)}, x.name),
							buildElement(
								'span',
								{class: 'personMeta'},
								spell(ALSO[x.also.join(' ')], {books: booksText(x)}),
							),
							!x.photo && x.portrait && portraitCredit(x.portrait),
						),
					),
				)
			: LIST.length || TOTAL_BOOKS
				? buildElement('p', {class: 'empty'}, spell(LIST.length ? KIND.texts.noMatch : KIND.texts.noneYet))
				: emptyCatalog(),
	);
}

/**
 * The kind's tab: its records (by name), how many there are of each kind, and of each the other kinds their name
 * is too, by the names an index keeps (no other record is read).
 */
async function readList(r: CatalogReader): Promise<{list: Person[]; counts: Record<Kind, number>; total: number}> {
	const records = await r.under('contributors', 'byName', [KIND.one]);
	const names: Map<string, Kind[]> = new Map();
	for (const [key] of await r.indexKeys('contributors', 'kindName')) {
		const [kind, name] = key as [Kind, string];
		if (kind !== KIND.one) names.set(name, [...(names.get(name) || []), kind]);
	}
	const counts = {author: 0, narrator: 0, publisher: 0};
	for (const kind of KINDS)
		counts[kind] = await r.count('contributors', 'byName', r.keyRange.bound([kind], [kind, []]));
	const list = records.map(c => ({
		id: c.id,
		name: c.name,
		photo: c.photo,
		portrait: c.portrait,
		books: c.bookCount,
		boxSets: c.boxSetCount || 0,
		also: KINDS.filter(k => (names.get(c.name) || []).includes(k)),
	}));
	return {list: list.sort((x, y) => x.name.localeCompare(y.name)), counts, total: await r.count('books')};
}

async function loadList() {
	const {list, counts, total} = await queryCatalog(readList);
	LIST = list;
	COUNTS = counts;
	TOTAL_BOOKS = total;
}

/** @returns the kind the address names (#narrators), the authors for any other */
function kindFromHash(hash: string): CreditKind {
	const p = hashParts(hash);
	return KINDS.map(k => CREDIT_KINDS[k]).find(k => p.has(k.many)) || CREDIT_KINDS.author;
}

/**
 * Show the tab the address names, read from the stored catalog once the saves asked for are done.
 * @returns once it is drawn
 */
export function showAddress(): Promise<void> {
	KIND = kindFromHash(location.hash);
	return afterSaving(async () => {
		await loadList();
		render();
	});
}

byId('q').addEventListener('input', render);
addEventListener('hashchange', () => void showAddress());
export const READY = startPage(() => showAddress(), {refresh: () => showAddress()});
