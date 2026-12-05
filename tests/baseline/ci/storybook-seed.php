<?php
/**
 * Build the synthetic routes exercised by the hosted Storybook recipes.
 *
 * @package CourtneyRChild
 */

if ( ! defined( 'ABSPATH' ) ) {
	exit;
}

if ( ! taxonomy_exists( 'kind' ) ) {
	throw new RuntimeException( 'Storybook requires an active Post Kinds plugin.' );
}

$category = term_exists( 'soup', 'category' );
if ( ! $category ) {
	$category = wp_insert_term( 'Soup', 'category', array( 'slug' => 'soup' ) );
}
if ( is_wp_error( $category ) ) {
	throw new RuntimeException( $category->get_error_message() );
}

$entries = array(
	'sample-page'                 => array( 'Sample Page', 'page', null, 'A page for the block and pattern fixtures.' ),
	'stream'                      => array( 'Stream', 'page', null, 'Published activity in the Stream fixture.' ),
	'seed-269-f1'                 => array( 'Fixture Note', 'post', 'note', 'A note for taxonomy, date, and post glyph fixtures.' ),
	'storybook-field-notes-trail' => array( 'Trail Notes', 'post', 'note', 'A field note about mapping a walking route.' ),
	'storybook-field-notes-garden' => array( 'Garden Notes', 'post', 'note', 'A field note about tracking the first frost.' ),
	'seed-269-s5'                 => array( 'Fixture Watch', 'post', 'watch', 'A short watch entry in the Stream fixture.' ),
	'seed-267-r21'                => array( 'The Glass Lighthouse', 'post', 'read', 'A finished book for the single and archive fixtures.' ),
	'storybook-read-soup-fixture' => array( 'A Field Guide to Soup', 'post', 'read', 'Another finished book for the archive and category fixtures.' ),
);

foreach ( $entries as $slug => list( $title, $type, $kind, $text ) ) {
	$existing = get_page_by_path( $slug, OBJECT, $type );
	$entry    = array(
		'post_title'   => $title,
		'post_name'    => $slug,
		'post_type'    => $type,
		'post_status'  => 'publish',
		'post_content' => '<!-- wp:paragraph --><p>' . esc_html( $text ) . '</p><!-- /wp:paragraph -->',
		'post_date'    => '2026-11-18 12:00:00',
	);

	if ( $existing ) {
		$entry['ID'] = $existing->ID;
	}

	$id = wp_insert_post( $entry, true );
	if ( is_wp_error( $id ) || ! $id ) {
		throw new RuntimeException( 'Could not seed Storybook route ' . $slug );
	}

	if ( 'stream' === $slug ) {
		update_post_meta( $id, '_wp_page_template', 'page-stream' );
	}

	if ( $kind ) {
		$terms = wp_set_object_terms( $id, $kind, 'kind' );
		if ( is_wp_error( $terms ) ) {
			throw new RuntimeException( $terms->get_error_message() );
		}
		update_post_meta( $id, '_pkiw_surface', 'note' === $kind ? 'main' : 'stream' );
	}

	if ( 'read' === $kind ) {
		update_post_meta( $id, '_pkiw_read_status', 'finished' );
		update_post_meta( $id, '_pkiw_read_finished_at', '2026-11-17' );
		update_post_meta( $id, '_pkiw_read_author', 'Alex Example' );
		update_post_meta( $id, '_pkiw_read_pages', 224 );
	}

	if ( 'storybook-read-soup-fixture' === $slug ) {
		$terms = wp_set_object_terms( $id, (int) $category['term_id'], 'category' );
		if ( is_wp_error( $terms ) ) {
			throw new RuntimeException( $terms->get_error_message() );
		}
	}
}

$toc_sections = array( 'Choose the route', 'Read the map', 'Plan the stops', 'Check the weather', 'Pack the bag', 'Review the route' );
$toc_body     = '';
foreach ( $toc_sections as $toc_heading ) {
	$toc_body .= '<!-- wp:heading --><h2 class="wp-block-heading">' . esc_html( $toc_heading ) . '</h2><!-- /wp:heading -->';
	$toc_body .= '<!-- wp:paragraph --><p>These synthetic field notes document each decision in the walking route. Check the route against the map before moving on.</p><!-- /wp:paragraph -->';
}
foreach ( array( 'w0-long-form' => 'Long-form article', 'w0-evidence' => 'Article with an evidence label' ) as $toc_slug => $toc_title ) {
	$toc_existing = get_page_by_path( $toc_slug, OBJECT, 'post' );
	$toc_evidence = 'w0-evidence' === $toc_slug;
	$toc_id = wp_insert_post(
		array(
			'ID'            => $toc_existing ? $toc_existing->ID : 0,
			'post_title'    => $toc_title,
			'post_name'     => $toc_slug,
			'post_type'     => 'post',
			'post_status'   => 'publish',
			'post_date'     => '2026-10-04 12:00:00',
			'post_content'  => ( $toc_evidence ? '<!-- wp:pattern {"slug":"courtneyr-child/cr-evidence-verified"} /-->' : '' ) . $toc_body,
			'page_template' => $toc_evidence ? 'default' : 'long-form-article',
		),
		true
	);
	if ( is_wp_error( $toc_id ) || ! $toc_id || is_wp_error( wp_set_object_terms( $toc_id, 'article', 'kind' ) ) ) {
		throw new RuntimeException( 'Could not seed Storybook TOC route ' . $toc_slug );
	}
	update_post_meta( $toc_id, '_pkiw_surface', 'main' );
}

update_option( 'show_on_front', 'posts' );
update_option( 'posts_per_page', 10 );
update_option( 'permalink_structure', '/%postname%/' );
flush_rewrite_rules( false );

$mounted_capture = '/mnt/storybook-capture';
if ( is_dir( $mounted_capture ) ) {
	foreach ( array( 'cr-hosted-identity.php', 'cr-hosted-capture.php' ) as $file ) {
		if ( ! copy( $mounted_capture . '/' . $file, WPMU_PLUGIN_DIR . '/' . $file ) ) {
			throw new RuntimeException( 'Could not install the hosted capture harness.' );
		}
	}
}
