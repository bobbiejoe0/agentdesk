#!/usr/bin/env sh
# Deploy both sites as separate Cloudflare Pages projects (separate origins).
set -e
ROOT="$(cd "$(dirname "$0")/.." && pwd)"
(cd "$ROOT/sites/oakwood" && npx --yes wrangler@3 pages deploy public --project-name agentdesk-oakwood --branch main)
(cd "$ROOT/sites/lagos" && npx --yes wrangler@3 pages deploy public --project-name agentdesk-lagos --branch main)
