#!/usr/bin/env sh
# Build and check both AgentDesk sites with the agentify-website skill's build script.
# AGENTIC_WEB points to a clone of https://github.com/cognizant-ai-labs/agentic-web
set -e
: "${AGENTIC_WEB:?Set AGENTIC_WEB to your clone of cognizant-ai-labs/agentic-web}"
ROOT="$(cd "$(dirname "$0")/.." && pwd)"
SK="$AGENTIC_WEB/skills/agentify-website"
cp "$ROOT/shared/page-extras.js" "$ROOT/sites/oakwood/public/js/page-extras.js"
cp "$ROOT/shared/page-extras.js" "$ROOT/sites/lagos/public/js/page-extras.js"
python "$ROOT/tools/build-lagos-css.py"
(cd "$ROOT/sites/oakwood/public" && node "$SK/scripts/build_network.mjs" oakwood_dental.hocon --manifest agent-manifest.json "$@")
(cd "$ROOT/sites/lagos/public" && node "$SK/scripts/build_network.mjs" lagos_concierge.hocon --manifest agent-manifest.json "$@")
