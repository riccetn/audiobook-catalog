// Devices share an encrypted catalog on the server. IndexedDB keeps both the usable catalog and the last
// shared copy, so edits made offline can be merged when the server is reachable again.
import {Catalog} from './modules/catalog.js';
import {CatalogRecords} from './modules/catalog-records.js';
import type {RecordSet} from './modules/catalog-records.js';
import {Backup} from './modules/backup.js';
import {CatalogSync} from './modules/catalog-sync.js';
import type {SyncPrefer} from './modules/catalog-sync.js';
import type {BackupJSON} from './modules/backup.js';
import {syncedCopies, refreshStoredCatalog, whenCatalogSaved, whenSaved, wholeCatalog} from './store.js';
import {CatalogConflict} from './modules/catalog-database.js';
import type {SyncBase} from './modules/catalog-database.js';
import {spell} from './dom.js';
import {fetchFromServer, savedServer} from './connections.js';
import type {ServerSettings} from './connections.js';

const SYNC_STORAGE_KEY = 'audiobook-catalog-sync-passphrase';

/** @returns the sync passphrase saved in this browser, or '' */
export function savedPassphrase(): string {
	try {
		return localStorage.getItem(SYNC_STORAGE_KEY) || '';
	} catch {
		return '';
	}
}

/**
 * Save the sync passphrase in this browser, or remove the saved one. Throws when the browser keeps nothing.
 * @param passphrase the passphrase to save; '' removes it
 */
export function savePassphrase(passphrase: string): void {
	if (passphrase) localStorage.setItem(SYNC_STORAGE_KEY, passphrase);
	else localStorage.removeItem(SYNC_STORAGE_KEY);
	requestAutoSync();
}

/** @returns when this browser last synced, and the copy's revision then */
export async function lastSync(): Promise<{revision: number; at: string} | null> {
	try {
		const base = await syncedCopies().syncBase();
		return base && (!base.server || base.server === savedServer()?.url)
			? {revision: base.revision, at: base.at}
			: null;
	} catch {
		return null;
	}
}

/**
 * What a sync did: how many records it took in from the other devices, whether it sent a new copy, and the
 * entries both this browser and another device changed (then nothing was done, unless told which to keep).
 */
export type SyncOutcome = {taken: number; sent: boolean; conflicts: string[]};

type ServerCopy = {revision: number; data?: string | null; savedAt?: string | null};

async function syncAnswer(res: Response): Promise<ServerCopy> {
	if (res.status === 401) throw new Error(spell('your server refused the key'));
	if (res.status === 501) throw new Error(spell('sync is not set up on your server (see Your server in the docs)'));
	if (res.status === 404) throw new Error(spell('your server is from before sync: deploy it again'));
	if (res.status === 413) throw new Error(spell('the catalog is too big to sync'));
	if (!res.ok) throw new Error(spell('your server answered {status}', {status: res.status}));
	return (await res.json()) as ServerCopy;
}

type SyncSettings = ServerSettings & {passphrase: string};
type CheckedCopy = {settings: SyncSettings; local: number | null; revision: number; savedAt: string};
let checked: CheckedCopy | null = null;
let queued: Promise<unknown> = Promise.resolve();

function sameSettings(a: SyncSettings, b: SyncSettings | null): boolean {
	return a.url === b?.url && a.key === b.key && a.passphrase === b.passphrase;
}

function settingsNow(): SyncSettings | null {
	const server = savedServer();
	const passphrase = savedPassphrase();
	return server && passphrase ? {...server, passphrase} : null;
}

/** Sync the stored catalog, serializing manual and automatic syncs in this browser. */
export function syncCatalog(prefer?: SyncPrefer): Promise<SyncOutcome> {
	const run = queued.then(async () => {
		const settings = settingsNow();
		if (!savedPassphrase()) throw new Error(spell('save a sync passphrase first'));
		if (!settings) throw new Error(spell('save your server on the Import & sync page'));
		if (prefer !== 'automatic') await wholeCatalog();
		await whenSaved();
		const sync = () => syncStoredCatalog(settings, prefer);
		try {
			return await (navigator.locks ? navigator.locks.request('audiobook-catalog-sync', sync) : sync());
		} finally {
			await refreshStoredCatalog();
		}
	});
	queued = run.catch(() => {});
	return run;
}

// An incremental save writes new names before it removes unused entries. Rebuild when a unique
// name is moving to a different id, even if the final catalog has no duplicate names.
function reusesName(current: RecordSet, next: RecordSet): boolean {
	const reuses = <T extends {id: string}>(before: T[], after: T[], nameOf: (record: T) => string) => {
		const owners = new Map(before.map(record => [nameOf(record), record.id]));
		return after.some(record => {
			const owner = owners.get(nameOf(record));
			return owner !== undefined && owner !== record.id;
		});
	};
	return (
		reuses(current.series, next.series, record => record.name) ||
		reuses(current.contributors, next.contributors, record => record.kind + ' ' + record.name) ||
		reuses(current.places, next.places, record => record.name)
	);
}

async function syncStoredCatalog(settings: SyncSettings, prefer?: SyncPrefer): Promise<SyncOutcome> {
	const db = syncedCopies();
	const checkSettings = () => {
		if (!sameSettings(settings, settingsNow())) throw new Error(spell('sync settings changed'));
	};
	const ask = (path: string, body?: string) =>
		fetchFromServer(path, settings, {body, signal: AbortSignal.timeout(15_000)});
	let original: BackupJSON | undefined;
	for (let tries = 0; tries < 3; tries++) {
		checkSettings();
		const local = await db.revision();
		const query =
			prefer === 'automatic' && checked && checked.local === local && sameSettings(settings, checked.settings)
				? '?' + new URLSearchParams({revision: String(checked.revision), savedAt: checked.savedAt})
				: '';
		const response = await ask('sync' + query);
		if (response.status === 204 && query && (await db.revision()) === local)
			return {taken: 0, sent: false, conflicts: []};
		// If another tab saved while the lightweight request was in flight, read the full copy next.
		if (response.status === 204 && query) continue;
		const got = await syncAnswer(response);
		const opened = got.data ? await CatalogSync.open(got.data, settings.passphrase) : null;
		if (prefer === 'replace' && !opened) throw new Error(spell('your server has no synced catalog to use here'));
		const base = await db.syncBase();
		// The merge reads and converts supported older backups, including the last shared copy from before an upgrade.
		const known =
			base &&
			base.backup.version >= Backup.OLDEST_VERSION &&
			base.backup.version <= Backup.VERSION &&
			(!base.server || base.server === settings.url) &&
			opened &&
			opened.copy === base.copy &&
			got.revision >= base.revision
				? base.backup
				: null;
		const stored = await db.load();
		const revision = stored?.revision ?? null;
		const current = stored?.records ?? CatalogSync.noRecords();
		const mine = Backup.write(CatalogRecords.toCatalog(current));
		const result = CatalogSync.combine(known, mine, opened?.backup ?? null, prefer);
		if (result.conflicts.length && !prefer) return {taken: 0, sent: false, conflicts: result.conflicts};
		const merged = result.taken ? CatalogRecords.toCatalog(result.records) : null;
		const now = merged ? Backup.write(merged) : mine;
		const taken = original
			? CatalogRecords.changes(CatalogRecords.snapshot(Backup.records(original)), Backup.records(now)).count
			: result.taken;
		const syncBase = (revision: number, copy: string, backup: BackupJSON): SyncBase => ({
			revision,
			copy,
			backup,
			at: new Date().toISOString(),
			server: settings.url,
		});
		const pulled = opened && syncBase(got.revision, opened.copy, opened.backup);
		let kept = revision;
		checkSettings();
		if (merged) {
			const next = CatalogRecords.fromCatalog(merged);
			const replace = prefer === 'replace' || reusesName(current, next);
			const changes = CatalogRecords.changes(replace ? new Map() : CatalogRecords.snapshot(current), next);
			try {
				kept = (await db.save(changes, revision, replace, pulled ?? undefined)).revision;
			} catch (e) {
				if (e instanceof CatalogConflict) continue;
				throw e;
			}
		} else if (pulled && (!known || base?.revision !== got.revision)) await db.keepSyncBase(pulled);

		// The catalog and the base it was merged with are committed together, even if a push loses a race.
		const copy = opened?.copy || Catalog.newId();
		let serverCopy = got;
		const sent = Boolean(result.sent || (!opened && prefer !== 'automatic'));
		if (sent) {
			const key = opened?.key ?? (await CatalogSync.keyFor(settings.passphrase));
			const body = JSON.stringify({revision: got.revision, data: await CatalogSync.seal(now, key, copy)});
			checkSettings();
			const res = await ask('sync', body);
			if (res.status === 409) {
				original ??= mine;
				continue;
			}
			serverCopy = await syncAnswer(res);
			await db.keepSyncBase(syncBase(serverCopy.revision, copy, now));
		}
		checked = serverCopy.savedAt
			? {settings, local: kept, revision: serverCopy.revision, savedAt: serverCopy.savedAt}
			: null;
		return {taken, sent, conflicts: result.conflicts};
	}
	throw new Error(spell('another tab or device kept syncing meanwhile; try again'));
}

const POLL_MS = 15_000;
const SAVE_DELAY_MS = 250;
let timer: ReturnType<typeof setTimeout> | undefined;
let started = false;
let syncing = false;
let rerun = false;
let report: ((outcome?: SyncOutcome, error?: unknown) => void) | undefined;

/** Report background sync on the optional settings page. */
export function onAutoSync(status: typeof report): void {
	report = status;
}

function schedule(delay: number): void {
	clearTimeout(timer);
	if (!settingsNow() || navigator.onLine === false) return;
	timer = setTimeout(runAutoSync, delay);
}

export function requestAutoSync(): void {
	if (!started) return;
	if (syncing) rerun = true;
	else schedule(SAVE_DELAY_MS);
}

async function runAutoSync(): Promise<void> {
	if (!settingsNow() || navigator.onLine === false) return;
	syncing = true;
	try {
		const outcome = await syncCatalog('automatic');
		report?.(outcome);
	} catch (err) {
		report?.(undefined, err);
	} finally {
		syncing = false;
		schedule(rerun ? SAVE_DELAY_MS : POLL_MS);
		rerun = false;
	}
}

/** Set up automatic sync for an open catalog page. */
export function startAutoSync(): void {
	if (started) return;
	started = true;
	whenCatalogSaved(requestAutoSync);
	for (const event of ['online', 'focus', 'pageshow', 'storage']) addEventListener(event, requestAutoSync);
	schedule(0);
}
