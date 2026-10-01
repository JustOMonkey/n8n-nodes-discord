import { createRequire } from 'node:module';
import { defineConfig } from 'vitest/config';

const require = createRequire(import.meta.url);

export default defineConfig({
	resolve: {
		alias: {
			// Use the CommonJS build n8n itself loads; its ESM build ships sourcemaps without sources.
			'n8n-workflow': require.resolve('n8n-workflow'),
		},
	},
	test: {
		include: ['test/**/*.test.ts'],
		environment: 'node',
	},
});
