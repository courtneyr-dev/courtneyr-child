<?php
/**
 * Title: Game shelf
 * Slug: courtneyr-child/cr-game-shelf
 * Categories: cr-loops
 * Viewport Width: 1200
 * Description: Games from the catalog, as a collection cabinet. Renders nothing without Post Kinds or a public record.
 * Inserter: false
 *
 * @package CourtneyrChild
 */

declare( strict_types = 1 );
?>
<!-- wp:group {"tagName":"section","metadata":{"name":"Game shelf"},"anchor":"games","className":"cr-game-shelf","layout":{"type":"constrained"}} -->
<section id="games" class="wp-block-group cr-game-shelf">
	<!-- wp:heading {"className":"cr-game-shelf__heading"} -->
	<h2 class="wp-block-heading cr-game-shelf__heading"><?php esc_html_e( 'Games', 'courtneyr-child' ); ?></h2>
	<!-- /wp:heading -->

	<!-- wp:group {"metadata":{"name":"Game cabinet"},"className":"is-style-cr-cabinet cr-game-shelf__cabinet","layout":{"type":"default"}} -->
	<div class="wp-block-group is-style-cr-cabinet cr-game-shelf__cabinet"></div>
	<!-- /wp:group -->
</section>
<!-- /wp:group -->
