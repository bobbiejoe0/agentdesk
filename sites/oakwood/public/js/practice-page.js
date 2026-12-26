// Oakwood Family Dental page: renders the practice data and the online booking widget.
// The page's own buttons and the agents' website_* actions call the same methods on
// App.page, so a booking made in chat shows up in the widget at once, and the other way
// round. Business rules live in clinic-store.js.
import { CLINIC, ClinicStore, Dates } from "./clinic-store.js";

const $ = (selector, root = document) => root.querySelector(selector);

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

/** The page object. One instance, App.page, shared by the page, site.js and the actions. */
export class PracticePage {
  constructor() {
    this.store = new ClinicStore();
    this.view = { service: "checkup", date: null, part: "any" };
    this.flashId = null;
  }

  // ---- operations shared by the page and the agents ------------------------------

  getPracticeInfo() {
    return this.store.practiceInfo();
  }

  findSlots(args) {
    const result = this.store.findSlots(args);
    if (result.ok && args.service) {
      // Show the same search in the widget, so the visitor sees what the agent sees.
      this.view.service = args.service;
      this.view.part = args.part_of_day || "any";
      this.view.date = result.slots[0]?.date || this.view.date;
      this.render();
    }
    return result;
  }

  holdSlot(args) {
    const result = this.store.holdSlot(args);
    if (result.ok) {
      this.view.service = args.service;
      this.view.date = result.appointment.date;
      this.flashId = "booking-card";
    }
    this.render();
    return result;
  }

  releaseHold() {
    const result = this.store.releaseHold();
    this.render();
    return result;
  }

  checkConfirm(args) {
    return this.store.checkConfirm(args);
  }

  confirmBooking(args, source = "page") {
    const result = this.store.confirmBooking(args, source);
    if (result.ok) this.flashId = "booking-card";
    this.render();
    return result;
  }

  getMyBooking() {
    return this.store.myBookings();
  }

  draftFollowUps(args) {
    const result = this.store.draftFollowUps(args);
    if (result.ok) this.flashId = "outbox";
    this.render();
    return result;
  }

  // ---- rendering -----------------------------------------------------------------

  mount() {
    this.renderStatic();
    this.render();
    window.addEventListener("clinic:change", () => this.render());
    // A booking made in this site's own bridge window (from a partner site) lands in
    // localStorage. Show it here when that happens in another tab.
    window.addEventListener("storage", (event) => {
      if (event.key && event.key.startsWith("oakwood-dental-")) this.render();
    });
    setInterval(() => this.tickHold(), 1000);
  }

  renderStatic() {
    const services = $("#service-cards");
    if (services) {
      const images = {
        checkup: ["19879741", "Dentist preparing for a check up in a bright surgery"],
        hygiene: ["3881296", "Two dental staff treating a patient"],
        children: ["6627325", "Dentist talking a young patient through treatment"],
        filling: ["16430838", "Dentist in a face shield treating a patient"],
        whitening: ["14235198", "Smiling patient during a dental check up"],
        nervous: ["7800666", "Dental team reviewing an X ray with a patient"],
      };
      services.replaceChildren(...CLINIC.services.filter((s) => images[s.id]).map((s, i) => el("article", { class: "svc-card rv" },
        el("div", { class: "ph" },
          el("img", { src: `img/${images[s.id][0]}-800x600.webp`, srcset: `img/${images[s.id][0]}-400x300.webp 400w, img/${images[s.id][0]}-800x600.webp 800w`, sizes: "(max-width:640px) 92vw, (max-width:1020px) 46vw, 380px", width: 800, height: 600, alt: images[s.id][1], loading: "lazy", decoding: "async" }),
          el("span", { class: "n", text: String(i + 1).padStart(2, "0") })),
        el("div", { class: "bd" },
          el("h3", { text: s.name }),
          el("p", { text: s.description }),
          el("div", { class: "meta" },
            el("span", { class: "chip", text: `${s.minutes} min` }),
            el("span", { class: "chip strong", text: s.price_gbp ? `${s.price_gbp} GBP` : "Free for under 16s" })),
          el("button", { class: "link-btn", type: "button", onclick: () => this.pickService(s.id) }, "Find a time")))));
    }
    const hours = $("#hours-list");
    if (hours) {
      const today = Dates.weekday(this.store.today());
      hours.replaceChildren(...CLINIC.hours.map((h) => el("li", { class: h.day === today ? "today" : "" },
        el("span", { text: h.label }),
        el("b", { text: h.open ? `${Dates.clock(h.open)} to ${Dates.clock(h.close)}` : "Closed" }))));
    }
    const team = $("#team-list");
    if (team) {
      team.replaceChildren(...CLINIC.clinicians.map((c) => el("li", {},
        el("span", { class: "avatar", text: c.name.replace(/^Dr /, "").split(" ").map((p) => p[0]).join("") }),
        el("div", {}, el("h3", { text: c.name }), el("small", { text: c.role }), el("p", { text: c.bio })))));
    }
    const policies = $("#policy-list");
    if (policies) {
      policies.replaceChildren(...CLINIC.policies.map((p) => el("div", { class: "policy" }, el("h3", { text: p.title }), el("p", { text: p.text }))));
    }
    const faqs = $("#faq-list");
    if (faqs) {
      faqs.replaceChildren(...CLINIC.faqs.map((f, i) => el("details", { class: "faq", open: i === 0 ? true : null }, el("summary", { text: f.q }), el("p", { text: f.a }))));
    }
    const select = $("#bk-service");
    if (select) {
      select.replaceChildren(...CLINIC.services.filter((s) => s.id !== "emergency").map((s) => el("option", { value: s.id, text: `${s.name} (${s.minutes} min, ${s.price_gbp ? s.price_gbp + " GBP" : "free"})` })));
      select.addEventListener("change", () => { this.view.service = select.value; this.render(); });
    }
    for (const button of document.querySelectorAll("[data-part]")) {
      button.addEventListener("click", () => { this.view.part = button.dataset.part; this.render(); });
    }
    $("#bk-reset")?.addEventListener("click", () => {
      this.store.reset();
      this.render();
    });
  }

  pickService(id) {
    this.view.service = id;
    this.view.date = null;
    this.render();
    $("#book")?.scrollIntoView({ behavior: "smooth", block: "start" });
  }

  render() {
    this.renderWidget();
    this.renderBookingCard();
    this.renderOutbox();
    if (this.flashId) {
      const target = document.getElementById(this.flashId);
      if (target) {
        target.classList.remove("flash");
        void target.offsetWidth;
        target.classList.add("flash");
      }
      this.flashId = null;
    }
  }

  renderWidget() {
    const days = $("#bk-days");
    const grid = $("#bk-times");
    if (!days || !grid) return;
    const select = $("#bk-service");
    if (select) select.value = this.view.service;
    for (const button of document.querySelectorAll("[data-part]")) {
      button.setAttribute("aria-pressed", String(button.dataset.part === this.view.part));
    }
    const free = this.store.findSlots({ service: this.view.service, part_of_day: this.view.part, limit: 12 });
    const all = this.store.freeStarts(this.view.service);
    const byDate = new Map();
    for (const slot of all) byDate.set(slot.date, (byDate.get(slot.date) || 0) + 1);
    const today = Dates.parse(this.store.today());
    if (!this.view.date || !byDate.has(this.view.date)) this.view.date = free.slots?.[0]?.date || [...byDate.keys()][0] || Dates.iso(today);
    const chips = [];
    for (let i = 0; i < CLINIC.booking_rules.horizon_days; i++) {
      const iso = Dates.iso(Dates.addDays(today, i));
      const count = byDate.get(iso) || 0;
      const date = Dates.parse(iso);
      chips.push(el("button", {
        type: "button",
        class: `day${iso === this.view.date ? " on" : ""}`,
        disabled: count ? null : true,
        "aria-pressed": String(iso === this.view.date),
        onclick: () => { this.view.date = iso; this.render(); },
      }, el("small", { text: date.toLocaleDateString("en-GB", { weekday: "short" }) }), el("b", { text: String(date.getDate()) }), el("small", { text: count ? `${count} free` : "full" })));
    }
    days.replaceChildren(...chips);
    const hold = this.store.currentHold();
    const slots = this.store.findSlots({ service: this.view.service, date: this.view.date, part_of_day: this.view.part, limit: 12 });
    const list = slots.ok && slots.slots.filter((s) => s.date === this.view.date);
    if (!list || !list.length) {
      grid.replaceChildren(el("p", { class: "empty", text: "No free times for this choice. Try another day or part of the day." }));
    } else {
      grid.replaceChildren(...list.map((s) => el("button", {
        type: "button",
        class: `time${hold?.slot_id === s.slot_id ? " held" : ""}`,
        "data-slot": s.slot_id,
        onclick: () => this.holdSlot({ slot_id: s.slot_id, service: this.view.service }),
      }, el("b", { text: Dates.clock(s.time) }), el("small", { text: s.clinician.replace(/ \(.*\)$/, "") }))));
    }
    const label = $("#bk-day-label");
    if (label) label.textContent = Dates.pretty(this.view.date);
  }

  renderBookingCard() {
    const card = $("#booking-card");
    if (!card) return;
    const hold = this.store.currentHold();
    const bookings = this.store.bookingsRaw().filter((b) => b.status !== "cancelled").slice().reverse();
    const parts = [];
    if (hold) {
      const d = hold.details;
      const form = el("form", { class: "confirm-form", novalidate: true },
        el("label", {}, "Patient name", el("input", { name: "patient_name", autocomplete: "name", required: true })),
        el("label", {}, "Email", el("input", { name: "email", type: "email", autocomplete: "email", required: true })),
        el("label", { class: "check" }, el("input", { name: "new_patient", type: "checkbox", checked: true }), "New patient"),
        el("p", { class: "form-error", role: "alert", hidden: true }),
        el("div", { class: "row" },
          el("button", { class: "btn primary", type: "submit", text: "Confirm booking" }),
          el("button", { class: "btn ghost", type: "button", text: "Release", onclick: () => this.releaseHold() })));
      form.addEventListener("submit", (event) => {
        event.preventDefault();
        const data = new FormData(form);
        const result = this.confirmBooking({ hold_id: hold.hold_id, patient_name: data.get("patient_name"), email: data.get("email"), new_patient: !!data.get("new_patient") }, "page");
        if (!result.ok) {
          const error = $(".form-error", form);
          error.textContent = result.reason;
          error.hidden = false;
        }
      });
      parts.push(el("div", { class: "hold" },
        el("span", { class: "pill warn" }, "Held for you ", el("span", { id: "hold-timer" })),
        el("h3", { text: `${d.service}, ${Dates.short(d.date)} at ${Dates.clock(d.time)}` }),
        el("p", { text: `${d.clinician}. ${d.price}. Ends ${Dates.clock(d.ends)}.` }),
        form));
    }
    for (const b of bookings.slice(0, 3)) {
      parts.push(el("div", { class: "booked" },
        el("span", { class: "pill ok", text: b.source && b.source.startsWith("partner") ? `Confirmed via ${b.source.replace("partner:", "")}` : "Confirmed" }),
        el("h3", { text: `${b.service}, ${Dates.short(b.date)} at ${Dates.clock(b.time)}` }),
        el("p", { text: `${b.clinician}. Patient: ${b.patient_name}.` }),
        el("p", { class: "ref" }, "Reference ", el("b", { text: b.ref }))));
    }
    if (!parts.length) {
      parts.push(el("div", { class: "empty-card" },
        el("h3", { text: "No appointment yet" }),
        el("p", { text: "Pick a time on the left, or ask the front desk assistant below to find and hold one for you." })));
    }
    card.replaceChildren(...parts);
    this.tickHold();
  }

  tickHold() {
    const timer = document.getElementById("hold-timer");
    if (!timer) return;
    const hold = this.store.currentHold();
    if (!hold) {
      this.renderBookingCard();
      this.renderWidget();
      return;
    }
    const left = Math.max(0, Date.parse(hold.expires_at) - Date.now());
    timer.textContent = `${Math.floor(left / 60000)}:${String(Math.floor((left % 60000) / 1000)).padStart(2, "0")}`;
  }

  renderOutbox() {
    const box = $("#outbox-list");
    if (!box) return;
    const drafts = this.store.outbox().slice().reverse();
    if (!drafts.length) {
      box.replaceChildren(el("p", { class: "muted", text: "No drafts yet. After a booking, ask the assistant to draft a reminder and a review request." }));
      return;
    }
    box.replaceChildren(...drafts.flatMap((d) => [
      el("article", { class: "draft" },
        el("header", {}, el("span", { class: "pill", text: `Reminder, ${d.channel}` }), el("small", { text: `Send on ${Dates.short(d.reminder.send_on)}. Ref ${d.reference}` })),
        el("pre", { text: d.reminder.text })),
      el("article", { class: "draft" },
        el("header", {}, el("span", { class: "pill", text: `Review request, ${d.channel}` }), el("small", { text: `Send on ${Dates.short(d.review_request.send_on)}. Ref ${d.reference}` })),
        el("pre", { text: d.review_request.text })),
    ]));
  }
}

/** The app: one page object, mounted once. */
export class App {
  static page = new PracticePage();
}

if (typeof document !== "undefined") {
  if (document.readyState === "loading") document.addEventListener("DOMContentLoaded", () => App.page.mount());
  else App.page.mount();
}
