<?php
/**
 * `wp eval-file tests/daymark-coinstall/check.php`: the Daymark co-install matrix.
 *
 * Runs with every merged Daymark interoperability revision active at once.
 * Creates Marks through Daymark 0.23.0's own REST create route and follows
 * each one through the other plugins: its format (Post Formats), its kind
 * (Post Kinds), its RSS Chat routing and send, Outpost's receipt list, the
 * theme's single h-entry, an imported reply shown once (Social Webmention
 * Importer), and the XFN blogroll's public-only subscriptions. Pages are
 * fetched over HTTP from the `php -S` server as an anonymous visitor and
 * parsed with php-mf2.
 *
 * Prints one line per check, "ok", "FAIL" or "finding", tagged with its
 * success criterion and task acceptance item, and writes them to
 * results.tsv. A "finding" is a failure this matrix found on its first full
 * run and recorded in CO_FINDINGS with its cause and the exact detail it
 * observed; it stays visible in the output and the table but does not fail
 * the job. Any other detail on that check fails, and so does a finding that
 * stops reproducing, so a recorded finding can't hide a new failure and the
 * list can't go stale. Exits 1 on any FAIL.
 *
 * Env: CO_PLUGINS, CO_URL, CO_OUT_DIR, CO_HTTP_LOG, CO_DEBUG_LOG,
 * CO_FIXTURES, MF2_AUTOLOAD.
 *
 * @package CourtneyrChild
 */

require_once (string) getenv( 'MF2_AUTOLOAD' );

$GLOBALS['co'] = array(
	'out'    => rtrim( (string) getenv( 'CO_OUT_DIR' ), '/' ),
	'rows'   => array(),
	'failed' => 0,
);

/*
 * Failures the first full run found. Keyed by check id: the exact detail the
 * check observed (its JSON or text, as printed after "observed:") and the
 * cause. Only that detail is a finding; any other failure of the check fails.
 */
const CO_FINDINGS = array(
	'receipts.once.theme.outpost' => array(
		'observed' => '{"instagram.com/p/co-send":1,"mastodon.example/@fixture/co-send":2}',
		'cause'    => "New in this matrix; fix owner courtneyr-child. The theme's `theme` presentation (take_over_presentation()) removes Daymark's append_links, the only callback Outpost's daymark_callback() looks for, and prints its own p.cr-mark-copies from Daymark's list alone. With Outpost set to `outpost`, readers lose the Instagram copy: it exists only in Outpost's hidden div.outpost-syndication-links. The parsed h-entry carries Mastodon twice.",
	),
	'receipts.once.theme.daymark' => array(
		'observed' => '{"instagram.com/p/co-send":2,"mastodon.example/@fixture/co-send":2}',
		'cause'    => "New in this matrix; fix owner courtneyr-child. The theme's `theme` presentation (take_over_presentation()) removes Daymark's append_links, the only callback Outpost's daymark_callback() looks for. With Outpost set to `daymark`, Outpost adds its copies to Daymark's list, so the theme's visible line shows both, and Outpost's hidden div.outpost-syndication-links repeats both. The parsed h-entry carries each copy twice.",
	),
	'privacy.locked-copies.outpost' => array(
		'observed' => '2 copy links',
		'cause'    => "Known pre-existing P3 recorded on TASK-OUTPOST-RECEIPTS: plugins print copy links after a password form. Here Outpost's hidden list carries both copies of a password-protected Mark.",
	),
	'privacy.locked-copies.daymark' => array(
		'observed' => '2 copy links',
		'cause'    => "Known pre-existing P3 recorded on TASK-OUTPOST-RECEIPTS: plugins print copy links after a password form. Here Outpost's hidden list carries both copies of a password-protected Mark.",
	),
	'swi.p2-approve'              => array(
		'observed' => '[200,"2 on the page"]',
		'cause'    => "Known P2 from importer #25 (w8 acceptance report, upstream note daymark-import-response-existing-reply.md): Daymark's import_response does not see the importer's comment, so approving Daymark's held copy shows the reply twice.",
	),
	'xfn.daymark-block'           => array(
		'observed' => '[200,["bravo.example","Bravo Private Person"]]',
		'cause'    => "Known upstream (w8 acceptance report, upstream note daymark-blogroll-public-selection.md): Daymark 0.23.0's own daymark/blogroll block lists every active subscription; XFN #81 limits only its own block and OPML.",
	),
);

const CO_EIGHT = array( 'daymark', 'post-kinds-for-indieweb', 'post-formats-for-block-themes', 'rss-chat-routing', 'link-extension-for-xfn', 'outpost', 'social-webmention-importer', 'courtneyr-child' );
const CO_X_ID   = '1234567890123456789';
const CO_X_URL  = 'https://x.com/alexdoe/status/1234567890123456789';
const CO_X_ID2  = '1234567890123456790';
const CO_X_URL2 = 'https://x.com/alexdoe/status/1234567890123456790';

/**
 * Record one check.
 *
 * @param string $id        Stable check id.
 * @param string $criterion Success criterion.
 * @param string $item      Task acceptance item.
 * @param bool   $ok        Result.
 * @param string $label     What was checked.
 * @param mixed  $detail    Shown when the check does not pass.
 */
function co_check( string $id, string $criterion, string $item, bool $ok, string $label, $detail = '' ): void {
	$detail = '' === $detail ? '' : ( is_string( $detail ) ? $detail : (string) wp_json_encode( $detail, JSON_UNESCAPED_SLASHES ) );
	$known  = CO_FINDINGS[ $id ] ?? null;
	if ( $ok && null === $known ) {
		$result = 'pass';
	} elseif ( ! $ok && null !== $known && $detail === $known['observed'] ) {
		$result = 'finding';
		$detail = $known['cause'] . ' | observed: ' . $detail;
	} elseif ( ! $ok && null !== $known ) {
		$result = 'fail';
		$detail = "recorded finding changed: observed {$detail}, recorded {$known['observed']}";
	} elseif ( $ok ) {
		$result = 'fail';
		$detail = 'recorded finding no longer reproduces: ' . $known['cause'];
	} else {
		$result = 'fail';
	}
	if ( 'fail' === $result ) {
		++$GLOBALS['co']['failed'];
	}
	$GLOBALS['co']['rows'][] = array( $id, $criterion, $item, $result, $label, $detail );
	$word = array(
		'pass'    => 'ok',
		'fail'    => 'FAIL',
		'finding' => 'finding',
	)[ $result ];
	echo "{$word} - [{$criterion}] [{$item}] {$label}", ( 'pass' === $result || '' === $detail ? '' : ': ' . $detail ), "\n";
}

/**
 * Run one section; an exception fails it instead of stopping the matrix.
 *
 * @param string   $name    Section.
 * @param callable $section Body.
 */
function co_section( string $name, callable $section ): void {
	echo "# {$name}\n";
	try {
		$section();
	} catch ( Throwable $e ) {
		co_check( 'section.' . sanitize_key( $name ), 'stack', $name, false, "{$name} ran to the end", get_class( $e ) . ': ' . $e->getMessage() );
	}
}

/**
 * GET a URL from the test server without WordPress's HTTP API.
 *
 * @param string $url URL.
 * @return array{status:int, body:string}
 */
function co_get( string $url ): array {
	$context = stream_context_create(
		array(
			'http' => array(
				'method'          => 'GET',
				'header'          => 'User-Agent: cr-daymark-coinstall',
				'ignore_errors'   => true,
				'follow_location' => 0,
				'timeout'         => 300,
			),
		)
	);
	$body   = (string) file_get_contents( $url, false, $context ); // phpcs:ignore WordPress.WP.AlternativeFunctions.file_get_contents_file_get_contents
	$status = 0;
	foreach ( $http_response_header ?? array() as $line ) { // phpcs:ignore WordPress.WP.GlobalVariablesOverride
		if ( preg_match( '#^HTTP/\S+\s+(\d{3})#', $line, $m ) ) {
			$status = (int) $m[1];
		}
	}
	return array(
		'status' => $status,
		'body'   => $body,
	);
}

/**
 * Save a fetched page as evidence.
 *
 * @param string $name File name.
 * @param string $body Body.
 */
function co_save( string $name, string $body ): void {
	file_put_contents( $GLOBALS['co']['out'] . '/' . $name, $body ); // phpcs:ignore WordPress.WP.AlternativeFunctions.file_system_operations_file_put_contents
}

/**
 * The request log's lines.
 *
 * @return array<int, array<int, string>>
 */
function co_log(): array {
	$lines = file( (string) getenv( 'CO_HTTP_LOG' ), FILE_IGNORE_NEW_LINES | FILE_SKIP_EMPTY_LINES );
	return array_map( static fn( string $line ): array => explode( "\t", $line ), false === $lines ? array() : $lines );
}

/**
 * What the log gained since a mark: RSS Chat sends and answered /newpost requests.
 *
 * @param int $since Line count before the action.
 * @return array{sends: array<int, array<int, string>>, newposts: int, refused: array<int, string>}
 */
function co_since( int $since ): array {
	$new = array_slice( co_log(), $since );
	return array(
		'sends'    => array_values( array_filter( $new, static fn( array $l ): bool => 'SEND' === $l[0] ) ),
		'newposts' => count( array_filter( $new, static fn( array $l ): bool => 'HTTP' === $l[0] && 'answered' === ( $l[2] ?? '' ) ) ),
		'refused'  => array_values( array_map( static fn( array $l ): string => $l[1], array_filter( $new, static fn( array $l ): bool => 'HTTP' === $l[0] && 'refused' === ( $l[2] ?? '' ) ) ) ),
	);
}

/**
 * An internal REST request as the administrator, with Daymark's nonce.
 *
 * @param string $method  Method.
 * @param string $path    Route.
 * @param array  $payload JSON body.
 * @return WP_REST_Response
 */
function co_rest( string $method, string $path, array $payload ): WP_REST_Response {
	( new Daymark_Rate_Limiter() )->reset( Daymark_Rate_Limiter::ACTION_PUBLISH );
	$request = new WP_REST_Request( $method, $path );
	$request->set_header( 'Content-Type', 'application/json' );
	$request->set_header( 'X-WP-Nonce', wp_create_nonce( 'wp_rest' ) );
	$request->set_body( (string) wp_json_encode( $payload ) );
	return rest_do_request( $request );
}

/**
 * Stage a PNG and an MP4 the way Daymark's upload route leaves them.
 *
 * @return array<int, int>
 */
function co_stage_media(): array {
	$ids = array();
	foreach ( array( 'fixture.png' => 'image/png', 'fixture.mp4' => 'video/mp4' ) as $name => $mime ) {
		$path  = rtrim( (string) getenv( 'CO_FIXTURES' ), '/' ) . '/' . $name;
		$bytes = is_file( $path ) ? file_get_contents( $path ) : false; // phpcs:ignore WordPress.WP.AlternativeFunctions.file_get_contents_file_get_contents
		if ( false === $bytes || '' === $bytes ) {
			throw new RuntimeException( "fixture {$name} is missing or empty at {$path}" );
		}
		$file = wp_upload_bits( $name, null, $bytes );
		if ( ! empty( $file['error'] ) ) {
			throw new RuntimeException( "upload {$name}: {$file['error']}" );
		}
		$id = wp_insert_attachment(
			array(
				'post_mime_type' => $mime,
				'post_title'     => $name,
				'post_author'    => 1,
			),
			$file['file'],
			0,
			true
		);
		if ( ! is_int( $id ) ) {
			throw new RuntimeException( "attachment {$name}" );
		}
		update_post_meta( $id, Daymark_Uploads::STAGED_META, 1 );
		update_post_meta( $id, Daymark_Uploads::STAGED_AT_META, time() );
		$ids[] = $id;
	}
	return $ids;
}

/**
 * Create a mixed-media Mark through Daymark's REST create route.
 *
 * @param array $extra Payload fields.
 * @return int Post ID.
 */
function co_mark( array $extra = array() ): int {
	$response = co_rest(
		'POST',
		'/daymark/v1/marks',
		$extra + array(
			'caption'     => 'Synthetic co-install Mark',
			'media_ids'   => co_stage_media(),
			'status'      => 'publish',
			'targets_set' => true,
		)
	);
	$id = (int) ( $response->get_data()['id'] ?? 0 );
	if ( $response->is_error() || $id <= 0 || '1' !== get_post_meta( $id, '_daymark_is_mark', true ) ) {
		throw new RuntimeException( 'Daymark create failed: ' . wp_json_encode( $response->get_data() ) );
	}
	return $id;
}

/**
 * The Mark's saved format and kinds.
 *
 * @param int $id Post ID.
 * @return array{format: string, kinds: array<int, string>}
 */
function co_state( int $id ): array {
	clean_post_cache( $id );
	$kinds = wp_get_object_terms( $id, 'kind', array( 'fields' => 'slugs' ) );
	return array(
		'format' => get_post_format( $id ) ? (string) get_post_format( $id ) : 'standard',
		'kinds'  => is_array( $kinds ) ? $kinds : array(),
	);
}

/**
 * Whether every send in a list saw the final Mark: flagged, Photo kind, and the expected format.
 *
 * @param array<int, array<int, string>> $sends  SEND lines.
 * @param string                         $format Expected format.
 */
function co_final_sends( array $sends, string $format ): bool {
	foreach ( $sends as $send ) {
		if ( '1' !== ( $send[2] ?? '' ) || 'photo' !== ( $send[3] ?? '' ) || $format !== ( $send[4] ?? '' ) ) {
			return false;
		}
	}
	return array() !== $sends;
}

/**
 * Every mf2 item on a page: top level, children and embedded property values.
 *
 * @param array<int, array<string, mixed>> $items Items.
 * @return array<int, array<string, mixed>>
 */
function co_items( array $items ): array {
	$all = array();
	foreach ( $items as $item ) {
		$all[] = $item;
		foreach ( (array) ( $item['properties'] ?? array() ) as $values ) {
			foreach ( (array) $values as $value ) {
				if ( is_array( $value ) && isset( $value['type'] ) ) {
					$all = array_merge( $all, co_items( array( $value ) ) );
				}
			}
		}
		$all = array_merge( $all, co_items( (array) ( $item['children'] ?? array() ) ) );
	}
	return $all;
}

/**
 * The h-entry items whose u-url is a URL.
 *
 * @param string $html Page.
 * @param string $url  Permalink.
 * @return array<int, array<string, mixed>>
 */
function co_entries( string $html, string $url ): array {
	$doc = Mf2\parse( $html, $url );
	return array_values(
		array_filter(
			co_items( (array) ( $doc['items'] ?? array() ) ),
			static fn( array $item ): bool => in_array( 'h-entry', (array) $item['type'], true ) && in_array( $url, (array) ( $item['properties']['url'] ?? array() ), true )
		)
	);
}

/**
 * How many times each copy appears in the parsed h-entry's syndication
 * property. php-mf2 parses markup a `hidden` attribute hides from readers,
 * as every microformats consumer does.
 *
 * @param string $html Page.
 * @param string $url  Permalink.
 * @return array<string, int> Copy key => count.
 */
function co_copies( string $html, string $url ): array {
	$keys = array();
	foreach ( co_entries( $html, $url ) as $entry ) {
		foreach ( (array) ( $entry['properties']['syndication'] ?? array() ) as $value ) {
			$key          = Daymark_Plugin_Copies::url_key( is_array( $value ) ? (string) ( $value['value'] ?? '' ) : (string) $value );
			$keys[ $key ] = ( $keys[ $key ] ?? 0 ) + 1;
		}
	}
	ksort( $keys );
	return $keys;
}

/**
 * Record two copies on a Mark: Daymark's own Mastodon result (also Share on
 * Mastodon's URL), and Outpost's receipts for the same toot and an
 * Instagram post. Returns the copy keys a visitor should see once each.
 *
 * @param int    $id   Post ID.
 * @param string $slug Distinct path segment.
 * @return array<string, int>
 */
function co_record_copies( int $id, string $slug ): array {
	$toot = "https://mastodon.example/@fixture/{$slug}";
	$gram = "https://www.instagram.com/p/{$slug}";
	update_post_meta(
		$id,
		'_daymark_external_posts',
		wp_slash(
			(string) wp_json_encode(
				array(
					array(
						'external_url' => $toot,
						'label'        => 'Mastodon',
					),
				)
			)
		)
	);
	update_post_meta( $id, '_share_on_mastodon_url', $toot . '/' );
	update_post_meta(
		$id,
		'outpost_syndication_links',
		array(
			array(
				'platform_id' => 'instagram-feed',
				'url'         => $gram,
				'added_at'    => '2026-12-06T10:00:00+00:00',
				'source'      => 'manual_share',
			),
			array(
				'platform_id' => 'mastodon',
				'url'         => $toot,
				'added_at'    => '2026-12-06T10:01:00+00:00',
				'source'      => 'capture_syndication',
			),
		)
	);
	$want = array(
		Daymark_Plugin_Copies::url_key( $toot ) => 1,
		Daymark_Plugin_Copies::url_key( $gram ) => 1,
	);
	ksort( $want );
	return $want;
}

/**
 * Store the theme's and Outpost's presentation choices for the next request.
 *
 * @param string $presentation daymark|theme.
 * @param string $renderer     outpost|daymark|separate.
 */
function co_choose( string $presentation, string $renderer ): void {
	update_option(
		'courtneyr_child_daymark_marks',
		array(
			'presentation' => $presentation,
			'stream'       => 'include',
		)
	);
	update_option( 'outpost_receipt_renderer', $renderer );
	wp_cache_flush();
}

/**
 * PHP errors, warnings, notices and deprecations in a log, split by whether
 * they come from one of the eight.
 *
 * @param string $file Log.
 * @return array{eight: array<int, string>, other: array<int, string>}
 */
function co_php_errors( string $file ): array {
	$out   = array(
		'eight' => array(),
		'other' => array(),
	);
	$lines = is_file( $file ) ? file( $file, FILE_IGNORE_NEW_LINES | FILE_SKIP_EMPTY_LINES ) : array();
	// Plugins are symlinked from CO_STACK, so PHP reports their real paths.
	// Match the slug only under CO_STACK or wp-content: the workspace path
	// itself contains "courtneyr-child".
	$slugs = '(' . implode( '|', array_map( static fn( string $s ): string => preg_quote( $s, '#' ), CO_EIGHT ) ) . ')';
	$mine  = '#(?:' . preg_quote( rtrim( (string) getenv( 'CO_STACK' ), '/' ), '#' ) . '|/wp-content/(?:plugins|themes))/' . $slugs . '/#';
	foreach ( (array) $lines as $line ) {
		if ( ! preg_match( '/PHP (Fatal error|Parse error|Warning|Notice|Deprecated|Recoverable fatal error)/', $line ) ) {
			continue;
		}
		$out[ preg_match( $mine, $line ) ? 'eight' : 'other' ][] = $line;
	}
	return $out;
}

wp_set_current_user( 1 );
$co_url = rtrim( (string) getenv( 'CO_URL' ), '/' );

// ---------------------------------------------------------------------------
co_section(
	'stack',
	static function () use ( $co_url ): void {
		require_once ABSPATH . 'wp-admin/includes/plugin.php';
		$inactive = array();
		foreach ( array_merge( array( 'webmention', 'indieauth', 'micropub' ), explode( ' ', (string) getenv( 'CO_PLUGINS' ) ) ) as $slug ) {
			$files = array_keys( get_plugins( '/' . $slug ) );
			if ( array() === $files || ! is_plugin_active( $slug . '/' . $files[0] ) ) {
				$inactive[] = $slug;
			}
		}
		co_check( 'stack.active', 'stack', 'activation', array() === $inactive, 'Daymark, the seven merged revisions, RSS Chat, Webmention, IndieAuth and Micropub are all active together', $inactive );
		co_check(
			'stack.versions',
			'stack',
			'activation',
			defined( 'DAYMARK_VERSION' ) && '0.23.0' === DAYMARK_VERSION && 'courtneyr-child' === get_option( 'stylesheet' ) && 'ollie' === get_option( 'template' ),
			'Daymark 0.23.0 runs under courtneyr-child on Ollie',
			array( defined( 'DAYMARK_VERSION' ) ? DAYMARK_VERSION : null, get_option( 'stylesheet' ), get_option( 'template' ) )
		);
		$seams = array(
			'RSS Chat Routing holds sends until daymark_published' => has_action( 'daymark_published', array( 'RSS_Chat_Routing\\Daymark', 'classified' ) ),
			'Post Formats format policy'                           => class_exists( 'PFBT_Format_Policy' ) || class_exists( '\\PFBT\\Format_Policy' ) || defined( 'PFBT_PLUGIN_DIR' ),
			'Post Kinds Daymark Marks'                             => class_exists( '\\PKIW\\Integrations\\Daymark_Marks' ),
			'XFN Daymark source'                                   => class_exists( 'XFN_Daymark_Source' ),
			'Outpost receipt renderer and Daymark choices'         => class_exists( 'Outpost_Receipt_Renderer_Choice' ) && class_exists( 'Outpost_Daymark_Choices' ) && Outpost_Daymark_Choices::daymark_active(),
			'importer sees Webmention'                             => \CourtneyRDev\SocialWebmentionImporter\Plugin::dependency_active(),
			"theme's Daymark Marks code sees Daymark"              => function_exists( '\\Courtneyr\\Child\\DaymarkMarks\\daymark_active' ) && \Courtneyr\Child\DaymarkMarks\daymark_active(),
		);
		co_check( 'stack.seams', 'stack', 'activation', ! in_array( false, $seams, true ), "every plugin's Daymark integration is loaded", array_keys( array_filter( $seams, static fn( $v ): bool => false === $v ) ) );

		$requests = array();
		foreach ( (array) file( $GLOBALS['co']['out'] . '/requests.tsv', FILE_IGNORE_NEW_LINES | FILE_SKIP_EMPTY_LINES ) as $line ) {
			[ $name, $code ]   = explode( "\t", $line ) + array( '', '' );
			$requests[ $name ] = (int) $code;
		}
		co_check( 'stack.requests', 'stack', 'activation', array( 'front-end' => 200, 'rest' => 200, 'wp-cron' => 200 ) === $requests, 'the front-end, REST and wp-cron requests answer 200', $requests );
		$errors = co_php_errors( $GLOBALS['co']['out'] . '/debug-activation.log' );
		co_check( 'stack.debug', 'stack', 'activation', array() === $errors['eight'], 'no PHP fatal, warning, notice or deprecation from the eight during activation and those three requests', array_slice( $errors['eight'], 0, 12 ) );
		if ( array() !== $errors['other'] ) {
			echo '# note: ', count( $errors['other'] ), " PHP log lines from core, Ollie, RSS Chat, Webmention or SQLite during activation; see debug-activation.log\n";
		}
	}
);

// RSS Chat: a connected account and per-post routing (only an explicit Send sends).
\RSS_Chat\Plugin::update_account(
	array(
		'email'      => 'fixture@example.invalid',
		'code'       => 'fixture-code',
		'screenname' => 'fixture',
	)
);
update_option( 'rss_chat_routing', array( 'send_mode' => 'per_post' ) );
delete_option( 'pfbt_daymark_format_policy' );
co_choose( 'daymark', 'outpost' );
$co_marks = array();

// ---------------------------------------------------------------------------
co_section(
	'one Mark through every plugin',
	static function () use ( &$co_marks ): void {
		$since = count( co_log() );
		$id    = co_mark(
			array(
				'caption' => 'Synthetic co-install Mark, sent',
				'meta'    => array( '_rss_chat_routing' => 'include' ),
			)
		);
		$co_marks['send'] = $id;
		$state            = co_state( $id );
		$got              = co_since( $since );
		$blocks           = array_values( array_filter( array_column( parse_blocks( (string) get_post_field( 'post_content', $id ) ), 'blockName' ) ) );
		co_check( 'pfbt.format', 'SC-CLASSIFICATION', 'PFBT-FORMAT 1', 'image' === $state['format'], 'the mixed Mark gets Image under the companion policy (the default)', $state );
		co_check( 'pfbt.blocks', 'SC-CLASSIFICATION', 'PFBT-FORMAT 1', in_array( 'core/image', $blocks, true ) && in_array( 'core/video', $blocks, true ), 'the image and video blocks stay intact', $blocks );
		co_check( 'pkiw.kind', 'SC-CLASSIFICATION', 'PKIW-MARKS 1', array( 'photo' ) === $state['kinds'], 'the mixed Mark has one kind, Photo', $state['kinds'] );
		co_check( 'rss.send-once', 'SC-DELIVERY', 'RSS-ROUTING 2', 1 === $got['newposts'] && 1 === count( $got['sends'] ), 'an explicit Send in the create request sends once', $got );
		co_check( 'rss.final-state', 'SC-DELIVERY', 'RSS-ROUTING 1', co_final_sends( $got['sends'], 'image' ), 'the send saw the final Mark: flagged, Photo kind, Image format', $got['sends'] );
		co_check(
			'rss.receipt',
			'SC-DELIVERY',
			'RSS-ROUTING 2',
			'include' === get_post_meta( $id, '_rss_chat_routing', true ) && (int) get_post_meta( $id, \RSS_Chat\Plugin::META_ID, true ) > 4240,
			'the Send choice is stored and the receipt id recorded',
			array( get_post_meta( $id, '_rss_chat_routing', true ), get_post_meta( $id, \RSS_Chat\Plugin::META_ID, true ) )
		);
	}
);

// ---------------------------------------------------------------------------
co_section(
	'RSS Chat choices',
	static function () use ( &$co_marks ): void {
		$since = count( co_log() );
		$id    = co_mark(
			array(
				'caption' => 'Synthetic co-install Mark, held',
				'meta'    => array( '_rss_chat_routing' => 'exclude' ),
			)
		);
		$co_marks['hold'] = $id;
		$got              = co_since( $since );
		co_check( 'rss.hold', 'SC-DELIVERY', 'RSS-ROUTING 2', 0 === $got['newposts'] && array() === $got['sends'] && 'exclude' === get_post_meta( $id, '_rss_chat_routing', true ), 'a fresh Hold in the create request is stored and sends nothing', $got );

		update_option(
			'rss_chat_routing',
			array(
				'send_mode'      => 'rules',
				'default_format' => '',
				'default_kind'   => 'note',
			)
		);
		$since = count( co_log() );
		$id    = co_mark( array( 'caption' => 'Synthetic co-install Mark, Note-only rule' ) );
		$got   = co_since( $since );
		co_check( 'rss.note-rule', 'SC-DELIVERY', 'RSS-ROUTING 1', 0 === $got['newposts'] && array( 'photo' ) === co_state( $id )['kinds'], 'a final Photo Mark sends zero times under a Note-only rule', $got );
		update_option( 'rss_chat_routing', array( 'send_mode' => 'per_post' ) );

		$since = count( co_log() );
		$id    = co_mark(
			array(
				'caption'    => 'Synthetic co-install Mark, scheduled',
				'publish_at' => gmdate( 'c', time() + HOUR_IN_SECONDS ),
				'meta'       => array( '_rss_chat_routing' => 'include' ),
			)
		);
		$early = co_since( $since );
		co_check( 'rss.scheduled-early', 'SC-DELIVERY', 'RSS-ROUTING 1', 'future' === get_post_status( $id ) && 0 === $early['newposts'], 'a scheduled Mark sends nothing before it goes live', array( get_post_status( $id ), $early ) );
		$since = count( co_log() );
		wp_publish_post( $id );
		$got   = co_since( $since );
		$state = co_state( $id );
		co_check( 'rss.scheduled-send', 'SC-DELIVERY', 'RSS-ROUTING 1', 1 === $got['newposts'] && co_final_sends( $got['sends'], 'image' ), 'the scheduled Send sends once from the final Mark when it goes live', array( get_post_meta( $id, '_rss_chat_routing', true ), $got ) );
		co_check( 'pfbt.scheduled', 'SC-CLASSIFICATION', 'PFBT-FORMAT 1', 'image' === $state['format'] && array( 'photo' ) === $state['kinds'], 'the scheduled Mark keeps Image and Photo after it goes live', $state );

		$since = count( co_log() );
		$id    = co_mark( array( 'caption' => 'Synthetic co-install Mark, draft' ) + array( 'status' => 'draft' ) );
		$set   = co_rest( 'POST', "/wp/v2/posts/{$id}", array( 'meta' => array( '_rss_chat_routing' => 'exclude' ) ) );
		$pub   = co_rest(
			'POST',
			"/daymark/v1/marks/{$id}",
			array(
				'caption' => 'Synthetic co-install Mark, draft published',
				'status'  => 'publish',
			)
		);
		$got   = co_since( $since );
		$state = co_state( $id );
		co_check(
			'rss.draft-hold',
			'SC-DELIVERY',
			'RSS-ROUTING 2',
			! $set->is_error() && ! $pub->is_error() && 'publish' === get_post_status( $id ) && 'exclude' === get_post_meta( $id, '_rss_chat_routing', true ) && 0 === $got['newposts'],
			'a Hold stored through core REST on a draft is still stored after publishing in Daymark, and nothing sends',
			array( $set->get_status(), $pub->get_status(), get_post_status( $id ), get_post_meta( $id, '_rss_chat_routing', true ), $got )
		);
		co_check( 'pfbt.draft', 'SC-CLASSIFICATION', 'PFBT-FORMAT 1', 'image' === $state['format'] && array( 'photo' ) === $state['kinds'], 'the draft Mark keeps Image and Photo through a draft edit and publish', $state );

		update_option( 'pfbt_daymark_format_policy', 'daymark' );
		$id = co_mark(
			array(
				'caption' => 'Synthetic co-install Mark, Daymark format policy',
				'meta'    => array( '_rss_chat_routing' => 'exclude' ),
			)
		);
		co_check( 'pfbt.daymark-policy', 'SC-CLASSIFICATION', 'PFBT-FORMAT 1', 'standard' === co_state( $id )['format'], 'the mixed Mark stays Standard under the Daymark policy', co_state( $id ) );
		delete_option( 'pfbt_daymark_format_policy' );
	}
);

// ---------------------------------------------------------------------------
co_section(
	'rendered Mark: h-entry and receipts',
	static function () use ( &$co_marks ): void {
		$id   = (int) ( $co_marks['send'] ?? 0 );
		$url  = (string) get_permalink( $id );
		$want = co_record_copies( $id, 'co-send' );
		foreach ( array( 'daymark', 'theme' ) as $presentation ) {
			foreach ( array( 'outpost', 'daymark' ) as $renderer ) {
				co_choose( $presentation, $renderer );
				$page = co_get( $url );
				co_save( "mark-{$presentation}-{$renderer}.html", $page['body'] );
				$entries = co_entries( $page['body'], $url );
				co_check( "theme.h-entry.{$presentation}.{$renderer}", 'SC-PRESENTATION', 'THEME-MARKS 1', 200 === $page['status'] && 1 === count( $entries ), "{$presentation} presentation, {$renderer} receipts: one h-entry for the Mark", array( $page['status'], count( $entries ) ) );
				$copies = co_copies( $page['body'], $url );
				co_check( "receipts.once.{$presentation}.{$renderer}", 'SC-RECEIPTS', 'OUTPOST-RECEIPTS 1, THEME-MARKS 1', $want === $copies, "{$presentation} presentation, {$renderer} receipts: the parsed h-entry carries each recorded copy once", $copies );
			}
		}
		co_choose( 'daymark', 'outpost' );
	}
);

// ---------------------------------------------------------------------------
co_section(
	'private and password-protected Marks',
	static function () use ( &$co_marks ): void {
		$since = count( co_log() );
		$id    = co_mark( array( 'caption' => 'Synthetic co-install private Mark' ) + array( 'status' => 'draft' ) );
		co_rest( 'POST', "/wp/v2/posts/{$id}", array( 'meta' => array( '_rss_chat_routing' => 'include' ) ) );
		co_record_copies( $id, 'co-private' );
		wp_update_post(
			array(
				'ID'          => $id,
				'post_status' => 'private',
			)
		);
		$got = co_since( $since );
		co_check( 'privacy.private-send', 'SC-PRIVACY', 'RSS-ROUTING 1', 'private' === get_post_status( $id ) && 0 === $got['newposts'], 'a private Mark with a stored Send sends nothing', $got );
		$page = co_get( (string) get_permalink( $id ) );
		co_save( 'mark-private.html', $page['body'] );
		co_check(
			'privacy.private-page',
			'SC-PRIVACY',
			'OUTPOST-RECEIPTS 1',
			404 === $page['status'] && ! str_contains( $page['body'], 'co-private' ) && ! str_contains( $page['body'], 'private Mark' ),
			'a visitor gets a 404 for the private Mark with none of its copies or text',
			$page['status']
		);

		$since = count( co_log() );
		$id    = co_mark( array( 'caption' => 'Synthetic co-install locked Mark' ) + array( 'status' => 'draft' ) );
		co_rest( 'POST', "/wp/v2/posts/{$id}", array( 'meta' => array( '_rss_chat_routing' => 'include' ) ) );
		co_record_copies( $id, 'co-locked' );
		wp_update_post(
			array(
				'ID'            => $id,
				'post_status'   => 'publish',
				'post_password' => 'fixture-password',
			)
		);
		$co_marks['locked'] = $id;
		$got                = co_since( $since );
		co_check( 'privacy.locked-send', 'SC-PRIVACY', 'RSS-ROUTING 1', 'publish' === get_post_status( $id ) && 0 === $got['newposts'], 'a password-protected Mark with a stored Send sends nothing', $got );
		foreach ( array( 'outpost', 'daymark' ) as $renderer ) {
			co_choose( 'daymark', $renderer );
			$page = co_get( (string) get_permalink( $id ) );
			co_save( "mark-locked-{$renderer}.html", $page['body'] );
			$form  = str_contains( $page['body'], 'name="post_password"' );
			$media = substr_count( $page['body'], '/fixture' );
			co_check(
				"privacy.locked-page.{$renderer}",
				'SC-PRIVACY',
				'THEME-MARKS 3',
				200 === $page['status'] && $form && 0 === $media,
				"{$renderer} receipts: the locked Mark answers 200 with its password form and none of its media (core still prints its title)",
				array( $page['status'], $form ? 'password form' : 'no password form', $media . ' media URLs' )
			);
			$copies = substr_count( $page['body'], 'co-locked' );
			co_check(
				"privacy.locked-copies.{$renderer}",
				'SC-PRIVACY',
				'THEME-MARKS 3',
				0 === $copies,
				"{$renderer} receipts: the locked Mark's page carries none of its copy links",
				$copies . ' copy links'
			);
		}
		co_choose( 'daymark', 'outpost' );
	}
);

// ---------------------------------------------------------------------------
co_section(
	'imported replies',
	static function () use ( &$co_marks ): void {
		$_SERVER['REMOTE_ADDR'] = '203.0.113.7';
		delete_option( \CourtneyRDev\SocialWebmentionImporter\Plugin::OPTION_ALLOW_APPROVE );
		$record = static function ( int $post_id, string $text, string $remote_id = CO_X_ID, string $url = CO_X_URL ) {
			$r                = new \CourtneyRDev\SocialWebmentionImporter\Import\Preview_Record();
			$r->source_url    = $url;
			$r->canonical_url = $url;
			$r->provider      = 'x';
			$r->remote_id     = $remote_id;
			$r->post_id       = $post_id;
			$r->verification  = 'unverified';
			$r->mode          = \CourtneyRDev\SocialWebmentionImporter\Plugin::MODE_SOCIAL_LINKBACK;
			$r->response_type = 'comment';
			$r->author_name   = 'Alex Doe';
			$r->author_handle = 'alexdoe';
			$r->author_url    = 'https://x.com/alexdoe';
			$r->content       = $text;
			$r->published_gmt = '2026-12-06 00:00:00';
			return $r;
		};
		$daymark = static function ( int $post_id, string $text, string $remote_id = CO_X_ID, string $url = CO_X_URL ): int {
			$comment = Daymark_Plugin::instance()->notifications->import_response(
				$post_id,
				'x',
				array(
					'content'      => $text,
					'author'       => 'Alex Doe',
					'source_label' => 'Reply from X',
					'external_id'  => $remote_id,
					'external_url' => $url,
					'created_at'   => '2026-12-06 00:00:00',
				)
			);
			if ( ! is_int( $comment ) ) {
				throw new RuntimeException( 'Daymark import_response: ' . wp_json_encode( $comment ) );
			}
			return $comment;
		};

		// Importer first, then Daymark's copy of the same reply.
		$id     = (int) ( $co_marks['send'] ?? 0 );
		$text   = 'Co-install reply, imported first.';
		$first  = \CourtneyRDev\SocialWebmentionImporter\Import\Comment_Importer::import( $record( $id, $text ), array(), true );
		$second = $daymark( $id, $text );
		$page   = co_get( (string) get_permalink( $id ) );
		co_save( 'mark-replies-import-first.html', $page['body'] );
		co_check(
			'swi.import-first',
			'SC-RECEIPTS',
			'SWI-REPLIES 1',
			'approved' === wp_get_comment_status( (int) ( $first['comment_id'] ?? 0 ) ) && 'unapproved' === wp_get_comment_status( $second ) && 1 === substr_count( $page['body'], $text ),
			"importer first, then Daymark: one visible reply, Daymark's copy held for review",
			array( $first['status'] ?? null, wp_get_comment_status( $second ), substr_count( $page['body'], $text ) . ' on the page' )
		);
		wp_set_comment_status( $second, 'approve' );
		$page = co_get( (string) get_permalink( $id ) );
		co_save( 'mark-replies-after-approval.html', $page['body'] );
		co_check( 'swi.p2-approve', 'SC-RECEIPTS', 'SWI-REPLIES 1', 200 === $page['status'] && 1 === substr_count( $page['body'], $text ), "approving Daymark's held copy still shows the reply once", array( $page['status'], substr_count( $page['body'], $text ) . ' on the page' ) );

		// Daymark first, then the importer, on another Mark. Daymark refuses
		// an external id it has stored on any post, so this reply has its own.
		$id    = (int) ( $co_marks['hold'] ?? 0 );
		$text  = 'Co-install reply, Daymark first.';
		$first = $daymark( $id, $text, CO_X_ID2, CO_X_URL2 );
		$then  = \CourtneyRDev\SocialWebmentionImporter\Import\Comment_Importer::import( $record( $id, $text, CO_X_ID2, CO_X_URL2 ), array(), true );
		$page  = co_get( (string) get_permalink( $id ) );
		co_save( 'mark-replies-daymark-first.html', $page['body'] );
		co_check(
			'swi.daymark-first',
			'SC-RECEIPTS',
			'SWI-REPLIES 1',
			'approved' === wp_get_comment_status( $first ) && 'skipped_conflict' === ( $then['status'] ?? '' ) && 1 === substr_count( $page['body'], $text ),
			"Daymark first, then the importer: the importer skips and the reply shows once",
			array( wp_get_comment_status( $first ), $then['status'] ?? null, substr_count( $page['body'], $text ) . ' on the page' )
		);
	}
);

// ---------------------------------------------------------------------------
co_section(
	'XFN blogroll',
	static function () use ( $co_url ): void {
		$store = Daymark_Plugin::instance()->subscriptions;
		$ids   = array();
		foreach (
			array(
				'alpha' => array( 'https://alpha.example/', 'https://alpha.example/feed/', 'Alpha Weblog' ),
				'bravo' => array( 'https://bravo.example/', 'https://bravo.example/feed/?token=bravo-secret', 'Bravo Private Person' ),
			) as $key => [ $site, $feed, $title ]
		) {
			$ids[ $key ] = $store->create(
				array(
					'site_url'   => $site,
					'feed_url'   => $feed,
					'site_title' => $title,
					'status'     => 'active',
				)
			);
			if ( ! is_int( $ids[ $key ] ) ) {
				throw new RuntimeException( "subscription {$key}: " . wp_json_encode( $ids[ $key ] ) );
			}
		}
		update_option( 'daymark_blogroll_public', false );
		update_option(
			'lexfn_daymark_source',
			array(
				'enabled'       => true,
				'subscriptions' => array( $ids['alpha'] ),
				'identities'    => array(),
				'identity_urls' => array(),
			)
		);
		$pages = array();
		foreach ( array( 'xfn' => '<!-- wp:xfn/blogroll /-->', 'daymark' => '<!-- wp:daymark/blogroll /-->' ) as $key => $markup ) {
			$pages[ $key ] = (string) get_permalink(
				wp_insert_post(
					array(
						'post_type'    => 'page',
						'post_status'  => 'publish',
						'post_name'    => "co-blogroll-{$key}",
						'post_title'   => "Blogroll {$key}",
						'post_content' => $markup,
					)
				)
			);
		}
		$private = array( 'bravo.example', 'bravo-secret', 'Bravo Private Person', 'alpha.example/feed' );
		$page    = co_get( $pages['xfn'] );
		co_save( 'blogroll-xfn.html', $page['body'] );
		$leaks = array_values( array_filter( $private, static fn( string $s ): bool => str_contains( $page['body'], $s ) ) );
		co_check( 'xfn.selected', 'SC-PRESENTATION', 'XFN-BLOGROLL 2', 200 === $page['status'] && str_contains( $page['body'], 'https://alpha.example/' ), 'the XFN Blogroll block lists the selected subscription', $page['status'] );
		co_check( 'xfn.private', 'SC-PRIVACY', 'XFN-BLOGROLL 1', array() === $leaks && ! str_contains( $page['body'], 'rel="blogroll"' ), 'the XFN Blogroll page shows nothing of the unselected subscription and no OPML discovery link', $leaks );
		$opml = co_get( add_query_arg( Daymark_Blogroll::QUERY_VAR, 'opml', $co_url . '/' ) );
		co_check( 'xfn.opml', 'SC-PRIVACY', 'XFN-BLOGROLL 1', 404 === $opml['status'] && ! str_contains( $opml['body'], 'bravo' ), "Daymark's OPML is a 404 while its blogroll is private", $opml['status'] );
		$page  = co_get( $pages['daymark'] );
		co_save( 'blogroll-daymark.html', $page['body'] );
		$leaks = array_values( array_filter( $private, static fn( string $s ): bool => str_contains( $page['body'], $s ) ) );
		co_check( 'xfn.daymark-block', 'SC-PRIVACY', 'XFN-BLOGROLL 1', 200 === $page['status'] && array() === $leaks, "Daymark's own Blogroll block answers 200 and shows nothing of the unselected subscription", array( $page['status'], $leaks ) );
	}
);

// ---------------------------------------------------------------------------
co_section(
	'Post Kinds archive membership',
	static function () use ( &$co_marks ): void {
		$id      = (int) ( $co_marks['send'] ?? 0 );
		$url     = (string) get_permalink( $id );
		$archive = (string) get_term_link( 'photo', 'kind' );
		$listed  = array();
		foreach ( array( 'exclude', 'include' ) as $choice ) {
			$pkiw             = (array) get_option( 'pkiw_daymark_marks', array() );
			$pkiw['archives'] = $choice;
			update_option( 'pkiw_daymark_marks', $pkiw );
			wp_cache_flush();
			$page              = co_get( $archive );
			$listed[ $choice ] = array( $page['status'], substr_count( $page['body'], 'href="' . $url . '"' ) );
			co_save( "kind-archive-{$choice}.html", $page['body'] );
		}
		co_check(
			'pkiw.archives',
			'SC-PRESENTATION',
			'PKIW-MARKS 2',
			0 === $listed['exclude'][1] && $listed['include'][1] > 0 && array( 'photo' ) === co_state( $id )['kinds'],
			'the Photo archive drops the Mark under exclude and lists it under include, and the kind term stays',
			$listed
		);
	}
);

// ---------------------------------------------------------------------------
co_section(
	'Outpost entry points',
	static function () use ( $co_url ): void {
		$read  = static function () use ( $co_url ): array {
			$page = co_get( $co_url . '/post/manifest.json' );
			$json = json_decode( $page['body'], true );
			return array( $page['status'], is_array( $json ) ? $json : array() );
		};
		$base  = $read();
		update_option( 'outpost_settings_daymark_choices', array( 'share_target' => 'daymark' ), false );
		$moved = $read();
		delete_option( 'outpost_settings_daymark_choices' );
		$back  = $read();
		$same  = $base[1];
		unset( $same['share_target'] );
		co_check(
			'outpost.share-target',
			'SC-PRESENTATION',
			'OUTPOST-CHOICES 1',
			200 === $base[0] && isset( $base[1]['share_target'] ) && ! isset( $moved[1]['share_target'] ) && $same === $moved[1] && $base === $back,
			"choosing Daymark for the share target drops only Outpost's share target, and clearing the choice restores it",
			array( $base[0], array_keys( $base[1] ), array_keys( $moved[1] ), $base === $back )
		);
	}
);

// ---------------------------------------------------------------------------
co_section(
	'whole run',
	static function (): void {
		$log   = co_log();
		$sends = array_values( array_filter( $log, static fn( array $l ): bool => 'SEND' === $l[0] ) );
		$early = array_values( array_filter( $sends, static fn( array $l ): bool => '1' !== ( $l[2] ?? '' ) ) );
		$posts = count( array_filter( $log, static fn( array $l ): bool => 'HTTP' === $l[0] && 'answered' === ( $l[2] ?? '' ) ) );
		co_check( 'delivery.total', 'SC-DELIVERY', 'RSS-ROUTING 1', 2 === $posts && 2 === count( $sends ) && array() === $early, 'the whole run made exactly the 2 expected sends, none from temporary metadata', array( $posts, $sends ) );
		$refused = array_count_values( array_map( static fn( array $l ): string => (string) wp_parse_url( $l[1], PHP_URL_HOST ), array_filter( $log, static fn( array $l ): bool => 'HTTP' === $l[0] && 'refused' === ( $l[2] ?? '' ) ) ) );
		echo '# refused outbound requests by host: ', wp_json_encode( $refused ), "\n";
		$errors = co_php_errors( (string) getenv( 'CO_DEBUG_LOG' ) );
		co_check( 'stack.debug-matrix', 'stack', 'whole run', array() === $errors['eight'], 'no PHP fatal, warning, notice or deprecation from the eight during the whole matrix', array_slice( $errors['eight'], 0, 12 ) );
	}
);

$co_rows = $GLOBALS['co']['rows'];
$co_tsv  = "id\tcriterion\titem\tresult\tcheck\tdetail\n";
foreach ( $co_rows as $co_row ) {
	$co_tsv .= implode( "\t", array_map( static fn( $v ): string => str_replace( array( "\t", "\n" ), ' ', (string) $v ), $co_row ) ) . "\n";
}
file_put_contents( $GLOBALS['co']['out'] . '/results.tsv', $co_tsv ); // phpcs:ignore WordPress.WP.AlternativeFunctions.file_system_operations_file_put_contents
$co_count = array_count_values( array_column( $co_rows, 3 ) );
printf( "\n%d checks: %d pass, %d finding, %d fail\n", count( $co_rows ), $co_count['pass'] ?? 0, $co_count['finding'] ?? 0, $co_count['fail'] ?? 0 );
if ( $GLOBALS['co']['failed'] > 0 ) {
	exit( 1 );
}
