// Your Hardcover shelves beside the catalog, and putting books and reads on them: Hardcover allows browser
// requests (its API answers with open CORS headers), so the page asks it. It is only ever reached through a
// HardcoverClient, and the catalog is never changed here. The reading of answers and the planning are static,
// so the tests run them offline.
import {Cover} from './cover.js';
import {Text, PhraseError} from './text.js';
import {Isbn} from './isbn.js';
import {Edition} from './edition.js';
import {Book} from './book.js';
import {HardcoverClient} from './hardcover-client.js';
import {ShelfSync} from './shelf-sync.js';
import {ExternalCatalog} from './external-catalog.js';
import {Comparison} from './comparison.js';
import type {Unchecked, Phrase, PhraseValue} from './text.js';
import type {HardcoverLookups, HardcoverFound, HardcoverHit} from './hardcover-client.js';
import type {Step} from './catalog-client.js';
import type {
	ShelfPart,
	PlanEntry,
	Sent,
	PlanGroup,
	InfoId,
	NotAudio,
	ShelfComparison,
	ListeningChange,
} from './shelf-sync.js';
import type {Catalog} from './catalog.js';
import type {MergeOptions} from './merger.js';

/** What an export to Hardcover would do (HardcoverSync.planExport()). */
export interface HardcoverPlan {
	name: string;
	add: {book: number; edition: number | null; dates: string[]; books: Book[]}[];
	reads: {userBook: number; edition: number | null; dates: string[]; books: Book[]}[];
	otherShelf: [Book, string][];
	unknown: Book[];
	inexact: [Book, string][];
}
/** Your Hardcover shelves beside the catalog (HardcoverSync.compare()). */
export interface HardcoverComparison extends ShelfComparison {
	/** how many of your Hardcover books are on other shelves */
	otherShelves: number;
	/** the Hardcover ids of your editions' ids (addIds() gives them) */
	found: HardcoverFound;
	/** none: Hardcover's series and people ids are found in their forms */
	infoIds: InfoId[];
	/** what putting your books on Hardcover would do */
	plan: HardcoverPlan;
	/** none */
	missing: never[];
}
/**
 * Your Read shelf as books (HardcoverSync.read()), and those read as a print book or an ebook (`notAudio`).
 */
export type HardcoverShelf = {
	books: Book[];
	audio: Set<Book>;
	otherShelves: number;
	warnings: Phrase[];
	notAudio: NotAudio[];
};

const READ = HardcoverClient.READ;

/** Compares the catalog with your Hardcover shelves, and puts books and dates listened on them. */
export class HardcoverSync extends ShelfSync {
	static CLIENT = HardcoverClient;
	static SENDS_READS = true;
	static UPDATES_LISTENING = true;
	// a request Hardcover refuses (the token, its rate limit) refuses the next one too
	static STOP_AFTER = 1;
	static PANEL_NOTE =
		"Shows the books on your Hardcover <em>Read</em> shelf beside this catalog's, to pick what to take from Hardcover, " +
		"and which of your books (with their dates listened) to put on your Read shelf there. A series' or an author's books are compared on their Edit page. " +
		'Nothing on Hardcover is changed or removed.';
	static NOT_FOUND =
		'No ASIN, ISBN or Goodreads id Hardcover knows: give the book a "Hardcover <edition id>" in its edit form.';

	// The client is its own catalog's, with what that catalog asks.
	declare client: HardcoverClient;

	constructor(client: HardcoverClient) {
		super(client);
		this.client = client;
	}

	/**
	 * Your Hardcover shelves beside `catalog` (not changed): the books on your Read shelf compared with
	 * the catalog's as an import would take them (an audiobook edition read is a book that may be added; any
	 * other only fills in a book you have), and what putting your books on Hardcover would do, planned on
	 * the catalog with all of them imported and the Hardcover ids of your editions found. With `part` (a
	 * series or an author, with its Hardcover id when you gave it one), only its books on either side are
	 * compared and planned, and only they are read from Hardcover: the shelf entries of books of that series
	 * or author there, and of the Hardcover books your books of it are. Only reads Hardcover;
	 * `step(text, done, total)` hears how far it has got.
	 */
	async compare(catalog: Catalog, step: Step, part?: ShelfPart): Promise<HardcoverComparison> {
		if (part) return this.comparePart(catalog, step, part);
		const client = this.client;
		step(Text.phrase('Reading your Hardcover shelves'));
		const shelf = await client.shelf(step);
		const {result, opts} = await this.readShelfBooks(shelf, step);
		const incoming = result.books;
		const comparison = Comparison.compare(catalog, incoming, opts);
		const books = comparison.merged.books;
		const ids = await client.find(HardcoverSync.lookups(books), step);
		const idsFound = HardcoverSync.addIds(books, ids);
		const {plan, notAudio} = await this.planFor(books, shelf, step, ids);
		await this.editionFixes(notAudio, ids, step);
		return {
			comparison,
			incoming,
			opts,
			warnings: result.warnings,
			otherShelves: result.otherShelves,
			found: ids,
			idsFound,
			infoIds: [],
			plan,
			missing: [],
			notAudio: [...notAudio, ...result.notAudio],
		};
	}

	/**
	 * compare() for a series' or an author's books only. Your books of it are found on Hardcover first, so
	 * their shelf entries are read even where Hardcover files them under another series or author; the
	 * series or author is known there by its id (Hardcover lets no name be matched loosely): the one you gave
	 * it, those named exactly so, and those of your books of it on Hardcover whose name is the same (spelled
	 * any way Comparison.scope takes as the same).
	 */
	async comparePart(catalog: Catalog, step: Step, part: ShelfPart): Promise<HardcoverComparison> {
		const client = this.client;
		const scope = Comparison.scope(part.kind, part.name);
		const yours = ShelfSync.partScope(part);
		const mine = catalog.books.filter(yours).map(b => b.clone());
		const ids = await client.find(HardcoverSync.lookups(mine), step);
		HardcoverSync.addIds(mine, ids);
		const theirs = [
			...new Set(
				mine
					.map(b => b.idOn('hardcover'))
					.filter(id => id && HardcoverClient.ID.test(id))
					.map(Number),
			),
		];
		const series = part.kind === 'series';
		// for some books only (one book's Edit page), only their own shelf entries are read
		let partIds: number[] = [];
		if (!part.books) {
			step(
				Text.phrase(
					series ? 'Finding the series {name} on Hardcover' : 'Finding the author {name} on Hardcover',
					{name: part.name},
				),
			);
			partIds = await this.partIds(part, theirs, step);
		}
		step(
			part.books
				? Text.phrase('Reading your Hardcover shelves: your books')
				: Text.phrase(
						series
							? 'Reading your Hardcover shelves: the series {name}'
							: 'Reading your Hardcover shelves: the books by {name}',
						{name: part.name},
					),
		);
		const shelf = [];
		const seen = new Set();
		for (const ub of [
			...(partIds.length ? await client.shelfOf(part.kind, partIds, step) : []),
			...(await client.shelfOfBooks(theirs, step)),
		]) {
			if (Text.isObject(ub) && !seen.has(ub.id)) {
				seen.add(ub.id);
				shelf.push(ub);
			}
		}
		const {result, opts} = await this.readShelfBooks(shelf, step);
		// a book Hardcover has under another name of the series or author is in it when it is one of yours
		const incoming = result.books.filter(
			b => (!part.books && scope(b)) || theirs.includes(Number(b.idOn('hardcover'))),
		);
		const comparison = Comparison.compare(catalog, incoming, opts);
		const books = comparison.merged.books.filter(yours);
		const idsFound = HardcoverSync.addIds(books, ids);
		const {plan, notAudio} = await this.planFor(books, shelf, step, ids);
		await this.editionFixes(notAudio, ids, step);
		const shelved = new Set(incoming);
		return {
			comparison,
			incoming,
			opts,
			warnings: result.warnings,
			otherShelves: result.otherShelves,
			found: ids,
			idsFound,
			infoIds: [],
			plan,
			missing: [],
			notAudio: [...notAudio, ...result.notAudio.filter(n => shelved.has(n.book))],
		};
	}

	static notAdded(count: number): Phrase {
		return Text.phrase('Not added, as Hardcover has no audiobook edition picked for them: {count}', {count});
	}

	/**
	 * What a comparison's first line says it read.
	 */
	summary(
		result: HardcoverComparison,
		catalog: Catalog,
		scope: {kind: 'series' | 'author'; name: string; label: PhraseValue} | null,
	): Phrase {
		if (scope)
			return ShelfSync.scoped(
				scope,
				Text.phrase('{here} in this catalog, {count} on your Hardcover Read shelf', {
					here: Text.counted(ShelfSync.inScope(catalog, scope).length, 'book'),
					count: result.incoming.length,
				}),
			);
		const shelf = Text.counted(result.incoming.length, 'book');
		return result.otherShelves
			? Text.phrase('{shelf} on your Hardcover Read shelf, {other} on other shelves', {
					shelf,
					other: result.otherShelves,
				})
			: Text.phrase('{shelf} on your Hardcover Read shelf', {shelf});
	}

	/**
	 * The books on the Read shelf among `shelf` (your shelf entries), with the books and editions they are
	 * read from Hardcover, and the options an import of them takes: an audiobook edition read is a book
	 * that may be added.
	 */
	async readShelfBooks(shelf: Unchecked[], step: Step): Promise<{result: HardcoverShelf; opts: MergeOptions}> {
		const read = shelf.filter(ub => ub && ub.status_id === READ);
		const found = await this.client.rows('books', [...new Set(read.map(ub => ub.book_id))], step);
		const editions = await this.client.rows(
			'editions',
			[...new Set(read.map(ub => ub.edition_id).filter(Boolean))],
			step,
		);
		const result = HardcoverSync.read(shelf, found, editions);
		const isAudio = (book: Book) => result.audio.has(book);
		return {result, opts: {allDates: true, addable: isAudio, completed: isAudio}};
	}

	/**
	 * What putting `books` on Hardcover would do, beside `shelf` (planExport), once it is known which
	 * Hardcover book each of their editions belongs to, so a box set's edition is never sent as a title's;
	 * one Hardcover has as a print book or an ebook is never sent, and is with those `found` names so
	 * (HardcoverClient.find()) in `notAudio` (yourNotAudio()).
	 */
	async planFor(
		books: Book[],
		shelf: Unchecked[],
		step: Step,
		found: HardcoverFound,
	): Promise<{plan: HardcoverPlan; notAudio: NotAudio[]}> {
		const editionBooks: Map<string, string> = new Map();
		const notAudio: Map<string, string> = new Map();
		const rows = await this.client.rows(
			'editions',
			HardcoverSync.exportEditions(books),
			step,
			Text.phrase('Checking your editions on Hardcover'),
		);
		for (const [id, row] of rows) {
			const said = HardcoverClient.notAudio(row);
			if (said) notAudio.set(String(id), said);
			else editionBooks.set(String(id), String(row.book_id));
		}
		return {
			plan: HardcoverSync.planExport(books, shelf, editionBooks),
			notAudio: HardcoverSync.yourNotAudio(books, found, notAudio),
		};
	}

	/**
	 * The editions of `books` Hardcover has as print books or ebooks: by their Hardcover edition id
	 * (`formats`: what its edition is, by id, else `found.hc`), else by their ASIN or ISBN (`found`), one
	 * entry per edition of a book.
	 */
	static yourNotAudio(books: Book[], found: HardcoverFound, formats: Map<string, string>): NotAudio[] {
		const out: NotAudio[] = [];
		const url = (id: string) => ExternalCatalog.url('hardcover', 'edition', id);
		for (const book of books)
			for (const ed of book.editions) {
				const hc = ed.idOn('hardcover');
				const byId = hc ? formats.get(hc) || found.hc.get(hc)?.other?.said : undefined;
				if (hc && byId) {
					out.push({
						book,
						yours: true,
						edition: `Hardcover edition ${hc}`,
						key: `hardcover ${hc}`,
						said: Text.phrase(byId),
						url: url(hc),
						mine: ed,
						otherId: hc,
					});
					continue;
				}
				const hits: [string, string, HardcoverHit | undefined][] = [
					...ed
						.ids('asin')
						.map(
							a =>
								[`ASIN ${a}`, `asin ${a}`, found.asin.get(a)] as [
									string,
									string,
									HardcoverHit | undefined,
								],
						),
					...ed
						.isbns()
						.map(
							i =>
								[`ISBN ${i}`, `isbn ${i}`, found.isbn.get(i)] as [
									string,
									string,
									HardcoverHit | undefined,
								],
						),
				];
				const hit = hits.find(([, , h]) => h && h.other);
				const other = hit && hit[2] && hit[2].other;
				if (hit && other)
					out.push({
						book,
						yours: true,
						edition: hit[0],
						key: hit[1],
						said: Text.phrase(other.said),
						url: url(other.id),
						mine: ed,
						otherId: other.id,
					});
			}
		return out;
	}

	/**
	 * Work out what may put right each edition of yours in `notAudio` (its `fix`, ShelfSync.editionFix()), for every
	 * book's comparison and a series' or an author's alike: Hardcover's
	 * print book or ebook edition it was found as, and the book's audiobook edition there to fill it in from: the
	 * one your edition's other ids name (`found`), else the book's only one.
	 */
	async editionFixes(notAudio: NotAudio[], found: HardcoverFound, step: Step) {
		const mine = notAudio.filter(n => n.yours && n.mine && n.otherId && n.book.id && n.mine.id);
		if (!mine.length) return;
		// the audiobook edition an edition's ASIN or ISBN names, when they name only one
		const named = (n: NotAudio): string | null => {
			const ed = n.mine as Edition;
			const hits = [
				...ed.ids('asin').map(a => found.asin.get(a)),
				...ed.isbns().map(i => found.isbn.get(i)),
				...(ed.idOn('hardcover') ? [found.hc.get(ed.idOn('hardcover') as string)] : []),
			];
			const ids = [...new Set(hits.filter(h => h && h.hc && !h.other).map(h => (h as HardcoverHit).hc))];
			return ids.length === 1 ? (ids[0] as string) : null;
		};
		const rows = await this.client.rows(
			'editions',
			[...new Set(mine.flatMap(n => [n.otherId, named(n)]).filter(Boolean))].map(Number),
			step,
			Text.phrase('Reading those editions on Hardcover'),
		);
		const row = (id: string | null | undefined) => (id ? rows.get(Number(id)) : undefined);
		const bookIds = [
			...new Set(mine.map(n => row(n.otherId)?.book_id).filter(id => Number.isInteger(id))),
		] as number[];
		const audio = await this.client.audioEditionsOf(bookIds, step);
		const url = (id: unknown) => ExternalCatalog.url('hardcover', 'edition', String(id));
		for (const n of mine) {
			const other = row(n.otherId);
			if (!Text.isObject(other) || !HardcoverClient.notAudio(other)) continue;
			const ofBook = audio.get(other.book_id) || [];
			const byId = row(named(n));
			const pick =
				Text.isObject(byId) && byId.book_id === other.book_id ? byId : ofBook.length === 1 ? ofBook[0] : null;
			const fix = ShelfSync.editionFix(
				n.book,
				n.mine as Edition,
				HardcoverSync.edition(other),
				pick ? HardcoverSync.edition(pick) : null,
				ofBook.length,
				pick ? url(pick.id) : null,
			);
			if (fix) n.fix = fix;
		}
	}

	/**
	 * The Hardcover ids of a series or an author (`part`): the one given, those named exactly as it is, and
	 * those of `books` (Hardcover books) with the same name, as Comparison.scope compares names.
	 */
	async partIds(part: ShelfPart, books: number[], step: Step): Promise<number[]> {
		// whether a Hardcover series or author of that name is the one asked for
		const same = ShelfSync.sameName(part);
		const ids: Set<number> = new Set();
		if (part.id && HardcoverClient.ID.test(part.id)) ids.add(Number(part.id));
		for (const row of await this.client.named(part.kind, [part.name]))
			if (Number.isInteger(row.id)) ids.add(row.id);
		for (const book of await this.client.bookParts(books, step)) {
			const rows =
				part.kind === 'series'
					? (Array.isArray(book.book_series) ? book.book_series : []).map((x: any) => x && x.series)
					: (Array.isArray(book.contributions) ? book.contributions : []).map((x: any) => x && x.author);
			for (const row of rows)
				if (Text.isObject(row) && Number.isInteger(row.id) && same(row.name)) ids.add(row.id);
		}
		return [...ids];
	}

	/**
	 * Send one entry of planExport()'s plan to Hardcover: put its book on your Read shelf with its reads
	 * (`add`), or add its reads to the book there (`reads`).
	 */
	async send(entry: PlanEntry, _plan: HardcoverPlan, group: PlanGroup): Promise<Sent> {
		const client = this.client,
			QUERIES = HardcoverClient.QUERIES;
		const sent: Sent = {shelved: 0, reads: 0, problems: []};
		const a = entry as HardcoverPlan['add'][number] & HardcoverPlan['reads'][number];
		const addRead: (userBook: number, date: string) => Promise<void> = async (userBook, date) => {
			const r = (
				await client.ask(QUERIES.addRead, {
					id: userBook,
					read: {finished_at: date, ...(a.edition ? {edition_id: a.edition} : {})},
				})
			).insert_user_book_read;
			if (!r || r.error)
				sent.problems.push(
					Text.phrase('{title}: listened {date} not added ({error})', {
						title: a.books[0].title,
						date,
						error: (r && r.error) || Text.phrase('no answer'),
					}),
				);
			else sent.reads++;
		};
		if (group === 'reads') {
			for (const d of a.dates) await addRead(a.userBook, d);
			return sent;
		}
		const object = {book_id: a.book, status_id: READ, ...(a.edition ? {edition_id: a.edition} : {})};
		const r = (await client.ask(QUERIES.addBook, {object})).insert_user_book;
		if (!r || r.error || !r.id) {
			sent.problems.push(
				Text.phrase('{title}: not added ({error})', {
					title: a.books[0].title,
					error: (r && r.error) || Text.phrase('no answer'),
				}),
			);
			return sent;
		}
		sent.shelved++;
		for (const d of a.dates) await addRead(r.id, d);
		return sent;
	}

	/**
	 * Put a change of what you listen to on your Hardcover shelves (see ShelfSync.updateListening()): starting a
	 * book puts it on Currently Reading, saving a position updates its current read, and finishing it puts it on
	 * Read with the date as a read. Only a book with a Hardcover book id is known there.
	 */
	async updateListening(book: Book, change: ListeningChange): Promise<Phrase | null> {
		const hcb = book.idOn('hardcover');
		if (!hcb || !HardcoverClient.ID.test(hcb)) return null;
		const client = this.client,
			QUERIES = HardcoverClient.QUERIES;
		const status = change.kind === 'finished' ? READ : HardcoverClient.CURRENTLY_READING;
		const shelfName = HardcoverClient.STATUSES[status];
		const editionId = book.editions
			.map(ed => ed.idOn('hardcover'))
			.find(hc => typeof hc === 'string' && HardcoverClient.ID.test(hc));
		const edition = editionId ? {edition_id: Number(editionId)} : {};
		const said = (r: Unchecked) => {
			if (!r || r.error || !r.id)
				throw new PhraseError('Hardcover said no ({error})', {
					error: r && r.error ? String(r.error) : Text.phrase('no answer'),
				});
			return r.id as number;
		};
		const findUserBook = async () =>
			(await client.shelfOfBooks([Number(hcb)], () => {})).find(
				x => Text.isObject(x) && x.book_id === Number(hcb),
			);
		const ub = await findUserBook();
		const readsOf = (row: Unchecked) => (Array.isArray(row?.user_book_reads) ? row.user_book_reads : []);
		const currentRead = (row: Unchecked) => {
			const read = readsOf(row).at(-1);
			return Text.isObject(read) && typeof read.id === 'number' && !read.finished_at ? read : null;
		};
		const at = book.reading?.at ?? null;
		if (change.kind === 'position' && at === null && !change.started && ub?.status_id !== status) return null;
		// Hardcover may clear omitted fields in an update, so carry the read's existing values forward.
		const updateRead = async (read: Record<string, unknown>, fields: Record<string, unknown>) => {
			const {id, edition_id, started_at, finished_at, progress_pages, progress_seconds} = read;
			const object = {edition_id, started_at, finished_at, progress_pages, progress_seconds, ...fields};
			said((await client.ask(QUERIES.updateRead, {id, read: object})).update_user_book_read);
		};
		let dated = false;
		const haveDate =
			change.kind === 'finished' &&
			readsOf(ub).some((r: unknown) => Text.isObject(r) && r.finished_at === change.date);
		if (change.kind === 'finished' && change.reading && !haveDate) {
			const active = currentRead(ub);
			if (active) {
				await updateRead(active, {
					finished_at: change.date,
					...(change.reading.at !== undefined || change.clearPosition
						? {progress_seconds: change.reading.at ?? null}
						: {}),
				});
				dated = true;
			}
		}
		let userBook: number,
			moved = false;
		if (!ub) {
			const object = {book_id: Number(hcb), status_id: status, ...edition};
			userBook = said((await client.ask(QUERIES.addBook, {object})).insert_user_book);
			moved = true;
		} else {
			userBook = ub.id;
			if (ub.status_id !== status) {
				said(
					(await client.ask(QUERIES.updateBook, {id: userBook, object: {status_id: status}}))
						.update_user_book,
				);
				moved = true;
			}
		}
		if (change.kind === 'position') {
			// Moving to Currently Reading can create a read on Hardcover.
			const row = moved ? await findUserBook() : ub;
			const active = currentRead(row);
			if (active && (active.progress_seconds ?? null) !== at) {
				await updateRead(active, {
					...(at !== null ? edition : {}),
					started_at: active.started_at ?? book.reading?.since,
					progress_seconds: at,
				});
			} else if (!active && at !== null) {
				const read = {
					edition_id: edition.edition_id ?? row?.edition_id,
					started_at: book.reading?.since,
					progress_seconds: at,
				};
				said((await client.ask(QUERIES.addRead, {id: userBook, read})).insert_user_book_read);
			} else return moved ? Text.phrase('on your Hardcover {shelf} shelf', {shelf: shelfName}) : null;
			return at === null
				? Text.phrase('listening position cleared on Hardcover')
				: Text.phrase('listening position saved on Hardcover at {at}', {at: Text.formatTimecode(at)});
		}
		if (change.kind === 'finished' && !haveDate && !dated) {
			const read = {
				finished_at: change.date,
				...edition,
				...(change.reading?.at !== undefined
					? {started_at: change.reading.since, progress_seconds: change.reading.at}
					: {}),
			};
			said((await client.ask(QUERIES.addRead, {id: userBook, read})).insert_user_book_read);
			dated = true;
		}
		if (!moved && !dated) return null;
		return dated && change.kind === 'finished'
			? Text.phrase('on your Hardcover {shelf} shelf, listened {date}', {shelf: shelfName, date: change.date})
			: Text.phrase('on your Hardcover {shelf} shelf', {shelf: shelfName});
	}

	// ------------------------------------------------------------ reading answers
	/**
	 * Names from a Hardcover contributions list, as a list: the authors (no role, or "Author"), or those with `role`.
	 */
	static people(contributions: unknown, role?: string): string[] {
		const names = (Array.isArray(contributions) ? contributions : [])
			.filter(
				c =>
					Text.isObject(c) &&
					(role ? c.contribution === role : !c.contribution || c.contribution === 'Author'),
			)
			.map(c => (Text.isObject(c.author) && typeof c.author.name === 'string' ? Text.tidy(c.author.name) : ''))
			.filter(Boolean);
		return [...new Set(names)];
	}

	/** The Hardcover ids carried by people credited on a book or edition. */
	static peopleIds(contributions: unknown, role?: string): Record<string, Record<string, string>> {
		const refs: Record<string, Record<string, string>> = Object.create(null);
		for (const c of Array.isArray(contributions) ? contributions : []) {
			if (!Text.isObject(c) || (role ? c.contribution !== role : !!c.contribution && c.contribution !== 'Author'))
				continue;
			if (!Text.isObject(c.author) || typeof c.author.name !== 'string' || !Text.tidy(c.author.name)) continue;
			const id = Number.isInteger(c.author.id) ? String(c.author.id) : '';
			if (id) (refs[Text.tidy(c.author.name)] ||= {}).hardcover = id;
		}
		return refs;
	}

	/**
	 * One of your editions made from a Hardcover edition.
	 * @param edition a row of Hardcover's editions
	 */
	static edition(edition: Unchecked): Edition {
		// Hardcover's ASIN is amazon.com's
		const asin =
			typeof edition.asin === 'string' && /^[A-Z0-9]{10}$/.test(edition.asin.trim()) ? edition.asin.trim() : null;
		const ed = new Edition({
			external: {...(asin ? {[ExternalCatalog.AMAZON_SITE]: asin} : {}), hardcover: String(edition.id)},
		});
		const images = [edition.image, edition.cached_image];
		const cover = images.map(image => (Text.isObject(image) ? image.url : null)).find(Cover.isUrl);
		if (cover) ed.coverUrl = cover;
		// the ISBN-10 and ISBN-13 of an edition are one ISBN; should they differ, the ISBN-13 wins
		const isbn = [edition.isbn_13, edition.isbn_10].map(Isbn.parse).find(Boolean);
		if (isbn) ed.isbn = isbn;
		ed.narrators = HardcoverSync.people(edition.contributions, 'Narrator');
		ed.narratorExternal = HardcoverSync.peopleIds(edition.contributions, 'Narrator');
		if (
			Text.isObject(edition.publisher) &&
			typeof edition.publisher.name === 'string' &&
			Text.tidy(edition.publisher.name)
		) {
			ed.publishers = [Text.tidy(edition.publisher.name)];
			if (Number.isInteger(edition.publisher.id))
				ed.publisherExternal = {[Text.tidy(edition.publisher.name)]: {hardcover: String(edition.publisher.id)}};
		}
		const released = Text.parseDate(edition.release_date);
		if (released) ed.released = released;
		if (Number.isInteger(edition.audio_seconds) && edition.audio_seconds >= 60)
			ed.minutes = Math.round(edition.audio_seconds / 60);
		return ed;
	}

	/**
	 * A Hardcover book as a stored book's start: its title, authors, and featured series with its number there.
	 * @param book one with a title
	 */
	static bookRecord(book: Unchecked): Record<string, any> {
		const rec: Record<string, any> = {t: Text.tidy(book.title), a: HardcoverSync.people(book.contributions)};
		const series = Text.isObject(book.featured_book_series) ? book.featured_book_series : null;
		if (
			series &&
			Text.isObject(series.series) &&
			typeof series.series.name === 'string' &&
			Text.tidy(series.series.name)
		) {
			rec.s = Text.tidy(series.series.name);
			const number = HardcoverSync.position(series.position);
			if (number) rec.sn = number;
		}
		return rec;
	}

	/**
	 * "2" for a position of 2, "2.5" for 2.5; null when there is none.
	 */
	static position(position: unknown): string | null {
		return typeof position === 'number' && position >= 0 ? String(position) : null;
	}

	/**
	 * Your books from your Hardcover shelf: `userBooks` (user_books rows), with `books` and `editions` as
	 * Maps of id -> the rows the books and editions queries answered. Only books on the Read shelf are kept,
	 * each with its finished dates (no date stays unknown, as in the catalog); an edition Hardcover has as a
	 * print book or an ebook is left out of the book, and listed in `notAudio`. Returns {books, audio
	 * (the books whose edition is an audiobook), otherShelves (how many are on other shelves), warnings, notAudio}.
	 */
	static read(
		userBooks: Unchecked[],
		books: Map<unknown, Unchecked>,
		editions: Map<unknown, Unchecked>,
	): HardcoverShelf {
		const result: HardcoverShelf = {books: [], audio: new Set(), otherShelves: 0, warnings: [], notAudio: []};
		for (const ub of userBooks) {
			if (!Text.isObject(ub)) continue;
			if (ub.status_id !== READ) {
				result.otherShelves++;
				continue;
			}
			const book = books.get(ub.book_id);
			if (!book || typeof book.title !== 'string' || !Text.tidy(book.title)) {
				result.warnings.push(Text.phrase('Hardcover book {id}: not found, skipped', {id: ub.book_id}));
				continue;
			}
			const edition = ub.edition_id ? editions.get(ub.edition_id) : null;
			const rec = HardcoverSync.bookRecord(book);
			if (!rec.a.length) {
				result.warnings.push(
					Text.phrase('{title}: no author on Hardcover, skipped', {title: Text.repr(rec.t)}),
				);
				continue;
			}
			const reads = Array.isArray(ub.user_book_reads) ? ub.user_book_reads : [];
			const dates = [
				...new Set(
					reads
						.map((r: unknown) => Text.isObject(r) && Text.parseDate(r.finished_at))
						.filter(d => typeof d === 'string'),
				),
			].sort();
			if (dates.length) rec.r = dates;
			rec.ext = {hardcover: String(ub.book_id)};
			const authorExternal = HardcoverSync.peopleIds(book.contributions);
			// a print book's or an ebook's edition is not one to fill in yours with
			const said = HardcoverClient.notAudio(edition);
			const audio = Text.isObject(edition) && !said ? HardcoverSync.edition(edition) : null;
			const read = Book.fromRecord(Book.fixSeriesTitle(rec));
			read.authorExternal = authorExternal;
			if (audio) read.editions = [audio];
			result.books.push(read);
			if (edition && edition.reading_format_id === HardcoverClient.AUDIO) result.audio.add(read);
			if (said)
				result.notAudio.push({
					book: read,
					yours: false,
					edition: `Hardcover edition ${ub.edition_id}`,
					key: `hardcover ${ub.edition_id}`,
					said: Text.phrase(said),
					url: ExternalCatalog.url('hardcover', 'edition', String(ub.edition_id)),
				});
		}
		return result;
	}

	// --------------------------------------------------------------- the export
	/**
	 * The Hardcover edition ids planExport() may send, as numbers: those of books with a Hardcover book id.
	 */
	static exportEditions(books: Book[]): number[] {
		const ids = books
			.filter(b => b.idOn('hardcover'))
			.flatMap(b => b.editions)
			.map(ed => ed.idOn('hardcover'))
			.filter(hc => typeof hc === 'string' && HardcoverClient.ID.test(hc));
		return [...new Set(ids)].map(Number);
	}

	/**
	 * The ids that HardcoverClient.find() should look up: those of the editions of books without a Hardcover
	 * book id, and the ASINs and ISBNs of the other editions without a Hardcover edition id (to tell whether
	 * Hardcover has them as print books or ebooks).
	 */
	static lookups(books: Book[]): HardcoverLookups {
		const ids = {hc: new Set(), asin: new Set(), isbn: new Set(), gr: new Set()};
		for (const b of books)
			for (const ed of b.editions) {
				const hc = ed.idOn('hardcover'),
					gr = ed.idOn('goodreads');
				if (b.idOn('hardcover') && hc) continue;
				ed.ids('asin').forEach(asin => ids.asin.add(asin));
				ed.isbns().forEach(isbn => ids.isbn.add(isbn));
				if (b.idOn('hardcover')) continue;
				if (hc && HardcoverClient.ID.test(hc)) ids.hc.add(Number(hc));
				if (gr) ids.gr.add(gr);
			}
		return Object.fromEntries(Object.entries(ids).map(([k, v]) => [k, [...v]]));
	}

	/**
	 * Give your books and editions the Hardcover ids found for them (`found`: HardcoverClient.find()),
	 * strongest id first: the Hardcover edition id, the ASIN, the ISBN, the Goodreads id. A book without a
	 * Hardcover book id gets the one of its editions' Hardcover book (an edition of its own before a box
	 * set's), and its editions their Hardcover edition ids. Only empty values are filled. Changes `books`
	 * in place (a box set's copies alike, as they carry the same ids); returns the books that gained an id.
	 */
	static addIds(books: Book[], found: HardcoverFound): Book[] {
		const filled = [],
			shared = Book.sharedEditionTest(books);
		for (const b of books) {
			if (b.idOn('hardcover')) continue;
			let gained = false;
			for (const ed of [...b.editions.filter(x => !shared(x)), ...b.editions.filter(shared)]) {
				const hc = ed.idOn('hardcover'),
					gr = ed.idOn('goodreads');
				const hit =
					(hc && found.hc.get(hc)) ||
					ed
						.ids('asin')
						.map(asin => found.asin.get(asin))
						.find(Boolean) ||
					ed
						.isbns()
						.map(isbn => found.isbn.get(isbn))
						.find(Boolean) ||
					(gr && found.gr.get(gr));
				if (!hit) continue;
				if (hit.hc && !ed.idOn('hardcover')) {
					ed.external = {...ed.external, hardcover: hit.hc};
					gained = true;
				}
				if (!b.idOn('hardcover')) {
					b.external = {...b.external, hardcover: hit.hcb};
					gained = true;
				}
			}
			if (gained) filled.push(b);
		}
		return filled;
	}

	/**
	 * What an export to Hardcover would do: each of your books (but one you are reading for the first time, which
	 * is left out) goes on your Read shelf as its Hardcover book,
	 * as the Hardcover edition of an edition of its own (or a box set's, when the box set is the Hardcover
	 * book), with its exact dates read as reads.
	 * `shelf` is your user_books rows. Nothing on Hardcover is changed: a book already on another shelf is
	 * left alone, and a book already on Read only gains the reads it lacks. Dates you only know to the month
	 * or year can't be a Hardcover read, so they are listed instead.
	 * `editionBooks`, when given, maps your editions' Hardcover edition ids to the Hardcover book each is an
	 * edition of (as Hardcover says): only an edition of the book's own Hardcover book is sent, since a box
	 * set's edition can be on a title whose Hardcover book is that title. Without it, a box set's edition
	 * (one on several of your books) is only sent for a box set (a Hardcover book several books are, or a
	 * book whose series number is a range).
	 * Returns {add: [{book (Hardcover book id), edition (or null), dates, books}], reads: [{userBook, edition,
	 * dates, books}], otherShelf: [[book, status name]], unknown: [books without a Hardcover book], inexact: [[book, date]]}.
	 */
	static planExport(books: Book[], shelf: Unchecked[], editionBooks?: Map<string, string>): HardcoverPlan {
		const plan: HardcoverPlan = {name: 'Read', add: [], reads: [], otherShelf: [], unknown: [], inexact: []};
		const onShelf = new Map();
		for (const ub of shelf) if (Text.isObject(ub) && !onShelf.has(ub.book_id)) onShelf.set(ub.book_id, ub);
		const owners: Map<string, number> = new Map(); // Hardcover book id -> how many of your books are it
		for (const b of books) {
			const hcb = b.idOn('hardcover');
			if (hcb) owners.set(hcb, (owners.get(hcb) || 0) + 1);
		}
		const shared = Book.sharedEditionTest(books);
		const wanted: Map<string, {edition: string | null; dates: Set<string>; books: Book[]}> = new Map(); // Hardcover book id -> {edition, dates, books}
		for (const b of books) {
			if (!b.hasListened) continue;
			const hcb = b.idOn('hardcover');
			// a Hardcover book id that isn't a number (only a hand-edited backup has one) can't be sent
			if (!hcb || !HardcoverClient.ID.test(hcb)) {
				plan.unknown.push(b);
				continue;
			}
			const editions = b.editions.filter(ed => HardcoverClient.ID.test(ed.idOn('hardcover') || ''));
			const ed = editionBooks
				? editions.find(x => editionBooks.get(x.idOn('hardcover') || '') === hcb)
				: editions.find(x => !shared(x)) ||
					((owners.get(hcb) || 0) > 1 || b.isCollection() ? editions[0] : null);
			const exact = b.read.filter(d => /^\d{4}-\d\d-\d\d$/.test(d));
			for (const d of b.read) if (!exact.includes(d)) plan.inexact.push([b, d]);
			const w = wanted.get(hcb) || {edition: null, dates: new Set(), books: []};
			if (!w.edition && ed && ed.idOn('hardcover')) w.edition = ed.idOn('hardcover');
			exact.forEach(d => w.dates.add(d));
			w.books.push(b);
			wanted.set(hcb, w);
		}
		for (const [hcb, w] of wanted) {
			const book = Number(hcb),
				edition = w.edition ? Number(w.edition) : null,
				dates = [...w.dates].sort();
			const ub = onShelf.get(book);
			if (!ub) {
				plan.add.push({book, edition, dates, books: w.books});
				continue;
			}
			if (ub.status_id !== READ) {
				const statuses: Record<number, string> = HardcoverClient.STATUSES;
				for (const b of w.books) plan.otherShelf.push([b, statuses[ub.status_id] || `status ${ub.status_id}`]);
				continue;
			}
			const have = (Array.isArray(ub.user_book_reads) ? ub.user_book_reads : [])
				.map((r: unknown) => Text.isObject(r) && r.finished_at)
				.filter(Boolean);
			const missing = dates.filter(d => !have.includes(d));
			if (missing.length) plan.reads.push({userBook: ub.id, edition, dates: missing, books: w.books});
		}
		return plan;
	}
}
