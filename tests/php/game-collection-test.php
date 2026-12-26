<?php
/**
 * `php tests/php/game-collection-test.php`: the game shelf and the tabletop
 * and RPG play cards, without WordPress.
 *
 * Fixtures follow the Games Collector contract (§9, synthetic IDs from
 * 9000001). Catalog records FX-C1 to FX-C6 are posts 9100001 to 9100006 and
 * their permalinks are catalog URLs on this site, so any one that reaches
 * output fails. Plays are posts from 9200001.
 *
 * PKIW is stubbed: Game_Ref::sanitize() keeps the enum and snapshot rules of
 * post-kinds main c2900861, and Catalog_Collection::render() returns the
 * markup Collection_Items::item_html() prints for the case under test. With
 * `--no-plugin`, neither class nor any PKIW function exists.
 *
 * @package CourtneyrChild
 */

declare( strict_types = 1 );

namespace {
	define( 'ABSPATH', __DIR__ . '/' );
	define( 'COURTNEYR_CHILD_DIR', dirname( __DIR__, 2 ) );
	define( 'COURTNEYR_CHILD_URI', 'https://example.test/wp-content/themes/courtneyr-child' );
	define( 'COURTNEYR_CHILD_VERSION', 'test-version' );
	define( 'CR_GAME_THEME_DIR', dirname( __DIR__, 2 ) );

	$GLOBALS['cr_hooks']        = array();
	$GLOBALS['cr_styles']       = array();
	$GLOBALS['cr_titles']       = array();
	$GLOBALS['cr_facts']        = array();
	$GLOBALS['cr_meta']         = array();
	$GLOBALS['cr_meta_reads']   = array();
	$GLOBALS['cr_passwords']    = array();
	$GLOBALS['cr_play_groups']  = array();
	$GLOBALS['cr_render']       = '';
	$GLOBALS['cr_render_calls'] = array();
	$GLOBALS['cr_queries']      = 0;

	/** Stand-in post. */
	class WP_Post {
		/** @var int Post ID. */
		public $ID;

		/** @var string Post title. */
		public $post_title = '';

		/** @param int $id Post ID. */
		public function __construct( int $id ) {
			$this->ID         = $id;
			$this->post_title = (string) ( $GLOBALS['cr_titles'][ $id ] ?? '' );
		}
	}

	/** Any query the theme builds is a direct catalog read; count it. */
	class WP_Query {
		/** @param mixed $args Query arguments. */
		public function __construct( $args = array() ) {
			++$GLOBALS['cr_queries'];
		}
	}

	/** Register a callback in the test hook registry. */
	function add_filter( $hook, $callback, $priority = 10, $accepted_args = 1 ) {
		$GLOBALS['cr_hooks'][ $hook ][ (int) $priority ][] = array( $callback, (int) $accepted_args );
		return true;
	}

	/** Register an action in the test hook registry. */
	function add_action( $hook, $callback, $priority = 10, $accepted_args = 1 ) {
		return add_filter( $hook, $callback, $priority, $accepted_args );
	}

	/** Run the registered callbacks for a filter. */
	function apply_filters( $hook, $value, ...$args ) {
		$callbacks = $GLOBALS['cr_hooks'][ $hook ] ?? array();
		ksort( $callbacks );
		foreach ( $callbacks as $list ) {
			foreach ( $list as $entry ) {
				$value = call_user_func_array( $entry[0], array_slice( array_merge( array( $value ), $args ), 0, $entry[1] ) );
			}
		}
		return $value;
	}

	/** Return the test title. */
	function get_the_title( $post = 0 ) {
		$id = $post instanceof WP_Post ? $post->ID : (int) $post;
		return (string) ( $GLOBALS['cr_titles'][ $id ] ?? '' );
	}

	/** Strip tags. */
	function wp_strip_all_tags( $text ) {
		return strip_tags( (string) $text );
	}

	/** Catalog records get catalog permalinks; any other post a plain one. */
	function get_permalink( $post = 0 ) {
		$id = $post instanceof WP_Post ? $post->ID : (int) $post;
		if ( $id >= 9100001 && $id <= 9100006 ) {
			return 'https://example.test/?post_type=gc_game&p=' . $id;
		}
		return 'https://example.test/post-' . $id . '/';
	}

	/** Return a date string or ISO date. */
	function get_post_time( $format, $gmt = false, $post = null ) {
		return 'Y-m-d' === $format ? '2026-12-06' : '2026-12-06T12:00:00+00:00';
	}

	/** Return the visible date. */
	function get_the_date( $format = '', $post = null ) {
		return 'Dec 6, 2026';
	}

	/** Password protection stub. */
	function post_password_required( $post = null ) {
		$id = $post instanceof WP_Post ? $post->ID : (int) $post;
		return ! empty( $GLOBALS['cr_passwords'][ $id ] );
	}

	/** Record every meta read and answer from the fixture store. */
	function get_post_meta( $post_id, $key = '', $single = false ) {
		$GLOBALS['cr_meta_reads'][] = array( (int) $post_id, (string) $key );
		$value                      = $GLOBALS['cr_meta'][ (int) $post_id ][ (string) $key ] ?? '';
		return $single ? $value : array( $value );
	}

	/** Escape HTML. */
	function esc_html( $text ) {
		return htmlspecialchars( (string) $text, ENT_QUOTES, 'UTF-8' );
	}

	/** Escape attributes. */
	function esc_attr( $text ) {
		return htmlspecialchars( (string) $text, ENT_QUOTES, 'UTF-8' );
	}

	/** Escape URLs for tests. */
	function esc_url( $url ) {
		$url = trim( (string) $url );
		return preg_match( '#^https?://#', $url ) ? htmlspecialchars( $url, ENT_QUOTES, 'UTF-8' ) : '';
	}

	/** Translate text. */
	function __( $text ) {
		return $text;
	}

	/** Parse a URL. */
	function wp_parse_url( $url, $component = -1 ) {
		return parse_url( (string) $url, $component );
	}

	/** Home URL. */
	function home_url( $path = '' ) {
		return 'https://example.test' . $path;
	}

	/** Site URL. */
	function site_url( $path = '' ) {
		return 'https://admin.example.test' . $path;
	}

	/** Uploads on their own host, so the uploads check is tested apart from home. */
	function wp_get_upload_dir() {
		return array( 'baseurl' => 'https://media.example.test/uploads' );
	}

	/** Record style enqueues. */
	function wp_enqueue_style( $handle, $src = '', $deps = array(), $version = false ) {
		$GLOBALS['cr_styles'][ $handle ] = array( $src, $deps, $version );
	}

	/** Paged archive stub: page 2 and later when cr_paged is set. */
	function is_paged() {
		return ! empty( $GLOBALS['cr_paged'] );
	}

	/** Admin request stub. */
	function is_admin() {
		return false;
	}

	/** Core HTML API helper stub. */
	function wp_has_noncharacters( $text ) {
		return false;
	}

	/** Core HTML API URI attributes. */
	function wp_kses_uri_attributes() {
		return array( 'href', 'src', 'action', 'cite', 'poster' );
	}
}

namespace PKIW {
	if ( ! in_array( '--no-plugin', $GLOBALS['argv'], true ) ) {
		/**
		 * Kind_Facts::get() for a play: [] for a hidden or password-protected
		 * post, else the reader's facts through `pkiw_kind_facts`.
		 */
		function kind_facts( int $post_id ): array {
			$facts = (array) ( $GLOBALS['cr_facts'][ $post_id ] ?? array() );
			if ( array() === $facts || post_password_required( $post_id ) ) {
				return array();
			}
			return (array) apply_filters( 'pkiw_kind_facts', $facts, $post_id, 'play' );
		}

		/** No picture for these plays. */
		function kind_picture( int $post_id ): array {
			return array(
				'url'               => '',
				'attachment_id'     => 0,
				'suppress_featured' => false,
			);
		}

		/** Return configured play group. */
		function play_group( int $post_id ): string {
			return (string) ( $GLOBALS['cr_play_groups'][ $post_id ] ?? '' );
		}

		/** Fallback title. */
		function untitled_name( \WP_Post $post ): string {
			return 'Untitled stand-in ' . $post->ID;
		}

		/** Kind label. */
		function get_kind_label( string $label, string $kind, string $context ): string {
			return $label;
		}

		/** No hidden cite for these plays. */
		function stream_card_kind_cite( \WP_Post $post ): string {
			return '';
		}

		/** No hidden author for these plays. */
		function entry_author_html( \WP_Post $post ): string {
			return '';
		}

		/** The game_ref normalizer, cut to the fields the theme may read. */
		final class Game_Ref {
			public const META_KEY        = '_pkiw_game_ref';
			public const CLASSIFICATIONS = array( '', 'tabletop', 'card', 'dice', 'rpg', 'solo-rpg', 'journaling-rpg', 'video' );

			/**
			 * Sanitize a game_ref.
			 *
			 * @param mixed $value Raw game_ref.
			 * @return array<string, mixed>
			 */
			public static function sanitize( mixed $value ): array {
				$value          = is_array( $value ) ? $value : array();
				$classification = $value['classification'] ?? '';
				$snapshot       = is_array( $value['snapshot'] ?? null ) ? $value['snapshot'] : array();
				$catalog        = $value['catalog'] ?? null;
				return array(
					'ids'            => is_array( $value['ids'] ?? null ) ? array_values( $value['ids'] ) : array(),
					'catalog'        => is_array( $catalog ) && 'games-collector' === ( $catalog['plugin'] ?? null ) ? $catalog : null,
					'classification' => in_array( $classification, self::CLASSIFICATIONS, true ) ? $classification : '',
					'snapshot'       => array(
						'title' => is_string( $snapshot['title'] ?? null ) ? $snapshot['title'] : '',
						'url'   => is_string( $snapshot['url'] ?? null ) ? $snapshot['url'] : '',
					),
					'match'          => (string) ( $value['match'] ?? '' ),
					'expands'        => null,
					'standalone'     => false,
				);
			}
		}

		/** The live catalog query: returns the fixture markup and records each call. */
		final class Catalog_Collection {
			/**
			 * Render the live query.
			 *
			 * @param mixed $raw           Raw filter.
			 * @param int   $heading_level Item heading level.
			 * @return string
			 */
			public static function render( mixed $raw, int $heading_level = 2 ): string {
				$GLOBALS['cr_render_calls'][] = array( $raw, $heading_level );
				return (string) $GLOBALS['cr_render'];
			}
		}
	}
}

namespace {
	$core  = getenv( 'WP_CORE_DIR' ) ?: getenv( 'HOME' ) . '/.wp-tests/wordpress';
	$api   = $core . '/wp-includes/html-api/';
	$files = array(
		'class-wp-html-attribute-token.php',
		'class-wp-html-span.php',
		'class-wp-html-text-replacement.php',
		'class-wp-html-decoder.php',
		'class-wp-html-token.php',
		'class-wp-html-tag-processor.php',
	);
	foreach ( array( $core . '/wp-includes/class-wp-token-map.php', $api . 'html5-named-character-references.php' ) as $file ) {
		if ( ! is_file( $file ) ) {
			fwrite( STDERR, 'Missing WordPress HTML API file: ' . $file . "\n" );
			exit( 2 );
		}
		require_once $file;
	}
	foreach ( $files as $file ) {
		if ( ! is_file( $api . $file ) ) {
			fwrite( STDERR, 'Missing WordPress HTML API file: ' . $api . $file . "\n" );
			exit( 2 );
		}
		require_once $api . $file;
	}
	require_once __DIR__ . '/lib/html-dom.php';

	$GLOBALS['cr_failed'] = 0;
	$GLOBALS['cr_passed'] = 0;

	/** Print one check. */
	function cr_check( bool $ok, string $label, string $detail = '' ): void {
		if ( $ok ) {
			++$GLOBALS['cr_passed'];
			echo 'ok   ' . $label . "\n";
			require __DIR__ . '/count-check.php';
			return;
		}
		++$GLOBALS['cr_failed'];
		echo 'FAIL ' . $label . ( '' === $detail ? '' : "\n     " . str_replace( "\n", "\n     ", $detail ) ) . "\n";
	}

	/** Whether markup names a catalog record or a catalog URL. */
	function cr_has_catalog( string $html ): bool {
		return 1 === preg_match( '/gc_game|910000[1-6]/', $html );
	}

	/** Whether a callable exists, failing the named check when it doesn't. */
	function cr_need( string $fn, string $label ): bool {
		if ( is_callable( $fn ) ) {
			return true;
		}
		cr_check( false, $label, $fn . '() is missing' );
		return false;
	}

	require CR_GAME_THEME_DIR . '/inc/stamps.php';
	require CR_GAME_THEME_DIR . '/inc/collection.php';
	require CR_GAME_THEME_DIR . '/inc/play-board.php';
	$shelf_file = CR_GAME_THEME_DIR . '/inc/game-shelf.php';
	if ( is_file( $shelf_file ) ) {
		require $shelf_file;
	}
	cr_check( is_file( $shelf_file ), 'inc/game-shelf.php exists' );

	$fs      = '\\Courtneyr\\Child\\GameShelf\\';
	$fb      = '\\Courtneyr\\Child\\PlayBoard\\';
	$cabinet = '<div class="wp-block-group is-style-cr-cabinet cr-game-shelf__cabinet is-layout-flow wp-block-group-is-layout-flow"></div>';
	$cblock  = array(
		'blockName' => 'core/group',
		'attrs'     => array( 'className' => 'is-style-cr-cabinet cr-game-shelf__cabinet' ),
	);
	$sblock  = array(
		'blockName' => 'core/group',
		'attrs'     => array(
			'tagName'   => 'section',
			'anchor'    => 'games',
			'className' => 'cr-game-shelf',
		),
	);

	/** The section core renders around a filled or emptied cabinet. */
	function cr_section( string $inner ): string {
		return '<section id="games" class="wp-block-group cr-game-shelf is-layout-constrained wp-block-group-is-layout-constrained"><h2 class="wp-block-heading" id="games-heading">Games</h2>' . $inner . '</section>';
	}

	/** Markup Collection_Items::item_html() prints for a catalog snapshot item. */
	function cr_item( string $title, string $url, string $year, string $cover ): string {
		$classes = 'wp-block-post-kinds-indieweb-collection-item pkiw-collection-item h-cite' . ( '' !== $cover ? ' pkiw-collection-item--has-media' : '' ) . ( '' !== $url ? ' pkiw-collection-item--linked' : '' );
		$out     = '<div class="' . $classes . '">';
		if ( '' !== $cover ) {
			$out .= '<div class="pkiw-collection-item__media"><img class="pkiw-collection-item__img u-photo" src="' . esc_url( $cover ) . '" alt="" loading="lazy" decoding="async" /></div>';
		}
		$name = '' !== $url ? '<a class="u-url p-name" href="' . esc_url( $url ) . '">' . esc_html( $title ) . '</a>' : '<span class="p-name">' . esc_html( $title ) . '</span>';
		return $out . '<div class="pkiw-collection-item__label"><h3 class="pkiw-collection-item__title">' . $name . '</h3><p class="pkiw-collection-item__year">' . esc_html( $year ) . '</p></div></div>';
	}

	/** Wrap items the way Catalog_Collection::render() does. */
	function cr_query( string $items ): string {
		return '<div class="pkiw-collection pkiw-collection--query">' . $items . '</div>';
	}

	/** Render the shelf section for one plugin answer. */
	function cr_render_shelf( string $render, string $cabinet, array $cblock, array $sblock ): string {
		$GLOBALS['cr_render'] = $render;
		$fs                   = '\\Courtneyr\\Child\\GameShelf\\';
		$inner                = call_user_func( $fs . 'fill_cabinet', $cabinet, $cblock );
		return call_user_func( $fs . 'drop_empty_section', cr_section( $inner ), $sblock );
	}

	$harbor = cr_item( 'Harbor Lights', 'https://boardgamegeek.com/boardgame/9000001', '1998', 'https://cf.geekdo-images.example/9000001.jpg' );

	if ( in_array( '--no-plugin', $argv, true ) ) {
		if ( cr_need( $fs . 'fill_cabinet', 'no plugin: fill_cabinet() exists' ) && cr_need( $fs . 'drop_empty_section', 'no plugin: drop_empty_section() exists' ) ) {
			cr_check( '' === cr_render_shelf( cr_query( $harbor ), $cabinet, $cblock, $sblock ), 'no plugin: the shelf section is dropped, heading included' );
		}
		$post = new WP_Post( 9200005 );
		$html = '<article class="pk-card">Input</article>';
		cr_check( $html === call_user_func( $fb . 'spine', $html, 'board', $post, array( 'title' => 't', 'date' => 'd' ) ), 'no plugin: the spine passes through' );
		cr_check( array() === $GLOBALS['cr_meta_reads'], 'no plugin: no meta is read' );
		echo $GLOBALS['cr_failed'] ? $GLOBALS['cr_failed'] . " failed\n" : "all passed\n";
		exit( $GLOBALS['cr_failed'] ? 1 : 0 );
	}

	// ---- The shelf ----------------------------------------------------------

	if ( cr_need( $fs . 'fill_cabinet', 'fill_cabinet() exists' ) && cr_need( $fs . 'drop_empty_section', 'drop_empty_section() exists' ) ) {
		// FX-A9: the curated items FX-C1, FX-C5 and FX-C6. The plugin prints FX-C1's snapshot only.
		$GLOBALS['cr_styles'] = array();
		$out                  = cr_render_shelf( cr_query( $harbor ), $cabinet, $cblock, $sblock );
		$doc                  = cr_html_parse( $out );
		$items                = cr_html_all( $doc, '.pkiw-collection-item' );
		$parents_ok           = array() !== $items;
		foreach ( $items as $item ) {
			$class      = (string) cr_html_attr( $item->parentNode, 'class' );
			$parents_ok = $parents_ok && str_contains( " $class ", ' is-style-cr-cabinet ' ) && str_contains( " $class ", ' cr-game-shelf__cabinet ' );
		}
		cr_check( 1 === count( $items ) && $parents_ok, 'FX-A9: one item, a direct child of the cabinet group', $out );
		cr_check( null === cr_html_one( $doc, '.pkiw-collection--query' ), 'FX-A9: the plugin wrapper is unwrapped, so the cabinet paint reaches each item', $out );
		cr_check( null !== cr_html_one( $doc, 'section.cr-game-shelf h2' ) && 'games' === cr_html_attr( cr_html_one( $doc, 'section.cr-game-shelf' ), 'id' ), 'FX-A9: the shelf is an anchored section (#games) with its heading', $out );
		cr_check( str_contains( $out, 'Harbor Lights' ) && str_contains( $out, 'https://boardgamegeek.com/boardgame/9000001' ), 'FX-A9: FX-C1 prints its snapshot title and external citation' );
		cr_check( ! cr_has_catalog( $out ), 'FX-A9: no catalog record ID or catalog URL in the shelf' );
		$call = end( $GLOBALS['cr_render_calls'] );
		cr_check( is_array( $call ) && array() === $call[0] && 3 === $call[1], 'the shelf asks Catalog_Collection::render() for every public record, items at h3 under the h2', var_export( $call, true ) );
		cr_check( isset( $GLOBALS['cr_styles']['cr-collection'] ), 'a filled shelf enqueues the cabinet sheet' );

		// FX-C5 (private) and FX-C6 (password) only: the plugin prints nothing.
		$GLOBALS['cr_styles'] = array();
		cr_check( '' === cr_render_shelf( '', $cabinet, $cblock, $sblock ), 'FX-C5 and FX-C6 only: the section is dropped, heading included' );
		cr_check( array() === $GLOBALS['cr_styles'], 'an empty shelf enqueues nothing' );

		// A filter from the theme hook reaches the plugin unchanged.
		add_filter(
			'courtneyr_child_game_shelf_filter',
			static function () {
				return array( 'unplayed' => true );
			}
		);
		cr_render_shelf( cr_query( $harbor ), $cabinet, $cblock, $sblock );
		$call = end( $GLOBALS['cr_render_calls'] );
		cr_check( is_array( $call ) && array( 'unplayed' => true ) === $call[0], 'courtneyr_child_game_shelf_filter sets the live-query filter' );
		$GLOBALS['cr_hooks']['courtneyr_child_game_shelf_filter'] = array();

		// Planted plugin regressions: each one drops the whole shelf (fail closed).
		$planted = array(
			'own-host catalog permalink'     => cr_query( cr_item( 'Harbor Lights', 'https://example.test/?post_type=gc_game&p=9100001', '1998', '' ) ),
			'catalog post type on any host'  => cr_query( cr_item( 'Harbor Lights', 'https://mirror.example.org/games/gc_game/harbor-lights/', '1998', '' ) ),
			'relative link'                  => cr_query( cr_item( 'Harbor Lights', 'https://boardgamegeek.com/boardgame/9000001', '1998', '' ) . '<a href="/games/harbor-lights/">x</a>' ),
			'protocol-relative own host'     => cr_query( '<div class="pkiw-collection-item"><a href="//example.test/harbor-lights/">Harbor Lights</a></div>' ),
			'cover on the uploads host'      => cr_query( cr_item( 'Glasshouse Garden', '', '', 'https://media.example.test/uploads/2026/12/glasshouse.jpg' ) ),
			'site URL host'                  => cr_query( cr_item( 'Harbor Lights', 'https://admin.example.test/harbor/', '1998', '' ) ),
			'uppercase own host'             => cr_query( cr_item( 'Harbor Lights', 'https://EXAMPLE.TEST/harbor/', '1998', '' ) ),
			'srcset on the uploads host'     => cr_query( '<div class="pkiw-collection-item"><img src="https://cf.geekdo-images.example/1.jpg" srcset="https://media.example.test/uploads/a.jpg 2x" alt=""></div>' ),
			'non-http scheme'                => cr_query( '<div class="pkiw-collection-item"><a href="javascript:alert(1)">x</a></div>' ),
			'ftp link on another host'       => cr_query( '<div class="pkiw-collection-item"><a href="ftp://files.example.org/harbor.zip">x</a></div>' ),
			'wrapper markup changed'         => '<div class="pkiw-collection pkiw-collection--query pkiw-new">' . $harbor . '</div>',
			'text after the wrapper'         => cr_query( $harbor ) . '<p>FX-C5 Lantern Wardens Core Rulebook</p>',
			'a second block after it'        => cr_query( $harbor ) . '<div class="pkiw-collection-item"><span class="p-name">FX-C6 Glasshouse Garden</span></div>',
			'own host in an inline style'    => cr_query( '<div class="pkiw-collection-item" style="background:url(https://example.test/?post_type=gc&amp;p=1)"><span class="p-name">Harbor Lights</span></div>' ),
			'own host in xlink:href'         => cr_query( '<div class="pkiw-collection-item"><svg><use xlink:href="https://example.test/icons.svg#meeple"></use></svg></div>' ),
			'www. copy of the home host'     => cr_query( cr_item( 'Harbor Lights', 'https://www.example.test/harbor/', '1998', '' ) ),
			'percent-encoded catalog type'   => cr_query( cr_item( 'Harbor Lights', 'https://mirror.example.org/games/gc%5fgame/harbor-lights/', '1998', '' ) ),
			'entity-encoded catalog type'    => cr_query( '<div class="pkiw-collection-item"><a href="https://mirror.example.org/games/gc&#95;game/harbor/">Harbor Lights</a></div>' ),
			'semicolon-less numeric entity'  => cr_query( '<div class="pkiw-collection-item"><a href="https://mirror.example.org/games/gc&#95game/harbor/">Harbor Lights</a></div>' ),
			'CSS image-set in inline style'  => cr_query( '<div class="pkiw-collection-item" style="background-image:image-set(\'https://example.test/a.jpg\' 1x)"><span class="p-name">Harbor Lights</span></div>' ),
			'CSS hex-escaped url in style'   => cr_query( '<div class="pkiw-collection-item" style="background:\\75 rl(https://example.test/a.jpg)"><span class="p-name">Harbor Lights</span></div>' ),
			'CSS non-hex backslash in style' => cr_query( '<div class="pkiw-collection-item" style="background:u\\rl(https://example.test/a.jpg)"><span class="p-name">Harbor Lights</span></div>' ),
			'trailing-dot own host'          => cr_query( cr_item( 'Harbor Lights', 'https://example.test./harbor/', '1998', '' ) ),
			'dot-only host'                  => cr_query( cr_item( 'Harbor Lights', 'https://./harbor/', '1998', '' ) ),
			'backslash host confusion'       => cr_query( cr_item( 'Harbor Lights', 'https://example.test\\@mirror.example.org/harbor/', '1998', '' ) ),
		);
		foreach ( $planted as $label => $render ) {
			cr_check( '' === cr_render_shelf( $render, $cabinet, $cblock, $sblock ), 'planted ' . $label . ': the shelf is dropped' );
		}

		// Page 2 and later of the archive: no shelf, and no catalog scan.
		$GLOBALS['cr_paged'] = true;
		$calls               = count( $GLOBALS['cr_render_calls'] );
		cr_check(
			'' === cr_render_shelf( cr_query( $harbor ), $cabinet, $cblock, $sblock ) && count( $GLOBALS['cr_render_calls'] ) === $calls,
			'a later archive page drops the shelf without asking Post Kinds for the catalog'
		);
		$GLOBALS['cr_paged'] = false;

		// Other groups pass through byte for byte.
		$other = '<div class="wp-block-group is-style-cr-cabinet pkiw-collection is-layout-flow"><p>x</p></div>';
		cr_check(
			$other === call_user_func( $fs . 'fill_cabinet', $other, array( 'blockName' => 'core/group', 'attrs' => array( 'className' => 'pkiw-collection' ) ) )
			&& $other === call_user_func( $fs . 'drop_empty_section', $other, array( 'blockName' => 'core/group', 'attrs' => array( 'className' => 'pkiw-collection' ) ) ),
			'a curated cabinet and any other group pass through unchanged'
		);
	}

	// ---- The play cards ------------------------------------------------------

	$ids  = static fn( int $id ): array => array(
		'title' => 'play-title-' . $id,
		'date'  => 'play-date-' . $id,
	);
	$in   = '<article class="pk-card k-play">Input</article>';
	$play = static function ( int $id, array $facts, $ref, string $group = 'board' ): \WP_Post {
		$GLOBALS['cr_facts'][ $id ]       = $facts + array( 'title' => '', 'platform' => '', 'rating_label' => '' );
		$GLOBALS['cr_play_groups'][ $id ] = $group;
		if ( null !== $ref ) {
			$GLOBALS['cr_meta'][ $id ]['_pkiw_game_ref'] = $ref;
		}
		$GLOBALS['cr_meta'][ $id ]['_pkiw_play_players'] = array(
			array( 'name' => 'Fixture Player A', 'score' => '12' ),
			array( 'name' => 'Fixture Player B', 'score' => '9' ),
		);
		return new WP_Post( $id );
	};

	// FX-A10: FX-W5 (RPGGeek item, classification rpg), linked to FX-C5 while private.
	$rpg = $play(
		9200010,
		array(),
		array(
			'ids'            => array( array( 'provider' => 'rpggeek', 'type' => 'rpgitem', 'id' => '9000005' ) ),
			'catalog'        => array( 'plugin' => 'games-collector', 'post_id' => 9100005 ),
			'classification' => 'rpg',
			'snapshot'       => array( 'title' => 'Lantern Wardens Core Rulebook', 'url' => 'https://rpggeek.com/rpgitem/9000005' ),
			'match'          => 'selected',
		)
	);
	$spine = call_user_func( $fb . 'spine', $in, 'board', $rpg, $ids( 9200010 ) );
	$slip  = call_user_func( $fb . 'slip', $in, 'board', $rpg );
	foreach ( array( 'spine' => $spine, 'slip' => $slip ) as $name => $html ) {
		$doc  = cr_html_parse( $html );
		$kind = cr_html_one( $doc, '[data-cr-game-classification]' );
		cr_check( null !== $kind && 'rpg' === cr_html_attr( $kind, 'data-cr-game-classification' ), "FX-W5 $name: the card carries classification rpg", $html );
		cr_check( str_contains( $html, '>Lantern Wardens Core Rulebook<' ), "FX-W5 $name: the snapshot title names the game when the play has no title", $html );
		cr_check( 1 === preg_match( '#<p class="[^"]*cr-' . ( 'spine' === $name ? 'spine__kind' : 'scorepad__kind' ) . '[^"]*">RPG</p>#', $html ), "FX-W5 $name: the classification label reads RPG", $html );
		cr_check( 0 === preg_match( '#board ?game|/boardgame/#i', $html ), "FX-W5 $name: never called or cited as a board game" );
		cr_check( ! cr_has_catalog( $html ), "FX-A10 $name: nothing from the private record FX-C5, no catalog URL" );
		cr_check( ! str_contains( $html, 'Fixture Player' ) && 0 === preg_match( '/>\s*(12|9)\s*</', $html ), "FX-A4 rule $name: no player names or scores" );
	}
	$keys = array_unique( array_column( $GLOBALS['cr_meta_reads'], 1 ) );
	cr_check( array( '_pkiw_game_ref' ) === array_values( $keys ), 'the cards read the game_ref and no other meta (no _gc_ key, no players)', var_export( $keys, true ) );

	// FX-W6: dice, no IDs, match selected, snapshot only.
	$dice = $play(
		9200006,
		array(),
		array(
			'ids'            => array(),
			'classification' => 'dice',
			'snapshot'       => array( 'title' => 'Kitchen Table Dice' ),
			'match'          => 'selected',
		)
	);
	$html = call_user_func( $fb . 'spine', $in, 'board', $dice, $ids( 9200006 ) );
	cr_check( str_contains( $html, '>Kitchen Table Dice<' ) && str_contains( $html, '>Dice game</p>' ) && str_contains( $html, 'data-cr-game-classification="dice"' ), 'FX-W6: a dice game with no IDs renders from its classification', $html );

	// FX-A4: FX-W7, solo journaling RPG, no IDs, with private players.
	$journal = $play(
		9200004,
		array(),
		array(
			'ids'            => array(),
			'classification' => 'journaling-rpg',
			'snapshot'       => array( 'title' => 'Salt and Ink' ),
		)
	);
	foreach ( array( 'spine' => call_user_func( $fb . 'spine', $in, 'board', $journal, $ids( 9200004 ) ), 'slip' => call_user_func( $fb . 'slip', $in, 'board', $journal ) ) as $name => $html ) {
		cr_check( str_contains( $html, '>Salt and Ink<' ) && str_contains( $html, '>Journaling RPG</p>' ), "FX-W7 $name: a journaling RPG with no IDs renders from its classification", $html );
		cr_check( ! str_contains( $html, 'Fixture Player' ), "FX-A4 $name: player names stay private" );
	}

	// The other tabletop labels.
	foreach ( array( 'tabletop' => 'Tabletop game', 'card' => 'Card game', 'solo-rpg' => 'Solo RPG' ) as $value => $label ) {
		$id   = 9200100 + strlen( $value );
		$post = $play( $id, array(), array( 'classification' => $value, 'snapshot' => array( 'title' => 'Fixture ' . $value ) ) );
		$html = call_user_func( $fb . 'slip', $in, 'board', $post );
		cr_check( str_contains( $html, '>' . $label . '</p>' ), "classification $value reads $label", $html );
	}

	// Title precedence: the play's own title, then the snapshot, then the post title.
	$owned = $play( 9200001, array( 'title' => 'Harbor Lights' ), array( 'classification' => 'tabletop', 'snapshot' => array( 'title' => 'Snapshot Title' ), 'catalog' => array( 'plugin' => 'games-collector', 'post_id' => 9100001 ) ) );
	$html  = call_user_func( $fb . 'spine', $in, 'board', $owned, $ids( 9200001 ) );
	cr_check( str_contains( $html, '>Harbor Lights<' ) && ! str_contains( $html, 'Snapshot Title' ), 'FX-A1: the play title outranks the snapshot title', $html );
	cr_check( ! cr_has_catalog( $html ), 'FX-A1: an owned play links no catalog record' );
	$GLOBALS['cr_titles'][9200002] = 'Post Title';
	$titled                        = $play( 9200002, array(), array( 'classification' => 'tabletop', 'snapshot' => array( 'title' => 'Harbor Lights' ) ) );
	$html                          = call_user_func( $fb . 'spine', $in, 'board', $titled, $ids( 9200002 ) );
	cr_check( str_contains( $html, '>Harbor Lights<' ) && ! str_contains( $html, 'Post Title' ), 'FX-A2: the snapshot title outranks the post title', $html );

	// FX-W10: unresolved, typed title kept, no classification.
	$typed = $play( 9200020, array(), array( 'snapshot' => array( 'title' => 'harbour lights' ), 'match' => 'unresolved' ) );
	$html  = call_user_func( $fb . 'spine', $in, 'board', $typed, $ids( 9200020 ) );
	cr_check( str_contains( $html, '>harbour lights<' ) && ! str_contains( $html, 'cr-spine__kind' ) && ! str_contains( $html, 'data-cr-game-classification' ), 'FX-W10: the typed title prints as typed, with no classification', $html );

	// Values that are no tabletop classification print no label.
	foreach ( array( 'video', 'boardgame', '' ) as $value ) {
		$id   = 9200200 + strlen( $value );
		$post = $play( $id, array(), array( 'classification' => $value, 'snapshot' => array( 'title' => 'Fixture ' . $value ) ) );
		$html = call_user_func( $fb . 'slip', $in, 'board', $post );
		cr_check( ! str_contains( $html, 'cr-scorepad__kind' ) && ! str_contains( $html, 'data-cr-game-classification' ), "classification '$value' prints no label", $html );
	}

	// FX-A11: legacy BGG-only play, no game_ref: the spine keeps its shape.
	$GLOBALS['cr_titles'][9200011] = 'Harbor Lights';
	$legacy                        = $play( 9200011, array( 'title' => 'Harbor Lights', 'bgg_id' => '9000001' ), null );
	$html                          = call_user_func( $fb . 'spine', $in, 'board', $legacy, $ids( 9200011 ) );
	$expect                        = '<article class="pk-card k-play cr-play-item cr-spine cr-paper cr-paper--';
	cr_check( str_starts_with( $html, $expect ) && ! str_contains( $html, 'cr-spine__kind' ) && ! str_contains( $html, 'data-cr-game-classification' ) && str_contains( $html, '>Harbor Lights<' ), 'FX-A11: a legacy play keeps the spine it had', $html );

	// FX-A12: legacy video play: the board adapters leave it alone.
	$video = $play( 9200012, array( 'title' => 'Night Ferry', 'rawg_id' => '9000008' ), null, 'video' );
	cr_check( $in === call_user_func( $fb . 'spine', $in, 'video', $video, $ids( 9200012 ) ) && $in === call_user_func( $fb . 'slip', $in, 'video', $video ), 'FX-A12: a video play passes through' );

	// A password-protected or hidden play: passthrough, and its game_ref is never read.
	$GLOBALS['cr_meta_reads']        = array();
	$GLOBALS['cr_passwords'][9200030] = true;
	$locked                           = $play( 9200030, array( 'title' => 'Glasshouse Garden' ), array( 'classification' => 'tabletop', 'snapshot' => array( 'title' => 'Glasshouse Garden' ) ) );
	$hidden                           = new WP_Post( 9200031 );
	$GLOBALS['cr_play_groups'][9200031] = 'board';
	$GLOBALS['cr_meta'][9200031]['_pkiw_game_ref'] = array( 'classification' => 'rpg', 'snapshot' => array( 'title' => 'Hidden Game' ) );
	cr_check(
		$in === call_user_func( $fb . 'spine', $in, 'board', $locked, $ids( 9200030 ) )
		&& $in === call_user_func( $fb . 'slip', $in, 'board', $locked )
		&& $in === call_user_func( $fb . 'spine', $in, 'board', $hidden, $ids( 9200031 ) )
		&& $in === call_user_func( $fb . 'slip', $in, 'board', $hidden ),
		'a password-protected play and a play kind_facts() hides pass through'
	);
	cr_check( array() === $GLOBALS['cr_meta_reads'], 'neither one has its game_ref read', var_export( $GLOBALS['cr_meta_reads'], true ) );

	// Only play facts get the game fact; another kind's facts pass through unread.
	if ( cr_need( $fs . 'add_game_fact', 'add_game_fact() exists' ) ) {
		$GLOBALS['cr_meta_reads']                      = array();
		$GLOBALS['cr_meta'][9200040]['_pkiw_game_ref'] = array( 'classification' => 'rpg', 'snapshot' => array( 'title' => 'Lantern Wardens Core Rulebook' ) );
		$watch                                         = array( 'title' => 'Night Ferry' );
		cr_check(
			$watch === call_user_func( $fs . 'add_game_fact', $watch, 9200040, 'watch' )
			&& array() === call_user_func( $fs . 'add_game_fact', array(), 9200040, 'play' )
			&& array() === $GLOBALS['cr_meta_reads'],
			'a non-play kind and empty facts get no game fact, and no game_ref is read',
			var_export( $GLOBALS['cr_meta_reads'], true )
		);
	}

	// ---- No direct catalog reads anywhere in the theme -----------------------

	cr_check( 0 === $GLOBALS['cr_queries'], 'the theme builds no query of its own (catalog reads go through PKIW)' );
	$hits = array();
	foreach ( array( 'inc', 'templates', 'parts', 'patterns', 'blocks' ) as $dir ) {
		$it = new RecursiveIteratorIterator( new RecursiveDirectoryIterator( CR_GAME_THEME_DIR . '/' . $dir, FilesystemIterator::SKIP_DOTS ) );
		foreach ( $it as $file ) {
			if ( ! preg_match( '/\.(php|html|json|js)$/', $file->getFilename() ) ) {
				continue;
			}
			$text = (string) file_get_contents( $file->getPathname() );
			if ( 1 === preg_match( '/[\'"]_gc_|get_post_meta\([^)]*_gc_|post_type[\'"]?\s*(=>|:)\s*[\'"]gc_game/', $text ) ) {
				$hits[] = substr( $file->getPathname(), strlen( CR_GAME_THEME_DIR ) + 1 );
			}
		}
	}
	cr_check( array() === $hits, 'no theme file reads _gc_ meta or queries the catalog post type', implode( "\n", $hits ) );

	// ---- Where the shelf lives ----------------------------------------------

	$pattern = CR_GAME_THEME_DIR . '/patterns/cr-game-shelf.php';
	$source  = is_file( $pattern ) ? (string) file_get_contents( $pattern ) : '';
	cr_check(
		str_contains( $source, 'Slug: courtneyr-child/cr-game-shelf' )
		&& str_contains( $source, '"tagName":"section"' )
		&& str_contains( $source, '"anchor":"games"' )
		&& str_contains( $source, '"className":"cr-game-shelf"' )
		&& str_contains( $source, '"className":"is-style-cr-cabinet cr-game-shelf__cabinet"' ),
		'patterns/cr-game-shelf.php holds the anchored section and its cabinet group'
	);
	$template = (string) file_get_contents( CR_GAME_THEME_DIR . '/templates/taxonomy-kind-collection.html' );
	cr_check( str_contains( $template, '<!-- wp:pattern {"slug":"courtneyr-child/cr-game-shelf"} /-->' ), 'the collection archive places the game shelf' );

	// ---- The same file without the plugin -----------------------------------

	$cmd    = escapeshellarg( PHP_BINARY ) . ' ' . escapeshellarg( __FILE__ ) . ' --no-plugin 2>&1';
	$lines  = array();
	$status = 0;
	exec( $cmd, $lines, $status );
	cr_check( 0 === $status, 'without Post Kinds: the shelf and the cards render nothing new', implode( "\n", $lines ) );

	echo $GLOBALS['cr_failed'] ? $GLOBALS['cr_failed'] . ' failed, ' . $GLOBALS['cr_passed'] . " passed\n" : 'all ' . $GLOBALS['cr_passed'] . " passed\n";
	exit( $GLOBALS['cr_failed'] ? 1 : 0 );
}
