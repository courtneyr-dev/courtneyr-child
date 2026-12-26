<?php
/**
 * Signatures of code the theme calls behind class_exists(), method_exists() or
 * function_exists(), copied from Post Kinds for IndieWeb and Daymark. PHPStan
 * reads this file; nothing loads it at runtime.
 *
 * @package CourtneyrChild
 */

// phpcs:ignoreFile -- Signatures only.

namespace {
	/**
	 * In wp-includes/compat.php, which the WordPress stubs leave out.
	 *
	 * @param array<mixed> $array
	 */
	function array_any( array $array, callable $callback ): bool {}

	class Daymark_Microformats {
		public function location_markup( int $post_id ): string {}
	}

	class Daymark_Plugin_Copies {
		public static function url_key( string $url ): string {}
	}

	class Daymark_Syndication_Links {
		/** @return array<int, array{url: string, label: string}> */
		public static function links( int $post_id ): array {}

		public static function syndication_links_plugin_active(): bool {}
	}
}

namespace PKIW {
	function apply_stream_heading_level( string $html, int $level ): string {}

	function get_kind_label( string $label, string $kind, string $context = '' ): string {}

	function inject_post_date_into_card( string $html, \WP_Post $post ): string {}

	function link_title_to_post( string $html, \WP_Post $post ): string {}

	function untitled_name( \WP_Post $post, bool $from_content = true ): string {}

	function visitor_post_title( \WP_Post $post ): string {}

	class Comic_Strip {
		public static function series_url( string $series = '' ): string {}
	}

	class Follow_Archive {
		/** @return array<string, mixed> */
		public static function facts( int $post_id ): array {}

		/** @param array<string, mixed> $block */
		public static function is_generated_paragraph( array $block ): bool {}
	}

	class Grouped_Archive {
		public static function current_archive_kind( int $post_id = 0 ): string {}

		public static function current_group(): ?Grouping\Archive_Group {}

		/** @return int[] */
		public static function current_page_ids(): array {}

		public static function group_of_post( string $kind, int $post_id ): ?Grouping\Archive_Group {}

		public static function is_block_preview(): bool {}

		public static function is_sectioning(): bool {}
	}

	class Issue_Archive {
		/** @param array<string, mixed> $facts */
		public static function cite( array $facts, \WP_Post $post ): string {}
	}

	class Kind_Facts {
		public static function can_show( \WP_Post $post ): bool {}

		/** @return array<string, mixed> */
		public static function get_for_archive_kind( int $post_id, string $kind ): array {}
	}

	class Meta_Fields {
		/** @return array{name:bool,locality:bool,region:bool,country:bool,street:bool,postal_code:bool,coordinates:bool,map:bool,url:bool,osm_id:bool,venue_id:bool} */
		public static function get_public_location_fields( int $post_id ): array {}
	}

	class Microformats {
		/** @return array<string, mixed>|null */
		public function get_kind_format( string $kind ): ?array {}
	}

	class Mood_Vocabulary {
		public static function display_label( string $authored, string $key = '' ): string {}

		/** @return array{key: string, label: string, code: string} */
		public static function family( string $family_key ): array {}

		public static function family_of( string $label, string $key = '' ): string {}

		/** @return list<array{key: string, label: string, variants: list<string>}> */
		public static function get_moods( ?string $spelling = null ): array {}

		public static function intensity_text( ?int $intensity ): string {}
	}

	class Plugin {
		public static function get_instance(): Plugin {}

		public function get_microformats(): ?Microformats {}
	}
}

namespace PKIW\Grouping {
	final class Archive_Group {
		public function key(): string {}

		public function raw(): string {}

		public function slug(): string {}
	}
}

namespace PKIW\Integrations {
	class WP_Recipe_Maker {
		/** @return array<string, mixed>|null */
		public static function get_post_recipe( int $post_id ): ?array {}
	}
}
