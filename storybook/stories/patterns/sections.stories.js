import theme from '../../theme-tokens-and-variations.json';
import { fixtureStory, overviewStory } from '../lib/fixture.js';

export default { title: 'Patterns/Sections' };

const fixtures = overviewStory( 'Sections', 't269/pattern-cr-hero-display', 't269/pattern-cr-home-newsletter-reasons', 't269/pattern-cr-home-field-notes' );

export const Overview = {
	...fixtures,
	render: () => {
		const overview = fixtures.render();
		const section = document.createElement( 'section' );
		const heading = document.createElement( 'h2' );
		heading.textContent = 'Theme section styles';
		const widths = document.createElement( 'p' );
		const { contentSize, wideSize } = theme.tokens.settings.layout;
		widths.textContent = `This Storybook checkout uses a ${ contentSize } content width and a ${ wideSize } wide width.`;
		const styles = document.createElement( 'ul' );
		const sections = Object.entries( theme.tokens.partials ).filter( ( [ file ] ) => file.startsWith( 'styles/sections/' ) );
		for ( const [ file, partial ] of sections ) {
			const blocks = theme.variations.filter( ( row ) => row.sources.includes( file ) ).map( ( row ) => row.block );
			const entry = document.createElement( 'li' );
			entry.textContent = `${ partial.title } (${ blocks.join( ', ' ) })`;
			styles.append( entry );
		}
		section.append( heading, widths, styles );
		overview.append( section );
		return overview;
	},
};
export const HeroDisplay = fixtureStory( 't269/pattern-cr-hero-display' );
export const NewsletterReasons = fixtureStory( 't269/pattern-cr-home-newsletter-reasons' );
export const FieldNotes = fixtureStory( 't269/pattern-cr-home-field-notes' );
