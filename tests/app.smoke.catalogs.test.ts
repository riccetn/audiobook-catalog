// Browser smoke tests: installing the app, the other catalogs (Hardcover, AudiobookDB, Audible, Open Library: their
// ids on a book's page, Fill in, imports and comparisons), your server and syncing devices. The pages run in Node against a fake DOM (boot() in smoke.ts).
// Run with:  npm run test
import test from 'node:test';
import {Backup} from '#app/modules/backup.js';
import {CatalogSync} from '#app/modules/catalog-sync.js';
import {catalogFixture} from './catalog-fixture.ts';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import {fakeHardcover, hardcoverState} from './fake-hardcover.ts';
import {audiobookdbState, fakeAudiobookdb, fakeCatalogs, fakeProxyCatalogs} from './fake-catalogs.ts';
import {handle as handleServer} from '../server/worker.ts';
import type {Env} from '../server/worker.ts';
import {sqliteD1} from '../server/sqlite-d1.ts';
import {DatabaseSync} from 'node:sqlite';
import {DeviceSetup} from '#app/modules/device-setup.js';
import {
	addEditionOn,
	ALL_PAGES,
	bookIdAt,
	boot,
	bootAdd,
	bootBook,
	bootEdit,
	bootEditBook,
	cards,
	databaseOf,
	DEMO,
	draftEditions,
	entryOf,
	idle,
	kept,
	modulesOf,
	MOVED_PAGES,
	PAGES,
	read,
	root,
	SALT_ROAD,
	saveEdit,
	settle,
	sheet,
	site,
	typeBookId,
	typeIn,
} from './smoke.ts';

test("the app can be installed: the manifest's icons exist, and the service worker caches every page and module, and nothing else", () => {
	const manifest = JSON.parse(read('manifest.webmanifest'));
	for (const icon of manifest.icons) assert.ok(fs.existsSync(path.join(site, icon.src)), icon.src);
	assert.ok(
		manifest.icons.some((i: any) => i.sizes === '512x512') &&
			manifest.icons.some((i: any) => i.sizes === '192x192'),
	);
	// one for a phone's own shape, and the app's colors the page's ground, as its theme-color meta has it in light
	assert.ok(manifest.icons.some((i: any) => i.purpose === 'maskable'));
	const ground = /--bg: light-dark\((#[0-9a-f]{6}),/.exec(
		fs.readFileSync(path.join(root, 'src', 'styles', '10-tokens.css'), 'utf8'),
	)![1];
	assert.equal(manifest.background_color, ground);
	assert.equal(manifest.theme_color, ground);
	assert.match(
		read('index.html'),
		new RegExp(`<meta name="theme-color" content="${ground}" media="\\(prefers-color-scheme: light\\)">`),
	);
	assert.match(read('icons/icon.svg'), /<rect width="512" height="512" rx="116" fill="#141414"\/>/);
	// npm run pages writes the list sw.js caches (sw-app.js) from what public/ holds.
	const cached = JSON.parse(read('sw-app.js').match(/self\.APP_FILES = (\[.*\]);/)![1]);
	for (const file of cached.filter((f: any) => f !== './')) assert.ok(fs.existsSync(path.join(site, file)), file);
	/** What the pages use: themselves, the modules they import, what their <head> and the manifest name, and what
	 * their stylesheet names with url() (the fonts, and the icons it draws as masks). */
	const used = new Set(['manifest.webmanifest', ...manifest.icons.map((i: any) => i.src)]);
	for (const page of [...ALL_PAGES, ...MOVED_PAGES]) {
		const html = read(page);
		assert.ok(html.includes('<link rel="manifest" href="manifest.webmanifest">'), page);
		used.add(page);
		for (const [, href] of html.matchAll(/<link [^>]*href="([^":]+)"/g)) used.add(href);
		for (const file of modulesOf(entryOf(page)[0], {lazy: true})) used.add(file);
	}
	const named: string[] = [];
	for (const sheet of [...used].filter(f => f.endsWith('.css')))
		for (const [, href] of read(sheet).matchAll(/url\(\s*['"]?([^'")]+?)['"]?\s*\)/g))
			if (!/^(data:|[a-z]+:|#)/i.test(href)) named.push(path.posix.join(path.posix.dirname(sheet), href));
	assert.ok(
		named.some(f => f.startsWith('fonts/')) && named.some(f => f.startsWith('icons/ui/')),
		'styles.css names its fonts and icons',
	);
	for (const file of named) used.add(file);
	for (const file of used) assert.ok(cached.includes(file), `sw.js caches ${file}`);
	// public/ is what gets served, so it holds the app and nothing else (no catalog files, no notes).
	for (const file of cached.filter((f: any) => f !== './'))
		assert.ok(used.has(file), `public/${file} is served and cached, but no page uses it`);
});
test('every page is written from its template, with the shared nav marking where it is', () => {
	// The pages in public/ are written by npm run pages (build.mjs), so a missing one means it wasn't run.
	const templates = fs.readdirSync(path.join(root, 'templates', 'pages')).map(f => f.replace(/\.liquid$/, '.html'));
	assert.deepEqual(templates.sort(), [...ALL_PAGES, ...MOVED_PAGES].sort());
	for (const page of ALL_PAGES) {
		assert.ok(fs.existsSync(path.join(site, page)), `public/${page} is missing: run npm run pages`);
		const html = read(page);
		for (const link of PAGES) assert.ok(html.includes(`<a href="${link}"`), `${page} links to ${link}`);
		assert.equal(html.match(/class="current"/g)?.length, 1, `${page} marks one link of its sidebar current`);
		// Only the page the link opens is that page; a book's or an author's page sits under its list.
		assert.equal(
			html.includes(`<a href="${page}" class="current" aria-current="page"`),
			PAGES.includes(page),
			page,
		);
	}
});
test("Merge previews a backup from another device and keeps both sides' changes", async () => {
	const mine = JSON.stringify([
		{t: 'Here', a: ['Ann Vale']},
		{t: 'Renamed', a: ['Ann Vale'], e: [{ext: {'audible.com': 'B1'}}]},
	]);
	const backup = {
		books: [
			{t: 'Here', a: ['Ann Vale'], r: ['2025-06-01']},
			{t: 'Renamed Twice', a: ['Ann Vale'], e: [{ext: {'audible.com': 'B1'}}]},
			{t: 'New There', a: ['Ann Vale']},
		],
		seriesInfo: {},
		excluded: ['BGONE9'],
		notDuplicates: ['["editions","id B1"]'],
	};
	const {els, get, storage} = await boot({page: 'import.html', files: {'books.json': mine}});
	els.mergeFile.listeners.change[0]({
		target: {files: [{name: 'phone.json', text: JSON.stringify(Backup.write(catalogFixture(backup)))}], value: ''},
	});
	await idle();
	assert.equal(els.importPreviewTitle.textContent, 'Merge a backup');
	assert.deepEqual(sheet(els), {open: true, catalog: null, step: 'review'}, 'full screen, at Review');
	assert.ok(els.mergePrefer.classList.contains('show'));
	assert.match(els.importPreviewBody.innerHTML, /New from the backup: 1<\/p><ul><li>New There — Ann Vale/);
	assert.match(
		els.importPreviewBody.innerHTML,
		/keeping this catalog's: 1<\/p><ul><li>Renamed — Ann Vale \/ backup: Renamed Twice/,
	);
	assert.match(els.importPreviewBody.innerHTML, /More books marked "Not duplicates": 1/);
	assert.equal(get('CATALOG.books.length'), 2, 'nothing changes before it is confirmed');

	// preferring the backup's version redraws the preview, and confirming applies it
	els.mergePreferSelect.value = 'backup';
	els.mergePreferSelect.listeners.change[0]();
	await idle();
	assert.match(els.importPreviewBody.innerHTML, /keeping the backup's: 1/);
	els.importConfirm.listeners.click[0]();
	await idle();
	assert.deepEqual(get('CATALOG.books'), backup.books);
	assert.deepEqual(get('CATALOG.exclusions.entries'), ['BGONE9']);
	assert.deepEqual(get('CATALOG.markTexts()'), ['["editions","id B1"]']);
	assert.deepEqual((await kept(storage)).notDuplicates, ['["editions","id B1"]']);
	assert.match(els.ioStatus.textContent, /^Merged: 1 added, 2 updated, 0 removed\./);
	assert.deepEqual((await kept(storage)).books, backup.books);
	assert.equal(sheet(els).open, false);

	// merging the same backup again has nothing to do
	els.mergeFile.listeners.change[0]({
		target: {files: [{name: 'phone.json', text: JSON.stringify(Backup.write(catalogFixture(backup)))}], value: ''},
	});
	await idle();
	assert.match(els.importPreviewBody.innerHTML, /Nothing to merge/);
	assert.equal(els.importConfirm.style.display, 'none');
});
test('the page compares the catalog with Hardcover itself, with a token kept in this browser, and sends only what is ticked', async () => {
	const mine = [
		{t: 'Lantern Hours', a: ['R. T. Hale'], r: ['2024-05-01'], e: [{ext: {'audible.com': 'B0LANTERN1'}}]},
	];
	const state = hardcoverState();
	const hc = fakeHardcover(state);
	let leaving: any = null; // what leaving the page while it sends would do
	const hardcover = async (url: string, init: any) => {
		if (JSON.parse(init.body).query.startsWith('mutation') && !leaving) {
			leaving = {
				preventDefault() {
					this.prevented = true;
				},
			};
			page.fire('beforeunload', leaving);
		}
		return hc.fetch(url, init);
	};
	const setTimeout = (fn: () => unknown, ms: number) => {
		if (ms === 1000) Promise.resolve().then(fn);
		return 0;
	}; // the pause between requests
	const page = await boot({page: 'import.html', files: {'books.json': JSON.stringify(mine)}, hardcover, setTimeout});
	const {els, get, readable, storage} = page;
	assert.notEqual(els.hardcoverPanel.style.display, 'none');
	// its card says what it needs, with the token's field open, as nothing can be asked without it
	assert.equal(els.hardcoverState.textContent, 'Needs your API token');
	assert.ok(els.hardcoverState.classList.contains('due'));
	assert.match(els.hardcoverMark.innerHTML, /<span class="catIcon cat-hardcover" data-mark="Hc"/);
	assert.equal(els.hardcoverKeyRow.hidden, false);
	assert.equal(els.hardcoverKeyEdit.hidden, true);
	assert.match(els.hardcoverKeyState.textContent, /Paste an API token .* kept in this browser only/);
	await els.hardcoverCompareBtn.listeners.click[0]();
	await idle();
	assert.match(els.ioStatus.textContent, /Save your Hardcover API token first/);
	assert.equal(hc.sent.length, 0);

	els.hardcoverKey.value = 'Bearer tok-123';
	await els.hardcoverKeySave.listeners.click[0]();
	await idle();
	assert.equal(storage.get('audiobook-catalog-hardcover-token'), 'tok-123');
	assert.equal(els.hardcoverKey.value, '', 'the token is not left in the page');
	assert.match(els.hardcoverKeyState.textContent, /saved in this browser only/);
	// saved, the field closes behind Change token
	assert.equal(els.hardcoverState.textContent, 'API token saved');
	assert.ok(els.hardcoverState.classList.contains('ok'));
	assert.equal(els.hardcoverKeyRow.hidden, true);
	assert.equal(els.hardcoverKeyEdit.hidden, false);
	assert.equal(els.hardcoverKeyEdit.textContent, 'Change token');
	els.hardcoverKeyEdit.dispatch('click');
	assert.equal(els.hardcoverKeyRow.hidden, false);
	assert.equal(els.hardcoverKeyEdit.getAttribute('aria-expanded'), 'true');
	els.hardcoverKeyEdit.dispatch('click');
	assert.equal(els.hardcoverKeyRow.hidden, true);

	// the comparison: asked from the page, nothing changed anywhere
	await els.hardcoverCompareBtn.listeners.click[0]();
	await idle();
	assert.ok(hc.sent.every(s => s.auth === 'Bearer tok-123' && s.url === 'https://api.hardcover.app/v1/graphql'));
	assert.ok(!hc.sent.some(s => s.query.startsWith('mutation')));
	assert.ok(!els.bgTask.classList.contains('show'));
	assert.equal(els.importPreviewTitle.textContent, 'Compare with Hardcover');
	assert.deepEqual(sheet(els), {open: true, catalog: 'hardcover', step: 'review'});
	const html = readable(els.importPreviewBody.innerHTML);
	assert.match(html, /^<p>2 books on your Hardcover Read shelf \(took 0:00\)<\/p>/);
	assert.match(
		html,
		/New from Hardcover \(1\)<\/h4><ul class="cmpRows"><li><label class="cmpPick"><input type="checkbox" data-pick="take:0" checked=""> Tidewater — Ann Vale {2}\[Gull Isle #1\]/,
	);
	// your books go on Hardcover only when ticked
	assert.match(
		html,
		/Not on your Hardcover Read shelf \(1\)<\/h4>.*<input type="checkbox" data-pick="add:0"> Lantern Hours — R\. T\. Hale: listened 2024-05-01<\/label>/,
	);
	assert.match(html, /<input type="checkbox" data-pick="ids" checked=""> Save the Hardcover ids found for 1 book/);
	assert.match(
		html,
		/Not added, as Hardcover has no audiobook edition picked for them: 1<\/p><ul><li>The Paper Fen — Ann Vale/,
	);
	assert.equal(els.importConfirm.textContent, 'Apply 2 changes');
	assert.equal(get('CATALOG.books.length'), 1);
	assert.equal(state.shelf.length, 2);
	const add = els.importPreviewBody.querySelector('input[data-pick="add:0"]')!;
	add.checked = true;
	add.dispatch('change');
	assert.equal(els.importConfirm.textContent, 'Apply 3 changes');

	// applying keeps the catalog before sending, and the browser asks before leaving the page meanwhile
	await els.importConfirm.listeners.click[0]();
	await idle();
	assert.deepEqual(get('CATALOG.books.map(b => b.title)'), ['Lantern Hours', 'Tidewater']);
	assert.deepEqual(
		(await kept(storage)).books.map((b: any) => b.t),
		['Lantern Hours', 'Tidewater'],
	);
	assert.equal(get("CATALOG.books[0].idOn('hardcover')"), '80', 'the Hardcover ids found are kept');
	assert.deepEqual(state.shelf.at(-1), {
		id: 102,
		book_id: 80,
		edition_id: 801,
		status_id: 3,
		user_book_reads: [{finished_at: '2024-05-01', edition_id: 801}],
	});
	assert.ok(leaving.prevented, 'leaving while it sends is asked about');
	const after: {preventDefault(): void; prevented?: boolean} = {
		preventDefault() {
			this.prevented = true;
		},
	};
	page.fire('beforeunload', after);
	assert.ok(!after.prevented, 'not once it is done');
	assert.match(
		els.importPreviewBody.innerHTML,
		/put 1 book\(s\) on your Hardcover Read shelf and added 1 date\(s\) listened/,
	);
	assert.deepEqual(sheet(els), {open: true, catalog: 'hardcover', step: 'apply'}, 'what was sent, at Apply');
	assert.match(els.ioStatus.textContent, /^Added 1 book, saved Hardcover ids found for 1 book; Hardcover updated\./);
	assert.ok(
		!JSON.stringify(get('CATALOG.books')).includes('tok-123') &&
			![...storage.entries()].some(
				([k, v]) => k !== 'audiobook-catalog-hardcover-token' && v.includes('tok-123'),
			),
	);
});
test('a Hardcover comparison flags print books and ebooks, yours and on your shelf, and never sends their edition', async () => {
	const mine = [
		{t: 'Brine Songs', a: ['Ann Vale'], r: ['2024-06-01'], ext: {hardcover: '81'}, e: [{ext: {hardcover: '811'}}]},
		{t: 'Lantern Hours', a: ['R. T. Hale'], ext: {hardcover: '80'}, e: [{ext: {'amazon.com': 'B0LANTERNK'}}]},
	];
	const state = hardcoverState();
	state.editions[821] = {id: 821, book_id: 80, asin: 'B0LANTERNK', reading_format_id: 4, contributions: []};
	const hc = fakeHardcover(state);
	const setTimeout = (fn: () => unknown, ms: number) => {
		if (ms === 1000) Promise.resolve().then(fn);
		return 0;
	};
	const storage = new Map<string, string>([['audiobook-catalog-hardcover-token', 'tok-123']]);
	const {els, readable} = await boot({
		page: 'import.html',
		files: {'books.json': JSON.stringify(mine)},
		hardcover: hc.fetch,
		setTimeout,
		storage,
	});
	await els.hardcoverCompareBtn.listeners.click[0]();
	await idle();
	const html = readable(els.importPreviewBody.innerHTML);
	assert.match(
		html,
		/Maybe not audiobooks, in this catalog \(2\) <button[^>]*>Take out all<\/button> <button[^>]*>Tick none<\/button><\/h4><p class="cmpNote">By what Hardcover says, these editions of yours may not be audiobooks: if so, give the book its audiobook edition in its form, or tick what to put right\. Only values that are the same as that edition's on Hardcover are taken out\.<\/p><ul class="cmpRows"><li><a href="book\.html#book=[^"]+">Brine Songs — Ann Vale<\/a>: Hardcover edition 811 is a print book on Hardcover <a href="https:\/\/hardcover\.app\/id\/edition\/811" target="_blank" rel="noopener">hardcover.app ↗<\/a><ul><li><label class="cmpPick"><input type="checkbox" data-pick="fixOut:0"> Take out what it has of that edition: Hardcover id 811 \(nothing else is left, so the edition is removed\)<\/label><\/li><\/ul><\/li><li><a href="book\.html#book=[^"]+">Lantern Hours — R\. T\. Hale<\/a>: ASIN B0LANTERNK is an ebook on Hardcover <a href="https:\/\/hardcover\.app\/id\/edition\/821"/,
	);
	assert.match(
		html,
		/Maybe not audiobooks, on your Hardcover shelves \(1\)<\/h4>.*<li>The Paper Fen — Ann Vale: on your shelf as a print book \(Hardcover edition 601\) <a href="https:\/\/hardcover\.app\/id\/edition\/601"/,
	);
	assert.doesNotMatch(html, /Editions to add|edition:0/, "the print edition read isn't offered as one of yours");
	const add = els.importPreviewBody.querySelector('input[data-pick="add:0"]')!;
	assert.match(readable(add.parentNode!.innerHTML ?? ''), /Brine Songs/);
	add.checked = true;
	add.dispatch('change');
	await els.importConfirm.listeners.click[0]();
	await idle();
	const sent = state.shelf.at(-1);
	assert.equal(sent.book_id, 81);
	assert.ok(!sent.edition_id, 'the print edition is not sent');
	assert.deepEqual(
		sent.user_book_reads.map((r: any) => r.finished_at),
		['2024-06-01'],
	);
});
test('a Hardcover comparison offers, unticked, to put right an edition of yours that is a print book or an ebook there', async () => {
	const mine = [
		{
			t: 'Brine Songs',
			a: ['Ann Vale'],
			ext: {hardcover: '81'},
			e: [{ext: {hardcover: '811'}, isbn: '9780000000002', p: ['Kestrel Row'], n: ['Hollis Marr']}],
		},
		{t: 'Lantern Hours', a: ['R. T. Hale'], ext: {hardcover: '80'}, e: [{ext: {'amazon.com': 'B0LANTERNK'}}]},
	];
	const state = hardcoverState();
	state.editions[811].publisher = {name: 'Kestrel Row'};
	state.editions[812] = {
		id: 812,
		book_id: 81,
		asin: 'B0BRINEAUD',
		audio_seconds: 30000,
		reading_format_id: 2,
		contributions: [{contribution: 'Narrator', author: {name: 'Hollis Marr'}}],
	};
	state.editions[821] = {id: 821, book_id: 80, asin: 'B0LANTERNK', reading_format_id: 4, contributions: []};
	const setTimeout = (fn: () => unknown, ms: number) => {
		if (ms === 1000) Promise.resolve().then(fn);
		return 0;
	};
	const storage = new Map<string, string>([['audiobook-catalog-hardcover-token', 'tok-123']]);
	const {els, readable} = await boot({
		page: 'import.html',
		files: {'books.json': JSON.stringify(mine)},
		hardcover: fakeHardcover(state).fetch,
		setTimeout,
		storage,
	});
	await els.hardcoverCompareBtn.listeners.click[0]();
	await idle();
	const html = readable(els.importPreviewBody.innerHTML);
	assert.match(
		html,
		/Brine Songs — Ann Vale<\/a>: Hardcover edition 811 is a print book on Hardcover <a[^>]*>hardcover\.app ↗<\/a><ul><li><label class="cmpPick"><input type="checkbox" data-pick="fixOut:0"> Take out what it has of that edition: Hardcover id 811, ISBN 9780000000002, publisher Kestrel Row<\/label><\/li><li><label class="cmpPick"><input type="checkbox" data-pick="fixIn:0"> Take those out and fill it in from the audiobook edition on Hardcover: amazon\.com id, Hardcover id, length <a href="https:\/\/hardcover\.app\/id\/edition\/812"/,
	);
	assert.match(
		html,
		/Lantern Hours — R\. T\. Hale<\/a>: ASIN B0LANTERNK is an ebook on Hardcover .*data-pick="fixOut:1"> Take out what it has of that edition: ASIN B0LANTERNK \(nothing else is left, so the edition is removed\)<\/label><\/li><li>.*data-pick="fixIn:1"> Take those out and fill it in from the audiobook edition on Hardcover: amazon\.com id, Hardcover id /,
	);
	assert.ok(
		els.importPreviewBody.querySelectorAll('input[data-pick^="fix"]').every(box => !box.checked),
		'nothing is ticked at first',
	);
	const tick = (pick: any) => {
		const box = els.importPreviewBody.querySelector(`input[data-pick="${pick}"]`)!;
		box.checked = true;
		box.dispatch('change');
	};
	tick('fixIn:0');
	tick('fixOut:1');
	await els.importConfirm.listeners.click[0]();
	await idle();
	assert.match(els.ioStatus.textContent, /put right the editions of 2 books/);
	const books = (await kept(storage)).books;
	assert.deepEqual(
		books.find((b: any) => b.t === 'Brine Songs').e,
		[{ext: {'amazon.com': 'B0BRINEAUD', hardcover: '812'}, n: ['Hollis Marr'], len: 500}],
		"the print edition's values are out, and the audiobook edition's in",
	);
	assert.equal(books.find((b: any) => b.t === 'Lantern Hours').e, undefined, 'an edition left with nothing is gone');
});
test('your server is kept in this browser, checked when saved, and only ever sent its own key', async () => {
	// the real Worker (server/worker.js) behind the page, with no catalog behind it
	const env = {SERVER_KEY: 'right-key', ALLOWED_ORIGINS: 'https://example.github.io'};
	const sent: any[] = [];
	const proxy = async (url: string, init: any = {}) => {
		sent.push({url, headers: init.headers});
		const request = new Request(url, {headers: {...init.headers, Origin: 'https://example.github.io'}});
		return handleServer(request, env, {
			fetch: async () => {
				throw new Error('no catalog in this test');
			},
		});
	};
	const storage = new Map<string, string>();
	const {els} = await boot({page: 'import.html', proxy, storage});
	assert.match(els.serverState.textContent, /Paste your server's address and key/);
	assert.equal(els.serverCheck.style.display, 'none');
	// the tile on top says so, and AudiobookDB's card, asked through it, says it needs it
	const tile = () => [els.serverTile.textContent, els.serverTile.className];
	assert.deepEqual(tile(), ['Not saved', 'tileValue']);
	assert.equal(els.audiobookdbState.textContent, 'Needs your server');

	els.serverUrl.value = 'http://catalog-proxy.example.workers.dev';
	els.serverKey.value = 'right-key';
	await els.serverSave.listeners.click[0]();
	assert.match(els.ioStatus.textContent, /Paste the server's address first/, 'not https');
	assert.equal(storage.get('audiobook-catalog-proxy'), undefined);

	els.serverUrl.value = 'https://catalog-proxy.example.workers.dev/';
	els.serverKey.value = 'wrong-key';
	await els.serverSave.listeners.click[0]();
	assert.match(els.ioStatus.textContent, /^Server saved; your server refused the key\. Dismiss$/);
	assert.deepEqual(tile(), ['Refused the key', 'tileValue due']);

	els.serverUrl.value = 'https://catalog-proxy.example.workers.dev/';
	els.serverKey.value = ' right-key ';
	await els.serverSave.listeners.click[0]();
	assert.equal(
		els.ioStatus.textContent,
		'Server saved; it answers: its catalog proxy asks audiobookdb, audible, bookbrainz, isfdb, and sync is not set up on it.',
	);
	assert.deepEqual(JSON.parse(storage.get('audiobook-catalog-proxy')!), {
		url: 'https://catalog-proxy.example.workers.dev',
		key: 'right-key',
	});
	assert.equal(els.serverKey.value, '', 'the key is not left in the page');
	assert.match(els.serverState.textContent, /Saved in this browser only .*catalog-proxy\.example\.workers\.dev/);
	assert.deepEqual(tile(), ['Answering', 'tileValue ok']);
	assert.equal(els.audiobookdbState.textContent, 'Without your API key, finds your books only');
	assert.equal(els.audiobookdbKeyEdit.textContent, 'Add key', 'its key, not needed for that, behind Add key');
	assert.equal(els.audiobookdbKeyRow.hidden, true);
	assert.ok(sent.every(s => s.url === 'https://catalog-proxy.example.workers.dev/ping'));
	assert.equal(JSON.stringify(sent.at(-1).headers), '{"X-Server-Key":"right-key"}');

	await els.serverCheck.listeners.click[0]();
	assert.match(els.ioStatus.textContent, /^Your server answers/);
	await els.serverRemove.listeners.click[0]();
	assert.equal(storage.get('audiobook-catalog-proxy'), undefined);
	assert.match(els.serverState.textContent, /Paste your server's address/);
	assert.deepEqual(tile(), ['Not saved', 'tileValue']);

	// a proxy the browser can't reach (or that refuses this page, which a browser can't tell apart)
	const away = await boot({
		page: 'import.html',
		storage: new Map<string, string>([
			['audiobook-catalog-proxy', JSON.stringify({url: 'https://gone.example.workers.dev', key: 'k'})],
		]),
	});
	// (saved, but not asked until Check: a page asks nothing as it opens)
	assert.equal(away.els.serverTile.textContent, 'Not checked');
	await away.els.serverCheck.listeners.click[0]();
	assert.match(away.els.ioStatus.textContent, /could not reach your server/);
	assert.equal(away.els.serverTile.textContent, 'Not answering');

	// a server deployed before the proxy moved under /proxy/ says so
	const before = await boot({
		page: 'import.html',
		proxy: async () => new Response('{"ok":true,"catalogs":["audiobookdb"]}', {status: 200}),
		storage: new Map<string, string>([SERVER_SAVED]),
	});
	await before.els.serverCheck.listeners.click[0]();
	assert.equal(before.els.ioStatus.textContent, 'Your server is from before this version: deploy it again. Dismiss');
	assert.equal(before.els.serverTile.textContent, 'Out of date');
});
test('another device is set up from a QR code of the settings saved here, and asks before saving them', async () => {
	const saved = new Map<string, string>([
		[
			'audiobook-catalog-proxy',
			JSON.stringify({url: 'https://catalog-proxy.example.workers.dev', key: 'right-key'}),
		],
		['audiobook-catalog-sync-passphrase', 'sea glass lantern ö'],
		['audiobook-catalog-hardcover-token', 'tok-123'],
		['audiobook-catalog-audiobookdb-key', 'abdb-key'],
	]);
	const pc = await boot({page: 'import.html', storage: saved, files: null});
	const pick = (id: any) => pc.els[`setupPick-${id}`];
	assert.equal(
		pc.els.setupPicks.textContent,
		' Your server (https://catalog-proxy.example.workers.dev) The sync passphrase Your Hardcover API token Your AudiobookDB API key',
	);
	for (const id of ['server', 'passphrase', 'hardcover']) pick(id).checked = true;
	assert.equal(pc.els.setupCode.style.display, 'none');
	await pc.els.setupShowBtn.listeners.click[0]();
	assert.match(pc.els.setupQr.getAttribute('src') ?? '', /^data:image\/gif;base64,/);
	assert.equal(pc.els.setupCode.style.display, '');
	// the link opens this page where the PC has it, with only the ticked settings after the #
	const {link} = pc.get('setupLink()');
	assert.match(link, /^https:\/\/reader\.example\/import\.html#setup=[\w-]+$/);
	await pc.els.setupHideBtn.listeners.click[0]();
	assert.equal(pc.els.setupQr.getAttribute('src'), null);
	assert.equal(pc.els.setupCode.style.display, 'none');

	// the phone opens it: the settings leave the address at once, and nothing is saved until asked
	const asked: any[] = [];
	const proxy = async (url: string, init: any = {}) => {
		asked.push({url, key: init.headers['X-Server-Key']});
		return new Response('{"ok":true,"proxy":["audiobookdb"],"sync":true}', {status: 200});
	};
	const phone = await boot({page: 'import.html', hash: link.slice(link.indexOf('#')), proxy, files: null});
	assert.equal(phone.ctx.location.hash, '');
	assert.deepEqual(
		phone.ctx.history.entries.map((e: any) => e.hash),
		[''],
	);
	assert.equal(phone.els.setupReceived.style.display, '');
	assert.equal(
		phone.els.setupReceivedList.innerHTML,
		'<li>Your server, https://catalog-proxy.example.workers.dev</li><li>The sync passphrase</li><li>Your Hardcover API token</li>',
	);
	assert.equal(phone.storage.get('audiobook-catalog-proxy'), undefined);
	await phone.els.setupReceivedSave.listeners.click[0]();
	assert.deepEqual(JSON.parse(phone.storage.get('audiobook-catalog-proxy')!), {
		url: 'https://catalog-proxy.example.workers.dev',
		key: 'right-key',
	});
	assert.equal(phone.storage.get('audiobook-catalog-sync-passphrase'), 'sea glass lantern ö');
	assert.equal(phone.storage.get('audiobook-catalog-hardcover-token'), 'tok-123');
	assert.equal(phone.storage.get('audiobook-catalog-audiobookdb-key'), undefined, 'not ticked');
	assert.equal(phone.els.setupReceived.style.display, 'none');
	assert.match(phone.els.ioStatus.textContent, /^Settings saved; it answers: /);
	assert.deepEqual(asked, [{url: 'https://catalog-proxy.example.workers.dev/ping', key: 'right-key'}]);
	assert.match(phone.els.serverState.textContent, /Saved in this browser only/);

	// a link opened where settings are saved says it replaces them; Don't save keeps what was there
	const other = await boot({
		page: 'import.html',
		hash: link.slice(link.indexOf('#')),
		storage: new Map<string, string>([saved.entries().next().value!]),
		files: null,
	});
	assert.match(
		other.els.setupReceivedList.innerHTML,
		/<li>Your server, https:\/\/catalog-proxy\.example\.workers\.dev \(in place of the one saved here\)<\/li>/,
	);
	other.els.setupReceivedSkip.listeners.click[0]();
	assert.equal(other.els.ioStatus.textContent, 'Nothing saved.');
	assert.equal(other.storage.get('audiobook-catalog-sync-passphrase'), undefined);
	assert.equal(other.ctx.location.hash, '');

	// a page on this computer only (npm run serve) links to the server, which serves the app too; without one it can't
	const local = await boot({
		page: 'import.html',
		storage: new Map(saved),
		origin: 'http://127.0.0.1:8000',
		files: null,
	});
	local.els['setupPick-hardcover'].checked = true;
	assert.match(local.get('setupLink()').link, /^https:\/\/catalog-proxy\.example\.workers\.dev\/import\.html#setup=/);
	const alone = await boot({
		page: 'import.html',
		storage: new Map<string, string>([['audiobook-catalog-hardcover-token', 'tok-123']]),
		origin: 'http://127.0.0.1:8000',
		files: null,
	});
	alone.els['setupPick-hardcover'].checked = true;
	await alone.els.setupShowBtn.listeners.click[0]();
	assert.match(alone.els.ioStatus.textContent, /^This page is on this computer only/);
	assert.equal(alone.els.setupCode.style.display, 'none');
	// nothing ticked, nothing shown; nothing saved, nothing to show
	alone.els['setupPick-hardcover'].checked = false;
	await alone.els.setupShowBtn.listeners.click[0]();
	assert.equal(alone.els.ioStatus.textContent, 'Tick a setting to hand over first. Dismiss');
	const empty = await boot({page: 'import.html', files: null});
	assert.equal(empty.els.setupShowBtn.style.display, 'none');
	assert.match(empty.els.setupState.textContent, /^Nothing to hand over yet/);
});

test("a set-up link's server is saved as Your server reads it: its address tidied, never one it can't use", async () => {
	const kept = {url: 'https://catalog-proxy.example.workers.dev', key: 'right-key'};
	const open = async (server: {url: string; key: string}) => {
		const link = DeviceSetup.link('https://reader.example/import.html', {server});
		const page = await boot({
			page: 'import.html',
			hash: link.slice(link.indexOf('#')),
			storage: new Map<string, string>([['audiobook-catalog-proxy', JSON.stringify(kept)]]),
			files: null,
		});
		await page.els.setupReceivedSave.listeners.click[0]();
		return JSON.parse(page.storage.get('audiobook-catalog-proxy')!);
	};
	assert.deepEqual(await open({url: ' https://other-proxy.example.workers.dev/ ', key: ' other-key '}), {
		url: 'https://other-proxy.example.workers.dev',
		key: 'other-key',
	});
	assert.deepEqual(await open({url: 'http://other-proxy.example.workers.dev', key: 'other-key'}), kept, 'not https');
});
test('devices sync through your server: encrypted, taking in what the others changed, and asking when both changed a book', async () => {
	// the real Worker behind the pages, with a D1 database for the synced copy
	const database = new DatabaseSync(':memory:');
	const env: Env = {
		SERVER_KEY: 'right-key',
		ALLOWED_ORIGINS: 'https://example.github.io',
		SYNC_DB: sqliteD1(database),
	};
	// the copy the server keeps
	const row = () =>
		database.prepare('SELECT revision, data FROM sync WHERE id = 1').get() as {revision: number; data: string};
	const sent: any[] = [];
	let beforeSyncWrite: (() => Promise<unknown>) | undefined;
	const proxy = async (url: string, init: any = {}) => {
		sent.push({url, method: init.method || 'GET', body: init.body});
		if (init.body && beforeSyncWrite) {
			const callback = beforeSyncWrite;
			beforeSyncWrite = undefined;
			await callback();
		}
		const request = new Request(url, {
			method: init.method,
			body: init.body,
			headers: {...init.headers, Origin: 'https://example.github.io'},
		});
		return handleServer(request, env, {fetch: async () => new Response('', {status: 500})});
	};
	// `idPrefix` gives a browser ids of its own (each fake one counts id-1, id-2, ... alike, where real ones never meet)
	const device = async (files: any, passphrase = 'sea glass lantern', idPrefix = '') => {
		const storage = new Map<string, string>([
			[
				'audiobook-catalog-proxy',
				JSON.stringify({url: 'https://catalog-proxy.example.workers.dev', key: 'right-key'}),
			],
			...(passphrase ? [['audiobook-catalog-sync-passphrase', passphrase] as [string, string]] : []),
		]);
		let n = 0;
		if (idPrefix) databaseOf(storage).newId = () => `${idPrefix}-${++n}`;
		const page = await boot({page: 'import.html', proxy, files, storage});
		await idle();
		return page;
	};
	const sync = async (page: any, button = 'syncBtn') => {
		await page.els[button].listeners.click[0]();
		await idle();
		return page.els.ioStatus.textContent;
	};
	const titles = async (storage: any) => (await kept(storage)).books.map((b: any) => b.t).sort();

	// without a passphrase, the Synced tile on top goes to setting it up
	const unset = await device(DEMO, '');
	assert.equal(unset.els.syncTile.textContent, 'Not set up');
	assert.deepEqual([unset.els.tileSyncBtn.hidden, unset.els.tileSyncSetup.hidden], [true, false]);
	assert.equal(unset.els.tileSyncSetup.getAttribute('href'), '#syncPanel');

	const pc = await device(DEMO);
	assert.match(pc.els.syncState.textContent, /Not synced from this browser yet/);
	assert.match(pc.els.syncPassphraseState.textContent, /saved in this browser only/);
	assert.equal(pc.els.syncTile.textContent, 'Not yet');
	assert.deepEqual([pc.els.tileSyncBtn.hidden, pc.els.tileSyncSetup.hidden], [false, true]);
	// its Sync now syncs, as the panel's does
	assert.equal(
		await sync(pc, 'tileSyncBtn'),
		"Synced: nothing new from your other devices; this device's catalog sent.",
	);
	assert.equal(row().revision, 1);
	assert.ok(!row().data.includes('The Salt Road'), 'the server keeps nothing it can read');
	assert.match(pc.els.syncState.textContent, /^Last synced /);
	assert.deepEqual([pc.els.syncTile.textContent, pc.els.syncTile.className], ['Just now', 'tileValue ok']);

	// a phone with nothing yet takes the whole catalog
	const phone = await device(null);
	assert.match(await sync(phone), /^Synced: \d+ changes taken in from your other devices; nothing to send\.$/);
	assert.deepEqual(await titles(phone.storage), await titles(pc.storage));
	assert.equal(row().revision, 1);

	// a date listened added on the phone reaches the PC
	const id = bookIdAt(phone.get, 0);
	phone.run(`CATALOG.books.find(b => b.id === '${id}').read = ['2025-03-04']; persist()`);
	await idle();
	assert.match(await sync(phone), /this device's catalog sent\.$/);
	assert.match(await sync(pc), /^Synced: 1 change taken in/);
	assert.deepEqual(pc.database.records('books').find(b => b.id === id).read, ['2025-03-04']);

	// both retitle that book: the PC syncs first, so the phone asks which to keep
	pc.run(`CATALOG.books.find(b => b.id === '${id}').title = 'Retitled on the PC'; persist()`);
	phone.run(`CATALOG.books.find(b => b.id === '${id}').title = 'Retitled on the phone'; persist()`);
	await idle();
	await sync(pc);
	assert.equal(await sync(phone), 'Not synced: another device changed these too. Dismiss');
	assert.equal(phone.els.syncChoice.style.display, '');
	assert.match(phone.els.syncChoiceText.textContent, /"Retitled on the phone"\. Keep which\?$/);
	assert.equal(phone.els.syncReplace.style.display, 'none');
	assert.equal(
		phone.database.records('books').find(b => b.id === id).title,
		'Retitled on the phone',
		'nothing changed',
	);
	assert.match(await sync(phone, 'syncKeepTheirs'), /^Synced: 1 change taken in/);
	assert.equal(phone.database.records('books').find(b => b.id === id).title, 'Retitled on the PC');
	assert.equal(phone.els.syncChoice.style.display, 'none');

	// Another device writes a second revision while the phone is sending its independent change.
	const raced = bookIdAt(phone.get, 1);
	await pc.run(`CATALOG.book('${raced}').title = 'First remote edit'; persist()`);
	assert.match(await sync(pc), /this device's catalog sent\./);
	await pc.run(`CATALOG.book('${raced}').title = 'Second remote edit'; persist()`);
	await phone.run(`CATALOG.book('${id}').read.push('2025-03-05'); persist()`);
	const beforeRace = row().revision;
	beforeSyncWrite = () => sync(pc);
	assert.match(await sync(phone), /^Synced: 1 change taken in .*this device's catalog sent\./);
	assert.equal(row().revision, beforeRace + 2);
	assert.equal(phone.database.records('books').find(b => b.id === raced).title, 'Second remote edit');
	assert.deepEqual(phone.database.records('books').find(b => b.id === id).read, ['2025-03-04', '2025-03-05']);

	// another passphrase can't open the copy, and changes nothing
	const before = row().revision;
	const stranger = await device(null, 'another passphrase');
	assert.match(await sync(stranger), /^Not synced: the passphrase does not open the synced copy\./);
	assert.equal(await kept(stranger.storage), null);
	assert.equal(row().revision, before);
	// a catalog made apart from the synced one can only be replaced by it
	const apart = await device(DEMO, 'sea glass lantern', 'apart');
	assert.equal(
		await sync(apart),
		'Not synced: this catalog and the synced one were not made from the same catalog. Dismiss',
	);
	assert.equal(apart.els.syncReplace.style.display, '');
	assert.match(await sync(apart, 'syncReplace'), /^Synced: /);
	assert.ok((await titles(apart.storage)).includes('Retitled on the PC'));
	// the passphrase is only ever sent sealed in, never as it is
	assert.ok(sent.every(s => !String(s.body || '').includes('sea glass lantern')));

	// without a passphrase, or with sync not set up on the proxy, it says so
	const bare = await device(DEMO, '');
	assert.match(await sync(bare), /^Not synced: save a sync passphrase first\. Dismiss$/);
	bare.els.syncPassphrase.value = 'sea glass lantern';
	bare.els.syncPassphraseSave.listeners.click[0]();
	assert.equal(bare.storage.get('audiobook-catalog-sync-passphrase'), 'sea glass lantern');
	assert.equal(bare.els.syncPassphrase.value, '');
	delete env.SYNC_DB;
	assert.match(await sync(bare), /^Not synced: sync is not set up on your server/);
});
test('a Hardcover comparison sends nothing unticked, nothing once another tab saved, and says when Hardcover cannot be reached', async () => {
	const mine = [
		{t: 'Lantern Hours', a: ['R. T. Hale'], r: ['2024-05-01'], e: [{ext: {'audible.com': 'B0LANTERN1'}}]},
	];
	const state = hardcoverState();
	const hc = fakeHardcover(state);
	const setTimeout = (fn: () => unknown, ms: number) => {
		if (ms === 1000) Promise.resolve().then(fn);
		return 0;
	};
	const storage = new Map<string, string>([['audiobook-catalog-hardcover-token', 'tok-123']]);
	const page = await boot({
		page: 'import.html',
		files: {'books.json': JSON.stringify(mine)},
		hardcover: hc.fetch,
		setTimeout,
		storage,
	});
	const {els, get} = page;
	await els.hardcoverCompareBtn.listeners.click[0]();
	await idle();
	// as it opens, only what an import takes is ticked
	await els.importConfirm.listeners.click[0]();
	await idle();
	assert.ok(!hc.sent.some(s => s.query.startsWith('mutation')), 'nothing ticked to send, nothing sent');
	assert.deepEqual(get('CATALOG.books.map(b => b.title)'), ['Lantern Hours', 'Tidewater']);
	assert.equal(get("CATALOG.books[0].idOn('hardcover')"), '80');
	assert.match(els.ioStatus.textContent, /^Added 1 book, saved Hardcover ids found for 1 book\.$/);

	// compared, then another tab saves an edit: applying changes and sends nothing
	await els.hardcoverCompareBtn.listeners.click[0]();
	await idle();
	const add =
		els.importPreviewBody.querySelector('input[data-pick="reads:0"]') ||
		els.importPreviewBody.querySelector('input[data-pick="add:0"]');
	assert.ok(add, 'Lantern Hours is still to be put on Hardcover');
	add.checked = true;
	add.dispatch('change');
	const other = await boot({page: 'tidy.html', storage}); // a page that holds every book
	await other.run("CATALOG.books[0].genres = ['Fantasy']; persist();");
	await other.saved();
	await els.importConfirm.listeners.click[0]();
	await idle();
	assert.match(
		els.ioStatus.textContent,
		/edited in another tab since you compared; nothing was changed, nothing sent to Hardcover/,
	);
	assert.ok(!hc.sent.some(s => s.query.startsWith('mutation')));

	const offline = await boot({
		page: 'import.html',
		files: {'books.json': JSON.stringify(mine)},
		setTimeout,
		storage: new Map<string, string>([['audiobook-catalog-hardcover-token', 'tok-123']]),
	});
	await offline.els.hardcoverCompareBtn.listeners.click[0]();
	await idle();
	assert.match(
		offline.els.importPreviewBody.innerHTML,
		/Couldn't compare: this browser could not reach Hardcover \(offline/,
	);
	assert.equal(offline.els.importConfirm.style.display, 'none');
});
// The Edit series page, with the other catalogs asked (edit-catalogs.js): they are asked only when Ask the
// catalogs is pressed, so a small edit doesn't wait on them.
const bootAsked = async (hash: string, options = {}) => {
	const page = await boot({...options, page: 'edit.html', hash});
	await idle();
	await page.ctx.ASKING;
	page.els.askBtn.listeners.click[0]();
	await page.ctx.ASKING;
	await idle();
	return page;
};
test('the Edit page shows the catalogs to ask when it opens, and asks them only when Ask the catalogs is pressed', async () => {
	const mine = [{t: 'Brine Tide', a: ['Ann Vale'], s: 'Gull Isle', sn: '2'}];
	const hc = fakeHardcover(hardcoverState());
	const setTimeout = (fn: () => unknown, ms: number) => {
		if (ms === 1000) Promise.resolve().then(fn);
		return 0;
	};
	const storage = new Map<string, string>([['audiobook-catalog-hardcover-token', 'tok-123']]);
	const page = await boot({
		page: 'edit.html',
		hash: '#series=Gull+Isle',
		files: {'books.json': JSON.stringify(mine)},
		hardcover: hc.fetch,
		setTimeout,
		storage,
	});
	await idle();
	await page.ctx.ASKING;
	await idle();
	const {els, get} = page;
	assert.match(els.catalogPicks.innerHTML, /id="catalog-hardcover" checked=""/);
	assert.equal(hc.sent.length, 0, 'nothing is asked on open');
	assert.equal(get('RUN'), null);
	// under the bar: one line saying how many can't be asked yet (why is behind Why), and nothing read
	assert.equal(els.catalogNotes.children.length, 1);
	assert.equal(els.catalogWhy.querySelector('summary')!.textContent, "2 catalogs can't be asked yet Why");
	assert.doesNotMatch(els.catalogNotes.textContent, /read\./);
	assert.equal(els.askBtn.textContent, 'Ask the catalogs');
	els.askBtn.listeners.click[0]();
	await page.ctx.ASKING;
	await idle();
	assert.ok(hc.sent.length > 0);
	assert.equal(hc.sent.filter(({query}) => query.startsWith('query SeriesByName')).length, 1);
	assert.match(els.catalogNotes.textContent, /Hardcover: \d+ books? read\./);
	assert.equal(els.askBtn.textContent, 'Ask again');
});
test("the Edit page says in one line how many catalogs can't be asked, why behind Why and on each mark, and nothing when all can be", async () => {
	const mine = JSON.stringify([{t: 'Brine Tide', a: ['Ann Vale'], s: 'Gull Isle', sn: '2'}]);
	// without your server: AudiobookDB and Audible can't be asked
	const two = await bootEdit('Gull Isle', {
		files: {'books.json': mine},
		storage: new Map([['audiobook-catalog-hardcover-token', 'tok-123']]),
	});
	await two.ctx.ASKING;
	const why = two.els.catalogWhy;
	assert.equal(why.localName, 'details');
	assert.equal(why.hasAttribute('open'), false, 'the reasons are closed at first');
	assert.deepEqual(
		why.querySelector('ul')!.children.map(li => li.textContent),
		[
			"AudiobookDB needs your server's catalog proxy (on Import & sync).",
			"Audible needs your server's catalog proxy (on Import & sync).",
		],
	);
	assert.equal(
		two.els['catalog-audiobookdb'].parentNode!.getAttribute('title'),
		"AudiobookDB needs your server's catalog proxy (on Import & sync)",
	);
	assert.equal(two.els['catalog-hardcover'].parentNode!.getAttribute('title'), 'Ask Hardcover');
	// with your server but no token: Hardcover alone
	const one = await bootEdit('Gull Isle', {files: {'books.json': mine}, storage: new Map([SERVER_SAVED])});
	await one.ctx.ASKING;
	assert.equal(one.els.catalogWhy.querySelector('summary')!.textContent, "1 catalog can't be asked yet Why");
	assert.match(one.els.catalogWhy.textContent, /Hardcover needs your Hardcover API token \(on Import & sync\)\./);
	// with both: no line at all
	const all = await bootEdit('Gull Isle', {
		files: {'books.json': mine},
		storage: new Map([SERVER_SAVED, ['audiobook-catalog-hardcover-token', 'tok-123']]),
	});
	await all.ctx.ASKING;
	assert.equal(all.els.catalogNotes.children.length, 0);
	assert.equal(all.els.catalogWhy, undefined);
});
test("a book's Edit page asks the other catalogs about that book only, by its series (else its first author), and offers no other books", async () => {
	const mine = [
		{t: 'Lantern Hours', a: ['R. T. Hale'], r: ['2024-05-01'], e: [{ext: {'audible.com': 'B0LANTERN1'}}]},
		{t: 'Brine Tide', a: ['Ann Vale'], s: 'Gull Isle', sn: '2'},
	];
	const hc = fakeHardcover(hardcoverState());
	const setTimeout = (fn: () => unknown, ms: number) => {
		if (ms === 1000) Promise.resolve().then(fn);
		return 0;
	};
	const storage = new Map<string, string>([['audiobook-catalog-hardcover-token', 'tok-123']]);
	const options = {files: {'books.json': JSON.stringify(mine)}, hardcover: hc.fetch, setTimeout, storage};
	const series = await bootAsked('#series=Gull+Isle', options);
	assert.match(series.els.editBooks.innerHTML, /class="editNew/, "the series' page offers the books it lacks");
	assert.ok(
		hc.sent.some(s => /ShelfBySeries/.test(s.query)),
		"the series' page reads the series' shelf entries",
	);
	hc.sent.length = 0;
	const book = await bootAsked('#book=Brine+Tide', {...options, files: null});
	const bookId = book.get('EDITING.id');
	assert.deepEqual(book.get('RUN.part'), {kind: 'series', name: 'Gull Isle', books: [bookId]});
	assert.equal(book.get('DRAFTS.length'), 1);
	assert.doesNotMatch(book.els.editBooks.innerHTML, /class="editNew/);
	assert.match(book.els.catalogNotes.innerHTML, /Hardcover: 0 books read\./);
	// only the book itself is asked about: not the series there, nor its other books on your shelf
	assert.ok(!hc.sent.some(s => /ShelfBySeries|ShelfByAuthor/.test(s.query)), 'no series or author is read');
	assert.equal(book.get('RUN.review.fresh.length'), 0);
	const lone = await bootAsked('#book=Lantern+Hours', {...options, files: null});
	assert.deepEqual(lone.get('RUN.part'), {kind: 'author', name: 'R. T. Hale', books: [lone.get('EDITING.id')]});
	// a new book is asked of no catalog
	const added = await bootAdd('', {...options, files: null});
	await added.ctx.ASKING;
	assert.equal(added.get('RUN'), null);
});
test('Ask the catalogs and Ask again use unsaved book and edition IDs', async () => {
	const hc = fakeHardcover(hardcoverState());
	const edit = await bootEditBook('Local title', {
		files: {'books.json': JSON.stringify([{t: 'Local title', a: ['Local Author'], e: [{p: 'Local Audio'}]}])},
		hardcover: hc.fetch,
		storage: new Map([['audiobook-catalog-hardcover-token', 'tok-123']]),
		setTimeout: (fn: () => unknown, ms: number) => {
			if (ms === 1000) Promise.resolve().then(fn);
			return 0;
		},
	});
	const {els, get} = edit;
	await edit.ctx.ASKING;
	const ask = async () => {
		els.askBtn.listeners.click[0]();
		await edit.ctx.ASKING;
		assert.ok(hc.sent.some(s => s.query.startsWith('query ShelfByBooks') && s.variables.books.includes(77)));
		assert.match(els['book-0'].textContent, /Tidewater/);
		assert.equal(get("CATALOG.books[0].idOn('hardcover')"), null);
	};
	// Click while the book ID is still being resolved from its address.
	const lookup = typeBookId(els, 'hardcover', 'https://hardcover.app/books/tidewater');
	await ask();
	await lookup;
	await typeBookId(els, 'hardcover', '');
	typeIn(els, 'b0_a', 'Ann Vale');
	els['b0e0_more-catalog'].value = 'hardcover';
	typeIn(els, 'b0e0_more', '501');
	hc.sent.length = 0;
	await ask();
	assert.equal(get('RUN.part.name'), 'Ann Vale');
	assert.equal(get("CATALOG.books[0].editions[0].idOn('hardcover')"), null);
});
test("the Edit series page compares a series' books with Hardcover when asked, and adds a new book only when ticked", async () => {
	const mine = [
		{t: 'Lantern Hours', a: ['R. T. Hale'], r: ['2024-05-01'], e: [{ext: {'audible.com': 'B0LANTERN1'}}]},
		{t: 'Brine Tide', a: ['Ann Vale'], s: 'Gull Isle', sn: '2'},
	];
	const hc = fakeHardcover(hardcoverState());
	const setTimeout = (fn: () => unknown, ms: number) => {
		if (ms === 1000) Promise.resolve().then(fn);
		return 0;
	};
	const storage = new Map<string, string>([['audiobook-catalog-hardcover-token', 'tok-123']]);
	const options = {files: {'books.json': JSON.stringify(mine)}, hardcover: hc.fetch, setTimeout, storage};
	const edit = await bootAsked('#series=Gull+Isle', options);
	const {els, get} = edit;
	// every catalog set up is asked, each with its site's favicon for an icon; those that can't be say why
	assert.match(
		els.catalogPicks.innerHTML,
		/<span class="catIcon cat-hardcover favicon" data-mark="Hc" style="--cat: #4f46b5" aria-hidden="true"><img src="https:\/\/assets\.hardcover\.app\/static\/favicon\.ico" alt="" referrerpolicy="no-referrer" decoding="async"><\/span>/,
	);
	// a favicon that can't be loaded leaves the catalog's mark, which CSS draws
	const hcIcon = els.catalogPicks.querySelector('.cat-hardcover')!;
	hcIcon.querySelector('img')!.listeners.error[0]();
	assert.match(
		els.catalogPicks.innerHTML,
		/<span class="catIcon cat-hardcover" data-mark="Hc" style="--cat: #4f46b5" aria-hidden="true"><\/span>/,
	);
	assert.match(
		els.catalogPicks.innerHTML,
		/<input type="checkbox" id="catalog-hardcover" checked=""> <span class="catIcon cat-hardcover[^"]*"[^>]*>(?:<img [^>]*>)?<\/span><span class="askName">Hardcover<\/span>/,
	);
	assert.match(
		els.catalogPicks.innerHTML,
		/id="catalog-audiobookdb" disabled=""> <span class="catIcon cat-audiobookdb[^"]*"[^>]*>(?:<img [^>]*>)?<\/span><span class="askName">AudiobookDB<\/span><span class="editWhy"> \(needs your server's catalog proxy/,
	);
	assert.match(els.catalogNotes.textContent, /Hardcover: 1 book read\./);
	assert.match(els['book-0'].innerHTML, /not found on Hardcover/);
	assert.match(els.editBooks.innerHTML, /Add Tidewater — Ann Vale {2}\[Gull Isle #1\]/);
	assert.deepEqual(
		[...els.editBooks.innerHTML.matchAll(/id="((?:book|fresh)-\d+)"/g)].map(m => m[1]),
		['fresh-0', 'book-0'],
		'book 1 before your book 2',
	);
	assert.doesNotMatch(els.editBooks.innerHTML, /Paper Fen|Lantern Hours/);
	assert.ok(!hc.sent.some(s => s.query.startsWith('mutation')), 'nothing is sent');
	assert.equal(els.changeCount.textContent, 'No changes yet', 'nothing is picked at first');
	// in the rail, a dashed row with its tick, before your book 2; picked, its panel shows what it is and where
	const fresh = els['rail-fresh-0'];
	assert.ok(fresh.parentNode!.classList.contains('ghost'));
	assert.deepEqual(
		[fresh.querySelector('.railTitle')!.textContent, fresh.querySelector('small')!.textContent],
		['Tidewater', 'On Hardcover, not yours'],
	);
	assert.match(fresh.innerHTML, /^<span class="railSlot ghost" aria-hidden="true">1<\/span>/);
	assert.deepEqual(
		els.railList.children.filter(li => li.classList.contains('rl')).map(li => li.children[0].getAttribute('id')),
		['rail-series', 'rail-fresh-0', `rail-book-${get('DRAFTS[0].id')}`, 'railAdd'],
	);
	assert.equal(els['fresh-0-tick'].hasAttribute('checked'), false);
	assert.equal(els['fresh-0-tick'].getAttribute('aria-label'), 'Add Tidewater when you save');
	fresh.listeners.click[0]();
	assert.equal(els['fresh-0'].hidden, false);
	assert.equal(els['book-0'].hidden, true);
	assert.match(els['fresh-0'].textContent, /^Not in your catalog Add Tidewater — Ann Vale/);
	// its tick in the rail adds it as the panel's does, and unticked drops it again
	els['fresh-0-tick'].checked = true;
	els['fresh-0-tick'].listeners.change[0]({target: els['fresh-0-tick']});
	assert.equal(els.changeCount.textContent, '1 change');
	assert.equal(els['fresh-0-add'].hasAttribute('checked'), true, "the panel's tick says so");
	assert.equal(els['rail-fresh-0'].querySelector('small')!.textContent, 'Added when you save');
	assert.equal(els['fresh-0'].hidden, false, 'its panel stays picked');
	els['fresh-0-tick'].checked = false;
	els['fresh-0-tick'].listeners.change[0]({target: els['fresh-0-tick']});
	assert.equal(els.changeCount.textContent, 'No changes yet');
	assert.equal(get('DRAFTS.length'), 1);

	// ticked, it shows the whole form, as Hardcover has it, and is added on Save as changed there
	els['fresh-0-add'].checked = true;
	els['fresh-0-add'].listeners.change[0]({target: els['fresh-0-add']});
	assert.equal(els.changeCount.textContent, '1 change');
	assert.equal(get('DRAFTS[1].added.kind'), 'fresh');
	assert.ok(els['fresh-0'].querySelector('#book-1'), "the new book's card is in its Add card");
	assert.equal(els.b1_t.value, 'Tidewater');
	assert.equal(els.b1_a.value, 'Ann Vale');
	assert.equal(els.bookCount.textContent, '1 book', 'your books only');
	assert.doesNotMatch(els['book-1'].innerHTML, /The book's page/);
	els.b1_t.value = 'Tidewater Rising';
	els.b1_t.listeners.change[0]();
	assert.equal(els.changeCount.textContent, '2 changes');
	typeIn(els, 'b1_sn', '3');
	assert.equal(els.railPicker.children[2].textContent, '3. Tidewater Rising, changed');
	els.askBtn.listeners.click[0]();
	await edit.ctx.ASKING;
	assert.equal(els.b1_t.value, 'Tidewater Rising');
	assert.equal(els.b1_sn.value, '3');
	typeIn(els, 'b1_sn', '1');
	await els.reviewBtn.listeners.click[0]();
	await idle();
	assert.match(
		els.reviewList.textContent,
		/New book: Tidewater — Ann Vale {2}\[Gull Isle #1\], as Hardcover has it, changed here/,
	);
	assert.match(els.reviewList.textContent, /Tidewater Rising: Title: Tidewater → Tidewater Rising/);
	await els.reviewSaveBtn.listeners.click[0]();
	await idle();
	assert.match(els.ioStatus.textContent, /^Added 1 book\./);
	assert.deepEqual(
		(await kept(storage)).books.map((b: any) => [b.t, b.s, b.sn]),
		[
			['Lantern Hours', undefined, undefined],
			['Brine Tide', 'Gull Isle', '2'],
			['Tidewater Rising', 'Gull Isle', '1'],
		],
	);
	assert.equal(get('CATALOG.books.length'), 3);

	// a catalog unticked is left out of the next run, remembered in this browser
	const again = await bootAsked('#series=Gull+Isle', {...options, files: null});
	again.els['catalog-hardcover'].checked = false;
	again.els['catalog-hardcover'].listeners.change[0]({target: again.els['catalog-hardcover']});
	assert.equal(storage.get('audiobook-catalog-edit-skip'), '["hardcover"]');
	const asked = hc.sent.length;
	again.els.askBtn.listeners.click[0]();
	await again.ctx.ASKING;
	assert.equal(hc.sent.length, asked);
	assert.match(again.els.catalogNotes.textContent, /No catalog is ticked/);
	assert.doesNotMatch(again.els.editBooks.innerHTML, /editOut|not found on/, 'nothing of the last run is shown');
});
test('the Edit page reuses renamed authors, narrators and publishers by their saved catalog ids', async () => {
	const state = hardcoverState();
	state.editions[501].publisher = {id: 5101, name: 'Aethon Audio'};
	state.editions[501].contributions[0].author.id = 4105;
	const hardcover = fakeHardcover(state).fetch;
	const storage = new Map([['audiobook-catalog-hardcover-token', 'tok-123']]);
	const setTimeout = (fn: () => unknown, ms: number) => {
		if (ms === 1000) Promise.resolve().then(fn);
		return 0;
	};
	const options = {hardcover, storage, setTimeout};
	const edit = await bootAsked('#series=Gull+Isle', {
		...options,
		files: {'books.json': JSON.stringify([{t: 'Brine Tide', a: ['Someone Else'], s: 'Gull Isle', sn: '2'}])},
	});
	const add = edit.els['fresh-0-add'];
	add.checked = true;
	add.listeners.change[0]({target: add});
	assert.ok(await saveEdit(edit));

	const renamed = [
		['author', 'a', 'Ann Vale', 'A. Vale', '4103'],
		['narrator', 'n', 'Hollis Marr', 'H. Marr', '4105'],
		['publisher', 'p', 'Aethon Audio', 'Aethon', '5101'],
	];
	const db = databaseOf(storage);
	for (const [kind, hash, before, name, externalId] of renamed) {
		const original = db.records('contributors').find(c => c.kind === kind && c.name === before);
		assert.deepEqual(original?.external, {hardcover: externalId});
		const credit = await boot({
			...options,
			page: kind + '.html',
			hash: `#${hash}=${original.id}`,
		});
		credit.els.creditEditBtn.listeners.click[0]();
		credit.els.cf_name.value = name;
		await credit.els.creditForm.listeners.submit[0]({preventDefault() {}});
		await idle();
		const stored = db.records('contributors').find(c => c.id === original.id);
		assert.equal(stored.name, name);
		assert.deepEqual(stored.external, {hardcover: externalId});
	}

	const lookup = await bootAdd('', options);
	lookup.els.fillFrom.value = 'https://hardcover.app/id/edition/501';
	await lookup.ctx.fillFromCatalog();
	assert.deepEqual(
		[lookup.els.b0_a.value, lookup.els.b0e0_n.value, lookup.els.b0e0_p.value],
		['A. Vale', 'H. Marr', 'Aethon'],
	);

	state.books[82] = {
		...state.books[77],
		id: 82,
		title: 'The Next Tide',
		featured_book_series: {...state.books[77].featured_book_series, position: 3},
	};
	state.editions[502] = {...state.editions[501], id: 502, book_id: 82, asin: 'B0TIDEWAT2'};
	state.shelf.push({id: 3, book_id: 82, edition_id: 502, status_id: 3, user_book_reads: []});
	const again = await bootAsked('#series=Gull+Isle', options);
	assert.deepEqual(
		again.get(
			"RUN.review.books.get(DRAFTS[0].id).fields.filter(f => ['a', 'n', 'p'].includes(f.field)).map(f => f.field)",
		),
		[],
	);
	const next = again.els['fresh-0-add'];
	next.checked = true;
	next.listeners.change[0]({target: next});
	assert.deepEqual(
		[again.els.b2_a.value, again.els.b2e0_n.value, again.els.b2e0_p.value],
		['A. Vale', 'H. Marr', 'Aethon'],
	);
	assert.ok(await saveEdit(again));
	const saved = await kept(storage);
	const sequel = saved.books.find((b: any) => b.t === 'The Next Tide');
	assert.deepEqual([sequel.a, sequel.e[0].n, sequel.e[0].p], [['A. Vale'], ['H. Marr'], ['Aethon']]);
	for (const [kind, , before, name] of renamed)
		assert.deepEqual(
			db
				.records('contributors')
				.filter(c => c.kind === kind && [before, name].includes(c.name))
				.map(c => c.name),
			[name],
		);
});

test('the Edit page puts your books on your Hardcover shelf, and adds their dates listened, only when ticked, once Save has kept the catalog', async () => {
	const mine = [
		{t: 'Lantern Hours', a: ['R. T. Hale'], r: ['2024-05-01'], e: [{ext: {'audible.com': 'B0LANTERN1'}}]},
		{
			t: 'Tidewater',
			a: ['Ann Vale'],
			s: 'Gull Isle',
			sn: '1',
			r: ['2024-03-15', '2025-01-02'],
			ext: {hardcover: '77'},
			e: [{ext: {'audible.com': 'B0TIDEWAT1', hardcover: '501'}}],
		},
	];
	const state = hardcoverState();
	const hc = fakeHardcover(state);
	const setTimeout = (fn: () => unknown, ms: number) => {
		if (ms === 1000) Promise.resolve().then(fn);
		return 0;
	};
	const storage = new Map<string, string>([['audiobook-catalog-hardcover-token', 'tok-123']]);
	const options = {files: {'books.json': JSON.stringify(mine)}, hardcover: hc.fetch, setTimeout, storage};
	const sent = () => hc.sent.filter(s => s.query.startsWith('mutation'));

	// a book not on your shelf there: offered, unticked, and nothing is sent until it is ticked and saved
	const book = await bootAsked('#book=Lantern+Hours', options);
	const {els, get} = book;
	assert.match(
		els.catalogFound.textContent,
		/Not on your Hardcover Read shelf, or without their dates listened there/,
	);
	assert.match(
		els['send-0'].innerHTML,
		/<input type="checkbox" id="send-0-add-0"> Put Lantern Hours — R\. T\. Hale on your Read shelf, listened 2024-05-01<\/label>/,
	);
	assert.equal(els.changeCount.textContent, 'No changes yet');
	assert.equal(sent().length, 0);
	els['send-0-add-0'].checked = true;
	els['send-0-add-0'].listeners.change[0]({target: els['send-0-add-0']});
	assert.equal(els.changeCount.textContent, '1 change');
	await els.reviewBtn.listeners.click[0]();
	await idle();
	assert.match(
		els.reviewList.textContent,
		/Hardcover: Put Lantern Hours — R\. T\. Hale on your Read shelf, listened 2024-05-01, once saved/,
	);
	assert.equal(sent().length, 0, 'not sent by the review');
	await els.reviewSaveBtn.listeners.click[0]();
	await idle();
	assert.deepEqual(state.shelf.at(-1), {
		id: 102,
		book_id: 80,
		edition_id: 801,
		status_id: 3,
		user_book_reads: [{finished_at: '2024-05-01', edition_id: 801}],
	});
	assert.match(
		els.ioStatus.textContent,
		/^Put 1 book\(s\) on your Hardcover Read shelf and added 1 date\(s\) listened\./,
	);
	assert.ok(!els.bgTask.classList.contains('show'), 'the banner is gone once it is done');
	assert.equal(get('CATALOG.books.length'), 2);

	// a book on your shelf there that lacks a date listened: the date is offered, and sent only for the book ticked
	const series = await bootAsked('#series=Gull+Isle', {...options, files: null});
	assert.match(
		series.els['send-0'].innerHTML,
		/<input type="checkbox" id="send-0-reads-0"> Add the dates listened 2025-01-02 to Tidewater — Ann Vale {2}\[Gull Isle #1\]<\/label>/,
	);
	assert.doesNotMatch(series.els['send-0'].innerHTML, /send-0-add-/);
	const box = series.els['send-0-reads-0'];
	box.checked = true;
	box.listeners.change[0]({target: box});
	await series.els.reviewBtn.listeners.click[0]();
	await idle();
	await series.els.reviewSaveBtn.listeners.click[0]();
	await idle();
	assert.deepEqual(state.shelf[0].user_book_reads, [
		{finished_at: '2024-03-15'},
		{finished_at: '2025-01-02', edition_id: 501},
	]);
	assert.match(
		series.els.ioStatus.textContent,
		/^Put 0 book\(s\) on your Hardcover Read shelf and added 1 date\(s\) listened\./,
	);
});
test('the Edit series page marks in its rail, once the catalogs are asked, the books they have something for', async () => {
	const mine = [
		{t: 'Tidewater', a: ['Ann Vale'], s: 'Gull Isle', sn: '1', e: [{ext: {'audible.com': 'B0TIDEWAT1'}}]},
		{t: 'Brine Tide', a: ['Ann Vale'], s: 'Gull Isle', sn: '2'},
		{t: 'Salt Spray', a: ['Ann Vale'], s: 'Gull Isle', sn: '3'},
	];
	const hc = fakeHardcover(hardcoverState());
	const setTimeout = (fn: () => unknown, ms: number) => {
		if (ms === 1000) Promise.resolve().then(fn);
		return 0;
	};
	const storage = new Map<string, string>([['audiobook-catalog-hardcover-token', 'tok-123']]);
	const page = await boot({
		page: 'edit.html',
		hash: '#series=Gull+Isle',
		files: {'books.json': JSON.stringify(mine)},
		hardcover: hc.fetch,
		setTimeout,
		storage,
	});
	await idle();
	await page.ctx.ASKING;
	const {els, get} = page;
	const row = (i: number) => els[`rail-book-${get(`DRAFTS[${i}].id`)}`];
	const marked = () => [0, 1, 2].map(i => !!row(i).querySelector('.railFinds'));
	const ask = async () => {
		els.askBtn.listeners.click[0]();
		await page.ctx.ASKING;
		await idle();
	};
	assert.deepEqual(marked(), [false, false, false]);
	row(1).listeners.click[0]();
	await ask();
	// Hardcover has Tidewater, read: its row is marked with Hardcover's icon; Brine Tide and Salt Spray are not
	assert.match(els['book-0'].innerHTML, /2024-03-15/);
	assert.match(els['book-2'].innerHTML, /not found on Hardcover/);
	assert.deepEqual(marked(), [true, false, false]);
	assert.match(
		row(0).innerHTML,
		/<span class="railFinds" title="The catalogs have something for it"><span class="catIcon cat-hardcover[^>]*>(?:<img [^>]*>)?<\/span><span class="visuallyHidden">to review<\/span><\/span>/,
	);
	assert.equal(els['book-1'].hidden, false, 'the book picked stays picked');
	// asked again: still marked; once all it has is taken (the book's part, then its edition's), no more
	await ask();
	assert.deepEqual(marked(), [true, false, false]);
	els['book-0'].querySelector('.editTake button')!.listeners.click[0]();
	assert.deepEqual(marked(), [true, false, false], "the edition's narrators and length are still there to take");
	els['book-0'].querySelector('.editTake button')!.listeners.click[0]();
	assert.equal(els['book-0'].querySelector('.editTake'), null);
	assert.deepEqual(marked(), [false, false, false]);
	assert.ok(row(0).parentNode!.classList.contains('changed'), 'but changed');
});
test("a series' and an author's page link to the Edit page, which old links to their comparison go to", async () => {
	const home = await boot({page: 'series.html', hash: '#series=The+Lantern+Coast'});
	await idle();
	assert.equal(home.readable(home.els.seriesEdit.getAttribute('href')!), 'edit.html#series=The+Lantern+Coast');
	assert.doesNotMatch(home.els.results.innerHTML, /catalogCompare/);
	const author = await boot({page: 'author.html', hash: '#a=Marisol+Quenby'});
	assert.equal(author.els.creditBooksEdit.hidden, false);
	assert.match(author.els.creditBooksEdit.getAttribute('href')!, /^edit\.html#author=id-\d+$/);
	assert.equal(author.els.creditBooksEdit.textContent, 'Edit their books');
	for (const [hash, to] of [
		['#hardcover-author=Ann+Vale', 'edit.html#author=Ann+Vale'],
		['#all-series=id-3', 'edit.html#series=id-3'],
		['#audible-series=Gull+Isle', 'edit.html#series=Gull+Isle'],
	]) {
		const io = await boot({page: 'import.html', hash, files: null});
		assert.equal(io.ctx.location.replaced, to, hash);
	}

	// an author's books, by name as from an older link: their series is a field of each book
	const mine = [
		{t: 'Brine Tide', a: ['Ann Vale'], s: 'Gull Isle', sn: '2'},
		{t: 'Lantern Hours', a: ['R. T. Hale']},
	];
	const hc = fakeHardcover(hardcoverState());
	const setTimeout = (fn: () => unknown, ms: number) => {
		if (ms === 1000) Promise.resolve().then(fn);
		return 0;
	};
	const storage = new Map<string, string>([['audiobook-catalog-hardcover-token', 'tok-123']]);
	const {els, get} = await bootAsked('#author=Ann+Vale', {
		files: {'books.json': JSON.stringify(mine)},
		hardcover: hc.fetch,
		setTimeout,
		storage,
	});
	assert.equal(get('EDITING.kind'), 'author');
	assert.equal(els.seriesPanel.hidden, true);
	assert.equal(els.subtitle.textContent, "Editing Ann Vale's books");
	assert.deepEqual(get('DRAFTS.map(d => d.book.title)'), ['Brine Tide']);
	assert.equal(els.b0_s.value, 'Gull Isle');
	assert.match(els.catalogNotes.textContent, /Hardcover: 2 books read\./);
	assert.match(els.editBooks.innerHTML, /Tidewater — Ann Vale/);
	assert.ok(!hc.sent.some(s => s.query.startsWith('mutation')));
	assert.equal(get('CATALOG.books.length'), 2, 'comparing changes nothing');
	// the series typed on a book is saved with it, and Save goes back to the author's page
	els.b0_s.value = 'Gull Isles';
	els.b0_s.listeners.change[0]();
	assert.ok(await saveEdit({els}));
	assert.equal((await kept(storage)).books[0].s, 'Gull Isles');
	assert.equal(get('location.assigned'), 'author.html#a=' + get('EDITING.id'));
});
// ------------------------------------------------------------------ AudiobookDB
const SERVER_ENV = {SERVER_KEY: 'right-key', ALLOWED_ORIGINS: 'https://example.github.io'};
const SERVER_SAVED: [string, string] = [
	'audiobook-catalog-proxy',
	JSON.stringify({url: 'https://catalog-proxy.example.workers.dev', key: 'right-key'}),
];
/** The real Worker (server/worker.js) in front of a fake AudiobookDB, as the page reaches it; `asked` is what the page sent. */
function audiobookdbBehindProxy(state = audiobookdbState()) {
	const abdb = fakeAudiobookdb(state);
	const asked: any[] = [];
	const proxy = async (url: string, init: any = {}) => {
		asked.push({url, headers: init.headers, method: init.method || 'GET'});
		const request = new Request(url, {
			method: init.method,
			body: init.body,
			headers: {...init.headers, Origin: 'https://example.github.io'},
		});
		return handleServer(request, SERVER_ENV, {fetch: abdb.fetch});
	};
	return {state, abdb, proxy, asked};
}
// the pause between AudiobookDB requests passes at once
const abdbTimeout = (fn: () => unknown, ms: number) => {
	if (ms === 500) Promise.resolve().then(fn);
	return 0;
};
test('starting and finishing a book on its page puts it on your shelves on Hardcover and AudiobookDB, once its Undo is gone', async () => {
	const mine = [
		{
			t: 'Lantern Hours',
			a: ['R. T. Hale'],
			ext: {hardcover: '80', audiobookdb: 'LntrnHours01'},
			e: [{ext: {'audible.com': 'B0LANTERN1', hardcover: '801'}}],
		},
		{t: 'Tidewater', a: ['Ann Vale'], ext: {hardcover: '77'}, e: [{ext: {'audible.com': 'B0TIDEWAT1'}}]},
	];
	const hcState = hardcoverState();
	const hc = fakeHardcover(hcState);
	const {state, abdb, proxy} = audiobookdbBehindProxy();
	// the pauses between requests pass at once; the Undo's few seconds don't (sendShelfUpdates() stands for them)
	const setTimeout = (fn: () => unknown, ms: number) => {
		if (ms === 500 || ms === 1000) Promise.resolve().then(fn);
		return 0;
	};
	const storage = new Map<string, string>([
		SERVER_SAVED,
		['audiobook-catalog-hardcover-token', 'tok-123'],
		['audiobook-catalog-audiobookdb-key', 'abdb-key-1'],
		['audiobook-catalog-audiobookdb-username', 'reader'],
	]);
	const options = {files: {'books.json': JSON.stringify(mine)}, hardcover: hc.fetch, proxy, setTimeout, storage};
	const {els, get, run} = await bootBook('Lantern Hours', options);
	const today = get('Text.today()');
	const shelf = (slug: string) => state.shelves.find((x: any) => x.slug === slug).books.map((b: any) => b.id);
	const lantern = () => hcState.shelf.find((ub: any) => ub.book_id === 80);

	// a change waits for its Undo: nothing is sent until it is gone, and the page loads no connector till then
	els.results.querySelector('.startReading')!.dispatch('click');
	await idle();
	assert.equal(hc.sent.length, 0);
	assert.equal(abdb.sent.length, 0);
	await run('sendShelfUpdates()');
	assert.deepEqual([lantern().status_id, lantern().edition_id], [2, 801], 'Currently Reading, as your edition');
	assert.deepEqual(shelf('currently-listening'), ['BrineTide001', 'LntrnHours01']);
	assert.equal(
		els.ioStatus.textContent,
		'Lantern Hours: on your Hardcover Currently Reading shelf, on your AudiobookDB Currently Listening shelf.',
	);
	assert.ok(!hc.sent.some(s => /mutation/.test(s.query) && /Tidewater/.test(JSON.stringify(s.variables))));

	// finished today: moved to Read on Hardcover with today as a read, and to your Read shelf on AudiobookDB
	els.readingDone.dispatch('click');
	await idle();
	await run('sendShelfUpdates()');
	assert.equal(lantern().status_id, 3);
	assert.deepEqual(lantern().user_book_reads, [{finished_at: today, edition_id: 801}]);
	assert.ok(shelf('listened').includes('LntrnHours01'));
	assert.equal(
		els.ioStatus.textContent,
		`Lantern Hours: on your Hardcover Read shelf, listened ${today}, on your AudiobookDB Listened shelf.`,
	);

	// an undone change sends nothing; nor does one already on your shelves there
	const sent = [hc.sent.length, abdb.sent.length];
	els.results.querySelector('.startReading')!.dispatch('click');
	await idle();
	els.ioStatus.querySelector('.undo')!.dispatch('click');
	await idle();
	await run('sendShelfUpdates()');
	assert.deepEqual([hc.sent.length, abdb.sent.length], sent);
	assert.equal(lantern().status_id, 3);

	// start, then stop listening before the Undo is gone: nothing is sent either
	els.results.querySelector('.startReading')!.dispatch('click');
	await idle();
	els.readingStop.dispatch('click');
	await idle();
	await run('sendShelfUpdates()');
	assert.deepEqual([hc.sent.length, abdb.sent.length], sent);

	// a catalog turned off on Import & sync is left alone; a book without an id there is never sent
	const io = await boot({page: 'import.html', ...options, files: null});
	assert.equal(io.els.hardcoverShelfUpdatesRow.hidden, false, 'shown with your token saved');
	assert.equal(io.els.hardcoverShelfUpdates.checked, true);
	io.els.audiobookdbShelfUpdates.checked = false;
	io.els.audiobookdbShelfUpdates.dispatch('change');
	assert.equal(storage.get('audiobook-catalog-shelf-updates-off'), '["audiobookdb"]');
	const tide = await bootBook('Tidewater', {...options, files: null});
	tide.els.results.querySelector('.startReading')!.dispatch('click');
	await idle();
	await tide.run('sendShelfUpdates()');
	assert.equal(hcState.shelf.find((ub: any) => ub.book_id === 77).status_id, 2, 'from Read to Currently Reading');
	assert.equal(abdb.sent.length, sent[1], 'AudiobookDB is off');
	assert.equal(tide.els.ioStatus.textContent, 'Tidewater: on your Hardcover Currently Reading shelf.');
});
test('Home, book details and Edit sync exact listening positions to the same Hardcover read', async () => {
	const title = 'Tidewater';
	const mine = [{t: title, a: ['Ann Vale'], s: 'Gull Isle', ext: {hardcover: '77'}, e: [{ext: {hardcover: '501'}}]}];
	const state = hardcoverState();
	const hc = fakeHardcover(state);
	const row = state.shelf.find((ub: any) => ub.book_id === 77);
	const previousRead = {...row.user_book_reads[0], id: 1, progress_seconds: 9000};
	row.user_book_reads = [{...previousRead}];
	const options = {
		hardcover: hc.fetch,
		storage: new Map([['audiobook-catalog-hardcover-token', 'tok-123']]),
		setTimeout(fn: () => unknown, ms: number) {
			if (ms === 500 || ms === 1000) Promise.resolve().then(fn);
			return 0;
		},
	};
	const page = await bootBook(title, {...options, files: {'books.json': JSON.stringify(mine)}});
	const changePlace = async (els: typeof page.els, value: string, suffix = '') => {
		els['readingAt' + suffix].value = value;
		els['readingSave' + suffix].dispatch('click');
		await idle();
	};
	page.els.results.querySelector('.startReading')!.dispatch('click');
	await idle();
	await changePlace(page.els, '1:02:03');
	assert.equal(hc.sent.length, 0, 'progress waits for Undo');
	await page.run('sendShelfUpdates()');
	assert.equal(row.status_id, 2);
	const active = row.user_book_reads[1];
	assert.deepEqual(
		[active.started_at, active.edition_id, active.progress_seconds],
		[page.get('Text.today()'), 501, 3723],
	);

	const home = await boot({page: 'index.html', ...options, files: null});
	await changePlace(home.els, '0:05:07', '-0');
	await changePlace(home.els, '0:05:09', '-0');
	home.els.ioStatus.querySelector('.undo')!.dispatch('click');
	await idle();
	await home.run('sendShelfUpdates()');
	assert.equal(active.progress_seconds, 307, 'undo restores the earlier pending position');

	const edit = await bootEdit('Gull Isle', {...options, files: null});
	typeIn(edit.els, 'b0_cra', '0:00:00');
	assert.equal(active.progress_seconds, 307, 'typing in Edit waits for Save');
	assert.equal(await saveEdit(edit), true);
	assert.equal(active.progress_seconds, 0);

	const editBook = await bootEditBook(title, {...options, files: null});
	typeIn(editBook.els, 'b0_cra', '');
	assert.equal(await saveEdit(editBook), true);
	assert.equal(active.progress_seconds, null);
	assert.equal(active.started_at, page.get('Text.today()'));

	const reopened = await bootBook(title, {...options, files: null});
	await changePlace(reopened.els, '1:30');
	reopened.els.readingDone.dispatch('click');
	await idle();
	await reopened.run('sendShelfUpdates()');
	assert.equal(active.progress_seconds, 90, 'finishing keeps the last saved position on the same read');
	assert.equal(active.finished_at, page.get('Text.today()'));
	assert.equal(row.status_id, 3);
	assert.deepEqual(row.user_book_reads, [previousRead, active]);
});

test('the page compares the catalog with AudiobookDB through the proxy, with a key kept in this browser, and puts only what is ticked on your Read shelf', async () => {
	const mine = [
		{t: 'Lantern Hours', a: ['R. T. Hale'], r: ['2024-05-01'], e: [{ext: {'audible.com': 'B0LANTERN1'}}]},
		{t: 'Brine Tide', a: ['Ann Vale'], s: 'Gull Isle', sn: '2', e: [{ext: {'audible.com': 'B0BRINETD1'}}]},
	];
	const {state, abdb, proxy, asked} = audiobookdbBehindProxy();
	let leaving: any = null; // what leaving the page while it sends would do
	state.onAdd = () => {
		if (!leaving) {
			leaving = {
				preventDefault() {
					this.prevented = true;
				},
			};
			page.fire('beforeunload', leaving);
		}
	};
	const storage = new Map<string, string>([SERVER_SAVED]);
	const page = await boot({
		page: 'import.html',
		files: {'books.json': JSON.stringify(mine)},
		proxy,
		storage,
		setTimeout: abdbTimeout,
	});
	const {els, get, readable} = page;
	assert.match(
		els.audiobookdbKeyState.textContent,
		/Paste an API key from audiobookdb\.org with shelves:read and shelves:write grants/,
	);
	assert.equal(els.audiobookdbKeyRemove.style.display, 'none');

	// without a key, Compare only finds your books, and asks nothing of your account
	await els.audiobookdbCompareBtn.listeners.click[0]();
	await idle();
	assert.equal(els.importPreviewTitle.textContent, 'Compare with AudiobookDB');
	assert.deepEqual(sheet(els), {open: true, catalog: 'audiobookdb', step: 'review'});
	let html = readable(els.importPreviewBody.innerHTML);
	assert.match(html, /^<p>2 books in this catalog, 2 of them on AudiobookDB \(took 0:00\)<\/p>/);
	assert.match(html, /Save your AudiobookDB API key in its card to compare your shelves too/);
	assert.match(
		html,
		/<input type="checkbox" data-pick="ids" checked=""> Save the AudiobookDB ids and covers found for 2 books, 3 series and people/,
	);
	assert.ok(
		abdb.sent.every(s => s.method === 'GET' && s.key === null),
		'no key, and nothing sent',
	);
	assert.ok(!abdb.sent.some(s => s.path.startsWith('users/') || s.path === 'auth/session'));
	els.importCancel.listeners.click[0]();

	// Browsers that saved an API key before the API change can add a username without pasting the key again.
	storage.set('audiobook-catalog-audiobookdb-key', 'abdb-key-1');
	els.audiobookdbUsername.value = ' reader ';
	els.audiobookdbKeySave.listeners.click[0]();
	assert.equal(storage.get('audiobook-catalog-audiobookdb-key'), 'abdb-key-1');
	assert.equal(storage.get('audiobook-catalog-audiobookdb-username'), 'reader');
	assert.equal(els.audiobookdbKey.value, '', 'the key is not left in the page');
	assert.match(els.audiobookdbKeyState.textContent, /saved in this browser only/);

	// with it: your Read shelf beside the catalog, and your books to put there
	abdb.sent.length = 0;
	await els.audiobookdbCompareBtn.listeners.click[0]();
	await idle();
	html = readable(els.importPreviewBody.innerHTML);
	assert.match(
		html,
		/^<p>2 books in this catalog, 2 of them on AudiobookDB, 2 books on your AudiobookDB Listened shelf \(took 0:00\)<\/p>/,
	);
	assert.match(
		html,
		/New from AudiobookDB \(1\)<\/h4><ul class="cmpRows"><li><label class="cmpPick"><input type="checkbox" data-pick="take:0" checked=""> Tidewater — Ann Vale {2}\[Gull Isle #1\]/,
	);
	assert.match(
		html,
		/Not on your AudiobookDB Listened shelf \(1\)<\/h4>.*<input type="checkbox" data-pick="add:0"> Lantern Hours — R\. T\. Hale<\/label>/,
	);
	assert.match(
		html,
		/On another AudiobookDB shelf, left alone \(1\)<\/h4>.*Brine Tide — Ann Vale {2}\[Gull Isle #2\]: Currently Listening/,
	);
	assert.match(
		html,
		/Not added, as AudiobookDB has several releases of them and none is yours: 1\..*The Paper Fen — Ann Vale/,
	);
	assert.match(html, /Save the AudiobookDB ids and covers found for 2 books, 5 series and people/);
	assert.equal(els.importConfirm.textContent, 'Apply 2 changes');
	assert.ok(!abdb.sent.some(s => s.method === 'POST'), 'comparing sends nothing');
	// the key went only where it is needed
	assert.deepEqual([...new Set(abdb.sent.filter(s => s.key).map(s => s.path))], ['users/username/reader/shelves']);
	assert.ok(abdb.sent.filter(s => s.key).every(s => s.key === 'abdb-key-1'));
	assert.ok(asked.every(a => a.headers['X-Server-Key'] === 'right-key'));
	assert.ok(
		asked.every(a => !a.headers['X-Catalog-Key'] || /\/audiobookdb\/users\//.test(a.url)),
		'the page sends the key only there too',
	);

	const add = els.importPreviewBody.querySelector('input[data-pick="add:0"]')!;
	add.checked = true;
	add.dispatch('change');
	assert.equal(els.importConfirm.textContent, 'Apply 3 changes');
	await els.importConfirm.listeners.click[0]();
	await idle();
	assert.deepEqual(get('CATALOG.books.map(b => b.title)'), ['Lantern Hours', 'Brine Tide', 'Tidewater']);
	const saved = await kept(storage);
	assert.deepEqual(
		saved.books.map((b: any) => [b.t, b.ext, b.e.map((e: any) => e.ext)]),
		[
			[
				'Lantern Hours',
				{audiobookdb: 'LntrnHours01'},
				[{'audible.com': 'B0LANTERN1', audiobookdb: 'RlsLntrnHrs1'}],
			],
			['Brine Tide', {audiobookdb: 'BrineTide001'}, [{'audible.com': 'B0BRINETD1', audiobookdb: 'RlsBrineUS01'}]],
			['Tidewater', {audiobookdb: 'Tidewater001'}, [{'audible.com': 'B0TIDEWAT1', audiobookdb: 'RlsTidewatr1'}]],
		],
	);
	// the covers: Lantern Hours' book's (its release has none), Tidewater's release's; Brine Tide has none
	assert.deepEqual(
		saved.books.map((b: any) => b.e.map((e: any) => e.img)),
		[
			[`https://cdn.audiobookdb.org/${'a1'.repeat(32)}/large.jpg`],
			[undefined],
			[`https://cdn.audiobookdb.org/${'d2'.repeat(32)}/large.jpg`],
		],
	);
	assert.deepEqual(saved.authors['R. T. Hale'].ext, {audiobookdb: 'PrsnHale0001'});
	assert.deepEqual(saved.authors['Ann Vale'].ext, {audiobookdb: 'PrsnVale0001'});
	assert.deepEqual(saved.seriesInfo['Gull Isle'].ext, {audiobookdb: 'SrsGullIsle1'});
	assert.deepEqual(saved.narrators['Dana Fenwick'].ext, {audiobookdb: 'PrsnFnwk0001'});
	assert.deepEqual(saved.publishers['Gullwing Audio'].ext, {audiobookdb: 'PblshrGullw1'});
	assert.deepEqual(
		abdb.sent.filter(s => s.method === 'POST').map(s => [s.path, s.key]),
		[['users/username/reader/shelves/listened/books', 'abdb-key-1']],
	);
	assert.deepEqual(
		state.shelves[2].books.map((b: any) => b.id),
		['Tidewater001', 'PaperFen0001', 'LntrnHours01'],
	);
	assert.ok(leaving.prevented, 'leaving while it sends is asked about');
	assert.match(els.importPreviewBody.innerHTML, /put 1 book\(s\) on your AudiobookDB Listened shelf/);
	assert.match(
		els.ioStatus.textContent,
		/^Added 1 book, saved AudiobookDB ids and covers found for 2 books and 5 series and people; AudiobookDB updated\./,
	);
	assert.ok(
		![...storage.entries()].some(
			([k, v]: [string, string]) => k !== 'audiobook-catalog-audiobookdb-key' && v.includes('abdb-key-1'),
		),
		'the key is in no backup or record',
	);

	// comparing again: nothing left to send, nothing left to take
	await els.audiobookdbCompareBtn.listeners.click[0]();
	await idle();
	html = readable(els.importPreviewBody.innerHTML);
	assert.doesNotMatch(html, /Not on your AudiobookDB Listened shelf|New from AudiobookDB|Save the AudiobookDB ids/);
});
test("the Edit series page compares a series' or an author's books with AudiobookDB through the proxy", async () => {
	const mine = [
		{t: 'Lantern Hours', a: ['R. T. Hale'], e: [{ext: {'audible.com': 'B0LANTERN1'}}]},
		{t: 'Brine Tide', a: ['Ann Vale'], s: 'Gull Isle', sn: '2', e: [{ext: {'audible.com': 'B0BRINETD1'}}]},
	];
	const {abdb, proxy} = audiobookdbBehindProxy();
	const storage = new Map<string, string>([
		SERVER_SAVED,
		['audiobook-catalog-audiobookdb-key', 'abdb-key-1'],
		['audiobook-catalog-audiobookdb-username', 'reader'],
	]);
	const options = {files: {'books.json': JSON.stringify(mine)}, proxy, storage, setTimeout: abdbTimeout};
	const {els, get} = await bootAsked('#series=Gull+Isle', options);
	assert.match(els.catalogNotes.textContent, /AudiobookDB: \d+ books? read\./);
	assert.match(
		els['book-0'].innerHTML,
		/<a href="https:\/\/audiobookdb\.org\/[^"]+" target="_blank" rel="noopener" class="editOut"><span class="catIcon cat-audiobookdb[^"]*"[^>]*>(?:<img [^>]*>)?<\/span>AudiobookDB ↗<\/a>/,
	);
	assert.match(els.editBooks.innerHTML, /Add Tidewater — Ann Vale/);
	// a book only listed in the series there is a card too, read from AudiobookDB only once ticked
	assert.match(els['missing-0'].textContent, /^Not in your catalog Add 3\. Gull Song/);
	assert.match(els['missing-0'].innerHTML, /href="https:\/\/audiobookdb\.org\/[^"]*GullSong0001"/);
	assert.ok(!abdb.sent.some(s => s.path.startsWith('books/GullSong0001')), 'not read before it is ticked');
	// the ids it found for a book not on your shelves there: the book's with the book, the edition's on its card,
	// whose summary says there is something to review
	assert.match(els['book-0-take-0-ids'].textContent, /^AudiobookDB: Ids: AudiobookDB BrineTide001Take$/);
	assert.match(
		els['book-0-ed-0'].innerHTML,
		/<summary>.*<span class="editPill review"[^>]*>.*to review<\/span><\/summary>/,
	);
	assert.match(els['book-0-ed-0-take-0-ids'].textContent, /^AudiobookDB: .*RlsBrineUS01/);
	await els['book-0-take-0-ids-do'].listeners.click[0]();
	assert.ok(!get("DRAFTS[0].book.editions[0].idOn('audiobookdb')"), 'the book alone');
	await els['book-0-ed-0-take-0-ids-do'].listeners.click[0]();
	assert.doesNotMatch(els['book-0'].innerHTML, /editTake|to review/, 'nothing more to take');
	assert.equal(get("DRAFTS[0].book.idOn('audiobookdb')"), 'BrineTide001');
	assert.equal(get("DRAFTS[0].book.editions[0].idOn('audiobookdb')"), 'RlsBrineUS01');
	assert.doesNotMatch(els.editBooks.innerHTML, /Paper Fen|Lantern Hours/);
	assert.deepEqual(
		abdb.sent.filter(s => s.path.startsWith('series/SrsGullIsle1')).map(s => s.path),
		['series/SrsGullIsle1?include=books'],
	);
	assert.ok(!abdb.sent.some(s => s.path === 'books/BrineTide001'), 'the ASIN lookup already included the book');
	assert.ok(
		!abdb.sent.some(s => s.path === 'audiobooks/external/audible/B0LANTERN1'),
		"only the series' books are looked up",
	);
	assert.ok(!abdb.sent.some(s => s.method === 'POST'), 'nothing is sent');
	assert.equal(get('CATALOG.books.length'), 2, 'comparing changes nothing');
	els['missing-0-add'].checked = true;
	els['missing-0-add'].listeners.change[0]({target: els['missing-0-add']});
	await idle();
	assert.ok(abdb.sent.some(s => s.path.startsWith('books/GullSong0001')));
	assert.match(els['missing-0'].textContent, /^Not in your catalog Add 3\. Gull Song by Ann Vale/);
	// read, its whole form is shown to change before it is added
	const at = get("DRAFTS.findIndex(d => d.added && d.added.kind === 'missing')");
	assert.ok(els['missing-0'].querySelector(`#book-${at}`));
	assert.equal(els[`b${at}_t`].value, 'Gull Song');
	els[`b${at}_g`].value = 'Fantasy';
	els[`b${at}_g`].listeners.change[0]();
	assert.ok(await saveEdit({els}));
	const saved = await kept(storage);
	assert.deepEqual(saved.books.find((b: any) => b.t === 'Gull Song').g, ['Fantasy'], 'as changed on the page');
	assert.deepEqual(
		saved.books.map((b: any) => [b.t, b.s, b.sn, b.ext, (b.e || []).map((e: any) => e.ext)]),
		[
			['Lantern Hours', undefined, undefined, undefined, [{'audible.com': 'B0LANTERN1'}]],
			[
				'Brine Tide',
				'Gull Isle',
				'2',
				{audiobookdb: 'BrineTide001'},
				[{'audible.com': 'B0BRINETD1', audiobookdb: 'RlsBrineUS01'}],
			],
			['Gull Song', 'Gull Isle', '3', {audiobookdb: 'GullSong0001'}, [{audiobookdb: 'RlsGullSng01'}]],
		],
		'the missing book ticked is added as AudiobookDB has it',
	);

	// an author's books: only theirs are looked up
	const byHale = await bootAsked('#author=R.+T.+Hale', {...options, files: null});
	assert.deepEqual(byHale.get('DRAFTS.map(d => d.book.title)'), ['Lantern Hours']);
	assert.match(byHale.els['book-0'].innerHTML, /AudiobookDB ↗/);
	assert.doesNotMatch(byHale.els.editBooks.innerHTML, /Tidewater|Brine Tide/);
});
test('Edit keeps manual changes when taking a proposal and pauses obsolete matches until corrected', async () => {
	const {proxy} = audiobookdbBehindProxy();
	const storage = new Map<string, string>([SERVER_SAVED, ['audiobook-catalog-edit-skip', '["audible"]']]);
	const page = await bootAsked('#series=Gull+Isle', {
		files: {
			'books.json': JSON.stringify([
				{
					t: 'Brine Tide',
					a: ['Ann Vale'],
					s: 'Gull Isle',
					sn: '2',
					ext: {goodreads: '100'},
					e: [{ext: {'audible.com': 'B0BRINETD1'}}],
				},
			]),
		},
		storage,
		proxy,
		setTimeout: abdbTimeout,
	});
	const {els, get} = page;
	const oldTake = els['book-0-take-0-ids-do'];
	await typeBookId(els, 'goodreads', '333');
	typeIn(els, 'b0_sn', '2.5');
	typeIn(els, 'b0e0_p', 'Local Audio');
	await typeBookId(els, 'wikidata', 'incorrect');
	oldTake.listeners.click[0]();
	assert.equal(els.b0_ext_goodreads.value, '333');
	assert.equal(els.b0_ext_audiobookdb.value, 'BrineTide001');
	assert.equal(els.b0_ext_wikidata.value, 'incorrect');
	assert.equal(els.b0_ext_wikidata.getAttribute('aria-invalid'), 'true');
	assert.equal(await saveEdit(page), false);
	await typeBookId(els, 'wikidata', 'Q42');
	const editionTake = els['book-0-ed-0-take-0-ids-do'];
	await typeBookId(els, 'audiobookdb', 'Tidewater001');
	assert.match(els['book-0'].textContent, /Ask again for suggestions from AudiobookDB/);
	assert.doesNotMatch(els['book-0'].innerHTML, /BrineTide001|RlsBrineUS01|editTake/);
	editionTake.listeners.click[0]();
	assert.equal(get("DRAFTS[0].book.editions[0].idOn('audiobookdb')"), null);
	await typeBookId(els, 'audiobookdb', 'BrineTide001');
	els['book-0-ed-0-take-0-ids-do'].listeners.click[0]();
	assert.equal(els.b0e0_p.value, 'Local Audio');
	assert.equal(els.b0_sn.value, '2.5');
	assert.match(els.catalogFound.textContent, /Author · Ann Vale · AudiobookDB id PrsnVale0001/);
	assert.match(els.catalogFound.textContent, /Series · Gull Isle · AudiobookDB id SrsGullIsle1/);
	const author = els.catalogFound
		.querySelectorAll('.editInfo')
		.find(el => el.textContent.includes('Ann Vale'))!
		.querySelector('input')!;
	author.checked = true;
	author.listeners.change[0]({target: author});
	await els.reviewBtn.listeners.click[0]();
	assert.match(els.reviewList.textContent, /Author · Ann Vale: AudiobookDB id PrsnVale0001/);
	assert.doesNotMatch(els.reviewList.textContent, /SrsGullIsle1/);
	await els.reviewSaveBtn.listeners.click[0]();
	await idle();
	const saved = await kept(storage);
	assert.deepEqual(saved.books[0].ext, {goodreads: '333', audiobookdb: 'BrineTide001', wikidata: 'Q42'});
	assert.equal(saved.authors['Ann Vale'].ext.audiobookdb, 'PrsnVale0001');
	assert.equal(saved.seriesInfo['Gull Isle']?.ext?.audiobookdb, undefined);
});

test('AudiobookDB collections listed at position one stay separate from the first title', async () => {
	const state = audiobookdbState();
	const series = state.series.SrsGullIsle1;
	for (const [id, title] of [
		['BoxSet000001', 'Gull Isle, Books 1–3'],
		['BoxSet000002', 'Gull Isle Box Set'],
	]) {
		series.books.unshift({ordinal: '1', book: {id, title}});
		state.books[id] = {...state.books.Tidewater001, id, title, releases: [{id: 'BoxRelease01'}]};
	}
	const {proxy} = audiobookdbBehindProxy(state);
	const storage = new Map([SERVER_SAVED, ['audiobook-catalog-edit-skip', '["audible"]']]);
	const page = await bootAsked('#series=Gull+Isle', {
		files: {
			'books.json': JSON.stringify([{t: 'Tidewater', a: ['Ann Vale'], s: 'Gull Isle', sn: '1'}]),
			'series-info.json': JSON.stringify({'Gull Isle': {ext: {audiobookdb: 'SrsGullIsle1'}}}),
		},
		storage,
		proxy,
		setTimeout: abdbTimeout,
	});
	assert.match(page.els['book-0'].textContent, /Tidewater001/);
	assert.doesNotMatch(page.els['book-0'].innerHTML, /BoxSet00000/);
	assert.deepEqual(
		page.get("RUN.review.missing.filter(m=>m.title.includes('Gull Isle')).map(m=>[m.title,m.number || ''])"),
		[
			['Gull Isle Box Set', ''],
			['Gull Isle, Books 1–3', '1-3'],
		],
	);
	const add = page.els['missing-1-add'];
	add.checked = true;
	add.listeners.change[0]({target: add});
	await idle();
	assert.ok(await saveEdit(page));
	const saved = await kept(storage);
	assert.deepEqual(
		saved.books.map((b: any) => [b.sn, b.ext?.audiobookdb]),
		[
			['1', undefined],
			['1-3', 'BoxSet000001'],
		],
	);
});

test('a late Hardcover lookup cannot overwrite a correction or report a stale error', async () => {
	const hc = fakeHardcover(hardcoverState());
	const page = await bootEditBook(SALT_ROAD, {
		hardcover: hc.fetch,
		storage: new Map([['audiobook-catalog-hardcover-token', 'tok-123']]),
		setTimeout: (fn: () => unknown, ms: number) => {
			if (ms === 1000) Promise.resolve().then(fn);
			return 0;
		},
	});
	const {els, get} = page;
	for (const slug of ['tidewater', 'no-such-book']) {
		const pending = typeBookId(els, 'hardcover', 'https://hardcover.app/books/' + slug);
		await typeBookId(els, 'hardcover', '81');
		await pending;
		assert.equal(get("DRAFTS[0].book.idOn('hardcover')"), '81');
		assert.equal(els['book-0-error'].textContent, '');
		assert.doesNotMatch(els.ioStatus.textContent, /Found on Hardcover/);
	}
});

test('the Edit series page offers AudiobookDB ids for existing books without ASINs', async () => {
	const mine = [
		{t: 'Rising Tide', a: ['Ann Vale'], s: 'Gull Isle', sn: '1'},
		{t: 'The Gull Song', a: ['Ann Vale'], s: 'Gull Isle', e: [{t: 'GULL SONG'}]},
	];
	const state = audiobookdbState();
	// The same book is listed in this series even though its details give another series first.
	state.books.Tidewater001.series.unshift({ordinal: '2', series: {id: 'TideCycle001', title: 'Tide Cycle'}});
	const {proxy, abdb} = audiobookdbBehindProxy(state);
	const storage = new Map<string, string>([SERVER_SAVED, ['audiobook-catalog-edit-skip', '["audible"]']]);
	const files = {
		'books.json': JSON.stringify(mine),
		'series-info.json': JSON.stringify({'Gull Isle': {ext: {audiobookdb: 'SrsGullIsle1'}}}),
	};
	const {els, get} = await bootAsked('#series=Gull+Isle', {files, proxy, storage, setTimeout: abdbTimeout});
	assert.match(els['book-0'].textContent, /Ids: AudiobookDB Tidewater001/);
	assert.match(els['book-1'].textContent, /Ids: AudiobookDB GullSong0001/);
	assert.match(els['missing-0'].textContent, /^Not in your catalog Add 2\. Brine Tide/);
	assert.ok(!els['missing-1']);
	assert.ok(!abdb.sent.some(s => s.path.startsWith('books/BrineTide001')), 'unmatched books are read on demand');
	assert.ok(!abdb.sent.some(s => s.path.startsWith('users/')), 'matching listings needs no key');
	assert.equal(get("DRAFTS[0].book.idOn('audiobookdb')"), null);

	storage.set('audiobook-catalog-audiobookdb-key', 'abdb-key-1');
	storage.set('audiobook-catalog-audiobookdb-username', 'reader');
	const signedIn = await bootAsked('#series=Gull+Isle', {files, proxy, storage, setTimeout: abdbTimeout});
	assert.match(signedIn.els['book-0'].textContent, /Ids: AudiobookDB Tidewater001/);
	assert.doesNotMatch(signedIn.els.editBooks.innerHTML, /Add Tidewater/);
	await signedIn.els['book-0-take-0-0-do'].listeners.click[0]();
	assert.ok(await saveEdit(signedIn));
	assert.deepEqual(
		(await kept(storage)).books.map((b: any) => [b.t, b.ext?.audiobookdb]),
		[
			['Rising Tide', 'Tidewater001'],
			['The Gull Song', undefined],
		],
	);
});
test('the Edit series page offers to put right, with Take, an edition Hardcover has as a print book or an ebook', async () => {
	const mine = [
		{
			t: 'Brine Songs',
			a: ['Ann Vale'],
			s: 'Brine Cycle',
			sn: '1',
			ext: {hardcover: '81'},
			e: [{ext: {hardcover: '811'}, isbn: '9780000000002', p: ['Kestrel Row'], n: ['Hollis Marr']}],
		},
		{
			t: 'Lantern Hours',
			a: ['Ann Vale'],
			s: 'Brine Cycle',
			sn: '2',
			ext: {hardcover: '80'},
			e: [{ext: {'amazon.com': 'B0LANTERNK'}}],
		},
	];
	const state = hardcoverState();
	state.editions[811].publisher = {name: 'Kestrel Row'};
	state.editions[812] = {
		id: 812,
		book_id: 81,
		asin: 'B0BRINEAUD',
		audio_seconds: 30000,
		reading_format_id: 2,
		contributions: [{contribution: 'Narrator', author: {name: 'Hollis Marr'}}],
	};
	state.editions[821] = {id: 821, book_id: 80, asin: 'B0LANTERNK', reading_format_id: 4, contributions: []};
	const storage = new Map<string, string>([['audiobook-catalog-hardcover-token', 'tok-123']]);
	const {els, get} = await bootAsked('#series=Brine+Cycle', {
		files: {'books.json': JSON.stringify(mine)},
		hardcover: fakeHardcover(state).fetch,
		storage,
		setTimeout: (fn: () => unknown, ms: number) => {
			if (ms === 1000) Promise.resolve().then(fn);
			return 0;
		},
	});
	const brine = get('DRAFTS[0].book.editions[0].id');
	const card = els['book-0-ed-0'];
	assert.match(card.textContent, /Maybe not an audiobook: Hardcover edition 811 is a print book on Hardcover/);
	assert.match(
		els[`book-0-fix-0-${brine}-out`].textContent,
		/^Hardcover: that edition's Hardcover id 811, ISBN 9780000000002, publisher Kestrel Row taken outTake$/,
	);
	assert.match(
		els[`book-0-fix-0-${brine}-in`].textContent,
		/^Hardcover: that edition's Hardcover id 811, ISBN 9780000000002, publisher Kestrel Row taken out, and the audiobook edition's amazon\.com id, Hardcover id, length put in Hardcover ↗Take$/,
	);
	const lantern = get('DRAFTS[1].book.editions[0].id');
	assert.match(
		els[`book-1-fix-0-${lantern}-out`].textContent,
		/^Hardcover: that edition's ASIN B0LANTERNK taken out, and with them the edition, as nothing else is left/,
	);
	assert.deepEqual(JSON.parse(JSON.stringify(get('DRAFTS[0].book.editions'))), [
		{
			ext: {hardcover: '811'},
			isbn: '9780000000002',
			n: ['Hollis Marr'],
			p: ['Kestrel Row'],
		},
	]);
	els[`book-0-fix-0-${brine}-in-do`].listeners.click[0]();
	els[`book-1-fix-0-${lantern}-out-do`].listeners.click[0]();
	await idle();
	assert.ok(!els[`book-0-fix-0-${brine}-in`], 'taken, it is offered no more');
	assert.doesNotMatch(els['book-0'].innerHTML + els['book-1'].innerHTML, /editNotAudio/);
	assert.equal(els.changeCount.textContent, '2 changes');
	await els.reviewBtn.listeners.click[0]();
	await idle();
	await els.reviewSaveBtn.listeners.click[0]();
	await idle();
	const books = (await kept(storage)).books;
	assert.deepEqual(books.find((b: any) => b.t === 'Brine Songs').e, [
		{ext: {'amazon.com': 'B0BRINEAUD', hardcover: '812'}, n: ['Hollis Marr'], len: 500},
	]);
	assert.equal(books.find((b: any) => b.t === 'Lantern Hours').e, undefined);
});
test("the Edit series page shows on an edition's card what the catalogs say of it, and offers their other editions apart", async () => {
	// an ASIN Audible doesn't sell, on a book whose one edition there is another
	const mine = [
		{t: 'The Lantern Keeper', a: ['Ann Vale'], s: 'Gull Isle', sn: '2', e: [{ext: {'audible.com': 'B0WRONGST3'}}]},
		{t: 'Brine Tide', a: ['Ann Vale'], s: 'Gull Isle', sn: '4', e: [{ext: {'audible.com': 'B0BRINETD4'}}]},
	];
	const behind = fakeProxyCatalogs();
	const proxy = async (url: string, init: any = {}) =>
		handleServer(new Request(url, {headers: {...init.headers, Origin: 'https://example.github.io'}}), SERVER_ENV, {
			fetch: async upstream => {
				const u = new URL(String(upstream.url || upstream));
				const site = u.hostname.replace(/^api\./, '');
				const res = await behind.route(`audible/${site}${u.pathname.replace(/^\/1\.0/, '')}${u.search}`);
				return new Response(JSON.stringify(await res.json()), {status: res.status});
			},
		});
	const {els, get} = await bootAsked('#series=Gull+Isle', {
		files: {'books.json': JSON.stringify(mine)},
		proxy,
		storage: new Map<string, string>([SERVER_SAVED, ['audiobook-catalog-edit-skip', '["audiobookdb"]']]),
		setTimeout: (fn: () => unknown, ms: number) => {
			if (ms === 250) Promise.resolve().then(fn);
			return 0;
		},
	});
	const card = els['book-0-ed-0'];
	assert.match(card.innerHTML, /<span class="editPill notAudio"[^>]*>not audio\?<\/span><\/summary>/);
	assert.match(card.textContent, /Maybe not an audiobook: ASIN B0WRONGST3 is not sold on audible\.com/);
	assert.doesNotMatch(els['book-0'].innerHTML.replace(card.innerHTML, ''), /editNotAudio/, 'only on its card');
	// Audible's edition isn't yours: offered as another edition, added only when asked
	const added = els['book-0'].querySelector('.editNewEdition')!;
	assert.match(added.textContent, /^Audible has another edition: .*B0LANTERN2.*Add$/);
	assert.equal(get('DRAFTS[0].book.editions.length'), 1);
	added.querySelector('button')!.listeners.click[0]();
	assert.deepEqual(get("DRAFTS[0].book.editions.map(ed => ed.ids('asin'))"), [['B0WRONGST3'], ['B0LANTERN2']]);
	assert.equal(els['book-0'].querySelector('.editNewEdition'), null, 'offered no more');
});
test('Ask again uses the current series name, external ID and book number', async () => {
	const behind = fakeProxyCatalogs();
	const {els, get, ctx} = await bootAsked('#series=Local+Series', {
		files: {
			'books.json': JSON.stringify([
				{t: 'The Lantern Keeper', a: ['Ann Vale'], s: 'Local Series', sn: '8', e: [{p: 'Gullwing Audio'}]},
			]),
		},
		proxy: (url: string) => behind.route(url.replace('https://catalog-proxy.example.workers.dev/proxy/', '')),
		storage: new Map([SERVER_SAVED, ['audiobook-catalog-edit-skip', '["audiobookdb"]']]),
		setTimeout: (fn: () => unknown, ms: number) => {
			if (ms === 250) Promise.resolve().then(fn);
			return 0;
		},
	});
	assert.match(els.catalogNotes.textContent, /Audible: couldn't compare/);
	els.sf_name.value = 'Gull Isle';
	els.sf_ext_audible.value = 'https://www.audible.com/series/Gull-Isle/B0SERIES02';
	typeIn(els, 'b0_sn', '2');
	els.askBtn.listeners.click[0]();
	await ctx.ASKING;
	assert.equal(get('RUN.part.name'), 'Gull Isle');
	assert.match(els['book-0-ed-0'].textContent, /Audible: Narrators: .*Take/);
	assert.equal(get('CATALOG.books[0].series'), 'Local Series');
	assert.equal(get('CATALOG.books[0].number'), '8');
	assert.equal(get("CATALOG.nameIds.series.has('Gull Isle')"), false);
});
test("the Edit series page takes from Audible a book's edition when asked, and keeps the series' id found when ticked", async () => {
	const mine = [
		{t: 'The Lantern Keeper', a: ['Ann Vale'], s: 'Gull Isle', sn: '2', e: [{ext: {'audible.com': 'B0LANTERN2'}}]},
		{t: 'Brine Tide', a: ['Ann Vale'], s: 'Gull Isle', sn: '4', e: [{p: 'Gullwing Audio'}]},
	];
	// the real Worker in front of Audible's catalog
	const behind = fakeProxyCatalogs();
	const audible = async (url: string) => {
		const u = new URL(url);
		const site = u.hostname.replace(/^api\./, '');
		return behind.route(`audible/${site}${u.pathname.replace(/^\/1\.0/, '')}${u.search}`);
	};
	const proxy = async (url: string, init: any = {}) =>
		handleServer(new Request(url, {headers: {...init.headers, Origin: 'https://example.github.io'}}), SERVER_ENV, {
			fetch: async upstream => {
				const res = await audible(String(upstream.url || upstream));
				return new Response(JSON.stringify(await res.json()), {status: res.status});
			},
		});
	// AudiobookDB, which needs only the server too, is left out of this run
	const storage = new Map<string, string>([SERVER_SAVED, ['audiobook-catalog-edit-skip', '["audiobookdb"]']]);
	const {els, get} = await bootAsked('#series=Gull+Isle', {
		files: {'books.json': JSON.stringify(mine)},
		proxy,
		storage,
		setTimeout: (fn: () => unknown, ms: number) => {
			if (ms === 250) Promise.resolve().then(fn);
			return 0;
		},
	});
	assert.match(
		els.catalogPicks.innerHTML,
		/id="catalog-audible" checked=""> <span class="catIcon cat-audible[^"]*"[^>]*>(?:<img [^>]*>)?<\/span><span class="askName">Audible<\/span>/,
	);
	assert.match(
		els.catalogPicks.innerHTML,
		/id="catalog-audiobookdb"> <span class="catIcon cat-audiobookdb[^"]*"[^>]*>(?:<img [^>]*>)?<\/span><span class="askName">AudiobookDB<\/span>/,
	);
	// the series' books not in the catalog, as cards: Audible's answer has what adding one takes
	assert.deepEqual(
		[0, 1].map(n => els[`missing-${n}`].textContent.match(/^Not in your catalog Add ([^↗]*?)Audible ↗/)![1]),
		['1. Salt Road', '3. Gull Song'],
	);
	// among yours, in series order
	assert.deepEqual(
		[...els.editBooks.innerHTML.matchAll(/id="((?:book|missing|fresh)-\d+)"/g)].map(m => m[1]),
		['missing-0', 'book-0', 'missing-1', 'book-1'],
	);
	assert.ok(behind.sent.every(r => r.startsWith('audible/audible.com/catalog/')));
	const products = behind.sent.flatMap(
		route => new URL(route, 'https://proxy.example/').searchParams.get('asins')?.split(',') ?? [],
	);
	assert.equal(products.filter(asin => asin === 'B0LANTERN2').length, 1, 'both lookups reuse the Audible product');
	assert.match(els.sf_fill.textContent, /Its id on audible\.com: B0SERIES02/);
	assert.equal(get('CATALOG.books.length'), 2, 'comparing changes nothing');

	// each book's edition there, to take with what it fills in
	assert.match(els['book-0-ed-0'].innerHTML, /to review<\/span><\/summary>/);
	assert.match(els['book-0-ed-0'].textContent, /Audible: Narrators: .*ISBN: .*Take/);
	assert.match(els['book-1-ed-0'].textContent, /Audible: /);
	const take = (n: number) => els['book-' + n].querySelector('.editTake button')!;
	take(0).listeners.click[0]();
	take(1).listeners.click[0]();
	assert.doesNotMatch(els['book-0'].innerHTML, /editTake/, 'taken');
	// the series' Audible id and count, kept when ticked
	assert.match(els.catalogFound.textContent, /Series · Gull Isle · audible.com id B0SERIES02, 4 books released/);
	els['info-0-0'].checked = true;
	els['info-0-0'].listeners.change[0]({target: els['info-0-0']});
	const sent = behind.sent.length;
	els['missing-1-add'].checked = true;
	els['missing-1-add'].listeners.change[0]({target: els['missing-1-add']});
	await idle();
	assert.equal(behind.sent.length, sent, 'nothing more is read');
	assert.ok(await saveEdit({els}));
	const saved = await kept(storage);
	assert.deepEqual(
		saved.books.map((b: any) => [b.t, b.e.map((e: any) => [e.ext, e.n, e.len])]),
		[
			['The Lantern Keeper', [[{'audible.com': 'B0LANTERN2'}, ['Hollis Marr', 'Dana Fenwick'], 612]]],
			['Brine Tide', [[{'audible.com': 'B0BRINETD4'}, ['Dana Fenwick'], 480]]],
			['Gull Song', [[{'audible.com': 'B0GULLSNG3'}, undefined, undefined]]],
		],
	);
	assert.deepEqual(
		[saved.seriesInfo['Gull Isle'].ext, saved.seriesInfo['Gull Isle'].total],
		[{'audible.com': 'B0SERIES02'}, 4],
	);
	assert.match(els.ioStatus.textContent, /Saved 2 books, added 1 book, kept ids found for 1 series or person\./);

	// an edition you keep out of imports is listed behind a link, and offers nothing
	const out = await bootAsked('#series=Gull+Isle', {
		files: {'books.json': JSON.stringify(mine), 'excluded.txt': 'Edition B0BRINETD4\n'},
		proxy,
		storage: new Map<string, string>([SERVER_SAVED, ['audiobook-catalog-edit-skip', '["audiobookdb"]']]),
		setTimeout: (fn: () => unknown, ms: number) => {
			if (ms === 250) Promise.resolve().then(fn);
			return 0;
		},
	});
	const brine = out.els['book-1'];
	assert.match(
		brine.innerHTML,
		/<details class="editExcluded"><summary>1 excluded edition<\/summary>.*<li>[^<]*audible\.com B0BRINETD4[^<]*\(Audible\) <a href="https:\/\/www\.audible\.com\/pd\/B0BRINETD4"/,
	);
	assert.equal(
		brine.querySelectorAll('.editChip').length + brine.querySelectorAll('.editTake').length,
		0,
		'nothing of it is offered',
	);
	assert.match(out.els['book-0'].textContent, /Audible: Narrators: /, 'the other books are as before');
});
test("the Edit series page shows every catalog's value beside a book's field, and takes only those picked", async () => {
	const mine = [
		{t: 'Brine Tide', a: ['Ann Vale'], s: 'Gull Isle', sn: '4', e: [{ext: {'amazon.com': 'B0BRINETD1'}}]},
	];
	// Brine Tide on your AudiobookDB Read shelf (Listened), not Currently Listening
	const state = audiobookdbState();
	state.shelves[2].books.push(...state.shelves[1].books.splice(0));
	const abdb = fakeAudiobookdb(state);
	// the real Worker in front of AudiobookDB and of Audible's catalog
	const behind = fakeProxyCatalogs();
	const proxy = async (url: string, init: any = {}) =>
		handleServer(
			new Request(url, {
				method: init.method,
				body: init.body,
				headers: {...init.headers, Origin: 'https://example.github.io'},
			}),
			SERVER_ENV,
			{
				fetch: async (upstream: Request) => {
					const u = new URL(String(upstream.url || upstream));
					if (!/audible\./.test(u.hostname)) return abdb.fetch(upstream);
					const site = u.hostname.replace(/^api\./, '');
					const res = await behind.route(`audible/${site}${u.pathname.replace(/^\/1\.0/, '')}${u.search}`);
					return new Response(JSON.stringify(await res.json()), {status: res.status});
				},
			},
		);
	const storage = new Map<string, string>([
		SERVER_SAVED,
		['audiobook-catalog-audiobookdb-key', 'abdb-key-1'],
		['audiobook-catalog-audiobookdb-username', 'reader'],
	]);
	const {els, get} = await bootAsked('#series=Gull+Isle', {
		files: {
			'books.json': JSON.stringify(mine),
			'series-info.json': JSON.stringify({'Gull Isle': {ext: {'audible.com': 'B0SERIES02'}}}),
		},
		proxy,
		storage,
		setTimeout: (fn: () => unknown, ms: number) => {
			if (ms === 250 || ms === 500) Promise.resolve().then(fn);
			return 0;
		},
	});
	assert.match(
		els.catalogPicks.innerHTML,
		/id="catalog-hardcover" disabled=""> <span class="catIcon cat-hardcover[^"]*"[^>]*>(?:<img [^>]*>)?<\/span><span class="askName">Hardcover<\/span><span class="editWhy"> \(needs your Hardcover API token/,
	);
	// a field's values under it, each once with the catalogs that have it, and Use
	const chips = (id: any) =>
		[...els[id].closest('.editField')!.querySelectorAll('.editChip')].map(c => c.textContent.replace(/ Use$/, ''));
	assert.match(els['b0e0_d-pick-0'].textContent, / Use$/);
	assert.deepEqual(chips('b0e0_d'), ['AudiobookDB 2020-02-02', 'Audible 2023-09-12']);
	assert.deepEqual(chips('b0e0_len'), ['AudiobookDB, Audible 8h']);
	assert.deepEqual(chips('b0_sn'), ['AudiobookDB 2']);
	// a chip names its catalogs by their icons
	assert.match(
		els['b0_sn-pick-0'].innerHTML,
		/^<span class="editChipFrom"><span class="catIcon cat-audiobookdb favicon"/,
	);
	// an edition's description is a short name for it: one line
	assert.match(els['book-0'].innerHTML, /<input id="b0e0_desc" data-key="desc" placeholder="e\.g\. UK edition">/);
	// the id fields' placeholders are short enough for the cards' narrow columns, the rest in their tooltips
	assert.equal(els.b0e0_more.getAttribute('placeholder'), 'address, or id + catalog');
	assert.match(els.b0e0_more.getAttribute('title')!, /^the edition's address, or its id with its catalog/);
	assert.equal(els.b0_ext_goodreads.getAttribute('placeholder'), 'id or address');
	assert.equal(els.b0_ext_goodreads.getAttribute('title'), 'id, or its address on goodreads.com');
	assert.match(els.editBooks.innerHTML, /Add Tidewater — Ann Vale/);
	// AudiobookDB's book to take brings the ids it found: they aren't offered apart too
	assert.equal(
		els['book-0'].querySelectorAll('.editTake').filter(x => /^AudiobookDB/.test(x.textContent)).length,
		2,
		"the book's and the edition's",
	);
	assert.ok(!els['book-0-take-0-ids'] && !els['book-0-ed-0-take-0-ids'], 'AudiobookDB id found once');
	// an amazon.com ASIN is that site's alone: it isn't asked of audible.com, so isn't said not to be sold there
	assert.doesNotMatch(els['book-0'].textContent, /Maybe not an audiobook/);
	assert.equal(els.changeCount.textContent, 'No changes yet', 'nothing is picked at first');

	// a value picked fills the field in, and can be typed over
	els['b0e0_d-pick-1'].listeners.click[0]();
	assert.equal(els.b0e0_d.value, '2023-09-12');
	assert.match(els['b0e0_d-pick-1'].textContent, / In use$/, 'the value the field holds says so');
	els['b0e0_n-pick-0'].listeners.click[0]();
	els['b0_sn-pick-0'].listeners.click[0]();
	els.b0_sn.value = '4'; // changed back: the number stays
	els.b0_sn.listeners.change[0]();
	els['fresh-0-add'].checked = true;
	els['fresh-0-add'].listeners.change[0]({target: els['fresh-0-add']});
	assert.equal(els.changeCount.textContent, '2 changes', "the edition's, and the new book");
	assert.ok(await saveEdit({els}));
	const saved = await kept(storage);
	assert.deepEqual(
		saved.books.map((b: any) => [b.t, b.sn, b.e.map((e: any) => [e.ext, e.n, e.d, e.p, e.len])]),
		[
			['Brine Tide', '4', [[{'amazon.com': 'B0BRINETD1'}, ['Dana Fenwick'], '2023-09-12', undefined, undefined]]],
			[
				'Tidewater',
				'1',
				[
					[
						{'audible.com': 'B0TIDEWAT1', audiobookdb: 'RlsTidewatr1'},
						['Dana Fenwick'],
						'2020-02-02',
						['Gullwing Audio'],
						570,
					],
				],
			],
		],
	);
	assert.equal(saved.authors['Ann Vale'], undefined, "AudiobookDB's ids found weren't picked");
	assert.ok(!abdb.sent.some(s => s.method === 'POST'), 'nothing is sent');
	assert.equal(get('CATALOG.books.length'), 2);
	assert.match(els.ioStatus.textContent, /^Saved 1 book, added 1 book\./);
});
test('AudiobookDB needs the proxy, says when the proxy is out of date, and says when it refuses the key', async () => {
	const mine = [{t: 'Lantern Hours', a: ['R. T. Hale'], e: [{ext: {'audible.com': 'B0LANTERN1'}}]}];
	const none = await boot({page: 'import.html', files: {'books.json': JSON.stringify(mine)}});
	await none.els.audiobookdbCompareBtn.listeners.click[0]();
	assert.match(
		none.els.ioStatus.textContent,
		/AudiobookDB is asked through your server's catalog proxy: save your server first/,
	);

	const {proxy} = audiobookdbBehindProxy();
	const wrong = await boot({
		page: 'import.html',
		files: {'books.json': JSON.stringify(mine)},
		proxy,
		setTimeout: abdbTimeout,
		storage: new Map<string, string>([
			SERVER_SAVED,
			['audiobook-catalog-audiobookdb-key', 'not-my-key'],
			['audiobook-catalog-audiobookdb-username', 'reader'],
		]),
	});
	await wrong.els.audiobookdbCompareBtn.listeners.click[0]();
	await idle();
	assert.match(wrong.els.importPreviewBody.innerHTML, /Couldn't compare: AudiobookDB refused your API key/);
	assert.equal(wrong.els.importConfirm.style.display, 'none');

	// a proxy deployed before AudiobookDB's shelves: it refuses the key
	const old = async (url: string, init: any = {}) =>
		init.headers['X-Catalog-Key']
			? new Response('{"error":"This path takes no catalog key."}', {status: 400})
			: proxy(url, init);
	const stale = await boot({
		page: 'import.html',
		files: {'books.json': JSON.stringify(mine)},
		proxy: old,
		setTimeout: abdbTimeout,
		storage: new Map<string, string>([
			SERVER_SAVED,
			['audiobook-catalog-audiobookdb-key', 'abdb-key-1'],
			['audiobook-catalog-audiobookdb-username', 'reader'],
		]),
	});
	await stale.els.audiobookdbCompareBtn.listeners.click[0]();
	await idle();
	assert.match(
		stale.els.importPreviewBody.innerHTML,
		/Couldn't compare: your server refused it \(400\): deploy it again \(npm run deploy:server\) to bring it up to date/,
	);
});
test("a book's details link an edition's ASIN to Audible and its Goodreads id to Goodreads; its card leaves editions out", async () => {
	const {run, storage} = await bootBook(SALT_ROAD);
	run(
		"CATALOG.books[0].editions = [{ext: { 'audible.com': 'TESTASIN01', goodreads: '4242' }, p: ['Gull Audio', 'Tern & Finch Press'], len: 642}, {isbn: '9780000000002'}].map(e => Edition.fromJSON(e)); persist()",
	);
	const list = await boot({page: 'library.html', hash: '#view=books', storage});
	// (only its cover's address has its ids)
	assert.doesNotMatch(list.els.results.innerHTML.replace(/<img [^>]*>/g, ''), /TESTASIN01|Gull Audio|9780000000002/);
	const {els, readable} = await bootBook(SALT_ROAD, {storage});
	const html = readable(els.results.innerHTML);
	// a row of the editions' table each
	assert.match(
		html,
		/<tr><th data-label="Edition" scope="row"><b>Edition 1<\/b><\/th><td data-label="Narrated by"><\/td><td data-label="Published by"><a href="publisher\.html#p=Gull\+Audio">Gull Audio<\/a>, <a href="publisher\.html#p=Tern\+%26\+Finch\+Press">Tern &amp; Finch Press<\/a><\/td><td data-label="Released" class="n"><\/td><td data-label="Length" class="n">10 h 42 m<\/td><td data-label="Ids"><span class="edId">audible\.com <a href="https:\/\/www\.audible\.com\/pd\/TESTASIN01" target="_blank" rel="noopener">TESTASIN01<\/a><\/span><span class="edId">Goodreads <a href="https:\/\/www\.goodreads\.com\/book\/show\/4242" target="_blank" rel="noopener">4242<\/a><\/span><\/td><\/tr>/,
	);
	// an edition without either id has no links
	assert.match(
		html,
		/<b>Edition 2<\/b><\/th>(<td [^>]*><\/td>){4}<td data-label="Ids"><span class="edId">ISBN 9780000000002<\/span><\/td><\/tr>/,
	);
	// and the ids are chips under Elsewhere, each with its catalog's mark, linking there
	assert.match(
		html,
		/<section class="elsewhere"><h2 class="sectionHead">Elsewhere<\/h2><div class="cats"><a class="cat" href="https:\/\/www\.audible\.com\/pd\/TESTASIN01" target="_blank" rel="noopener"><span class="catIcon cat-audible" data-mark="Au" style="--cat: #c8650a" aria-hidden="true"><\/span><span><b>audible\.com<\/b> TESTASIN01<\/span><\/a><a class="cat" href="https:\/\/www\.goodreads\.com\/book\/show\/4242" [^>]*><span class="catIcon cat-goodreads" data-mark="Gr" style="--cat: #6b4f2a" aria-hidden="true"><\/span><span><b>Goodreads<\/b> 4242<\/span><\/a><\/div><\/section>/,
	);
	// each site's ASIN links to the book on that site
	const page = await bootBook(SALT_ROAD, {storage});
	page.run(
		"CATALOG.books[0].editions = [{ext: { 'audible.co.uk': 'TESTASIN02', 'amazon.com': 'TESTASIN03' }}].map(e => Edition.fromJSON(e)); persist()",
	);
	await page.ctx.refreshView();
	await idle();
	assert.match(
		page.readable(page.els.results.innerHTML),
		/<b>Edition<\/b><\/th>.*<td data-label="Ids"><span class="edId">audible\.co\.uk <a href="https:\/\/www\.audible\.co\.uk\/pd\/TESTASIN02"[^>]*>TESTASIN02<\/a><\/span><span class="edId">amazon\.com <a href="https:\/\/www\.amazon\.com\/dp\/TESTASIN03"[^>]*>TESTASIN03<\/a><\/span><\/td>/,
	);
});
test("a book's details link the Hardcover book and an edition's Hardcover id to Hardcover, and its Edit page keeps them", async () => {
	const {els, run, storage} = await bootBook(SALT_ROAD);
	run(
		"CATALOG.books[0].external = { hardcover: '808' }; CATALOG.books[0].editions = [{ext: { 'audible.com': 'TESTASIN01', hardcover: '31337' }}].map(e => Edition.fromJSON(e)); persist(); render()",
	);
	// the book's first, then its editions'
	assert.match(
		els.results.innerHTML,
		/<div class="cats"><a class="cat" href="https:\/\/hardcover\.app\/id\/book\/808" target="_blank" rel="noopener"><span class="catIcon cat-hardcover" data-mark="Hc" style="--cat: #4f46b5" aria-hidden="true"><\/span><span><b>Hardcover book<\/b> 808<\/span><\/a><a class="cat" [^>]*>.*?<b>audible\.com<\/b> TESTASIN01<\/span><\/a><a class="cat" href="https:\/\/hardcover\.app\/id\/edition\/31337" target="_blank" rel="noopener">.*?<b>Hardcover<\/b> 31337<\/span><\/a><\/div>/,
	);
	assert.match(
		els.results.innerHTML,
		/<span class="edId">audible\.com <a [^>]*>TESTASIN01<\/a><\/span><span class="edId">Hardcover <a href="https:\/\/hardcover\.app\/id\/edition\/31337" target="_blank" rel="noopener">31337<\/a><\/span>/,
	);
	await idle();
	const list = await boot({page: 'library.html', storage, hash: '#view=books&q=808'});
	assert.equal(cards(list.els.results.innerHTML), 1, 'searchable by its Hardcover book id');
	const edit = await bootEditBook(SALT_ROAD, {storage});
	assert.equal(edit.els.b0_ext_hardcover.value, '808');
	assert.deepEqual(draftEditions(edit.get), [{'ext:audible.com': 'TESTASIN01', 'ext:hardcover': '31337'}]);
	// a Hardcover book id is a number
	await typeBookId(edit.els, 'hardcover', 'abc');
	assert.match(edit.els['book-0-error'].textContent, /Not a book's id or address there: Hardcover: abc/);
	assert.equal(await saveEdit(edit), false);
	// a book's address in an edition's Hardcover field goes on the book
	await typeBookId(edit.els, 'hardcover', '');
	typeIn(edit.els, 'b0e0_ext-hardcover', 'https://hardcover.app/id/book/909');
	assert.equal(await saveEdit(edit), true);
	const saved = (await kept(storage)).books[0];
	assert.deepEqual([saved.ext, saved.e], [{hardcover: '909'}, [{ext: {'audible.com': 'TESTASIN01'}}]]);
});
test("a book's Hardcover field takes the address of a book or edition on Hardcover, and looks up its id", async () => {
	// the page asks Hardcover, with the token saved in this browser
	const hc = fakeHardcover(hardcoverState());
	const setTimeout = (fn: () => unknown, ms: number) => {
		if (ms === 1000) Promise.resolve().then(fn);
		return 0;
	}; // the pause between requests
	const storage = new Map<string, string>();
	const edit = await bootEditBook(SALT_ROAD, {hardcover: hc.fetch, setTimeout, storage});
	const {els, get} = edit;
	await typeBookId(els, 'hardcover', 'https://hardcover.app/books/tidewater');
	assert.match(
		els['book-0-error'].textContent,
		/Couldn't find the Hardcover book: to look it up on Hardcover, save your Hardcover API token/,
	);
	assert.equal(await saveEdit(edit), false);
	assert.equal(hc.sent.length, 0);

	storage.set('audiobook-catalog-hardcover-token', 'tok-123');
	await typeBookId(els, 'hardcover', 'https://hardcover.app/books/tidewater');
	assert.equal(els['book-0-error'].textContent, '');
	assert.equal(els.b0_ext_hardcover.value, '77');
	assert.equal(get("DRAFTS[0].book.idOn('hardcover')"), '77');
	assert.match(els.ioStatus.textContent, /Found on Hardcover: Tidewater \(book 77\)/);
	// an edition's address: its book's id
	await typeBookId(els, 'hardcover', 'https://hardcover.app/books/lantern-hours/editions/801');
	assert.equal(els.b0_ext_hardcover.value, '80');
	// a book's /id/ address holds its id: nothing to ask
	const asked = hc.sent.length;
	await typeBookId(els, 'hardcover', 'hardcover.app/id/book/81');
	assert.equal(get("DRAFTS[0].book.idOn('hardcover')"), '81');
	assert.equal(hc.sent.length, asked);
	assert.equal(await saveEdit(edit), true);
	assert.equal((await kept(storage)).books[0].ext.hardcover, '81');
});
test('with a catalog proxy saved, a new book is filled in from Audible and AudiobookDB through it, with its key', async () => {
	const behind = fakeProxyCatalogs();
	const asked: {url: string; key: string}[] = [];
	const proxy = async (url: string, init: any) => {
		asked.push({url, key: init.headers['X-Server-Key']});
		return behind.route(url.replace('https://catalog-proxy.example.workers.dev/proxy/', ''));
	};
	const storage = new Map<string, string>([
		[
			'audiobook-catalog-proxy',
			JSON.stringify({url: 'https://catalog-proxy.example.workers.dev', key: 'right-key'}),
		],
	]);
	const {ctx, els, get} = await bootAdd('', {proxy, storage});
	els.fillFrom.value = 'https://www.audible.com/pd/The-Lantern-Keeper-Audiobook/B0LANTERN2';
	await ctx.fillFromCatalog();
	assert.equal(els.bookFormError.textContent, '');
	assert.equal(els.b0_t.value, 'The Lantern Keeper');
	assert.equal(els.b0_a.value, 'Ann Vale');
	assert.equal(els.b0_s.value, 'Gull Isle');
	assert.equal(els.b0_sn.value, '2');
	assert.equal(els.b0_g.value, 'Fantasy, Literary Fiction');
	assert.equal(els.b0_ext_audiobookdb.value, 'LnTrnKpr2xYz');
	assert.deepEqual(draftEditions(get), [
		{
			n: 'Hollis Marr, Dana Fenwick',
			'ext:audible.com': 'B0LANTERN2',
			'ext:audiobookdb': 'RlsLntrnUS01',
			isbn: '9780000000019',
			p: 'Gullwing Audio',
			d: '2021-03-04',
			len: '10h 12m',
			img: `https://cdn.audiobookdb.org/${'c1'.repeat(32)}/large.jpg`,
		},
	]);
	assert.match(
		els.ioStatus.textContent,
		/^Filled in from Audible and AudiobookDB: title, authors, series, number in the series, genres, the book's id in another catalog, an edition\.$/,
	);
	assert.ok(
		asked.length &&
			asked.every(a => a.key === 'right-key' && a.url.startsWith('https://catalog-proxy.example.workers.dev/')),
	);
	// an ASIN the book already has fills in that edition's gaps, even where it says something else, rather than adding one
	const again = await bootAdd('', {proxy, storage});
	addEditionOn(again.els);
	again.els['b0e0_more-catalog'].value = 'audible.com';
	typeIn(again.els, 'b0e0_more', 'B0OTHERED1');
	addEditionOn(again.els);
	again.els['b0e1_more-catalog'].value = 'audible.com';
	typeIn(again.els, 'b0e1_more', 'B0LANTERN2');
	typeIn(again.els, 'b0e1_p', 'Gullwing Audio Ltd');
	again.els.fillFrom.value = 'B0LANTERN2';
	await again.ctx.fillFromCatalog();
	assert.equal(again.els.bookFormError.textContent, '');
	assert.deepEqual(draftEditions(again.get), [
		{'ext:audible.com': 'B0OTHERED1'},
		{
			n: 'Hollis Marr, Dana Fenwick',
			'ext:audible.com': 'B0LANTERN2',
			'ext:audiobookdb': 'RlsLntrnUS01',
			isbn: '9780000000019',
			p: 'Gullwing Audio Ltd',
			d: '2021-03-04',
			len: '10h 12m',
			img: `https://cdn.audiobookdb.org/${'c1'.repeat(32)}/large.jpg`,
		},
	]);
	// a title is searched on the catalogs, by the authors typed: Audible's one edition of it, then AudiobookDB by its ASIN
	const titled = await bootAdd('', {proxy, storage, catalogs: fakeCatalogs().fetch});
	typeIn(titled.els, 'b0_a', 'Ann Vale');
	titled.els.fillFrom.value = 'the lantern keeper';
	await titled.ctx.fillFromCatalog();
	assert.equal(titled.els.bookFormError.textContent, '');
	assert.equal(titled.els.b0_t.value, 'The Lantern Keeper');
	assert.equal(titled.els.b0_ext_audiobookdb.value, 'LnTrnKpr2xYz');
	assert.equal(titled.els.b0_s.value, 'Gull Isle');
	assert.equal(draftEditions(titled.get)[0]['ext:audible.com'], 'B0LANTERN2');
	assert.match(titled.els.ioStatus.textContent, /^Filled in from Audible and AudiobookDB: title, series/);
	titled.els.fillFrom.value = 'The Salt Harbor';
	await titled.ctx.fillFromCatalog();
	assert.match(
		titled.els.bookFormError.textContent,
		/no catalog has a book titled The Salt Harbor by Ann Vale \(to ask Hardcover too, save your Hardcover API token/,
	);
	// without the proxy, AudiobookDB says how it could be asked
	const without = await bootAdd();
	without.els.fillFrom.value = 'https://audiobookdb.org/releases/RlsLntrnUS01';
	await without.ctx.fillFromCatalog();
	assert.match(
		without.els.bookFormError.textContent,
		/AudiobookDB can't be read from a web page; to ask it through a server of your own, save your server on the Import & sync page first\.$/,
	);
});
test('a new book is filled in from another catalog: only its empty fields, and the edition', async () => {
	const catalogs = fakeCatalogs();
	const storage = new Map<string, string>();
	const page = await bootAdd('', {catalogs: catalogs.fetch, storage});
	const {ctx, els, get} = page;
	// what was typed stays
	typeIn(els, 'b0_t', 'My Own Title');
	addEditionOn(els);
	typeIn(els, 'b0e0_desc', 'UK edition');
	els.fillFrom.value = 'https://openlibrary.org/books/OL901M/The_lantern_keeper';
	let prevented = false;
	els.fillFrom.dispatch('keydown', {
		key: 'Enter',
		preventDefault() {
			prevented = true;
		},
	});
	assert.ok(prevented, 'Enter looks it up');
	await idle();
	await settle();
	await settle();
	assert.equal(els.b0_t.value, 'My Own Title');
	assert.equal(els.b0_a.value, 'Ann Vale');
	assert.equal(els.b0_s.value, 'Gull Isle');
	assert.equal(els.b0_sn.value, '2');
	assert.equal(els.b0_ext_openlibrary.value, 'OL900W');
	assert.deepEqual(draftEditions(get), [
		{
			desc: 'UK edition',
			n: 'Hollis Marr',
			'ext:amazon.com': 'B0LANTERN2',
			'ext:goodreads': '5151',
			'ext:openlibrary': 'OL901M',
			isbn: '9780000000019',
			p: 'Gullwing Audio',
			d: '2021-03-04',
		},
	]);
	assert.match(
		els.ioStatus.textContent,
		/^Filled in from Open Library: authors, series, number in the series, the book's id in another catalog, an edition\. \(to fill in narrators and length from Hardcover too/,
	);
	assert.equal(els.fillFrom.value, '');
	assert.equal(els.bookFormError.textContent, '');
	// Wikidata adds what is still missing, and its ids where the book has none
	els.fillFrom.value = 'Q9001';
	await ctx.fillFromCatalog();
	assert.equal(els.bookFormError.textContent, '');
	assert.equal(els.b0_g.value, 'fantasy');
	assert.equal(els.b0_ext_wikidata.value, 'Q9001');
	assert.equal(els.b0_ext_goodreads.value, '7171');
	assert.equal(els.b0_ext_openlibrary.value, 'OL900W');
	assert.match(els.ioStatus.textContent, /^Filled in from Wikidata: genres, the book's ids in other catalogs\.$/);
	// again, nothing is left to fill in
	els.fillFrom.value = 'Q9001';
	await ctx.fillFromCatalog();
	assert.match(els.ioStatus.textContent, /^Found on Wikidata, but the book already has all it gives\./);
	// what can't be looked up says why, and keeps what was pasted
	els.fillFrom.value = 'https://www.audible.com/pd/B0TIDEWAT1';
	await ctx.fillFromCatalog();
	assert.match(
		els.bookFormError.textContent,
		/^Couldn't fill in the book: Audible and AudiobookDB can't be read from a web page; to look it up on Hardcover, save your Hardcover API token/,
	);
	assert.equal(els.fillFrom.value, 'https://www.audible.com/pd/B0TIDEWAT1');
	// a title is searched without an account, on Open Library and Wikidata
	const searched = await bootAdd('', {catalogs: catalogs.fetch, storage: new Map()});
	searched.els.fillFrom.value = 'The Lantern Keeper';
	await searched.ctx.fillFromCatalog();
	assert.equal(searched.els.bookFormError.textContent, '');
	assert.equal(searched.els.b0_a.value, 'Ann Vale');
	assert.equal(searched.els.b0_ext_openlibrary.value, 'OL900W');
	assert.match(searched.els.ioStatus.textContent, /^Filled in from Open Library: title, authors/);
	// saved, the book has it all
	assert.equal(await saveEdit(page), true);
	const added = (await kept(storage)).books.find((b: any) => b.t === 'My Own Title');
	assert.deepEqual(added.ext, {
		goodreads: '7171',
		openlibrary: 'OL900W',
		wikidata: 'Q9001',
	});
	assert.equal(added.e[0].isbn, '9780000000019');
	assert.ok(catalogs.sent.length > 0);
});
test("a book fills in from Hardcover with the token saved, by an Audible page's ASIN", async () => {
	const hc = fakeHardcover(hardcoverState());
	const setTimeout = (fn: () => unknown, ms: number) => {
		if (ms === 1000) Promise.resolve().then(fn);
		return 0;
	};
	const storage = new Map<string, string>([['audiobook-catalog-hardcover-token', 'tok-123']]);
	const {ctx, els, get} = await bootAdd('', {
		hardcover: hc.fetch,
		catalogs: fakeCatalogs().fetch,
		setTimeout,
		storage,
	});
	els.fillFrom.value = 'https://www.audible.com/pd/Tidewater-Audiobook/B0TIDEWAT1';
	await ctx.fillFromCatalog();
	assert.equal(els.b0_t.value, 'Tidewater');
	assert.equal(els.b0_a.value, 'Ann Vale');
	assert.equal(els.b0_ext_hardcover.value, '77');
	assert.deepEqual(draftEditions(get), [
		{
			n: 'Hollis Marr',
			'ext:audible.com': 'B0TIDEWAT1',
			'ext:amazon.com': 'B0TIDEWAT1',
			'ext:hardcover': '501',
			len: '10h',
		},
	]);
	assert.match(
		els.ioStatus.textContent,
		/^Filled in from Hardcover: title, authors, series, number in the series, the book's id in another catalog, an edition\.$/,
	);
});
test("an edition's page pasted in Another id, or in its id field, becomes its id", async () => {
	const {els, get} = await bootAdd();
	addEditionOn(els);
	const ids = () => get('DRAFTS[0].book.editions[0].external');
	// Another id: the address of the edition's page on any catalog, which then has a field of its own
	typeIn(els, 'b0e0_more', 'https://www.goodreads.com/book/show/4242-the-salt-road');
	assert.equal(els['b0e0_ext-goodreads'].value, '4242');
	assert.equal(els.b0e0_more.value, '');
	typeIn(els, 'b0e0_more', 'https://hardcover.app/books/the-salt-road/editions/501');
	typeIn(els, 'b0e0_more', 'https://www.audible.com/pd/The-Salt-Road-Audiobook/B0SALTROAD?qid=1');
	typeIn(els, 'b0e0_more', 'https://www.amazon.co.uk/dp/B0SALTUK01');
	typeIn(els, 'b0e0_more', 'https://audiobookdb.org/releases/Kx7UDyK3gMqj');
	assert.deepEqual(ids(), {
		goodreads: '4242',
		hardcover: '501',
		'audible.com': 'B0SALTROAD',
		'amazon.co.uk': 'B0SALTUK01',
		audiobookdb: 'Kx7UDyK3gMqj',
	});
	// an id field takes its catalog's address too, and shows the id
	typeIn(els, 'b0e0_ext-goodreads', 'https://www.goodreads.com/book/show/4243-the-salt-road');
	assert.equal(els['b0e0_ext-goodreads'].value, '4243');
	assert.equal(ids().goodreads, '4243');
	// a site the edition has an ASIN on already keeps it, and says why
	typeIn(els, 'b0e0_more', 'https://www.amazon.co.uk/dp/B0OTHER001');
	assert.match(
		els['book-0-ed-0-error'].textContent,
		/It has an id on .* already: https:\/\/www\.amazon\.co\.uk\/dp\/B0OTHER001\./,
	);
	assert.equal(ids()['amazon.co.uk'], 'B0SALTUK01');
	// anything else is named
	typeIn(els, 'b0e0_more', 'not an address');
	assert.match(
		els['book-0-ed-0-error'].textContent,
		/Not an edition's address: not an address\. For a bare id, pick its catalog\./,
	);
});
test('a Goodreads import adds the ISBN to the edition of books already there', async () => {
	const mine = JSON.stringify([{t: 'Old Favorite', a: ['Ann Vale'], e: [{ext: {'audible.com': 'B1'}}], r: ['2020']}]);
	const {els, get, readable} = await boot({page: 'import.html', files: {'books.json': mine}});
	const csv =
		'Title,Author,ISBN,ISBN13,Binding,Exclusive Shelf,Date Read\n' +
		'Old Favorite,Ann Vale,"=""0306406152""","=""9780306406157""",Audible Audio,read,2023/11/04\n';
	els.goodreadsImportBtn.listeners.click[0]();
	await idle();
	els.importCsvFile.listeners.change[0]({target: {files: [{name: 'goodreads.csv', text: csv}], value: ''}});
	await idle();
	const html = readable(els.importPreviewBody.innerHTML);
	// the edition picked on Goodreads may not be yours: it is left out unless ticked
	assert.match(
		html,
		/Goodreads has more \(1\)<\/h4>.*<span class="cmpBook">Old Favorite — Ann Vale<\/span><ul><li><label class="cmpPick"><input type="checkbox" data-pick="editions:0"> the Goodreads edition: ISBN<\/label>/,
	);
	// the book has a date listened already, so the other one is a difference to tick, not a gain
	assert.match(
		html,
		/Different in both \(1\)<\/h4>.*data-pick="patch:0:r"> Dates listened: <span class="cmpHere">2020<\/span> here, <span class="cmpThere">2023-11-04<\/span> on Goodreads/,
	);
	assert.equal(els.importConfirm.style.display, 'none', 'nothing ticked');
	const edition = els.importPreviewBody.querySelector('input[data-pick="editions:0"]')!;
	edition.checked = true;
	edition.dispatch('change');
	assert.equal(els.importConfirm.textContent, 'Apply 1 change');
	els.importConfirm.listeners.click[0]();
	await idle();
	assert.deepEqual(get('CATALOG.books[0].editions'), [{ext: {'audible.com': 'B1'}, isbn: '9780306406157'}]);
	assert.deepEqual(get('CATALOG.books[0].read'), ['2020'], 'a value this catalog has is only replaced when ticked');
	assert.match(els.ioStatus.textContent, /added ISBNs to 1 book/);
});

test('automatic catalog sync uploads, polls, and merges offline changes across open pages', async () => {
	const db = new DatabaseSync(':memory:');
	const env = {SERVER_KEY: 'test-key', SYNC_DB: sqliteD1(db)};
	const settings: [string, string][] = [
		['audiobook-catalog-proxy', JSON.stringify({url: 'https://test.workers.dev', key: 'test-key'})],
		['audiobook-catalog-sync-passphrase', 'the same long passphrase'],
	];
	const localDevice = async (
		files: typeof DEMO | null,
		storage = new Map<string, string>(settings),
		online = true,
	) => {
		let nextId = 0;
		const timers = new Map<number, {fn: () => unknown; ms: number}>();
		const requests: {method: string; status: number}[] = [];
		const page = await boot({
			page: 'tidy.html',
			files,
			storage,
			isOnline: () => online,
			setTimeout: (fn, ms) => {
				timers.set(++nextId, {fn, ms});
				return nextId;
			},
			clearTimeout: id => timers.delete(id as number),
			proxy: async (url, init) => {
				assert.ok(online, 'no requests while offline');
				const request = new Request(url, init);
				const result = await handleServer(request, env, {fetch: async () => new Response(null, {status: 500})});
				requests.push({method: request.method, status: result.status});
				return result;
			},
		});
		await idle();
		return {
			...page,
			requests,
			goOnline() {
				online = true;
				page.fire('online');
			},
			async tick(ms: number) {
				const timer = [...timers].find(([, timer]) => timer.ms === ms);
				assert.ok(timer, `scheduled a sync after ${ms} ms`);
				timers.delete(timer[0]);
				await timer[1].fn();
				await idle();
			},
		};
	};

	const pc = await localDevice(DEMO);
	await pc.tick(0);
	assert.ok(pc.requests.some(r => r.method === 'POST'));
	const phone = await localDevice(null);
	await phone.tick(0);
	assert.deepEqual(phone.get('CATALOG.books.map(b => b.title)'), pc.get('CATALOG.books.map(b => b.title)'));
	await phone.tick(15_000);
	assert.deepEqual(phone.requests.at(-1), {method: 'GET', status: 204});

	const id = bookIdAt(pc.get, 0);
	const other = bookIdAt(pc.get, 1);
	const removed = bookIdAt(pc.get, 2);
	const offline = await localDevice(null, phone.storage, false);
	await offline.run(
		`CATALOG.book('${id}').title = 'Title from phone'; CATALOG.book('${id}').genres = ['Offline genre']; CATALOG.books = CATALOG.books.filter(b => b.id !== '${removed}'); persist()`,
	);
	assert.equal(offline.requests.length, 0);
	const reopened = await localDevice(null, offline.storage, false);
	assert.equal(reopened.get(`CATALOG.book('${id}').title`), 'Title from phone');

	await pc.run(
		`CATALOG.book('${id}').title = 'Title from PC'; CATALOG.book('${id}').read = ['2025-03-04']; CATALOG.book('${other}').title = 'Other title from PC'; persist()`,
	);
	await pc.tick(250);
	reopened.goOnline();
	await reopened.tick(250);
	assert.equal(reopened.get(`CATALOG.book('${id}').title`), 'Title from PC');
	assert.deepEqual(reopened.get(`CATALOG.book('${id}').genres`), ['Offline genre']);
	assert.deepEqual(reopened.get(`CATALOG.book('${id}').read`), ['2025-03-04']);
	assert.equal(reopened.get(`CATALOG.book('${other}').title`), 'Other title from PC');
	assert.equal(reopened.get(`CATALOG.books.some(b => b.id === '${removed}')`), false);

	await pc.tick(15_000);
	assert.deepEqual(pc.get('CATALOG.toJSON()'), reopened.get('CATALOG.toJSON()'));
	assert.equal(pc.get(`CATALOG.books.some(b => b.id === '${removed}')`), false);
	await pc.tick(15_000);
	assert.deepEqual(pc.requests.at(-1), {method: 'GET', status: 204});

	const author = pc.get(`CATALOG.book('${id}').authors[0]`);
	const oldAuthorId = pc.get(`CATALOG.nameIds.authors.get(${JSON.stringify(author)})`);
	await pc.run(`CATALOG.renameEntry('authors', ${JSON.stringify(author)}, 'Renamed author'); persist()`);
	await pc.run(
		`CATALOG.books.push(new Book({title: 'New author credit', authors: [${JSON.stringify(author)}]})); persist()`,
	);
	await pc.tick(250);
	await reopened.tick(15_000);
	assert.equal(reopened.get(`CATALOG.nameIds.authors.get('Renamed author') ?? null`), oldAuthorId);
	assert.equal(reopened.get(`CATALOG.books.find(b => b.title === 'New author credit')?.authors[0] ?? null`), author);
	db.close();
});

test('automatic sync keeps a series status edit when the last shared copy uses the previous backup format', async () => {
	const db = new DatabaseSync(':memory:');
	const env = {SERVER_KEY: 'test-key', SYNC_DB: sqliteD1(db)};
	const server = 'https://test.workers.dev';
	const passphrase = 'the same long passphrase';
	const proxy = (url: string, init?: RequestInit) =>
		handleServer(new Request(url, init), env, {fetch: async () => new Response(null, {status: 500})});
	const stored = Backup.write(
		catalogFixture({
			books: [{t: 'Book One', a: ['Ann Vale'], s: 'Fern Saga', sn: '1', r: ['2025']}],
			seriesInfo: {'Fern Saga': {total: 1, status: 'waiting'}},
		}),
	);
	const [seriesId] = Object.keys(stored.series);
	stored.version = 10;
	stored.series[seriesId] = {...stored.series[seriesId], status: 'ongoing', reading: 'waiting'};
	const data = await CatalogSync.seal(stored, await CatalogSync.keyFor(passphrase), 'old-copy');
	const seeded = await proxy(server + '/sync', {
		method: 'POST',
		headers: {'X-Server-Key': 'test-key', 'Content-Type': 'application/json'},
		body: JSON.stringify({revision: 0, data}),
	});
	assert.equal(seeded.status, 200);

	const timers = new Map<number, {run: () => unknown; delay: number}>();
	let nextTimer = 0;
	const {els, storage} = await boot({
		page: 'series.html',
		hash: '#series=' + seriesId,
		files: null,
		storage: new Map([
			['audiobook-catalog-proxy', JSON.stringify({url: server, key: 'test-key'})],
			['audiobook-catalog-sync-passphrase', passphrase],
		]),
		proxy,
		setTimeout: (run, delay) => {
			timers.set(++nextTimer, {run, delay});
			return nextTimer;
		},
		clearTimeout: id => timers.delete(id as number),
	});
	const syncAfter = async (delay: number) => {
		const timer = [...timers].find(([, timer]) => timer.delay === delay);
		assert.ok(timer, `sync scheduled after ${delay} ms`);
		timers.delete(timer[0]);
		await timer[1].run();
		await idle();
	};
	await idle();
	await syncAfter(0);
	assert.equal(els.seriesStatus.value, 'waiting');
	els.seriesStatus.value = 'paused-ongoing';
	els.seriesStatus.dispatch('change');
	await idle();
	assert.equal((await kept(storage)).seriesInfo['Fern Saga'].status, 'paused-ongoing');
	await syncAfter(250);
	assert.equal(els.seriesStatus.value, 'paused-ongoing');
	assert.equal((await kept(storage)).seriesInfo['Fern Saga'].status, 'paused-ongoing');
	const saved = db.prepare('SELECT revision, data FROM sync WHERE id = 1').get() as {revision: number; data: string};
	assert.equal(saved.revision, 2);
	const {backup} = await CatalogSync.open(saved.data, passphrase);
	assert.equal(backup.series[seriesId].status, 'paused-ongoing');
	db.close();
});
