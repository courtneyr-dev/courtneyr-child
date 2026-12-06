<?php
/**
 * Must-use plugin for the Daymark Marks fixture: route the Mark kinds to the
 * Stream surface, as the site's routing plugin does through Post Kinds'
 * `pkiw_stream_kinds` filter, so the homepage Stream lane has Marks to list.
 *
 * @package CourtneyrChild
 */

add_filter(
	'pkiw_stream_kinds',
	static fn(): array => array( 'reply', 'repost', 'like', 'photo' )
);
