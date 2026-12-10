// Tidy up (tidy.html): everything that fixes the catalog, on one page. A summary first, a row each with its count and
// what to do (possible duplicates, box set repairs, what Check found, what imports skip), then the
// sections: Possible duplicates (tidy-duplicates.ts; tidy.html#merge=<id>,<id> opens a pair picked by hand there),
// Box sets, Check and Excluded (tidy-checks.ts), and Gaps (tidy-gaps.ts). It holds the whole catalog, as finding
// duplicates and every count go through all of it, and draws it all again after each change, here or in another tab.
// An address naming a section (#duplicates, #boxsets, #check, #excluded, #gaps) scrolls to it.
import {CATALOG, startPage} from './store.js';
import {byId, spell, plural, buildElement, fillElement} from './dom.js';
import {startDuplicates, refreshDuplicates, DUP_FOUND, SPLIT} from './tidy-duplicates.js';
import {
	startChecks,
	drawCheck,
	boxSetsIntoCopy,
	previewBoxSets,
	showExclusions,
	exclusionsShown,
	CHECKED,
} from './tidy-checks.js';
import {drawGaps} from './tidy-gaps.js';

/** The sections an address can name. */
export const SECTIONS = ['duplicates', 'boxsets', 'check', 'excluded', 'gaps'];

/**
 * One row of the summary: its count (or a check when there is nothing to do) in its hue, what it is about with a
 * line under it, and what to do: a link to its section, or a button.
 */
function summaryRow(
	key: string,
	count: number | null,
	hue: 'accent' | 'error' | 'ok' | 'plain',
	title: string,
	line: string,
	action: HTMLElement,
): HTMLLIElement {
	return buildElement(
		'li',
		{class: 'tidyRow', id: `tidy-${key}`},
		buildElement(
			'span',
			{class: `tidyCount ${hue}`, 'aria-hidden': count === null ? 'true' : null},
			count === null ? '✓' : String(count),
		),
		buildElement('span', {class: 'tidyText'}, buildElement('b', {}, title), buildElement('small', {}, line)),
		action,
	);
}

/**
 * A link to a section of the page, drawn as a small button; `onclick` does what going there does too (when the address
 * names it already, following the link changes nothing that hashchange hears).
 */
const toSection = (section: string, label: string, primary = false, onclick?: () => void): HTMLAnchorElement =>
	buildElement('a', {class: primary ? 'btn small primary' : 'btn small', href: `#${section}`, onclick}, spell(label));

/**
 * The summary: a row each for the duplicates, the box sets, Check and the exclusions, and the page's line under
 * its title.
 */
function drawSummary(boxSetChanges: number, boxSetState: string) {
	const duplicates = DUP_FOUND + SPLIT.length;
	const {errors, warnings} = CHECKED;
	const excluded = CATALOG.exclusions.entries.length;
	fillElement(
		byId('tidySummary'),
		summaryRow(
			'duplicates',
			duplicates || null,
			duplicates ? 'accent' : 'ok',
			spell(duplicates ? 'Possible duplicates' : 'No duplicates'),
			spell(
				SPLIT.length
					? DUP_FOUND
						? '{found} that look like one title entered twice; {split} with editions that look like one'
						: '{split} with editions that look like one'
					: DUP_FOUND
						? '{found} that look like one title entered twice'
						: 'No books look like one title entered twice',
				{found: plural(DUP_FOUND, 'group of books', 'groups of books'), split: plural(SPLIT.length, 'book')},
			),
			toSection('duplicates', duplicates ? 'Review' : 'Open', duplicates > 0),
		),
		summaryRow(
			'boxsets',
			boxSetChanges || null,
			boxSetChanges ? 'plain' : 'ok',
			spell(boxSetChanges ? 'Box set repairs' : 'Box sets'),
			boxSetState,
			boxSetChanges
				? buildElement(
						'button',
						{type: 'button', class: 'btn small', onclick: previewBoxSets},
						spell('Preview'),
					)
				: toSection('boxsets', 'Open'),
		),
		summaryRow(
			'check',
			errors || null,
			errors ? 'error' : 'ok',
			errors ? spell('Check found {errors}', {errors: plural(errors, 'error')}) : spell('Check found no errors'),
			warnings
				? spell('{warnings} to look at', {warnings: plural(warnings, 'warning')})
				: spell('Nothing needs a look'),
			toSection('check', 'Open'),
		),
		summaryRow(
			'excluded',
			excluded,
			'plain',
			spell('Excluded from imports'),
			spell('Books and editions you removed, which imports never add again'),
			toSection('excluded', 'Show', false, () => showExclusions()),
		),
	);
	const todo = duplicates + boxSetChanges + errors;
	byId('subtitle').textContent = spell(
		!CATALOG.books.length
			? 'Your catalog is empty: nothing to tidy yet'
			: todo
				? '{things} to look at among {books} audiobooks'
				: 'Nothing to look at among {books} audiobooks: Gaps, below, shows what could still be filled in',
		{things: plural(todo, 'thing'), books: CATALOG.books.length},
	);
}

/** Draw the whole page from the catalog as it is now. */
export function render() {
	refreshDuplicates();
	drawCheck();
	const {report, errors} = boxSetsIntoCopy();
	const changes = report.added.length + report.removed.length;
	const lines = [];
	if (report.added.length) lines.push(spell('Adds {books}.', {books: plural(report.added.length, 'book')}));
	if (report.removed.length)
		lines.push(
			spell('Removes {editions} from individual books.', {
				editions: plural(report.removed.length, 'collection edition'),
			}),
		);
	const boxSetState = changes ? lines.join(' ') : spell('No box set repairs needed.');
	byId('boxSetsState').textContent = boxSetState;
	if (exclusionsShown()) showExclusions();
	drawGaps();
	drawSummary(changes, errors.length ? spell('Review validation errors in the preview.') : boxSetState);
}

/**
 * Go to the section the address names (#excluded opens its list too); a pair to merge (#merge=…) is in Possible
 * duplicates. Nothing for any other address.
 */
export function showSection() {
	const name = location.hash.startsWith('#merge=') ? 'duplicates' : location.hash.slice(1);
	if (!SECTIONS.includes(name)) return;
	if (name === 'excluded') showExclusions();
	byId(name).scrollIntoView({block: 'start'});
}

addEventListener('hashchange', showSection);

export const READY = startPage(
	() => {
		startDuplicates(render);
		startChecks(render);
		render();
		showSection();
	},
	{whole: true, refresh: render},
);
