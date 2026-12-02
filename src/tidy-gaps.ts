// Tidy up's Gaps (tidy.ts): how complete the catalog is. For books, editions, series, people and places, the share of
// each that has each value (CatalogStats.sections) as a bar, filled that far, which opens to the ones without it,
// linked to where it is filled in: the Edit page of a book (an edition's too) or a series, the page of a person or a
// place, which has its form. And how many have an id in each external catalog (CatalogStats.byCatalog). Every count
// goes through the whole catalog, which Tidy up holds; this changes nothing.
import {CatalogStats} from './modules/catalog-stats.js';
import {CATALOG, editPageHref, creditPageHref, placePageHref} from './store.js';
import {spell, byId, buildElement, fillElement} from './dom.js';
import type {StatKind, StatSection, StatRow, CatalogCount} from './modules/catalog-stats.js';

// How many entries a line lists when opened; the rest are counted.
export const LISTED = 100;

/**
 * Where an entry is filled in: a book's (or its edition's) and a series' Edit page, else the page of the person or
 * place, whose Edit opens its form.
 */
function entryHref(kind: StatKind, id: string): string {
	if (kind === 'books' || kind === 'editions') return editPageHref(id, 'book');
	if (kind === 'series') return editPageHref(id, 'series');
	if (kind === 'places') return placePageHref(id);
	return creditPageHref(kind, id);
}

/**
 * A share as a whole percent, never 0% or 100% unless it is.
 */
export function percent(n: number, total: number): string {
	if (!total) return '';
	const p = Math.round((100 * n) / total);
	return `${n && !p ? '<1' : n < total && p === 100 ? '>99' : p}%`;
}

/**
 * A bar of how many have a value: its label, the bar filled that far, and the share.
 */
function bar(label: string, filled: number, total: number): HTMLElement[] {
	return [
		buildElement('span', {class: 'gapLabel'}, spell(label)),
		buildElement(
			'span',
			{class: 'gapTrack', 'aria-hidden': 'true'},
			buildElement('i', {style: `width: ${total ? (100 * filled) / total : 0}%`}),
		),
		buildElement('span', {class: 'gapShare'}, percent(filled, total)),
	];
}

/**
 * One line of a section: how many have the value, as a bar, and (when some lack it) the list of those, to open.
 */
function gapRow(section: StatSection, row: StatRow): HTMLElement {
	const n = row.missing.length;
	const head = bar(row.label, section.total - n, section.total);
	if (!n) return buildElement('div', {class: 'gapRow gapDone'}, ...head);
	const shown = row.missing.slice(0, LISTED);
	return buildElement(
		'details',
		{class: 'gapRow', id: `stat-${section.kind}-${row.key}`},
		buildElement('summary', {}, ...head),
		buildElement(
			'p',
			{class: 'gapWithout'},
			spell('{count} of {total} without it:', {count: n, total: section.total}),
		),
		buildElement(
			'ul',
			{class: 'gapList'},
			...shown.map(x => buildElement('li', {}, buildElement('a', {href: entryHref(section.kind, x.id)}, x.name))),
			...(n > shown.length
				? [buildElement('li', {class: 'gapMore'}, spell('and {count} more', {count: n - shown.length}))]
				: []),
		),
	);
}

/**
 * The table of how many of each kind have an id in each catalog; catalogs nothing has an id in are left out. It
 * scrolls in its own box when the window is narrower.
 */
function catalogTable(counts: CatalogCount[], sections: StatSection[]): HTMLElement {
	const used = counts.filter(c => Object.values(c.counts).some(n => n > 0));
	if (!used.length) return buildElement('p', {class: 'hint'}, spell('Nothing has an id in an external catalog yet.'));
	return buildElement(
		'div',
		{class: 'statTableWrap', tabindex: '0', role: 'region', 'aria-label': spell('In external catalogs')},
		buildElement(
			'table',
			{class: 'statTable', id: 'statCatalogs'},
			buildElement(
				'thead',
				{},
				buildElement(
					'tr',
					{},
					buildElement('th', {}, spell('Catalog')),
					...sections.map(s => buildElement('th', {}, spell(s.label))),
				),
			),
			buildElement(
				'tbody',
				{},
				...used.map(c =>
					buildElement(
						'tr',
						{},
						buildElement('th', {}, c.group.name),
						...sections.map(s =>
							buildElement(
								'td',
								{title: percent(c.counts[s.kind], s.total)},
								c.counts[s.kind] ? String(c.counts[s.kind]) : '',
							),
						),
					),
				),
			),
		),
	);
}

/** Draw the Gaps: a group of bars per kind, then the table of the external catalogs. */
export function drawGaps() {
	const stats = new CatalogStats(CATALOG);
	const sections = stats.sections();
	if (!sections[0].total) {
		fillElement(byId('statsBody'), buildElement('p', {class: 'hint'}, spell('The catalog is empty.')));
		return;
	}
	fillElement(
		byId('statsBody'),
		buildElement(
			'div',
			{class: 'gapKinds'},
			...sections.map(s =>
				buildElement(
					'section',
					{class: 'gapKind', id: `stats-${s.kind}`},
					buildElement(
						'h3',
						{class: 'gapHead'},
						spell(s.label),
						' ',
						buildElement('span', {class: 'gapTotal'}, String(s.total)),
					),
					...(s.total
						? s.rows.map(row => gapRow(s, row))
						: [buildElement('p', {class: 'hint'}, spell('None yet.'))]),
				),
			),
		),
		buildElement(
			'section',
			{class: 'gapKind', id: 'stats-catalogs'},
			buildElement('h3', {class: 'gapHead'}, spell('In external catalogs')),
			buildElement(
				'p',
				{class: 'hint'},
				spell(
					'How many have an id in each catalog. A book counts its editions’ ids too, and the sites of one catalog count as one.',
				),
			),
			catalogTable(stats.byCatalog(), sections),
		),
	);
}
