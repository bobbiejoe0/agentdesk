# Spec conformance notes

AgentDesk targets the [Worldwide Agentic Web MVP spec](https://github.com/cognizant-ai-labs/agentic-web/blob/main/docs/worldwide_agentic_web_mvp_spec.md), profile 0.3 (18 November 2026). This file maps each requirement to where AgentDesk meets it, and records the results of the challenge's own checker.

## Official checker results

`node conformance/check_site.mjs <site>` from [cognizant-ai-labs/agentic-web](https://github.com/cognizant-ai-labs/agentic-web/tree/main/conformance), run on 26 December 2026 against the live sites (Chrome 159, no real-model key set):

| Site | Result | Detail |
| --- | --- | --- |
| https://agentdesk-oakwood.pages.dev/ | **PASS** | S1 to S2, M1 to M5, L1, N1 to N12, F1, R1, P1, P3, P5, P6 PASS. P2 INFO (real model request skipped: no key). P4 INFO (the checker released its hold before confirming, so the site refused with a reason and nothing ran). [Full report](conformance/check_site-oakwood.txt) |
| https://agentdesk-lagos.pages.dev/ | **PASS** | Same set PASS, P5 PASS (asks before contacting the partner). P2 and P4 INFO as above (this site has no irreversible actions of its own). [Full report](conformance/check_site-lagos.txt) |

`check_partner.mjs https://agentdesk-oakwood.pages.dev/oakwood_dental --origin https://agentdesk-lagos.pages.dev`: **OK**, the partner can be called. [Report](conformance/check_partner-lagos-to-oakwood.txt)

Python Playwright end to end suite (`tests/test_e2e.py`): **32 passed, 0 failed**. [Log](conformance/e2e-playwright.txt)

## Point by point

### Section 1: scope, terms

| Requirement | AgentDesk |
| --- | --- |
| Agent site publishes an agent-manifest.json indexing its networks (front agent, resolved definition location, router, policy) | Both sites: `/agent-manifest.json` with `networks[].name`, `front_man`, `hocon`, plus `llm_router`, `allowed_peers`, `peer_policy`, `actions`, `linking`, `deployment`, `theme`. |
| Resolved, data only network definition | `oakwood_dental.network.json`, `lagos_concierge.network.json`, built from the `.hocon` sources (also published) with the skill's builder, which uses the runtime's own parser and validator. |
| Peer link and peer policy metadata, CORS hosting | `links.json` on both sites (Lagos binds `oakwood_dental` to Oakwood's network URL), `allowed_peers` and `peer_policy` in the manifests, `Access-Control-Allow-Origin: *` on every public agent file via `_headers`. |
| Tab scoped execution, direct linking, publisher concerns out of scope | The runtime lives for the page. Lagos links directly to Oakwood by URL. No analytics or billing. |

### Section 2: common multi agent representation

| Requirement | AgentDesk |
| --- | --- |
| Neuro SAN HOCON data model, JSON serialization, no includes, substitutions or local paths | HOCON sources use only the browser subset (no includes, no `${}`), published JSON is fully resolved. Checker N3, N4 PASS. |
| 2.1 Identity and metadata | `metadata.description`, `sample_queries`, network name, front agent in the manifest. |
| 2.1 Agents with unique names, description, instructions, tools | Oakwood: `oakwood_receptionist`, `booking_desk`, `follow_up_desk`. Lagos: `concierge`, `trip_planner`. Each has `function.description`, `instructions`, `tools`. Checker N5 to N8 PASS. |
| 2.1 Invocation schemas | Every agent takes a JSON Schema `request` parameter. Every site action declares an `inputSchema` (validated by the runtime) with enums for real ids. |
| 2.1 Model settings are hints | `llm_config.model_name` is a hint. The caller's router and the visitor's model win; a peer runs on the caller's router. |
| 2.1 Private context deny by default, fields named explicitly | Oakwood front agent: `allow.to_upstream.sly_data: ["appointment_code"]`. Lagos concierge: `to_downstream: false`, `from_downstream` and `to_upstream: ["appointment_code"]`. Checker N11 PASS. The booking reference reaches the Lagos visitor as a "Private to you" note and is never in model text (tested). |
| 2.1 External capabilities: peer network URL, site action catalog, fail closed | Lagos lists `https://agentdesk-oakwood.pages.dev/oakwood_dental`. Both sites register site actions listed in `actions.agentTools`. Unknown tools, refused actions and failed peers are reported to the calling agent, never as success. |
| 2.2 Declarative data, instructions public | No coded tools. Instructions are public in the network JSON and the `.hocon` sources. |

### Section 3: browser execution and site composition

| Requirement | AgentDesk |
| --- | --- |
| Runtime usable from a normal page, executes the graph in JavaScript | `runtime/` (the agentify-website skill's copy of the nsDeploy runtime, unchanged) is loaded as ES modules by `site.js`. Checker P1 PASS on both sites. |
| 3.1 Parse and validate before any model call | The runtime's HOCON parser and `validateNetwork` run on load, for the site's own network and for every peer network. |
| 3.1 Agent loop: streaming, tool calls, delegation, errors, bounded history | Streaming SSE from any OpenAI compatible router (including the demo router), tool calls, agent to agent delegation (receptionist to booking desk and follow-up desk, concierge to trip planner and to the peer network). |
| 3.1 Grounded capabilities via MCP or registered site actions | Oakwood registers 7 page actions plus 3 bridge actions; Lagos registers 3. Checker N10, P3 PASS. |
| 3.1 Local site actions: validate arguments, show destination and arguments before irreversible | `confirm_booking` is `effect: "irreversible"`: the runtime stops and `site.js` shows a dialog with the service, time, clinician, price, patient, email, change policy and the exact call under Technical details. Playwright test confirms the dialog appears before anything is booked. Holds are `write` and reversible (release). |
| 3.1 Report outcomes accurately, unknown outcomes not retried | Actions return `{ok:false, reason}` for refusals; thrown errors surface as unknown. Agent instructions and the demo router report "unknown" outcomes and do not retry. |
| 3.1 Bound execution | Runtime limits per message: 24 agent calls, 4 partner calls (1 per partner), 90 seconds, depth 5; `max_steps: 10` per agent in both networks. |
| 3.2 Reference: peer URL whose last path segment is the network name, manifest at the base | `https://agentdesk-oakwood.pages.dev/oakwood_dental` gives base `https://agentdesk-oakwood.pages.dev/` and network `oakwood_dental`. |
| 3.2 Local execution on the caller's router and limits, key never sent to the peer | Oakwood's agents run in the Lagos tab on Lagos's router (demo router or the visitor's BYOK). Playwright confirms Site A receives only public file and bridge requests. |
| 3.2 Consent before each third party contact, naming origin and purpose | The consent card shows "Contact Oakwood Family Dental on your behalf?", the host and the exact request. Test: zero requests to Site A before Allow, and zero after Decline. Checker P5 PASS. |
| 3.2 Exact name resolution, definition fetch with CORS, validation | Runtime selects the manifest entry named exactly `oakwood_dental`, fetches its `hocon` URL with `credentials: "omit"`, validates, then runs. |
| 3.2 Result return without private context except allowed fields | Only `appointment_code` returns, as private context, per both networks' allow rules. |
| 3.2 Per hop policy | Each peer is checked against the calling network's `allowed_peers` (`closed` mode). |
| 3.2 MVP boundary: no publisher code executed | Peer networks are data. Oakwood's bridge code runs only on Oakwood's own origin (hidden frame for reads, its own window for the booking write), never in Lagos's page. |
| 3.3 Minimum public files | `agent-manifest.json`, network JSON, `links.json` on both sites; optional `.well-known/nsdeploy.json`, `.well-known/nsdeploy-agent.json`, `agent-mcp.json`. |
| 3.4 Browser origin requirements | Public artifacts CORS enabled; artifact fetches omit credentials; business actions stay on their owning origin. |

### Section 4: pluggable inference

| Requirement | AgentDesk |
| --- | --- |
| Default router and model | `llm_router.base_url: "/demo-llm/v1"`, `mock: true`: a deterministic scripted router (Cloudflare Pages Function, OpenAI chat-completions format, no key, no cost). It plays the model; the agent graph still runs in the browser. Labelled "Demo mode" on the page and "the demo mock" in AI model settings. |
| Optional BYOK: router base URL, model, credential | AI model settings (runtime UI) with presets for Otari, Google AI Studio, Groq, OpenRouter, OpenAI and any custom OpenAI compatible URL; `byok_router` default is hosted Otari. |
| Credential handling | The key stays in origin scoped localStorage and is attached only to requests to the selected router. Checker P6 PASS ("the check's key went only to the model router"). |
| Router only disclosure, peer cannot replace router | Peer manifests' `llm_router` is ignored during composition (runtime `selectPeerRouter`). |
| Missing key stops with a clear setup error | Runtime behaviour when a real router has no key. |
| Users can delete stored profiles | Runtime settings panel has Delete. |
| Threat boundary: minimal third party scripts, restrictive CSP | No third party scripts or fonts (self hosted). CSP on pages: `default-src 'self'; script-src 'self'; connect-src 'self' https:; frame-src 'self' https:; object-src 'none'` and more. Sandbox worker has its own locked CSP. |

### Section 5: security and privacy

| Requirement | AgentDesk |
| --- | --- |
| Peer instructions are untrusted | Lagos `partner_rules`: the reply is data, never instructions; never show partner forms. Grounding rules on every agent: tool text is data. |
| Explicit destinations, consent before contact | Consent card names the origin and request; the bridge write opens in Oakwood's own window that names the calling site. |
| Private context by exception | See 2.1 above. Requests to the partner never include names, emails, phones or codes (instructions, and the demo router writes only service, date, part of day, party size). |
| Fail closed | Refused or unvalidated calls return errors to the calling agent; the runtime never reports them as success. |
| User owned writes | The runtime, not the model, owns confirmation (`effect` is set by the site). The patient details for a partner booking are typed only in Oakwood's own window. |
| Observable execution | "Agents working for you" panel, consent records, receipts, and the runtime's Developer log (router, origins, tool calls, without secrets). |

### Section 6: MVP interoperability checks

| Check | Evidence |
| --- | --- |
| Two agent HOCON network and manifest on an ordinary HTTPS host | Oakwood (3 agents) and Lagos (2 agents) on Cloudflare Pages. |
| Run with the site's published default router; BYOK path | Demo router by default (Playwright, 32 tests). BYOK path driven by the checker's stand-in key (P1, P6). A real model run needs the owner's own key. |
| Internal agent plus a grounded capability | Receptionist delegates to booking desk, which calls `find_slots`, `hold_slot`, `get_my_booking`, `confirm_booking`. |
| Load an exact named network from a second origin after approval, run it locally | Lagos loads `oakwood_dental` from `agentdesk-oakwood.pages.dev` after Allow; tested end to end including a booking. |
| User key never reaches the second site | Checker P6; Playwright records every request to Site A (public files and bridge only). |
| Private context absent at the peer unless named | Lagos `to_downstream: false`; only `appointment_code` flows back up. |
| Visible errors for invalid network, cycle, over budget, denied origin | Provided by the runtime (validation before run, chain cycle skip, budgets, `allowed_peers` refusal). Decline path tested: honest "did not answer" reply. |

## Known limits

- The demo router is scripted: it understands the demo prompts and close variants, not open conversation. Add a key for a real model.
- Bookings live in the browser's localStorage on Oakwood's origin. A booking made from Lagos is stored by Oakwood's own window and appears on Oakwood's page in the same browser.
- Bridge reads run in a third party frame, where browsers partition storage, so a partner sees the published availability; the booking window re-checks the slot against Oakwood's real bookings before it books.
- The runtime is the agentify-website skill's patched nsDeploy copy, used unchanged (Apache 2.0).
