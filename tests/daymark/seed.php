<?php
/**
 * `wp eval-file tests/daymark/seed.php`: the Daymark Marks fixture.
 *
 * Creates Marks through Daymark's own REST create route (the saved
 * mixed-media control: a staged PNG and MP4, plus a Reply and a Repost),
 * records two copies on each (one Daymark external post, one Share on
 * Mastodon URL, and on the Reply a repeat of the Mastodon URL), adds a
 * private Mark, a password-protected Mark and an ordinary control post, and
 * builds the Stream page and a static front page from the theme's own
 * patterns the way tests/baseline/seed-fixtures.php does. Writes the IDs,
 * permalinks and expected values to CR_DM_OUT. Exits 1 on any failure.
 *
 * Two more Marks, under `props`, carry what only Daymark's mf2 wrapper
 * prints: a Repost routed through Bridgy Fed (the site bridged, the Mark's
 * route recorded) and a Check In with a staged WAV, whose coordinates the
 * site publishes. Only the single-page checks read them.
 *
 * Env: CR_DM_FIXTURES (directory with fixture.png and fixture.mp4), CR_DM_OUT.
 *
 * @package CourtneyrChild
 */

$cr_dm_fail = static function ( string $message ): void {
	fwrite( STDERR, "seed: {$message}\n" ); // phpcs:ignore WordPress.WP.AlternativeFunctions.file_system_operations_fwrite
	exit( 1 );
};

if ( ! defined( 'DAYMARK_VERSION' ) || '0.23.0' !== DAYMARK_VERSION ) {
	$cr_dm_fail( 'Daymark 0.23.0 is not active' );
}
if ( ! class_exists( '\\PKIW\\Integrations\\Daymark_Marks' ) ) {
	$cr_dm_fail( 'Post Kinds with the Daymark integration is not active' );
}
if ( 'courtneyr-child' !== get_option( 'stylesheet' ) ) {
	$cr_dm_fail( 'the site does not run courtneyr-child' );
}

wp_set_current_user( 1 );
global $wp_rewrite;
$wp_rewrite->set_permalink_structure( '/%year%/%monthnum%/%postname%/' );
flush_rewrite_rules();

$cr_dm_request = static function ( array $payload ) use ( $cr_dm_fail ): int {
	( new Daymark_Rate_Limiter() )->reset( Daymark_Rate_Limiter::ACTION_PUBLISH );
	$request = new WP_REST_Request( 'POST', '/daymark/v1/marks' );
	$request->set_header( 'Content-Type', 'application/json' );
	$request->set_header( 'X-WP-Nonce', wp_create_nonce( 'wp_rest' ) );
	$request->set_body( (string) wp_json_encode( $payload + array( 'targets_set' => true ) ) );
	$response = rest_do_request( $request );
	$id       = (int) ( $response->get_data()['id'] ?? 0 );
	if ( $response->is_error() || $id <= 0 || '1' !== get_post_meta( $id, '_daymark_is_mark', true ) ) {
		$cr_dm_fail( 'Daymark create failed: ' . wp_json_encode( $response->get_data() ) );
	}
	return $id;
};

// Post Kinds ships no audio fixture: 0.1 s of 8 kHz mono 8-bit silence.
$cr_dm_wav   = 'RIFF' . pack( 'V', 36 + 800 ) . 'WAVE' . 'fmt ' . pack( 'VvvVVvv', 16, 1, 1, 8000, 8000, 1, 8 ) . 'data' . pack( 'V', 800 ) . str_repeat( "\x80", 800 );
$cr_dm_media = array();
foreach ( array( 'fixture.png' => 'image/png', 'fixture.mp4' => 'video/mp4', 'fixture.wav' => 'audio/wav' ) as $cr_dm_name => $cr_dm_mime ) {
	$cr_dm_bytes = 'fixture.wav' === $cr_dm_name ? $cr_dm_wav : file_get_contents( rtrim( (string) getenv( 'CR_DM_FIXTURES' ), '/' ) . '/' . $cr_dm_name ); // phpcs:ignore WordPress.WP.AlternativeFunctions.file_get_contents_file_get_contents
	if ( false === $cr_dm_bytes || '' === $cr_dm_bytes ) {
		$cr_dm_fail( "missing media fixture {$cr_dm_name}" );
	}
	$cr_dm_file = wp_upload_bits( $cr_dm_name, null, $cr_dm_bytes );
	if ( ! empty( $cr_dm_file['error'] ) ) {
		$cr_dm_fail( "upload {$cr_dm_name}: " . $cr_dm_file['error'] );
	}
	$cr_dm_id = wp_insert_attachment(
		array(
			'post_mime_type' => $cr_dm_mime,
			'post_title'     => $cr_dm_name,
			'post_author'    => 1,
		),
		$cr_dm_file['file'],
		0,
		true
	);
	if ( ! is_int( $cr_dm_id ) ) {
		$cr_dm_fail( "attachment {$cr_dm_name}" );
	}
	update_post_meta( $cr_dm_id, Daymark_Uploads::STAGED_META, 1 );
	update_post_meta( $cr_dm_id, Daymark_Uploads::STAGED_AT_META, time() );
	$cr_dm_media[ $cr_dm_name ] = $cr_dm_id;
}

// The site is bridged with Bridgy Fed and publishes a Check In's coordinates.
// Weather stays off: it is a third-party request the guard would refuse.
update_option( Daymark_Bridgy_Fed::OPTION, '1' );
update_option( Daymark_Settings::PUBLISH_LOCATION, '1' );
update_option( Daymark_Settings::CAPTURE_WEATHER, '0' );

$cr_dm_marks = array(
	'mixed'   => array(
		'payload' => array(
			'caption'   => 'Synthetic mixed-media Mark',
			'media_ids' => array( $cr_dm_media['fixture.png'], $cr_dm_media['fixture.mp4'] ),
		),
		'kind'    => 'photo',
		'target'  => array(),
		'props'   => array( 'video' => array( (string) wp_get_attachment_url( $cr_dm_media['fixture.mp4'] ) ) ),
	),
	'reply'  => array(
		'payload' => array(
			'caption'     => 'Synthetic reply',
			'in_reply_to' => 'https://reply-target.example/post/1',
		),
		'kind'    => 'reply',
		'target'  => array( 'in-reply-to' => 'https://reply-target.example/post/1' ),
	),
	'repost' => array(
		'payload' => array(
			'caption'   => 'Synthetic repost',
			'repost_of' => 'https://repost-target.example/post/2',
		),
		'kind'    => 'repost',
		'target'  => array( 'repost-of' => 'https://repost-target.example/post/2' ),
	),
	'bridged' => array(
		'group'   => 'props',
		'payload' => array(
			'caption'   => 'Synthetic bridged repost',
			'repost_of' => 'https://fediverse.example/@fixture/42',
		),
		'kind'    => 'repost',
		'target'  => array( 'repost-of' => 'https://fediverse.example/@fixture/42' ),
		'props'   => array( 'bridgy-fed' => array( Daymark_Bridgy_Fed::TARGET ) ),
	),
	'checkin' => array(
		'group'   => 'props',
		'payload' => array(
			'caption'      => 'Synthetic check in',
			'primary_type' => 'checkin',
			'place_name'   => 'Fixture Park',
			'location_lat' => 51.5,
			'location_lng' => -0.125,
			'media_ids'    => array( $cr_dm_media['fixture.wav'] ),
		),
		'kind'    => 'checkin',
		'target'  => array(),
		'props'   => array( 'audio' => array( (string) wp_get_attachment_url( $cr_dm_media['fixture.wav'] ) ) ),
		'geo'     => array(
			'latitude'  => '51.5',
			'longitude' => '-0.125',
		),
	),
);

$cr_dm_out = array(
	'marks' => array(),
	'props' => array(),
	'other' => array(),
);
foreach ( $cr_dm_marks as $cr_dm_key => $cr_dm_mark ) {
	$cr_dm_id       = $cr_dm_request( $cr_dm_mark['payload'] );
	if ( 'bridged' === $cr_dm_key ) {
		// Daymark records the route at publish after asking the target's
		// origin, which the guard refuses; record the outcome it would store.
		update_post_meta( $cr_dm_id, Daymark_Bridgy_Fed::META, '1' );
		if ( ! Daymark_Bridgy_Fed::routes_mark( $cr_dm_id ) ) {
			$cr_dm_fail( 'the bridged Repost is not routed through Bridgy Fed' );
		}
	}
	if ( 'checkin' === $cr_dm_key ) {
		$cr_dm_location = json_decode( (string) get_post_meta( $cr_dm_id, '_daymark_location', true ), true );
		$cr_dm_ids      = json_decode( (string) get_post_meta( $cr_dm_id, '_daymark_media_ids', true ), true );
		if ( 'checkin' !== get_post_meta( $cr_dm_id, '_daymark_primary_type', true ) || 51.5 !== (float) ( $cr_dm_location['lat'] ?? 0 ) || ! Daymark_Settings::publish_location_publicly( $cr_dm_id ) || ! in_array( $cr_dm_media['fixture.wav'], array_map( 'intval', (array) $cr_dm_ids ), true ) ) {
			$cr_dm_fail( 'the Check In lacks its type, public location or audio: ' . wp_json_encode( array( $cr_dm_location, $cr_dm_ids ) ) );
		}
	}
	$cr_dm_bluesky  = "https://bsky.example/profile/fixture/post/{$cr_dm_key}";
	$cr_dm_mastodon = "https://mastodon.example/@fixture/{$cr_dm_key}";
	$cr_dm_external = array(
		array(
			'external_url' => $cr_dm_bluesky,
			'label'        => 'Bluesky',
		),
	);
	if ( 'reply' === $cr_dm_key ) {
		// The same copy recorded twice: Daymark's external post and Share on Mastodon.
		$cr_dm_external[] = array(
			'external_url' => $cr_dm_mastodon,
			'label'        => 'Mastodon',
		);
	}
	update_post_meta( $cr_dm_id, '_daymark_external_posts', wp_slash( (string) wp_json_encode( $cr_dm_external ) ) );
	update_post_meta( $cr_dm_id, '_share_on_mastodon_url', $cr_dm_mastodon );
	$cr_dm_kinds = wp_get_object_terms( $cr_dm_id, 'kind', array( 'fields' => 'slugs' ) );
	if ( array( $cr_dm_mark['kind'] ) !== $cr_dm_kinds ) {
		$cr_dm_fail( "{$cr_dm_key} kind is " . wp_json_encode( $cr_dm_kinds ) );
	}
	$cr_dm_out[ $cr_dm_mark['group'] ?? 'marks' ][ $cr_dm_key ] = array(
		'id'         => $cr_dm_id,
		'url'        => get_permalink( $cr_dm_id ),
		'kind'       => $cr_dm_mark['kind'],
		'kind_url'   => get_term_link( $cr_dm_mark['kind'], 'kind' ),
		'target'     => $cr_dm_mark['target'],
		'copies'     => array( $cr_dm_bluesky, $cr_dm_mastodon ),
		'copy_count' => 2,
		'props'      => $cr_dm_mark['props'] ?? array(),
		'geo'        => $cr_dm_mark['geo'] ?? null,
	);
}

// Core visibility comes first: a private Mark and a password-protected Mark.
$cr_dm_private = $cr_dm_request(
	array(
		'caption'     => 'Synthetic private reply',
		'in_reply_to' => 'https://private-target.example/post/9',
	)
);
wp_update_post(
	array(
		'ID'          => $cr_dm_private,
		'post_status' => 'private',
	)
);
$cr_dm_locked = $cr_dm_request(
	array(
		'caption'     => 'Synthetic locked reply',
		'in_reply_to' => 'https://locked-target.example/post/8',
	)
);
wp_update_post(
	array(
		'ID'            => $cr_dm_locked,
		'post_password' => 'fixture-password',
	)
);
update_post_meta( $cr_dm_locked, '_share_on_mastodon_url', 'https://mastodon.example/@fixture/locked' );
foreach ( array( 'private' => $cr_dm_private, 'locked' => $cr_dm_locked ) as $cr_dm_key => $cr_dm_id ) {
	$cr_dm_out['other'][ $cr_dm_key ] = array(
		'id'  => $cr_dm_id,
		'url' => get_permalink( $cr_dm_id ),
	);
}
$cr_dm_out['other']['locked']['secrets'] = array( 'locked-target.example', 'mastodon.example/@fixture/locked' );

$cr_dm_control = wp_insert_post(
	array(
		'post_status'  => 'publish',
		'post_title'   => 'Ordinary control post',
		'post_content' => "<!-- wp:paragraph -->\n<p>Control body.</p>\n<!-- /wp:paragraph -->",
	),
	true
);
if ( is_wp_error( $cr_dm_control ) ) {
	$cr_dm_fail( 'control post' );
}
$cr_dm_out['other']['control'] = array(
	'id'  => $cr_dm_control,
	'url' => get_permalink( $cr_dm_control ),
);

// The Stream page holds the theme's stream loop as its own query (tests/baseline/seed-fixtures.php).
ob_start();
include get_stylesheet_directory() . '/patterns/cr-archive-stream-loop.php';
$cr_dm_stream_loop = str_replace( '"inherit":true', '"inherit":false', (string) ob_get_clean() );
// The homepage lane: the theme's Field Notes pattern, whose Stream query carries pkiwSurface "stream".
ob_start();
include get_stylesheet_directory() . '/patterns/cr-home-field-notes.php';
$cr_dm_home_markup = (string) ob_get_clean();
if ( ! str_contains( $cr_dm_stream_loop, 'wp:query' ) || ! str_contains( $cr_dm_home_markup, '"pkiwSurface":"stream"' ) ) {
	$cr_dm_fail( 'the stream loop or homepage Stream lane pattern changed shape' );
}
$cr_dm_stream = wp_insert_post(
	array(
		'post_type'    => 'page',
		'post_status'  => 'publish',
		'post_name'    => 'stream',
		'post_title'   => 'Stream',
		'post_content' => $cr_dm_stream_loop,
	)
);
$cr_dm_home   = wp_insert_post(
	array(
		'post_type'    => 'page',
		'post_status'  => 'publish',
		'post_name'    => 'home',
		'post_title'   => 'Home',
		'post_content' => $cr_dm_home_markup,
	)
);
update_option( 'show_on_front', 'page' );
update_option( 'page_on_front', $cr_dm_home );
$cr_dm_out['pages'] = array(
	'stream' => get_permalink( $cr_dm_stream ),
	'home'   => home_url( '/' ),
);
$cr_dm_out['app'] = home_url( '/daymark/' );

file_put_contents( (string) getenv( 'CR_DM_OUT' ), (string) wp_json_encode( $cr_dm_out, JSON_PRETTY_PRINT | JSON_UNESCAPED_SLASHES ) ); // phpcs:ignore WordPress.WP.AlternativeFunctions.file_system_operations_file_put_contents
echo 'seeded ', count( $cr_dm_out['marks'] ), ' public Marks, ', count( $cr_dm_out['props'] ), " Marks for Daymark's own properties, 1 private, 1 locked, 1 control post\n";
