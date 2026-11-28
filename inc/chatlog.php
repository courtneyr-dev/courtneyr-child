<?php
/**
 * Chat Log block: zine paint, one tone per speaker.
 *
 * Courtney asked on 2026-11-28 for the Slack excerpts in her posts to look
 * "much more like a chat interface" and to "rotate the colors per speaker
 * using my design system".
 *
 * Architecture: the block is the Post Formats for Block Themes plugin's
 * (`chatlog/conversation`). The plugin owns structure and routes all paint
 * through `--pfbt-format-chat-*` tokens, which this theme never set, so the
 * bubbles were transparent. A block style can paint the tokens but can't
 * tell speakers apart: the plugin's markup carries no speaker class, and its
 * own avatar color comes from a hash outside the palette. Selected: a small
 * render filter that adds classes through the HTML API (`cr-chat` on the
 * wrapper, `cr-chat-speaker-N` on each message in order of each speaker's
 * first appearance) and loads one sheet (cr-chat.css) only where the block
 * renders. Courtney's own messages already carry the plugin's highlighted
 * class and keep a fixed tone, so they stay out of the rotation. The IRC
 * display keeps the plugin's terminal look. If the plugin later emits a
 * speaker index, this adapter can go.
 *
 * @package CourtneyrChild
 */

declare( strict_types = 1 );

namespace Courtneyr\Child\Chatlog;

if ( ! defined( 'ABSPATH' ) ) {
	exit;
}

const HANDLE = 'courtneyr-chat';

/** Tones in cr-chat.css; speakers past the last one start again at 1. */
const TONES = 4;

/**
 * Register the chat sheet.
 */
function register_style(): void {
	wp_register_style( HANDLE, COURTNEYR_CHILD_URI . '/assets/css/cr-chat.css', array(), COURTNEYR_CHILD_VERSION );
}
add_action( 'init', __NAMESPACE__ . '\\register_style' );

/**
 * Speaker name of the message whose opening LI tag the processor sits on.
 *
 * Reads forward to the message's `.chatlog-speaker` text and stops at the
 * next LI, so a message with no speaker returns null. The caller seeks back.
 *
 * @param \WP_HTML_Tag_Processor $tags Processor positioned on the message's LI.
 * @return string|null
 */
function speaker_after( \WP_HTML_Tag_Processor $tags ): ?string {
	while ( $tags->next_token() ) {
		if ( '#tag' !== $tags->get_token_type() || $tags->is_tag_closer() ) {
			continue;
		}
		if ( 'LI' === $tags->get_tag() ) {
			return null;
		}
		if ( 'SPAN' === $tags->get_tag() && $tags->has_class( 'chatlog-speaker' ) ) {
			$tags->next_token();
			$name = '#text' === $tags->get_token_type() ? trim( $tags->get_modifiable_text() ) : '';
			return '' === $name ? null : $name;
		}
	}
	return null;
}

/**
 * Add the zine classes to a rendered Chat Log and load its sheet.
 *
 * @param string $block_content Rendered block HTML.
 * @param array  $block         Parsed block.
 * @return string
 */
function paint( string $block_content, array $block ): string {
	if ( '' === trim( $block_content ) || 'irc' === ( $block['attrs']['displayStyle'] ?? 'bubbles' ) ) {
		return $block_content;
	}

	wp_enqueue_style( HANDLE );

	$tags = new \WP_HTML_Tag_Processor( $block_content );
	if ( ! $tags->next_tag() ) {
		return $block_content;
	}
	$tags->add_class( 'cr-chat' );

	$tones = array();
	while ( $tags->next_tag(
		array(
			'tag_name'   => 'LI',
			'class_name' => 'chatlog-message',
		)
	) ) {
		if ( $tags->has_class( 'chatlog-message--system' ) || $tags->has_class( 'chatlog-message--highlighted' ) ) {
			continue;
		}
		if ( ! $tags->set_bookmark( 'message' ) ) {
			return $block_content;
		}
		$speaker = speaker_after( $tags );
		if ( ! $tags->seek( 'message' ) ) {
			return $block_content;
		}
		if ( null !== $speaker ) {
			$tones[ $speaker ] ??= count( $tones ) % TONES + 1;
			$tags->add_class( 'cr-chat-speaker-' . $tones[ $speaker ] );
		}
	}
	$tags->release_bookmark( 'message' );

	return $tags->get_updated_html();
}
add_filter( 'render_block_chatlog/conversation', __NAMESPACE__ . '\\paint', 10, 2 );
