<?php
/**
 * Synthetic conversation pages for the hosted site Storybook.
 *
 * @package CourtneyRChild
 */

defined( 'ABSPATH' ) || exit;

wp_set_current_user( 1 );

$transcript = "[09:00:00] Robin: When do we meet?\n[09:01:00] Sam: On Saturday after lunch. Bring a notebook so we can write down the questions from the group.";
$chat       = '';
foreach ( array( 'bubbles', 'irc' ) as $display ) {
	$attributes = array(
		'rawTranscript' => $transcript,
		'displayStyle'  => $display,
		'source'        => 'auto',
	);
	$chat      .= '<!-- wp:chatlog/conversation ' . wp_json_encode( $attributes ) . " /-->\n\n";
}
$pages = array(
	'chat'           => 'Chat Log in bubbles and IRC',
	'social-replies' => 'Replies from LinkedIn, X and this site',
	'social-x-only'  => 'A reply from X',
);
$routes = array();
foreach ( $pages as $slug => $title ) {
	$post_id = wp_insert_post(
		array(
			'post_title'     => $title,
			'post_name'      => 'w0-' . $slug,
			'post_date'      => '2026-11-27 08:30:00',
			'post_status'    => 'publish',
			'post_author'    => 1,
			'post_content'   => 'chat' === $slug ? wp_slash( $chat ) : '<!-- wp:paragraph --><p>Where should we meet?</p><!-- /wp:paragraph -->',
			'comment_status' => 'open',
		),
		true
	);
	if ( is_wp_error( $post_id ) ) {
		throw new RuntimeException( $post_id->get_error_message() );
	}
	$routes[ '/w0-' . $slug . '/' ] = $post_id;
	if ( 'chat' === $slug ) {
		$blocks = array_values(
			array_filter(
				parse_blocks( get_post_field( 'post_content', $post_id, 'raw' ) ),
				static fn( $block ) => 'chatlog/conversation' === $block['blockName']
			)
		);
		if ( 2 !== count( $blocks ) || ! WP_Block_Type_Registry::get_instance()->is_registered( 'chatlog/conversation' ) ) {
			throw new RuntimeException( 'The seed needs two registered Chat Log blocks.' );
		}
		foreach ( array( 'bubbles', 'irc' ) as $index => $display ) {
			$attrs = $blocks[ $index ]['attrs'];
			if ( $transcript !== ( $attrs['rawTranscript'] ?? null ) || $display !== ( $attrs['displayStyle'] ?? null ) ) {
				throw new RuntimeException( 'Saving the Chat Log changed its transcript or display.' );
			}
		}
		set_post_format( $post_id, 'chat' );
		$rendered = do_blocks( get_post_field( 'post_content', $post_id, 'raw' ) );
		foreach ( array( 'bubbles', 'irc' ) as $display ) {
			if ( 1 !== substr_count( $rendered, 'chatlog--' . $display ) ) {
				throw new RuntimeException( 'The Chat Log renderer did not return the ' . $display . ' layout.' );
			}
		}
		continue;
	}
	$replies = array(
		'x' => array( 'Sam X', 'https://x.com/sam_example', 'https://x.com/sam_example/status/1' ),
	);
	if ( 'social-replies' === $slug ) {
		$replies['linkedin'] = array( 'Robin LinkedIn', 'https://www.linkedin.com/in/robin-example/', 'https://www.linkedin.com/feed/update/urn:li:activity:7000000000000000001/' );
		$replies['plain']    = array( 'Pat Plain', '', '' );
	}
	foreach ( $replies as $provider => list( $author, $profile, $source ) ) {
		$comment_id = wp_insert_comment(
			array(
				'comment_post_ID'    => $post_id,
				'comment_author'     => $author,
				'comment_author_url' => $profile,
				'comment_content'    => 'At the library.',
				'comment_date'       => '2026-11-27 09:10:00',
				'comment_approved'   => 1,
			)
		);
		if ( ! $comment_id ) {
			throw new RuntimeException( 'The conversation seed could not create a reply.' );
		}
		if ( 'plain' !== $provider ) {
			add_comment_meta( $comment_id, 'protocol', 'social-linkback' );
			add_comment_meta( $comment_id, 'url', $source );
			add_comment_meta( $comment_id, '_swi_provider', $provider );
			add_comment_meta( $comment_id, '_swi_import_mode', 'social-linkback' );
			add_comment_meta( $comment_id, '_swi_original_source_url', $source );
		}
	}
}

update_option( 'permalink_structure', '/%postname%/' );
flush_rewrite_rules( false );
foreach ( $routes as $route => $expected_id ) {
	if ( url_to_postid( home_url( $route ) ) !== $expected_id ) {
		throw new RuntimeException( 'Unexpected Storybook route for ' . $route );
	}
}
