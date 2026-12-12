import { expect } from 'storybook/test';
import { fixtureStory, overviewStory } from '../lib/fixture.js';

async function checkConversation( { canvasElement, parameters } ) {
	if ( parameters.overview ) return;
	if ( parameters.fixture === 'conversations/page-chat' ) {
		for ( const [ display, name ] of [ [ 'bubbles', 'Chat conversation' ], [ 'irc', 'Chat conversation 2' ] ] ) {
			const logs = canvasElement.querySelectorAll( '.chatlog--' + display );
			await expect( logs ).toHaveLength( 1 );
			await expect( logs[ 0 ] ).toHaveAttribute( 'role', 'region' );
			await expect( logs[ 0 ] ).toHaveAccessibleName( name );
			const messages = logs[ 0 ].querySelectorAll( '.chatlog-message .chatlog-body' );
			await expect( messages ).toHaveLength( 2 );
			await expect( messages[ 0 ] ).toHaveTextContent( 'When do we meet?' );
			await expect( messages[ 1 ] ).toHaveTextContent( 'On Saturday after lunch.' );
			for ( const message of messages ) await expect( message ).toBeVisible();
		}
		return;
	}

	const mixed = parameters.fixture === 'conversations/page-social-replies';
	const comments = canvasElement.querySelectorAll( 'li[id^="comment-"]' );
	await expect( comments ).toHaveLength( mixed ? 3 : 1 );
	await expect( new Set( [ ...comments ].map( ( comment ) => comment.id ) ).size ).toBe( comments.length );
	const sources = { x: 'https://x.com/sam_example/status/1' };
	if ( mixed ) sources.linkedin = 'https://www.linkedin.com/feed/update/urn:li:activity:7000000000000000001/';
	for ( const [ provider, source ] of Object.entries( sources ) ) {
		const replies = canvasElement.querySelectorAll( 'li[id^="comment-"].swi-provider-' + provider );
		await expect( replies ).toHaveLength( 1 );
		const links = replies[ 0 ].querySelectorAll( '.swi-source-label a' );
		await expect( links ).toHaveLength( 1 );
		await expect( links[ 0 ] ).toHaveAttribute( 'href', source );
		await expect( links[ 0 ] ).toBeVisible();
	}
	const plain = [ ...comments ].filter( ( comment ) => ! comment.matches( '[class*="swi-provider-"]' ) );
	await expect( plain ).toHaveLength( mixed ? 1 : 0 );
	if ( mixed ) {
		await expect( plain[ 0 ] ).toHaveTextContent( 'Pat Plain' );
		await expect( plain[ 0 ].querySelector( '.swi-source-label' ) ).toBeNull();
	}
}

export default { title: 'Pages/Conversations on courtneyr.dev', play: checkConversation };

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
