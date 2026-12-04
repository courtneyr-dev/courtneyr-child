<?php
/**
 * Title: Watch sources
 * Slug: courtneyr-child/cr-watch-sources
 * Categories: cr-indieweb
 * Description: Where to watch or look up a watch post: the service link and the IMDb and TMDb pages, read from Post Kinds bindings (post-kinds/kind-meta key url; post-kinds-indieweb/kind-meta keys watch_service_label, watch_imdb_url and watch_tmdb_url). A link with no stored value stays hidden, and so does the row when none is stored.
 * Inserter: yes
 *
 * @package CourtneyrChild
 */

?>
<!-- wp:group {"metadata":{"name":"Watch sources"},"lock":{"move":true,"remove":true},"className":"cr-watch-sources","layout":{"type":"flex","flexWrap":"wrap","verticalAlignment":"center"}} -->
<div class="wp-block-group cr-watch-sources"><!-- wp:paragraph {"className":"cr-watch-sources__label"} -->
<p class="cr-watch-sources__label"><?php esc_html_e( 'Watch / find it', 'courtneyr-child' ); ?></p>
<!-- /wp:paragraph -->

<!-- wp:buttons {"className":"cr-watch-sources__links"} -->
<div class="wp-block-buttons cr-watch-sources__links"><!-- wp:button {"className":"is-style-cr-button-outline cr-watch-sources__link","metadata":{"bindings":{"url":{"source":"post-kinds/kind-meta","args":{"key":"url"}},"text":{"source":"post-kinds-indieweb/kind-meta","args":{"key":"watch_service_label"}}}}} -->
<div class="wp-block-button is-style-cr-button-outline cr-watch-sources__link"><a class="wp-block-button__link wp-element-button"><?php esc_html_e( 'Watch', 'courtneyr-child' ); ?></a></div>
<!-- /wp:button -->

<!-- wp:button {"className":"is-style-cr-button-outline cr-watch-sources__link","metadata":{"bindings":{"url":{"source":"post-kinds-indieweb/kind-meta","args":{"key":"watch_imdb_url"}}}}} -->
<div class="wp-block-button is-style-cr-button-outline cr-watch-sources__link"><a class="wp-block-button__link wp-element-button">IMDb</a></div>
<!-- /wp:button -->

<!-- wp:button {"className":"is-style-cr-button-outline cr-watch-sources__link","metadata":{"bindings":{"url":{"source":"post-kinds-indieweb/kind-meta","args":{"key":"watch_tmdb_url"}}}}} -->
<div class="wp-block-button is-style-cr-button-outline cr-watch-sources__link"><a class="wp-block-button__link wp-element-button">TMDb</a></div>
<!-- /wp:button --></div>
<!-- /wp:buttons --></div>
<!-- /wp:group -->
