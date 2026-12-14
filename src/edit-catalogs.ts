// The external catalogs on the Edit series page (edit.ts loads this with import(), as only this needs the
// catalogs' connectors): which catalogs a series' or an author's books are compared with (every one set up,
// but those unticked for the next run, remembered in this browser), running their comparisons in turn, what
// the page takes from them (BookReview), and the part of their plans ticked to send (your books put on your
// shelves there, and their reads), sent once Save has kept the catalog. Comparing only reads the catalogs, and
// sending only adds to them.
import {Text} from './modules/text.js';
import {Comparison} from './modules/comparison.js';
import {Merger} from './modules/merger.js';
import {BookReview} from './modules/book-review.js';
import {CatalogConnectors} from './modules/catalog-connectors.js';
import {CATALOG, showCatalogJob, type CatalogJob} from './store.js';
import {spell, plural} from './dom.js';
import {savedKey, savedServer, catalogClient} from './connections.js';
import {Book} from './modules/book.js';
import type {Catalog} from './modules/catalog.js';
import type {MergeReport} from './modules/merger.js';
import type {ShelfSync, ShelfComparison, ShelfPart, EditionFix, SyncPlan, PlanGroup} from './modules/shelf-sync.js';
import type {Phrase} from './modules/text.js';
import type {CatalogEntry, ReviewResult} from './modules/book-review.js';
import type {CatalogClient} from './modules/catalog-client.js';

type SyncClass = typeof ShelfSync;

/** localStorage: the catalogs (by their client's CATALOG) left out of the Edit page's next run. */
export const SKIP_STORAGE_KEY = 'audiobook-catalog-edit-skip';

/** A catalog the page can compare with: its key, its name, and what keeps it from being asked ('' for nothing). */
export type CatalogChoice = {catalog: string; label: string; cantAsk: string; skipped: boolean};

/** The catalogs left out of the next run, as remembered in this browser. */
export function skipped(): Set<string> {
	try {
		const list: unknown = JSON.parse(localStorage.getItem(SKIP_STORAGE_KEY) || '[]');
		return new Set(Array.isArray(list) ? list.filter(x => typeof x === 'string') : []);
	} catch {
		return new Set();
	}
}

/** Remember whether `catalog` is asked on the next run. */
export function setSkipped(catalog: string, skip: boolean) {
	const now = skipped();
	if (skip) now.add(catalog);
	else now.delete(catalog);
	try {
		localStorage.setItem(SKIP_STORAGE_KEY, JSON.stringify([...now].sort()));
	} catch {
		/* asked again next time */
	}
}

/** What keeps a catalog from being asked now ('' when nothing does): no server saved, or no key where it needs one. */
function cantAsk(Sync: SyncClass): string {
	const Client = Sync.CLIENT;
	if (Client.VIA_PROXY && !savedServer()) return spell("needs your server's catalog proxy (on Import & sync)");
	if (Client.KEY_NEEDED && !savedKey(Client))
		return spell('needs your {catalog} {key} (on Import & sync)', {
			catalog: Client.LABEL,
			key: spell(Client.KEY_NAME),
		});
	return '';
}

/** The catalogs that compare a series' or an author's books. */
function syncsFor(kind: 'series' | 'author'): SyncClass[] {
	return CatalogConnectors.SYNCS.filter(Sync => Sync.PARTS.includes(kind));
}

/** The catalogs the page offers for `kind`, each with whether it can be asked and is left out. */
export function catalogChoices(kind: 'series' | 'author'): CatalogChoice[] {
	const skip = skipped();
	return syncsFor(kind).map(Sync => ({
		catalog: Sync.CLIENT.CATALOG,
		label: Sync.CLIENT.LABEL,
		cantAsk: cantAsk(Sync),
		skipped: skip.has(Sync.CLIENT.CATALOG),
	}));
}

/** The clients used for both the book comparison and the series lookup within one Ask. */
export function catalogReaders(kind: 'series' | 'author', choices: CatalogChoice[]): Map<string, CatalogClient> {
	const clients = new Map<string, CatalogClient>();
	for (const Sync of syncsFor(kind)) {
		const choice = choices.find(c => c.catalog === Sync.CLIENT.CATALOG);
		if (choice && !choice.skipped && !choice.cantAsk) {
			const client = catalogClient(Sync.CLIENT);
			if (kind === 'series') client.readCache = new Map();
			clients.set(choice.catalog, client);
		}
	}
	return clients;
}

/** A catalog compared: its sync (which takes the ids it found) and its comparison. */
type Compared = {sync: ShelfSync; result: ShelfComparison};

/** An entry of a catalog's plan the page offers to send: its group, its place there (`at`) and its line. */
export type SendOffer = {group: PlanGroup; at: number; line: string};
/** What the page offers to send to one catalog (by its place in `sources`): its plan and each entry's line. */
export type SendOffers = {source: number; plan: SyncPlan; reads: boolean; offers: SendOffer[]};
/** The entries ticked to send, by catalog (its place in `sources`): each `<group>-<at>`. */
export type SendPicks = Map<number, Set<string>>;
/** What sending did: each catalog's summary, and what didn't go through, spelled. */
export type SendOutcome = {done: string[]; problems: string[]};

/** Whether the page is sending to a catalog now, so leaving the page is asked about first. */
let SENDING = false;
// Leaving the page stops sending: the browser asks first. (Nothing is lost by stopping early: what is already
// there is not added twice when it is sent again.)
addEventListener('beforeunload', e => {
	if (SENDING) {
		e.preventDefault();
		e.returnValue = '';
	}
});

/** The catalogs compared with a series' or an author's books, and what the page takes from them. */
export class CatalogRun {
	/** each catalog compared, in the order asked */
	sources: Compared[];
	/** each catalog's name, by its place in `sources` */
	labels: string[];
	/** each catalog's key in ExternalCatalog, by its place in `sources` */
	keys: string[];
	/** what was read, and what couldn't be, one line each */
	notes: string[];
	review: ReviewResult;
	/** the series or author compared */
	part: ShelfPart;

	constructor(catalog: Catalog, sources: Compared[], notes: string[], ids: string[], part: ShelfPart) {
		this.sources = sources;
		this.part = part;
		this.labels = sources.map(s => s.sync.label);
		this.keys = sources.map(s => s.sync.kind.CLIENT.CATALOG);
		this.notes = notes;
		this.review = BookReview.compare(
			catalog,
			sources.map(({sync, result}) => ({label: sync.label, catalog: sync.kind.CLIENT.CATALOG, result})),
			ids,
		);
	}

	/** A source book's credits as they appear in this catalog. */
	resolveCredits(book: Book): Book {
		const copy = book.clone();
		Merger.creditResolver(CATALOG)(copy);
		return copy;
	}

	/**
	 * `book` with a catalog's book taken in (its ids, dates listened and edition details, and its edition with
	 * `withEdition`), and the ids that catalog found for it; null when it is another book.
	 */
	take(book: Book, entry: CatalogEntry, withEdition: boolean): Book | null {
		const {sync, result} = this.sources[entry.source];
		const taken = BookReview.take(book, entry.theirs, CATALOG.exclusions, result.opts, withEdition);
		if (!taken) return null;
		return BookReview.withIds(taken, (books, found) => sync.kind.addIds(books, found), result.found) || taken;
	}

	/** `book` with the ids (and covers) a catalog found for it; null when it found nothing new. */
	idsFor(book: Book, source: number): Book | null {
		const {sync, result} = this.sources[source];
		return BookReview.withIds(book, (books, found) => sync.kind.addIds(books, found), result.found);
	}

	/** The books with the ids found during comparison, for finding their series in the same catalogs. */
	lookupBooks(books: Book[]): Book[] {
		const copies = books.map(b => b.clone());
		for (const {sync, result} of this.sources) sync.kind.addIds(copies, result.found);
		return books.map((book, i) => Object.assign(book.clone(), {external: copies[i].external}));
	}

	/**
	 * Add to the catalog the new book `fresh` (its place in the review's) as `source` has it, or as `book` (that
	 * book changed on the page).
	 */
	addFresh(fresh: number, source: number, book?: Book): MergeReport | null {
		const from = this.review.fresh[fresh] && this.review.fresh[fresh].from.find(f => f.source === source);
		if (!from) return null;
		const {result} = this.sources[source];
		const theirs = result.incoming[from.at];
		if (!book) return Merger.into(CATALOG, [theirs], result.opts);
		// whether it may be added, and with its editions, is the catalog's book's to say (the options know it by
		// itself), not the copy's
		const {addable, withEditions, ...opts} = result.opts || {};
		return Merger.into(CATALOG, [book], {
			...opts,
			completed: undefined, // The edited draft supplies its own listening status.
			...(addable ? {addable: () => addable(theirs)} : {}),
			...(withEditions ? {withEditions: () => withEditions(theirs)} : {}),
		});
	}

	/**
	 * The missing book `missing` (its place in the review's) as `source` has it, read from that catalog when
	 * the comparison didn't (only now that it is to be added); null when the catalog doesn't have it after all.
	 */
	async missingBook(missing: number, source: number): Promise<Book | null> {
		const from = this.review.missing[missing] && this.review.missing[missing].from.find(f => f.source === source);
		if (!from) return null;
		const {sync, result} = this.sources[source];
		const book = await sync.missingBook(result.missing[from.at], this.part);
		return book && this.resolveCredits(book);
	}

	/** Add a missing book (as missingBook() gave it) to the catalog, as an import would. */
	addMissing(book: Book): MergeReport {
		return Merger.into(CATALOG, [book], {});
	}

	/**
	 * `book` with an edition put right as a catalog's `fix` offers (ShelfSync.fixEdition): the values it has of that
	 * catalog's print book or ebook taken out, and with `fill` the audiobook edition there filled in; null when that
	 * changes nothing (it was put right already).
	 */
	fixEdition(book: Book, source: number, fix: EditionFix, fill: boolean): Book | null {
		const copy = book.clone();
		const audio =
			fill && fix.audio ? this.resolveCredits(new Book({editions: [fix.audio]})).editions[0] : fix.audio;
		return this.sources[source].sync.kind.fixEdition([copy], {...fix, audio}, {remove: true, fill}).length
			? copy
			: null;
	}

	/**
	 * What each catalog's plan offers to send for these books: those to put on your shelf there (with their dates
	 * listened where it takes them) and the dates listened to add to books already there. Catalogs with nothing
	 * to send (or no plan, without a key) are left out.
	 */
	sendOffers(): SendOffers[] {
		const out: SendOffers[] = [];
		for (const [source, {sync, result}] of this.sources.entries()) {
			const plan = result.plan;
			if (!plan || !(plan.add.length || plan.reads.length)) continue;
			const reads = sync.kind.SENDS_READS;
			const books = (books: Book[]) => books.map(Comparison.bookLine).join('; ');
			const offers: SendOffer[] = [
				...plan.add.map((entry, at) => ({
					group: 'add' as const,
					at,
					line:
						reads && entry.dates && entry.dates.length
							? spell('Put {books} on your {shelf} shelf, listened {dates}', {
									books: books(entry.books),
									shelf: plan.name,
									dates: entry.dates.join(', '),
								})
							: spell('Put {books} on your {shelf} shelf', {books: books(entry.books), shelf: plan.name}),
				})),
				...plan.reads.map((entry, at) => ({
					group: 'reads' as const,
					at,
					line: spell('Add the dates listened {dates} to {books}', {
						books: books(entry.books),
						dates: (entry.dates || []).join(', '),
					}),
				})),
			];
			out.push({source, plan, reads, offers});
		}
		return out;
	}

	/**
	 * Send the entries ticked (`picks`) to their catalogs in turn, with the run shown in the banner on top. A
	 * catalog that stops answering stops only its own part.
	 */
	async send(picks: SendPicks): Promise<SendOutcome> {
		const done: string[] = [],
			problems: string[] = [];
		const started = Date.now();
		SENDING = true;
		try {
			for (const [source, {sync, result}] of this.sources.entries()) {
				const keys = picks.get(source),
					plan = result.plan;
				if (!plan || !keys || !keys.size) continue;
				const picked: SyncPlan = {
					...plan,
					add: plan.add.filter((_, at) => keys.has(`add-${at}`)),
					reads: plan.reads.filter((_, at) => keys.has(`reads-${at}`)),
					otherShelf: [],
					unknown: [],
					inexact: [],
				};
				if (!picked.add.length && !picked.reads.length) continue;
				const job: CatalogJob = {catalog: sync.label, mode: 'send', dryRun: false, running: true, elapsed: 0};
				showCatalogJob(job);
				const lines: Phrase[] = [];
				const failed: Phrase[] = [];
				try {
					await sync.push(
						picked,
						line => lines.push(line),
						line => failed.push(line),
						(text, at, total) => {
							Object.assign(job, {step: text, done: at, total, elapsed: Date.now() - started});
							showCatalogJob(job);
						},
					);
				} catch (e) {
					failed.push(Text.phrase('{error}', {error: Text.errorPhrase(e)}));
				}
				// push() says what it did first, then each book that didn't go through ("    ! ...")
				const [summary, ...rest] = lines;
				if (summary) done.push(spell(summary));
				for (const line of [...rest, ...failed])
					problems.push(
						spell('{catalog}: {problem}', {
							catalog: sync.label,
							problem: spell(line).replace(/^\s*!\s*/, ''),
						}),
					);
			}
		} finally {
			SENDING = false;
			showCatalogJob(null);
		}
		return {done, problems};
	}

	/** Keep the ids a catalog found for the series and people, where they have none; how many gained one. */
	keepInfoIds(source: number): number {
		const {sync, result} = this.sources[source];
		return sync.kind.setInfoIds(CATALOG, result.infoIds);
	}
}

/**
 * Compare the books of a series or an author (`name`, with `ids` the books shown) with every catalog that can
 * be asked and isn't left out, in turn, with the run shown in the banner on top; with `only` (one book's Edit
 * page), only the books shown are compared and read from the catalogs, not the rest of their series or author's.
 * The comparison uses the whole catalog with the page's drafts applied (matches can be outside the series).
 */
export async function runCatalogs(
	catalog: Catalog,
	part: ShelfPart,
	ids: string[],
	choices: CatalogChoice[],
	clients: Map<string, CatalogClient>,
): Promise<CatalogRun> {
	const {kind, name, books} = part;
	const notes = choices.flatMap(c =>
		c.cantAsk ? [spell('{catalog}: not asked, as it {why}.', {catalog: c.label, why: c.cantAsk})] : [],
	);
	const sources: Compared[] = [];
	const started = Date.now();
	for (const Sync of syncsFor(kind)) {
		const Client = Sync.CLIENT;
		const client = clients.get(Client.CATALOG);
		if (!client) continue;
		const job: CatalogJob = {catalog: Client.LABEL, mode: 'compare', dryRun: true, running: true, elapsed: 0};
		showCatalogJob(job);
		const sync = new (Sync as new (client: CatalogClient) => ShelfSync)(client);
		const asking: ShelfPart = {...Sync.part(catalog, kind, name), ...(books ? {books} : {})};
		try {
			const result = await sync.compare(
				catalog,
				(text, done, total) => {
					Object.assign(job, {step: text, done, total, elapsed: Date.now() - started});
					showCatalogJob(job);
				},
				asking,
			);
			sources.push({sync, result});
			notes.push(
				spell('{catalog}: {books} read.', {
					catalog: Client.LABEL,
					books: plural(result.incoming.length, 'book'),
				}),
			);
		} catch (e) {
			notes.push(
				spell("{catalog}: couldn't compare: {error}", {catalog: Client.LABEL, error: Text.errorPhrase(e)}),
			);
		}
	}
	showCatalogJob(null);
	return new CatalogRun(catalog, sources, notes, ids, part);
}
