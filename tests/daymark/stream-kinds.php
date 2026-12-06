<?php
/**
 * Must-use plugin for the Daymark Marks fixture: route the Mark kinds to the
 * Stream surface, as the site's routing plugin does through Post Kinds'
 * `pkiw_stream_kinds` filter, so the homepage Stream lane has Marks to list.
 * The Check In Mark goes there too; on the main surface it would join the
 * ordinary post's "More from the blog" list, where Daymark wraps its title
 * in a second p-name and the Daymark-inactive comparison reads the change.
 *
 * @package CourtneyrChild
 */

add_filter(
	'pkiw_stream_kinds',
	static fn(): array => array( 'reply', 'repost', 'like', 'photo', 'checkin' )
);
