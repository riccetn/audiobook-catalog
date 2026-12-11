import {bindings, defineConfig} from 'cf/config';

export default defineConfig({
	worker: {
		// Keep the existing workers.dev address.
		name: 'audiobook-catalog-proxy',
		entrypoint: 'server/worker.ts',
		compatibilityDate: '2026-10-01',
		workersDev: true,
		// Preserve .html URLs for the service worker. The Worker serves index.html at / through ASSETS.
		assets: {htmlHandling: 'none'},
		env: {
			ASSETS: bindings.assets(),
			ALLOWED_ORIGINS: bindings.text('https://riccetn.github.io, http://127.0.0.1:8000, http://localhost:8000'),
			// cf deploy uses the existing database by name or creates it on the first deploy.
			SYNC_DB: bindings.d1({name: 'audiobook-catalog-sync'}),
		},
	},
});
