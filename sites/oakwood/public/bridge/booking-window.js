// The booking Oakwood Family Dental shares with partner agent sites, such as Lagos
// Concierge. bridge-actions.js registers it.
//
// A booking is irreversible, so the runtime runs it in a window on this site that the
// visitor sees, never inside the partner's page. This module shows the appointment and a
// details form there, with this site's stylesheet. The visitor types the patient's name
// and email here; the calling assistant gets back only the appointment. The booking
// reference goes back as private context (sly_data): the visitor's chat shows it to them,
// and no agent sees it.
import { ClinicStore, Dates } from "../js/clinic-store.js";

export class BookingWindow {
  /** The partner sites allowed to book through this window, as exact origins. Never "*". */
  static CALLERS = [
    "https://agentdesk-lagos.pages.dev",
  ];

  static definition() {
    return {
      name: "book_appointment",
      description: "Book one appointment, in one call, for a visitor of another site. Call find_slots first and use its slot_id and the same service. A window opens on Oakwood Family Dental's own site, where the visitor checks the appointment and types the patient's name and email, so never ask for them. It returns only once the visitor has booked or cancelled there: with ok true, the appointment is booked and the window has closed. Returns the appointment, or ok false with the practice's reason, such as the visitor cancelling. The booking reference is not in the result: the visitor's chat shows it to them privately, so never ask for it or make one up. Takes no payment: patients pay at the visit.",
      effect: "irreversible",
      availability: "bridge",
      callerOrigins: BookingWindow.CALLERS,
      confirmsInWindow: true,
      slyData: { writes: ["appointment_code"] },
      inputSchema: {
        type: "object",
        additionalProperties: false,
        required: ["slot_id", "service"],
        properties: {
          slot_id: { type: "string", minLength: 16, maxLength: 32, description: "slot_id from find_slots." },
          service: { type: "string", enum: ClinicStore.bookableServiceIds(), description: "The same service id used in find_slots." },
        },
      },
      execute: BookingWindow.start,
    };
  }

  static start(args, context) {
    const store = new ClinicStore();
    const check = store.checkSlot(args.slot_id, args.service);
    if (!check.ok) return { ok: false, reason: check.reason };
    const state = { store, request: args, details: check.details, caller: BookingWindow.hostOf(context?.callerOrigin), done: false };
    return new Promise((resolve) => BookingWindow.show(state, resolve));
  }

  static show(state, resolve) {
    state.resolve = resolve;
    document.title = "Confirm your appointment · Oakwood Family Dental";
    const sheet = document.createElement("link");
    sheet.rel = "stylesheet";
    sheet.href = new URL("../styles.css", import.meta.url).href;
    document.head.append(sheet);
    document.body.className = "bridge-window";
    const d = state.details;
    const header = BookingWindow.el("header", "", "bw-top");
    header.append(BookingWindow.el("span", "OF", "mono"), BookingWindow.el("span", "Oakwood Family Dental", "brandname"));
    const main = BookingWindow.el("main", "", "bw-main");
    const intro = BookingWindow.el("section", "", "bw-intro");
    intro.append(
      BookingWindow.el("span", "Booking request from a partner site", "eyebrow"),
      BookingWindow.el("h1", "Confirm your appointment"),
      BookingWindow.el("p", `The assistant on ${state.caller} asked us to book this for you. Type the patient's details here, not in the chat. When you confirm, that chat gets the appointment time and a private reference, never these details.`),
    );
    const card = BookingWindow.el("section", "", "bw-card");
    card.setAttribute("aria-label", "What you are confirming");
    for (const [label, value] of [
      ["Service", d.service],
      ["When", `${Dates.pretty(d.date)}, ${Dates.clock(d.time)} to ${Dates.clock(d.ends)}`],
      ["With", d.clinician],
      ["Price", `${d.price}, paid at the visit`],
      ["Where", "14 Kew Road, Richmond, London TW9 2NA"],
    ]) {
      const row = BookingWindow.el("div", "", "bw-row");
      row.append(BookingWindow.el("span", label), BookingWindow.el("b", value));
      card.append(row);
    }
    const form = BookingWindow.el("form", "", "bw-form");
    form.noValidate = true;
    const error = BookingWindow.el("p", "", "form-error");
    error.setAttribute("role", "alert");
    error.hidden = true;
    const name = BookingWindow.input("patient_name", "Patient full name", "text", "name");
    const email = BookingWindow.input("email", "Email for the confirmation", "email", "email");
    const newPatient = document.createElement("label");
    newPatient.className = "check";
    const box = document.createElement("input");
    box.type = "checkbox";
    box.name = "new_patient";
    box.checked = true;
    newPatient.append(box, " New patient");
    const actions = BookingWindow.el("div", "", "row");
    const confirm = BookingWindow.el("button", "Book this appointment", "btn primary");
    confirm.type = "submit";
    const cancel = BookingWindow.el("button", "Cancel", "btn ghost");
    cancel.type = "button";
    actions.append(confirm, cancel);
    form.append(name.wrap, email.wrap, newPatient, error, actions);
    const terms = BookingWindow.el("p", "Please give at least 24 hours notice to change or cancel. Fictional practice: no real appointment is made and nothing is charged.", "bw-terms");
    main.append(intro, card, form, terms);
    document.body.append(header, main);
    name.input.focus();

    form.addEventListener("submit", (event) => {
      event.preventDefault();
      if (state.done) return;
      const result = state.store.bookDirect({
        slot_id: state.request.slot_id,
        service: state.request.service,
        patient_name: name.input.value,
        email: email.input.value,
        new_patient: box.checked,
      }, `partner:${state.caller}`);
      if (!result.ok) {
        error.textContent = result.reason;
        error.hidden = false;
        return;
      }
      state.done = true;
      const done = BookingWindow.el("section", "", "bw-card bw-done");
      done.append(
        BookingWindow.el("span", "Booked", "pill ok"),
        BookingWindow.el("h2", `${d.service}, ${Dates.short(d.date)} at ${Dates.clock(d.time)}`),
        BookingWindow.el("p", `Reference ${result.reference}. It also shows on Oakwood Family Dental's page in this browser.`),
        BookingWindow.el("p", `This window closes now. The chat on ${state.caller} carries on.`),
      );
      main.replaceChildren(intro, done);
      state.resolve({
        ok: true,
        status: "confirmed",
        appointment: result.appointment,
        address: result.address,
        arrive: result.arrive,
        cancellation: result.cancellation,
        note: "Booked. The visitor checked it and typed the patient's details in Oakwood Family Dental's own window, which has now closed. Their chat shows them the booking reference privately.",
        sly_data: { appointment_code: result.reference },
      });
    });
    cancel.addEventListener("click", () => {
      if (state.done) return;
      state.done = true;
      const notice = BookingWindow.el("section", "", "bw-card");
      notice.append(BookingWindow.el("h2", "Cancelled"), BookingWindow.el("p", `Nothing was booked. This window closes now, and the chat on ${state.caller} carries on.`));
      main.replaceChildren(intro, notice);
      state.resolve({ ok: false, reason: "The visitor cancelled in Oakwood Family Dental's window. Nothing was booked." });
    });
  }

  static input(name, label, type, autocomplete) {
    const wrap = document.createElement("label");
    wrap.textContent = label;
    const input = document.createElement("input");
    input.name = name;
    input.type = type;
    input.autocomplete = autocomplete;
    input.required = true;
    input.maxLength = type === "email" ? 120 : 80;
    wrap.append(input);
    return { wrap, input };
  }

  static hostOf(origin) {
    try {
      return new URL(origin).host;
    } catch {
      return "another site";
    }
  }

  static el(tag, text, className = "") {
    const node = document.createElement(tag);
    if (text) node.textContent = text;
    if (className) node.className = className;
    return node;
  }
}
