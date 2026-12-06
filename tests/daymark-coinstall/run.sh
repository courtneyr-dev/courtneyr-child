#!/usr/bin/env bash
# Daymark co-install matrix: one SQLite WordPress with Daymark 0.23.0 and
# every merged Daymark interoperability revision active together (RSS Chat
# Routing #31 with its RSS Chat parent, Post Formats for Block Themes #113,
# Post Kinds for IndieWeb #641, Link Extension for XFN #81, Outpost #385 and
# #386, Social Webmention Importer #25 and #26, courtneyr-child #439), plus
# Webmention 5.12.0 and Ollie. Activates each plugin, makes one front-end,
# one REST and one wp-cron request, then runs tests/daymark-coinstall/check.php,
# which takes Marks through every plugin and prints one line per acceptance
# item. tests/daymark-coinstall/guard.php refuses every outbound request.
#
# Env (all required): CO_WORK (an empty work folder), CO_WP (unzipped
# WordPress core), CO_SQLITE_ZIP, CO_OLLIE_ZIP, CO_WEBMENTION_ZIP,
# CO_INDIEAUTH_ZIP and CO_MICROPUB_ZIP (Outpost requires both), CO_STACK
# (a folder holding one checkout per slug below), CO_FIXTURES (fixture.png,
# fixture.mp4), MF2_AUTOLOAD, WP_CLI_PHAR. Optional: CO_PORT (8978).
set -euo pipefail

port="${CO_PORT:-8978}"
url="http://127.0.0.1:$port"
site="$CO_WORK/site"
out="$CO_WORK/out"
here="$(cd "$(dirname "$0")" && pwd)"
export CO_HTTP_LOG="$CO_WORK/http.log"
export CO_DEBUG_LOG="$CO_WORK/debug.log"
export CO_OUT_DIR="$out"
export CO_URL="$url"
# tests/daymark/router.php reads the site root from CR_DM_SITE.
export CR_DM_SITE="$site"

plugins=(daymark post-kinds-for-indieweb post-formats-for-block-themes wordpress-rss-chat rss-chat-routing link-extension-for-xfn outpost social-webmention-importer)

mkdir -p "$out"
: > "$CO_HTTP_LOG"
: > "$CO_DEBUG_LOG"
cp -R "$CO_WP" "$site"
unzip -q "$CO_SQLITE_ZIP" -d "$site/wp-content/plugins"
cp "$site/wp-content/plugins/sqlite-database-integration/db.copy" "$site/wp-content/db.php"
unzip -q "$CO_OLLIE_ZIP" -d "$site/wp-content/themes"
unzip -q "$CO_WEBMENTION_ZIP" -d "$site/wp-content/plugins"
unzip -q "$CO_INDIEAUTH_ZIP" -d "$site/wp-content/plugins"
unzip -q "$CO_MICROPUB_ZIP" -d "$site/wp-content/plugins"
ln -s "$CO_STACK/courtneyr-child" "$site/wp-content/themes/courtneyr-child"
for slug in "${plugins[@]}"; do
  ln -s "$CO_STACK/$slug" "$site/wp-content/plugins/$slug"
done
mkdir -p "$site/wp-content/mu-plugins"
cp "$here/guard.php" "$site/wp-content/mu-plugins/cr-co-guard.php"
# PLANTED FAULT, red run only: drop RSS Chat Routing's daymark_published
# handler, the contract filter that stores a Mark's Send or Hold.
cat > "$site/wp-content/mu-plugins/cr-co-planted-fault.php" <<'PHP'
<?php
add_action( 'plugins_loaded', static function () {
	remove_action( 'daymark_published', array( 'RSS_Chat_Routing\Daymark', 'classified' ), 10 );
}, 99 );
PHP

# Daymark 0.23.0's QR code never finishes under OPcache's function JIT on
# PHP 8.5 (see tests/daymark/run.sh). Every PHP error goes to one log, and
# none to the output.
php_flags=(-d opcache.jit=disable -d display_errors=0 -d log_errors=On -d "error_log=$CO_DEBUG_LOG" -d error_reporting=-1)
wp() { php "${php_flags[@]}" "$WP_CLI_PHAR" --path="$site" --url="$url" "$@"; }

wp config create --dbname=wp --dbuser=wp --dbpass=wp --skip-check --quiet
wp config set DISABLE_WP_CRON true --raw --quiet
wp config set AUTOMATIC_UPDATER_DISABLED true --raw --quiet
wp config set WP_DEBUG true --raw --quiet
wp config set WP_DEBUG_DISPLAY false --raw --quiet
wp config set WP_DEBUG_LOG "$CO_DEBUG_LOG" --quiet
wp core install --url="$url" --title='Daymark co-install' --admin_user=admin --admin_email=admin@example.invalid --admin_password="$(openssl rand -hex 16)" --skip-email --quiet
# Core's install probes pretty permalinks with a request to itself; the
# matrix counts only what the theme and plugins do from here on.
: > "$CO_HTTP_LOG"
: > "$CO_DEBUG_LOG"
wp rewrite structure '/%year%/%monthnum%/%postname%/' --quiet
wp theme activate courtneyr-child --quiet
# One plugin per command, so an activation error names its plugin. check.php
# fails on any plugin left inactive.
for slug in webmention indieauth micropub "${plugins[@]}"; do
  echo "activate $slug" >> "$out/activation.txt"
  wp plugin activate "$slug" >> "$out/activation.txt" 2>&1 || echo "exit $? from activate $slug" >> "$out/activation.txt"
done
wp rewrite flush --quiet

php "${php_flags[@]}" -S "127.0.0.1:$port" "$here/../daymark/router.php" > "$CO_WORK/server.log" 2>&1 &
server=$!
trap 'kill "$server" 2>/dev/null || true' EXIT
for _ in $(seq 1 50); do
  if curl -fsS -o /dev/null "$url/wp-login.php"; then break; fi
  sleep 0.2
done

# One front-end, one REST and one wp-cron request, each status recorded.
{
  printf 'front-end\t%s\n' "$(curl -sS -o "$out/request-front.html" -w '%{http_code}' "$url/")"
  printf 'rest\t%s\n' "$(curl -sS -o "$out/request-rest.json" -w '%{http_code}' "$url/wp-json/wp/v2/posts")"
  printf 'wp-cron\t%s\n' "$(curl -sS -o "$out/request-cron.txt" -w '%{http_code}' "$url/wp-cron.php?doing_wp_cron=$(date +%s)")"
} > "$out/requests.tsv"
# wp-cron.php answers before it finishes; give it a moment to log.
sleep 2
cp "$CO_DEBUG_LOG" "$out/debug-activation.log"

status=0
CO_PLUGINS="${plugins[*]}" wp eval-file "$here/check.php" || status=1
cp "$CO_DEBUG_LOG" "$out/debug.log"
cp "$CO_HTTP_LOG" "$out/http.log"
exit "$status"
