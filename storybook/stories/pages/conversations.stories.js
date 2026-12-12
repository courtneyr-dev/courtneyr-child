import { fixtureStory, overviewStory } from '../lib/fixture.js';

export default { title: 'Pages/Conversations on courtneyr.dev' };

export const Overview = overviewStory( 'Chat Log and social replies with the child theme', 'conversations/page-chat', 'conversations/page-social-replies', 'conversations/page-social-x-only' );
export const ChatLogDesktopLight = fixtureStory( 'conversations/page-chat', { viewport: 'w1280', scheme: 'light' } );
export const ChatLogDesktopDark = fixtureStory( 'conversations/page-chat', { viewport: 'w1280', scheme: 'dark' } );
export const ChatLogPhoneLight = fixtureStory( 'conversations/page-chat', { viewport: 'w390', scheme: 'light' } );
export const ChatLogPhoneDark = fixtureStory( 'conversations/page-chat', { viewport: 'w390', scheme: 'dark' } );
export const MixedRepliesDesktopLight = fixtureStory( 'conversations/page-social-replies', { viewport: 'w1280', scheme: 'light' } );
export const MixedRepliesDesktopDark = fixtureStory( 'conversations/page-social-replies', { viewport: 'w1280', scheme: 'dark' } );
export const MixedRepliesPhoneLight = fixtureStory( 'conversations/page-social-replies', { viewport: 'w390', scheme: 'light' } );
export const MixedRepliesPhoneDark = fixtureStory( 'conversations/page-social-replies', { viewport: 'w390', scheme: 'dark' } );
export const XOnlyDesktopLight = fixtureStory( 'conversations/page-social-x-only', { viewport: 'w1280', scheme: 'light' } );
export const XOnlyDesktopDark = fixtureStory( 'conversations/page-social-x-only', { viewport: 'w1280', scheme: 'dark' } );
export const XOnlyPhoneLight = fixtureStory( 'conversations/page-social-x-only', { viewport: 'w390', scheme: 'light' } );
export const XOnlyPhoneDark = fixtureStory( 'conversations/page-social-x-only', { viewport: 'w390', scheme: 'dark' } );
