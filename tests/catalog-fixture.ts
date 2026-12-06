import {Book} from '#app/modules/book.js';
import {Catalog} from '#app/modules/catalog.js';
import {Contributor} from '#app/modules/contributor.js';
import {Exclusions} from '#app/modules/exclusions.js';
import {Place} from '#app/modules/place.js';
import {Series} from '#app/modules/series.js';
import type {NamedKind} from '#app/modules/catalog.js';

interface CatalogFixture {
	books: unknown[];
	seriesInfo?: Record<string, unknown>;
	authors?: Record<string, unknown>;
	narrators?: Record<string, unknown>;
	publishers?: Record<string, unknown>;
	places?: Record<string, unknown>;
	excluded?: string[];
	notDuplicates?: string[];
	ids?: Partial<Record<NamedKind, Record<string, string>>>;
}

/** Make a catalog from the name-keyed data used by test fixtures. */
export function catalogFixture(data: CatalogFixture, newId = Catalog.newId): Catalog {
	const info = <T>(entries: Record<string, unknown> | undefined, read: (name: string, value: unknown) => T) =>
		new Map(Object.entries(entries || {}).map(([name, value]) => [name, read(name, value)]));
	const nameIds = Catalog.emptyNameIds();
	for (const kind of Catalog.NAMED_KINDS) nameIds[kind] = new Map(Object.entries(data.ids?.[kind] || {}));
	for (const [kind, entries] of [
		['series', data.seriesInfo],
		['places', data.places],
		['authors', data.authors],
		['narrators', data.narrators],
		['publishers', data.publishers],
	] as const) {
		for (const name of Object.keys(entries || {})) if (!nameIds[kind].has(name)) nameIds[kind].set(name, newId());
	}
	return new Catalog({
		books: data.books.map(Book.fromJSON),
		series: info(data.seriesInfo, Series.fromJSON),
		authors: info(data.authors, Contributor.fromJSON),
		narrators: info(data.narrators, Contributor.fromJSON),
		publishers: info(data.publishers, Contributor.fromJSON),
		places: info(data.places, Place.fromJSON),
		exclusions: Exclusions.parse((data.excluded || []).join('\n')),
		notDuplicates: data.notDuplicates,
		nameIds,
	});
}
