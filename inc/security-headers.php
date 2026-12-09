<?php
/**
 * Security response headers for WordPress-rendered responses.
 *
 * Single source of truth for the site's security headers. The
 * site-performance-security plugin's send_headers block was removed in its
 * v1.7.0 in favor of this file, so exactly one layer emits the CSP.
 *
 * Response-path reality (verified July 2026): requests flow
 * Pantheon Global CDN (Cloudflare-based) -> nginx -> PHP; no WAF layer since 2026-09.
 * PHP-emitted headers survive that chain (confirmed via archived live
 * responses), but responses answered before PHP — nginx-level 404s for
 * missing static files such as /404javascript.js — can only be covered by
 * Sucuri/GoDaddy edge configuration, never by theme code.
 *
 * CSP nonces are deliberately NOT used: page HTML is publicly cached for up
 * to 31 days (gateway + Cloudflare), so a cached page would carry a stale
 * nonce that can never match a freshly generated header. Hashes are held
 * back for the same reason 'unsafe-inline' remains in the enforced
 * script-src: third-party plugins (Perfmatters delay-JS bootstrap,
 * Complianz, wp-consent-api, Accessibility Checker, DesignSetGo, GoDaddy's
 * injected tccl tracker) print inline scripts, one of which (webmcp-bridge)
 * embeds a rotating REST nonce, so its content cannot be hashed. Per the
 * CSP spec, the presence of any hash disables 'unsafe-inline' in modern
 * browsers, so hashes cannot be mixed in as a partial step.
 *
 * A report-only trial (script-src without 'unsafe-inline'/'unsafe-eval',
 * worker-src 'self') ran 2026-09 → 2026-10-21 and ended in 0.7.128, because
 * Chrome logs every report-only violation as an Issue and that alone held
 * Lighthouse Best Practices at 96. Its finding, the bar for ever enforcing a
 * strict script-src: per page, 16–17 inline <script> blocks (core, Perfmatters,
 * Complianz, webmcp-bridge) and 31 inline onload= handlers (Perfmatters'
 * media="print" stylesheet swaps), plus one inline script Complianz injects.
 *
 * @package CourtneyrChild
 */

declare( strict_types = 1 );

namespace Courtneyr\Child\SecurityHeaders;

if ( ! defined( 'ABSPATH' ) ) {
	exit;
}

/**
 * HSTS value. includeSubDomains matches the value this site already served
 * in production (archived May 2026 responses); www.courtneyr.dev is a CNAME
 * to the apex and serves HTTPS. No preload: that is a separate long-lived
 * operational commitment.
 */
const HSTS_VALUE = 'max-age=31536000; includeSubDomains';

/**
 * Content-Security-Policy directives, enforced.
 *
 * Host lists come from the policy that ran in production for months (via the
 * site-performance-security plugin) plus a live resource inventory of the
 * rendered site, so every source here is known-needed. The GoDaddy-era
 * tccl analytics hosts (img1.wsimg.com, csp.secureserver.net) and the
 * Google Fonts hosts (fonts.googleapis.com, fonts.gstatic.com) are gone:
 * the site left GoDaddy for Pantheon and the theme's five fonts are all
 * self-hosted, so no asset in the theme still references them (verified
 * by grep 2026-09-22).
 * - google-analytics / googletagmanager: site analytics.
 * - js-agent.newrelic.com / bam.nr-data.net: Pantheon injects New Relic's
 *   browser agent inline; without these hosts the CSP blocked its script
 *   (script-src-elem, 2026-11-10) and the agent never reported.
 * - youtube / vimeo / calendly / spotify: embeds.
 * - img-src https:: IndieWeb post kinds render arbitrary external images
 *   (bookmarks, reposts, avatars); enumerating hosts is not maintainable.
 * - frame-ancestors 'self' pairs with X-Frame-Options: SAMEORIGIN below;
 *   the Site Editor / Customizer preview frames the front end same-origin.
 *   Both are skipped for /embed/ responses, which exist to be framed
 *   cross-origin (oEmbed / IndieWeb embeddability).
 * - worker-src is intentionally not enforced yet (falls back to script-src,
 *   the previously proven behavior).
 */
const CSP_ENFORCED = array(
	'default-src'               => "'self'",
	'script-src'                => "'self' 'unsafe-inline' 'unsafe-eval' www.google-analytics.com www.googletagmanager.com www.youtube.com www.youtube-nocookie.com s.ytimg.com js-agent.newrelic.com",
	'style-src'                 => "'self' 'unsafe-inline'",
	'img-src'                   => "'self' data: blob: https:",
	'font-src'                  => "'self' data:",
	'connect-src'               => "'self' www.google-analytics.com analytics.google.com region1.google-analytics.com bam.nr-data.net",
	'frame-src'                 => "'self' www.youtube.com youtube.com www.youtube-nocookie.com player.vimeo.com calendly.com open.spotify.com www.openstreetmap.org read.amazon.com",
	'media-src'                 => "'self' www.youtube.com",
	'object-src'                => "'none'",
	'base-uri'                  => "'self'",
	'form-action'               => "'self'",
	'manifest-src'              => "'self'",
	'frame-ancestors'           => "'self'",
	'upgrade-insecure-requests' => '',
);

/**
 * Hosts X's embed script loads from and frames (measured 2026-11-09: widgets.js
 * from platform.x.com, then scripts and the card iframe from platform.twitter.com).
 */
const X_EMBED_HOSTS = 'https://platform.x.com https://platform.twitter.com';

/**
 * Whether a post's content holds an X (Twitter) post embed.
 *
 * Checks the saved block markup for the Embed block's X provider class or an
 * embed URL on x.com or twitter.com, so posts without X embeds keep the
 * stricter policy.
 *
 * @param mixed $post Queried object.
 * @return bool True when the content embeds an X post.
 */
function has_x_embed( $post ): bool {
	if ( ! $post instanceof \WP_Post ) {
		return false;
	}
	$content = (string) $post->post_content;
	$needles = array(
		'wp-block-embed-x',
		'wp-block-embed-twitter',
		'<!-- wp:embed {"url":"https://x.com/',
		'<!-- wp:embed {"url":"https://www.x.com/',
		'<!-- wp:embed {"url":"https://twitter.com/',
		'<!-- wp:embed {"url":"https://www.twitter.com/',
	);
	foreach ( $needles as $needle ) {
		if ( false !== strpos( $content, $needle ) ) {
			return true;
		}
	}
	return false;
}

/**
 * Build a CSP header value from a directive map.
 *
 * @param array $directives Directive name => source list ('' for valueless).
 * @return string Serialized policy.
 */
function build_policy( array $directives ): string {
	$parts = array();
	foreach ( $directives as $directive => $sources ) {
		$parts[] = '' === $sources ? $directive : $directive . ' ' . $sources;
	}
	return implode( '; ', $parts );
}

/**
 * Baseline headers shared by front end and login: MIME-sniffing protection
 * and HSTS. HSTS only ever goes out on HTTPS responses (on HTTP it is
 * ignored per spec, and this host 301s to HTTPS before WordPress runs).
 */
function send_baseline_headers(): void {
	header( 'X-Content-Type-Options: nosniff' );
	if ( is_ssl() ) {
		header( 'Strict-Transport-Security: ' . HSTS_VALUE );
	}
}

/**
 * Send security headers on front-end main requests (pages, archives, feeds,
 * and WordPress-rendered 404s — send_headers fires before handle_404, and
 * the later status_header() call only replaces the status line).
 *
 * Runs at priority 999 so its header() calls (replace = true) win over any
 * plugin that emits the same header earlier, keeping each header
 * single-valued instead of duplicated.
 *
 * Note: conditional tags such as is_embed() are valid here. Core's
 * WP::main() runs query_posts() before it calls send_headers()
 * (wp-includes/class-wp.php:819-830 on 7.1.2), so the main query is
 * already parsed by the time this callback fires.
 */
function send_frontend_headers(): void {
	send_baseline_headers();

	// R-29: deny powerful features no front-end page uses. Site code calls only
	// navigator.clipboard (pull quotes) and navigator.share, which stay
	// available; geolocation is limited to the site's own origin (the Post Kinds
	// check-in picker runs in wp-admin, which these front-end headers do not
	// reach). Outpost's /post/ shell sends its own Permissions-Policy, which
	// replaces this one there. Embed iframes keep their default
	// autoplay/fullscreen/picture-in-picture/encrypted-media allowances.
	header( 'Permissions-Policy: accelerometer=(), camera=(), geolocation=(self), gyroscope=(), magnetometer=(), microphone=(), payment=(), usb=(), interest-cohort=(), browsing-topics=()' );

	// Referrer-Policy used to be injected by the Sucuri edge in front of
	// courtneyr.dev, and this callback only removed the duplicate origin copy.
	// The site now runs on Pantheon with no WAF in front (audit 2026-09-22:
	// the header was absent on every response), so the theme is the single
	// source. header() with replace = true keeps it single-valued even if a
	// plugin emits its own earlier.
	header( 'Referrer-Policy: strict-origin-when-cross-origin' );

	$csp = CSP_ENFORCED;

	// Web Stories singles are AMP documents: the runtime, the amp-story
	// component and its stylesheet load from cdn.ampproject.org. Without
	// these two sources the story never upgrades and the boilerplate keeps
	// the body hidden (measured on live 0.7.45: blank page, 4 violations).
	// Scoped to the story documents only; the archive never uses the host.
	if ( is_singular( 'web-story' ) ) {
		$csp['script-src']  .= ' https://cdn.ampproject.org';
		$csp['style-src']   .= ' https://cdn.ampproject.org';
		// The runtime fetches story metadata and the AMP media cache lives on
		// per-origin subdomains (videos-files-wordpress-com.cdn.ampproject.org);
		// the stories' own video is hosted on videos.files.wordpress.com.
		$csp['connect-src'] .= ' https://cdn.ampproject.org https://*.cdn.ampproject.org';
		$csp['media-src']   .= ' https://*.cdn.ampproject.org https://videos.files.wordpress.com';
	}

	// X posts embedded with the Embed block render as live cards only when
	// X's widgets.js runs; without these hosts the browser blocks it and
	// readers see the bare blockquote fallback. Complianz still holds the
	// script until a visitor consents to marketing cookies. Scoped to
	// singular views whose content holds an X embed, like Web Stories above.
	if ( is_singular() && has_x_embed( get_queried_object() ) ) {
		$csp['script-src'] .= ' ' . X_EMBED_HOSTS;
		$csp['frame-src']  .= ' ' . X_EMBED_HOSTS;
	}

	if ( \Courtneyr\Child\Presentation\is_presentation_single() ) {
		$csp['frame-src'] .= ' https://speakerdeck.com/player/';
	}

	// /embed/ responses exist to be iframed by other sites: no framing
	// restriction there. Everywhere else, CSP and X-Frame-Options stay
	// semantically aligned ('self' <=> SAMEORIGIN).
	if ( is_embed() ) {
		unset( $csp['frame-ancestors'] );
		// A server-side plugin outside this repo also emits
		// X-Frame-Options: SAMEORIGIN; strip it here (this callback runs
		// last at priority 999) so /embed/ responses stay frameable
		// cross-origin, which is the whole point of the endpoint.
		header_remove( 'X-Frame-Options' );
	} else {
		header( 'X-Frame-Options: SAMEORIGIN' );
	}

	header( 'Content-Security-Policy: ' . build_policy( $csp ) );
}

/**
 * Login screen: core already sends X-Frame-Options: DENY here; add the
 * baseline pair so wp-login.php also carries nosniff + HSTS.
 */
function send_login_headers(): void {
	send_baseline_headers();
}

add_action( 'send_headers', __NAMESPACE__ . '\\send_frontend_headers', 999 );
add_action( 'login_init', __NAMESPACE__ . '\\send_login_headers' );
