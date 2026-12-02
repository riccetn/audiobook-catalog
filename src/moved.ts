// The pages that moved (books.html, authors.html, narrators.html, publishers.html, duplicates.html, stats.html):
// bookmarks and installed apps still open them, so each is a small page that sends its address on to where that is
// now, keeping what the address said. books.html's search and filters go to the Library's books view
// (library.html#view=books&...); the authors', narrators' and publishers' lists to their tabs of People
// (people.html#authors, ...), and an address of someone's page there (authors.html#a=<id>, from before they had pages
// of their own) to that page; Duplicates and Stats to their sections of Tidy up, a pair to merge
// (duplicates.html#merge=<id>,<id>, from a book's Merge) with them.
import {hashParts, hashText, hashOf} from './store.js';
import {CREDIT_KINDS} from './credit-kinds.js';

/**
 * Where an address of a page that moved goes now.
 * @param page the page's file ('books.html')
 * @param hash its address's #...
 */
export function movedTo(page: string, hash: string): string {
	if (page === 'duplicates.html') return 'tidy.html' + (/^#merge=/.test(hash) ? hash : '#duplicates');
	if (page === 'stats.html') return 'tidy.html#gaps';
	const p = hashParts(hash);
	const kind = Object.values(CREDIT_KINDS).find(k => page === `${k.many}.html`);
	if (kind) return p.has(kind.hashKey) && hashText(p, kind.hashKey) ? kind.page + hash : kind.list;
	return (
		'library.html' +
		hashOf([
			['view', 'books'],
			...['q', 'author', 'genre', 'read', 'sort'].map(k => [k, hashText(p, k)] as [string, string]),
		])
	);
}

/** The page this is, as its <main> names it. */
const PAGE = document.getElementById('main')?.dataset.moved || 'books.html';
export const TO = movedTo(PAGE, location.hash);
location.replace(TO);
export const READY = Promise.resolve();
