<?php
/**
 * Must-use plugin for the Daymark co-install matrix.
 *
 * Every outbound HTTP request is logged to CO_HTTP_LOG and refused, except
 * RSS Chat's /newpost, which gets a synthetic receipt so a Send can finish
 * and record its id. RSS Chat's item filter logs each send with the post's
 * saved state at that moment, so the matrix can tell a send made from the
 * final Mark from one made from temporary metadata. Nothing leaves the
 * runner.
 *
 * Log lines, tab separated:
 *   HTTP  <url>  answered|refused
 *   SEND  <post id>  <_daymark_is_mark>  <kinds>  <format>  <status>
 *
 * @package CourtneyrChild
 */

/**
 * Append one line to the matrix's request log.
 *
 * @param array<int, string|int> $fields Fields.
 */
function cr_co_log( array $fields ): void {
	$log = (string) getenv( 'CO_HTTP_LOG' );
	if ( '' === $log ) {
		$log = __DIR__ . '/cr-co-http.log';
	}
	file_put_contents( $log, implode( "\t", array_map( 'strval', $fields ) ) . "\n", FILE_APPEND ); // phpcs:ignore WordPress.WP.AlternativeFunctions.file_system_operations_file_put_contents
}

add_filter(
	'pre_http_request',
	static function ( $result, $args, $url ) {
		unset( $args );
		if ( false !== $result ) {
			// An earlier filter answered without a request.
			return $result;
		}
		$url = (string) $url;
		if ( false !== strpos( $url, '/newpost' ) ) {
			static $cr_co_next = 4240;
			++$cr_co_next;
			cr_co_log( array( 'HTTP', $url, 'answered' ) );
			return array(
				'headers'  => new \WpOrg\Requests\Utility\CaseInsensitiveDictionary( array( 'content-type' => 'application/json' ) ),
				'body'     => (string) wp_json_encode(
					array(
						'id'   => $cr_co_next,
						'guid' => 'https://rss.chat/?id=' . $cr_co_next,
					)
				),
				'response' => array(
					'code'    => 200,
					'message' => 'OK',
				),
				'cookies'  => array(),
				'filename' => null,
			);
		}
		cr_co_log( array( 'HTTP', $url, 'refused' ) );
		return new WP_Error( 'cr_co_blocked', 'The co-install matrix refuses outbound requests.' );
	},
	PHP_INT_MAX,
	3
);

add_filter(
	'rss_chat_post_item',
	static function ( $item, $post ) {
		$post_id = (int) ( $post->ID ?? 0 );
		$kinds   = taxonomy_exists( 'kind' ) ? wp_get_object_terms( $post_id, 'kind', array( 'fields' => 'slugs' ) ) : array();
		// RSS Chat Routing answers get_the_terms with a stand-in "chat"
		// format for the length of the send; read the stored terms instead.
		$format = wp_get_object_terms( $post_id, 'post_format', array( 'fields' => 'slugs' ) );
		$format = is_array( $format ) && array() !== $format ? str_replace( 'post-format-', '', (string) $format[0] ) : 'standard';
		cr_co_log(
			array(
				'SEND',
				$post_id,
				(string) get_post_meta( $post_id, '_daymark_is_mark', true ),
				is_array( $kinds ) ? implode( ',', $kinds ) : '',
				$format,
				get_post_status( $post_id ),
			)
		);
		return $item;
	},
	PHP_INT_MAX,
	2
);

/**
 * The first plugin or theme file in the current call stack, so a notice core
 * raises on a plugin's behalf names the plugin.
 *
 * @return string "path:line", or "core".
 */
function cr_co_caller(): string {
	foreach ( debug_backtrace( DEBUG_BACKTRACE_IGNORE_ARGS ) as $frame ) { // phpcs:ignore WordPress.PHP.DevelopmentFunctions.error_log_debug_backtrace
		$file = (string) ( $frame['file'] ?? '' );
		if ( '' === $file || __FILE__ === $file || str_contains( $file, '/mu-plugins/' ) || str_contains( $file, 'sqlite-database-integration' ) ) {
			continue;
		}
		$stack = (string) getenv( 'CO_STACK' );
		if ( ( '' !== $stack && str_starts_with( $file, $stack . '/' ) ) || preg_match( '#/wp-content/(plugins|themes)/#', $file ) ) {
			return $file . ':' . (int) ( $frame['line'] ?? 0 );
		}
	}
	return 'core';
}

foreach ( array( 'doing_it_wrong_run', 'deprecated_function_run', 'deprecated_argument_run', 'deprecated_hook_run', 'deprecated_file_included' ) as $cr_co_hook ) {
	add_action(
		$cr_co_hook,
		static function ( $name = '' ) use ( $cr_co_hook ): void {
			error_log( 'PHP Notice:  ' . $cr_co_hook . ' ' . $name . ' called from ' . cr_co_caller() ); // phpcs:ignore WordPress.PHP.DevelopmentFunctions.error_log_error_log
		},
		10,
		1
	);
}

// Daymark's Check In weather lookup is a third-party request.
add_filter( 'daymark_capture_weather', '__return_false' );
// Core's update checks would fill the log with api.wordpress.org.
remove_action( 'admin_init', '_maybe_update_core' );
remove_action( 'admin_init', '_maybe_update_plugins' );
remove_action( 'admin_init', '_maybe_update_themes' );
remove_action( 'init', 'wp_schedule_update_checks' );
