// Oakwood Family Dental: the practice's data and booking rules, with no page code.
// The page (practice-page.js), the agent actions (site-actions.js) and the action bridge
// that other agent sites load (bridge/) all use this one module, so every path follows the
// same rules. Data comes from the static file data/clinic.json. Bookings, holds and
// follow-up drafts live in this browser's localStorage on this site's origin: a demo with
// no server. A real practice would send them to its own booking system here.

const DATA_URL = new URL("../data/clinic.json", import.meta.url).href;

/** The practice data, loaded once per page or frame. */
export const CLINIC = await fetch(DATA_URL, { credentials: "omit" }).then((response) => {
  if (!response.ok) throw new Error(`Could not load practice data (${response.status}).`);
  return response.json();
});

const WEEKDAYS = ["sunday", "monday", "tuesday", "wednesday", "thursday", "friday", "saturday"];
const KEYS = {
  bookings: "oakwood-dental-bookings-v1",
  hold: "oakwood-dental-hold-v1",
  outbox: "oakwood-dental-outbox-v1",
};

/** Small, safe localStorage helpers. Storage can be blocked or partitioned. */
const Saved = {
  read(key, fallback) {
    try {
      const value = JSON.parse(localStorage.getItem(key) || "null");
      return value ?? fallback;
    } catch {
      return fallback;
    }
  },
  write(key, value) {
    try {
      if (value === null) localStorage.removeItem(key);
      else localStorage.setItem(key, JSON.stringify(value));
    } catch {
      // Blocked storage: the change lives only in this page until it closes.
    }
  },
};

/** Date helpers that work on the visitor's local calendar. */
export const Dates = {
  iso(date) {
    const y = date.getFullYear();
    const m = String(date.getMonth() + 1).padStart(2, "0");
    const d = String(date.getDate()).padStart(2, "0");
    return `${y}-${m}-${d}`;
  },
  parse(iso) {
    const [y, m, d] = String(iso).split("-").map(Number);
    return new Date(y, m - 1, d);
  },
  addDays(date, days) {
    const copy = new Date(date.getFullYear(), date.getMonth(), date.getDate());
    copy.setDate(copy.getDate() + days);
    return copy;
  },
  weekday(iso) {
    return WEEKDAYS[Dates.parse(iso).getDay()];
  },
  minutes(time) {
    const [h, m] = String(time).split(":").map(Number);
    return h * 60 + m;
  },
  time(minutes) {
    return `${String(Math.floor(minutes / 60)).padStart(2, "0")}:${String(minutes % 60).padStart(2, "0")}`;
  },
  pretty(iso) {
    return Dates.parse(iso).toLocaleDateString("en-GB", { weekday: "long", day: "numeric", month: "long", year: "numeric" });
  },
  short(iso) {
    return Dates.parse(iso).toLocaleDateString("en-GB", { weekday: "short", day: "numeric", month: "short" });
  },
  clock(time) {
    const minutes = Dates.minutes(time);
    const h = Math.floor(minutes / 60);
    const m = minutes % 60;
    const suffix = h >= 12 ? "pm" : "am";
    const h12 = ((h + 11) % 12) + 1;
    return m ? `${h12}:${String(m).padStart(2, "0")}${suffix}` : `${h12}${suffix}`;
  },
};

/** A deterministic 0..99 score, so every visitor sees the same "already booked" slots. */
function busyScore(text) {
  let hash = 2166136261;
  for (const char of text) {
    hash ^= char.charCodeAt(0);
    hash = Math.imul(hash, 16777619);
  }
  return Math.abs(hash) % 100;
}

function makeCode(prefix) {
  const alphabet = "ABCDEFGHJKLMNPQRSTUVWXYZ23456789";
  const bytes = new Uint8Array(5);
  crypto.getRandomValues(bytes);
  return `${prefix}-${[...bytes].map((b) => alphabet[b % alphabet.length]).join("")}`;
}

/**
 * The practice's booking book. Every method checks its input with the practice's rules
 * and returns {ok: false, reason} without changing anything when it refuses.
 */
export class ClinicStore {
  constructor({ now = () => new Date(), persist = true } = {}) {
    this.now = now;
    this.persist = persist;
    this.memory = { bookings: [], hold: null, outbox: [] };
  }

  // ---- storage -------------------------------------------------------------------

  load(name) {
    return this.persist ? Saved.read(KEYS[name], name === "hold" ? null : []) : this.memory[name];
  }

  save(name, value) {
    if (this.persist) Saved.write(KEYS[name], value);
    else this.memory[name] = value;
    if (typeof window !== "undefined" && typeof CustomEvent !== "undefined") {
      window.dispatchEvent(new CustomEvent("clinic:change", { detail: { what: name } }));
    }
  }

  // ---- reference data ------------------------------------------------------------

  static serviceIds() {
    return CLINIC.services.map((s) => s.id);
  }

  static bookableServiceIds() {
    return CLINIC.services.filter((s) => s.id !== "emergency").map((s) => s.id);
  }

  service(id) {
    return CLINIC.services.find((s) => s.id === id) || null;
  }

  clinician(id) {
    return CLINIC.clinicians.find((c) => c.id === id) || null;
  }

  today() {
    return Dates.iso(this.now());
  }

  hoursFor(weekday) {
    return CLINIC.hours.find((h) => h.day === weekday) || null;
  }

  /** Everything the public page says about the practice, for the receptionist. */
  practiceInfo() {
    const today = this.today();
    return {
      today,
      today_weekday: Dates.weekday(today),
      practice: CLINIC.practice,
      hours: CLINIC.hours.map((h) => ({ day: h.label, hours: h.open ? `${Dates.clock(h.open)} to ${Dates.clock(h.close)}` : "Closed" })),
      lunch: CLINIC.lunch.note,
      services: CLINIC.services.map((s) => ({
        id: s.id,
        name: s.name,
        minutes: s.minutes,
        price: s.price_gbp ? `${s.price_gbp} GBP` : "Free (see conditions)",
        description: s.description,
        who: s.who,
        book_online: s.id !== "emergency",
      })),
      clinicians: CLINIC.clinicians.map((c) => ({ name: c.name, role: c.role, bio: c.bio, days: CLINIC.rota[c.id] })),
      policies: CLINIC.policies,
      faqs: CLINIC.faqs,
      not_supported: CLINIC.not_supported,
    };
  }

  // ---- slots ---------------------------------------------------------------------

  /** Every slot start in the booking horizon, before bookings and holds. */
  allSlots() {
    const rules = CLINIC.booking_rules;
    const now = this.now();
    const earliest = now.getTime() + rules.min_notice_minutes * 60000;
    const start = Dates.addDays(now, 0);
    const out = [];
    for (let offset = 0; offset < rules.horizon_days; offset++) {
      const day = Dates.addDays(start, offset);
      const iso = Dates.iso(day);
      const weekday = WEEKDAYS[day.getDay()];
      const hours = this.hoursFor(weekday);
      if (!hours?.open) continue;
      for (const clinician of CLINIC.clinicians) {
        if (!(CLINIC.rota[clinician.id] || []).includes(weekday)) continue;
        for (let m = Dates.minutes(hours.open); m + rules.slot_minutes <= Dates.minutes(hours.close); m += rules.slot_minutes) {
          const time = Dates.time(m);
          if (weekday !== "saturday" && m >= Dates.minutes(CLINIC.lunch.start) && m < Dates.minutes(CLINIC.lunch.end)) continue;
          const startsAt = new Date(day.getFullYear(), day.getMonth(), day.getDate(), Math.floor(m / 60), m % 60).getTime();
          if (startsAt < earliest) continue;
          const id = `S-${iso.replaceAll("-", "")}-${time.replace(":", "")}-${clinician.id}`;
          out.push({ slot_id: id, date: iso, weekday, time, clinician_id: clinician.id, busy: busyScore(id) < rules.busy_ratio * 100 });
        }
      }
    }
    return out;
  }

  /** Parse a slot id into its parts, or null. */
  static parseSlotId(slotId) {
    const match = /^S-(\d{4})(\d{2})(\d{2})-(\d{2})(\d{2})-([a-z]+)$/.exec(String(slotId || ""));
    if (!match) return null;
    return { date: `${match[1]}-${match[2]}-${match[3]}`, time: `${match[4]}:${match[5]}`, clinician_id: match[6] };
  }

  /** Slot ids taken by bookings or by someone else's live hold. */
  takenIds() {
    const taken = new Set();
    for (const booking of this.load("bookings")) {
      if (booking.status === "cancelled") continue;
      for (const id of booking.slot_ids || [booking.slot_id]) taken.add(id);
    }
    return taken;
  }

  /** The ids a service starting at this slot would use, or null when it does not fit. */
  slotRun(slot, minutes, index) {
    const needed = Math.ceil(minutes / CLINIC.booking_rules.slot_minutes);
    const run = [slot];
    for (let i = 1; i < needed; i++) {
      const next = index.get(`${slot.date}|${slot.clinician_id}|${Dates.time(Dates.minutes(slot.time) + i * CLINIC.booking_rules.slot_minutes)}`);
      if (!next) return null;
      run.push(next);
    }
    return run;
  }

  /** Free start slots for one service, with the hold of this visitor counted as free. */
  freeStarts(serviceId) {
    const service = this.service(serviceId);
    const slots = this.allSlots();
    const index = new Map(slots.map((s) => [`${s.date}|${s.clinician_id}|${s.time}`, s]));
    const taken = this.takenIds();
    const out = [];
    for (const slot of slots) {
      const clinician = this.clinician(slot.clinician_id);
      if (!clinician.services.includes(serviceId)) continue;
      const run = this.slotRun(slot, service.minutes, index);
      if (!run || run.some((s) => s.busy || taken.has(s.slot_id))) continue;
      out.push({ ...slot, run: run.map((s) => s.slot_id) });
    }
    return out;
  }

  describeSlot(slot, serviceId) {
    const service = this.service(serviceId);
    const clinician = this.clinician(slot.clinician_id);
    return {
      slot_id: slot.slot_id,
      service: service.name,
      service_id: service.id,
      date: slot.date,
      day: Dates.pretty(slot.date),
      time: slot.time,
      ends: Dates.time(Dates.minutes(slot.time) + service.minutes),
      clinician: `${clinician.name} (${clinician.role})`,
      price: service.price_gbp ? `${service.price_gbp} GBP` : "Free (see conditions)",
    };
  }

  /** Resolve a day word, such as "tomorrow" or "thursday", to a date. */
  resolveDay(day) {
    const today = Dates.parse(this.today());
    if (!day || day === "any") return null;
    if (day === "today") return Dates.iso(today);
    if (day === "tomorrow") return Dates.iso(Dates.addDays(today, 1));
    const target = WEEKDAYS.indexOf(day);
    if (target < 0) return null;
    for (let i = 0; i < 7; i++) {
      const candidate = Dates.addDays(today, i);
      if (candidate.getDay() === target) return Dates.iso(candidate);
    }
    return null;
  }

  findSlots({ service, date, day, part_of_day = "any", clinician, limit = 6 } = {}) {
    if (!this.service(service)) return { ok: false, reason: `Unknown service "${service}". Use one of: ${ClinicStore.serviceIds().join(", ")}.` };
    if (service === "emergency") {
      return { ok: false, reason: `Emergency appointments are not booked online. Please call ${CLINIC.practice.phone} so the team can triage you. If swelling affects breathing or swallowing, call 999.` };
    }
    let wanted = date || this.resolveDay(day);
    if (date && !/^\d{4}-\d{2}-\d{2}$/.test(date)) return { ok: false, reason: "date must be YYYY-MM-DD." };
    const horizonEnd = Dates.iso(Dates.addDays(Dates.parse(this.today()), CLINIC.booking_rules.horizon_days - 1));
    if (wanted && (wanted < this.today() || wanted > horizonEnd)) {
      return { ok: false, reason: `Online booking covers ${Dates.pretty(this.today())} to ${Dates.pretty(horizonEnd)}. For other dates, call ${CLINIC.practice.phone}.` };
    }
    if (clinician && !this.clinician(clinician)) return { ok: false, reason: `Unknown clinician "${clinician}".` };
    const partOk = (time) => {
      const m = Dates.minutes(time);
      if (part_of_day === "morning") return m < 12 * 60;
      if (part_of_day === "afternoon") return m >= 12 * 60 && m < 17 * 60;
      if (part_of_day === "evening") return m >= 17 * 60;
      return true;
    };
    const all = this.freeStarts(service).filter((s) => (!clinician || s.clinician_id === clinician) && partOk(s.time));
    let matches = wanted ? all.filter((s) => s.date === wanted) : all;
    let note = "";
    if (wanted && !matches.length) {
      matches = all.filter((s) => s.date > wanted);
      note = `Nothing free on ${Dates.pretty(wanted)}${part_of_day !== "any" ? ` in the ${part_of_day}` : ""}. These are the next free times.`;
      if (Dates.weekday(wanted) === "sunday") note = `The practice is closed on Sundays. These are the next free times.`;
    }
    const capped = Math.max(1, Math.min(Number(limit) || 6, 12));
    const slots = matches.slice(0, capped).map((s) => this.describeSlot(s, service));
    return {
      ok: true,
      today: this.today(),
      service: this.service(service).name,
      searched: { date: wanted || "next 14 days", part_of_day, clinician: clinician || "any" },
      slots,
      note: slots.length ? note || `Showing ${slots.length} of ${matches.length} free times.` : "No free times match. Try another day or part of the day, or call the practice.",
    };
  }

  /** The free run for a slot id and service, or a reason. */
  checkSlot(slotId, serviceId) {
    const service = this.service(serviceId);
    if (!service) return { ok: false, reason: `Unknown service "${serviceId}".` };
    if (serviceId === "emergency") return { ok: false, reason: `Emergency appointments are booked by phone on ${CLINIC.practice.phone}.` };
    if (!ClinicStore.parseSlotId(slotId)) return { ok: false, reason: "slot_id must come from find_slots, such as S-20270114-0930-okafor." };
    const slot = this.freeStarts(serviceId).find((s) => s.slot_id === slotId);
    if (!slot) return { ok: false, reason: "That time is no longer free for this service. Search again with find_slots." };
    return { ok: true, slot, details: this.describeSlot(slot, serviceId) };
  }

  // ---- holds ---------------------------------------------------------------------

  currentHold() {
    const hold = this.load("hold");
    if (!hold) return null;
    if (Date.parse(hold.expires_at) <= this.now().getTime()) {
      this.save("hold", null);
      return null;
    }
    return hold;
  }

  holdSlot({ slot_id, service }) {
    const check = this.checkSlot(slot_id, service);
    if (!check.ok) return check;
    const minutes = CLINIC.booking_rules.hold_minutes;
    const hold = {
      hold_id: makeCode("H"),
      slot_id,
      service_id: service,
      run: check.slot.run,
      expires_at: new Date(this.now().getTime() + minutes * 60000).toISOString(),
      details: check.details,
    };
    this.save("hold", hold);
    return {
      ok: true,
      hold_id: hold.hold_id,
      held_for_minutes: minutes,
      expires_at: hold.expires_at,
      appointment: check.details,
      note: `Held for ${minutes} minutes and shown on the page. Nothing is booked until the visitor confirms. To book, call confirm_booking with this hold_id and the patient's name and email.`,
    };
  }

  releaseHold() {
    const hold = this.currentHold();
    this.save("hold", null);
    return hold ? { ok: true, released: hold.details, note: "The hold is released. Nothing was booked." } : { ok: true, note: "There was no hold to release." };
  }

  // ---- bookings ------------------------------------------------------------------

  static validateContact({ patient_name, email }) {
    const errors = {};
    if (!patient_name || String(patient_name).trim().length < 2) errors.patient_name = "Enter the patient's full name.";
    if (!email || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(String(email).trim())) errors.email = "Enter a valid email address.";
    return errors;
  }

  /** Read-only check before confirm_booking, used by the confirmation dialog too. */
  checkConfirm({ hold_id, patient_name, email }) {
    const hold = this.currentHold();
    if (!hold) return { ok: false, reason: "There is no live hold. Holds last 10 minutes. Find a time and hold it again." };
    if (hold.hold_id !== hold_id) return { ok: false, reason: `hold_id does not match the live hold (${hold.hold_id}). Read it again with get_my_booking.` };
    const errors = ClinicStore.validateContact({ patient_name, email });
    if (Object.keys(errors).length) return { ok: false, reason: Object.values(errors).join(" ") };
    const still = this.checkSlot(hold.slot_id, hold.service_id);
    if (!still.ok) return still;
    return { ok: true, hold, details: still.details };
  }

  confirmBooking({ hold_id, patient_name, email, new_patient = true, notes = "" }, source = "page") {
    const check = this.checkConfirm({ hold_id, patient_name, email });
    if (!check.ok) return check;
    const booking = this.addBooking(check.details, check.hold.run, { patient_name, email, new_patient, notes, source });
    this.save("hold", null);
    return this.receipt(booking);
  }

  /** One-call booking for the action bridge window (no hold). */
  bookDirect({ slot_id, service, patient_name, email, new_patient = true, notes = "" }, source) {
    const check = this.checkSlot(slot_id, service);
    if (!check.ok) return check;
    const errors = ClinicStore.validateContact({ patient_name, email });
    if (Object.keys(errors).length) return { ok: false, reason: Object.values(errors).join(" "), errors };
    const booking = this.addBooking(check.details, check.slot.run, { patient_name, email, new_patient, notes, source });
    return this.receipt(booking);
  }

  addBooking(details, run, { patient_name, email, new_patient, notes, source }) {
    const booking = {
      ref: makeCode("OD"),
      status: "confirmed",
      ...details,
      slot_ids: run,
      patient_name: String(patient_name).trim(),
      email: String(email).trim(),
      new_patient: !!new_patient,
      notes: String(notes || "").slice(0, 300),
      source,
      created_at: this.now().toISOString(),
    };
    this.save("bookings", [...this.load("bookings"), booking]);
    return booking;
  }

  receipt(booking) {
    return {
      ok: true,
      status: "confirmed",
      reference: booking.ref,
      appointment: {
        service: booking.service,
        day: booking.day,
        date: booking.date,
        time: booking.time,
        ends: booking.ends,
        clinician: booking.clinician,
        price: booking.price,
      },
      patient: booking.patient_name,
      arrive: "Please arrive 10 minutes early. New patients fill in a short medical history form.",
      cancellation: CLINIC.policies.find((p) => p.id === "cancellation").text,
      address: CLINIC.practice.address,
    };
  }

  myBookings() {
    const bookings = this.load("bookings").filter((b) => b.status !== "cancelled");
    const hold = this.currentHold();
    return {
      ok: true,
      today: this.today(),
      hold: hold ? { hold_id: hold.hold_id, expires_at: hold.expires_at, appointment: hold.details } : null,
      bookings: bookings.map((b) => ({
        reference: b.ref,
        service: b.service,
        day: b.day,
        date: b.date,
        time: b.time,
        clinician: b.clinician,
        patient: b.patient_name,
        booked_via: b.source,
      })),
      outbox: this.load("outbox").map((d) => ({ reference: d.reference, channel: d.channel, created_at: d.created_at })),
    };
  }

  cancelBooking(ref) {
    const bookings = this.load("bookings");
    const booking = bookings.find((b) => b.ref === ref && b.status !== "cancelled");
    if (!booking) return { ok: false, reason: `No live booking ${ref}.` };
    booking.status = "cancelled";
    this.save("bookings", bookings);
    return { ok: true, reference: ref, note: "Cancelled." };
  }

  // ---- follow ups ----------------------------------------------------------------

  draftFollowUps({ booking_ref, channel = "email", tone = "warm", personal_note = "" }) {
    const booking = this.load("bookings").find((b) => b.ref === booking_ref && b.status !== "cancelled");
    if (!booking) return { ok: false, reason: `No booking ${booking_ref} on this page. Read get_my_booking for the reference.` };
    const first = booking.patient_name.split(/\s+/)[0];
    const when = `${Dates.pretty(booking.date)} at ${Dates.clock(booking.time)}`;
    const visit = Dates.parse(booking.date);
    const remindOn = Dates.iso(Dates.addDays(visit, -1));
    const reviewOn = Dates.iso(Dates.addDays(visit, 1));
    const note = String(personal_note || "").trim().slice(0, 200);
    const warm = tone !== "brief";
    const reminder = channel === "sms"
      ? `Oakwood Family Dental: reminder of your ${booking.service.toLowerCase()} on ${Dates.short(booking.date)} at ${Dates.clock(booking.time)} with ${booking.clinician.replace(/ \(.*\)$/, "")}. Ref ${booking.ref}. To change, call ${CLINIC.practice.phone} (24h notice please).`
      : [
          `Subject: See you ${Dates.short(booking.date)}, ${first}`,
          "",
          `Hi ${first},`,
          "",
          warm ? `A friendly reminder that your ${booking.service.toLowerCase()} is booked for ${when} with ${booking.clinician.replace(/ \(.*\)$/, "")}.` : `Reminder: ${booking.service} on ${when}.`,
          note ? note : "",
          `Where: ${CLINIC.practice.address}. ${CLINIC.practice.transport}`,
          "Please arrive 10 minutes early.",
          `Need to change it? Call ${CLINIC.practice.phone} at least 24 hours before.`,
          "",
          `Reference: ${booking.ref}`,
          "Oakwood Family Dental",
        ].filter((line, i, all) => line !== "" || all[i - 1] !== "").join("\n");
    const review = channel === "sms"
      ? `Thanks for visiting Oakwood Family Dental, ${first}. If we looked after you well, a short review helps other families find us: https://oakwood-dental.example/review`
      : [
          `Subject: How was your visit, ${first}?`,
          "",
          `Hi ${first},`,
          "",
          warm ? `Thank you for coming in for your ${booking.service.toLowerCase()} with ${booking.clinician.replace(/ \(.*\)$/, "")}. We hope everything felt calm and clear.` : `Thanks for your visit.`,
          "If you have a minute, a short review helps other families in Richmond find a dentist they can trust:",
          "https://oakwood-dental.example/review",
          "",
          "If anything was not right, just reply and the practice manager will call you.",
          "Oakwood Family Dental",
        ].join("\n");
    const draft = {
      reference: booking.ref,
      channel,
      tone,
      created_at: this.now().toISOString(),
      reminder: { send_on: remindOn, text: reminder },
      review_request: { send_on: reviewOn, text: review },
    };
    this.save("outbox", [...this.load("outbox").filter((d) => !(d.reference === booking.ref && d.channel === channel)), draft]);
    return {
      ok: true,
      status: "drafted, not sent",
      reference: booking.ref,
      channel,
      reminder: draft.reminder,
      review_request: draft.review_request,
      note: "Both drafts are saved in the Follow-up outbox on the page for the practice team to review. This demo never sends real emails or texts.",
    };
  }

  outbox() {
    return this.load("outbox");
  }

  bookingsRaw() {
    return this.load("bookings");
  }

  reset() {
    this.save("bookings", []);
    this.save("hold", null);
    this.save("outbox", []);
  }
}
