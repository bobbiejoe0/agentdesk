# AgentDesk

**Two open agentic websites that talk to each other.** A fictional Richmond dentist, *Oakwood Family Dental*, publishes its front desk as an open agent network: a receptionist, a booking desk and a follow-up desk. A second, separate website, *Lagos Concierge*, discovers that network by URL and, with the visitor's consent, runs Oakwood's agents in its own visitor's browser to book a check up during a Lagos to London trip.

Built for the Devpost **Open Agentic Web Challenge**, following the [Worldwide Agentic Web MVP spec](https://github.com/cognizant-ai-labs/agentic-web/blob/main/docs/worldwide_agentic_web_mvp_spec.md) (profile 0.3). Both sites pass the challenge's official conformance check.

| | Site A: Oakwood Family Dental | Site B: Lagos Concierge |
| --- | --- | --- |
| Live site | https://agentdesk-oakwood.pages.dev/ | https://agentdesk-lagos.pages.dev/ |
| Manifest | [agent-manifest.json](https://agentdesk-oakwood.pages.dev/agent-manifest.json) | [agent-manifest.json](https://agentdesk-lagos.pages.dev/agent-manifest.json) |
| Network (data only JSON) | [oakwood_dental.network.json](https://agentdesk-oakwood.pages.dev/oakwood_dental.network.json) | [lagos_concierge.network.json](https://agentdesk-lagos.pages.dev/lagos_concierge.network.json) |
| Network URL (for callers) | `https://agentdesk-oakwood.pages.dev/oakwood_dental` | `https://agentdesk-lagos.pages.dev/lagos_concierge` |
| Browser runtime | [runtime/index.js](https://agentdesk-oakwood.pages.dev/runtime/index.js) | [runtime/index.js](https://agentdesk-lagos.pages.dev/runtime/index.js) |
| Agents | `oakwood_receptionist` (front), `booking_desk`, `follow_up_desk` | `concierge` (front), `trip_planner`, plus Oakwood's network as a peer |
| Conformance check | [PASS](docs/conformance/check_site-oakwood.txt) | [PASS](docs/conformance/check_site-lagos.txt) |

![Architecture](docs/architecture.png)

## Try it in two minutes (no key needed)

1. Open **Oakwood Family Dental** and use the prompt chips in *Front desk AI*:
   - "What are your opening hours on Thursday, and how much is a check up?" The receptionist reads the page's own facts through a site action and answers.
   - "Find me a check up on Thursday morning and hold the first free time." The booking desk agent finds a real free slot and holds it; the booking widget on the page highlights it.
   - "Confirm it for Ada Lovelace, ada@example.com". The runtime stops and shows a confirmation dialog with the exact details before anything is booked.
   - "Draft the reminder and the review request for my booking." The follow-up agent writes both drafts into the page's outbox (nothing is sent).
2. Open **Lagos Concierge** and press "Book a dentist":
   - A consent card names Oakwood Family Dental, its host and the exact request. Nothing is fetched from Oakwood before you allow it.
   - The runtime reads Oakwood's `agent-manifest.json`, picks the network named exactly `oakwood_dental`, fetches and validates it, and runs Oakwood's receptionist in your tab.
   - Oakwood's own window opens for the booking: you type the patient details there, never in the concierge chat.
   - The concierge's trip planner agent adds the appointment to your trip plan, and the booking reference arrives as a "Private to you" note no model sees.
   - Open Oakwood's page in the same browser: the booking shows as "Confirmed via agentdesk-lagos.pages.dev".

**Demo mode vs live mode.** With no key, each site's default router is a deterministic scripted router (`/demo-llm/v1`, declared `"mock": true`), so every judge sees the same run at no cost. The agents, tools, consent, confirmation and peer loading are all real; only the model's text is scripted. Open **AI model settings** in the chat, paste your own key for Groq, OpenAI, OpenRouter, Mozilla Otari, Google AI Studio or any OpenAI compatible endpoint, and the same networks run on a real model. Your key stays in your browser and goes only to that provider, never to the partner site.

## Screenshots

| | |
| --- | --- |
| ![Oakwood hero](docs/screenshots/a-hero.png) | ![Lagos hero](docs/screenshots/b-hero.png) |
| Oakwood Family Dental | Lagos Concierge with the trip plan |
| ![Confirm dialog](docs/screenshots/a-confirm-dialog.png) | ![Consent card](docs/screenshots/b-consent.png) |
| Runtime asks before the irreversible booking | Consent before contacting another agent site |
| ![Oakwood window](docs/screenshots/b-oakwood-window.png) | ![Booked via Lagos](docs/screenshots/b-chat.png) |
| Oakwood's own booking window, opened from Lagos | Booked, added to the plan, private reference |
| ![Outbox](docs/screenshots/a-outbox.png) | ![Mobile](docs/screenshots/b-mobile-assistant.png) |
| Follow-up drafts for the practice team | Mobile |

## How it works

```
sites/
  oakwood/public/                 Site A (static, Cloudflare Pages project agentdesk-oakwood)
    agent-manifest.json           networks, llm_router (demo + BYOK), peer policy, actions
    oakwood_dental.hocon          source of truth (Neuro SAN HOCON subset)
    oakwood_dental.network.json   resolved data only network, built from the .hocon
    runtime/                      browser agent runtime (unchanged copy, Apache 2.0)
    site.js                       mounts the runtime, confirmation dialog for irreversible actions
    site-actions.js               page operations registered as website_* tools
    js/clinic-store.js            booking rules, used by the page, the agents and the bridge
    js/practice-page.js           the page and its booking widget (App.page)
    data/clinic.json              practice facts, services, prices, hours, rota (static JSON)
    bridge/                       action bridge for other agent sites: two reads + booking window
    links.json, .well-known/      link map and optional discovery metadata
  oakwood/functions/demo-llm/     scripted demo router (Pages Function)
  lagos/public/ ...               Site B, same layout: trip plan actions, partner tool
shared/demo-model.js              the scripted router's logic, shared by both sites
tests/test_e2e.py                 Python Playwright end to end suite
docs/                             architecture, conformance notes and reports, screenshots
```

- **Data, not code.** Each network is a JSON document conforming to the Neuro SAN agent network schema. Instructions are public by design.
- **Runs in the browser.** The runtime parses and validates the network, runs the front agent, delegates to the other agents, turns site actions into tools and enforces limits.
- **Grounded actions.** The agents can only act through actions the site registers: `get_practice_info`, `find_slots`, `hold_slot` (reversible), `release_hold`, `get_my_booking`, `confirm_booking` (irreversible, asks first), `draft_follow_ups`. The page's own buttons call the same functions, so chat and page always agree.
- **Agent to agent.** Lagos lists Oakwood's network URL as a tool and its origin in `allowed_peers`. Oakwood's bridge shares two reads with every site and one booking write with Lagos only; the write runs in Oakwood's own window on Oakwood's origin.
- **Privacy.** Partners receive only the short request on the consent card. Private context is denied by default; only `appointment_code` is allowed back, and only to the visitor.

Spec mapping, point by point: [docs/conformance.md](docs/conformance.md).

## Build, test, deploy

Requirements: Node.js 22, Python 3.10 with Playwright (`pip install playwright && playwright install chromium`).

```sh
git clone https://github.com/cognizant-ai-labs/agentic-web ../agentic-web
AGENTIC_WEB=../agentic-web sh tools/build.sh           # build network JSON + discovery files
AGENTIC_WEB=../agentic-web sh tools/build.sh --check   # verify they are up to date
sh tools/deploy.sh                                      # two Cloudflare Pages projects (wrangler 3)
python tests/test_e2e.py                                # end to end, against the live sites
node ../agentic-web/conformance/check_site.mjs https://agentdesk-oakwood.pages.dev/
node ../agentic-web/conformance/check_site.mjs https://agentdesk-lagos.pages.dev/
```

To run your own copy, change the two `pages.dev` origins in `sites/lagos/public/lagos_concierge.hocon`, `sites/lagos/public/agent-manifest.json`, `sites/lagos/public/js/trip-store.js` and `sites/oakwood/public/bridge/booking-window.js`, then rebuild.

## Credits and license

Made by Olarinre Blessing ([bobbiejoe0](https://github.com/bobbiejoe0)). MIT licensed, see [LICENSE](LICENSE). The browser runtime is the agentify-website skill's copy of nsDeploy (Apache 2.0); see [NOTICE.md](NOTICE.md). Both businesses are fictional.

## Contributors

- **bobbiejoe0**: author and maintainer
- **Claude Code (Anthropic)**: AI coding assistant used during development
