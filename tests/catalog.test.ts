// Tests for the catalog's classes (public/modules): tidying, validation, the Audible and Goodreads readers,
// the merge, comparisons, duplicates, backups and Hardcover.
// Run with:  make test
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import {fileURLToPath} from 'node:url';
import {Text, PhraseError} from '#app/modules/text.js';
import {Isbn} from '#app/modules/isbn.js';
import {Edition} from '#app/modules/edition.js';
import {ExternalCatalog} from '#app/modules/external-catalog.js';
import type {ExternalKind} from '#app/modules/external-catalog.js';
import {Book} from '#app/modules/book.js';
import {Series} from '#app/modules/series.js';
import {Contributor} from '#app/modules/contributor.js';
import {Place} from '#app/modules/place.js';
import {Exclusions} from '#app/modules/exclusions.js';
import {DeviceSetup} from '#app/modules/device-setup.js';
import {Validator} from '#app/modules/validator.js';
import {Merger} from '#app/modules/merger.js';
import type {MergeOptions} from '#app/modules/merger.js';
import {Duplicates} from '#app/modules/duplicates.js';
import {Backup, NewerBackup} from '#app/modules/backup.js';
import {BackupV1} from '../public/modules/backup-v1.js';
import {Catalog} from '#app/modules/catalog.js';
import {CatalogStats} from '#app/modules/catalog-stats.js';
import {Comparison} from '#app/modules/comparison.js';
import {MultiComparison} from '#app/modules/multi-comparison.js';
import {BookReview} from '#app/modules/book-review.js';
import {Csv} from '#app/modules/csv.js';
import {Cover} from '#app/modules/cover.js';
import {AudibleImporter} from '#app/modules/audible-importer.js';
import {GoodreadsImporter} from '#app/modules/goodreads-importer.js';
import {GoodreadsExporter} from '#app/modules/goodreads-exporter.js';
import {HardcoverClient} from '#app/modules/hardcover-client.js';
import {HardcoverSync} from '#app/modules/hardcover-sync.js';
import {AudiobookdbClient} from '#app/modules/audiobookdb-client.js';
import {AudiobookdbSync} from '#app/modules/audiobookdb-sync.js';
import {CatalogRecords} from '#app/modules/catalog-records.js';
import {CatalogSync, WrongPassphrase, UnrelatedCatalogs} from '#app/modules/catalog-sync.js';
import {CatalogLookup} from '#app/modules/catalog-lookup.js';
import {EntryLookup} from '#app/modules/entry-lookup.js';
import {CatalogConnectors} from '#app/modules/catalog-connectors.js';
import {CatalogClient} from '#app/modules/catalog-client.js';
import {ShelfSync} from '#app/modules/shelf-sync.js';
import {FileImporter} from '#app/modules/file-importer.js';
import {FileExporter} from '#app/modules/file-exporter.js';
import {BookSource} from '#app/modules/book-source.js';
import {OpenLibrarySource} from '#app/modules/open-library-source.js';
import {WikidataSource} from '#app/modules/wikidata-source.js';
import {HardcoverSource} from '#app/modules/hardcover-source.js';
import {AudibleSource} from '#app/modules/audible-source.js';
import {AudibleClient} from '#app/modules/audible-client.js';
import {AudibleSync} from '#app/modules/audible-sync.js';
import {AudiobookdbSource} from '#app/modules/audiobookdb-source.js';
import {CatalogDatabase, CatalogConflict, MemoryReader} from '#app/modules/catalog-database.js';
import type {NameIds} from '#app/modules/catalog.js';
import type {ShelfComparison} from '#app/modules/shelf-sync.js';
import type {DifferenceOptions} from '#app/modules/comparison.js';
import type {ComparedSource} from '#app/modules/multi-comparison.js';
import type {EntryKind, EntryQuery, EntryAnswer} from '#app/modules/book-source.js';
import type {Phrase} from '#app/modules/text.js';
import {
	commonsPortraitResponse,
	fakeCatalogs,
	fakeProxyCatalogs,
	fakeAudiobookdb,
	audiobookdbState,
	openCatalogState,
} from './fake-catalogs.ts';
import {fakeHardcover, hardcoverState} from './fake-hardcover.ts';
import {FakeIndexedDB, FakeKeyRange} from './fake-indexeddb.ts';

// Books are written here as they are stored ({t, a, s, sn, ..., e}), and compared that way: json() gives
// what toJSON() writes, so a Book, an Edition or a report of them compares with the stored form.
const json = (x: any) => JSON.parse(JSON.stringify(x));
// a module's message (a Phrase) in American English, as the tests compare it
const en = (phrase: any) => Text.filled(phrase, false);
// the Check's messages in English: Validator's, with what it found as text
const english = (found: any): any =>
	Array.isArray(found) ? found.map(en) : {errors: found.errors.map(en), warnings: found.warnings.map(en)};
const Check = {
	validate: (...args: Parameters<typeof Validator.validate>) => english(Validator.validate(...args)),
	check: (...args: Parameters<typeof Validator.check>) => english(Validator.check(...args)),
	bookErrors: (...args: Parameters<typeof Validator.bookErrors>) => english(Validator.bookErrors(...args)),
	validateContributors: (...args: Parameters<typeof Validator.validateContributors>) =>
		english(Validator.validateContributors(...args)),
};
const B = (rec: any) => Book.fromJSON(rec);
const Bs = (recs: any[]): Book[] => recs.map(B);
const E = (rec: any) => Edition.fromJSON(rec);
const book = (t: string, a = 'Author', extra: Record<string, any> = {}): Record<string, any> => ({t, a: [a], ...extra});
// A book's editions: ed({ ext: { 'audible.com': 'B1' } }, { ext: { goodreads: '7' } }) -> { e: [{ ext: { 'audible.com': 'B1' } }, { ext: { goodreads: '7' } }] }
const ed = (...editions: object[]) => ({e: editions});
// The merge of imports, on books as stored: `books` gains what `incoming` has (changed in place, as stored),
// and the report lists books as stored.
const merge = (books: any[], incoming: any[], exclusions?: Exclusions | null, opts?: MergeOptions) => {
	const list = Bs(books);
	const report = new Merger(list, exclusions ?? undefined, opts).merge(Bs(incoming));
	books.splice(0, books.length, ...json(list));
	return json(report);
};
// Merge a backup (as Export writes it) into a catalog made of books, series info, exclusions, marks and
// author info as stored; returns what Backup.mergeInto() made, as stored.
const mergeBackup = (
	books: any[],
	info: any,
	exclusions: Exclusions | null,
	backup: unknown,
	prefer?: 'mine' | 'backup',
	notDuplicates?: Iterable<string>,
	authors?: any,
) => {
	const catalog = Backup.toCatalog({
		books,
		seriesInfo: info,
		authors: authors || {},
		excluded: exclusions ? exclusions.entries : [],
		notDuplicates: [...(notDuplicates || [])],
	});
	const m = Backup.read(backup).mergeInto(catalog, prefer);
	return {...json(m), seriesInfo: json(Object.fromEntries(m.series)), authors: json(Object.fromEntries(m.authors))};
};
// "Not duplicates" marks as text (a backup's), as the catalog keeps them.
const textMarks = (texts: string[]) =>
	new Map(texts.map((t: any) => [Duplicates.textMark(t).id, Duplicates.textMark(t)]));
// The duplicate groups among books as stored, but for those `marks` (as text) keep apart.
const findDuplicates = (books: any[], marks: string[] = []) => new Duplicates(Bs(books), textMarks(marks)).groups();

// A comparison with only what MultiComparison reads of one: the books it read and what they gain.
const comparisonOf = (incoming: Book[], comparison: unknown) => ({incoming, comparison}) as unknown as ShelfComparison;
// The fake IndexedDB, as the database sees it: it does what the database asks of a browser's.
const asIndexedDB = (fake: FakeIndexedDB) => fake as unknown as IDBFactory;
const asKeyRange = FakeKeyRange as unknown as typeof IDBKeyRange;

// ------------------------------------------------------------------ external catalogs
test('external catalogs: an id gives the address of its page, and the address gives the id back', () => {
	const pages = [
		['audible.com', 'edition', 'B0SALTROAD', 'https://www.audible.com/pd/B0SALTROAD'],
		['audible.co.uk', 'series', 'B0SERIES01', 'https://www.audible.co.uk/series/B0SERIES01'],
		['audible.de', 'author', 'B0AUTHOR01', 'https://www.audible.de/author/B0AUTHOR01'],
		['audible.com', 'narrator', 'Cy Hale', 'https://www.audible.com/search?searchNarrator=Cy%20Hale'],
		['audible.com', 'publisher', 'Gull Audio', 'https://www.audible.com/search?searchProvider=Gull%20Audio'],
		['amazon.com', 'edition', 'B0AMAZON01', 'https://www.amazon.com/dp/B0AMAZON01'],
		['amazon.co.uk', 'author', 'B0AUTHOR02', 'https://www.amazon.co.uk/stores/author/B0AUTHOR02'],
		['goodreads', 'book', '99', 'https://www.goodreads.com/work/editions/99'],
		['goodreads', 'edition', '4242', 'https://www.goodreads.com/book/show/4242'],
		['goodreads', 'series', '90001', 'https://www.goodreads.com/series/90001'],
		['goodreads', 'author', '7', 'https://www.goodreads.com/author/show/7'],
		['hardcover', 'book', '77', 'https://hardcover.app/id/book/77'],
		['hardcover', 'edition', '501', 'https://hardcover.app/id/edition/501'],
		['hardcover', 'series', '3101', 'https://hardcover.app/id/series/3101'],
		['hardcover', 'author', '4101', 'https://hardcover.app/id/author/4101'],
		['hardcover', 'narrator', '4102', 'https://hardcover.app/id/author/4102'],
		['hardcover', 'publisher', '5101', 'https://hardcover.app/id/publisher/5101'],
		// the name in the address, kept when Hardcover couldn't be asked for the number
		['hardcover', 'series', 'gull-isle', 'https://hardcover.app/series/gull-isle'],
		['hardcover', 'author', 'ann-vale', 'https://hardcover.app/authors/ann-vale'],
		['hardcover', 'publisher', 'gull-audio', 'https://hardcover.app/publishers/gull-audio'],
		['audiobookdb', 'book', '37kLciJjQmfe', 'https://audiobookdb.org/books/37kLciJjQmfe'],
		['audiobookdb', 'edition', 'Kx7UDyK3gMqj', 'https://audiobookdb.org/releases/Kx7UDyK3gMqj'],
		['audiobookdb', 'series', 'TBkgA6tChmbN', 'https://audiobookdb.org/series/TBkgA6tChmbN'],
		['audiobookdb', 'author', 'GRNdEqe6PKeT', 'https://audiobookdb.org/people/GRNdEqe6PKeT'],
		['audiobookdb', 'narrator', 'PbnjmUVRGawK', 'https://audiobookdb.org/people/PbnjmUVRGawK'],
		['audiobookdb', 'publisher', 'LWDgFn3knbiB', 'https://audiobookdb.org/publishers/LWDgFn3knbiB'],
		['openlibrary', 'book', 'OL123W', 'https://openlibrary.org/works/OL123W'],
		['openlibrary', 'edition', 'OL456M', 'https://openlibrary.org/books/OL456M'],
		['openlibrary', 'author', 'OL789A', 'https://openlibrary.org/authors/OL789A'],
		['isfdb', 'book', '194342', 'https://www.isfdb.org/cgi-bin/title.cgi?194342'],
		['isfdb', 'edition', '1039718', 'https://www.isfdb.org/cgi-bin/pl.cgi?1039718'],
		['isfdb', 'series', '512', 'https://www.isfdb.org/cgi-bin/pe.cgi?512'],
		['isfdb', 'author', '77', 'https://www.isfdb.org/cgi-bin/ea.cgi?77'],
		['isfdb', 'publisher', '54977', 'https://www.isfdb.org/cgi-bin/publisher.cgi?54977'],
		[
			'bookbrainz',
			'book',
			'0a1b2c3d-0000-4000-8000-000000000001',
			'https://bookbrainz.org/work/0a1b2c3d-0000-4000-8000-000000000001',
		],
		[
			'bookbrainz',
			'edition',
			'0a1b2c3d-0000-4000-8000-000000000002',
			'https://bookbrainz.org/edition/0a1b2c3d-0000-4000-8000-000000000002',
		],
		[
			'bookbrainz',
			'series',
			'0a1b2c3d-0000-4000-8000-000000000003',
			'https://bookbrainz.org/series/0a1b2c3d-0000-4000-8000-000000000003',
		],
		[
			'bookbrainz',
			'narrator',
			'0a1b2c3d-0000-4000-8000-000000000004',
			'https://bookbrainz.org/author/0a1b2c3d-0000-4000-8000-000000000004',
		],
		[
			'bookbrainz',
			'publisher',
			'0a1b2c3d-0000-4000-8000-000000000005',
			'https://bookbrainz.org/publisher/0a1b2c3d-0000-4000-8000-000000000005',
		],
		['wikidata', 'book', 'Q1001', 'https://www.wikidata.org/wiki/Q1001'],
		['wikidata', 'narrator', 'Q1002', 'https://www.wikidata.org/wiki/Q1002'],
		['wikidata', 'publisher', 'Q1003', 'https://www.wikidata.org/wiki/Q1003'],
	];
	for (const [catalog, kind, id, url] of pages as [string, ExternalKind, string, string][]) {
		assert.equal(ExternalCatalog.url(catalog, kind, id), url, `${catalog} ${kind}`);
		assert.deepEqual(ExternalCatalog.fromAddress(url, kind), {catalog, id}, url);
	}
	// the forms people paste: with a title, a query, without www or the scheme, on the phone site
	for (const [text, kind, catalog, id] of [
		[
			'https://www.audible.co.uk/pd/The-Salt-Road-Audiobook/b0saltroad?qid=1',
			'edition',
			'audible.co.uk',
			'B0SALTROAD',
		],
		['amazon.de/gp/product/B0AMAZON02', 'edition', 'amazon.de', 'B0AMAZON02'],
		[
			'https://www.audible.com/series/The-Lantern-Coast-Audiobooks/B0SERIES01?ref=x',
			'series',
			'audible.com',
			'B0SERIES01',
		],
		['https://www.audible.com/author/Ann-Vale/B0AUTHOR01', 'author', 'audible.com', 'B0AUTHOR01'],
		['https://www.audible.com/search?keywords=x&searchNarrator=Cy+Hale', 'narrator', 'audible.com', 'Cy Hale'],
		['https://m.goodreads.com/book/show/4242-the-salt-road', 'edition', 'goodreads', '4242'],
		['goodreads.com/author/show/7.Ann_Vale', 'author', 'goodreads', '7'],
		['https://hardcover.app/books/the-salt-road/editions/501', 'edition', 'hardcover', '501'],
		['https://hardcover.app/id/authors/4101/collections', 'author', 'hardcover', '4101'],
		['hardcover.app/authors/ann-vale/books?page=2', 'author', 'hardcover', 'ann-vale'],
		['https://openlibrary.org/works/OL123W/The_Salt_Road?edition=x', 'book', 'openlibrary', 'OL123W'],
		['audiobookdb.org/releases/Kx7UDyK3gMqj/', 'edition', 'audiobookdb', 'Kx7UDyK3gMqj'],
		['openlibrary.org/books/ol456m', 'edition', 'openlibrary', 'OL456M'],
		['http://www.isfdb.org/cgi-bin/publisher.cgi?54977=', 'publisher', 'isfdb', '54977'],
		['isfdb.org/cgi-bin/title.cgi?194342', 'book', 'isfdb', '194342'],
		['https://m.wikidata.org/wiki/q1002', 'narrator', 'wikidata', 'Q1002'],
		['http://www.wikidata.org/entity/Q1001', 'book', 'wikidata', 'Q1001'],
	] as [string, ExternalKind, string, string][])
		assert.deepEqual(ExternalCatalog.fromAddress(text, kind), {catalog, id}, text);
	// a page of another kind, another site, or no address at all names nothing
	for (const [text, kind] of [
		['https://www.goodreads.com/book/show/4242', 'series'],
		['https://hardcover.app/books/the-salt-road', 'edition'],
		['https://www.kobo.com/dp/B0SALTROAD', 'edition'],
		['B0SALTROAD', 'edition'],
		['', 'author'],
		['https://www.goodreads.com/author/show/ann', 'author'],
		['https://www.isfdb.org/cgi-bin/title.cgi?194342', 'edition'],
		['https://openlibrary.org/works/OL123M', 'book'],
		['https://www.wikidata.org/wiki/Q1001', 'edition'],
		['https://audiobookdb.org/books/37kLciJjQmfe', 'edition'],
		['https://audiobookdb.org/releases/37kLciJjQmf', 'edition'],
	] as [string, ExternalKind][])
		assert.equal(ExternalCatalog.fromAddress(text, kind), null, text);
	// Goodreads has no publisher pages, so no publisher ids
	assert.equal(ExternalCatalog.url('goodreads', 'publisher', '1'), null);
	assert.equal(ExternalCatalog.siteOf('https://hardcover.app/books/the-salt-road'), 'hardcover');
	assert.equal(ExternalCatalog.siteOf('https://example.com/hardcover.app'), null);
	assert.equal(ExternalCatalog.siteOf('https://www.isfdb.org/cgi-bin/ea.cgi?77'), 'isfdb');
	// a Wikidata item doesn't say whether it is a book or an edition, so it is only ever the book's
	assert.equal(ExternalCatalog.url('wikidata', 'edition', 'Q1'), null);
	// every catalog says what it is
	for (const def of ExternalCatalog.ALL) assert.ok(def.description && Object.keys(def.kinds).length, def.key);
});

test('external catalogs: a Hardcover series or person is kept by its number, or by the name in its address as a fallback', () => {
	assert.ok(
		ExternalCatalog.isId('hardcover', 'author', '4101') && ExternalCatalog.isId('hardcover', 'author', 'ann-vale'),
	);
	assert.ok(!ExternalCatalog.isFallbackId('hardcover', 'author', '4101'));
	assert.ok(ExternalCatalog.isFallbackId('hardcover', 'publisher', 'gull-audio'));
	assert.ok(!ExternalCatalog.isFallbackId('hardcover', 'book', 'tidewater'), 'a book has no fallback');
	assert.ok(!ExternalCatalog.isId('hardcover', 'series', 'not a slug'));
	assert.deepEqual(ExternalCatalog.readId('ann-vale', 'narrator', 'hardcover'), {
		catalog: 'hardcover',
		id: 'ann-vale',
	});
	assert.deepEqual(
		ExternalCatalog.problems({hardcover: 'ann-vale'}, 'author'),
		{errors: [], warnings: []},
		'a name kept before is still fine',
	);
});

test('HardcoverClient.idBySlug finds the number of a series, author or publisher by the name in its address', async () => {
	const hc = fakeHardcover(hardcoverState());
	const client = new HardcoverClient(hc.fetch, 'tok-123', async () => {});
	assert.deepEqual(await HardcoverClient.idBySlug(client, 'series', 'the-lantern-coast'), {
		id: '3101',
		name: 'The Lantern Coast',
	});
	assert.deepEqual(
		await HardcoverClient.idBySlug(client, 'narrator', 'w-ashcombe'),
		{id: '4101', name: 'W. Ashcombe'},
		'one merged into another is that one',
	);
	assert.deepEqual(await HardcoverClient.idBySlug(client, 'publisher', 'kestrel-row-audio'), {
		id: '5101',
		name: 'Kestrel Row Audio',
	});
	assert.equal(await HardcoverClient.idBySlug(client, 'author', 'nobody'), null);
	assert.deepEqual(
		hc.sent.map(s => s.query.split('(')[0]),
		['query SeriesBySlug', 'query AuthorBySlug', 'query PublisherBySlug', 'query AuthorBySlug'],
	);
	await assert.rejects(
		HardcoverClient.idBySlug(new HardcoverClient(hc.fetch, 'bad', async () => {}), 'author', 'x'),
		/refused your token/,
	);
});

test('external catalogs: a form field takes an id or an address, and ids are tidied and checked', () => {
	assert.deepEqual(ExternalCatalog.readId(' 4242 ', 'edition', 'goodreads'), {catalog: 'goodreads', id: '4242'});
	assert.deepEqual(
		ExternalCatalog.readId('https://www.goodreads.com/book/show/4242.The_Salt_Road', 'edition', 'goodreads'),
		{catalog: 'goodreads', id: '4242'},
	);
	assert.equal(
		ExternalCatalog.readId('https://hardcover.app/id/edition/501', 'edition', 'goodreads'),
		null,
		"another catalog's address",
	);
	assert.deepEqual(
		ExternalCatalog.readId('https://www.audible.co.uk/author/Ann-Vale/B0AUTHOR01', 'author', 'audible'),
		{catalog: 'audible.co.uk', id: 'B0AUTHOR01'},
		'the site the address is on',
	);
	assert.deepEqual(ExternalCatalog.tidy({goodreads: ' 7 ', 'audible.com': 'B0X'}), {
		'audible.com': 'B0X',
		goodreads: '7',
	});
	assert.deepEqual(ExternalCatalog.problems({hardcover: 'x'}, 'book').errors.map(en), [
		"'x' is not Hardcover's id of a book",
	]);
	assert.deepEqual(ExternalCatalog.problems({hardcover: 'ann-vale'}, 'author'), {errors: [], warnings: []});
	assert.deepEqual(ExternalCatalog.readId('ol456m', 'edition', 'openlibrary'), {
		catalog: 'openlibrary',
		id: 'OL456M',
	});
	assert.deepEqual(ExternalCatalog.readId('q1001', 'series', 'wikidata'), {catalog: 'wikidata', id: 'Q1001'});
	assert.deepEqual(ExternalCatalog.problems({openlibrary: 'OL123W', wikidata: 'Q1'}, 'edition').errors.map(en), [
		"'OL123W' is not Open Library's id of an edition",
		'Wikidata has no edition pages, so no edition id',
	]);
});

test('external catalogs: an entry keeps only the ids that are texts, and a stored record its tidy ids and links', () => {
	assert.deepEqual(ExternalCatalog.tidyIds({' GoodReads ': ' 7 ', hardcover: ' ', 'audible.com': 42}), {
		goodreads: '7',
	});
	assert.deepEqual(ExternalCatalog.tidyIds('B0X'), {}, 'not an object');
	const rec: Record<string, any> = {
		t: '  The  Salt Road ',
		d: 2020,
		x: ' kept ',
		ext: {goodreads: ' 7 '},
		links: [' ', 'https://example.com/salt-road'],
	};
	ExternalCatalog.tidyStored(rec, ['t', 'd']);
	assert.equal(
		JSON.stringify(rec),
		'{"t":"The Salt Road","d":2020,"x":" kept ","ext":{"goodreads":"7"},"links":["https://example.com/salt-road"]}',
	);
	const noLinks: Record<string, any> = {links: ['  ']};
	ExternalCatalog.tidyStored(noLinks, []);
	assert.deepEqual(noLinks, {}, 'no links left is no links');
});

test('stored entries: the keys in order, else what was kept aside, then the rest kept aside', () => {
	const values: Record<string, unknown> = {a: 1, c: 3};
	const json = Text.storedJSON(['c', 'b', 'a'], k => values[k], {z: 'z', b: 'kept', a: 'old'});
	assert.equal(JSON.stringify(json), '{"c":3,"b":"kept","a":1,"z":"z"}');
	assert.deepEqual(
		Text.storedJSON(['a'], () => undefined, {}),
		{},
	);
	assert.deepEqual(Text.tidyLinkTexts([' example.com/a ', 7, 'https://example.com/a', '']), [
		'https://example.com/a',
	]);
	assert.deepEqual(Text.tidyLinkTexts('example.com/a'), [], 'not a list');
});

// ------------------------------------------------------------------ data
const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const DATA = path.join(root, 'sample');
const read = (file: any) => fs.readFileSync(file, 'utf8').replace(/\r\n/g, '\n');
const loadBooks = (file: any) => BackupV1.fixBooks(JSON.parse(read(file)));
const loadSeriesInfo = (file: any) => JSON.parse(read(file));
const loadContributors = (file: any) => JSON.parse(read(file));

test('demo data validates without errors or warnings', () => {
	assert.deepEqual(
		Check.validate(loadBooks(path.join(DATA, 'books.json')), loadSeriesInfo(path.join(DATA, 'series-info.json'))),
		{errors: [], warnings: []},
	);
	for (const kind of ['authors', 'narrators', 'publishers'] as const) {
		assert.deepEqual(
			Check.validateContributors(kind, loadContributors(path.join(DATA, `${kind}.json`))),
			{errors: [], warnings: []},
			kind,
		);
	}
});

test('demo data has what the smoke test needs', () => {
	const books = loadBooks(path.join(DATA, 'books.json'));
	assert.ok(
		books.some((b: any) => !b.s),
		'needs standalone books',
	);
	assert.ok(
		books.some((b: any) => b.s),
		'needs series',
	);
});

// ------------------------------------------------------------------ model
test('series names: spelling variants are one series, different series stay apart', () => {
	const variants = ['Ember Coast', 'Ember Coast Series', 'The Ember-Coast series', 'ember coast'];
	assert.equal(new Set(variants.map(Series.norm)).size, 1);
	assert.equal(Series.norm('Salt-Marsh Hollow'), Series.norm('Salt Marsh Hollow'));
	assert.notEqual(Series.norm('The Harbor Guild'), Series.norm('The Ridge Guild'));
});

test('series names without a key ("Series", only punctuation) are never folded onto each other', () => {
	assert.deepEqual(['Series', 'The Series', '!!!'].map(Series.norm), ['', '', '']);
	// an import keeps the name it came with
	const books = [book('One', 'Ann Vale', {s: 'Series', sn: '1'})];
	const report = merge(books, [book('Two', 'Bo Reed', {s: '!!!', sn: '1'})]);
	assert.deepEqual(
		report.added.map((b: any) => b.s),
		['!!!'],
	);
	assert.deepEqual(
		books.map(b => b.s),
		['Series', '!!!'],
	);
	// and a comparison doesn't spell one as the other
	assert.equal(Comparison.seriesSpellings(Bs(books)).size, 0);
	// a name with a key still takes the spelling in use
	const coast = [book('Low Tide', 'Ann Vale', {s: 'Ember Coast', sn: '1'})];
	merge(coast, [book('High Tide', 'Ann Vale', {s: 'The Ember-Coast series', sn: '2'})]);
	assert.deepEqual(
		coast.map(b => b.s),
		['Ember Coast', 'Ember Coast'],
	);
});

test('filling in an edition leaves ids that were kept aside as they are, for the Check', () => {
	const kept = E({ext: {goodreads: 5}, n: ['Ann Vale']});
	assert.deepEqual(kept.fillFrom(E({ext: {'audible.com': 'B0BBBBBBBB'}, d: '2021'})), ['d']);
	assert.deepEqual(json(kept), {ext: {goodreads: 5}, n: ['Ann Vale'], d: '2021'});
	// ids that are ids gain the catalogs they lack
	const fine = E({ext: {goodreads: '5'}});
	assert.deepEqual(fine.fillFrom(E({ext: {'audible.com': 'B0BBBBBBBB', goodreads: '6'}})), ['ext:audible.com']);
	assert.deepEqual(json(fine), {ext: {'audible.com': 'B0BBBBBBBB', goodreads: '5'}});
});

test("Search's matching: a name that starts with what was typed first, then a word that does, then anywhere; the parts marked", () => {
	assert.equal(Text.matchRank('salt road', 'salt'), 0);
	assert.equal(Text.matchRank('murder at the marmalade fair', 'mar'), 1);
	assert.equal(Text.matchRank('hollis marr', 'arr'), 2);
	assert.equal(Text.matchRank('hollis marr', 'quenby'), -1);
	assert.equal(Text.matchRank('hollis marr', ''), -1, 'nothing typed matches nothing');
	assert.deepEqual(Text.matchParts('The Salt Road', 'salt'), [
		['The ', false],
		['Salt', true],
		[' Road', false],
	]);
	// every place it is, in the name's own case
	assert.deepEqual(Text.matchParts('Marisol Mar', ' mar '), [
		['Mar', true],
		['isol ', false],
		['Mar', true],
	]);
	assert.deepEqual(Text.matchParts('Тихая гавань', 'ГАВ'), [
		['Тихая ', false],
		['гав', true],
		['ань', false],
	]);
	assert.deepEqual(Text.matchParts('The Salt Road', 'pepper'), [['The Salt Road', false]]);
	assert.deepEqual(Text.matchParts('The Salt Road', ''), [['The Salt Road', false]]);
	// a letter whose lower case is longer (İ) would put the marks in the wrong place: none, then
	assert.deepEqual(Text.matchParts('İlvara Tides', 'tides'), [['İlvara Tides', false]]);
});

test('titles, authors and series in other scripts are told apart, and accents are forgiven', () => {
	assert.notEqual(Text.norm('Серый маяк'), Text.norm('Тихая гавань'));
	assert.equal(Text.norm('Тихая  Гавань!'), 'тихая гавань');
	assert.equal(Text.norm('Café Éclair'), Text.norm('Cafe Eclair'));
	assert.notEqual(Series.norm('Ледяной путь'), Series.norm('Звёздный берег'));
	assert.equal(Series.norm('Ледяной путь series'), Series.norm('Ледяной-путь'));
	assert.notEqual(Book.firstAuthor('Ивана Полярная'), Book.firstAuthor('Олег Северный'));

	// an import adds a second book in another script, keeps its own series, and sees no duplicates
	const books = [{t: 'Серый маяк', a: ['Ивана Полярная'], s: 'Ледяной путь', sn: '1'}];
	const report = merge(books, [
		{t: 'Тихая гавань', a: ['Олег Северный'], s: 'Звёздный берег', sn: '1'},
		{t: 'Серый маяк', a: ['Ивана Полярная']},
	]);
	assert.equal(report.added.length, 1);
	assert.equal(report.matched, 1);
	assert.deepEqual(
		books.map(b => b.s),
		['Ледяной путь', 'Звёздный берег'],
	);
	assert.deepEqual(findDuplicates(books), []);
	assert.deepEqual(
		findDuplicates([
			{t: '漂流する灯台', a: ['北村 灯']},
			{t: '静かな港', a: ['北村 灯']},
		]),
		[],
	);
});

test('a title of only symbols matches nothing', () => {
	const books = [{t: '???', a: ['Ann Vale']}];
	assert.equal(merge(books, [{t: '!!!', a: ['Ann Vale']}]).added.length, 1);
	assert.deepEqual(findDuplicates(books), []);
	assert.ok(!Exclusions.parse('?? | Ann Vale').covers(B({t: '!!', a: ['Ann Vale']})));
});

test('"Not duplicates" marks made before other scripts were told apart still count', () => {
	const books = Bs([
		{t: 'Sömnens hamn', a: ['Åsa Ek']},
		{t: 'Sömnens  hamn', a: ['Åsa Ek'], s: 'Ö'},
	]);
	assert.equal(new Duplicates(books).groups().length, 1);
	const old = Duplicates.pairKey(books[0], books[1], (t: any) =>
		String(t || '')
			.toLowerCase()
			.replace(/[^a-z0-9]+/g, ' ')
			.trim(),
	);
	assert.notEqual(old, Duplicates.pairKey(books[0], books[1]));
	assert.deepEqual(new Duplicates(books, textMarks([old])).groups(), []);
});

test('first author ignores co-authors', () => {
	assert.equal(Book.firstAuthor('R.T. Hale, C.J. Marsh'), Book.firstAuthor('R.T. Hale'));
	assert.equal(Book.firstAuthor('Ann Vale and P.T. Vale'), Text.norm('Ann Vale'));
});

test('the series key survives a title edit', () => {
	const a = B({t: 'A Spark of Dawn', a: ['Ilse Marlowe'], s: 'A Crown of Embers', sn: '5'});
	const b = B({
		t: 'A Crown of Embers 5: A Spark of Dawn',
		a: ['Ilse Marlowe'],
		s: 'A Crown of Embers Series',
		sn: '5',
	});
	assert.deepEqual(
		a.keys().filter(k => b.keys().includes(k)),
		[a.keys()[0]],
	);
});

test('lookup keys are forgiving in one direction only', () => {
	const key = (...p: string[]) => JSON.stringify(p);
	const longForm = B({t: 'A Crown of Embers 5: A Spark of Dawn', a: ['Ilse Marlowe']});
	assert.ok(longForm.lookupKeys().includes(key('title', Text.norm('A Spark of Dawn'), Text.norm('Ilse Marlowe'))));
	const box = B({t: 'Lantern of the Deep: Books 1-3', a: ['R.T. Hale']});
	assert.ok(!box.lookupKeys().includes(key('title', Text.norm('Lantern of the Deep'), Text.norm('R.T. Hale'))));
});

test('names and text are tidied', () => {
	const cases = {
		'A.B. Quill': 'A. B. Quill',
		'A. B. Quill': 'A. B. Quill',
		'A.B.C. Quill': 'A. B. C. Quill',
		'Ann Vale, R.T. Hale': 'Ann Vale, R. T. Hale',
		'R.T. Hale and P.Q. Vale': 'R. T. Hale and P. Q. Vale',
		'Ann Vale': 'Ann Vale',
		'A. Quill': 'A. Quill',
		'Quill, A.B.': 'Quill, A. B.',
	};
	for (const [raw, expected] of Object.entries(cases)) {
		assert.equal(Text.normalizeName(raw), expected, raw);
		assert.equal(Text.normalizeName(expected), expected, 'idempotent: ' + expected);
	}
	assert.equal(Text.tidy('  Ann    Vale \t'), 'Ann Vale');
	assert.equal(Text.tidy('Ann\u00a0Vale'), 'Ann Vale');
	assert.equal(Text.tidy('Ann\u200b Vale\ufeff'), 'Ann Vale');
	assert.equal(Text.tidy('Two\nlines'), 'Two lines');
	const rec = {
		t: 'A  Title ',
		a: ['A.B. Quill'],
		s: ' S ',
		sn: '1',
		g: ['Fantasy ', '  ', 'Cozy  Mystery'],
		...ed({ext: {'audible.com': ' B0X'}, n: ['A.B.  Vale'], p: ['Gull  Audio'], desc: ' UK   edition'}),
	};
	assert.deepEqual(Book.tidyJSON(rec), {
		t: 'A Title',
		a: ['A. B. Quill'],
		s: 'S',
		sn: '1',
		g: ['Fantasy', 'Cozy Mystery'],
		...ed({ext: {'audible.com': 'B0X'}, n: ['A. B. Vale'], p: ['Gull Audio'], desc: 'UK edition'}),
	});
	assert.equal(rec.t, 'A  Title ', 'the input record is not modified');
});

test('exclusions accept ASINs and title | author pairs', () => {
	const ex = Exclusions.parse('# comment\nB012345678  # trailing note\nSome Title | Some Author\n\n');
	assert.ok(ex.covers(B({t: 'x', a: ['y'], ...ed({ext: {goodreads: '1'}}, {ext: {'audible.com': 'B012345678'}})})));
	assert.ok(ex.covers(B({t: 'SOME title!', a: ['Some Author']})));
	assert.ok(!ex.covers(B({t: 'Other', a: ['Some Author']})));
	assert.equal(Exclusions.parse('').size, 0);
});

test('exclusions list their entries, and a removed book gets entries that keep it out', () => {
	const ex = Exclusions.parse('# comment\nB012345678  # trailing note\nSome Title|Some Author\n');
	assert.deepEqual(ex.entries, ['B012345678', 'Some Title | Some Author']);
	// an entry already covered is not added twice, however it is spelled
	assert.equal(ex.add('B012345678'), null);
	assert.equal(ex.add('some title! | Some Author'), null);
	assert.equal(ex.add('  New   Title | Ann  # why '), 'New Title | Ann');
	assert.equal(ex.add('a\nb'), 'a b'); // never more than one line

	assert.deepEqual(B({t: 'Gone', a: ['Ann Vale'], ...ed({ext: {'audible.com': 'B9'}})}).exclusionEntries(), [
		'B9',
		'Gone | Ann Vale',
	]);
	const odd = B({t: 'Book #2 | Part One', a: ['Ann Vale']});
	const [entry] = odd.exclusionEntries();
	assert.equal(entry, 'Book 2 Part One | Ann Vale');
	assert.ok(Exclusions.parse(entry).covers(odd));
});

test('validation: a clean catalog passes; required fields, unknown keys, ids', () => {
	const clean = [
		{
			t: 'A',
			a: ['B'],
			s: 'S',
			sn: '1',
			g: ['x'],
			ext: {hardcover: '77'},
			...ed({
				ext: {'audible.com': 'B0', goodreads: '1', hardcover: '5'},
				isbn: '9780000000002',
				p: ['P'],
				d: '2021-05',
				len: 600,
			}),
		},
	];
	assert.deepEqual(Check.validate(clean, {S: {total: 3, status: 'ongoing', note: 'n'}}), {
		errors: [],
		warnings: [],
	});
	assert.equal(Check.validate([{t: '', a: ['x']}, {t: 't', a: ['a'], bogus: 1}, 'nope'], {}).errors.length, 3);
	assert.ok(Check.validate([{t: 't', a: ['a'], sn: '1'}], {}).errors.some((e: any) => e.includes('no series')));
	// an old-style book-level id is an unknown key: fixBooks() turns it into an edition first
	assert.ok(
		Check.validate([{t: 't', a: ['a'], id: 'B0'}], {}).errors.some((e: any) => e.includes("unknown key 'id'")),
	);
	assert.ok(
		Check.validate(
			[
				{t: '1', a: ['a'], ...ed({ext: {'audible.com': 'B0'}})},
				{t: '1', a: ['a'], ...ed({ext: {'audible.com': 'B0'}})},
			],
			{},
		).errors.some((e: any) => e.includes('duplicate ASIN B0')),
	);
});

test('Goodreads ids: validated, excluded, and kept apart from ASINs', () => {
	assert.deepEqual(Check.validate([{t: 'A', a: ['B'], ...ed({ext: {goodreads: '4242'}})}], {}), {
		errors: [],
		warnings: [],
	});
	assert.ok(
		Check.validate([{t: 'A', a: ['B'], ...ed({ext: {goodreads: 'show/4242'}})}], {}).errors.some((e: any) =>
			e.includes("'show/4242' is not Goodreads's id of an edition"),
		),
	);
	assert.ok(
		Check.validate([{t: 'A', a: ['B'], ...ed({ext: {goodreads: 4242}})}], {}).errors.some((e: any) =>
			e.includes("the id on 'goodreads' must be"),
		),
	);
	assert.ok(
		Check.validate(
			[
				{t: '1', a: ['a'], ...ed({ext: {goodreads: '7'}})},
				{t: '1', a: ['a'], ...ed({ext: {goodreads: '7'}})},
			],
			{},
		).errors.some((e: any) => e.includes('duplicate Goodreads id 7')),
	);

	assert.deepEqual(
		B({
			t: 'Gone',
			a: ['Ann Vale'],
			...ed({ext: {'audible.com': 'B9', goodreads: '4242'}}, {ext: {'audible.com': 'B10'}}),
		}).exclusionEntries(),
		['B9', 'B10', 'Goodreads 4242', 'Gone | Ann Vale'],
	);
	const ex = Exclusions.parse('Goodreads 4242\ngr: 77  # the paperback\n');
	assert.deepEqual(ex.entries, ['Goodreads 4242', 'Goodreads 77']);
	assert.equal(ex.add('GOODREADS 4242'), null);
	assert.ok(ex.covers(B({t: 'Renamed', a: ['Someone'], ...ed({ext: {goodreads: '77'}})})));
	assert.ok(
		!ex.covers(B(BackupV1.fixBooks([{t: 'Renamed', a: ['Someone'], ...ed({id: '77'})}])[0])),
		'a Goodreads id is not an ASIN',
	);
	assert.ok(
		!Exclusions.parse('4242\n').covers(B({t: 'x', a: ['y'], ...ed({ext: {goodreads: '4242'}})})),
		'a bare number is an ASIN, not a Goodreads id',
	);
});

test('validation: series-info must be well formed, and may be for a series no book is in', () => {
	const books = [{t: 't', a: ['a'], s: 'Real'}];
	const errors = Check.validate(books, {
		Ghost: {total: 2, status: 'ongoing', note: 'n'},
		Real: {total: 0, status: 'paused', note: '', url: 'https://example.com/', extra: 1},
	}).errors.join('\n');
	assert.ok(!errors.includes('Ghost'), 'a series of its own, with no books');
	for (const needle of ['status must be', 'total must be', 'unknown keys']) {
		assert.ok(errors.includes(needle), needle);
	}
	assert.deepEqual(
		Check.validate([{t: 't', a: ['a'], s: 'S'}], {S: {total: 'many', status: 'ongoing', note: 'n'}}).errors,
		[],
	);
	// a series may lack its total and status: one kept only by the id a catalog found for it
	assert.deepEqual(
		Check.validate([{t: 't', a: ['a'], s: 'S'}], {S: {ext: {'audible.com': 'B0SERIES01'}}}).errors,
		[],
	);
	const catalog = new Catalog({books: [B({t: 't', a: ['a'], s: 'S', sn: '1'})]});
	catalog.assignIds();
	assert.equal(AudibleSync.setInfoIds(catalog, [{kind: 'series', name: 'S', id: 'B0SERIES01'}]), 1);
	assert.equal(AudiobookdbSync.setInfoIds(catalog, [{kind: 'series', name: 'S', id: 'SrsLantern01'}]), 1);
	assert.deepEqual(Check.check(catalog, {contributors: true}).errors, []);
});

test('validation: warnings for lookalike series, leftover markup, odd numbers, untidy values (once each)', () => {
	const warnings = Check.validate(
		[
			{t: '1', a: ['a'], s: 'Ember Coast'},
			{t: '2', a: ['a'], s: 'Ember Coast Series'},
			{t: '3', a: ['a'], s: 'Foo (book 1), Bar'},
			{t: '4', a: ['a'], s: 'Odd', sn: '1, 1'},
		],
		{},
	).warnings.join('\n');
	for (const needle of ['look like the same series', 'leftover markup of an export', 'unusual series number']) {
		assert.ok(warnings.includes(needle), needle);
	}
	const untidy = Check.validate(
		[
			{t: '1', a: ['A.B. Quill'], ...ed({n: ['R.T.  Hale']})},
			{t: '2', a: ['A.B. Quill'], s: 'Some  Series', g: ['Cozy  Mystery']},
			{t: 'Double  Title', a: ['Ann Vale']},
		],
		{},
	).warnings.join('\n');
	assert.equal(untidy.split("author 'A.B. Quill'").length - 1, 1);
	for (const needle of [
		"use 'A. B. Quill'",
		"narrator 'R.T.  Hale'",
		"use 'R. T. Hale'",
		"series 'Some  Series'",
		"genre 'Cozy  Mystery'",
		"title 'Double  Title'",
	]) {
		assert.ok(untidy.includes(needle), needle);
	}
	assert.deepEqual(Check.validate([{t: 'Fine', a: ['A. B. Quill'], ...ed({n: ['R. T. Hale']})}], {}).warnings, []);
});

test('dates listened: full, month-only and year-only dates, in order', () => {
	const cases = {
		'2024-03-15': '2024-03-15',
		'2024/3/5': '2024-03-05',
		' 2024-03 ': '2024-03',
		2024: '2024',
		'2024-02-29': '2024-02-29',
		'2023-02-29': null,
		'2024-13': null,
		'2024-00-10': null,
		'15/03/2024': null,
		'': null,
	};
	for (const [raw, expected] of Object.entries(cases)) assert.equal(Text.parseDate(raw), expected, raw);
	assert.deepEqual(Text.parseDates('2025-01-02, 2021, 2025/1/2; nope'), {
		dates: ['2021', '2025-01-02'],
		bad: ['nope'],
	});
	assert.deepEqual(Text.parseDates('  '), {dates: [], bad: []});

	assert.deepEqual(Check.validate([{t: 'A', a: ['B'], r: ['2021', '2024-03', '2025-01-02']}], {}), {
		errors: [],
		warnings: [],
	});
	for (const r of [[], '2024-01-01', ['2024/01/01'], ['2023-02-29'], [2024]]) {
		assert.ok(
			Check.validate([{t: 'A', a: ['B'], r}], {}).errors.some((e: any) => e.includes("'r' must be")),
			JSON.stringify(r),
		);
	}
	assert.ok(
		Check.validate([{t: 'A', a: ['B'], r: ['2025-01-01', '2024-01-01']}], {}).warnings.some((w: any) =>
			w.includes('not in order'),
		),
	);
});

test('dates listened: a plain string becomes a list', () => {
	assert.deepEqual(BackupV1.fixReadDates({t: 'A', a: ['B'], r: '2024/3/15'}), {t: 'A', a: ['B'], r: ['2024-03-15']});
	assert.deepEqual(BackupV1.fixReadDates({t: 'A', a: ['B'], r: '2025, 2021-06'}).r, ['2021-06', '2025']);
	assert.deepEqual(BackupV1.fixReadDates({t: 'A', a: ['B'], r: '  '}), {t: 'A', a: ['B']});
	assert.deepEqual(BackupV1.fixReadDates({t: 'A', a: ['B'], r: 'soon'}).r, ['soon']); // left for validate() to report
	const listed = {t: 'A', a: ['B'], r: ['2024']};
	assert.equal(BackupV1.fixReadDates(listed), listed);
	assert.deepEqual(Backup.read({books: [{t: 'A', a: ['B'], r: '2024'}], seriesInfo: {}}).books[0].read, ['2024']);
	assert.deepEqual(Backup.read([{t: 'A', a: ['B'], r: '2024'}]).books[0].read, ['2024']);
});

// -------------------------------------------------------------------- CSV
test('CSV: BOM, quotes, doubled quotes, newlines in quotes, CRLF, short rows', () => {
	const rows = Csv.parse('\ufeffa,b,c\r\n1,"x, ""y""","multi\nline"\r\n\r\n2,plain\n3,mid"quote,\n');
	assert.deepEqual(rows, [
		{a: '1', b: 'x, "y"', c: 'multi\nline'},
		{a: '2', b: 'plain', c: undefined},
		{a: '3', b: 'mid"quote', c: ''},
	]);
	assert.deepEqual(Csv.parse(''), []);
});

// ----------------------------------------------------------------- Audible
const HEADER = 'Title,Title Short,Series,Book Numbers,Authors,Narrators,Tags,Child Category,Progress,ASIN,Blurb\n';

test('Audible series field', () => {
	assert.deepEqual(AudibleImporter.parseSeriesField('Thornmere: Wardens (book 1), Thornmere (book 5)'), [
		['Thornmere: Wardens', '1'],
		['Thornmere', '5'],
	]);
	assert.deepEqual(AudibleImporter.parseSeriesField('Vera Stone, Ghost Hunter (book 3)'), [
		['Vera Stone, Ghost Hunter', '3'],
	]);
	assert.deepEqual(AudibleImporter.parseSeriesField(''), []);
	assert.deepEqual(AudibleImporter.parseSeriesField(undefined), []);
	assert.deepEqual(AudibleImporter.parseSeriesField('The Aetherverse (book ), Side Projects (book 1)'), [
		['The Aetherverse', null],
		['Side Projects', '1'],
	]);
	assert.deepEqual(AudibleImporter.parseSeriesField('Brine Bound (books 1-4)'), [['Brine Bound', '1-4']]);
	assert.deepEqual(AudibleImporter.parseSeriesField('Just A Name'), [['Just A Name', null]]);
	for (const raw of [
		'Thornmere: Ferrymen (book 1), Thornmere (book 4)',
		'Thornmere (book 4), Thornmere: Ferrymen (book 1)',
	]) {
		assert.deepEqual(AudibleImporter.chooseSeries(AudibleImporter.parseSeriesField(raw)), [
			'Thornmere',
			'4',
			false,
		]);
	}
	assert.deepEqual(
		AudibleImporter.chooseSeries([
			['A', '1'],
			['B', '2'],
		]),
		['A', '1', true],
	);
	assert.deepEqual(AudibleImporter.chooseSeries([]), [null, null, false]);
});

test('Audible titles lose a trailing series number only when it matches', () => {
	assert.equal(AudibleImporter.cleanTitle('Lantern of the Deep 10', '10'), 'Lantern of the Deep');
	assert.equal(AudibleImporter.cleanTitle('Emberhart: 2', '2'), 'Emberhart');
	assert.equal(AudibleImporter.cleanTitle('Marsh Kisses', '1'), 'Marsh Kisses');
	assert.equal(AudibleImporter.cleanTitle('Mort', null), 'Mort');
	assert.equal(AudibleImporter.cleanTitle('7', '7'), '7');
	assert.equal(
		AudibleImporter.cleanTitle('Ember: Books 1-3', '1-3'),
		'Ember: Books 1-3',
		'a box set keeps its range',
	);
});

test('Audible rows', () => {
	const base = {Title: 'T', 'Title Short': 'Ts', Authors: 'A', Progress: 'Finished', ASIN: 'B0000000A1'};
	const row = (kw: any) => ({...base, ...kw});
	const audible = new AudibleImporter();
	assert.deepEqual(json(audible.rowToBook(row({Series: 'S (book 2)', Narrators: 'N', Tags: 'Fantasy, Magic'}))), [
		{
			t: 'Ts',
			a: ['A'],
			s: 'S',
			sn: '2',
			g: ['Fantasy', 'Magic'],
			...ed({ext: {'audible.com': 'B0000000A1'}, n: ['N']}),
		},
		null,
	]);
	const [tidy] = audible.rowToBook(
		row({Authors: 'A.B. Quill, Ann  Vale', Narrators: 'R.T.   Hale', Tags: 'Cozy  Mystery, Fantasy'}),
	);
	assert.deepEqual(
		[tidy!.authors, tidy!.editions[0].narrators, tidy!.genres],
		[['A. B. Quill', 'Ann Vale'], ['R. T. Hale'], ['Cozy Mystery', 'Fantasy']],
	);
	assert.deepEqual(audible.rowToBook(row({Progress: '3h left'})), [null, null]);
	assert.deepEqual(audible.rowToBook(row({ASIN: 'B002V8N37Q'})), [null, null]);
	const [fallback] = audible.rowToBook(row({Series: 'S', 'Book Numbers': '4, 1', 'Child Category': 'Epic'}));
	assert.deepEqual([fallback!.number, fallback!.genres], ['4', ['Epic']]);
	const [amb, warning] = audible.rowToBook(row({Series: 'A (book 1), B (book 2)'}));
	assert.equal(amb!.series, 'A');
	assert.match(en(warning), /several series/);
});

test('Audible export: BOM, quoted newlines and counts', () => {
	const result = new AudibleImporter().read(
		'\ufeff' +
			HEADER +
			'T1,T1,S (book 1),1,Au,Na,"a, b",,Finished,B1,"multi\nline blurb"\n' +
			'T2,T2,,,Au,,,,1h left,B2,\n' +
			'Your First Listen,Your First Listen,,,Audible,,,,Finished,B002V8N37Q,\n' +
			'T3,T3,,,,,,,Finished,B3,\n',
	);
	assert.deepEqual(
		result.books.map(b => b.title),
		['T1'],
	);
	assert.equal(result.skippedUnfinished, 1);
	assert.ok(result.warnings.some(w => en(w).includes('no author')));
});

test('Audible: a title holding its series is split when the Series column is empty', () => {
	const result = new AudibleImporter().read(
		HEADER + '"Second Wind: Fantasy Adventures, Book 2",,,,Ann,,,,Finished,B2,\n',
	);
	assert.deepEqual(json(result.books), [
		{t: 'Second Wind', a: ['Ann'], s: 'Fantasy Adventures', sn: '2', ...ed({ext: {'audible.com': 'B2'}})},
	]);
});

// --------------------------------------------------------------- Goodreads
const GR_HEADER = 'Book Id,Title,Author,Additional Authors,Binding,Exclusive Shelf,Bookshelves,Date Read\n';

test('Goodreads series formats', () => {
	const cases = {
		'Rains of Harrow (The Wayfarer Inn, #7)': ['Rains of Harrow', 'The Wayfarer Inn', '7'],
		"Frosted (Blaze, #6; Dana O'Hare, #1)": ['Frosted', 'Blaze', '6'],
		'Ballads and Brigands (Red Harbor #3)': ['Ballads and Brigands', 'Red Harbor', '3'],
		'Rift Clash: A LitRPG Adventure (Rift Universe, Book 8)': [
			'Rift Clash: A LitRPG Adventure',
			'Rift Universe',
			'8',
		],
		'Parallel (Parallel, #1)': ['Parallel', 'Parallel', '1'],
		'The Ember Trilogy (Ember, #1-3)': ['The Ember Trilogy', 'Ember', '1-3'],
		'Gull Isle Omnibus (Gull Isle #4\u20136)': ['Gull Isle Omnibus', 'Gull Isle', '4-6'],
		'The Lamplighter': ['The Lamplighter', null, null],
	};
	for (const [raw, expected] of Object.entries(cases)) assert.deepEqual(Series.parseTitle(raw), expected, raw);
});

test('Goodreads titles with the series after a colon', () => {
	const cases = {
		'The First Adventure: Fantasy Adventures, Book 1': ['The First Adventure', 'Fantasy Adventures', '1'],
		'The First Adventure (Fantasy Adventures, #1)': ['The First Adventure', 'Fantasy Adventures', '1'],
		'The First Adventure: Fantasy Adventures, Book 1 (Fantasy Adventures, #1)': [
			'The First Adventure',
			'Fantasy Adventures',
			'1',
		],
		'Salt Roads: A Tale of the Reach: Ember Coast, Book Three': [
			'Salt Roads: A Tale of the Reach',
			'Ember Coast',
			'3',
		],
		'Glass Harbor: Tidewatch, Vol. 2.5': ['Glass Harbor', 'Tidewatch', '2.5'],
		// a colon part naming another series than the brackets stays in the title
		'Iron Gate: Wardens, Book 2 (Thornmere, #5)': ['Iron Gate: Wardens, Book 2', 'Thornmere', '5'],
		'Rift Clash: A LitRPG Adventure': ['Rift Clash: A LitRPG Adventure', null, null],
	};
	for (const [raw, expected] of Object.entries(cases))
		assert.deepEqual(GoodreadsImporter.readTitle(raw), expected, raw);
	const result = new GoodreadsImporter().read(
		GR_HEADER + '4243,"The First Adventure: Fantasy Adventures, Book 1",Ann,,Audible Audio,read,\n',
	);
	assert.deepEqual(json(result.books), [
		{t: 'The First Adventure', a: ['Ann'], s: 'Fantasy Adventures', sn: '1', ...ed({ext: {goodreads: '4243'}})},
	]);
});

test('books imported with the series in the title are split on load, never changing a series', () => {
	const [plain, same, numbered, other, otherNumber, paren, nothing] = BackupV1.fixBooks([
		{t: 'The First Adventure: Fantasy Adventures, Book 1', a: ['Ann']},
		{t: 'The First Adventure: Fantasy Adventures, Book 1', a: ['Ann'], s: 'The Fantasy Adventures Series'},
		{t: 'Second Wind: Fantasy Adventures, Book 2', a: ['Ann'], s: 'Fantasy Adventures', sn: '2', r: ['2024']},
		{t: 'Iron Gate: Wardens, Book 2', a: ['Ann'], s: 'Thornmere', sn: '5'},
		{t: 'Second Wind: Fantasy Adventures, Book 2', a: ['Ann'], s: 'Fantasy Adventures', sn: '7'},
		{t: 'Kept (Fantasy Adventures, #3)', a: ['Ann']},
		{t: 'Lantern (Unabridged)', a: ['Ann']},
	]);
	assert.deepEqual(plain, {t: 'The First Adventure', a: ['Ann'], s: 'Fantasy Adventures', sn: '1'});
	assert.deepEqual(same, {t: 'The First Adventure', a: ['Ann'], s: 'The Fantasy Adventures Series', sn: '1'});
	assert.deepEqual(numbered, {t: 'Second Wind', a: ['Ann'], s: 'Fantasy Adventures', sn: '2', r: ['2024']});
	assert.deepEqual(other, {t: 'Iron Gate: Wardens, Book 2', a: ['Ann'], s: 'Thornmere', sn: '5'});
	assert.deepEqual(otherNumber.t, 'Second Wind: Fantasy Adventures, Book 2');
	assert.deepEqual(paren, {t: 'Kept', a: ['Ann'], s: 'Fantasy Adventures', sn: '3'});
	assert.deepEqual(nothing, {t: 'Lantern (Unabridged)', a: ['Ann']});
	// an exclusion written with the long title still keeps the book out
	assert.ok(Exclusions.parse('The First Adventure: Fantasy Adventures, Book 1 | Ann').covers(B(plain)));
});

test('Goodreads export: only read audio editions, with tidy names', () => {
	const result = new GoodreadsImporter().read(
		GR_HEADER +
			'4242,"Kept (Series, #2)",Ann,Nate Narrator,Audible Audio,read,"urban-fantasy, witches",2024/03/15\n' +
			'11,Paperback,Bob,,Paperback,read,\n' +
			'12,Unread audio,Cy,,Audiobook,to-read,\n' +
			'"=""77""",Some Book,A.B.  Quill,R.T. Hale,Audiobook,read,\n' +
			',No Id,Dee,,Audiobook,read,\n' +
			'13,Nobody Wrote,,,Audiobook,read,\n',
	);
	assert.deepEqual(json(result.books), [
		{
			t: 'Kept',
			a: ['Ann'],
			s: 'Series',
			sn: '2',
			g: ['urban-fantasy', 'witches'],
			r: ['2024-03-15'],
			...ed({ext: {goodreads: '4242'}, n: ['Nate Narrator']}),
		},
		{t: 'Some Book', a: ['A. B. Quill'], ...ed({ext: {goodreads: '77'}, n: ['R. T. Hale']})},
		{t: 'No Id', a: ['Dee']},
	]);
	assert.equal(result.skippedUnfinished, 1);
	assert.deepEqual(
		result.warnings.map(en),
		["'Nobody Wrote': no author in the export, skipped"],
		'as the Audible importer says',
	);
});

test("Goodreads CSV: every book on the read shelf, one own edition's ids, the latest full date listened", () => {
	const box = {ext: {'audible.com': 'BBOX'}, isbn: '9781000000009'};
	const books = [
		{
			...book('Kept'),
			a: ['Ann Vale', 'Bo Reed'],
			s: 'Saga, Told',
			sn: '2',
			g: ['Science Fiction', 'Witches'],
			...ed(
				{ext: {'audible.com': 'B1'}, p: ['Pub'], d: '2019-04-02'},
				{ext: {goodreads: '4242'}, isbn: '9780306406157', d: '2020'},
			),
			r: ['2024-03-15', '2025-01', '2023-06-02'],
		},
		book('Boxed One', 'Cy', {...ed(box), r: ['2024']}),
		book('Boxed Two', 'Cy', {...ed(box, {ext: {goodreads: '9'}})}),
		book('Say "hi"', 'Dee'),
	];
	const out = new GoodreadsExporter().write(Bs(books));
	assert.deepEqual([out.books, out.withoutIds, out.withoutDate], [4, 2, 3]);
	const rows = Csv.parse(out.text);
	assert.deepEqual(rows[0], {
		'Book Id': '4242',
		Title: 'Kept (Saga, Told, #2)',
		Author: 'Ann Vale',
		'Additional Authors': 'Bo Reed',
		ISBN: '0306406152',
		ISBN13: '9780306406157',
		Publisher: '',
		Binding: 'Audiobook',
		'Year Published': '2020',
		'Date Read': '2024/03/15',
		Bookshelves: 'science-fiction, witches',
		'Exclusive Shelf': 'read',
		'Read Count': '3',
	});
	// a box set's edition is on several titles, so its ids would file them all as the box set
	assert.deepEqual(
		[rows[1]['ISBN13'], rows[1]['Binding'], rows[1]['Date Read'], rows[1]['Read Count']],
		['', 'Audiobook', '', '1'],
	);
	assert.equal(rows[2]['Book Id'], '9');
	// a missing date listened is unknown, not none: the book still goes on the read shelf
	assert.deepEqual([rows[3].Title, rows[3]['Exclusive Shelf'], rows[3]['Date Read']], ['Say "hi"', 'read', '']);

	// Goodreads' own import format, so our Goodreads import reads it back
	const back = new GoodreadsImporter().read(out.text).books;
	assert.deepEqual(
		back.map(b => [b.title, b.series, b.number]),
		[
			['Kept', 'Saga, Told', '2'],
			['Boxed One', undefined, undefined],
			['Boxed Two', undefined, undefined],
			['Say "hi"', undefined, undefined],
		],
	);
});

// ------------------------------------------------------------------- merge
test('merge: new books are appended and the merge is idempotent', () => {
	const existing = [book('One')];
	const incoming = [book('One'), book('Two', 'Author', {ext: {'audible.com': 'B2'}})];
	const report = merge(existing, incoming);
	assert.deepEqual(
		existing.map(b => b.t),
		['One', 'Two'],
	);
	assert.deepEqual([report.matched, report.added.length], [1, 1]);
	assert.equal(merge(existing, structuredClone(incoming)).added.length, 0);
	assert.equal(existing.length, 2);
});

test('merge: an edition is compared only with the editions sharing an id, not with every book', () => {
	// before, each edition an import found was compared with every edition in the catalog, so an import took
	// time in the square of the catalog's size; now the comparisons grow with the books, not their square
	const titles = (n: any, from = 0) =>
		Array.from({length: n}, (_, i) =>
			Book.fromJSON({
				t: `Lantern ${from + i}`,
				a: [`Wren Calder ${(from + i) % 7}`],
				s: `Lantern Road ${(from + i) % 11}`,
				sn: String(from + i),
				e: [{ext: {'audible.com': 'B0' + String(from + i).padStart(8, '0')}, n: ['Ivo Marsh']}],
			}),
		);
	const sameAs = Edition.prototype.sameAs;
	let calls = 0;
	Edition.prototype.sameAs = function (other) {
		calls++;
		return sameAs.call(this, other);
	};
	try {
		const comparisons = (n: any) => {
			calls = 0;
			const report = new Merger(titles(n)).merge(titles(n, n / 2));
			assert.deepEqual([report.matched, report.added.length], [n / 2, n / 2]);
			Merger.boxSets(titles(n));
			return calls;
		};
		const small = comparisons(200),
			large = comparisons(800);
		assert.ok(large < small * 6, `${small} comparisons for 200 books, ${large} for 800`);
	} finally {
		Edition.prototype.sameAs = sameAs;
	}
});

test('merge: hand edits win but a missing id is filled in', () => {
	const existing = [book('A Spark of Dawn', 'Ilse Marlowe', {s: 'A Crown of Embers', sn: '5', g: ['Mine']})];
	const report = merge(existing, [
		book('A Crown of Embers 5: A Spark of Dawn', 'Ilse Marlowe', {
			s: 'A Crown of Embers Series',
			sn: '5',
			g: ['Theirs'],
			...ed({ext: {'audible.com': 'B5'}}),
		}),
	]);
	assert.deepEqual(existing, [
		{
			t: 'A Spark of Dawn',
			a: ['Ilse Marlowe'],
			s: 'A Crown of Embers',
			sn: '5',
			g: ['Mine'],
			...ed({ext: {'audible.com': 'B5'}}),
		},
	]);
	assert.equal(report.idsFilled.asin.length, 1);
});

test('merge: a Goodreads id matches a renamed book, and a missing one is filled in', () => {
	const existing = [
		book('Renamed By Hand', 'Author', ed({ext: {goodreads: '4242'}})),
		book('No Id Yet', 'Author', ed({ext: {'audible.com': 'B77'}})),
	];
	const report = merge(existing, [
		book('Goodreads Title', 'Author', ed({ext: {goodreads: '4242'}})),
		book('No Id Yet', 'Author', ed({ext: {goodreads: '77'}})),
	]);
	assert.deepEqual(
		existing.map(b => [b.t, b.e]),
		[
			['Renamed By Hand', [{ext: {goodreads: '4242'}}]],
			['No Id Yet', [{ext: {'audible.com': 'B77', goodreads: '77'}}]],
		],
	);
	assert.deepEqual(
		[
			report.added.length,
			report.idsFilled.goodreads.length,
			(report.idsFilled.asin || []).length,
			report.editionsAdded.length,
		],
		[0, 1, 0, 0],
	);
	assert.equal(merge(existing, [book('Renamed Again', 'Author', ed({ext: {goodreads: '77'}}))]).added.length, 0);
});

test('merge: dates listened are filled in on books without any, never replaced', () => {
	const existing = [book('Dated', 'Author', {r: ['2020-01-01']}), book('Undated')];
	const report = merge(existing, [
		book('Dated', 'Author', {r: ['2024-03-15']}),
		book('Undated', 'Author', {r: ['2024-04-01']}),
	]);
	assert.deepEqual(
		existing.map(b => b.r),
		[['2020-01-01'], ['2024-04-01']],
	);
	assert.deepEqual([report.datesFilled.length, report.added.length], [1, 0]);
	assert.equal(merge(existing, [book('Undated', 'Author', {r: ['2025-01-01']})]).datesFilled.length, 0);
});

test('merge: ids, long titles, boxed sets, series spelling, exclusions, authors', () => {
	let existing = [book('Completely Renamed', 'Author', ed({ext: {'audible.com': 'B7'}}))];
	assert.equal(merge(existing, [book('Original Title', 'Author', ed({ext: {'audible.com': 'B7'}}))]).added.length, 0);

	existing = [book('A Crown of Embers', 'Ilse Marlowe')];
	merge(existing, [book('A Crown of Embers, Book 1', 'Ilse Marlowe', ed({ext: {'audible.com': 'B1'}}))]);
	assert.deepEqual([existing.length, existing[0].e], [1, [{ext: {'audible.com': 'B1'}}]]);

	existing = [book('Lantern of the Deep', 'R.T. Hale')];
	assert.equal(merge(existing, [book('Lantern of the Deep: Books 1-3', 'R.T. Hale')]).added.length, 1);

	existing = [book('One', 'Author', {s: 'Ember Coast', sn: '1'})];
	merge(existing, [
		book('Two', 'Author', {s: 'Ember Coast Series', sn: '2'}),
		book('Three', 'Author', {s: 'ember-coast', sn: '3'}),
	]);
	assert.deepEqual([...new Set(existing.map(b => b.s))], ['Ember Coast']);

	existing = [];
	const ex = Exclusions.parse('B9\nRemoved Box Set | Author\n');
	const report = merge(
		existing,
		[book('Gone', 'Author', ed({ext: {'audible.com': 'B9'}})), book('Removed Box Set'), book('Fine')],
		ex,
	);
	assert.deepEqual(
		existing.map(b => b.t),
		['Fine'],
	);
	assert.equal(report.excluded.length, 2);

	existing = [book('Dark', 'Ann')];
	merge(existing, [book('Dark', 'Bob')]);
	assert.equal(existing.length, 2);
});

// ------------------------------------------------------------------- ISBNs
// Real check digits, invented books: 978-0-00-000000-2 and friends.
const ISBN_A = '9780000000002',
	ISBN_B = '9781000000009',
	ISBN_BOX = '9780306406157';

test('ISBNs: ISBN-10 and ISBN-13, hyphens, prefixes and Goodreads quoting; bad check digits refused', () => {
	const cases = {
		'978-0-00-000000-2': ISBN_A,
		'ISBN 9780000000002': ISBN_A,
		'isbn-13: 978 0 00 000000 2': ISBN_A,
		'0-306-40615-2': ISBN_BOX,
		'="0306406152"': ISBN_BOX,
		'="9780306406157"': ISBN_BOX,
		'080442957x': '9780804429573',
		9780000000003: null,
		'0306406153': null,
		'=""': null,
		'': null,
		B012345678: null,
		1234567890123: null,
	};
	for (const [raw, expected] of Object.entries(cases)) assert.equal(Isbn.parse(raw), expected, raw);
	assert.deepEqual(Isbn.parseList(`${ISBN_A}, 0-306-40615-2; ${ISBN_A} nope`), {
		isbns: [ISBN_A, ISBN_BOX],
		bad: [`${ISBN_A} nope`],
	});
	assert.deepEqual(Isbn.parseList(`${ISBN_A} 0306406152`), {isbns: [ISBN_A, ISBN_BOX], bad: []});
});

test('ISBNs: one per edition, so another ISBN becomes another edition, stored in the 13-digit form', () => {
	assert.deepEqual(Edition.splitIsbns({ext: {'audible.com': 'B1'}, isbn: '978-0-00-000000-2, 0306406152'}), [
		{ext: {'audible.com': 'B1'}, isbn: ISBN_A},
		{isbn: ISBN_BOX},
	]);
	assert.deepEqual(
		Edition.splitIsbns({ext: {'audible.com': 'B1'}, n: ['Ann Vale'], isbn: [ISBN_A, '0-306-40615-2', ISBN_A]}),
		[{ext: {'audible.com': 'B1'}, isbn: ISBN_A, n: ['Ann Vale']}, {isbn: ISBN_BOX}],
	);
	assert.deepEqual(Edition.splitIsbns({ext: {'audible.com': 'B1'}, isbn: ' '}), [{ext: {'audible.com': 'B1'}}]);
	assert.deepEqual(Edition.splitIsbns({ext: {'audible.com': 'B1'}, isbn: 'soon'}), [
		{ext: {'audible.com': 'B1'}, isbn: 'soon'},
	]); // left for validate() to report
	// the lists of ISBNs from before one ISBN per edition are migrated on load; an ISBN another edition has is that edition
	assert.deepEqual(
		BackupV1.fixBooks([
			{
				t: 'A',
				a: ['B'],
				...ed({ext: {'audible.com': 'B1'}, isbn: [ISBN_A, ISBN_B]}, {ext: {goodreads: '7'}, isbn: [ISBN_B]}),
			},
		])[0].e,
		[
			{ext: {'audible.com': 'B1'}, isbn: ISBN_A},
			{ext: {goodreads: '7'}, isbn: ISBN_B},
		],
	);
	assert.deepEqual(BackupV1.fixBooks([{t: 'A', a: ['B'], ...ed({isbn: '978-0-00-000000-2'})}])[0].e, [
		{isbn: ISBN_A},
	]);
	assert.deepEqual(Book.tidyJSON({t: 'A', a: ['B'], ...ed({isbn: ['0-306-40615-2', ISBN_BOX, ' bad  one ']})}).e, [
		{isbn: ISBN_BOX},
		{isbn: 'bad one'},
	]);
});

test('ISBNs: validation', () => {
	// several editions with an ISBN each, and the same ISBN on several books (a boxed set), are fine
	assert.deepEqual(
		Check.validate(
			[
				{t: '1', a: ['A'], ...ed({isbn: ISBN_A}, {isbn: ISBN_BOX})},
				{t: '2', a: ['A'], ...ed({isbn: ISBN_BOX})},
			],
			{},
		),
		{errors: [], warnings: []},
	);
	for (const isbn of [[ISBN_A], '', [], 9780000000002]) {
		assert.ok(
			Check.validate([{t: 'A', a: ['B'], ...ed({isbn})}], {}).errors.some((e: any) =>
				e.includes("'isbn' must be one ISBN"),
			),
			JSON.stringify(isbn),
		);
	}
	assert.ok(
		Check.validate([{t: 'A', a: ['B'], ...ed({isbn: '9780000000003'})}], {}).errors.some((e: any) =>
			e.includes('not a valid ISBN'),
		),
	);
	const {errors, warnings} = Check.validate(
		[{t: 'A', a: ['B'], ...ed({isbn: '978-0-00-000000-2'}, {ext: {'audible.com': 'B1'}, isbn: ISBN_A})}],
		{},
	);
	assert.deepEqual(errors, []);
	assert.ok(warnings.some((w: any) => w.includes(`as '${ISBN_A}'`)));
	assert.ok(warnings.some((w: any) => w.includes(`lists ISBN ${ISBN_A} on two editions`)));
});

test('ISBNs are read from Audible and Goodreads exports', () => {
	const audible = new AudibleImporter();
	const [rec] = audible.rowToBook({
		Title: 'T',
		Authors: 'A',
		Progress: 'Finished',
		ASIN: 'B1',
		ISBN10: '0306406152',
		ISBN13: ISBN_BOX,
	});
	assert.deepEqual(json(rec!.editions), [{ext: {'audible.com': 'B1'}, isbn: ISBN_BOX}]);
	const [two] = audible.rowToBook({
		Title: 'T',
		Authors: 'A',
		Progress: 'Finished',
		ASIN: 'B1',
		ISBN10: '0306406152',
		ISBN13: ISBN_A,
	});
	assert.deepEqual(
		json(two!.editions),
		[{ext: {'audible.com': 'B1'}, isbn: ISBN_BOX}, {isbn: ISBN_A}],
		'two different ISBNs are two editions',
	);
	assert.equal(
		'e' in json(audible.rowToBook({Title: 'T', Authors: 'A', Progress: 'Finished', ISBN13: 'n/a'})[0]),
		false,
	);
	const result = new GoodreadsImporter().read(
		'Title,Author,ISBN,ISBN13,Binding,Exclusive Shelf\n' +
			'With,Ann,"=""0306406152""","=""9780306406157""",Audible Audio,read\n' +
			'Without,Ann,"=""""","=""""",Audiobook,read\n',
	);
	assert.deepEqual(json(result.books), [
		{t: 'With', a: ['Ann'], ...ed({isbn: ISBN_BOX})},
		{t: 'Without', a: ['Ann']},
	]);
});

test('merge: ISBNs fill in the matching edition, another ISBN is another edition, and ISBNs never make two books one', () => {
	const existing = [book('One', 'Author', ed({ext: {'audible.com': 'B1'}})), book('Two')];
	const report = merge(existing, [
		book('One', 'Author', ed({ext: {'audible.com': 'B1'}, isbn: ISBN_A})),
		book('Two', 'Author', ed({isbn: ISBN_BOX})),
	]);
	assert.deepEqual(
		existing.map(b => b.e),
		[[{ext: {'audible.com': 'B1'}, isbn: ISBN_A}], [{isbn: ISBN_BOX}]],
	);
	assert.deepEqual([report.isbnsFilled.length, report.editionsAdded.length, report.added.length], [2, 0, 0]);
	const again = merge(existing, [book('One', 'Author', ed({isbn: ISBN_B}))]);
	assert.deepEqual([again.isbnsFilled.length, again.editionsAdded.length], [0, 1]);
	assert.deepEqual(existing[0].e, [{ext: {'audible.com': 'B1'}, isbn: ISBN_A}, {isbn: ISBN_B}]);

	// a boxed set's ISBN on each of its books: they stay separate books, and the set itself is a new book
	const boxed = [book('First', 'Author', ed({isbn: ISBN_BOX}))];
	const added = merge(boxed, [
		book('Second', 'Author', ed({isbn: ISBN_BOX})),
		book('The Boxed Set', 'Author', ed({isbn: ISBN_BOX})),
	]).added;
	assert.deepEqual(
		added.map((b: any) => b.t),
		['Second', 'The Boxed Set'],
	);
});

test('exclusions read an ASIN in any case, and keep a line that is no entry without matching anything', () => {
	const ex = Exclusions.parse('b012345678\nThe Lost Voyage\nEdition b0abcdefgh\n');
	assert.deepEqual(ex.entries, ['B012345678', 'The Lost Voyage', 'Edition B0ABCDEFGH']);
	assert.ok(ex.covers(B({t: 'x', a: ['y'], ...ed({ext: {'audible.com': 'B012345678'}})})));
	assert.ok(ex.coversEdition(Edition.fromJSON({ext: {'audible.com': 'B0ABCDEFGH'}})));
	// a title without its author is no ASIN, and keeps out neither a book of that title nor one with that "id"
	assert.deepEqual([...ex.unreadable], ['The Lost Voyage']);
	assert.ok(!ex.covers(B({t: 'The Lost Voyage', a: ['Mira Holloway']})));
	assert.equal(ex.ids.get('asin')?.size, 1);
	assert.equal(ex.add('the lost voyage'), 'the lost voyage', 'kept as written');
	assert.equal(ex.add('The Lost Voyage'), null, 'once');
	// the Check names it
	const catalog = Backup.toCatalog({books: [{t: 'Kept', a: ['Ann Vale']}], excluded: ['The Lost Voyage']});
	assert.ok(
		Check.check(catalog).warnings.some((w: any) =>
			/^exclusions: 'The Lost Voyage' is not an id \(ASIN, "ISBN 978…", "Goodreads 12345", "Hardcover 12345"\) or "Title \| Author"/.test(
				w,
			),
		),
		'Check warns',
	);
});

test('exclusions by ISBN', () => {
	const ex = Exclusions.parse(`ISBN 978-0-00-000000-2  # read the paperback\n${ISBN_BOX}\n0306406152\nB012345678\n`);
	assert.deepEqual(ex.entries, [`ISBN ${ISBN_A}`, `ISBN ${ISBN_BOX}`, '0306406152', 'B012345678']);
	assert.equal(ex.add('isbn: 0-00-000000-0'), null); // the ISBN-10 of 978-0-00-000000-2
	assert.ok(ex.covers(B({t: 'x', a: ['y'], ...ed({isbn: '9780000000002'})})));
	assert.ok(ex.covers(B({t: 'x', a: ['y'], ...ed({isbn: ISBN_B}, {isbn: ISBN_BOX})})));
	assert.ok(ex.covers(B({t: 'x', a: ['y'], ...ed({ext: {'amazon.com': '0306406152'}})}))); // a bare ISBN-10 is also an ASIN
	assert.ok(!ex.covers(B({t: 'x', a: ['y'], ...ed({isbn: ISBN_B})})));

	const existing: any[] = [];
	const report = merge(
		existing,
		[
			book('Box Book 1', 'Author', ed({isbn: ISBN_BOX})),
			book('Box Book 2', 'Author', ed({isbn: ISBN_BOX})),
			book('Fine', 'Author', ed({isbn: ISBN_B})),
		],
		ex,
	);
	assert.deepEqual(
		existing.map(b => b.t),
		['Fine'],
	);
	assert.equal(report.excluded.length, 2);
});

test('missing books: gaps up to the released total, boxed sets fill their range, novellas do not', () => {
	const owned = Bs(['1', '2.5', '4-6', '9', 'x'].map(sn => book('T' + sn, 'A', {s: 'Brass Meadow', sn})));
	assert.deepEqual(Series.missingNumbers(owned, 8), [2, 3, 7, 8]);
	assert.deepEqual(Series.missingNumbers(owned, 5), [2, 3]);
	assert.deepEqual(Series.missingNumbers(Bs([book('One', 'A', {s: 'Brass Meadow', sn: '1-3'})]), 3), []);
	assert.equal(Series.missingNumbers(owned, 'many'), null);
	assert.equal(Series.missingNumbers(owned, undefined), null);
});

test('owned: a box set counts the titles it covers, but a range too long for one is taken for a typo, and Check warns', () => {
	const set = (sn: any) => book('Glass Harbor Omnibus', 'Ida Venn', {s: 'Glass Harbor', sn});
	assert.equal(Series.owned(Bs([set('1-3'), book('Two', 'Ida Venn', {s: 'Glass Harbor', sn: '2'})])), 3);
	const started = Date.now();
	assert.equal(Series.owned(Bs([set('1-3000000000')])), 1);
	assert.ok(Date.now() - started < 1000, 'not counted one number at a time');
	const warnings = Check.validate([set('1-3000')], {}).warnings.join('\n');
	assert.ok(warnings.includes('covers more than 30 titles'), warnings);
	assert.ok(
		!Check.validate([set('1-3')], {})
			.warnings.join('\n')
			.includes('covers more than'),
	);
});

test('missing: a total far above any series is taken for a typo, not listed number by number, and Check warns', () => {
	const books = Bs([book('One', 'Ida Venn', {s: 'Glass Harbor', sn: '1'})]);
	assert.deepEqual(Series.missingNumbers(books, 3), [2, 3]);
	assert.equal(Series.missingNumbers(books, Series.TOTAL_MAX)!.length, Series.TOTAL_MAX - 1);
	const started = Date.now();
	assert.equal(Series.missingNumbers(books, 3000000), null);
	assert.ok(Date.now() - started < 100, 'not listed one number at a time');
	const check = (total: any) => Check.validate([], {'Glass Harbor': {total, status: 'ongoing'}});
	const warned = check(3000000);
	assert.deepEqual(warned.errors, []);
	assert.ok(warned.warnings.join('\n').includes('total 3000000 is over 1000'), warned.warnings.join('\n'));
	assert.ok(!check(12).warnings.join('\n').includes('is over'));
});

// ---------------------------------------------------------------- editions
test('editions: a book from before editions gets its ids and ISBNs as its first edition', () => {
	const [old] = BackupV1.fixBooks([{t: 'A', a: ['B'], id: 'B1', gr: '7', isbn: '978-0-00-000000-2', r: ['2024']}]);
	assert.deepEqual(old, {
		t: 'A',
		a: ['B'],
		r: ['2024'],
		e: [{ext: {'audible.com': 'B1', goodreads: '7'}, isbn: ISBN_A}],
	});
	// half migrated by hand: the old fields fill in the edition with the same ASIN, or come first
	assert.deepEqual(
		BackupV1.fixEditions({
			t: 'A',
			a: ['B'],
			gr: '7',
			e: [{ext: {'audible.com': 'B2'}}, {ext: {'audible.com': 'B1'}, isbn: ISBN_A}],
		}).e,
		[{ext: {goodreads: '7'}}, {ext: {'audible.com': 'B2'}}, {ext: {'audible.com': 'B1'}, isbn: ISBN_A}],
	);
	assert.deepEqual(
		BackupV1.fixEditions({t: 'A', a: ['B'], id: 'B1', gr: '7', e: [{ext: {'audible.com': 'B1'}, p: ['P']}]}).e,
		[{ext: {'audible.com': 'B1', goodreads: '7'}, p: ['P']}],
	);
	assert.deepEqual(BackupV1.fixEditions({t: 'A', a: ['B'], e: []}), {t: 'A', a: ['B']});
	const current = {t: 'A', a: ['B'], e: [{ext: {'audible.com': 'B1'}}]};
	assert.deepEqual(BackupV1.fixEditions(current), current);
	assert.deepEqual(json(Backup.read([{t: 'A', a: ['B'], id: 'B1'}]).books[0].editions), [
		{ext: {'audible.com': 'B1'}},
	]);
});

test('editions: validation of fields, and of a box set edition shared by several titles', () => {
	const box = {ext: {'audible.com': 'BBOX'}, isbn: ISBN_BOX, p: ['Gull Audio'], len: 1200};
	const clean = [
		{t: 'Two', a: ['A'], s: 'S', sn: '2', e: [{ext: {'audible.com': 'B2'}}, box]},
		{t: 'Three', a: ['A'], s: 'S', sn: '3', e: [{...box}]},
	];
	assert.deepEqual(Check.validate(clean, {}), {errors: [], warnings: []});

	const errors = Check.validate(
		[
			{t: 'A', a: ['B'], e: []},
			{t: 'C', a: ['B'], e: [{}, {n: ['']}]},
			{t: 'D', a: ['B'], e: [{ext: {'audible.com': 'B1'}, d: '15/03/2024', len: 12.5, extra: 1}, 'nope']},
			{t: 'E', a: ['B'], e: [{ext: {'audible.com': 'B9'}}, {ext: {'audible.com': 'B9'}, p: ['x']}]},
		],
		{},
	).errors.join('\n');
	for (const needle of [
		"'e' must be a non-empty list",
		'edition #1: is empty',
		"edition #2: 'n' must be a non-empty list of narrators",
		"'d' must be a release date",
		"'len' must be",
		"unknown key 'extra'",
		'edition #2: not an object',
		'lists the edition with ASIN B9 twice',
	]) {
		assert.ok(errors.includes(needle), needle);
	}
	const {warnings} = Check.validate(
		[
			{t: 'Two', a: ['A'], e: [box]},
			{t: 'Three', a: ['A'], e: [{...box, p: ['Other  Audio']}]},
		],
		{},
	);
	assert.ok(warnings.some((w: any) => w.includes('the edition with ASIN BBOX differs from its copy')));
	assert.ok(warnings.some((w: any) => w.includes("publisher 'Other  Audio'")));
});

test('editions: length and release date are read from Audible, publisher and year from Goodreads', () => {
	const cases = {
		'11 hrs and 5 mins': 665,
		'11h 5m': 665,
		'45 min': 45,
		'10 hours': 600,
		'1 hr': 60,
		'11:05': 665,
		'0 min': null,
		soon: null,
		'': null,
	};
	for (const [raw, expected] of Object.entries(cases)) assert.equal(Text.parseLength(raw), expected, raw);
	assert.deepEqual([642, 600, 45].map(Text.formatLength), ['10h 42m', '10h', '45m']);

	const [rec] = new AudibleImporter().rowToBook({
		Title: 'T',
		Authors: 'A',
		Progress: 'Finished',
		ASIN: 'B1',
		Publishers: 'Gull  Audio',
		'Release Date': '2021-05-04',
		Length: '10 hrs and 42 mins',
	});
	assert.deepEqual(json(rec!.editions), [{ext: {'audible.com': 'B1'}, p: ['Gull Audio'], d: '2021-05-04', len: 642}]);
	const result = new GoodreadsImporter().read(
		'Book Id,Title,Author,Binding,Exclusive Shelf,Publisher,Year Published,Original Publication Year\n' +
			'4242,T,A,Audible Audio,read,Gull Audio,2021,1999\n',
	);
	assert.deepEqual(json(result.books[0].editions), [{ext: {goodreads: '4242'}, p: ['Gull Audio'], d: '2021'}]);
});

test('merge: an edition fills in its match, a lone edition, or is added as another edition', () => {
	// Goodreads finds the book Audible added: its only edition gains the Goodreads id and publisher
	const existing = [book('One', 'Author', ed({ext: {'audible.com': 'B1'}, p: ['Mine']}))];
	let report = merge(existing, [book('One', 'Author', ed({ext: {goodreads: '7'}, p: ['Theirs'], d: '2021'}))]);
	assert.deepEqual(existing[0].e, [{ext: {'audible.com': 'B1', goodreads: '7'}, p: ['Mine'], d: '2021'}]);
	assert.deepEqual(
		[report.idsFilled.goodreads.length, report.detailsFilled.length, report.editionsAdded.length],
		[1, 1, 0],
	);

	// another ASIN is another edition; later imports fill in the one they share an ISBN with
	report = merge(existing, [book('One', 'Author', ed({ext: {'audible.com': 'B1UK'}, isbn: ISBN_B}))]);
	assert.deepEqual(existing[0].e, [
		{ext: {'audible.com': 'B1', goodreads: '7'}, p: ['Mine'], d: '2021'},
		{ext: {'audible.com': 'B1UK'}, isbn: ISBN_B},
	]);
	assert.equal(report.editionsAdded.length, 1);
	report = merge(existing, [book('One', 'Author', ed({ext: {goodreads: '8'}, isbn: ISBN_B}))]);
	assert.equal(report.editionsAdded.length, 0, 'the edition with that ISBN is filled in, not added again');
	assert.deepEqual(existing[0].e[1], {ext: {'audible.com': 'B1UK', goodreads: '8'}, isbn: ISBN_B});
	assert.equal(
		merge(existing, [book('Renamed', 'Author', ed({ext: {goodreads: '8'}}))]).added.length,
		0,
		'any edition finds the book',
	);
	assert.equal(
		merge(existing, structuredClone([book('One', 'Author', ed({ext: {goodreads: '8'}, isbn: ISBN_B}))]))
			.editionsAdded.length,
		0,
	);
});

test('merge: a box set edition on several titles matches them, and is filled in on every copy', () => {
	const box = () => ({ext: {'audible.com': 'BBOX'}});
	const existing = [
		book('Two', 'Author', {s: 'S', sn: '2', ...ed(box())}),
		book('Three', 'Author', {s: 'S', sn: '3', ...ed(box())}),
	];
	const report = merge(existing, [
		book('S: Books 2-3', 'Author', {s: 'S', sn: '2-3', ...ed({ext: {'audible.com': 'BBOX'}, p: ['Gull Audio']})}),
	]);
	assert.deepEqual([report.added.map((b: any) => [b.t, b.sn]), report.matched], [[['S: Books 2-3', '2-3']], 1]);
	const filled = {ext: {'audible.com': 'BBOX'}, p: ['Gull Audio'], desc: 'S: Books 2-3'};
	assert.deepEqual(
		existing.map(b => b.e),
		[[filled], [filled], [filled]],
	);
	assert.notEqual(existing[0].e[0], existing[1].e[0], 'copies, not one shared object');

	// a book whose only edition is the box set gets its own edition rather than filling in the box set
	merge(existing, [book('Three', 'Author', ed({ext: {goodreads: '33'}}))]);
	assert.deepEqual(existing[1].e, [filled, {ext: {goodreads: '33'}}]);
	assert.deepEqual(existing[0].e, [filled]);
});

test("merge: a book found by a box set's edition is the set's own book, unless it is one of its titles", () => {
	const box = () => ed({ext: {'audible.com': 'BBOX'}});
	const existing = [
		book('One', 'Author', {s: 'S', sn: '1', ...box()}),
		book('Two', 'Author', {s: 'S', sn: '2', ...box()}),
		book('The S Collection', 'Author', {s: 'S', sn: '1-2', ...box()}),
	];
	// the book found first (a set's titles follow it, for its reads)
	const found = (incoming: any) =>
		merge(existing, [incoming])
			.matches[0].books.map((b: any) => b.t)
			.slice(0, 1);
	// a catalog's book of the set, with no range of its own, finds the set rather than the first title
	assert.deepEqual(found(book('S Omnibus', 'Author', ed({ext: {'audible.com': 'BBOX'}, p: ['Gull Audio']}))), [
		'The S Collection',
	]);
	assert.deepEqual(existing[0].e[0], {ext: {'audible.com': 'BBOX'}, p: ['Gull Audio']}, 'copies filled in alike');
	// one of its titles finds that title, by its title or its own id
	assert.deepEqual(found(book('Two', 'Author', ed({ext: {'audible.com': 'BBOX'}}))), ['Two']);
	existing[0].ext = {goodreads: '11'};
	assert.deepEqual(found(book('Book One', 'Author', {ext: {goodreads: '11'}, ...box()})), ['One']);
});

test('merge: a box set is kept as its own book and becomes its titles, each with the same edition', () => {
	const existing = [
		book('Spark', 'Ann Vale', {s: 'Ember', sn: '1', ...ed({ext: {'audible.com': 'B1'}, n: ['Tobias Frane']})}),
		book('Flame', 'Ann Vale', {s: 'Ember', sn: '2', r: ['2023']}),
		book('Other', 'Ann Vale', {s: 'Gull Isle', sn: '3'}),
	];
	const box = book('Ember: Books 1-3', 'Ann Vale', {
		s: 'Ember Series',
		sn: '1-3',
		g: ['Fantasy'],
		r: ['2024-05-01'],
		...ed({ext: {'audible.com': 'BBOX'}, n: ['Hollis Marr']}),
	});
	const report = merge(existing, [box]);
	const set = {ext: {'audible.com': 'BBOX'}, n: ['Hollis Marr'], desc: 'Ember: Books 1-3'};
	assert.deepEqual(
		existing.map(b => [b.t, b.sn, b.e, b.r]),
		[
			['Spark', '1', [{ext: {'audible.com': 'B1'}, n: ['Tobias Frane']}, set], ['2024-05-01']],
			['Flame', '2', [set], ['2023']],
			['Other', '3', undefined, undefined],
			['Ember, Book 3', '3', [set], ['2024-05-01']],
			['Ember: Books 1-3', '1-3', [set], ['2024-05-01']],
		],
	);
	assert.deepEqual(existing[3], {
		t: 'Ember, Book 3',
		a: ['Ann Vale'],
		s: 'Ember',
		sn: '3',
		g: ['Fantasy'],
		r: ['2024-05-01'],
		e: [set],
	});
	assert.deepEqual(existing[4], {
		t: 'Ember: Books 1-3',
		a: ['Ann Vale'],
		s: 'Ember',
		sn: '1-3',
		g: ['Fantasy'],
		r: ['2024-05-01'],
		e: [set],
	});
	assert.deepEqual(
		[
			report.added.map((b: any) => b.t),
			report.editionsAdded.map((b: any) => b.t),
			report.datesFilled.map((b: any) => b.t),
			report.matched,
		],
		[['Ember, Book 3', 'Ember: Books 1-3'], ['Spark', 'Flame'], ['Spark'], 1],
	);
	assert.deepEqual(report.boxSets, [{title: 'Ember: Books 1-3', authors: ['Ann Vale'], titles: 2, added: 1}]);
	assert.deepEqual(Check.validate(existing, {}), {errors: [], warnings: []});

	// the same set again changes nothing; Goodreads' copy of it fills in the edition on every title
	assert.deepEqual(merge(existing, [structuredClone(box)]).added, []);
	const gr = merge(existing, [
		book('The Ember Trilogy', 'Ann Vale', {s: 'Ember', sn: '1-3', ...ed({ext: {goodreads: '99'}})}),
	]);
	assert.deepEqual(gr.added, []);
	assert.deepEqual(
		[0, 1, 3, 4].map(i => existing[i].e.at(-1)),
		Array(4).fill({...set, ext: {...set.ext, goodreads: '99'}}),
	);
	assert.equal(existing.length, 5, 'the set found by its edition, though Goodreads names it otherwise');
	assert.equal(existing[0].e.length, 2, "the title's own edition is left alone");

	// a single title imported later finds the title the set added
	assert.equal(
		merge(existing, [book('Ember Falls', 'Ann Vale', {s: 'Ember', sn: '3', ...ed({ext: {'audible.com': 'B3'}})})])
			.added.length,
		0,
	);
	assert.deepEqual(existing[3].e, [{...set, ext: {...set.ext, goodreads: '99'}}, {ext: {'audible.com': 'B3'}}]);
});

test('merge: a box set already in the catalog as one book gains its titles; without ids or excluded it stays as is', () => {
	const whole = [
		book('Ember: Books 1-3', 'Ann Vale', {s: 'Ember', sn: '1-3', ...ed({ext: {'audible.com': 'BBOX'}})}),
	];
	merge(whole, [
		book('Ember: Books 1-3', 'Ann Vale', {
			s: 'Ember',
			sn: '1-3',
			...ed({ext: {'audible.com': 'BBOX'}, p: ['Gull Audio']}),
		}),
	]);
	const set = {ext: {'audible.com': 'BBOX'}, p: ['Gull Audio'], desc: 'Ember: Books 1-3'};
	assert.deepEqual(whole, [
		book('Ember: Books 1-3', 'Ann Vale', {s: 'Ember', sn: '1-3', e: [set]}),
		...[1, 2, 3].map(n => book(`Ember, Book ${n}`, 'Ann Vale', {s: 'Ember', sn: String(n), e: [set]})),
	]);

	const none: any[] = [];
	merge(none, [book('Ember: Books 1-3', 'Ann Vale', {s: 'Ember', sn: '1-3', ...ed({n: ['Hollis Marr']})})]);
	assert.deepEqual(
		none.map(b => b.sn),
		['1-3'],
		'nothing would tie the titles together',
	);

	const kept: any[] = [];
	const report = merge(
		kept,
		[book('Ember: Books 1-3', 'Ann Vale', {s: 'Ember', sn: '1-3', ...ed({ext: {'audible.com': 'BBOX'}})})],
		Exclusions.parse('BBOX\n'),
	);
	assert.deepEqual([kept, report.excluded.length], [[], 4]);
});

test('collections: a range is a collection, sorted after the titles of its series', () => {
	assert.deepEqual(['1-3', ' 4-6 ', '2.5-3', '3', '3-3', '3-1', '', undefined].map(Series.range), [
		[1, 3],
		[4, 6],
		[2.5, 3],
		null,
		null,
		null,
		null,
		null,
	]);
	assert.equal(B(book('Set', 'A', {s: 'S', sn: '1-3'})).isCollection(), true);
	assert.equal(B(book('Set', 'A', {sn: '1-3'})).isCollection(), false, 'no series, no collection');
	const books = Bs([
		book('Set B', 'A', {s: 'S', sn: '4-6'}),
		book('Set A', 'A', {s: 'S', sn: '1-3'}),
		book('Omnibus', 'A', {s: 'S', sn: '1-6'}),
		book('Three', 'A', {s: 'S', sn: '3'}),
		book('Loose', 'A', {s: 'S'}),
		book('One', 'A', {s: 'S', sn: '1'}),
		book('Novella', 'A', {s: 'S', sn: '1.5'}),
	]);
	assert.deepEqual(
		books.sort(Book.bySeriesNumber).map((b: any) => b.title),
		['One', 'Novella', 'Three', 'Loose', 'Set A', 'Omnibus', 'Set B'],
	);
	assert.deepEqual(
		new Catalog({books})
			.works('authors', 'A')
			.series[0].books.map((b: any) => b.title)
			.slice(-3),
		['Set A', 'Omnibus', 'Set B'],
	);
});

test("merge: another Hardcover book found by a box set's edition on titles in a row is kept as their collection", () => {
	const box = () => ({ext: {'audible.com': 'BBOX', hardcover: '700'}});
	const books = [
		book('One', 'Ann Vale', {s: 'Gull Isle', sn: '1', ext: {hardcover: '71'}, ...ed(box())}),
		book('Two', 'Ann Vale', {s: 'Gull Isle', sn: '2', ext: {hardcover: '72'}, ...ed(box())}),
	];
	const report = merge(
		books,
		[book('Gull Isle Duology', 'Ann Vale', {ext: {hardcover: '70'}, r: ['2025-02-02'], ...ed(box())})],
		null,
		{allDates: true},
	);
	assert.deepEqual(books[2], {
		t: 'Gull Isle Duology',
		a: ['Ann Vale'],
		s: 'Gull Isle',
		sn: '1-2',
		r: ['2025-02-02'],
		ext: {hardcover: '70'},
		e: [{ext: {'audible.com': 'BBOX', hardcover: '700'}, desc: 'Gull Isle Duology'}],
	});
	assert.deepEqual(
		books.map(b => b.r),
		Array(3).fill(['2025-02-02']),
	);
	assert.deepEqual([report.added.length, report.boxSets.length], [1, 1]);
	// read again: the set finds itself, and reading it reads its titles
	merge(
		books,
		[book('Gull Isle Duology', 'Ann Vale', {ext: {hardcover: '70'}, r: ['2026-03-03'], ...ed(box())})],
		null,
		{allDates: true},
	);
	assert.deepEqual([books.length, books.map(b => b.r.at(-1))], [3, Array(3).fill('2026-03-03')]);
	// a title's own Hardcover book reads only that title, even when the box set's edition finds another title first
	merge(books, [book('Two', 'Ann Vale', {ext: {hardcover: '72'}, r: ['2026-04-04'], ...ed(box())})], null, {
		allDates: true,
	});
	assert.deepEqual(
		books.map(b => b.r.at(-1)),
		['2026-03-03', '2026-04-04', '2026-03-03'],
	);
	// exports: the set goes to Hardcover and Goodreads as the set's edition, its titles without it
	assert.deepEqual(
		HardcoverSync.planExport(Bs(books), []).add.map(a => [a.book, a.edition]),
		[
			[71, null],
			[72, null],
			[70, 700],
		],
	);
	const rows = Csv.parse(
		new GoodreadsExporter().write(
			Bs([
				book('One', 'Ann Vale', {s: 'Gull Isle', sn: '1', ...ed({ext: {goodreads: '9'}})}),
				book('Gull Isle Duology', 'Ann Vale', {s: 'Gull Isle', sn: '1-2', ...ed({ext: {goodreads: '9'}})}),
			]),
		).text,
	);
	assert.deepEqual(
		rows.map(r => r['Book Id']),
		['', '9'],
	);
});

test('Merger.boxSets keeps each box set in the catalog as its own book and as its titles', () => {
	const tide = {ext: {'audible.com': 'BTIDE'}},
		ember = {ext: {'audible.com': 'BEMBER'}, desc: 'Ember: Books 1-2'};
	const books = Bs([
		book('Tide: Books 1-3', 'Bo Lin', {s: 'Tide', sn: '1-3', r: ['2024'], ...ed({...tide})}),
		book('Tide Two', 'Bo Lin', {s: 'Tide', sn: '2'}),
		book('Spark', 'Ann Vale', {s: 'Ember', sn: '1', r: ['2023', '2024'], ...ed({...ember})}),
		book('Flame', 'Ann Vale', {s: 'Ember', sn: '2', r: ['2024'], ...ed({...ember})}),
		book('Gap One', 'Cy Hale', {s: 'Gap', sn: '1', ...ed({ext: {'audible.com': 'BGAP'}})}), // not in a row: no set
		book('Gap Three', 'Cy Hale', {s: 'Gap', sn: '3', ...ed({ext: {'audible.com': 'BGAP'}})}),
	]);
	const report = json(Merger.boxSets(books, Exclusions.parse('Tide, Book 3 | Bo Lin\n')));
	const tideSet = {...tide, desc: 'Tide: Books 1-3'};
	assert.deepEqual(json(books.slice(6)), [
		book('Tide, Book 1', 'Bo Lin', {s: 'Tide', sn: '1', r: ['2024'], e: [tideSet]}),
		book('Ember: Books 1-2', 'Ann Vale', {s: 'Ember', sn: '1-2', r: ['2024'], e: [ember]}),
	]);
	assert.deepEqual(json(books[1].editions), [tideSet], "a title there already gains the set's edition");
	assert.deepEqual([report.added.length, report.excluded.map((b: any) => b.t)], [2, ['Tide, Book 3']]);
	assert.deepEqual(Check.validate(json(books), {}).errors, []);
	// done once, there is nothing more to do
	const again = Merger.boxSets(books, Exclusions.parse('Tide, Book 3 | Bo Lin\n'));
	assert.deepEqual([again.added, again.boxSets], [[], []]);
	// with no description the set is named after its series
	const plain = Bs([
		book('A', 'X', {s: 'Saga', sn: '1', ...ed({ext: {goodreads: '5'}})}),
		book('B', 'X', {s: 'Saga', sn: '2', ...ed({ext: {goodreads: '5'}})}),
	]);
	Merger.boxSets(plain);
	assert.deepEqual(
		json(plain[2]),
		book('Saga, Books 1-2', 'X', {s: 'Saga', sn: '1-2', e: [{ext: {goodreads: '5'}}]}),
	);
});

test('Audible and Goodreads exports: a box set is read with its range', () => {
	const audible = new AudibleImporter().read(
		'Title,Title Short,Authors,Series,Book Numbers,Progress,ASIN\n' +
			'"Ember: Books 1-3","Ember: Books 1-3",Ann Vale,"Ember (books 1-3)",1-3,Finished,BBOX\n',
	);
	assert.deepEqual(json(audible.books), [
		book('Ember: Books 1-3', 'Ann Vale', {s: 'Ember', sn: '1-3', ...ed({ext: {'audible.com': 'BBOX'}})}),
	]);
	const goodreads = new GoodreadsImporter().read(
		GR_HEADER + '99,"The Ember Trilogy (Ember, #1-3)",Ann Vale,,Audible Audio,read,,2024/05/01\n',
	);
	assert.deepEqual(json(goodreads.books), [
		book('The Ember Trilogy', 'Ann Vale', {
			s: 'Ember',
			sn: '1-3',
			...ed({ext: {goodreads: '99'}}),
			r: ['2024-05-01'],
		}),
	]);
});

test('editions as text: formatted for the card and read back from the form', () => {
	const edition = {
		ext: {'audible.com': 'B0X', goodreads: '4242'},
		isbn: ISBN_A,
		n: ['Ann Vale'],
		p: ['Gull Audio'],
		d: '2021-05',
		len: 642,
		desc: 'UK edition',
	};
	const line = E(edition).format();
	assert.equal(
		line,
		`UK edition; Narrated by Ann Vale; ASIN audible.com B0X; Goodreads 4242; ISBN ${ISBN_A}; Publisher Gull Audio; Released 2021-05; Length 10h 42m`,
	);
	assert.deepEqual(json(Edition.parse(line)), {editions: [edition], bad: [], book: {}});
	// text without a label is the description, once per edition; anything else unreadable is reported;
	// a second ISBN is another edition
	assert.deepEqual(
		json(
			Edition.parse(
				`asin: B1; isbn 978-0-00-000000-2, 0306406152; Dramatized adaptation\n\n${ISBN_B}; 2020; 45 min; narrator R. T. Hale\n` +
					'Audio CD; Goodreads x; second description\nDescription: First edition',
			),
		),
		{
			editions: [
				{ext: {'audible.com': 'B1'}, isbn: ISBN_A, desc: 'Dramatized adaptation'},
				{isbn: ISBN_BOX},
				{isbn: ISBN_B, n: ['R. T. Hale'], d: '2020', len: 45},
				{desc: 'Audio CD'},
				{desc: 'First edition'},
			],
			bad: ['Goodreads x', 'second description'],
			book: {},
		},
	);
	// every catalog is named as the card names it, its edition's id or (with "book") the book's
	const ids = {
		goodreads: '4242',
		openlibrary: 'OL456M',
		isfdb: '1039718',
		bookbrainz: '0a1b2c3d-0000-4000-8000-000000000002',
	};
	assert.equal(
		E({ext: ids}).format(),
		'Goodreads 4242; Open Library OL456M; ISFDB 1039718; BookBrainz 0a1b2c3d-0000-4000-8000-000000000002',
	);
	assert.deepEqual(
		json(
			Edition.parse(
				`${E({ext: ids}).format()}; Open Library book OL123W; ISFDB edition https://www.isfdb.org/cgi-bin/pl.cgi?1039718=; Wikidata Q1`,
			),
		),
		{editions: [{ext: ids}], bad: ['Wikidata Q1'], book: {openlibrary: 'OL123W'}},
	);
});

test('ASINs by site: read from text, an ASIN without a site is audible.com\'s, and old "id" ASINs are audible.com\'s', () => {
	assert.deepEqual(
		Edition.parseSiteIds(
			'asin',
			'audible.com B0ABCDEFG1, B0X1234567 (amazon.co.uk); https://www.amazon.de/dp/B0ZZZZZZZ9?ref=x',
		),
		{ids: {'audible.com': 'B0ABCDEFG1', 'amazon.co.uk': 'B0X1234567', 'amazon.de': 'B0ZZZZZZZ9'}, bad: []},
	);
	assert.deepEqual(
		Edition.parseSiteIds(
			'asin',
			'https://www.audible.co.uk/pd/The-Salt-Road-Audiobook/B0SALTROAD?qid=1 b0lower001',
		),
		{ids: {'audible.co.uk': 'B0SALTROAD', 'audible.com': 'B0LOWER001'}, bad: []},
	);
	assert.deepEqual(Edition.parseSiteIds('asin', 'B0ABCDEFG1', 'amazon.com'), {
		ids: {'amazon.com': 'B0ABCDEFG1'},
		bad: [],
	});
	// a second ASIN for one site, a site with no ASIN, or a shop that isn't Amazon's can't be read
	assert.deepEqual(Edition.parseSiteIds('asin', 'audible.com B1, audible.com B2').bad, ['audible.com B2']);
	assert.deepEqual(Edition.parseSiteIds('asin', 'audible.com').bad, ['audible.com']);
	assert.deepEqual(Edition.parseSiteIds('asin', 'kobo.com B1').bad, ['kobo.com']);
	// a word is no ASIN, typed in the text or in a site's field, nor is more than ten letters and digits
	assert.deepEqual(Edition.parseSiteIds('asin', 'audible'), {ids: null, bad: ['audible']});
	assert.deepEqual(Edition.parseSiteIds('asin', 'audible.com none').bad, ['audible.com', 'none']);
	assert.deepEqual(Edition.parse('ASIN none; Narrated by Cy Hale').bad, ['ASIN none']);
	assert.deepEqual(Edition.fromFields({'ext:audible.com': 'none', n: 'Cy Hale'}).bad.map(en), [
		'ASIN audible.com none',
	]);
	assert.deepEqual(Edition.fromFields({'ext:amazon.com': 'B0ABCDEFG12'}).bad.map(en), [
		'ASIN amazon.com B0ABCDEFG12',
	]);
	assert.equal(ExternalCatalog.readId('Audible', 'edition', 'audible'), null);
	assert.deepEqual(ExternalCatalog.readId('b0abcdefg1', 'edition', 'audible'), {
		catalog: 'audible.com',
		id: 'B0ABCDEFG1',
	});
	// but one stored from before, a hand-made catalog's, is kept, and passes the Check
	assert.ok(ExternalCatalog.isId('audible.com', 'edition', 'BBOX'));
	assert.deepEqual(ExternalCatalog.problems({'audible.com': 'BBOX'}, 'edition'), {errors: [], warnings: []});
	// shown with Audible's sites first
	assert.equal(
		E({ext: {'amazon.com': 'B2', 'audible.co.uk': 'B1'}}).format(),
		'ASIN audible.co.uk B1, amazon.com B2',
	);
	// an edition's ASIN from before sites ("id") is audible.com's
	assert.deepEqual(
		BackupV1.fixBooks([
			{
				t: 'A',
				a: ['B'],
				e: [
					{id: 'B1', gr: '7'},
					{id: 'B2', asin: {'amazon.com': 'B3'}},
				],
			},
		])[0].e,
		[{ext: {'audible.com': 'B1', goodreads: '7'}}, {ext: {'audible.com': 'B2', 'amazon.com': 'B3'}}],
	);
	// one that disagrees with the audible.com ASIN it has is left for validate() to report
	const [odd] = BackupV1.fixBooks([{t: 'A', a: ['B'], e: [{id: 'B1', asin: {'audible.com': 'B2'}}]}]);
	assert.ok(Check.validate([odd], {}).errors.some((e: any) => e.includes("unknown key 'id'")));
	assert.ok(
		Check.validate([book('A', 'B', ed({ext: {'kobo.com': 'B1'}}))], {}).warnings.some((e: any) =>
			e.includes("'kobo.com' is not an external catalog this app knows"),
		),
	);
	assert.ok(
		Check.validate([book('A', 'B', ed({ext: {}}))], {}).errors.some((e: any) =>
			e.includes("'ext' must map external catalogs to ids"),
		),
	);
	assert.ok(
		Check.validate([book('A', 'B', ed({ext: 'B1'}))], {}).errors.some((e: any) => e.includes("'ext' must map")),
	);
});

test('ASINs by site: each site may have its own, so only another ASIN on the same site is another edition', () => {
	const us = {ext: {'audible.com': 'B1'}};
	assert.ok(E(us).sameAs(E({ext: {'amazon.com': 'B1'}})), 'the same ASIN on another site');
	assert.ok(!E(us).sameAs(E({ext: {'audible.com': 'B2'}})), 'another ASIN on audible.com');
	assert.ok(
		E({...us, ext: {...us.ext, hardcover: '5'}}).sameAs(E({ext: {'amazon.com': 'B9', hardcover: '5'}})),
		"another site's ASIN does not disagree",
	);
	// a Hardcover import's amazon.com ASIN fills in the edition an Audible import added
	const books = [
		book('Tidewater', 'Ann Vale', {ext: {hardcover: '77'}, ...ed({ext: {'audible.com': 'B0TIDEWAT1'}, len: 600})}),
	];
	const report = merge(books, [
		book('Tidewater', 'Ann Vale', {
			ext: {hardcover: '77'},
			...ed({ext: {'amazon.com': 'B0TIDEWAT9', hardcover: '501'}}),
		}),
	]);
	assert.deepEqual(books[0].e, [
		{ext: {'audible.com': 'B0TIDEWAT1', 'amazon.com': 'B0TIDEWAT9', hardcover: '501'}, len: 600},
	]);
	assert.deepEqual(report.idsFilled.asin, books);
	// and is found again by it
	assert.equal(merge(books, [book('Tide Water', 'Someone', ed({ext: {'amazon.co.uk': 'B0TIDEWAT9'}}))]).matched, 1);
	// an Audible export from another site keeps that site's ASINs
	const csv = 'Title,Authors,Progress,ASIN\nTidewater,Ann Vale,Finished,B0TIDEWATU\n';
	assert.deepEqual(json(new AudibleImporter('audible.co.uk').read(csv).books[0].editions), [
		{ext: {'audible.co.uk': 'B0TIDEWATU'}},
	]);
	assert.deepEqual(json(new AudibleImporter().read(csv).books[0].editions), [{ext: {'audible.com': 'B0TIDEWATU'}}]);
	// an ASIN in a Goodreads-style CSV is amazon.com's
	assert.deepEqual(
		json(
			new GoodreadsImporter().read(
				'Book Id,Title,Author,Binding,Exclusive Shelf,ASIN\n42,Tidewater,Ann Vale,Audible Audio,read,B0TIDEWATA\n',
			).books[0].editions,
		),
		[{ext: {'amazon.com': 'B0TIDEWATA', goodreads: '42'}}],
	);
});

test('editions as fields: one field per part in the book form, each checked on its own', () => {
	const edition = {
		ext: {'audible.com': 'B0X', goodreads: '4242', hardcover: '31337'},
		isbn: ISBN_A,
		n: ['Ann Vale', 'Bo Reed'],
		p: ['Gull Audio'],
		d: '2021-05',
		len: 642,
		desc: 'UK edition; abridged',
	};
	const fields = E(edition).fields();
	assert.deepEqual(fields, {
		desc: 'UK edition; abridged',
		n: 'Ann Vale, Bo Reed',
		'ext:goodreads': '4242',
		'ext:hardcover': '31337',
		isbn: ISBN_A,
		p: 'Gull Audio',
		d: '2021-05',
		len: '10h 42m',
		'ext:audible.com': 'B0X',
	});
	assert.deepEqual(json(Edition.fromFields(fields)), {editions: [edition], bad: [], book: {}});
	// a field per site; a page's address gives its site's ASIN; another ASIN for a site that has one can't be read
	assert.deepEqual(
		json(
			Edition.fromFields({'ext:audible.co.uk': 'b0uk', 'ext:amazon.com': 'https://www.amazon.com/dp/B0AMAZON01'})
				.editions,
		),
		[{ext: {'audible.co.uk': 'B0UK', 'amazon.com': 'B0AMAZON01'}}],
	);
	assert.deepEqual(Edition.fromFields({'ext:audible.com': 'B1, B2', 'ext:amazon.com': ''}).bad.map(en), [
		'ASIN audible.com B1, B2',
	]);
	assert.ok(ExternalCatalog.ASIN_SITES.includes('amazon.se') && ExternalCatalog.ASIN_SITES.includes('audible.co.uk'));
	// empty fields are no edition; a second ISBN is another edition; an edition's address gives its id, a book's the book
	assert.deepEqual(json(Edition.fromFields({desc: '  ', p: ''})), {editions: [], bad: [], book: {}});
	assert.deepEqual(
		json(
			Edition.fromFields({
				isbn: '978-0-00-000000-2, 0306406152',
				'ext:hardcover': 'https://hardcover.app/books/the-salt-road/editions/501',
			}),
		),
		{editions: [{ext: {hardcover: '501'}, isbn: ISBN_A}, {isbn: ISBN_BOX}], bad: [], book: {}},
	);
	assert.deepEqual(
		json(Edition.fromFields({'ext:audible.com': 'B1', 'ext:hardcover': 'https://hardcover.app/id/book/909'})),
		{editions: [{ext: {'audible.com': 'B1'}}], bad: [], book: {hardcover: '909'}},
	);
	// what can't be read is reported with the field's name, and left out
	const unread = Edition.fromFields({
		'ext:audible.com': 'B1',
		'ext:goodreads': 'x',
		d: '2021-13',
		len: 'long',
		isbn: '978',
	});
	assert.deepEqual(
		{...json(unread), bad: unread.bad.map(en)},
		{
			editions: [{ext: {'audible.com': 'B1'}}],
			bad: ['Goodreads edition x', 'ISBN 978', 'Released 2021-13', 'Length long'],
			book: {},
		},
	); // a book's page on Goodreads gives its id
	assert.deepEqual(
		json(
			Edition.fromFields({'ext:goodreads': 'https://www.goodreads.com/book/show/4242-the-salt-road?ref=nav'})
				.editions,
		),
		[{ext: {goodreads: '4242'}}],
	);
});

test('idFromAddress: the id a pasted address names, and the field it goes in', () => {
	assert.deepEqual(Edition.idFromAddress('https://www.audible.co.uk/pd/The-Salt-Road-Audiobook/b0saltroad?qid=1'), {
		field: 'ext:audible.co.uk',
		id: 'B0SALTROAD',
	});
	assert.deepEqual(Edition.idFromAddress('https://www.amazon.com/The-Salt-Road/dp/B0AMAZON01/ref=sr_1_1'), {
		field: 'ext:amazon.com',
		id: 'B0AMAZON01',
	});
	assert.deepEqual(Edition.idFromAddress('amazon.de/gp/product/B0AMAZON02'), {
		field: 'ext:amazon.de',
		id: 'B0AMAZON02',
	});
	assert.deepEqual(Edition.idFromAddress(' https://www.goodreads.com/book/show/4242.The_Salt_Road '), {
		field: 'ext:goodreads',
		id: '4242',
	});
	assert.deepEqual(Edition.idFromAddress('goodreads.com/book/show/4242'), {field: 'ext:goodreads', id: '4242'});
	assert.deepEqual(Edition.idFromAddress('https://hardcover.app/books/the-salt-road/editions/501'), {
		field: 'ext:hardcover',
		id: '501',
	});
	assert.deepEqual(Edition.idFromAddress('https://audiobookdb.org/releases/Kx7UDyK3gMqj'), {
		field: 'ext:audiobookdb',
		id: 'Kx7UDyK3gMqj',
	});
	// ids, a Hardcover book's address, a Goodreads work or another site's page name no edition
	for (const text of [
		'B0SALTROAD',
		'4242',
		'',
		'https://hardcover.app/books/the-salt-road',
		'https://www.goodreads.com/work/editions/99',
		'https://www.kobo.com/dp/B0SALTROAD',
	])
		assert.equal(Edition.idFromAddress(text), null, text);
});

test('saving a book keeps the copies of a shared edition in step', () => {
	const catalog = new Catalog({
		books: Bs([
			book('Two', 'A', ed({ext: {'audible.com': 'BBOX'}, p: ['Gull Audio']}, {ext: {'audible.com': 'B2'}})),
			book('Three', 'A', ed({ext: {'audible.com': 'BBOX'}, p: ['Gull Audio']})),
			book('Other', 'A', ed({ext: {'audible.com': 'B9'}, isbn: [ISBN_BOX]})),
		]),
	});
	catalog.books.forEach((b, i) => {
		b.id = `book-${i}`;
	});
	const books = () => json(catalog.books);
	// editing the box set on one title edits it on the other; an edition sharing only an ISBN is left alone
	assert.equal(
		catalog.saveBook(
			'book-0',
			B(
				book(
					'Two',
					'A',
					ed(
						{ext: {'audible.com': 'BBOX'}, p: ['Kestrel Audio'], isbn: [ISBN_BOX]},
						{ext: {'audible.com': 'B2'}},
					),
				),
			),
		),
		1,
	);
	assert.deepEqual(
		books().map((b: any) => b.e[0]),
		[
			{ext: {'audible.com': 'BBOX'}, p: ['Kestrel Audio'], isbn: [ISBN_BOX]},
			{ext: {'audible.com': 'BBOX'}, p: ['Kestrel Audio'], isbn: [ISBN_BOX]},
			{ext: {'audible.com': 'B9'}, isbn: [ISBN_BOX]},
		],
	);
	// a new title typed with the box set's ASIN is linked to it and gets its details
	const four = book('Four', 'A', ed({ext: {'audible.com': 'BBOX'}, len: 900}));
	assert.equal(catalog.saveBook(null, B(four)), 2);
	assert.ok(catalog.books[3].id, 'a book added gets an id');
	assert.deepEqual(books()[3].e, [{ext: {'audible.com': 'BBOX'}, isbn: [ISBN_BOX], p: ['Kestrel Audio'], len: 900}]);
	assert.deepEqual(books()[1].e, books()[3].e);
	// removing the edition from one title leaves the others
	assert.equal(catalog.saveBook(catalog.books[3].id, B(book('Four', 'A'))), 0);
	assert.throws(() => catalog.saveBook('nobody', B(book('Five', 'A'))), /no book is stored under nobody/);
	assert.equal(books()[1].e[0].ext['audible.com'], 'BBOX');
});

// ------------------------------------------------------------------ duplicates
test("duplicate groups pair books an import would match, but not a box set's titles", () => {
	const books = [
		book('The Salt Road', 'Marisol Quenby', {s: 'Lantern Coast', sn: '1', ...ed({ext: {'audible.com': 'B1'}})}),
		book('Beacons', 'Marisol Quenby', {s: 'Lantern Coast', sn: '2', ...ed({ext: {'audible.com': 'BBOX'}})}),
		book('The Drowned Chart', 'Marisol Quenby', {
			s: 'Lantern Coast',
			sn: '3',
			...ed({ext: {'audible.com': 'BBOX'}}),
		}),
		book('Salt Road', 'Marisol Quenby', {
			s: 'The Lantern Coast Series',
			sn: '1',
			...ed({ext: {goodreads: '4242'}}),
		}),
		book('Lantern Coast 2: Beacons', 'Marisol Quenby, Tobias Frane'),
		book('Beacons', 'Someone Else'),
		book('Lantern Coast, Books 1-3', 'Marisol Quenby', {s: 'Lantern Coast', sn: '1-3'}),
	];
	// same series and number; Audible's long title for "Beacons"; different authors and the boxed set stay apart
	assert.deepEqual(findDuplicates(books), [
		[0, 3],
		[1, 4],
	]);
	// a pair marked as different books is not offered again, whichever way round
	const notSame = [Duplicates.pairKey(B(books[4]), B(books[1]))];
	assert.deepEqual(findDuplicates(books, notSame), [[0, 3]]);
	assert.deepEqual(findDuplicates([]), []);
});

test('Book.merge keeps the picked fields and combines genres, dates listened and editions', () => {
	const a = book('Salt Road', 'Marisol Quenby', {
		s: 'Lantern Coast',
		sn: '1',
		g: ['Fantasy'],
		r: ['2025-11-20'],
		...ed({ext: {goodreads: '4242'}, p: ['Gullwing Audio']}, {isbn: ISBN_BOX}),
	});
	const b = book('The Salt Road', 'Marisol Quenby', {
		s: 'The Lantern Coast',
		sn: '1',
		g: ['Fantasy', 'Adventure'],
		r: ['2023-06-02', '2025-11-20'],
		ext: {hardcover: '77'},
		...ed(
			{ext: {'audible.com': 'B1', goodreads: '4242'}, n: ['Tobias Frane'], len: 642},
			{ext: {'audible.com': 'B2'}},
		),
	});
	// by default the first entry that has a value wins; the narrator only b's edition has
	assert.deepEqual(json(Book.merge(Bs([a, b]))), {
		t: 'Salt Road',
		a: ['Marisol Quenby'],
		s: 'Lantern Coast',
		sn: '1',
		g: ['Fantasy', 'Adventure'],
		r: ['2023-06-02', '2025-11-20'],
		ext: {hardcover: '77'},
		e: [
			{ext: {'audible.com': 'B1', goodreads: '4242'}, n: ['Tobias Frane'], p: ['Gullwing Audio'], len: 642},
			{isbn: ISBN_BOX},
			{ext: {'audible.com': 'B2'}},
		],
	});
	const picked = json(Book.merge(Bs([a, b]), {title: 1, series: 1}));
	assert.equal(picked.t, 'The Salt Road');
	assert.equal(picked.s, 'The Lantern Coast');
	// the inputs are left alone
	assert.deepEqual(a.e, [{ext: {goodreads: '4242'}, p: ['Gullwing Audio']}, {isbn: ISBN_BOX}]);
	assert.deepEqual(Check.validate([picked], {}).errors, []);
});

test('editions that do not disagree on an ASIN, Goodreads id or ISBN can be joined, on merge or later', () => {
	const audible = book('Salt Road', 'Marisol Quenby', ed({ext: {'audible.com': 'B1'}, len: 642}));
	const goodreads = book(
		'Salt Road',
		'Marisol Quenby',
		ed({ext: {goodreads: '4242'}, isbn: ISBN_B, p: ['Gull Audio'], len: 600}),
	);
	const joinable = (editions: any) => Edition.joinable(editions.map(E));
	assert.equal(joinable([{ext: {'audible.com': 'B1'}}, {ext: {goodreads: '4242'}}]), true);
	assert.equal(joinable([{ext: {'audible.com': 'B1'}}, {ext: {'audible.com': 'B2'}}]), false);
	assert.equal(
		joinable([
			{ext: {'audible.com': 'B1'}, isbn: ISBN_A},
			{ext: {goodreads: '4242'}, isbn: ISBN_B},
		]),
		false,
		'another ISBN is another edition',
	);
	assert.equal(joinable([{ext: {'audible.com': 'B1'}}]), false);
	// the first edition's values win
	assert.deepEqual(json(Book.merge(Bs([audible, goodreads]), {joinEditions: true}).editions), [
		{ext: {'audible.com': 'B1', goodreads: '4242'}, isbn: ISBN_B, p: ['Gull Audio'], len: 642},
	]);
	assert.equal(Book.merge(Bs([audible, goodreads])).editions.length, 2);
	assert.equal(audible.e[0].gr, undefined); // the inputs are left alone

	const books = Bs([
		book('Two Editions', 'A', ed({ext: {'audible.com': 'B1'}}, {ext: {goodreads: '7'}})),
		book('Two Asins', 'A', ed({ext: {'audible.com': 'B2'}}, {ext: {'audible.com': 'B3'}})),
		book('Box One', 'A', ed({ext: {'audible.com': 'BBOX'}}, {ext: {goodreads: '8'}})),
		book('Box Two', 'A', ed({ext: {'audible.com': 'BBOX'}})),
		book('One', 'A', ed({ext: {'audible.com': 'B4'}})),
	]);
	assert.deepEqual(new Duplicates(books).splitEditions(), [0]);
	assert.deepEqual(new Duplicates(books, textMarks([Duplicates.editionsKey(books[0])])).splitEditions(), []);
	assert.equal(
		Duplicates.editionsKey(B(book('x', 'y', ed({ext: {goodreads: '7'}}, {ext: {'audible.com': 'B1'}})))),
		Duplicates.editionsKey(books[0]),
	);
});

test('narrators: a narrator on the book moves onto its editions', () => {
	// a narrator on the book was one text, from before narrators were lists
	assert.deepEqual(
		BackupV1.fixBooks([
			{
				t: 'A',
				a: 'B',
				n: 'Ann Vale',
				e: [{ext: {'audible.com': 'B1'}}, {ext: {'audible.com': 'B2'}, n: 'R. T. Hale'}],
			},
		]),
		[
			{
				t: 'A',
				a: ['B'],
				e: [
					{ext: {'audible.com': 'B1'}, n: ['Ann Vale']},
					{ext: {'audible.com': 'B2'}, n: ['R. T. Hale']},
				],
			},
		],
	);
	assert.deepEqual(BackupV1.fixBooks([{t: 'A', a: 'B', n: 'Ann Vale'}]), [
		{t: 'A', a: ['B'], e: [{n: ['Ann Vale']}]},
	]);
	assert.deepEqual(BackupV1.fixEditions({t: 'A', a: ['B'], n: ' '}), {t: 'A', a: ['B']});
	// from before editions: ids and narrator make one edition
	assert.deepEqual(BackupV1.fixBooks([{t: 'A', a: 'B', n: 'Ann Vale', id: 'B1'}])[0].e, [
		{ext: {'audible.com': 'B1'}, n: ['Ann Vale']},
	]);
	assert.deepEqual(Check.validate(BackupV1.fixBooks([{t: 'A', a: 'B', n: 'Ann Vale', id: 'B1'}]), {}), {
		errors: [],
		warnings: [],
	});
	assert.ok(
		Check.validate([{t: 'A', a: ['B'], n: ['Ann Vale']}], {}).errors.some((e: any) =>
			e.includes("unknown key 'n'"),
		),
	);

	assert.deepEqual(
		B(
			book('A', 'B', ed({n: ['Ann Vale']}, {n: ['R. T. Hale']}, {n: ['Ann Vale']}, {ext: {'audible.com': 'B3'}})),
		).narrators(),
		['Ann Vale', 'R. T. Hale'],
	);
	// an import's narrator never replaces the one you have
	const existing = [book('One', 'Author', ed({ext: {'audible.com': 'B1'}, n: ['Mine']}))];
	merge(existing, [book('One', 'Author', ed({ext: {goodreads: '7'}, n: ['A guess']}))]);
	assert.deepEqual(existing[0].e, [{ext: {'audible.com': 'B1', goodreads: '7'}, n: ['Mine']}]);
});

test('text helpers: a count with its word, a long list cut to its first three, and what went wrong, whatever was thrown', () => {
	assert.equal(Text.plural(1, 'book'), '1 book');
	assert.equal(Text.plural(0, 'book'), '0 books');
	assert.equal(Text.plural(3, 'Goodreads id'), '3 Goodreads ids');
	assert.equal(Text.plural(2, 'series', 'series'), '2 series');

	assert.equal(Text.firstThree(['a', 'b']), 'a, b');
	assert.equal(Text.firstThree(['a', 'b', 'c']), 'a, b, c');
	assert.equal(Text.firstThree(['a', 'b', 'c', 'd', 'e'], '; '), 'a; b; c and 2 more');

	assert.equal(Text.errorText(new Error('no such book')), 'no such book');
	assert.equal(Text.errorText({message: 'from another realm'}), 'from another realm');
	assert.equal(Text.errorText('just text'), 'just text');
	assert.equal(Text.errorText(null), 'null');
});

test('an edition is found by its external ids and its ISBN', () => {
	const ed = Edition.fromJSON({ext: {'audible.co.uk': 'B0GULL0001', goodreads: '4242'}, isbn: '978-0-306-40615-7'});
	assert.deepEqual(ed.idAndIsbnKeys(), ['asin B0GULL0001', 'goodreads 4242', 'isbn 9780306406157']);
	assert.deepEqual(Edition.fromJSON({d: '2020-01-01'}).idAndIsbnKeys(), []);
});

test("the errors that stop an import are the books', not the series info's", () => {
	const catalog = Backup.toCatalog({
		books: [
			{t: 'Gull Song', a: ['Ann Vale'], s: 'Gull Isle', e: [{d: '2020-01-01'}]},
			{t: 'Lone', a: ['Ann Vale'], sn: '2', e: [{d: '2020-01-01'}]},
		],
		seriesInfo: {'Gull Isle': {total: 0, status: 'paused'}},
	});
	assert.equal(Check.check(catalog).errors.length, 3);
	assert.deepEqual(Check.bookErrors(catalog), ["book #1 ('Lone'): has a series number but no series"]);
});

test('a Hardcover book starts a stored book with its title, authors and featured series', () => {
	assert.deepEqual(
		HardcoverSync.bookRecord({
			title: ' Gull Song ',
			contributions: [{author: {name: 'Ann Vale'}}],
			featured_book_series: {position: 2.5, series: {name: 'Gull Isle'}},
		}),
		{t: 'Gull Song', a: ['Ann Vale'], s: 'Gull Isle', sn: '2.5'},
	);
	assert.deepEqual(HardcoverSync.bookRecord({title: 'Alone', contributions: [], featured_book_series: null}), {
		t: 'Alone',
		a: [],
	});
});

test('authors and narrators are lists; comma separated text from before is split on load', () => {
	assert.deepEqual(Text.splitNames('Ann Vale, R. T. Hale; Bo Reed & Cy Hale and Di Moss'), [
		'Ann Vale',
		'R. T. Hale',
		'Bo Reed',
		'Cy Hale',
		'Di Moss',
	]);
	assert.deepEqual(Text.splitNames('Ann Vale, Jr., Bo Reed, III'), ['Ann Vale, Jr.', 'Bo Reed, III']);
	assert.deepEqual(Text.splitNames(' Ann  Vale ,, Ann  Vale '), ['Ann Vale']);
	assert.deepEqual(Text.splitNames(''), []);
	assert.equal(Text.namesText(['Ann Vale', 'Bo Reed']), 'Ann Vale, Bo Reed');

	const old = {
		t: 'Old',
		a: 'Ann Vale, Bo Reed',
		e: [
			{ext: {'audible.com': 'B1'}, n: 'Cy Hale & Di Moss'},
			{ext: {'audible.com': 'B2'}, n: ['Kept, As Is']},
		],
	};
	assert.deepEqual(BackupV1.fixBooks([old]), [
		{
			t: 'Old',
			a: ['Ann Vale', 'Bo Reed'],
			e: [
				{ext: {'audible.com': 'B1'}, n: ['Cy Hale', 'Di Moss']},
				{ext: {'audible.com': 'B2'}, n: ['Kept, As Is']},
			],
		},
	]);
	assert.deepEqual(BackupV1.fixBooks([{t: 'No Author', a: '  '}]), [{t: 'No Author'}]);
	assert.deepEqual(Book.tidyJSON({t: 'T', a: ['A.B.  Quill', 'A. B. Quill'], e: [{n: ['R.T. Hale']}]}), {
		t: 'T',
		a: ['A. B. Quill'],
		e: [{n: ['R. T. Hale']}],
	});

	// validate wants lists; the loaders give it them
	const errors = Check.validate(
		[
			{t: 'A', a: 'Ann Vale'},
			{t: 'B', a: []},
			{t: 'C', a: ['X'], e: [{n: 'Cy Hale'}]},
		],
		{},
	).errors.join('\n');
	for (const needle of [
		"book #0 ('A'): 'a' must be a non-empty list of authors' names",
		"book #1 ('B'): 'a' must be a non-empty list",
		"'n' must be a non-empty list of narrators' names",
	]) {
		assert.ok(errors.includes(needle), needle);
	}
	assert.deepEqual(Check.validate(BackupV1.fixBooks([old]), {}), {errors: [], warnings: []});
	assert.ok(
		Check.validate([{t: 'A', a: ['X'], e: [{n: ['R.T. Hale']}]}], {}).warnings.some((w: any) =>
			w.includes("narrator 'R.T. Hale'"),
		),
	);

	// matching goes by the first author, as it did when authors were text, so keys and marks stay the same
	const loaded = (rec: any) => B(BackupV1.fixBooks([rec])[0]);
	assert.deepEqual(
		B({t: 'Old', a: ['Ann Vale', 'Bo Reed']}).keys(),
		loaded({t: 'Old', a: 'Ann Vale, Bo Reed'}).keys(),
	);
	assert.equal(
		Duplicates.pairKey(B({t: 'X', a: ['Ann Vale', 'Bo Reed']}), B({t: 'Y', a: ['Cy Hale']})),
		Duplicates.pairKey(loaded({t: 'X', a: 'Ann Vale, Bo Reed'}), loaded({t: 'Y', a: 'Cy Hale'})),
	);
	assert.deepEqual(B({t: 'Gone', a: ['Ann Vale', 'Bo Reed']}).exclusionEntries(), ['Gone | Ann Vale, Bo Reed']);
	assert.ok(Exclusions.parse('Gone | Ann Vale, Bo Reed').covers(B({t: 'Gone', a: ['Ann Vale']})));

	// editions as text: narrators are written and read back as one comma separated part
	assert.equal(
		E({n: ['Cy Hale', 'Di Moss'], ext: {'audible.com': 'B1'}}).format(),
		'Narrated by Cy Hale, Di Moss; ASIN audible.com B1',
	);
	assert.deepEqual(json(Edition.parse('Narrated by Cy Hale, Di Moss; ASIN B1').editions), [
		{ext: {'audible.com': 'B1'}, n: ['Cy Hale', 'Di Moss']},
	]);
	assert.deepEqual(B(book('A', 'B', ed({n: ['Cy Hale', 'Di Moss']}, {n: ['Di Moss']}))).narrators(), [
		'Cy Hale',
		'Di Moss',
	]);

	// imports give lists: Audible's and Goodreads' columns are split, and so are books from before, on load
	const [rec] = new AudibleImporter().rowToBook({
		Title: 'T',
		Authors: 'Ann Vale, Bo Reed',
		Narrators: 'Cy Hale, Di Moss',
		Progress: 'Finished',
		ASIN: 'B0000000A1',
	});
	assert.deepEqual(
		[rec!.authors, rec!.editions[0].narrators],
		[
			['Ann Vale', 'Bo Reed'],
			['Cy Hale', 'Di Moss'],
		],
	);
	const gr = new GoodreadsImporter().read(GR_HEADER + '4242,Kept,Ann Vale,"Cy Hale, Di Moss",Audible Audio,read,,\n')
		.books[0];
	assert.deepEqual([gr.authors, gr.editions[0].narrators], [['Ann Vale'], ['Cy Hale', 'Di Moss']]);
	const existing: any[] = [];
	merge(
		existing,
		BackupV1.fixBooks([
			{
				t: 'Text',
				a: 'Ann Vale, Bo Reed',
				s: 'Saga',
				sn: '1-2',
				e: [{ext: {'audible.com': 'BBOX'}, n: 'Cy Hale'}],
			},
		]),
	);
	assert.deepEqual(
		existing.map(b => [b.a, b.e[0].n]),
		Array(3).fill([['Ann Vale', 'Bo Reed'], ['Cy Hale']]),
	);
	const titles = Bs(existing);
	new Merger(titles).merge([]);
	assert.notEqual(titles[0].authors, titles[1].authors, 'each title has a list of its own');
});

test('backups carry the "Not duplicates" marks, and not-duplicates.txt lists them one per line', () => {
	const marks = ['["a","b","",""] ["c","b","",""]'];
	assert.deepEqual(Backup.read({books: [], notDuplicates: marks}).notDuplicates, marks);
	assert.equal(Backup.read({books: []}).notDuplicates, null);
	assert.equal(Backup.read([]).notDuplicates, null);
	assert.throws(() => Backup.read({books: [], notDuplicates: [1]}), /notDuplicates is not a list of strings/);
	assert.deepEqual(
		Duplicates.parseMarks('# header\n\n' + marks[0] + '\r\n  ' + marks[0] + '  \n["editions","id B1"]'),
		[marks[0], '["editions","id B1"]'],
	);
	assert.deepEqual(Duplicates.parseMarks(''), []);
});

// ------------------------------------------------------------ version 2 backups
// A catalog with a box set (one edition on two titles), series and people with info, one with no books, marks and exclusions.
const v2Catalog = () => {
	let n = 0;
	const catalog = Backup.toCatalog({
		books: [
			book('Tide One', 'Ann Vale', {
				s: 'Tide Saga',
				sn: '1',
				g: ['sea'],
				r: ['2024-05-01'],
				ext: {hardcover: '77'},
				...ed(
					{ext: {'audible.com': 'BSET'}, n: ['Cy Hale'], p: ['Gull Audio'], len: 600},
					{isbn: '9780000000002'},
				),
			}),
			book('Tide Two', 'Ann Vale', {
				s: 'Tide Saga',
				sn: '2',
				...ed({ext: {'audible.com': 'BSET'}, n: ['Cy Hale'], p: ['Gull Audio'], len: 600}),
			}),
			book('Tide Waters', 'Ann Vale'),
		],
		seriesInfo: {'Tide Saga': {total: 3, status: 'ongoing'}},
		authors: {'Ann Vale': {bio: 'Writes about the sea.'}, 'Bo Reed': {url: 'https://example.com/'}},
		excluded: ['Lost | Ann Vale', 'BGONE'],
	});
	catalog.assignIds(() => `u${++n}`);
	catalog.markNotDuplicates([catalog.books[0], catalog.books[2]]);
	return catalog;
};

test('a version 2 backup is the stored records by store and uid, without what is derived', () => {
	const catalog = v2Catalog();
	const backup = json(Backup.write(catalog));
	assert.deepEqual(Object.keys(backup), [
		'version',
		'books',
		'editions',
		'series',
		'contributors',
		'places',
		'marks',
		'exclusions',
	]);
	assert.equal(backup.version, Backup.VERSION);
	const ids = catalog.nameIds;
	const [one, two] = catalog.books;
	assert.deepEqual(backup.books[one.id!], {
		title: 'Tide One',
		authorIds: [ids.authors.get('Ann Vale')],
		seriesId: ids.series.get('Tide Saga'),
		number: '1',
		genres: ['sea'],
		read: ['2024-05-01'],
		external: {hardcover: '77'},
		editionIds: one.editions.map((e: any) => e.id),
	});
	assert.deepEqual(
		Object.keys(backup.books),
		catalog.books.map(b => b.id),
		"in the catalog's order",
	);
	assert.equal(one.editions[0].id, two.editions[0].id, "the box set's edition is one record");
	assert.deepEqual(backup.editions[one.editions[0].id!], {
		external: {'audible.com': 'BSET'},
		narratorIds: [ids.narrators.get('Cy Hale')],
		publisherIds: [ids.publishers.get('Gull Audio')],
		minutes: 600,
	});
	assert.deepEqual(backup.series, {[ids.series.get('Tide Saga')!]: {name: 'Tide Saga', total: 3, status: 'ongoing'}});
	assert.deepEqual(
		backup.contributors[ids.authors.get('Bo Reed')!],
		{kind: 'author', name: 'Bo Reed', url: 'https://example.com/'},
		'with no books too',
	);
	assert.deepEqual(Object.values(backup.marks), [
		{kind: 'notDuplicates', bookIds: [one.id, catalog.books[2].id].sort()},
	]);
	assert.deepEqual(backup.exclusions, ['BGONE', 'Lost | Ann Vale'], 'a list, sorted');

	// what a record keeps is what FIELDS lists; everything else in it is derived
	const records = CatalogRecords.fromCatalog(catalog);
	for (const store of Backup.STORES) {
		for (const rec of records[store]) {
			const other = Object.keys(rec).filter(
				k => k !== 'id' && !Backup.FIELDS[store].includes(k) && !CatalogRecords.DERIVED[store]?.includes(k),
			);
			assert.deepEqual(other, [], `${store} fields a backup leaves out`);
		}
	}
});

test('a version 2 backup reads back as the catalog it was written from, ids and marks too', () => {
	const catalog = v2Catalog();
	const read = Backup.toCatalog(JSON.parse(JSON.stringify(Backup.write(catalog))));
	const sorted = (c: any) => ({...json(c), excluded: [...c.exclusions.entries].sort()});
	assert.deepEqual(sorted(read), sorted(catalog));
	assert.deepEqual(json([...read.marks.values()]), json([...catalog.marks.values()]));
	assert.deepEqual(
		read.books.map(b => b.editions.map((e: any) => e.id)),
		catalog.books.map(b => b.editions.map((e: any) => e.id)),
	);
	const backup = Backup.read(json(Backup.write(catalog)));
	assert.deepEqual(json(backup.marks), json([...catalog.marks.values()]));
	// Restore takes it alone among the files
	assert.equal(Backup.readFiles([{name: 'b.json', text: JSON.stringify(Backup.write(catalog))}]).books.length, 3);
	// a hand-written one may leave out the empty parts
	assert.deepEqual(
		json(
			Backup.toCatalog({
				version: 2,
				books: {b: {title: 'Alone', authorIds: ['a']}},
				contributors: {a: {kind: 'author', name: 'Me'}},
			}).books,
		),
		[{uid: 'b', t: 'Alone', a: ['Me']}],
	);
});

test('a backup without a version is version 1, read by BackupV1 alone', () => {
	const v1 = {
		books: [book('Tide One', 'Ann Vale', {s: 'Tide Saga'})],
		seriesInfo: {'Tide Saga': {total: 3}},
		ids: {series: {'Tide Saga': 's1'}},
	};
	assert.deepEqual(json(Backup.read(v1)), json(new Backup(BackupV1.read(v1))));
	assert.equal(BackupV1.read(v1).nameIds.series.get('Tide Saga'), 's1');
	assert.deepEqual(
		BackupV1.fromFiles([
			{name: 'books.json', text: '[]'},
			{name: 'excluded.txt', text: 'BGONE\n'},
		]),
		{books: [], excluded: ['BGONE']},
	);
	// several files are always version 1's: a later version is one file
	const v2 = Backup.write(v2Catalog());
	assert.throws(
		() =>
			Backup.readFiles([
				{name: 'b.json', text: JSON.stringify(v2)},
				{name: 'excluded.txt', text: ''},
			]),
		/b\.json: not one of the catalog's files/,
	);
});

test('a version 2 backup that is not one is refused, saying why', () => {
	const backup = () => json(Backup.write(v2Catalog()));
	const id = (b: any) => Object.keys(b.books)[0];
	const cases: [(b: any) => void, RegExp][] = [
		[
			(b: any) => {
				b.books[id(b)].shelf = 'x';
			},
			/has a field no backup has: 'shelf'/,
		],
		[
			(b: any) => {
				b.books[id(b)].authorIds = 'u1';
			},
			/authorIds is not a list of ids/,
		],
		[
			(b: any) => {
				b.books[id(b)].authorIds = ['nobody'];
			},
			/no author is stored under nobody/,
		],
		[
			(b: any) => {
				b.books[id(b)].editionIds = ['nothing'];
			},
			/no edition is stored under nothing/,
		],
		[
			(b: any) => {
				b.books = [];
			},
			/books is not an object/,
		],
		[
			(b: any) => {
				b.exclusions = {BGONE: {}};
			},
			/exclusions is not a list of texts/,
		],
		[
			(b: any) => {
				Object.values<any>(b.contributors)[0].kind = 'reader';
			},
			/kind is not author, narrator or publisher/,
		],
		[
			(b: any) => {
				b.series.other = {name: 'Tide Saga'};
			},
			/two series are named 'Tide Saga'/,
		],
		[
			(b: any) => {
				b.version = 'two';
			},
			/version is not a version number/,
		],
	];
	for (const [spoil, error] of cases) {
		const b = backup();
		spoil(b);
		assert.throws(() => Backup.read(b), error);
	}
	assert.throws(() => Backup.read({...backup(), version: Backup.VERSION + 1}), NewerBackup);
	// a value that isn't what its field holds has no place in a record, so it is refused too
	const odd = backup();
	odd.books[id(odd)].number = 5;
	assert.throws(() => Backup.read(odd), /: number is not a text/);
	const status = backup();
	Object.values<any>(status.series)[0].status = 'paused';
	assert.throws(() => Backup.read(status), /: status is not ongoing or complete/);
});

test('merging a backup: a series or person it has under our id but another name is ours, renamed on one side', () => {
	const mine = v2Catalog();
	const there = Backup.toCatalog(json(Backup.write(mine))); // the same catalog on another device
	there.renameEntry('series', 'Tide Saga', 'The Tide Saga');
	there.renameEntry('authors', 'Bo Reed', 'Bo Reede');
	const backup = Backup.read(json(Backup.write(there)));

	const keep = backup.mergeInto(mine);
	assert.deepEqual(keep.renamed, []);
	assert.deepEqual(
		keep.books.map((b: any) => b.series),
		['Tide Saga', 'Tide Saga', undefined],
		'ours kept, not a second series',
	);
	assert.deepEqual([...keep.series.keys()], ['Tide Saga']);
	assert.deepEqual([...keep.authors.keys()].sort(), ['Ann Vale', 'Bo Reed']);
	assert.deepEqual([keep.added, keep.updated, keep.infoAdded, keep.authorsAdded], [[], [], [], []]);

	const take = backup.mergeInto(mine, 'backup');
	assert.deepEqual(take.renamed, [
		{kind: 'series', from: 'Tide Saga', to: 'The Tide Saga'},
		{kind: 'authors', from: 'Bo Reed', to: 'Bo Reede'},
	]);
	assert.deepEqual(
		take.books.map((b: any) => b.series),
		['The Tide Saga', 'The Tide Saga', undefined],
	);
	assert.deepEqual([...take.series.keys()], ['The Tide Saga']);
	assert.equal(mine.books[0].series, 'Tide Saga', 'nothing it was given changes');
	assert.equal(mine.seriesInfo('Tide Saga')?.name, 'Tide Saga');
	// applied as the page applies it, the series keeps its id
	const seriesId = mine.nameIds.series.get('Tide Saga');
	for (const {kind, from, to} of take.renamed) mine.renameEntry(kind, from, to);
	mine.books = take.books;
	mine.replaceInfo('series', take.series);
	assert.equal(mine.nameIds.series.get('The Tide Saga'), seriesId);
	assert.equal(mine.seriesInfo('The Tide Saga')?.total, 3);
});

// ------------------------------------------------------------ merge a backup
test('merging a backup from another device keeps what each side added, edited and removed', () => {
	const mine = [
		book('Both Read', 'Ann Vale', {r: ['2024-01-02'], g: ['Mystery'], ...ed({ext: {'audible.com': 'B1'}})}),
		book('Only Here', 'Ann Vale'),
		book('Removed There', 'Ann Vale', ed({ext: {'audible.com': 'BGONE'}})),
		book('Same Both', 'Ann Vale', ed({n: ['Ivo Brandt']})),
	];
	const before = JSON.stringify(mine);
	const backup = {
		books: [
			book('Both Read', 'Ann Vale', {
				r: ['2025-06-01'],
				g: ['Cozy'],
				...ed({ext: {'audible.com': 'B1'}, n: ['Dana Whitlock']}),
			}),
			book('Only There', 'Ann Vale', {s: 'Tide Saga', sn: '2'}),
			book('Removed Here', 'Ann Vale'),
			book('Same Both', 'Ann Vale', ed({n: ['Ivo Brandt']})),
		],
		seriesInfo: {'Tide Saga': {total: '3', status: 'ongoing'}},
		excluded: ['BGONE', 'Removed There | Ann Vale'],
	};
	const exclusions = Exclusions.parse('Removed Here | Ann Vale\n');
	const m = mergeBackup(mine, {}, exclusions, backup);
	assert.deepEqual(m.books, [
		{
			t: 'Both Read',
			a: ['Ann Vale'],
			g: ['Mystery', 'Cozy'],
			r: ['2024-01-02', '2025-06-01'],
			e: [{ext: {'audible.com': 'B1'}, n: ['Dana Whitlock']}],
		},
		book('Only Here', 'Ann Vale'),
		book('Same Both', 'Ann Vale', ed({n: ['Ivo Brandt']})),
		book('Only There', 'Ann Vale', {s: 'Tide Saga', sn: '2'}),
	]);
	assert.deepEqual(
		m.added.map((b: any) => b.t),
		['Only There'],
	);
	assert.deepEqual(
		m.updated.map((b: any) => b.t),
		['Both Read'],
	);
	assert.deepEqual(
		m.removed.map((b: any) => b.t),
		['Removed There'],
	);
	assert.deepEqual(
		m.skipped.map((b: any) => b.t),
		['Removed Here'],
	);
	assert.deepEqual(m.excluded, ['BGONE', 'Removed There | Ann Vale']);
	assert.deepEqual(m.seriesInfo, backup.seriesInfo);
	assert.deepEqual(m.infoAdded, ['Tide Saga']);
	assert.deepEqual(m.conflicts, []);
	assert.equal(JSON.stringify(mine), before, 'the catalog it was given is unchanged');
	assert.equal(exclusions.size, 1);
	assert.deepEqual(m.notDuplicates, [], 'a backup without marks adds none');
});

test('merging a backup adds the backup\'s "Not duplicates" marks to ours', () => {
	const marks = ['["editions","id B1"]', '["editions","id B2"]'];
	const backup = {books: [], seriesInfo: {}, excluded: [], notDuplicates: [marks[1], marks[0], marks[1]]};
	const ours = new Set([marks[0]]);
	assert.deepEqual(mergeBackup([], {}, null, backup, 'mine', ours).notDuplicates, [marks[1]]);
	assert.deepEqual([...ours], [marks[0]], 'our marks are unchanged');
	assert.deepEqual(mergeBackup([], {}, null, backup).notDuplicates, [marks[1], marks[0]]);
});

test('merging a backup: where both changed a title or series info, ours wins unless the backup is preferred', () => {
	const mine = [book('Lantern Road', 'Ann Vale', {s: 'Tide Saga', sn: '1', ...ed({ext: {'audible.com': 'B1'}})})];
	const theirs = book('The Lantern Road', 'Ann Vale', {s: 'Tide Saga', sn: '1', ...ed({ext: {'audible.com': 'B1'}})});
	const info = {'Tide Saga': {total: '3', status: 'ongoing'}};
	const backup = {books: [theirs], seriesInfo: {'Tide Saga': {total: '4', status: 'complete'}}, excluded: []};

	const keep = mergeBackup(mine, info, null, backup);
	assert.equal(keep.books[0].t, 'Lantern Road');
	assert.deepEqual(keep.updated, []);
	assert.equal(keep.conflicts.length, 1);
	assert.deepEqual(keep.seriesInfo, info);
	assert.deepEqual(keep.infoKept, ['Tide Saga']);

	const take = mergeBackup(mine, info, null, backup, 'backup');
	assert.equal(take.books[0].t, 'The Lantern Road');
	assert.deepEqual(
		take.updated.map((b: any) => b.t),
		['The Lantern Road'],
	);
	assert.deepEqual(take.seriesInfo, backup.seriesInfo);
	assert.deepEqual(take.infoChanged, ['Tide Saga']);
});

test('merging a backup: author info only the backup has is added; where both differ, ours wins unless the backup is preferred', () => {
	const mine = [book('Lantern Road', 'Ann Vale'), book('Ember Gate', 'Bo Reed')];
	const authors = {'Ann Vale': {bio: 'Written here.'}};
	const backup = {
		books: mine,
		seriesInfo: {},
		authors: {'Ann Vale': {bio: 'Written there.'}, 'Bo Reed': {url: 'https://example.com/'}},
	};
	const keep = mergeBackup(mine, {}, null, backup, 'mine', [], authors);
	assert.deepEqual(keep.authors, {'Ann Vale': {bio: 'Written here.'}, 'Bo Reed': {url: 'https://example.com/'}});
	assert.deepEqual([keep.authorsAdded, keep.authorsChanged, keep.authorsKept], [['Bo Reed'], [], ['Ann Vale']]);
	const take = mergeBackup(mine, {}, null, backup, 'backup', [], authors);
	assert.deepEqual(take.authors, backup.authors);
	assert.deepEqual(take.authorsChanged, ['Ann Vale']);
	assert.deepEqual(authors, {'Ann Vale': {bio: 'Written here.'}}, 'changes nothing it is given');
	// a backup from before author info keeps ours
	assert.deepEqual(mergeBackup(mine, {}, null, {books: mine}, 'backup', [], authors).authors, authors);
});

// ------------------------------------------------------------------ authors
test('author info: validated, ids checked against their catalogs', () => {
	assert.deepEqual(Check.validateContributors('authors', {}), {errors: [], warnings: []});
	assert.deepEqual(Check.validateContributors('authors', undefined), {errors: [], warnings: []});
	assert.deepEqual(
		Check.validateContributors('authors', {
			'Ann Vale': {
				bio: 'Hi.\n\nMore.',
				url: 'https://example.com/',
				ext: {'audible.co.uk': 'B0ANNVALE1', goodreads: '1', hardcover: 'ann-vale'},
				links: ['https://example.org/ann-vale'],
			},
		}),
		{errors: [], warnings: []},
	);
	const {errors, warnings} = Check.validateContributors('authors', {
		'Ann Vale': {
			bio: '',
			url: 'example.com',
			ext: {goodreads: 'ann', 'kobo.com': '1'},
			links: ['https://www.goodreads.com/author/show/7.Ann_Vale', 'nowhere'],
			note: 'x',
		},
		'Cy Hale': 'not an object',
	});
	assert.deepEqual(errors, [
		"authors['Ann Vale']: unknown keys ['note']",
		"authors['Ann Vale']: 'bio' must be a non-empty string when present",
		"authors['Ann Vale']: 'url' must be a web address starting with http:// or https://",
		"authors['Ann Vale']: 'ann' is not Goodreads's id of an author",
		"authors['Ann Vale']: link 'nowhere' must be a web address starting with http:// or https://",
		"authors['Cy Hale']: not an object",
	]);
	assert.deepEqual(warnings, [
		"authors['Ann Vale']: 'kobo.com' is not an external catalog this app knows",
		"authors['Ann Vale']: link 'https://www.goodreads.com/author/show/7.Ann_Vale' is a page on Goodreads; keep its id '7' instead",
	]);
	assert.deepEqual(Check.validateContributors('authors', []).errors, [
		'authors: must map author names to their info',
	]);
	// a publisher has no page on Goodreads
	assert.deepEqual(
		Check.validateContributors('publishers', {
			'Gull Audio': {ext: {goodreads: '1'}},
		}).errors,
		["publishers['Gull Audio']: Goodreads has no publisher pages, so no publisher id"],
	);
});

test("author info from before ids: the address of each page becomes its id, and one that can't be read is kept as a link", () => {
	assert.deepEqual(
		Contributor.fixLinks(
			{
				bio: 'Hi.',
				audible: 'https://www.audible.co.uk/author/Ann-Vale/B0ANNVALE1?ref=x',
				goodreads: 'https://www.goodreads.com/author/show/1.Ann_Vale',
				hardcover: 'https://hardcover.app/authors/ann-vale',
			},
			'authors',
		),
		{bio: 'Hi.', ext: {'audible.co.uk': 'B0ANNVALE1', goodreads: '1', hardcover: 'ann-vale'}},
	);
	assert.deepEqual(
		Contributor.fixLinks({goodreads: 'https://www.goodreads.com/list/show/5', hardcover: ''}, 'authors'),
		{links: ['https://www.goodreads.com/list/show/5']},
		'not an author page',
	);
	assert.deepEqual(
		Contributor.fixLinks({audible: 'https://www.audible.com/search?searchNarrator=Cy+Hale'}, 'narrators'),
		{ext: {'audible.com': 'Cy Hale'}},
	);
	assert.deepEqual(Contributor.fixLinks({bio: 'Hi.'}, 'authors'), {bio: 'Hi.'}, 'nothing to do');
	// the catalog reads an old entry in the current format
	const catalog = Backup.toCatalog({
		books: [book('A', 'Ann Vale')],
		authors: {'Ann Vale': {goodreads: 'https://www.goodreads.com/author/show/1'}},
	});
	assert.deepEqual(json(catalog.infoByName('authors').get('Ann Vale')), {ext: {goodreads: '1'}});
	assert.deepEqual(ExternalCatalog.url('goodreads', 'author', '1'), 'https://www.goodreads.com/author/show/1');
});

test('narrator and publisher info: names come from the editions, and backups carry and merge it', () => {
	const books = [book('Lantern Road', 'Ann Vale', {e: [{n: ['Cy Hale'], p: ['Gull Audio']}]})];
	assert.deepEqual(
		Check.validateContributors('narrators', {'Cy Hale': {bio: 'Reads.'}, 'Ann Vale': {bio: 'Writes.'}}),
		{errors: [], warnings: []},
		'a narrator no edition has is an entry of their own',
	);
	assert.deepEqual(Check.validateContributors('publishers', {'Gull Audio': {ext: {hardcover: 'gull'}}}), {
		errors: [],
		warnings: [],
	});
	assert.deepEqual(Check.validateContributors('publishers', {'Gull Audio': {url: 'gull'}}).errors, [
		"publishers['Gull Audio']: 'url' must be a web address starting with http:// or https://",
	]);
	// the Check looks at all three
	const catalog = Backup.toCatalog({
		books,
		narrators: {Nobody: {bio: 'Hi.'}},
		publishers: {'Gull Audio': {note: 'x'}},
	});
	const found = Check.check(catalog, {contributors: true});
	assert.deepEqual([found.errors, found.warnings], [["publishers['Gull Audio']: unknown keys ['note']"], []]);
	// backups: read, older ones have none, and merging adds the backup's
	assert.equal(Backup.read({books: []}).narrators, null);
	assert.throws(() => Backup.read({books: [], publishers: []}), /publishers is not an object/);
	const mine = Backup.toCatalog({books, narrators: {'Cy Hale': {bio: 'Mine.'}}});
	const m = Backup.read({
		books,
		narrators: {'Cy Hale': {bio: 'Theirs.'}},
		publishers: {'Gull Audio': {bio: 'Theirs.'}},
	}).mergeInto(mine);
	assert.deepEqual([m.narratorsKept, m.publishersAdded], [['Cy Hale'], ['Gull Audio']]);
	assert.deepEqual(json(Object.fromEntries(m.narrators)), {'Cy Hale': {bio: 'Mine.'}});
	assert.deepEqual(json(mine.clone()).publishers, {});
	assert.deepEqual(Object.keys(json(mine)), [
		'books',
		'seriesInfo',
		'authors',
		'narrators',
		'publishers',
		'places',
		'excluded',
		'notDuplicates',
		'ids',
	]);
	assert.deepEqual(
		Object.keys(json(Backup.toCatalog({books: []}))),
		['books', 'seriesInfo', 'authors', 'narrators', 'publishers', 'places', 'excluded', 'notDuplicates'],
		'no ids when there are none',
	);
});

test('author info is tidied: a bio keeps its paragraphs, empty fields are dropped', () => {
	assert.deepEqual(
		json(
			Contributor.tidy('Ann Vale', {
				bio: '  First  line.\r\nSecond\u00a0line.\n\n\n\nNew  paragraph. ',
				url: ' https://example.com/ ',
				ext: {goodreads: '  '},
				links: [' '],
			}),
		),
		{bio: 'First line.\nSecond line.\n\nNew paragraph.', url: 'https://example.com/'},
	);
	assert.equal(Contributor.tidy('Ann Vale', {bio: ' ', url: ''}), null);
	assert.equal(Contributor.tidy('Ann Vale', 'nope'), null);
});

test("an author's works: their series in series order, then their other titles, co-written books included", () => {
	const catalog = new Catalog({
		books: Bs([
			book('Third', 'Ann Vale', {s: 'Tide Saga', sn: '3'}),
			book('First', 'Ann Vale', {s: 'Tide Saga', sn: '1'}),
			book('Novella', 'Ann Vale', {s: 'Tide Saga'}),
			book('Zebra Days', 'Ann Vale'),
			{t: 'Apple Hill', a: ['Bo Reed', 'Ann Vale']},
			book('Not Hers', 'Bo Reed', {s: 'Tide Saga', sn: '2'}),
			book('Boxed', 'Ann Vale', {s: 'Ash Cycle', sn: '1-3'}),
		]),
	});
	const works = catalog.works('authors', 'Ann Vale');
	assert.deepEqual(
		works.series.map(s => [s.name, s.books.map((b: any) => b.title)]),
		[
			['Ash Cycle', ['Boxed']],
			['Tide Saga', ['First', 'Third', 'Novella']],
		],
	);
	assert.deepEqual(
		works.titles.map(b => b.title),
		['Apple Hill', 'Zebra Days'],
	);
	assert.deepEqual(catalog.works('authors', 'Nobody'), {series: [], titles: []});
});

test("narrators' and publishers' works come from the editions, each book once", () => {
	const catalog = new Catalog({
		books: Bs([
			book('Second', 'Ann Vale', {
				s: 'Tide Saga',
				sn: '2',
				e: [
					{n: ['Cy Hale'], p: ['Gull Audio']},
					{n: ['Cy Hale', 'Di Moss'], p: ['Gull Audio']},
				],
			}),
			book('First', 'Ann Vale', {s: 'Tide Saga', sn: '1', e: [{n: ['Di Moss'], p: ['Gull Audio']}]}),
			book('Apple Hill', 'Bo Reed', {e: [{n: ['Cy Hale'], p: ['Harbor Sound']}]}),
			book('Unread Edition', 'Bo Reed'),
		]),
	});
	const works = catalog.works('narrators', 'Di Moss');
	assert.deepEqual(
		works.series.map(s => [s.name, s.books.map((b: any) => b.title)]),
		[['Tide Saga', ['First', 'Second']]],
	);
	assert.deepEqual(
		catalog.works('publishers', 'Harbor Sound').titles.map(b => b.title),
		['Apple Hill'],
	);
	assert.deepEqual(catalog.works('narrators', 'Nobody'), {series: [], titles: []});
});

test('backups carry author info and exclusions, and older ones have neither', () => {
	const authors = {'Ann Vale': {bio: 'Hi.'}};
	assert.deepEqual(json(Object.fromEntries(Backup.read({books: [], authors}).authors!)), authors);
	assert.equal(Backup.read({books: []}).authors, null);
	assert.equal(Backup.read([]).authors, null);
	assert.throws(() => Backup.read({books: [], authors: []}), /authors is not an object/);
	assert.deepEqual(Backup.read({books: [], seriesInfo: {}, excluded: ['B9']}).excluded, ['B9']);
	assert.equal(Backup.read({books: [], seriesInfo: {}}).excluded, null);
	assert.throws(() => Backup.read({books: [], excluded: 'B9'}), /excluded/);
	assert.throws(() => Backup.read({books: [], excluded: [7]}), /excluded/);
});

test('merging a backup: a book the backup still has is not removed, and the same catalog merges to itself', () => {
	const mine = [book('Back Again', 'Ann Vale', {r: ['2025-01-01', '2023-05-05']})];
	// removed on the other device, then added there again
	const backup = {books: [book('Back Again', 'Ann Vale')], seriesInfo: {}, excluded: ['Back Again | Ann Vale']};
	const m = mergeBackup(mine, {}, null, backup);
	assert.deepEqual(m.books, mine);
	assert.deepEqual(m.removed, []);
	// dates listened in another order are not a change
	const same = mergeBackup(mine, {}, null, {
		books: [book('Back Again', 'Ann Vale', {r: ['2023-05-05', '2025-01-01']})],
	});
	assert.deepEqual([same.added, same.updated, same.removed, same.conflicts], [[], [], [], []]);
});

test('merging a backup: the titles of a box set, which share an edition, each find their own book', () => {
	const box = {ext: {'audible.com': 'BBOX'}, n: ['Dana Whitlock']};
	const mine = [
		book('First Tide', 'Ann Vale', {s: 'Tide Saga', sn: '1', ...ed(box)}),
		book('Second Tide', 'Ann Vale', {s: 'Tide Saga', sn: '2', ...ed(box)}),
	];
	const backup = {
		books: [
			book('Second Tide', 'Ann Vale', {s: 'Tide Saga', sn: '2', r: ['2025-02-02'], ...ed(box)}),
			book('First Tide', 'Ann Vale', {s: 'Tide Saga', sn: '1', ...ed(box)}),
		],
	};
	const m = mergeBackup(mine, {}, null, backup);
	assert.deepEqual(m.conflicts, []);
	assert.deepEqual(
		m.books.map((b: any) => [b.t, b.r]),
		[
			['First Tide', undefined],
			['Second Tide', ['2025-02-02']],
		],
	);
});

// ------------------------------------------------------------------ Hardcover
test("Hardcover ids: an edition id names an edition, the book id is the book's", () => {
	assert.ok(E({ext: {hardcover: '501'}}).sameAs(E({ext: {hardcover: '501', 'audible.com': 'B1'}})));
	assert.ok(
		!E({ext: {hardcover: '501', 'audible.com': 'B1'}}).sameAs(E({ext: {hardcover: '502', 'audible.com': 'B1'}})),
		'different Hardcover editions conflict',
	);
	// an incoming record finds the book by its Hardcover edition, or by the same Hardcover book
	const books = [
		book('Tidewater', 'Ann Vale', {ext: {hardcover: '77'}, ...ed({ext: {'audible.com': 'B1', hardcover: '501'}})}),
	];
	const report = merge(books, [
		book('Tidewater (Unabridged)', 'Ann Vale', {
			ext: {hardcover: '77'},
			...ed({ext: {hardcover: '502'}, n: ['Hollis Marr']}),
		}),
	]);
	assert.equal(report.matched, 1);
	assert.deepEqual(books[0], {
		t: 'Tidewater',
		a: ['Ann Vale'],
		ext: {hardcover: '77'},
		e: [{ext: {'audible.com': 'B1', hardcover: '501'}}, {ext: {hardcover: '502'}, n: ['Hollis Marr']}],
	});
	// a book found by an edition gains the Hardcover book id it lacked, before its editions
	const fen = [book('Fen', 'Ann Vale', {r: ['2024'], ...ed({ext: {'audible.com': 'B2'}})})];
	assert.equal(
		merge(fen, [
			book('Fen', 'Ann Vale', {ext: {hardcover: '78'}, ...ed({ext: {'audible.com': 'B2', hardcover: '601'}})}),
		]).idsFilled.hardcover.length,
		1,
	);
	assert.deepEqual(Object.keys(fen[0]), ['t', 'a', 'r', 'ext', 'e']);
	assert.deepEqual(fen[0].e, [{ext: {'audible.com': 'B2', hardcover: '601'}}]);
	assert.deepEqual(
		findDuplicates([
			book('One', 'Ann Vale', {ext: {hardcover: '77'}}),
			book('Two', 'Ann Vale', {ext: {hardcover: '77'}}),
		]),
		[],
	);
});

test('Hardcover book ids move from the editions to the book on load', () => {
	// the book's own Hardcover book before a box set's, whose edition (and so its id) is on each of its titles
	const books = BackupV1.fixBooks([
		book(
			'One',
			'Ann Vale',
			ed(
				{asin: {'audible.com': 'BBOX'}, hc: '700', hcb: '70'},
				{asin: {'audible.com': 'B1'}, hc: '711', hcb: '71'},
			),
		),
		book('Two', 'Ann Vale', ed({asin: {'audible.com': 'BBOX'}, hc: '700', hcb: '70'})),
		book('Three', 'Ann Vale', {hcb: '73', ...ed({asin: {'audible.com': 'B3'}, hcb: '99'})}),
		book('Four', 'Ann Vale', ed({hcb: '74'})),
	]);
	assert.deepEqual(books, [
		{
			t: 'One',
			a: ['Ann Vale'],
			ext: {hardcover: '71'},
			e: [{ext: {'audible.com': 'BBOX', hardcover: '700'}}, {ext: {'audible.com': 'B1', hardcover: '711'}}],
		},
		{t: 'Two', a: ['Ann Vale'], ext: {hardcover: '70'}, e: [{ext: {'audible.com': 'BBOX', hardcover: '700'}}]},
		{t: 'Three', a: ['Ann Vale'], ext: {hardcover: '73'}, e: [{ext: {'audible.com': 'B3'}}]},
		{t: 'Four', a: ['Ann Vale'], ext: {hardcover: '74'}},
	]);
	assert.deepEqual(Check.validate(books, {}), {errors: [], warnings: []});
	assert.match(
		Check.validate([book('A', 'B', ed({ext: {'audible.com': 'B1'}, hcb: '7'}))], {}).errors.join('\n'),
		/unknown key 'hcb'/,
	);
	assert.match(
		Check.validate([book('A', 'B', {ext: {hardcover: 'x7'}})], {}).errors.join('\n'),
		/'x7' is not Hardcover's id of a book/,
	);
});

test('Hardcover ids round-trip through the edit form, are validated and exclude books', () => {
	const line = E({ext: {'audible.com': 'B0X', hardcover: '501'}}).format();
	assert.equal(line, 'ASIN audible.com B0X; Hardcover 501');
	assert.deepEqual(json(Edition.parse(line + '\nhardcover id: 9').editions), [
		{ext: {'audible.com': 'B0X', hardcover: '501'}},
		{ext: {hardcover: '9'}},
	]);
	// the Hardcover book, as editions used to show it, is the book's
	assert.deepEqual(json(Edition.parse(line + '; Hardcover book 77')), {
		editions: [{ext: {'audible.com': 'B0X', hardcover: '501'}}],
		bad: [],
		book: {hardcover: '77'},
	});
	assert.deepEqual(json(Edition.parse('Hardcover abc').bad), ['Hardcover abc']);
	const {errors} = Check.validate([book('Tidewater', 'Ann Vale', ed({ext: {hardcover: 'x1'}}))], {});
	assert.match(errors.join('\n'), /'x1' is not Hardcover's id of an edition/);
	assert.match(
		Check.validate(
			[book('A', 'Ann Vale', ed({ext: {hardcover: '5'}})), book('A', 'Ann Vale', ed({ext: {hardcover: '5'}}))],
			{},
		).errors.join('\n'),
		/duplicate Hardcover id 5/,
	);
	assert.deepEqual(
		B(book('Gone', 'Ann Vale', {ext: {hardcover: '77'}, ...ed({ext: {hardcover: '501'}})})).exclusionEntries(),
		['Hardcover 501', 'Gone | Ann Vale'],
	);
	const ex = Exclusions.parse('Hardcover 501\n');
	assert.deepEqual(ex.entries, ['Hardcover 501']);
	const report = merge([], [book('Gone Again', 'Ann Vale', ed({ext: {hardcover: '501'}}))], ex);
	assert.equal(report.excluded.length, 1);
});

test('merge: allDates adds the dates listened a book lacks, addable keeps some records from being added', () => {
	const books = [book('Tidewater', 'Ann Vale', {r: ['2023-04', '2024-01-02']})];
	const incoming = [book('Tidewater', 'Ann Vale', {r: ['2023-04-09', '2025-06-30']}), book('Paper Only', 'Ann Vale')];
	const report = merge(books, incoming, null, {allDates: true, addable: (b: any) => b.title !== 'Paper Only'});
	assert.deepEqual(
		books.map(b => b.r),
		[['2023-04', '2024-01-02', '2025-06-30']],
		'2023-04-09 is in 2023-04',
	);
	assert.deepEqual(report.datesFilled, [books[0]]);
	assert.deepEqual(
		report.notAdded.map((b: any) => b.t),
		['Paper Only'],
	);
	// without allDates, a book that has dates keeps them
	const plain = [book('Tidewater', 'Ann Vale', {r: ['2023-04']})];
	merge(plain, [book('Tidewater', 'Ann Vale', {r: ['2025-06-30']})]);
	assert.deepEqual(plain[0].r, ['2023-04']);
});

// Hardcover answers, as its API gives them (invented books)
const HC_BOOKS = new Map([
	[
		77,
		{
			id: 77,
			title: 'Tidewater',
			contributions: [
				{contribution: null, author: {name: 'Ann  Vale'}},
				{contribution: 'Illustrator', author: {name: 'P. Dray'}},
			],
			featured_book_series: {position: 2, series: {name: 'Gull Isle'}},
		},
	],
	[
		78,
		{
			id: 78,
			title: 'The Paper Fen',
			contributions: [
				{contribution: 'Author', author: {name: 'R.T. Hale'}},
				{contribution: null, author: {name: 'Bo Reed'}},
			],
			featured_book_series: null,
		},
	],
	[79, {id: 79, title: 'Someday Maybe', contributions: [{contribution: null, author: {name: 'Ann Vale'}}]}],
]);
const HC_EDITIONS = new Map([
	[
		501,
		{
			id: 501,
			book_id: 77,
			asin: 'B0TIDEWAT1',
			isbn_13: '9780000000002',
			isbn_10: null,
			release_date: '2021-05-04',
			audio_seconds: 38520,
			reading_format_id: 2,
			publisher: {name: 'Gullwing Audio'},
			contributions: [
				{contribution: 'Narrator', author: {name: 'Hollis Marr'}},
				{contribution: 'Narrator', author: {name: 'Cy Hale'}},
			],
		},
	],
	[601, {id: 601, book_id: 78, asin: null, isbn_13: null, reading_format_id: 1, contributions: []}],
]);
const HC_SHELF = [
	{
		id: 1,
		book_id: 77,
		edition_id: 501,
		status_id: 3,
		user_book_reads: [{finished_at: '2024-03-15'}, {finished_at: null}, {finished_at: '2022-01-09'}],
	},
	{id: 2, book_id: 78, edition_id: 601, status_id: 3, user_book_reads: []},
	{id: 3, book_id: 79, edition_id: null, status_id: 1, user_book_reads: []},
];

test('HardcoverSync.read: the Read shelf as books, with every finished date and the Hardcover ids', () => {
	const result = HardcoverSync.read(HC_SHELF, HC_BOOKS, HC_EDITIONS);
	assert.equal(result.otherShelves, 1);
	assert.deepEqual(json(result.books), [
		{
			t: 'Tidewater',
			a: ['Ann Vale'],
			s: 'Gull Isle',
			sn: '2',
			r: ['2022-01-09', '2024-03-15'],
			ext: {hardcover: '77'},
			e: [
				{
					ext: {'amazon.com': 'B0TIDEWAT1', hardcover: '501'},
					isbn: '9780000000002',
					n: ['Hollis Marr', 'Cy Hale'],
					p: ['Gullwing Audio'],
					d: '2021-05-04',
					len: 642,
				},
			],
		},
		{t: 'The Paper Fen', a: ['R. T. Hale', 'Bo Reed'], ext: {hardcover: '78'}},
	]);
	assert.deepEqual(
		result.notAudio.map(n => [n.book.title, n.yours, n.edition, n.key, en(n.said), n.url]),
		[
			[
				'The Paper Fen',
				false,
				'Hardcover edition 601',
				'hardcover 601',
				'a print book',
				'https://hardcover.app/id/edition/601',
			],
		],
		'a print edition read is listed, and fills nothing in',
	);
	assert.deepEqual(
		[...result.audio].map(b => b.title),
		['Tidewater'],
		'only the audiobook edition may be added',
	);
	assert.deepEqual(HardcoverSync.read([{id: 9, book_id: 99, status_id: 3}], HC_BOOKS, HC_EDITIONS).warnings.map(en), [
		'Hardcover book 99: not found, skipped',
	]);
});

test('HardcoverClient.findQuery asks only for the ids there are, and matches reads the answer', () => {
	assert.equal(HardcoverClient.findQuery({hc: [], asin: [], isbn: [], gr: []}), null);
	const q = HardcoverClient.findQuery({hc: [], asin: ['B0TIDEWAT1'], isbn: [], gr: ['4242']})!;
	assert.deepEqual(q.variables, {asin: ['B0TIDEWAT1'], gr: ['4242']});
	assert.match(q.query, /^query Find\(\$asin: \[String!\], \$gr: \[String!\]\)/);
	assert.match(q.query, /byAsin: editions\(where: \{asin: \{_in: \$asin\}\}\)/);
	assert.doesNotMatch(q.query, /byIsbn|byId/);
	const found = HardcoverClient.matches({
		byAsin: [{id: 501, book_id: 77, asin: 'B0TIDEWAT1', reading_format_id: 2}],
		byIsbn: [{id: 601, book_id: 78, isbn_13: '9780000000019', reading_format_id: 1}],
		byGoodreads: [{book_id: 79, external_id: '4242'}],
	});
	assert.deepEqual(found.asin.get('B0TIDEWAT1'), {hc: '501', hcb: '77'});
	assert.deepEqual(
		found.isbn.get('9780000000019'),
		{hc: null, hcb: '78', other: {id: '601', said: 'a print book'}},
		'a print edition only names the book',
	);
	const kindle = HardcoverClient.matches({
		byAsin: [{id: 701, book_id: 79, asin: 'B0KINDLE01', reading_format_id: 4}],
	});
	assert.deepEqual(
		kindle.asin.get('B0KINDLE01'),
		{hc: null, hcb: '79', other: {id: '701', said: 'an ebook'}},
		"an ebook's ASIN only names the book",
	);
	assert.deepEqual(found.gr.get('4242'), {hc: null, hcb: '79'});
});

test('HardcoverSync.yourNotAudio lists your editions Hardcover has as print books or ebooks', () => {
	const books = Bs([
		book('Tidewater', 'Ann Vale', {
			ext: {hardcover: '77'},
			...ed({ext: {hardcover: '601'}}, {ext: {hardcover: '501'}}),
		}),
		book('Fen', 'Ann Vale', {
			ext: {hardcover: '78'},
			...ed({isbn: '9780000000019', ext: {'amazon.com': 'B0FENAUDIO'}}),
		}),
	]);
	// a book with a Hardcover id still has its editions without one looked up, by ASIN and ISBN
	assert.deepEqual(HardcoverSync.lookups(books), {hc: [], asin: ['B0FENAUDIO'], isbn: ['9780000000019'], gr: []});
	const found = HardcoverClient.matches({
		byAsin: [{id: 502, book_id: 78, asin: 'B0FENAUDIO', reading_format_id: 2}],
		byIsbn: [{id: 602, book_id: 78, isbn_13: '9780000000019', reading_format_id: 1}],
	});
	assert.deepEqual(
		HardcoverSync.yourNotAudio(books, found, new Map([['601', 'an ebook']])).map(n => [
			n.book.title,
			n.edition,
			n.key,
			en(n.said),
			n.url,
		]),
		[
			['Tidewater', 'Hardcover edition 601', 'hardcover 601', 'an ebook', 'https://hardcover.app/id/edition/601'],
			['Fen', 'ISBN 9780000000019', 'isbn 9780000000019', 'a print book', 'https://hardcover.app/id/edition/602'],
		],
	);
	// a note names its edition by catalog and id, so a Goodreads edition 601 is not Hardcover's edition 601
	assert.ok(
		E({ext: {hardcover: '601'}})
			.idAndIsbnKeys()
			.includes('hardcover 601'),
	);
	assert.ok(
		!E({ext: {goodreads: '601'}})
			.idAndIsbnKeys()
			.includes('hardcover 601'),
	);
});

test('Edition.sharedValues names what an edition has of another, and withoutValues takes it out', () => {
	const mine = E({
		uid: 'e1',
		ext: {'audible.com': 'B0BRINEAUD', 'amazon.com': 'B0BRINEKIN', hardcover: '811', goodreads: '4242'},
		isbn: '9780000000002',
		n: ['Hollis Marr'],
		p: ['Kestrel Row'],
		d: '2019-01-01',
	});
	const print = E({
		ext: {'amazon.co.uk': 'B0BRINEKIN', hardcover: '811'},
		isbn: '9780000000002',
		p: ['kestrel row'],
		d: '2019-01-01',
	});
	const values = mine.sharedValues(print);
	assert.deepEqual(
		values.map(v => [v.key, en(v.text)]),
		[
			['ext:amazon.com', 'ASIN B0BRINEKIN'],
			['ext:hardcover', 'Hardcover id 811'],
			['isbn', 'ISBN 9780000000002'],
			['p', 'publisher Kestrel Row'],
			['d', 'released 2019-01-01'],
		],
		"an ASIN counts on any site, a publisher however it's spelled",
	);
	assert.deepEqual(E({p: ['Gull Press'], d: '2019'}).sharedValues(print), [], 'only the same values count');
	mine.withoutValues(values.map(v => v.key));
	assert.deepEqual(json(mine), {
		uid: 'e1',
		ext: {'audible.com': 'B0BRINEAUD', goodreads: '4242'},
		n: ['Hollis Marr'],
	});
	assert.ok(!mine.isEmpty());
	assert.ok(E({uid: 'e2', img: {audiobookdb: 'abc'}}).isEmpty(), 'a cover alone is no edition');
});

test('ShelfSync.editionFix offers to take out what is the print edition and fill in from the audiobook one, and fixEdition does it', () => {
	const print = HardcoverSync.edition({
		id: 811,
		book_id: 81,
		isbn_13: '9780000000002',
		publisher: {name: 'Kestrel Row'},
		release_date: '2019-01-01',
		reading_format_id: 1,
	});
	const audio = HardcoverSync.edition({
		id: 812,
		book_id: 81,
		asin: 'B0BRINEAUD',
		publisher: {name: 'Kestrel Row Audio'},
		release_date: '2020-02-02',
		audio_seconds: 36000,
		reading_format_id: 2,
		contributions: [{contribution: 'Narrator', author: {name: 'Hollis Marr'}}],
	});
	const edition = {
		uid: 'e1',
		ext: {hardcover: '811', 'audible.com': 'B0BRINEAUD'},
		isbn: '9780000000002',
		p: ['Kestrel Row'],
		d: '2019-01-01',
	};
	const books = Bs([
		{uid: 'b1', ...book('Brine Songs', 'Ann Vale', ed(edition))},
		// a box set's copy of the edition
		{uid: 'b2', ...book('Brine Songs and More', 'Ann Vale', ed(edition, {uid: 'e3', isbn: '9780000000019'}))},
	]);
	const fix = ShelfSync.editionFix(
		books[0],
		books[0].editions[0],
		print,
		audio,
		1,
		'https://hardcover.app/id/edition/812',
	)!;
	assert.deepEqual(
		[
			fix!.bookId,
			fix!.editionId,
			fix!.values.map((v: any) => v.key),
			fix!.empties,
			fix!.fills.map(en),
			fix!.audioEditions,
		],
		[
			'b1',
			'e1',
			['ext:hardcover', 'isbn', 'p', 'd'],
			false,
			['amazon.com id', 'Hardcover id', 'narrators', 'publisher', 'release date', 'length'],
			1,
		],
	);
	const copy = Bs(json(books));
	assert.deepEqual(
		json(ShelfSync.fixEdition(copy, fix, {remove: true, fill: false})).map((b: any) => b.uid),
		['b1', 'b2'],
	);
	assert.deepEqual(json(copy[0].editions), [{uid: 'e1', ext: {'audible.com': 'B0BRINEAUD'}}]);
	assert.deepEqual(json(copy[1].editions)[0], {uid: 'e1', ext: {'audible.com': 'B0BRINEAUD'}}, 'and its copies');
	assert.deepEqual(json(copy[1].editions)[1], {uid: 'e3', isbn: '9780000000019'}, 'other editions are left alone');
	// filling in takes the print values out too
	const filled = Bs(json(books));
	books[0].editions[0].publishers = ['Gull Press'];
	ShelfSync.fixEdition(filled, {...fix}, {remove: false, fill: true});
	assert.deepEqual(json(filled[0].editions), [
		{
			uid: 'e1',
			ext: {'audible.com': 'B0BRINEAUD', 'amazon.com': 'B0BRINEAUD', hardcover: '812'},
			n: ['Hollis Marr'],
			p: ['Kestrel Row Audio'],
			d: '2020-02-02',
			len: 600,
		},
	]);
	// a value changed since is no longer the print edition's, and stays
	const changed = Bs(json(books));
	ShelfSync.fixEdition(changed, fix, {remove: true, fill: false});
	assert.deepEqual(json(changed[0].editions), [{uid: 'e1', ext: {'audible.com': 'B0BRINEAUD'}, p: ['Gull Press']}]);

	// an edition with nothing but the print edition's values goes, and no audiobook edition is offered where the
	// book has it already, or the book has several there
	const lone = Bs([
		{
			uid: 'b3',
			...book(
				'Fen',
				'Ann Vale',
				ed({uid: 'e4', ext: {hardcover: '811'}}, {uid: 'e5', ext: {'amazon.com': 'B0BRINEAUD'}}),
			),
		},
	]);
	const loneFix = ShelfSync.editionFix(lone[0], lone[0].editions[0], print, audio, 1)!;
	assert.deepEqual([loneFix.empties, loneFix.audio, loneFix.fills], [true, null, []]);
	assert.equal(ShelfSync.editionFix(lone[0], lone[0].editions[0], print, null, 3)!.audioEditions, 3);
	ShelfSync.fixEdition(lone, loneFix, {remove: true, fill: false});
	assert.deepEqual(json(lone[0].editions), [{uid: 'e5', ext: {'amazon.com': 'B0BRINEAUD'}}]);
	assert.equal(ShelfSync.editionFix(lone[0], lone[0].editions[0], print, null, 0), null, 'nothing to offer');
	assert.equal(
		ShelfSync.editionFix(B(book('New')), E({ext: {hardcover: '811'}}), print, null, 0),
		null,
		'not stored yet',
	);
});

test('HardcoverSync.addIds fills in the ids found (box set copies alike), never changing one you have', () => {
	const books = Bs([
		book('Tidewater', 'Ann Vale', ed({ext: {'audible.com': 'B0TIDEWAT1'}})),
		book('Box One', 'Ann Vale', ed({ext: {'audible.com': 'B0BOXSET01'}})),
		book('Box Two', 'Ann Vale', ed({ext: {'audible.com': 'B0BOXSET01'}})),
		book('Fen', 'Ann Vale', ed({ext: {goodreads: '4242'}})),
		book('Kept', 'Ann Vale', {ext: {hardcover: '8'}, ...ed({ext: {'audible.com': 'B0KEPT0001', hardcover: '9'}})}),
		book(
			'Own First',
			'Ann Vale',
			ed({ext: {'audible.com': 'B0BOXSET01'}}, {ext: {'audible.com': 'B0OWN00001', hardcover: '711'}}),
		),
		book('Nowhere', 'Ann Vale'),
	]);
	assert.deepEqual(HardcoverSync.lookups(books), {
		hc: [711],
		asin: ['B0TIDEWAT1', 'B0BOXSET01', 'B0OWN00001'],
		isbn: [],
		gr: ['4242'],
	});
	const found = {
		hc: new Map([['711', {hc: '711', hcb: '71'}]]),
		isbn: new Map(),
		asin: new Map([
			['B0TIDEWAT1', {hc: '501', hcb: '77'}],
			['B0BOXSET01', {hc: '700', hcb: '70'}],
			['B0KEPT0001', {hc: '1', hcb: '2'}],
		]),
		gr: new Map([['4242', {hc: null, hcb: '79'}]]),
	};
	const filled = HardcoverSync.addIds(books, found);
	assert.deepEqual(
		filled.map(b => b.title),
		['Tidewater', 'Box One', 'Box Two', 'Fen', 'Own First'],
	);
	assert.deepEqual(
		json(books).map((b: any) => [b.ext && b.ext.hardcover, b.e && b.e[0]]),
		[
			['77', {ext: {'audible.com': 'B0TIDEWAT1', hardcover: '501'}}],
			['70', {ext: {'audible.com': 'B0BOXSET01', hardcover: '700'}}],
			['70', {ext: {'audible.com': 'B0BOXSET01', hardcover: '700'}}],
			['79', {ext: {goodreads: '4242'}}],
			['8', {ext: {'audible.com': 'B0KEPT0001', hardcover: '9'}}],
			['71', {ext: {'audible.com': 'B0BOXSET01', hardcover: '700'}}], // its own edition's Hardcover book, not the box set's
			[undefined, undefined],
		],
	);
	assert.deepEqual(Object.keys(json(books[0])), ['t', 'a', 'ext', 'e']);
});

test('HardcoverSync.planExport adds what is missing on Hardcover and leaves everything there alone', () => {
	const books = [
		book('Tidewater', 'Ann Vale', {
			r: ['2022-01-09', '2024-03-15', '2025'],
			ext: {hardcover: '77'},
			...ed({ext: {hardcover: '501'}}),
		}),
		book('Fen', 'Ann Vale', {ext: {hardcover: '78'}}),
		book('Box One', 'Ann Vale', {r: ['2023-02-01'], ext: {hardcover: '70'}, ...ed({ext: {hardcover: '700'}})}),
		book('Box Two', 'Ann Vale', {r: ['2023-02-01'], ext: {hardcover: '70'}, ...ed({ext: {hardcover: '700'}})}),
		book('Single Two', 'Ann Vale', {
			ext: {hardcover: '71'},
			...ed({ext: {hardcover: '700'}}, {ext: {hardcover: '711'}}),
		}),
		book('Single Three', 'Ann Vale', {ext: {hardcover: '72'}, ...ed({ext: {hardcover: '700'}})}),
		book('Wanted', 'Ann Vale', {ext: {hardcover: '79'}}),
		book('Nowhere', 'Ann Vale'),
		// a Hardcover id that isn't a number, as only a hand-edited backup has, is never sent (as null)
		book('Typo', 'Ann Vale', {ext: {hardcover: 'abc'}}),
	];
	const shelf = [
		{id: 1, book_id: 77, status_id: 3, user_book_reads: [{finished_at: '2024-03-15'}]},
		{id: 3, book_id: 79, status_id: 1, user_book_reads: []},
	];
	const plan = json(HardcoverSync.planExport(Bs(books), shelf));
	assert.deepEqual(
		plan.add.map((a: any) => [a.book, a.edition, a.dates, a.books.map((b: any) => b.t)]),
		[
			[78, null, [], ['Fen']], // no date listened: on the Read shelf without one
			[70, 700, ['2023-02-01'], ['Box One', 'Box Two']], // a box set is one Hardcover book
			[71, 711, [], ['Single Two']], // a title's own edition before the box set's
			[72, null, [], ['Single Three']], // the box set's edition is not an edition of book 72
		],
	);
	assert.deepEqual(plan.reads, [{userBook: 1, edition: 501, dates: ['2022-01-09'], books: [books[0]]}]);
	assert.deepEqual(
		plan.otherShelf.map(([r, s]: any) => [r.t, s]),
		[['Wanted', 'Want to Read']],
	);
	assert.deepEqual(
		plan.unknown.map((r: any) => r.t),
		['Nowhere', 'Typo'],
	);
	assert.deepEqual(
		plan.inexact.map(([r, d]: any) => [r.t, d]),
		[['Tidewater', '2025']],
	);
	assert.equal(ExternalCatalog.url('hardcover', 'edition', '501'), 'https://hardcover.app/id/edition/501');

	// told which Hardcover book each edition is of, only an edition of the book's own is sent
	const lone = [
		book('Lone', 'Ann Vale', {ext: {hardcover: '72'}, ...ed({ext: {hardcover: '700'}})}),
		book('Mixed', 'Ann Vale', {
			ext: {hardcover: '73'},
			...ed({ext: {hardcover: '700'}}, {ext: {hardcover: '731'}}),
		}),
	];
	assert.deepEqual(HardcoverSync.exportEditions(Bs(lone)), [700, 731]);
	const editionBooks = new Map([
		['700', '70'],
		['731', '73'],
	]);
	assert.deepEqual(
		HardcoverSync.planExport(Bs(lone), [], editionBooks).add.map(a => [a.book, a.edition]),
		[
			[72, null],
			[73, 731],
		],
	);
	assert.deepEqual(
		HardcoverSync.planExport(Bs(lone.slice(0, 1)), []).add.map(a => [a.book, a.edition]),
		[[72, 700]],
		"without it, a lone box set edition is taken as the book's",
	);
});

// ------------------------------------------------------------------ AudiobookDB
/** An AudiobookdbClient asking a fake AudiobookDB as the proxy would (route in), with `key`; `asked` is what it sent. */
function audiobookdbClient(
	key = 'abdb-key-1',
	answer: ((route: string, init: any) => Response | null) | null = null,
	username = 'reader',
) {
	const abdb = fakeAudiobookdb(audiobookdbState());
	const asked: any[] = [];
	const get = async (route: string, init: any = {}) => {
		asked.push({route, ...init});
		if (answer) {
			const res = answer(route, init);
			if (res) return res;
		}
		return abdb.fetch(
			new Request(`https://audiobookdb.org/api/${route.replace(/^audiobookdb\//, '')}`, {
				method: init.body ? 'POST' : 'GET',
				body: init.body,
				headers: init.key ? {'X-API-Key': init.key} : {},
			}),
		);
	};
	const paused: any[] = [];
	const client = new AudiobookdbClient(get, key, async (ms: number) => {
		paused.push(ms);
	});
	client.username = username;
	return {
		client,
		asked,
		paused,
		abdb,
	};
}

test('AudiobookdbClient sends your key only with what acts for your account, waits when asked to, and says plainly what went wrong', async () => {
	const {client, asked, paused} = audiobookdbClient();
	assert.equal((await client.byAsin('B0LANTERN1')).matchedReleaseId, 'RlsLntrnHrs1');
	assert.equal(await client.book('NoSuchBook01'), null, 'a 404 is nothing');
	assert.deepEqual(
		(await client.shelves()).map(s => [s.slug, s.books.length]),
		[
			['to-listen', 0],
			['currently-listening', 1],
			['listened', 2],
			['favorites', 1],
		],
	);
	await client.addToShelf('listened', 'LntrnHours01');
	assert.deepEqual(
		asked.map(a => [a.route, a.key || null, a.body || null]),
		[
			['audiobookdb/audiobooks/external/audible/B0LANTERN1', null, null],
			['audiobookdb/books/NoSuchBook01', null, null],
			['audiobookdb/users/username/reader/shelves', 'abdb-key-1', null],
			['audiobookdb/users/username/reader/shelves/listened/books', 'abdb-key-1', '{"bookId":"LntrnHours01"}'],
		],
	);
	assert.deepEqual(paused, [500, 500, 500], 'a pause between requests');

	let slow = 2;
	const busy = audiobookdbClient('abdb-key-1', () =>
		slow-- > 0 ? new Response('{}', {status: 429, headers: {'Retry-After': '7'}}) : null,
	);
	assert.equal((await busy.client.book('Tidewater001')).title, 'Tidewater');
	assert.deepEqual(busy.paused, [7000, 500, 7000, 500], 'waits as long as it was asked, then asks again');
	const spent = audiobookdbClient('abdb-key-1', () => new Response('{}', {status: 429}));
	await assert.rejects(spent.client.book('Tidewater001'), /AudiobookDB asks to slow down/);
	// the budget filled again only hours from now (ratelimit-reset, in seconds since 1970): it doesn't wait
	const later = String(Math.round(Date.now() / 1000) + 3 * 3600);
	const daily = audiobookdbClient(
		'abdb-key-1',
		() => new Response('{}', {status: 429, headers: {'ratelimit-reset': later}}),
	);
	await assert.rejects(daily.client.book('Tidewater001'), /AudiobookDB asks to slow down/);
	assert.deepEqual(daily.paused, [], 'no wait for hours');
	assert.equal(AudiobookdbClient.waitFor(new Headers({'ratelimit-reset': '1800000030'}), 1800000000000), 30);
	assert.equal(AudiobookdbClient.waitFor(new Headers({'ratelimit-reset': '20'})), 20);
	assert.equal(AudiobookdbClient.waitFor(new Headers()), 10);
	await assert.rejects(audiobookdbClient('wrong-key').client.shelves(), /AudiobookDB refused your API key/);
	await assert.rejects(audiobookdbClient('').client.shelves(), /save your AudiobookDB API key first/);
	const missingUsername = audiobookdbClient('abdb-key-1', null, '');
	await assert.rejects(missingUsername.client.shelves(), /save your AudiobookDB username/);
	assert.deepEqual(missingUsername.asked, []);
	await assert.rejects(client.addToShelf('listened', 'NoSuchBook01'), /AudiobookDB answered 404/);
	const old = audiobookdbClient('abdb-key-1', (route: string, init: any) =>
		init.key ? new Response('{"error":"This path takes no catalog key."}', {status: 400}) : null,
	);
	await assert.rejects(old.client.shelves(), /deploy it again \(make deploy-server\) to bring it up to date/);
});

test("AudiobookDB's release links name each ASIN's site, and an edition gains its ASIN there when it has none", () => {
	const link = (itemId: any, url: string, title = 'Audible') => ({itemId, category: {title, url}});
	const release = {
		id: 'RlsSaltRd001',
		external: [
			link('B0SALTRDUK', 'https://www.audible.co.uk'),
			link('B0SALTRDAM', 'https://www.amazon.com', 'Amazon'),
			link('B0SALTRDUK', 'https://www.audible.co.uk'),
			link('B0SALTRD99', 'https://example.org', 'Other'),
			link('not an asin', 'https://www.audible.com'),
		],
	};
	assert.deepEqual(AudiobookdbClient.asinsBySite(release), {
		'audible.co.uk': 'B0SALTRDUK',
		'amazon.com': 'B0SALTRDAM',
	});
	assert.deepEqual(AudiobookdbClient.asins(release), ['B0SALTRDUK', 'B0SALTRDAM']);
	const found = {
		asin: new Map(),
		books: new Map([['SaltRoad0001', {id: 'SaltRoad0001', releases: [release]}]]),
	};
	const mine = Bs([
		{
			t: 'Salt Road',
			a: ['Ann Vale'],
			ext: {audiobookdb: 'SaltRoad0001'},
			e: [{ext: {audiobookdb: 'RlsSaltRd001', 'amazon.com': 'B0KINDLE01'}}],
		},
		// another of your editions has the UK ASIN: it isn't this one's to gain
		{t: 'Salt Road (UK)', a: ['Ann Vale'], e: [{ext: {'audible.co.uk': 'B0SALTRDUK'}}]},
	]);
	// its amazon.com ASIN stays, and the UK one is the other edition's: nothing to gain
	assert.deepEqual(AudiobookdbSync.addIds(mine, found), []);
	assert.deepEqual(mine[0].editions[0].external, {'amazon.com': 'B0KINDLE01', audiobookdb: 'RlsSaltRd001'});
	mine[1].editions[0].external = {'audible.co.uk': 'B0OTHERUK1'};
	assert.deepEqual(
		AudiobookdbSync.addIds(mine, found).map(b => b.title),
		['Salt Road'],
	);
	assert.deepEqual(mine[0].editions[0].external, {
		'audible.co.uk': 'B0SALTRDUK',
		'amazon.com': 'B0KINDLE01',
		audiobookdb: 'RlsSaltRd001',
	});
});

test("AudiobookdbSync.missingBook numbers a book of another series as this series lists it, never by its own series' number", async () => {
	const {books} = audiobookdbState();
	const sync = new AudiobookdbSync({book: async (id: string) => books[id] || null} as unknown as AudiobookdbClient);
	const part = {kind: 'series' as const, name: 'Harbor Lights'};
	// Tidewater is book 1 of Gull Isle on AudiobookDB
	const unnumbered = await sync.missingBook({title: 'Tidewater', id: 'Tidewater001'}, part);
	assert.deepEqual([unnumbered!.series, unnumbered!.number], ['Harbor Lights', undefined]);
	const numbered = await sync.missingBook({title: 'Tidewater', number: '3', id: 'Tidewater001'}, part);
	assert.deepEqual([numbered!.series, numbered!.number], ['Harbor Lights', '3']);
	const own = await sync.missingBook({title: 'Tidewater', id: 'Tidewater001'}, {kind: 'series', name: 'Gull Isle'});
	assert.deepEqual([own!.series, own!.number], ['Gull Isle', '1'], 'in its own series it keeps its number');
});

test('AudiobookdbSync names the book on your Read shelf it could not read, past one without an id', async () => {
	const shelf = {
		isDefault: true,
		slug: 'read',
		name: 'Read',
		books: [{title: 'No Id Here'}, {id: 'Gone00000001', title: 'Gone Book'}],
	};
	const sync = new AudiobookdbSync({
		key: 'k',
		shelves: async () => [shelf],
		book: async () => null,
	} as unknown as AudiobookdbClient);
	const result = await sync.compare(new Catalog(), () => {});
	assert.deepEqual(result.warnings.map(en), [
		'AudiobookDB book Gone00000001 (Gone Book): not found, or no title or author, skipped',
	]);
});

test("AudiobookdbSync: your Read shelf, the release that is yours, and the ids found (never a box set's book on a title)", () => {
	const {books} = audiobookdbState();
	const shelves = audiobookdbState().shelves;
	assert.equal(AudiobookdbSync.readShelf(shelves).slug, 'listened');
	assert.equal(AudiobookdbSync.readShelf([...shelves, {...shelves[0], slug: 'read', name: 'Read'}]).slug, 'read');
	assert.equal(AudiobookdbSync.readShelf([{...shelves[2], slug: 'finished', name: 'Finished'}]).slug, 'finished');
	assert.throws(
		() => AudiobookdbSync.readShelf(shelves.filter((s: any) => s.slug !== 'listened')),
		/no Read shelf of yours \(your shelves: To Listen, Currently Listening, Favorites\)/,
	);

	// the release that is yours: by its ASIN, under your edition's site; one alone; none of several
	const mine = Bs([
		book('Brine Tide', 'Ann Vale', {
			ext: {audiobookdb: 'BrineTide001'},
			...ed({ext: {'audible.co.uk': 'B0BRINEUK1'}}),
		}),
	]);
	assert.deepEqual(json(AudiobookdbSync.incoming(books.BrineTide001, mine)).e, [
		{
			ext: {'audible.co.uk': 'B0BRINEUK1', audiobookdb: 'RlsBrineUK01'},
			p: ['Gullwing Audio'],
			d: '2020-02-02',
			len: 480,
		},
	]);
	assert.deepEqual(json(AudiobookdbSync.incoming(books.Tidewater001, [])), {
		t: 'Tidewater',
		a: ['Ann Vale'],
		s: 'Gull Isle',
		sn: '1',
		ext: {audiobookdb: 'Tidewater001'},
		e: [
			{
				// its ASIN under the site its link names
				ext: {'audible.com': 'B0TIDEWAT1', audiobookdb: 'RlsTidewatr1'},
				n: ['Dana Fenwick'],
				p: ['Gullwing Audio'],
				d: '2020-02-02',
				len: 570,
				img: {audiobookdb: 'd2'.repeat(32)},
			},
		],
	});
	assert.equal(AudiobookdbSync.incoming(books.PaperFen0001, [])!.editions.length, 0);
	assert.equal(AudiobookdbSync.incoming({id: 'Nameless0001', title: 'Nameless', people: []}, []), null, 'no author');

	// ids: a title on a box set's edition doesn't become the box set; one you have stays
	const found = {
		asin: new Map([
			['B0BRINETD1', {book: 'BrineTide001', release: 'RlsBrineUS01'}],
			['B0BOXSET01', {book: 'GullBoxSet01', release: 'RlsBoxSet001'}],
			['B0KEPT0001', {book: 'LntrnHours01', release: 'RlsLntrnHrs1'}],
		]),
		books: new Map([['BrineTide001', books.BrineTide001]]),
	};
	const list = Bs([
		book(
			'Brine Tide',
			'Ann Vale',
			ed({ext: {'audible.com': 'B0BRINETD1'}}, {ext: {'audible.co.uk': 'B0BRINEUK1'}}),
		),
		book('Box One', 'Ann Vale', ed({ext: {'audible.com': 'B0BOXSET01'}})),
		book('Box Two', 'Ann Vale', ed({ext: {'audible.com': 'B0BOXSET01'}})),
		book('Kept', 'Ann Vale', {ext: {audiobookdb: 'Mine00000001'}, ...ed({ext: {'audible.com': 'B0KEPT0001'}})}),
	]);
	assert.deepEqual(
		AudiobookdbSync.addIds(list, found).map(b => b.title),
		['Brine Tide'],
	);
	assert.deepEqual(
		json(list).map((b: any) => [b.ext && b.ext.audiobookdb, b.e.map((e: any) => e.ext.audiobookdb)]),
		[
			['BrineTide001', ['RlsBrineUS01', 'RlsBrineUK01']],
			[undefined, [undefined]],
			[undefined, [undefined]],
			['Mine00000001', [undefined]],
		],
	);
});

test("AudiobookdbSync.planExport puts every book on Read once, and leaves one on another of AudiobookDB's shelves alone", () => {
	const shelves = audiobookdbState().shelves;
	const books = Bs([
		book('Lantern Hours', 'R. T. Hale', {ext: {audiobookdb: 'LntrnHours01'}}), // only on Favorites, which isn't exclusive
		book('Tidewater', 'Ann Vale', {ext: {audiobookdb: 'Tidewater001'}}), // on Read already
		book('Brine Tide', 'Ann Vale', {ext: {audiobookdb: 'BrineTide001'}}), // Currently Listening
		book('Box One', 'Ann Vale', {ext: {audiobookdb: 'GullBoxSet01'}}),
		book('Box Two', 'Ann Vale', {ext: {audiobookdb: 'GullBoxSet01'}}),
		book('Nowhere', 'Ann Vale'),
	]);
	const plan = json(AudiobookdbSync.planExport(books, shelves, shelves[2]));
	assert.deepEqual([plan.shelf, plan.name], ['listened', 'Listened']);
	assert.deepEqual(
		plan.add.map((a: any) => [a.book, a.books.map((b: any) => b.t)]),
		[
			['LntrnHours01', ['Lantern Hours']],
			['GullBoxSet01', ['Box One', 'Box Two']],
		],
	);
	assert.deepEqual(
		plan.otherShelf.map(([b, s]: any) => [b.t, s]),
		[['Brine Tide', 'Currently Listening']],
	);
	assert.deepEqual(
		plan.unknown.map((b: any) => b.t),
		['Nowhere'],
	);
});

test("merge: another Hardcover book found by a box set's edition is the box set, and its reads go to every title", () => {
	const box = () => ({ext: {'audible.com': 'BBOX', hardcover: '700'}});
	const books = [
		book('One', 'Ann Vale', {ext: {hardcover: '71'}, r: ['2024'], ...ed(box())}),
		book('Two', 'Ann Vale', {ext: {hardcover: '72'}, ...ed(box())}),
		book('Three', 'Ann Vale', {ext: {hardcover: '73'}, ...ed({ext: {'audible.com': 'B3'}})}),
	];
	const report = merge(
		books,
		[book('One and Two', 'Ann Vale', {ext: {hardcover: '70'}, r: ['2025-02-02'], ...ed(box())})],
		null,
		{allDates: true},
	);
	assert.deepEqual(
		books.map(b => [b.ext.hardcover, b.r]),
		[
			['71', ['2024', '2025-02-02']],
			['72', ['2025-02-02']],
			['73', undefined],
		],
	);
	assert.equal(report.datesFilled.length, 2);
	// the title's own Hardcover book, found by the same edition, reads only that title
	merge(books, [book('One', 'Ann Vale', {ext: {hardcover: '71'}, r: ['2026-01-01'], ...ed(box())})], null, {
		allDates: true,
	});
	assert.deepEqual(
		books.map(b => b.r && b.r.at(-1)),
		['2026-01-01', '2025-02-02', undefined],
	);
});

test("Hardcover addresses name a book or an edition, and editions take an edition's address", async () => {
	assert.deepEqual(HardcoverClient.parseUrl('https://hardcover.app/books/tidewater/editions/501'), {
		edition: '501',
		slug: 'tidewater',
	});
	assert.deepEqual(HardcoverClient.parseUrl(' hardcover.app/books/tidewater '), {slug: 'tidewater'});
	assert.deepEqual(HardcoverClient.parseUrl('https://hardcover.app/books/tidewater/reviews/@ann?ref=x'), {
		slug: 'tidewater',
	});
	assert.deepEqual(HardcoverClient.parseUrl('http://www.hardcover.app/id/book/77#top'), {book: '77'});
	assert.deepEqual(HardcoverClient.parseUrl('https://hardcover.app/id/editions/501'), {edition: '501'});
	for (const other of [
		'77',
		'https://hardcover.app/authors/ann-vale',
		'https://hardcover.app/books/tidewater/editions/abc',
		'https://example.com/hardcover.app/id/book/1',
		'https://hardcover.app.example.com/id/book/1',
		'https://hardcover.app/',
		'',
	])
		assert.equal(HardcoverClient.parseUrl(other), null, other);

	assert.deepEqual(
		json(
			Edition.parse(
				'Hardcover https://hardcover.app/books/tidewater/editions/501; ASIN B0X\nhardcover.app/books/tidewater/editions/9',
			),
		),
		{editions: [{ext: {'audible.com': 'B0X', hardcover: '501'}}, {ext: {hardcover: '9'}}], bad: [], book: {}},
	);
	assert.deepEqual(json(Edition.parse('ASIN B0X; https://hardcover.app/id/book/77')), {
		editions: [{ext: {'audible.com': 'B0X'}}],
		bad: [],
		book: {hardcover: '77'},
	});
	// a book's page has no id in it: that goes in the book's own field
	assert.deepEqual(json(Edition.parse('ASIN B0X; https://hardcover.app/books/tidewater').bad), [
		'https://hardcover.app/books/tidewater',
	]);
	assert.deepEqual(json(Edition.parse('Hardcover book https://hardcover.app/books/tidewater/editions/501').bad), [
		'Hardcover book https://hardcover.app/books/tidewater/editions/501',
	]);
});

test('HardcoverClient.bookId finds the book an address names, asking Hardcover only when the address lacks its id', async () => {
	const hc = fakeHardcover(hardcoverState());
	const client = new HardcoverClient(hc.fetch, 'tok-123', async () => {});
	assert.deepEqual(await HardcoverClient.bookId(client, ' 77 '), {id: '77'});
	assert.deepEqual(await HardcoverClient.bookId(client, 'https://hardcover.app/id/book/78'), {id: '78'});
	assert.equal(hc.sent.length, 0);
	assert.deepEqual(await HardcoverClient.bookId(client, 'https://hardcover.app/books/tidewater'), {
		id: '77',
		title: 'Tidewater',
	});
	assert.deepEqual(await HardcoverClient.bookId(client, 'https://hardcover.app/books/whatever/editions/801'), {
		id: '80',
		title: 'Lantern Hours',
	});
	assert.deepEqual(
		await HardcoverClient.bookId(client, 'https://hardcover.app/books/tidewater-2'),
		{id: '77', title: 'Tidewater'},
		'a merged book is the one it was merged into',
	);
	assert.deepEqual(
		hc.sent.map(s => s.variables),
		[{slug: 'tidewater'}, {id: 801}, {slug: 'tidewater-2'}],
	);
	await assert.rejects(
		HardcoverClient.bookId(client, 'https://hardcover.app/books/no-such-book'),
		/Hardcover has no book at hardcover\.app\/books\/no-such-book/,
	);
	await assert.rejects(
		HardcoverClient.bookId(client, 'https://hardcover.app/id/edition/999'),
		/Hardcover has no edition 999/,
	);
	await assert.rejects(HardcoverClient.bookId(client, 'Tidewater'), /not a Hardcover book id, or the address/);
	// without a way to ask (no token), only an address that holds the id is read
	assert.deepEqual(await HardcoverClient.bookId(null, 'https://hardcover.app/id/book/78'), {id: '78'});
	await assert.rejects(HardcoverClient.bookId(null, 'https://hardcover.app/books/tidewater'), /needs Hardcover/);
});

test('HardcoverClient.ask asks one query a request, pausing between them, and says plainly when Hardcover says no', async () => {
	const sent: any[] = [];
	let paused = 0,
		answer: any = {ok: true, status: 200, json: async () => ({data: {me: [{id: 42}]}})};
	// its answers have what the client reads of a Response
	const get = async (url: string, init: any): Promise<Response> => {
		sent.push([url, init]);
		return answer;
	};
	const client = new HardcoverClient(get, ' Bearer tok-123 ', async () => {
		paused++;
	});
	const ask = (query: string, variables?: Record<string, unknown>) => client.ask(query, variables);
	assert.deepEqual(await ask('query { me { id } }'), {me: [{id: 42}]});
	assert.equal(paused, 0, 'no pause before the first request');
	const [url, init] = sent[0];
	assert.equal(url, 'https://api.hardcover.app/v1/graphql');
	assert.equal(init.method, 'POST');
	// only the headers a browser may send to another site (no user-agent unless asked for)
	assert.deepEqual(init.headers, {'content-type': 'application/json', authorization: 'Bearer tok-123'});
	assert.deepEqual(JSON.parse(init.body), {query: 'query { me { id } }', variables: {}});
	answer = {ok: false, status: 401, json: async () => ({error: 'invalid_token'})};
	await assert.rejects(ask('query { me { id } }'), /Hardcover refused your token/);
	assert.equal(paused, 1);
	answer = {ok: true, status: 200, json: async () => ({errors: [{message: 'field "x" not found'}]})};
	await assert.rejects(ask('query { x }'), /^Error: Hardcover: field "x" not found$/);
	const named = new HardcoverClient(get, 't', async () => {}, undefined, {'user-agent': 'test'});
	answer = {ok: true, status: 200, json: async () => ({data: {}})};
	await named.ask('query { me { id } }');
	assert.equal(sent.at(-1)[1].headers['user-agent'], 'test');
	assert.equal(HardcoverClient.cleanKey('  bearer abc '), 'abc');
});

test("British spelling: the first English language decides, and spelled() respells the app's words but not names or identifiers", () => {
	for (const langs of [['en-GB'], ['en_AU'], ['sv-SE', 'sv', 'en-GB', 'en-US'], ['en-IE'], ['en-Latn-NZ'], ['EN-in']])
		assert.equal(Text.prefersBritish(langs), true, langs.join());
	for (const langs of [[], ['en'], ['en-US', 'en-GB'], ['sv-SE', 'sv'], ['fr-CA'], ['de-GB']])
		assert.equal(Text.prefersBritish(langs), false, langs.join());

	assert.equal(Text.spelled('Check the catalog', true), 'Check the catalogue');
	assert.equal(
		Text.spelled("Audiobook Catalog · this catalog's version · two catalogs", true),
		"Audiobook Catalogue · this catalogue's version · two catalogues",
	);
	assert.equal(Text.spelled('the catalogue', true), 'the catalogue');
	assert.equal(
		Text.spelled('audiobook-catalog-backup, read:catalog, catalogs-x, cataloging', true),
		'audiobook-catalog-backup, read:catalog, catalogs-x, cataloging',
	);
	assert.equal(Text.spelled('Check the catalog', false), 'Check the catalog');
});

test('a template is respelled whole, and its values are filled in as they are', () => {
	assert.equal(
		Text.filled('Added {title} to the catalog.', true, {title: 'The Catalog of Stars'}),
		'Added The Catalog of Stars to the catalogue.',
	);
	assert.equal(
		Text.filled('{count} catalogs, {count} again', false, {count: 2}),
		'2 catalogs, 2 again',
		'a marker may be used twice',
	);
	// a value is put in whatever it is (the pages put elements in), and the text around it is respelled
	const link = {element: 'a'};
	assert.deepEqual(Text.templateParts('See {link} in the catalog', true, {link}), [
		'See ',
		link,
		' in the catalogue',
	]);
	assert.throws(() => Text.filled('Removed {name}.', false, {}), /No value for \{name\}/);
});

test("a module's message is a Phrase: its template respelled, its data never, a Phrase inside it respelled too", () => {
	const gain = Text.phrase('{title}: {gain}', {title: 'Catalog Days', gain: Text.phrase('a catalog id')});
	assert.deepEqual(gain, {
		template: '{title}: {gain}',
		values: {title: 'Catalog Days', gain: {template: 'a catalog id', values: {}}},
	});
	assert.equal(Text.filled(gain, true), 'Catalog Days: a catalogue id');
	assert.equal(Text.filled(gain, false), 'Catalog Days: a catalog id');
	assert.equal(en(Text.counted(1, 'catalog')), '1 catalog');
	assert.equal(Text.filled(Text.counted(3, 'catalog'), true), '3 catalogues');
	assert.equal(en(Text.joinPhrases([Text.phrase('one {x}', {x: 'a;b'}), Text.phrase('two')], '; ')), 'one a;b; two');
	assert.equal(en(Text.joinPhrases([])), '');
	assert.equal(en(Text.firstThreePhrase(['a', 'b', 'c', 'd'])), 'a, b, c and 1 more');
	assert.equal(Text.firstThreePhrase(['a', 'b']), 'a, b');
	// an error with a Phrase says it in American English as its message; any other error's message is a value
	const err = new PhraseError('{title} is not in the catalog', {title: 'Catalog Days'});
	assert.equal(err.message, 'Catalog Days is not in the catalog');
	assert.equal(Text.filled(Text.errorPhrase(err), true), 'Catalog Days is not in the catalogue');
	assert.equal(Text.filled(Text.errorPhrase(new Error('no catalog')), true), 'no catalog');
	assert.equal(Text.isPhrase({template: 'x', values: {}}), true);
	assert.equal(Text.isPhrase({tagName: 'A'}), false);
});

// ------------------------------------------------------------------ IndexedDB records
// Numbered ids, so tests can name them.
const numbered = () => {
	let n = 0;
	return () => `id-${++n}`;
};
// A catalog's records, and the catalog they make again, as a backup has it (without the ids).
const recordsOf = (catalog: any, newId = numbered()) => CatalogRecords.fromCatalog(catalog, newId);
const withoutIds = (x: any) => JSON.parse(JSON.stringify(x), (k, v) => (k === 'uid' || k === 'ids' ? undefined : v));
const BOX = {ext: {'audible.com': 'B0BOX00001'}, n: ['Cy Hale'], p: ['Gull Audio']};
const shelf = () =>
	Backup.toCatalog({
		books: [
			{
				t: 'The Glass Orchard',
				a: ['Mira Tallis'],
				s: 'Orchard Cycle',
				sn: '1',
				g: ['Fantasy'],
				r: ['2024-01-05', '2025-02-03'],
				e: [BOX, {ext: {goodreads: '4001'}}],
			},
			{t: 'Orchard Frost', a: ['Mira Tallis', 'Odo Wren'], s: 'Orchard Cycle', sn: '2', e: [BOX]},
			{t: 'Orchard Cycle, Books 1-2', a: ['Mira Tallis'], s: 'Orchard Cycle', sn: '1-2', e: [BOX]},
			{t: 'A Quiet Harbor', a: ['Odo Wren'], e: [{isbn: '9780306406157', n: ['Mira Tallis']}]},
		],
		seriesInfo: {'Orchard Cycle': {total: 3, status: 'ongoing'}},
		authors: {'Mira Tallis': {bio: 'Writes about orchards.'}},
		narrators: {'Cy Hale': {url: 'https://example.com/cy'}},
		excluded: ['B0GONE0001', 'Gone | Odo Wren'],
	});

test('records: a catalog becomes records pointing at each other by id, and the same catalog again', () => {
	const catalog = shelf();
	const before = withoutIds(catalog);
	const records = recordsOf(catalog);
	assert.deepEqual(withoutIds(CatalogRecords.toCatalog(records)), before);
	const [orchard, frost, set, harbor] = records.books;
	assert.deepEqual(orchard, {
		id: 'id-1',
		title: 'The Glass Orchard',
		authorIds: [records.contributors.find(c => c.name === 'Mira Tallis' && c.kind === 'author')!.id],
		genres: ['Fantasy'],
		read: ['2024-01-05', '2025-02-03'],
		editionIds: ['id-5', 'id-6'],
		position: 0,
		sortTitle: 'glass orchard',
		titleKey: 'the glass orchard',
		firstAuthorKey: 'mira tallis',
		words: ['the', 'glass', 'orchard', 'mira', 'tallis'],
		seriesId: orchard.seriesId,
		seriesKey: 'orchardcycle',
		isCollection: 0,
		numberKey: 1,
		numberEnd: 1,
		number: '1',
		lastRead: '2025-02-03',
		externalKeys: [],
		readYears: ['2024', '2025'],
		search: orchard.search,
	});
	assert.ok(
		orchard.search.startsWith('the glass orchard mira tallis orchard cycle fantasy b0box00001'),
		'what a search looks in',
	);
	assert.deepEqual(harbor.readYears, ['undated']);
	assert.equal(harbor.standalone, 1);
	assert.deepEqual([set.isCollection, set.numberKey, set.numberEnd], [1, 1, 2]);
	assert.equal(harbor.seriesId, undefined, 'a book without a series is in no series index');
	// the box set's edition is one record on all three books
	const box = records.editions.find(ed => ed.idKeys.includes('asin B0BOX00001'));
	assert.deepEqual(box!.bookIds, [orchard.id, frost.id, set.id]);
	assert.ok([orchard, frost, set].every(b => b.editionIds.includes(box!.id)));
	assert.equal(records.editions.length, 3);
	assert.deepEqual(
		records.series.map(x => [x.name, x.bookCount, x.owned, x.missing, x.total, x.lastRead, x.authorIds.length]),
		[['Orchard Cycle', 3, 2, [3], 3, '2025-02-03', 2]],
	);
	// someone who writes one book and narrates another has a record for each; a box set kept beside its titles
	// is counted apart from their books
	assert.deepEqual(
		records.contributors
			.filter(c => c.name === 'Mira Tallis')
			.map(c => [c.kind, c.bookCount, c.boxSetCount, c.bio]),
		[
			['author', 2, 1, 'Writes about orchards.'],
			['narrator', 1, 0, undefined],
		],
	);
	assert.deepEqual(
		records.credits.filter((c: any) => c.bookId === frost.id).map((c: any) => c.kind),
		['author', 'author', 'narrator', 'publisher'],
	);
	assert.deepEqual(records.exclusions, [
		{entry: 'B0GONE0001', position: 0},
		{entry: 'Gone | Odo Wren', position: 1},
	]);
	// the catalog keeps the ids, so the next save finds the same records
	assert.deepEqual(
		catalog.books.map(b => b.id),
		['id-1', 'id-2', 'id-3', 'id-4'],
	);
	assert.deepEqual(CatalogRecords.changes(CatalogRecords.snapshot(records), recordsOf(catalog)).count, 0);
});

test('records: ids stay, a copy that differs or an id used twice gets its own, and a renamed series keeps its id', () => {
	const catalog = shelf();
	recordsOf(catalog);
	const ids = catalog.books.map(b => b.id),
		seriesId = catalog.nameIds.series.get('Orchard Cycle');
	// one copy of the box set's edition gains a description: it is an edition of its own now
	catalog.books[1].editions[0].description = 'with an extra story';
	// a book restored twice has the same id twice
	catalog.books.push(catalog.books[3].clone());
	catalog.renameEntry('series', 'Orchard Cycle', 'The Orchard Cycle');
	const records = recordsOf(catalog, () => 'new');
	assert.deepEqual(
		catalog.books.map(b => b.id),
		[...ids, 'new'],
	);
	assert.equal(catalog.books[1].editions[0].id, 'new');
	assert.deepEqual(records.editions.find(ed => ed.id === catalog.books[0].editions[0].id)!.bookIds, [ids[0], ids[2]]);
	assert.deepEqual(
		records.series.map(x => [x.id, x.name]),
		[[seriesId, 'The Orchard Cycle']],
	);
	// a name no book has any more keeps its id: it is an entry of its own, until it is removed
	catalog.books.splice(3, 2);
	const narrator = catalog.nameIds.narrators.get('Mira Tallis');
	assert.ok(recordsOf(catalog).contributors.some(c => c.id === narrator && c.bookCount === 0));
	assert.equal(catalog.nameIds.narrators.get('Mira Tallis'), narrator);
	assert.deepEqual(catalog.removeEntry('narrators', narrator!), []);
	assert.equal(
		recordsOf(catalog).contributors.some(c => c.id === narrator),
		false,
	);
});

test("a book's editions are kept in order of release, earliest first, and those without a date last", () => {
	const catalog = Backup.toCatalog({
		books: [
			book('Fern 1', 'Bo Reed', {
				e: [
					{p: ['No date']},
					{d: '2021-05-04'},
					{d: 'someday'},
					{d: '2019'},
					{d: '2021-05'},
					{d: '2021-05-04', p: ['Tie']},
				],
			}),
			book('Fern 2', 'Bo Reed', {e: [{d: '2020'}]}),
		],
	});
	// every load and save gives the books their ids first, whatever added or changed their editions
	catalog.assignIds();
	assert.deepEqual(
		catalog.books[0].editions.map((ed: any) => ed.released ?? ed.publishers[0]),
		['2019', '2021-05', '2021-05-04', '2021-05-04', 'No date', 'someday'],
	);
	assert.equal(catalog.books[0].editions[3].publishers[0], 'Tie', 'editions released the same day keep their order');
	// a box set's edition sits where its date puts it on each of its titles
	const set = {ext: {'audible.com': 'B0FERNSET1'}, d: '2020-06'};
	catalog.books[0].editions.push(Edition.fromJSON(set));
	catalog.books[1].editions.unshift(Edition.fromJSON(set));
	catalog.assignIds();
	assert.deepEqual(
		catalog.books.map(b => b.editions.map((ed: any) => ed.released ?? ed.publishers[0])),
		[
			['2019', '2020-06', '2021-05', '2021-05-04', '2021-05-04', 'No date', 'someday'],
			['2020', '2020-06'],
		],
	);
	assert.equal(catalog.books[0].editions[1].id, catalog.books[1].editions[1].id, 'still one edition');
});

test('renameEntry renames a person on every book, keeping their id, or joins one the catalog has', () => {
	const catalog = Backup.toCatalog({
		books: [
			book('Fern 1', 'Bo Reed', {a: ['Bo Reed', 'B. Reed'], e: [{n: ['Cy Hale', 'C. Hale'], p: ['Gull Audio']}]}),
			book('Fern 2', 'B. Reed', {e: [{n: ['C. Hale'], p: ['Gull Press']}]}),
			book('Other', 'Ann Vale'),
		],
		authors: {'B. Reed': {bio: 'Short.'}},
	});
	catalog.assignIds();
	const id = (kind: keyof NameIds, name: string) => catalog.nameIds[kind].get(name)!;
	const publisher = id('publishers', 'Gull Press');
	assert.equal(catalog.renameEntry('publishers', 'Gull Press', 'Gull Audio Press'), 1);
	assert.deepEqual(
		catalog.books.map(b => b.editions[0]?.publishers[0]),
		['Gull Audio', 'Gull Audio Press', undefined],
	);
	assert.equal(id('publishers', 'Gull Audio Press'), publisher);
	assert.equal(id('publishers', 'Gull Press'), undefined);
	// joining: a book naming both names the one left once, which keeps its id, and gets the info moved
	const bo = id('authors', 'Bo Reed'),
		short = id('authors', 'B. Reed');
	assert.equal(catalog.renameEntry('authors', 'B. Reed', 'Bo Reed'), 2);
	assert.deepEqual(
		catalog.books.map(b => b.authors),
		[['Bo Reed'], ['Bo Reed'], ['Ann Vale']],
	);
	assert.equal(id('authors', 'Bo Reed'), bo);
	assert.equal(catalog.authors.has(short), false);
	assert.deepEqual(catalog.authors.get(bo)!.toJSON(), {bio: 'Short.'});
	assert.equal(catalog.authors.get(bo)!.name, 'Bo Reed');
	assert.equal(catalog.renameEntry('narrators', 'C. Hale', 'Cy Hale'), 2);
	assert.deepEqual(
		catalog.books.map(b => b.editions[0]?.narrators),
		[['Cy Hale'], ['Cy Hale'], undefined],
	);
	catalog.assignIds();
	assert.deepEqual([...catalog.nameIds.authors.keys()].sort(), ['Ann Vale', 'Bo Reed']);
});

test('removeEntry takes a series or person off every book, and refuses to leave a book without an author', () => {
	const catalog = Backup.toCatalog({
		books: [
			book('Fern 1', 'Bo Reed', {
				a: ['Bo Reed', 'Ann Vale'],
				s: 'Fern Saga',
				sn: '1',
				e: [{n: ['Cy Hale', 'Di Moss'], p: ['Gull Audio']}],
			}),
			book('Fern 2', 'Bo Reed', {s: 'Fern Saga', sn: '2', e: [{n: ['Cy Hale']}]}),
		],
		seriesInfo: {'Fern Saga': {total: 3, status: 'ongoing'}},
	});
	catalog.assignIds();
	const id = (kind: keyof NameIds, name: string) => catalog.nameIds[kind].get(name)!;
	assert.deepEqual(
		catalog.removeEntry('series', id('series', 'Fern Saga')).map(b => b.title),
		['Fern 1', 'Fern 2'],
	);
	assert.ok(catalog.books.every(b => b.series === undefined && b.number === undefined));
	assert.equal(catalog.series.size, 0);
	assert.equal(catalog.nameIds.series.size, 0);
	assert.deepEqual(catalog.removeEntry('narrators', id('narrators', 'Cy Hale')).length, 2);
	assert.deepEqual(
		catalog.books.map(b => b.editions[0].narrators),
		[['Di Moss'], []],
	);
	catalog.removeEntry('publishers', id('publishers', 'Gull Audio'));
	assert.deepEqual(catalog.books[0].editions[0].publishers, []);
	// Ann Vale shares her book; Bo Reed is the only author of Fern 2
	assert.equal(catalog.removeProblem('authors', id('authors', 'Ann Vale')), null);
	catalog.removeEntry('authors', id('authors', 'Ann Vale'));
	assert.deepEqual(catalog.books[0].authors, ['Bo Reed']);
	assert.equal(
		en(catalog.removeProblem('authors', id('authors', 'Bo Reed'))),
		'Bo Reed is the only author of 2 books (Fern 1, Fern 2): give them another author first, or remove them.',
	);
	assert.throws(() => catalog.removeEntry('authors', id('authors', 'Bo Reed')), /only author/);
	// the ids of what is left are kept, and nothing removed comes back
	catalog.assignIds();
	assert.deepEqual([...catalog.nameIds.narrators.keys()], ['Di Moss']);
	assert.deepEqual([...catalog.nameIds.authors.keys()], ['Bo Reed']);
});

test('records: marks point at books, so they hold when a book is retitled', () => {
	const catalog = shelf();
	const [orchard, , , harbor] = catalog.books;
	// marks as a backup has them, before the books have ids: kept as text, and they count already
	assert.equal(
		catalog.addMarkTexts([Duplicates.pairKey(orchard, harbor), Duplicates.editionsKey(orchard), 'an old mark']),
		3,
	);
	assert.ok(catalog.duplicates().markedNotSame(orchard, harbor));
	const records = recordsOf(catalog);
	assert.deepEqual(
		records.marks.map(m => [m.kind, m.bookIds, m.editionIds]),
		[
			['notDuplicates', ['id-1', 'id-4'], undefined],
			['keepSeparate', ['id-1'], ['id-5', 'id-6']],
			['text', undefined, undefined],
		],
	);
	// in memory they point at the books too, so a retitle keeps them, and a backup has them by the new title
	orchard.title = 'The Glass Orchard (Revised)';
	assert.ok(catalog.duplicates().markedNotSame(orchard, harbor));
	assert.ok(catalog.duplicates().markedSeparate(orchard));
	assert.deepEqual(catalog.markTexts(), [
		Duplicates.pairKey(orchard, harbor),
		Duplicates.editionsKey(orchard),
		'an old mark',
	]);
	assert.equal(catalog.addMarkTexts([Duplicates.pairKey(orchard, harbor)]), 0, 'a mark it has already');
	records.books[0].title = 'Glass Orchard';
	const back = CatalogRecords.toCatalog(records);
	assert.ok(back.duplicates().markedNotSame(back.books[0], back.books[3]));
	assert.ok(back.markTexts().includes(Duplicates.editionsKey(back.books[0])));
	assert.ok(back.markTexts().includes('an old mark'));
	// marked by hand: by id; a book given another edition is offered again, and a book removed takes its pair mark along
	const frost = back.books[1];
	assert.equal(back.markNotDuplicates([back.books[2], frost]), 1);
	assert.ok(back.marks.has(`pair ${[back.books[2].id, frost.id].sort().join(' ')}`));
	back.books[0].editions.push(E({ext: {goodreads: '4002'}}));
	back.books.splice(2, 1);
	back.assignIds();
	assert.ok(!back.duplicates().markedSeparate(back.books[0]));
	assert.deepEqual(
		[...back.marks.values()].map(m => m.kind),
		['notDuplicates', 'text', 'text'],
	);
});

test('records: what a record has no place for is named, so it is fixed before it is stored', () => {
	const catalog = Backup.toCatalog({books: [{t: 'Odd', a: ['Me'], g: 5, e: [{len: '10h', x: 1}]}], seriesInfo: {}});
	assert.deepEqual(CatalogRecords.unstorable(catalog), [
		"book #0 ('Odd'): 'g'",
		"book #0 ('Odd') edition #1: 'len', 'x'",
	]);
	assert.deepEqual(CatalogRecords.unstorable(shelf()), []);
});

test("the database saves only what changed, refuses a save over another tab's, and pages through an index", async () => {
	const factory = new FakeIndexedDB();
	const db = await CatalogDatabase.open(asIndexedDB(factory), undefined, asKeyRange);
	assert.equal(await db.load(), null, 'nothing saved yet');
	const catalog = shelf();
	const records = recordsOf(catalog);
	const first = CatalogRecords.changes(new Map(), records);
	assert.equal((await db.save(first, null)).revision, 1);
	await assert.rejects(db.save(first, null), CatalogConflict, 'another tab saved first');
	catalog.books[3].title = 'A Quieter Harbor';
	const second = CatalogRecords.changes(first.snapshot, recordsOf(catalog));
	assert.deepEqual(Object.keys(second.put), ['books'], 'credits are worked out by the save');
	assert.deepEqual(
		second.put.books!.map((b: any) => b.title),
		['A Quieter Harbor'],
	);
	assert.equal((await db.save(second, 1)).revision, 2);
	const loaded = await db.load();
	assert.equal(loaded!.revision, 2);
	assert.deepEqual(withoutIds(CatalogRecords.toCatalog(loaded!.records)), withoutIds(catalog));

	// a page of books A-Z, the next page after its last row, one series in reading order, a narrator's titles
	const ask = (req: any) =>
		new Promise<any>((resolve, reject) => {
			req.onsuccess = () => resolve(req.result);
			req.onerror = () => reject(req.error);
		});
	const tx = db.db.transaction(['books', 'credits'], 'readonly');
	const byTitle = tx.objectStore('books').index('byTitle');
	const page = await ask(byTitle.getAll(null, 2));
	assert.deepEqual(
		page.map((b: any) => b.title),
		['The Glass Orchard', 'Orchard Cycle, Books 1-2'],
	);
	const last = page[page.length - 1];
	assert.deepEqual(
		(await ask(byTitle.getAll(FakeKeyRange.lowerBound([last.sortTitle, last.id], true), 2))).map(
			(b: any) => b.title,
		),
		['Orchard Frost', 'A Quieter Harbor'],
	);
	assert.equal(await ask(byTitle.count()), 4);
	const series = records.series[0].id;
	assert.deepEqual(
		(
			await ask(
				tx
					.objectStore('books')
					.index('bySeries')
					.getAll(FakeKeyRange.bound([series], [series, []])),
			)
		).map((b: any) => b.number),
		['1', '2', '1-2'],
	);
	const narrator = records.contributors.find(c => c.kind === 'narrator' && c.name === 'Mira Tallis')!.id;
	assert.deepEqual(
		(
			await ask(
				tx
					.objectStore('credits')
					.index('byTitle')
					.getAll(FakeKeyRange.bound([narrator], [narrator, []])),
			)
		).map((c: any) => c.bookId),
		['id-4'],
	);
	assert.deepEqual(
		(await ask(tx.objectStore('books').index('words').getAll(FakeKeyRange.bound('orch', 'orch\uffff'))))
			.map((b: any) => b.title)
			.sort(),
		['Orchard Cycle, Books 1-2', 'Orchard Frost', 'The Glass Orchard'],
	);

	// the same through a reader: one transaction, keyset pages, prefixes, distinct keys
	factory.resetReads();
	const read = await db.read(async (r: any) => {
		const first = await r.page('books', 'byTitle', null, 2);
		const next = await r.page('books', 'byTitle', [first[1].sortTitle, first[1].id], 2);
		const inSeries = await r.under('books', 'bySeries', [series]);
		const genres = await r.keys('books', 'genres');
		const byKey = await r.get('books', [inSeries[0].id, 'no-such-id', inSeries[0].id]);
		return {first, next, inSeries, genres, byKey, count: await r.count('books')};
	});
	assert.equal(read.revision, 2);
	assert.deepEqual(
		read.result.first.map((b: any) => b.title),
		['The Glass Orchard', 'Orchard Cycle, Books 1-2'],
	);
	assert.deepEqual(
		read.result.next.map((b: any) => b.title),
		['Orchard Frost', 'A Quieter Harbor'],
	);
	assert.deepEqual(
		read.result.inSeries.map((b: any) => b.number),
		['1', '2', '1-2'],
	);
	assert.deepEqual(read.result.genres, [...new Set(records.books.flatMap((b: any) => b.genres))].sort());
	assert.deepEqual(
		read.result.byKey.map((b: any) => b.id),
		[read.result.inSeries[0].id],
	);
	assert.equal(read.result.count, 4);
	assert.equal(factory.reads('books'), 2 + 2 + 3 + 1, 'distinct keys and counts read no records');

	// set aside: the catalog is emptied, what was stored is kept under meta
	assert.equal(await db.setAside(loaded!.records), 3);
	assert.deepEqual(factory.records('books'), []);
	assert.equal(factory.records('meta').find(m => m.key === 'unreadable').value.books.length, 4);
});

test('a save takes in what another tab saved, unless both changed the same entry', () => {
	const base = recordsOf(shelf());
	const saved = CatalogRecords.snapshot(base);
	const mine = CatalogRecords.toCatalog(base),
		theirs = CatalogRecords.toCatalog(base);
	// here: a book added to the series, by an author new to the catalog, and an exclusion
	mine.books.push(Book.fromJSON({t: 'Orchard Thaw', a: ['Lio Marsh'], s: 'Orchard Cycle', sn: '3'}));
	mine.addExclusions(['Mine | Me']);
	// there: the series info and another book changed, a book removed, the same new author added
	theirs.seriesInfo('Orchard Cycle')!.total = 4;
	theirs.books[1].read = ['2026-01-01'];
	theirs.books.splice(3, 1);
	theirs.books.push(Book.fromJSON({t: 'Lio Alone', a: ['Lio Marsh']}));
	const their = recordsOf(theirs, () => `there-${Math.random()}`);
	const {records, conflicts} = CatalogRecords.merge(
		saved,
		recordsOf(mine, () => `here-${Math.random()}`),
		their,
	);
	assert.deepEqual(conflicts, []);
	const merged = CatalogRecords.toCatalog(records);
	assert.deepEqual(
		merged.books.map(b => b.title),
		['The Glass Orchard', 'Orchard Frost', 'Orchard Cycle, Books 1-2', 'Orchard Thaw', 'Lio Alone'],
	);
	assert.deepEqual(merged.books[1].read, ['2026-01-01']);
	assert.equal(merged.seriesInfo('Orchard Cycle')!.total, 4);
	assert.deepEqual(merged.exclusions.entries.slice(-1), ['Mine | Me']);
	// the author both tabs added is one again once saved
	const again = recordsOf(merged);
	assert.equal(again.contributors.filter(c => c.name === 'Lio Marsh').length, 1);
	assert.deepEqual(
		merged.books.slice(3).map(b => b.authors),
		[['Lio Marsh'], ['Lio Marsh']],
	);

	// the same book changed on both sides, or changed here and removed there
	const here = CatalogRecords.toCatalog(base),
		there = CatalogRecords.toCatalog(base);
	here.books[0].title = 'Glass Orchard';
	there.books[0].title = 'The Glass Orchard (Revised)';
	here.books[3].genres = ['Sea'];
	there.books.splice(3, 1);
	here.seriesInfo('Orchard Cycle')!.total = 5;
	there.seriesInfo('Orchard Cycle')!.total = 5; // alike: no conflict
	assert.deepEqual(CatalogRecords.merge(saved, recordsOf(here), recordsOf(there)).conflicts, [
		'"Glass Orchard"',
		'"A Quiet Harbor"',
	]);
});

test('records: external ids are kept by catalog and indexed; records from before them are read and saved again', async () => {
	const catalog = Backup.toCatalog({
		books: [
			{
				t: 'Tidewater',
				a: ['Ann Vale'],
				s: 'Gull Isle',
				sn: '1',
				ext: {hardcover: '77'},
				e: [{ext: {'audible.com': 'B0TIDEWAT1', goodreads: '4242'}}],
			},
		],
		seriesInfo: {'Gull Isle': {total: 3, ext: {goodreads: '90001'}}},
		authors: {
			'Ann Vale': {ext: {'audible.com': 'B0ANNVALE1', hardcover: 'ann-vale'}, links: ['https://example.org/ann']},
		},
	});
	const records = recordsOf(catalog);
	assert.deepEqual(records.books[0].externalKeys, ['hardcover 77']);
	assert.deepEqual(records.books[0].external, {hardcover: '77'});
	assert.deepEqual(records.editions[0].external, {'audible.com': 'B0TIDEWAT1', goodreads: '4242'});
	assert.deepEqual(records.series[0].externalKeys, ['goodreads 90001']);
	const ann = records.contributors.find(c => c.name === 'Ann Vale')!;
	assert.deepEqual(
		[ann.external, ann.links, ann.externalKeys],
		[
			{'audible.com': 'B0ANNVALE1', hardcover: 'ann-vale'},
			['https://example.org/ann'],
			['audible.com B0ANNVALE1', 'hardcover ann-vale'],
		],
	);
	assert.equal(CatalogRecords.outdated(records), false);
	assert.deepEqual(withoutIds(CatalogRecords.toCatalog(records)), withoutIds(catalog));

	// a database from before (version 1): ids under keys of their own, and the books' hardcoverId index
	const factory = new FakeIndexedDB();
	await new Promise<void>((resolve, reject) => {
		const req = factory.open('audiobook-catalog', 1);
		req.onupgradeneeded = () => {
			const db = req.result;
			for (const store of CatalogRecords.STORE_NAMES)
				db.createObjectStore(store, {keyPath: CatalogRecords.STORES[store].keyPath});
			db.createObjectStore('meta', {keyPath: 'key'});
			req.transaction.objectStore('books').createIndex('hardcoverId', 'hardcoverId');
		};
		req.onsuccess = () => {
			const db = req.result,
				tx = db.transaction([...CatalogRecords.STORE_NAMES, 'meta'], 'readwrite');
			// records in the shape they had then
			const old: any = structuredClone(records);
			delete old.books[0].external;
			delete old.books[0].externalKeys;
			old.books[0].hardcoverId = '77';
			delete old.editions[0].external;
			Object.assign(old.editions[0], {asins: {'audible.com': 'B0TIDEWAT1'}, goodreadsId: '4242'});
			const oldAnn = old.contributors.find((c: any) => c.name === 'Ann Vale')!;
			delete oldAnn.external;
			delete oldAnn.links;
			delete oldAnn.externalKeys;
			Object.assign(oldAnn, {
				audible: 'https://www.audible.com/author/Ann-Vale/B0ANNVALE1',
				hardcover: 'https://hardcover.app/authors/ann-vale',
			});
			for (const store of CatalogRecords.STORE_NAMES)
				for (const rec of old[store]) tx.objectStore(store).put(rec);
			tx.objectStore('meta').put({key: 'revision', value: 1});
			tx.oncomplete = () => {
				db.close();
				resolve();
			};
		};
		req.onerror = () => reject(req.error);
	});
	const db = await CatalogDatabase.open(asIndexedDB(factory), undefined, asKeyRange);
	const books = db.db.transaction('books', 'readonly').objectStore('books');
	assert.ok(
		books.indexNames.contains('externalKeys') && !books.indexNames.contains('hardcoverId'),
		'the indexes are brought up to date',
	);
	const loaded = await db.load();
	assert.equal(CatalogRecords.outdated(loaded!.records), true);
	const back = CatalogRecords.toCatalog(loaded!.records);
	assert.deepEqual(json(back.books[0]).ext, {hardcover: '77'});
	assert.deepEqual(json(back.books[0]).e[0].ext, {'audible.com': 'B0TIDEWAT1', goodreads: '4242'});
	assert.deepEqual(json(back.infoByName('authors').get('Ann Vale')), {
		ext: {'audible.com': 'B0ANNVALE1', hardcover: 'ann-vale'},
	});
});

test('backups carry the ids: Restore keeps them, and Merge finds a book by its id first', () => {
	const catalog = shelf();
	recordsOf(catalog);
	const backup = JSON.parse(JSON.stringify(catalog));
	assert.equal(backup.books[0].uid, 'id-1');
	assert.equal(backup.books[0].e[0].uid, 'id-5');
	assert.deepEqual(backup.ids.series, {'Orchard Cycle': catalog.nameIds.series.get('Orchard Cycle')});
	assert.deepEqual(Check.validate(backup.books, backup.seriesInfo).errors, [], 'the Check knows the ids');
	const restored = Backup.toCatalog(backup);
	assert.deepEqual(
		restored.books.map(b => b.id),
		['id-1', 'id-2', 'id-3', 'id-4'],
	);
	assert.deepEqual([...restored.nameIds.authors], [...catalog.nameIds.authors]);
	// retitled on the other device: still the same book
	backup.books[3].t = 'Harbor Lights';
	const m = Backup.read(backup).mergeInto(catalog, 'backup');
	assert.equal(m.added.length, 0);
	assert.deepEqual(m.books.map((b: any) => [b.id, b.title]).at(3), ['id-4', 'Harbor Lights']);
	assert.throws(() => Backup.read({books: [], ids: {series: {X: 5}}}), /ids.series must map names to ids/);
});

// ------------------------------------------------------------------ comparing with another source
const COMPARED = () =>
	new Catalog({
		books: Bs([
			{
				t: 'Salt Road',
				a: ['Ann Vale'],
				s: 'Gull Isle',
				sn: '1',
				r: ['2020'],
				e: [{ext: {'audible.com': 'B1'}, n: ['Hollis Marr'], len: 600}],
			},
			{t: 'Paper Fen', a: ['Ann Vale']},
			{t: 'Only Mine', a: ['Bo Reed']},
		]),
	});
const INCOMING = () =>
	Bs([
		{
			t: 'Salt Road',
			a: ['Ann Vale'],
			s: 'Gull Isle Series',
			sn: '1',
			r: ['2023-01-05'],
			e: [{ext: {'audible.com': 'B1'}, n: ['Hollis Marr', 'Ida Quell'], p: ['Kestrel Row Audio'], len: 601}],
		},
		{t: 'Paper Fen', a: ['Ann Vale']},
		{t: 'Lantern Hours', a: ['R. T. Hale']},
	]);

test('a comparison shows what is new, what an import fills in, and what differs, changing nothing', () => {
	const catalog = COMPARED();
	const before = JSON.stringify(catalog);
	const {books, onlyHere, merged} = Comparison.compare(catalog, INCOMING());
	assert.equal(JSON.stringify(catalog), before);
	assert.deepEqual(
		books.map(b => [b.at, b.kind]),
		[
			[0, 'gains'],
			[1, 'same'],
			[2, 'new'],
		],
	);
	assert.deepEqual(
		[books[0].gains.map(en), books[0].editionGains.map(en)],
		[[], ['publisher']],
		'a value this catalog lacks is filled in',
	);
	// the series is spelled another way, the length one minute off (rounding): neither differs
	assert.deepEqual(
		books[0].differences.map(d => [d.key, d.label, d.here, d.there]),
		[
			['0:r', 'Dates listened', '2020', '2023-01-05'],
			['0:n:0', 'Narrators', 'Hollis Marr', 'Hollis Marr, Ida Quell'],
		],
	);
	assert.deepEqual(json(books[2].added), [{t: 'Lantern Hours', a: ['R. T. Hale']}]);
	assert.deepEqual(
		onlyHere.map((b: any) => b.title),
		['Only Mine'],
	);
	assert.equal(merged.books.length, 4, 'the copy has everything imported');
	// a series this catalog lacks is a difference, in the spelling in use, as an import does not add it
	const plain = new Catalog({
		books: Bs([
			{t: 'Tidewater', a: ['Ann Vale']},
			{t: 'Beacons', a: ['Ann Vale'], s: 'Gull Isle', sn: '2'},
		]),
	});
	const [tide] = Comparison.compare(
		plain,
		Bs([{t: 'Tidewater', a: ['Ann Vale'], s: 'Gull Isle Series', sn: '1'}]),
	).books;
	assert.deepEqual(
		tide.differences.map(d => [d.field, d.here, d.value]),
		[
			['s', '', 'Gull Isle'],
			['sn', '', '1'],
		],
	);
	// a source that keeps every read (Hardcover) adds the dates on importing, so they are no difference
	assert.deepEqual(
		Comparison.compare(catalog, INCOMING(), {allDates: true}).books[0].differences.map(d => d.key),
		['0:n:0'],
	);
});

test('applying a comparison imports only the books picked, and replaces only the values picked', () => {
	const catalog = COMPARED();
	const incoming = INCOMING();
	const {report, patched} = Comparison.apply(catalog, incoming, {
		take: new Set([2]),
		patch: new Set(['0:n:0', '9:t']),
	});
	assert.equal(patched, 1);
	assert.deepEqual(
		report.added.map(b => b.title),
		['Lantern Hours'],
	);
	assert.deepEqual(
		json(catalog.books[0]),
		{
			t: 'Salt Road',
			a: ['Ann Vale'],
			s: 'Gull Isle',
			sn: '1',
			r: ['2020'],
			e: [{ext: {'audible.com': 'B1'}, n: ['Hollis Marr', 'Ida Quell'], len: 600}],
		},
		'not imported: no publisher, its date listened kept',
	);
	assert.deepEqual(
		catalog.books.map(b => b.title),
		['Salt Road', 'Paper Fen', 'Only Mine', 'Lantern Hours'],
	);

	// a book whose edition is not picked gains its dates listened and ids, but not what its edition has
	const dated = new Catalog({books: Bs([{t: 'Salt Road', a: ['Ann Vale'], e: [{ext: {'audible.com': 'B1'}}]}])});
	const goodreads = Bs([
		{
			t: 'Salt Road',
			a: ['Ann Vale'],
			r: ['2023-01-05'],
			ext: {goodreads: '77'},
			e: [{ext: {goodreads: '4242'}, isbn: '9780306406157', p: ['Gull Audio']}],
		},
	]);
	const [gr] = Comparison.compare(dated, goodreads).books;
	assert.deepEqual(
		[gr.gains.map(en), gr.editionGains.map(en)],
		[['listened 2023-01-05', 'Goodreads id'], ['Goodreads id, ISBN, publisher']],
	);
	Comparison.apply(dated, goodreads, {take: new Set([0]), editions: new Set(), patch: new Set()});
	assert.deepEqual(json(dated.books), [
		{t: 'Salt Road', a: ['Ann Vale'], r: ['2023-01-05'], ext: {goodreads: '77'}, e: [{ext: {'audible.com': 'B1'}}]},
	]);

	// a difference that is gone by the time it is applied is left alone
	const again = Comparison.apply(catalog, incoming, {take: new Set(), patch: new Set(['0:n:0'])});
	assert.equal(again.patched, 0);

	// a box set's edition is one edition: each copy of it gets the value picked
	const sets = new Catalog({
		books: Bs([
			{
				t: 'Gull Isle, Book 1',
				a: ['Ann Vale'],
				s: 'Gull Isle',
				sn: '1',
				e: [{ext: {'audible.com': 'BSET'}, p: ['Old Press']}],
			},
			{
				t: 'Gull Isle, Book 2',
				a: ['Ann Vale'],
				s: 'Gull Isle',
				sn: '2',
				e: [{ext: {'audible.com': 'BSET'}, p: ['Old Press']}],
			},
		]),
	});
	const from = Bs([
		{t: 'Gull Isle, Book 1', a: ['Ann Vale'], e: [{ext: {'audible.com': 'BSET'}, p: ['Kestrel Row Audio']}]},
	]);
	assert.deepEqual(
		Comparison.compare(sets, from).books[0].differences.map(d => d.key),
		['0:p:0'],
	);
	Comparison.apply(sets, from, {take: new Set(), patch: new Set(['0:p:0'])});
	assert.deepEqual(
		sets.books.map(b => b.editions[0].publishers[0]),
		['Kestrel Row Audio', 'Kestrel Row Audio'],
	);
});

test("picking another catalog's name for a series renames the series, on all its books, keeping its id and info", () => {
	const series = () => {
		const catalog = Backup.toCatalog({
			books: [
				{t: 'Salt Road', a: ['Ann Vale'], s: 'Gull Isles', sn: '1', e: [{ext: {'audible.com': 'B1'}}]},
				{t: 'Paper Fen', a: ['Ann Vale'], s: 'Gull Isles', sn: '2', e: [{ext: {'audible.com': 'B2'}}]},
				{t: 'Tide Mark', a: ['Ann Vale'], s: 'Gull Isles', sn: '3'},
			],
			seriesInfo: {'Gull Isles': {total: 4, status: 'ongoing', note: 'Read in order.'}},
		});
		return catalog;
	};
	// only one of its books is on the other catalog's shelf, by the series' other name
	const shelf = Bs([
		{t: 'Salt Road', a: ['Ann Vale'], s: 'The Gull Isle Saga', sn: '1', e: [{ext: {'audible.com': 'B1'}}]},
		{t: 'Gull Song', a: ['Ann Vale'], s: 'The Gull Isle Saga', sn: '4', e: [{ext: {'audible.com': 'B4'}}]},
	]);
	const catalog = series();
	const id = catalog.nameIds.series.get('Gull Isles');
	const [d] = Comparison.compare(catalog, shelf).books[0].differences;
	assert.deepEqual([d.key, d.here, d.there], ['0:s', 'Gull Isles', 'The Gull Isle Saga']);
	assert.deepEqual(
		[...Comparison.seriesRenames(catalog, Comparison.compare(catalog, shelf).books)],
		[['Gull Isles', 'The Gull Isle Saga']],
	);
	const {patched, renamed} = Comparison.apply(catalog, shelf, {take: new Set([1]), patch: new Set(['0:s'])});
	assert.equal(patched, 1);
	assert.deepEqual(renamed, [{from: 'Gull Isles', to: 'The Gull Isle Saga'}]);
	assert.deepEqual(
		catalog.books.map(b => [b.title, b.series]),
		[
			['Salt Road', 'The Gull Isle Saga'],
			['Paper Fen', 'The Gull Isle Saga'],
			['Tide Mark', 'The Gull Isle Saga'],
			['Gull Song', 'The Gull Isle Saga'],
		],
		'the book added from there is in it too',
	);
	assert.deepEqual([...catalog.namesOf('series')], ['The Gull Isle Saga']);
	assert.equal(catalog.nameIds.series.get('The Gull Isle Saga'), id);
	assert.deepEqual(json(catalog.series.get(id as string)), {
		total: 4,
		status: 'ongoing',
		note: 'Read in order.',
	});

	// with several catalogs, as they agree
	const multi = series();
	const multiId = multi.nameIds.series.get('Gull Isles');
	const sources = [shelf, shelf.slice(0, 1)].map((incoming, i) => ({
		label: `Catalog ${i}`,
		result: comparisonOf(incoming, Comparison.compare(multi, incoming)),
	}));
	const result = MultiComparison.compare(multi, sources);
	const picks = MultiComparison.noPicks();
	picks.values.set('0:s', 0);
	assert.deepEqual(
		MultiComparison.apply(
			multi,
			sources.map(s => s.result),
			result,
			picks,
		).renamed,
		[{from: 'Gull Isles', to: 'The Gull Isle Saga'}],
	);
	assert.deepEqual(
		multi.books.map(b => b.series),
		['The Gull Isle Saga', 'The Gull Isle Saga', 'The Gull Isle Saga'],
	);
	assert.equal(multi.nameIds.series.get('The Gull Isle Saga'), multiId);

	// a series whose books are in two series there, or whose name there is another series here: only the book moves
	const split = series();
	const two = [
		...shelf,
		...Bs([{t: 'Paper Fen', a: ['Ann Vale'], s: 'Fen Tales', sn: '1', e: [{ext: {'audible.com': 'B2'}}]}]),
	];
	assert.equal(Comparison.seriesRenames(split, Comparison.compare(split, two).books).size, 0);
	assert.deepEqual(Comparison.apply(split, two, {take: new Set(), patch: new Set(['0:s'])}).renamed, []);
	assert.deepEqual(
		split.books.map(b => b.series),
		['The Gull Isle Saga', 'Gull Isles', 'Gull Isles'],
	);
	const taken = series();
	taken.books.push(B({t: 'Far Shore', a: ['Ann Vale'], s: 'The Gull Isle Saga', sn: '9'}));
	assert.equal(Comparison.seriesRenames(taken, Comparison.compare(taken, shelf).books).size, 0);
});

test("the Edit series page's review: each book's values and entries from a catalog, its excluded editions left out, and what it can take", () => {
	const catalog = new Catalog({
		books: Bs([
			{
				t: 'Salt Road',
				a: ['Ann Vale'],
				s: 'Gull Isle',
				sn: '1',
				e: [{ext: {'audible.com': 'B0SALTRD01'}, n: ['Hollis Marr'], len: 600}],
			},
			{t: 'Paper Fen', a: ['Ann Vale'], s: 'Gull Isle', sn: '2'},
		]),
	});
	catalog.assignIds();
	catalog.addExclusions(['Edition B0KEPTOUT1']);
	const incoming = Bs([
		{
			t: 'Salt Road',
			a: ['Ann Vale'],
			s: 'Gull Isle',
			sn: '1',
			ext: {hardcover: '77'},
			e: [
				{ext: {'audible.com': 'B0SALTRD01'}, p: ['Kestrel Row Audio'], len: 540},
				{ext: {'audible.com': 'B0KEPTOUT1'}, p: ['Kept Out Audio']},
			],
		},
		{t: 'Gull Song', a: ['Ann Vale'], s: 'Gull Isle', sn: '3'},
	]);
	const result = {
		incoming,
		comparison: Comparison.compare(catalog, incoming),
		notAudio: [],
		// Gull Song is a new book already; Wren Deep only listed in the series there
		missing: [
			{title: 'Gull Song', number: '3'},
			{title: 'Wren Deep', number: '4', url: 'https://hardcover.app/books/wren-deep', id: 'wren-deep'},
			{title: 'Wren Deep', number: '04'},
		],
		infoIds: [],
		opts: {},
	} as unknown as ShelfComparison;
	const [salt, fen] = catalog.books;
	const before = JSON.stringify(catalog);
	const review = BookReview.compare(
		catalog,
		[{label: 'Hardcover', catalog: 'hardcover', result}],
		[salt.id!, fen.id!],
	);
	assert.equal(JSON.stringify(catalog), before, 'reviewing changes nothing');
	const one = review.books.get(salt.id!);
	// the excluded edition's publisher is no choice
	assert.deepEqual(
		one!.fields.map((f: any) => [f.field, f.edition, f.choices.map((c: any) => [c.text, c.labels])]),
		[
			['p', salt.editions[0].id, [['Kestrel Row Audio', ['Hardcover']]]],
			['len', salt.editions[0].id, [['9h', ['Hardcover']]]],
		],
	);
	assert.deepEqual(
		one!.entries.map((e: any) => [
			e.url,
			e.gains.map(en),
			e.edition.map(en),
			e.excluded.map((ed: any) => ed.ids('asin')),
		]),
		[['https://hardcover.app/id/book/77', ['Hardcover id'], ['publisher'], [['B0KEPTOUT1']]]],
	);
	assert.deepEqual(review.books.get(fen.id!)!.notFound, [0]);
	assert.deepEqual(
		review.fresh.map(f => f.from.map((x: any) => [x.source, x.at])),
		[[[0, 1]]],
	);
	assert.deepEqual(
		review.missing,
		[{title: 'Wren Deep', number: '4', from: [{source: 0, at: 1, url: 'https://hardcover.app/books/wren-deep'}]}],
		'each once, and not the new books',
	);

	// taking the catalog's book in: its id and edition details, not the excluded edition; another book is no match
	const taken = BookReview.take(salt, incoming[0], catalog.exclusions, {}, true);
	assert.equal(taken!.idOn('hardcover'), '77');
	assert.deepEqual(
		taken!.editions.map((ed: any) => [ed.ids('asin'), ed.publishers, ed.minutes]),
		[[['B0SALTRD01'], ['Kestrel Row Audio'], 600]],
	);
	assert.equal(JSON.stringify(catalog), before, 'taking works on a copy');
	assert.equal(BookReview.take(fen, incoming[0], catalog.exclusions, {}, true), null);
	assert.equal(BookReview.urlOf(incoming[1], 'hardcover'), null);
});

test('several catalogs side by side: each value once with the catalogs that have it, each new book once, nothing picked', () => {
	const catalog = COMPARED();
	const other = Bs([
		{
			t: 'Salt Road',
			a: ['Ann Vale'],
			s: 'Gull Isle',
			sn: '1',
			e: [
				{
					ext: {'audible.com': 'B1'},
					n: ['Hollis Marr', 'Ida Quell'],
					p: ['Gullwing Audio'],
					d: '2019-05-05',
					len: 540,
				},
			],
		},
		{t: 'Lantern Hours', a: ['R. T. Hale']},
		{t: 'Gull Song', a: ['Ann Vale']},
	]);
	const source = (label: string, incoming: any) => ({
		label,
		incoming,
		result: comparisonOf(incoming, Comparison.compare(catalog, incoming)),
	});
	const sources = [source('One', INCOMING()), source('Two', other)];
	const before = JSON.stringify(catalog);
	const result = MultiComparison.compare(catalog, sources);
	assert.equal(JSON.stringify(catalog), before, 'comparing changes nothing');
	assert.deepEqual(
		result.differing.map(b => [
			b.book.title,
			b.fields.map((f: any) => [
				f.id,
				f.here,
				f.choices.map((c: any) => [c.text, c.from.map((x: any) => x.source)]),
			]),
		]),
		[
			[
				'Salt Road',
				[
					['0:r', '2020', [['2023-01-05', [0]]]],
					// both have the same narrators: one choice
					['0:n:0', 'Hollis Marr', [['Hollis Marr, Ida Quell', [0, 1]]]],
					// a value this catalog lacks, where the catalogs differ
					[
						'0:p:0',
						'',
						[
							['Kestrel Row Audio', [0]],
							['Gullwing Audio', [1]],
						],
					],
					['0:d:0', '', [['2019-05-05', [1]]]],
					['0:len:0', '10h', [['9h', [1]]]],
				],
			],
		],
	);
	// Lantern Hours is new in both: listed once
	assert.deepEqual(
		result.fresh.map(b => b.from.map((f: any) => [f.source, f.at, f.line])),
		[
			[
				[0, 2, 'Lantern Hours — R. T. Hale'],
				[1, 1, 'Lantern Hours — R. T. Hale'],
			],
			[[1, 2, 'Gull Song — Ann Vale']],
		],
	);
	assert.deepEqual(
		result.gains.map((g: any) => [g.source, g.at, g.gains.map(en), g.edition.map(en)]),
		[
			[0, 0, [], ['publisher']],
			[1, 0, [], ['publisher, release date']],
		],
	);

	// nothing picked changes nothing
	const picks = MultiComparison.noPicks();
	assert.equal(MultiComparison.pickedCount(picks), 0);
	const untouched = catalog.clone();
	MultiComparison.apply(
		untouched,
		sources.map(s => s.result),
		result,
		picks,
	);
	assert.equal(JSON.stringify(untouched), before);

	// each value from the catalog picked, a new book from the second
	picks.values.set('0:p:0', 1);
	picks.values.set('0:len:0', 0);
	picks.fresh.set(0, 1);
	assert.equal(MultiComparison.pickedCount(picks), 3);
	const {reports, patched} = MultiComparison.apply(
		catalog,
		sources.map(s => s.result),
		result,
		picks,
	);
	assert.equal(patched, 2);
	assert.deepEqual(
		reports.map((r: any) => r.added.map((b: any) => b.title)),
		[[], ['Lantern Hours']],
	);
	assert.deepEqual(
		catalog.books.map(b => [
			b.title,
			b.read,
			b.editions.map((e: any) => [e.narrators, e.publishers, e.released, e.minutes]),
		]),
		[
			['Salt Road', ['2020'], [[['Hollis Marr'], ['Gullwing Audio'], undefined, 540]]],
			['Paper Fen', [], []],
			['Only Mine', [], []],
			['Lantern Hours', [], []],
		],
	);
});

test('a merge reports what became of each incoming book', () => {
	const books = Bs([{t: 'Salt Road', a: ['Ann Vale'], e: [{ext: {'audible.com': 'B1'}}]}]);
	const report = new Merger(books, Exclusions.parse('Gone | Ann Vale')).merge(
		Bs([
			{t: 'Salt Road', a: ['Ann Vale'], e: [{ext: {'audible.com': 'B1'}}]},
			{t: 'New One', a: ['Ann Vale']},
			{t: 'Gone', a: ['Ann Vale']},
			{
				t: 'Gull Isle (books 1-2)',
				a: ['Ann Vale'],
				s: 'Gull Isle',
				sn: '1-2',
				e: [{ext: {'audible.com': 'BSET'}}],
			},
		]),
	);
	assert.deepEqual(
		report.matches.map(m => [
			m.incoming.title,
			m.books.map((b: any) => b.title),
			m.added.map((b: any) => b.title),
			m.excluded,
			m.boxSet,
		]),
		[
			['Salt Road', ['Salt Road'], [], false, false],
			['New One', [], ['New One'], false, false],
			['Gone', [], [], true, false],
			[
				'Gull Isle (books 1-2)',
				[],
				['Gull Isle, Book 1', 'Gull Isle, Book 2', 'Gull Isle (books 1-2)'],
				false,
				true,
			],
		],
	);
});

test('comparing with Hardcover only reads it, and plans what putting your books there would do', async () => {
	const hc = fakeHardcover(hardcoverState());
	const sync = new HardcoverSync(new HardcoverClient(hc.fetch, 'tok-123', async () => {}));
	const catalog = new Catalog({
		books: Bs([
			{t: 'Lantern Hours', a: ['R. T. Hale'], r: ['2024-05-01'], e: [{ext: {'audible.com': 'B0LANTERN1'}}]},
		]),
	});
	const before = JSON.stringify(catalog);
	const steps: any[] = [];
	const result = await sync.compare(catalog, (text: Phrase) => void steps.push(en(text)));
	assert.equal(JSON.stringify(catalog), before);
	assert.ok(!hc.sent.some(s => s.query.startsWith('mutation')));
	assert.ok(steps.includes('Reading your Hardcover shelves'));
	assert.deepEqual(
		result.comparison.books.map(b => [b.theirs.title, b.kind]),
		[
			['Tidewater', 'new'],
			['The Paper Fen', 'notAdded'],
		],
	);
	assert.deepEqual(
		result.idsFound.map(b => [b.title, b.idOn('hardcover')]),
		[['Lantern Hours', '80']],
	);
	assert.deepEqual(
		result.plan.add.map(a => [a.book, a.edition, a.dates]),
		[[80, 801, ['2024-05-01']]],
	);
	assert.equal(result.otherShelves, 0);
});

test("comparing with Hardcover can be only a series' or an author's books, on both sides", async () => {
	assert.ok(Comparison.scope('series', 'gull isle series')(B({t: 'X', a: ['Ann Vale'], s: 'Gull Isle', sn: '1'})));
	assert.ok(!Comparison.scope('series', 'Gull Isle')(B({t: 'X', a: ['Ann Vale']})));
	assert.ok(Comparison.scope('author', 'ann vale')(B({t: 'X', a: ['Bo Reed', 'Ann Vale']})));
	const hc = fakeHardcover(hardcoverState());
	const sync = new HardcoverSync(new HardcoverClient(hc.fetch, 'tok-123', async () => {}));
	const catalog = new Catalog({
		books: Bs([
			{t: 'Lantern Hours', a: ['R. T. Hale'], r: ['2024-05-01'], e: [{ext: {'audible.com': 'B0LANTERN1'}}]},
			{t: 'Brine Tide', a: ['Ann Vale'], s: 'Gull Isle', sn: '2'},
		]),
	});
	const result = await sync.compare(catalog, () => {}, {kind: 'series', name: 'Gull Isle'});
	// only that part of your shelves is read from Hardcover
	assert.ok(!hc.sent.some(s => s.query.startsWith('query Shelf(')));
	assert.deepEqual(
		hc.sent
			.filter(s => s.query.startsWith('query ShelfBy'))
			.map(s => [s.query.match(/^query (\w+)/)![1], s.variables.ids || s.variables.books]),
		[['ShelfBySeries', [3102]]],
		'by the id of the series of that name',
	);
	assert.deepEqual(
		result.incoming.map(b => b.title),
		['Tidewater'],
		'The Paper Fen is in no series',
	);
	assert.deepEqual(
		result.comparison.books.map(b => [b.theirs.title, b.kind]),
		[['Tidewater', 'new']],
	);
	assert.deepEqual(result.plan.add, [], 'Lantern Hours is not in the series');
	assert.deepEqual(
		result.plan.unknown.map(b => b.title),
		['Brine Tide'],
	);
	assert.deepEqual(result.idsFound, []);

	// your books of an author are read by the Hardcover books they are, also where Hardcover has them by another name
	const sent = hc.sent.length;
	const byHale = await sync.compare(catalog, () => {}, {kind: 'author', name: 'R. T. Hale'});
	assert.deepEqual(
		hc.sent
			.slice(sent)
			.filter(s => s.query.startsWith('query ShelfBy'))
			.map(s => [s.query.match(/^query (\w+)/)![1], s.variables.ids || s.variables.books]),
		[
			['ShelfByAuthor', [4104]],
			['ShelfByBooks', [80]],
		],
	);

	// a series named another way there is found by your books of it, and by the Hardcover id its info has
	const state = hardcoverState();
	state.books[77].featured_book_series.series.name = 'Gull Isle Series';
	const other = fakeHardcover(state);
	const named = new Catalog({
		books: Bs([
			{t: 'Tidewater', a: ['Ann Vale'], s: 'Gull Isle', sn: '1', e: [{ext: {'audible.com': 'B0TIDEWAT1'}}]},
		]),
	});
	const parts = await new HardcoverSync(new HardcoverClient(other.fetch, 'tok-123', async () => {})).compare(
		named,
		() => {},
		{kind: 'series', name: 'Gull Isle', id: '3999'},
	);
	assert.deepEqual(other.sent.find(s => s.query.startsWith('query ShelfBySeries'))!.variables.ids, [3999, 3102]);
	assert.deepEqual(
		parts.comparison.books.map(b => [b.theirs.title, b.kind]),
		[['Tidewater', 'gains']],
	);
	assert.deepEqual(
		byHale.plan.add.map(a => a.book),
		[80],
	);
	assert.deepEqual(
		byHale.idsFound.map(b => b.title),
		['Lantern Hours'],
	);
});

test("a book's AudiobookDB cover is kept by its key on the edition, and looked for before any other", () => {
	const key = 'f4'.repeat(32),
		other = '5e'.repeat(32);
	assert.equal(
		AudiobookdbClient.coverKey([
			{
				id: 'Img000000001',
				url: `https://cdn.audiobookdb.org/${key}`,
				sourceUrl: `https://cdn.audiobookdb.org/${key}/source.jpg:book`,
			},
		]),
		key,
	);
	for (const none of [
		undefined,
		[],
		[{url: 'https://example.com/' + key}],
		[{url: 'https://cdn.audiobookdb.org/abc'}],
		['x'],
	])
		assert.equal(AudiobookdbClient.coverKey(none), null);
	const book = Book.fromJSON({
		t: 'The Glass Orchard',
		a: ['Wren Halloway'],
		e: [{ext: {'audible.com': 'B0GLASS001'}}, {ext: {audiobookdb: 'RlsGlass0001'}, img: {audiobookdb: key}}],
	});
	assert.deepEqual(Cover.addresses(book), [
		`https://cdn.audiobookdb.org/${key}/small.jpg`,
		'https://m.media-amazon.com/images/P/B0GLASS001.01.MZZZZZZZ.jpg',
	]);
	assert.equal(Cover.addresses(book, 'large')[0], `https://cdn.audiobookdb.org/${key}/large.jpg`);
	// stored as it was read, and checked
	assert.deepEqual(json(book).e[1], {ext: {audiobookdb: 'RlsGlass0001'}, img: {audiobookdb: key}});
	assert.deepEqual(Check.validate([json(book)], {}).errors, []);
	const bad = Book.fromJSON({
		t: 'T',
		a: ['A'],
		e: [
			{ext: {'audible.com': 'B1'}, img: {audiobookdb: 'https://cdn.audiobookdb.org/' + key}},
			{img: {audiobookdb: key}},
		],
	});
	assert.deepEqual(
		json(bad).e[0].img,
		{audiobookdb: 'https://cdn.audiobookdb.org/' + key},
		'kept aside for the Check',
	);
	assert.deepEqual(
		Check.validate([json(bad)], {}).errors.map((e: any) => e.replace(/^.*?edition/, 'edition')),
		["edition #1: 'img' must map a catalog (audiobookdb) to its cover's key", 'edition #2: is empty'],
	);
	// the edition's form keeps it without showing it; a cover alone is no edition
	assert.deepEqual(
		Edition.fromFields(book.editions[1].fields()).editions.map(e => e.toJSON()),
		[{ext: {audiobookdb: 'RlsGlass0001'}, img: {audiobookdb: key}}],
	);
	assert.deepEqual(Edition.fromFields({'img:audiobookdb': key}).editions, []);
	// filling in never replaces one
	const ed = Edition.fromJSON({ext: {audiobookdb: 'RlsGlass0001'}, img: {audiobookdb: key}});
	assert.deepEqual(
		ed.fillFrom(Edition.fromJSON({ext: {audiobookdb: 'RlsGlass0001'}, img: {audiobookdb: other}})),
		[],
	);
	assert.deepEqual(Edition.fromJSON({ext: {audiobookdb: 'RlsGlass0001'}}).fillFrom(ed), ['img']);
	// kept in this browser's records
	const catalog = Backup.toCatalog({books: [json(book)]});
	assert.deepEqual(CatalogRecords.toCatalog(recordsOf(catalog)).books[0].editions[1].covers, {audiobookdb: key});
});

test("AudiobookdbSync.addIds gives an edition with a release id that release's cover, else its book's, and its box set's copies too", () => {
	const books = audiobookdbState().books;
	const found = {
		asin: new Map(),
		books: new Map([
			['Tidewater001', books.Tidewater001],
			['LntrnHours01', books.LntrnHours01],
		]),
	};
	const mine = (ext: any) => ({ext: {audiobookdb: ext}});
	const list = Bs([
		book('Tidewater', 'Ann Vale', {
			...mine('Tidewater001'),
			...ed({ext: {'audible.com': 'B0TIDEWAT1', audiobookdb: 'RlsTidewatr1'}}),
		}),
		book('Tidewater too', 'Ann Vale', ed({ext: {'audible.com': 'B0TIDEWAT1'}})),
		book('Lantern Hours', 'R. T. Hale', {
			...mine('LntrnHours01'),
			...ed({ext: {audiobookdb: 'RlsLntrnHrs1'}}, {ext: {'audible.com': 'B0ELSEWHR1'}}),
		}),
	]);
	assert.deepEqual(
		AudiobookdbSync.addIds(list, found).map(b => b.title),
		['Tidewater', 'Lantern Hours'],
	);
	assert.deepEqual(
		json(list).map((b: any) => b.e.map((e: any) => e.img && e.img.audiobookdb)),
		[['d2'.repeat(32)], ['d2'.repeat(32)], ['a1'.repeat(32), undefined]],
	);
	assert.deepEqual(AudiobookdbSync.addIds(list, found), [], 'once it has one, nothing more');
});

test('AudiobookdbSync finds editions and books by index, not by reading every one for each (a large catalog)', () => {
	const n = 2000;
	const pad = (i: any) => String(i).padStart(6, '0');
	const asin = (i: any) => 'B0' + pad(i) + 'XX';
	const detail = (i: any) => ({
		id: 'Book' + pad(i) + 'XX',
		title: 'Tale ' + i,
		people: [{role: {name: 'Author'}, person: {name: 'Ann Vale'}}],
		releases: [
			{id: 'Rls' + pad(i) + 'XXX', external: [{itemId: asin(i), category: {url: 'https://www.audible.com'}}]},
		],
	});
	const list = Bs(
		Array.from({length: n}, (_, i) => book('Tale ' + i, 'Ann Vale', ed({ext: {'audible.com': asin(i)}}))),
	);
	const found = {
		asin: new Map(list.map((_: any, i: any) => [asin(i), {book: detail(i).id, release: detail(i).releases[0].id}])),
		books: new Map(list.map((_: any, i: any) => [detail(i).id, detail(i)])),
	};
	const sameAs = Edition.prototype.sameAs;
	let calls = 0;
	Edition.prototype.sameAs = function (other) {
		calls++;
		return sameAs.call(this, other);
	};
	try {
		assert.equal(AudiobookdbSync.addIds(list, found).length, n);
		assert.ok(calls < n, `sameAs was asked ${calls} times`);
	} finally {
		Edition.prototype.sameAs = sameAs;
	}
	assert.deepEqual(json(list[7]).e[0].ext, {'audible.com': asin(7), audiobookdb: detail(7).releases[0].id});
	const byId = AudiobookdbSync.byBookId(list);
	assert.deepEqual(
		byId.get(detail(7).id)!.map((b: any) => b.title),
		['Tale 7'],
	);
	assert.deepEqual(json(AudiobookdbSync.incoming(detail(7), byId)), json(AudiobookdbSync.incoming(detail(7), list)));
});

test("a book's cover is looked for by its ASINs first, then its Open Library edition and its ISBN", () => {
	const book = Book.fromJSON({
		t: 'The Glass Orchard',
		a: ['Wren Halloway'],
		e: [
			{
				ext: {'audible.co.uk': 'B0GLASS001', 'amazon.com': 'B0GLASS002', goodreads: '4242'},
				isbn: '9780000000002',
			},
			{ext: {'audible.com': 'B0GLASS003', openlibrary: 'OL123M'}, isbn: '9780000000002'},
			{ext: {'audible.co.jp': 'B0GLASS004', 'audible.com': 'not an asin'}},
		],
	});
	assert.deepEqual(Cover.addresses(book), [
		'https://m.media-amazon.com/images/P/B0GLASS001.01.MZZZZZZZ.jpg',
		'https://m.media-amazon.com/images/P/B0GLASS002.01.MZZZZZZZ.jpg',
		'https://m.media-amazon.com/images/P/B0GLASS003.01.MZZZZZZZ.jpg',
		'https://m.media-amazon.com/images/P/B0GLASS004.01.MZZZZZZZ.jpg',
		'https://covers.openlibrary.org/b/isbn/9780000000002-M.jpg?default=false',
		'https://covers.openlibrary.org/b/olid/OL123M-M.jpg?default=false',
	]);
	assert.equal(Cover.addresses(book, 'large')[0], 'https://m.media-amazon.com/images/P/B0GLASS001.01.LZZZZZZZ.jpg');
	assert.equal(
		Cover.addresses(book, 'large').at(-1),
		'https://covers.openlibrary.org/b/olid/OL123M-L.jpg?default=false',
	);
	// nothing to find it by
	assert.deepEqual(Cover.addresses(Book.fromJSON({t: 'Untold', a: ['Ann Vale'], e: [{ext: {goodreads: '9'}}]})), []);
	// Amazon's answer for an ASIN without an image is a 1×1 picture
	assert.equal(Cover.isCover(1, 1), false);
	assert.equal(Cover.isCover(160, 160), true);
});

test("a drawn cover: its palette by its series (so a series' books match), else by the book, its circle by its number", () => {
	// FNV-1a: the same text always gives the same number, here and in every browser
	assert.equal(Cover.hash(''), 0x811c9dc5);
	assert.equal(Cover.hash('a'), 0xe40c292c);
	assert.equal(Cover.hash('foobar'), 0xbf9cf968);
	const book = {id: 'b1', title: 'The Salt Road', author: 'Marisol Quenby', series: 'series-7', number: '1'};
	const drawn = Cover.drawn(book);
	const palette = Cover.palette('series-7');
	assert.deepEqual(drawn, {
		bg: palette.bg,
		fg: palette.fg,
		motif: palette.motif,
		x: 72,
		y: 30,
		number: '1',
		title: 'The Salt Road',
		author: 'Marisol Quenby',
	});
	assert.deepEqual(Cover.drawn(book), drawn, 'stable');
	assert.ok(Cover.PALETTES.includes(palette));
	assert.equal(palette, Cover.PALETTES[Cover.hash('series-7') % Cover.PALETTES.length]);
	// the series' other books share its palette; the circle moves with the number (mod 6), a range's by its first
	const others = ['2', '3', '7', '2-3', '2.5'].map(number => Cover.drawn({...book, id: 'b' + number, number}));
	assert.ok(others.every(d => d.bg === drawn.bg && d.fg === drawn.fg && d.motif === drawn.motif));
	assert.deepEqual(
		others.map(d => [d.x, d.y]),
		[
			[30, 62],
			[66, 70],
			[72, 30],
			[30, 62],
			[30, 62],
		],
	);
	assert.equal(others[3].number, '2-3', 'the number shown as it is');
	// a book in no series: by its own id, its circle by it too; no number, no author when it has none
	const standalone = Cover.drawn({id: 'lone-book', title: 'Untold'});
	assert.equal(standalone.bg, Cover.palette('lone-book').bg);
	assert.deepEqual(
		[standalone.x, standalone.y],
		Cover.POSITIONS[(Cover.hash('lone-book') >>> 8) % Cover.POSITIONS.length],
	);
	assert.deepEqual([standalone.number, standalone.author], ['', '']);
	// books spread over the palettes
	const used = new Set(Array.from({length: 200}, (_, i) => Cover.palette(`series-${i}`).name));
	assert.equal(used.size, Cover.PALETTES.length);
});

test("every drawn cover palette's type reads on its ground at 4.5:1 or more", () => {
	const luminance = (hex: string) => {
		const [r, g, b] = [1, 3, 5].map(i => {
			const c = parseInt(hex.slice(i, i + 2), 16) / 255;
			return c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4;
		});
		return 0.2126 * r + 0.7152 * g + 0.0722 * b;
	};
	const contrast = (a: string, b: string) => {
		const [hi, lo] = [luminance(a), luminance(b)].sort((x, y) => y - x);
		return (hi + 0.05) / (lo + 0.05);
	};
	assert.equal(Cover.PALETTES.length, 10);
	assert.deepEqual(
		Cover.PALETTES.map(p => p.name),
		['sea', 'ochre', 'copper', 'teal', 'coal', 'plum', 'moss', 'rose', 'cobalt', 'sand'],
	);
	for (const p of Cover.PALETTES) {
		assert.match(`${p.bg}${p.fg}${p.motif}`, /^(#[0-9a-f]{6}){3}$/, p.name);
		assert.ok(contrast(p.fg, p.bg) >= 4.5, `${p.name}: ${contrast(p.fg, p.bg).toFixed(2)}`);
		// the type over the circle and over the band along the foot reads too
		assert.ok(contrast(p.fg, p.motif) >= 3, `${p.name} on its circle`);
	}
});

test("a person's monogram: their initials, on a palette's ground picked by their name, in its type's color", () => {
	assert.equal(Cover.initials('Marisol Quenby'), 'MQ');
	assert.equal(Cover.initials('Ursula K. Le Guin'), 'UG', 'the first word and the last');
	assert.equal(Cover.initials('Gullwing Audio'), 'GA');
	assert.equal(Cover.initials('Tern & Pike Press'), 'TP', 'a word without a letter is passed over');
	assert.equal(Cover.initials('Odalys'), 'O');
	assert.equal(Cover.initials('jean-luc ashford'), 'JA');
	assert.equal(Cover.initials('Bram Teller Jr.'), 'BT', 'a suffix left out');
	assert.equal(Cover.initials('Bram Teller III'), 'BT');
	assert.equal(Cover.initials('Émile Zola'), 'ÉZ');
	assert.equal(Cover.initials('"Old" Ned'), 'ON');
	assert.equal(Cover.initials('7th Street Audio'), '7A');
	assert.equal(Cover.initials('   '), '?');
	const monogram = Cover.monogram('Priya Ostrander');
	assert.deepEqual(Cover.monogram('Priya Ostrander'), monogram, 'stable');
	const palette = Cover.palette('Priya Ostrander');
	assert.deepEqual(monogram, {initials: 'PO', bg: palette.bg, fg: palette.fg});
	// names spread over the palettes, each of which reads at 4.5:1 or more (the test above)
	const names = ['Ann Vale', 'Bo Reed', 'Cy Hale', 'Di Moss', 'Ed Lund', 'Fay Orr', 'Gus Pike', 'Hal Quinn'];
	assert.ok(new Set(names.map(n => Cover.monogram(n).bg)).size >= 4);
	for (const n of names)
		assert.ok(Cover.PALETTES.some(p => p.bg === Cover.monogram(n).bg && p.fg === Cover.monogram(n).fg));
});
test('series numbers as words read them: runs joined', () => {
	assert.equal(Series.numbersText([5]), '5');
	assert.equal(Series.numbersText([5, 7, 8, 9]), '5, 7–9');
	assert.equal(Series.numbersText([]), '');
});

test('dates in words: as much of a date as is kept, in the language asked for', () => {
	assert.equal(Text.dateInWords('2023-06-02', ['en-US']), 'June 2, 2023');
	assert.equal(Text.dateInWords('2023-06-02', ['en-GB']), '2 June 2023');
	assert.equal(Text.dateInWords('2023-06-02', ['en-US'], 'short'), 'Jun 2, 2023');
	assert.equal(Text.dateInWords('2024-02', ['en-US']), 'February 2024');
	assert.equal(Text.dateInWords('2024-02', ['sv-SE']), 'februari 2024');
	assert.equal(Text.dateInWords('2022', ['en-US']), '2022');
	assert.equal(Text.dateInWords('0099', ['en-US']), '99', 'a year below 100 is that year');
	// a language no browser has is passed over; what is no date is given back as it is
	assert.equal(Text.dateInWords('2024-02', ['not a language!', 'en-US']), 'February 2024');
	assert.equal(Text.dateInWords('someday', ['en-US']), 'someday');
	assert.equal(
		Text.listInWords(['2022', 'June 2, 2023', 'February 2024'], ['en-US']),
		'2022, June 2, 2023, and February 2024',
	);
	assert.equal(Text.listInWords(['a', 'b'], ['en-GB']), 'a and b');
	assert.equal(Text.listInWords(['a'], ['en-GB']), 'a');
});

test("a series' site, from before authors and publishers kept their own, goes to its one author or publisher, else its note", () => {
	const books = [
		{t: 'One', a: ['Ann Vale'], s: 'Solo', sn: '1', e: [{ext: {'audible.com': 'B1'}, p: ['Gull Audio']}]},
		{t: 'Two', a: ['Ann Vale'], s: 'Solo', sn: '2'},
		{t: 'Three', a: ['Bo Reed'], s: 'Has Site', sn: '1'},
		{t: 'Four', a: ['Cy Hale'], s: 'Pair', sn: '1', e: [{ext: {'audible.com': 'B4'}, p: ['Gull Audio']}]},
		{t: 'Five', a: ['Di Moss'], s: 'Pair', sn: '2', e: [{ext: {'audible.com': 'B5'}, p: ['Gull Audio']}]},
		{t: 'Six', a: ['Cy Hale'], s: 'Mixed', sn: '1', e: [{ext: {'audible.com': 'B6'}, p: ['Gull Audio']}]},
		{t: 'Seven', a: ['Di Moss'], s: 'Mixed', sn: '2', e: [{ext: {'audible.com': 'B7'}, p: ['Owl Audio']}]},
	];
	const backup = Backup.read({
		books,
		seriesInfo: {
			Solo: {url: ' https://example.com/ann '},
			'Has Site': {total: 2, status: 'ongoing', url: 'https://example.com/bo-series'},
			Pair: {total: 2, status: 'complete', url: 'https://example.com/gull'},
			Mixed: {total: 3, status: 'ongoing', note: 'book 3 is announced', url: 'https://example.com/mixed'},
			Bad: {note: 1, url: 'https://example.com/bad'},
		},
		authors: {'Bo Reed': {url: 'https://example.com/bo'}},
		publishers: {},
	});
	assert.deepEqual(
		json(Object.fromEntries(backup.series!)),
		{
			'Has Site': {total: 2, status: 'ongoing'},
			Pair: {total: 2, status: 'complete'},
			Mixed: {total: 3, status: 'ongoing', note: 'book 3 is announced; site: https://example.com/mixed'},
			Bad: {note: 1, url: 'https://example.com/bad'},
		},
		"a series with nothing else goes; a note that isn't text keeps the site for the Check",
	);
	assert.deepEqual(
		json(Object.fromEntries(backup.authors as Map<string, unknown>)),
		{
			'Bo Reed': {url: 'https://example.com/bo', links: ['https://example.com/bo-series']},
			'Ann Vale': {url: 'https://example.com/ann'},
		},
		'their own site, or another link when they have one',
	);
	assert.deepEqual(json(Object.fromEntries(backup.publishers as Map<string, unknown>)), {
		'Gull Audio': {url: 'https://example.com/gull'},
	});

	// a backup from before author info was kept has nowhere to put it but the note
	const old = Backup.read({
		books: books.slice(0, 2),
		seriesInfo: {Solo: {total: 2, status: 'ongoing', url: 'https://example.com/ann'}},
	});
	assert.deepEqual(json(old.series!.get('Solo')), {
		total: 2,
		status: 'ongoing',
		note: 'site: https://example.com/ann',
	});
	assert.deepEqual(Check.validate(books, {Solo: {total: 2, status: 'ongoing', url: 'https://example.com/'}}).errors, [
		"series-info['Solo']: unknown keys ['url']",
	]);

	// records from before keep it on the series record; the whole catalog moves it, and is saved again
	const catalog = Backup.toCatalog({
		books: books.slice(0, 2),
		seriesInfo: {Solo: {total: 2, status: 'ongoing'}},
		authors: {},
	});
	const records = recordsOf(catalog);
	// a series' site, kept on its record before
	(records.series[0] as any).url = 'https://example.com/ann';
	assert.equal(CatalogRecords.outdated(records), true);
	const back = CatalogRecords.toCatalog(records);
	assert.equal(back.moveSeriesSites(), true);
	assert.deepEqual(json(back.infoByName('series').get('Solo')), {total: 2, status: 'ongoing'});
	assert.deepEqual(json(back.infoByName('authors').get('Ann Vale')), {url: 'https://example.com/ann'});
	assert.equal(back.moveSeriesSites(), false);
	assert.equal(CatalogRecords.outdated(recordsOf(back)), false);
});

test('CatalogLookup.read names what was pasted: an ISBN, an address in a catalog, a bare id', () => {
	assert.deepEqual(CatalogLookup.read('ISBN 978-0-00-000001-9'), {
		catalog: 'isbn',
		kind: 'isbn',
		id: '9780000000019',
	});
	assert.deepEqual(CatalogLookup.read('https://openlibrary.org/books/OL901M/The_lantern_keeper'), {
		catalog: 'openlibrary',
		kind: 'edition',
		id: 'OL901M',
	});
	assert.deepEqual(CatalogLookup.read('openlibrary.org/works/OL900W'), {
		catalog: 'openlibrary',
		kind: 'book',
		id: 'OL900W',
	});
	assert.deepEqual(CatalogLookup.read('ol900w'), {catalog: 'openlibrary', kind: 'book', id: 'OL900W'});
	assert.deepEqual(CatalogLookup.read('https://www.wikidata.org/wiki/Q9001'), {
		catalog: 'wikidata',
		kind: 'book',
		id: 'Q9001',
	});
	assert.deepEqual(CatalogLookup.read('Q9001'), {catalog: 'wikidata', kind: 'book', id: 'Q9001'});
	assert.deepEqual(CatalogLookup.read('https://hardcover.app/books/tidewater/editions/501'), {
		catalog: 'hardcover',
		kind: 'edition',
		id: '501',
	});
	assert.deepEqual(CatalogLookup.read('hardcover.app/books/tidewater'), {
		catalog: 'hardcover',
		kind: 'book',
		id: '',
		slug: 'tidewater',
	});
	assert.deepEqual(CatalogLookup.read('https://www.audible.co.uk/pd/Tidewater-Audiobook/B0TIDEWAT1'), {
		catalog: 'audible.co.uk',
		kind: 'edition',
		id: 'B0TIDEWAT1',
	});
	assert.deepEqual(CatalogLookup.read('b0tidewat1'), {catalog: 'audible.com', kind: 'edition', id: 'B0TIDEWAT1'});
	assert.deepEqual(CatalogLookup.read('https://www.goodreads.com/book/show/4242-brine-songs'), {
		catalog: 'goodreads',
		kind: 'edition',
		id: '4242',
	});
	assert.equal(CatalogLookup.read('The Lantern Keeper'), null);
	assert.equal(CatalogLookup.read(''), null);
});

test('CatalogLookup reads the dates and series catalogs write', () => {
	assert.equal(BookSource.date('March 4, 2021'), '2021-03-04');
	assert.equal(BookSource.date('4 Mar 2021'), '2021-03-04');
	assert.equal(BookSource.date('Mar. 2021'), '2021-03');
	assert.equal(BookSource.date('2021'), '2021');
	assert.equal(BookSource.date('2021-03-04T00:00:00Z'), '2021-03-04');
	assert.equal(BookSource.date('Spring 2021'), '2021');
	assert.equal(BookSource.date('February 30, 2021'), null);
	assert.equal(BookSource.date('soon'), null);
	assert.deepEqual(OpenLibrarySource.seriesOf('Gull Isle (2)'), {name: 'Gull Isle', number: '2'});
	assert.deepEqual(OpenLibrarySource.seriesOf('Gull Isle ; 2'), {name: 'Gull Isle', number: '2'});
	assert.deepEqual(OpenLibrarySource.seriesOf('Gull Isle -- book 2.5'), {name: 'Gull Isle', number: '2.5'});
	assert.deepEqual(OpenLibrarySource.seriesOf('Gull Isle'), {name: 'Gull Isle', number: null});
	assert.deepEqual(OpenLibrarySource.seriesOf('Gull Isle #2'), {name: 'Gull Isle', number: '2'});
	assert.deepEqual(OpenLibrarySource.seriesOf('Gull Isle, 2'), {name: 'Gull Isle', number: '2'});
	assert.deepEqual(OpenLibrarySource.seriesOf('Gull Isle Book 2'), {name: 'Gull Isle', number: '2'});
	assert.deepEqual(OpenLibrarySource.seriesOf('Gull Isle vol. 2'), {name: 'Gull Isle', number: '2'});
	// a number after a plain space is part of the series' name
	assert.deepEqual(OpenLibrarySource.seriesOf('Harbor 9'), {name: 'Harbor 9', number: null});
	assert.deepEqual(OpenLibrarySource.seriesOf('Harbor 9 ; 2'), {name: 'Harbor 9', number: '2'});
	assert.deepEqual(OpenLibrarySource.seriesOf('Harbor 9 (2)'), {name: 'Harbor 9', number: '2'});
	assert.equal(OpenLibrarySource.seriesOf(''), null);
});

test('CatalogLookup finds a book on Open Library and Wikidata, without an account', async () => {
	const catalogs = fakeCatalogs();
	const lookup = new CatalogLookup(catalogs.fetch, []);
	const edition = await lookup.find('https://openlibrary.org/books/OL901M');
	assert.deepEqual(JSON.parse(JSON.stringify(edition.book)), {
		t: 'The Lantern Keeper',
		a: ['Ann Vale'],
		s: 'Gull Isle',
		sn: '2',
		ext: {openlibrary: 'OL900W'},
		e: [
			{
				ext: {'amazon.com': 'B0LANTERN2', goodreads: '5151', openlibrary: 'OL901M'},
				isbn: '9780000000019',
				n: ['Hollis Marr'],
				p: ['Gullwing Audio'],
				d: '2021-03-04',
			},
		],
	});
	assert.deepEqual(edition.sources, ['Open Library']);
	assert.match(en(edition.notes[0]), /narrators and length from Hardcover too, save your Hardcover API token/);
	// by its ISBN, the same
	assert.deepEqual(
		JSON.parse(JSON.stringify((await lookup.find('9780000000019')).book)),
		JSON.parse(JSON.stringify(edition.book)),
	);
	// a work has no edition
	assert.deepEqual(JSON.parse(JSON.stringify((await lookup.find('OL900W')).book)), {
		t: 'The Lantern Keeper',
		a: ['Ann Vale'],
		ext: {openlibrary: 'OL900W'},
	});
	const item = await lookup.find('https://www.wikidata.org/wiki/Q9001');
	assert.deepEqual(JSON.parse(JSON.stringify(item.book)), {
		t: 'The Lantern Keeper',
		a: ['Ann Vale'],
		s: 'Gull Isle',
		sn: '2',
		g: ['fantasy'],
		ext: {goodreads: '7171', openlibrary: 'OL900W', wikidata: 'Q9001'},
	});
	assert.deepEqual(item.notes, []);
	await assert.rejects(lookup.find('OL1M'), /Open Library has no edition OL1M/);
	await assert.rejects(lookup.find('Q9002'), /names no author, so it is not a book/);
	await assert.rejects(
		lookup.find('9780000000002'),
		/no catalog has a book with ISBN 9780000000002 \(to ask Hardcover too/,
	);
	await assert.rejects(
		lookup.find('B0TIDEWAT1'),
		/Audible and AudiobookDB can't be read from a web page; to look it up on Hardcover, save your Hardcover API token/,
	);
	await assert.rejects(
		lookup.find('hardcover.app/id/book/77'),
		/to look it up on Hardcover, save your Hardcover API token/,
	);
	// a title is searched on those two, and the others that can't be asked are named
	await assert.rejects(
		lookup.find('just a title'),
		/^Error: no catalog has a book titled just a title \(to ask Audible, AudiobookDB and Hardcover too, save your server and save your Hardcover API token on the Import & sync page\)$/,
	);
	await assert.rejects(lookup.find('ab'), /paste the address of a book or edition .* or type its title$/);
	await assert.rejects(
		new CatalogLookup(async () => {
			throw new TypeError('Failed to fetch');
		}, []).find('OL900W'),
		/could not reach Open Library/,
	);
	assert.ok(catalogs.sent.every(url => /^https:\/\/(openlibrary\.org|www\.wikidata\.org)\//.test(url)));
});

test('CatalogLookup asks Audible and AudiobookDB through the catalog proxy', async () => {
	const proxy = fakeProxyCatalogs();
	const lookup = new CatalogLookup(fakeCatalogs().fetch, [], proxy.route);
	const plain = (found: any) => JSON.parse(JSON.stringify(found.book));
	// an ASIN: Audible's product (its numbered series, not the umbrella one; genres one step down its ladders),
	// then AudiobookDB's book and the release the ASIN belongs to, for what Audible lacks
	const asin = await lookup.find('B0LANTERN2');
	assert.deepEqual(plain(asin), {
		t: 'The Lantern Keeper',
		a: ['Ann Vale'],
		s: 'Gull Isle',
		sn: '2',
		g: ['Fantasy', 'Literary Fiction'],
		ext: {audiobookdb: 'LnTrnKpr2xYz'},
		e: [
			{
				// the title Audible's site sold it under, which the form keeps when the book has another
				t: 'The Lantern Keeper',
				ext: {'audible.com': 'B0LANTERN2', audiobookdb: 'RlsLntrnUS01'},
				isbn: '9780000000019',
				n: ['Hollis Marr', 'Dana Fenwick'],
				p: ['Gullwing Audio'],
				d: '2021-03-04',
				len: 612,
				img: {audiobookdb: 'c1'.repeat(32)},
			},
		],
	});
	assert.deepEqual(asin.sources, ['Audible', 'AudiobookDB']);
	assert.deepEqual(asin.notes, [], 'no need for Hardcover: Audible gave the narrators and length');
	// an Amazon site's ASIN is that site's alone: Audible isn't asked about it
	const before = proxy.sent.length;
	await assert.rejects(
		lookup.find('https://www.amazon.co.uk/dp/B0LANTERNU'),
		/^Error: no catalog has a book with ASIN B0LANTERNU/,
	);
	assert.ok(!proxy.sent.slice(before).some(r => r.startsWith('audible/')), 'Audible is not asked about it');
	// an AudiobookDB release, with its book, and its ASIN under the site its link names
	const release = await lookup.find('https://audiobookdb.org/releases/RlsLntrnUS01');
	assert.deepEqual(plain(release), {
		t: 'The Lantern Keeper',
		a: ['Ann Vale'],
		s: 'Gull Isle',
		sn: '2',
		g: ['Fantasy'],
		ext: {audiobookdb: 'LnTrnKpr2xYz'},
		e: [
			{
				// the title Audible, asked by that ASIN, has it under (the form keeps it only when it differs)
				t: 'The Lantern Keeper',
				ext: {'audible.com': 'B0LANTERN2', audiobookdb: 'RlsLntrnUS01'},
				isbn: '9780000000019',
				n: ['Hollis Marr', 'Dana Fenwick'],
				p: ['Gullwing Audio'],
				d: '2021-03-04',
				len: 612,
				img: {audiobookdb: 'c1'.repeat(32)},
			},
		],
	});
	// a book of several releases comes without an edition, and says why
	const work = await lookup.find('https://audiobookdb.org/books/LnTrnKpr2xYz');
	assert.equal(work.book.editions.length, 0);
	assert.match(en(work.notes[0]), /AudiobookDB has 2 releases of it; paste your release's address/);
	// Open Library's edition: its ASIN is amazon.com's, which Audible isn't asked about
	const sentBefore = proxy.sent.length;
	const keeper = await lookup.find('OL901M');
	assert.deepEqual(keeper.sources, ['Open Library']);
	assert.ok(keeper.book.editions[0].external['amazon.com']);
	assert.ok(!proxy.sent.slice(sentBefore).some(r => r.startsWith('audible/')));
	// what neither has, and a proxy that can't be reached (said, rather than failing the lookup)
	await assert.rejects(
		lookup.find('B0NOTHERE1'),
		/no catalog has a book with ASIN B0NOTHERE1 \(to ask Hardcover too, save your Hardcover API token on the Import & sync page\)$/,
	);
	await assert.rejects(
		lookup.find('audiobookdb.org/releases/RlsNothere01'),
		/AudiobookDB has no release RlsNothere01/,
	);
	const down = new CatalogLookup(fakeCatalogs().fetch, [], async () => {
		throw new TypeError('Failed to fetch');
	});
	await assert.rejects(
		down.find('B0LANTERN2'),
		/\(Audible couldn't be asked: this browser could not reach your server \(offline, or check it on the Import & sync page\); AudiobookDB couldn't be asked/,
	);
	const refused = new CatalogLookup(fakeCatalogs().fetch, [], async () => ({
		ok: false,
		status: 401,
		json: async () => ({}),
	}));
	await assert.rejects(refused.find('B0LANTERN2'), /your server refused its key/);
	// Open Library's amazon.com ASIN isn't asked of Audible, so a server that can't be reached doesn't matter
	assert.doesNotMatch((await down.find('OL901M')).notes.join(' '), /Audible/);
	// without a proxy, AudiobookDB can't be asked, and an ASIN says how it could be
	await assert.rejects(
		new CatalogLookup(fakeCatalogs().fetch, []).find('https://audiobookdb.org/releases/RlsLntrnUS01'),
		/AudiobookDB can't be read from a web page; .* save your server/,
	);
	await assert.rejects(
		new CatalogLookup(fakeCatalogs().fetch, []).find('B0LANTERN2'),
		/save your Hardcover API token on the Import & sync page first, or save your server there to ask Audible and AudiobookDB$/,
	);
	assert.ok(AudibleSource.isSite('audible.de') && !AudibleSource.isSite('amazon.de'));
	assert.equal(AudiobookdbSource.minutes({duration: '26:05:31'}), 1566);
	assert.equal(AudiobookdbSource.minutes({duration: 'soon'}), null);
});

test('CatalogLookup asks Hardcover, with a token, for its books and for the ASINs, ISBNs and Goodreads ids it knows', async () => {
	const hc = fakeHardcover(hardcoverState());
	const lookup = new CatalogLookup(fakeCatalogs().fetch, [new HardcoverClient(hc.fetch, 'tok-123', async () => {})]);
	const tidewater = {
		t: 'Tidewater',
		a: ['Ann Vale'],
		s: 'Gull Isle',
		sn: '1',
		ext: {hardcover: '77'},
		e: [{ext: {'amazon.com': 'B0TIDEWAT1', hardcover: '501'}, n: ['Hollis Marr'], len: 600}],
	};
	// a book's page by its name: its audiobook edition comes with it
	assert.deepEqual(
		JSON.parse(JSON.stringify((await lookup.find('https://hardcover.app/books/tidewater')).book)),
		tidewater,
	);
	assert.deepEqual(
		JSON.parse(JSON.stringify((await lookup.find('hardcover.app/books/tidewater/editions/501')).book)),
		tidewater,
	);
	// an Audible page's ASIN, which stays the site's
	const audible = await lookup.find('https://www.audible.com/pd/B0TIDEWAT1');
	assert.deepEqual(audible.book.editions[0].external, {
		'audible.com': 'B0TIDEWAT1',
		'amazon.com': 'B0TIDEWAT1',
		hardcover: '501',
	});
	assert.deepEqual(audible.sources, ['Hardcover']);
	// a Goodreads edition, by Hardcover's mapping of it to its book (whose print edition isn't taken)
	const goodreads = (await lookup.find('https://www.goodreads.com/book/show/4242'))!;
	assert.deepEqual(JSON.parse(JSON.stringify(goodreads.book)), {
		t: 'Brine Songs',
		a: ['Ann Vale'],
		ext: {hardcover: '81'},
		e: [{ext: {goodreads: '4242'}}],
	});
	await assert.rejects(
		lookup.find('https://www.goodreads.com/work/editions/99'),
		/Hardcover knows Goodreads editions/,
	);
	await assert.rejects(
		lookup.find('B0NOTHERE1'),
		/no catalog has a book with ASIN B0NOTHERE1 \(to ask Audible and AudiobookDB too, save your server on the Import & sync page\)$/,
	);
	// Open Library's edition, and Hardcover's for what it lacks (by its ISBN, which Hardcover doesn't have here)
	const keeper = await lookup.find('OL901M');
	assert.deepEqual(keeper.sources, ['Open Library']);
	assert.deepEqual(keeper.notes, []);
	// a refused token is said, and Open Library still answers
	const refused = await new CatalogLookup(fakeCatalogs().fetch, [
		new HardcoverClient(hc.fetch, 'bad', async () => {}),
	]).find('9780000000019');
	assert.deepEqual(refused.sources, ['Open Library']);
	assert.match(en(refused.notes[0]), /Hardcover couldn't be asked: Hardcover refused your token/);
});

// ------------------------------------------------------------ the catalogs' base classes
// A catalog the app doesn't have, written only against the base classes, as a new one would be.
class ShelfmarkClient extends CatalogClient {
	static CATALOG = 'shelfmark';
	static LABEL = 'Shelfmark';
	static ID = /^sm\d+$/;
	static KEY_STORAGE = 'audiobook-catalog-shelfmark-key';
	static KEY_HELP = 'Paste a key from shelfmark.example.';
}
class ShelfmarkSync extends ShelfSync {
	static CLIENT = ShelfmarkClient;
	async send(entry: any) {
		if (entry.books[0].title === 'Refused') throw new Error('Shelfmark said no');
		return {shelved: 1, reads: 0, problems: []};
	}
}
class ShelfmarkSource extends BookSource {
	static CATALOG = 'shelfmark';
	static LABEL = 'Shelfmark';
	static NAMES = ['Shelfmark'];
	static NEEDS = 'key' as const;
	static CLIENT = ShelfmarkClient;
	static FILLS_IN = true;
	static read(value: any) {
		return /^sm\d+$/.test(value) ? {catalog: 'shelfmark', kind: 'book' as const, id: value} : null;
	}
	answers(pasted: any) {
		return pasted.kind === 'isbn' ? 'fallback' : super.answers(pasted);
	}
	async lookup(pasted: any) {
		if (pasted.kind === 'isbn')
			return pasted.id === '9780000000019'
				? null
				: B(book('By ISBN', 'Ann Vale', ed({isbn: pasted.id, n: ['Hollis Marr'], len: 300})));
		if (pasted.id !== 'sm7') throw new Error(`Shelfmark has no book ${pasted.id}`);
		return B(book('Tidewater', 'Ann Vale', ed({isbn: '9780000000002'})));
	}
}

test('a catalog written against the base classes alone: its client, its key and its part of a series', () => {
	const client = new ShelfmarkClient(
		async () => new Response('{}'),
		'  sk-1 ',
		async () => {},
	);
	assert.equal(client.key, 'sk-1', 'the key is tidied the way its catalog takes it');
	assert.equal(client.gap, CatalogClient.PAUSE_MS);
	assert.equal(client.label, 'Shelfmark');
	assert.equal(new ShelfmarkSync(client).label, 'Shelfmark');
	const catalog = Backup.toCatalog({
		books: [book('One', 'Ann Vale', {s: 'Gull Isle', sn: '1'})],
		seriesInfo: {'Gull Isle': {ext: {shelfmark: 'sm42'}}},
	});
	catalog.assignIds();
	assert.deepEqual(ShelfmarkSync.part(catalog, 'series', 'Gull Isle'), {
		kind: 'series',
		name: 'Gull Isle',
		id: 'sm42',
	});
	assert.deepEqual(ShelfmarkSync.part(catalog, 'author', 'Ann Vale'), {kind: 'author', name: 'Ann Vale'});
	assert.equal(ShelfSync.sameName({kind: 'series', name: 'The Gull Isle'})('Gull Isle'), true);
	assert.equal(ShelfSync.sameName({kind: 'author', name: 'Ann Vale'})('ann vale'), true);
	assert.equal(ShelfSync.sameName({kind: 'author', name: 'Ann Vale'})('Bo Reed'), false);
	assert.equal(en(ShelfmarkSync.notAdded(2)), "Not added, as Shelfmark can't tell which edition is yours: 2");
	assert.throws(
		() => new ShelfmarkSync(client).summary(comparisonOf([], null), catalog, null),
		/Shelfmark: summary is not written/,
	);
});

test('ShelfSync.push sends each entry of a plan, says what it did, and stops after failures in a row', async () => {
	const sync = new ShelfmarkSync(
		new ShelfmarkClient(
			async () => new Response('{}'),
			'sk-1',
			async () => {},
		),
	);
	const entry = (title: string) => ({books: [B(book(title))]});
	const run = async (plan: any) => {
		const out: any[] = [],
			err: any[] = [],
			steps: any[] = [];
		const code = await sync.push(
			{name: 'Read', reads: [], otherShelf: [], unknown: [], inexact: [], ...plan},
			(l: any) => out.push(en(l)),
			(l: any) => err.push(en(l)),
			(t: any, d: any, n: any) => steps.push([en(t), d, n]),
		);
		return {code, out, err, steps};
	};
	const ok = await run({add: [entry('One'), entry('Two')]});
	assert.deepEqual(ok, {
		code: 0,
		out: ['put 2 book(s) on your Shelfmark Read shelf'],
		err: [],
		steps: [
			['Putting books on your Shelfmark Read shelf', 0, 2],
			['Putting books on your Shelfmark Read shelf', 1, 2],
		],
	});
	const some = await run({add: [entry('Refused'), entry('Two')]});
	assert.deepEqual(
		[some.code, some.out],
		[1, ['put 1 book(s) on your Shelfmark Read shelf', '    ! Refused: not added (Shelfmark said no)']],
	);
	const stopped = await run({add: [entry('Refused'), entry('Refused'), entry('Refused'), entry('Two')]});
	assert.equal(stopped.code, 1);
	assert.deepEqual(stopped.out, []);
	assert.match(
		stopped.err[0],
		/^error: Shelfmark said no; stopped after putting 0 book\(s\) on Shelfmark\. Run it again/,
	);
});

test('CatalogLookup searches a typed title on each catalog that can be searched, until one has just one book of it', async () => {
	const plain = (found: any) => JSON.parse(JSON.stringify(found.book));
	// without an account: Open Library's work, any spelling (Wikidata isn't asked once Open Library has it)
	const open = fakeCatalogs();
	const keeper = await new CatalogLookup(open.fetch, []).find('the lantern KEEPER');
	assert.deepEqual(keeper.sources, ['Open Library']);
	assert.deepEqual(plain(keeper), {t: 'The Lantern Keeper', a: ['Ann Vale'], ext: {openlibrary: 'OL900W'}});
	assert.ok(open.sent.some(url => url.startsWith('https://openlibrary.org/search.json?title=the+lantern+KEEPER')));
	assert.ok(!open.sent.some(url => url.includes('wbsearchentities')));
	// by an author it doesn't list, Open Library has none, and Wikidata is asked
	await assert.rejects(
		new CatalogLookup(fakeCatalogs().fetch, [], null, [OpenLibrarySource, WikidataSource]).find(
			'The Lantern Keeper',
			['Bo Reed'],
		),
		/^Error: no catalog has a book titled The Lantern Keeper by Bo Reed$/,
	);
	// Wikidata: an item that names an author is a book; one that doesn't (the author Ann Vale) isn't
	const item = await new CatalogLookup(fakeCatalogs().fetch, [], null, [WikidataSource]).find('The Lantern Keeper', [
		'Ann Vale',
	]);
	assert.deepEqual(plain(item).ext, {goodreads: '7171', openlibrary: 'OL900W', wikidata: 'Q9001'});
	await assert.rejects(
		new CatalogLookup(fakeCatalogs().fetch, [], null, [WikidataSource]).find('Ann Vale'),
		/^Error: no catalog has a book titled Ann Vale$/,
	);
	// with the server: Audible first, its product an edition on audible.com, then AudiobookDB by its ASIN
	const proxy = fakeProxyCatalogs();
	const lookup = new CatalogLookup(fakeCatalogs().fetch, [], proxy.route);
	const audible = (await lookup.find('The Lantern Keeper'))!;
	assert.deepEqual(audible.sources, ['Audible', 'AudiobookDB']);
	assert.equal(audible.book.editions[0].external['audible.com'], 'B0LANTERN2');
	assert.ok(proxy.sent.some(r => /^audible\/audible\.com\/catalog\/products\?title=The\+Lantern\+Keeper&/.test(r)));
	// AudiobookDB has two of that title: by the author typed, else the next catalog's one
	const abdb = new CatalogLookup(fakeCatalogs().fetch, [], proxy.route, [AudiobookdbSource]);
	await assert.rejects(
		abdb.find('the lantern keeper'),
		/^Error: AudiobookDB has 2 books titled the lantern keeper: The Lantern Keeper by Ann Vale \(https:\/\/audiobookdb\.org\/books\/LnTrnKpr2xYz\); The Lantern Keeper by Bo Reed \(.*\); type the author first, or paste the address of the one you mean$/,
	);
	assert.deepEqual(plain(await abdb.find('the lantern keeper', ['ann vale'])).ext, {audiobookdb: 'LnTrnKpr2xYz'});
	const next = await new CatalogLookup(fakeCatalogs().fetch, [], proxy.route, [
		AudiobookdbSource,
		OpenLibrarySource,
	]).find('the lantern keeper');
	assert.deepEqual(next.sources, ['Open Library']);
	await assert.rejects(
		abdb.find('The Salt Harbor', ['Ann Vale']),
		/^Error: no catalog has a book titled The Salt Harbor by Ann Vale$/,
	);
	// one that can't be asked is said, and the others are still searched
	const down = new CatalogLookup(fakeCatalogs().fetch, [], async () => {
		throw new TypeError('Failed to fetch');
	});
	const despite = await down.find('The Lantern Keeper');
	assert.deepEqual(despite.sources, ['Open Library']);
	await assert.rejects(
		down.find('The Salt Harbor'),
		/^Error: no catalog has a book titled The Salt Harbor \(Audible couldn't be asked: this browser could not reach your server .*; AudiobookDB couldn't be asked: .*\) \(to ask Hardcover too, save your Hardcover API token on the Import & sync page\)$/,
	);
	// Hardcover, with the token: its search's books, told apart by their authors (79 was merged into 77)
	const hc = fakeHardcover(hardcoverState());
	const hardcover = new CatalogLookup(
		fakeCatalogs().fetch,
		[new HardcoverClient(hc.fetch, 'tok-123', async () => {})],
		null,
		[HardcoverSource],
	);
	await assert.rejects(
		hardcover.find('Tidewater'),
		/^Error: Hardcover has 2 books titled Tidewater: Tidewater by Ann Vale \(https:\/\/hardcover\.app\/.*77\); Tidewater by no author \(.*79\); type the author first/,
	);
	const tidewater = await hardcover.find('tidewater', ['ann vale']);
	assert.deepEqual([tidewater.sources, tidewater.book.external.hardcover], [['Hardcover'], '77']);
	assert.ok(hc.sent.some(x => x.query.startsWith('query SearchBooks') && x.variables.q === 'tidewater'));
});

test('CatalogLookup asks a source written against BookSource alone: its own ids, a fallback, what it needs, and what it fills in', async () => {
	const keyed = new CatalogLookup(
		fakeCatalogs().fetch,
		[
			new ShelfmarkClient(
				async () => new Response('{}'),
				'sk-1',
				async () => {},
			),
		],
		null,
		[ShelfmarkSource, OpenLibrarySource],
	);
	const own = await keyed.find('sm7');
	assert.deepEqual(own.sources, ['Shelfmark']);
	assert.equal(own.book.title, 'Tidewater');
	assert.equal(own.book.external.shelfmark, 'sm7', 'the id pasted stays');
	await assert.rejects(keyed.find('sm8'), /Shelfmark has no book sm8/);
	// an ISBN: Open Library first, and Shelfmark only when it has none
	const isbn = await keyed.find('9780000000019');
	assert.deepEqual(isbn.sources, ['Open Library']);
	const fallback = await keyed.find('9780000000026');
	assert.deepEqual(fallback.sources, ['Shelfmark']);
	// a title is searched only on a source that SEARCHES (Open Library)
	await assert.rejects(keyed.find('typed words'), /^Error: no catalog has a book titled typed words$/);
	await assert.rejects(
		new CatalogLookup(fakeCatalogs().fetch, [], null, [ShelfmarkSource]).find('typed words'),
		/paste the address of a book or edition on Shelfmark, or an ISBN$/,
	);
	// without its key: what to save, and a note for what it would fill in
	const unkeyed = new CatalogLookup(fakeCatalogs().fetch, [], null, [ShelfmarkSource, OpenLibrarySource]);
	await assert.rejects(
		unkeyed.find('sm7'),
		/to look it up on Shelfmark, save your Shelfmark API key on the Import & sync page first/,
	);
	const noted = await unkeyed.find('OL901M');
	assert.deepEqual(noted.notes.map(en), [
		'to fill in narrators and length from Shelfmark too, save your Shelfmark API key on the Import & sync page',
	]);
});

test('CatalogConnectors lists each catalog once, with what the pages need of it', () => {
	for (const list of [CatalogConnectors.IMPORTERS, CatalogConnectors.EXPORTERS, CatalogConnectors.SOURCES]) {
		for (const Kind of list) assert.ok(Kind.CATALOG && Kind.LABEL, `${Kind.name} names its catalog`);
		assert.equal(new Set(list.map(Kind => Kind.CATALOG)).size, list.length);
	}
	for (const Importer of CatalogConnectors.IMPORTERS) assert.ok(Importer.prototype instanceof FileImporter);
	for (const Exporter of CatalogConnectors.EXPORTERS) assert.ok(Exporter.prototype instanceof FileExporter);
	for (const Source of CatalogConnectors.SOURCES) assert.ok(Source.prototype instanceof BookSource);
	assert.deepEqual(
		CatalogConnectors.CLIENTS.map(Client => Client.CATALOG),
		['hardcover', 'audiobookdb'],
		'the clients that take a key (Audible takes none)',
	);
	const syncs = CatalogConnectors.SYNCS;
	assert.equal(new Set(syncs.map(Sync => Sync.CLIENT.CATALOG)).size, syncs.length);
	for (const Sync of syncs) {
		assert.ok(Sync.prototype instanceof ShelfSync && Sync.CLIENT.prototype instanceof CatalogClient);
		assert.ok(Sync.PARTS.length && Sync.PARTS.every(p => p === 'series' || p === 'author'));
	}
	assert.deepEqual(AudibleSync.PARTS, ['series'], 'Audible compares a series only');
	for (const Client of CatalogConnectors.CLIENTS) {
		assert.ok(Client.prototype instanceof CatalogClient);
		assert.ok(ExternalCatalog.get(Client.CATALOG), `${Client.LABEL} is an external catalog`);
		assert.match(Client.KEY_STORAGE, /^audiobook-catalog-/);
		assert.ok(Client.KEY_HELP);
	}
	// a key is a key, whatever its catalog calls it: Hardcover's token keeps its form
	assert.equal(HardcoverClient.cleanKey(' Bearer tok-1 '), 'tok-1');
	assert.equal(AudiobookdbClient.cleanKey(' abdb-1 '), 'abdb-1');
	const out = new GoodreadsExporter().write(Bs([book('One', 'Ann Vale')]));
	assert.deepEqual(
		[out.books, out.notes.map(en)],
		[
			1,
			[
				'1 without a Goodreads id or ISBN, which Goodreads finds by title and author',
				'1 without a full date listened',
			],
		],
	);
	assert.throws(() => new FileExporter().write([]), /write is not written/);
});

// An Audible client asking the fake catalogs behind the proxy, and the routes it asked.
const audibleClient = () => {
	const behind = fakeProxyCatalogs();
	return {
		client: new AudibleClient(
			(route: string) => behind.route(route),
			'',
			async () => {},
		),
		sent: behind.sent,
	};
};

test("AudibleSync compares a series' books with Audible's: the edition that is yours, else the one of its number", async () => {
	const catalog = Backup.toCatalog({
		books: [
			{t: 'Salt Road', a: ['Ann Vale'], s: 'Gull Isle', sn: '1', e: [{ext: {goodreads: '7001'}}]},
			{
				t: 'The Lantern Keeper',
				a: ['Ann Vale'],
				s: 'Gull Isle',
				sn: '2',
				e: [{ext: {'audible.com': 'B0LANTERN2'}}],
			},
			{t: 'Brine Tide', a: ['Ann Vale'], s: 'Gull Isle', sn: '04', e: [{p: ['Gullwing Audio']}]},
			{t: 'Elsewhere', a: ['Bo Reed'], e: [{ext: {'audible.com': 'B0ELSEWHR1'}}]},
		],
	});
	const before = JSON.stringify(catalog);
	const {client, sent} = audibleClient();
	const sync = new AudibleSync(client);
	const result = await sync.compare(catalog, () => {}, AudibleSync.part(catalog, 'series', 'Gull Isle'));
	assert.equal(JSON.stringify(catalog), before, 'comparing changes nothing');
	assert.deepEqual(sent, [
		'audible/audible.com/catalog/products?asins=B0LANTERN2&response_groups=series,product_desc',
		'audible/audible.com/catalog/products/B0SERIES02?response_groups=relationships,product_desc',
		`audible/audible.com/catalog/products?asins=B0BRINETD4,B0SALTRDAB,B0LANTERN2,B0BOXSET13,B0SALTRD01,B0GULLSNG3,B0PLACEHL5,B0STORIES0,B0NOTSOLD1&response_groups=${AudibleSource.GROUPS}`,
	]);
	// Salt Road has two editions there and neither is yours: only what the book has
	assert.deepEqual(
		json(result.incoming).map((b: any) => [
			b.t,
			b.sn,
			(b.e || []).map((ed: any) => ed.ext && ed.ext['audible.com']),
		]),
		[
			['Salt Road', '1', []],
			['The Lantern Keeper', '2', ['B0LANTERN2']],
			['Brine Tide', '04', ['B0BRINETD4']],
		],
	);
	assert.deepEqual(
		result.comparison.books.map(c => [c.theirs.title, c.kind, c.books.map((b: any) => b.title)]),
		[
			['Salt Road', 'same', ['Salt Road']],
			['The Lantern Keeper', 'gains', ['The Lantern Keeper']],
			['Brine Tide', 'gains', ['Brine Tide']],
		],
	);
	const [, lantern, brine] = result.comparison.books;
	assert.deepEqual(lantern.editionGains.map(en), ['ISBN, narrators, publisher, release date, length']);
	assert.deepEqual(
		brine.editionGains.map(en),
		['audible.com id, narrators, release date, length'],
		'its one edition fills in yours',
	);
	assert.deepEqual(brine.differences, [], 'book 04 is book 4');
	assert.deepEqual(result.warnings.map(en), [
		'Salt Road: audible.com has 2 editions of book 1 and none has an ASIN of yours; give yours its ASIN to fill it in',
	]);
	assert.deepEqual(
		result.missing.map(m => [
			m.number,
			m.title,
			m.url,
			m.book!.series,
			m.book!.number,
			m.book!.editions.map(ed => ed.ids('asin')),
		]),
		[['3', 'Gull Song', 'https://www.audible.com/pd/B0GULLSNG3', 'Gull Isle', '3', [['B0GULLSNG3']]]],
		'not the placeholder, the box set or the companion; the book to add at hand, with its one edition',
	);
	assert.equal(
		en(sync.summary(result, catalog, {kind: 'series', name: 'Gull Isle', label: 'the series “Gull Isle”'})),
		'Only the series “Gull Isle”: 3 books in this catalog, 4 books in the series on audible.com',
	);
	assert.deepEqual(result.infoIds, [
		{kind: 'series', name: 'Gull Isle', id: 'B0SERIES02', catalog: 'audible.com', total: 4},
	]);
	assert.equal(result.plan, null, 'nothing to send');

	// Apply keeps the series' id and count of books, and with them saved, the series is read by its id
	assert.equal(AudibleSync.setInfoIds(catalog, result.infoIds), 1);
	const info = catalog.series.get(catalog.nameIds.series.get('Gull Isle')!);
	assert.deepEqual([info!.external, info!.total], [{'audible.com': 'B0SERIES02'}, 4]);
	assert.equal(AudibleSync.setInfoIds(catalog, result.infoIds), 0, 'only where it has none');
	const again = audibleClient();
	const second = await new AudibleSync(again.client).compare(catalog, () => {}, {kind: 'series', name: 'Gull Isle'});
	assert.match(again.sent[0], /^audible\/audible\.com\/catalog\/products\/B0SERIES02\?/);
	assert.deepEqual(second.infoIds, []);
});

test("AudibleSync says which of your ASINs Audible doesn't sell: maybe not audiobooks", async () => {
	const catalog = Backup.toCatalog({
		books: [
			{
				t: 'The Lantern Keeper',
				a: ['Ann Vale'],
				s: 'Gull Isle',
				sn: '2',
				e: [{ext: {'audible.com': 'B0LANTERN2'}}],
			},
			// an audible.com ASIN audible.com doesn't sell; an Amazon site's ASIN is that site's alone, and isn't
			// asked of Audible, nor is another Audible site's
			{
				t: 'Gull Song',
				a: ['Ann Vale'],
				s: 'Gull Isle',
				sn: '3',
				e: [
					{ext: {'amazon.com': 'B0KINDLE03'}},
					{ext: {'audible.de': 'B0GULLDE03'}},
					{ext: {'audible.com': 'B0WRONGST3'}},
				],
			},
		],
	});
	const {client, sent} = audibleClient();
	const result = await new AudibleSync(client).compare(catalog, () => {}, {kind: 'series', name: 'Gull Isle'});
	assert.equal(sent.at(-1), 'audible/audible.com/catalog/products?asins=B0WRONGST3&response_groups=product_desc');
	assert.ok(!sent.some(s => /B0KINDLE03|B0GULLDE03/.test(s)), 'only audible.com ASINs are asked of audible.com');
	assert.deepEqual(
		result.notAudio.map(n => [n.book.title, n.yours, n.edition, en(n.said), n.url, n.maybe]),
		[
			[
				'Gull Song',
				true,
				'ASIN B0WRONGST3',
				"not sold on audible.com: maybe another site's ASIN, or not an audiobook",
				'https://www.audible.com/pd/B0WRONGST3',
				true,
			],
		],
	);
});

test("AudibleSync reads a series by its books when Audible's answer for it has no title", async () => {
	const catalog = Backup.toCatalog({
		books: [
			{
				t: 'The Lantern Keeper',
				a: ['Ann Vale'],
				s: 'Gull Isle',
				sn: '2',
				e: [{ext: {'audible.com': 'B0LANTERN2'}}],
			},
		],
	});
	const behind = fakeProxyCatalogs();
	// as Audible may answer a series: its books, and no title
	const untitled = async (route: string) => {
		const res = await behind.route(route);
		if (!/products\/B0SERIES02\?/.test(route)) return res;
		const {product, ...rest} = await res.json();
		const bare = {...product};
		delete bare.title;
		return {ok: true, status: 200, json: async () => ({...rest, product: bare})} as unknown as Response;
	};
	const client = new AudibleClient(untitled, '', async () => {});
	const result = await new AudibleSync(client).compare(catalog, () => {}, {kind: 'series', name: 'Gull Isle'});
	assert.deepEqual(
		result.missing.map(m => `${m.number}. ${m.title}`),
		['1. Salt Road', '3. Gull Song', '4. Brine Tide'],
	);
	assert.equal(result.numbers, 4);
	// a series the site doesn't have is still none
	const stub = async (route: string) =>
		/products\/B0SERIES02\?/.test(route)
			? ({
					ok: true,
					status: 200,
					json: async () => ({product: {asin: 'B0SERIES02', asset_details: []}}),
				} as unknown as Response)
			: behind.route(route);
	await assert.rejects(
		new AudibleSync(new AudibleClient(stub, '', async () => {})).compare(catalog, () => {}, {
			kind: 'series',
			name: 'Gull Isle',
		}),
		/audible\.com has no series B0SERIES02/,
	);
});

test('AudibleSync reads a series on the site of its books, and says when Audible lists none of them', async () => {
	const on = (...exts: object[]) => exts.map(ext => B({t: 'X', a: ['Ann Vale'], e: [{ext}]}));
	assert.equal(
		AudibleSync.siteOf(
			on({'amazon.co.uk': 'B0UK000001'}, {'audible.co.uk': 'B0UK000002'}, {'audible.com': 'B0US000001'}),
			undefined,
		),
		'audible.co.uk',
	);
	// an Amazon site's ASIN is that site's alone: it doesn't make the series Audible's there
	assert.equal(AudibleSync.siteOf(on({'amazon.de': 'B0DE000001'}), undefined), 'audible.com');
	assert.equal(
		AudibleSync.siteOf([], new Series('S', {external: {goodreads: '1', 'audible.fr': 'B0FR000001'}})),
		'audible.fr',
	);
	assert.equal(AudibleSync.siteOf([], undefined), 'audible.com');
	assert.deepEqual(['02', '2.0', '1-03', '', 'one'].map(AudibleSync.numberKey), ['2', '2', '1-3', '', '']);

	const catalog = Backup.toCatalog({
		books: [{t: 'Elsewhere', a: ['Bo Reed'], s: 'Far Shore', sn: '1', e: [{ext: {'audible.com': 'B0ELSEWHR1'}}]}],
	});
	const {client} = audibleClient();
	await assert.rejects(
		new AudibleSync(client).compare(catalog, () => {}, {kind: 'series', name: 'Far Shore'}),
		/audible\.com lists none of your books in the series Far Shore; paste the series' address on audible\.com in its form/,
	);
	await assert.rejects(
		new AudibleSync(client).compare(catalog, () => {}),
		/one series at a time/,
	);
});

// ------------------------------------------------------------------ editions' own titles
// A book released under two titles: The Lantern Keeper in the UK, The Keeper of Lanterns in the US.
const TWO_TITLES = () =>
	B({
		t: 'The Lantern Keeper',
		a: ['Ann Vale'],
		e: [
			{ext: {'audible.co.uk': 'B0UKLAMP01'}, n: ['Hollis Marr']},
			{t: 'The Keeper of Lanterns', ext: {'audible.com': 'B0USLAMP01'}, n: ['Dana Fenwick']},
		],
	});

test("an edition's own title is kept, written and read back, in the stored form, as text and in the form's fields", () => {
	const ed = E({t: '  The Keeper  of Lanterns ', ext: {'audible.com': 'B0USLAMP01'}});
	assert.equal(ed.title, '  The Keeper  of Lanterns ');
	assert.deepEqual(json(E(Edition.tidyJSON(json(ed)))), {
		t: 'The Keeper of Lanterns',
		ext: {'audible.com': 'B0USLAMP01'},
	});
	assert.deepEqual(json(E({t: 'The Keeper of Lanterns', p: ['Gullwing Audio']}).clone()), {
		t: 'The Keeper of Lanterns',
		p: ['Gullwing Audio'],
	});
	const us = TWO_TITLES().editions[1];
	assert.equal(us.format(), 'Title The Keeper of Lanterns; Narrated by Dana Fenwick; ASIN audible.com B0USLAMP01');
	assert.deepEqual(json(Edition.parse(us.format()).editions), [json(us)]);
	// the form's field is read as typed, a ';' and all
	assert.deepEqual(
		json(Edition.fromFields({t: 'Lanterns; or, The Keeper', 'ext:audible.com': 'B0USLAMP01'}).editions),
		[{t: 'Lanterns; or, The Keeper', ext: {'audible.com': 'B0USLAMP01'}}],
	);
	// the Check: an empty title is an error, an untidy one a warning
	const checked = Check.validate([{t: 'X', a: ['Ann Vale'], e: [{t: '', isbn: '9780306406157'}, {t: 'Y  Z'}]}]);
	assert.ok(checked.errors.some((e: any) => /'t' must be a non-empty string/.test(e)));
	assert.ok(checked.warnings.some((w: any) => /edition title 'Y {2}Z'/.test(w)));
});

test("a book's titles: its own, then its editions', but a box set's edition has the set's title, not its titles'", () => {
	const book = TWO_TITLES();
	assert.deepEqual(book.alternativeTitles(), ['The Keeper of Lanterns']);
	// the book's own title, or one already listed, is no other title
	book.editions.push(E({t: 'the lantern keeper', isbn: '9780306406157'}), E({t: 'The Keeper of Lanterns'}));
	assert.deepEqual(book.alternativeTitles(), ['The Keeper of Lanterns']);
	assert.ok(book.hasTitle('The Keeper of Lanterns'));
	assert.ok(book.hasTitle('The Lantern Keeper: A Novel'), 'a subtitle aside');
	assert.ok(!book.hasTitle('Lanterns at Sea'));

	// a box set's edition is on its titles too; its title is the set's, so only the set has it
	const set = {t: 'Gull Isle Books 1-2', isbn: '9780000000019', ext: {'audible.com': 'B0GULLSET1'}};
	const books = Bs([
		{t: 'Salt Road', a: ['Ann Vale'], s: 'Gull Isle', sn: '1', e: [set]},
		{t: 'Beacons', a: ['Ann Vale'], s: 'Gull Isle', sn: '2', e: [set]},
		{t: 'The Gull Isle Duet', a: ['Ann Vale'], s: 'Gull Isle', sn: '1-2', e: [set]},
	]);
	const shared = Book.sharedEditionTest(books);
	assert.deepEqual(
		books.map((b: any) => b.alternativeTitles(shared)),
		[[], [], ['Gull Isle Books 1-2']],
	);
	assert.deepEqual(books[0].exclusionEntries(shared), ['B0GULLSET1', 'Salt Road | Ann Vale']);
	assert.deepEqual(book.exclusionEntries(), [
		'B0UKLAMP01',
		'B0USLAMP01',
		'The Lantern Keeper | Ann Vale',
		'The Keeper of Lanterns | Ann Vale',
	]);
});

test('titles: a subtitle names the same book, but a box set\'s "Books 1-3" does not', () => {
	assert.deepEqual(Book.titleForms('The Lantern Keeper: A Novel'), [
		'the lantern keeper a novel',
		'a novel',
		'the lantern keeper',
	]);
	assert.deepEqual(Book.titleForms('Lanterns: Books 1-3'), ['lanterns books 1 3', 'books 1 3']);
	assert.deepEqual(Book.titleForms('Lanterns: The Complete Trilogy'), [
		'lanterns the complete trilogy',
		'the complete trilogy',
	]);
	assert.ok(Book.sameTitle('The Lantern Keeper', 'The Lantern Keeper: A Novel'));
	assert.ok(Book.sameTitle('The Lantern Keeper: A Novel', 'The Lantern Keeper'));
	assert.ok(!Book.sameTitle('Lanterns', 'Lanterns: Books 1-3'));
	assert.ok(!Book.sameTitle('Lanterns: Ember', 'Lanterns: Ash'));
	// an import's long title finds the book by its short one
	const merged = new Catalog({books: Bs([book('The Lantern Keeper', 'Ann Vale')])});
	Merger.into(merged, Bs([{t: 'The Lantern Keeper: A Novel', a: ['Ann Vale'], r: ['2024']}]));
	assert.deepEqual(json(merged.books), [{t: 'The Lantern Keeper', a: ['Ann Vale'], r: ['2024']}]);
});

test("imports and Duplicates find a book by the title an edition of it was released under, never by a box set's", () => {
	const catalog = new Catalog({books: [TWO_TITLES()]});
	const report = Merger.into(catalog, Bs([{t: 'The Keeper of Lanterns', a: ['Ann Vale'], r: ['2024-05-01']}]));
	assert.equal(report.added.length, 0);
	assert.deepEqual(catalog.books[0].read, ['2024-05-01']);

	// entered twice, once by each title: the two are paired on the Duplicates page
	const twice = Bs([book('The Lantern Keeper', 'Ann Vale'), {...json(TWO_TITLES()), t: 'Lanterns at Sea'}]);
	twice[1].editions[1].title = 'The Lantern Keeper';
	assert.deepEqual(new Duplicates(twice).groups(), [[0, 1]]);

	// the box set's own book has the set's other title; its titles don't, so neither import nor Duplicates
	// takes the first title for the set
	const set = {t: 'The Gull Isle Duet', ext: {'audible.com': 'B0GULLSET1'}};
	const books = Bs([
		{t: 'Salt Road', a: ['Ann Vale'], s: 'Gull Isle', sn: '1', e: [set]},
		{t: 'Beacons', a: ['Ann Vale'], s: 'Gull Isle', sn: '2', e: [set]},
		{t: 'Gull Isle Books 1-2', a: ['Ann Vale'], s: 'Gull Isle', sn: '1-2', e: [set]},
	]);
	assert.deepEqual(new Duplicates(books).groups(), []);
	const sets = new Catalog({books});
	Merger.into(sets, Bs([{t: 'The Gull Isle Duet', a: ['Ann Vale'], r: ['2023']}]));
	assert.deepEqual(
		sets.books.map(b => [b.title, b.read]),
		[
			['Salt Road', []],
			['Beacons', []],
			['Gull Isle Books 1-2', ['2023']],
		],
	);
});

test('Compare: a title an edition was released under is no difference, and an edition-level source may offer one as "Released as"', () => {
	const catalog = () =>
		new Catalog({
			books: [TWO_TITLES(), B({t: 'Salt Road', a: ['Ann Vale'], e: [{ext: {'audible.co.uk': 'B0SALTUK01'}}]})],
		});
	const incoming = () =>
		Bs([
			{t: 'The Keeper of Lanterns', a: ['Ann Vale'], e: [{ext: {'audible.com': 'B0USLAMP01'}}]},
			{t: 'Salt Road: A Novel', a: ['Ann Vale'], e: [{ext: {'audible.co.uk': 'B0SALTUK01'}}]},
			{t: 'Brine Road', a: ['Ann Vale'], e: [{ext: {'audible.co.uk': 'B0SALTUK01'}}]},
		]);
	const differences = (opts?: DifferenceOptions) =>
		Comparison.compare(catalog(), incoming(), opts).books.map(b =>
			b.differences.map(d => [d.key, d.label, d.here, d.there]),
		);
	// one of its titles, and one with a subtitle, are the same; a title a work-level catalog has only renames
	assert.deepEqual(differences(), [[], [], [['2:t', 'Title', 'Salt Road', 'Brine Road']]]);
	// Audible's sites and Goodreads' editions have the titles editions were released under; AudiobookDB,
	// Hardcover and Open Library have the work's
	assert.deepEqual(
		[AudibleImporter, GoodreadsImporter, FileImporter].map(x => x.EDITION_TITLES),
		[true, true, false],
	);
	// a source whose titles are its editions' offers it as the title of the edition it found the book by too
	assert.deepEqual(differences({editionTitles: true}), [
		[],
		[],
		[
			['2:t', 'Title', 'Salt Road', 'Brine Road'],
			['2:t:0', 'Released as', '', 'Brine Road'],
		],
	]);
	const picked = (patch: any) => {
		const c = catalog();
		Comparison.apply(c, incoming(), {take: new Set(), patch: new Set(patch)}, {editionTitles: true});
		return json(c.books[1]);
	};
	assert.deepEqual(picked(['2:t:0']), {
		t: 'Salt Road',
		a: ['Ann Vale'],
		e: [{t: 'Brine Road', ext: {'audible.co.uk': 'B0SALTUK01'}}],
	});
	// both picked: the book is renamed, and its edition has the book's title again
	assert.deepEqual(picked(['2:t', '2:t:0']), {
		t: 'Brine Road',
		a: ['Ann Vale'],
		e: [{ext: {'audible.co.uk': 'B0SALTUK01'}}],
	});
	// several catalogs side by side: the US title is no difference either
	const multi = MultiComparison.compare(catalog(), [
		{result: comparisonOf(incoming().slice(0, 1), Comparison.compare(catalog(), incoming().slice(0, 1)))},
	] as ComparedSource[]);
	assert.deepEqual(multi.differing, []);
});

test("a book takes the title an edition was released under, and that edition's title goes to the others", () => {
	const book = TWO_TITLES();
	book.editions.push(E({isbn: '9780306406157'}));
	book.useTitle('The Keeper of Lanterns');
	assert.deepEqual(json(book), {
		t: 'The Keeper of Lanterns',
		a: ['Ann Vale'],
		e: [
			{t: 'The Lantern Keeper', ext: {'audible.co.uk': 'B0UKLAMP01'}, n: ['Hollis Marr']},
			{ext: {'audible.com': 'B0USLAMP01'}, n: ['Dana Fenwick']},
			{t: 'The Lantern Keeper', isbn: '9780306406157'},
		],
	});
	// a new title that no edition has is a rename: the editions are left alone
	book.useTitle('Keeper of the Lanterns');
	assert.deepEqual(
		book.editions.map(ed => ed.title),
		['The Lantern Keeper', undefined, 'The Lantern Keeper'],
	);
});

test("editions' titles: stored and backed up (version 3), searched, and exported to Goodreads", () => {
	const catalog = new Catalog({books: [TWO_TITLES()]});
	const records = CatalogRecords.fromCatalog(catalog);
	assert.deepEqual(
		records.editions.map(ed => ed.title),
		[undefined, 'The Keeper of Lanterns'],
	);
	assert.ok(CatalogRecords.searchMatches(records.books[0].search, 'keeper of lanterns'));
	assert.deepEqual(json(CatalogRecords.toCatalog(records).books[0].editions[1]).t, 'The Keeper of Lanterns');
	const backup = Backup.write(catalog);
	assert.equal(backup.version, Backup.VERSION);
	assert.deepEqual(
		Object.values(backup.editions).map(ed => ed.title),
		[undefined, 'The Keeper of Lanterns'],
	);
	assert.deepEqual(
		Backup.read(backup).books[0].editions.map((ed: any) => ed.title),
		[undefined, 'The Keeper of Lanterns'],
	);
	// a version 2 backup has no titles, and reads as it is
	const older = JSON.parse(JSON.stringify({...backup, version: 2}));
	for (const ed of Object.values<any>(older.editions)) delete ed.title;
	assert.deepEqual(json(Backup.read(older).books[0]).t, 'The Lantern Keeper');

	// Goodreads finds the US edition by its id, under the title it was published under
	const us = B({
		t: 'The Lantern Keeper',
		a: ['Ann Vale'],
		e: [{t: 'The Keeper of Lanterns', ext: {goodreads: '4242'}}],
	});
	const out = new GoodreadsExporter().write([us]);
	assert.match(out.text, /\n4242,The Keeper of Lanterns,Ann Vale,/);
});

test('sync: the copy is the backup compressed and encrypted with the passphrase, which alone opens it', async () => {
	const backup = Backup.write(v2Catalog());
	// data that isn't gzip fails the unpacking, and only that: no rejection is left unhandled
	const unhandled: any[] = [];
	const onUnhandled = (reason: any) => unhandled.push(reason);
	process.on('unhandledRejection', onUnhandled);
	await assert.rejects(CatalogSync.squeeze(new TextEncoder().encode('not gzip at all'), false));
	await new Promise(resolve => setImmediate(resolve));
	process.off('unhandledRejection', onUnhandled);
	assert.deepEqual(unhandled, []);
	const key = await CatalogSync.keyFor('a long passphrase');
	const sealed = await CatalogSync.seal(backup, key, 'copy-1');
	assert.ok(!sealed.includes('Tide'), 'nothing of the catalog shows');
	const envelope = JSON.parse(sealed);
	assert.equal(envelope.format, CatalogSync.FORMAT);
	assert.equal(envelope.copy, 'copy-1');
	assert.equal(envelope.kdf.iterations, CatalogSync.ITERATIONS);
	const opened = await CatalogSync.open(sealed, 'a long passphrase');
	assert.deepEqual(opened.backup, json(backup));
	assert.equal(opened.copy, 'copy-1');
	// sealed again with the key that opened it: the same salt, a new IV
	const again = JSON.parse(await CatalogSync.seal(backup, opened.key, 'copy-1'));
	assert.equal(again.kdf.salt, envelope.kdf.salt);
	assert.notEqual(again.iv, envelope.iv);

	await assert.rejects(CatalogSync.open(sealed, 'another passphrase'), WrongPassphrase);
	for (const text of ['not json', '{}', JSON.stringify({...envelope, data: '!!'})])
		await assert.rejects(CatalogSync.open(text, 'a long passphrase'), WrongPassphrase, text);
	await assert.rejects(CatalogSync.open(JSON.stringify({...envelope, version: 2}), 'x'), NewerBackup);
	const newer = await CatalogSync.seal({...backup, version: Backup.VERSION + 1}, key, 'copy-1');
	await assert.rejects(CatalogSync.open(newer, 'a long passphrase'), NewerBackup);
});

test('sync: takes in what the other devices changed since the last sync, and names what both changed', () => {
	const base = json(Backup.write(v2Catalog()));
	const [one, two, three] = Object.keys(base.books);
	const clone = () => structuredClone(base);
	const unchanged = CatalogSync.combine(base, clone(), clone());
	assert.deepEqual([unchanged.conflicts, unchanged.taken, unchanged.sent], [[], 0, 0]);

	// this device retitled one book, another added a date listened to another and removed the third
	const mine = clone();
	mine.books[one].title = 'Tide One Again';
	const theirs = clone();
	theirs.books[two].read = ['2025-01-02'];
	delete theirs.books[three];
	const both = CatalogSync.combine(base, mine, theirs);
	assert.deepEqual(both.conflicts, []);
	assert.equal(both.taken, 2);
	assert.ok(both.sent > 0);
	const byId = Object.fromEntries(both.records.books.map((b: any) => [b.id, b]));
	assert.equal(byId[one].title, 'Tide One Again');
	assert.deepEqual(byId[two].read, ['2025-01-02']);
	assert.equal(byId[three], undefined);
	assert.equal(CatalogRecords.toCatalog(both.records).books.length, 2);

	// both retitled one book: nothing is of use until told whose to keep
	theirs.books[one].title = 'Tide One Revised';
	const clash = CatalogSync.combine(base, mine, theirs);
	assert.deepEqual(clash.conflicts, ['"Tide One Again"']);
	const kept = (prefer: any) =>
		CatalogSync.combine(base, mine, theirs, prefer).records.books.find((b: any) => b.id === one)!.title;
	assert.equal(kept('mine'), 'Tide One Again');
	assert.equal(kept('theirs'), 'Tide One Revised');

	// before the first sync, what both have alike is one, and what only one has is added
	const first = CatalogSync.combine(null, mine, null);
	assert.deepEqual([first.conflicts, first.taken], [[], 0]);
	assert.equal(CatalogSync.combine(null, json(Backup.write(new Catalog())), base).records.books.length, 3);
	// a catalog made apart from the synced one names its author under another id
	let n = 0;
	const apart = Backup.toCatalog({books: [book('Sea Glass', 'Ann Vale')]});
	apart.assignIds(() => `x${++n}`);
	assert.throws(() => CatalogSync.combine(null, json(Backup.write(apart)), base), UnrelatedCatalogs);
	apart.addExclusions(['Gone | Ann Vale']);
	const replaced = CatalogSync.combine(null, json(Backup.write(apart)), base, 'replace');
	assert.deepEqual(
		replaced.records.exclusions.map((x: any) => x.entry),
		['BGONE', 'Lost | Ann Vale', 'Gone | Ann Vale'],
		'exclusions are only added to',
	);
	assert.deepEqual(
		replaced.records.books.map((b: any) => b.title),
		['Tide One', 'Tide Two', 'Tide Waters'],
	);
});

test('import previews preserve the source credits and resolve alternate spellings by contributor id', () => {
	const catalog = new Catalog();
	const id = catalog.idFor('authors', 'Ann Vale');
	catalog.authors.set(id, new Contributor('Ann Vale', {external: {hardcover: '123'}}));
	const incoming = new Book({
		title: 'A New Book',
		authors: ['A. Vale'],
		authorExternal: {'A. Vale': {hardcover: '123'}},
	});

	assert.deepEqual(Comparison.compare(catalog, [incoming]).books[0].theirs.authors, ['Ann Vale']);
	assert.deepEqual(Comparison.compare(new Catalog(), [incoming]).books[0].theirs.authors, ['A. Vale']);
	assert.deepEqual(incoming.authorExternal, {'A. Vale': {hardcover: '123'}});
});

test('imports keep same-name contributors with conflicting ids distinct through storage', () => {
	const catalog = new Catalog({
		books: [new Book({title: 'Existing Book', external: {hardcover: '321'}, authors: ['Ann Vale']})],
	});
	const id = catalog.idFor('authors', 'Ann Vale');
	catalog.authors.set(id, new Contributor('Ann Vale', {external: {hardcover: '123'}}));
	const patched = catalog.clone();
	const namesake = {authors: ['Ann Vale'], authorExternal: {'Ann Vale': {hardcover: '999'}}};
	Merger.into(catalog, [new Book({title: 'A New Book', ...namesake})]);
	const stored = Backup.toCatalog(Backup.write(catalog));
	const qualified = stored.books[1].authors[0];
	assert.notEqual(qualified, 'Ann Vale');
	assert.deepEqual(stored.infoByName('authors').get(qualified)?.external, {hardcover: '999'});
	assert.deepEqual(stored.authors.get(id)?.external, {hardcover: '123'});

	const incoming = new Book({title: 'Existing Book', external: {hardcover: '321'}, ...namesake});
	const picked = Comparison.compare(patched, [incoming]).books[0].differences.find(d => d.field === 'a');
	assert.ok(picked);
	Comparison.apply(patched, [incoming], {take: new Set(), patch: new Set([picked.key])});
	const storedPatch = Backup.toCatalog(Backup.write(patched));
	assert.deepEqual(storedPatch.books[0].authors, [qualified]);
	assert.deepEqual(storedPatch.infoByName('authors').get(qualified)?.external, {hardcover: '999'});
});

test('sync resolves new credits against a contributor deleted on another device', () => {
	const original = new Catalog({
		books: [new Book({title: 'Existing Book', authors: ['Ann Vale', 'Cy Hale']})],
	});
	const base = Backup.write(original);
	const local = original.clone();
	local.books.push(new Book({title: 'A New Book', authors: ['Ann Vale']}));
	const remote = original.clone();
	remote.removeEntry('authors', remote.idFor('authors', 'Ann Vale'));
	remote.books.push(new Book({title: 'An Unrelated Book', authors: ['Cy Hale']}));
	const mine = Backup.write(local),
		theirs = Backup.write(remote);

	assert.deepEqual(CatalogSync.combine(base, mine, theirs).conflicts, ['"A New Book"']);
	const keep = (preference: 'mine' | 'theirs') =>
		CatalogRecords.toCatalog(CatalogSync.combine(base, mine, theirs, preference).records);
	assert.deepEqual(keep('mine').books.find(b => b.title === 'A New Book')?.authors, ['Ann Vale']);
	assert.deepEqual(
		keep('theirs').books.map(b => b.title),
		['Existing Book', 'An Unrelated Book'],
	);
	assert.deepEqual(keep('mine').books[0].authors, ['Cy Hale']);
	assert.ok(keep('mine').books.some(b => b.title === 'An Unrelated Book'));
});

test('a failed replacement rolls back the catalog clear along with the new records', async () => {
	const factory = new FakeIndexedDB();
	const db = await CatalogDatabase.open(asIndexedDB(factory), undefined, asKeyRange);
	const original = CatalogRecords.fromCatalog(
		new Catalog({books: [new Book({title: 'Existing Book', authors: ['Ann Vale']})]}),
	);
	const {revision} = await db.save(CatalogRecords.changes(new Map(), original), null);
	const prior = await db.load();
	const incoming = CatalogRecords.fromCatalog(
		new Catalog({books: [new Book({title: 'Replacement', authors: ['Ann Vale']})]}),
	);
	const duplicate = {...incoming.contributors[0], id: 'duplicate-contributor'};
	const invalid = {...incoming, contributors: [...incoming.contributors, duplicate]};
	await assert.rejects(db.save(CatalogRecords.changes(new Map(), invalid), revision, true));
	assert.deepEqual(await db.load(), prior);
	await db.save(CatalogRecords.changes(new Map(), incoming), revision, true);
	assert.deepEqual(
		(await db.load())?.records.books.map(b => b.title),
		['Replacement'],
	);
	db.close();
});

// ------------------------------------------------------------------ stats
test('stats: each value counts the books, editions, series and people without it', () => {
	const shared = {ext: {'audible.com': 'B0LANTERN3'}, n: ['Cy Hale'], p: ['Tern Press']};
	const catalog = Backup.toCatalog({
		books: [
			{t: 'Lantern Coast 1-2', a: ['Ann Vale'], s: 'Lantern Coast', sn: '1-2', e: [shared]},
			{t: 'The Tidewright', a: ['Ann Vale'], s: 'Lantern Coast', sn: '1', r: ['2024-03-01'], e: [shared]},
			{t: 'Salt and Ember', a: ['Bo Reyes'], g: ['Fantasy'], pl: ['Gullhaven'], ext: {goodreads: '42'}},
		],
		seriesInfo: {'Lantern Coast': {total: 3, ext: {hardcover: 'lantern-coast'}}},
		authors: {'Bo Reyes': {bio: 'Writes.'}},
		places: {Gullhaven: {in: ['Emberlands'], ext: {wikidata: 'Q42'}}},
	});
	catalog.assignIds();
	const stats = new CatalogStats(catalog);
	const sections = Object.fromEntries(
		stats
			.sections()
			.map(s => [
				s.kind,
				[s.total, Object.fromEntries(s.rows.map((r: any) => [r.key, r.missing.map((x: any) => x.name)]))],
			]),
	);
	assert.deepEqual(sections.books, [
		3,
		{
			external: [],
			editions: ['Salt and Ember'],
			genres: ['Lantern Coast 1-2', 'The Tidewright'],
			places: ['Lantern Coast 1-2', 'The Tidewright'],
			read: ['Lantern Coast 1-2', 'Salt and Ember'],
		},
	]);
	// the box set's edition is counted once
	assert.equal(sections.editions[0], 1);
	assert.deepEqual(sections.editions[1].isbn, ['Lantern Coast 1-2']);
	assert.deepEqual(sections.editions[1].asin, []);
	assert.deepEqual(sections.series, [1, {external: [], total: [], status: ['Lantern Coast']}]);
	// people without info lack everything
	assert.deepEqual(sections.authors, [2, {external: ['Ann Vale', 'Bo Reyes'], bio: ['Ann Vale']}]);
	assert.deepEqual(sections.narrators, [1, {external: ['Cy Hale'], bio: ['Cy Hale']}]);
	// a place named only as another's part counts too
	assert.deepEqual(sections.places, [2, {external: ['Emberlands']}]);
	// entries are known by the page they link to: a book's id for an edition
	assert.equal(stats.sections()[1].rows[0].missing.length, 0);
	assert.equal(stats.sections()[0].rows[1].missing[0].id, catalog.books[2].id);
	assert.equal(stats.sections()[2].rows[2].missing[0].id, catalog.idFor('series', 'Lantern Coast'));

	const counts = Object.fromEntries(stats.byCatalog().map(c => [c.group.key, c.counts]));
	assert.deepEqual(counts.audible, {
		books: 2,
		editions: 1,
		series: 0,
		authors: 0,
		narrators: 0,
		publishers: 0,
		places: 0,
	});
	assert.deepEqual(counts.goodreads, {
		books: 1,
		editions: 0,
		series: 0,
		authors: 0,
		narrators: 0,
		publishers: 0,
		places: 0,
	});
	assert.equal(counts.wikidata.places, 1);
	assert.equal(counts.hardcover.series, 1);
	assert.equal(counts.wikidata.books, 0);
});

test("a book's length is its editions' one length, which its progress and its listens' hours go by", () => {
	assert.equal(Book.oneLength([642, undefined, 642]), 642, 'editions without one, or with the same, agree');
	assert.equal(Book.oneLength([642, 701]), null, 'two narrations of other lengths give no one length');
	assert.equal(Book.oneLength([undefined, 0]), null);
	const b = Book.fromJSON({t: 'Tide One', a: ['Ann Vale'], cr: {at: 3600}, e: [{len: 120}, {n: ['Cy Hale']}]});
	assert.equal(b.oneLength(), 120);
	assert.equal(b.progress(), 0.5);
});

test('listens: each date counts, a partial one in its year, with the hours where the length is known', () => {
	const sums = CatalogStats.listens(
		[
			{read: ['2023-06-02', '2025-11-20'], minutes: 642},
			{read: ['2023-07'], minutes: null},
			{read: ['2022', 'someday'], minutes: 90},
			{read: [], minutes: 600},
		],
		'2026',
	);
	assert.deepEqual(
		sums.all,
		{year: '', listens: 4, minutes: 642 * 2 + 90, unknown: 1},
		'a date that is none is left out',
	);
	// every year from the first to this one, a year without a listen as none
	assert.deepEqual(
		sums.years.map(y => [y.year, y.listens, y.minutes, y.unknown]),
		[
			['2022', 1, 90, 0],
			['2023', 2, 642, 1],
			['2024', 0, 0, 0],
			['2025', 1, 642, 0],
			['2026', 0, 0, 0],
		],
	);
	assert.deepEqual(sums.thisYear, {year: '2026', listens: 0, minutes: 0, unknown: 0});
	assert.deepEqual(CatalogStats.listens([], '2026'), {
		all: {year: '', listens: 0, minutes: 0, unknown: 0},
		years: [],
		thisYear: {year: '2026', listens: 0, minutes: 0, unknown: 0},
	});
	// a tally counts each book once per name, without the books left out, most first, then by name
	assert.deepEqual(
		CatalogStats.tally(
			[
				['Fantasy', 'b1'],
				['Cozy', 'b2'],
				['Fantasy', 'b1'],
				['Fantasy', 'b3'],
				['Adventure', 'b3'],
				['Adventure', 'b4'],
			],
			new Set(['b4']),
		),
		[
			{name: 'Fantasy', books: 2},
			{name: 'Adventure', books: 1},
			{name: 'Cozy', books: 1},
		],
	);
});

test('listening is read from the indexes and the dated books alone: listens, hours, this year, and the books listened to by narrator, author and genre', async () => {
	const catalog = Backup.toCatalog({
		books: [
			{
				t: 'Tide One',
				a: ['Ann Vale'],
				s: 'Tides',
				sn: '1',
				g: ['Fantasy', 'Adventure'],
				r: ['2024-03-01', '2026-01-09'],
				e: [{len: 600, n: ['Cy Hale']}, {n: ['Dee Holt']}],
			},
			{t: 'Tide Two', a: ['Ann Vale'], s: 'Tides', sn: '2', g: ['Fantasy'], r: ['2024'], e: [{n: ['Cy Hale']}]},
			// no date: listened to, when is unknown
			{t: 'Tide Three', a: ['Ann Vale'], s: 'Tides', sn: '3', g: ['Fantasy'], e: [{len: 500, n: ['Cy Hale']}]},
			// listened to for the first time now, so not yet
			{t: 'Salt Song', a: ['Bo Reyes'], g: ['Mystery'], cr: {at: 60}, e: [{len: 300, n: ['Dee Holt']}]},
			// a box set, whose titles count instead
			{t: 'Tides 1-2', a: ['Ann Vale'], s: 'Tides', sn: '1-2', g: ['Fantasy'], e: [{n: ['Cy Hale']}]},
		],
	});
	const reader = new MemoryReader(CatalogRecords.fromCatalog(catalog));
	const sums = await CatalogStats.readListening(reader as any, '2026');
	assert.deepEqual(sums.all, {year: '', listens: 3, minutes: 1200, unknown: 1});
	assert.deepEqual(
		sums.years.map(y => [y.year, y.listens]),
		[
			['2024', 2],
			['2025', 0],
			['2026', 1],
		],
	);
	assert.deepEqual(sums.thisYear, {year: '2026', listens: 1, minutes: 600, unknown: 0});
	assert.deepEqual([sums.books, sums.listened, sums.dated], [5, 3, 2]);
	const names = (tallies: any[]) => tallies.map(t => [t.name, t.books]);
	assert.deepEqual(names(sums.narrators), [
		['Cy Hale', 3],
		['Dee Holt', 1],
	]);
	assert.equal(sums.narrators[0].id, catalog.idFor('narrators', 'Cy Hale'), "a person's id, for their page");
	assert.deepEqual(names(sums.authors), [['Ann Vale', 3]]);
	assert.deepEqual(names(sums.genres), [
		['Fantasy', 3],
		['Adventure', 1],
	]);
	assert.deepEqual(await CatalogStats.readYear(reader as any, '2024'), {
		year: '2024',
		listens: 2,
		minutes: 600,
		unknown: 1,
	});
});

test('DeviceSetup writes settings into a link and reads back only what each setting holds', () => {
	const settings = {
		server: {url: 'https://catalog-proxy.example.workers.dev', key: 'right-key'},
		passphrase: 'sea glass lantern ö',
		keys: {hardcover: 'tok-123'},
	};
	const link = DeviceSetup.link('https://reader.example/import.html#old', settings);
	assert.match(link, /^https:\/\/reader\.example\/import\.html#setup=[\w-]+$/);
	assert.deepEqual(DeviceSetup.fromHash(link.slice(link.indexOf('#'))), settings);
	assert.deepEqual(DeviceSetup.fromHash(link.slice(link.indexOf('#') + 1)), settings, 'with or without the #');
	// other addresses, garbage and empty settings hold none
	for (const hash of ['', '#book=1', '#setup=', '#setup=!!!', `#setup=${DeviceSetup.encode([1] as any)}`])
		assert.equal(DeviceSetup.fromHash(hash), null, hash);
	assert.equal(DeviceSetup.fromHash(`#setup=${DeviceSetup.encode({})}`), null);
	// a value that isn't what its setting holds is left out
	const odd = DeviceSetup.encode({
		server: {url: 'https://x.example'},
		passphrase: 5,
		keys: {hardcover: 'tok', audiobookdb: 7},
	} as any);
	assert.deepEqual(DeviceSetup.fromHash(`#setup=${odd}`), {keys: {hardcover: 'tok'}});
	assert.ok(DeviceSetup.isEmpty({keys: {}}));
});

test('an edition may have several publishers: a list of names, typed with commas, "&" and "and" kept in a name', () => {
	assert.deepEqual(Text.splitPublishers('Gull Audio, Wren & Finch Sound; Tern and Pike Press'), [
		'Gull Audio',
		'Wren & Finch Sound',
		'Tern and Pike Press',
	]);
	assert.deepEqual(Text.splitPublishers('Gull Audio, Inc., Tern Press Ltd, Gull Audio, Inc.'), [
		'Gull Audio, Inc.',
		'Tern Press Ltd',
	]);
	const two = E({ext: {'audible.com': 'B0X'}, p: ['Gull Audio', 'Wren & Finch Sound']});
	assert.deepEqual(two.publishers, ['Gull Audio', 'Wren & Finch Sound']);
	assert.equal(two.format(), 'ASIN audible.com B0X; Publishers Gull Audio, Wren & Finch Sound');
	assert.equal(two.fields().p, 'Gull Audio, Wren & Finch Sound');
	assert.deepEqual(json(Edition.fromFields(two.fields()).editions), [json(two)]);
	assert.deepEqual(json(Edition.fromFields({p: ' Gull  Audio ,, Tern Press '}).editions), [
		{p: ['Gull Audio', 'Tern Press']},
	]);
	// a publisher whose own name has a comma, known to the edition or the catalog, is kept whole
	const known = ['Tern Press, Harbor Division'];
	assert.deepEqual(Text.splitPublishers('Tern Press, Harbor Division, Gull Audio', known), [
		'Tern Press, Harbor Division',
		'Gull Audio',
	]);
	assert.deepEqual(Text.splitPublishers('Gull Audio, Tern Press', known), ['Gull Audio', 'Tern Press']);
	const comma = E({ext: {'audible.com': 'B0X'}, p: ['Tern Press, Harbor Division']});
	assert.deepEqual(json(Edition.fromFields(comma.fields(), comma.publishers).editions), [json(comma)]);
	assert.deepEqual(Edition.parse(comma.format(), known).editions[0].publishers, known);
	const split = Book.fromJSON({
		t: 'A',
		a: ['B'],
		e: [{ext: {'audible.com': 'B0X'}, isbn: '9780000000002', p: ['Tern Press, Harbor Division']}],
	});
	split.splitEdition(0, ['isbn'], ['p']);
	assert.deepEqual(
		split.editions.map(e => e.publishers),
		[known, known],
	);
	// the Check wants a list, tidy, of names
	assert.deepEqual(json(Edition.tidyJSON({p: [' Gull  Audio', 'A.B. Sound', 'Gull Audio']})), {
		p: ['Gull Audio', 'A.B. Sound'],
	});
	const errors = Check.check({books: [book('A', 'B', ed({p: 'Gull Audio'}, {d: '2020', p: []}))]} as any).errors;
	assert.deepEqual(
		errors.filter((e: any) => /'p'/.test(e)),
		[
			"book #0 ('A') edition #1: 'p' must be a non-empty list of publishers' names",
			"book #0 ('A') edition #2: 'p' must be a non-empty list of publishers' names",
		],
	);
	// an import fills in an edition's publishers only when it has none
	const books = [book('A', 'B', ed({ext: {'audible.com': 'B1'}}, {ext: {'audible.com': 'B2'}, p: ['Gull Audio']}))];
	merge(books, [
		book(
			'A',
			'B',
			ed({ext: {'audible.com': 'B1'}, p: ['Tern Press']}, {ext: {'audible.com': 'B2'}, p: ['Tern Press']}),
		),
	]);
	assert.deepEqual(
		books[0].e.map((x: any) => x.p),
		[['Tern Press'], ['Gull Audio']],
	);
	// Goodreads keeps one publisher: the first
	const rows = Csv.parse(new GoodreadsExporter().write(Bs([book('A', 'B', ed(json(two)))])).text);
	assert.equal(rows[0].Publisher, 'Gull Audio');
});

test("a co-published book is each publisher's, and renaming or removing one leaves the other", () => {
	const catalog = new Catalog({
		books: Bs([
			book('Apple Hill', 'Ann Vale', ed({ext: {'audible.com': 'B1'}, p: ['Gull Audio', 'Tern Press']})),
			book('Brine Tide', 'Ann Vale', ed({p: ['Tern Press']})),
		]),
	});
	catalog.assignIds();
	assert.deepEqual(
		catalog.works('publishers', 'Gull Audio').titles.map(b => b.title),
		['Apple Hill'],
	);
	assert.deepEqual(
		catalog.works('publishers', 'Tern Press').titles.map(b => b.title),
		['Apple Hill', 'Brine Tide'],
	);
	const records = CatalogRecords.fromCatalog(catalog);
	const pubIds = ['Gull Audio', 'Tern Press'].map(n => catalog.nameIds.publishers.get(n));
	assert.deepEqual(records.editions[0].publisherIds, pubIds);
	assert.deepEqual(
		records.credits
			.filter((c: any) => c.kind === 'publisher')
			.map((c: any) => [c.contributorId, c.bookId])
			.sort(),
		[
			[pubIds[0], catalog.books[0].id],
			[pubIds[1], catalog.books[0].id],
			[pubIds[1], catalog.books[1].id],
		].sort(),
	);
	assert.deepEqual(
		records.contributors.filter(c => c.kind === 'publisher').map(c => [c.name, c.bookCount]),
		[
			['Gull Audio', 1],
			['Tern Press', 2],
		],
	);
	assert.equal(catalog.renameEntry('publishers', 'Gull Audio', 'Gull House Audio'), 1);
	assert.deepEqual(catalog.books[0].editions[0].publishers, ['Gull House Audio', 'Tern Press']);
	// renamed to the other one, it is there once
	catalog.renameEntry('publishers', 'Gull House Audio', 'Tern Press');
	assert.deepEqual(catalog.books[0].editions[0].publishers, ['Tern Press']);
	catalog.removeEntry('publishers', pubIds[1]!);
	assert.deepEqual(
		catalog.books.map(b => b.editions[0].publishers),
		[[], []],
	);
});

test('publishers from before an edition could have several: a version 1 name, a version 3 id and an old record each become a list of one', () => {
	// version 1 kept one name, which is never split
	const v1 = Backup.toCatalog({books: [book('A', 'B', ed({p: 'Wren & Finch, Inc.'}))]});
	assert.deepEqual(v1.books[0].editions[0].publishers, ['Wren & Finch, Inc.']);
	// version 3 kept one id, `publisherId`
	const catalog = new Catalog({books: Bs([book('A', 'B', ed({ext: {'audible.com': 'B1'}, p: ['Gull Audio']}))])});
	const v4 = json(Backup.write(catalog));
	const [edId] = Object.keys(v4.editions);
	const pubId = v4.editions[edId].publisherIds[0];
	const v3 = json(v4);
	v3.version = 3;
	delete v3.editions[edId].publisherIds;
	v3.editions[edId].publisherId = pubId;
	assert.deepEqual(Backup.read(v3).books[0].editions[0].publishers, ['Gull Audio']);
	assert.deepEqual(Backup.records(v3).editions[0].publisherIds, [pubId]);
	// ...which a version 4 backup has no place for
	const odd = json(v3);
	odd.version = 4;
	assert.throws(() => Backup.read(odd), /has a field no backup has: 'publisherId'/);
	// a stored record from before database version 5 is read, and saved again in the current shape
	const records = CatalogRecords.fromCatalog(catalog);
	const {publisherIds, ...old} = records.editions[0];
	// as an edition was stored before database version 5
	records.editions[0] = {...old, publisherId: publisherIds[0]} as any;
	assert.ok(CatalogRecords.outdated(records));
	assert.deepEqual(CatalogRecords.toCatalog(records).books[0].editions[0].publishers, ['Gull Audio']);
	assert.deepEqual(
		CatalogRecords.creditsOf(records.books[0], records.editions).map(c => c.kind),
		['author', 'publisher'],
	);
});

test("an edition's exclusion keeps out that edition only, by any of its ids, and can be taken off the list", () => {
	const ex = Exclusions.parse(
		'Edition B0EXCL0001\nedition isbn 9780000000002\nEdition Goodreads 4242\nEdition Hardcover 601',
	);
	assert.deepEqual(ex.entries, [
		'Edition B0EXCL0001',
		'Edition ISBN 9780000000002',
		'Edition Goodreads 4242',
		'Edition Hardcover 601',
	]);
	assert.ok(ex.coversEdition(E({ext: {'audible.co.uk': 'B0EXCL0001'}})), 'an ASIN on any site');
	assert.ok(ex.coversEdition(E({isbn: '9780000000002'})));
	assert.ok(ex.coversEdition(E({ext: {goodreads: '4242'}})));
	assert.ok(ex.coversEdition(E({ext: {hardcover: '601'}})));
	assert.ok(!ex.coversEdition(E({ext: {'audible.com': 'B0OTHER001'}})));
	// it never keeps out a book, as a book's own entry does
	assert.ok(!ex.covers(B({t: 'The Salt Road', a: ['Ann Vale'], e: [{ext: {'audible.com': 'B0EXCL0001'}}]})));
	assert.equal(ex.add('Edition B0EXCL0001'), null, 'already there');
	assert.equal(ex.add('Edition nothing here'), 'Edition nothing here', 'not an id: kept as written');
	assert.ok(ex.unreadable.has('Edition nothing here'));
	// the entries that keep an edition out, one per id
	assert.deepEqual(
		Exclusions.editionEntries(E({ext: {'audible.com': 'B0NEW00001', hardcover: '77'}, isbn: '9780000000019'})),
		['Edition B0NEW00001', 'Edition ISBN 9780000000019', 'Edition Hardcover 77'],
	);
	// taken off, it keeps out nothing more
	assert.ok(ex.remove('Edition B0EXCL0001'));
	assert.equal(ex.remove('Edition B0EXCL0001'), false);
	assert.ok(!ex.coversEdition(E({ext: {'audible.com': 'B0EXCL0001'}})));
	assert.equal(ex.size, 4, 'the three ids left, and the line that is none');
	const catalog = new Catalog({exclusions: Exclusions.parse('B0GONE0001\nGone | Ann Vale')});
	assert.ok(catalog.removeExclusion('Gone | Ann Vale'));
	assert.deepEqual(catalog.exclusions.entries, ['B0GONE0001']);
});

test('an import leaves out an excluded edition, while its book still matches and gains the rest', () => {
	const books = [book('The Salt Road', 'Ann Vale', ed({ext: {'audible.com': 'B0MINE0001'}}))];
	const exclusions = Exclusions.parse('Edition B0EXCL0001');
	const report = merge(
		books,
		[
			book('The Salt Road', 'Ann Vale', {
				r: ['2024-01-02'],
				e: [{ext: {'audible.com': 'B0EXCL0001'}, n: ['Cy Hale']}, {ext: {'audible.co.uk': 'B0UK000001'}}],
			}),
			// a book whose every edition is kept out is not added
			book('Another', 'Ann Vale', ed({ext: {'audible.com': 'B0EXCL0001'}})),
		],
		exclusions,
	);
	assert.equal(report.added.length, 0);
	assert.equal(report.excluded.length, 1);
	assert.deepEqual(books[0].r, ['2024-01-02']);
	assert.deepEqual(
		books[0].e.map((x: any) => x.ext),
		[{'audible.com': 'B0MINE0001', 'audible.co.uk': 'B0UK000001'}],
		"the other edition fills in the book's only one, and the excluded one is nowhere",
	);
});

test("a book's editions are merged, split and removed", () => {
	const b = B({
		t: 'The Salt Road',
		a: ['Ann Vale'],
		e: [
			{uid: 'e1', ext: {'audible.com': 'B0SALT0001'}, n: ['Cy Hale']},
			{uid: 'e2', isbn: '9780000000002', d: '2021-05-01'},
			{uid: 'e3', ext: {'audible.com': 'B0SALT0002'}},
		],
	});
	// two that don't disagree are one, at the first's place, keeping its id
	const joined = b.mergeEditions([1, 0]);
	assert.equal(joined.id, 'e1');
	assert.deepEqual(json(b.editions), [
		{uid: 'e1', ext: {'audible.com': 'B0SALT0001'}, isbn: '9780000000002', n: ['Cy Hale'], d: '2021-05-01'},
		{uid: 'e3', ext: {'audible.com': 'B0SALT0002'}},
	]);
	// two ASINs on one site are two editions
	assert.throws(() => b.mergeEditions([0, 1]), /different ids/);
	// split: the ISBN moves, the narrator is on both
	const split = b.splitEdition(0, ['isbn', 'd'], ['n']);
	assert.equal(split.id, undefined, 'a new edition');
	assert.deepEqual(json(b.editions), [
		{uid: 'e1', ext: {'audible.com': 'B0SALT0001'}, n: ['Cy Hale']},
		{isbn: '9780000000002', n: ['Cy Hale'], d: '2021-05-01'},
		{uid: 'e3', ext: {'audible.com': 'B0SALT0002'}},
	]);
	assert.throws(() => b.splitEdition(2, []), /something of its own/);
	assert.deepEqual(json(b.removeEdition(2)), {uid: 'e3', ext: {'audible.com': 'B0SALT0002'}});
	assert.equal(b.editions.length, 2);
	assert.throws(() => b.removeEdition(5), /no edition 6/);
});

test('links: tidied, kept on books, editions and series, stored, backed up (version 5) and read from version 4', () => {
	assert.equal(Text.tidyLink('  gullwing.example/lanterns '), 'https://gullwing.example/lanterns');
	assert.equal(Text.tidyLink('http://gullwing.example/'), 'http://gullwing.example/');
	assert.equal(Text.tidyLink('//gullwing.example/x'), 'https://gullwing.example/x');
	assert.equal(Text.tidyLink('ftp://gullwing.example/x'), 'ftp://gullwing.example/x');
	assert.deepEqual(Text.parseLinks('gullwing.example/a\n\n https://gullwing.example/a\nhttps://ann-vale.example'), [
		'https://gullwing.example/a',
		'https://ann-vale.example',
	]);
	assert.equal(Text.linkLabel('https://www.gullwing.example/a'), 'gullwing.example');
	// tidied on the way in: no empty list is kept
	assert.deepEqual(Book.tidyJSON({t: 'X', a: ['A'], links: ['  ', 'x.example']}).links, ['https://x.example']);
	assert.equal('links' in Book.tidyJSON({t: 'X', a: ['A'], links: [' ']}), false);
	assert.deepEqual(Edition.tidyJSON({desc: 'UK', links: ['x.example', 'https://x.example']}).links, [
		'https://x.example',
	]);

	const book = B({
		t: 'The Lantern Keeper',
		a: ['Ann Vale'],
		s: 'Lanterns',
		sn: '1',
		links: ['https://gullwing.example/lantern-keeper'],
		e: [{ext: {'audible.com': 'B0LANT0001'}, links: ['https://gullwing.example/lantern-keeper/audio']}],
	});
	assert.deepEqual(json(book).links, ['https://gullwing.example/lantern-keeper']);
	assert.deepEqual(Object.keys(json(book)), ['t', 'a', 's', 'sn', 'links', 'e']);
	assert.equal(book.editions[0].fields().links, 'https://gullwing.example/lantern-keeper/audio');
	// links name nothing imports match by
	assert.ok(!book.keys().some(k => k.includes('gullwing')));
	const catalog = new Catalog({
		books: [book],
		series: new Map([['Lanterns', Series.fromJSON('Lanterns', {links: ['https://gullwing.example/lanterns']})]]),
	});
	const records = CatalogRecords.fromCatalog(catalog);
	assert.deepEqual(records.books[0].links, ['https://gullwing.example/lantern-keeper']);
	assert.deepEqual(records.editions[0].links, ['https://gullwing.example/lantern-keeper/audio']);
	assert.deepEqual(records.series[0].links, ['https://gullwing.example/lanterns']);
	const back = CatalogRecords.toCatalog(records);
	assert.deepEqual(json(back.books[0]), json(book));
	assert.deepEqual(back.seriesInfo('Lanterns')!.links, ['https://gullwing.example/lanterns']);

	const backup = Backup.write(catalog);
	assert.equal(backup.version, Backup.VERSION);
	assert.deepEqual(Object.values(backup.books)[0].links, ['https://gullwing.example/lantern-keeper']);
	assert.deepEqual(Object.values(backup.editions)[0].links, ['https://gullwing.example/lantern-keeper/audio']);
	assert.deepEqual(Object.values(backup.series)[0].links, ['https://gullwing.example/lanterns']);
	const read = Backup.read(json(backup));
	assert.deepEqual(json(read.books[0]), json(book));
	assert.deepEqual(read.series!.get('Lanterns')!.links, ['https://gullwing.example/lanterns']);
	// a version 4 backup has none, and reads as it is
	const v4 = json(backup);
	v4.version = 4;
	for (const store of ['books', 'editions', 'series'])
		for (const rec of Object.values<any>(v4[store])) delete rec.links;
	const old = Backup.read(v4);
	assert.deepEqual(old.books[0].links, []);
	assert.deepEqual(old.books[0].editions[0].links, []);
	// a link that isn't text has no place in a record
	const odd = json(backup);
	Object.values<any>(odd.books)[0].links = [5];
	assert.throws(() => Backup.read(odd), /links is not a list of addresses/);
	// the name-keyed shape (Catalog.toJSON) keeps them under `links` too
	const byName = json(catalog);
	assert.deepEqual(byName.seriesInfo.Lanterns.links, ['https://gullwing.example/lanterns']);
	assert.deepEqual(json(Backup.read(byName).books[0]), json(book));
});

test("links: merging books, joining editions and taking in another tab's save combine them, each once", () => {
	const a = B({
		t: 'Salt Road',
		a: ['Ann Vale'],
		links: ['https://gullwing.example/salt-road'],
		e: [{ext: {'audible.com': 'B0SALT0001'}, links: ['https://gullwing.example/a']}],
	});
	const b = B({
		t: 'Salt Road',
		a: ['Ann Vale'],
		links: ['https://ann-vale.example/salt-road', 'https://gullwing.example/salt-road'],
		e: [{ext: {goodreads: '4242'}, links: ['https://gullwing.example/a', 'https://gullwing.example/b']}],
	});
	const merged = Book.merge([a, b], {joinEditions: true});
	assert.deepEqual(merged.links, ['https://gullwing.example/salt-road', 'https://ann-vale.example/salt-road']);
	assert.deepEqual(merged.editions[0].links, ['https://gullwing.example/a', 'https://gullwing.example/b']);
	const joined = Edition.join([a.editions[0], b.editions[0]]);
	assert.deepEqual(joined.links, ['https://gullwing.example/a', 'https://gullwing.example/b']);
	// splitting an edition leaves its links on the part kept
	const c = B({t: 'X', a: ['A'], e: [{ext: {'audible.com': 'B0X', goodreads: '77'}, links: ['https://x.example']}]});
	c.splitEdition(0, ['ext:goodreads']);
	assert.deepEqual(json(c.editions), [
		{ext: {'audible.com': 'B0X'}, links: ['https://x.example']},
		{ext: {goodreads: '77'}},
	]);

	// another tab added a link to a book; this one changed another book
	const base = CatalogRecords.fromCatalog(
		new Catalog({books: [B({t: 'Salt Road', a: ['Ann Vale']}), B({t: 'Tide', a: ['Ann Vale']})]}),
	);
	const saved = CatalogRecords.snapshot(base);
	const theirs = CatalogRecords.toCatalog(base),
		mine = CatalogRecords.toCatalog(base);
	theirs.books[0].links = ['https://gullwing.example/salt-road'];
	mine.books[1].genres = ['Fantasy'];
	const {records, conflicts} = CatalogRecords.merge(
		saved,
		CatalogRecords.fromCatalog(mine),
		CatalogRecords.fromCatalog(theirs),
	);
	assert.deepEqual(conflicts, []);
	const out = CatalogRecords.toCatalog(records).books;
	assert.deepEqual([out[0].links, out[1].genres], [['https://gullwing.example/salt-road'], ['Fantasy']]);
});

test("links: the Check notes one that is no web address, one listed twice, and a catalog's page", () => {
	const {errors, warnings} = Check.validate(
		[
			{
				t: 'Salt Road',
				a: ['Ann Vale'],
				links: ['mailto:ann@vale.example', 'https://gullwing.example/a', 'https://gullwing.example/a'],
				e: [{desc: 'UK edition', links: ['https://www.goodreads.com/book/show/4242']}],
			},
			{t: 'Tide', a: ['Ann Vale'], links: []},
		],
		{Lanterns: {total: 3, status: 'ongoing', links: ['https://www.goodreads.com/series/1234']}},
	);
	assert.deepEqual(errors, [
		"book #0 ('Salt Road'): link 'mailto:ann@vale.example' must be a web address starting with http:// or https://",
		"book #1 ('Tide'): 'links' must be a non-empty list of web addresses",
	]);
	assert.deepEqual(warnings, [
		"book #0 ('Salt Road'): lists the link 'https://gullwing.example/a' twice",
		"book #0 ('Salt Road') edition #1: link 'https://www.goodreads.com/book/show/4242' is a page on Goodreads; keep its id '4242' instead",
		"series-info['Lanterns']: link 'https://www.goodreads.com/series/1234' is a page on Goodreads; keep its id '1234' instead",
	]);
});

test('series numbers are read one way: a number, a range, and a box set of whole numbers', () => {
	assert.deepEqual(Series.bounds('3'), [3, 3]);
	assert.deepEqual(Series.bounds(' 4-6 '), [4, 6]);
	assert.deepEqual(Series.bounds('2.5'), [2.5, 2.5]);
	assert.equal(Series.bounds('one'), null);
	assert.deepEqual(Series.range('1.5-3'), [1.5, 3]);
	assert.equal(Series.range('3-1'), null);
	assert.equal(Series.range('3'), null);
	assert.deepEqual(Series.wholeRange('1-3'), [1, 3]);
	assert.equal(Series.wholeRange('1.5-3'), null);
	assert.deepEqual(
		Series.missingNumbers(
			[book('A', 'B', {s: 'S', sn: '1-2'}), book('C', 'B', {s: 'S', sn: '3.5'})].map(b => Book.fromJSON(b)),
			4,
		),
		[3, 4],
	);
});

test('a stored value that is not what its key holds is kept aside, for books and editions alike', () => {
	assert.ok(Text.nonEmpty(' x') && !Text.nonEmpty(' ') && !Text.nonEmpty(3));
	assert.ok(Text.isNameList(['Ann']) && !Text.isNameList([]) && !Text.isNameList(['Ann', '']));
	const b = Book.fromJSON({t: 'Lantern Road', a: 'Ann Vale', sn: 3, x: 1});
	assert.deepEqual(b.authors, []);
	assert.equal(b.number, undefined);
	assert.deepEqual(b.extra, {a: 'Ann Vale', sn: 3, x: 1});
	b.set('a', ['Ann Vale']);
	assert.deepEqual(JSON.parse(JSON.stringify(b)), {t: 'Lantern Road', a: ['Ann Vale'], sn: 3, x: 1});
	const ed = Edition.fromJSON({n: [], len: '10h', d: '2021'});
	assert.deepEqual(ed.toJSON(), {n: [], d: '2021', len: '10h'});
	assert.equal(ed.released, '2021');
	assert.deepEqual(Object.keys(ed.extra), ['n', 'len']);
});

test('a catalog says what its ids can do, so nothing else names it', () => {
	// ids several sites share: any Audible or Amazon site's, also one not listed
	assert.equal(ExternalCatalog.siteFamily('audible.co.uk')!.idName, 'ASIN');
	assert.equal(ExternalCatalog.siteFamily('amazon.xx')!.key, 'asin');
	assert.equal(ExternalCatalog.siteFamily('goodreads'), null);
	assert.deepEqual(
		ExternalCatalog.SITE_FAMILIES.map(f => f.key),
		['asin'],
	);
	// what an id is called, with or without a definition of its family
	assert.deepEqual(['asin', 'goodreads', 'openlibrary'].map(ExternalCatalog.idName), [
		'ASIN',
		'Goodreads id',
		'Open Library id',
	]);
	// the exclusions list's entries, and the marks' prefixes
	assert.equal(ExternalCatalog.exclusionEntry('asin', ' B0TIDEWAT1 '), 'B0TIDEWAT1');
	assert.equal(ExternalCatalog.exclusionEntry('goodreads', '4242'), 'Goodreads 4242');
	assert.equal(ExternalCatalog.exclusionEntry('goodreads', 'x'), null);
	assert.equal(ExternalCatalog.exclusionEntry('openlibrary', 'OL1M'), null);
	assert.deepEqual(['asin', 'hardcover', 'isfdb'].map(ExternalCatalog.markPrefix), ['id', 'hc', 'isfdb']);
	// the ids its client can look up, by the catalog's key or its group's
	assert.ok(ExternalCatalog.looksUp('hardcover', 'book') && ExternalCatalog.looksUp('hardcover', 'author'));
	assert.ok(!ExternalCatalog.looksUp('hardcover', 'edition') && !ExternalCatalog.looksUp('audible', 'series'));
	assert.equal(CatalogConnectors.client('hardcover'), HardcoverClient);
	assert.equal(CatalogConnectors.client('isfdb'), null);
	// its covers, its icon, and the ids of a record from before they were kept by catalog
	assert.equal(ExternalCatalog.coverOf('amazon.xx'), ExternalCatalog.coverOf('audible.com'));
	assert.equal(ExternalCatalog.coverOf('goodreads'), null);
	assert.deepEqual(Cover.CATALOGS, ['audiobookdb']);
	assert.equal(ExternalCatalog.groupOf('audible.de')!.mark, 'Au');
	assert.deepEqual(
		ExternalCatalog.oldIds({asins: {'audible.com': 'B1'}, goodreadsId: '7', hardcoverId: '9', title: 'T'}),
		{'audible.com': 'B1', goodreads: '7', hardcover: '9'},
	);
	assert.deepEqual(ExternalCatalog.BOOK_MATCHING, ['hardcover']);
	assert.equal(ExternalCatalog.byLabel('GR')!.key, 'goodreads');
	assert.equal(ExternalCatalog.byLabel('open library edition')!.key, 'openlibrary');
});

test('Import & sync gets a card per catalog from the classes listed in CatalogConnectors', () => {
	const panels = CatalogConnectors.panels();
	assert.deepEqual(
		panels.map(p => p.catalog),
		['audible', 'goodreads', 'hardcover', 'audiobookdb'],
	);
	const [audible, goodreads, hardcover, audiobookdb] = panels;
	// an export file's import picks its site where the catalog has several; a catalog compared only on the Edit page says so
	assert.ok(audible.importer!.sites.includes('audible.co.uk') && audible.importer!.title && !audible.exporter);
	assert.ok(!audible.compare && !audible.key && /Edit page/.test(audible.note));
	assert.deepEqual([goodreads.via, goodreads.importer!.sites, goodreads.exporter!.format], ['CSV file', [], 'CSV']);
	// a shelf sync has Compare, and the row of its key as the catalog calls it
	assert.deepEqual([hardcover.via, hardcover.key], ['Online', {name: 'API token', word: 'token', username: false}]);
	assert.deepEqual(
		[audiobookdb.via, audiobookdb.key],
		['Through the proxy', {name: 'API key', word: 'key', username: true}],
	);
	assert.ok(hardcover.compare!.note && audiobookdb.compare!.note && !hardcover.importer);
	// each card's one line on what it does, by what it has
	assert.deepEqual(
		panels.map(p => p.summary),
		[
			'Your library export, as a CSV file',
			'Your library export in, a CSV for its import out',
			'Your shelves there, beside this catalog',
			'Your shelves there, beside this catalog',
		],
	);
});

// ------------------------------------------------------------------ series and people looked up in other catalogs
const noInfo = () => ({external: {}, links: []});
// an answer without its info, as the tests compare it
const answered = (found: any) => found.answers.map((a: any) => [a.source, a.id, a.by]);

test('EntryLookup finds an author by name on Open Library and Wikidata, without an account, as namesakes to tell apart', async () => {
	const catalogs = fakeCatalogs();
	const found = await new EntryLookup(catalogs.fetch, []).find('author', 'Ann Vale', noInfo());
	assert.deepEqual(answered(found), [
		['Open Library', 'OL70A', 'name'],
		['Open Library', 'OL71A', 'name'],
		['Wikidata', 'Q9002', 'name'],
		['Wikidata', 'Q9005', 'name'],
	]);
	assert.deepEqual(
		found.answers.map(a => a.about && en(a.about)),
		[
			'4 works, best known for The Lantern Keeper',
			'1 work, best known for Tide Tables 1988',
			'writer of sea stories',
			'village in a valley',
		],
	);
	assert.deepEqual(found.answers[0].info, {
		// her page on ISFDB, among her links there, is her id there
		external: {
			openlibrary: 'OL70A',
			wikidata: 'Q9002',
			goodreads: '8801',
			'amazon.com': 'B0AUTHOR01',
			isfdb: '3301',
		},
		links: ['https://valereaders.example/'],
		bio: 'Ann Vale writes of tides.\n\nShe lives by an estuary.',
	});
	assert.deepEqual(found.answers[2].info, {
		external: {wikidata: 'Q9002', openlibrary: 'OL70A', goodreads: '8801', isfdb: '3301'},
		links: [],
		url: 'https://annvale.example',
	});
	// the catalogs that need something saved are named, not asked
	assert.deepEqual(found.notes.map(en), [
		'to ask Audible too, save your server on the Import & sync page',
		'to ask AudiobookDB too, save your server on the Import & sync page',
		'to ask Hardcover too, save your Hardcover API token on the Import & sync page',
	]);
	// found by name alone, they may be someone else: everything is offered, nothing is ticked
	const offers = EntryLookup.offers(noInfo(), found.answers);
	assert.ok(offers.length > 6);
	assert.ok(offers.every(o => !o.ticked));
	assert.deepEqual(
		offers.filter(o => o.key === 'bio').map(o => [o.answer, o.value]),
		[
			[0, 'Ann Vale writes of tides.\n\nShe lives by an estuary.'],
			[1, 'Ann Vale edits tide tables.'],
		],
	);
	// a narrator is no author on Open Library, and nobody of that name is nobody
	const narrator = await new EntryLookup(catalogs.fetch, []).find('narrator', 'Hollis Marr', noInfo());
	assert.deepEqual(narrator.answers, []);
	assert.ok(!catalogs.sent.some(url => url.includes('openlibrary.org') && url.includes('Hollis')));
});

test('EntryLookup asks a catalog for the id the entry has there, and the others for the ids that one gives', async () => {
	const catalogs = fakeCatalogs();
	const lookup = new EntryLookup(catalogs.fetch, []);
	const found = await lookup.find('author', 'Ann Vale', {external: {wikidata: 'Q9002'}, links: []});
	// Wikidata by the id kept, and Open Library by the id Wikidata has for it: no search by name
	assert.deepEqual(answered(found), [
		['Open Library', 'OL70A', 'id'],
		['Wikidata', 'Q9002', 'id'],
	]);
	assert.ok(!catalogs.sent.some(url => /search/.test(url)));
	const current = {external: {wikidata: 'Q9002'}, links: [], bio: 'Mine.'};
	const offers = EntryLookup.offers(current, found.answers);
	// only what is lacking, each once, the sure ones ticked but the link
	assert.deepEqual(
		offers.map(o => [o.key, o.value, o.answer, o.ticked]),
		[
			['id:openlibrary', 'OL70A', 0, true],
			['id:goodreads', '8801', 0, true],
			['id:amazon.com', 'B0AUTHOR01', 0, true],
			['id:isfdb', '3301', 0, true],
			['link:https://valereaders.example/', 'https://valereaders.example/', 0, false],
			['url', 'https://annvale.example', 1, true],
		],
	);
	// only what is picked is put in, into a copy, and nothing the entry has is replaced
	const {info, added} = EntryLookup.apply(
		current,
		offers.filter(o => o.ticked && o.key !== 'id:isfdb'),
	);
	assert.deepEqual(info, {
		bio: 'Mine.',
		url: 'https://annvale.example',
		external: {wikidata: 'Q9002', openlibrary: 'OL70A', goodreads: '8801', 'amazon.com': 'B0AUTHOR01'},
		links: [],
	});
	assert.equal(added.length, 4);
	assert.deepEqual(
		current,
		{external: {wikidata: 'Q9002'}, links: [], bio: 'Mine.'},
		'what was given is not changed',
	);
	const taken = EntryLookup.apply({external: {goodreads: '1'}, links: [], url: 'https://mine.example'}, [
		{key: 'url', field: 'url', value: 'https://annvale.example', answer: 0, ticked: true},
		{key: 'id:goodreads', field: 'id', catalog: 'goodreads', value: '8801', answer: 0, ticked: true},
		{key: 'bio', field: 'bio', value: 'One.', answer: 0, ticked: true},
		{key: 'bio', field: 'bio', value: 'Two.', answer: 1, ticked: true},
	]);
	assert.deepEqual(taken.info, {external: {goodreads: '1'}, links: [], url: 'https://mine.example', bio: 'One.'});
	assert.deepEqual(
		taken.added.map(o => o.value),
		['One.'],
	);
	// an id the catalog doesn't have is no answer, and its books or name are tried instead
	const gone = await lookup.find('author', 'Ann Vale', {external: {openlibrary: 'OL999A'}, links: []}, [
		B(book('The Lantern Keeper', 'Ann Vale', {ext: {openlibrary: 'OL900W', wikidata: 'Q9001'}})),
	]);
	assert.deepEqual(answered(gone), [
		['Open Library', 'OL70A', 'books'],
		['Wikidata', 'Q9002', 'books'],
	]);
});

test('EntryLookup finds a series and its people on the catalogs their books are in: Audible, AudiobookDB, Hardcover', async () => {
	const proxy = fakeProxyCatalogs();
	const hc = fakeHardcover(hardcoverState());
	const lookup = new EntryLookup(
		fakeCatalogs().fetch,
		[new HardcoverClient(hc.fetch, 'tok-123', async () => {})],
		proxy.route,
	);
	const books = [
		B(
			book('Tidewater', 'Ann Vale', {
				s: 'Gull Isle',
				sn: '1',
				ext: {hardcover: '77', audiobookdb: 'LnTrnKpr2xYz'},
				e: [{ext: {'audible.com': 'B0LANTERN2'}, n: ['Hollis Marr'], p: ['Gullwing Audio']}],
			}),
		),
	];
	const series = await lookup.find('series', 'Gull Isle', noInfo(), books);
	assert.deepEqual(answered(series), [
		['Audible', 'B0SERIES02', 'books'],
		['AudiobookDB', 'SrsGullIsle1', 'books'],
		['Hardcover', '3102', 'books'],
		['Wikidata', 'Q9003', 'name'],
	]);
	assert.deepEqual(series.notes, []);
	assert.deepEqual(series.answers[0].info, {external: {'audible.com': 'B0SERIES02'}, links: []});
	assert.deepEqual(series.answers[2].info, {external: {hardcover: '3102'}, links: [], total: 3, status: 'complete'});
	assert.deepEqual(
		EntryLookup.offers(noInfo(), series.answers).map(o => [o.key, o.value, o.ticked]),
		[
			['id:audible.com', 'B0SERIES02', true],
			['id:audiobookdb', 'SrsGullIsle1', true],
			['total', 3, true],
			['status', 'complete', true],
			['id:hardcover', '3102', true],
			['id:wikidata', 'Q9003', false],
			['id:goodreads', '6611', false],
		],
	);
	// a series kept as too long to count is offered no count
	assert.ok(
		!EntryLookup.offers({total: 'many', external: {}, links: []}, series.answers).some(o => o.key === 'total'),
	);
	// an author: her ASIN from Audible's products, her description and id from AudiobookDB, her bio from Hardcover
	const author = await lookup.find('author', 'Ann Vale', noInfo(), books);
	assert.deepEqual(answered(author), [
		['Audible', 'B0AUTHOR01', 'books'],
		['AudiobookDB', 'PrsnAuth0000', 'books'],
		['Hardcover', '4103', 'books'],
		['Open Library', 'OL70A', 'name'],
		['Open Library', 'OL71A', 'name'],
		['Wikidata', 'Q9002', 'name'],
		['Wikidata', 'Q9005', 'name'],
	]);
	assert.equal(author.answers[1].info.bio, 'Ann Vale writes of the sea.');
	assert.equal(author.answers[2].info.bio, 'Ann Vale grew up on a tidal island.');
	assert.equal(en(author.answers[2].about), '3 books');
	// of the bios the first sure one is ticked
	assert.deepEqual(
		EntryLookup.offers(noInfo(), author.answers)
			.filter(o => o.key === 'bio')
			.map(o => [o.answer, o.ticked]),
		[
			[1, true],
			[2, false],
			[3, false],
			[4, false],
		],
	);
	// a narrator is found on the releases of the books; Audible keeps narrators by name, so it has no id to give
	const narrator = await lookup.find('narrator', 'Hollis Marr', noInfo(), books);
	assert.deepEqual(answered(narrator), [['AudiobookDB', 'PrsnNarr0000', 'books']]);
	assert.deepEqual(narrator.answers[0].info, {
		external: {audiobookdb: 'PrsnNarr0000'},
		links: [],
		bio: 'Hollis Marr reads aloud.',
	});
	// without the books, by name: only the one credited as a narrator
	const named = await lookup.find('narrator', 'Hollis Marr', noInfo());
	assert.deepEqual(answered(named), [['AudiobookDB', 'PrsnNarr0000', 'name']]);
	assert.equal(en(named.answers[0].about), 'credited on The Lantern Keeper');
	// a publisher, on the releases too; and on Hardcover by its name
	const publisher = await lookup.find('publisher', 'Gullwing Audio', noInfo(), books);
	assert.deepEqual(answered(publisher), [['AudiobookDB', 'PblshrGullw1', 'books']]);
	const kestrel = await lookup.find('publisher', 'Kestrel Row Audio', noInfo());
	assert.deepEqual(answered(kestrel), [['Hardcover', '5101', 'name']]);
	assert.equal(en(kestrel.answers[0].about), '12 editions');
	// an entry kept by the name in its Hardcover address is asked for by that name
	const bySlug = await lookup.find('author', 'Wendell Ashcombe', {external: {hardcover: 'w-ashcombe'}, links: []});
	assert.deepEqual(answered(bySlug), [['Hardcover', '4101', 'id']]);
	// nothing but questions was sent
	assert.ok(hc.sent.every(s => s.query.startsWith('query ')));
});

test('EntryLookup offers portraits from four catalogs and independently checks the AudiobookDB original', async () => {
	const catalog = openCatalogState();
	catalog.openLibrary.authors.OL70A.photos = [-1, 1234];
	catalog.wikidata.Q9002.claims.P18 = [{rank: 'preferred', mainsnak: {datavalue: {value: 'Ann Vale.jpg'}}}];
	const catalogs = fakeCatalogs(catalog);
	const hardcover = hardcoverState();
	hardcover.about.authors[4103].image = {url: 'https://hardcover.example/ann.jpg'};
	const hc = fakeHardcover(hardcover);
	const clients = [new HardcoverClient(hc.fetch, 'tok-123', async () => {})];
	let license = 'https://creativecommons.org/licenses/by-sa/4.0/';
	const get = (url: string) =>
		url.startsWith('https://commons.wikimedia.org/')
			? Promise.resolve(commonsPortraitResponse(license))
			: catalogs.fetch(url);
	const proxy = async () =>
		Response.json({
			id: 'AnnValeTest1',
			name: 'Ann Vale',
			images: [
				{url: 'https://cdn.audiobookdb.org/opaque', license: 'cc0-1.0'},
				{
					sourceUrl: 'https://upload.wikimedia.org/wikipedia/commons/3/3f/Ann_Vale.jpg',
					license: 'cc-by-sa-4.0',
				},
			],
		});
	const lookup = new EntryLookup(get, clients, proxy, [
		AudiobookdbSource,
		HardcoverSource,
		OpenLibrarySource,
		WikidataSource,
	]);
	const current = {
		external: {audiobookdb: 'AnnValeTest1', hardcover: '4103', openlibrary: 'OL70A', wikidata: 'Q9002'},
		links: [],
	};
	const found = await lookup.find('author', 'Ann Vale', current);
	const offers = EntryLookup.offers(current, found.answers).filter(offer => offer.field === 'portrait');
	assert.deepEqual(
		offers.map(offer => [offer.portrait?.catalog, offer.value, offer.ticked]),
		[
			['audiobookdb', 'https://upload.wikimedia.org/portrait.jpg', false],
			['hardcover', 'https://hardcover.example/ann.jpg', false],
			['openlibrary', 'https://covers.openlibrary.org/a/id/1234-M.jpg?default=false', false],
			['wikidata', 'https://upload.wikimedia.org/portrait.jpg', false],
		],
	);
	const {info} = EntryLookup.apply(current, offers);
	assert.equal(info.portrait?.attribution, 'Jane Finch');
	assert.equal(info.portrait?.copyright, 'Finch Archive');
	assert.equal(info.portrait?.licenseUrl, license);
	assert.equal(EntryLookup.apply({...current, photo: 'https://mine.example/photo.jpg'}, offers).added.length, 0);

	license = 'https://creativecommons.org/licenses/by-nc/4.0/';
	const restricted = await lookup.find('author', 'Ann Vale', current);
	assert.deepEqual(
		restricted.answers.filter(answer => answer.info.portrait).map(answer => answer.catalog),
		['hardcover', 'openlibrary'],
	);
});

test('EntryLookup asks a source written against BookSource alone, notes the one that fails, and says when none can be asked', async () => {
	class LedgerSource extends BookSource {
		static CATALOG = 'wikidata'; // a catalog whose ids are known, as the ids an answer gives are checked
		static LABEL = 'Ledger';
		static ENTRIES: EntryKind[] = ['series'];
		async entry(kind: EntryKind, id: string) {
			return id === 'Q1'
				? this.answerOf(kind, id, 'Gull Isle', 'id', {total: 4, external: {nowhere: 'x'}})
				: null;
		}
		async findEntries({kind, name}: EntryQuery) {
			return [this.answerOf(kind, 'Q1', name, 'name', {status: 'ongoing', total: -2})];
		}
	}
	class DownSource extends BookSource {
		static CATALOG = 'goodreads';
		static LABEL = 'Down';
		static ENTRIES: EntryKind[] = ['series'];
		async findEntries(): Promise<EntryAnswer[]> {
			throw new Error('out to lunch');
		}
	}
	class KeyedSource extends BookSource {
		static CATALOG = 'isfdb';
		static LABEL = 'Keyed';
		static NEEDS = 'proxy' as const;
		static ENTRIES: EntryKind[] = ['series', 'author'];
	}
	const lookup = new EntryLookup(fakeCatalogs().fetch, [], null, [LedgerSource, DownSource, KeyedSource]);
	const byName = await lookup.find('series', 'Gull Isle', noInfo());
	assert.deepEqual(answered(byName), [['Ledger', 'Q1', 'name']]);
	assert.deepEqual(byName.answers[0].info, {external: {wikidata: 'Q1'}, links: [], status: 'ongoing'});
	assert.deepEqual(byName.notes.map(en), [
		'to ask Keyed too, save your server on the Import & sync page',
		"Down couldn't be asked: out to lunch",
	]);
	const byId = await lookup.find('series', 'Gull Isle', {external: {wikidata: 'Q1'}, links: []});
	assert.deepEqual(byId.answers[0].info, {external: {wikidata: 'Q1'}, links: [], total: 4});
	await assert.rejects(
		lookup.find('author', 'Ann Vale', noInfo()),
		/no catalog can be asked yet: to ask Keyed too, save your server on the Import & sync page$/,
	);
	await assert.rejects(lookup.find('narrator', 'Hollis Marr', noInfo()), /no catalog can be asked about this/);
	// the catalogs listed say which kinds they know
	assert.deepEqual(
		CatalogConnectors.SOURCES.map(Source => [Source.LABEL, Source.ENTRIES.join(' ')]),
		[
			['Audible', 'series author'],
			['AudiobookDB', 'series author narrator publisher'],
			['Hardcover', 'series author narrator publisher'],
			['Open Library', 'author'],
			['Wikidata', 'series author narrator publisher'],
		],
	);
});

// ------------------------------------------------------------------ places
/** A catalog of invented worlds and places: Emberlands' town of Gullhaven, and the open world of the Tide Isles. */
function placesCatalog() {
	return Backup.toCatalog({
		books: [
			{t: 'The Tidewright', a: ['Ann Vale'], pl: ['Gullhaven']},
			{t: 'Salt and Ember', a: ['Bo Reyes'], pl: ['Emberlands', 'Tide Isles']},
			{t: 'A Quiet Harbor', a: ['Cy Hale']},
		],
		places: {
			Gullhaven: {in: ['Emberlands'], note: 'A port town.'},
			Emberlands: {in: ['Ember'], by: ['Ann Vale']},
			'Tide Isles': {in: ['Ember'], by: ['Dee Marsh'], owner: 'Gullwing Games'},
		},
	});
}

test('places: a book is set in some, a place is part of others, and a place implies what it is within', () => {
	const catalog = placesCatalog();
	const book = catalog.books[0];
	assert.deepEqual(book.places, ['Gullhaven']);
	assert.deepEqual(book.toJSON().pl, ['Gullhaven']);
	assert.deepEqual(catalog.placeAncestors('Gullhaven'), ['Emberlands', 'Ember']);
	assert.deepEqual(catalog.placeChildren('Ember'), ['Emberlands', 'Tide Isles']);
	assert.deepEqual(catalog.placeDescendants('Ember'), ['Emberlands', 'Gullhaven', 'Tide Isles']);
	assert.ok(catalog.placeCircle('Emberlands', 'Gullhaven'));
	assert.ok(!catalog.placeCircle('Gullhaven', 'Tide Isles'));
	// a place named only as another's part, and a creator without books, are entries too
	assert.ok(catalog.namesOf('places').has('Ember'));
	assert.ok(catalog.namesOf('authors').has('Dee Marsh'));
	assert.deepEqual(
		catalog.booksOf('places', catalog.idFor('places', 'Emberlands')).map(b => b.title),
		['Salt and Ember'],
	);
	// what the search looks in
	assert.ok(CatalogRecords.searchMatches(CatalogRecords.searchText(book), 'gullhaven'));
});

test('places: tidied, merged as a union, and Book.tidyJSON drops empty names', () => {
	const tidy = Place.tidy('Gullhaven', {
		in: [' Emberlands ', 'Emberlands', 'Gullhaven'],
		by: [],
		owner: ' ',
		note: '',
	});
	assert.deepEqual(tidy!.toJSON(), {in: ['Emberlands']});
	assert.equal(Place.tidy('Gullhaven', {in: ['Gullhaven']}), null);
	const merged = Book.merge([
		new Book({title: 'X', authors: ['A'], places: ['Gullhaven']}),
		new Book({title: 'X', authors: ['A'], places: ['Gullhaven', 'Tide Isles']}),
	]);
	assert.deepEqual(merged.places, ['Gullhaven', 'Tide Isles']);
	assert.deepEqual(Book.tidyJSON({t: 'X', a: ['A'], pl: [' ', '  Gullhaven ']}).pl, ['Gullhaven']);
	assert.equal('pl' in Book.tidyJSON({t: 'X', a: ['A'], pl: ['']}), false);
});

test('places: renaming and removing keep the books and the other places in step', () => {
	const catalog = placesCatalog();
	const id = catalog.idFor('places', 'Emberlands');
	assert.equal(catalog.renameEntry('places', 'Emberlands', 'Ember Coast'), 1);
	assert.equal(catalog.idFor('places', 'Ember Coast'), id);
	assert.deepEqual(catalog.placeInfo('Gullhaven')!.parents, ['Ember Coast']);
	assert.deepEqual(catalog.books[1].places, ['Ember Coast', 'Tide Isles']);
	// renaming an author renames them as a place's creator
	catalog.renameEntry('authors', 'Ann Vale', 'Ann Vale-Hart');
	assert.deepEqual(catalog.placeInfo('Ember Coast')!.creators, ['Ann Vale-Hart']);
	// a removed place's places become part of what it was part of
	const changed = catalog.removeEntry('places', id);
	assert.deepEqual(
		changed.map(b => b.title),
		['Salt and Ember'],
	);
	assert.deepEqual(catalog.books[1].places, ['Tide Isles']);
	assert.deepEqual(catalog.placeInfo('Gullhaven')!.parents, ['Ember']);
	assert.equal(catalog.nameIds.places.has('Ember Coast'), false);
});

test('places: stored as records with ids, backed up (version 6 on) and read back; version 5 has none', () => {
	const catalog = placesCatalog();
	const records = CatalogRecords.fromCatalog(catalog);
	const ids = catalog.nameIds;
	const gull = records.places.find(s => s.name === 'Gullhaven')!;
	assert.deepEqual(gull.parentIds, [ids.places.get('Emberlands')]);
	assert.equal(gull.bookCount, 1);
	assert.equal(gull.note, 'A port town.');
	const isles = records.places.find(s => s.name === 'Tide Isles')!;
	assert.deepEqual(isles.creatorIds, [ids.authors.get('Dee Marsh')]);
	assert.equal(isles.owner, 'Gullwing Games');
	// Ember has no info, but is an entry of its own
	assert.equal(records.places.find(s => s.name === 'Ember')!.parentIds, undefined);
	assert.deepEqual(records.books[0].placeIds, [ids.places.get('Gullhaven')]);
	assert.equal('placeIds' in records.books[2], false);
	assert.ok(records.contributors.some(c => c.name === 'Dee Marsh' && c.bookCount === 0));
	const back = CatalogRecords.toCatalog(records);
	assert.deepEqual(json(back), json(catalog));

	const backup = Backup.write(catalog);
	assert.equal(backup.version, Backup.VERSION);
	assert.deepEqual(
		Object.values(backup.places).find(s => s.name === 'Tide Isles'),
		{
			name: 'Tide Isles',
			parentIds: [ids.places.get('Ember')],
			creatorIds: [ids.authors.get('Dee Marsh')],
			owner: 'Gullwing Games',
		},
	);
	const read = Backup.toCatalog(json(backup));
	assert.deepEqual(json(read), json(catalog));
	// a version 5 backup reads as it is, without places
	const old = {...json(backup), version: 5};
	delete old.places;
	for (const b of Object.values<any>(old.books)) delete b.placeIds;
	assert.equal(Backup.toCatalog(old).nameIds.places.size, 0);
	// two places of one name can't be put together
	const twice = json(backup);
	twice.places.extra = {name: 'Ember'};
	assert.throws(() => Backup.read(twice));
});

test('places: the Check reports a malformed place and one within itself', () => {
	const catalog = placesCatalog();
	assert.deepEqual(Validator.check(catalog, {contributors: true}).errors, []);
	catalog.places.set(catalog.idFor('places', 'Ember'), new Place('Ember', {parents: ['Gullhaven']}));
	const errors = Validator.check(catalog, {contributors: true}).errors.map(e => Text.filled(e, false));
	assert.ok(errors.some(e => e.startsWith("places['Ember']: is within itself")));
	const found = Validator.validatePlaces({X: {in: 'Y', by: ['A'], owner: '', zz: 1}});
	assert.deepEqual(
		found.errors.map(e => Text.filled(e, false)),
		[
			"places['X']: unknown keys ['zz']",
			"places['X']: 'in' must be a non-empty list of places' names",
			"places['X']: 'owner' must be a non-empty string when present",
		],
	);
	const book = Validator.validate([{t: 'X', a: ['A'], pl: []}]);
	assert.equal(Text.filled(book.errors[0], false), "book #0 ('X'): 'pl' must be a non-empty list of places' names");
});

test("places: a Goodreads place and a Wikidata item are a place's ids", () => {
	assert.deepEqual(ExternalCatalog.fromAddress('https://www.goodreads.com/places/123-gullhaven', 'place'), {
		catalog: 'goodreads',
		id: '123',
	});
	assert.equal(ExternalCatalog.url('goodreads', 'place', '123'), 'https://www.goodreads.com/places/123');
	assert.equal(ExternalCatalog.url('wikidata', 'place', 'Q42'), 'https://www.wikidata.org/wiki/Q42');
});

test('places: merging a backup adds places only it has, and renames follow ids', () => {
	const ours = placesCatalog();
	ours.assignIds();
	const theirs = ours.clone();
	theirs.renameEntry('places', 'Gullhaven', 'Gull Haven');
	theirs.places.set(theirs.idFor('places', 'Saltmarsh'), new Place('Saltmarsh', {parents: ['Gull Haven']}));
	const backup = Backup.read(json(Backup.write(theirs)));
	const merged = backup.mergeInto(ours, 'backup');
	assert.deepEqual(merged.renamed, [{kind: 'places', from: 'Gullhaven', to: 'Gull Haven'}]);
	assert.deepEqual(merged.placesAdded, ['Saltmarsh']);
	assert.deepEqual(merged.places.get('Saltmarsh')!.parents, ['Gull Haven']);
	assert.deepEqual(merged.books[0].places, ['Gull Haven']);
});

// ------------------------------------------------------------------ reading a book now
test('listening now: a place in the book is read from h:mm:ss, mm:ss or 3h 12m 45s, and written as h:mm:ss', () => {
	const cases: Record<string, number | null> = {
		'3:12:45': 11565,
		'0:00:00': 0,
		'12:45': 765,
		'75:30': 4530,
		'3h 12m 45s': 11565,
		'3h12m': 11520,
		'45 min': 2700,
		'2 hrs 5 mins': 7500,
		'90s': 90,
		'3:60:00': null,
		'3:12:75': null,
		'3h 75m': null,
		soon: null,
		'': null,
	};
	for (const [raw, expected] of Object.entries(cases)) assert.equal(Text.parseTimecode(raw), expected, raw);
	assert.deepEqual([11565, 0, 765, 36000].map(Text.formatTimecode), ['3:12:45', '0:00:00', '0:12:45', '10:00:00']);
});

test('listening now: a book keeps since when and where you are (cr), its progress by its length, and a malformed one aside', () => {
	const b = B(book('Tidewater', 'Ann Vale', {r: ['2024'], cr: {since: '2026-11-20', at: 3600}, e: [{len: 120}]}));
	assert.deepEqual(b.reading, {since: '2026-11-20', at: 3600});
	assert.deepEqual(Object.keys(b.toJSON()), ['t', 'a', 'r', 'cr', 'e']);
	assert.equal(b.progress(), 0.5);
	assert.equal(b.firstReading(), false, 'listened to before: you are listening to it again');
	assert.equal(B(book('New', 'Ann Vale', {cr: {since: '2026'}})).firstReading(), true);
	// two editions of other lengths give no one answer, and no place none at all
	assert.equal(B(book('X', 'A', {cr: {at: 60}, e: [{len: 60}, {len: 90}]})).progress(), null);
	assert.equal(B(book('X', 'A', {cr: {since: '2026'}, e: [{len: 60}]})).progress(), null);
	for (const bad of [{}, {since: '2026-13-01'}, {at: -1}, {at: 1.5}, {at: 60, page: 3}, 'yes'])
		assert.deepEqual(B(book('X', 'A', {cr: bad})).extra, {cr: bad}, JSON.stringify(bad));
	// the Check names a malformed one
	const {errors} = Check.validate([book('X', 'A', {cr: {at: '1:00'}})]);
	assert.ok(errors.some((e: string) => e.includes("'cr' must be an object")));
	// merged books keep the first one's place
	const merged = Book.merge([
		B(book('X', 'A', {r: ['2024']})),
		B(book('X', 'A', {cr: {at: 5}})),
		B(book('X', 'A', {cr: {at: 9}})),
	]);
	assert.deepEqual(merged.reading, {at: 5});
});

test('listening now: stored on the book record, found by the read filter, backed up since version 7; version 6 has none', () => {
	const catalog = Backup.toCatalog({
		books: [
			book('Reading', 'Ann Vale', {cr: {since: '2026-11-20', at: 42}}),
			book('Again', 'Ann Vale', {r: ['2024-01-02'], cr: {at: 7}}),
			book('Done', 'Ann Vale', {r: ['2025']}),
			book('Unknown', 'Ann Vale'),
		],
	});
	const records = CatalogRecords.fromCatalog(catalog);
	assert.deepEqual(
		records.books.map(rec => [rec.title, rec.reading, rec.readYears]),
		[
			['Reading', {since: '2026-11-20', at: 42}, ['reading']],
			['Again', {at: 7}, ['2024', 'reading']],
			['Done', undefined, ['2025']],
			['Unknown', undefined, ['undated']],
		],
	);
	assert.deepEqual(json(CatalogRecords.toCatalog(records).books), json(catalog.books));
	const backup = Backup.write(catalog);
	assert.equal(backup.version, Backup.VERSION);
	assert.deepEqual(
		Object.values(backup.books).map(b => b.reading),
		[{since: '2026-11-20', at: 42}, {at: 7}, undefined, undefined],
	);
	assert.deepEqual(json(Backup.toCatalog(json(backup)).books), json(catalog.books));
	// a version 6 backup reads as it is, as no book was being listened to
	const old = {...json(backup), version: 6};
	for (const b of Object.values<any>(old.books)) delete b.reading;
	assert.equal(
		Backup.toCatalog(old).books.some(b => b.reading),
		false,
	);
	// a reading a record can't hold is refused
	const bad = json(backup);
	Object.values<any>(bad.books)[0].reading = {at: 'soon'};
	assert.throws(() => Backup.read(bad), /reading/);
});

test('a series keeps where you are with it apart from whether it is complete, through records and backups', () => {
	const info = {
		'Gull Isles': {total: 4, status: 'ongoing', reading: 'waiting', note: 'Book 5 is announced.'},
		'Fern Saga': {reading: 'paused'},
		'Tide Saga': {total: 3, status: 'complete'},
	};
	const catalog = Backup.toCatalog({
		books: [
			book('Gull One', 'Ann Vale', {s: 'Gull Isles', sn: '1'}),
			book('Fern One', 'Ann Vale', {s: 'Fern Saga', sn: '1'}),
			book('Tide One', 'Ann Vale', {s: 'Tide Saga', sn: '1'}),
		],
		seriesInfo: info,
	});
	assert.deepEqual(json(catalog.infoByName('series').get('Gull Isles')), info['Gull Isles'], 'in the order of KEYS');
	assert.equal(catalog.seriesInfo('Fern Saga')!.reading, 'paused');
	const records = CatalogRecords.fromCatalog(catalog);
	assert.deepEqual(
		records.series.map(rec => [rec.name, rec.reading]),
		[
			['Gull Isles', 'waiting'],
			['Fern Saga', 'paused'],
			['Tide Saga', undefined],
		],
	);
	assert.deepEqual(json(CatalogRecords.toCatalog(records).infoByName('series')), json(catalog.infoByName('series')));
	const backup = Backup.write(catalog);
	assert.equal(backup.version, Backup.VERSION);
	assert.deepEqual(
		Object.values(backup.series).map(s => [s.name, s.reading]),
		[
			['Gull Isles', 'waiting'],
			['Fern Saga', 'paused'],
			['Tide Saga', undefined],
		],
	);
	assert.deepEqual(json(Backup.toCatalog(json(backup)).infoByName('series')), json(catalog.infoByName('series')));
	// a version 7 backup reads as it is: no series had one
	const old = {...json(backup), version: 7};
	for (const s of Object.values<any>(old.series)) delete s.reading;
	assert.equal(
		[...Backup.toCatalog(old).series.values()].some(s => s.reading),
		false,
	);
	// a series' reading is none of a book's: a book's shape is refused there, and a series' on a book
	const bad = json(backup);
	Object.values<any>(bad.series)[0].reading = {since: '2026-11-20'};
	assert.throws(
		() => Backup.read(bad),
		(e: any) =>
			/reading is not reading, waiting, paused, planned, finished or dropped/.test(Text.filled(e.phrase, false)),
	);
	const onBook = json(backup);
	Object.values<any>(onBook.books)[0].reading = 'waiting';
	assert.throws(() => Backup.read(onBook), /reading/);
});

test("Check: a series' reading must be one it knows, and waiting for more of a complete series is a warning", () => {
	assert.deepEqual(Check.validate([], {S: {reading: 'listening'}}).errors, [
		`series-info['S']: reading must be one of ${Text.repr(Series.READINGS.slice().sort())}`,
	]);
	assert.deepEqual(Check.validate([], {S: {status: 'complete', reading: 'waiting'}}), {
		errors: [],
		warnings: ["series-info['S']: you are waiting for the next book of a series that is complete"],
	});
	for (const reading of Series.READINGS)
		assert.deepEqual(Check.validate([], {S: {status: 'ongoing', reading}}), {errors: [], warnings: []}, reading);
	// one it doesn't know is kept aside, as it was, for the Check
	assert.deepEqual(json(Series.fromJSON('S', {reading: 'listening'})), {reading: 'listening'});
	assert.deepEqual(Series.fromJSON('S', {reading: 'listening'}).reading, undefined);
});

test("listening now: a book you are listening to for the first time isn't exported or sent as read; one listened to before is", () => {
	const books = Bs([
		book('First Time', 'Ann Vale', {
			cr: {since: '2026-11-20'},
			ext: {hardcover: '11', audiobookdb: 'FirstTime001'},
		}),
		book('Again', 'Ann Vale', {
			r: ['2024-01-02'],
			cr: {at: 7},
			ext: {hardcover: '12', audiobookdb: 'AgainAgain01'},
		}),
	]);
	const out = new GoodreadsExporter().write(books);
	assert.deepEqual(
		Csv.parse(out.text).map(r => [r.Title, r['Exclusive Shelf']]),
		[
			['First Time', 'currently-reading'],
			['Again', 'read'],
		],
	);
	assert.equal(out.withoutDate, 0, "a book you haven't finished has no date listened to miss");
	assert.deepEqual(
		HardcoverSync.planExport(books, []).add.map(a => a.book),
		[12],
	);
	const shelves = audiobookdbState().shelves;
	assert.deepEqual(
		AudiobookdbSync.planExport(books, shelves, shelves[2]).add.map(a => a.book),
		['AgainAgain01'],
	);
	assert.deepEqual(AudiobookdbSync.planExport(books, shelves, shelves[2]).unknown, []);
});
