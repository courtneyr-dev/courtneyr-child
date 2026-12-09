<?php
/**
 * Daymark Marks: who presents a Mark, and whether Marks join the Stream.
 *
 * Daymark 0.23.0 (jeffpaul/daymark 2391a762) renders a Mark's own permalink
 * through four filters: `post_class` adds `h-entry`, `the_title` wraps the
 * name, `the_content` (priority 8) wraps `e-content` and appends hidden
 * mf2 metadata (u-url, dt-published, u-in-reply-to/u-repost-of/u-like-of,
 * the author h-card), and `the_content` (priority 20) appends its visible
 * "Also on" receipt line. A block theme's single template never calls
 * `post_class()`, so when Post Kinds for IndieWeb leaves a Mark's
 * microformats to Daymark (`pkiw_daymark_marks[semantics] = daymark`), that
 * markup had no h-entry root on this theme and parsed as no entry at all.
 *
 * Two site choices, stored in one option and set on Settings > Reading:
 *
 * - `presentation`: `daymark` (default) keeps Daymark's markup and receipt
 *   line. `theme` drops Daymark's receipt line and prints the theme's own,
 *   which also carries the copies Outpost recorded, in place of Outpost's
 *   list (Outpost's `outpost_render_syndication_links` filter).
 *   When Post Kinds owns the Mark's microformats, it also drops Daymark's
 *   mf2 wrapper, whose u-url, dt-published, author and target Post Kinds
 *   already prints, and prints back the rest: the Mark's media, Bridgy
 *   Fed's link and a public Check In's coordinates. When Daymark owns them,
 *   its wrapper stays in both choices (nothing else would name the target).
 *   Either way, when Daymark's markup runs and no h-entry encloses it, the
 *   post content block becomes the h-entry root.
 * - `stream`: `include` (default) or `exclude` Marks from the Stream page's
 *   list and the homepage Stream lane. Single URLs, kind archives and feeds
 *   are unchanged; core decides visibility first, so the choice only ever
 *   removes a Mark from a list.
 *
 * Nothing registers while Daymark is inactive, so Mark meta it left behind
 * changes nothing. The Daymark app (`/daymark/`) is Daymark's own shell,
 * which never calls wp_head(); this file adds nothing to it. The theme
 * writes no post meta or terms.
 *
 * @package CourtneyrChild
 */

declare( strict_types = 1 );

namespace Courtneyr\Child\DaymarkMarks;

if ( ! defined( 'ABSPATH' ) ) {
	exit;
}

const OPTION    = 'courtneyr_child_daymark_marks';
const MARK_META = '_daymark_is_mark';
const CHOICES   = array(
	'presentation' => array( 'daymark', 'theme' ),
	'stream'       => array( 'include', 'exclude' ),
);

/**
 * Whether Daymark is running with the classes this file talks to.
 */
function daymark_active(): bool {
	return defined( 'DAYMARK_VERSION' ) && class_exists( 'Daymark_Microformats' ) && class_exists( 'Daymark_Syndication_Links' );
}

/**
 * The plugin defaults: Daymark presents its Marks, and Marks join the Stream.
 *
 * @return array{presentation: string, stream: string}
 */
function defaults(): array {
	return array(
		'presentation' => 'daymark',
		'stream'       => 'include',
	);
}

/**
 * Keep each known choice; anything missing or unknown keeps $base's value.
 *
 * @param mixed                      $value Raw value.
 * @param array<string, string>|null $base  Values to fall back on.
 * @return array{presentation: string, stream: string}
 */
function normalize( $value, ?array $base = null ): array {
	$base  = $base ?? defaults();
	$value = is_array( $value ) ? $value : array();
	$out   = array();
	foreach ( CHOICES as $choice => $allowed ) {
		$given          = isset( $value[ $choice ] ) && is_string( $value[ $choice ] ) ? $value[ $choice ] : '';
		$out[ $choice ] = in_array( $given, $allowed, true ) ? $given : (string) ( $base[ $choice ] ?? defaults()[ $choice ] );
	}
	return $out;
}

/**
 * The site's stored choices.
 *
 * @return array{presentation: string, stream: string}
 */
function settings(): array {
	return normalize( get_option( OPTION, array() ) );
}

/**
 * Sanitize a write: a partial or unknown value keeps the stored choices.
 *
 * @param mixed $value Submitted value.
 * @return array{presentation: string, stream: string}
 */
function sanitize( $value ): array {
	return normalize( $value, settings() );
}

/**
 * Register the option (REST-visible) while Daymark is active.
 */
function register_setting(): void {
	if ( ! daymark_active() ) {
		return;
	}
	\register_setting(
		'reading',
		OPTION,
		array(
			'type'              => 'object',
			'description'       => __( 'Who presents a Daymark Mark on its own page, and whether Marks appear in the Stream.', 'courtneyr-child' ),
			'default'           => defaults(),
			'sanitize_callback' => __NAMESPACE__ . '\\sanitize',
			'show_in_rest'      => array(
				'schema' => array(
					'type'                 => 'object',
					'additionalProperties' => false,
					'properties'           => array(
						'presentation' => array(
							'type' => 'string',
							'enum' => CHOICES['presentation'],
						),
						'stream'       => array(
							'type' => 'string',
							'enum' => CHOICES['stream'],
						),
					),
				),
			),
		)
	);
}
add_action( 'init', __NAMESPACE__ . '\\register_setting' );

/**
 * Settings > Reading: one section, two radio groups.
 */
function register_fields(): void {
	if ( ! daymark_active() ) {
		return;
	}
	add_settings_section(
		OPTION,
		__( 'Daymark Marks', 'courtneyr-child' ),
		static function (): void {
			echo '<p>' . esc_html__( 'Choose who presents a Mark on its own page, and whether Marks appear in the Stream. Single Mark pages, kind archives and feeds stay as they are.', 'courtneyr-child' ) . '</p>';
		},
		'reading'
	);
	$fields = array(
		'presentation' => array(
			'label'   => __( 'Mark presentation', 'courtneyr-child' ),
			'options' => array(
				'daymark' => __( 'Daymark: its own markup and “Also on” line', 'courtneyr-child' ),
				'theme'   => __( 'Theme: the theme’s markup and “Also posted on” line', 'courtneyr-child' ),
			),
		),
		'stream'       => array(
			'label'   => __( 'Marks in the Stream', 'courtneyr-child' ),
			'options' => array(
				'include' => __( 'Show Marks in the Stream', 'courtneyr-child' ),
				'exclude' => __( 'Leave Marks out of the Stream', 'courtneyr-child' ),
			),
		),
	);
	foreach ( $fields as $choice => $field ) {
		add_settings_field(
			OPTION . '-' . $choice,
			$field['label'],
			__NAMESPACE__ . '\\render_field',
			'reading',
			OPTION,
			array(
				'choice'  => $choice,
				'label'   => $field['label'],
				'options' => $field['options'],
			)
		);
	}
}
add_action( 'admin_init', __NAMESPACE__ . '\\register_fields' );

/**
 * One radio group in a fieldset with a screen-reader legend, as core's
 * Reading fields are.
 *
 * @param array{choice: string, label: string, options: array<string, string>} $args Field arguments.
 */
function render_field( array $args ): void {
	$current = settings()[ $args['choice'] ];
	echo '<fieldset><legend class="screen-reader-text"><span>' . esc_html( $args['label'] ) . '</span></legend>';
	foreach ( $args['options'] as $value => $label ) {
		printf(
			'<label><input type="radio" name="%1$s[%2$s]" value="%3$s"%4$s /> %5$s</label><br />',
			esc_attr( OPTION ),
			esc_attr( $args['choice'] ),
			esc_attr( $value ),
			checked( $current, $value, false ),
			esc_html( $label )
		);
	}
	echo '</fieldset>';
}

/**
 * Whether a post is a Daymark Mark. False while Daymark is inactive.
 *
 * @param int $post_id Post ID.
 */
function is_mark( int $post_id ): bool {
	return $post_id > 0 && daymark_active() && '1' === (string) get_post_meta( $post_id, MARK_META, true );
}

/**
 * Whether Post Kinds prints this Mark's microformats. False when Post Kinds
 * is absent or the site leaves a Mark's microformats to Daymark.
 *
 * @param int $post_id Post ID.
 */
function post_kinds_owns_semantics( int $post_id ): bool {
	$integration = '\\PKIW\\Integrations\\Daymark_Marks';
	if ( ! class_exists( '\\PKIW\\Microformats' ) || ! class_exists( $integration ) || ! is_callable( array( $integration, 'daymark_owns_semantics' ) ) ) {
		return false;
	}
	return ! $integration::daymark_owns_semantics( $post_id );
}

/**
 * The Mark this request shows as its single page, or 0.
 */
function singular_mark(): int {
	if ( ! is_singular() ) {
		return 0;
	}
	$post_id = (int) get_queried_object_id();
	return is_mark( $post_id ) ? $post_id : 0;
}

/**
 * Remove one of Daymark's filters by class and method. Daymark registers
 * them on instances the theme can't reach, so match the callback by its
 * class and method name.
 *
 * @param string $hook       Hook name.
 * @param string $class_name Daymark class name.
 * @param string $method     Method name.
 * @param int    $priority   Priority Daymark used.
 * @return bool Whether a callback was removed.
 */
function remove_daymark_filter( string $hook, string $class_name, string $method, int $priority ): bool {
	global $wp_filter;
	$callbacks = isset( $wp_filter[ $hook ] ) ? ( $wp_filter[ $hook ]->callbacks[ $priority ] ?? array() ) : array();
	$removed   = false;
	foreach ( $callbacks as $callback ) {
		$function = $callback['function'] ?? null;
		if ( is_array( $function ) && is_object( $function[0] ) && $function[0] instanceof $class_name && $method === $function[1] ) {
			$removed = remove_filter( $hook, $function, $priority ) || $removed;
		}
	}
	return $removed;
}

/**
 * On a Mark's single page under the theme presentation, hand Daymark's
 * receipt line, and its mf2 wrapper when Post Kinds owns the Mark's
 * microformats, to the theme. Daymark's filters check for a singular
 * main-query loop and the Mark flag, not for this Mark, so the removal also
 * reaches any other Mark a secondary loop on this page renders; today's
 * single template prints only other posts' titles and dates.
 *
 * Core visibility comes first under either choice: Daymark 0.23.0 appends its
 * hidden metadata (the reply or repost target) and its receipt line to the
 * password form, so a Mark that still needs its password gets neither.
 */
function take_over_presentation(): void {
	$post_id = singular_mark();
	if ( 0 === $post_id ) {
		return;
	}
	if ( post_password_required( $post_id ) ) {
		remove_daymark_filter( 'the_content', 'Daymark_Microformats', 'append_entry_markup', 8 );
		remove_daymark_filter( 'the_content', 'Daymark_Syndication_Links', 'append_links', 20 );
		if ( 'theme' === settings()['presentation'] ) {
			add_filter( 'outpost_render_syndication_links', __NAMESPACE__ . '\\hold_outpost_links', 10, 2 );
		}
		return;
	}
	if ( 'theme' !== settings()['presentation'] ) {
		return;
	}
	remove_daymark_filter( 'the_content', 'Daymark_Syndication_Links', 'append_links', 20 );
	add_filter( 'the_content', __NAMESPACE__ . '\\append_copies', 20 );
	add_filter( 'outpost_render_syndication_links', __NAMESPACE__ . '\\hold_outpost_links', 10, 2 );
	if ( post_kinds_owns_semantics( $post_id ) ) {
		remove_daymark_filter( 'the_title', 'Daymark_Microformats', 'wrap_title', 10 );
		if ( remove_daymark_filter( 'the_content', 'Daymark_Microformats', 'append_entry_markup', 8 ) ) {
			add_filter( 'the_content', __NAMESPACE__ . '\\append_daymark_properties', 20 );
		}
	}
}
add_action( 'template_redirect', __NAMESPACE__ . '\\take_over_presentation' );

/**
 * What Daymark's mf2 wrapper carries and Post Kinds doesn't, printed back
 * inside the entry once the theme has removed that wrapper:
 *
 * - u-photo, u-video and u-audio for the Mark's own media, each only when
 *   the content carries none of that property;
 * - Bridgy Fed's hidden link on a Like or Repost routed through it (Bridgy
 *   Fed refuses a source page without it);
 * - a Check In's coordinates, only when the site publishes them and the
 *   content has no p-geo.
 *
 * Read from Daymark's own meta and methods, and hidden as Daymark hides its
 * block: a reader already sees the media and the place.
 *
 * @param string $content Post content.
 * @return string
 */
function append_daymark_properties( $content ): string {
	$content = (string) $content;
	$post_id = (int) get_the_ID();
	if ( ! is_singular() || ! in_the_loop() || ! is_main_query() || singular_mark() !== $post_id || post_password_required( $post_id ) ) {
		return $content;
	}
	$html  = '';
	$media = json_decode( (string) get_post_meta( $post_id, '_daymark_media_ids', true ), true );
	foreach ( is_array( $media ) ? $media : array() as $media_id ) {
		$media_id = absint( $media_id );
		$url      = $media_id > 0 ? wp_get_attachment_url( $media_id ) : false;
		$type     = explode( '/', (string) get_post_mime_type( $media_id ) )[0];
		$property = array(
			'image' => 'u-photo',
			'video' => 'u-video',
			'audio' => 'u-audio',
		)[ $type ] ?? '';
		if ( ! is_string( $url ) || '' === $url || '' === $property || has_class_token( $content, $property ) ) {
			continue;
		}
		$html .= sprintf( '<data class="%1$s" value="%2$s"></data>', esc_attr( $property ), esc_url( $url ) );
	}
	if ( class_exists( 'Daymark_Bridgy_Fed' ) && ! has_class_token( $content, 'u-bridgy-fed' ) ) {
		$html .= \Daymark_Bridgy_Fed::markup( $post_id );
	}
	if ( 'checkin' === get_post_meta( $post_id, '_daymark_primary_type', true ) && class_exists( 'Daymark_Settings' ) && \Daymark_Settings::publish_location_publicly( $post_id ) && ! has_class_token( $content, 'p-geo' ) ) {
		$html .= ( new \Daymark_Microformats() )->location_markup( $post_id );
	}
	return '' === $html ? $content : $content . "\n" . '<div class="cr-mark-mf2" hidden>' . $html . '</div>';
}

/**
 * Whether the theme's receipt line prints for this post in this
 * `the_content` call: the Mark's own page, in the main loop, past its
 * password. The Syndication Links plugin prints the same copies itself;
 * Daymark makes the same check.
 *
 * @param int $post_id Post ID.
 */
function prints_copies( int $post_id ): bool {
	return is_singular()
		&& in_the_loop()
		&& is_main_query()
		&& (int) get_the_ID() === $post_id
		&& singular_mark() === $post_id
		&& ! post_password_required( $post_id )
		&& ! \Daymark_Syndication_Links::syndication_links_plugin_active();
}

/**
 * Every copy a Mark recorded, each once: Daymark's list (its external posts
 * and plugin copies, which under Outpost's `daymark` renderer include
 * Outpost's), then Outpost's stored links, keyed by Daymark's address key.
 *
 * @param int $post_id Post ID.
 * @return array<int, array{url: string, label: string}>
 */
function copies( int $post_id ): array {
	$links = \Daymark_Syndication_Links::links( $post_id );
	if ( class_exists( 'Outpost_Manual_Share_Syndication_Writeback' ) && class_exists( 'Outpost_Syndication_Links_Renderer' ) ) {
		foreach ( \Outpost_Manual_Share_Syndication_Writeback::get_links( $post_id ) as $entry ) {
			$links[] = array(
				'url'   => (string) $entry['url'],
				'label' => \Outpost_Syndication_Links_Renderer::label_for( (string) $entry['platform_id'] ),
			);
		}
	}
	$out  = array();
	$seen = array();
	foreach ( $links as $link ) {
		$url = esc_url( (string) ( $link['url'] ?? '' ) );
		$key = \Daymark_Plugin_Copies::url_key( (string) ( $link['url'] ?? '' ) );
		$key = '' === $key ? $url : $key;
		if ( '' === $url || isset( $seen[ $key ] ) ) {
			continue;
		}
		$seen[ $key ] = true;
		$out[]        = array(
			'url'   => $url,
			'label' => (string) ( $link['label'] ?? '' ),
		);
	}
	return $out;
}

/**
 * Outpost's `outpost_render_syndication_links`: Outpost prints no list for
 * the Mark this page shows where the theme's line prints its copies, or
 * before the Mark's password. Hooked only under the theme presentation.
 *
 * @param mixed $render  Whether Outpost prints its list.
 * @param mixed $post_id Post ID.
 * @return mixed
 */
function hold_outpost_links( $render, $post_id = 0 ) {
	$post_id = (int) $post_id;
	if ( 0 === $post_id || singular_mark() !== $post_id ) {
		return $render;
	}
	return post_password_required( $post_id ) || prints_copies( $post_id ) ? false : $render;
}

/**
 * The theme's receipt line: each recorded copy once (copies()).
 *
 * @param string $content Post content.
 * @return string
 */
function append_copies( $content ): string {
	$content = (string) $content;
	$post_id = (int) get_the_ID();
	if ( ! prints_copies( $post_id ) ) {
		return $content;
	}
	$links = array();
	foreach ( copies( $post_id ) as $link ) {
		$links[] = sprintf(
			'<a class="u-syndication" rel="syndication nofollow" href="%1$s">%2$s</a>',
			$link['url'],
			esc_html( $link['label'] )
		);
	}
	if ( array() === $links ) {
		return $content;
	}
	return $content . "\n" . sprintf(
		'<p class="cr-mark-copies">%1$s %2$s</p>',
		esc_html__( 'Also posted on', 'courtneyr-child' ),
		implode( ', ', $links )
	);
}

/**
 * Give Daymark's markup an h-entry root on a Mark's single page.
 *
 * Daymark expects `post_class()` to root its markup; a block template
 * doesn't call it. When Daymark's metadata block rendered and nothing in the
 * post content already carries `h-entry` (Post Kinds roots it when it owns
 * the semantics), the post content wrapper becomes the root.
 *
 * @param string               $content Rendered block.
 * @param array<string, mixed> $block   Parsed block.
 * @return string
 */
function root_daymark_markup( string $content, array $block ): string {
	unset( $block );
	$post_id = singular_mark();
	if ( 0 === $post_id || (int) get_the_ID() !== $post_id || post_password_required( $post_id ) ) {
		return $content;
	}
	if ( ! has_class_token( $content, 'daymark-h-entry-meta' ) || has_class_token( $content, 'h-entry' ) ) {
		return $content;
	}
	$tags = new \WP_HTML_Tag_Processor( $content );
	if ( ! $tags->next_tag() ) {
		return $content;
	}
	$tags->add_class( 'h-entry' );
	return $tags->get_updated_html();
}
add_filter( 'render_block_core/post-content', __NAMESPACE__ . '\\root_daymark_markup', 10, 2 );

/**
 * Whether any element in some HTML carries a class token.
 *
 * @param string $html  HTML.
 * @param string $token Class token.
 */
function has_class_token( string $html, string $token ): bool {
	if ( ! str_contains( $html, $token ) ) {
		return false;
	}
	$tags = new \WP_HTML_Tag_Processor( $html );
	while ( $tags->next_tag() ) {
		if ( true === $tags->has_class( $token ) ) {
			return true;
		}
	}
	return false;
}

/**
 * Whether a Query Loop lists the Stream: the Stream page's post list, or a
 * loop that carries the `stream` surface (the homepage Stream lane).
 *
 * @param array<string, mixed> $query WP_Query arguments built from the block.
 * @param \WP_Block            $block The Query block.
 */
function is_stream_loop( array $query, \WP_Block $block ): bool {
	if ( 'stream' === (string) ( $block->context['query']['pkiwSurface'] ?? '' ) ) {
		return true;
	}
	if ( ! is_page( 'stream' ) ) {
		return false;
	}
	$type = $query['post_type'] ?? 'post';
	return 'post' === $type || array( 'post' ) === $type;
}

/**
 * A meta_query that keeps every post that isn't a Mark.
 *
 * @return array<int|string, mixed>
 */
function not_a_mark_clause(): array {
	return array(
		'relation' => 'OR',
		array(
			'key'     => MARK_META,
			'compare' => 'NOT EXISTS',
		),
		array(
			'key'     => MARK_META,
			'value'   => '1',
			'compare' => '!=',
		),
	);
}

/**
 * Add the Mark exclusion to a query's arguments, keeping its own meta_query whole.
 *
 * @param array<string, mixed> $query WP_Query arguments.
 * @return array<string, mixed>
 */
function exclude_marks( array $query ): array {
	$existing            = isset( $query['meta_query'] ) && is_array( $query['meta_query'] ) && array() !== $query['meta_query'] ? $query['meta_query'] : null;
	$query['meta_query'] = null === $existing // phpcs:ignore WordPress.DB.SlowDBQuery.slow_db_query_meta_query
		? array( not_a_mark_clause() )
		: array(
			'relation' => 'AND',
			$existing,
			not_a_mark_clause(),
		);
	return $query;
}

/**
 * Front end: leave Marks out of the Stream when the site chose so. Runs after
 * the surface filters (priority 10) so it adds to the arguments they built.
 *
 * @param array<string, mixed> $query WP_Query arguments built from the block.
 * @param \WP_Block            $block The Query block.
 * @return array<string, mixed>
 */
function filter_stream_loop( array $query, \WP_Block $block ): array {
	if ( ! daymark_active() || 'exclude' !== settings()['stream'] || ! is_stream_loop( $query, $block ) ) {
		return $query;
	}
	return exclude_marks( $query );
}
add_filter( 'query_loop_block_query_vars', __NAMESPACE__ . '\\filter_stream_loop', 20, 2 );

/**
 * Editor preview: the homepage Stream lane passes its `pkiwSurface` key to
 * the REST post list, so the editor shows the same posts.
 *
 * @param array<string, mixed> $args    WP_Query arguments for the REST request.
 * @param \WP_REST_Request     $request The request.
 * @return array<string, mixed>
 */
function filter_stream_rest_query( array $args, \WP_REST_Request $request ): array {
	if ( ! daymark_active() || 'exclude' !== settings()['stream'] || 'stream' !== (string) ( $request->get_param( 'pkiwSurface' ) ?? '' ) ) {
		return $args;
	}
	return exclude_marks( $args );
}
add_filter( 'rest_post_query', __NAMESPACE__ . '\\filter_stream_rest_query', 20, 2 );
