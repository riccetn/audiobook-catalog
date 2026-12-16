// Browser smoke tests: keeping the catalog in this browser, imports, backups, removing books, ids, the Edit
// series page and duplicates. The pages run in Node against a fake DOM (boot() in smoke.ts).
// Run with:  npm run test
import test from 'node:test';
import assert from 'node:assert/strict';
import {Book} from '#app/modules/book.js';
import {Duplicates} from '#app/modules/duplicates.js';
import {CatalogRecords} from '#app/modules/catalog-records.js';
import {Backup} from '#app/modules/backup.js';
import {CatalogDatabase} from '#app/modules/catalog-database.js';
import {catalogFixture} from './catalog-fixture.ts';
import {
	CATALOG_KEY,
	DEMO,
	DEMO_AUTHORS,
	DEMO_INFO,
	DEMO_NARRATORS,
	DEMO_PUBLISHERS,
	NOT_DUP_KEY,
	SALT_ROAD,
	bookIdAt,
	boot,
	bootBook,
	bootEdit,
	bootEditBook,
	bootSeries,
	databaseOf,
	read,
	demoBooks,
	idle,
	kept,
	listLayout,
	seriesNames,
	removeBook,
	saveEdit,
	seriesIdOf,
	settled,
	sheet,
	typeBookId,
	typeIn,
	withoutIds,
} from './smoke.ts';

test('with no catalog in this browser it starts empty, not with the demo, and says where books come from', async () => {
	const {els, get, run, storage} = await boot({files: null});
	await idle();
	assert.deepEqual(get('CATALOG.books'), []);
	assert.deepEqual(get('CATALOG.toJSON().seriesInfo'), {});
	assert.equal(els.subtitle.textContent, 'Your catalog is empty');
	assert.equal(
		els.results.textContent,
		'Your catalog is empty. Start your catalog on Home: bring in your library, restore a backup or add a book.',
	);
	assert.match(els.results.innerHTML, /<a href="index\.html">Start your catalog<\/a>/);
	assert.equal(await kept(storage), null, 'nothing is stored before the first edit');
	run("CATALOG.books.push(new Book({ title: 'First', authors: ['Me'] }))");
	await run('persist()');
	assert.deepEqual(await kept(storage), {
		books: [{t: 'First', a: ['Me']}],
		seriesInfo: {},
		authors: {},
		narrators: {},
		publishers: {},
		places: {},
		excluded: [],
		notDuplicates: [],
	});
});
test('the catalog is kept in this browser, from one page load to the next', async () => {
	// (on Tidy up, which holds the whole catalog)
	const first = await boot({page: 'tidy.html'});
	first.run("CATALOG.books[0].title = 'Edited Locally'");
	await first.run('persist()');
	const again = await boot({storage: first.storage, page: 'tidy.html'});
	assert.equal(again.get('CATALOG.books[0].title'), 'Edited Locally');
	assert.equal(again.get('CATALOG.books.length'), demoBooks.length);
	assert.deepEqual(
		again.withIds('CATALOG.books.map(b => b.id)'),
		first.withIds('CATALOG.books.map(b => b.id)'),
		'each book keeps its id',
	);
});
test('a catalog in localStorage is ignored and left intact', async () => {
	const old = JSON.stringify({books: [{t: 'Old', a: ['Me']}]});
	const storage = new Map([
		[CATALOG_KEY, old],
		[NOT_DUP_KEY, '["mark"]'],
	]);
	const page = await boot({storage, files: null, page: 'tidy.html'});
	assert.deepEqual(page.get('CATALOG.books'), []);
	assert.equal(await kept(storage), null);
	page.run("CATALOG.books.push(new Book({title: 'New', authors: ['Me']}))");
	assert.equal(await page.run('persist()'), true);
	assert.deepEqual((await kept(storage)).books, [{t: 'New', a: ['Me']}]);
	assert.deepEqual(
		storage,
		new Map([
			[CATALOG_KEY, old],
			[NOT_DUP_KEY, '["mark"]'],
		]),
	);
});
test('the status line clears a message after a while, but keeps an error until it is dismissed', async () => {
	const timers: {fn: () => unknown; ms: number}[] = [];
	const setTimeout = (fn: () => unknown, ms: number) => (timers.push({fn, ms}), timers.length);
	const {els, ctx} = await boot({setTimeout});
	assert.equal(els.ioStatus.getAttribute('role'), 'status', 'screen readers read it out');
	timers.length = 0;
	ctx.showIoStatus('Saved.');
	assert.deepEqual(
		timers.map(t => t.ms),
		[ctx.STATUS_TIME],
	);
	timers[0].fn();
	assert.equal(els.ioStatus.textContent, '');
	timers.length = 0;
	ctx.showIoStatus('Not saved: the disk is full.', true);
	assert.deepEqual(timers, [], 'no timer clears an error');
	assert.match(els.ioStatus.textContent, /^Not saved: the disk is full\. Dismiss$/);
	assert.ok(els.ioStatus.classList.contains('err'));
	els.ioStatus.querySelector('.dismiss')!.listeners.click[0]();
	assert.equal(els.ioStatus.textContent, '');
});
test('without IndexedDB the catalog starts empty and the page says nothing is saved', async () => {
	const storage = new Map([[CATALOG_KEY, JSON.stringify({books: [{t: 'Old', a: ['Me']}]})]]);
	databaseOf(storage).broken = true;
	const {get, els, run} = await boot({storage});
	assert.deepEqual(get('CATALOG.books'), []);
	assert.match(els.ioStatus.textContent, /^Not saved: this browser won't keep the catalog/);
	await run('persist()');
	assert.match(els.ioStatus.textContent, /^Not saved/);
	assert.ok(storage.has(CATALOG_KEY), 'what localStorage has stays');
});
test('a stored catalog that does not fit together is set aside, and the catalog starts empty', async () => {
	const storage = new Map<string, string>();
	const first = await boot({storage});
	await first.saved();
	// a book that lists an edition there is no record of
	const {db} = await new Promise<any>(resolve => {
		const req = first.database.open('audiobook-catalog', 7);
		req.onsuccess = () => resolve({db: req.result});
	});
	await new Promise(resolve => {
		const tx = db.transaction('editions', 'readwrite');
		tx.objectStore('editions').clear();
		tx.oncomplete = resolve;
	});
	// (a page that reads all of it finds out)
	const {get, els, database} = await boot({storage, page: 'tidy.html'});
	assert.deepEqual(get('CATALOG.books'), []);
	assert.match(els.ioStatus.textContent, /set aside/);
	const aside = database.records('meta').find(m => m.key === 'unreadable');
	assert.equal(aside.value.books.length, demoBooks.length, 'what was stored is kept');
	assert.equal(database.records('books').length, 0);
});
test('an older IndexedDB catalog stays intact and the app reports its format', async () => {
	for (const version of [CatalogDatabase.VERSION - 1, CatalogDatabase.VERSION]) {
		const storage = new Map<string, string>();
		const {database} = await boot({storage});
		await kept(storage);
		const data = database.data.get(CatalogDatabase.NAME)!;
		if (version === CatalogDatabase.VERSION) {
			// A previous app upgraded the schema but did not finish rewriting the records.
			const db = await CatalogDatabase.open(database as unknown as IDBFactory);
			const tx = db.db.transaction('meta', 'readwrite');
			tx.objectStore('meta').put({key: 'reshape', value: 5});
			await new Promise<void>(resolve => {
				tx.oncomplete = () => resolve();
			});
			db.db.close();
		}
		data.version = version;
		const before = database.records('books');
		const page = await boot({storage, page: 'tidy.html'});
		assert.deepEqual(page.get('CATALOG.books'), []);
		assert.match(page.els.ioStatus.textContent, /catalog in an older format/);
		assert.equal(await page.run('persist()'), false);
		assert.equal(data.version, version);
		assert.deepEqual(database.records('books'), before);
	}
});
test('importing an Audible CSV previews first, then adds only new books', async () => {
	const mine = JSON.stringify([{t: 'A Spark of Dawn', a: ['Ilse Marlowe'], s: 'A Crown of Embers', sn: '5'}]);
	const {els, get, readable} = await boot({
		page: 'import.html',
		files: {'books.json': mine, 'excluded.txt': 'BGONE\n'},
	});
	const csv =
		'Title,Title Short,Series,Authors,Narrators,Progress,ASIN\n' +
		'x,A Crown of Embers 5: A Spark of Dawn,A Crown of Embers Series (book 5),Ilse Marlowe,,Finished,B5\n' +
		'x,A Crown of Embers 6: Ashfall,A Crown of Embers Series (book 6),Ilse Marlowe,A.B. Quill,Finished,B6\n' +
		'x,Removed,,Ilse Marlowe,,Finished,BGONE\n' +
		'x,Half Way,,Ilse Marlowe,,2h left,B7\n';
	els.audibleImportBtn.listeners.click[0]();
	await idle();
	els.importCsvFile.listeners.change[0]({target: {files: [{name: 'library.csv', text: csv}], value: ''}});
	await idle();

	// preview: full screen, over the page, with Audible's mark; nothing changed yet
	assert.deepEqual(sheet(els), {open: true, catalog: 'audible', step: 'review'});
	assert.equal(els.importPreviewTitle.textContent, 'Compare with Audible');
	assert.match(els.compareSteps.innerHTML, /<li data-step="pick" class="done">.*Pick<\/li>/, 'the file picked');
	const html = readable(els.importPreviewBody.innerHTML);
	assert.match(
		html,
		/<p>1 new, 1 with more to give, 0 with values that differ, 0 the same as in this catalog\.<\/p>/,
	);
	assert.match(
		html,
		/New from Audible \(1\)<\/h4><ul class="cmpRows"><li><label class="cmpPick"><input type="checkbox" data-pick="take:1" checked=""> A Crown of Embers 6: Ashfall — Ilse Marlowe {2}\[A Crown of Embers #6\]/,
	);
	// Audible's edition is the one you have: ticked
	assert.match(
		html,
		/Audible has more \(1\)<\/h4>.*A Spark of Dawn — Ilse Marlowe {2}\[A Crown of Embers #5\]<\/span><ul><li><label class="cmpPick"><input type="checkbox" data-pick="editions:0" checked=""> the Audible edition: an edition \(ASIN audible\.com B5\)/,
	);
	assert.doesNotMatch(html, /Different in both/, 'the long form of a title is the same title');
	assert.match(html, /Skipped \(excluded from imports\): 1<\/p><ul><li>Removed — Ilse Marlowe/);
	assert.equal(els.importConfirm.textContent, 'Apply 2 changes');
	assert.equal(get('CATALOG.books.length'), 1);

	els.importConfirm.listeners.click[0]();
	await idle();
	assert.equal(sheet(els).open, false);
	assert.deepEqual(get('CATALOG.books'), [
		{t: 'A Spark of Dawn', a: ['Ilse Marlowe'], s: 'A Crown of Embers', sn: '5', e: [{ext: {'audible.com': 'B5'}}]},
		{
			t: 'A Crown of Embers 6: Ashfall',
			a: ['Ilse Marlowe'],
			s: 'A Crown of Embers',
			sn: '6',
			e: [{ext: {'audible.com': 'B6'}, n: ['A. B. Quill']}],
		},
	]);
	assert.match(els.ioStatus.textContent, /Added 1 book, filled in 1 ASIN/);

	// the same file again: nothing to add, nothing to confirm
	els.importCsvFile.listeners.change[0]({target: {files: [{name: 'library.csv', text: csv}], value: ''}});
	await idle();
	assert.match(els.importPreviewBody.innerHTML, /0 new, 0 with more to give, 0 with values that differ, 2 the same/);
	assert.match(els.importPreviewBody.innerHTML, /Nothing to take or send: both have the same\./);
	assert.equal(els.importConfirm.style.display, 'none');
});
test('a date listened loads, renders, and round-trips through Export / Import', async () => {
	const mine = JSON.stringify([{t: 'Hand Edited', a: ['Ann Vale'], r: ['2024-03-15']}]);
	const {els} = await boot({page: 'library.html', hash: '#view=books', files: {'books.json': mine}});
	assert.match(els.results.innerHTML, /<div class="tileMeta">Listened Mar 15, 2024<\/div>/);
	assert.match(els.readFilter.innerHTML, /Listened in 2024/);

	const backup = JSON.stringify(
		Backup.write(catalogFixture({books: [{t: 'From Backup', a: ['Ann Vale'], r: ['2023-01-05']}]})),
	);
	const storage = new Map<string, string>();
	const imp = await boot({page: 'import.html', files: {'books.json': mine}, storage});
	await imp.els.importFile.listeners.change[0]({target: {files: [{name: 'b.json', text: backup}], value: ''}});
	await idle();
	assert.doesNotMatch(imp.els.ioStatus.textContent, /Couldn't read/);
	assert.deepEqual(imp.get('CATALOG.books'), [{t: 'From Backup', a: ['Ann Vale'], r: ['2023-01-05']}]);
	await imp.saved();
	// back on the Library's books
	const back = await boot({page: 'library.html', hash: '#view=books', files: {'books.json': mine}, storage});
	assert.match(back.els.results.innerHTML, /Listened Jan 5, 2023/);
});
test('a Goodreads import fills in dates listened on books that have none', async () => {
	const mine = JSON.stringify([{t: 'Old Favorite', a: ['Ann Vale'], e: [{ext: {'audible.com': 'B1'}}]}]);
	const {els, get} = await boot({page: 'import.html', files: {'books.json': mine}});
	const csv =
		'Title,Author,Additional Authors,Binding,Exclusive Shelf,Bookshelves,Date Read\n' +
		'Old Favorite,Ann Vale,,Audible Audio,read,,2023/11/04\n';
	els.goodreadsImportBtn.listeners.click[0]();
	await idle();
	els.importCsvFile.listeners.change[0]({target: {files: [{name: 'goodreads.csv', text: csv}], value: ''}});
	await idle();
	assert.match(
		els.importPreviewBody.innerHTML,
		/Old Favorite — Ann Vale<\/label><ul><li>listened 2023-11-04<\/li><\/ul>/,
	);
	assert.equal(els.importConfirm.textContent, 'Apply 1 change');
	els.importConfirm.listeners.click[0]();
	await idle();
	assert.deepEqual(get('CATALOG.books'), [
		{t: 'Old Favorite', a: ['Ann Vale'], e: [{ext: {'audible.com': 'B1'}}], r: ['2023-11-04']},
	]);
	assert.match(els.ioStatus.textContent, /filled in dates listened on 1 book/);
});
test('importing a Goodreads CSV can be canceled', async () => {
	const {els, get} = await boot({page: 'import.html'});
	const before = demoBooks.length;
	const csv =
		'Title,Author,Additional Authors,Binding,Exclusive Shelf,Bookshelves\n' +
		'"Zzz New Book (Zzz Saga, #2)",Nobody Yet,,Audible Audio,read,fantasy\n';
	els.goodreadsImportBtn.listeners.click[0]();
	await idle();
	els.importCsvFile.listeners.change[0]({target: {files: [{name: 'goodreads.csv', text: csv}], value: ''}});
	await idle();
	assert.equal(els.importPreviewTitle.textContent, 'Compare with Goodreads');
	assert.deepEqual(sheet(els), {open: true, catalog: 'goodreads', step: 'review'});
	assert.match(els.importPreviewBody.innerHTML, /Zzz New Book — Nobody Yet {2}\[Zzz Saga #2\]/);
	els.importCancel.listeners.click[0]();
	await idle();
	assert.equal(sheet(els).open, false);
	assert.equal(get('CATALOG.books.length'), before);
	els.importConfirm.listeners.click[0](); // a stale click after cancelling does nothing
	assert.equal(get('CATALOG.books.length'), before);
	// Esc closes it too (the dialog's close), forgetting it as Cancel does
	els.importCsvFile.listeners.change[0]({target: {files: [{name: 'goodreads.csv', text: csv}], value: ''}});
	await idle();
	assert.equal(sheet(els).open, true);
	els.importPreview.close();
	assert.equal(sheet(els).open, false);
	els.importConfirm.listeners.click[0]();
	assert.equal(get('CATALOG.books.length'), before);
	// and so does its close button, at its top
	els.importCsvFile.listeners.change[0]({target: {files: [{name: 'goodreads.csv', text: csv}], value: ''}});
	await idle();
	els.importClose.listeners.click[0]();
	assert.equal(sheet(els).open, false);
	els.importConfirm.listeners.click[0]();
	assert.equal(get('CATALOG.books.length'), before);
});
test('a comparison takes only what is ticked: a value of the other source in place of yours, and not a book unticked', async () => {
	const mine = JSON.stringify([
		{t: 'Salt Road', a: ['Ann Vale'], e: [{ext: {'audible.com': 'B1'}, n: ['Hollis Marr']}]},
	]);
	const {els, get, readable} = await boot({page: 'import.html', files: {'books.json': mine}});
	const csv =
		'Title,Title Short,Series,Authors,Narrators,Progress,ASIN\n' +
		'x,Salt Road,,Ann Vale,Ida Quell,Finished,B1\n' +
		'x,Brine Songs,,Ann Vale,,Finished,B2\n' +
		'x,Tidewater,,Ann Vale,,Finished,B3\n';
	const open = async () => {
		els.audibleImportBtn.listeners.click[0]();
		await idle();
		els.importCsvFile.listeners.change[0]({target: {files: [{name: 'library.csv', text: csv}], value: ''}});
		await idle();
	};
	const box = (pick: any) => els.importPreviewBody.querySelector(`input[data-pick="${pick}"]`)!;
	const tick = (pick: any, on: any) => {
		box(pick).checked = on;
		box(pick).dispatch('change');
	};
	await open();
	assert.match(
		readable(els.importPreviewBody.innerHTML),
		/Different in both \(1\)<\/h4>.*Salt Road — Ann Vale<\/span><ul><li><label class="cmpPick"><input type="checkbox" data-pick="patch:0:n:0"> Narrators: <span class="cmpHere">Hollis Marr<\/span> here, <span class="cmpThere">Ida Quell<\/span> on Audible<\/label>/,
	);
	assert.equal(els.importConfirm.textContent, 'Apply 2 changes');

	// tick none, then all, of the new books
	const [none] = els.importPreviewBody.querySelectorAll('button.cmpTick').filter(b => b.textContent === 'Tick none');
	none.listeners.click[0]();
	assert.equal(els.importConfirm.style.display, 'none');
	assert.equal(box('take:1').hasAttribute('checked'), false);
	els.importPreviewBody
		.querySelectorAll('button.cmpTick')
		.find(b => b.textContent === 'Tick all')!
		.listeners.click[0]();
	assert.equal(els.importConfirm.textContent, 'Apply 2 changes');

	tick('take:2', false);
	tick('patch:0:n:0', true);
	assert.equal(els.importConfirm.textContent, 'Apply 2 changes');
	els.importConfirm.listeners.click[0]();
	await idle();
	assert.deepEqual(get('CATALOG.books'), [
		{t: 'Salt Road', a: ['Ann Vale'], e: [{ext: {'audible.com': 'B1'}, n: ['Ida Quell']}]},
		{t: 'Brine Songs', a: ['Ann Vale'], e: [{ext: {'audible.com': 'B2'}}]},
	]);
	assert.match(els.ioStatus.textContent, /^Added 1 book, changed 1 value\.$/);

	// the book left out is still new the next time
	await open();
	assert.match(readable(els.importPreviewBody.innerHTML), /New from Audible \(1\)<\/h4>.*Tidewater — Ann Vale/);
	assert.doesNotMatch(els.importPreviewBody.innerHTML, /Different in both/);
});
test("a series' name ticked in a comparison renames the series, on all its books, keeping its id and details", async () => {
	const storage = new Map<string, string>();
	const mine = JSON.stringify([
		{t: 'Salt Road', a: ['Ann Vale'], s: 'Gull Isles', sn: '1', e: [{ext: {'audible.com': 'B1'}}]},
		{t: 'Paper Fen', a: ['Ann Vale'], s: 'Gull Isles', sn: '2', e: [{ext: {'audible.com': 'B2'}}]},
	]);
	const info = JSON.stringify({'Gull Isles': {total: 5, status: 'ongoing', note: 'Read in order.'}});
	const {els, readable} = await boot({
		page: 'import.html',
		storage,
		files: {'books.json': mine, 'series-info.json': info},
	});
	await settled(storage);
	const [{uid: id}] = databaseOf(storage).records('series');
	els.audibleImportBtn.listeners.click[0]();
	await idle();
	const csv =
		'Title,Title Short,Series,Authors,Narrators,Progress,ASIN\n' +
		'x,Salt Road,The Gull Isle Saga,Ann Vale,,Finished,B1\n';
	els.importCsvFile.listeners.change[0]({target: {files: [{name: 'library.csv', text: csv}], value: ''}});
	await idle();
	assert.match(
		readable(els.importPreviewBody.innerHTML),
		/Series: <span class="cmpHere">Gull Isles<\/span> here, <span class="cmpThere">The Gull Isle Saga<\/span> on Audible \(renames the series, on 2 books\)/,
	);
	const box = els.importPreviewBody.querySelector('input[data-pick="patch:0:s"]')!;
	box.checked = true;
	box.dispatch('change');
	els.importConfirm.listeners.click[0]();
	await idle();
	const after = await kept(storage);
	assert.deepEqual(
		after.books.map((b: any) => [b.t, b.s]),
		[
			['Salt Road', 'The Gull Isle Saga'],
			['Paper Fen', 'The Gull Isle Saga'],
		],
	);
	assert.deepEqual(
		databaseOf(storage)
			.records('series')
			.map(r => [r.uid, r.name]),
		[[id, 'The Gull Isle Saga']],
	);
	assert.deepEqual(after.seriesInfo, {'The Gull Isle Saga': {total: 5, status: 'ongoing', note: 'Read in order.'}});
});
test("Goodreads CSV downloads every book for Goodreads' import", async () => {
	const {ctx, els, get} = await boot({page: 'import.html'});
	const blobs: string[] = [];
	ctx.Blob = class {
		constructor(parts: any) {
			blobs.push(parts.join(''));
		}
	};
	ctx.URL = {createObjectURL: () => 'blob:x', revokeObjectURL() {}};
	els.goodreadsExportBtn.listeners.click[0]();
	await idle();
	assert.equal(blobs[0], get('new CatalogConnectors.EXPORTERS[0]().write(CATALOG.books).text'));
	assert.match(blobs[0], /^Book Id,Title,Author,/);
	assert.match(els.ioStatus.textContent, new RegExp(`Goodreads CSV with ${demoBooks.length} books downloaded`));
});
test("downloaded files are named by the viewer's date, not UTC's", async () => {
	const {ctx, els, run} = await boot({page: 'import.html'});
	await idle();
	ctx.Blob = class {
		constructor() {}
	};
	ctx.URL = {createObjectURL: () => 'blob:x', revokeObjectURL() {}};
	const names: string[] = [];
	const createElement = ctx.document.createElement;
	ctx.document.createElement = (tag: string) => {
		const el = createElement(tag);
		if (tag === 'a') el.click = () => names.push(el.download);
		return el;
	};
	// the evening of March 14 west of UTC, when it is already March 15 in UTC
	const RealDate = run('Date');
	ctx.Date = class extends RealDate {
		getFullYear() {
			return 2031;
		}
		getMonth() {
			return 2;
		}
		getDate() {
			return 14;
		}
		toISOString() {
			return '2031-03-15T02:00:00.000Z';
		}
	};
	els.exportBtn.listeners.click[0]();
	els.goodreadsExportBtn.listeners.click[0]();
	await idle();
	ctx.Date = RealDate;
	assert.deepEqual(names, ['audiobook-catalog-backup-2031-03-14.json', 'goodreads-import-2031-03-14.csv']);
});
test('backup age counts local midnights, even while the page stays open', async () => {
	let midnight: (() => unknown) | undefined;
	const {ctx, els, storage, run, saved} = await boot({
		page: 'import.html',
		setTimeout(fn, ms) {
			if (ms === 60000) midnight = fn;
		},
	});
	await saved();
	const backup = new Date(2030, 11, 31, 23, 59);
	let now = backup.getTime();
	run('Date').now = () => now;
	storage.set(
		'audiobook-catalog-last-backup',
		JSON.stringify({time: backup.toISOString(), revision: await ctx.storedRevision()}),
	);
	ctx.updateNav();
	await saved();
	assert.equal(els.backupAgeText.innerHTML, 'Backed up today');

	now = new Date(2031, 0, 1).getTime();
	assert.equal((await ctx.backupAge()).days, 1);
	assert.ok(midnight);
	await midnight();
	assert.equal(els.backupAgeText.innerHTML, 'Backed up yesterday');
	assert.equal(els.backupAge.getAttribute('title'), 'Last backup yesterday; nothing changed since.');
	assert.equal(els.backupState.textContent, els.backupAge.getAttribute('title'));
	assert.equal(els.backupTile.textContent, 'Yesterday');
	assert.equal((await ctx.backupAge(new Date(2031, 0, 2).getTime())).days, 2);
});
test("the Backups panel says how old the last backup is, and so does every page's sidebar, in amber when a new one is due", async () => {
	const storage = new Map<string, string>();
	const imp = await boot({page: 'import.html', storage});
	await idle();
	assert.equal(imp.els.backupState.textContent, 'No backup downloaded in this browser yet.');
	// and the tile on top, whose Export backup exports one
	const tile = ({els}: {els: Record<string, any>}) => [els.backupTile.textContent, els.backupTile.className];
	assert.deepEqual(tile(imp), ['None yet', 'tileValue']);
	// the foot links to the backups, and says the long version on hover
	const foot = ({els}: {els: Record<string, any>}) => ({
		text: els.backupAgeText.innerHTML,
		due: els.backupAge.classList.contains('due'),
		done: els.backupAge.classList.contains('done'),
		title: els.backupAge.getAttribute('title'),
	});
	assert.equal(imp.els.backupAge.getAttribute('href'), 'import.html#backupPanel');
	assert.deepEqual(foot(imp), {
		text: 'No backup yet',
		due: false,
		done: false,
		title: 'No backup downloaded in this browser yet.',
	});
	imp.ctx.Blob = class {
		constructor() {}
	};
	imp.ctx.URL = {createObjectURL: () => 'blob:x', revokeObjectURL() {}};
	imp.els.tileExportBtn.listeners.click[0]();
	await idle();
	assert.equal(imp.els.backupState.textContent, 'Last backup today; nothing changed since.');
	assert.deepEqual(tile(imp), ['Today', 'tileValue ok']);
	assert.equal(foot(imp).text, 'Backed up today', 'said as soon as it is downloaded');
	const revision = JSON.parse(storage.get('audiobook-catalog-last-backup')!).revision;
	assert.equal(typeof revision, 'number');

	// a fresh backup: nothing to do
	const fresh = await boot({storage});
	await idle();
	assert.deepEqual(foot(fresh), {
		text: 'Backed up today',
		due: false,
		done: true,
		title: 'Last backup today; nothing changed since.',
	});
	const backedUp = (days: number, before: number) => {
		const then = new Date();
		then.setDate(then.getDate() - days);
		storage.set(
			'audiobook-catalog-last-backup',
			JSON.stringify({time: then.toISOString(), revision: revision - before}),
		);
	};
	backedUp(1, 0);
	const next = await boot({storage});
	await idle();
	assert.equal(foot(next).text, 'Backed up yesterday');

	// three weeks and a change later: due
	backedUp(21, 1);
	const old = await boot({storage});
	await idle();
	assert.deepEqual(foot(old), {
		text: 'Backed up 21 days ago<small class="backupDue">Export a new one</small>',
		due: true,
		done: false,
		title: 'Last backup 21 days ago; 1 change saved since.',
	});
	const later = await boot({page: 'import.html', storage});
	await idle();
	assert.equal(later.els.backupState.textContent, 'Last backup 21 days ago; 1 change saved since.');
	assert.deepEqual(tile(later), ['21 days ago', 'tileValue due'], 'in amber, as a new one is due');

	// two weeks and nothing changed: not due, until a change is saved
	backedUp(14, 0);
	const book = await bootBook(SALT_ROAD, {storage});
	await idle();
	assert.deepEqual(foot(book), {
		text: 'Backed up 14 days ago',
		due: false,
		done: true,
		title: 'Last backup 14 days ago; nothing changed since.',
	});
	book.ctx.readToday(book.get('BOOK_FILTER'));
	await idle();
	assert.equal(foot(book).due, true);
	assert.equal(foot(book).title, 'Last backup 14 days ago; 1 change saved since.');
});
test('Export includes series and author info, and Import brings them back', async () => {
	const first = await boot({page: 'import.html'});
	const blobs: string[] = [];
	first.ctx.Blob = class {
		constructor(parts: any) {
			blobs.push(parts.join(''));
		}
	};
	first.ctx.URL = {createObjectURL: () => 'blob:x', revokeObjectURL() {}};
	first.els.exportBtn.listeners.click[0]();
	await idle();
	const backup = JSON.parse(blobs[0]);
	// The stored records by store and id, without what is derived.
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
	const byName = JSON.parse(JSON.stringify(Backup.toCatalog(backup)));
	assert.deepEqual(withoutIds(byName), {
		books: demoBooks,
		seriesInfo: JSON.parse(DEMO_INFO),
		authors: JSON.parse(DEMO_AUTHORS),
		narrators: JSON.parse(DEMO_NARRATORS),
		publishers: JSON.parse(DEMO_PUBLISHERS),
		places: {},
		excluded: [],
		notDuplicates: [],
	});
	assert.deepEqual(
		Object.keys(backup.books),
		first.get('CATALOG.books.map(b => b.id)'),
		"by the ids they are stored under, in the catalog's order",
	);
	const [firstId, firstBook] = Object.entries<any>(backup.books)[0];
	assert.deepEqual(
		Object.keys(firstBook).filter(k => !CatalogRecords.DERIVED.books!.includes(k)),
		Object.keys(firstBook),
		'nothing derived',
	);
	assert.equal(firstBook.title, first.get('CATALOG.books[0].title'));
	assert.ok(!('id' in firstBook) && firstId);
	assert.ok(
		firstBook.authorIds.every((id: any) => backup.contributors[id].kind === 'author'),
		'authors by id',
	);
	assert.ok(Object.values<any>(backup.books).every(b => b.editionIds.every((id: any) => backup.editions[id])));
	assert.equal(Object.keys(backup.series).length, new Set(demoBooks.map(b => b.s).filter(Boolean)).size);
	assert.ok(Object.values<any>(backup.contributors).some(c => c.kind === 'narrator'));

	// into a page that has no series info: it comes back, and survives a reload
	const mine = JSON.stringify([{t: 'Mine', a: ['Me']}]);
	const files = {'books.json': mine};
	const other = await boot({page: 'import.html', files});
	assert.deepEqual(other.get('[CATALOG.toJSON().seriesInfo, CATALOG.toJSON().authors]'), [{}, {}]);
	await other.els.importFile.listeners.change[0]({
		target: {files: [{name: 'b.json', text: JSON.stringify(backup)}], value: ''},
	});
	await idle();
	assert.deepEqual(other.get('CATALOG.books'), demoBooks);
	assert.deepEqual(other.get('CATALOG.toJSON().seriesInfo'), byName.seriesInfo);
	assert.deepEqual(other.get('CATALOG.toJSON().authors'), byName.authors);
	assert.deepEqual(other.get('[CATALOG.toJSON().narrators, CATALOG.toJSON().publishers]'), [
		byName.narrators,
		byName.publishers,
	]);
	await other.saved();
	assert.deepEqual(
		other.database
			.records('books')
			.map(b => b.id)
			.sort(),
		Object.keys(backup.books).sort(),
		'the books keep their ids',
	);
	assert.deepEqual(
		other.database
			.records('series')
			.map(x => x.id)
			.sort(),
		Object.keys(backup.series).sort(),
	);
	assert.deepEqual(
		other.database
			.records('contributors')
			.map(x => x.id)
			.sort(),
		Object.keys(backup.contributors).sort(),
	);
	await boot({files, storage: other.storage});
	assert.deepEqual((await kept(other.storage)).seriesInfo, byName.seriesInfo);
	const reloaded = await kept(other.storage);
	assert.deepEqual(reloaded.authors, byName.authors);
	assert.deepEqual([reloaded.narrators, reloaded.publishers], [byName.narrators, byName.publishers]);

	// a backup from a newer version of the page is refused, saying so
	await other.els.importFile.listeners.change[0]({
		target: {
			files: [{name: 'b.json', text: JSON.stringify({...backup, version: Backup.VERSION + 1, books: {}})}],
			value: '',
		},
	});
	await idle();
	assert.match(other.els.ioStatus.textContent, /^Not restored: a newer version of the catalog made that backup/);
	assert.equal(other.get('CATALOG.books.length'), demoBooks.length);
	// nor one whose records don't fit together, which is named
	const broken = {...backup, books: {b1: {title: 'Lost', authorIds: ['nobody']}}};
	await other.els.importFile.listeners.change[0]({
		target: {files: [{name: 'b.json', text: JSON.stringify(broken)}], value: ''},
	});
	await idle();
	assert.equal(other.els.ioStatus.textContent, 'Not restored: no author is stored under nobody. Dismiss');
	assert.equal(other.get('CATALOG.books.length'), demoBooks.length);
});
test('Restore takes a backup of a catalog made apart from this one, with its series and people under other ids', async () => {
	const {els, database, storage, run, saved} = await boot({page: 'import.html'});
	await saved();
	run(`CATALOG.addExclusions(['BGONE'])`);
	await run('persist()');
	// this catalog's backup as another browser would have written it: the same names, each under an id of its own
	const other = (id: any) => 'other-' + id;
	const backup: Record<string, any> = {version: Backup.VERSION, exclusions: [], marks: {}};
	for (const store of ['books', 'editions', 'series', 'contributors'] as const) {
		backup[store] = {};
		// (a book's place in a backup is its place in the catalog)
		for (const rec of database.records(store).sort((x, y) => (x.position ?? 0) - (y.position ?? 0))) {
			const own = Object.fromEntries(
				Backup.FIELDS[store].filter((f: any) => rec[f] !== undefined).map((f: any) => [f, rec[f]]),
			);
			if (own.seriesId) own.seriesId = other(own.seriesId);
			for (const f of ['authorIds', 'narratorIds', 'publisherIds']) if (own[f]) own[f] = own[f].map(other);
			backup[store][store === 'series' || store === 'contributors' ? other(rec.id) : rec.id] = own;
		}
	}
	const before = await kept(storage);
	await els.importFile.listeners.change[0]({
		target: {files: [{name: 'backup.json', text: JSON.stringify(backup)}], value: ''},
	});
	await idle();
	assert.match(els.ioStatus.textContent, /^Restored 13 books/);
	// stored, under the backup's ids, with nothing left of the ids before
	assert.deepEqual(await kept(storage), before);
	for (const store of ['series', 'contributors'])
		assert.ok(
			database.records(store).every(rec => rec.id.startsWith('other-')),
			store,
		);
	assert.deepEqual(
		database.records('exclusions').map(x => x.entry),
		['BGONE'],
		'the exclusions stay',
	);
});
test('Restore and Merge refuse old backups without changing the catalog', async () => {
	const {els, storage} = await boot({page: 'import.html'});
	const before = await kept(storage);
	const current = Backup.write(catalogFixture({books: [{t: 'Old', a: ['Me']}]}));
	for (const backup of [{...current, version: Backup.OLDEST_VERSION - 1}, [{t: 'Old', a: ['Me']}], {books: []}]) {
		const files = [{name: 'backup.json', text: JSON.stringify(backup)}];
		await els.importFile.listeners.change[0]({target: {files, value: ''}});
		await idle();
		assert.match(els.ioStatus.textContent, /^Not restored: /);
		await els.mergeFile.listeners.change[0]({target: {files, value: ''}});
		await idle();
		assert.match(els.ioStatus.textContent, /^Not merged: /);
		assert.deepEqual(await kept(storage), before);
	}
});
test("Remove book on a book's Edit page asks once more, then removes it and opens its series' page, or Books", async () => {
	const mine = JSON.stringify([
		{t: 'Keep', a: ['Ann Vale']},
		{t: 'Gone', a: ['Ann Vale'], e: [{ext: {'audible.com': 'BGONE2'}}]},
		{t: 'Fern 1', a: ['Bo Reed'], s: 'Fern Saga', sn: '1'},
	]);
	const edit = await bootEditBook('Gone', {files: {'books.json': mine}});
	const {els, ctx, storage} = edit;
	assert.ok(!els.bookRemoveBtn.hidden);
	els.bookRemoveBtn.listeners.click[0]();
	assert.equal(
		els.bookRemoveNote.textContent,
		'This takes Gone out of the catalog, and imports will skip it. Press Remove book again to do it.',
	);
	assert.deepEqual(
		(await kept(storage)).books.map((b: any) => b.t),
		['Keep', 'Gone', 'Fern 1'],
		'nothing is removed yet',
	);
	await els.bookRemoveBtn.listeners.click[0]();
	await idle();
	assert.equal(ctx.location.assigned, 'library.html#view=books');
	assert.deepEqual(
		(await kept(storage)).books.map((b: any) => b.t),
		['Keep', 'Fern 1'],
	);
	assert.deepEqual((await kept(storage)).excluded, ['BGONE2', 'Gone | Ann Vale']);
	// a book in a series: its series' page, which stays
	const fern = await removeBook('Fern 1', {storage});
	assert.equal(fern.ctx.location.assigned, `series.html#series=${seriesIdOf(fern.get, 'Fern Saga')}`);
	// changes not saved yet are dropped, and it says so
	const keep = await bootEditBook('Keep', {storage});
	typeIn(keep.els, 'b0_g', 'Cozy');
	keep.els.bookRemoveBtn.listeners.click[0]();
	assert.match(keep.els.bookRemoveNote.textContent, /imports will skip it \(your changes here are dropped\)\./);
});
test("Listened today on a book's details adds today to its dates listened, and Undo takes it off", async () => {
	const {els, get, storage} = await bootBook('The Salt Road');
	const id = get('BOOK_FILTER');
	els.results.querySelector('.readToday')!.dispatch('click');
	await idle();
	const today = get('Text.today()');
	assert.deepEqual(get(`CATALOG.book(${JSON.stringify(id)}).read`), ['2023-06-02', '2025-11-20', today].sort());
	assert.ok((await kept(storage)).books.find((b: any) => b.t === 'The Salt Road').r.includes(today));
	assert.doesNotMatch(els.results.innerHTML, /readToday/, 'listened to today already');
	// at the top of its timeline, in words, and counted in its facts
	const words = get('dateText(Text.today())');
	assert.match(
		els.results.innerHTML,
		new RegExp(
			`<ol class="hist"><li><b>${words}</b></li><li><b>November 20, 2025</b></li><li><b>June 2, 2023</b></li></ol>`,
		),
	);
	assert.match(els.results.innerHTML, /<dd>3 times<\/dd>/);
	assert.match(
		els.results.innerHTML,
		/<div class="sleeveActions"><button type="button" class="btn accent startReading">/,
	);
	assert.equal(els.ioStatus.textContent, 'Listened to The Salt Road today. Undo');
	els.ioStatus.querySelector('.undo')!.dispatch('click');
	await idle();
	assert.deepEqual((await kept(storage)).books.find((b: any) => b.t === 'The Salt Road').r, [
		'2023-06-02',
		'2025-11-20',
	]);
	assert.match(els.results.innerHTML, /class="btn readToday">\+ Listened today</);
});
test("+ Start listening on a book's details keeps where you are in it, until you finish it today or stop", async () => {
	const {els, get, storage} = await bootBook('The Salt Road');
	const id = get('BOOK_FILTER');
	const stored = async () => (await kept(storage)).books.find((b: any) => b.t === 'The Salt Road');
	const today = get('Text.today()');
	els.results.querySelector('.startReading')!.dispatch('click');
	await idle();
	assert.deepEqual((await stored()).cr, {since: today});
	assert.equal(els.ioStatus.textContent, 'Listening to The Salt Road now. Undo');
	assert.doesNotMatch(els.results.innerHTML, /startReading/, 'listening already');
	// the on-air card, since today, after the book's actions and before its liner notes; its timeline starts now
	const since = get('dateText(Text.today())');
	assert.match(
		els.results.innerHTML,
		new RegExp(
			`</div></div></div><section class="readingNow"><p class="readingText"><span class="live" aria-hidden="true"></span>Listening now, since ${since}</p><div class="readingControls">`,
		),
	);
	assert.match(
		els.results.innerHTML,
		new RegExp(`<ol class="hist"><li class="now"><b>Listening now</b><small>Since ${since}</small></li>`),
	);

	// the place you have come to, and how far that is by its one edition's length (10h 42m)
	els.readingAt.value = '3:12:45';
	els.readingSave.dispatch('click');
	await idle();
	assert.deepEqual((await stored()).cr, {since: today, at: 11565});
	assert.equal(els.ioStatus.textContent, 'At 3:12:45 in The Salt Road. Undo');
	// how far that is, on a bar, with the place and the book's length
	assert.match(
		els.results.innerHTML,
		/<div class="scrub" role="progressbar" aria-valuemin="0" aria-valuemax="100" aria-valuenow="30" aria-label="How far you are"><span style="width: 30%"><\/span><\/div><p class="times"><span>3:12:45<\/span><span>30%<\/span><span>10:42:00<\/span><\/p>/,
	);
	// a book's card says so too, where it is listed (the Library's books, as a list)
	const list = await boot({page: 'library.html', hash: '#view=books', storage: listLayout(storage), files: null});
	assert.match(
		list.els.results.innerHTML,
		new RegExp(`<div class="reading">Listening now since ${since}, at 3:12:45 \\(30%\\)</div>`),
	);
	assert.equal(els.readingAt.value, '3:12:45');
	els.readingAt.value = 'half way';
	els.readingSave.dispatch('click');
	await idle();
	assert.match(els.ioStatus.textContent, /Not a place in the book: half way\. Use h:mm:ss/);
	assert.deepEqual((await stored()).cr, {since: today, at: 11565}, 'unchanged');

	// finished today: a date listened, and no longer listening to it; Undo puts both back
	els.readingDone.dispatch('click');
	await idle();
	let book = await stored();
	assert.deepEqual([book.r, book.cr], [['2023-06-02', '2025-11-20', today].sort(), undefined]);
	assert.equal(els.ioStatus.textContent, 'Finished The Salt Road today. Undo');
	els.ioStatus.querySelector('.undo')!.dispatch('click');
	await idle();
	book = await stored();
	assert.deepEqual([book.r, book.cr], [['2023-06-02', '2025-11-20'], {since: today, at: 11565}]);
	assert.deepEqual(get(`CATALOG.book(${JSON.stringify(id)}).reading`), {since: today, at: 11565});

	// stop listening: no date listened added
	els.readingStop.dispatch('click');
	await idle();
	book = await stored();
	assert.deepEqual([book.r, book.cr], [['2023-06-02', '2025-11-20'], undefined]);
	assert.equal(els.ioStatus.textContent, 'Stopped listening to The Salt Road. Undo');
	assert.match(els.results.innerHTML, /class="btn accent startReading">\+ Start listening</);
});
test('marking a book as not yet listened distinguishes it from undated history through a first listen and Undo', async () => {
	const files = {
		'books.json': JSON.stringify([
			{t: 'Unknown Date', a: ['Ann Vale']},
			{t: 'Next Listen', a: ['Ann Vale']},
		]),
	};
	const edit = await bootEditBook('Next Listen', {files});
	const {storage} = edit;
	assert.equal(edit.els.b0_ls.value, 'listened');
	typeIn(edit.els, 'b0_ls', 'unlistened');
	assert.equal(await saveEdit(edit), true);
	const stored = () => kept(storage).then(k => k.books.find((b: any) => b.t === 'Next Listen'));
	assert.equal((await stored()).ls, false);

	const library = await boot({page: 'library.html', hash: '#view=books&read=unlistened', storage, files: null});
	assert.equal(library.els.readFilter.value, '__unlistened__');
	assert.match(library.els.results.textContent, /Next Listen.*Not yet listened/);
	assert.doesNotMatch(library.els.results.textContent, /Unknown Date/);
	library.els.readFilter.value = '__undated__';
	await library.ctx.refreshView();
	assert.match(library.els.results.textContent, /Unknown Date/);
	assert.doesNotMatch(library.els.results.textContent, /Next Listen/);

	const {els, get} = await bootBook('Next Listen', {storage, files: null});
	assert.match(els.results.textContent, /Not yet listened/);
	els.results.querySelector('.startReading')!.dispatch('click');
	await idle();
	assert.match(els.results.textContent, /Listening now/);
	els.readingStop.dispatch('click');
	await idle();
	assert.match(els.results.textContent, /Not yet listened/);
	assert.equal((await stored()).ls, false);
	els.results.querySelector('.startReading')!.dispatch('click');
	await idle();
	els.readingDone.dispatch('click');
	await idle();
	assert.deepEqual([(await stored()).r, (await stored()).ls], [[get('Text.today()')], undefined]);
	els.ioStatus.querySelector('.undo')!.dispatch('click');
	await idle();
	assert.deepEqual([(await stored()).r, (await stored()).ls], [undefined, false]);
	assert.match(els.results.textContent, /Listening now/);
});

test('starting the next book resumes a waiting series and Undo respects manual status changes', async () => {
	const files = {
		'books.json': JSON.stringify([
			{t: 'Book One', a: ['Ann Vale'], s: 'Fern Saga', sn: '1', r: ['2025']},
			{t: 'Book Two', a: ['Ann Vale'], s: 'Fern Saga', sn: '2', ls: false},
		]),
		'series-info.json': JSON.stringify({'Fern Saga': {total: 1, status: 'waiting'}}),
	};
	const one = await bootBook('Book One', {files});
	const {storage} = one;
	const status = async () => (await kept(storage)).seriesInfo['Fern Saga'].status;
	one.els.results.querySelector('.startReading')!.dispatch('click');
	await idle();
	assert.equal(await status(), 'waiting', 'a reread does not resume a waiting series');

	const two = await bootBook('Book Two', {storage, files: null});
	const start = () => two.els.results.querySelector('.startReading')!.dispatch('click');
	const undo = () => two.els.ioStatus.querySelector('.undo')!.dispatch('click');
	start();
	await idle();
	assert.equal(await status(), 'reading-ongoing', 'starting the new title works before updating the released total');
	undo();
	await idle();
	assert.equal(await status(), 'waiting');

	start();
	await idle();
	const {els} = await bootSeries('Fern Saga', {storage, files: null});
	assert.equal(els.seriesStatus.value, 'reading-ongoing');
	els.seriesStatus.value = 'paused-ongoing';
	els.seriesStatus.dispatch('change');
	await idle();
	undo();
	await idle();
	assert.equal(await status(), 'paused-ongoing');
	assert.equal((await kept(storage)).books.find((book: any) => book.t === 'Book Two').cr, undefined);
	start();
	await idle();
	assert.equal(await status(), 'paused-ongoing', 'starting a book preserves a manually paused status');
});

test('finishing the last unheard releases on Home catches up an ongoing series, with Undo', async () => {
	const files = {
		'books.json': JSON.stringify([
			{t: 'Book One', a: ['Ann Vale'], s: 'Fern Saga', sn: '1', r: ['2025']},
			{t: 'Book Two', a: ['Ann Vale'], s: 'Fern Saga', sn: '2'},
			{t: 'Books Two and Three', a: ['Ann Vale'], s: 'Fern Saga', sn: '2-3', cr: {since: '2026-02-01'}},
		]),
		'series-info.json': JSON.stringify({'Fern Saga': {total: 3, status: 'reading-ongoing'}}),
	};
	const {els, storage} = await boot({page: 'index.html', files});
	els['readingDone-0'].dispatch('click');
	await idle();
	let saved = await kept(storage);
	assert.equal(saved.seriesInfo['Fern Saga'].status, 'waiting');
	assert.equal(saved.books.find((book: any) => book.t === 'Books Two and Three').r.length, 1);
	els.ioStatus.querySelector('.undo')!.dispatch('click');
	await idle();
	saved = await kept(storage);
	assert.equal(saved.seriesInfo['Fern Saga'].status, 'reading-ongoing');
	assert.deepEqual(saved.books.find((book: any) => book.t === 'Books Two and Three').cr, {since: '2026-02-01'});
});

test('Listened today finishes a complete series only after its last unheard book and manual changes still work', async () => {
	const files = {
		'books.json': JSON.stringify([
			{t: 'Book One', a: ['Ann Vale'], s: 'Fern Saga', sn: '1', r: ['2025']},
			{t: 'Book Two', a: ['Ann Vale'], s: 'Fern Saga', sn: '2', ls: false},
			{t: 'Book Three', a: ['Ann Vale'], s: 'Fern Saga', sn: '3', ls: false},
		]),
		'series-info.json': JSON.stringify({'Fern Saga': {total: 3, status: 'reading-complete'}}),
	};
	const three = await bootBook('Book Three', {files});
	three.els.results.querySelector('.readToday')!.dispatch('click');
	await idle();
	const storage = three.storage;
	assert.equal((await kept(storage)).seriesInfo['Fern Saga'].status, 'reading-complete');

	const two = await bootBook('Book Two', {storage, files: null});
	two.els.results.querySelector('.readToday')!.dispatch('click');
	await idle();
	assert.equal((await kept(storage)).seriesInfo['Fern Saga'].status, 'finished');

	const {els} = await bootSeries('Fern Saga', {storage, files: null});
	assert.equal(els.seriesStatus.value, 'finished');
	els.seriesStatus.value = 'paused-complete';
	els.seriesStatus.dispatch('change');
	await idle();
	assert.equal((await kept(storage)).seriesInfo['Fern Saga'].status, 'paused-complete');

	// Undo the book action after a manual status change in another tab.
	two.els.ioStatus.querySelector('.undo')!.dispatch('click');
	await idle();
	const saved = await kept(storage);
	assert.equal(saved.seriesInfo['Fern Saga'].status, 'paused-complete');
	assert.equal(saved.books.find((book: any) => book.t === 'Book Two').r, undefined);
});

test('finishing two books in quick succession ties the series update to the last finish', async () => {
	const files = {
		'books.json': JSON.stringify([
			{t: 'Book One', a: ['Ann Vale'], s: 'Fern Saga', sn: '1', cr: {since: '2026-03-01'}},
			{t: 'Book Two', a: ['Ann Vale'], s: 'Fern Saga', sn: '2', cr: {since: '2026-03-02'}},
		]),
		'series-info.json': JSON.stringify({'Fern Saga': {total: 2, status: 'reading-complete'}}),
	};
	const {els, storage} = await boot({page: 'index.html', files});
	els['readingDone-0'].dispatch('click');
	els['readingDone-1'].dispatch('click');
	await kept(storage);
	assert.equal((await kept(storage)).seriesInfo['Fern Saga'].status, 'finished');
	assert.equal(els.ioStatus.textContent, 'Finished Book One today. Undo');

	els.ioStatus.querySelector('.undo')!.dispatch('click');
	await idle();
	const saved = await kept(storage);
	assert.equal(saved.seriesInfo['Fern Saga'].status, 'reading-complete');
	assert.deepEqual(saved.books.find((book: any) => book.t === 'Book One').cr, {since: '2026-03-01'});
	assert.equal(saved.books.find((book: any) => book.t === 'Book Two').r.length, 1);
});

test('editing listening status follows series progress and a manual status in the same save takes precedence', async () => {
	const files = {
		'books.json': JSON.stringify([
			{t: 'Book One', a: ['Ann Vale'], s: 'Fern Saga', sn: '1'},
			{t: 'Book Two', a: ['Ann Vale'], s: 'Fern Saga', sn: '2', ls: false},
		]),
		'series-info.json': JSON.stringify({'Fern Saga': {total: 2, status: 'planned-complete'}}),
	};
	const reading = await bootEditBook('Book Two', {files});
	const {storage} = reading;
	const status = async () => (await kept(storage)).seriesInfo['Fern Saga'].status;
	typeIn(reading.els, 'b0_crs', '2026-02-01');
	assert.equal(await saveEdit(reading), true);
	assert.equal(await status(), 'reading-complete');

	const finish = await bootEditBook('Book Two', {storage, files: null});
	typeIn(finish.els, 'b0_crs', '');
	typeIn(finish.els, 'b0_ls', 'listened');
	assert.equal(await saveEdit(finish), true);
	assert.equal(await status(), 'finished', 'an undated listen counts as completed');

	const reopen = await bootEditBook('Book Two', {storage, files: null});
	typeIn(reopen.els, 'b0_ls', 'unlistened');
	assert.equal(await saveEdit(reopen), true);
	assert.equal(await status(), 'reading-complete');

	const manual = await bootEdit('Fern Saga', {storage, files: null});
	const i = manual.get('DRAFTS.findIndex(d => d.book.title === "Book Two")');
	typeIn(manual.els, `b${i}_ls`, 'listened');
	typeIn(manual.els, 'sf_status', 'planned-complete');
	assert.equal(await saveEdit(manual), true);
	assert.equal(await status(), 'planned-complete');

	const series = await bootSeries('Fern Saga', {storage, files: null});
	series.els.seriesStatus.value = 'paused-complete';
	series.els.seriesStatus.dispatch('change');
	await idle();
	const paused = await bootEditBook('Book Two', {storage, files: null});
	typeIn(paused.els, 'b0_ls', 'unlistened');
	assert.equal(await saveEdit(paused), true);
	const finishWhilePaused = await bootBook('Book Two', {storage, files: null});
	finishWhilePaused.els.results.querySelector('.readToday')!.dispatch('click');
	await idle();
	assert.equal(await status(), 'paused-complete');
});

test('starting the first listen gives a series with no status one, and Undo clears it again', async () => {
	const files = {
		'books.json': JSON.stringify([{t: 'Book One', a: ['Ann Vale'], s: 'Fern Saga', sn: '1', ls: false}]),
	};
	const {els, storage} = await bootBook('Book One', {files});
	els.results.querySelector('.startReading')!.dispatch('click');
	await idle();
	assert.equal((await kept(storage)).seriesInfo['Fern Saga'].status, 'reading');
	els.ioStatus.querySelector('.undo')!.dispatch('click');
	await idle();
	const saved = await kept(storage);
	assert.equal(saved.seriesInfo['Fern Saga'], undefined);
	assert.equal(saved.books[0].cr, undefined);
});

// ------------------------------------------------------------------ Home
/** The demo catalog with The Drowned Chart being listened to, and where you are with each series. */
function listeningFiles() {
	const books = demoBooks.map(b => {
		if (b.t === 'The Drowned Chart')
			return {...b, cr: {since: '2026-11-18', at: 22814}, e: [{...b.e[0], len: 665}]};
		if (b.t === 'A Storm Named Wren') return {...b, ls: false};
		return b;
	});
	const info = JSON.parse(DEMO_INFO);
	info['The Lantern Coast'].reading = 'reading';
	info['Halloway & Finch'].reading = 'waiting';
	info['The Orchard Cycle'] = {reading: 'waiting'};
	return {...DEMO, 'books.json': JSON.stringify(books), 'series-info.json': JSON.stringify(info)};
}
test('Home shows the book you are listening to, the next books of your series, the books missing from them and what you finished last', async () => {
	const {els, get, readable} = await boot({page: 'index.html', files: listeningFiles()});
	assert.equal(els.pageTitle.textContent, 'Home');
	assert.equal(els.subtitle.textContent, `${demoBooks.length} audiobooks and 3 series`);
	assert.equal(els.toggleAdd.getAttribute('href'), 'edit.html#add');
	// the on-air card: its cover on its colors, since when, its title, series and number, who wrote and narrates it,
	// and where you are on a bar
	const lantern = seriesIdOf(get, 'The Lantern Coast');
	const card = els.results.querySelector('section.nowCard')!;
	assert.equal(card.getAttribute('style'), `--tint: ${get(`Cover.palette('${lantern}').bg`)}`);
	const html = readable(card.innerHTML);
	assert.match(
		html,
		/^<a class="coverLink" href="book\.html#book=The\+Drowned\+Chart" tabindex="-1" aria-hidden="true"><span class="cover drawn large nowCover" /,
	);
	assert.match(
		html,
		/<p class="readingText"><span class="live" aria-hidden="true"><\/span>Listening now, since November 18, 2026<\/p><h2 class="nowTitle"><a href="book\.html#book=The\+Drowned\+Chart">The Drowned Chart<\/a><\/h2><p class="nowMeta"><a href="series\.html#series=The\+Lantern\+Coast">The Lantern Coast<\/a>, book 3<\/p><p class="nowMeta"><a href="author\.html#a=Marisol\+Quenby">Marisol Quenby<\/a>, narrated by <a href="narrator\.html#n=Tobias\+Frane">Tobias Frane<\/a><\/p>/,
	);
	assert.match(
		html,
		/<div class="scrub" role="progressbar" aria-valuemin="0" aria-valuemax="100" aria-valuenow="57" aria-label="How far you are"><span style="width: 57%"><\/span><\/div><p class="times"><span>6:20:14<\/span><span>57%<\/span><span>11:05:00<\/span><\/p>/,
	);
	assert.equal(els['readingAt-0'].value, '6:20:14');
	assert.deepEqual(
		['readingSave-0', 'readingDone-0', 'readingStop-0'].map(id => els[id].textContent),
		['Save place', 'Finished today', 'Stop listening'],
	);
	// up next in the series you are listening to: the book after the one you are listening to
	const next = readable(els.results.querySelector('section.upNext')!.innerHTML);
	assert.match(
		next,
		/<li class="homeRow"><a class="coverLink" href="book\.html#book=A\+Storm\+Named\+Wren" [^>]*><span class="cover drawn small rowCover" [^>]*>.*?<\/span><\/a><div class="homeRowText"><span class="homeRowTitle"><a href="book\.html#book=A\+Storm\+Named\+Wren">A Storm Named Wren<\/a><\/span><span class="homeRowMeta"><a href="series\.html#series=The\+Lantern\+Coast">The Lantern Coast<\/a>, book 4<\/span><\/div><button type="button" class="btn small startNext">\+ Start listening<\/button><\/li>/,
	);
	assert.equal(
		els.results.querySelector('section.upNext')!.querySelectorAll('li').length,
		1,
		'only the series you listen to',
	);
	// missing from the series you listen to or wait on: the numbers you lack, with the note; one with no total
	const missing = readable(els.results.querySelector('section.missingBooks')!.innerHTML);
	assert.match(
		missing,
		/<li class="homeRow"><span class="slot" aria-hidden="true">5<\/span><div class="homeRowText"><span class="homeRowTitle"><a href="series\.html#series=The\+Lantern\+Coast">The Lantern Coast<\/a>, book 5<\/span><span class="homeRowMeta">book 5 is announced \(fictional demo data\)<\/span><\/div><a class="btn small" href="edit\.html#series=The\+Lantern\+Coast" title="Ask the other catalogs about it">Ask the catalogs<\/a><\/li>/,
	);
	assert.match(
		missing,
		/<span class="slot" aria-hidden="true">\?<\/span><div class="homeRowText"><span class="homeRowTitle"><a href="series\.html#series=The\+Orchard\+Cycle">The Orchard Cycle<\/a><\/span><span class="homeRowMeta">How many books\? No total yet<\/span><\/div><a class="btn small" href="edit\.html#series=The\+Orchard\+Cycle"/,
	);
	assert.doesNotMatch(missing, /Halloway/, 'none missing');
	// recently finished: the last listened first, each with its date in words
	const recent = els.results.querySelector('section.recent')!;
	assert.deepEqual(
		recent
			.querySelectorAll('.tile')
			.map(t => [t.querySelector('.tileTitle')!.textContent, t.querySelector('.tileMeta')!.textContent]),
		[
			["The Clockmaker's Apprentice", 'January 9, 2026'],
			['The Salt Road', 'November 20, 2025'],
			['The Ledger of Small Hours', 'February 2024'],
			['Beacons at Low Tide', 'July 14, 2023'],
			['An Atlas of Quiet Places', '2022'],
		],
	);
	assert.equal(recent.querySelector('a.homeAll')!.getAttribute('href'), 'library.html#view=books&sort=read');
});
test("Home's listening card saves your place, stops and finishes as a book's page does, and Up next starts the next book", async () => {
	const storage = new Map<string, string>();
	const {els, get} = await boot({page: 'index.html', files: listeningFiles(), storage});
	const stored = async (t: string) => (await kept(storage)).books.find((b: any) => b.t === t);
	const today = get('Text.today()');
	const upNext = () =>
		els.results
			.querySelector('section.upNext')!
			.querySelectorAll('.homeRowTitle')
			.map(t => t.textContent);
	// Save place
	els['readingAt-0'].value = '7:00:00';
	els['readingSave-0'].dispatch('click');
	await idle();
	assert.deepEqual((await stored('The Drowned Chart')).cr, {since: '2026-11-18', at: 25200});
	assert.equal(els.ioStatus.textContent, 'At 7:00:00 in The Drowned Chart. Undo');
	assert.match(els.results.innerHTML, /aria-valuenow="63"/);
	// Stop listening: the card says nothing is listened to now, and the book is up next again; Undo puts it back
	els['readingStop-0'].dispatch('click');
	await idle();
	assert.equal((await stored('The Drowned Chart')).cr, undefined);
	assert.match(
		els.results.innerHTML,
		/<section class="nowCard idle"><p class="readingText">Not listening to a book now<\/p><p class="homeQuiet">Find the next one in the <a href="library\.html">Library<\/a>, and press \+ Start listening on its page\.<\/p><\/section>/,
	);
	assert.deepEqual(upNext(), ['The Drowned Chart']);
	els.ioStatus.querySelector('.undo')!.dispatch('click');
	await idle();
	assert.deepEqual((await stored('The Drowned Chart')).cr, {since: '2026-11-18', at: 25200});
	assert.equal(els['readingAt-0'].value, '7:00:00');
	// Finished today: listened today, at the head of Recently finished
	els['readingDone-0'].dispatch('click');
	await idle();
	const finished = await stored('The Drowned Chart');
	assert.deepEqual([finished.r, finished.cr], [[today], undefined]);
	assert.equal(els.ioStatus.textContent, 'Finished The Drowned Chart today. Undo');
	assert.equal(
		els.results.querySelector('section.recent')!.querySelector('.tileTitle')!.textContent,
		'The Drowned Chart',
	);
	assert.deepEqual(upNext(), ['A Storm Named Wren']);
	// + Start listening on the next book: it is the one on the card now, and nothing is up next in the series
	els.results.querySelector('section.upNext')!.querySelector('button.startNext')!.dispatch('click');
	await idle();
	assert.deepEqual((await stored('A Storm Named Wren')).cr, {since: today});
	assert.equal(els.ioStatus.textContent, 'Listening to A Storm Named Wren now. Undo');
	assert.equal(els.results.querySelector('.nowTitle')!.textContent, 'A Storm Named Wren');
	assert.deepEqual(upNext(), []);
	assert.match(
		els.results.querySelector('section.upNext')!.innerHTML,
		/<p class="homeQuiet">Set a series to Listening on its page, and its next book shows here\.<\/p>/,
	);
});
test('Home says so quietly when nothing is listened to, missing or finished yet, and an empty catalog opens on Start your catalog', async () => {
	const mine = JSON.stringify([{t: 'Lone', a: ['Ann Vale']}]);
	const {els} = await boot({page: 'index.html', files: {'books.json': mine}});
	assert.equal(els.subtitle.textContent, '1 audiobook and 0 series');
	assert.match(els.results.innerHTML, /<section class="nowCard idle">/);
	assert.match(els.results.innerHTML, /Set a series to Listening on its page, and its next book shows here\./);
	assert.match(els.results.innerHTML, /No books missing from the series you listen to or wait on\./);
	assert.match(els.results.innerHTML, /No dates listened yet: \+ Listened today on a book's page adds one\./);
	assert.doesNotMatch(els.results.innerHTML, /homeAll/, 'nothing to see all of');
	assert.equal(els.homeYear.hidden, true, 'no This year line without a date listened');
	const empty = await boot({page: 'index.html', files: null});
	assert.equal(empty.els.subtitle.textContent, 'Your catalog is empty');
	// three ways in, each a card that opens where it is done
	const start = empty.els.results.querySelector('section.startCatalog')!;
	assert.equal(start.querySelector('h2')!.textContent, 'Start your catalog');
	assert.deepEqual(
		start
			.querySelectorAll('a.startCard')
			.map(a => [a.id, a.getAttribute('href'), a.querySelector('.startTitle')!.textContent]),
		[
			['startImport', 'import.html#catalogs', 'Bring in your library'],
			['startRestore', 'import.html#backupPanel', 'Restore or sync'],
			['startAdd', 'edit.html#add', 'Add a book'],
		],
	);
	// with the marks of the catalogs Import & sync has, and Import & sync's catalogs where the card goes
	assert.deepEqual(
		empty.els.startImport.querySelectorAll('.catIcon').map(m => m.getAttribute('data-mark')),
		['Au', 'Gr', 'Hc', 'AD'],
	);
	assert.match(read('import.html'), /<h2 class="pageSection" id="catalogs">Catalogs<\/h2>/);
	assert.match(read('import.html'), /id="backupPanel"/);
	assert.equal(empty.els.homeYear.hidden, true);
});
test("Home's This year line counts this year's listens and their hours, and links to Insights", async () => {
	const year = new Date().getFullYear();
	const books = JSON.stringify([
		{t: 'Tide One', a: ['Ann Vale'], r: [`${year}-02-01`, `${year - 1}-05`], e: [{len: 600}]},
		{t: 'Tide Two', a: ['Ann Vale'], r: [String(year)], e: [{len: 90}, {len: 90}]},
		{t: 'Tide Three', a: ['Ann Vale'], r: [`${year}-03-04`]},
		{t: 'Tide Four', a: ['Ann Vale'], r: [`${year - 2}-03-04`], e: [{len: 300}]},
	]);
	const {els} = await boot({page: 'index.html', files: {'books.json': books}});
	await idle();
	assert.equal(els.homeYear.hidden, false);
	// Tide Three's length is unknown, so its listen adds no hours
	assert.equal(els.homeYear.textContent, 'This year: 3 listens, 12 hours');
	assert.match(
		els.homeYear.innerHTML,
		/^<a href="insights\.html"><span class="icon i-insights" aria-hidden="true"><\/span>/,
	);
	const last = JSON.stringify([{t: 'Tide Four', a: ['Ann Vale'], r: [`${year - 2}-03-04`]}]);
	const before = await boot({page: 'index.html', files: {'books.json': last}});
	await idle();
	assert.equal(before.els.homeYear.textContent, 'This year: no listens with a date yet');
});
test('removing a book excludes it from imports, and Export / Import carry the exclusions', async () => {
	const mine = JSON.stringify([
		{t: 'Keep', a: ['Ann Vale']},
		{t: 'Gone', a: ['Ann Vale'], e: [{ext: {'audible.com': 'BGONE2'}}]},
	]);
	const files = {'books.json': mine, 'excluded.txt': '# header\nBOLD\n'};
	const {ctx, get, storage} = await removeBook('Gone', {files});
	assert.deepEqual(get('CATALOG.books'), []);
	assert.equal(ctx.location.assigned, 'library.html#view=books');
	assert.deepEqual(
		(await kept(storage)).books.map((b: any) => b.t),
		['Keep'],
	);
	assert.deepEqual((await kept(storage)).excluded, ['BOLD', 'BGONE2', 'Gone | Ann Vale']);

	// on the import page, an import (Audible by id, or Goodreads by title) does not bring it back
	const imp = await boot({page: 'import.html', files, storage});
	imp.els.audibleImportBtn.listeners.click[0]();
	await idle();
	imp.els.importCsvFile.listeners.change[0]({
		target: {
			files: [
				{
					name: 'l.csv',
					text: 'Title,Title Short,Series,Authors,Narrators,Progress,ASIN\nx,Gone,,Ann Vale,,Finished,BGONE2\n',
				},
			],
			value: '',
		},
	});
	await idle();
	assert.match(imp.els.importPreviewBody.innerHTML, /excluded from imports\): 1/);
	imp.els.goodreadsImportBtn.listeners.click[0]();
	await idle();
	imp.els.importCsvFile.listeners.change[0]({
		target: {
			files: [
				{
					name: 'g.csv',
					text: 'Title,Author,Additional Authors,Binding,Exclusive Shelf,Bookshelves\nGone,Ann Vale,,Audible Audio,read,\n',
				},
			],
			value: '',
		},
	});
	await idle();
	assert.match(imp.els.importPreviewBody.innerHTML, /excluded from imports\): 1/);

	// a reload keeps the exclusions along with the edit
	await boot({files, storage});
	assert.deepEqual((await kept(storage)).excluded, ['BOLD', 'BGONE2', 'Gone | Ann Vale']);

	// Export has the whole list; Import adds it to another page's list
	const blobs: string[] = [];
	imp.ctx.Blob = class {
		constructor(parts: any) {
			blobs.push(parts.join(''));
		}
	};
	imp.ctx.URL = {createObjectURL: () => 'blob:x', revokeObjectURL() {}};
	imp.els.exportBtn.listeners.click[0]();
	await idle();
	const backup = JSON.parse(blobs[0]);
	assert.deepEqual(backup.exclusions, ['BGONE2', 'BOLD', 'Gone | Ann Vale'], 'a list, sorted');
	const other = await boot({page: 'import.html', files: {'books.json': '[]', 'excluded.txt': 'BOLD\nOther\n'}});
	await other.els.importFile.listeners.change[0]({
		target: {files: [{name: 'b.json', text: JSON.stringify(backup)}], value: ''},
	});
	await idle();
	assert.deepEqual(other.get('CATALOG.exclusions.entries'), ['BOLD', 'OTHER', 'BGONE2', 'Gone | Ann Vale']);
	assert.match(other.els.ioStatus.textContent, /2 more excluded from imports/);
});
test("a book's Edit page links to the book, and Discard returns to it", async () => {
	const edit = await bootEditBook('The Drowned Chart');
	const {els, ctx, get} = edit;
	const id = get('EDITING.id');
	assert.equal(ctx.location.hash, `#book=${id}`, 'an address by its title is turned into its id');
	assert.equal(els.subtitle.textContent, 'Editing The Drowned Chart');
	assert.equal(els['book-0'].querySelector('a.whOpen')!.getAttribute('href'), `book.html#book=${id}`);
	assert.equal(get('DRAFTS.length'), 1);
	assert.ok(!els.catalogPanel.hidden, 'the other catalogs are asked about it');
	assert.equal(els.bookRemove.hidden, false, 'Remove book, at the end');
	els.discardBtn.listeners.click[0]();
	assert.equal(ctx.location.assigned, `book.html#book=${id}`);
	const none = await bootEditBook('No Such Book');
	assert.equal(none.els.subtitle.textContent, 'There is no such book in the catalog.');
	assert.match(
		none.els.catalogNotes.innerHTML,
		/look for it in the <a href="library\.html">Library<\/a>, or search with \//,
	);
	assert.equal(none.els.bookPanel.hidden, true);
	assert.equal(none.els.workbench.hidden, true, 'nothing to edit below the bar');
});
test("an Edit page for a book or author the catalog doesn't have has nothing to review", async () => {
	for (const hash of ['#book=No+Such+Book', '#author=No+Such+Author']) {
		const {els, get, ctx} = await boot({page: 'edit.html', hash});
		await idle();
		assert.equal(get('EDITING.kind'), 'missing', hash);
		await els.reviewBtn.listeners.click[0]();
		await idle();
		assert.ok(!els.reviewPanel.open, 'Review opens nothing');
		assert.notEqual(els.seriesFormError.scrolledTo, true, 'nor points at the series panel');
		els.discardBtn.listeners.click[0]();
		assert.ok(!ctx.location.assigned, 'Discard has nowhere to go back to');
	}
});
test('with a book removed, edits of the others save to the right books, in another tab too', async () => {
	const mine = JSON.stringify([
		{t: 'First', a: ['Ann Vale']},
		{t: 'Second', a: ['Ann Vale']},
		{t: 'Third', a: ['Ann Vale']},
	]);
	const {storage} = await removeBook('First', {files: {'books.json': mine}});
	const second = await bootEditBook('Second', {storage});
	typeIn(second.els, 'b0_t', 'Second, Edited');
	assert.equal(await saveEdit(second), true);
	assert.deepEqual(
		(await kept(storage)).books.map((b: any) => b.t),
		['Second, Edited', 'Third'],
	);
	// another book removed while this one is open
	const again = await bootEditBook('Second, Edited', {storage});
	await removeBook('Third', {storage});
	typeIn(again.els, 'b0_t', 'Second, Again');
	assert.equal(await saveEdit(again), true);
	assert.deepEqual(
		(await kept(storage)).books.map((b: any) => b.t),
		['Second, Again'],
	);
});
test('series show which books are missing, and can be filtered to those; one without a note shows none', async () => {
	const {ctx, els, storage} = await boot();
	await idle();
	// (worked out on Tidy up, which holds the whole catalog)
	const whole = await boot({page: 'tidy.html', storage});
	const info = JSON.parse(DEMO_INFO);
	const gaps = Object.keys(info).filter(name => whole.get(`CATALOG.missing(${JSON.stringify(name)})`).length);
	assert.ok(
		gaps.length > 0 && gaps.length < Object.keys(info).length,
		'the demo data should have a series with gaps and one without',
	);
	// a card names the numbers it lacks, and its strip shows them dotted
	assert.match(els.results.innerHTML, /<p class="cardAmount">\d+ of \d+, books? [\d, –]+ missing<\/p>/);
	assert.match(els.results.innerHTML, /<i class="miss"><\/i>/);

	els.missingFilter.dispatch('click');
	await idle();
	assert.equal(seriesNames(els.results.innerHTML).length, gaps.length, 'no Standalone card either');
	assert.equal(els.resultCount.textContent, gaps.length > 1 ? `${gaps.length} series` : '1 series');
	assert.equal(ctx.location.hash, '#missing');

	// a series' page lists each number it lacks as a row of its own, the first with the series' note
	const page = await bootSeries(gaps[0], {storage});
	const missing = whole.get(`CATALOG.missing(${JSON.stringify(gaps[0])})`);
	assert.deepEqual(
		[...page.els.results.innerHTML.matchAll(/<li class="track gap"><span class="trackNum">(\d+)<\/span>/g)].map(m =>
			Number(m[1]),
		),
		missing,
	);
	assert.match(
		page.els.results.innerHTML,
		new RegExp(
			`<li class="track gap"><span class="trackNum">${missing[0]}</span><span class="coverSlot" aria-hidden="true"></span><div class="trackInfo"><span class="trackTitle">Book ${missing[0]}</span><span class="trackMeta">Not in your catalog</span><span class="trackMeta trackNote">${info[gaps[0]].note.replace(/[()]/g, '\\$&')}</span></div><span class="trackMark"></span></li>`,
		),
	);
	assert.equal(page.els.seriesNote.hidden, true, 'the note is said once, with the missing books');

	// a series without a note shows none, never "undefined"
	const mine = JSON.stringify([{t: 'Gull Song', a: ['Ann Vale'], s: 'Gull Isle', sn: '1', e: [{n: ['Cy Hale']}]}]);
	const files = {
		'books.json': mine,
		'series-info.json': JSON.stringify({'Gull Isle': {total: 5, status: 'ongoing'}}),
	};
	const noNote = await boot({files});
	assert.match(noNote.els.results.innerHTML, /<p class="cardAmount">1 of 5, books 2–5 missing<\/p>/);
	assert.doesNotMatch(noNote.els.results.innerHTML, /undefined/);
	const gull = await bootSeries('Gull Isle', {storage: noNote.storage, files});
	assert.equal(gull.els.results.querySelectorAll('.track.gap').length, 4);
	assert.doesNotMatch(gull.els.results.innerHTML, /trackNote|undefined/);
});
test('a series and a book keep their ids in external catalogs, typed as an id or pasted as an address', async () => {
	const edit = await bootEdit('The Lantern Coast');
	const {els, get, storage} = edit;
	assert.equal(els.sf_ext_goodreads.value, '90001');
	assert.equal(els.sf_ext_hardcover.value, 'the-lantern-coast-sample');
	els.sf_ext_audible.value = 'https://www.audible.com/series/The-Lantern-Coast-Audiobooks/B0LANTERN1?ref=x';
	els.sf_ext_goodreads.value = '';
	assert.ok(await saveEdit(edit));
	// Hardcover's series by the name in its address, as no token is saved to look up its number
	assert.deepEqual(get("CATALOG.infoByName('series').get('The Lantern Coast').external"), {
		'audible.com': 'B0LANTERN1',
		hardcover: 'the-lantern-coast-sample',
	});
	assert.match(
		els.ioStatus.textContent,
		/^Saved The Lantern Coast\. Kept Hardcover's series by the name in its address, as no Hardcover API token is saved/,
	);
	assert.deepEqual((await kept(storage)).seriesInfo['The Lantern Coast'].ext, {
		'audible.com': 'B0LANTERN1',
		hardcover: 'the-lantern-coast-sample',
	});
	const series = await bootSeries('The Lantern Coast', {storage});
	assert.match(
		series.els.seriesLinks.innerHTML,
		/<a class="authorlink" href="https:\/\/www\.audible\.com\/series\/B0LANTERN1" target="_blank" rel="noopener">Audible ↗<\/a>/,
	);
	// something that is neither is refused
	els.sf_ext_goodreads.value = 'https://www.goodreads.com/book/show/4242';
	assert.equal(await saveEdit(edit), false);
	assert.match(els.seriesFormError.textContent, /Goodreads: https:\/\/www\.goodreads\.com\/book\/show\/4242/);
	assert.ok(get('EDITING.id'));

	// a book's Goodreads work, by its address, and its work on Open Library and its item on Wikidata
	const bookEdit = await bootEditBook(SALT_ROAD, {storage});
	await typeBookId(bookEdit.els, 'goodreads', 'https://www.goodreads.com/work/editions/990001-the-salt-road');
	assert.equal(bookEdit.get("DRAFTS[0].book.idOn('goodreads')"), '990001');
	bookEdit.els.b0_ext_openlibrary.value = 'https://openlibrary.org/works/OL123W/The_Salt_Road';
	await typeBookId(bookEdit.els, 'wikidata', 'q1001');
	assert.equal(await saveEdit(bookEdit), true);
	assert.deepEqual((await kept(storage)).books[0].ext, {
		goodreads: '990001',
		openlibrary: 'OL123W',
		wikidata: 'Q1001',
	});
	const book = await bootBook(SALT_ROAD, {storage});
	assert.match(
		book.els.results.innerHTML,
		/<a class="cat" href="https:\/\/www\.goodreads\.com\/work\/editions\/990001" target="_blank" rel="noopener"><span class="catIcon cat-goodreads" [^>]*><\/span><span><b>Goodreads book<\/b> 990001<\/span><\/a>/,
	);
});
test('a series is edited on its Edit series page, and removed from its books', async () => {
	const info = JSON.parse(DEMO_INFO);
	const [name] = Object.keys(info);
	const storage = new Map<string, string>();
	assert.equal((await boot({storage})).els.seriesEdit, undefined, 'not in the overview');
	const {els, get, follow} = await bootSeries(name, {storage});
	const id = seriesIdOf(get, name);
	assert.equal(els.seriesEdit.hidden, false, 'at the top of the page of the series, beside + Add a book');
	assert.equal(els.seriesEdit.getAttribute('href'), `edit.html#series=${id}`);
	assert.doesNotMatch(els.results.innerHTML, /sedit/, 'not after its books');
	follow('#standalone');
	await idle();
	assert.equal(els.seriesEdit.hidden, true, 'the Standalone books are no series');
	const books = await boot({page: 'library.html', hash: '#view=books', storage});
	assert.equal(books.els.seriesEdit, undefined, 'nor in the list of all books');
	assert.doesNotMatch(books.els.results.innerHTML, /sedit|Compare with Hardcover/);

	// the page starts from the current entry, and lists its books
	let edit = await bootEdit(name, {storage});
	assert.equal(edit.get('EDITING.id'), id);
	assert.equal(edit.els.sf_name.value, name);
	assert.equal(edit.els.sf_total.value, String(info[name].total));
	assert.equal(edit.els.sf_status.value, info[name].status);
	assert.equal(edit.els.sf_reading, undefined);
	assert.match(edit.els.sf_status.innerHTML, /<option value="reading-ongoing">Listening now \(ongoing\)<\/option>/);
	assert.equal(edit.els.sf_note.value, info[name].note);
	assert.equal(edit.els.subtitle.textContent, `Editing ${name}`);
	assert.equal(edit.els.seriesPanelTitle.textContent, name);
	assert.equal(edit.els.sf_url, undefined, 'a series keeps no site: its author or publisher does');
	const count = demoBooks.filter(b => b.s === name).length;
	assert.equal(edit.get('DRAFTS.length'), count);
	assert.equal(edit.els.changeCount.textContent, 'No changes yet');
	Object.assign(edit.els.sf_total, {value: '7'});
	Object.assign(edit.els.sf_status, {value: 'reading-ongoing'});
	Object.assign(edit.els.sf_note, {value: '  book 8   is announced '});
	// Review & save lists what changes, and saves nothing until Save
	await edit.els.reviewBtn.listeners.click[0]();
	await idle();
	assert.ok(edit.els.reviewPanel.open);
	assert.match(edit.els.reviewList.textContent, /Books released: 7/);
	assert.match(edit.els.reviewList.textContent, /Note: book 8 is announced/);
	assert.match(edit.els.reviewList.textContent, /Series status: Listening now \(ongoing\)/);
	assert.equal(edit.get(`CATALOG.infoByName('series').get(${JSON.stringify(name)}).total`), info[name].total);
	await edit.els.reviewSaveBtn.listeners.click[0]();
	await idle();
	assert.deepEqual(edit.get(`CATALOG.infoByName('series').get(${JSON.stringify(name)})`), {
		total: 7,
		status: 'reading-ongoing',
		note: 'book 8 is announced',
	});
	assert.equal(edit.els.ioStatus.textContent, `Saved ${name}.`);
	assert.deepEqual((await kept(storage)).seriesInfo[name].total, 7);

	// invalid input is refused with a message, and nothing changes
	Object.assign(edit.els.sf_total, {value: 'lots'});
	Object.assign(edit.els.sf_note, {value: ''});
	assert.equal(await saveEdit(edit), false);
	assert.match(edit.els.seriesFormError.textContent, /total must be a positive integer/);
	assert.equal(edit.get(`CATALOG.infoByName('series').get(${JSON.stringify(name)}).total`), 7);
	// Discard puts back what is stored, and goes back to the series' page
	edit.els.discardBtn.listeners.click[0]();
	await idle();
	assert.equal(edit.els.sf_total.value, '7');
	assert.equal(edit.ctx.location.assigned, 'series.html#series=' + id);

	// a series with nothing kept about it gets it ("many" is allowed)
	const bare = demoBooks.map(b => b.s).find(s => s && !(s in info));
	assert.ok(bare, 'the demo data has a series without info');
	edit = await bootEdit(bare, {storage});
	assert.equal(edit.els.sf_total.value, '');
	Object.assign(edit.els.sf_total, {value: 'Many'});
	Object.assign(edit.els.sf_status, {value: 'complete'});
	Object.assign(edit.els.sf_note, {value: 'finished'});
	assert.ok(await saveEdit(edit));
	assert.deepEqual(edit.get(`CATALOG.infoByName('series').get(${JSON.stringify(bare)})`), {
		total: 'many',
		status: 'complete',
		note: 'finished',
	});

	// a status left unknown, or a total left empty, is kept out
	Object.assign(edit.els.sf_status, {value: ''});
	assert.ok(await saveEdit(edit));
	assert.deepEqual(edit.get(`CATALOG.infoByName('series').get(${JSON.stringify(bare)})`), {
		total: 'many',
		note: 'finished',
	});
	edit = await bootEdit(bare, {storage});
	assert.equal(edit.els.sf_status.value, '', 'unknown, not ongoing');

	// where you are with it alone is enough to keep, and opens in its field
	for (const field of [edit.els.sf_total, edit.els.sf_note]) field.value = '';
	Object.assign(edit.els.sf_status, {value: 'planned'});
	assert.ok(await saveEdit(edit));
	assert.deepEqual(edit.get(`CATALOG.infoByName('series').get(${JSON.stringify(bare)})`), {status: 'planned'});
	edit = await bootEdit(bare, {storage});
	assert.equal(edit.els.sf_status.value, 'planned');
	Object.assign(edit.els.sf_status, {value: ''});

	// emptying every field keeps nothing about it, and the series stays
	for (const field of [edit.els.sf_total, edit.els.sf_note]) field.value = '';
	assert.ok(await saveEdit(edit));
	assert.equal(edit.els.seriesFormError.textContent, '');
	assert.equal(edit.get(`CATALOG.infoByName('series').has(${JSON.stringify(bare)})`), false);
	assert.equal(edit.els.ioStatus.textContent, `Saved ${bare}.`);
	assert.ok(
		databaseOf(storage)
			.records('series')
			.some(x => x.name === bare),
	);

	// Remove series warns first, then takes it off its books, which stay, and goes to every series
	edit = await bootEdit(name, {storage});
	edit.els.seriesRemoveBtn.listeners.click[0]();
	await idle();
	assert.equal(
		edit.els.seriesFormError.textContent,
		`This takes ${name} off its ${count} books, which stay in the catalog without a series or a number in it, and removes the series. Press Remove series again to do it.`,
	);
	assert.equal(
		edit.get(`CATALOG.books.filter(b => b.series === ${JSON.stringify(name)}).length`),
		count,
		'nothing changed yet',
	);
	await edit.els.seriesRemoveBtn.listeners.click[0]();
	await idle();
	assert.equal(edit.ctx.location.replaced, 'library.html');
	const saved = await kept(storage);
	assert.equal(saved.books.length, demoBooks.length);
	assert.equal(
		saved.books.filter((b: any) => b.s === name || (!b.s && b.sn)).length,
		0,
		'no series, and no number in it',
	);
	assert.equal(name in saved.seriesInfo, false);
	assert.equal(
		databaseOf(storage)
			.records('series')
			.some(x => x.id === id),
		false,
	);
});
test('a series saved with two statuses opens with one combined status and saves it in place', async () => {
	const {database, storage} = await boot();
	const record = database.records('series').find(rec => rec.name === 'The Lantern Coast');
	assert.equal(record.status, 'ongoing');
	const db = await CatalogDatabase.open(database as unknown as IDBFactory);
	const tx = db.db.transaction('series', 'readwrite');
	tx.objectStore('series').put({...record, reading: 'finished'});
	await new Promise<void>(resolve => {
		tx.oncomplete = () => resolve();
	});
	db.db.close();

	const edit = await bootEdit('The Lantern Coast', {storage});
	assert.equal(edit.els.sf_status.value, 'waiting');
	assert.equal(edit.els.changeCount.textContent, 'No changes yet');
	edit.els.sf_status.value = 'reading-ongoing';
	assert.ok(await saveEdit(edit));
	const saved = database.records('series').find(rec => rec.id === record.id);
	assert.equal(saved.status, 'reading-ongoing');
	assert.equal('reading' in saved, false);
	assert.equal(saved.total, record.total);
	assert.equal(saved.note, record.note);
});

test('a series kept by an id alone shows no total or status', async () => {
	const books = JSON.stringify([
		{t: 'Fern 1', a: ['Bo Reed'], s: 'Fern Saga', sn: '1'},
		{t: 'Fern 2', a: ['Bo Reed'], s: 'Fern Saga', sn: '2'},
	]);
	const files = {'books.json': books, 'series-info.json': JSON.stringify({'Fern Saga': {ext: {goodreads: '90009'}}})};
	const {els, storage} = await boot({files});
	assert.match(
		els.results.innerHTML,
		/Fern Saga<\/a><\/h2><p class="cardBy">.*?<\/p><span class="strip" aria-hidden="true"><i><\/i><i><\/i><\/span><p class="cardAmount">2 books, total unknown<\/p><\/div>/,
	);
	const series = await bootSeries('Fern Saga', {storage, files: null});
	assert.equal(series.els.subtitle.textContent, '2 books');
	assert.equal(series.els.seriesStatus.value, '');
	assert.match(series.els.seriesLinks.innerHTML, /<a [^>]*goodreads[^>]*>Goodreads ↗<\/a>/);
	assert.equal(series.els.results.querySelectorAll('.track.gap').length, 0, 'no number known missing');
	const author = await boot({page: 'author.html', hash: '#a=Bo+Reed', storage, files: null});
	assert.match(
		author.readable(author.els.creditBody.innerHTML),
		/Fern Saga<\/a> <span class="n">2 owned<\/span><\/p>/,
	);
	for (const html of [series.els.results.innerHTML, author.els.creditBody.innerHTML, els.results.innerHTML])
		assert.doesNotMatch(html, /undefined|released|owned of|ongoing|complete|class="status/);
});
test('a series and its status stay after the last book is removed, and the series can be removed', async () => {
	const books = JSON.stringify([{t: 'Fern 1', a: ['Bo Reed'], s: 'Fern Saga', sn: '1'}]);
	const info = JSON.stringify({'Fern Saga': {status: 'planned-ongoing'}});
	const {get, storage} = await boot({files: {'books.json': books, 'series-info.json': info}});
	const id = seriesIdOf(get, 'Fern Saga');
	await removeBook('Fern 1', {storage, files: null});
	const home = await boot({storage, files: null});
	assert.match(home.els.results.innerHTML, /Fern Saga<\/a><\/h2><p class="cardAmount">No books yet<\/p>/);
	assert.match(home.els.results.innerHTML, /Planned \(ongoing\)/);
	const page = await boot({page: 'series.html', hash: `#series=${id}`, storage, files: null});
	await idle();
	assert.match(page.els.results.innerHTML, /No books in Fern Saga yet: \+ Add a book adds one\.<\/p>$/);
	assert.equal(page.els.subtitle.textContent, 'No books yet');
	assert.equal(page.els.seriesStatus.value, 'planned-ongoing');
	assert.equal(page.els.seriesFan.className, 'fan fan-0', 'no covers to fan out');
	assert.equal(page.els.seriesEdit.hidden, false, 'it can still be edited, or removed');
	assert.equal(page.els.seriesEdit.getAttribute('href'), `edit.html#series=${id}`);
	const edit = await bootEdit('Fern Saga', {storage, files: null});
	assert.equal(edit.get('DRAFTS.length'), 0);
	edit.els.seriesRemoveBtn.listeners.click[0]();
	assert.equal(
		edit.els.seriesFormError.textContent,
		'This removes Fern Saga, which no book is in. Press Remove series again to do it.',
	);
	await edit.els.seriesRemoveBtn.listeners.click[0]();
	await idle();
	await kept(storage);
	assert.deepEqual(databaseOf(storage).records('series'), []);
});
test('a series can be renamed on its Edit series page, on every book in it', async () => {
	const {storage} = await boot();
	const info = JSON.parse(DEMO_INFO);
	const [name] = Object.keys(info);
	const count = demoBooks.filter(b => b.s === name).length;
	assert.ok(count > 0);

	await kept(storage);
	const seriesId = databaseOf(storage)
		.records('series')
		.find(x => x.name === name).id;
	let edit = await bootEdit(name, {storage});
	const {els, get} = edit;
	assert.equal(els.sf_name.value, name);
	Object.assign(els.sf_name, {value: '  The Renamed   Saga '});
	assert.ok(await saveEdit(edit));
	assert.equal(get(`CATALOG.books.filter(b => b.series === 'The Renamed Saga').length`), count);
	assert.equal(get(`CATALOG.books.some(b => b.series === ${JSON.stringify(name)})`), false);
	assert.deepEqual(get(`CATALOG.infoByName('series').get('The Renamed Saga')`), info[name]);
	assert.equal(get(`CATALOG.infoByName('series').has(${JSON.stringify(name)})`), false);
	assert.equal(get('EDITING.id'), seriesId, 'still the series shown, by its id');
	assert.equal(els.subtitle.textContent, 'Editing The Renamed Saga');
	assert.match(els.ioStatus.textContent, new RegExp(`Renamed .* on ${count} book`));
	const saved = await kept(storage);
	assert.ok(saved.seriesInfo['The Renamed Saga']);
	assert.deepEqual(
		databaseOf(storage)
			.records('series')
			.filter(x => x.name === 'The Renamed Saga')
			.map(x => x.id),
		[seriesId],
		'it keeps its id',
	);
	assert.equal(saved.books.filter((b: any) => b.s === 'The Renamed Saga').length, count);

	// a series without info is renamed without having to add some
	const bare = demoBooks.map(b => b.s).find(s => s && !(s in info));
	const bareCount = demoBooks.filter(b => b.s === bare).length;
	edit = await bootEdit(bare, {storage});
	Object.assign(edit.els.sf_name, {value: 'Plain Renamed'});
	assert.ok(await saveEdit(edit));
	assert.equal(edit.els.seriesFormError.textContent, '');
	assert.equal(edit.get(`CATALOG.books.filter(b => b.series === 'Plain Renamed').length`), bareCount);
	assert.equal(edit.get(`CATALOG.infoByName('series').has('Plain Renamed')`), false);

	// an empty name is refused
	Object.assign(edit.els.sf_name, {value: '   '});
	assert.equal(await saveEdit(edit), false);
	assert.match(edit.els.seriesFormError.textContent, /Give the series a name/);

	// joining another series is said in the review, and its info gives way to this page's
	Object.assign(edit.els.sf_name, {value: 'The Renamed Saga'});
	await edit.els.reviewBtn.listeners.click[0]();
	await idle();
	assert.match(edit.els.reviewList.textContent, /already a series called The Renamed Saga: these books move into it/);
	assert.equal(edit.get(`CATALOG.books.filter(b => b.series === 'Plain Renamed').length`), bareCount);
	await edit.els.reviewSaveBtn.listeners.click[0]();
	await idle();
	assert.equal(edit.get(`CATALOG.books.filter(b => b.series === 'The Renamed Saga').length`), count + bareCount);
	assert.deepEqual(edit.get(`CATALOG.infoByName('series').get('The Renamed Saga')`), info[name]);
});
test("Tidy up's possible duplicates: found, merged with the picked title, or kept apart", async () => {
	const mine = JSON.stringify([
		{
			t: 'The Salt Road',
			a: ['Marisol Quenby'],
			s: 'Lantern Coast',
			sn: '1',
			g: ['Fantasy'],
			e: [{ext: {'audible.com': 'B1'}}],
		},
		{
			t: 'Beacons',
			a: ['Marisol Quenby'],
			s: 'Lantern Coast',
			sn: '2',
			e: [{ext: {'audible.com': 'BBOX'}, p: ['Gull Audio']}],
		},
		{
			t: 'Salt Road',
			a: ['Marisol Quenby'],
			s: 'Lantern Coast',
			sn: '1',
			r: ['2023-06-02'],
			e: [{ext: {goodreads: '4242'}, n: ['Tobias Frane']}],
		},
		{
			t: 'The Drowned Chart',
			a: ['Marisol Quenby'],
			s: 'Lantern Coast',
			sn: '3',
			e: [{ext: {'audible.com': 'BBOX'}, p: ['Gull Audio']}],
		},
		{t: 'The Ledger', a: ['Priya Ostrander']},
		{t: 'The Ledger, Book 1', a: ['Priya Ostrander']},
	]);
	const files = {'books.json': mine};
	// every page's link says how many there are; a box set's titles share an edition but are not duplicates
	const home = await boot({files});
	await home.saved();
	assert.equal(home.els.dupCount.textContent, '2');

	const {ctx, els, get, run, storage} = await boot({page: 'tidy.html', files});
	// the books by the ids they are stored under
	const at = get('CATALOG.books.map(b => b.id)');
	assert.deepEqual(get('DUP_GROUPS'), [
		[at[0], at[2]],
		[at[4], at[5]],
	]);
	assert.match(els.dupSummary.textContent, /^2 possible duplicates among 6 audiobooks/);
	// the summary on top counts them, with Review going to them
	assert.equal(
		els['tidy-duplicates'].innerHTML,
		'<span class="tidyCount accent">2</span><span class="tidyText"><b>Possible duplicates</b><small>2 groups of books that look like one title entered twice</small></span><a class="btn small primary" href="#duplicates">Review</a>',
	);
	assert.match(
		els.dupBody.innerHTML,
		/name="dup-0-title"[^>]*checked=""> <span class="dup-label">Title<\/span> The Salt Road/,
	);
	assert.match(els.dupBody.innerHTML, /Becomes: The Salt Road/);
	// what both entries have alike is said once, above them
	assert.match(
		els.dupBody.innerHTML,
		/<p class="dup-shared"><span class="dup-label">Author<\/span> Marisol Quenby · <span class="dup-label">Series<\/span> Lantern Coast #1<\/p>/,
	);
	assert.equal((els.dupBody.innerHTML.match(/dup-label">Author</g) || []).length, 2, 'once per group');

	// pick the second entry's title, then merge: one book with both editions, the narrator and the date listened
	run('DUP_PICKS[0].title = 1; renderDuplicates()');
	assert.match(els.dupBody.innerHTML, /Becomes: Salt Road/);
	ctx.mergeGroup(0);
	assert.equal(get('CATALOG.books.length'), 5);
	assert.deepEqual(get('CATALOG.books[0]'), {
		t: 'Salt Road',
		a: ['Marisol Quenby'],
		s: 'Lantern Coast',
		sn: '1',
		g: ['Fantasy'],
		r: ['2023-06-02'],
		e: [{ext: {'audible.com': 'B1', goodreads: '4242'}, n: ['Tobias Frane']}],
	}); // Audible's and Goodreads' records of one edition
	assert.match(els.ioStatus.textContent, /^Merged 2 entries into Salt Road\./);
	assert.equal(get('CATALOG.exclusions.size'), 0); // the removed entry's ids live on in the kept book
	assert.deepEqual(
		get('CATALOG.books.map(b => b.id)'),
		[at[0], at[1], at[3], at[4], at[5]],
		'the book that came first is the one kept',
	);
	assert.deepEqual(get('DUP_GROUPS'), [[at[4], at[5]]]);
	assert.equal(els.dupCount.textContent, '1');

	// "Not duplicates" is remembered in this browser, also after a reload
	ctx.keepApart(0);
	assert.match(els.dupBody.innerHTML, /No books look like duplicates/);
	assert.equal(els.dupCount.textContent, '');
	assert.match(
		els['tidy-duplicates'].innerHTML,
		/^<span class="tidyCount ok" aria-hidden="true">✓<\/span><span class="tidyText"><b>No duplicates<\/b>/,
	);
	const again = await boot({page: 'tidy.html', files, storage});
	assert.deepEqual(again.get('DUP_GROUPS'), []);
	assert.equal(again.get('CATALOG.books.length'), 5); // the merge was kept in this browser
});
test("Merge on a book finds the other book and opens the two in Tidy up's possible duplicates", async () => {
	const mine = JSON.stringify([
		{t: 'Ledger', a: ['Priya Ostrander']},
		{t: 'Other', a: ['Ann Vale']},
		{t: 'The Ledger', a: ['P. Ostrander'], r: ['2024']},
	]);
	const files = {'books.json': mine};
	const home = await bootBook('The Ledger', {files});
	const at = [0, 1, 2].map(i => bookIdAt(home.get, i));
	// More holds Merge, which opens the search, More staying open
	assert.match(
		home.els.results.innerHTML,
		/<details class="moreMenu"><summary class="btn ghost"><span class="icon i-more" aria-hidden="true"><\/span>More<\/summary><div class="menu"><button type="button" class="merge" aria-expanded="false">Merge with another book<\/button>/,
	);
	home.els.results.querySelector('.merge')!.dispatch('click');
	assert.match(
		home.els.results.innerHTML,
		/<details class="moreMenu" open=""><summary [^>]*>.*<\/summary><div class="menu"><button type="button" class="merge" aria-expanded="true">Merge with another book<\/button><\/div><\/details><\/div><div class="mergeSearch"><label for="mergeQuery">Find the book to merge it with<\/label><input type="search" id="mergeQuery"/,
	);
	// the book itself is not offered
	await home.ctx.findMergeBooks(at[2], 'ledger');
	assert.equal(
		home.els.mergeFound.innerHTML,
		`<li><a href="tidy.html#merge=${at[2]},${at[0]}">Ledger</a> — Priya Ostrander</li>`,
	);
	await home.ctx.findMergeBooks(at[2], 'nothing like it');
	assert.equal(home.els.mergeFound.innerHTML, '<li class="none">No other book matches.</li>');
	home.ctx.toggleMergeSearch(at[2]);
	assert.doesNotMatch(home.els.results.innerHTML, /mergeSearch/);

	const {ctx, els, get} = await boot({
		page: 'tidy.html',
		storage: home.storage,
		hash: `#merge=${at[2]},${at[0]}`,
	});
	assert.deepEqual(get('DUP_GROUPS'), [[at[0], at[2]]], 'in the order the catalog has them');
	assert.match(els.dupBody.innerHTML, /Picked by hand/);
	assert.equal(els.duplicates.scrolledTo, true, 'it opens at Possible duplicates');
	ctx.mergeGroup(0);
	assert.deepEqual(get('CATALOG.books'), [
		{t: 'Ledger', a: ['Priya Ostrander'], r: ['2024']},
		{t: 'Other', a: ['Ann Vale']},
	]);
	assert.equal(get('DUP_MANUAL'), null);
	assert.equal(ctx.location.hash, '');

	// an address naming no such books shows only what was found
	const stale = await boot({page: 'tidy.html', storage: home.storage, hash: `#merge=${at[1]},no-such-book`});
	assert.deepEqual(stale.get('DUP_GROUPS'), []);
});
test('edits of different books in two tabs are both saved, and the same book edited in both is not', async () => {
	const files = {
		'books.json': JSON.stringify([
			{t: 'Mine', a: ['Me']},
			{t: 'Yours', a: ['You']},
			{t: 'Theirs', a: ['Them']},
		]),
	};
	const storage = new Map<string, string>();
	const one = await boot({page: 'library.html', hash: '#view=books', files, storage});
	const two = await boot({page: 'tidy.html', files, storage});
	await one.run("CATALOG.books[0].title = 'Edited Here'; persist();");
	await two.run("CATALOG.books[1].title = 'Edited There'; persist();");
	assert.equal(two.els.ioStatus.textContent, '');
	assert.deepEqual(
		(await kept(storage)).books.map((b: any) => b.t),
		['Edited Here', 'Edited There', 'Theirs'],
	);
	assert.equal(
		two.get('CATALOG.books[0].title'),
		'Edited Here',
		"the tab saving second took in the first one's edit",
	);

	// one tab removes a book and adds one; another tab's page takes that in once it saves an edit of its own
	const three = await bootBook('Theirs', {storage});
	const retitled = three.get('BOOK_FILTER');
	await two.run(
		"CATALOG.books.splice(0, 1); CATALOG.books.push(new Book({title: 'Added There', authors: ['Them']})); persist();",
	);
	await three.run("CATALOG.book(BOOK_FILTER).title = 'Retitled Here'; persist();");
	assert.deepEqual(
		(await kept(storage)).books.map((b: any) => b.t),
		['Edited There', 'Retitled Here', 'Added There'],
	);
	assert.equal(three.get('BOOK_FILTER'), retitled, 'the page still shows the book it was opened on');

	// both tabs change one book: the second save is refused, and nothing it held is written
	await three.run("CATALOG.book(BOOK_FILTER).title = 'Both Here'; persist();");
	await two.run("CATALOG.books[1].title = 'Both There'; CATALOG.books[0].title = 'Also There'; persist();");
	assert.match(two.els.ioStatus.textContent, /"Both There" changed in another tab too/);
	assert.deepEqual(
		(await kept(storage)).books.map((b: any) => b.t),
		['Edited There', 'Both Here', 'Added There'],
	);
	await three.run("CATALOG.book(BOOK_FILTER).title = 'Again Here'; persist();"); // the tab that saved last can keep going
	assert.equal((await kept(storage)).books[1].t, 'Again Here');
});
test('a save that is refused says so and goes no further: the Edit page stays, with what was not saved', async () => {
	const files = {
		'books.json': JSON.stringify([
			{t: 'Moss 1', a: ['Bo Reed'], s: 'Moss Saga', sn: '1'},
			{t: 'Moss 2', a: ['Bo Reed'], s: 'Moss Saga', sn: '2'},
		]),
	};
	const edit = await bootEdit('Moss Saga', {files});
	const {els, storage, run} = edit;
	assert.equal(await run('persist()'), true, 'a save that is kept says so');
	els.b0_t.value = 'Moss One';
	els.b0_t.listeners.change[0]();
	// another tab changes the same book meanwhile
	const other = await boot({page: 'library.html', hash: '#view=books', files: null, storage});
	await other.run("CATALOG.books[0].title = 'Moss First'; persist();");
	assert.equal(await saveEdit(edit), true);
	assert.match(els.ioStatus.textContent, /^Not saved: "Moss One" changed in another tab too/);
	assert.equal(edit.ctx.location.assigned ?? null, null, 'the page stays');
	assert.equal(els.changeCount.textContent, '1 change', 'with the change not saved');
	assert.equal((await kept(storage)).books[0].t, 'Moss First');
	assert.equal(await run('persist()'), false);
});
test('merging keeps editions apart when asked, and books merged that way can be joined later', async () => {
	const mine = JSON.stringify([
		{
			t: 'The Salt Road',
			a: ['Marisol Quenby'],
			s: 'Lantern Coast',
			sn: '1',
			e: [{ext: {'audible.com': 'B1'}, len: 642}],
		},
		{
			t: 'Salt Road',
			a: ['Marisol Quenby'],
			s: 'Lantern Coast',
			sn: '1',
			e: [{ext: {goodreads: '4242'}, p: ['Gull Audio']}],
		},
		{
			t: 'Beacons',
			a: ['Marisol Quenby'],
			s: 'Lantern Coast',
			sn: '2',
			e: [{ext: {'audible.com': 'B2'}}, {ext: {goodreads: '777'}, isbn: '9780306406157'}],
		},
		{
			t: 'The Drowned Chart',
			a: ['Marisol Quenby'],
			s: 'Lantern Coast',
			sn: '3',
			e: [{ext: {'audible.com': 'B3'}}, {ext: {'audible.com': 'B3X'}}],
		},
		{t: 'Box Set', a: ['Marisol Quenby'], e: [{ext: {'audible.com': 'BBOX'}}, {ext: {goodreads: '888'}}]},
		{t: 'Other In Box', a: ['Marisol Quenby'], e: [{ext: {'audible.com': 'BBOX'}}]},
	]);
	const files = {'books.json': mine};
	const {ctx, els, get, run, storage} = await boot({page: 'tidy.html', files});
	const at = get('CATALOG.books.map(b => b.id)');
	// Beacons (an ASIN edition and a Goodreads one) is listed; two ASINs, or a box set's shared edition, are not
	assert.deepEqual(get('SPLIT'), [at[2]]);
	assert.match(els.dupSummary.textContent, /1 book with editions that look like one/);
	assert.equal(els.dupCount.textContent, '2');
	assert.match(els.dupBody.innerHTML, /class="dup-joinbox" data-g="0" checked=""/);

	// untick "Make the editions one edition": the merge keeps both
	run('DUP_PICKS[0].joinEditions = false; renderDuplicates()');
	assert.match(els.dupBody.innerHTML, /class="dup-joinbox" data-g="0">/);
	ctx.mergeGroup(0);
	assert.deepEqual(get('CATALOG.books[0].editions'), [
		{ext: {'audible.com': 'B1'}, len: 642},
		{ext: {goodreads: '4242'}, p: ['Gull Audio']},
	]);
	// ...and the merged book is now offered for joining, like Beacons
	assert.deepEqual(get('SPLIT'), [at[0], at[2]]);
	ctx.joinBookEditions(at[0]);
	assert.deepEqual(get('CATALOG.books[0].editions'), [
		{ext: {'audible.com': 'B1', goodreads: '4242'}, p: ['Gull Audio'], len: 642},
	]);
	assert.match(els.ioStatus.textContent, /^The Salt Road now has one edition\./);
	// "Keep separate" is remembered in this browser
	ctx.keepEditionsApart(get('SPLIT[0]'));
	assert.deepEqual(get('SPLIT'), []);
	const again = await boot({page: 'tidy.html', storage});
	assert.deepEqual(again.get('SPLIT'), []);
	assert.equal(again.els.dupCount.textContent, '');
});
test('"Not duplicates" marks are kept in this browser and travel in backups', async () => {
	const books = [
		{t: 'The Ledger', a: ['Priya Ostrander']},
		{t: 'The Ledger, Book 1', a: ['Priya Ostrander']},
		{t: 'Salt Road', a: ['Marisol Quenby']},
		{t: 'Salt Road, Book 1', a: ['Marisol Quenby']},
	];
	const pairKey = (x: any, y: any) => Duplicates.pairKey(Book.fromJSON(books[x]), Book.fromJSON(books[y]));
	const ledger = pairKey(0, 1);
	const files = {'books.json': JSON.stringify(books), 'not-duplicates.txt': '# header\n' + ledger + '\n'};
	const {ctx, get, run, els, storage} = await boot({page: 'tidy.html', files});
	const at = get('CATALOG.books.map(b => b.id)');
	// the marks kept hide that pair
	assert.deepEqual(get('DUP_GROUPS'), [[at[2], at[3]]]);

	// marking the other pair keeps it too, by the books' ids
	ctx.keepApart(0);
	assert.deepEqual((await kept(storage)).notDuplicates, [ledger, pairKey(2, 3)]);
	assert.deepEqual(get('[...CATALOG.marks.values()].map(m => m.bookIds)'), [
		[at[0], at[1]].sort(),
		[at[2], at[3]].sort(),
	]);
	assert.deepEqual(get('DUP_GROUPS'), []);
	assert.equal(els.dupCount.textContent, '');
	// so a book retitled is still marked, and a backup has the mark by its new title
	await run("CATALOG.books[3].title = 'Salt Road, Volume 1'; persist()");
	assert.equal(get('CATALOG.duplicates().markedNotSame(CATALOG.books[2], CATALOG.books[3])'), true);
	assert.deepEqual(get('CATALOG.markTexts()')[1], get('Duplicates.pairKey(CATALOG.books[2], CATALOG.books[3])'));
	await run("CATALOG.books[3].title = 'Salt Road, Book 1'; persist()");

	// Export carries every mark; Restore elsewhere brings them back
	const imp = await boot({page: 'import.html', files: {...files, 'not-duplicates.txt': ledger}});
	const blobs: string[] = [];
	imp.ctx.Blob = class {
		constructor(parts: any) {
			blobs.push(parts.join(''));
		}
	};
	imp.ctx.URL = {createObjectURL: () => 'blob:x', revokeObjectURL() {}};
	imp.els.exportBtn.listeners.click[0]();
	await idle();
	const exported = JSON.parse(blobs[0]);
	assert.deepEqual(
		Object.values(exported.marks),
		[{kind: 'notDuplicates', bookIds: imp.get('CATALOG.books.slice(0, 2).map(b => b.id).sort()')}],
		'by the ids of the books',
	);
	// which a Restore elsewhere keeps pointing at those books
	const copy = await boot({page: 'import.html', files: {'books.json': '[]'}});
	await copy.els.importFile.listeners.change[0]({target: {files: [{name: 'b.json', text: blobs[0]}], value: ''}});
	await idle();
	assert.deepEqual(
		copy.get('[...CATALOG.marks.values()]'),
		Object.entries<any>(exported.marks).map(([id, m]) => ({id, ...m})),
	);
	assert.deepEqual(copy.get('CATALOG.markTexts()'), [ledger]);
	const backup = {books, seriesInfo: {}, notDuplicates: [ledger, pairKey(2, 3)]};
	const other = await boot({page: 'import.html', files: {'books.json': JSON.stringify(books)}});
	await other.els.importFile.listeners.change[0]({
		target: {files: [{name: 'b.json', text: JSON.stringify(Backup.write(catalogFixture(backup)))}], value: ''},
	});
	await idle();
	const after = await boot({page: 'tidy.html', storage: other.storage});
	assert.deepEqual(after.get('DUP_GROUPS'), []);
});
