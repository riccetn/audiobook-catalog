import {globSync, rmSync} from 'node:fs';

// Keep the checked-in icons and manifest in public/.
const outputs = [
	'public/*.html',
	'public/*.js',
	'public/*.js.map',
	'public/styles.css',
	'public/modules',
	'public/vendor',
	'public/fonts',
	'public/api',
	'api-docs/out',
];
for (const path of globSync(outputs)) rmSync(path, {recursive: true, force: true});
