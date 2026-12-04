// What every catalog whose shelves the page compares with the catalog shares (Hardcover, AudiobookDB): Compare
// reads your shelves there into books an import takes (Comparison), finds the catalog's books there, and plans
// putting them on your Read shelf; Apply takes in what was ticked and sends the ticked part of the plan (push).
// A subclass reads its catalog (compare) and sends one entry of a plan (send); the page knows only this class,
// and a subclass's static texts say what differs on it. Comparing only reads the other catalog, and sending
// only adds to it.
import {Text} from './text.js';
import type {Phrase, PhraseValue} from './text.js';
import {Series} from './series.js';
import {Comparison} from './comparison.js';
import {CatalogClient} from './catalog-client.js';
import type {Book} from './book.js';
import type {Edition, EditionValue} from './edition.js';
import type {Catalog, NamedKind} from './catalog.js';
import type {MergeOptions} from './merger.js';
import type {ComparisonResult} from './comparison.js';
import type {Step} from './catalog-client.js';

/**
 * A series or an author, and its id on the other catalog when it has one; with `books` (the Edit page of one
 * book), only those books of the catalog (by id) are compared, and only they are read from the other catalog: not
 * the series' or author's other books there, nor the books the catalog lacks.
 */
export type ShelfPart = {kind: 'series' | 'author'; name: string; id?: string; books?: string[]};
/**
 * An id found on the other catalog for a series or person of yours: under `catalog` (the key in ExternalCatalog;
 * the client's CATALOG when left out), and for a series its count of books there (`total`), when it says.
 */
export type InfoId = {kind: NamedKind; name: string; id: string; catalog?: string; total?: number};
/**
 * One entry of a plan: your books that are one book there (a box set's titles may be), with the dates read
 * to send (on a catalog that takes them).
 */
export type PlanEntry = {books: Book[]; dates?: string[]};
/**
 * What sending to a catalog would do (planned by compare()): the books to put on your Read shelf (`name`, as
 * the catalog shows it), the reads to add to books already there, those on another shelf there (left alone),
 * those it doesn't have, and dates read it can't take.
 */
export interface SyncPlan {
	name: string;
	add: PlanEntry[];
	reads: PlanEntry[];
	otherShelf: [Book, string][];
	unknown: Book[];
	inexact: [Book, string][];
}
/**
 * A book that may not be an audiobook, as the other catalog says, which may be a data problem: an edition of
 * yours (`yours`), or the one on your shelf there. `edition` names it ("ASIN B0…", "ISBN 978…", "Hardcover
 * edition 601"), `key` is that id as Edition.idAndIsbnKeys() writes it ("asin B0…", "isbn 978…", "hardcover
 * 601"), `said` is what the catalog has it as ("a print book"), `url` its page there; `maybe` when it is
 * only a guess (Audible not selling it).
 */
export type NotAudio = {
	book: Book;
	yours: boolean;
	edition: string;
	key: string;
	said: Phrase;
	url?: string | null;
	maybe?: boolean;
	/** an edition of yours: the edition itself, and the id there of the edition it was found as */
	mine?: Edition;
	otherId?: string;
	/** what may put an edition of yours right (ShelfSync.editionFix()), when the comparison worked it out */
	fix?: EditionFix;
};
/**
 * What may put right an edition of yours (`editionId`, of book `bookId`) that the other catalog has as a print
 * book or an ebook (`other`): taking out the values it has of that edition (`values`; `empties` when nothing
 * would be left, so the edition goes), and filling it in from the book's audiobook edition there (`audio`,
 * which would fill in `fills`; null when it can't tell which, as the book has `audioEditions` of them there).
 */
export type EditionFix = {
	bookId: string;
	editionId: string;
	other: Edition;
	values: EditionValue[];
	empties: boolean;
	audio: Edition | null;
	audioUrl?: string | null;
	fills: Phrase[];
	audioEditions: number;
};
/**
 * A book of the series compared that the catalog has none of: its title (and number) there, its page there
 * (`url`), and the book to add when the comparison read it (`book`), else its id there (`id`), which
 * missingBook() reads it by, only when it is to be added.
 */
export type MissingBook = {title: string; number?: string; url?: string | null; book?: Book; id?: string};
/** Your shelves on a catalog beside the catalog (compare()). */
export interface ShelfComparison {
	/** the books on your Read shelf beside the catalog's */
	comparison: ComparisonResult;
	/** the books on your Read shelf compared (those in the scope asked for) */
	incoming: Book[];
	/** how they are imported (Comparison.apply() takes them) */
	opts: MergeOptions;
	warnings: Phrase[];
	/** what the catalog has for your books; the subclass's addIds() gives their ids */
	found: unknown;
	/** the books that gain an id there, in the comparison's merged copy */
	idsFound: Book[];
	/** the series and people that gain an id there */
	infoIds: InfoId[];
	/** what putting your books there would do; null when it can't be known (no key) */
	plan: SyncPlan | null;
	/** the series' books there that aren't in the catalog (a series only) */
	missing: MissingBook[];
	/** the editions of yours and on your shelves there that may not be audiobooks */
	notAudio: NotAudio[];
	/** the incoming books whose edition is yours there (found by its id), ticked at first */
	yours?: Book[];
}
/** what sending one entry of a plan did */
export type Sent = {shelved: number; reads: number; problems: Phrase[]};
export type PlanGroup = 'add' | 'reads';
/**
 * A change of what you listen to, as a book's page and Home make it, which updateListening() puts on your shelves
 * there: you started listening to the book (`started`), or finished it on `date` (`finished`, a YYYY-MM-DD).
 */
export type ListeningChange = {kind: 'started'} | {kind: 'finished'; date: string};

/** Compares the catalog with your shelves on one catalog, and puts books (and reads) on them. */
export class ShelfSync {
	/**
	 * What may put right `mine`, an edition of `book` that the other catalog has as `other` (a print book or an
	 * ebook), as an import may have taken the edition picked there for the audiobook: the values it has of
	 * `other`, and filling it in from `audio`, the book's audiobook edition there, when that adds something to it
	 * once they are out, disagrees with none of what is left, and is no other edition of the book. `count` is how
	 * many audiobook editions the book has there. null when there is nothing to offer, or the edition isn't
	 * stored yet.
	 */
	static editionFix(
		book: Book,
		mine: Edition,
		other: Edition,
		audio: Edition | null,
		count: number,
		audioUrl?: string | null,
	): EditionFix | null {
		if (!book.id || !mine.id) return null;
		const values = mine.sharedValues(other);
		const after = mine.clone();
		after.withoutValues(values.map(v => v.key));
		let fills: Phrase[] = [];
		const usable = audio && !after.conflictsWith(audio) && !book.editions.some(x => x !== mine && x.sameAs(audio));
		if (usable) {
			const filled = after.clone();
			filled.fillFrom(audio);
			fills = Comparison.editionGains(after, filled);
		}
		if (!values.length && !fills.length) return null;
		return {
			bookId: book.id,
			editionId: mine.id,
			other,
			values,
			empties: after.isEmpty(),
			audio: fills.length ? audio : null,
			audioUrl,
			fills,
			audioEditions: count,
		};
	}

	/**
	 * Put an edition right in `books` as `fix` offers, in place: with `remove`, take out what it (and each box set's
	 * copy of it) still has of the other catalog's edition, and with `fill` that too, then fill it in from the
	 * audiobook edition there, unless it disagrees with what is left. An edition left with nothing is taken off its book.
	 * @returns the books changed
	 */
	static fixEdition(books: Book[], fix: EditionFix, {remove, fill}: {remove: boolean; fill: boolean}): Book[] {
		const changed: Book[] = [];
		const keys = fix.values.map(v => v.key);
		for (const book of books) {
			const eds = book.editions.filter(ed => ed.id === fix.editionId);
			if (!eds.length) continue;
			const before = JSON.stringify(book.editions);
			for (const ed of eds) {
				if (remove || fill) {
					const still = new Set(ed.sharedValues(fix.other).map(v => v.key));
					ed.withoutValues(keys.filter(k => still.has(k)));
				}
				if (fill && fix.audio && !ed.conflictsWith(fix.audio)) ed.fillFrom(fix.audio);
			}
			book.editions = book.editions.filter(ed => !ed.isEmpty());
			if (JSON.stringify(book.editions) !== before) changed.push(book);
		}
		return changed;
	}

	/** The client class it asks through: its catalog's name, key and ids. */
	static CLIENT = CatalogClient;
	/** Whether it sends dates read too (as reads on books on your Read shelf there). */
	static SENDS_READS = false;
	/** Sending stops after this many entries in a row fail. */
	static STOP_AFTER = 3;
	/** What the comparison says of the books it doesn't find there. */
	static NOT_FOUND = '';
	/** What Compare finds on your books besides the books themselves, which Apply saves when ticked: "ids", "ids and covers". */
	static FOUND = 'ids';
	/** What it compares besides every book: a series' books, an author's (the Edit series page asks it). */
	static PARTS = ['series', 'author'] as readonly ('series' | 'author')[];
	/**
	 * Whether it puts a change of what you listen to on your shelves there as you make it (updateListening()),
	 * when your key is saved.
	 */
	static UPDATES_LISTENING = false;
	/** Whether it compares every book of the catalog (Import & sync's Compare), not only a series' or an author's. */
	static EVERY_BOOK = true;
	/**
	 * What its panel on Import & sync says, as the page's HTML (make pages writes it): below Compare what it
	 * does, or for a catalog compared only on the Edit page (not EVERY_BOOK) where that is.
	 */
	static PANEL_NOTE = '';

	client: CatalogClient;

	constructor(client: CatalogClient) {
		this.client = client;
	}

	/** @returns the sync's class, with what it says of its catalog */
	get kind(): typeof ShelfSync {
		return this.constructor as typeof ShelfSync;
	}

	/** @returns its catalog's name, as the page says it */
	get label(): string {
		return this.kind.CLIENT.LABEL;
	}

	/**
	 * A series or an author of `catalog` to compare, with the id its info has on this catalog (when it is one
	 * of the catalog's ids: a name kept from a page's address is not).
	 */
	static part(catalog: Catalog, kind: 'series' | 'author', name: string): ShelfPart {
		const key = kind === 'series' ? 'series' : 'authors';
		const id = catalog.nameIds[key].get(name);
		const info = id === undefined ? undefined : catalog.infoMap(key).get(id);
		const there = info && info.external[this.CLIENT.CATALOG];
		return {kind, name, ...(there && this.CLIENT.ID.test(there) ? {id: there} : {})};
	}

	/**
	 * Your shelves beside `catalog` (not changed), for every book or, with `part`, only a series' or an
	 * author's. Only reads the other catalog; `step(text, done, total)` hears how far it has got.
	 */
	async compare(_catalog: Catalog, _step: Step, _part?: ShelfPart): Promise<ShelfComparison> {
		throw new Error(`${this.label}: compare is not written`);
	}

	/**
	 * A missing book of a comparison's (`missing`) as it is added: as it was read, else read now (by its id
	 * there), in the series `part` names. null when the catalog doesn't have it after all.
	 */
	async missingBook(missing: MissingBook, _part: ShelfPart): Promise<Book | null> {
		return missing.book || null;
	}

	/**
	 * What a comparison's first line says it read: how many books on either side, for `scope` (the series or
	 * author compared) or for every book of `catalog`.
	 */
	summary(
		_result: ShelfComparison,
		_catalog: Catalog,
		_scope: {kind: 'series' | 'author'; name: string; label: PhraseValue} | null,
	): Phrase {
		throw new Error(`${this.label}: summary is not written`);
	}

	/**
	 * A summary's line for `scope` (see summary): "Only {scope}: {summary}", or `summary` itself for every book.
	 */
	static scoped(scope: {label: PhraseValue} | null, summary: Phrase): Phrase {
		return scope ? Text.phrase('Only {scope}: {summary}', {scope: scope.label, summary}) : summary;
	}

	/**
	 * Send one entry of a plan: put its book on your Read shelf (`add`), or add its reads (`reads`). A problem
	 * the catalog answers is in what it gives; it throws when the catalog can't be asked.
	 */
	async send(_entry: PlanEntry, _plan: SyncPlan, _group: PlanGroup): Promise<Sent> {
		throw new Error(`${this.label}: send is not written`);
	}

	/**
	 * Put a change of what you listen to (`change`) on your shelves there, for `book`: the shelf of the books you
	 * listen to now when you start one, your Read shelf (with the date, on a catalog that takes them) when you
	 * finish one. Only moves the book between those shelves and adds dates: nothing is taken off a shelf
	 * otherwise. null when the book isn't known there (it has no id there) or nothing needed changing; else what
	 * was done. Throws when the catalog can't be asked or says no.
	 */
	async updateListening(_book: Book, _change: ListeningChange): Promise<Phrase | null> {
		return null;
	}

	/**
	 * What the comparison says of the `count` books it can't add, as it can't tell which edition is yours.
	 */
	static notAdded(count: number): Phrase {
		return Text.phrase("Not added, as {catalog} can't tell which edition is yours: {count}", {
			catalog: this.CLIENT.LABEL,
			count,
		});
	}

	/**
	 * Give `books` the ids found for them (`found`, a comparison's), only where they have none. Changes `books`
	 * in place; returns those that gained an id.
	 */
	static addIds(_books: Book[], _found: unknown): Book[] {
		throw new Error(`${this.CLIENT.LABEL}: addIds is not written`);
	}

	/**
	 * Give the catalog's series and people the ids found (a comparison's infoIds), where they have none yet.
	 * @param _catalog changed in place
	 * @returns how many gained one
	 */
	static setInfoIds(_catalog: Catalog, _found: InfoId[]): number {
		return 0;
	}

	/**
	 * Carry out a plan (or the part of it picked): put its `add` books on your Read shelf, and add its `reads`.
	 * Stops after STOP_AFTER entries in a row fail. Returns a promise of the exit code.
	 */
	async push(plan: SyncPlan, out: (line: Phrase) => void, err: (line: Phrase) => void, step: Step): Promise<number> {
		const P = Text.phrase;
		const label = this.label,
			reads = this.kind.SENDS_READS;
		const done = {shelved: 0, reads: 0};
		const problems: Phrase[] = [];
		const groups: [PlanGroup, Phrase][] = [
			['add', P('Putting books on your {catalog} {shelf} shelf', {catalog: label, shelf: plan.name})],
			['reads', P('Adding dates listened to books on your {shelf} shelf', {shelf: plan.name})],
		];
		const total = plan.add.length + plan.reads.length;
		let at = 0,
			failed = 0;
		for (const [group, doing] of groups) {
			for (const entry of plan[group]) {
				step(doing, at++, total);
				try {
					const sent = await this.send(entry, plan, group);
					done.shelved += sent.shelved;
					done.reads += sent.reads;
					problems.push(...sent.problems);
					failed = 0;
				} catch (exc) {
					problems.push(
						P('{title}: not added ({error})', {title: entry.books[0].title, error: Text.errorPhrase(exc)}),
					);
					if (++failed >= this.kind.STOP_AFTER) {
						err(
							P(
								reads
									? 'error: {error}; stopped after putting {shelved} book(s) on {catalog} and adding {reads} date(s) listened. Run it again to carry on: what is already there is not added twice.'
									: 'error: {error}; stopped after putting {shelved} book(s) on {catalog}. Run it again to carry on: what is already there is not added twice.',
								{
									error: Text.errorPhrase(exc),
									shelved: done.shelved,
									catalog: label,
									reads: done.reads,
								},
							),
						);
						return 1;
					}
				}
			}
		}
		out(
			P(
				reads
					? 'put {shelved} book(s) on your {catalog} {shelf} shelf and added {reads} date(s) listened'
					: 'put {shelved} book(s) on your {catalog} {shelf} shelf',
				{shelved: done.shelved, catalog: label, shelf: plan.name, reads: done.reads},
			),
		);
		for (const problem of problems.slice(0, 15)) out(P('    ! {problem}', {problem}));
		return problems.length ? 1 : 0;
	}

	/**
	 * The books of `catalog` in `scope` (a series or an author), or every book for none.
	 */
	static inScope(catalog: Catalog, scope: {kind: 'series' | 'author'; name: string} | null): Book[] {
		return scope ? catalog.books.filter(Comparison.scope(scope.kind, scope.name)) : catalog.books;
	}

	/**
	 * Whether a book of the catalog is one `part` compares: one of its `books` when it names them, else one of
	 * the series' or author's (Comparison.scope).
	 */
	static partScope(part: ShelfPart): (book: Book) => boolean {
		if (!part.books) return Comparison.scope(part.kind, part.name);
		const ids = new Set(part.books);
		return book => book.id !== undefined && ids.has(book.id);
	}

	/**
	 * Whether a series or an author (`part`) named so on the other catalog is the one asked for, spelled any
	 * way Comparison.scope takes as the same.
	 */
	static sameName(part: ShelfPart): (name: unknown) => boolean {
		const norm = part.kind === 'series' ? Series.norm : Text.norm,
			wanted = norm(part.name);
		return name => typeof name === 'string' && Boolean(Text.tidy(name)) && norm(Text.tidy(name)) === wanted;
	}
}
