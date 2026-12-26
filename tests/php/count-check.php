<?php
/**
 * Count one check. Each test's assertion helper requires this file every time it runs a check.
 *
 * tests/php/run.sh reads the count, so text a test prints while setting up never passes for a check.
 *
 * @package Courtneyr_Child
 */

if ( getenv( 'CR_CHECK_COUNT_FILE' ) ) {
	file_put_contents( getenv( 'CR_CHECK_COUNT_FILE' ), "1\n", FILE_APPEND );
}
