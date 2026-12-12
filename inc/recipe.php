<?php
/**
 * Recipes (PKIW #229): a ring-binder archive, a binder-page single and a
 * 3x5 card on the Stream.
 *
 * WP Recipe Maker owns the recipe and its card when it runs; Post Kinds
 * reads the picture, course and time from it as a page renders and falls
 * back to the post for a recipe with no recipe card. This file decides
 * what the archive shows:
 *
 *   Archive  four recipe cards to a page, two on each leaf of the binder.
 *            A card is the picture, the h2 title link and the course and
 *            time. The badge, kind label, date, excerpt and "Read more"
 *            are cut from the markup and stay off the archive. Course tabs
 *            and the A-Z tab are links to the same archive, filtered or
 *            reordered by ordinary query vars, so the pager keeps them.
 *   Single   one sheet of binder paper behind the post header, the
 *            featured image and the content. The recipe plugin's card is
 *            the theme's cr-binder template, without the name or picture
 *            the page already shows. A recipe post with no recipe card
 *            keeps the default single.
 *   Stream   a 3x5 card: picture, kind label, h2 title link, course and
 *            time, "Read more". No date, no excerpt.
 *
 * assets/css/cr-recipe.css paints it.
 *
 * @package CourtneyrChild
 */

declare( strict_types = 1 );

namespace Courtneyr\Child\Recipe;

use function Courtneyr\Child\HomeSections\is_stream_surface;
use function Courtneyr\Child\MediaShelf\cut_elements;

if ( ! defined( 'ABSPATH' ) ) {
	exit;
}

/**
 * Recipes per archive page: two cards on each leaf of the open binder.
 */
const BINDER_SIZE = 4;

/**
 * Is this the recipe archive?
 *
 * @return bool
 */
function is_binder(): bool {
	return \is_tax( 'kind', 'recipe' );
}

/**
 * Block style the binder's pattern gives its stream card.
 *
 * The editor asks the server for each card on its own, with no archive
 * query behind the request. The style travels with the block, so the card
 * is cut the same way in the Site Editor as on the archive.
 */
const BINDER_CARD_STYLE = 'is-style-cr-binder-card';

/**
 * Is this stream card one of the binder's?
 *
 * @param array<string, mixed> $block Parsed stream-card block.
 * @return bool
 */
function is_binder_card( array $block ): bool {
	return is_binder() || false !== strpos( (string) ( $block['attrs']['className'] ?? '' ), BINDER_CARD_STYLE );
}

/**
 * Name the card style, so the editor lists it for the stream card.
 *
 * @return void
 */
function register_card_style(): void {
	if ( function_exists( 'register_block_style' ) ) {
		register_block_style(
			'post-kinds-indieweb/stream-card',
			array(
				'name'  => 'cr-binder-card',
				'label' => __( 'Recipe binder card', 'courtneyr-child' ),
			)
		);
	}
}
add_action( 'init', __NAMESPACE__ . '\\register_card_style' );

/**
 * The WP Recipe Maker template this theme ships: wprm-templates/recipe/cr-binder/.
 */
const TEMPLATE = 'cr-binder';

/**
 * The recipe a post embeds, as Post Kinds reads it from the recipe plugin.
 *
 * @param int $post_id Post ID.
 * @return array<string, mixed>|null Recipe values, or null with no recipe plugin or no recipe card.
 */
function post_recipe( int $post_id ): ?array {
	if ( ! class_exists( '\\PKIW\\Integrations\\WP_Recipe_Maker' ) || ! method_exists( '\\PKIW\\Integrations\\WP_Recipe_Maker', 'get_post_recipe' ) ) {
		return null;
	}

	return \PKIW\Integrations\WP_Recipe_Maker::get_post_recipe( $post_id );
}

/**
 * Is this the single view of a recipe post that holds a recipe card?
 *
 * A recipe post with no card keeps the default single.
 *
 * @return bool
 */
function is_recipe_single(): bool {
	return \is_singular( 'post' ) && \has_term( 'recipe', 'kind', \get_queried_object_id() ) && null !== post_recipe( (int) \get_queried_object_id() );
}

/**
 * Fill the binder: the recipe archive pages by BINDER_SIZE, and the Site
 * Editor previews it at that size (inc/theme-supports.php applies both).
 *
 * The card-grid size of 5 would leave a fifth card with no place on the
 * spread.
 *
 * @param array<string, int> $sizes Kind slug => posts per page.
 * @return array<string, int>
 */
function page_size( $sizes ): array {
	$sizes           = is_array( $sizes ) ? $sizes : array();
	$sizes['recipe'] = BINDER_SIZE;
	return $sizes;
}
add_filter( 'courtneyr_child_kind_archive_page_sizes', __NAMESPACE__ . '\\page_size' );

/**
 * Load the recipe paint where a recipe can appear.
 *
 * @return void
 */
function enqueue_styles(): void {
	if ( ! is_admin() && ! is_binder() && ! is_recipe_single() && ! is_stream_surface() ) {
		return;
	}
	wp_enqueue_style(
		'courtneyr-recipe',
		COURTNEYR_CHILD_URI . '/assets/css/cr-recipe.css',
		array(),
		COURTNEYR_CHILD_VERSION
	);
}
add_action( 'enqueue_block_assets', __NAMESPACE__ . '\\enqueue_styles' );

/**
 * Print one course on a recipe card: the archive's course tab when the
 * recipe is filed under it, otherwise the recipe's first course.
 *
 * The plugin lists every course a recipe holds. A card names one, so a
 * two-course recipe on the Soup tab reads "Soup", not "Main Course, Soup".
 *
 * @param string         $html     Rendered stream card.
 * @param \WP_Block|null $instance Block instance.
 * @return string
 */
function first_course( string $html, $instance ): string {
	if ( false === strpos( $html, 'pk-recipe-course' ) || ! function_exists( '\\PKIW\\recipe_facts' ) ) {
		return $html;
	}

	$post_id = ( $instance instanceof \WP_Block && ! empty( $instance->context['postId'] ) ) ? (int) $instance->context['postId'] : (int) get_the_ID();
	$courses = \PKIW\recipe_facts( $post_id )['courses'] ?? array();
	if ( count( $courses ) < 2 ) {
		return $html;
	}

	$name = (string) $courses[0]['name'];
	$tab  = is_binder() ? sanitize_title( (string) get_query_var( 'pkiw_recipe_course' ) ) : '';
	foreach ( $courses as $course ) {
		if ( '' !== $tab && $tab === $course['slug'] ) {
			$name = (string) $course['name'];
		}
	}

	return (string) preg_replace_callback(
		'#(<span class="pk-recipe-course">)[^<]*(</span>)#',
		static fn( array $m ): string => $m[1] . esc_html( $name ) . $m[2],
		$html,
		1
	);
}

/**
 * Reduce a recipe to its binder card on the archive.
 *
 * What stays is the picture, the h2 title link and the course and time
 * line the plugin prints from the recipe. The stylesheet stretches the
 * title link over the card, so the card has one link and one name.
 *
 * @param string               $html     Rendered stream card.
 * @param array<string, mixed> $block    Parsed block.
 * @param \WP_Block|null       $instance Block instance.
 * @return string
 */
function binder_card( string $html, array $block, $instance ): string {
	static $position = 0;

	if ( ! is_binder_card( $block ) || false === strpos( $html, 'pk-card' ) ) {
		return $html;
	}

	$cuts = array(
		array( 'div', 'pk-badge' ),
		array( 'span', 'pk-kindlabel' ),
		array( 'p', 'pk-stream-date' ),
		array( 'p', 'pk-excerpt' ),
		array( 'div', 'pk-meta' ),
	);
	foreach ( $cuts as $cut ) {
		$html = cut_elements( $html, $cut[0], $cut[1] );
	}

	$has_picture = false !== strpos( $html, 'pk-media' );
	$classes     = 'cr-recipe-card ' . ( $has_picture ? 'has-picture' : 'cr-recipe-card--no-picture' );
	$html        = (string) preg_replace( '/(<article\b[^>]*\bclass=")/', '$1' . $classes . ' ', $html, 1 );
	$html        = first_course( $html, $instance );

	// The list fills the left leaf first, so cards 0 and 2 are the top card
	// of each leaf: the first row on every page. Load their pictures now.
	if ( $has_picture && in_array( $position % BINDER_SIZE, array( 0, 2 ), true ) ) {
		$html = (string) preg_replace( '/(<img\b[^>]*?)\sloading="lazy"/', '$1 loading="eager" fetchpriority="high"', $html, 1 );
	}
	++$position;

	return $html;
}
add_filter( 'render_block_post-kinds-indieweb/stream-card', __NAMESPACE__ . '\\binder_card', 10, 3 );

/**
 * A recipe on the Stream: a 3x5 card.
 *
 * What stays is the picture, the kind label, the h2 title link and the
 * course and time line. The date, the excerpt and "Read more" are cut: the
 * card is for scanning, both texts are on the single, and the stylesheet
 * stretches the title link over the card, so the card has one link.
 *
 * @param string               $html     Rendered stream card.
 * @param array<string, mixed> $block    Parsed block.
 * @param \WP_Block|null       $instance Block instance.
 * @return string
 */
function stream_card( string $html, array $block, $instance ): string {
	if ( is_binder_card( $block ) || ! is_stream_surface() || 1 !== preg_match( '/<article\b[^>]*\bclass="[^"]*(?<![\w-])k-recipe(?![\w-])/', $html ) ) {
		return $html;
	}

	$cuts = array(
		array( 'div', 'pk-badge' ),
		array( 'p', 'pk-stream-date' ),
		array( 'p', 'pk-excerpt' ),
		array( 'div', 'pk-meta' ),
	);
	foreach ( $cuts as $cut ) {
		$html = cut_elements( $html, $cut[0], $cut[1] );
	}

	$classes = 'cr-recipe-stream ' . ( false !== strpos( $html, 'pk-media' ) ? 'has-picture' : 'cr-recipe-stream--no-picture' );

	return first_course( (string) preg_replace( '/(<article\b[^>]*\bclass=")/', '$1' . $classes . ' ', $html, 1 ), $instance );
}
add_filter( 'render_block_post-kinds-indieweb/stream-card', __NAMESPACE__ . '\\stream_card', 10, 3 );

/**
 * Mark the single view of a recipe for the stylesheet.
 *
 * @param string[] $classes Body classes.
 * @return string[]
 */
function body_class( array $classes ): array {
	if ( is_recipe_single() ) {
		$classes[] = 'cr-recipe-single';
	}
	return $classes;
}
add_filter( 'body_class', __NAMESPACE__ . '\\body_class' );

/**
 * Use the theme's binder template for recipes, unless the site chose one.
 *
 * WP Recipe Maker finds the template in this theme's wprm-templates/
 * folder; this only makes it the default. A template, print template or
 * stylesheet placement the site set in the plugin's settings is kept.
 *
 *  - Printing stays on one of the plugin's own templates: the print page
 *    is the plugin's page, outside this theme and its tokens.
 *  - Template styles print with the recipe, not in the head of every page.
 *
 * @param mixed $settings Stored WP Recipe Maker settings.
 * @return mixed
 */
function recipe_plugin_settings( $settings ) {
	if ( ! is_array( $settings ) ) {
		return $settings;
	}

	$defaults = array(
		'default_recipe_template_modern' => TEMPLATE,
		'default_print_template_modern'  => 'meadow',
		'recipe_templates_in_footer'     => true,
		'snippet_templates_in_footer'    => true,
	);
	foreach ( $defaults as $key => $value ) {
		if ( ! array_key_exists( $key, $settings ) ) {
			$settings[ $key ] = $value;
		}
	}

	return $settings;
}
add_filter( 'wprm_settings', __NAMESPACE__ . '\\recipe_plugin_settings' );

/**
 * Keep the binder columns when the recipe or its print template needs the list.
 *
 * @param array<string, string>|string $atts    Unused shortcode attributes.
 * @param string|null                  $content Original WPRM binder columns.
 * @return string
 */
function binder_layout( array|string $atts, ?string $content = null ): string {
	$content = $content ?? '';
	$context = '\WPRM_Template_Shortcodes::get_recipe_context';
	if ( ! is_callable( $context ) || ! function_exists( '\PKIW\render_recipe_matrix' ) ) {
		return do_shortcode( $content );
	}

	list( $recipe_id, , $for_print ) = $context();
	if ( ! $recipe_id || $for_print ) {
		return do_shortcode( $content );
	}

	$section_title = static function ( array $model ): array {
		$model['recipe_name'] = __( 'Ingredients and instructions', 'courtneyr-child' );
		return $model;
	};

	add_filter( 'pkiw_recipe_matrix_model', $section_title );
	try {
		$layout = \PKIW\render_recipe_matrix( (int) $recipe_id, array( 'classic_content' => $content ) );
	} finally {
		remove_filter( 'pkiw_recipe_matrix_model', $section_title );
	}

	$tags = new \WP_HTML_Tag_Processor( $layout );
	if ( ! $tags->next_tag( array( 'class_name' => 'pkiw-recipe-matrix' ) ) ) {
		return $layout;
	}

	if ( $tags->next_tag( array( 'class_name' => 'pkiw-recipe-matrix__classic' ) ) ) {
		$tags->remove_attribute( 'hidden' );
	}

	wp_enqueue_style(
		'courtneyr-recipe-matrix',
		COURTNEYR_CHILD_URI . '/assets/css/cr-recipe-matrix.css',
		array( 'pkiw-recipe-matrix' ),
		COURTNEYR_CHILD_VERSION
	);
	enhance_binder_layout();

	return '<div class="cr-binder-recipe__matrix">' . $tags->get_updated_html()
		. '<p class="cr-binder-recipe__matrix-hint" hidden>'
		. esc_html__( 'Scroll horizontally to see more stages.', 'courtneyr-child' )
		. '</p></div>';
}

/**
 * Keep one WPRM equipment section in the active layout and flag scrollable tables.
 */
function enhance_binder_layout(): void {
	static $added = false;
	if ( $added ) {
		return;
	}

	$added = wp_add_inline_script(
		'pkiw-recipe-matrix',
		<<<'JS'
		(() => {
			for (const layout of document.querySelectorAll('.cr-binder-recipe__matrix')) {
				const matrix = layout.querySelector('.pkiw-recipe-matrix');
				const toolbar = matrix.querySelector('.pkiw-recipe-matrix__toolbar');
				if (!toolbar || toolbar.hidden) {
					continue;
				}
				matrix.querySelector('.pkiw-recipe-matrix__classic').hidden = matrix.dataset.activeView === 'matrix';
				const region = matrix.querySelector('.pkiw-recipe-matrix__scroll');
				const hint = layout.querySelector('.cr-binder-recipe__matrix-hint');
				const equipment = matrix.querySelector('.wprm-recipe-equipment-container');
				const column = equipment?.parentElement;

				hint.id = matrix.querySelector('.pkiw-recipe-matrix__panel').id + '-scroll-hint';
				region.before(hint);
				const syncScrollHint = () => {
					const overflows = region.scrollWidth > region.clientWidth;
					hint.hidden = !overflows;
					if (overflows) {
						region.setAttribute('aria-describedby', hint.id);
					} else {
						region.removeAttribute('aria-describedby');
					}
				};
				if (typeof ResizeObserver === 'function') {
					const observer = new ResizeObserver(syncScrollHint);
					observer.observe(region);
					observer.observe(region.querySelector('table'));
				} else {
					syncScrollHint();
					window.addEventListener('resize', syncScrollHint);
				}

				if (equipment) {
					const placeEquipment = () => {
						const destination = matrix.dataset.activeView === 'matrix' ? matrix : column;
						if (equipment.parentElement !== destination) {
							destination.append(equipment);
						}
					};
					new MutationObserver(placeEquipment).observe(matrix, { attributeFilter: ['data-active-view'] });
					placeEquipment();
				}
			}
		})();
		JS
	);
}
add_shortcode( 'cr-binder-recipe-layout', __NAMESPACE__ . '\binder_layout' );

/**
 * The recipe a WP Recipe Maker print URL names, or 0.
 *
 * Reads the URL the way the plugin's print_page() does: the print slug,
 * then a recipe ID or slug, with or without a leading "recipe" segment.
 * Lists, collections and shopping lists are not single-recipe URLs.
 *
 * @param string $uri Request URI.
 * @return int|null Recipe ID, 0 for a missing recipe, or null for another route.
 */
function print_request_recipe_id( string $uri ): ?int {
	if ( ! class_exists( '\\WPRM_Print' ) ) {
		return null;
	}
	$slug = \WPRM_Print::slug();
	$at   = false;
	foreach ( array( '/' . $slug . '/', '/' . $slug . '=', '?' . $slug . '/', '?' . $slug . '=' ) as $needle ) {
		$found = strpos( $uri, $needle );
		if ( false !== $found && ( false === $at || $found < $at[0] ) ) {
			$at = array( $found, strlen( $needle ) );
		}
	}
	$rest = false === $at ? '' : substr( $uri, $at[0] + $at[1] );
	if ( '' === $rest ) {
		return null;
	}
	$args    = explode( '/', str_replace( array( '?', '&' ), '/', $rest ) );
	$options = apply_filters( 'wprm_print_arg_options', array( 'recipe', 'recipes', 'collection', 'shopping-list' ) ); // phpcs:ignore WordPress.NamingConventions.PrefixAllGlobals.NonPrefixedHooknameFound -- Use WP Recipe Maker's route list.
	if ( '' === $args[0] || ( 'recipe' !== $args[0] && in_array( $args[0], $options, true ) ) ) {
		return null;
	}
	$name = 'recipe' === $args[0] ? ( $args[1] ?? '' ) : $args[0];
	if ( '' === $name ) {
		return 0;
	}
	if ( ctype_digit( $name ) && 'wprm_recipe' === get_post_type( (int) $name ) ) {
		return (int) $name;
	}
	foreach ( array( 'wprm-' . $name, $name ) as $path ) {
		$recipe = get_page_by_path( $path, OBJECT, 'wprm_recipe' );
		if ( $recipe instanceof \WP_Post ) {
			return $recipe->ID;
		}
		// The plugin tries a name query next, which WordPress sanitizes ("slug!" finds "slug").
		$named = get_posts(
			array(
				'name'             => $path,
				'post_type'        => 'wprm_recipe',
				'post_status'      => 'any',
				'numberposts'      => 1,
				'orderby'          => 'ID',
				'order'            => 'ASC',
				'fields'           => 'ids',
				'suppress_filters' => true,
				'no_found_rows'    => true,
			)
		);
		if ( ! empty( $named ) ) {
			return (int) $named[0];
		}
	}
	// The plugin reads what is left with intval(), so "168abc" prints recipe 168.
	$id = (int) $name;
	return $id > 0 && 'wprm_recipe' === get_post_type( $id ) ? $id : 0;
}

/**
 * True when a single print URL names a missing or locked recipe.
 *
 * @param string $uri Request URI.
 * @return bool
 */
function unavailable_print_request( string $uri ): bool {
	$recipe_id = print_request_recipe_id( $uri );
	if ( null === $recipe_id || 0 === $recipe_id ) {
		return 0 === $recipe_id;
	}
	$parent_id = (int) get_post_meta( $recipe_id, 'wprm_parent_post_id', true );
	return $parent_id > 0 && post_password_required( $parent_id );
}

/**
 * Use the site's 404 for missing and locked single-recipe print requests.
 *
 * The plugin prints that page from its own init callback and exits, so
 * template_redirect never runs for it. A post that is not publicly
 * viewable prints none of its card facts, and the recipe card is one:
 * until the visitor enters the post's password, the print URL answers
 * 404 instead. The unhook runs at priority 9, before the plugin's 10.
 */
function stop_unavailable_print(): void {
	$uri = isset( $_SERVER['REQUEST_URI'] ) ? (string) wp_unslash( $_SERVER['REQUEST_URI'] ) : ''; // phpcs:ignore WordPress.Security.ValidatedSanitizedInput.InputNotSanitized -- parsed, never output.
	if ( ! unavailable_print_request( $uri ) ) {
		return;
	}
	remove_action( 'init', array( 'WPRM_Print', 'print_page' ) );
	add_action( 'template_redirect', __NAMESPACE__ . '\\send_print_404', 0 );
}
add_action( 'init', __NAMESPACE__ . '\\stop_unavailable_print', 9 );

/**
 * Answer the print URL with the site's 404 before canonical redirects run.
 */
function send_print_404(): void {
	global $wp_query;
	add_filter( 'redirect_canonical', '__return_false' );
	$wp_query->set_404();
	status_header( 404 );
	nocache_headers();
}

/**
 * The recipe's summary and the plugin's print link, under the H1.
 *
 * The post title is the page heading, so the template leaves the recipe
 * name out. The summary and the print link sit with the title, beside
 * the picture. The print link is the plugin's own shortcode: it builds
 * the URL and decides who may print.
 *
 * @param string               $html  Rendered block.
 * @param array<string, mixed> $block Parsed block.
 * @return string
 */
function add_title_lede( string $html, array $block ): string {
	if ( 'core/post-title' !== ( $block['blockName'] ?? '' ) || ! is_recipe_single() || get_the_ID() !== get_queried_object_id() ) {
		return $html;
	}
	// A password-protected recipe shows its title and the password form only.
	$recipe = post_password_required( (int) get_the_ID() ) ? null : post_recipe( (int) get_the_ID() );
	if ( null === $recipe ) {
		return $html;
	}

	$out     = '';
	$summary = trim( (string) ( $recipe['summary'] ?? '' ) );
	if ( '' !== $summary ) {
		$out .= '<p class="cr-recipe__summary">' . esc_html( $summary ) . '</p>';
	}

	$print = trim( do_shortcode( '[wprm-recipe-print id="' . (int) $recipe['id'] . '" style="button" icon="printer" text_color="var(--cr-russian-violet)" icon_color="var(--cr-russian-violet)" button_color="var(--cr-ut-orange)" border_color="var(--cr-russian-violet)" border_radius="0px" horizontal_padding="var(--cr-space-lg)" vertical_padding="var(--cr-space-sm)" text_style="bold"]' ) );
	if ( '' !== $print ) {
		$out .= '<p class="cr-recipe__actions">' . $print . '</p>';
	}

	return $html . $out;
}
add_filter( 'render_block', __NAMESPACE__ . '\\add_title_lede', 20, 2 );
