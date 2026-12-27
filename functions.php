<?php
/**
 * Courtneyr Child theme entry point.
 *
 * This file is structural only. All runtime behavior lives in inc/*.php
 * so each concern is isolated and easy to disable in a hotfix.
 *
 * Load order matters: theme-supports first (so the editor knows what we
 * want), then enqueue (so block-scoped CSS is registered before blocks
 * render), then block-styles (variations registered before patterns
 * reference them), then patterns and interactivity last.
 *
 * @package CourtneyrChild
 */

declare( strict_types = 1 );

if ( ! defined( 'ABSPATH' ) ) {
	exit;
}

define( 'COURTNEYR_CHILD_VERSION', '0.7.218' );
define( 'COURTNEYR_CHILD_DIR', __DIR__ );
define( 'COURTNEYR_CHILD_URI', get_stylesheet_directory_uri() );

require_once __DIR__ . '/inc/theme-supports.php';
require_once __DIR__ . '/inc/enqueue.php';
require_once __DIR__ . '/inc/block-styles.php';
require_once __DIR__ . '/inc/artifact-style.php';
require_once __DIR__ . '/inc/block-patterns.php';
require_once __DIR__ . '/inc/interactivity.php';
require_once __DIR__ . '/inc/navigation-overlay.php';
require_once __DIR__ . '/inc/home-sections.php';
require_once __DIR__ . '/inc/stream-style-pruning.php';
require_once __DIR__ . '/inc/microformats.php';
require_once __DIR__ . '/inc/archives.php';
require_once __DIR__ . '/inc/profile.php';
require_once __DIR__ . '/inc/archive-checkin-label.php';
require_once __DIR__ . '/inc/series.php';
require_once __DIR__ . '/inc/series-views.php';
require_once __DIR__ . '/inc/outpost-appearance.php';
require_once __DIR__ . '/inc/theme-json-overrides.php';
require_once __DIR__ . '/inc/social-services.php';
require_once __DIR__ . '/inc/a11y-output.php';
require_once __DIR__ . '/inc/trail-imprint.php';
require_once __DIR__ . '/inc/post-kinds.php';
require_once __DIR__ . '/inc/mood-motifs.php';
require_once __DIR__ . '/inc/mood-pin.php';
require_once __DIR__ . '/inc/stamps.php';
require_once __DIR__ . '/inc/journal.php';
require_once __DIR__ . '/inc/stream-gallery.php';
require_once __DIR__ . '/inc/chicken.php';
require_once __DIR__ . '/inc/single-chicken.php';
require_once __DIR__ . '/inc/stream-chicken.php';
require_once __DIR__ . '/inc/photo.php';
require_once __DIR__ . '/inc/single-photo.php';
require_once __DIR__ . '/inc/gallery-zine.php';
require_once __DIR__ . '/inc/stream-photo.php';
require_once __DIR__ . '/inc/favorite.php';
require_once __DIR__ . '/inc/single-favorite.php';
require_once __DIR__ . '/inc/stream-favorite.php';
require_once __DIR__ . '/inc/acquisition.php';
require_once __DIR__ . '/inc/single-acquisition.php';
require_once __DIR__ . '/inc/stream-acquisition.php';
require_once __DIR__ . '/inc/repost.php';
require_once __DIR__ . '/inc/stream-repost.php';
require_once __DIR__ . '/inc/mood-year.php';
require_once __DIR__ . '/inc/weather.php';
require_once __DIR__ . '/inc/exercise.php';
require_once __DIR__ . '/inc/single-exercise.php';
require_once __DIR__ . '/inc/stream-exercise.php';
require_once __DIR__ . '/inc/sleep.php';
require_once __DIR__ . '/inc/stream-sleep.php';
require_once __DIR__ . '/inc/craft.php';
require_once __DIR__ . '/inc/single-craft.php';
require_once __DIR__ . '/inc/stream-craft.php';
require_once __DIR__ . '/inc/video.php';
require_once __DIR__ . '/inc/single-video.php';
require_once __DIR__ . '/inc/stream-video.php';
require_once __DIR__ . '/inc/audio.php';
require_once __DIR__ . '/inc/single-audio.php';
require_once __DIR__ . '/inc/jam.php';
require_once __DIR__ . '/inc/single-jam.php';
require_once __DIR__ . '/inc/single-podcast.php';
require_once __DIR__ . '/inc/wish.php';
require_once __DIR__ . '/inc/single-wish.php';
require_once __DIR__ . '/inc/stream-wish.php';
require_once __DIR__ . '/inc/question.php';
require_once __DIR__ . '/inc/stream-question.php';
require_once __DIR__ . '/inc/collection.php';
require_once __DIR__ . '/inc/stream-collection.php';
require_once __DIR__ . '/inc/game-shelf.php';
require_once __DIR__ . '/inc/issue.php';
require_once __DIR__ . '/inc/single-issue.php';
require_once __DIR__ . '/inc/stream-issue.php';
require_once __DIR__ . '/inc/rsvp.php';
require_once __DIR__ . '/inc/single-rsvp.php';
require_once __DIR__ . '/inc/stream-rsvp.php';
require_once __DIR__ . '/inc/tag.php';
require_once __DIR__ . '/inc/single-tag.php';
require_once __DIR__ . '/inc/stream-tag.php';
require_once __DIR__ . '/inc/wrapped.php';
require_once __DIR__ . '/inc/stream-wrapped.php';
require_once __DIR__ . '/inc/zine.php';
require_once __DIR__ . '/inc/presentation.php';
require_once __DIR__ . '/inc/stream-presentation.php';
require_once __DIR__ . '/inc/stream-checkin.php';
require_once __DIR__ . '/inc/single-checkin.php';
require_once __DIR__ . '/inc/kind-parts.php';
require_once __DIR__ . '/inc/editor-parity.php';
require_once __DIR__ . '/inc/long-form.php';
require_once __DIR__ . '/inc/nav.php';
require_once __DIR__ . '/inc/block-bindings.php';
require_once __DIR__ . '/inc/site-title-wordmark.php';
require_once __DIR__ . '/inc/single-watch.php';
require_once __DIR__ . '/inc/single-read.php';
require_once __DIR__ . '/inc/single-wide-column.php';
require_once __DIR__ . '/inc/media-shelf.php';
require_once __DIR__ . '/inc/stream-media.php';
require_once __DIR__ . '/inc/stream-read.php';
require_once __DIR__ . '/inc/read-shelf.php';
require_once __DIR__ . '/inc/play.php';
require_once __DIR__ . '/inc/play-board.php';
require_once __DIR__ . '/inc/play-video.php';
require_once __DIR__ . '/inc/comic.php';
require_once __DIR__ . '/inc/comic-strip.php';
require_once __DIR__ . '/inc/recipe.php';
require_once __DIR__ . '/inc/menu.php';
require_once __DIR__ . '/inc/checkin-archive.php';
require_once __DIR__ . '/inc/checkin-map.php';
require_once __DIR__ . '/inc/travel.php';
require_once __DIR__ . '/inc/stream-travel.php';
require_once __DIR__ . '/inc/single-eat-drink.php';
require_once __DIR__ . '/inc/stream-eat-drink.php';
require_once __DIR__ . '/inc/quote-note.php';
require_once __DIR__ . '/inc/quote-book.php';
require_once __DIR__ . '/inc/aside-scrap.php';
require_once __DIR__ . '/inc/sticky-note.php';
require_once __DIR__ . '/inc/sloc-map-alt.php';
require_once __DIR__ . '/inc/review.php';
require_once __DIR__ . '/inc/single-review.php';
require_once __DIR__ . '/inc/stream-review.php';
require_once __DIR__ . '/inc/letters.php';
require_once __DIR__ . '/inc/single-reply.php';
require_once __DIR__ . '/inc/stream-reply.php';
require_once __DIR__ . '/inc/like.php';
require_once __DIR__ . '/inc/bookmark.php';
require_once __DIR__ . '/inc/single-bookmark.php';
require_once __DIR__ . '/inc/security-headers.php';
require_once __DIR__ . '/inc/contact-form.php';
require_once __DIR__ . '/inc/event-calendar.php';
require_once __DIR__ . '/inc/event.php';
require_once __DIR__ . '/inc/footnotes.php';
require_once __DIR__ . '/inc/toc.php';
require_once __DIR__ . '/inc/chatlog.php';
require_once __DIR__ . '/inc/single-navigation.php';
require_once __DIR__ . '/inc/stream-stories.php';
require_once __DIR__ . '/inc/table.php';
require_once __DIR__ . '/inc/follow.php';
require_once __DIR__ . '/inc/single-follow.php';
require_once __DIR__ . '/inc/stream-follow.php';
require_once __DIR__ . '/inc/plugin-paint.php';
require_once __DIR__ . '/inc/daymark-marks.php';
require_once __DIR__ . '/inc/indieblocks-location.php';
