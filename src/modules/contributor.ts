// An author, narrator or publisher, by their name as the books write it, with what you keep about them:
// a short bio, their own site, their ids in external catalogs (Audible, Amazon, Goodreads, Hardcover; see
// ExternalCatalog) and any other links. Their series and titles are not kept here: they come from the
// books (Catalog.works).
import {Text, PhraseError} from './text.js';
import {ExternalCatalog} from './external-catalog.js';
import {isPortrait} from './portrait.js';
import type {Portrait} from './portrait.js';
import type {Unchecked} from './text.js';

export type ContributorKey = 'bio' | 'url' | 'photo' | 'portrait' | 'ext' | 'links';
/** the catalog's (and a backup's) key for each kind's info */
export type ContributorKind = 'authors' | 'narrators' | 'publishers';
/** What a new Contributor's info is made of; every part is optional. */
export interface ContributorInit {
	bio?: string;
	url?: string;
	photo?: string;
	portrait?: Portrait;
	external?: Record<string, string>;
	links?: string[];
}

/** An author, narrator or publisher and what you keep about them. */
export class Contributor {
	/** The part of a name that distinguishes one of two same-name contributors in storage. */
	static idQualifier(source: string, id: string): string {
		return ` (${ExternalCatalog.name(source)} ${id})`;
	}

	/** the kinds, in the order backups and the Check list them */
	static KINDS: ContributorKind[] = ['authors', 'narrators', 'publishers'];
	/** one of each kind, as an external catalog and the stored records call them */
	static ONE: Record<ContributorKind, 'author' | 'narrator' | 'publisher'> = {
		authors: 'author',
		narrators: 'narrator',
		publishers: 'publisher',
	};
	/** the keys of a stored entry, in order */
	static KEYS: ContributorKey[] = ['bio', 'url', 'photo', 'portrait', 'ext', 'links'];

	name: string;
	/** a few paragraphs, one per line */
	bio: string | undefined;
	/** their own site */
	url: string | undefined;
	/** the address of their photo */
	photo: string | undefined;
	portrait: Portrait | undefined;
	/** their ids by external catalog */
	external: Record<string, string>;
	/** other pages about them, as addresses */
	links: string[];
	/** what the stored entry holds that is not their info (the Check reports it) */
	extra: Record<string, unknown>;

	constructor(name: string, {bio, url, photo, portrait, external = {}, links = []}: ContributorInit = {}) {
		this.name = name;
		this.bio = bio;
		this.url = url;
		this.photo = photo;
		this.portrait = portrait && {...portrait};
		this.external = {...external};
		this.links = [...links];
		this.extra = {};
	}

	/**
	 * Someone from their entry in the stored info, in the current format. A value that is not what its key holds, and a key an entry has not, is kept aside as it is and
	 * written back by toJSON(), so the Check still reports it. Throws when the entry is not an object.
	 */
	static fromJSON(name: string, json: Unchecked): Contributor {
		if (!Text.isObject(json)) throw new PhraseError('the info of {name} is not an object', {name: Text.repr(name)});
		const info = new Contributor(name);
		for (const [k, v] of Object.entries(json)) {
			if ((k === 'bio' || k === 'url' || k === 'photo') && typeof v === 'string') info[k] = v;
			else if (k === 'portrait' && isPortrait(v)) info.portrait = {...v};
			else if (k === 'ext' && ExternalCatalog.isIds(v)) info.external = {...v};
			else if (k === 'links' && Array.isArray(v) && v.length && v.every(x => typeof x === 'string' && x.trim()))
				info.links = [...v];
			else info.extra[k] = v;
		}
		return info;
	}

	/**
	 * The value one of the stored entry's keys has, as toJSON() writes it; undefined when it has none.
	 */
	value(key: ContributorKey): unknown {
		if (key === 'ext') return ExternalCatalog.order(this.external) || undefined;
		if (key === 'links') return this.links.length ? [...this.links] : undefined;
		return this[key];
	}

	/** @returns the entry as the stored info keeps it */
	toJSON(): Record<string, unknown> {
		return Text.storedJSON(Contributor.KEYS, k => this.value(k), this.extra);
	}

	/**
	 * An entry with tidy text: a bio keeps its paragraphs (lines) but loses stray spacing, links are tidied
	 * as Text.tidyLinks() does, and empty fields are left out. Returns null when nothing is left.
	 * @param entry the entry as typed or stored
	 */
	static tidy(name: string, entry: Unchecked): Contributor | null {
		if (!Text.isObject(entry)) return null;
		const info = new Contributor(name);
		if (typeof entry.bio === 'string')
			info.bio =
				entry.bio
					.split(/\r\n|\r|\n/)
					.map(Text.tidy)
					.join('\n')
					.replace(/\n{3,}/g, '\n\n')
					.trim() || undefined;
		if (typeof entry.url === 'string') info.url = entry.url.trim() || undefined;
		if (typeof entry.photo === 'string') info.photo = entry.photo.trim() || undefined;
		if (isPortrait(entry.portrait)) info.portrait = {...entry.portrait};
		info.external = ExternalCatalog.tidyIds(entry.ext);
		info.links = Text.tidyLinkTexts(entry.links);
		return info.bio ||
			info.url ||
			info.photo ||
			info.portrait ||
			Object.keys(info.external).length ||
			info.links.length
			? info
			: null;
	}
}
