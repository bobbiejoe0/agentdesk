// Lagos Concierge page: the trip plan timeline and the agent site discovery panel.
// The page and the agents' website_* actions call the same methods on App.page.
import { TripStore, PARTNERS, Dates } from "./trip-store.js";

const $ = (selector) => document.querySelector(selector);

function el(tag, attrs = {}, ...children) {
  const node = document.createElement(tag);
  for (const [key, value] of Object.entries(attrs)) {
    if (value === undefined || value === null || value === false) continue;
    if (key === "class") node.className = value;
    else if (key === "text") node.textContent = value;
    else if (key.startsWith("on")) node.addEventListener(key.slice(2), value);
    else node.setAttribute(key, value === true ? "" : value);
  }
  for (const child of children.flat()) {
    if (child === null || child === undefined || child === false) continue;
    node.append(child instanceof Node ? child : document.createTextNode(String(child)));
  }
  return node;
}

export class ConciergePage {
  constructor() {
    this.store = new TripStore();
    this.flash = null;
  }

  getTripPlan() {
    return this.store.state();
  }

  addToPlan(args) {
    const result = this.store.addItem(args);
    if (result.ok) this.flash = result.item.id;
    this.render();
    return result;
  }

  removeFromPlan(args) {
    const result = this.store.removeItem(args);
    this.render();
    return result;
  }

  mount() {
    this.render();
    window.addEventListener("trip:change", () => this.render());
    $("#plan-reset")?.addEventListener("click", () => this.store.reset());
    $("#discover-form")?.addEventListener("submit", (event) => {
      event.preventDefault();
      this.discover($("#discover-url").value);
    });
    const partners = $("#partner-list");
    if (partners) {
      partners.replaceChildren(...PARTNERS.map((p) => el("li", {},
        el("b", { text: p.name }),
        el("span", { text: p.offers }),
        el("code", { text: p.network_url }))));
    }
  }

  render() {
    const state = this.store.state();
    const head = $("#trip-head");
    if (head) {
      head.replaceChildren(
        el("span", { class: "eyebrow", text: "Your trip plan" }),
        el("h3", { text: state.trip.title }),
        el("p", { text: `${state.trip.dates}. Staying at ${state.trip.stay}.` }));
    }
    const list = $("#trip-items");
    if (!list) return;
    list.replaceChildren(...state.items.map((i) => el("li", { class: `${i.removable ? "added" : ""}${this.flash && i.id === this.flash ? " flash" : ""}`, id: i.id },
      el("time", { datetime: `${i.date}T${i.time}` }, el("b", { text: Dates.short(i.date) }), el("small", { text: Dates.clock(i.time) })),
      el("div", {},
        el("h4", { text: i.title }),
        i.where ? el("p", { text: i.where }) : null,
        i.note ? el("p", { class: "note", text: i.note }) : null,
        i.removable ? el("span", { class: "tag", text: "Added by your concierge" }) : null))));
    this.flash = null;
  }

  /**
   * Discover an agent site the way the spec says a caller does: read the static
   * agent-manifest.json at the site base, then each network definition it names.
   * This runs only when the visitor presses Discover, and sends no cookies.
   */
  async discover(rawUrl) {
    const out = $("#discover-out");
    out.replaceChildren(el("p", { class: "muted", text: "Reading the public agent files..." }));
    let base;
    try {
      const url = new URL(rawUrl.trim());
      if (url.protocol !== "https:") throw new Error("Agent sites must use https.");
      base = url.href.endsWith("/") ? url.href : `${url.href.replace(/\/[^/]*$/, "")}/`;
    } catch (error) {
      out.replaceChildren(el("p", { class: "error", text: `Not a usable https address: ${error.message}` }));
      return;
    }
    try {
      const manifestUrl = new URL("agent-manifest.json", base).href;
      const response = await fetch(manifestUrl, { credentials: "omit", cache: "no-store" });
      if (!response.ok) throw new Error(`agent-manifest.json answered ${response.status}`);
      const manifest = await response.json();
      const cards = [];
      for (const network of manifest.networks || []) {
        const networkUrl = new URL(network.hocon, base).href;
        let agents = [];
        try {
          const def = await fetch(networkUrl, { credentials: "omit", cache: "no-store" }).then((r) => r.json());
          agents = (def.tools || []).filter((t) => t.instructions).map((t) => t.name);
        } catch {
          agents = ["(network file not readable)"];
        }
        cards.push(el("article", { class: "disc-card" },
          el("header", {}, el("b", { text: manifest.brand || network.name }), el("span", { class: "pill", text: "MVP manifest found" })),
          el("p", { text: network.description || "" }),
          el("dl", {},
            el("dt", { text: "Network URL" }), el("dd", {}, el("code", { text: `${base}${network.name}` })),
            el("dt", { text: "Front agent" }), el("dd", { text: network.front_man }),
            el("dt", { text: "Agents" }), el("dd", { text: agents.join(", ") }),
            el("dt", { text: "Actions offered" }), el("dd", { text: (manifest.actions?.agentTools || []).join(", ") || "none" }),
            el("dt", { text: "Files" }), el("dd", {}, el("a", { href: manifestUrl, target: "_blank", rel: "noopener", text: "agent-manifest.json" }), " ", el("a", { href: networkUrl, target: "_blank", rel: "noopener", text: "network JSON" }))),
          el("p", { class: "muted", text: PARTNERS.some((p) => p.network_url === `${base}${network.name}`) ? "Already a partner: this site's agent network lists it, and its origin is in allowed_peers." : "Not a partner yet. Adding one means listing its network URL and origin in this site's published files." })));
      }
      out.replaceChildren(...(cards.length ? cards : [el("p", { class: "error", text: "The manifest lists no networks." })]));
    } catch (error) {
      out.replaceChildren(el("p", { class: "error", text: `Could not read that site's agent files: ${error.message}. The site may be down, may not be an agent site, or may not send a CORS header.` }));
    }
  }
}

export class App {
  static page = new ConciergePage();
}

if (typeof document !== "undefined") {
  if (document.readyState === "loading") document.addEventListener("DOMContentLoaded", () => App.page.mount());
  else App.page.mount();
}
