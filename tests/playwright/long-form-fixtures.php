<?php
// `wp eval-file tests/playwright/long-form-fixtures.php`: the posts long-form.spec.mjs reads. Dated
// 2020 so they never become the newest post the sweep and sweep:diff pick. Reruns update in place.
wp_set_current_user( 1 );
function lf_p( $t ) { return "<!-- wp:paragraph -->\n<p>$t</p>\n<!-- /wp:paragraph -->\n\n"; }
function lf_words( $n ) { $w = explode( ' ', 'the reader follows each line of this paragraph and the next one carries the thought forward without a break in the measure' ); $o = array(); for ( $i = 0; $i < $n; $i++ ) { $o[] = $w[ $i % count( $w ) ]; } return implode( ' ', $o ); }
$unbroken = str_repeat( 'Unbrokenwordwithoutanyspaces', 12 );
$body = lf_p( 'Leading paragraph. ' . lf_words( 60 ) )
	. lf_p( 'Second paragraph. ' . lf_words( 60 ) )
	. lf_p( 'Third paragraph. ' . lf_words( 60 ) )
	. "<!-- wp:heading -->\n<h2 class=\"wp-block-heading\">A new section</h2>\n<!-- /wp:heading -->\n\n"
	. lf_p( 'After heading. ' . lf_words( 60 ) )
	. lf_p( 'Following paragraph. ' . lf_words( 60 ) )
	. "<!-- wp:list -->\n<ul class=\"wp-block-list\"><!-- wp:list-item -->\n<li>" . lf_words( 12 ) . "</li>\n<!-- /wp:list-item --></ul>\n<!-- /wp:list -->\n\n"
	. lf_p( 'After list. ' . lf_words( 60 ) )
	. lf_p( $unbroken )
	. "<!-- wp:quote -->\n<blockquote class=\"wp-block-quote\">" . lf_p( 'Quote one. ' . lf_words( 20 ) ) . lf_p( 'Quote two. ' . lf_words( 20 ) ) . "</blockquote>\n<!-- /wp:quote -->\n\n"
	. lf_p( 'Closing paragraph. ' . lf_words( 40 ) );
$posts = array(
	'long-form-fixture'       => array( 'Long-form fixture', $body, 'article', 'long-form-article' ),
	'long-form-fixture-short' => array( 'Long-form fixture, short', lf_p( 'Short one. ' . lf_words( 50 ) ) . lf_p( 'Short two. ' . lf_words( 50 ) ), 'article', 'long-form-article' ),
	'long-form-fixture-note'  => array( 'Long-form fixture, note', $body, 'note', 'long-form-article' ),
	'long-form-fixture-split' => array( 'Long-form fixture, split', $body . "<!-- wp:nextpage -->\n<!--nextpage-->\n<!-- /wp:nextpage -->\n\n" . lf_p( 'Page two lead. ' . lf_words( 40 ) ) . lf_p( 'Page two next. ' . lf_words( 40 ) ), 'article', 'long-form-article' ),
	'long-form-fixture-plain' => array( 'Long-form fixture, not opted in', $body, 'article', '' ),
	// The section style on a Group with Row (flex, no wrap) layout, on the default template.
	'long-form-fixture-row'   => array( 'Long-form fixture, Row group', "<!-- wp:group {\"className\":\"is-style-long-form\",\"layout\":{\"type\":\"flex\",\"flexWrap\":\"nowrap\"}} -->\n<div class=\"wp-block-group is-style-long-form\">" . lf_p( $unbroken ) . "</div>\n<!-- /wp:group -->\n\n" . lf_p( 'After the row. ' . lf_words( 30 ) ), 'article', '' ),
);
$i = 0;
foreach ( $posts as $slug => list( $title, $content, $kind, $template ) ) {
	$existing = get_page_by_path( $slug, OBJECT, 'post' );
	$date     = sprintf( '2020-01-%02d 10:00:00', 10 + $i++ );
	$id       = wp_insert_post( array( 'ID' => $existing ? $existing->ID : 0, 'post_type' => 'post', 'post_status' => 'publish', 'post_name' => $slug, 'post_title' => $title, 'post_content' => $content, 'post_date' => $date, 'post_date_gmt' => $date ) );
	wp_set_object_terms( $id, $kind, 'kind' );
	update_post_meta( $id, '_wp_page_template', '' === $template ? 'default' : $template );
	echo $slug, ' ', $id, ' ', get_permalink( $id ), "\n";
}
