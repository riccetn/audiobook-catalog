import {defineWranglerConfig} from 'wrangler/experimental-config';

// Build settings for the bundler used by cf.
export default defineWranglerConfig({
	assetsDirectory: './public',
	types: {generate: false},
});
