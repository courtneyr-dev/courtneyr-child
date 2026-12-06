#!/usr/bin/env bash
# Build a SQLite WordPress with the theme, Daymark, Post Kinds for IndieWeb and
# Post Formats for Block Themes, seed real Daymark Marks, serve it with
# `php -S`, and run tests/daymark/check.php with Daymark active, then again
# with Daymark deactivated, then with Daymark and Outpost active (its receipt
# renderer choice). Every outbound HTTP request is refused and logged by
# tests/daymark/http-guard.php. Exits nonzero when a check fails.
#
# Env (all required): CR_DM_WORK (an empty work folder), CR_DM_WP (unzipped
# WordPress core), CR_DM_SQLITE_ZIP, CR_DM_OLLIE_ZIP, CR_DM_INDIEAUTH_ZIP and
# CR_DM_MICROPUB_ZIP (Outpost requires both), CR_DM_THEME, CR_DM_DAYMARK,
# CR_DM_PKIW, CR_DM_PFBT, CR_DM_OUTPOST (checkouts), CR_DM_FIXTURES
# (fixture.png, fixture.mp4), MF2_AUTOLOAD, WP_CLI (the wp-cli command).
# Optional: CR_DM_PORT (8977).
set -euo pipefail

port="${CR_DM_PORT:-8977}"
url="http://127.0.0.1:$port"
site="$CR_DM_WORK/site"
out="$CR_DM_WORK/out"
here="$(cd "$(dirname "$0")" && pwd)"
export CR_DM_HTTP_LOG="$CR_DM_WORK/http.log"
export CR_DM_SITE="$site"
export CR_DM_FIXTURE_JSON="$out/fixtures.json"
export CR_DM_OUT_DIR="$out"

mkdir -p "$out"
: > "$CR_DM_HTTP_LOG"
cp -R "$CR_DM_WP" "$site"
unzip -q "$CR_DM_SQLITE_ZIP" -d "$site/wp-content/plugins"
cp "$site/wp-content/plugins/sqlite-database-integration/db.copy" "$site/wp-content/db.php"
unzip -q "$CR_DM_OLLIE_ZIP" -d "$site/wp-content/themes"
unzip -q "$CR_DM_INDIEAUTH_ZIP" -d "$site/wp-content/plugins"
unzip -q "$CR_DM_MICROPUB_ZIP" -d "$site/wp-content/plugins"
ln -s "$CR_DM_THEME" "$site/wp-content/themes/courtneyr-child"
ln -s "$CR_DM_DAYMARK" "$site/wp-content/plugins/daymark"
ln -s "$CR_DM_PKIW" "$site/wp-content/plugins/post-kinds-for-indieweb"
ln -s "$CR_DM_PFBT" "$site/wp-content/plugins/post-formats-for-block-themes"
ln -s "$CR_DM_OUTPOST" "$site/wp-content/plugins/outpost"
mkdir -p "$site/wp-content/mu-plugins"
cp "$here/http-guard.php" "$site/wp-content/mu-plugins/cr-dm-http-guard.php"
cp "$here/stream-kinds.php" "$site/wp-content/mu-plugins/cr-dm-stream-kinds.php"

wp() { $WP_CLI --path="$site" --url="$url" "$@"; }
wp config create --dbname=wp --dbuser=wp --dbpass=wp --skip-check --quiet
wp config set DISABLE_WP_CRON true --raw --quiet
wp config set AUTOMATIC_UPDATER_DISABLED true --raw --quiet
wp core install --url="$url" --title='Daymark Marks' --admin_user=admin --admin_email=admin@example.invalid --admin_password="$(openssl rand -hex 16)" --skip-email --quiet
# Core's install probes pretty permalinks with a request to itself; the
# checks count only what the theme and plugins try from here on.
: > "$CR_DM_HTTP_LOG"
wp rewrite structure '/%year%/%monthnum%/%postname%/' --quiet
wp theme activate courtneyr-child --quiet
wp plugin activate post-kinds-for-indieweb post-formats-for-block-themes daymark --quiet
wp rewrite flush --quiet
CR_DM_OUT="$CR_DM_FIXTURE_JSON" wp eval-file "$here/seed.php"

# Daymark 0.23.0's QR code (admin screens, includes/class-qr-code.php
# draw_finder()) never finishes under OPcache's function JIT on PHP 8.5.13 and
# 8.6.0; setup-php turns the JIT on (runs 47604862397, 47605172971). The
# server runs without it.
php -d opcache.jit=disable -S "127.0.0.1:$port" "$here/router.php" > "$CR_DM_WORK/server.log" 2>&1 &
server=$!
trap 'kill "$server" 2>/dev/null || true' EXIT
for _ in $(seq 1 50); do
  if curl -fsS -o /dev/null "$url/wp-login.php"; then break; fi
  sleep 0.2
done

status=0
CR_DM_PHASE=active wp eval-file "$here/check.php" || status=1
if [ "${CR_DM_BROWSER:-0}" = 1 ]; then
  # Chromium on GitHub runners only. The Daymark presentation runs first: the
  # theme run compares its whole-page axe results with it.
  cookies=$(wp eval 'echo wp_json_encode( array( LOGGED_IN_COOKIE => wp_generate_auth_cookie( 1, time() + HOUR_IN_SECONDS, "logged_in" ) ) );')
  wp option patch update pkiw_daymark_marks semantics post-kinds --quiet
  for presentation in daymark theme; do
    wp option update courtneyr_child_daymark_marks "{\"presentation\":\"$presentation\",\"stream\":\"include\"}" --format=json --quiet
    CR_DM_PRESENTATION="$presentation" CR_DM_ADMIN_COOKIES="$cookies" node "$here/browser.mjs" || status=1
  done
fi
# The inactive phase checks that a stored "exclude" does nothing without Daymark.
wp option update courtneyr_child_daymark_marks '{"presentation":"theme","stream":"exclude"}' --format=json --quiet
wp plugin deactivate daymark --quiet
CR_DM_PHASE=inactive wp eval-file "$here/check.php" || status=1
# Outpost last, so the Marks this phase creates join no list the earlier
# phases compared.
wp plugin activate daymark indieauth micropub outpost --quiet
wp rewrite flush --quiet
CR_DM_PHASE=outpost wp eval-file "$here/check.php" || status=1
exit "$status"
