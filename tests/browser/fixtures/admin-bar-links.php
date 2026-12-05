<?php
/**
 * Plugin Name: Admin bar links fixture
 * Description: tests/browser/toc-admin-bar.mjs only. Four plugin-style links on the front-end
 * admin bar, like the ones that ran Courtney's bar out of room at about 830px on 2026-12-01: two
 * with a dashicon and an .ab-label, two with text only. .github/workflows/toc-admin-bar.yml
 * mounts this file as a must-use plugin; the published-page baseline never loads it.
 */

add_action(
	'admin_bar_menu',
	static function ( WP_Admin_Bar $bar ): void {
		$links = array(
			'cr-fixture-perf'   => '<span class="ab-icon dashicons dashicons-performance" aria-hidden="true"></span><span class="ab-label">Perfmatters</span>',
			'cr-fixture-cache'  => '<span class="ab-icon dashicons dashicons-trash" aria-hidden="true"></span><span class="ab-label">Clear cache</span>',
			'cr-fixture-quick'  => 'Quick Links',
			'cr-fixture-script' => 'Script Manager',
		);
		foreach ( $links as $id => $title ) {
			$bar->add_node(
				array(
					'id'    => $id,
					'title' => $title,
					'href'  => home_url( '/?' . $id ),
				)
			);
		}
	},
	999
);
