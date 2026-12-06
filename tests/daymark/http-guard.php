<?php
/**
 * Must-use plugin for the Daymark Marks fixture: refuse every outbound HTTP
 * request and log its URL to CR_DM_HTTP_LOG, so nothing leaves the test and
 * the run can count what was tried. Daymark's Check In weather lookup is off
 * through its own switch.
 *
 * @package CourtneyrChild
 */

add_filter(
	'pre_http_request',
	static function ( $result, $args, $url ) {
		$log = (string) getenv( 'CR_DM_HTTP_LOG' );
		if ( '' === $log ) {
			$log = __DIR__ . '/http-guard.log';
		}
		// The eight calls that led here, innermost first, past the HTTP API itself.
		$chain = array();
		foreach ( debug_backtrace( DEBUG_BACKTRACE_IGNORE_ARGS ) as $frame ) { // phpcs:ignore WordPress.PHP.DevelopmentFunctions.error_log_debug_backtrace
			$name = ( $frame['class'] ?? '' ) . ( isset( $frame['class'] ) ? '::' : '' ) . $frame['function'];
			if ( preg_match( '/^(WP_Hook::|apply_filters|WP_Http::|wp_(safe_)?remote_|{closure)/', $name ) ) {
				continue;
			}
			$chain[] = $name;
			if ( count( $chain ) >= 8 ) {
				break;
			}
		}
		file_put_contents( $log, (string) $url . "\t" . implode( ' < ', $chain ) . "\n", FILE_APPEND ); // phpcs:ignore WordPress.WP.AlternativeFunctions.file_system_operations_file_put_contents
		return new WP_Error( 'cr_dm_blocked', 'The Daymark Marks fixture refuses outbound requests.' );
	},
	PHP_INT_MAX,
	3
);
add_filter( 'daymark_capture_weather', '__return_false' );
// Core's update checks on admin screens would fill the log with api.wordpress.org.
remove_action( 'admin_init', '_maybe_update_core' );
remove_action( 'admin_init', '_maybe_update_plugins' );
remove_action( 'admin_init', '_maybe_update_themes' );
remove_action( 'init', 'wp_schedule_update_checks' );
