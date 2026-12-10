// Tidy up's Check, Box sets and Excluded (tidy.ts). Check lists the catalog's errors and what needs a look
// (Validator.check), run when the page opens and again with its button. Box sets moves shared editions to their
// collection (Merger.boxSets), with a preview before any changes are made.
// Excluded lists what imports never add again, each with Remove, which lets imports add it again.
import {Merger} from './modules/merger.js';
import {Validator} from './modules/validator.js';
import {Comparison} from './modules/comparison.js';
import {CATALOG, persist} from './store.js';
import {showIoStatus, byId, spell, plural, buildElement, fillElement} from './dom.js';
import {openSheet, closeSheet, whenSheetCloses} from './compare-sheet.js';
import type {Child} from './dom.js';

/** What the page does once the catalog changed here: draw everything it shows again. */
let CHANGED: () => void = () => {};

/**
 * Start the sections: their buttons, and what to do once the catalog changed here (`changed`, which draws the
 * page again).
 */
export function startChecks(changed: () => void) {
	CHANGED = changed;
	// checked again with the rest of the page, so the summary says what it found
	byId('checkBtn').addEventListener('click', () => {
		CHANGED();
		showIoStatus(spell('Checked again.'));
	});
	byId('boxSetsBtn').addEventListener('click', previewBoxSets);
	byId('exclusionsBtn').addEventListener('click', () => showExclusions(!exclusionsShown()));
	byId('importConfirm').addEventListener('click', applyBoxSets);
	whenSheetCloses(() => {
		PENDING_BOX_SETS = false;
	});
}

/** A paragraph: `text` as given, spelled by the caller (see spell). */
const para = (text: string, className?: string): HTMLParagraphElement => buildElement('p', {class: className}, text);

/**
 * A list of messages, at most `limit` of them, saying how many more there are; nothing when there are none.
 */
function messageList(items: string[], limit: number = Infinity): HTMLUListElement | null {
	if (!items.length) return null;
	return buildElement(
		'ul',
		{},
		items.slice(0, limit).map(m => buildElement('li', {}, m)),
		items.length > limit && buildElement('li', {}, spell('…and {count} more', {count: items.length - limit})),
	);
}

// ------------------------------------------------------------------ Check
/** What Check found, as the summary's line says it: how many errors and warnings. */
export let CHECKED: {errors: number; warnings: number} = {errors: 0, warnings: 0};

/** Check the catalog, and list what it found in the Check section, the errors first. */
export function drawCheck() {
	const {errors, warnings} = Validator.check(CATALOG, {contributors: true});
	CHECKED = {errors: errors.length, warnings: warnings.length};
	const out: Child[] = [
		para(
			spell(
				'{books} books; {series} series, {totals} with a released total; {authors}, {narrators}, {publishers}, {described} with a bio or links.',
				{
					books: CATALOG.books.length,
					series: CATALOG.nameIds.series.size,
					totals: [...CATALOG.series.values()].filter(info => info.total !== undefined).length,
					authors: plural(CATALOG.nameIds.authors.size, 'author'),
					narrators: plural(CATALOG.nameIds.narrators.size, 'narrator'),
					publishers: plural(CATALOG.nameIds.publishers.size, 'publisher'),
					described: CATALOG.authors.size + CATALOG.narrators.size + CATALOG.publishers.size,
				},
			),
			'checkCounts',
		),
	];
	if (errors.length)
		out.push(
			buildElement(
				'section',
				{class: 'checkGroup errors'},
				buildElement('h3', {}, spell('Errors ({count})', {count: errors.length})),
				messageList(
					errors.map(e => spell(e)),
					100,
				),
			),
		);
	if (warnings.length)
		out.push(
			buildElement(
				'section',
				{class: 'checkGroup warnings'},
				buildElement('h3', {}, spell('Needs a look ({count})', {count: warnings.length})),
				messageList(
					warnings.map(w => spell(w)),
					100,
				),
			),
		);
	if (!errors.length && !warnings.length) out.push(para(spell('No problems found.'), 'checkClean'));
	fillElement(byId('checkBody'), out);
}

// ------------------------------------------------------------------ Box sets
/** Whether the preview of box sets is open, so its Apply applies it. */
let PENDING_BOX_SETS = false;

/** Repair box sets in a copy of the catalog. */
export function boxSetsIntoCopy() {
	const copy = CATALOG.clone();
	const report = Merger.boxSets(copy.books, copy.exclusions);
	const errors = Validator.bookErrors(copy);
	return {copy, report, errors};
}

/** Show what the repair will add and remove before applying it. */
export function previewBoxSets() {
	const {report, errors} = boxSetsIntoCopy();
	const out: Child[] = [];
	if (report.excluded.length)
		out.push(para(spell('Skipped (excluded from imports): {count}', {count: report.excluded.length})));
	if (report.added.length)
		out.push(
			para(spell('New books: {count}', {count: report.added.length})),
			messageList(report.added.map(Comparison.bookLine)),
		);
	if (report.removed.length)
		out.push(
			para(spell('Collection editions to remove from individual books: {count}', {count: report.removed.length})),
			messageList(
				report.removed.map(({book, edition, collection}) =>
					spell('{book} · {edition} stays on {collection}', {
						book: Comparison.bookLine(book),
						edition: edition.title || edition.idAndIsbnKeys().join(', ') || collection.title,
						collection: collection.title,
					}),
				),
			),
		);
	if (errors.length) {
		out.push(
			para(spell('Validation failed, nothing will be changed:'), 'warn'),
			messageList(
				errors.map(e => spell(e)),
				10,
			),
		);
	} else if (!report.added.length && !report.removed.length) {
		out.push(para(spell('No box set repairs needed.')));
	}
	PENDING_BOX_SETS = !errors.length && !!(report.added.length || report.removed.length);
	openSheet(spell('Box sets'), out, PENDING_BOX_SETS ? spell('Apply changes') : '');
}

/** Apply the box set repair against the current catalog. */
function applyBoxSets() {
	if (!PENDING_BOX_SETS) return;
	PENDING_BOX_SETS = false;
	closeSheet();
	// applied again, in case books were edited while the preview was open
	const {copy, report, errors} = boxSetsIntoCopy();
	if (errors.length) {
		showIoStatus(spell('The catalog changed and the box sets no longer validate; nothing was changed.'), true);
		return;
	}
	if (!report.added.length && !report.removed.length) return;
	CATALOG.books = copy.books;
	persist();
	CHANGED();
	const changes = [];
	if (report.added.length) changes.push(spell('Added {books}.', {books: plural(report.added.length, 'book')}));
	if (report.removed.length)
		changes.push(
			spell('Removed {editions} from individual books.', {
				editions: plural(report.removed.length, 'collection edition'),
			}),
		);
	showIoStatus(changes.join(' '));
}

// ------------------------------------------------------------------ Excluded
/** Whether the exclusions list is open (its button says so). */
export const exclusionsShown = (): boolean => byId('exclusionsBtn').getAttribute('aria-expanded') === 'true';

/**
 * Show the exclusions list (`open`), each entry with a Remove button that lets imports add it again, or hide it.
 */
export function showExclusions(open: boolean = true) {
	const list = byId('exclusionsList');
	const button = byId('exclusionsBtn');
	list.hidden = !open;
	button.textContent = spell(open ? 'Hide' : 'Show');
	button.setAttribute('aria-expanded', String(open));
	if (!open) {
		fillElement(list);
		return;
	}
	const entries = CATALOG.exclusions.entries;
	fillElement(
		list,
		entries.length
			? buildElement(
					'ul',
					{class: 'exclusionsList'},
					...entries.map(entry =>
						buildElement(
							'li',
							{},
							buildElement('span', {}, entry),
							' ',
							buildElement(
								'button',
								{
									type: 'button',
									class: 'removeExclusion',
									'data-entry': entry,
									onclick: () => removeExclusion(entry),
								},
								spell('Remove'),
							),
						),
					),
				)
			: buildElement('p', {class: 'hint'}, spell('Imports skip nothing: no book or edition is excluded.')),
	);
}

/** Take `entry` off the exclusions list, with an Undo that puts it back. */
function removeExclusion(entry: string) {
	if (!CATALOG.removeExclusion(entry)) return;
	persist();
	CHANGED();
	showIoStatus(spell('Imports may add {entry} again.', {entry}), false, () => {
		CATALOG.addExclusions([entry]);
		persist();
		CHANGED();
	});
}
