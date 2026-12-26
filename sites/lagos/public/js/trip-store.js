// Lagos Concierge: the visitor's trip plan and the partner agent sites the concierge
// works with. No page code here, so the page and the agent actions share one set of
// rules. The plan lives in this browser's localStorage on this site's origin (a demo
// with no server).

const KEY = "lagos-concierge-plan-v1";
const WEEKDAYS = ["sunday", "monday", "tuesday", "wednesday", "thursday", "friday", "saturday"];

export const PARTNERS = [
  {
    name: "Oakwood Family Dental",
    network_url: "https://agentdesk-oakwood.pages.dev/oakwood_dental",
    site: "https://agentdesk-oakwood.pages.dev/",
    page: "https://agentdesk-oakwood.pages.dev/#book",
    offers: "Family dentist in Richmond, London: answers questions, finds free times and books appointments. You type the patient's details in its own window.",
  },
];

export const Dates = {
  iso(date) {
    return `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, "0")}-${String(date.getDate()).padStart(2, "0")}`;
  },
  parse(iso) {
    const [y, m, d] = String(iso).split("-").map(Number);
    return new Date(y, m - 1, d);
  },
  add(date, days) {
    const copy = new Date(date.getFullYear(), date.getMonth(), date.getDate());
    copy.setDate(copy.getDate() + days);
    return copy;
  },
  pretty(iso) {
    return Dates.parse(iso).toLocaleDateString("en-GB", { weekday: "long", day: "numeric", month: "long" });
  },
  short(iso) {
    return Dates.parse(iso).toLocaleDateString("en-GB", { weekday: "short", day: "numeric", month: "short" });
  },
  clock(time) {
    const [h, m] = String(time).split(":").map(Number);
    const suffix = h >= 12 ? "pm" : "am";
    const h12 = ((h + 11) % 12) + 1;
    return m ? `${h12}:${String(m).padStart(2, "0")}${suffix}` : `${h12}${suffix}`;
  },
};

function newId() {
  const bytes = new Uint8Array(4);
  crypto.getRandomValues(bytes);
  return `item-${[...bytes].map((b) => b.toString(16).padStart(2, "0")).join("")}`;
}

export class TripStore {
  constructor(now = () => new Date()) {
    this.now = now;
  }

  /** The default trip, relative to today so the demo never goes stale. */
  defaultPlan() {
    const today = this.now();
    const depart = Dates.add(today, 3);
    const arrive = Dates.add(today, 4);
    let firstFull = Dates.add(today, 5);
    if (firstFull.getDay() === 0) firstFull = Dates.add(firstFull, 1);
    const home = Dates.add(today, 12);
    const d = Dates.iso;
    return {
      version: 1,
      trip: {
        title: "Lagos to London, work and family",
        traveller_first_name: "Tolu",
        depart: d(depart),
        return: d(home),
        stay: "Riverside House, Richmond, London TW9 (near Richmond station)",
        first_full_day: d(firstFull),
      },
      items: [
        { id: "fixed-flight-out", date: d(depart), time: "22:40", title: "Flight LOS to LHR", where: "Murtala Muhammed International Airport, Lagos", note: "Overnight flight. Arrives 05:55.", removable: false },
        { id: "fixed-checkin", date: d(arrive), time: "09:30", title: "Check in at Riverside House", where: "Richmond, London TW9", note: "Early check in arranged.", removable: false },
        { id: "fixed-meeting", date: d(Dates.add(today, 6)), time: "10:00", title: "Client workshop", where: "Canary Wharf, London E14", note: "All day.", removable: false },
        { id: "fixed-family", date: d(Dates.add(today, 8)), time: "18:30", title: "Dinner with family", where: "Peckham, London SE15", note: "", removable: false },
        { id: "fixed-flight-home", date: d(home), time: "21:15", title: "Flight LHR to LOS", where: "Heathrow Terminal 5", note: "", removable: false },
      ],
    };
  }

  load() {
    try {
      const saved = JSON.parse(localStorage.getItem(KEY) || "null");
      if (saved?.version === 1 && saved.trip?.depart >= Dates.iso(this.now())) return saved;
    } catch {
      // Blocked storage: use the default plan.
    }
    return this.defaultPlan();
  }

  save(plan) {
    try {
      localStorage.setItem(KEY, JSON.stringify(plan));
    } catch {
      // Blocked storage: the change lives until the page closes.
    }
    this.memory = plan;
    if (typeof window !== "undefined") window.dispatchEvent(new CustomEvent("trip:change"));
  }

  current() {
    return this.memory || (this.memory = this.load());
  }

  sorted(plan = this.current()) {
    return plan.items.slice().sort((a, b) => (a.date + a.time).localeCompare(b.date + b.time));
  }

  state() {
    const plan = this.current();
    return {
      ok: true,
      today: Dates.iso(this.now()),
      today_weekday: WEEKDAYS[this.now().getDay()],
      trip: {
        title: plan.trip.title,
        traveller_first_name: plan.trip.traveller_first_name,
        dates: `${Dates.pretty(plan.trip.depart)} to ${Dates.pretty(plan.trip.return)}`,
        depart: plan.trip.depart,
        return: plan.trip.return,
        stay: plan.trip.stay,
        first_full_day: plan.trip.first_full_day,
      },
      items: this.sorted(plan).map((i) => ({ id: i.id, when: `${Dates.short(i.date)}, ${Dates.clock(i.time)}`, date: i.date, time: i.time, title: i.title, where: i.where, note: i.note, removable: i.removable })),
      partners: PARTNERS,
      cannot: ["Pay for anything", "Book flights or hotels in this demo", "Share your name, email or phone with partner sites"],
    };
  }

  addItem({ title, date, time, where = "", note = "" }) {
    const plan = this.current();
    if (!title || String(title).trim().length < 3) return { ok: false, reason: "Give the item a title." };
    if (!/^\d{4}-\d{2}-\d{2}$/.test(String(date))) return { ok: false, reason: "date must be YYYY-MM-DD." };
    if (!/^\d{2}:\d{2}$/.test(String(time))) return { ok: false, reason: "time must be HH:MM." };
    if (date < plan.trip.depart || date > plan.trip.return) return { ok: false, reason: `That date is outside the trip (${plan.trip.depart} to ${plan.trip.return}).` };
    const clash = plan.items.find((i) => i.date === date && i.time === time);
    if (clash) return { ok: false, reason: `${clash.title} is already at that time.` };
    const item = { id: newId(), date, time, title: String(title).trim().slice(0, 120), where: String(where).slice(0, 160), note: String(note).slice(0, 240), removable: true };
    plan.items.push(item);
    this.save(plan);
    return { ok: true, item: { id: item.id, when: `${Dates.pretty(date)}, ${Dates.clock(time)}`, title: item.title, where: item.where }, note: "Added to the trip plan on the page." };
  }

  removeItem({ item_id }) {
    const plan = this.current();
    const item = plan.items.find((i) => i.id === item_id);
    if (!item) return { ok: false, reason: `No item ${item_id}.` };
    if (!item.removable) return { ok: false, reason: "Only items added in chat can be removed here." };
    plan.items = plan.items.filter((i) => i.id !== item_id);
    this.save(plan);
    return { ok: true, removed: item.title };
  }

  reset() {
    this.memory = this.defaultPlan();
    this.save(this.memory);
  }
}
