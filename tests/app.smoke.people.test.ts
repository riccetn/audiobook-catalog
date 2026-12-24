// Browser smoke tests: authors, narrators and publishers (and their names in the Edit page's fields), spelling,
// pages that hold only what they show, Insights, links, Fill in from other catalogs, places and Search. The pages run in Node against a fake DOM (boot() in smoke.ts).
// Run with:  npm run test
import test from 'node:test';
import {catalogFixture} from './catalog-fixture.ts';
import assert from 'node:assert/strict';
import {Backup} from '#app/modules/backup.js';
import {fakeHardcover, hardcoverState} from './fake-hardcover.ts';
import {commonsPortraitResponse, fakeCatalogs, openCatalogState} from './fake-catalogs.ts';
import {
	ALL_PAGES,
	bookIdOf,
	boot,
	bootBook,
	bootEdit,
	bootEditBook,
	cards,
	databaseOf,
	demoBooks,
	draftEditions,
	idle,
	kept,
	listLayout,
	PAGE_HASH,
	removeBook,
	SALT_ROAD,
	saveEdit,
	seriesIdOf,
	seriesNames,
	SETTING_FILES,
	sheet,
	typeIn,
} from './smoke.ts';

// ------------------------------------------------------------------ People, and an author's page
/** Everyone People lists, as [name, the line under it], in order. */
const listed = (html: string) =>
	[...html.matchAll(/<a class="personName" href="[^"]+">([^<]+)<\/a><span class="personMeta">([^<]+)<\/span>/g)].map(
		m => [m[1].replace(/&amp;/g, '&'), m[2]],
	);
test('People lists the authors first, each their monogram, name and books, and a search narrows it', async () => {
	const {ctx, els, get, readable} = await boot({page: 'people.html'});
	const authors = new Set(demoBooks.flatMap(b => b.a));
	assert.equal(ctx.document.title, 'People · Audiobook Catalog');
	assert.equal(listed(els.creditBody.innerHTML).length, authors.size);
	assert.match(
		els.subtitle.textContent,
		new RegExp(`^${authors.size} authors across ${demoBooks.length} audiobooks`),
	);
	// the tabs, the authors' marked, each with how many there are
	assert.equal(els['tab-author'].getAttribute('aria-current'), 'true');
	assert.equal(els['tab-narrator'].getAttribute('aria-current'), null);
	assert.deepEqual(
		['author', 'narrator', 'publisher'].map(kind => els[`count-${kind}`].textContent),
		[String(authors.size), '5', '3'],
	);
	assert.equal(els.q.getAttribute('placeholder'), 'Search authors…');
	// their monogram (their initials, on a ground picked by their name), their name linking to their page, their books
	const {bg, fg} = get(`Cover.monogram('Priya Ostrander')`);
	assert.match(
		readable(els.creditBody.innerHTML),
		new RegExp(
			`<li class="person"><span class="avatar" style="--avatar-bg: ${bg}; --avatar-fg: ${fg}" aria-hidden="true">PO</span><a class="personName" href="author\\.html#a=Priya\\+Ostrander">Priya Ostrander</a><span class="personMeta">3 books</span></li>`,
		),
	);
	// a box set kept beside its titles is counted apart, not as one more book
	const sets = demoBooks.filter(b => b.a.includes('Wendell Ashcombe') && /^\d+-\d+$/.test(b.sn || '')).length;
	const titles = demoBooks.filter(b => b.a.includes('Wendell Ashcombe')).length - sets;
	assert.equal(sets, 1);
	assert.deepEqual(
		listed(els.creditBody.innerHTML).find(([name]) => name === 'Wendell Ashcombe'),
		['Wendell Ashcombe', `${titles} books + 1 box set`],
	);
	// one whose name narrates too says so
	assert.deepEqual(
		listed(els.creditBody.innerHTML).find(([name]) => name === 'Odalys Rennick'),
		['Odalys Rennick', '1 book, narrates too'],
	);
	const author = await boot({page: 'author.html', hash: '#a=Wendell+Ashcombe', storage: undefined});
	await idle();
	assert.equal(author.els.subtitle.textContent, `${titles} audiobooks in 1 series, and 1 box set`);
	els.q.value = 'ferran';
	els.q.listeners.input[0]();
	await idle();
	assert.deepEqual(listed(els.creditBody.innerHTML), [['Ferran Doyle', '2 books']]);
	els.q.value = 'zzzz';
	els.q.listeners.input[0]();
	await idle();
	assert.match(readable(els.creditBody.innerHTML), /No authors match/);
});
test('People has a tab each for the authors, narrators and publishers; the old lists go there, and their old addresses of someone to their page', async () => {
	const {els, follow, readable} = await boot({page: 'people.html'});
	follow('#narrators');
	await idle();
	assert.equal(els['tab-narrator'].getAttribute('aria-current'), 'true');
	assert.equal(els['tab-author'].getAttribute('aria-current'), null);
	assert.equal(els.q.getAttribute('placeholder'), 'Search narrators…');
	assert.match(readable(els.creditBody.innerHTML), /href="narrator\.html#n=Tobias\+Frane">Tobias Frane</);
	follow('#publishers');
	await idle();
	assert.match(els.subtitle.textContent, /^3 publishers across/);
	// a search is kept from tab to tab
	els.q.value = 'kestrel';
	els.q.listeners.input[0]();
	follow('#authors');
	await idle();
	assert.match(readable(els.creditBody.innerHTML), /No authors match/);
	for (const [list, hash, page] of [
		['authors.html', '#a=Marisol+Quenby', 'author.html'],
		['narrators.html', '#n=id-7', 'narrator.html'],
		['publishers.html', '#p=Kestrel+Row+Audio', 'publisher.html'],
	]) {
		const moved = await boot({page: list, hash});
		assert.equal(moved.ctx.location.replaced, page + hash, list + hash);
		const tab = `people.html#${list.replace('.html', '')}`;
		const stays = await boot({page: list});
		assert.equal(stays.ctx.location.replaced, tab, list);
		// someone's page without an address goes to their tab
		const bare = await boot({page});
		assert.equal(bare.ctx.location.replaced, tab, page);
	}
});
test("an author's page shows their monogram, bio, links and ids, and their series and titles from the catalog", async () => {
	const {ctx, els, fire, readable} = await boot({page: 'author.html', hash: '#a=Marisol+Quenby'});
	const html = readable(els.creditBody.innerHTML);
	assert.equal(ctx.document.title, 'Marisol Quenby · Audiobook Catalog');
	assert.match(els.crumb.innerHTML, /<a href="people\.html#authors">← People<\/a>/);
	assert.equal(els.pageTitle.textContent, 'Marisol Quenby', "their name is the page's heading");
	assert.equal(els.pageTitle.localName, 'h1');
	assert.match(
		els.personAvatar.innerHTML,
		/^<span class="avatar large" style="--avatar-bg: [^"]+" aria-hidden="true">MQ<\/span>$/,
	);
	assert.match(
		els.personBio.innerHTML,
		/^<p>Marisol Quenby writes seafaring fantasy[^<]*<\/p><p>The Lantern Coast began/,
	);
	// their own site as a link; their ids in other catalogs as chips with each catalog's mark, linking there
	assert.match(
		els.personLinks.innerHTML,
		/^<a class="authorlink" href="https:\/\/example\.com\/[^"]*" target="_blank" rel="noopener">Website ↗<\/a>$/,
	);
	for (const url of [
		'https://www.audible.com/author/',
		'https://www.goodreads.com/author/show/',
		'https://hardcover.app/authors/',
	])
		assert.match(
			els.personCatalogs.innerHTML,
			new RegExp(
				`<a class="cat" href="${url.replace(/[./]/g, '\\$&')}[^"]*" target="_blank" rel="noopener"><span class="catIcon `,
			),
		);
	assert.match(els.personCatalogs.innerHTML, /<b>Goodreads<\/b> \d+<\/span><\/a>/);
	assert.equal(els.personRoles.hidden, true, 'no other kind of hers');
	assert.equal(els.creditEditBtn.hidden, false);
	assert.equal(els.creditBooksEdit.hidden, false);
	// the series, with how many are owned of the released total, its books in order as covers, each a link to it
	assert.match(
		html,
		/<a href="series\.html#series=The\+Lantern\+Coast">The Lantern Coast<\/a> <span class="n">4 owned of 5<\/span> <span class="status ongoing">ongoing<\/span>/,
	);
	assert.match(
		html,
		/<span class="coverNumber">1<\/span>.*<a class="tileTitle" href="book\.html#book=The\+Salt\+Road">The Salt Road<\/a>.*<span class="coverNumber">2<\/span>.*<a class="tileTitle" href="book\.html#book=Beacons\+at\+Low\+Tide">/,
	);
	assert.equal(cards(html), 4);
	assert.equal(els.subtitle.textContent, '4 audiobooks in 1 series');
	// and the numbers none of her books has
	assert.match(html, /<\/p><p class="series-note">missing #\d+<\/p><div class="tiles">/);

	// another author's page, by its address: her series, and a book outside it she wrote with someone else
	ctx.location.hash = '#a=Priya+Ostrander';
	fire('hashchange');
	await idle();
	const priya = readable(els.creditBody.innerHTML);
	assert.match(
		priya,
		/Halloway &amp; Finch<\/a> <span class="n">2 owned of 2<\/span> <span class="status complete">/,
	);
	assert.match(priya, /Outside a series <span class="n">1 book<\/span>/);
	assert.doesNotMatch(priya, /series-note/, 'none missing');
	// its tile names both authors, each a link to their page (hers on this page)
	assert.match(
		priya,
		/Nine Ways to Lose a Kingdom<\/a><div class="tileMeta"><a href="#a=Ferran\+Doyle">Ferran Doyle<\/a>, <a href="#a=Priya\+Ostrander">Priya Ostrander<\/a><\/div>/,
	);
	assert.equal(els.subtitle.textContent, '3 audiobooks in 1 series and 1 outside a series');

	// an author without info or series, who narrates too: her narrator's page is linked
	ctx.location.hash = '#a=Odalys+Rennick';
	fire('hashchange');
	await idle();
	assert.match(els.personBio.innerHTML, /No bio or links yet: add them with Edit\./);
	assert.equal(els.personLinks.hidden, true);
	assert.equal(els.personCatalogs.hidden, true);
	assert.equal(els.creditBooksEdit.hidden, false);
	assert.equal(
		readable(els.personRoles.innerHTML),
		'<a class="pill" href="narrator.html#n=Odalys+Rennick">Narrates too</a>',
	);
	assert.match(readable(els.creditBody.innerHTML), /Titles <span class="n">1 book<\/span>/);
	ctx.location.hash = '#a=Nobody+Here';
	fire('hashchange');
	await idle();
	assert.equal(els.subtitle.textContent, 'No books by this author in the catalog.');
	assert.equal(ctx.document.title, 'Nobody Here · Audiobook Catalog', 'named, though no book has them');
	assert.equal(els.pageTitle.textContent, 'Nobody Here');
	assert.equal(els.creditBooksEdit.hidden, true, 'no books to edit');
	assert.equal(els.personRoles.hidden, true);
	// an address naming no one goes to People
	ctx.location.hash = '';
	fire('hashchange');
	await idle();
	assert.equal(ctx.location.replaced, 'people.html#authors');
});
// ------------------------------------------------------------------ the narrators and publishers pages
test("People's narrators are everyone who narrates an edition, and a search narrows them", async () => {
	const {els, readable} = await boot({page: 'people.html', hash: '#narrators'});
	const narrators = new Set(demoBooks.flatMap(b => (b.e || []).flatMap((ed: any) => ed.n || [])));
	assert.equal(listed(els.creditBody.innerHTML).length, narrators.size);
	assert.match(
		els.subtitle.textContent,
		new RegExp(`^${narrators.size} narrators across ${demoBooks.length} audiobooks`),
	);
	assert.match(
		readable(els.creditBody.innerHTML),
		/<a class="personName" href="narrator\.html#n=Ingrid\+Voss">Ingrid Voss<\/a><span class="personMeta">4 books \+ 1 box set<\/span>/,
	);
	// one who writes too says so
	assert.deepEqual(
		listed(els.creditBody.innerHTML).find(([name]) => name === 'Odalys Rennick'),
		['Odalys Rennick', '1 book, writes too'],
	);
	els.q.value = 'tobias';
	els.q.listeners.input[0]();
	await idle();
	assert.equal(listed(els.creditBody.innerHTML).length, 1);
	els.q.value = 'zzzz';
	els.q.listeners.input[0]();
	await idle();
	assert.match(readable(els.creditBody.innerHTML), /No narrators match/);
});
test("a narrator's page shows the series and titles they read, with their authors and the other narrators", async () => {
	const books = JSON.stringify([
		{t: 'Tide One', a: ['Ann Vale'], s: 'Tide Saga', sn: '1', e: [{n: ['Cy Hale', 'Di Moss']}]},
		{t: 'Tide Two', a: ['Ann Vale'], s: 'Tide Saga', sn: '2', e: [{n: ['Cy Hale']}, {n: ['Ed Lund']}]},
		{t: 'Apple Hill', a: ['Bo Reed', 'Ann Vale'], e: [{n: ['Cy Hale'], p: 'Gull Audio'}]},
	]);
	const {ctx, els, fire, readable} = await boot({
		page: 'narrator.html',
		hash: '#n=Cy+Hale',
		files: {'books.json': books},
	});
	const html = readable(els.creditBody.innerHTML);
	assert.equal(ctx.document.title, 'Cy Hale · Audiobook Catalog');
	assert.match(els.crumb.innerHTML, /<a href="people\.html#narrators">← People<\/a>/);
	assert.equal(els.subtitle.textContent, '3 audiobooks in 1 series and 1 outside a series');
	assert.equal(els.pageTitle.textContent, 'Cy Hale');
	assert.match(html, /<a href="series\.html#series=Tide\+Saga">Tide Saga<\/a> <span class="n">2 books<\/span>/);
	// each book's tile: its authors, and who reads it with them, each edition's narrators apart
	assert.match(
		html,
		/Tide One<\/a><div class="tileMeta"><a href="author\.html#a=Ann\+Vale">Ann Vale<\/a>, narrated by <a href="#n=Cy\+Hale">Cy Hale<\/a>, <a href="#n=Di\+Moss">Di Moss<\/a><\/div>/,
	);
	assert.match(
		html,
		/Tide Two<\/a><div class="tileMeta"><a [^>]*>Ann Vale<\/a>, narrated by <a href="#n=Cy\+Hale">Cy Hale<\/a> \/ <a href="#n=Ed\+Lund">Ed Lund<\/a><\/div>/,
	);
	assert.match(
		html,
		/Outside a series <span class="n">1 book<\/span>.*Apple Hill<\/a><div class="tileMeta"><a [^>]*>Bo Reed<\/a>, <a [^>]*>Ann Vale<\/a>, narrated by/,
	);
	assert.equal(els.creditBooksEdit.hidden, true, "a narrator's books are edited by their authors");
	ctx.location.hash = '#n=Nobody+Here';
	fire('hashchange');
	await idle();
	assert.equal(els.subtitle.textContent, 'No books narrated by them in the catalog.');
	// an address naming no one goes to People
	ctx.location.hash = '';
	fire('hashchange');
	await idle();
	assert.equal(ctx.location.replaced, 'people.html#narrators');
});
test("People's publishers are the editions' publishers, and a publisher's page their books", async () => {
	const {els, readable, storage} = await boot({page: 'people.html', hash: '#publishers'});
	assert.match(els.subtitle.textContent, new RegExp(`^3 publishers across ${demoBooks.length} audiobooks`));
	assert.match(
		readable(els.creditBody.innerHTML),
		/<a class="personName" href="publisher\.html#p=Kestrel\+Row\+Audio">Kestrel Row Audio<\/a><span class="personMeta">2 books \+ 1 box set<\/span>/,
	);
	const pub = await boot({page: 'publisher.html', hash: '#p=Kestrel+Row+Audio', storage, files: null});
	await idle();
	assert.equal(pub.ctx.document.title, 'Kestrel Row Audio · Audiobook Catalog');
	// the box set kept beside its titles is counted apart from them
	assert.equal(pub.els.subtitle.textContent, '2 audiobooks in 1 series, and 1 box set');
	assert.match(
		pub.readable(pub.els.creditBody.innerHTML),
		/The Orchard Cycle<\/a> <span class="n">2 books \+ 1 box set<\/span>/,
	);
	assert.doesNotMatch(
		pub.readable(pub.els.creditBody.innerHTML),
		/Gullwing|Harbourlight/,
		"a publisher's page names no other publishers",
	);
});
test('a book published by two publishers together is on both their pages, and its Edit page names both', async () => {
	const mine = [
		{
			t: 'Apple Hill',
			a: ['Ann Vale'],
			e: [{ext: {'audible.com': 'B0APPLEHL1'}, p: ['Gull Audio', 'Tern & Pike Press']}],
		},
		{t: 'Brine Tide', a: ['Ann Vale'], e: [{p: ['Tern & Pike Press']}]},
	];
	const {els, storage} = await boot({
		page: 'people.html',
		hash: '#publishers',
		files: {'books.json': JSON.stringify(mine)},
	});
	assert.match(els.subtitle.textContent, /^2 publishers across 2 audiobooks/);
	assert.deepEqual(listed(els.creditBody.innerHTML), [
		['Gull Audio', '1 book'],
		['Tern & Pike Press', '2 books'],
	]);
	for (const [name, count] of [
		['Gull Audio', '1 audiobook'],
		['Tern & Pike Press', '2 audiobooks'],
	]) {
		const pub = await boot({page: 'publisher.html', hash: '#p=' + encodeURIComponent(name), storage, files: null});
		await idle();
		assert.equal(pub.els.subtitle.textContent, count);
		assert.match(pub.readable(pub.els.creditBody.innerHTML), /Apple Hill/);
	}
	const page = await bootBook('Apple Hill', {storage, files: null});
	assert.match(
		page.readable(page.els.results.innerHTML),
		/<dt>Published by<\/dt><dd><a href="publisher\.html#p=[^"]+">Gull Audio<\/a>, <a href="publisher\.html#p=[^"]+">Tern &amp; Pike Press<\/a><\/dd>/,
	);
	assert.match(
		page.readable(page.els.results.innerHTML),
		/<td data-label="Published by"><a href="publisher\.html#p=[^"]+">Gull Audio<\/a>, <a href="publisher\.html#p=[^"]+">Tern &amp; Pike Press<\/a><\/td>/,
	);
	const edit = await bootEditBook('Apple Hill', {storage, files: null});
	assert.equal(edit.els.b0e0_p.value, 'Gull Audio, Tern & Pike Press');
	// taking one off saves the other alone
	typeIn(edit.els, 'b0e0_p', 'Tern & Pike Press');
	assert.equal(await saveEdit(edit), true);
	assert.deepEqual((await kept(storage)).books[0].e[0].p, ['Tern & Pike Press']);
});
test('the narrators on a book card, and the publishers in its details, link to their pages', async () => {
	const {els, readable, storage} = await boot({page: 'library.html', hash: '#view=books', storage: listLayout()});
	assert.match(
		readable(els.results.innerHTML),
		/, narrated by <a href="narrator\.html#n=Ingrid\+Voss">Ingrid Voss<\/a>/,
	);
	const book = await bootBook('The Copper Graft', {storage});
	assert.match(
		book.readable(book.els.results.innerHTML),
		/<dt>Published by<\/dt><dd><a href="publisher\.html#p=Kestrel\+Row\+Audio">Kestrel Row Audio<\/a><\/dd>/,
	);
});
test('a linked portrait is saved, shown in People, backed up and removable', async () => {
	const hash = '#n=Ingrid+Voss';
	const photo = 'https://images.example/ingrid.jpg';
	const {els, storage} = await boot({page: 'narrator.html', hash});
	const edit = () => els.creditEditBtn.listeners.click[0]();
	const save = () => els.creditForm.listeners.submit[0]({preventDefault() {}});
	edit();
	els.cf_photo.value = 'data:image/png;base64,abc';
	await save();
	assert.match(els.creditFormError.textContent, /Photo URL must be a web address/);
	els.cf_photo.value = ` ${photo} `;
	await save();
	const avatar = els.personAvatar.children[0];
	const image = avatar.children[0];
	assert.equal(image.getAttribute('src'), photo);
	assert.equal(image.getAttribute('referrerpolicy'), 'no-referrer');
	assert.equal(avatar.classList.contains('photoLoaded'), false);
	Object.assign(image, {naturalWidth: 1, naturalHeight: 1});
	image.listeners.load[0]();
	assert.equal(avatar.classList.contains('photoLoaded'), false);
	Object.assign(image, {naturalWidth: 100, naturalHeight: 100});
	image.listeners.load[0]();
	assert.equal(avatar.classList.contains('photoLoaded'), true);

	const people = await boot({page: 'people.html', hash: '#narrators', storage});
	assert.ok(people.els.creditBody.innerHTML.includes(`src="${photo}"`));
	const backup = Backup.write(catalogFixture(await kept(storage)));
	const restored = Backup.toCatalog(backup);
	assert.equal(restored.infoByName('narrators').get('Ingrid Voss')?.photo, photo);

	const reopened = await boot({page: 'narrator.html', hash, storage});
	reopened.els.creditEditBtn.listeners.click[0]();
	assert.equal(reopened.els.cf_photo.value, photo);
	reopened.els.cf_photo.value = '';
	await reopened.els.creditForm.listeners.submit[0]({preventDefault() {}});
	assert.doesNotMatch(reopened.els.personAvatar.innerHTML, /<img/);
	assert.equal((await kept(storage)).narrators?.['Ingrid Voss']?.photo, undefined);
});

test('a background refresh preserves the conflict check for an open author form', async () => {
	const options = {page: 'author.html', hash: '#a=Wendell+Ashcombe'};
	const local = await boot(options);
	const remote = await boot({...options, storage: local.storage});
	const submit = (page: typeof local) => page.els.creditForm.listeners.submit[0]({preventDefault() {}});

	local.els.creditEditBtn.listeners.click[0]();
	local.els.cf_bio.value = 'Local draft';
	remote.els.creditEditBtn.listeners.click[0]();
	remote.els.cf_url.value = 'https://wendell.example/';
	await submit(remote);
	await remote.saved();

	await local.run('refreshStoredCatalog()');
	await submit(local);
	await local.saved();
	assert.match(local.els.ioStatus.textContent, /Not saved: .*changed in another tab/);
	const author = local.database.records('contributors').find(record => record.name === 'Wendell Ashcombe');
	assert.equal(author?.url, 'https://wendell.example/');
});

test("author info can be added, edited and removed on the author's page, and links are checked", async () => {
	const {els, get, storage} = await boot({page: 'author.html', hash: '#a=Wendell+Ashcombe'});
	const editClick = () => els.creditEditBtn.listeners.click[0]();
	const submit = () => els.creditForm.listeners.submit[0]({preventDefault() {}});
	// Edit and Edit their books are in the header, with what is kept about them, above their books
	assert.equal(els.pageTitle.textContent, 'Wendell Ashcombe');
	assert.match(els.personBio.innerHTML, /^<p class="hint">No bio or links yet/);
	assert.equal(els.creditEditBtn.hidden, false);
	assert.equal(els.creditEditBtn.textContent, 'Edit');
	assert.match(els.creditBooksEdit.getAttribute('href')!, /^edit\.html#author=id-\d+$/);
	assert.doesNotMatch(els.creditBody.innerHTML, /aedit|sedit|author-bio/, 'their books only');
	assert.ok(!els.creditForm.classList.contains('open'), 'the form is behind Edit');
	editClick();
	assert.ok(els.creditForm.classList.contains('open'));
	assert.equal(els.creditFormTitle.textContent, 'Edit author: Wendell Ashcombe');
	assert.equal(els.creditRemoveBtn.textContent, 'Remove author');
	// no ids yet: no id field shows, and + Add an id offers every catalog
	assert.ok(els.cf_ext.children.every(div => div.hidden));
	assert.equal(els.cf_ext_add.hidden, false);
	els.cf_bio.value = '  Builds   clockwork worlds.\n\nLives by a canal. ';
	els.cf_url.value = 'wendell.example';
	submit();
	assert.match(els.creditFormError.textContent, /'url' must be a web address/);
	els.cf_url.value = 'https://wendell.example/';
	els.cf_ext_goodreads.value = 'https://hardcover.app/authors/wendell'; // pasted into the wrong field
	submit();
	assert.equal(
		els.creditFormError.textContent,
		'Not an id or address there: Goodreads: https://hardcover.app/authors/wendell.',
	);
	assert.equal(get("CATALOG.infoByName('authors').get('Wendell Ashcombe') || null"), null);
	els.cf_ext_goodreads.value = '';
	// an address gives the id; an Audible address names its site
	els.cf_ext_hardcover.value = 'https://hardcover.app/authors/wendell';
	els.cf_ext_audible.value = 'https://www.audible.co.uk/author/Wendell-Ashcombe/B0WENDELL1?ref=x';
	await submit();
	assert.ok(!els.creditForm.classList.contains('open'));
	const entry = {
		bio: 'Builds clockwork worlds.\n\nLives by a canal.',
		url: 'https://wendell.example/',
		ext: {'audible.co.uk': 'B0WENDELL1', hardcover: 'wendell'},
	};
	assert.deepEqual(get("CATALOG.infoByName('authors').get('Wendell Ashcombe')"), entry);
	assert.equal(els.personBio.innerHTML, '<p>Builds clockwork worlds.</p><p>Lives by a canal.</p>');
	assert.match(
		els.personLinks.innerHTML,
		/^<a class="authorlink" href="https:\/\/wendell\.example\/" target="_blank" rel="noopener">Website ↗<\/a>$/,
	);
	assert.match(
		els.personCatalogs.innerHTML,
		/^<a class="cat" href="https:\/\/www\.audible\.co\.uk\/author\/B0WENDELL1" target="_blank" rel="noopener"><span class="catIcon [^>]*><\/span><span><b>audible\.co\.uk<\/b> B0WENDELL1<\/span><\/a><a class="cat" href="https:\/\/hardcover\.app\/authors\/wendell" target="_blank" rel="noopener"><span class="catIcon [^>]*><\/span><span><b>Hardcover<\/b> wendell<\/span><\/a>$/,
	);
	assert.match(
		els.ioStatus.textContent,
		/^Saved Wendell Ashcombe\. Kept Hardcover's author by the name in its address/,
	);
	// kept in this browser, and loaded again with the page
	assert.deepEqual((await kept(storage)).authors['Wendell Ashcombe'], entry);
	const again = await boot({page: 'author.html', hash: '#a=Wendell+Ashcombe', storage});
	assert.deepEqual(again.get("CATALOG.infoByName('authors').get('Wendell Ashcombe')"), entry);

	// editing shows what is there; emptying every field keeps nothing about them, and they stay
	editClick();
	assert.equal(els.creditFormTitle.textContent, 'Edit author: Wendell Ashcombe');
	// only the catalogs they have an id in show their fields; + Add an id offers the others
	const shownIds = () =>
		els.cf_ext.children.filter(div => !div.hidden).map(div => div.querySelector('input')!.getAttribute('id'));
	assert.deepEqual(shownIds(), ['cf_ext_audible', 'cf_ext_hardcover']);
	assert.equal(els['cf_ext_add-hardcover'].hidden, true);
	els['cf_ext_add-goodreads'].listeners.click[0]();
	assert.deepEqual(shownIds(), ['cf_ext_audible', 'cf_ext_goodreads', 'cf_ext_hardcover']);
	assert.equal(els['cf_ext_add-goodreads'].hidden, true);
	assert.equal(els.cf_ext_hardcover.value, 'wendell');
	assert.equal(
		els.cf_ext_audible.value,
		'https://www.audible.co.uk/author/B0WENDELL1',
		'the address, so the site is kept',
	);
	for (const field of [els.cf_bio, els.cf_url, els.cf_ext_hardcover, els.cf_ext_audible]) field.value = '';
	await submit();
	await idle();
	assert.equal(get("CATALOG.infoByName('authors').get('Wendell Ashcombe') || null"), null);
	assert.equal(els.ioStatus.textContent, 'Saved Wendell Ashcombe.');
	assert.ok((await kept(storage)).authors['Marisol Quenby'], 'the other authors keep theirs');
	assert.ok(
		databaseOf(storage)
			.records('contributors')
			.some(c => c.name === 'Wendell Ashcombe'),
	);

	// an author can't be removed while a book has no other
	editClick();
	els.creditRemoveBtn.listeners.click[0]();
	assert.match(
		els.creditFormError.textContent,
		/^Wendell Ashcombe is the only author of \d+ books? \(.*\): give (them|it) another author first, or remove (them|it)\.$/,
	);
	assert.ok(get("CATALOG.books.some(b => b.authors.includes('Wendell Ashcombe'))"));
});
test("a Hardcover address in the series or info form is looked up for its number, and kept as it is when Hardcover can't be asked", async () => {
	const hc = fakeHardcover(hardcoverState());
	const setTimeout = (fn: () => unknown, ms: number) => {
		if (ms === 1000) Promise.resolve().then(fn);
		return 0;
	}; // the pause between requests
	const storage = new Map<string, string>([['audiobook-catalog-hardcover-token', 'tok-123']]);
	const {els, get} = await boot({
		page: 'author.html',
		hash: '#a=Wendell+Ashcombe',
		hardcover: hc.fetch,
		setTimeout,
		storage,
	});
	const edit = () => els.creditEditBtn.listeners.click[0]();
	const submit = () => els.creditForm.listeners.submit[0]({preventDefault() {}});
	edit();
	els.cf_ext_hardcover.value = 'https://hardcover.app/authors/wendell-ashcombe/books';
	await submit();
	assert.deepEqual(get("CATALOG.infoByName('authors').get('Wendell Ashcombe').external"), {hardcover: '4101'});
	assert.equal(
		els.ioStatus.textContent,
		'Saved Wendell Ashcombe. Found on Hardcover: Wendell Ashcombe (author 4101).',
	);
	assert.match(
		els.personCatalogs.innerHTML,
		/<a class="cat" href="https:\/\/hardcover\.app\/id\/author\/4101" target="_blank" rel="noopener"><span class="catIcon [^>]*><\/span><span><b>Hardcover<\/b> 4101<\/span><\/a>/,
	);
	assert.deepEqual(hc.sent.at(-1)!.variables, {slug: 'wendell-ashcombe'});

	// as soon as the field is left; one merged into another is that one
	edit();
	els.cf_ext_hardcover.value = 'w-ashcombe';
	await els.cf_ext_hardcover.listeners.change[0]();
	await idle();
	assert.equal(els.cf_ext_hardcover.value, '4101');
	// the address becomes the name in it when the field is left, and then the number Hardcover gives
	els.cf_ext_hardcover.value = 'https://hardcover.app/authors/wendell-ashcombe';
	const looking = els.cf_ext_hardcover.listeners.change[0]();
	els.cf_ext_hardcover.dispatch('focusout');
	assert.equal(els.cf_ext_hardcover.value, 'wendell-ashcombe');
	await looking;
	await idle();
	assert.equal(els.cf_ext_hardcover.value, '4101');
	// a number, or an address by number, is not looked up
	const asked = hc.sent.length;
	els.cf_ext_hardcover.value = 'https://hardcover.app/id/authors/4102';
	await submit();
	assert.deepEqual(get("CATALOG.infoByName('authors').get('Wendell Ashcombe').external"), {hardcover: '4102'});
	assert.equal(hc.sent.length, asked);

	// a name Hardcover has no page for is refused
	edit();
	els.cf_ext_hardcover.value = 'https://hardcover.app/authors/nobody-here';
	await submit();
	assert.equal(
		els.creditFormError.textContent,
		'Hardcover has no author at https://hardcover.app/authors/nobody-here.',
	);
	assert.deepEqual(get("CATALOG.infoByName('authors').get('Wendell Ashcombe').external"), {hardcover: '4102'});
	// when Hardcover can't be asked, the name in the address is kept, and still links to its page
	storage.set('audiobook-catalog-hardcover-token', 'expired');
	await submit();
	assert.deepEqual(get("CATALOG.infoByName('authors').get('Wendell Ashcombe').external"), {hardcover: 'nobody-here'});
	assert.match(
		els.ioStatus.textContent,
		/Kept Hardcover's author by the name in its address, as Hardcover couldn't be asked for its id \(Hardcover refused your token/,
	);
	assert.match(els.personCatalogs.innerHTML, /href="https:\/\/hardcover\.app\/authors\/nobody-here"/);

	// a series' and a publisher's likewise
	storage.set('audiobook-catalog-hardcover-token', 'tok-123');
	const index = await bootEdit('The Lantern Coast', {hardcover: hc.fetch, setTimeout, storage});
	index.els.sf_ext_hardcover.value = 'hardcover.app/series/the-lantern-coast';
	assert.ok(await saveEdit(index));
	assert.equal(index.get("CATALOG.infoByName('series').get('The Lantern Coast').external.hardcover"), '3101');
	const pub = await boot({
		page: 'publisher.html',
		hash: '#p=Kestrel+Row+Audio',
		hardcover: hc.fetch,
		setTimeout,
		storage,
	});
	pub.els.creditEditBtn.listeners.click[0]();
	await idle();
	assert.equal(
		pub.els.cf_ext_hardcover.value,
		'kestrel-row-audio-sample',
		'a name kept before stays until the form is saved',
	);
	pub.els.cf_ext_hardcover.value = 'kestrel-row-audio';
	await pub.els.creditForm.listeners.submit[0]({preventDefault() {}});
	await idle();
	assert.equal(pub.get("CATALOG.infoByName('publishers').get('Kestrel Row Audio').external.hardcover"), '5101');
});
test('an author can be renamed from their form, on every book, keeping their id; a narrator renamed to another joins them', async () => {
	const {ctx, els, get, storage} = await boot({page: 'author.html', hash: '#a=Wendell+Ashcombe'});
	const submit = () => els.creditForm.listeners.submit[0]({preventDefault() {}});
	const count = demoBooks.filter(b => b.a.includes('Wendell Ashcombe')).length;
	await kept(storage);
	const authorId = databaseOf(storage)
		.records('contributors')
		.find(c => c.name === 'Wendell Ashcombe').id;
	els.creditEditBtn.listeners.click[0]();
	assert.equal(els.cf_name.value, 'Wendell Ashcombe');
	// an author's name can't be read as several
	els.cf_name.value = 'Ashcombe, Wendell';
	await submit();
	assert.match(els.creditFormError.textContent, /would be read as several authors/);
	els.cf_name.value = '   ';
	await submit();
	assert.equal(els.creditFormError.textContent, 'Give the author a name.');
	els.cf_name.value = '  Wendell  P. Ashcombe ';
	await submit();
	await idle();
	assert.ok(!els.creditForm.classList.contains('open'));
	assert.equal(els.ioStatus.textContent, `Renamed Wendell Ashcombe to Wendell P. Ashcombe on ${count} books.`);
	assert.equal(ctx.location.hash, `#a=${authorId}`, 'the address names them by id, not by the old name');
	assert.equal(els.pageTitle.textContent, 'Wendell P. Ashcombe');
	const saved = await kept(storage);
	assert.equal(saved.books.filter((b: any) => b.a.includes('Wendell P. Ashcombe')).length, count);
	assert.ok(!saved.books.some((b: any) => b.a.includes('Wendell Ashcombe')));
	assert.deepEqual(
		databaseOf(storage)
			.records('contributors')
			.filter(c => c.name === 'Wendell P. Ashcombe')
			.map(c => c.id),
		[authorId],
	);

	// renaming a narrator to one the catalog has takes a second Save, and joins them
	// a box set is counted apart from the books
	const both = demoBooks.filter(
		b =>
			!/^\d+-\d+$/.test(b.sn || '') &&
			(b.e || []).some((ed: any) =>
				(ed.n || []).some((n: string) => n === 'Dana Whitlock' || n === 'Ingrid Voss'),
			),
	).length;
	const narrator = await boot({page: 'narrator.html', hash: '#n=Dana+Whitlock', storage});
	const ingrid = databaseOf(storage)
		.records('contributors')
		.find(c => c.name === 'Ingrid Voss').id;
	narrator.els.creditEditBtn.listeners.click[0]();
	narrator.els.cf_name.value = 'Ingrid Voss';
	narrator.els.cf_bio.value = 'Reads everything.';
	await narrator.els.creditForm.listeners.submit[0]({preventDefault() {}});
	await idle();
	assert.ok(narrator.els.creditForm.classList.contains('open'));
	assert.match(
		narrator.els.creditFormError.textContent,
		/^There is already a narrator called Ingrid Voss\. Press Save again to join them/,
	);
	assert.ok(narrator.get("CATALOG.books.some(b => b.editions.some(ed => ed.narrators.includes('Dana Whitlock')))"));
	await narrator.els.creditForm.listeners.submit[0]({preventDefault() {}});
	await idle();
	assert.ok(!narrator.els.creditForm.classList.contains('open'));
	assert.equal(narrator.ctx.location.hash, `#n=${ingrid}`);
	// what the form has wins; what Ingrid Voss had fills in the rest
	assert.deepEqual(narrator.get("CATALOG.infoByName('narrators').get('Ingrid Voss')"), {
		bio: 'Reads everything.',
		url: 'https://example.com/',
		ext: {hardcover: 'ingrid-voss-sample'},
	});
	assert.match(narrator.els.subtitle.textContent, new RegExp(`^${both} audiobooks`));
	const joined = await kept(storage);
	assert.ok(!joined.books.some((b: any) => (b.e || []).some((ed: any) => (ed.n || []).includes('Dana Whitlock'))));
	assert.deepEqual(
		databaseOf(storage)
			.records('contributors')
			.filter(c => c.name === 'Ingrid Voss')
			.map(c => c.id),
		[ingrid],
	);
	assert.ok(
		!databaseOf(storage)
			.records('contributors')
			.some(c => c.name === 'Dana Whitlock'),
	);
	assert.equal(get('SHOWN'), authorId);
});
test('a narrator or publisher can be edited on their page, with links checked, and removed from their books', async () => {
	const {els, get, storage} = await boot({page: 'narrator.html', hash: '#n=Tobias+Frane'});
	const submit = () => els.creditForm.listeners.submit[0]({preventDefault() {}});
	assert.match(els.personBio.innerHTML, /No bio or links yet/);
	assert.equal(els.creditBooksEdit.hidden, true, "Edit their books is an author's");
	els.creditEditBtn.listeners.click[0]();
	await idle();
	assert.equal(els.creditFormTitle.textContent, 'Edit narrator: Tobias Frane');
	assert.equal(els.creditSaveBtn.textContent, 'Save narrator');
	els.cf_bio.value = 'Reads sea stories.';
	els.cf_ext_audible.value = 'https://www.goodreads.com/author/show/1.Tobias';
	submit();
	assert.match(els.creditFormError.textContent, /Not an id or address there: Audible: https:\/\/www\.goodreads\.com/);
	els.cf_ext_audible.value = 'https://www.audible.com/search?searchNarrator=Tobias+Frane';
	submit();
	assert.deepEqual(get("CATALOG.infoByName('narrators').get('Tobias Frane')"), {
		bio: 'Reads sea stories.',
		ext: {'audible.com': 'Tobias Frane'},
	});
	assert.deepEqual((await kept(storage)).narrators['Tobias Frane'], {
		bio: 'Reads sea stories.',
		ext: {'audible.com': 'Tobias Frane'},
	});
	assert.equal(els.personBio.innerHTML, '<p>Reads sea stories.</p>');
	assert.match(
		els.personCatalogs.innerHTML,
		/^<a class="cat" href="https:\/\/www\.audible\.com\/search\?searchNarrator=Tobias%20Frane" target="_blank" rel="noopener"><span class="catIcon [^>]*><\/span><span><b>audible\.com<\/b> Tobias Frane<\/span><\/a>$/,
	);
	assert.equal(els.personLinks.hidden, true, 'no site of their own');
	assert.equal(els.ioStatus.textContent, 'Saved Tobias Frane.');

	// Remove narrator warns first, then takes them off the editions they read
	const read = demoBooks.filter(b => (b.e || []).some((ed: any) => (ed.n || []).includes('Tobias Frane'))).length;
	assert.ok(read > 0);
	els.creditEditBtn.listeners.click[0]();
	await idle();
	els.creditRemoveBtn.listeners.click[0]();
	assert.equal(
		els.creditFormError.textContent,
		`This takes Tobias Frane off ${read} book${read > 1 ? 's' : ''}' editions, which stay in the catalog, and removes them. Press Remove narrator again to do it.`,
	);
	els.creditRemoveBtn.listeners.click[0]();
	await idle();
	assert.equal(els.ioStatus.textContent, `Removed Tobias Frane from ${read} book${read > 1 ? 's' : ''}.`);
	assert.match(
		els.creditBody.innerHTML,
		/Tobias Frane was removed\. <a href="people\.html#narrators">All narrators<\/a>/,
	);
	for (const part of ['personBio', 'personCatalogs', 'creditEditBtn']) assert.equal(els[part].hidden, true, part);
	const saved = await kept(storage);
	assert.equal(saved.books.length, demoBooks.length);
	assert.ok(!saved.books.some((b: any) => (b.e || []).some((ed: any) => (ed.n || []).includes('Tobias Frane'))));
	assert.equal('Tobias Frane' in saved.narrators, false);
	assert.ok(
		!databaseOf(storage)
			.records('contributors')
			.some(c => c.name === 'Tobias Frane'),
	);

	// a publisher's page shows what the demo data keeps about it
	const pub = await boot({page: 'publisher.html', hash: '#p=Kestrel+Row+Audio'});
	assert.match(pub.els.personBio.innerHTML, /Kestrel Row Audio is a small audiobook studio/);
	assert.match(
		pub.els.personCatalogs.innerHTML,
		/<a class="cat" href="https:\/\/hardcover\.app\/publishers\/[^"]*" target="_blank" rel="noopener">/,
	);
	assert.equal(pub.els.cf_ext_hardcover.getAttribute('placeholder'), 'id or address');
	assert.equal(pub.els.cf_ext_hardcover.getAttribute('title'), 'id, or its address on hardcover.app');
	assert.ok(!pub.els.cf_ext.innerHTML.includes('cf_ext_goodreads'), 'Goodreads has no publisher pages');
});
test('Check on Tidy up lists problems as the page opens and again when asked', async () => {
	const mine = JSON.stringify([
		{t: 'Old Favorite', a: ['Ann Vale'], e: [{ext: {'audible.com': 'B0OLD00001'}}]},
		{t: 'Far Away', a: ['Ann Vale'], s: 'Elsewhere', sn: '1'},
	]);
	const info = JSON.stringify({Nowhere: {total: 3, status: 'ongoing'}, Elsewhere: {status: 'complete'}});
	const {els, run} = await boot({page: 'tidy.html', files: {'books.json': mine, 'series-info.json': info}});
	// checked as the page opens, in its own section, and said in the summary
	const report = els.checkBody.innerHTML;
	assert.match(
		report,
		/2 books; 2 series, 1 with a released total; 1 author, 0 narrators, 0 publishers, 0 with a bio or links\./,
	);
	assert.match(report, /<p class="checkClean">No problems found\.<\/p>/);
	assert.match(
		els['tidy-check'].innerHTML,
		/<span class="tidyCount ok" aria-hidden="true">✓<\/span><span class="tidyText"><b>Check found no errors<\/b><small>Nothing needs a look<\/small><\/span><a class="btn small" href="#check">Open<\/a>/,
	);
	// Check again checks the catalog as it is now, warnings under their heading
	run("CATALOG.books[0].read = ['2024-05-01', '2023-01-01']");
	els.checkBtn.listeners.click[0]();
	assert.match(
		els.checkBody.innerHTML,
		/<section class="checkGroup warnings"><h3>Needs a look \(1\)<\/h3><ul><li>book #0 \('Old Favorite'\): dates listened \['2024-05-01', '2023-01-01'\] are not in order/,
	);
	assert.match(els['tidy-check'].innerHTML, /<small>1 warning to look at<\/small>/);
	assert.match(els.ioStatus.textContent, /^Checked again\./);
});
test('Box sets on Tidy up previews moving an edition from its titles to a new collection', async () => {
	const set = {ext: {'audible.com': 'B0SET00001'}};
	const mine = JSON.stringify([
		{t: 'Gull Isle', a: ['Ann Vale'], s: 'Gull Isle', sn: '1', e: [set]},
		{t: 'Second Tide', a: ['Ann Vale'], s: 'Gull Isle', sn: '2', e: [set]},
	]);
	const {els, get} = await boot({page: 'tidy.html', files: {'books.json': mine}});
	assert.match(
		els['tidy-boxsets'].innerHTML,
		/<span class="tidyCount plain">3<\/span><span class="tidyText"><b>Box set repairs<\/b>/,
	);
	assert.equal(els.boxSetsState.textContent, 'Adds 1 book. Removes 2 collection editions from individual books.');
	assert.equal(els.subtitle.textContent, '3 things to look at among 2 audiobooks');
	assert.equal(sheet(els).open, false);
	els['tidy-boxsets'].querySelector('button')!.dispatch('click');
	await idle();
	assert.deepEqual(sheet(els), {open: true, catalog: null, step: 'review'}, 'full screen, at Review');
	assert.equal(els.importPreviewTitle.textContent, 'Box sets');
	assert.match(els.importPreviewBody.innerHTML, /New books: 1/);
	assert.match(els.importPreviewBody.innerHTML, /Collection editions to remove from individual books: 2/);
	assert.match(els.importPreviewBody.innerHTML, /Second Tide .* stays on Gull Isle, Books 1-2/);
	assert.equal(get('CATALOG.books.length'), 2, 'nothing changes before it is confirmed');
	assert.deepEqual(get('CATALOG.books.map(b => b.editions.length)'), [1, 1]);
	assert.equal(els.importConfirm.textContent, 'Apply changes');
	els.importConfirm.listeners.click[0]();
	await idle();
	assert.equal(sheet(els).open, false);
	assert.deepEqual(get('CATALOG.books[2]'), {
		t: 'Gull Isle, Books 1-2',
		a: ['Ann Vale'],
		s: 'Gull Isle',
		sn: '1-2',
		e: [set],
	});
	assert.deepEqual(get('CATALOG.books.map(b => b.editions.length)'), [0, 0, 1]);
	assert.match(els.ioStatus.textContent, /Added 1 book. Removed 2 collection editions from individual books./);
	assert.equal(
		els.subtitle.textContent,
		'Nothing to look at among 3 audiobooks: Gaps, below, shows what could still be filled in',
	);
	els.boxSetsBtn.listeners.click[0]();
	await idle();
	assert.match(els.importPreviewBody.innerHTML, /No box set repairs needed/);
	assert.equal(els.importConfirm.style.display, 'none');
	assert.equal(els.importCancel.textContent, 'Close');
	els.importConfirm.listeners.click[0](); // nothing to add: a stray click adds nothing
	assert.equal(get('CATALOG.books.length'), 3);
});
test('Box sets can apply removals alone and stores the collection edition on the collection only', async () => {
	const edition = {ext: {'audible.com': 'B0SET00001'}};
	const author = {a: ['Ann Vale'], s: 'Gull Isle'};
	const {els, get, storage} = await boot({
		page: 'tidy.html',
		files: {
			'books.json': JSON.stringify([
				{...author, t: 'First Tide', sn: '1', e: [edition]},
				{...author, t: 'Second Tide', sn: '2', e: [edition], r: ['2025']},
				{...author, t: 'Gull Isle, Books 1-2', sn: '1-2', e: [edition]},
			]),
		},
	});
	els.boxSetsBtn.listeners.click[0]();
	await idle();
	assert.equal(els.importConfirm.textContent, 'Apply changes');
	const id = get('CATALOG.books[2].editions[0].id');
	els.importConfirm.listeners.click[0]();
	await idle();
	const reopened = await boot({page: 'tidy.html', storage});
	assert.deepEqual(reopened.get('CATALOG.books.map(b => [b.title, b.editions.length, b.read])'), [
		['First Tide', 0, []],
		['Second Tide', 0, ['2025']],
		['Gull Isle, Books 1-2', 1, []],
	]);
	assert.equal(reopened.get('CATALOG.books[2].editions[0].id'), id);
	const collection = await boot({
		page: 'book.html',
		hash: '#book=' + reopened.get('CATALOG.books[2].id'),
		storage,
	});
	assert.match(collection.els.results.innerHTML, /In this box set.*First Tide.*Second Tide/);
});
test('a browser that prefers British English sees "catalogue"; any other sees "catalog", and the data is never respelled', async () => {
	const titled = JSON.stringify([{t: 'The Catalog of Stars', a: ['Ann Vale'], e: [{ext: {'audible.com': 'B1'}}]}]);
	for (const page of ALL_PAGES) {
		const {ctx} = await boot({
			page,
			hash: PAGE_HASH[page] || '',
			languages: ['sv-SE', 'en-GB'],
			files: {'books.json': titled},
		});
		await idle();
		assert.match(ctx.document.title, /Audiobook Catalogue$/, page);
		// (the body holds what the page drew too; the Hardcover scope read:catalog is a name, and stays, and so does the book's title)
		assert.ok(
			!/(?<!:)\b[Cc]atalog\b/.test(ctx.document.body.innerHTML.replace(/The Catalog of Stars/g, '')),
			`${page} has no American spelling left`,
		);
		assert.match(ctx.document.body.innerHTML, /<span class="brandName">Audiobook Catalogue<\/span>/, page);
	}
	const uk = await boot({page: 'import.html', languages: ['en-AU'], files: {'books.json': titled}});
	await idle();
	assert.equal(uk.els.subtitle.textContent, '1 audiobooks in the catalogue');
	const app = await boot({
		page: 'library.html',
		hash: '#view=books',
		languages: ['en-GB'],
		files: {'books.json': titled},
	});
	await idle();
	assert.match(app.els.results.innerHTML, /The Catalog of Stars/);
	assert.equal(app.ctx.document.title, 'Library · Audiobook Catalogue');
	const book = await boot({
		page: 'book.html',
		hash: '#book=The+Catalog+of+Stars',
		languages: ['en-GB'],
		storage: app.storage,
	});
	assert.equal(book.ctx.document.title, 'The Catalog of Stars — Audiobook Catalogue', 'a title is data');

	const us = await boot({page: 'import.html', languages: ['fr-FR', 'fr'], files: {'books.json': titled}});
	await idle();
	assert.equal(us.els.subtitle.textContent, '1 audiobooks in the catalog');
	assert.match(us.ctx.document.title, /Audiobook Catalog$/);
	assert.match(us.ctx.document.body.innerHTML, /<span class="brandName">Audiobook Catalog<\/span>/);
});
test("dates listened are written in words in the browser's language, as much of them as is kept", async () => {
	const books = JSON.stringify([
		{t: 'Fenwater', a: ['Ann Vale'], r: ['2022', '2023-06-02', '2024-02'], e: [{len: 125}]},
		{t: 'Gull Light', a: ['Ann Vale'], cr: {since: '2026-11-18', at: 600}, e: [{len: 125}]},
	]);
	// the Library's list of books, where each is a card
	const us = await boot({
		page: 'library.html',
		hash: '#view=books',
		files: {'books.json': books},
		storage: listLayout(),
	});
	assert.match(us.els.results.innerHTML, /<div class="read">Listened 2022, June 2, 2023, and February 2024<\/div>/);
	assert.match(
		us.els.results.innerHTML,
		/<div class="reading">Listening now since November 18, 2026, at 0:10:00 \(8%\)<\/div>/,
	);
	const uk = await boot({
		page: 'library.html',
		hash: '#view=books',
		files: {'books.json': books},
		languages: ['en-GB'],
		storage: listLayout(),
	});
	assert.match(uk.els.results.innerHTML, /<div class="read">Listened 2022, 2 June 2023 and February 2024<\/div>/);
	const sv = await boot({
		page: 'library.html',
		hash: '#view=books',
		files: {'books.json': books},
		languages: ['sv-SE'],
		storage: listLayout(),
	});
	assert.match(sv.els.results.innerHTML, /<div class="read">Listened 2022, 2 juni 2023 och februari 2024<\/div>/);
	// a book's page: its timeline newest first, and the facts
	const page = await bootBook('Fenwater', {files: {'books.json': books}});
	assert.match(
		page.els.results.innerHTML,
		/<ol class="hist"><li><b>February 2024<\/b><\/li><li><b>June 2, 2023<\/b><\/li><li><b>2022<\/b><\/li><\/ol>/,
	);
	assert.match(page.els.results.innerHTML, /<div><dt>Last Feb 2024<\/dt><dd>3 times<\/dd><\/div>/);
	assert.match(page.els.results.innerHTML, /<div><dt>Length<\/dt><dd>2 h 5 m<\/dd><\/div>/);
});
test('the Edit and credit pages respell their notes and confirmations, but never the names in them', async () => {
	const books = JSON.stringify([
		{t: 'Catalog One', a: ['Catalog Vale'], s: 'Catalog Saga', sn: '1', e: [{n: ['Catalog Reed']}]},
		{t: 'Catalog Two', a: ['Catalog Vale'], s: 'Catalog Saga', sn: '2'},
	]);
	const options = {languages: ['en-GB'], files: {'books.json': books}};
	// the note under a names field, and the status after saving
	const edit = await bootEditBook('Catalog One', options);
	edit.els.b0_a.value = 'Catalog Vale, Catalog Wen';
	edit.els.b0_a.dispatch('input');
	assert.equal(edit.els.b0_aNew.textContent, 'New author: Catalog Wen, added to the catalogue when this is saved.');
	typeIn(edit.els, 'b0_a', 'Catalog Vale, Catalog Wen');
	assert.equal(await saveEdit(edit), true);
	assert.match(edit.els.ioStatus.textContent, / New in the catalogue: the author Catalog Wen\.$/);
	// Remove book and Remove series
	const book = await bootEditBook('Catalog Two', {...options, storage: edit.storage});
	book.els.bookRemoveBtn.listeners.click[0]();
	assert.equal(
		book.els.bookRemoveNote.textContent,
		'This takes Catalog Two out of the catalogue, and imports will skip it. Press Remove book again to do it.',
	);
	const series = await bootEdit('Catalog Saga', {...options, storage: edit.storage});
	series.els.seriesRemoveBtn.listeners.click[0]();
	assert.equal(
		series.els.seriesFormError.textContent,
		'This takes Catalog Saga off its 2 books, which stay in the catalogue without a series or a number in it, and removes the series. Press Remove series again to do it.',
	);
	// Remove narrator
	const narrator = await boot({...options, page: 'narrator.html', hash: '#n=Catalog+Reed', storage: edit.storage});
	await idle();
	narrator.els.creditEditBtn.listeners.click[0]();
	await idle();
	narrator.els.creditRemoveBtn.listeners.click[0]();
	assert.equal(
		narrator.els.creditFormError.textContent,
		"This takes Catalog Reed off 1 book' editions, which stay in the catalogue, and removes them. Press Remove narrator again to do it.",
	);
});
test("a module's messages are respelled for a British browser, but the titles in them never are", async () => {
	const mine = JSON.stringify([{t: 'Catalog Notes', a: ['Ann Vale'], r: ['2024-05-01', '2023-01-01']}]);
	const state = hardcoverState();
	// a book on the Read shelf that Hardcover has no author for is skipped, and the comparison says so
	state.books[90] = {id: 90, title: 'Catalog Days', contributions: []};
	state.shelf.push({id: 3, book_id: 90, status_id: 3, user_book_reads: []});
	const hc = fakeHardcover(state);
	const setTimeout = (fn: () => unknown, ms: number) => {
		if (ms === 1000) Promise.resolve().then(fn);
		return 0;
	};
	const storage = new Map<string, string>([['audiobook-catalog-hardcover-token', 'tok-123']]);
	const options = {languages: ['en-GB'], files: {'books.json': mine}, storage};
	// Check's warning, on Tidy up, names the book by its title, as it is
	const tidy = await boot({...options, page: 'tidy.html'});
	assert.match(
		tidy.els.checkBody.innerHTML,
		/book #0 \('Catalog Notes'\): dates listened \['2024-05-01', '2023-01-01'\] are not in order/,
	);
	assert.doesNotMatch(tidy.els.checkBody.innerHTML, /Catalogue Notes/);
	const {els} = await boot({...options, page: 'import.html', hardcover: hc.fetch, setTimeout});
	// the comparison's summary is the sync's, and so is its warning, with Hardcover's title in it
	await els.hardcoverCompareBtn.listeners.click[0]();
	await idle();
	const html = els.importPreviewBody.innerHTML;
	assert.match(html, /^<p>2 books on your Hardcover Read shelf \(took 0:00\)<\/p>/);
	assert.match(html, /'Catalog Days': no author on Hardcover, skipped/);
	assert.doesNotMatch(html, /Catalogue Days/);
	assert.match(html, /the same as in this catalogue/, "the page's own text is respelled");
});
// ------------------------------------------------------------------ a page holds only what it shows
const SAGAS = JSON.stringify([
	...['1', '2', '3'].map(n => ({t: `Gull ${n}`, a: ['Ann Vale'], s: 'Gull Isle', sn: n, e: [{n: ['Cy Hale']}]})),
	...['1', '2', '3', '4', '5'].map(n => ({t: `Fern ${n}`, a: ['Bo Reed'], s: 'Fern Saga', sn: n})),
]);
// A browser that has the catalog in IndexedDB already, and a page booted on it that has read nothing yet.
async function movedIn(files: any, options = {}) {
	const storage = new Map<string, string>();
	await boot({storage, files});
	await kept(storage);
	databaseOf(storage).resetReads();
	return boot({storage, files: null, ...options});
}
test("the Library's series read only the first three books of each card, its list none, and a series page only that series' books", async () => {
	const {ctx, get, database, storage} = await movedIn({'books.json': SAGAS});
	await idle();
	assert.deepEqual(seriesNames(ctx.document.getElementById('results').innerHTML), ['Fern Saga', 'Gull Isle']);
	assert.equal(database.reads('books'), 6, 'the covers its cards fan out');
	assert.deepEqual(get('CATALOG.books.map(b => b.title)').sort(), [
		'Fern 1',
		'Fern 2',
		'Fern 3',
		'Gull 1',
		'Gull 2',
		'Gull 3',
	]);
	// as a list there are no covers, so the series' records are all it reads
	database.resetReads();
	const list = await boot({storage: listLayout(storage), files: null});
	await idle();
	assert.deepEqual(seriesNames(list.els.results.innerHTML), ['Fern Saga', 'Gull Isle']);
	assert.equal(database.reads('books'), 0);
	assert.equal(list.get('CATALOG.books.length'), 0);
	const series = await boot({
		page: 'series.html',
		hash: `#series=${seriesIdOf(get, 'Gull Isle')}`,
		storage,
		files: null,
	});
	await idle();
	assert.equal(database.reads('books'), 3);
	assert.deepEqual(series.get('CATALOG.books.map(b => b.title)'), ['Gull 1', 'Gull 2', 'Gull 3']);
});
test('Home reads the series records and only the books it shows', async () => {
	const books: any[] = [
		...['1', '2', '3', '4'].map(n => ({t: `Gull ${n}`, a: ['Ann Vale'], s: 'Gull Isle', sn: n})),
		...['1', '2', '3', '4', '5'].map(n => ({t: `Fern ${n}`, a: ['Bo Reed'], s: 'Fern Saga', sn: n})),
		...Array.from({length: 14}, (_, i) => ({t: `Pebble ${i + 1}`, a: ['Cy Hale'], r: [`20${10 + i}`]})),
	];
	books[0].r = ['2025-05-01'];
	books[1].cr = {since: '2026-11-01'};
	books[2].ls = books[3].ls = false;
	const info = {'Gull Isle': {total: 6, reading: 'reading'}, 'Fern Saga': {reading: 'waiting'}};
	const {els, get, database} = await movedIn(
		{'books.json': JSON.stringify(books), 'series-info.json': JSON.stringify(info)},
		{page: 'index.html'},
	);
	await idle();
	assert.equal(els.results.querySelector('.nowTitle')!.textContent, 'Gull 2');
	assert.deepEqual(
		els.results
			.querySelector('section.upNext')!
			.querySelectorAll('.homeRowTitle')
			.map(t => t.textContent),
		['Gull 3'],
	);
	assert.deepEqual(
		els.results
			.querySelector('section.missingBooks')!
			.querySelectorAll('.homeRowTitle')
			.map(t => t.textContent),
		['Fern Saga', 'Gull Isle, books 5–6'],
	);
	assert.equal(els.results.querySelector('section.recent')!.querySelectorAll('.tile').length, 10, 'a page of them');
	// the book listened to, the next one, and the ten finished last: never the whole catalog
	assert.equal(database.reads('books'), 12);
	assert.equal(get('CATALOG.books.length'), 12);
	assert.ok(!get('CATALOG.books.map(b => b.title)').includes('Gull 4'));
});
test("the Library's series show 24 cards at a time, and Show more reads the next ones' covers", async () => {
	const books = Array.from({length: 30}, (_, i) => ({
		t: `Stone ${i + 1}`,
		a: ['Ann Vale'],
		s: `Saga ${String(i + 1).padStart(2, '0')}`,
		sn: '1',
	}));
	const {els, database} = await movedIn({'books.json': JSON.stringify(books)});
	await idle();
	assert.equal(seriesNames(els.results.innerHTML).length, 24);
	assert.equal(els.resultCount.textContent, '24 of 30 series shown');
	assert.equal(database.reads('books'), 24);
	const more = els.results.querySelector('#showMore')!;
	assert.equal(more.textContent, 'Show 6 more');
	more.dispatch('click');
	await idle();
	assert.equal(seriesNames(els.results.innerHTML).length, 30);
	assert.equal(els.resultCount.textContent, '30 series');
	assert.equal(database.reads('books'), 30, "only the new cards' books");
});
test('links to authors, narrators and publishers carry the id they are stored under, from pages that hold no book', async () => {
	const books = JSON.stringify([
		...['1', '2'].map(n => ({
			t: `Gull ${n}`,
			a: ['Ann Vale', 'Di Moss'],
			s: 'Gull Isle',
			sn: n,
			e: [{n: ['Cy Hale'], p: 'Tern Press'}],
		})),
		{t: 'Fern 1', a: ['Bo Reed'], s: 'Fern Saga', sn: '1'},
	]);
	// read as they are, not with readable(): it names an id the page made up as well
	const linked = (html: string, key: string) =>
		[...html.matchAll(new RegExp(`#${key}=([^"&]+)">([^<]+)</a>`, 'g'))].map(([, id, name]) => [
			decodeURIComponent(id),
			name,
		]);
	const overview = await movedIn({'books.json': books});
	await idle();
	const stored = (kind: string) =>
		overview.database
			.records('contributors')
			.filter(c => c.kind === kind)
			.map(c => [c.id, c.name]);
	assert.deepEqual(
		linked(overview.els.results.innerHTML, 'a').sort(),
		stored('author').sort(),
		'the series overview',
	);
	for (const [hash, key, kind] of [
		['#authors', 'a', 'author'],
		['#narrators', 'n', 'narrator'],
		['#publishers', 'p', 'publisher'],
	]) {
		const {els} = await boot({page: 'people.html', hash, storage: overview.storage, files: null});
		await idle();
		assert.deepEqual(linked(els.creditBody.innerHTML, key).sort(), stored(kind).sort(), hash);
	}
});
test('all books shows 50 at a time, and Show more reads the next ones', async () => {
	const books = Array.from({length: 60}, (_, i) => ({
		t: `Pebble ${String(i + 1).padStart(2, '0')}`,
		a: ['Ann Vale'],
	}));
	const {els, get, database} = await movedIn(
		{'books.json': JSON.stringify(books)},
		{page: 'library.html', hash: '#view=books'},
	);
	await idle();
	assert.equal(cards(els.results.innerHTML), 50);
	assert.equal(els.resultCount.textContent, '50 of 60 shown');
	assert.equal(get('CATALOG.books.length'), 50, 'the page holds only the books it shows');
	assert.equal(database.reads('books'), 50);
	const more = els.results.querySelector('#showMore')!;
	assert.equal(more.textContent, 'Show 10 more');
	more.dispatch('click');
	await idle();
	assert.equal(cards(els.results.innerHTML), 60);
	assert.equal(els.resultCount.textContent, '60 shown');
	assert.equal(els.results.querySelector('#showMore'), null);
	assert.equal(database.reads('books'), 60, 'only the books not read yet');
});
test('an edit on a page that holds some books keeps every other record, and the counts follow', async () => {
	const {ctx, els, storage, database} = await movedIn(
		{'books.json': SAGAS},
		{page: 'edit.html', hash: '#book=Gull+3'},
	);
	await idle();
	await ctx.ASKING;
	assert.equal(database.reads('books'), 2, 'only the book shown (found by the title in the address, then read)');
	els.b0_s.value = 'Fern Saga';
	typeIn(els, 'b0_sn', '6');
	assert.equal(await saveEdit({els}), true);
	const books = (await kept(storage)).books;
	assert.equal(books.length, 8);
	assert.deepEqual(
		books.find((b: any) => b.t === 'Fern 4'),
		{t: 'Fern 4', a: ['Bo Reed'], s: 'Fern Saga', sn: '4'},
		'a book the page never read',
	);
	assert.deepEqual(books.find((b: any) => b.t === 'Gull 3').s, 'Fern Saga');
	const count = (store: any) =>
		Object.fromEntries(database.records(store).map(x => [x.name, [x.bookCount, x.seriesCount]]));
	assert.deepEqual(count('series'), {'Fern Saga': [6, undefined], 'Gull Isle': [2, undefined]});
	assert.deepEqual(count('contributors'), {'Ann Vale': [3, 2], 'Bo Reed': [5, 1], 'Cy Hale': [3, 2]});
	assert.equal(database.records('credits').length, 8 + 3);

	// a series whose last books are removed stays, as an entry of its own
	for (const title of ['Gull 1', 'Gull 2']) await removeBook(title, {storage, files: null});
	assert.deepEqual(count('series'), {'Fern Saga': [6, undefined], 'Gull Isle': [0, undefined]});
	assert.deepEqual(count('contributors'), {'Ann Vale': [1, 1], 'Bo Reed': [5, 1], 'Cy Hale': [1, 1]});
	assert.equal((await kept(storage)).books.length, 6);
});
test("Tidy up's count of possible duplicates is kept with the revision it was counted at, and counted again once the catalog changed", async () => {
	const books = JSON.stringify([
		{t: 'Ledger', a: ['Priya Ostrander']},
		{t: 'Ledger', a: ['Priya Ostrander'], r: ['2024']},
		{t: 'Other', a: ['Ann Vale']},
	]);
	const {els, run, storage, database} = await movedIn({'books.json': books}, {page: 'people.html'});
	await idle();
	assert.equal(els.dupCount.textContent, '1');
	assert.equal(database.reads('books'), 0, 'the count kept is shown without reading the books');
	const revision = () => database.records('meta').find(m => m.key === 'revision').value;
	assert.equal(database.records('meta').find(m => m.key === 'duplicates').revision, revision());

	// a page holding the whole catalog keeps the count with each save; one that holds some counts it after
	const dup = await boot({page: 'tidy.html', storage});
	await dup.run("CATALOG.books.push(new Book({ title: 'Other', authors: ['Ann Vale'] })); persist();");
	assert.deepEqual(
		database.records('meta').find(m => m.key === 'duplicates'),
		{key: 'duplicates', value: 2, revision: revision()},
	);
	await run('updateNav()');
	await idle();
	assert.equal(els.dupCount.textContent, '2');
	// a page that holds some books counts again after its save, reading every book, and keeps the count
	const home = await boot({page: 'library.html', hash: '#view=books', storage});
	database.resetReads();
	await home.run(
		"CATALOG.books.push(new Book({ title: 'Ledger', authors: ['Ann Vale'] }), new Book({ title: 'Ledger', authors: ['Ann Vale'] })); persist();",
	);
	await idle();
	assert.equal(home.els.dupCount.textContent, '3');
	assert.ok(database.reads('books') >= 6, 'every book was read to count them');
	assert.deepEqual(
		database.records('meta').find(m => m.key === 'duplicates'),
		{key: 'duplicates', value: 3, revision: revision()},
	);
	database.resetReads();
	const next = await boot({page: 'people.html', storage});
	await idle();
	assert.equal(next.els.dupCount.textContent, '3');
	assert.equal(database.reads('books'), 0);
});
test("People reads no book, and an author's page only their books", async () => {
	const {els, database, readable, storage} = await movedIn({'books.json': SAGAS}, {page: 'people.html'});
	await idle();
	assert.match(readable(els.creditBody.innerHTML), /Ann Vale<\/a><span class="personMeta">3 books<\/span>/);
	assert.equal(els.subtitle.textContent, '2 authors across 8 audiobooks');
	assert.equal(database.reads('books'), 0);
	const bo = await boot({page: 'author.html', hash: '#a=Bo+Reed', storage, files: null});
	await idle();
	assert.equal(bo.els.subtitle.textContent, '5 audiobooks in 1 series');
	assert.equal(database.reads('books'), 5);
});
// ------------------------------------------------------------------ insights
// Listens relative to the year it is now, so the page's This year holds whenever the tests run.
const YEAR = new Date().getFullYear();
const LISTENED = JSON.stringify([
	{
		t: 'Tide One',
		a: ['Ann Vale'],
		s: 'Tides',
		sn: '1',
		g: ['Fantasy'],
		r: [`${YEAR - 2}-06-02`, `${YEAR}-01-09`],
		e: [{len: 600, n: ['Cy Hale']}],
	},
	{
		t: 'Tide Two',
		a: ['Ann Vale'],
		s: 'Tides',
		sn: '2',
		g: ['Fantasy', 'Cozy'],
		r: [String(YEAR - 2)],
		e: [{n: ['Cy Hale']}],
	},
	// listened to, the date unknown
	{t: 'Salt Song', a: ['Bo Reyes'], g: ['Mystery'], e: [{len: 300, n: ['Dee Holt']}]},
	// listened to for the first time now: not yet
	{t: 'Gull Hymn', a: ['Bo Reyes'], g: ['Mystery'], cr: {at: 60}, e: [{n: ['Dee Holt']}]},
]);
test('Insights sums up your listening: listens and hours by year, and who and what you listened to, reading only the books with a date', async () => {
	const {els, get, database, readable} = await movedIn({'books.json': LISTENED}, {page: 'insights.html'});
	await idle();
	assert.equal(els.subtitle.textContent, '3 listens with a date, in 2 books');
	const figure = (id: string) => els.results.querySelector(`#${id}`)!.children.map((el: any) => el.textContent);
	assert.deepEqual(figure('figListens'), ['3', `listens with a date, ${YEAR - 2} to ${YEAR}`]);
	assert.deepEqual(figure('figHours'), [
		'20 h',
		'listened, where the length is known',
		'1 listen of unknown length left out',
	]);
	assert.deepEqual(figure('figYear'), ['1', `listen in ${YEAR}`, '10 hours listened']);
	// a bar a year, newest first (the row's right end), each said in words; this year marked
	const bars = (id: string) =>
		els.results
			.querySelector(`#${id}`)!
			.children.map((li: any) => [
				li.className,
				li.querySelector('.visuallyHidden').textContent,
				li.querySelector('.barFill').getAttribute('style'),
			]);
	assert.deepEqual(bars('listensYears'), [
		['yearBar now', `${YEAR}: 1 listen`, 'height: 50%'],
		['yearBar', `${YEAR - 1}: 0 listens`, 'height: 0%'],
		['yearBar', `${YEAR - 2}: 2 listens`, 'height: 100%'],
	]);
	assert.deepEqual(
		bars('hoursYears').map(([, said]) => said),
		[`${YEAR}: 10 hours`, `${YEAR - 1}: 0 hours`, `${YEAR - 2}: 10 hours`],
	);
	// the narrators, authors and genres of the books listened to, each once, linking to their pages
	const html = readable(els.results.innerHTML);
	const top = (key: string) =>
		els.results
			.querySelector(`#top-${key}`)!
			.querySelectorAll('li')
			.map((li: any) => [li.querySelector('a').textContent, li.querySelector('.barCount').textContent]);
	assert.deepEqual(top('narrators'), [
		['Cy Hale', '2'],
		['Dee Holt', '1'],
	]);
	assert.deepEqual(top('authors'), [
		['Ann Vale', '2'],
		['Bo Reyes', '1'],
	]);
	assert.deepEqual(top('genres'), [
		['Fantasy', '2'],
		['Cozy', '1'],
		['Mystery', '1'],
	]);
	assert.match(html, /<a class="barName" href="narrator\.html#n=Cy\+Hale">Cy Hale<\/a>/);
	assert.match(html, /<a class="barName" href="author\.html#a=Bo\+Reyes">Bo Reyes<\/a>/);
	assert.match(html, /<a class="barName" href="library\.html#view=books&amp;genre=Cozy">Cozy<\/a>/);
	assert.match(
		els.results.textContent,
		/By the 3 books you listened to, each once: a box set counts as its titles\./,
	);
	// it holds no book: it read the two with a date and their editions, and the indexes' keys for the rest
	assert.equal(get('CATALOG.books.length'), 0);
	assert.equal(database.reads('books'), 2);
	assert.equal(database.reads('editions'), 2);
	assert.equal(database.reads('contributors'), 0);
	assert.equal(database.reads('credits'), 0);
});
test('Insights says what to do with an empty catalog, or one without a date listened', async () => {
	const empty = await boot({page: 'insights.html', files: null});
	await idle();
	assert.equal(empty.els.subtitle.textContent, 'Your catalog is empty');
	assert.match(
		empty.els.results.innerHTML,
		/^<p class="empty">Your catalog is empty\. <a href="index\.html">Start your catalog<\/a> on Home/,
	);
	const undated = JSON.stringify([
		{t: 'Salt Song', a: ['Bo Reyes'], g: ['Mystery'], e: [{len: 300, n: ['Dee Holt']}]},
	]);
	const {els} = await boot({page: 'insights.html', files: {'books.json': undated}});
	await idle();
	assert.equal(els.subtitle.textContent, 'No dates listened yet');
	assert.match(
		els.results.textContent,
		/^None of your books has a date listened yet\. Press \+ Listened today on a book's page when you finish one, or bring your dates in from another catalog on Import & sync\./,
	);
	assert.equal(els.results.querySelector('#listensYears'), null);
	// who and what you listened to still shows: a book without a date was listened to all the same
	assert.match(els.results.textContent, /NarratorsDee Holt1Authors/);
});
test("Tidy up's Gaps show how much of the catalog has each value, and list the ones without it, linked to where it is filled in", async () => {
	const books = [
		{
			t: 'The Tidewright',
			a: ['Ann Vale'],
			s: 'Lantern Coast',
			sn: '1',
			g: ['Fantasy'],
			r: ['2024-03-01'],
			e: [{ext: {'audible.com': 'B0TIDEWRT1'}, n: ['Cy Hale'], p: 'Tern Press', d: '2020-05-01', len: 600}],
		},
		{t: 'Salt and Ember', a: ['Ann Vale'], s: 'Lantern Coast', sn: '2', e: [{isbn: '9780000000002'}]},
	];
	const files = {'books.json': JSON.stringify(books), 'authors.json': JSON.stringify({'Ann Vale': {bio: 'Writes.'}})};
	// (stats.html, from before, opens them)
	const moved = await boot({page: 'stats.html', files});
	assert.equal(moved.ctx.location.replaced, 'tidy.html#gaps');
	const {els, get} = await boot({page: 'tidy.html', hash: '#gaps', files});
	assert.equal(els.gaps.scrolledTo, true, 'the address goes to its section');
	assert.match(els['stats-books'].innerHTML, /^<h3 class="gapHead">Books <span class="gapTotal">2<\/span><\/h3>/);
	assert.match(
		els['stats-editions'].innerHTML,
		/^<h3 class="gapHead">Editions <span class="gapTotal">2<\/span><\/h3>/,
	);
	const html = els.statsBody.innerHTML;
	const second = get('CATALOG.books[1].id');
	// one of two books has genres: half its bar, which opens to the other, linked to its Edit page
	const genres = els['stat-books-genres'].innerHTML;
	assert.match(
		genres,
		/^<summary><span class="gapLabel">With genres<\/span><span class="gapTrack" aria-hidden="true"><i style="width: 50%"><\/i><\/span><span class="gapShare">50%<\/span><\/summary><p class="gapWithout">1 of 2 without it:<\/p>/,
	);
	assert.ok(genres.includes(`<a href="edit.html#book=${second}">Salt and Ember</a>`), genres);
	// a series' line links to its Edit page too
	assert.match(els['stat-series-external'].innerHTML, /<a href="edit\.html#series=[^"]+">Lantern Coast<\/a>/);
	// a value every one has is a full bar of its own that opens to nothing
	assert.ok(
		html.includes(
			'<div class="gapRow gapDone"><span class="gapLabel">With editions</span><span class="gapTrack" aria-hidden="true"><i style="width: 100%"></i></span><span class="gapShare">100%</span></div>',
		),
		html,
	);
	assert.equal(els['stat-authors-bio'], undefined, 'the one author has a bio');
	// the table counts Audible ids, a book by its editions', in a box of its own that scrolls on a phone
	const table = els.statCatalogs.innerHTML;
	assert.match(
		html,
		/<div class="statTableWrap" tabindex="0" role="region" aria-label="In external catalogs"><table/,
	);
	assert.match(table, /<th>Audible<\/th><td title="50%">1<\/td><td title="50%">1<\/td>/);
	assert.doesNotMatch(table, /Goodreads/, 'a catalog nothing has an id in is left out');
});
test("the Edit series page edits each book's fields and editions in place, and saves them only after a review", async () => {
	const files = {
		'books.json': JSON.stringify([
			{
				t: 'Fern 1',
				a: ['Bo Reed'],
				s: 'Fern Saga',
				sn: '1',
				e: [
					{ext: {'audible.com': 'B0FERN0001'}, n: ['Cy Hale'], d: '2020-01-01'},
					{isbn: '9780000000002', d: '2021-05-01'},
				],
			},
			{
				t: 'Fern 2',
				a: ['Bo Reed'],
				s: 'Fern Saga',
				sn: '2',
				e: [
					{ext: {'audible.com': 'B0FERN0002'}, d: '2022', desc: 'A storm comes to the fen.'},
					{ext: {'audible.com': 'B0FERN0003'}},
				],
			},
		]),
	};
	const session = new Map<string, string>();
	const edit = await bootEdit('Fern Saga', {files, session});
	const {els, get, storage} = edit;
	assert.deepEqual(get('DRAFTS.map(d => d.book.title)'), ['Fern 1', 'Fern 2']);
	// an edition is told apart by its description, else its narrators, else its ids
	assert.match(els.editBooks.innerHTML, /<span class="editEdName editEdDesc">A storm comes to the fen\.<\/span>/);
	assert.match(els.editBooks.innerHTML, /<span class="editEdName">Narrated by Cy Hale<\/span>/);
	assert.match(els.editBooks.innerHTML, /<span class="editEdName">audible\.com B0FERN0003<\/span>/);

	// typed into a book's and an edition's fields
	els.b0_t.value = 'Fern One';
	els.b0_t.listeners.change[0]();
	els.b0e0_n.value = 'Cy Hale, Ann Vale';
	els.b0e0_n.listeners.change[0]();
	assert.equal(els.changeCount.textContent, '2 changes');
	assert.equal(get('DRAFTS[0].book.editions[0].narrators.join()'), 'Cy Hale,Ann Vale');
	assert.equal(get('CATALOG.book(DRAFTS[0].id).title'), 'Fern 1', 'nothing saved yet');
	// what can't be read is said on the book, and changes nothing
	els.b1_r.value = 'last spring';
	els.b1_r.listeners.change[0]();
	assert.match(els['book-1-error'].textContent, /Not a date: last spring/);
	els.b1_r.value = '';
	els.b1_r.listeners.change[0]();
	assert.equal(els['book-1-error'].textContent, '');

	// an id added to an edition draws the books again: the book picked stays picked, and every edition's card
	// stays open or closed as it was (closed at first)
	assert.equal(els['book-1-ed-0'].hasAttribute('open'), false, 'an edition is closed at first');
	els[`rail-book-${get('DRAFTS[1].id')}`].listeners.click[0]();
	els['book-1-ed-1'].setAttribute('open', '');
	els.b1e1_more.value = 'https://www.goodreads.com/book/show/4242';
	els.b1e1_more.listeners.change[0]();
	assert.equal(get('DRAFTS[1].book.editions[1].external.goodreads'), '4242');
	assert.equal(els['b1e1_ext-goodreads'].value, '4242', 'the new id has a field of its own');
	assert.equal(els['book-1-ed-1'].hasAttribute('open'), true, 'the edition stays open');
	assert.equal(els['book-1-ed-0'].hasAttribute('open'), false);
	assert.deepEqual([els['book-0'].hidden, els['book-1'].hidden], [true, false], 'the book picked stays picked');
	els['b1e1_ext-goodreads'].value = '';
	els['b1e1_ext-goodreads'].listeners.change[0]();
	assert.equal(get("'goodreads' in DRAFTS[1].book.editions[1].external"), false);
	// a bare id is read as the catalog picked beside it, and needs one
	els.b1e1_more.value = '4343';
	els.b1e1_more.listeners.change[0]();
	assert.match(
		els['book-1-ed-1-error'].textContent,
		/Not an edition's address: 4343\. For a bare id, pick its catalog/,
	);
	els['b1e1_more-catalog'].value = 'goodreads';
	els.b1e1_more.listeners.change[0]();
	assert.equal(els['book-1-ed-1-error'].textContent, '');
	assert.equal(get('DRAFTS[1].book.editions[1].external.goodreads'), '4343');
	assert.equal(els['b1e1_ext-goodreads'].value, '4343');
	els.b1e1_more.value = '4444';
	els['b1e1_more-catalog'].value = 'goodreads';
	els.b1e1_more.listeners.change[0]();
	assert.match(els['book-1-ed-1-error'].textContent, /It has an id on Goodreads already: 4444/);
	els.b1e1_more.value = '';
	els['b1e1_ext-goodreads'].value = '';
	els['b1e1_ext-goodreads'].listeners.change[0]();
	assert.equal(get("'goodreads' in DRAFTS[1].book.editions[1].external"), false);

	// Merge with…: the two editions of Fern 1 become one
	els['book-0-ed-0-merge'].listeners.click[0]();
	els['book-0-ed-0-merge-1'].listeners.click[0]();
	assert.equal(get('DRAFTS[0].book.editions.length'), 1);
	assert.equal(get('DRAFTS[0].book.editions[0].isbn'), '9780000000002');
	// Split: the ISBN goes to an edition of its own again, the narrators are on both
	els['book-0-ed-0-split'].listeners.click[0]();
	els['book-0-ed-0-split-isbn'].value = 'move';
	els['book-0-ed-0-split-n'].value = 'copy';
	els['book-0-ed-0-split-do'].listeners.click[0]();
	assert.deepEqual(get('DRAFTS[0].book.editions.map(ed => ed.format())'), [
		'Narrated by Cy Hale, Ann Vale; ASIN audible.com B0FERN0001; Released 2020-01-01',
		'Narrated by Cy Hale, Ann Vale; ISBN 9780000000002',
	]);
	// Remove edition, kept out of imports
	els['book-1-ed-1-remove'].listeners.click[0]();
	els['book-1-ed-1-exclude'].checked = true;
	els['book-1-ed-1-remove-do'].listeners.click[0]();
	assert.equal(get('DRAFTS[1].book.editions.length'), 1);
	assert.deepEqual(get('EXCLUDE'), ['Edition B0FERN0003']);

	// an edition's field that can't be read stops Review & save, which scrolls to it
	els.b1e0_more.value = 'not an address';
	els.b1e0_more.listeners.change[0]();
	await els.reviewBtn.listeners.click[0]();
	await idle();
	assert.ok(!els.reviewPanel.open);
	assert.match(els['book-1-ed-0-error'].textContent, /Not an edition's address: not an address/);
	assert.equal(els['book-1-ed-0-error'].scrolledTo, true);
	els.b1e0_more.value = '';
	els.b1e0_more.listeners.change[0]();

	// Review & save lists it all on a sheet over the page, which can't change while it is open, so Save saves what
	// it lists
	await els.reviewBtn.listeners.click[0]();
	await idle();
	assert.equal(els.reviewPanel.localName, 'dialog');
	assert.equal(els.reviewPanel.open, true, 'opened as a modal sheet');
	for (const part of ['workTop', 'workbench']) assert.ok(els[part].hasAttribute('inert'), part);
	els.reviewBackBtn.listeners.click[0]();
	assert.equal(els.reviewPanel.open, false);
	assert.equal(els.workbench.hasAttribute('inert'), false, 'Back edits again');
	// so does Esc, which closes the dialog
	await els.reviewBtn.listeners.click[0]();
	await idle();
	els.reviewPanel.close();
	assert.equal(els.workTop.hasAttribute('inert'), false, 'Esc edits again');
	await els.reviewBtn.listeners.click[0]();
	await idle();
	const review = els.reviewList.textContent;
	assert.match(review, /Fern One: Title: Fern 1 → Fern One/);
	assert.match(review, /Edition Narrated by Cy Hale: Narrators: Cy Hale → Cy Hale, Ann Vale/);
	assert.match(review, /Removed edition: ISBN 9780000000002/);
	assert.match(review, /New edition: Narrated by Cy Hale, Ann Vale; ISBN 9780000000002/);
	assert.match(review, /Fern 2: Removed edition: audible\.com B0FERN0003, and kept out of imports/);
	await els.reviewSaveBtn.listeners.click[0]();
	await idle();
	assert.match(els.ioStatus.textContent, /^Saved 2 books, kept 1 edition id out of imports\./);
	assert.equal(els.changeCount.textContent, 'No changes yet');
	// Save goes back to the series' page, which says what was saved, once
	const seriesId = get('EDITING.id');
	assert.equal(edit.ctx.location.assigned, 'series.html#series=' + seriesId);
	const series = await boot({page: 'series.html', storage, files: null, session, hash: '#series=' + seriesId});
	assert.match(series.els.ioStatus.textContent, /^Saved 2 books, kept 1 edition id out of imports\./);
	assert.equal(session.has('audiobook-catalog-status'), false);
	const saved = await kept(storage);
	assert.deepEqual(
		saved.books.map((b: any) => [b.t, b.e.map((x: any) => x.ext || x.isbn)]),
		[
			['Fern One', [{'audible.com': 'B0FERN0001'}, '9780000000002']],
			['Fern 2', [{'audible.com': 'B0FERN0002'}]],
		],
	);
	assert.deepEqual(saved.excluded, ['Edition B0FERN0003']);

	// the list of what imports skip, on Tidy up, takes it off again; its summary counts it
	const io = await boot({page: 'tidy.html', storage, files: null});
	assert.match(io.els['tidy-excluded'].innerHTML, /^<span class="tidyCount plain">1<\/span>/);
	assert.equal(io.els.exclusionsList.innerHTML, '', 'closed until asked for');
	// Show, in the summary or in its section, opens it; Hide closes it
	io.els['tidy-excluded'].querySelector('a')!.dispatch('click');
	assert.equal(io.els.exclusionsBtn.getAttribute('aria-expanded'), 'true');
	assert.equal(io.els.exclusionsBtn.textContent, 'Hide');
	io.els.exclusionsBtn.listeners.click[0]();
	assert.equal(io.els.exclusionsList.innerHTML, '');
	assert.equal(io.els.exclusionsBtn.textContent, 'Show');
	io.els.exclusionsBtn.listeners.click[0]();
	await idle();
	assert.equal(io.els.exclusionsBtn.getAttribute('aria-expanded'), 'true');
	assert.match(io.els.exclusionsList.innerHTML, /<span>Edition B0FERN0003<\/span>/);
	io.els.exclusionsList.querySelector('.removeExclusion')!.listeners.click[0]();
	await idle();
	assert.equal(io.els.ioStatus.textContent.startsWith('Imports may add Edition B0FERN0003 again.'), true);
	assert.match(io.els.exclusionsList.innerHTML, /no book or edition is excluded/);
	assert.match(io.els['tidy-excluded'].innerHTML, /^<span class="tidyCount plain">0<\/span>/);
	assert.deepEqual((await kept(storage)).excluded, []);
	// an address naming the list opens it
	const listed = await boot({page: 'tidy.html', hash: '#excluded', storage, files: null});
	assert.equal(listed.els.exclusionsBtn.getAttribute('aria-expanded'), 'true');
	assert.equal(listed.els.excluded.scrolledTo, true);
});
test('Edit follows draft positions in the rail and picker and preserves invalid inputs across redraws', async () => {
	const {els, get} = await bootEdit('The Lantern Coast');
	const key = 'book-' + get('DRAFTS[0].id');
	els['rail-' + key].listeners.click[0]();
	typeIn(els, 'b0_sn', '3.5');
	assert.equal(els.railPicker.value, key);
	assert.equal(els.railPicker.children[3].textContent, '3.5. The Salt Road, changed');
	assert.equal(els.railList.querySelectorAll('.railTitle')[3].textContent, 'The Salt Road');
	assert.equal(els['rail-' + key].querySelector('small')!.textContent, 'Book 3.5');
	assert.equal(els['book-0'].hidden, false);
	typeIn(els, 'b0e0_more', 'not an address');
	typeIn(els, 'b0_r', 'not a date');
	typeIn(els, 'b0_sn', '1-3');
	typeIn(els, 'b2e0_more', 'https://www.goodreads.com/book/show/4242');
	assert.equal(els.railPicker.children[4].textContent, "1-3. The Salt Road, a field can't be read");
	assert.equal(els.b0_r.value, 'not a date');
	assert.equal(els.b0e0_more.value, 'not an address');
	assert.match(els['book-0-ed-0-error'].textContent, /Not an edition/);
	typeIn(els, 'b0_r', '');
	typeIn(els, 'b0e0_more', '');
	typeIn(els, 'b0_sn', '');
	assert.equal(els['rail-' + key].querySelector('small')!.textContent, 'No number');
	assert.equal(els.railPicker.value, key);
});
test("the Edit page's rail picks the panel shown, marks the books changed, and Review & save picks the book whose field can't be read", async () => {
	// one book: no rail, its panel shown
	const one = await bootEditBook('The Drowned Chart');
	assert.equal(one.els.editRail.hidden, true);
	assert.equal(one.els.railPickerBox.hidden, true);
	assert.equal(one.els['book-0'].hidden, false);

	// a series: Series details first, picked, then its books in series order, each with its cover, title and number
	const {els, get} = await bootEdit('The Lantern Coast');
	assert.equal(els.editRail.hidden, false);
	const panels = ['seriesPanel', 'book-0', 'book-1', 'book-2', 'book-3'];
	const shown = () => panels.filter(id => !els[id].hidden);
	const row = (i: number) => els[`rail-book-${get(`DRAFTS[${i}].id`)}`];
	const line = (button: any) => [
		button.querySelector('.railTitle')!.textContent,
		button.querySelector('small')!.textContent,
	];
	assert.deepEqual(shown(), ['seriesPanel']);
	assert.deepEqual(line(els['rail-series']), ['The Lantern Coast', 'Series details']);
	assert.equal(els['rail-series'].getAttribute('aria-current'), 'true');
	assert.equal(els.bookCount.textContent, '4 books');
	assert.deepEqual(
		[0, 1, 2, 3].map(i => line(row(i))),
		[
			['The Salt Road', 'Book 1'],
			['Beacons at Low Tide', 'Book 2'],
			['The Drowned Chart', 'Book 3'],
			['A Storm Named Wren', 'Book 4'],
		],
	);
	assert.match(
		row(2).innerHTML,
		/^<span class="cover drawn small railCover"[^>]*aria-hidden="true"><span class="coverNumber">3<\/span>/,
	);
	assert.match(els['book-2'].querySelector('.whSub')!.textContent, /^Book 3, 1 edition$/);

	// a book picked: its panel alone is shown, and the rail and the phone's picker say which
	row(2).listeners.click[0]();
	assert.deepEqual(shown(), ['book-2']);
	assert.equal(row(2).getAttribute('aria-current'), 'true');
	assert.equal(els['rail-series'].getAttribute('aria-current'), 'false');
	assert.equal(els.railPicker.value, `book-${get('DRAFTS[2].id')}`);
	assert.deepEqual(
		els.railPicker.children.map(o => o.textContent),
		[
			'The Lantern Coast: series details',
			'1. The Salt Road',
			'2. Beacons at Low Tide',
			'3. The Drowned Chart',
			'4. A Storm Named Wren',
		],
	);
	els.railPicker.value = 'series';
	els.railPicker.listeners.change[0]();
	assert.deepEqual(shown(), ['seriesPanel']);

	// a book changed is dotted, named as it is now, and stays picked as the books are drawn again
	row(0).listeners.click[0]();
	await typeIn(els, 'b0_t', 'The Salt Road Home');
	assert.ok(row(0).parentNode!.classList.contains('changed'));
	assert.equal(row(0).querySelector('.cdot')!.textContent, 'changed');
	assert.equal(row(0).querySelector('.railTitle')!.textContent, 'The Salt Road Home');
	assert.equal(els['book-0-title'].textContent, 'The Salt Road Home');
	assert.equal(els.railPicker.children[1].textContent, '1. The Salt Road Home, changed');
	assert.ok(!row(1).parentNode!.classList.contains('changed'));
	assert.equal(row(1).querySelector('.cdot')!.textContent, '');
	await typeIn(els, 'b2e0_more', 'https://www.goodreads.com/book/show/4242');
	assert.equal(els['b2e0_ext-goodreads'].value, '4242');
	assert.deepEqual(shown(), ['book-0']);
	assert.ok(row(2).parentNode!.classList.contains('changed'));
	// the series' fields changed dot its entry
	assert.ok(!els['rail-series'].parentNode!.classList.contains('changed'));
	els.sf_note.value = 'book 5 is out';
	els.sf_note.dispatch('change');
	assert.ok(els['rail-series'].parentNode!.classList.contains('changed'));
	assert.equal(els.changeCount.textContent, '3 changes');
	assert.ok(els.saveBar.classList.contains('has'));

	// Review & save picks the book with a field that can't be read, and goes to that field
	await typeIn(els, 'b1_r', 'last spring');
	assert.ok(row(1).parentNode!.classList.contains('err'));
	assert.equal(row(1).querySelector('.cdot')!.textContent, "a field can't be read");
	assert.equal(els.b1_r.getAttribute('aria-invalid'), 'true');
	await els.reviewBtn.listeners.click[0]();
	await idle();
	assert.ok(!els.reviewPanel.open);
	assert.deepEqual(shown(), ['book-1']);
	assert.equal(els.b1_r.scrolledTo, true);
	await typeIn(els, 'b1_r', '');
	assert.equal(els.b1_r.getAttribute('aria-invalid'), null);
	// one of an edition's: its card is opened too
	await typeIn(els, 'b3e0_more', 'not an address');
	els['book-3-ed-0'].removeAttribute('open');
	row(0).listeners.click[0]();
	await els.reviewBtn.listeners.click[0]();
	await idle();
	assert.deepEqual(shown(), ['book-3']);
	assert.equal(els['book-3-ed-0'].hasAttribute('open'), true);
	assert.equal(els['book-3-ed-0-error'].scrolledTo, true);

	// + Add a book adds one to the series, but not while there are changes, which would be lost
	assert.equal(els.railAdd.getAttribute('href'), `edit.html#add&series=${get('EDITING.id')}`);
	let prevented = false;
	els.railAdd.listeners.click[0]({preventDefault: () => (prevented = true)});
	assert.ok(prevented);
	assert.match(els.ioStatus.textContent, /^Save or discard your changes first/);

	// an author's books: no Series details, the first book shown; a book's line names its series
	const ferran = await boot({page: 'edit.html', hash: '#author=Ferran+Doyle'});
	await idle();
	assert.deepEqual(
		[ferran.els.seriesPanel.hidden, ferran.els['book-0'].hidden, ferran.els['book-1'].hidden],
		[true, false, true],
	);
	assert.equal(ferran.els['rail-series'], undefined);
	assert.equal(ferran.els.railAdd.getAttribute('href'), 'edit.html#add&author=Ferran+Doyle');
	assert.equal(ferran.els['book-0'].querySelector('.whSub')!.textContent, 'No editions yet');
});
test("links: a book's and an edition's, typed on its Edit page (a catalog's page going to its id) and shown on its page", async () => {
	const mine = JSON.stringify([
		{
			t: 'The Lantern Keeper',
			a: ['Ann Vale'],
			links: ['https://ann-vale.example/lantern-keeper'],
			e: [{ext: {'audible.com': 'B0LANT0001'}, links: ['https://gullwing.example/lantern-keeper']}],
		},
	]);
	const {els, readable, storage} = await bootBook('The Lantern Keeper', {files: {'books.json': mine}});
	assert.match(
		readable(els.results.innerHTML),
		/<section class="bookLinks"><h2 class="sectionHead">Links<\/h2><p class="weblinks"><a class="weblink" href="https:\/\/ann-vale\.example\/lantern-keeper" target="_blank" rel="noopener">ann-vale\.example ↗<\/a><\/p><\/section>/,
	);
	assert.match(
		readable(els.results.innerHTML),
		/<b>Edition<\/b><small><a class="weblink" href="https:\/\/gullwing\.example\/lantern-keeper" target="_blank" rel="noopener">gullwing\.example ↗<\/a><\/small><\/th>/,
	);

	const edit = await bootEditBook('The Lantern Keeper', {storage});
	const e = edit.els;
	assert.equal(e.b0_links.value, 'https://ann-vale.example/lantern-keeper');
	assert.equal(draftEditions(edit.get)[0].links, 'https://gullwing.example/lantern-keeper');
	// a catalog's page among the book's links goes to its id field; other links stay as typed
	e.b0_links.value =
		'https://ann-vale.example/lantern-keeper\nwww.gullwing.example/lanterns\nhttps://openlibrary.org/works/OL77W';
	e.b0_links.dispatch('focusout');
	assert.equal(e.b0_ext_openlibrary.value, 'OL77W');
	assert.equal(e.b0_links.value, 'https://ann-vale.example/lantern-keeper\nwww.gullwing.example/lanterns');
	// and an edition's page among an edition's goes to the card's field for it
	e.b0e0_links.value = 'https://gullwing.example/lantern-keeper\nhttps://www.goodreads.com/book/show/4242';
	e.b0e0_links.dispatch('focusout');
	assert.deepEqual(draftEditions(edit.get)[0], {
		'ext:audible.com': 'B0LANT0001',
		'ext:goodreads': '4242',
		links: 'https://gullwing.example/lantern-keeper',
	});
	// an address whose field holds another id goes to Another id, which says so
	e.b0e0_links.value = 'https://gullwing.example/lantern-keeper\nhttps://www.goodreads.com/book/show/99';
	e.b0e0_links.dispatch('focusout');
	assert.match(
		e['book-0-ed-0-error'].textContent,
		/It has an id on Goodreads already: https:\/\/www\.goodreads\.com\/book\/show\/99\./,
	);
	typeIn(e, 'b0e0_more', '');
	assert.equal(e['book-0-ed-0-error'].textContent, '');
	assert.equal(await saveEdit(edit), true);
	assert.deepEqual((await kept(storage)).books[0], {
		t: 'The Lantern Keeper',
		a: ['Ann Vale'],
		ext: {openlibrary: 'OL77W'},
		links: ['https://ann-vale.example/lantern-keeper', 'https://www.gullwing.example/lanterns'],
		e: [
			{ext: {'audible.com': 'B0LANT0001', goodreads: '4242'}, links: ['https://gullwing.example/lantern-keeper']},
		],
	});
	const shown = await bootBook('The Lantern Keeper', {storage});
	assert.match(
		shown.readable(shown.els.results.innerHTML),
		/<p class="weblinks"><a class="weblink" href="https:\/\/ann-vale\.example\/lantern-keeper"[^>]*>ann-vale\.example ↗<\/a> <a class="weblink" href="https:\/\/www\.gullwing\.example\/lanterns"[^>]*>gullwing\.example ↗<\/a><\/p>/,
	);
	// a book's card in a list leaves them out
	const list = await boot({page: 'library.html', hash: '#view=books', storage});
	assert.doesNotMatch(list.els.results.innerHTML, /gullwing|ann-vale/);
});
test("links: a series', a book's and an edition's, edited on the Edit series page and shown on the series' page", async () => {
	const files = {
		'books.json': JSON.stringify([
			{t: 'The Lantern Keeper', a: ['Ann Vale'], s: 'Lanterns', sn: '1', e: [{desc: 'UK edition'}]},
		]),
		'series-info.json': JSON.stringify({}),
	};
	const edit = await bootEdit('Lanterns', {files});
	const {els, storage} = edit;
	assert.equal(els.sf_links.value, '');
	els.sf_total.value = '3';
	els.sf_links.value = 'gullwing.example/lanterns\nhttps://www.goodreads.com/series/1234-lanterns';
	els.sf_links.dispatch('focusout');
	assert.equal(els.sf_ext_goodreads.value, '1234');
	assert.equal(els.sf_links.value, 'gullwing.example/lanterns');
	els.b0_links.value = 'https://ann-vale.example/lanterns/1';
	els.b0_links.dispatch('change');
	// an edition's catalog page goes to Another id, as the card has no field for it yet
	els.b0e0_links.value = 'https://gullwing.example/lanterns/1/uk\nhttps://www.goodreads.com/book/show/4242';
	els.b0e0_links.dispatch('focusout');
	await els.reviewBtn.listeners.click[0]();
	await idle();
	assert.match(els.reviewList.textContent, /Links: https:\/\/gullwing\.example\/lanterns/);
	assert.match(els.reviewList.textContent, /Links: https:\/\/ann-vale\.example\/lanterns\/1/);
	assert.match(els.reviewList.textContent, /Links: https:\/\/gullwing\.example\/lanterns\/1\/uk/);
	await els.reviewSaveBtn.listeners.click[0]();
	await idle();
	const stored = await kept(storage);
	assert.deepEqual(stored.seriesInfo.Lanterns, {
		total: 3,
		ext: {goodreads: '1234'},
		links: ['https://gullwing.example/lanterns'],
	});
	assert.deepEqual(stored.books[0].links, ['https://ann-vale.example/lanterns/1']);
	assert.deepEqual(stored.books[0].e, [
		{ext: {goodreads: '4242'}, desc: 'UK edition', links: ['https://gullwing.example/lanterns/1/uk']},
	]);
	// the series' page shows them after its catalog links
	assert.match(edit.ctx.location.assigned, /^series\.html#/);
	const series = await boot({
		page: 'series.html',
		storage,
		hash: edit.ctx.location.assigned.slice('series.html'.length),
	});
	await idle();
	assert.match(
		series.els.seriesLinks.innerHTML,
		/Goodreads ↗<\/a> <a class="authorlink" href="https:\/\/gullwing\.example\/lanterns" target="_blank" rel="noopener">gullwing\.example ↗<\/a>/,
	);
});
test("links: a person's other links, typed in their form beside their website, a catalog's page going to its id", async () => {
	const {els, get} = await boot({page: 'publisher.html', hash: '#p=Kestrel+Row+Audio'});
	els.creditEditBtn.listeners.click[0]();
	assert.equal(els.cf_links.value, '');
	els.cf_links.value = 'gullwing.example/about\nhttps://www.wikidata.org/wiki/Q77\n https://gullwing.example/about ';
	els.cf_links.dispatch('focusout');
	assert.equal(els.cf_ext_wikidata.value, 'Q77');
	await els.creditForm.listeners.submit[0]({preventDefault() {}});
	await idle();
	assert.deepEqual(get("CATALOG.infoByName('publishers').get('Kestrel Row Audio')").links, [
		'https://gullwing.example/about',
	]);
	assert.equal(get("CATALOG.infoByName('publishers').get('Kestrel Row Audio')").ext.wikidata, 'Q77');
	assert.match(els.personLinks.innerHTML, /href="https:\/\/gullwing\.example\/about"[^>]*>gullwing\.example ↗<\/a>/);
	els.creditEditBtn.listeners.click[0]();
	assert.equal(els.cf_links.value, 'https://gullwing.example/about');
});
// ------------------------------------------------------------------ Fill in from other catalogs: series and people
const LANTERN_KEEPER = {
	t: 'The Lantern Keeper',
	a: ['Ann Vale'],
	s: 'Gull Isle',
	sn: '2',
	ext: {openlibrary: 'OL900W'},
	e: [{ext: {'audible.com': 'B0LANTERN2'}, n: ['Hollis Marr']}],
};
test('a catalog portrait keeps its license and credit through review, save, backup and replacement', async () => {
	const catalog = openCatalogState();
	catalog.wikidata.Q9002.claims.P18 = [{rank: 'normal', mainsnak: {datavalue: {value: 'Ann Vale.jpg'}}}];
	const fake = fakeCatalogs(catalog);
	const {ctx, els, storage} = await boot({
		page: 'author.html',
		hash: '#a=Ann+Vale',
		files: {'books.json': JSON.stringify([LANTERN_KEEPER])},
		catalogs: async url =>
			url.startsWith('https://commons.wikimedia.org/') ? commonsPortraitResponse() : fake.fetch(url),
	});
	const photo = 'https://upload.wikimedia.org/portrait.jpg';
	els.creditEditBtn.listeners.click[0]();
	await ctx.fillCredit();
	assert.match(els.cf_fill.innerHTML, /Jane Finch.*Finch Archive.*CC BY-SA 4\.0/);
	const tick = [
		...els.cf_fill.innerHTML.matchAll(/<label class="entryOffer" for="([^"]+)">([\s\S]*?)<\/label>/g),
	].find(([, , html]) => html.includes(photo))?.[1];
	assert.ok(tick);
	assert.equal(els[tick].checked, false);
	els[tick].checked = true;
	els.cf_fillAdd.listeners.click[0]();
	assert.equal(els.cf_photo.value, photo);
	assert.match(els.cf_photoCredit.innerHTML, /Finch Archive/);
	assert.equal((await kept(storage)).authors?.['Ann Vale']?.portrait, undefined);
	await els.creditForm.listeners.submit[0]({preventDefault() {}});
	assert.match(els.personAvatar.innerHTML, /Jane Finch.*Finch Archive.*CC BY-SA 4\.0/);

	const people = await boot({page: 'people.html', hash: '#authors', storage});
	assert.match(people.els.creditBody.innerHTML, /Jane Finch.*Finch Archive.*CC BY-SA 4\.0/);
	const restored = Backup.toCatalog(Backup.write(catalogFixture(await kept(storage))));
	assert.equal(restored.infoByName('authors').get('Ann Vale')?.portrait?.copyright, 'Finch Archive');

	els.creditEditBtn.listeners.click[0]();
	els.cf_photo.value = 'https://mine.example/ann.jpg';
	await els.creditForm.listeners.submit[0]({preventDefault() {}});
	assert.doesNotMatch(els.personAvatar.innerHTML, /Finch Archive/);
	assert.equal((await kept(storage)).authors?.['Ann Vale']?.portrait, undefined);
});

test("an author's form is filled in from other catalogs: what they have is offered with ticks, and nothing is kept before Save", async () => {
	const catalogs = fakeCatalogs();
	const {ctx, els, storage} = await boot({
		page: 'author.html',
		hash: '#a=Ann+Vale',
		files: {'books.json': JSON.stringify([LANTERN_KEEPER])},
		catalogs: catalogs.fetch,
	});
	els.creditEditBtn.listeners.click[0]();
	assert.equal(els.cf_fill.innerHTML, '');
	els.cf_ext_isfdb.value = '77';
	await ctx.fillCredit();
	// found on her book's work on Open Library, and on Wikidata by the id Open Library has for her
	const drawn = els.cf_fill.innerHTML;
	assert.match(
		drawn,
		/<p class="entryFrom">Open Library: <a href="https:\/\/openlibrary\.org\/authors\/OL70A" target="_blank" rel="noopener">Ann Vale<\/a>, named on your books there<\/p>/,
	);
	assert.match(
		drawn,
		/<p class="entryFrom">Wikidata: <a href="https:\/\/www\.wikidata\.org\/wiki\/Q9002" target="_blank" rel="noopener">Ann Vale<\/a>, by the id kept here<\/p><p class="hint">writer of sea stories<\/p>/,
	);
	assert.doesNotMatch(drawn, /Q9005|OL71A/, 'no namesakes once she is found for sure');
	assert.match(drawn, /to ask Hardcover too, save your Hardcover API token on the Import &amp; sync page/);
	const ticks = [0, 1, 2, 3, 4, 5, 6].map(i => els[`cf_fill-pick-${i}`]);
	assert.equal(els['cf_fill-pick-7'], undefined, 'the ISFDB id is not offered, as the form has one');
	assert.deepEqual(
		ticks.map(t => t.checked),
		[true, true, true, true, true, false, true],
		'all but the link are ticked',
	);
	assert.match(
		drawn,
		/Its id on Goodreads: <a href="https:\/\/www\.goodreads\.com\/author\/show\/8801"[^>]*>8801<\/a>/,
	);
	// asking changed nothing: not the form, not the catalog
	assert.equal(els.cf_bio.value, '');
	assert.equal(els.cf_ext_goodreads.value, '');
	assert.deepEqual((await kept(storage)).authors, {});
	// only what is ticked is added, to the form
	ticks[3].checked = false; // not her Goodreads id
	ticks[5].checked = true; // but the link
	els.cf_fillAdd.listeners.click[0]();
	assert.equal(els.cf_fill.innerHTML, '');
	assert.equal(els.cf_bio.value, 'Ann Vale writes of tides.\n\nShe lives by an estuary.');
	assert.equal(els.cf_url.value, 'https://annvale.example');
	assert.equal(els.cf_ext_openlibrary.value, 'OL70A');
	assert.equal(els.cf_ext_wikidata.value, 'Q9002');
	assert.equal(els.cf_ext_amazon.value, 'B0AUTHOR01');
	assert.equal(els.cf_ext_goodreads.value, '');
	assert.equal(els.cf_ext_isfdb.value, '77', 'what was typed stays');
	assert.equal(els.cf_links.value, 'https://valereaders.example/');
	assert.equal(els.ioStatus.textContent, 'Added 6 values to the form; save it to keep them.');
	assert.deepEqual((await kept(storage)).authors, {}, 'still only in the form');
	// Save keeps them
	await els.creditForm.listeners.submit[0]({preventDefault() {}});
	assert.deepEqual((await kept(storage)).authors['Ann Vale'], {
		bio: 'Ann Vale writes of tides.\n\nShe lives by an estuary.',
		url: 'https://annvale.example',
		ext: {'amazon.com': 'B0AUTHOR01', openlibrary: 'OL70A', isfdb: '77', wikidata: 'Q9002'},
		links: ['https://valereaders.example/'],
	});
	// asked again, there is nothing more but what was left unticked; Close puts the list away
	els.creditEditBtn.listeners.click[0]();
	await ctx.fillCredit();
	assert.equal(els['cf_fill-pick-1'], undefined);
	assert.match(els.cf_fill.innerHTML, /Its id on Goodreads/);
	els.cf_fillClose.listeners.click[0]();
	assert.equal(els.cf_fill.innerHTML, '');
	// nothing was sent anywhere but questions to the two catalogs
	assert.ok(catalogs.sent.every(url => /^https:\/\/(openlibrary\.org|www\.wikidata\.org)\//.test(url)));
});
test('a narrator found by name alone is offered unticked, and a catalog that has no one says so', async () => {
	const catalogs = fakeCatalogs();
	const page = await boot({
		page: 'author.html',
		hash: '#a=Ann+Vale',
		files: {'books.json': JSON.stringify([{t: 'Tide Tables', a: ['Ann Vale']}])},
		catalogs: catalogs.fetch,
	});
	const {ctx, els, storage} = page;
	els.creditEditBtn.listeners.click[0]();
	await ctx.fillCredit();
	// her book has no id anywhere, so she is found by name: two on each catalog, which may be others
	assert.equal((els.cf_fill.innerHTML.match(/class="entryAnswer unsure"/g) || []).length, 4);
	assert.match(els.cf_fill.innerHTML, /found by name alone, so it may be another of that name/);
	assert.match(els.cf_fill.innerHTML, /<p class="hint">1 work, best known for Tide Tables 1988<\/p>/);
	const ticks = [...Array(20).keys()].map(i => els[`cf_fill-pick-${i}`]).filter(Boolean);
	assert.ok(ticks.length > 8);
	assert.ok(ticks.every(t => !t.checked));
	// adding with nothing ticked adds nothing
	els.cf_fillAdd.listeners.click[0]();
	assert.equal(els.ioStatus.textContent, 'Nothing was ticked, so nothing was added.');
	assert.equal(els.cf_bio.value, '');
	// one bio at most: ticking the other namesake's unticks the first
	await ctx.fillCredit();
	const bios = [...Array(20).keys()]
		.map(i => els[`cf_fill-pick-${i}`])
		.filter(t => t && /Bio: /.test(t.parentNode!.textContent));
	assert.equal(bios.length, 2);
	bios[0].checked = true;
	bios[1].checked = true;
	bios[1].listeners.change[0]();
	assert.deepEqual(
		bios.map(t => t.checked),
		[false, true],
	);
	els.cf_fillAdd.listeners.click[0]();
	assert.equal(els.cf_bio.value, 'Ann Vale edits tide tables.');
	assert.deepEqual((await kept(storage)).authors, {});
	// a closed form's answers are not listed
	const closing = ctx.fillCredit();
	els.cancelCredit.listeners.click[0]();
	await closing;
	assert.equal(els.cf_fill.innerHTML, '');
	// no one of that name
	const nobody = await boot({
		page: 'narrator.html',
		hash: '#n=Hollis+Marr',
		files: {'books.json': JSON.stringify([LANTERN_KEEPER])},
		catalogs: catalogs.fetch,
	});
	nobody.els.creditEditBtn.listeners.click[0]();
	await nobody.ctx.fillCredit();
	assert.match(nobody.els.cf_fill.innerHTML, /None of the other catalogs asked has Hollis Marr\./);
	// offline, it says so and changes nothing
	const offline = await boot({
		page: 'author.html',
		hash: '#a=Ann+Vale',
		files: {'books.json': JSON.stringify([LANTERN_KEEPER])},
	});
	offline.els.creditEditBtn.listeners.click[0]();
	await offline.ctx.fillCredit();
	assert.match(
		offline.els.cf_fill.innerHTML,
		/Open Library couldn't be asked: this browser could not reach Open Library/,
	);
	assert.equal(offline.els['cf_fill-pick-0'], undefined);
});
test("the Edit page's Ask the catalogs fills in the series panel too, and Review & save lists what was added", async () => {
	const hc = fakeHardcover(hardcoverState());
	const catalogs = fakeCatalogs();
	let markWikidataAsked!: () => void;
	let releaseWikidata!: () => void;
	const wikidataAsked = new Promise<void>(resolve => (markWikidataAsked = resolve));
	const wikidataAnswer = new Promise<void>(resolve => (releaseWikidata = resolve));
	const storage = new Map<string, string>([['audiobook-catalog-hardcover-token', 'tok-123']]);
	const tidewater = {t: 'Tidewater', a: ['Ann Vale'], s: 'Gull Isle', sn: '1', ext: {hardcover: '77'}};
	const page = await bootEdit('Gull Isle', {
		files: {'books.json': JSON.stringify([tidewater])},
		catalogs: async (url: string) => {
			const request = new URL(url);
			if (request.hostname === 'www.wikidata.org' && request.searchParams.get('search') === 'Gull Isle') {
				markWikidataAsked();
				await wikidataAnswer;
			}
			return catalogs.fetch(url);
		},
		hardcover: hc.fetch,
		setTimeout: done => setTimeout(done), // no waiting between the questions
		storage,
	});
	const {ctx, els} = page;
	await ctx.ASKING;
	await idle();
	assert.equal(els.sf_fill.innerHTML, '', 'nothing is asked until Ask the catalogs is pressed');
	assert.equal(els.seriesFillBtn, undefined, 'one button asks about both the series and its books');
	els.sf_total.value = 'many';
	els.sf_status.value = 'paused';
	const booksBefore = els.editBooks.innerHTML;
	const notesBefore = els.catalogNotes.innerHTML;
	els.askBtn.listeners.click[0]();
	const asking = ctx.ASKING;
	try {
		await Promise.race([wikidataAsked, asking]);
		assert.equal(els.askBtn.disabled, true);
		els.askBtn.listeners.click[0]();
		assert.equal(ctx.ASKING, asking, 'another click joins the active request');
		assert.equal(els.editBooks.innerHTML, booksBefore, 'book suggestions wait for the series lookup');
		assert.equal(els.catalogNotes.innerHTML, notesBefore);
		assert.equal(els.sf_fill.innerHTML, '');
	} finally {
		releaseWikidata();
	}
	await asking;
	await idle();
	assert.equal(els.askBtn.disabled, false);
	assert.notEqual(els.editBooks.innerHTML, booksBefore);
	assert.equal(hc.sent.filter(({query}) => query.startsWith('query BookParts')).length, 1);
	const drawn = els.sf_fill.innerHTML;
	assert.match(
		drawn,
		/Hardcover: <a href="https:\/\/hardcover\.app\/id\/series\/3102"[^>]*>Gull Isle<\/a>, named on your books there/,
	);
	assert.match(drawn, /Wikidata: <a [^>]*>Gull Isle<\/a>, found by name alone/);
	assert.doesNotMatch(drawn, /Books released so far/, 'a count is kept, so none is offered');
	// Hardcover's are ticked, Wikidata's (found by name) are not
	const ticks = [0, 1, 2, 3].map(i => els[`sf_fill-pick-${i}`]);
	assert.deepEqual(
		ticks.map(t => [t.parentNode!.textContent, t.checked]),
		[
			['Status: complete', true],
			['Its id on Hardcover: 3102', true],
			['Its id on Wikidata: Q9003', false],
			['Its id on Goodreads: 6611', false],
		],
	);
	assert.equal(els.sf_status.value, 'paused');
	assert.equal(els.sf_ext_hardcover.parentElement!.hidden, true);
	assert.equal(els.sf_ext_goodreads.parentElement!.hidden, true);
	ticks[3].checked = true;
	els.sf_fillAdd.listeners.click[0]();
	assert.equal(els.sf_total.value, 'many');
	assert.equal(els.sf_status.value, 'paused-complete');
	assert.equal(els.sf_ext_hardcover.value, '3102');
	assert.equal(els.sf_ext_goodreads.value, '6611');
	assert.equal(els.sf_ext_wikidata.value, '');
	assert.equal(els.sf_ext_hardcover.parentElement!.hidden, false);
	assert.equal(els.sf_ext_goodreads.parentElement!.hidden, false);
	assert.equal(els.sf_ext_wikidata.parentElement!.hidden, true);
	assert.equal(els['sf_ext_add-goodreads'].hidden, true);
	assert.equal(els.ioStatus.textContent, 'Added 3 values to the form; save it to keep them.');
	assert.deepEqual((await kept(storage)).seriesInfo, {}, 'nothing is kept before Save');
	assert.ok(await saveEdit(page));
	assert.deepEqual((await kept(storage)).seriesInfo['Gull Isle'], {
		total: 'many',
		status: 'paused-complete',
		ext: {goodreads: '6611', hardcover: '3102'},
	});
	assert.ok(
		hc.sent.every(s => s.query.startsWith('query ')),
		'Hardcover was only asked',
	);
});
// ------------------------------------------------------------------ places (SETTING_FILES, smoke.ts)
test('the places page lists every place as nested cards, the places within each inside it, and a search finds one by name', async () => {
	const {els, readable} = await boot({page: 'places.html', files: SETTING_FILES});
	await idle();
	assert.equal(els.subtitle.textContent, '3 places across 3 audiobooks');
	// adding a place is a button: its name is typed in the form
	assert.match(els.addPlace.outerHTML, /<a class="addbtn" id="addPlace" href="place\.html#new">\+ Add a place<\/a>/);
	assert.equal(els.newPlaceName, undefined);
	assert.equal(els.q.getAttribute('aria-label'), 'Search places');
	const html = readable(els.placeBody.innerHTML);
	// a card: its name, how many books are set there (and in the places within it), and how many places are within
	const card = (name: string, books: string, places = '') =>
		`<li class="placeCard"><div class="placeCardHead"><a class="placeName" href="place.html#place=${name.replace(/ /g, '+')}">${name}</a></div><p class="placeMeta"><span class="placeBooks">${books}</span>${places && `<span class="placesWithin">${places}</span>`}</p>`;
	assert.ok(
		html.startsWith(
			`<ul class="placeCards top">${card('Emberlands', '1 book, 1 more within', '2 places within')}<ul class="placeCards inner">${card('Gull Coast', '1 book within', '1 place within')}<ul class="placeCards inner">`,
		),
		html,
	);
	// a note goes below its counts
	assert.ok(
		html.includes(
			`${card('Port Wren', '1 book')}<p class="placeNote">A port town.</p></li></ul></li></ul></li></ul>`,
		),
		html,
	);
	els.q.value = 'wren';
	els.q.listeners.input[0]();
	const found = readable(els.placeBody.innerHTML);
	assert.match(
		found,
		/^<ul class="placeCards top found"><li class="placeCard"><div class="placeCardHead"><a [^>]*>Port Wren<\/a> <span class="within">in Gull Coast<\/span><\/div><p class="placeMeta"><span class="placeBooks">1 book<\/span><\/p>/,
	);
	assert.doesNotMatch(found, /Emberlands<\/a>/);
	// a search that finds none says what to do
	els.q.value = 'atlantis';
	els.q.listeners.input[0]();
	assert.equal(
		els.placeBody.textContent,
		'No places match your search. Try part of a name, or clear the search to see every place.',
	);
});
test('the places cards count a book once in a place, however many of the places within it it is set in', async () => {
	const files = {
		...SETTING_FILES,
		'books.json': JSON.stringify([
			{t: 'The Tidewright', a: ['Ann Vale'], pl: ['Port Wren', 'Gull Coast', 'Emberlands']},
			{t: 'Salt and Ember', a: ['Bo Reyes'], pl: ['Port Wren', 'Dun Moor']},
			{t: 'A Quiet Harbor', a: ['Cy Hale'], pl: ['Dun Moor']},
		]),
		'places.json': JSON.stringify({
			'Port Wren': {in: ['Gull Coast']},
			'Gull Coast': {in: ['Emberlands']},
			'Dun Moor': {in: ['Emberlands']},
			Emberlands: {},
		}),
	};
	const {els, readable} = await boot({page: 'places.html', files});
	await idle();
	const html = readable(els.placeBody.innerHTML);
	const count = (name: string) =>
		html
			.match(
				new RegExp(
					`>${name}</a></div><p class="placeMeta"><span class="placeBooks">([^<]*)</span>(?:<span class="placesWithin">([^<]*)<)?`,
				),
			)!
			.slice(1);
	assert.deepEqual(
		count('Emberlands'),
		['1 book, 2 more within', '3 places within'],
		'The Tidewright is set there itself',
	);
	assert.deepEqual(count('Gull Coast'), ['1 book, 1 more within', '1 place within']);
	assert.deepEqual(count('Dun Moor'), ['2 books', undefined]);
	assert.deepEqual(count('Port Wren'), ['2 books', undefined]);
});
test('a place part of several shows under each, but the places within it only once', async () => {
	const files = {
		...SETTING_FILES,
		'places.json': JSON.stringify({
			'Port Wren': {in: ['Gull Coast', 'Tide Isles']},
			'Wren Harbor': {in: ['Port Wren']},
			'Gull Coast': {in: ['Emberlands']},
			'Tide Isles': {},
		}),
	};
	const {els, readable} = await boot({page: 'places.html', files});
	await idle();
	const html = readable(els.placeBody.innerHTML);
	assert.equal(html.match(/>Port Wren<\/a>/g)!.length, 2, 'under the Gull Coast and the Tide Isles');
	assert.equal(html.match(/>Wren Harbor<\/a>/g)!.length, 1, 'once, under the first');
	assert.match(
		html,
		/>Port Wren<\/a> <span class="within">\(the places within it are under <a href="place\.html#place=Gull\+Coast">Gull Coast<\/a>\)<\/span>/,
	);
});
test("a place's page shows what it is within, who made it, the places within it as cards, and the books set there and in them as covers", async () => {
	const {ctx, els, storage, readable} = await boot({
		page: 'place.html',
		hash: '#place=Emberlands',
		files: SETTING_FILES,
	});
	await idle();
	assert.equal(ctx.document.title, 'Emberlands · Audiobook Catalog');
	assert.equal(els.subtitle.textContent, '2 audiobooks set here or in a place within it');
	const html = readable(els.placeBody.innerHTML);
	assert.equal(els.pageTitle.textContent, 'Emberlands');
	assert.match(html, /Created by <a href="author\.html#a=Ann\+Vale">Ann Vale<\/a>/);
	assert.match(html, /Rights held by Gullwing Games/);
	// what it is within, as a breadcrumb: a world is within none
	assert.equal(
		readable(els.crumbList.innerHTML),
		'<li><a href="places.html">Places</a></li><li><span aria-current="page">Emberlands</span></li>',
	);
	// the places within it as cards, each with the places within it inside
	assert.match(
		html,
		/<h2 class="placeHead" id="withinHead">Places within it<\/h2><ul class="placeCards top"><li class="placeCard">.*>Gull Coast<\/a>.*<ul class="placeCards inner"><li class="placeCard">.*>Port Wren<\/a>/,
	);
	assert.doesNotMatch(html, /<a class="placeName" href="place\.html#place=Emberlands">/, 'not itself');
	// the books set there, and in the places within it, as covers
	assert.match(
		html,
		/<h2 class="placeHead" id="booksHead">Books set here<\/h2><div class="series-group"><p class="series-title">Set here <span class="n">1 book<\/span><\/p><div class="tiles"><div class="tile" data-id="[^"]+"><a class="coverLink" href="book\.html#book=Salt\+and\+Ember"/,
	);
	assert.match(
		html,
		/<a href="#place=Port\+Wren">Port Wren<\/a> <span class="n">1 book<\/span><\/p><div class="tiles"><div class="tile" data-id="[^"]+"><a class="coverLink" href="book\.html#book=The\+Tidewright"/,
	);
	assert.match(html, /<a class="btn sedit" href="#new=id-\d+">\+ Add a place within it<\/a>/);

	// a place: what it is part of, and what that is within; no tree when nothing is within it
	const wren = await boot({page: 'place.html', hash: '#place=Port+Wren', storage});
	await idle();
	const place = wren.readable(wren.els.placeBody.innerHTML);
	assert.match(place, /Part of <a href="#place=Gull\+Coast">Gull Coast<\/a>/);
	assert.match(place, /Also within <a href="#place=Emberlands">Emberlands<\/a>/);
	assert.doesNotMatch(place, /Places within it/);
	// the books set there alone, under no heading of their own
	assert.match(
		place,
		/<h2 class="placeHead" id="booksHead">Books set here<\/h2><div class="series-group"><div class="tiles"><div class="tile" /,
	);
	// its breadcrumb: Places, what it is within outermost first, each a link, then itself
	assert.equal(
		wren.readable(wren.els.crumbList.innerHTML),
		'<li><a href="places.html">Places</a></li><li><a href="#place=Emberlands">Emberlands</a></li><li><a href="#place=Gull+Coast">Gull Coast</a></li><li><span aria-current="page">Port Wren</span></li>',
	);
	assert.equal(wren.els.subtitle.textContent, '1 audiobook set here');
});
test("a place is edited, renamed and removed on its page, and can't be put within itself", async () => {
	const {els, storage} = await boot({page: 'place.html', hash: '#place=Gull+Coast', files: SETTING_FILES});
	await idle();
	const submit = () => els.placeForm.listeners.submit[0]({preventDefault() {}});
	els.placeBody.querySelector('.aedit')!.listeners.click[0]();
	assert.ok(els.placeForm.classList.contains('open'));
	assert.equal(els.placeFormTitle.textContent, 'Edit place: Gull Coast');
	assert.equal(els.sf_in.value, 'Emberlands');
	// it has no ids: no id field shows until one is picked under + Add an id
	assert.ok(els.sf_ext.children.every(div => div.hidden));
	els['sf_ext_add-wikidata'].listeners.click[0]();
	assert.deepEqual(
		els.sf_ext.children.filter(div => !div.hidden).map(div => div.querySelector('input')!.getAttribute('id')),
		['sf_ext_wikidata'],
	);
	// a place within it can't be what it is part of
	els.sf_in.value = 'Emberlands, Port Wren';
	submit();
	assert.match(els.placeFormError.textContent, /can't be part of Port Wren: it is within Gull Coast already/);
	els.sf_in.value = 'Emberlands';
	els.sf_name.value = 'Gull Shore';
	els.sf_note.value = '  Windy  cliffs. ';
	els.sf_ext_wikidata.value = 'https://www.wikidata.org/wiki/Q4242';
	submit();
	assert.ok(!els.placeForm.classList.contains('open'));
	assert.equal(els.ioStatus.textContent, 'Renamed Gull Coast to Gull Shore on 0 books.');
	const stored = await kept(storage);
	assert.deepEqual(stored.places['Gull Shore'], {
		in: ['Emberlands'],
		note: 'Windy cliffs.',
		ext: {wikidata: 'Q4242'},
	});
	assert.deepEqual(stored.places['Port Wren'].in, ['Gull Shore'], 'the places within it follow');
	assert.equal(stored.places['Gull Coast'], undefined);

	// removing it puts its places in what it was part of
	els.placeBody.querySelector('.aedit')!.listeners.click[0]();
	els.placeRemoveBtn.listeners.click[0]();
	assert.match(
		els.placeFormError.textContent,
		/^This removes Gull Shore, where no book is set; the places within it stay/,
	);
	els.placeRemoveBtn.listeners.click[0]();
	const after = await kept(storage);
	assert.equal(after.places['Gull Shore'], undefined);
	assert.deepEqual(after.places['Port Wren'].in, ['Emberlands']);
	assert.equal(els.ioStatus.textContent, 'Removed Gull Shore.');
});
test('a new place is named in its form; one added from a place is within it', async () => {
	// + Add a place on the list: an empty form
	const blank = await boot({page: 'place.html', hash: '#new', files: SETTING_FILES});
	await idle();
	const {els} = blank;
	assert.ok(els.placeForm.classList.contains('open'));
	assert.equal(els.placeFormTitle.textContent, 'New place');
	assert.equal(els.sf_name.value, '');
	assert.equal(els.sf_in.value, '');
	assert.equal(els.placeRemoveBtn.hidden, true);
	els.placeForm.listeners.submit[0]({preventDefault() {}});
	assert.equal(els.placeFormError.textContent, 'Give the place a name.');
	els.sf_name.value = 'Emberlands';
	els.placeForm.listeners.submit[0]({preventDefault() {}});
	assert.equal(els.placeFormError.textContent, 'There is already a place called Emberlands.');
	// Cancel adds nothing, and goes back to the list
	els.cancelPlace.listeners.click[0]();
	assert.equal(blank.ctx.location.assigned, 'places.html');

	// + Add a place within it, on a place's page: its Part of is filled in
	const id = blank.get("CATALOG.nameIds.places.get('Emberlands')");
	const {ctx, els: form, storage} = await boot({page: 'place.html', hash: '#new=' + id, storage: blank.storage});
	await idle();
	assert.equal(form.subtitle.textContent, 'A new place within Emberlands');
	assert.equal(form.sf_in.value, 'Emberlands');
	form.sf_name.value = ' Tide Isles ';
	form.sf_by.value = 'Dee Marsh';
	form.placeForm.listeners.submit[0]({preventDefault() {}});
	assert.equal(form.ioStatus.textContent, 'Added Tide Isles.');
	const stored = await kept(storage);
	assert.deepEqual(stored.places['Tide Isles'], {in: ['Emberlands'], by: ['Dee Marsh']});
	// saved, its page shows it, known by its id
	const tide = databaseOf(storage)
		.records('places')
		.find(x => x.name === 'Tide Isles');
	assert.equal(ctx.location.hash, '#place=' + tide.id);
	assert.equal(form.pageTitle.textContent, 'Tide Isles');
	// its creator is an author of their own, though no book of theirs is in the catalog
	assert.ok(
		databaseOf(storage)
			.records('contributors')
			.some(c => c.name === 'Dee Marsh' && c.kind === 'author'),
	);
});
test("a book's page lists its places with what each is within, and the Edit page sets them", async () => {
	const book = await bootBook('The Tidewright', {files: SETTING_FILES});
	await idle();
	assert.match(
		book.readable(book.els.results.innerHTML),
		/<dt>Set in<\/dt><dd><a href="place\.html#place=Port\+Wren">Port Wren<\/a> <span class="within">\(Gull Coast, Emberlands\)<\/span><\/dd>/,
	);
	const edit = await boot({
		page: 'edit.html',
		hash: '#book=' + bookIdOf(book.get, 'The Tidewright'),
		storage: book.storage,
	});
	await idle();
	assert.equal(edit.els.b0_pl.value, 'Port Wren');
	typeIn(edit.els, 'b0_pl', 'Port Wren, Saltmarsh');
	edit.els.b0_pl.dispatch('input');
	assert.deepEqual(edit.get('DRAFTS[0].book.places'), ['Port Wren', 'Saltmarsh']);
	assert.match(edit.els.b0_plNew.textContent, /New place: Saltmarsh/);
});

test('saving a book keeps a publisher whose name has a comma, and still parts new names at commas', async () => {
	const files = {
		'books.json': JSON.stringify([
			{
				t: 'Pike Water',
				a: ['Bo Reed'],
				e: [{ext: {'audible.com': 'B0PIKE0001'}, p: ['Tern Press, Harbor Division']}],
			},
			{t: 'Pike Ford', a: ['Bo Reed'], e: [{ext: {'audible.com': 'B0PIKE0002'}}]},
		]),
	};
	const edit = await bootEditBook('Pike Water', {files});
	assert.equal(edit.els.b0e0_p.value, 'Tern Press, Harbor Division');
	typeIn(edit.els, 'b0_g', 'Fantasy');
	assert.equal(await saveEdit(edit), true);
	const {storage} = edit;
	assert.deepEqual((await kept(storage)).books[0].e[0].p, ['Tern Press, Harbor Division']);
	// another book's page knows the name from the catalog, and new names typed beside it are parted
	const ford = await bootEditBook('Pike Ford', {storage, files: null});
	typeIn(ford.els, 'b0e0_p', 'Tern Press, Harbor Division, Gull Audio, Wren Sound');
	assert.equal(await saveEdit(ford), true);
	assert.deepEqual((await kept(storage)).books[1].e[0].p, [
		'Tern Press, Harbor Division',
		'Gull Audio',
		'Wren Sound',
	]);
});
test('the Edit series page keeps a publisher whose name has a comma when another field of the edition changes', async () => {
	const files = {
		'books.json': JSON.stringify([
			{
				t: 'Pike 1',
				a: ['Bo Reed'],
				s: 'Pike Saga',
				sn: '1',
				e: [{ext: {'audible.com': 'B0PIKE0001'}, p: ['Tern Press, Harbor Division']}],
			},
		]),
	};
	const edit = await bootEdit('Pike Saga', {files});
	edit.els.b0e0_n.value = 'Cy Hale';
	edit.els.b0e0_n.listeners.change[0]();
	assert.equal(await saveEdit(edit), true);
	assert.deepEqual((await kept(edit.storage)).books[0].e[0], {
		ext: {'audible.com': 'B0PIKE0001'},
		n: ['Cy Hale'],
		p: ['Tern Press, Harbor Division'],
	});
});
test("the Edit page's author, series, narrator and publisher fields offer the names the catalog has as they are typed, and say which are new", async () => {
	const edit = await bootEditBook(SALT_ROAD);
	const {ctx, els, get, run} = edit;
	await ctx.loadFormNames();
	assert.deepEqual(get('FORM_NAMES.publisher').sort(), ['Gullwing Audio', 'Harbourlight Sound', 'Kestrel Row Audio']);
	const options = (list: any) => [...list.innerHTML.matchAll(/<li [^>]*>([^<]*)<\/li>/g)].map(m => m[1]);
	// the authors: the name the cursor is in is looked up, leaving out the ones the field has
	assert.equal(els.b0_a.getAttribute('role'), 'combobox');
	assert.equal(els.b0_a.value, 'Marisol Quenby');
	els.b0_a.value = 'Marisol Quenby, ren';
	els.b0_a.dispatch('input');
	assert.deepEqual(options(els.b0_aList), ['Odalys Rennick']);
	assert.equal(els.b0_a.getAttribute('aria-expanded'), 'true');
	els.b0_a.value = 'Marisol Quenby, o';
	els.b0_a.dispatch('input');
	assert.deepEqual(
		options(els.b0_aList),
		['Odalys Rennick', 'Priya Ostrander', 'Ferran Doyle', 'Wendell Ashcombe'],
		'names starting with it first, then a word, then anywhere',
	);
	// picked with the arrow keys and Enter, and read as if typed
	let prevented = false;
	els.b0_a.dispatch('keydown', {key: 'ArrowDown'});
	els.b0_a.dispatch('keydown', {key: 'ArrowDown'});
	assert.equal(els.b0_a.getAttribute('aria-activedescendant'), 'b0_aList-1');
	assert.match(
		els.b0_aList.innerHTML,
		/<li id="b0_aList-1" role="option" aria-selected="true" class="active">Priya Ostrander<\/li>/,
	);
	els.b0_a.dispatch('keydown', {
		key: 'Enter',
		preventDefault() {
			prevented = true;
		},
	});
	assert.ok(prevented);
	assert.equal(els.b0_a.value, 'Marisol Quenby, Priya Ostrander, ');
	assert.deepEqual(get('DRAFTS[0].book.authors'), ['Marisol Quenby', 'Priya Ostrander']);
	assert.equal(els.b0_aList.innerHTML, '');
	assert.equal(els.b0_a.getAttribute('aria-expanded'), 'false');
	// Escape closes the list, leaving what was typed
	els.b0_a.value = 'Wen';
	els.b0_a.dispatch('input');
	assert.deepEqual(options(els.b0_aList), ['Wendell Ashcombe']);
	els.b0_a.dispatch('keydown', {key: 'Escape'});
	assert.equal(els.b0_aList.innerHTML, '');
	assert.equal(els.b0_a.value, 'Wen');
	assert.equal(els.b0_aNew.textContent, 'New author: Wen, added to the catalog when this is saved.');
	typeIn(els, 'b0_a', 'Marisol Quenby, Priya Ostrander, ');
	// an edition's narrators and publishers: a click picks one, and the edition has it
	const narrators = els.b0e0_n;
	assert.equal(narrators.value, 'Tobias Frane');
	narrators.value = 'Tobias Frane, ing';
	narrators.dispatch('input');
	assert.deepEqual(options(els.b0e0_nList), ['Ingrid Voss']);
	els.b0e0_nList.children[0].dispatch('click');
	assert.equal(els.b0e0_n.value, 'Tobias Frane, Ingrid Voss, ');
	assert.deepEqual(get('DRAFTS[0].book.editions[0].narrators'), ['Tobias Frane', 'Ingrid Voss']);
	els.b0e0_p.value = 'kes';
	els.b0e0_p.dispatch('input');
	assert.deepEqual(options(els.b0e0_pList), ['Kestrel Row Audio']);
	els.b0e0_pList.children[0].dispatch('click');
	assert.equal(els.b0e0_p.value, 'Kestrel Row Audio, ', 'ready for another publisher');
	assert.deepEqual(get('DRAFTS[0].book.editions[0].publishers'), ['Kestrel Row Audio']);
	assert.equal(els.b0e0_pNew.hidden, true, 'a name the catalog has is not new');
	els.b0_a.dispatch('input');
	assert.equal(els.b0_aNew.hidden, true);
	// a name the catalog doesn't have is typed as before, and the field says it is new; only a comma parts
	// publishers, as "&" is part of many a name
	els.b0e0_p.value = 'Kestrel Row Audio, Wren & Finch Sound';
	els.b0e0_p.dispatch('input');
	assert.equal(els.b0e0_pList.innerHTML, '');
	assert.equal(els.b0e0_pNew.hidden, false);
	assert.equal(
		els.b0e0_pNew.textContent,
		'New publisher: Wren & Finch Sound, added to the catalog when this is saved.',
	);
	els.b0e0_p.listeners.change[0]();
	els.b0_s.value = 'Brand New Saga';
	els.b0_s.dispatch('input');
	assert.equal(els.b0_sNew.textContent, 'New series: Brand New Saga, added to the catalog when this is saved.');
	els.b0_s.value = 'The Lantern Coast';
	els.b0_s.dispatch('input');
	assert.equal(els.b0_sNew.hidden, true);
	assert.equal(await saveEdit(edit), true);
	assert.equal(els.ioStatus.textContent, `Saved ${SALT_ROAD}. New in the catalog: the publisher Wren & Finch Sound.`);
	const saved = (await kept(edit.storage)).books[0];
	assert.deepEqual(saved.a, ['Marisol Quenby', 'Priya Ostrander']);
	assert.deepEqual(
		[saved.e[0].n, saved.e[0].p],
		[
			['Tobias Frane', 'Ingrid Voss'],
			['Kestrel Row Audio', 'Wren & Finch Sound'],
		],
	);
	assert.ok(run('FORM_NAMES.author.length') > 0);
});
test('authors are lists: the author filter offers each author on its own, and its Edit page edits them as text', async () => {
	const {ctx, els, readable, storage} = await boot({page: 'library.html', hash: '#view=books'});
	const nine = demoBooks.find(b => b.t === 'Nine Ways to Lose a Kingdom');
	assert.deepEqual(nine.a, ['Ferran Doyle', 'Priya Ostrander'], 'the demo data has a book with two authors');
	assert.match(readable(els.authorFilter.innerHTML), /<option value="Priya Ostrander">Priya Ostrander<\/option>/);
	assert.doesNotMatch(readable(els.authorFilter.innerHTML), /Ferran Doyle, Priya Ostrander/);
	assert.equal((readable(els.authorFilter.innerHTML).match(/<option value="Priya Ostrander">/g) || []).length, 1);
	// each author's name links to their page
	assert.match(
		readable(els.results.innerHTML),
		/<div class="tileMeta"><a href="author\.html#a=Ferran\+Doyle">Ferran Doyle<\/a>, <a href="author\.html#a=Priya\+Ostrander">Priya Ostrander<\/a><\/div>/,
	);
	els.authorFilter.value = 'Priya Ostrander';
	await ctx.refreshView();
	await idle();
	assert.equal(cards(els.results.innerHTML), 3, 'her two books and the one she co-wrote');

	const edit = await bootEditBook(nine.t, {storage});
	assert.equal(edit.els.b0_a.value, 'Ferran Doyle, Priya Ostrander');
	typeIn(edit.els, 'b0_a', 'Ferran Doyle & Cass Merriweather');
	assert.equal(await saveEdit(edit), true);
	assert.deepEqual((await kept(storage)).books.find((b: any) => b.t === nine.t).a, [
		'Ferran Doyle',
		'Cass Merriweather',
	]);

	// The list shows each author and narrator as a separate link.
	const mine = JSON.stringify([
		{t: 'Old Style', a: ['Ann Vale', 'Bo Reed'], e: [{ext: {'audible.com': 'B1'}, n: ['Cy Hale', 'Di Moss']}]},
	]);
	const old = await boot({
		page: 'library.html',
		hash: '#view=books',
		files: {'books.json': mine},
		storage: listLayout(),
	});
	assert.deepEqual((await kept(old.storage)).books, [
		{t: 'Old Style', a: ['Ann Vale', 'Bo Reed'], e: [{ext: {'audible.com': 'B1'}, n: ['Cy Hale', 'Di Moss']}]},
	]);
	await idle();
	assert.match(old.readable(old.els.authorFilter.innerHTML), /<option value="Bo Reed">/);
	assert.match(
		old.readable(old.els.results.innerHTML),
		/Ann Vale<\/a>, <a [^>]*>Bo Reed<\/a>, narrated by <a href="narrator\.html#n=Cy\+Hale">Cy Hale<\/a>, <a href="narrator\.html#n=Di\+Moss">Di Moss<\/a><\/div>/,
	);
});
test("an address pasted into a series', person's or book's id field becomes the id when the field is left", async () => {
	const {els} = await bootEdit('The Lantern Coast');
	const leave = (input: any, value: any) => {
		input.value = value;
		input.dispatch('focusout');
		return input.value;
	};
	assert.equal(
		leave(els.sf_ext_audible, 'https://www.audible.com/series/The-Lantern-Coast-Audiobooks/B0LANTERN1?ref=x'),
		'B0LANTERN1',
	);
	assert.equal(leave(els.sf_ext_goodreads, ' https://www.goodreads.com/series/90002-the-lantern-coast '), '90002');
	assert.equal(
		leave(els.sf_ext_hardcover, 'https://hardcover.app/series/the-lantern-coast'),
		'the-lantern-coast',
		'the name in it, until Hardcover gives the number',
	);
	// another Audible site keeps its address, so the site isn't lost
	assert.equal(
		leave(els.sf_ext_audible, 'https://www.audible.co.uk/series/Lantern/B0LANTERN1?ref=x'),
		'https://www.audible.co.uk/series/B0LANTERN1',
	);
	// pasted into another catalog's field, it moves to that one's
	els.sf_ext_goodreads.value = '';
	assert.equal(leave(els.sf_ext_audible, 'https://www.goodreads.com/series/90003'), '');
	assert.equal(els.sf_ext_goodreads.value, '90003');
	// unless that one holds another id; what isn't an address there is left for Save to refuse
	assert.equal(
		leave(els.sf_ext_audible, 'https://www.goodreads.com/series/90004'),
		'https://www.goodreads.com/series/90004',
	);
	assert.equal(els.sf_ext_goodreads.value, '90003');
	assert.equal(
		leave(els.sf_ext_goodreads, 'https://www.goodreads.com/book/show/4242'),
		'https://www.goodreads.com/book/show/4242',
	);
	assert.equal(leave(els.sf_ext_goodreads, ''), '');

	// a book's ids, and a narrator's
	const book = await bootEditBook(SALT_ROAD);
	assert.equal(leave(book.els.b0_ext_openlibrary, 'https://openlibrary.org/works/OL123W/The_Salt_Road'), 'OL123W');
	assert.equal(leave(book.els.b0_ext_wikidata, 'https://www.wikidata.org/wiki/Q1001'), 'Q1001');
	const narrator = await boot({page: 'narrator.html', hash: '#n=Tobias+Frane'});
	narrator.els.creditEditBtn.listeners.click[0]();
	assert.equal(
		leave(narrator.els.cf_ext_goodreads, 'https://www.goodreads.com/author/show/5150.Tobias_Frane'),
		'5150',
	);
});
