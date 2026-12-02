// The full-screen comparison: a modal <dialog> (templates/compare-sheet.liquid) over the page, which keeps the focus
// in it and closes on Esc, with a step line (Pick, Review, Apply; the one it is at marked), its title beside the mark
// of the catalog it is about, the page's body, and the confirm button (Apply, Merge, Add 2 books) and Cancel at its
// foot. Import & sync opens an import, a shelf comparison and Merge of a backup in it, Tidy up the preview of Box
// sets; what it shows and what its buttons do are the page's.
import {byId, fillElement, spell} from './dom.js';
import {catalogIcon} from './id-fields.js';
import type {Child} from './dom.js';

/** Where a comparison is: what to compare picked (a file, a catalog's shelves), it shown to review, or it applied. */
export type SheetStep = 'pick' | 'review' | 'apply';
const STEPS: SheetStep[] = ['pick', 'review', 'apply'];

/** The sheet, a modal dialog. */
const sheet = (): HTMLDialogElement => byId('importPreview') as HTMLDialogElement;

/**
 * Mark the step the comparison is at (aria-current), and the steps before it done.
 */
export function showStep(step: SheetStep) {
	const at = STEPS.indexOf(step);
	for (const li of byId('compareSteps').querySelectorAll('li')) {
		const i = STEPS.indexOf(li.dataset.step as SheetStep);
		li.classList.toggle('done', i < at);
		if (i === at) li.setAttribute('aria-current', 'step');
		else li.removeAttribute('aria-current');
	}
}

/**
 * The sheet's buttons: the confirm button, labeled `confirm`, and Cancel; only Close when `confirm` is ''.
 */
export function showSheetButtons(confirm: string) {
	const confirmBtn = byId('importConfirm');
	confirmBtn.style.display = confirm ? '' : 'none';
	confirmBtn.textContent = confirm;
	byId('importCancel').textContent = spell(confirm ? 'Cancel' : 'Close');
}

/**
 * Show `body` in the sheet under `title`, at `step`, with its buttons (showSheetButtons), and open it over the page
 * when it isn't yet.
 * @param catalog the external catalog it is about, whose mark goes beside the title (none for a backup or box sets)
 */
export function openSheet(
	title: string,
	body: Child[],
	confirm: string,
	{step = 'review', catalog}: {step?: SheetStep; catalog?: string} = {},
) {
	byId('importPreviewTitle').textContent = title;
	fillElement(byId('importPreviewMark'), catalog ? catalogIcon(catalog, false) : null);
	fillElement(byId('importPreviewBody'), body);
	showSheetButtons(confirm);
	showStep(step);
	const dialog = sheet();
	if (!dialog.open) dialog.showModal();
}

/** Close the sheet, when it is open. */
export function closeSheet() {
	const dialog = sheet();
	if (dialog.open) dialog.close();
}

/**
 * Call `closed` whenever the sheet closes: by Cancel, its close button or Esc (a dialog's close event, which a
 * browser fires a moment later, so not when it was opened again meanwhile). The sheet's own buttons close it.
 */
export function whenSheetCloses(closed: () => void) {
	sheet().addEventListener('close', () => {
		if (!sheet().open) closed();
	});
	byId('importCancel').addEventListener('click', closeSheet);
	byId('importClose').addEventListener('click', closeSheet);
}
