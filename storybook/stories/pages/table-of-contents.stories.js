import { fixtureStory, overviewStory } from '../lib/fixture.js';

export default { title: 'Pages/Table of contents' };

export const Overview = overviewStory( 'Table of contents', 't269/page-toc-long-form', 't269/page-toc-evidence' );
export const LongFormRail = fixtureStory( 't269/page-toc-long-form', { viewport: 'w1280', scheme: 'light' } );
export const EvidenceRail = fixtureStory( 't269/page-toc-evidence', { viewport: 'w1760', scheme: 'dark' } );
export const EvidenceInPage = fixtureStory( 't269/page-toc-evidence', { viewport: 'w1280', scheme: 'light' } );
export const EvidencePhone = fixtureStory( 't269/page-toc-evidence', { viewport: 'w390', scheme: 'dark' } );
