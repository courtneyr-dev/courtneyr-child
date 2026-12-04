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
		section.append( heading );
		const { contentSize, wideSize } = theme.tokens.settings?.layout ?? {};
		if ( contentSize || wideSize ) {
			const widths = document.createElement( 'p' );
			const configured = [
				contentSize && `${ contentSize } content width`,
				wideSize && `${ wideSize } wide width`,
			].filter( Boolean );
			widths.textContent = `Configured layout widths include ${ configured.join( ' and ' ) }.`;
			section.append( widths );
		}
		const styles = document.createElement( 'ul' );
		const sections = Object.entries( theme.tokens.partials ).filter( ( [ file ] ) => file.startsWith( 'styles/sections/' ) );
		for ( const [ file, partial ] of sections ) {
			const blocks = theme.variations.filter( ( row ) => row.sources.includes( file ) ).map( ( row ) => row.block );
			const entry = document.createElement( 'li' );
			entry.textContent = `${ partial.title } (${ blocks.join( ', ' ) })`;
			styles.append( entry );
		}
		section.append( styles );
		overview.append( section );
		return overview;
	},
};
export const HeroDisplay = fixtureStory( 't269/pattern-cr-hero-display' );
export const NewsletterReasons = fixtureStory( 't269/pattern-cr-home-newsletter-reasons' );
export const FieldNotes = fixtureStory( 't269/pattern-cr-home-field-notes' );
