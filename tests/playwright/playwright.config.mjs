// `npm run captures`: eleven routes at 390 and 1280 px, light and dark, saved to
// tests/output/captures/. Needs a running site, so it stays out of CI (docs/testing.md).
import { defineConfig } from '@playwright/test';
import { BASE_URL, assertLocalTarget } from '../routes.mjs';

assertLocalTarget();

export default defineConfig( {
	testDir: '.',
	testMatch: process.env.CR_SPEC || 'captures.spec.mjs',
	outputDir: '../output/test-results',
	reporter: [ [ 'list' ] ],
	fullyParallel: true,
	workers: 4,
	retries: 0,
	timeout: 120000,
	use: { launchOptions: { ignoreDefaultArgs: [ '--hide-scrollbars' ] }, baseURL: BASE_URL, browserName: 'chromium', deviceScaleFactor: 1, ...( process.env.CR_USER_AGENT ? { userAgent: process.env.CR_USER_AGENT } : {} ) },
	projects: [ 390, 1280 ].flatMap( ( width ) =>
		[ 'light', 'dark' ].map( ( colorScheme ) => ( {
			name: `${ width }-${ colorScheme }`,
			use: { viewport: { width, height: width === 390 ? 844 : 800 }, colorScheme },
		} ) )
	),
} );
