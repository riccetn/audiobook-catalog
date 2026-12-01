// Builds public/ (make pages): it compiles the app's TypeScript in src/ into public/ with tsc (tsconfig.json, and
// tsconfig.sw.json for the service worker), each .js with a source map beside it, and writes the pages from the Liquid
// templates in templates/ (with what the compiled catalog classes say of the external catalogs): each page in templates/pages/ fills in templates/layout.liquid, which holds what every page
// shares (the <head>, the title, and the app's shell: the sidebar with the nav, which is NAV below, and the phone's
// tab bar). What it writes is not committed (.gitignore), so build before serving
// or testing. It copies the one library the app loads (the QR code's) into public/vendor/, joins the stylesheet's
// partials in src/styles/ into public/styles.css, copies the fonts in fonts/ into public/fonts/, and then it writes
// public/sw-app.js, the files the service worker caches and the version it names its cache by (sw.js).
import {spawnSync} from 'node:child_process';
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import {fileURLToPath, pathToFileURL} from 'node:url';

const root = path.dirname(fileURLToPath(import.meta.url));
const templates = path.join(root, 'templates');
const pages = path.join(templates, 'pages');
const site = path.join(root, 'public');
/** The stylesheet's partials, joined in name order into public/styles.css. */
const styles = path.join(root, 'src', 'styles');
const STYLESHEET = 'styles.css';
/** The fonts the stylesheet's @font-face rules name, copied into public/fonts/. */
const fonts = path.join(root, 'fonts');

/**
 * The app's nav, the one list layout.liquid draws the sidebar, the icon rail, the phone's tab bar and its More sheet
 * from: groups of pages (the first unnamed, what you browse; then what you manage), each link with its icon
 * (public/icons/ui/<icon>.svg, drawn as .icon.i-<icon>) and, on Duplicates, the id of its count's badge. A page in
 * the nav is a line here, and its template in templates/pages/.
 */
export const NAV = [
	{
		label: '',
		links: [
			{href: 'index.html', label: 'Series', icon: 'list'},
			{href: 'books.html', label: 'Books', icon: 'library'},
			{href: 'authors.html', label: 'Authors', icon: 'people'},
			{href: 'narrators.html', label: 'Narrators', icon: 'mic'},
			{href: 'publishers.html', label: 'Publishers', icon: 'building'},
			{href: 'places.html', label: 'Places', icon: 'place'},
		],
	},
	{
		label: 'Manage',
		links: [
			{href: 'import.html', label: 'Import & export', icon: 'sync'},
			{href: 'duplicates.html', label: 'Duplicates', icon: 'tidy', badge: 'dupCount'},
			{href: 'stats.html', label: 'Stats', icon: 'insights'},
		],
	},
];
/**
 * The phone's tab bar, in its order: links of NAV by address, and `search` for the Search button. More comes last,
 * and opens the sidebar as a sheet with the rest.
 */
export const TABS = ['index.html', 'books.html', 'search', 'authors.html'];

/**
 * NAV and TABS as layout.liquid draws them: the groups as they are, and the tab bar's entries, each a link of NAV
 * (marked `tab` in the groups too, so the More sheet leaves it out) or `{search: true}`.
 * @returns {{nav_groups: object[], tab_bar: object[]}}
 */
export function navData() {
	const links = NAV.flatMap(group => group.links);
	const tab_bar = TABS.map(href => {
		if (href === 'search') return {search: true, href: ''};
		const link = links.find(l => l.href === href);
		if (!link) throw new Error(`the tab bar names ${href}, which the nav doesn't have`);
		return link;
	});
	const nav_groups = NAV.map(group => ({
		label: group.label,
		links: group.links.map(link => ({badge: '', ...link, tab: TABS.includes(link.href)})),
	}));
	return {nav_groups, tab_bar: tab_bar.map(t => ({search: false, ...t}))};
}

/**
 * Whether a file of public/ is one an earlier build wrote from the sources, which the next build clears: a script
 * (or its source map) compiled from src/, the stylesheet joined from src/styles/, or a font copied from fonts/. Not
 * the library copied into vendor/, and not the API docs' own scripts in api/, which the workflows write there before
 * the server's deploy builds again.
 * @param {string} file its path in public/, with `/` between its parts
 * @returns {boolean}
 */
export function builtBefore(file) {
	const parts = file.split('/');
	if (file === STYLESHEET || (parts[0] === 'fonts' && parts.length === 2)) return true;
	return /\.js(\.map)?$/.test(file) && parts[0] !== 'api' && !parts.includes('vendor');
}

/**
 * The stylesheet: the partials in src/styles/, in name order (00-layers.css first, which declares the order of the
 * cascade layers every other partial puts its rules in), each after a comment naming it.
 * @returns {string}
 */
export function stylesheet() {
	const partials = fs
		.readdirSync(styles)
		.filter(f => f.endsWith('.css'))
		.sort();
	return [
		'/* Written by make pages (build.mjs) from the partials in src/styles/, joined in name order: edit those. */',
		...partials.map(f => `\n/* src/styles/${f} */\n${fs.readFileSync(path.join(styles, f), 'utf8').trimEnd()}\n`),
	].join('\n');
}

async function build() {
	// What was built before, gone first, so a module, partial or font taken out is not still served from public/.
	for (const file of fs.readdirSync(site, {recursive: true, encoding: 'utf8'}))
		if (builtBefore(file.split(path.sep).join('/'))) fs.rmSync(path.join(site, file));
	// The type check is part of the build: a type error stops it, as it would a page that doesn't render.
	const TSC = path.join(root, 'node_modules', 'typescript', 'bin', 'tsc');
	if (!fs.existsSync(TSC)) throw new Error('TypeScript is not installed: run npm install first');
	for (const config of ['tsconfig.json', 'tsconfig.sw.json']) {
		const {status} = spawnSync(process.execPath, [TSC, '-p', path.join(root, config)], {stdio: 'inherit'});
		if (status !== 0) process.exit(status ?? 1);
	}

	// Strict, so a misspelled variable or filter fails the build rather than leaving a hole in a page.
	// (Loaded here, so the tests, which import this file for builtBefore() and stylesheet(), load no package.)
	const {Liquid} = await import('liquidjs');
	const engine = new Liquid({root: templates, extname: '.liquid', strictVariables: true, strictFilters: true});

	// What the pages say of the external catalogs comes from the catalogs' own classes, as just compiled, so no
	// template names one: Import & export's panels, and the catalogs the Edit page's Fill in reads addresses of
	// and searches by title.
	const {CatalogConnectors} = await import(pathToFileURL(path.join(site, 'modules', 'catalog-connectors.js')).href);
	const listed = names => [...new Set(names)].join(', ').replace(/, ([^,]*)$/, ' or $1');
	const catalogs = {
		panels: CatalogConnectors.panels(),
		lookup_catalogs: listed(CatalogConnectors.SOURCES.flatMap(Source => Source.NAMES)),
		search_catalogs: listed(
			CatalogConnectors.SOURCES.filter(Source => Source.SEARCHES).map(Source => Source.LABEL),
		),
	};

	const shell = navData();
	for (const file of fs
		.readdirSync(pages)
		.filter(f => f.endsWith('.liquid'))
		.sort()) {
		const page = file.replace(/\.liquid$/, '.html');
		// The layout gets the page's file name, to mark its own link in the nav.
		const html = await engine.renderFile(path.join('pages', file), {page, title: '', ...catalogs, ...shell});
		fs.writeFileSync(path.join(site, page), html);
	}

	// The QR code library (Import & export's Set up another device), copied from node_modules as npm installed it, as
	// the browser loads it as it is. TypeScript knows it by src/vendor/qrcode.d.mts, from the package's own types.
	const VENDOR = [['qrcode-generator/dist/qrcode.mjs', 'qrcode.mjs']];
	fs.mkdirSync(path.join(site, 'vendor'), {recursive: true});
	for (const [from, to] of VENDOR) {
		const file = path.join(root, 'node_modules', from);
		if (!fs.existsSync(file)) throw new Error(`${from.split('/')[0]} is not installed: run npm install first`);
		const text = fs.readFileSync(file, 'utf8');
		fs.writeFileSync(
			path.join(site, 'vendor', to),
			`// Copied from node_modules/${from} by make pages (build.mjs).\n${text}`,
		);
	}

	// The stylesheet, and the fonts it names (served with the app, so they are cached for offline use like the rest).
	fs.writeFileSync(path.join(site, STYLESHEET), stylesheet());
	fs.mkdirSync(path.join(site, 'fonts'), {recursive: true});
	for (const font of fs.readdirSync(fonts).filter(f => f.endsWith('.woff2')))
		fs.copyFileSync(path.join(fonts, font), path.join(site, 'fonts', font));

	// What the service worker caches: every file served but itself, what this writes, hidden files, the source maps
	// (DevTools asks for them only while it is open) and the API docs make docs may have put in api/, so a file added
	// to public/ or taken out of it needs nothing more. The version is a
	// hash of them all, so a deploy that changes any of them changes sw-app.js, which tells the browser to fetch the app again.
	const APP_FILE = 'sw-app.js';
	const files = fs
		.readdirSync(site, {recursive: true, encoding: 'utf8'})
		.map(f => f.split(path.sep).join('/'))
		.filter(
			f =>
				![APP_FILE, 'sw.js'].includes(f) &&
				!f.startsWith('api/') &&
				!f.endsWith('.map') &&
				!f.split('/').some(part => part.startsWith('.')) &&
				fs.statSync(path.join(site, f)).isFile(),
		)
		.sort();
	const hash = crypto.createHash('sha256');
	for (const file of files) hash.update(`${file}\0`).update(fs.readFileSync(path.join(site, file)));
	const version = hash.digest('hex').slice(0, 16);
	fs.writeFileSync(
		path.join(site, APP_FILE),
		[
			"// Written by make pages (build.mjs): the app's files, which sw.js caches, and their hash, which it names its cache by.",
			`self.APP_VERSION = '${version}';`,
			`self.APP_FILES = ${JSON.stringify(['./', ...files])};`,
			'',
		].join('\n'),
	);
	// The version in sw.js itself too, as the browser looks for a new version by comparing sw.js, and not every
	// browser compares the scripts it imports (Firefox kept the old version after a deploy).
	const SW = path.join(site, 'sw.js');
	const worker = fs.readFileSync(SW, 'utf8');
	const IMPORT = `importScripts('${APP_FILE}');`;
	if (!worker.includes(IMPORT)) throw new Error(`sw.js no longer says ${IMPORT}`);
	fs.writeFileSync(SW, worker.replace(IMPORT, `importScripts('${APP_FILE}?v=${version}');`));
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) await build();
