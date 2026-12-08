// Your shelves on the other catalogs as you listen: when you start a book on its page or on Home, it goes on the
// shelf of the books you listen to now there, and when you finish it (Finished today, + Listened today) on your
// Read shelf. listening.ts loads this with import() once a change is past its Undo, so the pages that show books
// load no connector until then. Only the catalogs that can (ShelfSync.UPDATES_LISTENING), with your key saved
// (and your server, for one asked through its proxy), and not turned off on Import & sync, are asked.
import {Text} from './modules/text.js';
import {CatalogConnectors} from './modules/catalog-connectors.js';
import {catalogClient, savedKey, savedServer, savedUsername, shelfUpdatesOn} from './connections.js';
import {showIoStatus, spell} from './dom.js';
import type {Book} from './modules/book.js';
import type {Phrase} from './modules/text.js';
import type {ListeningChange, ShelfSync} from './modules/shelf-sync.js';
import type {ClientClass} from './modules/catalog-client.js';

/** The shelf syncs that would be told of a change now, as this browser is set up. */
export function listeningSyncs() {
	return CatalogConnectors.SYNCS.filter(Sync => {
		const Client = Sync.CLIENT;
		return (
			Sync.UPDATES_LISTENING &&
			Boolean(savedKey(Client)) &&
			(!Client.USERNAME_STORAGE || Boolean(savedUsername(Client))) &&
			(!Client.VIA_PROXY || savedServer() !== null) &&
			shelfUpdatesOn(Client)
		);
	});
}

/**
 * Put `change` of `book` on your shelves on each catalog that takes it, and return what was done or what went wrong.
 */
export async function shelfUpdateStatus(book: Book, change: ListeningChange) {
	const syncs = listeningSyncs();
	if (!syncs.length) return;
	// each catalog's answer, in the order of the syncs, whichever answers first
	const answers: ({done: Phrase | null} | {failed: Phrase})[] = await Promise.all(
		syncs.map(async Sync => {
			const Client: ClientClass = Sync.CLIENT;
			const sync = new (Sync as new (client: unknown) => ShelfSync)(catalogClient(Client));
			try {
				return {done: await sync.updateListening(book, change)};
			} catch (exc) {
				return {failed: Text.phrase('{catalog}: {error}', {catalog: sync.label, error: Text.errorPhrase(exc)})};
			}
		}),
	);
	const done = answers.flatMap(a => ('done' in a && a.done ? [a.done] : []));
	const failed = answers.flatMap(a => ('failed' in a ? [a.failed] : []));
	if (failed.length)
		return {
			message: spell("{title}: your shelves weren't updated ({problems})", {
				title: book.title,
				problems: Text.joinPhrases(failed),
			}),
			error: true,
		};
	if (done.length)
		return {
			message: spell('{title}: {done}.', {title: book.title, done: Text.joinPhrases(done, ', ')}),
			error: false,
		};
}

/** Send a listening change and show its status on Home or the book page. */
export async function updateShelves(book: Book, change: ListeningChange): Promise<void> {
	const status = await shelfUpdateStatus(book, change);
	if (status) showIoStatus(status.message, status.error);
}
