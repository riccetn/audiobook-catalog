// Every external catalog the app reads or writes, by what it does: the export files it imports, the files it
// writes for another catalog's import, the catalogs whose shelves it compares and sends to, and the catalogs
// the Edit page looks books up in. The pages and CatalogLookup go through these lists and the base classes
// alone (FileImporter, FileExporter, ShelfSync, BookSource, CatalogClient), so a catalog is added by writing its
// classes and listing them here, and its ids, and what they can do, in ExternalCatalog; nothing else names a catalog.
import {AudibleImporter} from './audible-importer.js';
import {GoodreadsImporter} from './goodreads-importer.js';
import {GoodreadsExporter} from './goodreads-exporter.js';
import {HardcoverSync} from './hardcover-sync.js';
import {AudiobookdbSync} from './audiobookdb-sync.js';
import {AudibleSync} from './audible-sync.js';
import {AudibleSource} from './audible-source.js';
import {AudiobookdbSource} from './audiobookdb-source.js';
import {HardcoverSource} from './hardcover-source.js';
import {OpenLibrarySource} from './open-library-source.js';
import {WikidataSource} from './wikidata-source.js';
import type {ClientClass} from './catalog-client.js';

/**
 * A catalog's card on Import & sync, as templates/pages/import.liquid writes it: its actions, and the notes behind its
 * _How this works_, which are the page's HTML.
 */
export interface CatalogPanel {
	/** the card's prefix: its ids are `<catalog>Panel`, `<catalog>ImportBtn`, ... */
	catalog: string;
	label: string;
	/** how it is reached ('CSV file', 'Online', 'Through the proxy') */
	via: string;
	/** the card's one line on what it does, under its name, until the page says the state of your key or server */
	summary: string;
	/** the Import row: the sites to pick from (none for a catalog with one), the button's title, the row's note */
	importer: {sites: readonly string[]; title: string; note: string} | null;
	/** the Export row: what kind of file it downloads ('CSV'), the button's title, the row's note */
	exporter: {format: string; title: string; note: string} | null;
	/** the Compare row of a catalog whose shelves are compared for every book */
	compare: {note: string} | null;
	/** a note below the rows (a catalog compared only on the Edit page) */
	note: string;
	/** whether it puts what you start and finish listening to on your shelves there (its switch, shown with your key saved) */
	listening: boolean;
	/** the row of your key: what the catalog calls it ('API token') and the buttons' word for it ('token') */
	key: {name: string; word: string; username: boolean} | null;
}

/** The external catalogs, by what the app does with them. */
export class CatalogConnectors {
	/** The export files that are imported, as their panels show them on Import & sync. */
	static IMPORTERS = [AudibleImporter, GoodreadsImporter];
	/** The files written for another catalog's import. */
	static EXPORTERS = [GoodreadsExporter];
	/**
	 * The catalogs whose shelves are compared with the catalog, and sent to; and Audible, whose series are
	 * compared (it has no shelves of yours, so nothing is sent).
	 */
	static SYNCS = [HardcoverSync, AudiobookdbSync, AudibleSync];
	/**
	 * The client classes of those catalogs that take your key, which Import & sync saves.
	 */
	static CLIENTS: ClientClass[] = CatalogConnectors.SYNCS.map(sync => sync.CLIENT).filter(
		Client => Client.KEY_STORAGE,
	);
	/**
	 * The catalogs the Edit page looks books up in, in the order they are asked: the store's own catalog first
	 * for an ASIN (Audible, then AudiobookDB, then Hardcover only when neither has it), Hardcover before Open
	 * Library for an ISBN, as it knows audiobooks best.
	 */
	static SOURCES = [AudibleSource, AudiobookdbSource, HardcoverSource, OpenLibrarySource, WikidataSource];

	/**
	 * The client class of a catalog, by its CATALOG (its group's key in ExternalCatalog: 'hardcover'); null when
	 * the app asks it nothing.
	 */
	static client(catalog: string): ClientClass | null {
		const clients: ClientClass[] = [
			...CatalogConnectors.SYNCS.map(sync => sync.CLIENT),
			...CatalogConnectors.SOURCES.map(source => source.CLIENT),
		];
		return clients.find(Client => Client.CATALOG && Client.CATALOG === catalog) || null;
	}

	/**
	 * The catalogs with a card on Import & sync, each once, in the order they are listed above, with what its
	 * card holds: its importer, exporter and shelf sync (null for none). npm run pages writes the cards from this.
	 */
	static panels(): CatalogPanel[] {
		const keys = [
			...CatalogConnectors.IMPORTERS.map(x => x.CATALOG),
			...CatalogConnectors.EXPORTERS.map(x => x.CATALOG),
			...CatalogConnectors.SYNCS.map(x => x.CLIENT.CATALOG),
		];
		return [...new Set(keys)].map(catalog => {
			const Importer = CatalogConnectors.IMPORTERS.find(x => x.CATALOG === catalog) || null,
				Exporter = CatalogConnectors.EXPORTERS.find(x => x.CATALOG === catalog) || null,
				Sync = CatalogConnectors.SYNCS.find(x => x.CLIENT.CATALOG === catalog) || null;
			const Client = Sync ? Sync.CLIENT : null;
			return {
				catalog,
				label: (Importer || Exporter || Client)?.LABEL || catalog,
				via: (Importer || Exporter)?.VIA || (Client?.VIA_PROXY ? 'Through the proxy' : 'Online'),
				summary: Importer
					? Exporter
						? `Your library export in, a ${Exporter.FORMAT} for its import out`
						: `Your library export, as a ${Importer.VIA}`
					: Exporter
						? `A ${Exporter.FORMAT} for its import`
						: Sync && Sync.EVERY_BOOK
							? 'Your shelves there, beside this catalog'
							: "Compared on a series' Edit page",
				importer: Importer && {sites: Importer.SITES, title: Importer.PANEL_TITLE, note: Importer.PANEL_NOTE},
				exporter: Exporter && {
					format: Exporter.FORMAT,
					title: Exporter.PANEL_TITLE,
					note: Exporter.PANEL_NOTE,
				},
				compare: Sync && Sync.EVERY_BOOK ? {note: Sync.PANEL_NOTE} : null,
				note: Sync && !Sync.EVERY_BOOK ? Sync.PANEL_NOTE : '',
				listening: Boolean(Sync && Sync.UPDATES_LISTENING),
				key:
					Client && Client.KEY_STORAGE
						? {name: Client.KEY_NAME, word: Client.KEY_WORD, username: Boolean(Client.USERNAME_STORAGE)}
						: null,
			};
		});
	}
}
