// The service worker that makes the catalog installable as an app (on a phone, say) and usable offline.
// The app's files are answered from the cache, without asking the network. sw-app.js, which npm run pages
// writes, lists them (every file in public/) with a hash of them all, so a deploy changes it; the browser checks it at each start,
// and a new version is fetched whole into a cache of its own in the background and shown from the next page
// opened when no other page of the app is open (one version at a time, so a page never mixes an old module with a
// new one). On this computer (npm run serve)
// the network goes first instead, so an edit shows at once. The catalog itself lives in IndexedDB (store.ts), not in files.
// npm run pages adds the version to this address (?v=), so this file changes with every deploy: a browser that
// compares only the worker's own script, not those it imports, sees the new version too, and the old sw-app.js
// in its HTTP cache is never used for it.
importScripts('sw-app.js');

// `self`, as what it is in a service worker (the type checker only knows it as a worker's), with the files and
// version sw-app.js set.
const sw = self as unknown as ServiceWorkerGlobalScope & {APP_VERSION: string; APP_FILES: string[]};

const CACHE_PREFIX = 'audiobook-catalog-';
const CACHE = `${CACHE_PREFIX}${sw.APP_VERSION}`;
const APP = sw.APP_FILES;
// What the app's server answers when it serves the app too (server/worker.ts): its catalog proxy and sync, which
// are never cached (a synced copy kept here would hide the other devices' changes). sw.js is in the app's folder.
const SERVER_PATHS = ['ping', 'sync'].map(route => new URL(route, location.href).pathname);
const PROXY_PATH = new URL('proxy/', location.href).pathname;

// Served from this computer (npm run serve), where the files change without a deploy.
const LOCAL = ['localhost', '127.0.0.1', '[::1]'].includes(location.hostname);

sw.addEventListener('install', e => {
	e.waitUntil(
		caches
			.open(CACHE)
			// Past the browser's own cache, which may still hold the version before.
			.then(c =>
				Promise.all(
					APP.map(file => {
						const req = new Request(file, {cache: 'reload'});
						return fetch(req).then(res => {
							// all or nothing, as addAll would: a version missing a file is never used
							if (!res.ok) throw new Error(`${file}: ${res.status}`);
							return unredirected(res).then(plain => c.put(req, plain));
						});
					}),
				),
			),
		// No skipWaiting here: the new version waits until no page of the old one is open, as an open page that
		// imports a module later (import()) would otherwise get the new version's beside its own old ones. Moving
		// from page to page never closes the last one, though, so the old version hands over on a page's navigation
		// when that page is the only one (navigate, below), by this message.
	);
});

sw.addEventListener('activate', e => {
	e.waitUntil(
		caches
			.keys()
			// Only this app's older caches: the origin may be shared (riccetn.github.io serves every project of
			// the account), and another app's caches are its own.
			.then(keys =>
				Promise.all(keys.filter(k => k.startsWith(CACHE_PREFIX) && k !== CACHE).map(k => caches.delete(k))),
			),
	);
});

/**
 * Whether a request may be answered from the cache: the app's own files. Only public/ is served, so the
 * old data/ files beside it are out of reach anyway; requests to Hardcover, and to the app's server, go
 * straight to the network.
 */
function cacheable(req: Request): boolean {
	const url = new URL(req.url);
	if (req.method !== 'GET' || url.origin !== location.origin) return false;
	return !SERVER_PATHS.includes(url.pathname) && !url.pathname.startsWith(PROXY_PATH);
}

/**
 * A response as a page may be given it. One the network reached through a redirect (a host that drops `.html` from
 * addresses, as Cloudflare's assets did) can't answer a page's navigation: Chrome refuses it ("a redirected response
 * was used for a request whose redirect mode is not follow"), so it is copied into a response of its own.
 */
function unredirected(res: Response): Promise<Response> {
	if (!res.redirected) return Promise.resolve(res);
	return res
		.blob()
		.then(body => new Response(body, {status: res.status, statusText: res.statusText, headers: res.headers}));
}

/**
 * Fetches a request and keeps a copy in the cache when it was answered.
 */
function fetchAndKeep(req: Request): Promise<Response> {
	return fetch(req)
		.then(unredirected)
		.then(res => {
			if (res.ok) {
				const copy = res.clone();
				caches.open(CACHE).then(c => c.put(req, copy));
			}
			return res;
		});
}

/**
 * The cached copy of a request (the app's files are cached without their query), if any.
 */
function cached(req: Request): Promise<Response | undefined> {
	return caches.open(CACHE).then(c => c.match(req, {ignoreSearch: true}));
}

sw.addEventListener('message', e => {
	if (e.data === 'skipWaiting') sw.skipWaiting();
});

/**
 * Answers a request for one of the app's files: from the cache, or on this computer from the network first.
 */
function answer(req: Request): Promise<Response> {
	return LOCAL
		? fetchAndKeep(req).catch(() => cached(req).then(hit => hit || Response.error()))
		: cached(req).then(hit => hit || fetchAndKeep(req));
}

/**
 * Answers a page's navigation. With a new version waiting and no other page of the app open (the page navigating
 * away is the one counted; one opened past this worker, with Ctrl+F5, isn't), the new version takes over and the
 * answer is an empty page that loads the address again, from it. Otherwise the new version would wait for every
 * page to close, which following links from page to page never does.
 */
async function navigate(req: Request): Promise<Response> {
	const waiting = sw.registration.waiting;
	if (waiting) {
		const open = await sw.clients.matchAll({type: 'window'});
		if (open.length <= 1) {
			waiting.postMessage('skipWaiting');
			return new Response('', {headers: {Refresh: '0'}});
		}
	}
	return answer(req);
}

sw.addEventListener('fetch', e => {
	const req = e.request;
	if (!cacheable(req)) return;
	e.respondWith(req.mode === 'navigate' ? navigate(req) : answer(req));
});
