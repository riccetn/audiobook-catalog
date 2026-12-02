// Insights (insights.html): your listening. The big figures (the listens with a date, the hours they took where
// the book's length is known, and this year's), the listens and the hours per year as bars (this year in the accent),
// and the narrators, authors and genres of the books you listened to, each a bar with its count, linking to the
// person's page or the Library's books of that genre. CatalogStats.readListening sums it all from the stored
// catalog's indexes and the records of the books with a date listened: the page holds none of the catalog.
import {CatalogStats} from './modules/catalog-stats.js';
import type {Listening, Tally, YearListens} from './modules/catalog-stats.js';
import {startPage, afterSaving, queryCatalog, creditPageHref, hashOf} from './store.js';
import {byId, spell, spellParts, plural, hoursText, buildElement, fillElement, emptyCatalog} from './dom.js';
import type {Child} from './dom.js';

/** How many narrators, authors and genres a list shows: the ones with the most books. */
export const TOP = 8;

/** what the page shows, as read; null until it is */
export let VIEW: Listening | null = null;

/** The year it is now, which the page marks. */
const thisYear = (): string => String(new Date().getFullYear());

export function render() {
	const v = VIEW;
	if (!v) return;
	const body = byId('results');
	if (!v.books) {
		byId('subtitle').textContent = spell('Your catalog is empty');
		fillElement(body, emptyCatalog());
		return;
	}
	byId('subtitle').textContent = v.all.listens
		? spell('{listens} with a date, in {books}', {
				listens: plural(v.all.listens, 'listen'),
				books: plural(v.dated, 'book'),
			})
		: spell('No dates listened yet');
	fillElement(
		body,
		v.all.listens
			? [figures(v), yearBars('listens', v.years), v.all.minutes > 0 && yearBars('hours', v.years)]
			: buildElement(
					'p',
					{class: 'empty'},
					spellParts(
						"None of your books has a date listened yet. Press + Listened today on a book's page when you finish one, or bring your dates in from another catalog on {import}.",
						{import: buildElement('a', {href: 'import.html'}, spell('Import & sync'))},
					),
				),
		tops(v),
	);
}

/**
 * The big figures: every listen with a date and the years they span, the hours they took where the length is
 * known (and how many were left out), and this year's.
 */
function figures(v: Listening): HTMLElement {
	const heard = v.years.filter(y => y.listens > 0);
	const first = heard[0].year,
		last = heard[heard.length - 1].year;
	const span =
		first === last
			? spell(v.all.listens === 1 ? 'listen with a date, in {year}' : 'listens with a date, in {year}', {
					year: first,
				})
			: spell(
					v.all.listens === 1
						? 'listen with a date, {first} to {last}'
						: 'listens with a date, {first} to {last}',
					{
						first,
						last,
					},
				);
	const year = v.thisYear;
	return buildElement(
		'div',
		{class: 'figures'},
		figure('figListens', String(v.all.listens), span),
		figure(
			'figHours',
			spell('{hours} h', {hours: Math.round(v.all.minutes / 60)}),
			spell('listened, where the length is known'),
			v.all.unknown > 0 &&
				spell('{listens} of unknown length left out', {listens: plural(v.all.unknown, 'listen')}),
		),
		figure(
			'figYear',
			String(year.listens),
			spell(year.listens === 1 ? 'listen in {year}' : 'listens in {year}', {year: year.year}),
			year.minutes > 0 && spell('{hours} listened', {hours: hoursText(year.minutes)}),
		),
	);
}

/** One big figure: the number, what it counts, and a line more when there is one. */
function figure(id: string, value: string, about: string, more: Child = null): HTMLElement {
	return buildElement(
		'div',
		{class: 'figure', id},
		buildElement('b', {class: 'figValue'}, value),
		buildElement('span', {class: 'figAbout'}, about),
		more && buildElement('span', {class: 'figAbout'}, more),
	);
}

/**
 * The listens (or the hours) per year as bars, each as tall as its share of the most, with its value over it and
 * its year under it; this year in the accent. The newest year comes first, which the row shows at its right end
 * (where a long row is scrolled to), and which a screen reader says first.
 */
function yearBars(what: 'listens' | 'hours', years: YearListens[]): HTMLElement {
	const value = (y: YearListens): number => (what === 'listens' ? y.listens : Math.round(y.minutes / 60));
	const most = Math.max(1, ...years.map(value));
	const now = thisYear();
	return buildElement(
		'section',
		{class: 'insightsPart', 'aria-labelledby': `${what}Head`},
		buildElement(
			'h2',
			{class: 'insightsHead', id: `${what}Head`},
			what === 'listens' ? spell('Listens per year') : spell('Hours per year, where the length is known'),
		),
		buildElement(
			'ol',
			{class: 'yearBars', id: `${what}Years`},
			[...years].reverse().map(y => {
				const n = value(y);
				return buildElement(
					'li',
					{class: y.year === now ? 'yearBar now' : 'yearBar'},
					buildElement(
						'span',
						{class: 'visuallyHidden'},
						what === 'listens'
							? spell('{year}: {listens}', {year: y.year, listens: plural(n, 'listen')})
							: spell('{year}: {hours}', {year: y.year, hours: hoursText(y.minutes)}),
					),
					buildElement('span', {class: 'barValue', 'aria-hidden': 'true'}, String(n)),
					buildElement(
						'span',
						{class: 'barArea', 'aria-hidden': 'true'},
						buildElement('span', {
							class: n ? 'barFill' : 'barFill none',
							style: `height: ${(n / most) * 100}%`,
						}),
					),
					buildElement('span', {class: 'barYear', 'aria-hidden': 'true'}, y.year),
				);
			}),
		),
	);
}

/** The narrators, authors and genres of the books you listened to, the ones with the most first. */
function tops(v: Listening): Child {
	if (!v.listened) return null;
	const genreHref = (genre: string): string =>
		'library.html' +
		hashOf([
			['view', 'books'],
			['genre', genre],
		]);
	return buildElement(
		'section',
		{class: 'insightsPart'},
		buildElement(
			'div',
			{class: 'tops'},
			topList('narrators', spell('Narrators'), v.narrators, t => creditPageHref('narrators', t.id as string)),
			topList('authors', spell('Authors'), v.authors, t => creditPageHref('authors', t.id as string)),
			topList('genres', spell('Genres'), v.genres, t => genreHref(t.name)),
		),
		buildElement(
			'p',
			{class: 'lede'},
			spell('By the {books} you listened to, each once: a box set counts as its titles.', {
				books: plural(v.listened, 'book'),
			}),
		),
	);
}

/**
 * A list of names with their counts as bars, each as long as its share of the first's, each name a link.
 * @param key what it lists, which its ids are made of
 */
function topList(key: string, heading: string, tallies: Tally[], href: (t: Tally) => string): HTMLElement {
	const shown = tallies.slice(0, TOP);
	const most = Math.max(1, ...shown.map(t => t.books));
	return buildElement(
		'div',
		{class: 'top', id: `top-${key}`},
		buildElement('h2', {class: 'insightsHead', id: `top-${key}-head`}, heading),
		shown.length
			? buildElement(
					'ol',
					{class: 'barList', 'aria-labelledby': `top-${key}-head`},
					shown.map(t =>
						buildElement(
							'li',
							{class: 'barRow'},
							buildElement('a', {class: 'barName', href: href(t)}, t.name),
							buildElement(
								'span',
								{class: 'barTrack', 'aria-hidden': 'true'},
								buildElement('i', {style: `width: ${(t.books / most) * 100}%`}),
							),
							buildElement('span', {class: 'barCount'}, String(t.books)),
						),
					),
				)
			: buildElement('p', {class: 'insightsQuiet'}, spell('None named yet.')),
	);
}

/** Read what the page shows from the stored catalog. */
async function load(): Promise<void> {
	VIEW = await queryCatalog(r => CatalogStats.readListening(r, thisYear()));
}

export const READY = startPage(
	async () => {
		await afterSaving(async () => {
			await load();
			render();
		});
	},
	{
		refresh: () =>
			afterSaving(async () => {
				await load();
				render();
			}),
	},
);
