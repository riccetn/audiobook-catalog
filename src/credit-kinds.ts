// What differs between the authors, narrators and publishers: their tabs of People (people.ts) and their pages
// (credit.ts); and the avatar each of them is pictured by.
import {Cover} from './modules/cover.js';
import {Text} from './modules/text.js';
import {ExternalCatalog} from './modules/external-catalog.js';
import {authorPageHref, narratorPageHref, publisherPageHref} from './store.js';
import {buildElement, joined} from './dom.js';
import type {ContributorKind} from './modules/contributor.js';
import type {Portrait} from './modules/portrait.js';

/** What differs between the three kinds, on their tabs of People (people.ts) and their pages. */
export interface CreditKind {
	/** where the catalog keeps their info: CATALOG.narrators */
	infoKey: ContributorKind;
	/** the address's key: #n=id */
	hashKey: string;
	/** 'narrator' (also what an external catalog calls them) */
	one: 'author' | 'narrator' | 'publisher';
	/** 'narrators' */
	many: string;
	/** the tab's title: 'Narrators' */
	title: string;
	/** their tab of People: 'people.html#narrators' */
	list: string;
	/** what someone's page of another kind says when the same name is one of these too, linking here: 'Narrates too' */
	too: string;
	/** someone's page: 'narrator.html' */
	page: string;
	/** the subtitle of someone with no books */
	none: string;
	/** their own site's form label and example */
	site: [string, string];
	/** the page's sentences that name the kind, as spell() templates (whole, so they can be put in another language) */
	texts: CreditTexts;
	/** the address of someone's page */
	href: (name: string) => string;
}

/** The sentences of a kind's list and pages that name the kind, as spell() templates. */
export interface CreditTexts {
	/** the form's title: {name} */
	editTitle: string;
	/** the form's Save button */
	save: string;
	/** the form's Remove button */
	remove: string;
	/** a Save without a name */
	noName: string;
	/** a name read as several: {name} */
	several: string;
	/** the first Save of a name another has: {name} */
	joins: string;
	/** the first Remove of one with books: {name}, {books} ("3 books") */
	removeBooks: string;
	/** the first Remove of one without books: {name} */
	removeNone: string;
	/** the link to their tab of People */
	all: string;
	/** the list when the search finds none */
	noMatch: string;
	/** the list of an empty catalog */
	noneYet: string;
	/** what Search says of one it found: {books} ("4 books") */
	found: string;
	/** their tab's search box */
	search: string;
}

export const CREDIT_KINDS: Record<'author' | 'narrator' | 'publisher', CreditKind> = {
	author: {
		infoKey: 'authors',
		hashKey: 'a',
		one: 'author',
		many: 'authors',
		title: 'Authors',
		list: 'people.html#authors',
		too: 'Writes too',
		page: 'author.html',
		none: 'No books by this author in the catalog.',
		site: ['Personal website', 'https://'],
		texts: {
			editTitle: 'Edit author: {name}',
			save: 'Save author',
			remove: 'Remove author',
			noName: 'Give the author a name.',
			several: '{name} would be read as several authors: a comma, a semicolon, "&" or "and" separates names.',
			joins: 'There is already an author called {name}. Press Save again to join them: every book of either will credit {name}, with what this form has, and what {name} has where this form is empty.',
			removeBooks:
				'This takes {name} off {books}, which stay in the catalog, and removes them. Press Remove author again to do it.',
			removeNone: 'This removes {name}, whom no book credits. Press Remove author again to do it.',
			all: 'All authors',
			noMatch: 'No authors match your search. Try part of a name.',
			noneYet: 'No books yet.',
			found: 'Author, {books}',
			search: 'Search authors…',
		},
		href: authorPageHref,
	},
	narrator: {
		infoKey: 'narrators',
		hashKey: 'n',
		one: 'narrator',
		many: 'narrators',
		title: 'Narrators',
		list: 'people.html#narrators',
		too: 'Narrates too',
		page: 'narrator.html',
		none: 'No books narrated by them in the catalog.',
		site: ['Personal website', 'https://'],
		texts: {
			editTitle: 'Edit narrator: {name}',
			save: 'Save narrator',
			remove: 'Remove narrator',
			noName: 'Give the narrator a name.',
			several: '{name} would be read as several narrators: a comma, a semicolon, "&" or "and" separates names.',
			joins: 'There is already a narrator called {name}. Press Save again to join them: every book of either will credit {name}, with what this form has, and what {name} has where this form is empty.',
			removeBooks:
				"This takes {name} off {books}' editions, which stay in the catalog, and removes them. Press Remove narrator again to do it.",
			removeNone: 'This removes {name}, whom no book credits. Press Remove narrator again to do it.',
			all: 'All narrators',
			noMatch: 'No narrators match your search. Try part of a name.',
			noneYet: "No narrators yet: they come from the books' editions.",
			found: 'Narrator, {books}',
			search: 'Search narrators…',
		},
		href: narratorPageHref,
	},
	publisher: {
		infoKey: 'publishers',
		hashKey: 'p',
		one: 'publisher',
		many: 'publishers',
		title: 'Publishers',
		list: 'people.html#publishers',
		too: 'Publishes too',
		page: 'publisher.html',
		none: 'No books from this publisher in the catalog.',
		site: ['Website', 'https://'],
		texts: {
			editTitle: 'Edit publisher: {name}',
			save: 'Save publisher',
			remove: 'Remove publisher',
			noName: 'Give the publisher a name.',
			several: '{name} would be read as several publishers: a comma or a semicolon separates names.',
			joins: 'There is already a publisher called {name}. Press Save again to join them: every book of either will credit {name}, with what this form has, and what {name} has where this form is empty.',
			removeBooks:
				"This takes {name} off {books}' editions, which stay in the catalog, and removes them. Press Remove publisher again to do it.",
			removeNone: 'This removes {name}, whom no book credits. Press Remove publisher again to do it.',
			all: 'All publishers',
			noMatch: 'No publishers match your search. Try part of a name.',
			noneYet: "No publishers yet: they come from the books' editions.",
			found: 'Publisher, {books}',
			search: 'Search publishers…',
		},
		href: publisherPageHref,
	},
};

/**
 * Someone's photo, with their monogram (Cover.monogram) visible until the image loads.
 * A screen reader passes over the avatar as their name is written beside it.
 * @param cls more classes, for its size ('large' on their page)
 */
export function avatar(name: string, cls: string = '', photo?: string, portrait?: Portrait): HTMLElement {
	const {initials, bg, fg} = Cover.monogram(name);
	const slot = buildElement(
		'span',
		{
			class: ['avatar', cls, !photo && portrait && 'catalogPortrait'].filter(Boolean).join(' '),
			style: `--avatar-bg: ${bg}; --avatar-fg: ${fg}`,
			'aria-hidden': 'true',
		},
		initials,
	);
	const src = photo?.trim() || portrait?.url;
	if (!src || !Text.webHost(src)) return slot;
	const img = buildElement('img', {
		alt: '',
		loading: 'lazy',
		decoding: 'async',
		referrerpolicy: 'no-referrer',
		onload: () => {
			if (Cover.isCover(img.naturalWidth, img.naturalHeight)) slot.classList.add('photoLoaded');
		},
	});
	img.setAttribute('src', src);
	slot.append(img);
	return slot;
}

/** Place the credit beside each use of a catalog portrait, linking to the file and its license. */
export function portraitCredit(portrait: Portrait): HTMLElement {
	const link = (href: string, label: string) =>
		buildElement('a', {href, target: '_blank', rel: 'noopener noreferrer'}, label);
	const {catalog, source, title, attribution, credit, copyright, license, licenseUrl} = portrait;
	return buildElement(
		'small',
		{class: 'portraitCredit'},
		joined(
			[
				link(source, title || ExternalCatalog.name(catalog)),
				...(attribution ? [attribution] : []),
				...(credit ? [credit] : []),
				...(copyright && copyright !== attribution && copyright !== credit ? [copyright] : []),
				...(license ? [licenseUrl ? link(licenseUrl, license) : license] : []),
				...(title && catalog === 'audiobookdb' ? [link('https://audiobookdb.org', 'AudiobookDB')] : []),
			],
			' · ',
		),
	);
}
