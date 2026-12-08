// An author's, a narrator's or a publisher's page (author.html#a=id, narrator.html#n=id, publisher.html#p=id,
// by the id they are stored under; a name there, from a link of before, works too): a header with their monogram,
// their name, the other kinds the same name is (linking to those pages), what you keep about them (CATALOG.authors,
// .narrators, .publishers: a short bio, their own site and other links, and their ids in other catalogs as chips
// that link to their pages there), Edit (the form that edits or removes them) and an author's Edit their books;
// then the books of theirs you have, as covers under their series, worked out from the books. Each page's own script
// (author.ts, narrator.ts, publisher.ts) starts this one with its kind; their lists are People's (people.ts). The page
// loads their record and their books. Loading and saving live in store.ts.
import {Text} from './modules/text.js';
import {Contributor} from './modules/contributor.js';
import {Series} from './modules/series.js';
import {Validator} from './modules/validator.js';
import {
	CATALOG,
	persist,
	startPage,
	afterSaving,
	loadRecords,
	queryCatalog,
	storedContributorId,
	valueFromPageHash,
	idFromAddress,
	editPageHref,
	seriesPageHref,
	creditPageHref,
	setAddress,
} from './store.js';
import {
	showIoStatus,
	byId,
	fieldById,
	spell,
	spellParts,
	plural,
	buildElement,
	fillElement,
	joined,
	scrollBehavior,
} from './dom.js';
import {
	externalFields,
	fillExternalFields,
	readExternalFields,
	linksField,
	webLinks,
	catalogChip,
	showFilledIds,
	idMenu,
} from './id-fields.js';
import {lookupIdFields} from './connections.js';
import {CREDIT_KINDS, avatar, portraitCredit} from './credit-kinds.js';
import {bookTile, byLine, listenedLine, statusTag, totalText} from './book-list.js';
import {ExternalCatalog} from './modules/external-catalog.js';
import type {CreditKind} from './credit-kinds.js';
import type {Book} from './modules/book.js';
import type {Child, FormField} from './dom.js';
import type {EntryInfo} from './modules/book-source.js';
import type {Portrait} from './modules/portrait.js';

let KIND: CreditKind = CREDIT_KINDS.author;
export let SHOWN: string | null = null; // the id of the author, narrator or publisher shown (#a=...); null until the address is read
let EDITING: string | null = null; // the id of whom the form is editing, or null
let EDIT_PORTRAIT: Portrait | undefined;
/** the catalogs whose id field the form shows though it is empty (picked under + Add an id, or typed into) */
const IDS_SHOWN: Set<string> = new Set();
let REMOVING: string | null = null; // whom Remove was pressed for once, which a second press removes
let JOINING: string | null = null; // the name of another one Save was pressed once to rename them to, which a second press joins
/** the other kinds the name shown is too: each kind and the id it is stored under as that */
let ROLES: {kind: CreditKind; id: string}[] = [];

const seriesHref = (name: string) => seriesPageHref(CATALOG.idFor('series', name));
/** @returns what the catalog keeps about the page's kind, by id */
const kept = (): Map<string, Contributor> => CATALOG[KIND.infoKey];
/** the name of the one stored under `id` */
const nameOf: (id: string) => string = id => CATALOG.nameOf(KIND.infoKey, id) ?? '';

/**
 * A bio as paragraphs: a blank line starts a new one, a single line break stays a line break.
 */
function bioParagraphs(bio: string): HTMLParagraphElement[] {
	return bio.split(/\n{2,}/).map(p =>
		buildElement(
			'p',
			{},
			p.split('\n').flatMap((line, i) => (i ? [buildElement('br'), line] : [line])),
		),
	);
}

export function render() {
	homeCreditForm();
	if (SHOWN === null) return;
	document.title = spell('{page} · Audiobook Catalog', {page: nameOf(SHOWN)});
	renderCreditPage(SHOWN);
}

/**
 * The record of the one stored under `id`, and their books.
 */
async function loadCredited(id: string) {
	const credited = await queryCatalog(r => r.allKeys('credits', 'byTitle', r.keyRange.bound([id], [id, []])));
	await loadRecords({
		books: credited.map(key => (key as IDBValidKey[])[1] as string),
		contributors: [id],
	});
}

// Their record and their books.
async function loadShown() {
	if (SHOWN === null) return;
	const id = SHOWN;
	await loadCredited(id);
	// someone no book has got an id from the address alone, which loading the records dropped: they get one again
	const named = valueFromPageHash(location.hash, KIND.hashKey);
	if (CATALOG.nameOf(KIND.infoKey, id) === undefined && named !== null && idFromAddress(KIND.infoKey, named) === null)
		SHOWN = CATALOG.idFor(KIND.infoKey, named);
	await loadRoles();
}

/** The other kinds the name shown is too (ROLES), by the names their index keeps. */
async function loadRoles() {
	const name = SHOWN === null ? '' : nameOf(SHOWN);
	const others = Object.values(CREDIT_KINDS).filter(k => k !== KIND);
	ROLES = name
		? await queryCatalog(async r => {
				const found: {kind: CreditKind; id: string}[] = [];
				for (const kind of others) {
					const [rec] = await r.all('contributors', 'kindName', [kind.one, name]);
					if (rec) found.push({kind, id: rec.id});
				}
				return found;
			})
		: [];
}

/** How many books: "3 books", with the box sets kept beside their titles apart, "3 books + 1 box set". */
function booksText(books: Book[]): string {
	const sets = books.filter(b => b.isCollection()).length;
	const count = books.length - sets;
	return [count || !sets ? plural(count, 'book') : '', sets ? plural(sets, 'box set') : '']
		.filter(Boolean)
		.join(' + ');
}

/**
 * The heading of a series on someone's page: on an author's, how many of it you own (of the released
 * total, with its status); otherwise how many of its books are theirs.
 */
function seriesHeading(s: {name: string; books: Book[]}): HTMLParagraphElement {
	const link = buildElement('a', {href: seriesHref(s.name)}, s.name);
	if (KIND !== CREDIT_KINDS.author)
		return buildElement(
			'p',
			{class: 'series-title'},
			link,
			' ',
			buildElement('span', {class: 'n'}, booksText(s.books)),
		);
	const si = CATALOG.seriesInfo(s.name);
	return buildElement(
		'p',
		{class: 'series-title'},
		link,
		' ',
		buildElement(
			'span',
			{class: 'n'},
			totalText(si)
				? spell('{owned} owned of {total}', {owned: Series.owned(s.books), total: totalText(si)})
				: spell('{owned} owned', {owned: Series.owned(s.books)}),
		),
		si && statusTag(si.status),
	);
}

/**
 * On an author's page, the numbers of a series that none of their books has, up to its released total.
 */
function missingNote(s: {name: string; books: Book[]}): HTMLParagraphElement | false {
	const si = KIND === CREDIT_KINDS.author && CATALOG.seriesInfo(s.name);
	const missing = si && si.missing(s.books);
	return (
		!!missing &&
		missing.length > 0 &&
		buildElement('p', {class: 'series-note'}, spell('missing {numbers}', {numbers: Series.numberList(missing)}))
	);
}

function renderCreditPage(id: string) {
	const name = nameOf(id);
	const info = kept().get(id) || new Contributor(name);
	const {series, titles} = CATALOG.works(KIND.infoKey, name);
	// a box set is counted apart, as its titles are books of their own too
	const all = [...series.flatMap(s => s.books), ...titles];
	const sets = all.filter(b => b.isCollection()).length,
		count = all.length - sets,
		outside = titles.filter(b => !b.isCollection()).length;
	// one whole sentence for each case, as spell() wants
	const counted = !series.length
		? ['{books}', '{books}, and {sets}']
		: !outside
			? ['{books} in {series}', '{books} in {series}, and {sets}']
			: [
					'{books} in {series} and {outside} outside a series',
					'{books} in {series} and {outside} outside a series, and {sets}',
				];
	byId('subtitle').textContent =
		count || sets
			? spell(counted[sets ? 1 : 0], {
					books: plural(count, 'audiobook'),
					series: plural(series.length, 'series', 'series'),
					outside,
					sets: plural(sets, 'box set'),
				})
			: spell(KIND.none);
	byId('pageTitle').textContent = name;
	fillElement(
		byId('personAvatar'),
		avatar(name, 'large', info.photo, info.portrait),
		!info.photo && info.portrait && portraitCredit(info.portrait),
	);
	renderHeader(id, info, count > 0);
	const out: Child[] = [];
	series.forEach(s =>
		out.push(
			buildElement(
				'div',
				{class: 'series-group'},
				seriesHeading(s),
				missingNote(s),
				buildElement(
					'div',
					{class: 'tiles'},
					s.books.map(b => workTile(b)),
				),
			),
		),
	);
	if (titles.length) {
		out.push(
			buildElement(
				'div',
				{class: 'series-group'},
				buildElement(
					'p',
					{class: 'series-title'},
					spell(series.length ? 'Outside a series' : 'Titles'),
					' ',
					buildElement('span', {class: 'n'}, booksText(titles)),
				),
				buildElement(
					'div',
					{class: 'tiles'},
					titles.map(b => workTile(b)),
				),
			),
		);
	}
	fillElement(byId('creditBody'), out);
}

/**
 * A book of theirs as a tile: its cover, its title, who wrote and narrates it, and when you listened to it.
 */
const workTile = (b: Book): HTMLElement => bookTile(b, [byLine(b), listenedLine(b)]);

/**
 * The header's part about them: the other kinds the same name is, linking to those pages ("Narrates too"), their
 * bio, their own site and other links, their ids in other catalogs as chips, and Edit (with an author's Edit their
 * books, when they have some).
 * @param id the id they are stored under
 * @param books whether they have books
 */
function renderHeader(id: string, info: Contributor, books: boolean) {
	const show = (el: string, children: Child[]) => {
		fillElement(byId(el), children);
		byId(el).hidden = !children.length;
	};
	show(
		'personRoles',
		ROLES.map(role =>
			buildElement('a', {class: 'pill', href: creditPageHref(role.kind.infoKey, role.id)}, spell(role.kind.too)),
		),
	);
	const link: (href: string, text: string) => HTMLAnchorElement = (href, text) =>
		buildElement(
			'a',
			{class: 'authorlink', href, target: '_blank', rel: 'noopener'},
			spell('{site} ↗', {site: text}),
		);
	// their own site, then any other link (by its site's name); their pages in other catalogs are chips
	const links = [
		info.url && Text.webHost(info.url.trim()) && link(info.url, spell('Website')),
		...webLinks(info.links),
	].filter(x => !!x);
	const chips = Object.entries(ExternalCatalog.order(info.external) || {}).map(([key, value]) =>
		catalogChip(key, KIND.one, value),
	);
	show(
		'personBio',
		info.bio
			? bioParagraphs(info.bio)
			: !links.length && !chips.length
				? [buildElement('p', {class: 'hint'}, spell('No bio or links yet: add them with Edit.'))]
				: [],
	);
	show('personLinks', links.length ? joined(links, ' ') : []);
	show('personCatalogs', chips);
	byId('creditEditBtn').hidden = false;
	const edit = byId('creditBooksEdit');
	edit.hidden = !(KIND === CREDIT_KINDS.author && books);
	edit.setAttribute('href', editPageHref(id, 'author'));
}

// ------------------------------------------------------------------ the form
function formPortrait(): Portrait | undefined {
	return EDIT_PORTRAIT?.url === fieldById('cf_photo').value.trim() ? EDIT_PORTRAIT : undefined;
}

function showFormPortrait() {
	const portrait = formPortrait();
	fillElement(byId('cf_photoCredit'), portrait && portraitCredit(portrait));
}

/**
 * Edits what CATALOG.authors (or .narrators, .publishers) keeps about someone; like every edit, it is kept
 * in this browser (see persist in store.ts). Remove takes them off their books and removes them.
 * @param id the id they are stored under
 */
function openCreditForm(id: string) {
	const name = nameOf(id);
	const info = kept().get(id) || new Contributor(name);
	EDITING = id;
	REMOVING = null;
	JOINING = null;
	byId('creditFormTitle').textContent = spell(KIND.texts.editTitle, {name});
	fieldById('cf_name').value = name;
	fieldById('cf_bio').value = info.bio || '';
	fieldById('cf_url').value = info.url || '';
	EDIT_PORTRAIT = info.photo ? undefined : info.portrait;
	fieldById('cf_photo').value = info.photo || EDIT_PORTRAIT?.url || '';
	showFormPortrait();
	fillExternalFields('cf_ext_', KIND.one, info.external);
	IDS_SHOWN.clear();
	showFilledIds('cf_ext_', KIND.one, IDS_SHOWN);
	fieldById('cf_links').value = info.links.join('\n');
	byId('creditFormError').textContent = '';
	fillElement(byId('cf_fill'));
	byId('creditSaveBtn').textContent = spell(KIND.texts.save);
	byId('creditRemoveBtn').textContent = spell(KIND.texts.remove);
	const form = byId('creditForm');
	form.classList.add('open');
	form.scrollIntoView({behavior: scrollBehavior(), block: 'center'});
}

function closeCreditForm() {
	EDITING = null;
	EDIT_PORTRAIT = undefined;
	REMOVING = null;
	JOINING = null;
	const form = byId('creditForm') as HTMLFormElement;
	form.classList.remove('open');
	form.reset();
	byId('creditFormError').textContent = '';
	fillElement(byId('cf_fill'));
}

/**
 * Fill in from other catalogs: asks the catalogs a page may read about the one the form edits (entry-fill.ts,
 * loaded only now) and lists under the form what they have that it lacks, to tick. Asking changes nothing; Add
 * puts the ticked values in the form's empty fields, and only Save keeps them.
 */
export async function fillCredit(): Promise<void> {
	const id = EDITING;
	if (id === null) return;
	const name = nameOf(id);
	const had = kept().get(id);
	// what the form holds now: a field that can't be read counts as empty, and Save says what is wrong with it
	const current = (): EntryInfo => ({
		bio: fieldById('cf_bio').value.trim() || undefined,
		url: fieldById('cf_url').value.trim() || undefined,
		photo: fieldById('cf_photo').value.trim() || undefined,
		external: readExternalFields('cf_ext_', KIND.one, had ? had.external : {}).ids,
		links: Text.parseLinks(fieldById('cf_links').value),
	});
	const {series, titles} = CATALOG.works(KIND.infoKey, name);
	const {fillEntry, addedText} = await import('./entry-fill.js');
	await fillEntry({
		kind: KIND.one,
		name,
		current,
		books: [...series.flatMap(s => s.books), ...titles],
		box: byId('cf_fill'),
		still: () => EDITING === id,
		onAdd: (info, added) => {
			fieldById('cf_bio').value = info.bio || '';
			fieldById('cf_url').value = info.url || '';
			if (info.portrait) {
				EDIT_PORTRAIT = info.portrait;
				fieldById('cf_photo').value = info.portrait.url;
				showFormPortrait();
			}
			fillExternalFields('cf_ext_', KIND.one, info.external);
			showFilledIds('cf_ext_', KIND.one, IDS_SHOWN);
			fieldById('cf_links').value = info.links.join('\n');
			showIoStatus(addedText(added));
		},
	});
}

// The form belongs to the page shown; another page closes it.
function homeCreditForm() {
	if (EDITING !== null && EDITING !== SHOWN) closeCreditForm();
}

const showFormError = (text: string) => {
	byId('creditFormError').textContent = text;
};

/**
 * Save the form: what is kept about them, and their name, which a rename changes on every book that credits
 * them. Renaming them to someone the catalog has already takes a second Save, and joins the two: every
 * book credits the one name, and what this form has wins over what the other has, which fills in the rest.
 */
async function saveCreditForm() {
	const id = EDITING;
	if (id === null) return;
	// an address that holds a name is looked up on its catalog for the id first, unless the form is closed or moved meanwhile
	const lookup = lookupIdFields('cf_ext_', KIND.one);
	const looked = lookup ? await lookup : {error: '', note: ''};
	if (EDITING !== id) return;
	// they may have been renamed in another tab meanwhile, so their name is read now
	const name = nameOf(id);
	if (looked.error) return showFormError(looked.error);
	const newName = Text.tidy(fieldById('cf_name').value);
	if (!newName) return showFormError(spell(KIND.texts.noName));
	// the Edit page reads names as a list: a publisher's parted by commas alone, as "&" is part of many a name
	const publisher = KIND === CREDIT_KINDS.publisher;
	if ((publisher ? Text.splitPublishers : Text.splitNames)(newName).join('\n') !== newName) {
		return showFormError(spell(KIND.texts.several, {name: newName}));
	}
	const renamed = newName !== name;
	const had = kept().get(id);
	const external = readExternalFields('cf_ext_', KIND.one, had ? had.external : {});
	if (external.bad.length)
		return showFormError(spell('Not an id or address there: {bad}.', {bad: external.bad.join('; ')}));
	const portrait = formPortrait();
	const entry = Contributor.tidy(newName, {
		bio: fieldById('cf_bio').value,
		url: fieldById('cf_url').value,
		photo: portrait ? undefined : fieldById('cf_photo').value,
		portrait,
		ext: external.ids,
		links: Text.parseLinks(fieldById('cf_links').value),
	});
	// the same rules as Check, applied to this entry alone (under the name their books have now); an id in
	// a catalog this app doesn't know is only a warning there, but here it is most likely a mistake
	if (entry) {
		const {errors, warnings} = Validator.validateContributors(KIND.infoKey, {[name]: entry.toJSON()});
		const problems = [...errors, ...warnings]
			.map(Validator.unlabeled)
			.filter(p => p.template !== Validator.PAGE_ON_CATALOG);
		if (problems.length) return showFormError(spell(Text.joinPhrases(problems)));
	}
	// the one the new name is, with their books, which join these
	if (renamed) {
		const named = await queryCatalog(r => r.all('contributors', 'kindName', [KIND.one, newName]));
		for (const rec of named) await loadCredited(rec.id);
		if (EDITING !== id) return;
	}
	const joins = renamed ? CATALOG.nameIds[KIND.infoKey].get(newName) : undefined;
	// joining another is easy to do by mistake, so the first Save says so
	if (joins !== undefined && JOINING !== newName) {
		JOINING = newName;
		return showFormError(spell(KIND.texts.joins, {name: newName}));
	}
	const other = joins === undefined ? undefined : kept().get(joins);
	// renamed on their books, keeping the id they are stored under (or taking the id of the one they join)
	const count = renamed ? CATALOG.renameEntry(KIND.infoKey, name, newName) : 0;
	const newId = CATALOG.idFor(KIND.infoKey, newName);
	const info = other
		? Contributor.tidy(newName, {
				bio: entry?.bio || other.bio,
				url: entry?.url || other.url,
				photo: entry?.photo || (entry?.portrait ? undefined : other.photo),
				portrait: entry?.portrait || (entry?.photo || other.photo ? undefined : other.portrait),
				ext: {...other.external, ...entry?.external},
				links: [...new Set([...other.links, ...(entry?.links || [])])],
			})
		: entry;
	if (info) kept().set(newId, info);
	else kept().delete(newId);
	closeCreditForm();
	// the page shows them under their new name, and its address names them by id (an old link may have named them)
	if (renamed) {
		SHOWN = newId;
		setAddress('replace', KIND.href(newName));
	}
	render();
	persist();
	// the other kinds the new name is
	if (renamed)
		void afterSaving(async () => {
			await loadRoles();
			if (SHOWN === newId) render();
		});
	const saved = renamed
		? spell('Renamed {name} to {newName} on {books}.', {name, newName, books: plural(count, 'book')})
		: spell('Saved {name}.', {name: newName});
	showIoStatus(looked.note ? spell('{saved} {note}', {saved, note: looked.note}) : saved);
}

/**
 * Remove: the first press says what it does, the second takes them off their books (the editions they
 * read or publish) and removes them. The page loaded every book that credits them.
 */
function removeCredit() {
	const id = EDITING;
	if (id === null) return;
	const name = nameOf(id);
	const problem = CATALOG.removeProblem(KIND.infoKey, id);
	if (problem) {
		byId('creditFormError').textContent = spell(problem);
		return;
	}
	const count = CATALOG.booksOf(KIND.infoKey, id).length;
	if (REMOVING !== id) {
		REMOVING = id;
		byId('creditFormError').textContent = count
			? spell(KIND.texts.removeBooks, {name, books: plural(count, 'book')})
			: spell(KIND.texts.removeNone, {name});
		return;
	}
	CATALOG.removeEntry(KIND.infoKey, id);
	closeCreditForm();
	persist();
	// their page is gone: it says so, with the way back to the list
	byId('subtitle').textContent = '';
	fillElement(byId('personAvatar'), avatar(name, 'large'));
	for (const el of ['personRoles', 'personBio', 'personLinks', 'personCatalogs', 'creditEditBtn', 'creditBooksEdit'])
		byId(el).hidden = true;
	fillElement(
		byId('creditBody'),
		buildElement(
			'p',
			{class: 'empty'},
			spellParts('{name} was removed. {all}', {
				name,
				all: buildElement('a', {href: KIND.list}, spell(KIND.texts.all)),
			}),
		),
	);
	showIoStatus(
		count
			? spell('Removed {name} from {books}.', {name, books: plural(count, 'book')})
			: spell('Removed {name}.', {name}),
	);
}

// ------------------------------------------------------------------ the address
// author.html#a=id is an author's page (likewise #n= and #p=); links between them change only the address,
// so Back and Forward step through them. Without one the page goes to the list.
/**
 * The id of the one the address names (by their id, or their name, as stored), or null when it names no
 * one. A name the catalog doesn't have gets an id too, so their page says so (and saving the form adds them).
 */
async function shownInAddress(): Promise<string | null> {
	const value = valueFromPageHash(location.hash, KIND.hashKey);
	if (value === null) return null;
	const stored = await storedContributorId(KIND.one, value);
	return stored ?? idFromAddress(KIND.infoKey, value) ?? CATALOG.idFor(KIND.infoKey, value);
}

/**
 * Show what the address names, once what it needs is loaded; an address naming no one goes to the list.
 */
export function showAddress(): Promise<void> {
	return afterSaving(async () => {
		const id = await shownInAddress();
		if (id === null) {
			location.replace(KIND.list);
			return;
		}
		if (id === SHOWN && byId('creditBody').hasChildNodes()) return;
		const moved = id !== SHOWN;
		SHOWN = id;
		await loadShown();
		render();
		if (moved && typeof scrollTo === 'function') scrollTo(0, 0);
	});
}

// After a save took in what another tab changed: read them again; when the other tab removed them, go to the list.
function refreshShown() {
	return afterSaving(async () => {
		await loadShown();
		if (SHOWN !== null && CATALOG.nameOf(KIND.infoKey, SHOWN) === undefined) {
			location.replace(KIND.list);
			return;
		}
		render();
	});
}

/**
 * Start an author's, a narrator's or a publisher's page.
 */
export function startCreditPage(kind: 'author' | 'narrator' | 'publisher'): Promise<void> {
	KIND = CREDIT_KINDS[kind];
	if (valueFromPageHash(location.hash, KIND.hashKey) === null) {
		location.replace(KIND.list);
		return Promise.resolve();
	}
	byId('cf_url_label').textContent = spell(KIND.site[0]);
	byId('cf_url').setAttribute('placeholder', KIND.site[1]);
	// only the catalogs they have an id in show a field, and + Add an id the others', as on the Edit page
	fillElement(byId('cf_ext'), externalFields('cf_ext_', KIND.one, [], {marks: true}));
	fillElement(byId('cf_extMore'), idMenu('cf_ext_', KIND.one, IDS_SHOWN, byId('cf_ext')));
	// an address left in another catalog's field moves to that one's, which then shows
	byId('cf_ext').addEventListener('focusout', () => showFilledIds('cf_ext_', KIND.one, IDS_SHOWN));
	fillElement(
		byId('cf_linksBox'),
		linksField('cf_links', KIND.one, group => document.getElementById('cf_ext_' + group) as FormField | null, {
			label: spell('Other links, one per line'),
			onMoved: () => showFilledIds('cf_ext_', KIND.one, IDS_SHOWN),
		}),
	);
	byId('creditForm').addEventListener('submit', e => {
		e.preventDefault();
		return saveCreditForm();
	});
	byId('creditEditBtn').addEventListener('click', () => {
		if (SHOWN !== null) openCreditForm(SHOWN);
	});
	byId('creditRemoveBtn').addEventListener('click', removeCredit);
	byId('creditFillBtn').addEventListener('click', () => void fillCredit());
	byId('cf_photo').addEventListener('input', showFormPortrait);
	byId('cancelCredit').addEventListener('click', closeCreditForm);
	addEventListener('hashchange', showAddress);
	addEventListener('popstate', showAddress);
	return startPage(
		async () => {
			SHOWN = await shownInAddress();
			await loadShown();
			render();
		},
		{refresh: refreshShown, canRefresh: () => EDITING === null},
	);
}
