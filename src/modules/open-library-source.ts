// Open Library as a source of the Edit page's Fill in: it answers any web page (open CORS, no key), by its
// works (OL…W), editions (OL…M) and ISBNs. It has no narrators, and seldom a series. Its authors (OL…A) have a
// bio, links and their ids in other catalogs.
import {Text, PhraseError} from './text.js';
import {Isbn} from './isbn.js';
import {Book} from './book.js';
import {ExternalCatalog} from './external-catalog.js';
import {BookSource} from './book-source.js';
import type {Unchecked} from './text.js';
import type {Pasted, Answers, Hit, EntryKind, EntryQuery, EntryAnswer} from './book-source.js';

const OPEN_LIBRARY = 'https://openlibrary.org';
const tidyText = BookSource.text;

/** Looks books up on Open Library. */
export class OpenLibrarySource extends BookSource {
	static CATALOG = 'openlibrary';
	static LABEL = 'Open Library';
	static NAMES = ['Open Library'];
	static SEARCHES = true;
	static ENTRIES = ['author'] as const;
	/** an author's ids elsewhere, as Open Library names them (`remote_ids`), by the catalog's key here */
	static REMOTE_IDS: Record<string, string> = {
		wikidata: 'wikidata',
		goodreads: 'goodreads',
		bookbrainz: 'bookbrainz',
		amazon: ExternalCatalog.AMAZON_SITE,
	};

	/**
	 * A bare Open Library id: OL…M an edition, OL…W a work.
	 */
	static read(value: string): Pasted | null {
		if (/^OL\d+M$/i.test(value)) return {catalog: 'openlibrary', kind: 'edition', id: value.toUpperCase()};
		if (/^OL\d+W$/i.test(value)) return {catalog: 'openlibrary', kind: 'book', id: value.toUpperCase()};
		return null;
	}

	/**
	 * Its own works and editions, and ISBNs beside the others.
	 */
	answers(pasted: Pasted): Answers {
		return pasted.kind === 'isbn' ? 'also' : super.answers(pasted);
	}

	async lookup(pasted: Pasted): Promise<Book | null> {
		if (pasted.kind === 'isbn') return this.byIsbn(pasted.id);
		return pasted.kind === 'edition' ? this.edition(pasted.id) : this.work(pasted.id);
	}

	/**
	 * An Open Library answer, or null when it has no such page.
	 */
	async ask(path: string): Promise<Unchecked | null> {
		return this.json(OPEN_LIBRARY + path);
	}

	/**
	 * The works Open Library's search finds for a title, with their authors' names.
	 */
	async titled(title: string): Promise<Hit[]> {
		const params = new URLSearchParams({title, limit: '20', fields: 'key,title,author_name'});
		const answer = await this.ask(`/search.json?${params}`);
		return (answer && Array.isArray(answer.docs) ? answer.docs : [])
			.filter((doc: unknown) => Text.isObject(doc) && /^\/works\/OL\d+W$/.test(String(doc.key)))
			.map((doc: Unchecked) => ({
				catalog: OpenLibrarySource.CATALOG,
				kind: 'book' as const,
				id: String(doc.key).slice('/works/'.length),
				title: tidyText(doc.title),
				authors: (Array.isArray(doc.author_name) ? doc.author_name : []).map(tidyText).filter(Boolean),
			}));
	}

	/**
	 * The names of Open Library's authors, by their keys ("/authors/OL1A"); those it doesn't have are left out.
	 */
	async authors(keys: unknown[]): Promise<string[]> {
		return (await this.authorsWithIds(keys)).map(person => person.name);
	}

	async authorsWithIds(keys: unknown[]): Promise<{name: string; id: string}[]> {
		const names: {name: string; id: string}[] = [];
		for (const key of keys.filter(k => typeof k === 'string' && /^\/authors\/OL\d+A$/.test(k)).slice(0, 10)) {
			const author = await this.ask(`${key}.json`);
			const match = /^\/authors\/(OL\d+A)$/.exec(key as string);
			if (match && author && typeof author.name === 'string' && Text.tidy(author.name))
				names.push({name: Text.tidy(author.name), id: match[1]});
		}
		return [...new Map(names.map(person => [person.name, person])).values()];
	}

	/**
	 * A book from Open Library's work.
	 * @param id OL…W
	 */
	async work(id: string): Promise<Book> {
		const work = await this.ask(`/works/${id}.json`);
		if (!work) throw new PhraseError('Open Library has no work {id}', {id});
		const authorRefs = await this.authorsWithIds(
			(Array.isArray(work.authors) ? work.authors : []).map((a: unknown) =>
				Text.isObject(a) && Text.isObject(a.author) ? a.author.key : null,
			),
		);
		return OpenLibrarySource.book(
			work,
			null,
			authorRefs.map(x => x.name),
			authorRefs.map(x => x.id),
		);
	}

	/**
	 * A book with its edition from Open Library's edition (and its work, for the authors when the edition
	 * names none).
	 * @param id OL…M
	 */
	async edition(id: string): Promise<Book> {
		const edition = await this.ask(`/books/${id}.json`);
		if (!edition) throw new PhraseError('Open Library has no edition {id}', {id});
		return this.bookOf(edition);
	}

	/**
	 * The book of the edition with this ISBN on Open Library; null when it has none.
	 */
	async byIsbn(isbn: string): Promise<Book | null> {
		const edition = await this.ask(`/isbn/${isbn}.json`);
		return edition ? this.bookOf(edition) : null;
	}

	/**
	 * @param edition an Open Library edition
	 */
	async bookOf(edition: Unchecked): Promise<Book> {
		const workKey =
			Array.isArray(edition.works) && Text.isObject(edition.works[0]) && typeof edition.works[0].key === 'string'
				? edition.works[0].key
				: null;
		const work = workKey && /^\/works\/OL\d+W$/.test(workKey) ? await this.ask(`${workKey}.json`) : null;
		const of = (x: Unchecked | null) =>
			x && Array.isArray(x.authors)
				? x.authors.map((a: unknown) =>
						Text.isObject(a) ? (Text.isObject(a.author) ? a.author.key : a.key) : null,
					)
				: [];
		const editionAuthors = of(edition);
		const authorKeys = editionAuthors.length ? editionAuthors : of(work);
		const authorRefs = await this.authorsWithIds(authorKeys);
		return OpenLibrarySource.book(
			work || {},
			edition,
			authorRefs.map(x => x.name),
			authorRefs.map(x => x.id),
		);
	}

	/**
	 * A book made of an Open Library work and edition (either may be all but empty) and its authors' names.
	 */
	static book(work: Unchecked, edition: Unchecked | null, authors: string[], authorIds: string[] = []): Book {
		const idOf: (x: unknown, re: RegExp) => string | null = (x, re) => {
			const m = re.exec(tidyText(x));
			return m ? m[1] : null;
		};
		const first: (x: unknown) => unknown = x => (Array.isArray(x) ? x[0] : undefined);
		const rec: Record<string, any> = {
			t: tidyText(work.title) || (edition ? tidyText(edition.title) : ''),
			a: authors,
		};
		const workId = idOf(work.key, /^\/works\/(OL\d+W)$/);
		if (workId) rec.ext = {openlibrary: workId};
		if (edition) {
			const series = OpenLibrarySource.seriesOf(tidyText(first(edition.series)));
			if (series) {
				rec.s = series.name;
				if (series.number) rec.sn = series.number;
			}
			const ed: Record<string, any> = {ext: {}};
			const editionId = idOf(edition.key, /^\/books\/(OL\d+M)$/);
			if (editionId) ed.ext.openlibrary = editionId;
			const ids = Text.isObject(edition.identifiers) ? edition.identifiers : {};
			const goodreads = tidyText(first(ids.goodreads));
			if (/^\d+$/.test(goodreads)) ed.ext.goodreads = goodreads;
			// Open Library's Amazon id is amazon.com's; a print book's is its ISBN-10, which is no ASIN
			const amazon = tidyText(first(ids.amazon)).toUpperCase();
			if (/^B[A-Z0-9]{9}$/.test(amazon)) ed.ext[ExternalCatalog.AMAZON_SITE] = amazon;
			const isbn = [first(edition.isbn_13), first(edition.isbn_10)].map(Isbn.parse).find(Boolean);
			if (isbn) ed.isbn = isbn;
			const publisher = tidyText(first(edition.publishers));
			// its list is often one publisher's name written several ways, so only the first is taken
			if (publisher) ed.p = [publisher];
			const released = BookSource.date(edition.publish_date);
			if (released) ed.d = released;
			const narrators = (Array.isArray(edition.contributors) ? edition.contributors : [])
				.filter((c: unknown) => Text.isObject(c) && /narrat|read/i.test(tidyText(c.role)))
				.map((c: Unchecked) => tidyText(c.name))
				.filter(Boolean);
			if (narrators.length) ed.n = narrators;
			if (!Object.keys(ed.ext).length) delete ed.ext;
			if (Object.keys(ed).length) rec.e = [ed];
		}
		const book = Book.fromRecord(Book.fixSeriesTitle(rec));
		book.authorExternal = Object.fromEntries(
			authors.flatMap((name, i): [string, Record<string, string>][] =>
				authorIds[i] ? [[name, {openlibrary: authorIds[i]}]] : [],
			),
		);
		return book;
	}

	/**
	 * A series as Open Library writes it on an edition ("Harbor Lights (3)", "The Glass Tide ; 1", "Harbor Lights -- 3")
	 * as {name, number}; null when there is none.
	 */
	static seriesOf(text: string): {name: string; number: string | null} | null {
		const value = Text.tidy(text);
		if (!value) return null;
		// a number only after punctuation or a word such as "Book": "Harbor 9" is the series' own name, not its book 9
		const m =
			/^(.*?)(?:\s*[,;:(#-]+\s*(?:(?:book|vol(?:ume)?|no|number)\.?\s*)?|\s+(?:book|vol(?:ume)?|no|number)\.?\s*)#?\s*(\d+(?:\.\d+)?)\)?$/i.exec(
				value,
			);
		if (m && Text.tidy(m[1])) return {name: Text.tidy(m[1]), number: m[2]};
		return {name: value, number: null};
	}

	// ------------------------------------------------------------------ authors
	async entry(kind: EntryKind, id: string): Promise<EntryAnswer | null> {
		const author = await this.ask(`/authors/${encodeURIComponent(id)}.json`);
		return author ? this.authorOf(kind, id, author, 'id') : null;
	}

	/**
	 * An author by the Open Library works of their books, which name them; else the authors called `name`, each
	 * with their best known work.
	 */
	async findEntries({kind, name, books}: EntryQuery): Promise<EntryAnswer[]> {
		const works = [...new Set(books.map(b => b.external[OpenLibrarySource.CATALOG]).filter(Boolean))];
		for (const id of works.slice(0, 3)) {
			const work = await this.ask(`/works/${encodeURIComponent(id)}.json`);
			const keys: unknown[] = (work && Array.isArray(work.authors) ? work.authors : []).map((a: unknown) =>
				Text.isObject(a) && Text.isObject(a.author) ? a.author.key : null,
			);
			for (const key of keys.slice(0, 10)) {
				const m = typeof key === 'string' ? /^\/authors\/(OL\d+A)$/.exec(key) : null;
				const author = m ? await this.ask(`/authors/${m[1]}.json`) : null;
				if (m && author && BookSource.sameName(author.name, name))
					return [this.authorOf(kind, m[1], author, 'books')];
			}
		}
		const params = new URLSearchParams({q: name, limit: '10', fields: 'key,name,top_work,work_count'});
		const answer = await this.ask(`/search/authors.json?${params}`);
		const hits: Unchecked[] = (answer && Array.isArray(answer.docs) ? answer.docs : [])
			.filter(
				(doc: unknown) =>
					Text.isObject(doc) && /^OL\d+A$/.test(String(doc.key)) && BookSource.sameName(doc.name, name),
			)
			.slice(0, OpenLibrarySource.NAMESAKES);
		const found: EntryAnswer[] = [];
		for (const hit of hits) {
			const author = await this.ask(`/authors/${hit.key}.json`);
			if (!author) continue;
			const values = {work: tidyText(hit.top_work), works: Text.counted(Number(hit.work_count) || 0, 'work')};
			found.push(
				this.authorOf(
					kind,
					hit.key,
					author,
					'name',
					values.work
						? Text.phrase('{works}, best known for {work}', values)
						: Text.phrase('{works}', values),
				),
			);
		}
		return found;
	}

	/**
	 * An author from Open Library's page of them: their bio, links, and ids in other catalogs.
	 * @param author Open Library's answer
	 */
	authorOf(
		kind: EntryKind,
		id: string,
		author: Unchecked,
		by: EntryAnswer['by'],
		about: EntryAnswer['about'] = null,
	): EntryAnswer {
		const remote = Text.isObject(author.remote_ids) ? author.remote_ids : {};
		const external: Record<string, string> = {};
		for (const [theirs, catalog] of Object.entries(OpenLibrarySource.REMOTE_IDS)) {
			const value = tidyText(remote[theirs]);
			if (value) external[catalog] = value;
		}
		// a bio is a text, or {type, value}
		const bio = Text.isObject(author.bio) ? author.bio.value : author.bio;
		const links = (Array.isArray(author.links) ? author.links : [])
			.map((link: unknown) => (Text.isObject(link) ? tidyText(link.url) : ''))
			.filter(Boolean);
		const photo = (Array.isArray(author.photos) ? author.photos : []).find(
			(p: unknown) => typeof p === 'number' && Number.isSafeInteger(p) && p > 0,
		);
		const portrait =
			kind === 'author' && photo && /^OL\d+A$/.test(id)
				? {
						url: `https://covers.openlibrary.org/a/id/${photo}-M.jpg?default=false`,
						source: `https://openlibrary.org/authors/${id}`,
						catalog: OpenLibrarySource.CATALOG,
					}
				: undefined;
		return this.answerOf(kind, id, tidyText(author.name), by, {bio, external, links, portrait}, about);
	}
}
