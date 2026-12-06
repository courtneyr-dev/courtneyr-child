<?php
// `wp eval-file tests/baseline/seed-fixtures.php`: the posts and pages the published-page baseline
// shoots, on top of the theme unit test WXR. Reruns update in place (slugs start with w0-). Fixed
// dates on 2026-11-27, newer than every WXR post, so all ten posts reach the 10-item feed and the
// routes resolve to the same posts on every run. The private check-in's strings
// come from privacy.json, which baseline.mjs reads to assert they never reach a visitor.
wp_set_current_user( 1 );

function w0_p( $t ) {
	return "<!-- wp:paragraph -->\n<p>$t</p>\n<!-- /wp:paragraph -->\n\n";
}
function w0_h( $t, $level = 2 ) {
	return "<!-- wp:heading {\"level\":$level} -->\n<h$level class=\"wp-block-heading\">$t</h$level>\n<!-- /wp:heading -->\n\n";
}
function w0_words( $n ) {
	$w = explode( ' ', 'the reader follows each line of this paragraph and the next one carries the thought forward without a break in the measure' );
	$o = array();
	for ( $i = 0; $i < $n; $i++ ) {
		$o[] = $w[ $i % count( $w ) ];
	}
	return implode( ' ', $o );
}
function w0_card( $block, $attrs ) {
	return '<!-- wp:post-kinds-indieweb/' . $block . ' ' . wp_json_encode( $attrs ) . " /-->\n\n";
}

// Solid-color PNGs made here, so the fixture needs no network and no binary in git.
function w0_image( $slug, $rgb, $w = 1200, $h = 800 ) {
	$found = get_posts( array( 'post_type' => 'attachment', 'name' => $slug, 'post_status' => 'inherit', 'numberposts' => 1 ) );
	if ( $found ) {
		return $found[0]->ID;
	}
	$img = imagecreatetruecolor( $w, $h );
	imagefill( $img, 0, 0, imagecolorallocate( $img, $rgb[0], $rgb[1], $rgb[2] ) );
	imagefilledrectangle( $img, (int) ( $w * 0.1 ), (int) ( $h * 0.1 ), (int) ( $w * 0.4 ), (int) ( $h * 0.5 ), imagecolorallocate( $img, 255, 255, 255 ) );
	require_once ABSPATH . 'wp-admin/includes/image.php';
	require_once ABSPATH . 'wp-admin/includes/file.php';
	require_once ABSPATH . 'wp-admin/includes/media.php';
	$tmp = wp_tempnam( $slug . '.png' );
	imagepng( $img, $tmp );
	$id = media_handle_sideload( array( 'name' => $slug . '.png', 'tmp_name' => $tmp ), 0, $slug, array( 'post_name' => $slug, 'post_date' => '2024-01-01 00:00:00' ) );
	if ( is_wp_error( $id ) ) {
		WP_CLI::error( $id->get_error_message() );
	}
	update_post_meta( $id, '_wp_attachment_image_alt', 'Fixture image ' . $slug );
	return $id;
}

function w0_upsert( $slug, $args, $kind = null, $meta = array(), $thumb = null ) {
	$type     = $args['post_type'] ?? 'post';
	$existing = get_page_by_path( $slug, OBJECT, $type );
	$post     = array_merge(
		array( 'post_name' => $slug, 'post_status' => 'publish', 'post_type' => $type, 'post_author' => 1 ),
		$args
	);
	if ( $existing ) {
		$post['ID'] = $existing->ID;
	}
	$id = wp_insert_post( wp_slash( $post ), true );
	if ( is_wp_error( $id ) ) {
		WP_CLI::error( "$slug: " . $id->get_error_message() );
	}
	if ( $kind ) {
		wp_set_object_terms( $id, $kind, 'kind' );
	}
	foreach ( $meta as $k => $v ) {
		update_post_meta( $id, $k, $v );
	}
	if ( $thumb ) {
		set_post_thumbnail( $id, $thumb );
	}
	return $id;
}

$blue  = w0_image( 'w0-image-blue', array( 30, 80, 160 ) );
$green = w0_image( 'w0-image-green', array( 30, 130, 70 ) );
$red   = w0_image( 'w0-image-red', array( 170, 40, 40 ) );

// One single per kind, oldest first so the newest post stays a WXR post.
w0_upsert( 'w0-watch', array( 'post_title' => 'Watched Arrival', 'post_date' => '2026-11-27 01:00:00', 'post_content' => w0_card( 'watch-card', array( 'mediaTitle' => 'Arrival', 'mediaType' => 'movie', 'releaseYear' => 2016, 'director' => 'Denis Villeneuve', 'rating' => 4, 'watchedAt' => '2026-11-27 01:00:00', 'review' => 'The language scenes hold up.', 'watchUrl' => 'https://www.netflix.com/title/80117401', 'imdbId' => 'tt2543164', 'tmdbId' => '329865' ) ) . w0_p( 'Second viewing. ' . w0_words( 30 ) ) ), 'watch', array( '_pkiw_watch_title' => 'Arrival', '_pkiw_watch_year' => '2016' ) );
w0_upsert( 'w0-quote', array( 'post_title' => 'Quote from a talk', 'post_date' => '2026-11-27 02:00:00', 'post_content' => "<!-- wp:quote -->\n<blockquote class=\"wp-block-quote\">" . w0_p( 'Make the change easy, then make the easy change.' ) . "<cite>Kent Beck</cite></blockquote>\n<!-- /wp:quote -->\n\n" . w0_p( 'Still the best advice on refactoring.' ) ), 'quote', array( '_pkiw_cite_name' => 'Kent Beck', '_pkiw_cite_url' => 'https://example.invalid/kent-beck' ) );
w0_upsert( 'w0-checkin', array( 'post_title' => 'Checked in at the public library', 'post_date' => '2026-11-27 03:00:00', 'post_content' => w0_card( 'checkin-card', array( 'venueName' => 'Central Library', 'locality' => 'Springfield', 'region' => 'IL', 'country' => 'US', 'locationPrivacy' => 'approximate', 'checkinAt' => '2026-11-27 03:30:00', 'note' => 'Study session, no featured image on this one.', 'showMap' => false ) ) ), 'checkin', array( '_pkiw_checkin_name' => 'Central Library', '_pkiw_checkin_locality' => 'Springfield', '_pkiw_geo_privacy' => 'approximate' ) );
w0_upsert( 'w0-listen', array( 'post_title' => 'Listened to Teardrop', 'post_date' => '2026-11-27 04:00:00', 'post_content' => w0_card( 'listen-card', array( 'trackTitle' => 'Teardrop', 'artistName' => 'Massive Attack', 'albumTitle' => 'Mezzanine', 'releaseDate' => '1998', 'listenedAt' => '2026-11-27 04:00:00', 'rating' => 5 ) ) ), 'listen', array( '_pkiw_listen_track' => 'Teardrop', '_pkiw_listen_artist' => 'Massive Attack', '_pkiw_listen_album' => 'Mezzanine' ) );
w0_upsert( 'w0-read', array( 'post_title' => 'Reading The Dispossessed', 'post_date' => '2026-11-27 05:00:00', 'post_content' => w0_card( 'read-card', array( 'bookTitle' => 'The Dispossessed', 'authorName' => 'Ursula K. Le Guin', 'pageCount' => 387, 'currentPage' => 120, 'readStatus' => 'reading', 'startedAt' => '2026-11-20' ) ) ), 'read', array( '_pkiw_read_title' => 'The Dispossessed', '_pkiw_read_author' => 'Ursula K. Le Guin', '_pkiw_read_status' => 'reading' ) );

// Privacy fixture: every string in privacy.json must stay off the single, /stream/ and /feed/.
$private = json_decode( file_get_contents( __DIR__ . '/privacy.json' ), true )['strings'];
w0_upsert(
	'w0-checkin-private',
	array( 'post_title' => 'Checked in somewhere private', 'post_date' => '2026-11-27 06:00:00', 'post_content' => w0_card( 'checkin-card', array( 'venueName' => $private['venue'], 'address' => $private['address'], 'locality' => $private['locality'], 'region' => 'IL', 'country' => 'US', 'postalCode' => $private['postal'], 'latitude' => (float) $private['latitude'], 'longitude' => (float) $private['longitude'], 'locationPrivacy' => 'private', 'checkinAt' => '2026-11-27 06:30:00', 'note' => 'This one has a featured image and a private location.', 'showMap' => true ) ) ),
	'checkin',
	array( '_pkiw_checkin_name' => $private['venue'], '_pkiw_checkin_address' => $private['address'], '_pkiw_checkin_locality' => $private['locality'], '_pkiw_geo_latitude' => $private['latitude'], '_pkiw_geo_longitude' => $private['longitude'], '_pkiw_geo_privacy' => 'private' ),
	$red
);

// Stress fixtures.
$long_title = 'A deliberately long post title that keeps going past every line length the header, the card grid and the feed were designed around, to see where it wraps';
$long_url   = 'https://example.invalid/' . str_repeat( 'averylongpathsegmentwithnobreaks', 8 ) . '?query=' . str_repeat( 'x', 80 );
w0_upsert( 'w0-long-title', array( 'post_title' => $long_title, 'post_date' => '2026-11-27 07:00:00', 'post_content' => w0_p( 'An unbroken URL follows.' ) . w0_p( '<a href="' . esc_url( $long_url ) . '">' . esc_html( $long_url ) . '</a>' ) . w0_p( str_repeat( 'Unbrokenwordwithoutanyspaces', 10 ) ) ) );
$code    = "<!-- wp:code -->\n<pre class=\"wp-block-code\"><code>function add( a, b ) {\n\treturn a + b; // a long comment that runs past the measure of the column to force horizontal overflow handling\n}</code></pre>\n<!-- /wp:code -->\n\n";
$table   = "<!-- wp:table -->\n<figure class=\"wp-block-table\"><table><thead><tr><th>Kind</th><th>Count</th><th>Notes</th></tr></thead><tbody><tr><td>watch</td><td>12</td><td>Films and episodes</td></tr><tr><td>listen</td><td>340</td><td>Scrobbles</td></tr></tbody></table><figcaption class=\"wp-element-caption\">A table with a caption</figcaption></figure>\n<!-- /wp:table -->\n\n";
$figure  = '<!-- wp:image {"id":' . $blue . ',"sizeSlug":"large"} -->' . "\n" . '<figure class="wp-block-image size-large"><img src="' . esc_url( wp_get_attachment_image_url( $blue, 'large' ) ) . '" alt="Fixture image w0-image-blue" class="wp-image-' . $blue . '"/><figcaption class="wp-element-caption">A captioned figure</figcaption></figure>' . "\n<!-- /wp:image -->\n\n";
$gallery = '<!-- wp:gallery {"linkTo":"none"} -->' . "\n" . '<figure class="wp-block-gallery has-nested-images columns-default is-cropped">';
foreach ( array( $blue, $green, $red ) as $gid ) {
	$gallery .= '<!-- wp:image {"id":' . $gid . ',"sizeSlug":"large"} -->' . "\n" . '<figure class="wp-block-image size-large"><img src="' . esc_url( wp_get_attachment_image_url( $gid, 'large' ) ) . '" alt="Gallery image ' . $gid . '" class="wp-image-' . $gid . '"/></figure>' . "\n<!-- /wp:image -->\n";
}
$gallery .= "</figure>\n<!-- /wp:gallery -->\n\n";
$embed   = "<!-- wp:embed {\"url\":\"https://www.youtube.com/watch?v=dQw4w9WgXcQ\",\"type\":\"video\",\"providerNameSlug\":\"youtube\"} -->\n<figure class=\"wp-block-embed is-type-video is-provider-youtube wp-block-embed-youtube\"><div class=\"wp-block-embed__wrapper\">\nhttps://www.youtube.com/watch?v=dQw4w9WgXcQ\n</div></figure>\n<!-- /wp:embed -->\n\n";
w0_upsert( 'w0-blocks', array( 'post_title' => 'Code, table, figure, gallery and embed', 'post_date' => '2026-11-27 08:00:00', 'post_content' => w0_p( 'Block stress post.' ) . $code . $table . $figure . $gallery . $embed ), null, array(), $green );
// Chat Log block (chatlog/conversation from Post Formats), as courtneyr.dev's chat posts use it:
// the bubbles display with the author highlighted, and the IRC display with a line long enough to
// wrap on a phone. Fixed timestamps keep the render the same between boots.
$w0_transcript = "[09:00:00] Courtney: Who wrote the first certification proposal?\n[09:01:00] Andrea: The 2010 chat room thread did, after a long argument about what a test should cover.\n[09:02:00] Courtney: And the developer exam launched this year.\n[09:03:00] Sam: A longer reply that runs past the width of a phone, so the IRC display has to wrap it under the speaker name instead of overlapping.";
$w0_chat       = '<!-- wp:chatlog/conversation ' . wp_json_encode( array( 'rawTranscript' => $w0_transcript, 'source' => 'auto', 'displayStyle' => 'bubbles', 'highlightCurrentUser' => 'Courtney' ) ) . " /-->\n\n" . '<!-- wp:chatlog/conversation ' . wp_json_encode( array( 'rawTranscript' => $w0_transcript, 'source' => 'auto', 'displayStyle' => 'irc' ) ) . " /-->\n\n";
$w0_chat_id    = w0_upsert( 'w0-chat', array( 'post_title' => 'Chat log excerpt', 'post_date' => '2026-11-27 08:30:00', 'post_content' => w0_p( 'A chat excerpt in both displays.' ) . $w0_chat ) );
set_post_format( $w0_chat_id, 'chat' );
// The chatlog route proves nothing unless the Chat Log renders: stop the seed if the block isn't
// registered (Post Formats inactive) or the post doesn't render both displays (bad markup).
if ( ! WP_Block_Type_Registry::get_instance()->is_registered( 'chatlog/conversation' ) ) {
	WP_CLI::error( 'w0-chat: chatlog/conversation is not registered, so the chatlog route would show no Chat Log.' );
}
$w0_chat_html = do_blocks( get_post( $w0_chat_id )->post_content );
foreach ( array( 'chatlog--bubbles', 'chatlog--irc' ) as $w0_display ) {
	if ( false === strpos( $w0_chat_html, $w0_display ) ) {
		WP_CLI::error( "w0-chat: the post renders no {$w0_display} display." );
	}
}

$long = w0_p( 'Leading paragraph. ' . w0_words( 80 ) );
for ( $s = 1; $s <= 6; $s++ ) {
	$long .= w0_h( "Section $s" ) . w0_p( w0_words( 120 ) ) . w0_p( w0_words( 120 ) );
}
w0_upsert( 'w0-long-form', array( 'post_title' => 'Long-form essay', 'post_date' => '2026-11-27 09:00:00', 'post_content' => $long, 'page_template' => 'long-form-article' ), 'article' );

// An article in the default single template with a Merge Conflicts evidence label. The label
// loads cr-evidence-labels.css, which widens Post Kinds' .pkiw-singular-entry to the wide size, so
// the contents rail sits in a 1100px wrapper while the prose stays 720px (the live bug of 2026-12-01).
$evidence  = "<!-- wp:group {\"className\":\"cr-evidence\",\"align\":\"wide\"} -->\n<div class=\"wp-block-group alignwide cr-evidence\">";
$evidence .= "<!-- wp:group {\"className\":\"cr-evidence__row\"} -->\n<div class=\"wp-block-group cr-evidence__row\">";
$evidence .= "<!-- wp:paragraph {\"className\":\"cr-evidence-label cr-evidence-label--verified\"} -->\n<p class=\"cr-evidence-label cr-evidence-label--verified\"><a aria-label=\"verified: what this evidence label means\" href=\"/merge-conflicts-methods/#verified\">verified</a></p>\n<!-- /wp:paragraph -->\n\n";
$evidence .= "<!-- wp:group {\"className\":\"cr-evidence__body\"} -->\n<div class=\"wp-block-group cr-evidence__body\">" . w0_p( 'The package registry lists the same project. ' . w0_words( 30 ) ) . "</div>\n<!-- /wp:group -->";
$evidence .= "</div>\n<!-- /wp:group --></div>\n<!-- /wp:group -->\n\n";
$with_evidence = w0_p( 'Leading paragraph. ' . w0_words( 60 ) ) . $evidence;
for ( $s = 1; $s <= 6; $s++ ) {
	$with_evidence .= w0_h( "Part $s" ) . w0_p( w0_words( 120 ) );
}
w0_upsert( 'w0-evidence', array( 'post_title' => 'Essay with an evidence label', 'post_date' => '2026-11-26 12:00:00', 'post_content' => $with_evidence ), 'article' );

// An article with 20 sections, so the contents rail scrolls inside itself (tests/browser/toc-rail-position.mjs).
$long_toc = w0_p( 'Leading paragraph. ' . w0_words( 40 ) );
for ( $s = 1; $s <= 20; $s++ ) {
	$long_toc .= w0_h( "Step $s" ) . w0_p( w0_words( 60 ) );
}
w0_upsert( 'w0-long-toc', array( 'post_title' => 'Essay with twenty sections', 'post_date' => '2026-11-26 11:00:00', 'post_content' => $long_toc ), 'article' );

// Social Webmention Importer: a curated LinkedIn reply (it gets the theme's LinkedIn badge), a
// curated X reply (its x.com author URL gets the theme's href-keyed X badge) and a plain comment,
// with the meta a real import writes. An old date keeps it off the dated and listing routes.
// The seed fails unless SWI is active and each comment, found by ID, renders as SWI would: its
// provider class and one source label for the imports, neither for the plain comment. The IDs go
// to the cr_baseline_swi_comments option for the capture step's own check of the served page.
// Its own scope, so none of these variables (a WP_Comment among them) leak into the rest of the
// seed or boot.mjs.
( function () {
	if ( ! class_exists( '\\CourtneyRDev\\SocialWebmentionImporter\\Plugin' ) ) {
		WP_CLI::error( 'w0-social-replies: Social Webmention Importer is not active' );
	}
	// w0-social-replies mixes a LinkedIn import, an X import and a plain comment; w0-social-x-only
	// has an X import alone, so the LinkedIn badge sheet never loads there.
	$posts      = array(
		'mixed' => array(
			'w0-social-replies',
			array( 'post_title' => 'Replies from social networks', 'post_date' => '2010-01-01 00:00:00', 'comment_status' => 'open', 'post_content' => w0_p( 'A post with replies brought in from LinkedIn and X.' ) ),
			array(
				'linkedin' => array( 'Robin LinkedIn', 'https://www.linkedin.com/in/robin-example/', 'https://www.linkedin.com/feed/update/urn:li:activity:7000000000000000001/' ),
				'x'        => array( 'Sam X', 'https://x.com/sam_example', 'https://x.com/sam_example/status/1' ),
				'plain'    => array( 'Pat Plain', '', '' ),
			),
		),
		'xonly' => array(
			'w0-social-x-only',
			array( 'post_title' => 'A reply from X', 'post_date' => '2010-01-02 00:00:00', 'comment_status' => 'open', 'post_content' => w0_p( 'A post with one reply brought in from X.' ) ),
			array(
				'x' => array( 'Jo X', 'https://x.com/jo_example', 'https://x.com/jo_example/status/2' ),
			),
		),
	);
	$social_ids = array();
	foreach ( $posts as $group => list( $slug, $args, $replies ) ) {
		$post_id = w0_upsert( $slug, $args );
		foreach ( get_comments( array( 'post_id' => $post_id, 'status' => 'all', 'fields' => 'ids' ) ) as $old ) {
			wp_delete_comment( $old, true );
		}
		$minute = 0;
		foreach ( $replies as $key => list( $author, $author_url, $source ) ) {
			$date = substr( $args['post_date'], 0, 10 ) . sprintf( ' 01:%02d:00', $minute++ );
			$cid  = wp_insert_comment( array( 'comment_post_ID' => $post_id, 'comment_author' => $author, 'comment_author_url' => $author_url, 'comment_content' => 'Thanks for writing this up.', 'comment_date' => $date, 'comment_date_gmt' => $date, 'comment_approved' => 1 ) );
			if ( ! $cid ) {
				WP_CLI::error( "$slug: could not add the $author comment" );
			}
			if ( 'plain' !== $key ) {
				add_comment_meta( $cid, 'protocol', 'social-linkback', true );
				add_comment_meta( $cid, 'url', $source, true );
				add_comment_meta( $cid, '_swi_provider', $key, true );
				add_comment_meta( $cid, '_swi_import_mode', 'social-linkback', true );
				add_comment_meta( $cid, '_swi_original_source_url', $source, true );
			}
			$social_ids[ $group ][ $key ] = (int) $cid;
		}
	}
	// SWI's own output for each comment, called directly: the full page, with every theme and plugin
	// filter, is the capture step's check (ci/check-swi.mjs).
	$swi_display = '\\CourtneyRDev\\SocialWebmentionImporter\\Display\\Attribution';
	foreach ( $social_ids as $group => $ids ) {
		foreach ( $ids as $key => $cid ) {
			$swi_comment = get_comment( $cid );
			try {
				$classes = (array) $swi_display::provider_comment_class( array(), '', (string) $cid, $swi_comment );
				$html    = (string) $swi_display::append_source_label( (string) $swi_comment->comment_content, $swi_comment );
			} catch ( Throwable $e ) {
				WP_CLI::error( sprintf( '%s: SWI failed to render comment %d (%s): %s', $posts[ $group ][0], $cid, $key, $e->getMessage() ) );
			}
			$providers = array_values( array_filter( $classes, fn( $c ) => str_starts_with( (string) $c, 'swi-provider-' ) ) );
			$labels    = 0;
			$tags      = new WP_HTML_Tag_Processor( $html );
			while ( $tags->next_tag( array( 'class_name' => 'swi-source-label' ) ) ) {
				++$labels;
			}
			$want = 'plain' === $key ? array( array(), 0 ) : array( array( "swi-provider-$key" ), 1 );
			if ( array( $providers, $labels ) !== $want ) {
				WP_CLI::error( sprintf( '%s: comment %d (%s) renders classes %s and %d source labels; expected %s and %d', $posts[ $group ][0], $cid, $key, wp_json_encode( $providers ), $labels, wp_json_encode( $want[0] ), $want[1] ) );
			}
		}
	}
	update_option( 'cr_baseline_swi_comments', $social_ids, false );
} )();

// Pages: no-title, sidebar, the Stream and Blog surfaces, and a static front page.
w0_upsert( 'w0-no-title', array( 'post_type' => 'page', 'post_title' => 'No-title page', 'page_template' => 'page-no-title', 'post_content' => w0_p( 'This page uses the no-title template. ' . w0_words( 40 ) ) ) );
w0_upsert( 'w0-sidebar', array( 'post_type' => 'page', 'post_title' => 'Sidebar page', 'page_template' => 'page-with-sidebar', 'post_content' => w0_p( 'This page uses the sidebar template. ' . w0_words( 60 ) ) ) );
// The Stream page holds the theme's stream loop as its own query; cr-content-surfaces narrows any
// query loop on the page to stream posts.
ob_start();
include get_stylesheet_directory() . '/patterns/cr-archive-stream-loop.php';
$stream_loop = str_replace( '"inherit":true', '"inherit":false', ob_get_clean() );
$stream      = w0_upsert( 'stream', array( 'post_type' => 'page', 'post_title' => 'Stream', 'post_content' => $stream_loop ) );
$blog   = w0_upsert( 'blog', array( 'post_type' => 'page', 'post_title' => 'Blog', 'post_content' => '' ) );
$home   = w0_upsert( 'home', array( 'post_type' => 'page', 'post_title' => 'Home', 'post_content' => w0_p( 'Front page.' ) ) );
update_option( 'show_on_front', 'page' );
update_option( 'page_on_front', $home );
update_option( 'page_for_posts', $blog );
update_option( 'posts_per_page', 10 );
update_option( 'date_format', 'F j, Y' );
update_option( 'time_format', 'g:i a' );
flush_rewrite_rules();
if ( taxonomy_exists( 'pkiw_venue' ) ) {
	$venue = get_term_by( 'slug', 'baseline-venue', 'pkiw_venue' );
	$venue_id = $venue ? $venue->term_id : wp_insert_term( 'Parity venue', 'pkiw_venue', array( 'slug' => 'baseline-venue' ) );
	if ( is_wp_error( $venue_id ) ) {
		WP_CLI::error( $venue_id->get_error_message() );
	}
	$venue_id = is_array( $venue_id ) ? $venue_id['term_id'] : $venue_id;
	$visit = get_page_by_path( 'w0-checkin', OBJECT, 'post' );
	if ( ! $visit || is_wp_error( wp_set_object_terms( $visit->ID, (int) $venue_id, 'pkiw_venue' ) ) ) {
		WP_CLI::error( 'Venue fixture could not link the published check-in.' );
	}
	w0_upsert( 'w0-venue-detail', array(
		'post_title' => 'Venue Detail',
		'post_type' => 'page',
		'post_date' => '2026-11-27 03:00:00',
		'post_content' => w0_card( 'venue-detail', array( 'venueId' => (int) $venue_id, 'showCheckins' => true ) ),
	) );
}

WP_CLI::success( 'Seeded the baseline fixtures.' );
