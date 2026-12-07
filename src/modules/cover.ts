// A book's cover: the one drawn for every book (drawn(): its colors from its series, so a series' books match, its
// title and author set as type), with the book's custom image over it when one is set. The other options are
// covers from catalog image keys, edition ids or ISBNs. The page tries the addresses in order and shows the first
// that loads.
import {Text} from './text.js';
import {ExternalCatalog} from './external-catalog.js';
import type {CoverDefinition, CoverSize} from './external-catalog.js';
import type {Book} from './book.js';

export type {CoverSize};

/** the catalogs with covers by an id or an ISBN, a family's once (its sites share them), in the usual order */
const BY_ID: {family: string; cover: CoverDefinition}[] = [];
for (const def of ExternalCatalog.ALL)
	if (def.cover && (def.cover.byId || def.cover.byIsbn) && !BY_ID.some(x => x.family === def.family))
		BY_ID.push({family: def.family, cover: def.cover});

/**
 * A cover's address from its catalog's pattern, with `value` in place of {id}, {isbn} or {key}.
 */
function address(pattern: string, cover: CoverDefinition, size: CoverSize, value: string): string {
	return pattern.replace(/\{(?:id|isbn|key)\}/, encodeURIComponent(value)).replace('{size}', cover.sizes[size]);
}

/** A drawn cover's colors: its ground, its type, and its circle's (the motif). */
export type CoverPalette = {name: string; bg: string; fg: string; motif: string};

/**
 * What a drawn cover is drawn from: a book's id, title, first author, its series' id (or name, when it has no id)
 * and its number there. A book in no series is drawn by its own id.
 */
export type DrawnBook = {id?: string | null; title: string; author?: string; series?: string; number?: string};

/**
 * A book's drawn cover: its palette's colors, where its circle sits (x and y, percentages of the cover), and the
 * text it shows (its number in its series, '' when it has none, its title and first author).
 */
export type DrawnCover = {
	bg: string;
	fg: string;
	motif: string;
	x: number;
	y: number;
	number: string;
	title: string;
	author: string;
};

/** The drawn covers' palettes: the type on each ground reads at 4.5:1 or more (the tests check it). */
const PALETTES: CoverPalette[] = [
	{name: 'sea', bg: '#173b5a', fg: '#f4d27c', motif: '#25577f'},
	{name: 'ochre', bg: '#e2a21a', fg: '#2b1d00', motif: '#f2c04f'},
	{name: 'copper', bg: '#8b3a1c', fg: '#f8e3d0', motif: '#b4582e'},
	{name: 'teal', bg: '#1c5d57', fg: '#e2f4ee', motif: '#2b8078'},
	{name: 'coal', bg: '#2b2a2e', fg: '#f1e6cc', motif: '#4d4839'},
	{name: 'plum', bg: '#4b2a5e', fg: '#f3def7', motif: '#6d4487'},
	{name: 'moss', bg: '#2f4a36', fg: '#e6efd9', motif: '#43644b'},
	{name: 'rose', bg: '#c9677a', fg: '#2a0b12', motif: '#dc8796'},
	{name: 'cobalt', bg: '#2c3fa8', fg: '#e7ebff', motif: '#4357c9'},
	{name: 'sand', bg: '#e6dcc8', fg: '#2a241a', motif: '#d6c7a8'},
];

/** Where a drawn cover's circle sits, by the book's number (its index is the number mod 6). */
const POSITIONS: [number, number][] = [
	[50, 40],
	[72, 30],
	[30, 62],
	[66, 70],
	[34, 26],
	[74, 52],
];

/** Where a book's cover can be found, and how its drawn one looks; every method is static. */
export class Cover {
	/** the drawn covers' palettes */
	static PALETTES: CoverPalette[] = PALETTES;
	/** where a drawn cover's circle may sit, as [x, y] percentages */
	static POSITIONS: [number, number][] = POSITIONS;

	/**
	 * A text's 32-bit FNV-1a hash (of its UTF-16 code units): the same text always gives the same number, in every
	 * browser, so a series keeps its colors.
	 */
	static hash(text: string): number {
		let h = 0x811c9dc5;
		for (let i = 0; i < text.length; i++) {
			h ^= text.charCodeAt(i);
			h = Math.imul(h, 0x01000193) >>> 0;
		}
		return h >>> 0;
	}

	/**
	 * The palette a series' books (or a book in no series) are drawn in, by its id.
	 * @param key a series' id (or name), or a book's id
	 */
	static palette(key: string): CoverPalette {
		return PALETTES[Cover.hash(key) % PALETTES.length];
	}

	/**
	 * A book's drawn cover: the palette of its series (by the series' id, so its books match), else of the book
	 * itself; its circle placed by its number (a range's first: a box set "2-3" is placed as 2), else by the book.
	 */
	static drawn(book: DrawnBook): DrawnCover {
		const own = String(book.id || book.title);
		const {bg, fg, motif} = Cover.palette(book.series || own);
		const n = parseInt(book.number || '', 10);
		const [x, y] = POSITIONS[(Number.isNaN(n) ? Cover.hash(own) >>> 8 : Math.abs(n)) % POSITIONS.length];
		return {bg, fg, motif, x, y, number: book.number || '', title: book.title, author: book.author || ''};
	}

	/** the catalogs an edition keeps a cover's key from (`img`), in the order they are tried */
	static CATALOGS: string[] = ExternalCatalog.ALL.filter(def => def.cover && def.cover.byKey).map(def => def.key);

	/** Whether a value is an absolute HTTP or HTTPS address. */
	static isUrl(value: unknown): value is string {
		if (typeof value !== 'string' || !/^https?:\/\//i.test(value)) return false;
		try {
			return !!new URL(value).hostname;
		} catch {
			return false;
		}
	}

	/**
	 * Whether a value is what an edition keeps as its covers: an object of catalog -> the key of its image there,
	 * at least one.
	 */
	static isKeys(v: unknown): v is Record<string, string> {
		return (
			Text.isObject(v) &&
			Object.keys(v).length > 0 &&
			Object.entries(v).every(
				([catalog, key]) =>
					Cover.CATALOGS.includes(catalog) && typeof key === 'string' && Cover.isKey(catalog, key),
			)
		);
	}

	/**
	 * Whether `key` is a cover's key on `catalog`.
	 */
	static isKey(catalog: string, key: string): boolean {
		const cover = Cover.CATALOGS.includes(catalog) ? ExternalCatalog.coverOf(catalog) : null;
		return !!cover && !!cover.key && new RegExp(`^(?:${cover.key})$`).test(key);
	}

	/**
	 * The key of the cover a catalog's answer gives the address of ("https://cdn.audiobookdb.org/<key>"), which is
	 * what an edition keeps; null when it is no address of a cover there.
	 */
	static keyOf(catalog: string, image: unknown): string | null {
		const cover = ExternalCatalog.coverOf(catalog),
			url = typeof image === 'string' ? image.trim() : '';
		if (!cover || !cover.keyAt || !url.startsWith(cover.keyAt)) return null;
		const key = url.slice(cover.keyAt.length).replace(/\/$/, '');
		return Cover.isKey(catalog, key) ? key : null;
	}

	/**
	 * The addresses a book's cover may be at, best first, each once: its custom URL, then each edition's covers by
	 * stored keys, then each edition's covers by catalog id and ISBN.
	 * @param size 'small' for a card, 'large' for the book's details
	 */
	static addresses(book: Book, size: CoverSize = 'small'): string[] {
		const found: string[] = [];
		if (Cover.isUrl(book.coverUrl)) found.push(book.coverUrl);
		for (const catalog of Cover.CATALOGS) {
			const cover = ExternalCatalog.coverOf(catalog);
			for (const ed of book.editions) {
				const key = ed.covers[catalog];
				if (cover && cover.byKey && key && Cover.isKey(catalog, key))
					found.push(address(cover.byKey, cover, size, key));
			}
		}
		for (const {family, cover} of BY_ID)
			for (const ed of book.editions) {
				if (cover.byId)
					for (const [key, id] of ed.externalList())
						if (ExternalCatalog.family(key) === family && ExternalCatalog.isId(key, 'edition', id))
							found.push(address(cover.byId, cover, size, id));
				if (cover.byIsbn && ed.isbn) found.push(address(cover.byIsbn, cover, size, ed.isbn));
			}
		return [...new Set(found)];
	}

	/**
	 * Whether a loaded image is a real cover: a catalog may answer an id it has no image for with a 1×1 picture.
	 * @param width the image's natural width
	 */
	static isCover(width: number, height: number): boolean {
		return width > 1 && height > 1;
	}

	/**
	 * A person's initials, for their monogram: the first letter (or digit) of their name's first word and of its
	 * last, "Marisol Quenby" MQ, "Ursula K. Le Guin" UG, "Gullwing Audio" GA; one letter for a one-word name, and a
	 * suffix ("Jr.", "III") left out. "?" for a name without a letter.
	 */
	static initials(name: string): string {
		const words = name
			.split(/[\s\-‐-―]+/)
			.map(word => ({word, first: /[\p{L}\p{N}]/u.exec(word)?.[0]}))
			.filter(x => x.first !== undefined);
		while (words.length > 1 && /^(?:jr|sr|ii|iii|iv)\.?,?$/i.test(words[words.length - 1].word)) words.pop();
		if (!words.length) return '?';
		const letters = words.length > 1 ? [words[0], words[words.length - 1]] : [words[0]];
		return letters.map(x => (x.first as string).toUpperCase()).join('');
	}

	/**
	 * A person's monogram, shown when they have no loaded portrait: their
	 * initials on the ground of a palette picked by their name (the same name always has the same one), in that
	 * palette's type color, which reads on it at 4.5:1 or more.
	 */
	static monogram(name: string): Monogram {
		const {bg, fg} = Cover.palette(name);
		return {initials: Cover.initials(name), bg, fg};
	}
}

/** A person's monogram (Cover.monogram): their initials, and the colors of its ground and its letters. */
export type Monogram = {initials: string; bg: string; fg: string};
