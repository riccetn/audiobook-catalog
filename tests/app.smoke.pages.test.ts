// Browser smoke tests: the pages themselves (the shell, the theme, the addresses), browsing the series and books, and
// a book and its editions on its page and its Edit page. The pages run in Node against a fake DOM (boot() in smoke.ts).
// Run with:  npm run test
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import vm from 'node:vm';
import {stylesheet as sharedStyles} from '@riccetn/shared-ui';
import {stylesheet, NAV, TABS} from '../build.mjs';
import {
	addEditionOn,
	ALL_PAGES,
	bookIdOf,
	boot,
	bootAdd,
	bootBook,
	bootEdit,
	bootEditBook,
	bootSeries,
	cards,
	DEMO,
	DEMO_INFO,
	demoBooks,
	draftEditions,
	entryOf,
	FakeElement,
	hashValue,
	idle,
	kept,
	listedTitles,
	listLayout,
	modulesOf,
	MOVED_PAGES,
	PAGES,
	parseBody,
	read,
	root,
	SALT_ROAD,
	saveEdit,
	seriesIdOf,
	seriesNames,
	SETTING_FILES,
	settle,
	tracks,
	typeBookId,
	typeIn,
} from './smoke.ts';

const IMPORT_PAGE_ONLY = [
	'modules/catalog-connectors.js',
	'modules/catalog-lookup.js',
	'modules/entry-lookup.js',
	'entry-fill.js',
	'modules/shelf-sync.js',
	'modules/book-source.js',
	'modules/file-importer.js',
	'modules/backup.js',
	'modules/merger.js',
	'modules/comparison.js',
	'modules/catalog-sync.js',
	'sync.js',
];
// what Tidy up needs of it too: Box sets keeps box sets as their titles as an import would (Merger), and lists the
// books it adds as a comparison does
const TIDY_TOO = ['modules/merger.js', 'modules/comparison.js'];
for (const page of ALL_PAGES) {
	const html = read(page);
	assert.equal(entryOf(page).length, 1, `${page} loads one module`);
	// and one script of its own: the theme picked, put on the page in its <head>, before it is drawn
	assert.deepEqual(
		[...html.matchAll(/<script\b[^>]*>/g)].map(([tag]) => tag),
		['<script>', `<script type="module" src="${entryOf(page)[0]}">`],
		`${page} loads no other scripts`,
	);
	assert.ok(html.indexOf('<script>') < html.indexOf('</head>'), page);
	for (const shared of ['store.js', 'modules/catalog.js'])
		assert.ok(modulesOf(entryOf(page)[0]).includes(shared), `${page} imports ${shared}`);
	// what only Import & sync needs (the catalogs' connectors, backups, imports and comparisons) no other page
	// loads, but Tidy up's Box sets; the Edit page loads the lookup of other catalogs with import() when Fill in is used
	if (page !== 'import.html')
		for (const only of IMPORT_PAGE_ONLY)
			assert.equal(
				modulesOf(entryOf(page)[0]).includes(only),
				page === 'tidy.html' && TIDY_TOO.includes(only),
				`${page} doesn't load ${only}`,
			);
	assert.ok(html.includes('<link rel="stylesheet" href="styles.css">'), page);
	for (const other of PAGES) assert.ok(html.includes(`href="${other}"`), `${page} links to ${other}`);
	assert.doesNotMatch(html, /Catalog<\/a>/, `${page}: Series and Books in the nav instead`);
	// a keyboard can skip the sidebar, and the page's own content is its <main>, beside it
	assert.match(html, /<body>\s*<a class="skipLink" href="#main">Skip to content<\/a>\s*<div class="shell">/, page);
	assert.match(html, /<\/aside>\s*<main id="main" tabindex="-1">[\s\S]*<\/main>\s*<\/div>/, page);
	// the page's own heading is in its content: its name, or (a book's page) the book's title, drawn there
	const main = html.slice(html.indexOf('<main'), html.indexOf('</main>'));
	assert.equal((main.match(/<h1\b/g) || []).length, page === 'book.html' ? 0 : 1, `${page} has its heading`);
	assert.doesNotMatch(html.slice(0, html.indexOf('<main')), /<h1\b/, page);
	// every <select> has a name a screen reader can say: a label, an aria-label or a title
	for (const [select] of html.matchAll(/<select\b[^>]*>/g)) {
		const id = /id="([^"]*)"/.exec(select)?.[1];
		const inLabel = /<label>[^<]*$/.test(html.slice(0, html.indexOf(select)));
		assert.ok(
			/aria-label="|title="/.test(select) || (id && html.includes(`for="${id}"`)) || inLabel,
			`${page}: ${select} has a name`,
		);
	}
}
test('the shared UI precedes the catalog partials in name order, with every rule in a cascade layer', () => {
	const styles = path.join(root, 'src', 'styles');
	const partials = fs
		.readdirSync(styles)
		.filter(f => f.endsWith('.css'))
		.sort();
	const css = read('styles.css');
	assert.equal(css, stylesheet(), 'public/styles.css is what npm run pages writes from the partials now');
	assert.ok(css.startsWith(sharedStyles));
	let at = sharedStyles.length;
	for (const partial of partials) {
		const text = fs.readFileSync(path.join(styles, partial), 'utf8').trim();
		const found = css.indexOf(text, at);
		assert.ok(found >= at, `styles.css holds ${partial}, after the partials before it`);
		at = found + text.length;
	}
	// Without its comments, it starts by naming the layers in their order, and every rule is inside one of them.
	const bare = css.replace(/\/\*[\s\S]*?\*\//g, '');
	const LAYERS = ['tokens', 'base', 'layout', 'components', 'pages', 'utilities'];
	assert.match(bare, new RegExp(`^\\s*@layer ${LAYERS.join(', ')};`));
	const outermost: string[] = [];
	let depth = 0,
		start = 0;
	for (let i = 0; i < bare.length; i++) {
		if (bare[i] === '{' && depth++ === 0) outermost.push(bare.slice(start, i).trim());
		else if (bare[i] === '}' && --depth === 0) start = i + 1;
		else if (bare[i] === ';' && depth === 0) start = i + 1;
	}
	assert.equal(depth, 0, 'every { has its }');
	assert.ok(outermost.length >= partials.length - 1);
	for (const prelude of outermost) {
		const layer = /^@layer ([\w-]+)$/.exec(prelude)?.[1];
		assert.ok(layer && LAYERS.includes(layer), `"${prelude}" is in one of the layers`);
	}
});
test("a form's Cancel sits next to its Save, and a Remove button comes after both, apart from them", () => {
	let forms = 0;
	for (const page of ALL_PAGES) {
		for (const [, row] of read(page).matchAll(/<div class="formbtns">([\s\S]*?)<\/div>/g)) {
			const buttons = [...row.matchAll(/<button\b([^>]*)>([^<]*)<\/button>/g)].map(([, attrs, label]) => ({
				save: /class="save"/.test(attrs),
				label,
			}));
			const remove = buttons.findIndex(b => b.label.startsWith('Remove'));
			if (remove < 0) continue;
			forms++;
			const save = buttons.findIndex(b => b.save),
				cancel = buttons.findIndex(b => b.label === 'Cancel');
			assert.equal(cancel, save + 1, `${page}: Cancel follows Save`);
			assert.equal(remove, buttons.length - 1, `${page}: Remove comes last`);
		}
	}
	assert.equal(forms, 4, 'the author, narrator, publisher and place forms');
});
test("Skip to content focuses the page's content and leaves the address alone", async () => {
	const {ctx, run} = await boot({page: 'library.html', hash: '#view=books&q=salt'});
	let focused = false;
	run(`document.getElementById('main')`).focus = () => (focused = true);
	let prevented = false;
	run(`document.querySelector('a.skipLink')`).dispatch('click', {preventDefault: () => (prevented = true)});
	assert.ok(focused && prevented);
	assert.equal(ctx.location.hash, '#view=books&q=salt');
});
test('the sidebar lists the pages in their groups, each with its icon, and marks where the page is; the tab bar too', () => {
	const groups = NAV as {label: string; links: {href: string; label: string; icon: string; badge?: string}[]}[];
	const links = groups.flatMap(group => group.links);
	assert.deepEqual(links.map(link => link.href).sort(), [...PAGES].sort(), 'the pages a page links to are the nav');
	// each page's nav as written, by the list in build.mjs; a series', a book's and the Edit page mark the Library,
	// an author's, a narrator's and a publisher's People, a place's Places
	const UNDER: Record<string, string> = {
		'series.html': 'library.html',
		'book.html': 'library.html',
		'edit.html': 'library.html',
		'author.html': 'people.html',
		'narrator.html': 'people.html',
		'publisher.html': 'people.html',
		'place.html': 'places.html',
	};
	for (const page of ALL_PAGES) {
		const body = parseBody(read(page));
		const nav = body.querySelector('nav.pages')!;
		assert.ok(body.querySelector('aside.side')!.querySelector('nav.pages'), 'the nav is in the sidebar');
		// the groups: what you browse, then Manage, under its heading
		const lists = nav.querySelectorAll('ul');
		assert.deepEqual(
			lists.map(ul => ul.querySelectorAll('a').map(a => a.getAttribute('href'))),
			groups.map(group => group.links.map(link => link.href)),
		);
		assert.deepEqual(
			nav.querySelectorAll('p.navHead').map(p => p.textContent),
			groups.filter(group => group.label).map(group => group.label),
		);
		assert.equal(lists[1].getAttribute('aria-labelledby'), nav.querySelector('p.navHead')!.id);
		for (const [i, a] of nav.querySelectorAll('a').entries()) {
			assert.equal(a.querySelector('.navLabel')!.textContent, links[i].label);
			assert.equal(a.getAttribute('title'), links[i].label, 'its tooltip on the icon rail');
			assert.ok(a.querySelector(`span.icon.i-${links[i].icon}`), `${links[i].href} has its icon`);
			assert.ok(fs.existsSync(path.join(root, 'public', 'icons', 'ui', `${links[i].icon}.svg`)));
		}
		const here = UNDER[page] || page;
		const current = nav.querySelectorAll('a.current');
		assert.deepEqual(
			current.map(a => a.getAttribute('href')),
			[here],
			`${page} marks ${here}`,
		);
		// aria-current only on that page itself, not on a book's page under Books
		assert.equal(current[0].getAttribute('aria-current'), PAGES.includes(page) ? 'page' : null, page);
		assert.equal(nav.querySelectorAll('[aria-current]').length, PAGES.includes(page) ? 1 : 0);
		// Tidy up's count of possible duplicates is a badge, empty until it is counted
		assert.equal(nav.querySelector('a[href="tidy.html"]')!.querySelector('.badge')!.id, 'dupCount');

		// a phone's tab bar: Home, Library, Search, People, then More, which stands for every other page
		const bar = body.querySelector('nav.tabBar')!;
		assert.deepEqual(
			bar.children.map(tab => tab.getAttribute('href') || (tab.id === 'moreBtn' ? 'more' : 'search')),
			[...TABS, 'more'],
		);
		assert.ok(bar.children[2].classList.contains('openSearch'));
		assert.deepEqual(
			bar.children.map(tab => tab.querySelector('.tabLabel')!.textContent),
			['Home', 'Library', 'Search', 'People', 'More'],
		);
		const marked = bar.children.filter(tab => tab.classList.contains('current'));
		assert.deepEqual(
			marked.map(tab => tab.getAttribute('href') || tab.id),
			[TABS.includes(here) ? here : 'moreBtn'],
			`${page}'s tab`,
		);
		assert.equal(bar.querySelectorAll('[aria-current]').length, TABS.includes(page) ? 1 : 0);
		// the links in the tab bar are left out of More's sheet
		assert.deepEqual(
			nav.querySelectorAll('li.inTabs').map(li => li.querySelector('a')!.getAttribute('href')),
			TABS.filter(t => t !== 'search'),
		);
	}
});
test('on a phone, More opens the sidebar as a sheet over the page, and Esc, the shade or a link there closes it', async () => {
	const {els, run, fire} = await boot({page: 'import.html'});
	const more = els.moreBtn;
	assert.equal(more.getAttribute('aria-controls'), 'side');
	assert.ok(more.classList.contains('current'), 'Import & sync has no tab: More stands for it');
	assert.equal(more.getAttribute('aria-expanded'), 'false');
	assert.ok(els.sheetShade.hasAttribute('hidden'));
	let focused = '';
	run(`document.querySelector('a[href="places.html"]')`).focus = () => (focused = 'places.html');
	run(`document.getElementById('moreBtn')`).focus = () => (focused = 'more');
	more.dispatch('click');
	assert.ok(els.side.classList.contains('open'));
	assert.equal(more.getAttribute('aria-expanded'), 'true');
	assert.ok(!els.sheetShade.hasAttribute('hidden'));
	assert.ok(els.main.hasAttribute('inert'), 'the page behind it is out of reach');
	assert.equal(focused, 'places.html', 'the first link the tab bar has no tab for');
	assert.equal(run('sheetOpen()'), true);
	// Esc closes it, and the focus goes back to More
	fire('keydown', {key: 'Escape', target: els.side, preventDefault() {}});
	assert.ok(!els.side.classList.contains('open'));
	assert.equal(more.getAttribute('aria-expanded'), 'false');
	assert.ok(els.sheetShade.hasAttribute('hidden'));
	assert.ok(!els.main.hasAttribute('inert'));
	assert.equal(focused, 'more');
	// so do a tap on the page behind it, More again, and a link to a place on this page (the backups)
	more.dispatch('click');
	els.sheetShade.dispatch('click');
	assert.equal(run('sheetOpen()'), false);
	more.dispatch('click');
	more.dispatch('click');
	assert.equal(run('sheetOpen()'), false);
	more.dispatch('click');
	els.backupAge.dispatch('click');
	assert.equal(run('sheetOpen()'), false);
	// a page with a tab of its own marks it, not More
	const books = await boot({page: 'library.html', hash: '#view=books'});
	assert.ok(!books.els.moreBtn.classList.contains('current'));
	assert.ok(books.run(`document.querySelector('nav.tabBar a[href="library.html"]')`).classList.contains('current'));
	// so does a page under one: an author's page, under People
	const author = await boot({page: 'author.html', hash: '#a=Ann+Vale'});
	assert.ok(!author.els.moreBtn.classList.contains('current'));
	assert.ok(author.run(`document.querySelector('nav.tabBar a[href="people.html"]')`).classList.contains('current'));
});
test("the theme switch shows the app in the system's theme, light or dark, kept in this browser and put on a page before it is drawn", async () => {
	const storage = new Map<string, string>();
	const {els, run, ctx} = await boot({storage});
	const root = ctx.document.documentElement;
	const metas = () =>
		run(`document.querySelectorAll('meta[name="theme-color"]')`).map((m: any) => m.getAttribute('content'));
	const pressed = () =>
		run(`document.querySelectorAll('.themeSwitch button')`)
			.filter((b: any) => b.getAttribute('aria-pressed') === 'true')
			.map((b: any) => b.dataset.pick);
	const button = (pick: string) => run(`document.querySelector('.themeSwitch button[data-pick="${pick}"]')`);
	assert.equal(root.getAttribute('data-theme'), null);
	assert.deepEqual(pressed(), ['system']);
	assert.deepEqual(metas(), ['#ffffff', '#0f0f11'], "the browser's bar follows the system's");
	assert.equal(els.themeLabel.textContent, 'Theme');

	button('dark').dispatch('click');
	assert.equal(root.getAttribute('data-theme'), 'dark');
	assert.equal(storage.get('audiobook-catalog-theme'), 'dark');
	assert.deepEqual(pressed(), ['dark']);
	assert.deepEqual(metas(), ['#0f0f11', '#0f0f11']);

	// the next page opens in it: the <head>'s script sets it before anything is drawn, and dom.ts presses its button
	const next = await boot({page: 'tidy.html', storage});
	assert.equal(next.ctx.document.documentElement.getAttribute('data-theme'), 'dark');
	assert.deepEqual(
		next
			.run(`document.querySelectorAll('.themeSwitch button[aria-pressed="true"]')`)
			.map((b: any) => b.dataset.pick),
		['dark'],
	);
	const head = parseBody(read('tidy.html'), 'head');
	const script = head.querySelector('script')!.textContent;
	const page = (theme: string | null) => {
		const html = new FakeElement('html');
		const meta = (media: string, color: string) => {
			const el = new FakeElement('meta');
			el.setAttribute('name', 'theme-color');
			el.setAttribute('content', color);
			el.setAttribute('media', media);
			return el;
		};
		const both = [
			meta('(prefers-color-scheme: light)', '#ffffff'),
			meta('(prefers-color-scheme: dark)', '#0f0f11'),
		];
		html.append(...both);
		const context = vm.createContext({
			document: {documentElement: html, querySelectorAll: (selector: string) => html.querySelectorAll(selector)},
			localStorage: {getItem: () => theme},
		});
		vm.runInContext(script, context);
		return [html.getAttribute('data-theme'), ...both.map(m => m.getAttribute('content'))];
	};
	assert.deepEqual(page('light'), ['light', '#ffffff', '#ffffff']);
	assert.deepEqual(page('dark'), ['dark', '#0f0f11', '#0f0f11']);
	assert.deepEqual(page(null), [null, '#ffffff', '#0f0f11'], "the system's: nothing changed");
	assert.deepEqual(page('purple'), [null, '#ffffff', '#0f0f11']);

	// back to the system's: nothing kept, and the bar's colors as the metas say for each
	button('system').dispatch('click');
	assert.equal(root.getAttribute('data-theme'), null);
	assert.equal(storage.has('audiobook-catalog-theme'), false);
	assert.deepEqual(metas(), ['#ffffff', '#0f0f11']);
	button('light').dispatch('click');
	assert.deepEqual(metas(), ['#ffffff', '#ffffff']);
	// a theme picked in another tab is this one's too
	storage.set('audiobook-catalog-theme', 'dark');
	next.fire('storage', {key: 'audiobook-catalog-theme'});
	assert.equal(next.ctx.document.documentElement.getAttribute('data-theme'), 'dark');
});
test('the Library opens on the series, a card each: its covers fanned on its colors, its numbers as a strip, and pills', async () => {
	const {els, get, readable} = await boot();
	const seriesCount = new Set(demoBooks.filter(b => b.s).map(b => b.s)).size;
	assert.equal(els.subtitle.textContent, `${demoBooks.length} audiobooks and ${seriesCount} series`);
	assert.equal(els.pageTitle.textContent, 'Library');
	assert.equal(els.viewSeries.getAttribute('aria-pressed'), 'true');
	assert.equal(els.viewBooks.getAttribute('aria-pressed'), 'false');
	assert.deepEqual(seriesNames(els.results.innerHTML), [
		'Halloway & Finch',
		'The Lantern Coast',
		'The Orchard Cycle',
		'Standalone',
	]);
	assert.equal(els.resultCount.textContent, `${seriesCount} series and 3 standalone books`, 'every card counted');
	assert.equal(els.toggleAdd.getAttribute('href'), 'edit.html#add');
	assert.equal(els.seriesEdit, undefined, 'a series is edited from its page');
	// only the series' filters show; the books' wait for their view
	assert.deepEqual(
		['missingFilter', 'readingFilter', 'authorFilter', 'genreFilter', 'readFilter', 'sortBy'].map(
			id => els[id].closest('.chip')!.hidden === true,
		),
		[false, false, true, true, true, true],
	);
	// a series' card: tinted with its palette, its first three covers fanned, its name and authors, a strip with a
	// mark per number (dotted for the one you lack), how much of it you have, and where you are with it
	const lantern = seriesIdOf(get, 'The Lantern Coast');
	const card = els.results.querySelector(`article[data-id="${lantern}"]`)!;
	assert.equal(card.getAttribute('style'), `--tint: ${get(`Cover.palette('${lantern}').bg`)}`);
	assert.equal(card.querySelector('.fan')!.className, 'fan fan-3');
	assert.deepEqual(
		card.querySelectorAll('.coverTitle').map(t => t.textContent),
		['The Salt Road', 'Beacons at Low Tide', 'The Drowned Chart'],
	);
	assert.equal(card.querySelector('a.cardArt')!.getAttribute('href'), `series.html#series=${lantern}`);
	assert.match(
		readable(card.innerHTML),
		/<p class="cardBy"><a href="author\.html#a=Marisol\+Quenby">Marisol Quenby<\/a><\/p>/,
	);
	assert.equal(card.querySelector('.strip')!.innerHTML, '<i></i><i></i><i></i><i></i><i class="miss"></i>');
	assert.equal(card.querySelector('.cardAmount')!.textContent, '4 of 5, book 5 missing');
	assert.equal(card.querySelector('.cardPills')!.innerHTML, '<span class="pill">Ongoing</span>');
	const cardOf = (name: string) => els.results.querySelector(`article[data-id="${seriesIdOf(get, name)}"]`)!;
	assert.equal(cardOf('Halloway & Finch').querySelector('.cardAmount')!.textContent, '2 of 2');
	assert.equal(cardOf('Halloway & Finch').querySelector('.fan')!.className, 'fan fan-2');
	// no total: a mark per title, and the box set said apart
	assert.equal(
		cardOf('The Orchard Cycle').querySelector('.cardAmount')!.textContent,
		'3 books and 1 box set, total unknown',
	);
	assert.equal(cardOf('The Orchard Cycle').querySelector('.strip')!.innerHTML, '<i></i><i></i><i></i>');
	assert.equal(cardOf('The Orchard Cycle').querySelector('.cardPills'), null, 'no pills to show');
	// the books in no series: a card of their own, last
	const standalone = els.results.querySelector('article.standalone')!;
	assert.equal(standalone.querySelector('.cardName a')!.getAttribute('href'), 'series.html#standalone');
	assert.equal(standalone.querySelector('.cardAmount')!.textContent, '3 books');
	assert.equal(standalone.querySelectorAll('.cover').length, 3);
});
test("a series' card displays one combined status, and the list lays it out as a row", async () => {
	const info = JSON.parse(DEMO_INFO);
	info['The Lantern Coast'].reading = 'reading';
	const files = {...DEMO, 'series-info.json': JSON.stringify(info)};
	const storage = new Map<string, string>();
	const {els, get} = await boot({files, storage});
	const lantern = seriesIdOf(get, 'The Lantern Coast');
	const pills = () => els.results.querySelector(`article[data-id="${lantern}"]`)!.querySelector('.cardPills')!;
	assert.equal(
		pills().innerHTML,
		'<span class="pill reading"><span class="dot" aria-hidden="true"></span>Listening now (ongoing)</span>',
	);
	// the view menu: a list of rows, without covers, kept in this browser
	assert.equal(els.layoutGrid.getAttribute('aria-pressed'), 'true');
	assert.equal(els.layoutLabel.textContent, 'Grid');
	els.layoutList.dispatch('click');
	await idle();
	assert.equal(storage.get('audiobook-catalog-library-layout'), 'list');
	assert.equal(els.layoutList.getAttribute('aria-pressed'), 'true');
	assert.equal(els.layoutLabel.textContent, 'List');
	assert.equal(els.layoutIcon.className, 'icon i-list');
	assert.match(els.results.innerHTML, /^<div class="seriesCards rows">/);
	assert.equal(els.results.querySelectorAll('.cover').length, 0, 'no covers in a list');
	assert.equal(pills().textContent, 'Listening now (ongoing)');
	const again = await boot({files, storage});
	assert.match(again.els.results.innerHTML, /^<div class="seriesCards rows">/);
	assert.equal(again.run('LAYOUT'), 'list');
	again.els.layoutGrid.dispatch('click');
	await idle();
	assert.match(again.els.results.innerHTML, /^<div class="seriesCards">/);
});
test("a series' page shows exactly that series, and its books can be added to", async () => {
	const counts: Record<string, number> = {};
	demoBooks.forEach(b => b.s && (counts[b.s] = (counts[b.s] || 0) + 1));
	const [series] = Object.entries(counts).sort((a, b) => b[1] - a[1])[0];
	const {els, get} = await bootSeries(series);
	assert.equal(tracks(els.results.innerHTML), counts[series]);
	assert.match(els.crumb.innerHTML, /<a href="library\.html">← Library<\/a>/);
	assert.equal(els.pageTitle.textContent, series, "the series' name is the page's heading, once");
	assert.doesNotMatch(els.results.innerHTML, /series-title|series-group/, 'no heading of the series again');
	assert.equal(els.controls, undefined, 'nothing to search');
	assert.equal(els.toggleAdd.getAttribute('href'), `edit.html#add&series=${seriesIdOf(get, series)}`);
	// the nav marks the Library, under which the page is
	assert.ok(els.main.parentNode!.querySelector('a.current[href="library.html"]'));
});
test("a series' page says how much of that series you own, and the Standalone page how many books it has", async () => {
	const {els, get, follow} = await bootSeries('The Lantern Coast');
	const shown = async (hash: string) => {
		follow(hash);
		await idle();
		return els.subtitle.textContent;
	};
	assert.equal(await shown(`#series=${seriesIdOf(get, 'The Lantern Coast')}`), '4 of 5 books');
	assert.equal(els.seriesStatus.value, 'ongoing');
	assert.equal(await shown(`#series=${seriesIdOf(get, 'Halloway & Finch')}`), '2 of 2 books');
	assert.equal(els.seriesStatus.value, 'complete');
	assert.equal(
		await shown(`#series=${seriesIdOf(get, 'The Orchard Cycle')}`),
		'3 books',
		'no total or status known; a box set is no title more',
	);
	assert.equal(await shown('#standalone'), '3 standalone books');
	assert.equal(els.pageTitle.textContent, 'Standalone books');
	assert.equal(els.seriesAuthors.hidden, true, 'the Standalone books have authors of their own');
	assert.equal(els.seriesStatusBox.hidden, true, 'the standalone page has no series status');
	assert.equal(els.seriesEdit.hidden, true);
	assert.equal(els.toggleAdd.getAttribute('href'), 'edit.html#add');
});
test("a series' page: a band in its covers' colors with them fanned, then its books as a tracklist", async () => {
	const {els, get, run, readable, follow} = await bootSeries('The Lantern Coast');
	const palette = get(`Cover.palette('${seriesIdOf(get, 'The Lantern Coast')}')`);
	assert.equal(els.seriesBand.getAttribute('style'), `--tint: ${palette.bg}`);
	// its first three books' covers, fanned, in the series' palette
	assert.equal(els.seriesFan.className, 'fan fan-3');
	assert.deepEqual(
		els.seriesFan.querySelectorAll('.coverTitle').map((t: any) => t.textContent),
		['The Salt Road', 'Beacons at Low Tide', 'The Drowned Chart'],
	);
	for (const cover of els.seriesFan.querySelectorAll('.cover'))
		assert.match(
			cover.outerHTML,
			new RegExp(`^<span class="cover drawn large fanned" style="--cover-bg: ${palette.bg};`),
		);
	assert.equal(readable(els.seriesAuthors.innerHTML), '<a href="author.html#a=Marisol+Quenby">Marisol Quenby</a>');
	assert.equal(els.subtitle.textContent, '4 of 5 books');
	assert.match(els.seriesLinks.innerHTML, />Goodreads ↗<\/a> <a [^>]*>Hardcover ↗<\/a>$/);
	// a row a book: its number, small cover, title, length and dates listened, and a check once listened to
	const html = readable(els.results.innerHTML);
	assert.match(
		html,
		/^<ol class="tracklist"><li class="track" data-id="[^"]+"><span class="trackNum">1<\/span><a class="coverLink" href="book\.html#book=The\+Salt\+Road" tabindex="-1" aria-hidden="true"><span class="cover drawn small track" [^>]*>.*?<\/span><\/a><div class="trackInfo"><a class="trackTitle" href="book\.html#book=The\+Salt\+Road">The Salt Road<\/a><span class="trackMeta">10 h 42 m, listened Jun 2, 2023 and Nov 20, 2025<\/span><\/div><span class="trackMark"><span class="icon i-check" aria-hidden="true"><\/span><\/span><\/li>/,
	);
	assert.match(
		html,
		/>A Storm Named Wren<\/a><span class="trackMeta">No date listened<\/span><\/div><span class="trackMark"><\/span><\/li>/,
	);
	assert.deepEqual(
		els.results.querySelectorAll('li.track').map((li: any) => li.querySelector('.trackNum').textContent),
		['1', '2', '3', '4', '5'],
		'book 5, which you lack, in its place',
	);
	// the book you are listening to: how far you are, its on-air dot in place of the check
	run(
		"const b = CATALOG.books.find(b => b.title === 'The Drowned Chart'); b.reading = {since: '2026-11-18', at: 22814}; b.editions[0].minutes = 665; persist(); refreshView()",
	);
	await idle();
	assert.match(
		readable(els.results.innerHTML),
		/<li class="track on" data-id="[^"]+"><span class="trackNum">3<\/span>.*?>The Drowned Chart<\/a><span class="trackMeta">Listening now, 57%<\/span><\/div><span class="trackMark"><span class="live" aria-hidden="true"><\/span><\/span><\/li>/,
	);
	// following a row's link marks its cover to move into the book's page
	els.results.querySelectorAll('a.trackTitle')[1].dispatch('click');
	assert.equal(els.results.querySelectorAll('.cover.moving').length, 1);
	assert.ok(els.results.querySelectorAll('li.track')[1].querySelector('.cover.moving'));

	// two books fan out as two; the Standalone books have no tint, no numbers, and each row names its authors
	follow(`#series=${seriesIdOf(get, 'Halloway & Finch')}`);
	await idle();
	assert.equal(els.seriesFan.className, 'fan fan-2');
	follow('#standalone');
	await idle();
	assert.equal(els.seriesBand.getAttribute('style'), null);
	assert.equal(els.seriesFan.className, 'fan fan-3');
	assert.match(els.results.innerHTML, /^<ol class="tracklist plain">/);
	assert.doesNotMatch(els.results.innerHTML, /trackNum/);
	assert.match(
		readable(els.results.innerHTML),
		/>Nine Ways to Lose a Kingdom<\/a><span class="trackMeta"><a href="author\.html#a=Ferran\+Doyle">Ferran Doyle<\/a>, <a [^>]*>Priya Ostrander<\/a><\/span><span class="trackMeta">No date listened<\/span>/,
	);
	assert.match(readable(els.results.innerHTML), /<span class="trackMeta">Listened 2022<\/span>/);
});
test("a series' page saves the combined status with Undo, and the Library filters by it", async () => {
	const storage = new Map<string, string>();
	assert.equal((await boot({storage})).els.seriesStatusBox, undefined, 'the Library has its own status filter');
	const {els, get, follow} = await bootSeries('The Lantern Coast', {storage});
	assert.equal(els.seriesStatusBox.hidden, false);
	assert.equal(els.seriesStatus.value, 'ongoing');
	assert.equal(els.seriesStatusBox.className, 'seriesStatus pill', 'a plain pill');
	assert.match(els.seriesStatus.innerHTML, /^<option value="">No series status<\/option>/);
	const groups = els.seriesStatus.querySelectorAll('optgroup');
	const ongoing = groups.find(group => group.getAttribute('label') === 'Ongoing series')!;
	const complete = groups.find(group => group.getAttribute('label') === 'Complete series')!;
	assert.ok(ongoing.querySelector('option[value="waiting"]'));
	assert.equal(ongoing.querySelector('option[value="finished"]'), null);
	assert.ok(complete.querySelector('option[value="finished"]'));
	assert.equal(complete.querySelector('option[value="waiting"]'), null);
	els.seriesStatus.value = 'waiting';
	els.seriesStatus.listeners.change[0]();
	await idle();
	assert.equal(els.ioStatus.textContent, 'Set The Lantern Coast to Waiting for the next book (ongoing). Undo');
	// the pill takes its hue
	assert.equal(els.seriesStatusBox.className, 'seriesStatus pill waiting');
	assert.equal(els.seriesStatus.value, 'waiting');
	assert.deepEqual((await kept(storage)).seriesInfo['The Lantern Coast'], {
		total: 5,
		status: 'waiting',
		note: 'book 5 is announced (fictional demo data)',
		ext: {goodreads: '90001', hardcover: 'the-lantern-coast-sample'},
	});
	// a series with nothing kept about it gets it, and Undo takes it off again
	const orchard = seriesIdOf(get, 'The Orchard Cycle');
	follow(`#series=${orchard}`);
	await idle();
	els.seriesStatus.value = 'paused';
	els.seriesStatus.listeners.change[0]();
	await idle();
	assert.deepEqual((await kept(storage)).seriesInfo['The Orchard Cycle'], {status: 'paused'});
	els.ioStatus.querySelector('.undo')!.dispatch('click');
	await idle();
	assert.equal((await kept(storage)).seriesInfo['The Orchard Cycle'], undefined, 'nothing kept about it again');
	assert.equal(els.seriesStatus.value, '');
	// listening to it now, then not set again
	assert.match(els.seriesStatus.innerHTML, /<option value="reading">Listening now<\/option>/);
	els.seriesStatus.value = 'reading';
	els.seriesStatus.listeners.change[0]();
	await idle();
	assert.equal(els.ioStatus.textContent, 'Set The Orchard Cycle to Listening now. Undo');
	assert.equal(els.seriesStatusBox.className, 'seriesStatus pill reading');
	els.seriesStatus.value = '';
	els.seriesStatus.listeners.change[0]();
	await idle();
	assert.equal(els.ioStatus.textContent, 'Cleared the series status for The Orchard Cycle. Undo');
	assert.equal((await kept(storage)).seriesInfo['The Orchard Cycle'], undefined, 'nothing kept about it again');

	// the Library's series show it as a pill, and its filter (kept in the address) finds the series
	const list = await boot({storage});
	assert.match(
		list.els.results.innerHTML,
		/<p class="cardPills"><span class="pill waiting"><span class="dot" aria-hidden="true"><\/span>Waiting for the next book \(ongoing\)<\/span><\/p>/,
	);
	assert.match(
		list.els.readingFilter.innerHTML,
		/^<option value="">Any series status<\/option>.*<option value="none">No listening status<\/option>$/,
	);
	assert.equal(list.els.readingFilter.closest('.chip')!.classList.contains('on'), false);
	list.els.readingFilter.value = 'waiting';
	list.els.readingFilter.listeners.change[0]();
	await idle();
	assert.deepEqual(seriesNames(list.els.results.innerHTML), ['The Lantern Coast'], 'no Standalone card either');
	assert.equal(list.els.filtersBtn.textContent, 'Filters · 1');
	assert.equal(list.ctx.location.hash, '#reading=waiting');
	assert.equal(list.els.readingFilter.closest('.chip')!.classList.contains('on'), true, 'the chip looks on');
	list.els.readingFilter.value = 'ongoing';
	list.els.readingFilter.listeners.change[0]();
	await idle();
	assert.deepEqual(seriesNames(list.els.results.innerHTML), ['The Lantern Coast']);
	list.els.readingFilter.value = 'none';
	list.els.readingFilter.listeners.change[0]();
	await idle();
	assert.deepEqual(seriesNames(list.els.results.innerHTML), ['Halloway & Finch', 'The Orchard Cycle']);
	const finished = await boot({storage, hash: '#reading=finished'});
	assert.equal(finished.els.readingFilter.value, 'finished');
	assert.match(finished.els.results.innerHTML, /No series match your filters\. Clear one to see more\./);
	const unknown = await boot({storage, hash: '#reading=listening'});
	assert.equal(unknown.els.readingFilter.value, '', "a reading it doesn't know filters nothing");
});
test("search narrows the Library's books", async () => {
	const {ctx, els} = await boot({page: 'library.html', hash: '#view=books'});
	// says what the catalog holds, not where it came from
	assert.equal(els.subtitle.textContent, `${demoBooks.length} audiobooks and 3 series`);
	assert.equal(els.resultCount.textContent, `${demoBooks.length} shown`);
	assert.equal(els.q.getAttribute('placeholder'), 'Search title, author, series, genre, ISBN…');
	const target = demoBooks[0];
	els.q.value = target.t;
	await ctx.refreshView();
	await idle();
	assert.ok(els.results.innerHTML.includes('class="tile"'));
	assert.ok(cards(els.results.innerHTML) < demoBooks.length);
	els.q.value = 'zzzz-no-such-book-zzzz';
	await ctx.refreshView();
	await idle();
	assert.match(els.results.innerHTML, /No books match/);
});
test("the Library's books can be sorted by when they were listened to or added, newest first, as one list", async () => {
	const {ctx, els, storage} = await boot({page: 'library.html', hash: '#view=books'});
	assert.match(els.sortBy.innerHTML, /<option value="read">Recently listened<\/option>/);
	const titles = () => listedTitles(els.results.innerHTML);
	const latest = (b: any) => (b.r || []).slice().sort().pop() || '';
	const byRead = [...demoBooks].filter(b => latest(b)).sort((x, y) => latest(y).localeCompare(latest(x)));

	els.sortBy.value = 'read';
	els.sortBy.listeners.change[0]();
	await idle();
	assert.equal(ctx.location.hash, '#view=books&sort=read');
	assert.doesNotMatch(els.results.innerHTML, /class="series-group"/, 'not grouped by series');
	assert.equal(titles()[0], byRead[0].t);
	assert.deepEqual(
		titles()
			.slice(0, byRead.length)
			.map(t => demoBooks.find(b => b.t === t))
			.every(b => latest(b)),
		true,
		'books read come first',
	);
	// each book says its series
	assert.match(
		els.results.innerHTML,
		/<a class="tileTitle" href="[^"]+">The Salt Road<\/a><div class="tileMeta"><a href="series\.html#series=[^"]+">The Lantern Coast<\/a>, book 1<\/div>/,
	);

	els.sortBy.value = 'added';
	els.sortBy.listeners.change[0]();
	await idle();
	assert.equal(titles()[0], demoBooks[demoBooks.length - 1].t);

	// the address keeps it
	const again = await boot({page: 'library.html', hash: '#view=books&sort=added', storage});
	assert.equal(again.els.sortBy.value, 'added');
	assert.equal(listedTitles(again.els.results.innerHTML)[0], demoBooks[demoBooks.length - 1].t);
});
test("the Filters button (a phone's) opens the filters and counts those on; a book's page has no search or filters", async () => {
	const {els} = await boot({page: 'library.html', hash: '#view=books'});
	assert.equal(els.filtersBtn.textContent, 'Filters');
	els.filtersBtn.listeners.click[0]();
	assert.ok(els.controls.classList.contains('filtersOpen'));
	assert.equal(els.filtersBtn.getAttribute('aria-expanded'), 'true');
	els.genreFilter.value = 'Mystery';
	els.genreFilter.listeners.change[0]();
	await idle();
	assert.equal(els.filtersBtn.textContent, 'Filters · 1');
	const series = await boot();
	assert.equal(series.els.filtersBtn.textContent, 'Filters', "the books' filters are not the series'");
	series.els.missingFilter.dispatch('click');
	await idle();
	assert.equal(series.els.missingFilter.getAttribute('aria-pressed'), 'true');
	assert.ok(series.els.missingFilter.classList.contains('on'));
	assert.equal(series.els.filtersBtn.textContent, 'Filters · 1');
	const book = await bootBook(SALT_ROAD);
	assert.equal(book.els.controls, undefined);
	assert.equal(book.els.q, undefined);
});
test('text from the catalog is shown as text, never read as HTML', async () => {
	const odd = '<img src=x onerror=alert(1)> & "Co"';
	// twice, so Tidy up's duplicates show it too, and its Gaps list both
	// listened to and listening now, in a series you are listening to that lacks a book, so Home shows it all
	const mine = JSON.stringify([
		{t: odd, a: [odd], s: odd, sn: '1', g: [odd], cr: {since: '2026-01-02'}, e: [{desc: odd, n: [odd]}]},
		{t: odd, a: [odd], r: ['2024'], e: [{ext: {goodreads: '42'}}]},
	]);
	const info = JSON.stringify({[odd]: {total: 2, status: 'ongoing', reading: 'reading', note: odd}});
	const authors = JSON.stringify({[odd]: {bio: odd}});
	const files = {'books.json': mine, 'series-info.json': info, 'authors.json': authors};
	const pages = [
		['index.html', 'results', ''],
		['library.html', 'results', ''],
		['series.html', 'results', '#series=' + encodeURIComponent(odd)],
		['series.html', 'seriesBand', '#series=' + encodeURIComponent(odd)],
		['library.html', 'results', '#view=books'],
		['people.html', 'creditBody', ''],
		['book.html', 'results', '#book=' + encodeURIComponent(odd)],
		['author.html', 'creditBody', '#a=' + encodeURIComponent(odd)],
		['author.html', 'personHead', '#a=' + encodeURIComponent(odd)],
		['tidy.html', 'dupBody', ''],
		['tidy.html', 'statsBody', ''],
	];
	for (const [page, id, hash] of pages) {
		const {els} = await boot({page, files, hash});
		await idle();
		const shown = els[id].innerHTML;
		assert.equal(els[id].querySelectorAll('img').length, 0, `${page}${hash}: no element made of the text`);
		assert.match(shown, /&lt;img src=x onerror=alert\(1\)&gt; &amp; "Co"/, page + hash);
	}
});
test('the address names what is shown, so a series, a book or a search can be linked to', async () => {
	const {ctx, els, get, storage} = await boot();
	assert.equal(ctx.location.hash, '');
	// the Library links each series to its page, by the id it is stored under, so a link holds when it is renamed
	const halloway = seriesIdOf(get, 'Halloway & Finch');
	assert.ok(
		els.results.innerHTML.includes(
			`<h2 class="cardName"><a href="series.html#series=${halloway}">Halloway &amp; Finch</a></h2>`,
		),
	);
	assert.match(els.results.innerHTML, /<h2 class="cardName"><a href="series\.html#standalone">Standalone<\/a><\/h2>/);
	// a series' page links its books to their own page, and another series on it shows it there
	const page = await boot({page: 'series.html', hash: `#series=${halloway}`, storage});
	assert.equal(page.ctx.document.title, 'Halloway & Finch — Audiobook Catalog');
	page.ctx.openSeries(seriesIdOf(get, 'The Lantern Coast'));
	await idle();
	assert.equal(page.ctx.location.hash, `#series=${seriesIdOf(get, 'The Lantern Coast')}`);
	const saltRoad = bookIdOf(get, 'The Salt Road');
	assert.ok(
		page.els.results.innerHTML.includes(
			`<a class="trackTitle" href="book.html#book=${saltRoad}">The Salt Road</a>`,
		),
	);

	// opening one of those addresses shows the same thing, in another tab too
	for (const hash of [`#series=${halloway}`, '#series=Halloway+%26+Finch']) {
		const series = await boot({page: 'series.html', hash, storage});
		assert.equal(series.get('SERIES_FILTER'), halloway, 'by its id, or by its name (an address from before)');
		assert.equal(series.ctx.location.hash, `#series=${halloway}`);
		assert.equal(tracks(series.els.results.innerHTML), 2);
		assert.equal(series.els.pageTitle.textContent, 'Halloway & Finch');
	}
	for (const hash of [`#book=${saltRoad}`, '#book=The+Salt+Road']) {
		const book = await boot({page: 'book.html', hash, storage});
		assert.equal(book.get('BOOK_FILTER'), saltRoad);
		assert.equal(book.ctx.location.hash, `#book=${saltRoad}`);
		assert.equal((book.els.results.innerHTML.match(/class="sleeve"/g) || []).length, 1);
		assert.match(book.els.results.innerHTML, /<h1 class="bookTitle">The Salt Road<\/h1>/);
		assert.equal(book.ctx.document.title, 'The Salt Road — Audiobook Catalog');
		// with a way back to its series, and no count of the one book shown
		assert.equal(book.els.crumbLabel.textContent, 'The Lantern Coast › The Salt Road');
		assert.match(book.els.crumbLabel.innerHTML, /^<a href="series\.html#series=[^"]+">The Lantern Coast<\/a>/);
		assert.equal(book.els.resultCount, undefined);
		assert.doesNotMatch(book.ctx.document.body.innerHTML, /shown/);
	}
	const gone = await boot({page: 'book.html', hash: '#book=no-such-id', storage});
	assert.equal(gone.els.crumbLabel.textContent, 'No such book');
	assert.match(
		gone.els.results.innerHTML,
		/This book is not in the catalog: it may have been removed, or merged into another\. Look for it among <a href="library\.html#view=books">all books<\/a>\./,
	);
	const standalone = await boot({page: 'series.html', hash: '#standalone'});
	assert.equal(standalone.els.pageTitle.textContent, 'Standalone books');
	assert.equal(tracks(standalone.els.results.innerHTML), 3);

	// a search and the filters
	const found = await boot({page: 'library.html', hash: '#view=books&q=ashcombe&read=undated&genre=Science+Fiction'});
	assert.equal(found.els.q.value, 'ashcombe');
	assert.equal(found.els.readFilter.value, '__undated__');
	assert.equal(cards(found.els.results.innerHTML), 4);
	assert.equal(found.ctx.location.hash, '#view=books&q=ashcombe&genre=Science+Fiction&read=undated');
	const gaps = await boot({hash: '#q=coast&missing'});
	assert.equal(gaps.els.missingFilter.getAttribute('aria-pressed'), 'true');
	assert.equal(gaps.els.q.value, 'coast');
	assert.equal(gaps.ctx.location.replaced, null);
	assert.deepEqual(seriesNames(gaps.els.results.innerHTML), ['The Lantern Coast']);
	// an address it does not understand shows the series
	const odd = await boot({hash: '#nothing=here&%E0%A4%A'});
	assert.equal(odd.ctx.location.replaced, null);
	assert.equal(odd.ctx.location.hash, '');
	assert.equal(seriesNames(odd.els.results.innerHTML).length, 4);
});
test('every address is read by one rule: parts split at &, + a space, %26 an &, a malformed % kept as written', async () => {
	const {get} = await boot({files: null});
	const parts = (hash: string) => get(`Object.fromEntries(hashParts(${JSON.stringify(hash)}))`);
	const value = (hash: string, key: string) => get(`valueFromPageHash(${JSON.stringify(hash)}, '${key}')`);
	assert.deepEqual(parts('#p=Tern+%26+Finch+Press&n=Wren%20Talbot&missing'), {
		p: 'Tern & Finch Press',
		n: 'Wren Talbot',
		missing: true,
	});
	assert.deepEqual(parts('#q=100%&a=%E0%A4%A'), {q: '100%', a: '%E0%A4%A'});
	assert.equal(value('#p=Tern+%26+Finch+Press', 'p'), 'Tern & Finch Press');
	assert.equal(value('#p=Tern+&+Finch', 'p'), 'Tern', 'an & ends the value, as on every page');
	assert.equal(value('#add&series=id-3', 'series'), 'id-3', 'a part anywhere in the address');
	assert.equal(value('#q=100%', 'q'), '100%');
	assert.equal(value('#a=+', 'a'), null, 'nothing but spaces');
	assert.equal(value('#a', 'a'), null, 'no value');
	assert.equal(value('#a=x', 'a.'), null, 'a key is a name, not a pattern');
	assert.equal(get(`hashOf([['p', 'Tern & Finch Press'], ['missing', true]])`), '#p=Tern+%26+Finch+Press&missing');
});
test('addresses of Home from when it was the list of series, and before that a series, the books and a book, go to their pages now', async () => {
	for (const [hash, to] of [
		['#series=The+Lantern+Coast', 'series.html#series=The+Lantern+Coast'],
		['#series=id-3', 'series.html#series=id-3'],
		['#series=Halloway+%26+Finch', 'series.html#series=Halloway+%26+Finch'],
		['#standalone', 'series.html#standalone'],
		['#books', 'library.html#view=books'],
		['#books&q=salt+road&genre=Fantasy&sort=read', 'library.html#view=books&q=salt+road&genre=Fantasy&sort=read'],
		['#book=The+Salt+Road', 'book.html#book=The+Salt+Road'],
		['#book=id-3&q=x', 'book.html#book=id-3'],
		// the list of every series, which the Library's first view is now
		['#q=coast&missing', 'library.html#q=coast&missing'],
		['#reading=waiting', 'library.html#reading=waiting'],
		['#missing', 'library.html#missing'],
		['#q=', 'library.html'],
	]) {
		const {ctx} = await boot({page: 'index.html', hash});
		assert.equal(ctx.location.replaced, to, hash);
	}
	for (const hash of ['', '#nothing=here']) {
		const {ctx} = await boot({page: 'index.html', hash});
		assert.equal(ctx.location.replaced, null, hash);
	}
	// and when one is followed there
	const home = await boot({page: 'index.html'});
	home.follow('#reading=paused');
	assert.equal(home.ctx.location.replaced, 'library.html#reading=paused');
	// a series' page that names no series goes to the Library's list of them
	for (const hash of ['', '#q=coast', '#series=']) {
		const {ctx} = await boot({page: 'series.html', hash});
		assert.equal(ctx.location.replaced, 'library.html', hash);
	}
	const series = await bootSeries('The Lantern Coast');
	series.follow('#nothing');
	assert.equal(series.ctx.location.replaced, 'library.html', 'nor when it is followed there');
	// a series the catalog doesn't have says so, and where to look
	const lost = await boot({page: 'series.html', hash: '#series=No+Such+Series'});
	await idle();
	assert.equal(lost.els.pageTitle.textContent, 'No such series');
	assert.match(
		lost.els.results.innerHTML,
		/There is no such series in the catalog: it may have been renamed or removed\. Look for it among <a href="library\.html">all series<\/a>\./,
	);
	// a series' page in a browser with no catalog yet points to Home's Start your catalog
	const empty = await boot({page: 'series.html', hash: '#series=The+Lantern+Coast', files: null});
	assert.equal(empty.els.subtitle.textContent, 'Your catalog is empty');
	assert.match(
		empty.els.results.innerHTML,
		/Your catalog is empty\. <a href="index\.html">Start your catalog<\/a> on Home/,
	);
	assert.equal(empty.els.seriesEdit.hidden, true);
});
test('the pages that moved send their addresses on: the books to the Library, the lists of people to People, Duplicates and Stats to Tidy up', async () => {
	const LINKED: Record<string, string> = {
		'books.html': 'library.html#view=books',
		'authors.html': 'people.html#authors',
		'narrators.html': 'people.html#narrators',
		'publishers.html': 'people.html#publishers',
		'duplicates.html': 'tidy.html#duplicates',
		'stats.html': 'tidy.html#gaps',
	};
	for (const [page, hash, to] of [
		['books.html', '', 'library.html#view=books'],
		[
			'books.html',
			'#q=salt+road&genre=Fantasy&sort=read',
			'library.html#view=books&q=salt+road&genre=Fantasy&sort=read',
		],
		[
			'books.html',
			'#author=Priya+Ostrander&read=reading',
			'library.html#view=books&author=Priya+Ostrander&read=reading',
		],
		['authors.html', '', 'people.html#authors'],
		['narrators.html', '', 'people.html#narrators'],
		['publishers.html', '#q=x', 'people.html#publishers'],
		// someone's page, from when their list showed it
		['authors.html', '#a=id-4', 'author.html#a=id-4'],
		['narrators.html', '#n=Tobias+Frane', 'narrator.html#n=Tobias+Frane'],
		['publishers.html', '#p=Gullwing+Audio', 'publisher.html#p=Gullwing+Audio'],
		['authors.html', '#a=', 'people.html#authors'],
		// Duplicates and Stats are sections of Tidy up, and a pair to merge (a book's Merge, from before) is kept
		['duplicates.html', '', 'tidy.html#duplicates'],
		['duplicates.html', '#merge=id-4,id-9', 'tidy.html#merge=id-4,id-9'],
		['duplicates.html', '#q=x', 'tidy.html#duplicates'],
		['stats.html', '', 'tidy.html#gaps'],
		['stats.html', '#books', 'tidy.html#gaps'],
	]) {
		const {ctx, els} = await boot({page, hash, files: null});
		assert.equal(ctx.location.replaced, to, page + hash);
		// without its script, its one link goes there
		assert.equal(els.movedLink.getAttribute('href'), LINKED[page]);
	}
	for (const page of MOVED_PAGES) {
		assert.deepEqual(entryOf(page), ['moved.js'], page);
		assert.ok(read(page).includes('<link rel="manifest" href="manifest.webmanifest">'), page);
	}
});
test('back and forward step through series, searches and filters, and books', async () => {
	const {ctx, els, get, storage} = await boot();
	const {history} = ctx;
	const lantern = seriesIdOf(get, 'The Lantern Coast'),
		saltRoad = bookIdOf(get, 'The Salt Road'),
		beacons = bookIdOf(get, 'Beacons at Low Tide');
	// a series' page shows another series' link there, and Back the one before
	const series = await boot({page: 'series.html', hash: `#series=${lantern}`, storage});
	await idle();
	assert.equal(series.get('SERIES_FILTER'), lantern);
	assert.equal(tracks(series.els.results.innerHTML), 4);
	series.follow('#standalone');
	await idle();
	assert.equal(tracks(series.els.results.innerHTML), 3);
	series.ctx.history.back();
	await idle();
	assert.equal(series.get('SERIES_FILTER'), lantern);
	assert.equal(tracks(series.els.results.innerHTML), 4);
	// typing a search is one entry, however many letters
	for (const q of ['c', 'co', 'coast']) {
		els.q.value = q;
		els.q.listeners.input[0]();
	}
	await idle();
	assert.deepEqual(
		history.entries.map((e: any) => e.hash),
		['', '#q=coast'],
	);
	assert.deepEqual(seriesNames(els.results.innerHTML), ['The Lantern Coast']);
	// the books keep the search, a step of its own; Back returns to the series
	els.viewBooks.dispatch('click');
	await idle();
	assert.equal(ctx.location.hash, '#view=books&q=coast');
	assert.equal(els.viewBooks.getAttribute('aria-pressed'), 'true');
	assert.equal(els.q.value, 'coast');
	assert.equal(cards(els.results.innerHTML), 4);
	history.back();
	await idle();
	assert.equal(els.viewSeries.getAttribute('aria-pressed'), 'true');
	assert.deepEqual(seriesNames(els.results.innerHTML), ['The Lantern Coast']);
	history.back();
	await idle();
	assert.equal(els.q.value, '');
	assert.ok(seriesNames(els.results.innerHTML).length > 1);

	const books = await boot({page: 'library.html', hash: '#view=books', storage});
	const b = books.els;
	b.genreFilter.value = 'Mystery';
	b.genreFilter.listeners.change[0]();
	await idle();
	for (const q of ['p', 'pr', 'priya']) {
		b.q.value = q;
		b.q.listeners.input[0]();
	}
	await idle();
	assert.deepEqual(
		books.ctx.history.entries.map((e: any) => e.hash),
		['#view=books', '#view=books&genre=Mystery', '#view=books&q=priya&genre=Mystery'],
	);
	books.ctx.history.back();
	await idle();
	assert.equal(b.q.value, '');
	assert.equal(b.genreFilter.value, 'Mystery');
	books.ctx.history.back();
	await idle();
	assert.equal(b.genreFilter.value, '');
	assert.equal(cards(b.results.innerHTML), demoBooks.length);
	// a space typed in the search box stays there (the address carries the search without it)
	b.q.value = 'beacons ';
	b.q.listeners.input[0]();
	await idle();
	assert.equal(b.q.value, 'beacons ');
	b.q.value = 'beacons at';
	b.q.listeners.input[0]();
	await idle();
	assert.equal(books.ctx.location.hash, '#view=books&q=beacons+at');
	books.ctx.history.back();
	await idle();
	// a new search after going back starts a new entry instead of rewriting an old one
	b.q.value = 'salt';
	b.q.listeners.input[0]();
	await idle();
	assert.deepEqual(
		books.ctx.history.entries.map((e: any) => e.hash),
		['#view=books', '#view=books&q=salt'],
	);

	// a link to another book (a box set's) on a book's page shows it there; Back the one before
	const book = await bootBook('The Salt Road', {storage});
	book.follow(`#book=${beacons}`);
	await idle();
	assert.equal(book.get('BOOK_FILTER'), beacons);
	assert.match(book.els.results.innerHTML, /<h1 class="bookTitle">Beacons at Low Tide<\/h1>/);
	book.ctx.history.back();
	await idle();
	assert.equal(book.get('BOOK_FILTER'), saltRoad);
	assert.match(book.els.results.innerHTML, /<h1 class="bookTitle">The Salt Road<\/h1>/);
});
test('an edition has one cover URL that can be edited and saved on its own', async () => {
	const page = await bootBook(SALT_ROAD);
	const {storage} = page;
	const hash = 'e3'.repeat(32);
	const hardcover = 'https://assets.hardcover.app/editions/salt-road.jpg';
	page.run(
		`CATALOG.books[0].editions = [{ext: { 'audible.com': 'TESTASIN01', goodreads: '4242' }, p: ['Gull Audio'], len: 642, img: {audiobookdb: '${hash}'}}, {ext: { 'audible.com': 'TESTASIN02' }}].map(e => Edition.fromJSON(e)); persist()`,
	);
	await idle();
	const edit = await bootEditBook(SALT_ROAD, {storage});
	const {els} = edit;
	assert.equal(els.subtitle.textContent, `Editing ${SALT_ROAD}`);
	assert.equal(els.seriesPanel.hidden, true);
	assert.equal(els.editRail.hidden, true, 'one book has no rail');
	assert.equal(els.b0e0_len.value, '10h 42m');
	assert.equal(els['b0e0_ext-goodreads'].value, '4242');
	assert.equal(els['b0e1_ext-audible.com'].value, 'TESTASIN02');
	assert.equal(els.b0e0_img.value, `https://cdn.audiobookdb.org/${hash}/large.jpg`);
	assert.equal(els['book-0-ed-0'].querySelectorAll('input[type="url"]').length, 1);
	typeIn(els, 'b0e0_img', hardcover);
	assert.equal(await saveEdit(edit), true);
	assert.equal(edit.ctx.location.assigned, 'book.html#book=' + bookIdOf(edit.get, SALT_ROAD));
	const saved = (await kept(storage)).books[0];
	assert.deepEqual(
		{t: saved.t, e: saved.e},
		{
			t: SALT_ROAD,
			e: [
				{
					ext: {'audible.com': 'TESTASIN01', goodreads: '4242'},
					p: ['Gull Audio'],
					len: 642,
					img: hardcover,
				},
				{ext: {'audible.com': 'TESTASIN02'}},
			],
		},
	);
	const shown = await bootBook(SALT_ROAD, {storage});
	assert.ok(shown.els.results.innerHTML.includes(`<img src="${hardcover}"`), 'the saved URL is used as the cover');
});

test("a book edited on its Edit page keeps its id, and so do its editions, a box set's shared one included", async () => {
	const box = {ext: {'audible.com': 'B0BOX00001'}};
	const books = [
		{t: 'Tidewater', a: ['Ann Vale'], s: 'Gull Isle', sn: '1', e: [box, {ext: {goodreads: '4001'}}]},
		{t: 'Gull Light', a: ['Ann Vale'], s: 'Gull Isle', sn: '2', e: [box]},
	];
	const page = await bootBook('Tidewater', {files: {'books.json': JSON.stringify(books)}});
	await page.saved();
	assert.deepEqual(
		page.database.records('editions').map(ed => ed.bookIds.length),
		[2, 1],
		"the box set's edition is one record",
	);
	const edit = await bootEditBook('Tidewater', {storage: page.storage});
	const {els, withIds, database, saved} = edit;
	const before = withIds('CATALOG.books');
	assert.deepEqual(
		before.map((b: any) => b.t),
		['Tidewater', 'Gull Light'],
		"the other book of the box set's edition is loaded with it",
	);
	assert.match(
		els['book-0-ed-0'].innerHTML,
		/<span class="editEdShared">Also on Gull Light: a change here changes it there too\.<\/span>/,
	);
	typeIn(els, 'b0_t', 'Tidewater Rising');
	typeIn(els, 'b0e0_p', 'Gull Audio');
	assert.equal(await saveEdit(edit), true);
	await saved();
	assert.match(els.ioStatus.textContent, /^Saved Tidewater, updated the shared edition on 1 other book\./);
	const after = withIds('CATALOG.books');
	assert.equal(after[0].t, 'Tidewater Rising');
	assert.deepEqual(
		after.map((b: any) => [b.uid, b.e.map((ed: any) => ed.uid)]),
		before.map((b: any) => [b.uid, b.e.map((ed: any) => ed.uid)]),
	);
	assert.deepEqual(after[1].e[0].p, ['Gull Audio'], 'the edit reached the other title');
	const records = database.records('editions');
	assert.deepEqual(
		records.map(ed => [ed.id, ed.bookIds.length]),
		[
			[before[0].e[0].uid, 2],
			[before[0].e[1].uid, 1],
		],
		'still one record each',
	);
	assert.equal(records[0].publisherIds.length, 1);
	assert.deepEqual(
		database.records('books').map(b => b.title),
		['Tidewater Rising', 'Gull Light'],
	);
});
test("an edition's card on the Edit page has a field for each site it has an ASIN on, and Another id adds one for another site", async () => {
	const page = await bootBook(SALT_ROAD);
	page.run(
		"CATALOG.books[0].editions = [{ext: { 'audible.com': 'TESTASIN01', 'amazon.co.uk': 'TESTASIN02' }}, {ext: { goodreads: '4242' }}].map(e => Edition.fromJSON(e)); persist()",
	);
	await idle();
	const edit = await bootEditBook(SALT_ROAD, {storage: page.storage});
	const {els, get} = edit;
	// the sites in use have a field; another is added by its address (or id and site) in Another id
	assert.equal(els['b0e0_ext-audible.com'].value, 'TESTASIN01');
	assert.equal(els['b0e0_ext-amazon.co.uk'].value, 'TESTASIN02');
	assert.equal(els['b0e0_ext-amazon.com']?.id, undefined);
	typeIn(els, 'b0e0_more', 'https://www.amazon.com/dp/TESTASIN03?ref=x');
	assert.equal(els['b0e0_ext-amazon.com'].value, 'TESTASIN03');
	els['b0e1_more-catalog'].value = 'audible.com';
	typeIn(els, 'b0e1_more', 'testasin04');
	assert.deepEqual(JSON.parse(JSON.stringify(get('DRAFTS[0].book.editions'))), [
		{ext: {'audible.com': 'TESTASIN01', 'amazon.co.uk': 'TESTASIN02', 'amazon.com': 'TESTASIN03'}},
		{ext: {'audible.com': 'TESTASIN04', goodreads: '4242'}},
	]);
	// emptying a site's field drops that ASIN; something that isn't an ASIN is named, and changes nothing
	typeIn(els, 'b0e0_ext-amazon.co.uk', '');
	typeIn(els, 'b0e1_ext-audible.com', 'not an asin');
	assert.match(els['book-0-ed-1-error'].textContent, /Not understood: ASIN audible\.com not an asin/);
	assert.equal(await saveEdit(edit), false);
	typeIn(els, 'b0e1_ext-audible.com', 'TESTASIN04');
	assert.equal(await saveEdit(edit), true);
	assert.deepEqual((await kept(edit.storage)).books[0].e, [
		{ext: {'audible.com': 'TESTASIN01', 'amazon.com': 'TESTASIN03'}},
		{ext: {'audible.com': 'TESTASIN04', goodreads: '4242'}},
	]);
});
test('a book card shows its drawn cover, title, authors, narrators and dates listened in words, linking to its page', async () => {
	// the Library's list (the view menu's List), where every book is a card
	const {get, readable, els} = await boot({page: 'library.html', hash: '#view=books', storage: listLayout()});
	const cardOf = (title: string) =>
		readable(els.results.innerHTML).match(
			new RegExp(
				`<div class="book" data-id="[^"]+"><a class="coverLink" href="book\\.html#book=${hashValue(title).replace(/\+/g, '\\+')}".*?</div></div></div>(?=<div class="book"|</div>)`,
			),
		)![0];
	const card = cardOf('The Salt Road');
	// its cover, a link to its page too: drawn in its series' palette, its circle placed by its number, with its
	// number, title and author; its first ASIN's cover over it, once that loads
	const lantern = get(`Cover.palette('${seriesIdOf(get, 'The Lantern Coast')}')`);
	assert.match(
		card,
		new RegExp(
			`<a class="coverLink" href="book\\.html#book=The\\+Salt\\+Road" tabindex="-1" aria-hidden="true"><span class="cover drawn small card" style="--cover-bg: ${lantern.bg}; --cover-fg: ${lantern.fg}; --cover-motif: ${lantern.motif}; --cover-x: 72%; --cover-y: 30%" aria-hidden="true"><span class="coverNumber">1</span><span class="coverTitle">The Salt Road</span><span class="coverAuthor">Marisol Quenby</span><img src="https://m\\.media-amazon\\.com/images/P/SAMPLE0001\\.01\\.MZZZZZZZ\\.jpg" alt="" loading="lazy" decoding="async" referrerpolicy="no-referrer"></span></a>`,
		),
	);
	// another book of the series is drawn in its colors, its circle elsewhere
	assert.match(
		cardOf('Beacons at Low Tide'),
		new RegExp(`style="--cover-bg: ${lantern.bg}; [^"]*--cover-x: 30%; --cover-y: 62%"`),
	);
	assert.match(
		card,
		/<div class="info"><div class="title"><a href="book\.html#book=The\+Salt\+Road">The Salt Road<\/a><\/div><div class="meta"><a href="author\.html#a=Marisol\+Quenby">Marisol Quenby<\/a>, narrated by <a href="narrator\.html#n=Tobias\+Frane">Tobias Frane<\/a> \/ <a href="narrator\.html#n=Hollis\+Marr">Hollis Marr<\/a><\/div><div class="read">Listened June 2, 2023 and November 20, 2025<\/div><\/div><\/div>$/,
	);
	assert.doesNotMatch(card, /Fantasy|Goodreads|ISBN|Gullwing|<button/, 'nothing to edit, merge or remove it with');
	// a book in no series is drawn in its own colors; one without a narrator says only who wrote it
	const clock = cardOf("The Clockmaker's Apprentice");
	const own = get(`Cover.palette('${bookIdOf(get, "The Clockmaker's Apprentice")}')`);
	assert.match(clock, new RegExp(`--cover-bg: ${own.bg};`));
	assert.doesNotMatch(clock, /coverNumber/, 'no number');
	assert.match(
		cardOf('Nine Ways to Lose a Kingdom'),
		/<div class="meta"><a href="author\.html#a=Ferran\+Doyle">Ferran Doyle<\/a>, <a href="author\.html#a=Priya\+Ostrander">Priya Ostrander<\/a><\/div><\/div><\/div>$/,
	);
	// following a card's link marks its cover to move into the book's page, and no other
	const links = els.results.querySelectorAll('.book .title a');
	links[0].dispatch('click');
	links[1].dispatch('click');
	assert.deepEqual(
		els.results.querySelectorAll('.cover.moving').map((c: any) => c.closest('.book').dataset.id),
		[els.results.querySelectorAll('.book')[1].dataset.id],
	);
});
test("the Library's books as a grid: a tile each, its cover, title, authors and when you listened, in words", async () => {
	const storage = new Map<string, string>();
	const {els, readable, run, get} = await boot({page: 'library.html', hash: '#view=books', storage});
	const tile = (title: string) =>
		readable(els.results.querySelector(`div[data-id="${bookIdOf(get, title)}"]`)!.outerHTML);
	assert.match(
		tile('The Salt Road'),
		/<span class="cover drawn small tileCover" [^>]*>.*?<\/span><\/a><a class="tileTitle" href="book\.html#book=The\+Salt\+Road">The Salt Road<\/a><div class="tileMeta"><a href="author\.html#a=Marisol\+Quenby">Marisol Quenby<\/a><\/div><div class="tileMeta">Listened Jun 2, 2023 and Nov 20, 2025<\/div>/,
	);
	// grouped under its series, without the series again
	assert.match(
		els.results.innerHTML,
		/<p class="series-title"><a href="series\.html#series=[^"]+">The Lantern Coast<\/a>/,
	);
	assert.match(els.results.innerHTML, /<div class="tiles"><div class="tile"/);
	// the book you are listening to says how far you are
	run(
		"const b = CATALOG.books.find(b => b.title === 'The Drowned Chart'); b.reading = {since: '2026-11-18', at: 22814}; b.editions[0].minutes = 665; persist(); render()",
	);
	assert.match(
		tile('The Drowned Chart'),
		/^<div class="tile on" .*<div class="tileMeta"><span class="live" aria-hidden="true"><\/span>Listening now, 57%<\/div><\/div>$/,
	);
	// List shows the same books as cards
	els.layoutList.dispatch('click');
	await idle();
	assert.equal(cards(els.results.innerHTML), demoBooks.length);
	assert.match(els.results.innerHTML, /<div class="cards"><div class="book"/);
	assert.doesNotMatch(els.results.innerHTML, /class="tile/);
});
test("a book's page is its sleeve: cover, series, title, authors, genres and facts, its actions, liner notes, and editions as a table", async () => {
	const {els, readable} = await bootBook(SALT_ROAD);
	const page = readable(els.results.innerHTML);
	// its cover, which a cover followed from a list moves into, beside the rest
	assert.match(
		page,
		/^<article class="sleeve" data-id="[^"]+"><div class="sleeveTop"><span class="cover drawn large sleeveCover" style="[^"]+" aria-hidden="true"><span class="coverNumber">1<\/span><span class="coverTitle">The Salt Road<\/span><span class="coverAuthor">Marisol Quenby<\/span><img src="https:\/\/m\.media-amazon\.com\/images\/P\/SAMPLE0001\.01\.LZZZZZZZ\.jpg"[^>]*><\/span><div class="sleeveHead">/,
	);
	assert.match(
		page,
		/<div class="sleeveHead"><p class="kick"><a href="series\.html#series=The\+Lantern\+Coast">The Lantern Coast<\/a>, book 1<\/p><h1 class="bookTitle">The Salt Road<\/h1><p class="byline"><a href="author\.html#a=Marisol\+Quenby">Marisol Quenby<\/a><\/p><p class="genres"><span class="pill">Fantasy<\/span><span class="pill">Adventure<\/span><\/p>/,
	);
	// the facts: its length, how many editions, how often listened and when last, first released
	assert.match(
		page,
		/<dl class="facts"><div><dt>Length<\/dt><dd>10 h 42 m<\/dd><\/div><div><dt>Editions<\/dt><dd>2<\/dd><\/div><div><dt>Last Nov 20, 2025<\/dt><dd>Twice<\/dd><\/div><div><dt>First released<\/dt><dd>2019<\/dd><\/div><\/dl>/,
	);
	// + Start listening, + Listened today, Edit (its Edit page), and More with Merge
	assert.match(
		page,
		/<div class="sleeveActions"><button type="button" class="btn accent startReading">\+ Start listening<\/button><button type="button" class="btn readToday">\+ Listened today<\/button><a class="btn edit" href="edit\.html#book=The\+Salt\+Road"><span class="icon i-edit" aria-hidden="true"><\/span>Edit<\/a><details class="moreMenu"><summary class="btn ghost"><span class="icon i-more" aria-hidden="true"><\/span>More<\/summary><div class="menu"><button type="button" class="merge" aria-expanded="false">Merge with another book<\/button><\/div><\/details><\/div><\/div><\/div>/,
	);
	// the liner notes: who made it (every edition's narrators and publishers), when you listened, where else it is
	assert.match(
		page,
		/<div class="liner"><section class="credits"><h2 class="sectionHead">Credits<\/h2><dl class="details"><dt>Written by<\/dt><dd><a href="author\.html#a=Marisol\+Quenby">Marisol Quenby<\/a><\/dd><dt>Narrated by<\/dt><dd><a href="narrator\.html#n=Tobias\+Frane">Tobias Frane<\/a>, <a href="narrator\.html#n=Hollis\+Marr">Hollis Marr<\/a><\/dd><dt>Published by<\/dt><dd><a href="publisher\.html#p=Gullwing\+Audio">Gullwing Audio<\/a>, <a href="publisher\.html#p=Harbourlight\+Sound">Harbourlight Sound<\/a><\/dd><\/dl><\/section><section class="listened"><h2 class="sectionHead">Listened<\/h2><ol class="hist"><li><b>November 20, 2025<\/b><\/li><li><b>June 2, 2023<\/b><\/li><\/ol><\/section><section class="elsewhere">/,
	);
	assert.deepEqual(
		[
			...page.matchAll(
				/<a class="cat" href="([^"]+)"[^>]*><span class="catIcon[^"]*" data-mark="(\w+)"[^>]*><\/span><span><b>([^<]+)<\/b> (\w+)<\/span><\/a>/g,
			),
		].map(m => m.slice(1).join(' ')),
		[
			'https://www.audible.com/pd/SAMPLE0001 Au audible.com SAMPLE0001',
			'https://www.amazon.com/dp/SAMPLE0201 Am amazon.com SAMPLE0201',
			'https://www.goodreads.com/book/show/9001 Gr Goodreads 9001',
			'https://www.audible.co.uk/pd/SAMPLE0101 Au audible.co.uk SAMPLE0101',
		],
		"each of its editions' ids, with its catalog's mark",
	);
	assert.doesNotMatch(page, /favicon/, 'a book page asks no other site for anything but covers');
	// its editions, a row each, which a phone stacks into cards of label and value
	assert.match(
		page,
		/<section class="editions"><h2 class="sectionHead">Editions<\/h2><table class="edTable"><thead><tr><th scope="col">Edition<\/th><th scope="col">Narrated by<\/th><th scope="col">Published by<\/th><th scope="col">Released<\/th><th scope="col">Length<\/th><th scope="col">Ids<\/th><\/tr><\/thead><tbody><tr><th data-label="Edition" scope="row"><b>Edition 1<\/b><\/th><td data-label="Narrated by"><a href="narrator\.html#n=Tobias\+Frane">Tobias Frane<\/a><\/td><td data-label="Published by"><a href="publisher\.html#p=Gullwing\+Audio">Gullwing Audio<\/a><\/td><td data-label="Released" class="n">Apr 2, 2019<\/td><td data-label="Length" class="n">10 h 42 m<\/td><td data-label="Ids"><span class="edId">audible\.com <a [^>]*>SAMPLE0001<\/a><\/span><span class="edId">amazon\.com <a [^>]*>SAMPLE0201<\/a><\/span><span class="edId">Goodreads <a [^>]*>9001<\/a><\/span><span class="edId">ISBN 9780000000002<\/span><\/td><\/tr><tr><th data-label="Edition" scope="row"><b>UK edition<\/b><\/th><td data-label="Narrated by"><a [^>]*>Hollis Marr<\/a><\/td><td data-label="Published by"><a [^>]*>Harbourlight Sound<\/a><\/td><td data-label="Released" class="n">Sep 2020<\/td><td data-label="Length" class="n"><\/td><td data-label="Ids"><span class="edId">audible\.co\.uk <a [^>]*>SAMPLE0101<\/a><\/span><span class="edId">ISBN 9781000000009<\/span><\/td><\/tr><\/tbody><\/table><\/section><\/article>$/,
	);
	// a book with nothing kept but its title says so, and leaves out what it lacks
	const bare = await bootBook('Bare', {files: {'books.json': JSON.stringify([{t: 'Bare'}])}});
	const html = bare.els.results.innerHTML;
	assert.match(html, /<p class="hint">No credits yet: add them with Edit\.<\/p>/);
	assert.match(html, /<p class="hint">No date listened\.<\/p>/);
	assert.doesNotMatch(html, /class="(kick|byline|genres|facts|elsewhere|editions)"/);
});
test('a cover tries the next address when one fails or is blank, and can be turned off', async () => {
	const storage = new Map<string, string>();
	const {els, run} = await bootBook(SALT_ROAD, {storage});
	run(
		"CATALOG.books[0].editions = [{ext: { 'audible.com': 'B0COVER001' }, isbn: '9780000000002'}].map(e => Edition.fromJSON(e)); CATALOG.books[0].coverUrl = 'https://images.example.org/cover'; persist(); render()",
	);
	// the cover's place (a placeholder until a picture loads) and the picture in it
	const cover = () => els.results.querySelector('.cover')!;
	const picture = () => cover().querySelector('img')!;
	assert.equal(picture().getAttribute('src'), 'https://images.example.org/cover');
	picture().dispatch('error');
	assert.equal(picture().getAttribute('src'), 'https://m.media-amazon.com/images/P/B0COVER001.01.LZZZZZZZ.jpg');
	assert.ok(!cover().classList.contains('loaded'));
	// Amazon answers with a blank picture: Open Library is asked next, and the placeholder stays
	Object.assign(picture(), {naturalWidth: 1, naturalHeight: 1}).dispatch('load');
	assert.equal(
		picture().getAttribute('src'),
		'https://covers.openlibrary.org/b/isbn/9780000000002-L.jpg?default=false',
	);
	assert.ok(!cover().classList.contains('loaded'));
	Object.assign(picture(), {naturalWidth: 120, naturalHeight: 180}).dispatch('load');
	assert.ok(cover().classList.contains('loaded'));
	// when the last one fails too, its picture is hidden, and the drawn cover stays
	picture().dispatch('error');
	assert.ok(cover().classList.contains('missing'));
	assert.ok(cover().classList.contains('drawn'));
	assert.equal(cover().querySelector('.coverTitle')!.textContent, 'The Salt Road');
	// turned off on a list (Online covers), no book asks for one, and it stays off in this browser, on a
	// series' and a book's page too; every book keeps its drawn cover
	const list = await boot({page: 'library.html', hash: '#view=books', storage});
	assert.match(list.els.main.innerHTML, /<input type="checkbox" id="showCovers" checked=""> Online covers/);
	assert.ok(list.els.results.querySelector('.cover img'));
	list.els.showCovers.checked = false;
	list.els.showCovers.dispatch('change');
	assert.equal(list.els.results.querySelector('.cover img'), null);
	assert.equal(list.els.results.querySelectorAll('.cover.drawn').length, cards(list.els.results.innerHTML));
	const again = await bootSeries('The Lantern Coast', {storage});
	assert.equal(again.els.showCovers.checked, false);
	assert.ok(again.els.results.querySelector('.cover.drawn'));
	assert.equal(again.els.results.querySelector('.cover img'), null);
	const page = await bootBook(SALT_ROAD, {storage});
	assert.ok(page.els.results.querySelector('.cover.drawn'));
	assert.equal(page.els.results.querySelector('.cover img'), null);
});
test('a custom cover URL can be added and cleared on a book without editions', async () => {
	const edit = await bootAdd();
	const {els, storage} = edit;
	const title = 'A Book with a Custom Cover';
	const url = 'https://images.example.org/render?title=Custom%20Cover&size=full';
	typeIn(els, 'b0_t', title);
	typeIn(els, 'b0_a', 'Bo Reed');
	typeIn(els, 'b0_coverUrl', 'file:///cover.png');
	assert.equal(els.b0_coverUrl.getAttribute('aria-invalid'), 'true');
	assert.equal(await saveEdit(edit), false);

	typeIn(els, 'b0_coverUrl', ` ${url} `);
	assert.equal(await saveEdit(edit), true);

	const book = await bootBook(title, {storage});
	const cover = book.els.results.querySelector('.cover')!;
	const picture = cover.querySelector('img')!;
	assert.equal(picture.getAttribute('src'), url);
	picture.dispatch('error');
	assert.ok(cover.classList.contains('missing'));
	assert.ok(cover.classList.contains('drawn'));

	const again = await bootEditBook(title, {storage});
	assert.equal(again.els.b0_coverUrl.value, url);
	typeIn(again.els, 'b0_coverUrl', '');
	assert.equal(await saveEdit(again), true);
	assert.match(again.els.reviewList.textContent, /Cover image URL/);
	const cleared = await bootBook(title, {storage});
	assert.equal(cleared.els.results.querySelector('.cover img'), null);
});
test('an edition added on the Edit page takes its place by release date, earliest first, undated last', async () => {
	const edit = await bootEditBook(SALT_ROAD);
	const {els} = edit;
	addEditionOn(els);
	typeIn(els, 'b0e2_p', 'Undated Audio');
	addEditionOn(els);
	typeIn(els, 'b0e3_p', 'Early Audio');
	typeIn(els, 'b0e3_d', '2018-01');
	assert.equal(await saveEdit(edit), true);
	const stored = (await kept(edit.storage)).books.find((b: any) => b.t === SALT_ROAD);
	assert.deepEqual(
		stored.e.map((ed: any) => ed.p[0]),
		['Early Audio', 'Gullwing Audio', 'Harbourlight Sound', 'Undated Audio'],
	);
});
test("a book's panel shows the id fields of the catalogs it has an id in, and Add an id another's", async () => {
	const files = {
		'books.json': JSON.stringify([
			{t: 'Pike Water', a: ['Bo Reed'], ext: {goodreads: '4242'}, e: [{ext: {'audible.com': 'B0PIKE0001'}}]},
		]),
	};
	const edit = await bootEditBook('Pike Water', {files});
	const {ctx, els, storage} = edit;
	const shown = (box: string) =>
		els[box].children.filter(div => !div.hidden).map(div => div.querySelector('input')!.getAttribute('id'));
	assert.deepEqual(shown('b0_ext'), ['b0_ext_goodreads']);
	assert.equal(els.b0_ext_goodreads.value, '4242');
	assert.match(
		els.b0_ext.innerHTML,
		/^<div><label for="b0_ext_goodreads"><span class="catIcon cat-goodreads" data-mark="Gr"/,
	);
	// Add an id lists the others, each showing its field
	assert.equal(els['b0_ext_add-goodreads'].hidden, true);
	assert.equal(els['b0_ext_add-hardcover'].hidden, false);
	assert.equal(els['b0_ext_add-hardcover'].textContent, 'Hardcover');
	els['b0_ext_add-hardcover'].listeners.click[0]();
	assert.deepEqual(shown('b0_ext'), ['b0_ext_goodreads', 'b0_ext_hardcover']);
	assert.equal(els['b0_ext_add-hardcover'].hidden, true);
	// it stays as the books are drawn again, and so does a field typed into and emptied
	ctx.render();
	assert.deepEqual(shown('b0_ext'), ['b0_ext_goodreads', 'b0_ext_hardcover']);
	els.b0_ext_goodreads.value = '';
	els.b0_ext_goodreads.dispatch('input');
	await typeBookId(els, 'goodreads', '');
	ctx.render();
	assert.deepEqual(shown('b0_ext'), ['b0_ext_goodreads', 'b0_ext_hardcover']);
	await typeBookId(els, 'goodreads', '4242');
	await typeBookId(els, 'hardcover', '77');
	// a catalog's page among the links fills its field, which shows
	els.b0_links.value = 'https://openlibrary.org/works/OL77W';
	els.b0_links.dispatch('focusout');
	assert.deepEqual(shown('b0_ext'), ['b0_ext_goodreads', 'b0_ext_hardcover', 'b0_ext_openlibrary']);
	// an edition's ids: those it has, and Another id behind Add an id
	assert.equal(els['b0e0_ext-audible.com'].value, 'B0PIKE0001');
	const another = els.b0e0_more.closest('.editAnotherId')!;
	assert.equal(another.hidden, true);
	els['book-0-ed-0-add-id'].listeners.click[0]();
	assert.equal(another.hidden, false);
	assert.equal(els['book-0-ed-0-add-id'].hidden, true);
	assert.equal(await saveEdit(edit), true);
	assert.deepEqual((await kept(storage)).books[0].ext, {goodreads: '4242', hardcover: '77', openlibrary: 'OL77W'});

	// a series' panel likewise
	const series = await bootEdit('Pike Saga', {
		files: {
			'books.json': JSON.stringify([{t: 'Pike 1', a: ['Bo Reed'], s: 'Pike Saga', sn: '1'}]),
			'series-info.json': JSON.stringify({'Pike Saga': {ext: {hardcover: 'pike-saga'}}}),
		},
	});
	assert.deepEqual(
		series.els.sf_ext.children
			.filter(div => !div.hidden)
			.map(div => div.querySelector('input')!.getAttribute('id')),
		['sf_ext_hardcover'],
	);
	series.els['sf_ext_add-wikidata'].listeners.click[0]();
	assert.deepEqual(
		series.els.sf_ext.children
			.filter(div => !div.hidden)
			.map(div => div.querySelector('input')!.getAttribute('id')),
		['sf_ext_hardcover', 'sf_ext_wikidata'],
	);
});
test('adding a book: the Edit page for a new book, which then opens its page', async () => {
	const page = await bootAdd();
	const {ctx, els, get, database, saved} = page;
	assert.equal(els.subtitle.textContent, 'Adding a book');
	assert.equal(els.bookPanel.hidden, false);
	assert.equal(els.bookRemoveBtn.hidden, true);
	assert.equal(els.bookRemove.hidden, true);
	assert.equal(els.seriesPanel.hidden, true);
	assert.equal(els.catalogPanel.hidden, true, 'no catalog has a book that is not added yet');
	const current = [...ctx.document.querySelectorAll('nav.pages a')].filter(a => a.classList.contains('current'));
	assert.deepEqual(
		current.map(a => a.getAttribute('href')),
		['library.html'],
		'the nav marks the Library',
	);
	const tabs = [...ctx.document.querySelectorAll('nav.tabBar a')].filter(a => a.classList.contains('current'));
	assert.deepEqual(
		tabs.map(a => a.getAttribute('href')),
		['library.html'],
		'and so does the tab bar',
	);
	assert.ok(!els.moreBtn.classList.contains('current'));
	const before = database.records('books').length;
	assert.equal(els.b0_ls.value, 'unlistened');
	typeIn(els, 'b0_t', 'Brand New');
	assert.equal(els['book-0-error'].textContent, 'A book needs an author.');
	typeIn(els, 'b0_a', 'Some Author');
	typeIn(els, 'b0_g', 'Fantasy, Cozy');
	assert.equal(els['book-0-error'].textContent, '');
	assert.equal(await saveEdit(page), true);
	await saved();
	assert.equal(database.records('books').length, before + 1);
	const added = database.records('books').find(b => b.title === 'Brand New');
	assert.deepEqual(get(`CATALOG.book(${JSON.stringify(added.id)})`), {
		t: 'Brand New',
		a: ['Some Author'],
		g: ['Fantasy', 'Cozy'],
		ls: false,
	});
	// its page opens, saying so
	assert.equal(ctx.location.assigned, `book.html#book=${added.id}`);
	assert.equal(els.ioStatus.textContent, 'Added Brand New. New in the catalog: the author Some Author.');
	// a book needs a title and an author
	const empty = await bootAdd();
	typeIn(empty.els, 'b0_g', 'Cozy');
	assert.equal(empty.els['book-0-error'].textContent, 'A book needs a title. A book needs an author.');
	assert.equal(await saveEdit(empty), false);
	// Discard goes back to where the new book was to go
	const cancel = await bootAdd('&series=id-x');
	cancel.els.discardBtn.listeners.click[0]();
	assert.equal(cancel.ctx.location.assigned, 'series.html#series=id-x');
	const plain = await bootAdd();
	plain.els.discardBtn.listeners.click[0]();
	assert.equal(plain.ctx.location.assigned, 'library.html#view=books');
	// an address from when a book's page added books goes to the Edit page
	const old = await boot({page: 'book.html', hash: '#add&series=id-x'});
	assert.equal(old.ctx.location.replaced, 'edit.html#add&series=id-x');
});
test('a new book starts with the series it is added to and the author picked', async () => {
	const {els, storage} = await bootSeries('The Orchard Cycle');
	const form = async (href: string) => {
		assert.match(href, /^edit\.html#add/);
		const page = await bootAdd(href.slice('edit.html#add'.length), {storage});
		return [page.els.b0_s.value, page.els.b0_a.value, page.els.subtitle.textContent];
	};
	// a series: its name, and the authors of all its books
	assert.deepEqual(await form(els.toggleAdd.getAttribute('href') ?? ''), [
		'The Orchard Cycle',
		'Wendell Ashcombe',
		'Adding a book to The Orchard Cycle',
	]);
	// all books: nothing, unless an author is picked
	const books = await boot({page: 'library.html', hash: '#view=books', storage});
	assert.deepEqual(await form(books.els.toggleAdd.getAttribute('href') ?? ''), ['', '', 'Adding a book']);
	books.els.authorFilter.value = 'Priya Ostrander';
	books.els.authorFilter.listeners.change[0]();
	await idle();
	assert.equal(books.els.toggleAdd.getAttribute('href'), 'edit.html#add&author=Priya+Ostrander');
	assert.deepEqual(await form(books.els.toggleAdd.getAttribute('href') ?? ''), [
		'',
		'Priya Ostrander',
		'Adding a book',
	]);
});
test('listening now: edited on the Edit page, shown on the card, and filtered by on Books', async () => {
	const dated = demoBooks.find(b => b.r && b.r.length > 1);
	const fresh = demoBooks.find(b => !b.r);
	const edit = await bootEditBook(fresh.t);
	const {storage} = edit;
	const stored = (t: string) => kept(storage).then(k => k.books.find((b: any) => b.t === t));
	assert.deepEqual([edit.els.b0_crs.value, edit.els.b0_cra.value], ['', '']);
	edit.els['b0_crs-today'].listeners.click[0]();
	const today = edit.get('Text.today()');
	assert.equal(edit.els.b0_crs.value, today);
	typeIn(edit.els, 'b0_cra', '1h 2m 3s');
	assert.equal(await saveEdit(edit), true);
	assert.deepEqual((await stored(fresh.t)).cr, {since: today, at: 3723});
	// a place that is none is named, and changes nothing; a place alone is enough
	const again = await bootEditBook(dated.t, {storage});
	assert.match(again.els['book-0'].innerHTML, /<label for="b0_cra">Place in the book<\/label>/);
	typeIn(again.els, 'b0_cra', 'soon');
	assert.match(again.els['book-0-error'].textContent, /Not a place in the book: soon/);
	assert.equal(await saveEdit(again), false);
	typeIn(again.els, 'b0_cra', '12:00');
	assert.equal(await saveEdit(again), true);
	assert.deepEqual((await stored(dated.t)).cr, {at: 720});
	// emptied, it is no longer being listened to
	const done = await bootEditBook(fresh.t, {storage});
	assert.equal(done.els.b0_cra.value, '1:02:03');
	typeIn(done.els, 'b0_crs', '');
	typeIn(done.els, 'b0_cra', '');
	assert.equal(await saveEdit(done), true);
	assert.equal((await stored(fresh.t)).cr, undefined);

	// the Library's books, as a list: the card says so, and "Listening now" lists only the books being listened to
	listLayout(storage);
	const books = await boot({page: 'library.html', hash: '#view=books&read=reading', storage});
	assert.equal(books.els.readFilter.value, '__reading__');
	assert.match(books.els.readFilter.innerHTML, /<option value="__reading__">Listening now<\/option>/);
	assert.doesNotMatch(books.els.readFilter.innerHTML, /Listened in reading/);
	assert.equal(cards(books.els.results.innerHTML), 1);
	assert.match(books.els.results.innerHTML, /<div class="reading">Listening now, at 0:12:00 \(1%\)<\/div>/);
	books.els.readFilter.value = '';
	await books.ctx.refreshView();
	await idle();
	assert.equal(cards(books.els.results.innerHTML), demoBooks.length);
});
test('dates listened: shown on the card, edited on its Edit page, and filterable by year', async () => {
	const {ctx, els, storage} = await boot({page: 'library.html', hash: '#view=books', storage: listLayout()});
	const dated = demoBooks.find(b => b.r && b.r.length > 1);
	assert.ok(dated, 'the demo data has a book listened to more than once');
	// in words, as the browser's language writes them (en-US here)
	assert.ok(els.results.innerHTML.includes('Listened June 2, 2023 and November 20, 2025'));
	assert.deepEqual(dated.r, ['2023-06-02', '2025-11-20']);

	// the listened filter lists each year, newest first, and "no date"
	assert.match(els.readFilter.innerHTML, /Listened in 2026.*Listened in 2025.*Listened in 2023/);
	assert.match(els.readFilter.innerHTML, /Listened, date unknown/);
	els.readFilter.value = '2025';
	await ctx.refreshView();
	await idle();
	const inYear = demoBooks.filter(b => (b.r || []).some((d: any) => d.startsWith('2025')));
	assert.equal(cards(els.results.innerHTML), inYear.length);
	els.readFilter.value = '__undated__';
	await ctx.refreshView();
	await idle();
	assert.equal(cards(els.results.innerHTML), demoBooks.filter(b => !b.r).length);

	// edit: the Edit page shows the dates; they are tidied, sorted and de-duplicated
	const stored = () => kept(storage).then(k => k.books.find((b: any) => b.t === dated.t));
	const edit = await bootEditBook(dated.t, {storage});
	assert.equal(edit.els.b0_r.value, dated.r.join(', '));
	typeIn(edit.els, 'b0_r', '2026/9/1, 2021, 2026-09-01');
	assert.equal(await saveEdit(edit), true);
	assert.deepEqual((await stored()).r, ['2021', '2026-09-01']);

	// "+ Listened today" adds today's date once
	const again = await bootEditBook(dated.t, {storage});
	const f = again.els;
	f['b0_r-today'].listeners.click[0]();
	f['b0_r-today'].listeners.click[0]();
	const today = again.get('Text.today()');
	assert.equal(f.b0_r.value, `2021, 2026-09-01, ${today}`);
	assert.deepEqual(again.get('DRAFTS[0].book.read'), ['2021', '2026-09-01', today]);

	// a bad date is named, and changes nothing
	typeIn(f, 'b0_r', '2026-02-30');
	assert.match(f['book-0-error'].textContent, /Not a date: 2026-02-30/);
	assert.equal(await saveEdit(again), false);
	assert.deepEqual((await stored()).r, ['2021', '2026-09-01']);

	// clearing the field removes the dates
	typeIn(f, 'b0_r', '');
	assert.equal(await saveEdit(again), true);
	assert.equal((await stored()).r, undefined);
});
test("an edition's own title: shown on the book page, found by the search, and kept or made the book's on its Edit page", async () => {
	const mine = JSON.stringify([
		{
			t: 'The Lantern Keeper',
			a: ['Ann Vale'],
			e: [
				{ext: {'audible.co.uk': 'B0UKLAMP01'}},
				{t: 'The Keeper of Lanterns', ext: {'audible.com': 'B0USLAMP01'}},
			],
		},
		{t: 'Other', a: ['Ann Vale']},
	]);
	const {els, readable, storage} = await bootBook('The Lantern Keeper', {files: {'books.json': mine}});
	assert.match(
		readable(els.results.innerHTML),
		/<h1 class="bookTitle">The Lantern Keeper<\/h1><div class="alsoTitled">Also published as <cite>The Keeper of Lanterns<\/cite><\/div>/,
	);
	// its editions' table names the title the edition was released under
	assert.match(
		readable(els.results.innerHTML),
		/<b>Edition 2<\/b><small>Released as The Keeper of Lanterns<\/small><\/th>/,
	);

	// the search finds it by either title; the card names the other title only when that is what was found
	const list = await boot({page: 'library.html', hash: '#view=books', storage});
	list.els.q.value = 'keeper of lanterns';
	await list.ctx.refreshView();
	await idle();
	assert.equal(cards(list.els.results.innerHTML), 1);
	assert.match(list.els.results.innerHTML, /Also published as <cite>The Keeper of Lanterns<\/cite>/);
	list.els.q.value = 'lantern keeper';
	await list.ctx.refreshView();
	await idle();
	assert.equal(cards(list.els.results.innerHTML), 1);
	assert.doesNotMatch(list.els.results.innerHTML, /Also published as/);

	// the Edit page: the US edition's title made the book's, the UK edition gets the book's title before
	const edit = await bootEditBook('The Lantern Keeper', {storage});
	assert.deepEqual(draftEditions(edit.get), [
		{'ext:audible.co.uk': 'B0UKLAMP01'},
		{t: 'The Keeper of Lanterns', 'ext:audible.com': 'B0USLAMP01'},
	]);
	assert.doesNotMatch(edit.els['book-0-ed-0'].innerHTML, /Use as the book's title/, 'it has no title of its own');
	edit.els['book-0-ed-1-use-title'].listeners.click[0]();
	assert.equal(edit.els.b0_t.value, 'The Keeper of Lanterns');
	assert.deepEqual(draftEditions(edit.get), [
		{'ext:audible.co.uk': 'B0UKLAMP01', t: 'The Lantern Keeper'},
		{'ext:audible.com': 'B0USLAMP01'},
	]);
	// a title that is the book's (a subtitle aside) is no title of the edition's own
	typeIn(edit.els, 'b0e1_t', 'The Keeper of Lanterns: A Novel');
	assert.equal(await saveEdit(edit), true);
	assert.deepEqual((await kept(storage)).books[0], {
		t: 'The Keeper of Lanterns',
		a: ['Ann Vale'],
		e: [{t: 'The Lantern Keeper', ext: {'audible.co.uk': 'B0UKLAMP01'}}, {ext: {'audible.com': 'B0USLAMP01'}}],
	});
});
test("ISBNs: shown in a book's details, searchable however typed, edited on its Edit page", async () => {
	const mine = JSON.stringify([
		{t: 'Boxed One', a: ['Ann Vale'], e: [{isbn: '9780306406157'}]},
		{t: 'Other', a: ['Ann Vale']},
	]);
	const {els, readable, storage} = await bootBook('Boxed One', {files: {'books.json': mine}});
	assert.match(readable(els.results.innerHTML), /<span class="edId">ISBN 9780306406157<\/span>/);
	const list = await boot({page: 'library.html', hash: '#view=books', storage});
	for (const q of ['9780306406157', '0-306-40615-2', '406157']) {
		list.els.q.value = q;
		await list.ctx.refreshView();
		await idle();
		assert.equal(cards(list.els.results.innerHTML), 1, q);
	}

	const edit = await bootEditBook('Boxed One', {storage});
	assert.deepEqual(draftEditions(edit.get), [{isbn: '9780306406157'}]);
	// another ISBN is another edition
	typeIn(edit.els, 'b0e0_isbn', '9780306406157, 978-0-00-000000-2');
	assert.deepEqual(draftEditions(edit.get), [{isbn: '9780306406157'}, {isbn: '9780000000002'}]);
	assert.equal(await saveEdit(edit), true);
	const stored = async (title: string) => (await kept(storage)).books.find((b: any) => b.t === title);
	assert.deepEqual((await stored('Boxed One')).e, [{isbn: '9780306406157'}, {isbn: '9780000000002'}]);

	// the same ISBN may go on another book (a boxed set); its details then say so
	const other = await bootEditBook('Other', {storage});
	addEditionOn(other.els);
	typeIn(other.els, 'b0e0_isbn', '0306406152');
	assert.equal(await saveEdit(other), true);
	assert.deepEqual((await stored('Other')).e, [{isbn: '9780306406157'}]);
	const page = await bootBook('Other', {storage});
	assert.match(
		page.readable(page.els.results.innerHTML),
		/<small>Also in this edition: <a href="#book=Boxed\+One">Boxed One<\/a><\/small>/,
	);

	// a mistyped ISBN is named, and changes nothing
	const again = await bootEditBook('Other', {storage});
	const o = again.els;
	typeIn(o, 'b0e0_isbn', '9780306406158');
	assert.match(o['book-0-ed-0-error'].textContent, /Not understood: ISBN 9780306406158/);
	assert.equal(await saveEdit(again), false);
	o.b0e0_isbn.value = '';
	typeIn(o, 'b0e0_d', 'someday');
	assert.match(o['book-0-ed-0-error'].textContent, /Not understood: Released someday/);
	assert.deepEqual(draftEditions(again.get), [{isbn: '9780306406157'}]);
	// Remove edition leaves the book without one
	o['book-0-ed-0-remove'].listeners.click[0]();
	o['book-0-ed-0-remove-do'].listeners.click[0]();
	assert.equal(await saveEdit(again), true);
	assert.equal((await stored('Other')).e, undefined);
});
test("narrators and descriptions live on editions: the card names the narrators, the details each edition's, searchable, edited on its Edit page", async () => {
	const {els, readable, storage} = await boot({page: 'library.html', hash: '#view=books', storage: listLayout()});
	const salt = demoBooks.find(b => b.t === 'The Salt Road');
	assert.ok(
		salt.e.some((ed: any) => ed.desc),
		'the demo data has an edition with a description',
	);
	// both narrators on the book; with different narrators each edition names its own
	assert.match(
		readable(els.results.innerHTML),
		/, narrated by <a href="narrator\.html#n=Tobias\+Frane">Tobias Frane<\/a> \/ <a href="narrator\.html#n=Hollis\+Marr">Hollis Marr<\/a>/,
	);
	assert.doesNotMatch(readable(els.results.innerHTML), /UK edition/, 'the card leaves editions out');
	for (const q of ['hollis marr', 'uk edition']) {
		const found = await boot({page: 'library.html', storage, hash: '#view=books&q=' + hashValue(q)});
		assert.equal(cards(found.els.results.innerHTML), 1, q);
	}
	const book = await bootBook('The Salt Road', {storage});
	const b = book.els;
	assert.match(
		book.readable(b.results.innerHTML),
		/<b>Edition 1<\/b><\/th><td data-label="Narrated by"><a href="narrator\.html#n=Tobias\+Frane">Tobias Frane<\/a><\/td>/,
	);
	assert.match(
		book.readable(b.results.innerHTML),
		/<b>UK edition<\/b><\/th><td data-label="Narrated by"><a href="narrator\.html#n=Hollis\+Marr">Hollis Marr<\/a><\/td>/,
	);

	const edit = await bootEditBook('The Salt Road', {storage});
	const e = edit.els;
	assert.equal(draftEditions(edit.get)[0].n, 'Tobias Frane');
	assert.equal(draftEditions(edit.get)[0]['ext:audible.com'], 'SAMPLE0001');
	assert.equal(draftEditions(edit.get)[0]['ext:amazon.com'], 'SAMPLE0201');
	addEditionOn(e);
	typeIn(e, 'b0e2_desc', 'Dramatized adaptation; unabridged');
	typeIn(e, 'b0e2_n', 'A full cast');
	e['b0e2_more-catalog'].value = 'goodreads';
	typeIn(e, 'b0e2_more', '777');
	assert.equal(await saveEdit(edit), true);
	assert.deepEqual((await kept(storage)).books[0].e[2], {
		ext: {goodreads: '777'},
		n: ['A full cast'],
		desc: 'Dramatized adaptation; unabridged',
	});
});
test('box sets: kept as their own book, last in the series, and not counted as one more title', async () => {
	const {els, storage} = await bootSeries('The Orchard Cycle');
	const titles = [...els.results.innerHTML.matchAll(/<a class="trackTitle" [^>]*>([^<]+)<\/a>/g)].map(m => m[1]);
	assert.deepEqual(titles, [
		'The Brass Orchard',
		'The Copper Graft',
		'Harvest of Gears',
		'The Orchard Cycle: Books 2-3',
	]);
	// after its books, under a heading of their own
	assert.match(
		els.results.innerHTML,
		/<\/ol><h2 class="trackHead">Box set<\/h2><ol class="tracklist sets"><li class="track" data-id="[^"]+"><span class="trackNum">2-3<\/span>/,
	);
	assert.equal(els.subtitle.textContent, '3 books');
	const list = await boot({storage});
	assert.match(
		list.els.results.innerHTML,
		/The Orchard Cycle<\/a><\/h2>.*?<p class="cardAmount">3 books and 1 box set, total unknown<\/p>/,
	);
	const books = await boot({page: 'library.html', hash: '#view=books', storage});
	assert.match(books.els.results.innerHTML, /<span class="n">3 owned \+ 1 box set<\/span>/);
	// the box set's page shows its books
	const set = await bootBook('The Orchard Cycle: Books 2-3', {storage});
	const html = set.readable(set.els.results.innerHTML);
	assert.match(
		html,
		/<p class="kick"><a href="series\.html#series=The\+Orchard\+Cycle">The Orchard Cycle<\/a>, books 2-3<\/p>/,
	);
	assert.match(
		html,
		/<section class="boxSet"><h2 class="sectionHead">In this box set<\/h2><div class="cards"><div class="book" /,
	);
	assert.deepEqual(
		[...html.matchAll(/<div class="title"><a href="#book=([^"]+)">/g)].map(m => m[1]),
		['The+Copper+Graft', 'Harvest+of+Gears'],
		'in series order',
	);
});
test('box sets: the edition shows on each of its books, and editing it on one edits it on all', async () => {
	const {els, get, readable, follow, storage} = await bootBook('The Copper Graft');
	assert.match(
		readable(els.results.innerHTML),
		/<tr><th data-label="Edition" scope="row"><b>The Orchard Cycle: Books 2-3<\/b><small>Also in this edition: <a href="#book=Harvest\+of\+Gears">Harvest of Gears #3<\/a>, <a [^>]*>The Orchard Cycle: Books 2-3 #2-3<\/a><\/small><\/th><td data-label="Narrated by"><a [^>]*>Ingrid Voss<\/a><\/td><td data-label="Published by"><a [^>]*>Kestrel Row Audio<\/a><\/td><td data-label="Released" class="n">Nov 2022<\/td><td data-label="Length" class="n">23 h 5 m<\/td><td data-label="Ids"><span class="edId">audible\.com <a [^>]*>SAMPLE0008<\/a><\/span><span class="edId">ISBN 9780306406157<\/span><\/td><\/tr>/,
	);
	const harvest = bookIdOf(get, 'Harvest of Gears');
	follow(`#book=${harvest}`);
	await idle();
	assert.match(
		readable(els.results.innerHTML),
		/<small>Also in this edition: <a href="#book=The\+Copper\+Graft">The Copper Graft #2<\/a>/,
	);
	const list = await boot({page: 'library.html', storage, hash: '#view=books&q=kestrel+row'});
	assert.equal(cards(list.els.results.innerHTML), 3, "search finds a publisher (the box set's own book too)");

	const edit = await bootEditBook('The Copper Graft', {storage});
	assert.match(
		edit.els['book-0-ed-0'].innerHTML,
		/Also on Harvest of Gears, The Orchard Cycle: Books 2-3: a change here changes it there too\./,
	);
	typeIn(edit.els, 'b0e0_p', 'Merlin Lane Audio');
	assert.equal(await saveEdit(edit), true);
	assert.match(edit.els.ioStatus.textContent, /updated the shared edition on 2 other books/);
	assert.deepEqual((await kept(storage)).books.find((b: any) => b.t === 'Harvest of Gears').e[0].p, [
		'Merlin Lane Audio',
	]);
});
// ------------------------------------------------------------------ Search
/** Search's results as the page lists them: each group's heading, then each option's name and the line under it. */
const searchList = (els: Record<string, any>): string[] =>
	els.searchResults
		.querySelectorAll('.pgroup')
		.flatMap((group: any) => [
			`# ${group.querySelector('.pg').textContent}`,
			...group
				.querySelectorAll('.pr')
				.map(
					(el: any) =>
						`${el.querySelector('.prName').textContent} | ${el.querySelector('small').textContent}`,
				),
		]);
test('Search finds books, series, people and places by part of their name, and actions, reading only what it lists', async () => {
	for (const page of ALL_PAGES) {
		assert.ok(!modulesOf(entryOf(page)[0]).includes('search.js'), `${page} loads Search only when it is opened`);
		assert.ok(modulesOf(entryOf(page)[0], {lazy: true}).includes('search.js'), page);
	}
	const {els, run, database, readable} = await boot({page: 'library.html', hash: '#view=books'});
	await idle();
	assert.equal(run(`document.getElementById('searchDialog')`), null, 'made the first time it opens');
	database.resetReads();
	const search = await run('openSearch()');
	await search.SEARCHING;
	assert.equal(els.searchDialog.localName, 'dialog');
	assert.equal(els.searchDialog.open, true);
	assert.equal(els.searchDialog.getAttribute('aria-modal'), 'true', 'the page behind it out of reach');
	assert.equal(els.searchInput.getAttribute('role'), 'combobox');
	assert.equal(els.searchResults.getAttribute('role'), 'listbox');
	// with nothing typed, what it can go to
	assert.deepEqual(searchList(els), [
		'# Actions',
		'Add a book | Fill it in from its address or ISBN',
		'Export a backup | Backups, on Import & sync',
		'Sync now | Sync between devices, on Import & sync',
		'Add a place | Where a story takes place',
	]);
	assert.equal(database.reads('books'), 0, 'opening it reads nothing');
	const type = async (q: string) => {
		els.searchInput.value = q;
		els.searchInput.dispatch('input');
		await search.SEARCHING;
	};

	// a book by part of its title, and people by part of their name, best matches first, the part marked
	await type('mar');
	assert.deepEqual(searchList(els), [
		'# Books',
		'Murder at the Marmalade Fair | Halloway & Finch, book 2',
		'# People',
		'Marisol Quenby | Author, 4 books',
		'Hollis Marr | Narrator, 1 book',
	]);
	const html = readable(els.searchResults.innerHTML);
	assert.match(html, /<span class="prName">Murder at the <mark>Mar<\/mark>malade Fair<\/span>/);
	assert.match(html, /<span class="prName"><mark>Mar<\/mark>isol Quenby<\/span>/);
	assert.match(html, /href="book\.html#book=Murder\+at\+the\+Marmalade\+Fair"/);
	assert.match(html, /href="author\.html#a=Marisol\+Quenby"/);
	assert.match(html, /href="narrator\.html#n=Hollis\+Marr"/);
	assert.match(html, /<span class="icon i-mic" aria-hidden="true">/, 'a narrator by their icon');
	assert.equal(database.reads('books'), 1, 'only the book it lists, never the whole catalog');
	assert.equal(database.reads('editions'), 0);
	assert.equal(els.searchInput.getAttribute('aria-activedescendant'), 'searchOption0');

	// a series, and a box set's numbers; "the" or not
	await type('the orchard');
	const orchard = searchList(els);
	assert.deepEqual(orchard.slice(0, 3), [
		'# Books',
		'The Orchard Cycle: Books 2-3 | The Orchard Cycle, books 2-3',
		'The Brass Orchard | The Orchard Cycle, book 1',
	]);
	assert.deepEqual(orchard.slice(3), ['# Series', 'The Orchard Cycle | Wendell Ashcombe, 4 books']);
	assert.match(readable(els.searchResults.innerHTML), /href="series\.html#series=The\+Orchard\+Cycle"/);
	assert.match(els.searchResults.innerHTML, /The Brass <mark>Orchard<\/mark>/);
	// what no title holds: the books its search finds it in (a narrator, an ISBN), by title
	await type('tobias');
	assert.deepEqual(searchList(els), [
		'# Books',
		'Beacons at Low Tide | The Lantern Coast, book 2',
		'The Drowned Chart | The Lantern Coast, book 3',
		'The Salt Road | The Lantern Coast, book 1',
		'A Storm Named Wren | The Lantern Coast, book 4',
		'# People',
		'Tobias Frane | Narrator, 4 books',
	]);
	await type('978-0-00-000000-2');
	assert.deepEqual(searchList(els), ['# Books', 'The Salt Road | The Lantern Coast, book 1']);
	// an action, and nothing
	await type('backup');
	assert.equal(
		els.searchResults.querySelector('.searchNone')!.textContent,
		'Nothing in the catalog matches backup. Try part of a title or a name.',
	);
	assert.deepEqual(searchList(els), ['# Actions', 'Export a backup | Backups, on Import & sync']);
	assert.match(els.searchResults.innerHTML, /href="import\.html#backupPanel"/);
	await type('port');
	assert.deepEqual(searchList(els), [], 'an action by the start of a word, not inside one (Export)');
	await type('zzz');
	assert.deepEqual(searchList(els), []);
	assert.equal(
		els.searchResults.querySelector('.searchNone')!.textContent,
		'Nothing in the catalog matches zzz. Try part of a title or a name.',
	);
	assert.equal(els.searchInput.getAttribute('aria-activedescendant'), null);

	// places: by name, with what they are within
	const places = await boot({page: 'places.html', files: SETTING_FILES});
	await idle();
	const found = await places.run('openSearch()');
	places.els.searchInput.value = 'wren';
	places.els.searchInput.dispatch('input');
	await found.SEARCHING;
	// (no title holds it, but a book set there does)
	assert.deepEqual(searchList(places.els), [
		'# Books',
		'The Tidewright | Ann Vale',
		'# Places',
		'Port Wren | In Gull Coast',
	]);
	places.els.searchInput.value = 'ember';
	places.els.searchInput.dispatch('input');
	await found.SEARCHING;
	assert.deepEqual(searchList(places.els), [
		'# Books',
		'Salt and Ember | Bo Reyes',
		'# Places',
		'Emberlands | 1 book set there',
	]);
	assert.match(places.readable(places.els.searchResults.innerHTML), /href="place\.html#place=Emberlands"/);
});
test('Search opens with / (not in a field) or Ctrl K, moves with the arrow keys, opens with Enter and closes with Esc', async () => {
	// a page holding the whole catalog asks the catalog it holds
	const {els, run, fire, ctx} = await boot({page: 'tidy.html'});
	await idle();
	const opened = async () => {
		for (let i = 0; i < 20 && !els.searchDialog?.open; i++) await settle();
		return !!els.searchDialog?.open;
	};
	const key = (k: string, target: any, more: object = {}) =>
		fire('keydown', {key: k, target, preventDefault() {}, ...more});
	// typed in a field, / is a slash
	key('/', run(`document.createElement('input')`));
	assert.equal(await opened(), false);
	key('/', ctx.document.body);
	assert.equal(await opened(), true);
	const search = await run('openSearch()');
	await search.SEARCHING;
	const type = async (q: string) => {
		els.searchInput.value = q;
		els.searchInput.dispatch('input');
		await search.SEARCHING;
	};
	await type('orchard');
	const options = () => els.searchResults.querySelectorAll('.pr');
	const active = () => options().findIndex((o: any) => o.getAttribute('aria-selected') === 'true');
	assert.equal(options().length, 3, 'the books, then the series');
	assert.equal(active(), 0);
	const press = (k: string) => els.searchInput.dispatch('keydown', {key: k});
	press('ArrowDown');
	assert.equal(active(), 1);
	assert.equal(els.searchInput.getAttribute('aria-activedescendant'), 'searchOption1');
	press('ArrowUp');
	press('ArrowUp');
	assert.equal(active(), 2, 'round to the last');
	// the mouse picks the one it is over, so Enter opens what it shows
	options()[1].dispatch('mousemove');
	assert.equal(active(), 1);
	const href = options()[1].getAttribute('href');
	press('Enter');
	assert.equal(ctx.location.assigned, href);
	assert.equal(els.searchDialog.open, false);

	// Ctrl K (⌘K on a Mac) and the Search button open it again, with what was typed
	key('k', ctx.document.body, {ctrlKey: true});
	assert.equal(await opened(), true);
	assert.equal(els.searchInput.value, 'orchard');
	press('Escape');
	assert.equal(els.searchDialog.open, false);
	key('k', els.q || ctx.document.body, {metaKey: true});
	assert.equal(await opened(), true);
	// a click beside the box closes it, and so does its ✕
	els.searchDialog.dispatch('click');
	assert.equal(els.searchDialog.open, false);
	run(`document.querySelector('button.find')`).dispatch('click');
	assert.equal(await opened(), true);
	els.searchDialog.querySelector('.searchClose')!.dispatch('click');
	assert.equal(els.searchDialog.open, false);
	// on a phone, the tab bar's Search, which closes More's sheet first
	els.moreBtn.dispatch('click');
	assert.equal(run('sheetOpen()'), true);
	run(`document.querySelector('nav.tabBar .openSearch')`).dispatch('click');
	assert.equal(await opened(), true);
	assert.equal(run('sheetOpen()'), false);
});
