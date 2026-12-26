"""AgentDesk end to end tests (Python Playwright, headless Chromium).

Runs against the live Cloudflare Pages deployments in deterministic demo mode (no key):
  1. Public agent files: reachable with CORS for another origin.
  2. Site A demo Q&A: answers grounded in the page's own facts, and declines what it cannot do.
  3. Site A booking: hold on the page, confirm through the runtime's dialog, follow-up drafts.
  4. Site B books through Site A: consent first (nothing sent to A before it), A's network
     runs in B's tab, A's own window takes the patient details, B's plan updates, the
     booking reference comes back only as private context, and A's page shows the booking.
  5. Declining the consent card contacts nothing.
  6. House style and layout: no long dashes in visible text, no sideways scroll on mobile.

Usage:  python tests/test_e2e.py [--shots DIR]
"""
import json
import os
import sys
import time
import urllib.request

from playwright.sync_api import sync_playwright

A = os.environ.get("AGENTDESK_A", "https://agentdesk-oakwood.pages.dev/")
B = os.environ.get("AGENTDESK_B", "https://agentdesk-lagos.pages.dev/")
SHOTS = sys.argv[sys.argv.index("--shots") + 1] if "--shots" in sys.argv else os.path.join(os.path.dirname(__file__), "..", "docs", "screenshots")
os.makedirs(SHOTS, exist_ok=True)
RESULTS = []


def check(name, ok, detail=""):
    RESULTS.append((name, bool(ok), detail))
    print(("PASS " if ok else "FAIL ") + name + (f"  ({detail})" if detail else ""), flush=True)


def shot(page, name, full=False):
    page.screenshot(path=os.path.join(SHOTS, name), full_page=full)


def bot_texts(page):
    return page.eval_on_selector_all("#ns-msgs .ns-msg.bot", "els => els.map(e => e.innerText)")


def ask(page, prompt, timeout=60, on_tick=None, until=None):
    before = len(bot_texts(page))
    page.fill("#ns-input", prompt)
    page.click("#ns-send")
    start, last, stable = time.time(), None, 0
    while time.time() - start < timeout:
        if on_tick:
            on_tick()
        texts = bot_texts(page)
        cur = texts[-1] if len(texts) > before else None
        stable = stable + 1 if cur and cur == last else 0
        last = cur
        if cur and stable >= 5 and not page.locator(".ns-consent-actions button").count() and (until is None or until(cur)):
            return cur
        time.sleep(0.5)
    return last or ""


def boot(page, url):
    page.goto(url)
    page.wait_for_selector("#ns-input", timeout=45000)
    page.wait_for_function("document.querySelector('#mode-badge')?.dataset.mode === 'demo'", timeout=30000)


def test_public_files():
    for url in [A + "agent-manifest.json", A + "oakwood_dental.network.json", A + "links.json", A + ".well-known/nsdeploy.json",
                B + "agent-manifest.json", B + "lagos_concierge.network.json", B + "links.json"]:
        req = urllib.request.Request(url, headers={"Origin": "https://caller.example", "User-Agent": "Mozilla/5.0 AgentDesk-e2e"})
        with urllib.request.urlopen(req, timeout=30) as resp:
            body = json.loads(resp.read())
            check(f"public file {url.split('pages.dev/')[1]}", resp.status == 200 and resp.headers.get("Access-Control-Allow-Origin") == "*", f"keys: {', '.join(list(body)[:4])}")


def test_site_a(browser):
    ctx = browser.new_context(viewport={"width": 1360, "height": 900})
    page = ctx.new_page()
    errors = []
    page.on("pageerror", lambda e: errors.append(str(e)))
    boot(page, A)
    shot(page, "a-hero.png")
    check("A boots in demo mode", "demo mode" in page.inner_text("#assistant-status"))

    ans = ask(page, "What are your opening hours on Thursday, and how much is a check up?")
    check("A Q&A: Thursday hours and check up price from page facts", "8am to 8pm" in ans and "65 GBP" in ans, ans[:90])
    ans = ask(page, "Do you see nervous patients?")
    check("A Q&A: nervous patients answer", "nervous patient consultation" in ans.lower(), ans[:90])
    ans = ask(page, "Can I pay a deposit online?")
    check("A Q&A: declines what the practice cannot do", "cannot take online payment" in ans, ans[:90])

    ans = ask(page, "Find me a check up on Thursday morning and hold the first free time.")
    held = page.inner_text("#booking-card")
    check("A booking: booking desk holds a slot and the page shows it", "Holding" in ans and "Held for you" in held, ans[:100])
    page.locator("#assistant").scroll_into_view_if_needed()
    shot(page, "a-hold.png")

    dialog_seen = {}

    def confirm_dialog():
        dlg = page.locator("dialog.assistant-review")
        if dlg.count() and not dialog_seen:
            dialog_seen["text"] = dlg.inner_text()
            shot(page, "a-confirm-dialog.png")
            dlg.locator("button.assistant-confirm").click()

    ans = ask(page, "Confirm it for Ada Lovelace, ada@example.com", on_tick=confirm_dialog)
    check("A booking: runtime asks before the irreversible booking", "Book this appointment?" in dialog_seen.get("text", "") and "Ada Lovelace" in dialog_seen.get("text", ""))
    card = page.inner_text("#booking-card")
    check("A booking: confirmed with a reference, page updated", "Booked. Reference" in ans and "Confirmed" in card and "OD-" in card, ans[:80])

    ans = ask(page, "Draft the reminder and the review request for my booking.")
    outbox = page.inner_text("#outbox-list")
    check("A follow-up agent: reminder and review drafts in the outbox", "Reminder" in outbox and "Review request" in outbox and "not sent" in ans, ans[:70])
    page.locator("#assistant").scroll_into_view_if_needed()
    shot(page, "a-chat.png")
    page.locator("#outbox").scroll_into_view_if_needed()
    shot(page, "a-outbox.png")
    shot(page, "a-full.png", full=True)
    check("A no page errors", not errors, "; ".join(errors)[:200])
    ctx.close()


def test_site_b(browser):
    ctx = browser.new_context(viewport={"width": 1360, "height": 900})
    page = ctx.new_page()
    errors, a_requests, popups = [], [], []
    page.on("pageerror", lambda e: errors.append(str(e)))
    ctx.on("request", lambda r: a_requests.append(r.url) if "agentdesk-oakwood" in r.url else None)
    ctx.on("page", lambda p: popups.append(p))
    boot(page, B)
    shot(page, "b-hero.png")
    check("B boots in demo mode", "demo mode" in page.inner_text("#assistant-status"))

    state = {"consent": None, "sent_before_consent": None, "opened": False, "booked": False}

    def tick():
        cards = page.locator(".ns-consent-actions button")
        if cards.count() and state["consent"] is None:
            state["consent"] = page.locator(".ns-consent").last.inner_text()
            state["sent_before_consent"] = list(a_requests)
            page.locator("#ns-msgs .ns-consent").last.scroll_into_view_if_needed()
            shot(page, "b-consent.png")
            cards.filter(has_text="Allow").first.click()
        opener = page.locator("#ns-msgs button:has-text('Open Oakwood')")
        if state["consent"] and not state["opened"] and opener.count():
            opener.first.click()
            state["opened"] = True
        if popups and not state["booked"]:
            pop = popups[-1]
            pop.wait_for_selector("input[name=patient_name]", timeout=20000)
            shot(pop, "b-oakwood-window.png")
            pop.fill("input[name=patient_name]", "Tolu Adeyemi")
            pop.fill("input[name=email]", "tolu@example.com")
            pop.click("button[type=submit]")
            state["booked"] = True

    ans = ask(page, "Book me a dental check up on the first morning of my trip.", timeout=150, on_tick=tick, until=lambda t: t.startswith("Done") or t.startswith("Private to you") or "did not answer" in t or "replied" in t)
    ans = next((t for t in reversed(bot_texts(page)) if t.startswith("Done")), ans)
    check("B consent card names the partner and the request before contact", state["consent"] and "Oakwood Family Dental" in state["consent"] and "agentdesk-oakwood.pages.dev" in state["consent"])
    check("B nothing sent to Site A before consent", state["sent_before_consent"] == [], f"{len(state['sent_before_consent'] or [])} requests")
    fetched = [u for u in a_requests if u.endswith("agent-manifest.json") or u.endswith("oakwood_dental.network.json")]
    check("B discovered A via manifest and exact network URL after consent", len(fetched) >= 2, ", ".join(u.split("pages.dev")[1] for u in fetched))
    check("B booking finished in Oakwood's own window", state["booked"])
    plan = page.inner_text("#trip-items")
    check("B trip planner agent added the appointment to the plan", "Check up at Oakwood Family Dental" in plan)
    chat = page.inner_text("#ns-msgs")
    check("B reply confirms booking via A", ans.startswith("Done.") and "Oakwood Family Dental" in ans, ans[:100])
    check("B reference arrives only as private context", "Private to you" in chat and "OD-" in chat and "OD-" not in ans)
    page.locator("#assistant").scroll_into_view_if_needed()
    shot(page, "b-chat.png")
    page.click("#discover-form button[type=submit]")
    page.wait_for_selector(".disc-card", timeout=20000)
    page.locator("#discover").scroll_into_view_if_needed()
    shot(page, "b-discover.png")
    check("B discovery panel reads A's manifest", "oakwood_receptionist" in page.inner_text("#discover-out"))
    shot(page, "b-full.png", full=True)

    a_page = ctx.new_page()
    a_page.goto(A)
    a_page.wait_for_selector("#booking-card .booked", timeout=20000)
    card = a_page.inner_text("#booking-card")
    check("A's own page shows the booking made from B", "agentdesk-lagos.pages.dev" in card, card.replace("\n", " ")[:90])
    a_page.locator("#book").scroll_into_view_if_needed()
    shot(a_page, "a-booking-from-b.png")
    check("B no page errors", not errors, "; ".join(errors)[:200])
    ctx.close()


def test_decline(browser):
    ctx = browser.new_context()
    page = ctx.new_page()
    a_requests = []
    ctx.on("request", lambda r: a_requests.append(r.url) if "agentdesk-oakwood" in r.url else None)
    boot(page, B)

    def tick():
        buttons = page.locator(".ns-consent-actions button")
        if buttons.count():
            buttons.filter(has_text="Decline").first.click()

    ans = ask(page, "Book me a dental check up on the first morning of my trip.", timeout=60, on_tick=tick, until=lambda t: "did not answer" in t)
    check("Decline: no contact with Site A and an honest reply", not a_requests and "did not answer" in ans, ans[:90])
    ctx.close()


def test_style_and_mobile(browser):
    for name, url in (("a", A), ("b", B)):
        ctx = browser.new_context(viewport={"width": 390, "height": 844}, device_scale_factor=2, is_mobile=True, has_touch=True)
        page = ctx.new_page()
        boot(page, url)
        time.sleep(1)
        text = page.evaluate("document.body.innerText")
        check(f"{name.upper()} no em or en dashes in visible text", "—" not in text and "–" not in text)
        overflow = page.evaluate("document.documentElement.scrollWidth - window.innerWidth")
        check(f"{name.upper()} mobile: no sideways scroll", overflow <= 1, f"overflow {overflow}px")
        shot(page, f"{name}-mobile.png")
        page.locator("#assistant").scroll_into_view_if_needed()
        shot(page, f"{name}-mobile-assistant.png")
        ctx.close()


if __name__ == "__main__":
    test_public_files()
    with sync_playwright() as p:
        browser = p.chromium.launch()
        test_site_a(browser)
        test_site_b(browser)
        test_decline(browser)
        test_style_and_mobile(browser)
        browser.close()
    failed = [r for r in RESULTS if not r[1]]
    print(f"\n{len(RESULTS) - len(failed)} passed, {len(failed)} failed")
    sys.exit(1 if failed else 0)
