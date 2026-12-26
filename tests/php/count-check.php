<?php
/**
 * Count one check. Each test's assertion helper requires this file every time it runs a check.
 *
 * tests/php/run.sh reads the count, so text a test prints while setting up never passes for a check.
 * Some tests start a copy of themselves with --no-plugin. That copy inherits the variable, so its
 * checks are left out: otherwise a test that quit before its own first check would still pass.
 *
 * @package Courtneyr_Child
 */

if ( getenv( 'CR_CHECK_COUNT_FILE' ) && ! in_array( '--no-plugin', $_SERVER['argv'] ?? array(), true ) ) {
	file_put_contents( getenv( 'CR_CHECK_COUNT_FILE' ), "1\n", FILE_APPEND );
}
