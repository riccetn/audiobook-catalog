// Export writes the current catalog records by store and id, without their derived fields.
import {Text, PhraseError} from './text.js';
import {Edition} from './edition.js';
import {Book} from './book.js';
import {Series} from './series.js';
import type {SeriesStatus} from './series.js';
import {Contributor} from './contributor.js';
import {isPortrait} from './portrait.js';
import {Place} from './place.js';
import {Exclusions} from './exclusions.js';
import {Duplicates} from './duplicates.js';
import {CatalogRecords} from './catalog-records.js';
import {ExternalCatalog} from './external-catalog.js';
import {Cover} from './cover.js';
import {Catalog} from './catalog.js';
import type {NameIds, NamedKind, NamedInfo} from './catalog.js';
import type {Mark} from './duplicates.js';
import type {RecordSet, StoreName} from './catalog-records.js';
import type {Unchecked} from './text.js';
import type {ContributorKind} from './contributor.js';

/** What mergeInto() made of a backup and this catalog. */
export interface BackupMerge {
	books: Book[];
	/** by name */
	series: Map<string, Series>;
	authors: Map<string, Contributor>;
	narrators: Map<string, Contributor>;
	publishers: Map<string, Contributor>;
	places: Map<string, Place>;
	/** entries new to the exclusions list */
	excluded: string[];
	/** marks new to this catalog */
	notDuplicates: string[];
	added: Book[];
	updated: Book[];
	removed: Book[];
	skipped: Book[];
	conflicts: {mine: Book; theirs: Book}[];
	/**
	 * series and people the backup has under the same id as
	 *   ours but another name, which take the backup's name (when it is preferred); the merged books have it already
	 */
	renamed: {kind: NamedKind; from: string; to: string}[];
	infoAdded: string[];
	infoChanged: string[];
	infoKept: string[];
	authorsAdded: string[];
	authorsChanged: string[];
	authorsKept: string[];
	narratorsAdded: string[];
	narratorsChanged: string[];
	narratorsKept: string[];
	publishersAdded: string[];
	publishersChanged: string[];
	publishersKept: string[];
	placesAdded: string[];
	placesChanged: string[];
	placesKept: string[];
}

/**
 * A backup as write() gives it: a field per store, each the store's records by their uid, without
 * the uid; the exclusions, which have none, are a sorted list of their entries.
 */
export type BackupJSON = {version: number; exclusions: string[]} & Record<
	BackupStore,
	Record<string, Record<string, unknown>>
>;
/** the stores whose records a backup keeps by uid */
export type BackupStore = Exclude<StoreName, 'credits' | 'exclusions'>;

const isText: (v: unknown) => boolean = v => typeof v === 'string' && !!v.trim();
const isTextList: (v: unknown) => boolean = v => Array.isArray(v) && v.every(isText);
// What each field of a versioned backup's records must be, and what to call it when it isn't. The records
// are stored as they are, so a value that is none of these is refused rather than kept aside.
const SHAPES: Record<string, [(v: unknown) => boolean, string]> = {
	title: [isText, 'a text'],
	number: [isText, 'a text'],
	isbn: [isText, 'a text'],
	released: [isText, 'a text'],
	description: [isText, 'a text'],
	note: [v => typeof v === 'string', 'a text'],
	bio: [v => typeof v === 'string', 'a text'],
	url: [isText, 'a text'],
	photo: [v => typeof v === 'string' && !!Text.webHost(v.trim()), 'a web address'],
	coverUrl: [Cover.isUrl, 'an HTTP or HTTPS address'],
	portrait: [isPortrait, 'a portrait with image and source addresses'],
	owner: [isText, 'a text'],
	key: [isText, 'a text'],
	name: [isText, 'a name'],
	seriesId: [isText, 'an id'],
	authorIds: [isTextList, 'a list of ids'],
	editionIds: [isTextList, 'a list of ids'],
	narratorIds: [isTextList, 'a list of ids'],
	publisherIds: [isTextList, 'a list of ids'],
	bookIds: [isTextList, 'a list of ids'],
	placeIds: [isTextList, 'a list of ids'],
	parentIds: [isTextList, 'a list of ids'],
	creatorIds: [isTextList, 'a list of ids'],
	genres: [isTextList, 'a list of texts'],
	read: [isTextList, 'a list of dates'],
	listened: [v => typeof v === 'boolean', 'true or false'],
	reading: [Book.isReading, 'a start date and a place in the book'],
	links: [isTextList, 'a list of addresses'],
	external: [v => ExternalCatalog.isIds(v) || (Text.isObject(v) && !Object.keys(v).length), 'ids by catalog'],
	covers: [v => Text.isObject(v) && Cover.storedUrl(v) !== undefined, 'a cover map'],
	minutes: [v => typeof v === 'number', 'a number'],
	total: [v => typeof v === 'number' || v === 'many', 'a number or "many"'],
	status: [Series.isStatus, 'a series status (such as ongoing, waiting or finished)'],
};
const LEGACY_SERIES_READING = [Series.isReading, Series.READINGS.join(' or ')] as const;
// The kinds a store's records may have.
const KINDS: Partial<Record<BackupStore, string[]>> = {
	contributors: ['author', 'narrator', 'publisher'],
	marks: ['notDuplicates', 'keepSeparate', 'text'],
};
// The lists a record always has, which a backup written by hand may leave out.
const LISTS: Partial<Record<BackupStore, string[]>> = {
	books: ['authorIds', 'genres', 'read', 'editionIds'],
	editions: ['narratorIds', 'publisherIds'],
};

/** A malformed versioned backup: its message says what is wrong, for Restore and Merge to show. */
export class UnreadableBackup extends PhraseError {}

/** A backup the page can't read because a newer version of it wrote it. */
export class NewerBackup extends PhraseError {
	version: number;

	constructor(version: number) {
		super('the backup is version {version}, newer than this page reads ({reads}): reload the page to update it', {
			version,
			reads: Backup.VERSION,
		});
		this.version = version;
	}
}

/** A backup of the catalog. */
export class Backup {
	static VERSION = 12;
	static OLDEST_VERSION = 10;
	// What a backup keeps of each store's records, in this order, beside the uid the record is
	// under. The rest of a record is derived (CatalogRecords.DERIVED) and is worked out again when it is
	// saved; a book's position is its place in the backup. The exclusions are a list of their entries, sorted.
	// Credits are derived as a whole, and meta is this browser's own (its revision, the Duplicates count).
	static FIELDS: Record<BackupStore, string[]> = {
		books: [
			'title',
			'authorIds',
			'seriesId',
			'number',
			'genres',
			'placeIds',
			'read',
			'listened',
			'reading',
			'external',
			'links',
			'coverUrl',
			'editionIds',
		],
		editions: [
			'title',
			'external',
			'isbn',
			'narratorIds',
			'publisherIds',
			'released',
			'minutes',
			'description',
			'links',
			'coverUrl',
		],
		series: ['name', 'total', 'status', 'note', 'external', 'links'],
		contributors: ['kind', 'name', 'bio', 'url', 'photo', 'portrait', 'external', 'links'],
		places: ['name', 'parentIds', 'creatorIds', 'owner', 'note', 'external', 'links'],
		marks: ['kind', 'bookIds', 'editionIds', 'key'],
	};
	static STORES: BackupStore[] = ['books', 'editions', 'series', 'contributors', 'places', 'marks'];

	books: Book[];
	series: Map<string, Series>;
	authors: Map<string, Contributor>;
	narrators: Map<string, Contributor>;
	publishers: Map<string, Contributor>;
	places: Map<string, Place>;
	excluded: string[];
	notDuplicates: string[];
	marks: Mark[];
	nameIds: NameIds;

	constructor(catalog: Catalog) {
		this.books = catalog.books;
		this.series = catalog.infoByName('series');
		this.authors = catalog.infoByName('authors');
		this.narrators = catalog.infoByName('narrators');
		this.publishers = catalog.infoByName('publishers');
		this.places = catalog.infoByName('places');
		this.nameIds = catalog.nameIds;
		this.excluded = catalog.exclusions.entries;
		this.notDuplicates = catalog.markTexts();
		this.marks = [...catalog.marks.values()];
	}

	/**
	 * The catalog as Export writes it: the records IndexedDB keeps (CatalogRecords.fromCatalog),
	 * each store's by its key, with only the fields in FIELDS. Gives an id to whatever in the catalog has none.
	 */
	static write(catalog: Catalog): BackupJSON {
		const records = CatalogRecords.fromCatalog(catalog);
		const out = {version: Backup.VERSION} as BackupJSON;
		for (const store of Backup.STORES) {
			const fields = Backup.FIELDS[store];
			out[store] = Object.fromEntries(
				(records[store] as Record<string, any>[]).map(rec => [
					rec.id,
					Object.fromEntries(fields.filter(f => rec[f] !== undefined).map(f => [f, rec[f]])),
				]),
			);
		}
		out.exclusions = records.exclusions.map(x => x.entry).sort();
		return out;
	}

	/** Read a catalog from a backup in the current format. */
	static toCatalog(data: Unchecked): Catalog {
		const records = Backup.records(data);
		try {
			return CatalogRecords.toCatalog(records);
		} catch (exc) {
			throw new UnreadableBackup(Text.errorPhrase(exc), {}, {cause: exc});
		}
	}

	/** Read a backup in the current format. */
	static read(data: Unchecked): Backup {
		return new Backup(Backup.toCatalog(data));
	}

	/** Check the backup format before reading records or using a synced copy. */
	static checkVersion(data: unknown): asserts data is BackupJSON {
		if (!Text.isObject(data) || !('version' in data))
			throw new UnreadableBackup('choose a catalog backup in version {reads}', {reads: Backup.VERSION});
		const {version} = data;
		if (typeof version !== 'number' || !Number.isInteger(version) || version < 1)
			throw new UnreadableBackup('version is not a version number');
		if (version > Backup.VERSION) throw new NewerBackup(version);
		if (version < Backup.OLDEST_VERSION)
			throw new UnreadableBackup(
				'backup version {version} is no longer supported. This app reads versions {oldest} through {latest}',
				{
					version,
					oldest: Backup.OLDEST_VERSION,
					latest: Backup.VERSION,
				},
			);
	}

	/**
	 * A versioned backup's records, as IndexedDB keeps them (no derived fields or credits; a book's
	 * position is its place in the backup), validated before restoring or syncing (CatalogSync).
	 */
	static records(data: unknown): RecordSet {
		Backup.checkVersion(data);
		try {
			return Backup.parseRecords(data);
		} catch (exc) {
			throw new UnreadableBackup(Text.errorPhrase(exc), {}, {cause: exc});
		}
	}

	private static parseRecords(data: BackupJSON): RecordSet {
		const records: Record<string, Record<string, unknown>[]> = {credits: []};
		for (const store of Backup.STORES) {
			const part = data[store] === undefined ? {} : data[store];
			if (!Text.isObject(part)) throw new PhraseError('{store} is not an object', {store});
			const fields = Backup.FIELDS[store];
			const legacySeries = data.version === Backup.OLDEST_VERSION && store === 'series';
			records[store] = Object.entries(part).map(([id, value], position) => {
				if (!Text.isObject(value))
					throw new PhraseError('{store} {id} is not an object', {store, id: Text.repr(id)});
				const rec: Record<string, unknown> = {id};
				for (const list of LISTS[store] || []) rec[list] = [];
				for (const [field, v] of Object.entries(value)) {
					const legacyReading = legacySeries && field === 'reading';
					if (!fields.includes(field) && !legacyReading && !(store === 'editions' && field === 'covers'))
						throw new PhraseError('{store} {id} has a field no backup has: {field}', {
							store,
							id: Text.repr(id),
							field: Text.repr(field),
						});
					const shape = legacyReading ? LEGACY_SERIES_READING : SHAPES[field];
					if (shape && !shape[0](v))
						throw new PhraseError('{store} {id}: {field} is not {shape}', {
							store,
							id: Text.repr(id),
							field,
							shape: Text.phrase(shape[1]),
						});
					rec[field] = v;
				}
				if (store === 'series' && 'reading' in rec)
					return CatalogRecords.withSeriesStatus(rec as {status?: SeriesStatus; reading?: unknown});
				if (store === 'editions' && 'covers' in rec) {
					rec.coverUrl ??= Cover.storedUrl(rec.covers);
					delete rec.covers;
				}
				const kinds = KINDS[store];
				if (kinds && !kinds.includes(rec.kind as string))
					throw new PhraseError('{store} {id}: kind is not {kinds} or {last}', {
						store,
						id: Text.repr(id),
						kinds: kinds.slice(0, -1).join(', '),
						last: kinds[kinds.length - 1],
					});
				if (store === 'books') rec.position = position;
				return rec;
			});
		}
		const exclusions = data.exclusions === undefined ? [] : data.exclusions;
		if (!isTextList(exclusions)) throw new PhraseError('exclusions is not a list of texts');
		records.exclusions = (exclusions as string[]).map((entry, position) => ({entry, position}));
		Backup.checkNames(records as unknown as RecordSet);
		return records as unknown as RecordSet;
	}

	/**
	 * Throws when two series, two people of a kind or two places have one name (or one has none): records that can't be put together.
	 */
	static checkNames(records: RecordSet) {
		for (const [store, nameOf] of [
			['series', (r: Record<string, unknown>) => r.name],
			['contributors', (r: Record<string, unknown>) => `${r.kind} ${r.name}`],
			['places', (r: Record<string, unknown>) => r.name],
		] as const) {
			const seen = new Set();
			for (const rec of (records[store] || []) as unknown as Record<string, unknown>[]) {
				if (typeof rec.name !== 'string')
					throw new PhraseError('{store} {id} has no name', {store, id: Text.repr(rec.id)});
				if (seen.has(nameOf(rec)))
					throw new PhraseError('two {store} are named {name}', {store, name: Text.repr(rec.name)});
				seen.add(nameOf(rec));
			}
		}
	}

	/**
	 * Merge this backup, made on another device, into `catalog`, when both have changed since they were
	 * last the same (there is no common ancestor to compare with, so this works from what each side has):
	 * - a book only the backup has is added, unless the catalog excludes it (it was removed here);
	 * - a book only the catalog has stays, unless the backup newly excludes it (it was removed there);
	 * - a book both have (found as imports find books) keeps the union of their genres, dates read and
	 *   editions; where title, author or series differ, `prefer` ('mine', the default, or 'backup') wins,
	 *   and the book is listed in `conflicts`;
	 * - series info, author, narrator and publisher info and places both have keep the preferred side's; the backup's excluded books, and
	 *   its "Not duplicates" marks, are added to the catalog's.
	 * Changes nothing it is given. Returns {books, series, authors, narrators, publishers, excluded (entries new
	 * to the catalog's exclusions), notDuplicates (marks new to the catalog), added, updated, removed, skipped,
	 * conflicts: [{mine, theirs}], infoAdded, infoChanged, infoKept, and the same for authors: authorsAdded,
	 * authorsChanged, authorsKept, for narrators (narratorsAdded, ...), for publishers (publishersAdded, ...) and for
	 * places (placesAdded, ...)}.
	 */
	mergeInto(catalog: Catalog, prefer?: 'mine' | 'backup'): BackupMerge {
		const takeBackup = prefer === 'backup';
		const books = catalog.books;
		const out = books.map(b => b.clone());
		const theirBooks = this.books.map(b => b.clone());
		// copies, as the renames below change the places' parents and creators
		const copy = (x: unknown) => JSON.parse(JSON.stringify(x));
		const copied: (byName: Map<string, NamedInfo>) => Map<string, NamedInfo> = byName =>
			new Map(
				[...byName].map(([name, entry]) => [
					name,
					entry instanceof Place ? Place.fromJSON(name, copy(entry)) : entry,
				]),
			);
		const theirInfo: Record<NamedKind, Map<string, NamedInfo>> = {
			series: new Map(this.series || []),
			authors: new Map(this.authors || []),
			narrators: new Map(this.narrators || []),
			publishers: new Map(this.publishers || []),
			places: copied(this.places || new Map()),
		};
		const ourInfo: Record<NamedKind, Map<string, NamedInfo>> = {
			series: catalog.infoByName('series'),
			authors: catalog.infoByName('authors'),
			narrators: catalog.infoByName('narrators'),
			publishers: catalog.infoByName('publishers'),
			places: copied(catalog.infoByName('places')),
		};
		const renamed: BackupMerge['renamed'] = [];
		// A series or person the backup has under one of our ids is ours, renamed on one side: the preferred
		// side's name goes on the books and info of both, so they come together (unless that name is another's).
		const rename: (
			books: Book[],
			side: Record<NamedKind, Map<string, NamedInfo>>,
			kind: NamedKind,
			from: string,
			to: string,
		) => void = (list, side, kind, from, to) => {
			new Catalog({books: list}).renameEntry(kind, from, to); // renames on these books, which it holds
			const info = side[kind];
			const entry = info.get(from);
			info.delete(from);
			// a copy under the new name, as the entry is the catalog's or the backup's
			if (entry)
				info.set(
					to,
					kind === 'series'
						? Series.fromJSON(to, copy(entry))
						: kind === 'places'
							? Place.fromJSON(to, copy(entry))
							: Contributor.fromJSON(to, copy(entry)),
				);
			// the places name places (the ones they are part of) and authors (their creators) too
			const swap: (names: string[]) => string[] = names => [...new Set(names.map(x => (x === from ? to : x)))];
			for (const s of side.places.values())
				if (s instanceof Place) {
					if (kind === 'places') s.parents = swap(s.parents);
					if (kind === 'authors') s.creators = swap(s.creators);
				}
		};
		for (const kind of Catalog.NAMED_KINDS) {
			for (const [theirName, id] of this.nameIds[kind]) {
				const ourName = catalog.nameOf(kind, id);
				if (ourName === undefined || ourName === theirName) continue;
				if (takeBackup) {
					if (catalog.nameIds[kind].has(theirName)) continue;
					rename(out, ourInfo, kind, ourName, theirName);
					renamed.push({kind, from: ourName, to: theirName});
				} else if (!this.nameIds[kind].has(ourName)) rename(theirBooks, theirInfo, kind, theirName, ourName);
			}
		}
		const result: Omit<BackupMerge, 'books' | 'series' | 'authors' | 'narrators' | 'publishers' | 'places'> = {
			renamed,
			added: [],
			updated: [],
			removed: [],
			skipped: [],
			conflicts: [],
			infoAdded: [],
			infoChanged: [],
			infoKept: [],
			authorsAdded: [],
			authorsChanged: [],
			authorsKept: [],
			narratorsAdded: [],
			narratorsChanged: [],
			narratorsKept: [],
			publishersAdded: [],
			publishersChanged: [],
			publishersKept: [],
			placesAdded: [],
			placesChanged: [],
			placesKept: [],
			excluded: [],
			notDuplicates: [],
		};

		const ours = catalog.exclusions.clone();
		const theirsOnly = new Exclusions();
		result.excluded = (this.excluded || []).map(e => ours.add(e)).filter(e => typeof e === 'string');
		result.excluded.forEach(e => theirsOnly.add(e));
		const oursMarks = new Set(catalog.markTexts());
		result.notDuplicates = Duplicates.parseMarks(this.notDuplicates.join('\n')).filter(k => !oursMarks.has(k));

		// Each key leads to every book that has it: a box set's titles share their edition's ASIN.
		const index: Map<string, number[]> = new Map();
		// a box set's edition is on each of its titles, and its title is the set's (Book.alternativeTitles)
		const shared = Book.sharedEditionTest(out);
		const theirsShared = Book.sharedEditionTest(theirBooks);
		const indexBook = (i: number) =>
			out[i].keys(shared).forEach(k => {
				const list = index.get(k);
				if (!list) index.set(k, [i]);
				else if (!list.includes(i)) list.push(i);
			});
		out.forEach((b, i) => indexBook(i));
		const matched: Set<number> = new Set();
		const label = (b: Book) => JSON.stringify([b.title, b.authors, b.series || '', b.number || '']);
		// A book of the backup is one of ours by the id it is stored under (a backup of this catalog, or of
		// one restored from it), else by its title first, then its place in a series, then its ids (which a
		// box set's titles share), and each of ours matches one book of the backup at most.
		const byId = new Map(out.map((b, i) => [b.id, i]));
		const findOurs = (book: Book) => {
			const same = book.id === undefined ? undefined : byId.get(book.id);
			if (same !== undefined && !matched.has(same)) return same;
			const rank = (k: string) => (k.startsWith('["title"') ? 0 : k.startsWith('["series"') ? 1 : 2);
			for (const k of book.lookupKeys(theirsShared).sort((x, y) => rank(x) - rank(y))) {
				const i = (index.get(k) || []).find(x => !matched.has(x));
				if (i !== undefined) return i;
			}
		};

		for (const theirs of theirBooks) {
			const i = findOurs(theirs);
			if (i === undefined) {
				if (catalog.exclusions.covers(theirs)) {
					result.skipped.push(theirs);
					continue;
				}
				out.push(theirs.clone());
				result.added.push(out[out.length - 1]);
				indexBook(out.length - 1);
				continue;
			}
			matched.add(i);
			const mine = out[i];
			if (label(mine) !== label(theirs)) result.conflicts.push({mine: mine.clone(), theirs});
			const merged = Book.merge(takeBackup ? [theirs, mine] : [mine, theirs]);
			merged.id = mine.id; // still our book, whichever side's values won
			// an edition without ids that both sides have is still one edition
			const seen = new Set();
			merged.editions = merged.editions.filter(x => {
				const k = JSON.stringify(Edition.KEYS.map(f => x.value(f)));
				return !seen.has(k) && !!seen.add(k);
			});
			if (merged.text() === mine.text()) continue;
			out[i] = merged;
			if (!result.updated.includes(merged)) result.updated.push(merged);
			indexBook(i);
		}

		const kept = out.filter((b, i) => {
			const gone = i < books.length && !matched.has(i) && theirsOnly.covers(b);
			if (gone) result.removed.push(b);
			return !gone;
		});

		// entries only the backup has are added; where both differ, the preferred side's is kept
		const mergeEntries = <V>(
			ours: Map<string, V>,
			theirs: Map<string, V> | null,
			added: string[],
			changed: string[],
			keptOurs: string[],
		): Map<string, V> => {
			const out = new Map(ours);
			for (const [name, entry] of theirs || []) {
				if (!out.has(name)) {
					out.set(name, entry);
					added.push(name);
				} else if (JSON.stringify(out.get(name)) !== JSON.stringify(entry)) {
					if (takeBackup) {
						out.set(name, entry);
						changed.push(name);
					} else keptOurs.push(name);
				}
			}
			return out;
		};
		const series = mergeEntries(
			ourInfo.series,
			this.series && theirInfo.series,
			result.infoAdded,
			result.infoChanged,
			result.infoKept,
		) as Map<string, Series>;
		const people: (
			kind: ContributorKind,
			added: string[],
			changed: string[],
			keptOurs: string[],
		) => Map<string, Contributor> = (kind, added, changed, keptOurs) =>
			mergeEntries(ourInfo[kind], this[kind] && theirInfo[kind], added, changed, keptOurs) as Map<
				string,
				Contributor
			>;
		const authors = people('authors', result.authorsAdded, result.authorsChanged, result.authorsKept);
		const narrators = people('narrators', result.narratorsAdded, result.narratorsChanged, result.narratorsKept);
		const publishers = people(
			'publishers',
			result.publishersAdded,
			result.publishersChanged,
			result.publishersKept,
		);
		const places = mergeEntries(
			ourInfo.places,
			this.places && theirInfo.places,
			result.placesAdded,
			result.placesChanged,
			result.placesKept,
		) as Map<string, Place>;
		return {...result, books: kept, series, authors, narrators, publishers, places};
	}
}
