import {Text} from './text.js';
import type {Get} from './book-source.js';

/** A selected catalog portrait and the credit that belongs to that exact image. */
export interface Portrait {
	url: string;
	source: string;
	catalog: string;
	title?: string;
	attribution?: string;
	credit?: string;
	copyright?: string;
	license?: string;
	licenseUrl?: string;
}

export function isPortrait(value: unknown): value is Portrait {
	if (!Text.isObject(value) || typeof value.catalog !== 'string' || !value.catalog.trim()) return false;
	return (
		[value.url, value.source].every(url => typeof url === 'string' && !!Text.webHost(url)) &&
		(value.licenseUrl === undefined ||
			(typeof value.licenseUrl === 'string' && !!Text.webHost(value.licenseUrl))) &&
		[value.title, value.attribution, value.credit, value.copyright, value.license].every(
			text => text === undefined || (typeof text === 'string' && !!text.trim()),
		)
	);
}

/** The original filename from a Wikimedia Commons file page or an original/thumbnail URL. */
export function commonsFilename(value: unknown): string {
	if (typeof value !== 'string') return '';
	try {
		const {hostname, pathname, searchParams, protocol} = new URL(value);
		if (protocol !== 'https:' && protocol !== 'http:') return '';
		if (hostname === 'commons.wikimedia.org' && pathname === '/w/index.php')
			return (/^File:(.+)$/i.exec(searchParams.get('title') || '')?.[1] || '').replaceAll('_', ' ');
		const path =
			hostname === 'commons.wikimedia.org'
				? /^\/wiki\/(?:File(?::|%3a)|Special(?::|%3a)(?:FilePath|Redirect\/file)\/)([^/]+)$/i
				: hostname === 'upload.wikimedia.org'
					? /^\/wikipedia\/commons\/(?:thumb\/)?[a-f0-9]\/[a-f0-9]{2}\/([^/]+)/i
					: null;
		const file = path?.exec(pathname)?.[1];
		return file ? decodeURIComponent(file).replaceAll('_', ' ') : '';
	} catch {
		return '';
	}
}

/** Read the image and its reuse terms from Commons. A failed portrait lookup leaves the profile data usable. */
export async function commonsPortrait(get: Get, file: string, catalog: string): Promise<Portrait | undefined> {
	if (!file.trim() || file.includes('|')) return;
	const params = new URLSearchParams({
		action: 'query',
		titles: `File:${file}`,
		prop: 'imageinfo',
		iiprop: 'url|extmetadata',
		iiurlwidth: '320',
		redirects: '1',
		format: 'json',
		formatversion: '2',
		origin: '*',
	});
	try {
		const res = await get(`https://commons.wikimedia.org/w/api.php?${params}`);
		if (!res.ok) return;
		const data: unknown = await res.json();
		if (!Text.isObject(data) || !Text.isObject(data.query) || !Array.isArray(data.query.pages)) return;
		const page: unknown = data.query.pages[0];
		if (!Text.isObject(page) || !Array.isArray(page.imageinfo)) return;
		const image: unknown = page.imageinfo[0];
		if (!Text.isObject(image) || !Text.isObject(image.extmetadata)) return;
		const metadata = image.extmetadata;
		const value = (key: string) => {
			const field: unknown = metadata[key];
			return Text.isObject(field) && typeof field.value === 'string' ? field.value.trim() : '';
		};
		// Commons sometimes sends HTML links in the credit. Store and render only their text.
		const plain = (key: string) =>
			Text.tidy(
				value(key)
					.replace(/<[^>]*>/g, '')
					.replace(
						/&(?:nbsp|amp|quot|lt|gt|#39);/g,
						entity =>
							({'&nbsp;': ' ', '&amp;': '&', '&quot;': '"', '&lt;': '<', '&gt;': '>', '&#39;': "'"})[
								entity
							] || '',
					),
			);
		const licenseUrl = value('LicenseUrl');
		const licensed =
			/^https?:\/\/creativecommons\.org\/licenses\/(?:by|by-sa)\/(?:[134]\.0|2\.[015])(?:\/[a-z-]+)?\/?$/i.test(
				licenseUrl,
			);
		const publicDomain =
			/^https?:\/\/creativecommons\.org\/publicdomain\/(?:zero|mark)\/1\.0\/?$/i.test(licenseUrl) ||
			(!licenseUrl && value('Copyrighted').toLowerCase() === 'false');
		const attribution = plain('Attribution') || plain('Artist');
		if ((!licensed && !publicDomain) || (licensed && !attribution)) return;
		const license = plain('LicenseShortName') || (publicDomain ? 'Public domain' : '');
		if (!license) return;
		const copyright = plain('CopyrightHolder') || plain('CopyrightNotice');
		const credit = plain('Credit');
		const title =
			plain('ObjectName') || (typeof page.title === 'string' ? page.title.replace(/^File:/i, '') : file);
		const portrait = {
			url: image.thumburl || image.url,
			source: image.descriptionurl,
			catalog,
			title,
			...(attribution && {attribution}),
			...(credit && credit !== attribution && {credit}),
			...(copyright && {copyright}),
			license,
			...(licenseUrl && {licenseUrl}),
		};
		return isPortrait(portrait) &&
			Text.webHost(portrait.url) === 'upload.wikimedia.org' &&
			Text.webHost(portrait.source) === 'commons.wikimedia.org'
			? portrait
			: undefined;
	} catch {
		return;
	}
}
