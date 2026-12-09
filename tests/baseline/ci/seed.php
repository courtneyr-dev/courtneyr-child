<?php
// CI: run seed-fixtures.php inside Playground's runPHP step, which has no wp-cli. The tool's
// folder is mounted at /wordpress/baseline-tool.
if ( ! class_exists( 'WP_CLI' ) ) {
	class WP_CLI {
		public static function success( $m ) {
			echo "Success: $m\n";
		}
		public static function error( $m ) {
			throw new RuntimeException( $m );
		}
	}
}
require '/wordpress/baseline-tool/seed-fixtures.php';
