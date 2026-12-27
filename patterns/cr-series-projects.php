<?php
/**
 * Title: Projects series introduction
 * Slug: courtneyr-child/cr-series-projects
 * Categories: cr-zine
 * Inserter: false
 *
 * @package CourtneyrChild
 */

declare( strict_types = 1 );

$courtneyr_child_projects_art   = COURTNEYR_CHILD_URI . '/assets/img/';
$courtneyr_child_projects_links = array(
	array(
		'category' => __( 'Research', 'courtneyr-child' ),
		'title'    => __( 'Merge Conflicts', 'courtneyr-child' ),
		'url'      => '/series/merge-conflicts/',
		'body'     => __( 'I compare how 12 open source projects make decisions and who can challenge them.', 'courtneyr-child' ),
	),
	array(
		'category' => __( 'Print', 'courtneyr-child' ),
		'title'    => __( 'Stream zines', 'courtneyr-child' ),
		'url'      => '/stream/',
		'body'     => __( 'Pick a date range and turn my Stream posts into an 8- or 16-page booklet you can print.', 'courtneyr-child' ),
	),
	array(
		'category' => __( 'Visual guides', 'courtneyr-child' ),
		'title'    => __( 'Web stories', 'courtneyr-child' ),
		'url'      => '/web-stories/',
		'body'     => __( 'I turn longer articles into short, illustrated stories you can read on your phone.', 'courtneyr-child' ),
	),
	array(
		'category' => __( 'Testing', 'courtneyr-child' ),
		'title'    => __( 'WordPress release audits', 'courtneyr-child' ),
		'url'      => '/series/wp-release-audit-method/',
		'body'     => __( 'Test an upgrade on a copy of your site with my <a href="https://github.com/courtneyr-dev/wp-release-audit-method">audit scripts on GitHub</a>.', 'courtneyr-child' ),
	),
);
?>
<!-- wp:group {"align":"wide","className":"cr-mc__hero","layout":{"type":"default"}} -->
<div class="wp-block-group alignwide cr-mc__hero">
	<!-- wp:group {"className":"cr-mc__masthead","layout":{"type":"default"}} -->
	<div class="wp-block-group cr-mc__masthead">
		<!-- wp:query-title {"type":"archive","showPrefix":false,"className":"cr-archive__title cr-mc__title"} /-->
		<!-- wp:group {"className":"cr-mc__stamps","layout":{"type":"default"}} -->
		<div class="wp-block-group cr-mc__stamps">
			<!-- wp:paragraph {"className":"cr-mc__fieldguide"} -->
			<p class="cr-mc__fieldguide"><?php esc_html_e( 'Code, research & teaching', 'courtneyr-child' ); ?></p>
			<!-- /wp:paragraph -->
			<!-- wp:image {"className":"cr-mc__coda"} -->
			<figure class="wp-block-image cr-mc__coda"><img src="<?php echo esc_url( $courtneyr_child_projects_art . 'projects-patch.webp' ); ?>" alt="<?php esc_attr_e( 'Built in the open', 'courtneyr-child' ); ?>"/></figure>
			<!-- /wp:image -->
		</div>
		<!-- /wp:group -->
	</div>
	<!-- /wp:group -->
	<!-- wp:image {"className":"cr-mc__hero-art"} -->
	<figure class="wp-block-image cr-mc__hero-art"><img src="<?php echo esc_url( $courtneyr_child_projects_art . 'projects-folder.webp' ); ?>" alt=""/></figure>
	<!-- /wp:image -->
	<!-- wp:group {"className":"cr-mc__thesis","layout":{"type":"default"}} -->
	<div class="wp-block-group cr-mc__thesis">
		<!-- wp:paragraph -->
		<p><?php echo wp_kses( __( 'I write <strong>software</strong>, research <strong>who gets a say in open source</strong>, and turn what I read and write into <strong>wikis and printable zines</strong>.', 'courtneyr-child' ), array( 'strong' => array() ) ); ?></p>
		<!-- /wp:paragraph -->
		<!-- wp:term-description {"className":"cr-projects__scope"} /-->
	</div>
	<!-- /wp:group -->
</div>
<!-- /wp:group -->

<!-- wp:group {"align":"wide","className":"cr-mc__annotation-wrap cr-projects__question","layout":{"type":"default"}} -->
<div class="wp-block-group alignwide cr-mc__annotation-wrap cr-projects__question">
	<!-- wp:paragraph {"className":"cr-mc__annotation"} -->
	<p class="cr-mc__annotation"><?php esc_html_e( 'How do I keep track of it all?', 'courtneyr-child' ); ?></p>
	<!-- /wp:paragraph -->
</div>
<!-- /wp:group -->

<!-- wp:group {"tagName":"aside","align":"wide","className":"cr-mc__methods","ariaLabel":"Featured project","layout":{"type":"default"}} -->
<aside class="wp-block-group alignwide cr-mc__methods" aria-label="Featured project">
	<!-- wp:image {"className":"cr-mc__notebook"} -->
	<figure class="wp-block-image cr-mc__notebook"><img src="<?php echo esc_url( $courtneyr_child_projects_art . 'projects-wiki.webp' ); ?>" alt=""/></figure>
	<!-- /wp:image -->
	<!-- wp:group {"className":"cr-mc__methods-copy","layout":{"type":"default"}} -->
	<div class="wp-block-group cr-mc__methods-copy">
		<!-- wp:paragraph {"className":"cr-mc__eyebrow"} -->
		<p class="cr-mc__eyebrow"><?php esc_html_e( 'Featured project', 'courtneyr-child' ); ?></p>
		<!-- /wp:paragraph -->
		<!-- wp:heading -->
		<h2 class="wp-block-heading"><?php esc_html_e( 'My 2nd Brain', 'courtneyr-child' ); ?></h2>
		<!-- /wp:heading -->
		<!-- wp:paragraph -->
		<p><?php esc_html_e( 'I use Obsidian to connect my notes from books, talks, and articles. I’ve built 11 wikis, including one about how I organize the other 10.', 'courtneyr-child' ); ?></p>
		<!-- /wp:paragraph -->
	</div>
	<!-- /wp:group -->
	<!-- wp:group {"className":"cr-mc__methods-action","layout":{"type":"default"}} -->
	<div class="wp-block-group cr-mc__methods-action">
		<!-- wp:paragraph {"className":"cr-ra-repo-cta"} -->
		<p class="cr-ra-repo-cta"><a href="https://notes.courtneyr.dev/CourtneyR.dev%27s+2nd+Brain"><?php esc_html_e( 'Explore my public notes', 'courtneyr-child' ); ?></a></p>
		<!-- /wp:paragraph -->
		<!-- wp:paragraph {"className":"cr-ra-rss-cta"} -->
		<p class="cr-ra-rss-cta"><a href="/2026/04/15/llm-wiki-ai-second-brain-obsidian/"><?php esc_html_e( 'How I built my wikis', 'courtneyr-child' ); ?></a></p>
		<!-- /wp:paragraph -->
	</div>
	<!-- /wp:group -->
</aside>
<!-- /wp:group -->

<!-- wp:group {"tagName":"section","align":"wide","className":"cr-ra-arc","ariaLabel":"More projects","layout":{"type":"default"}} -->
<section class="wp-block-group alignwide cr-ra-arc" aria-label="More projects">
	<?php foreach ( $courtneyr_child_projects_links as $courtneyr_child_project ) : ?>
	<!-- wp:group {"className":"cr-ra-arc__card","layout":{"type":"default"}} -->
	<div class="wp-block-group cr-ra-arc__card">
		<!-- wp:paragraph {"className":"cr-ra-arc__kicker"} -->
		<p class="cr-ra-arc__kicker"><?php echo esc_html( $courtneyr_child_project['category'] ); ?></p>
		<!-- /wp:paragraph -->
		<!-- wp:paragraph {"className":"cr-ra-arc__title"} -->
		<p class="cr-ra-arc__title"><a href="<?php echo esc_url( $courtneyr_child_project['url'] ); ?>"><?php echo esc_html( $courtneyr_child_project['title'] ); ?></a></p>
		<!-- /wp:paragraph -->
		<!-- wp:paragraph {"className":"cr-ra-arc__body"} -->
		<p class="cr-ra-arc__body"><?php echo wp_kses( $courtneyr_child_project['body'], array( 'a' => array( 'href' => true ) ) ); ?></p>
		<!-- /wp:paragraph -->
	</div>
	<!-- /wp:group -->
	<?php endforeach; ?>
</section>
<!-- /wp:group -->
