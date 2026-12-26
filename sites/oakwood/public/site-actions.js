// Registers Oakwood Family Dental's page operations with the agent runtime.
// agent-manifest.json loads this module through "actions.module". Only the names in
// "actions.agentTools" become model tools, called website_<name>. Each action wraps a
// method on App.page, so the assistant and the page's own buttons share one set of rules.
import { App } from "./js/practice-page.js";
import { ClinicStore } from "./js/clinic-store.js";

const DAY_ENUM = ["any", "today", "tomorrow", "monday", "tuesday", "wednesday", "thursday", "friday", "saturday"];

class SiteActions {
  static registerActions(actions) {
    actions.register({
      name: "get_practice_info",
      description: "Read Oakwood Family Dental's public facts as shown on this page: today's date, address, phone, transport, opening hours, services with prices and durations, clinicians, policies (cancelling, paying, insurance, new patients, children), FAQs and what the practice cannot do. Changes nothing. Call it before answering any question about the practice.",
      effect: "read",
      inputSchema: { type: "object", properties: {}, additionalProperties: false },
      execute: () => App.page.getPracticeInfo(),
    });
    actions.register({
      name: "find_slots",
      description: "Find free appointment times for one service in the next 14 days. Changes nothing, but the page's booking widget shows the same search. Give either an exact date (YYYY-MM-DD) or a day word. Returns up to 6 slots, each with a slot_id to hold, or ok false with the practice's reason (for example emergencies are booked by phone).",
      effect: "read",
      inputSchema: {
        type: "object",
        additionalProperties: false,
        required: ["service"],
        properties: {
          service: { type: "string", enum: ClinicStore.serviceIds(), description: "Service id from get_practice_info, such as checkup or hygiene." },
          date: { type: "string", format: "date", description: "Exact date, YYYY-MM-DD. Leave out to use day or search the next 14 days." },
          day: { type: "string", enum: DAY_ENUM, description: "A day word, used when date is left out. A weekday means the next one, today included." },
          part_of_day: { type: "string", enum: ["any", "morning", "afternoon", "evening"], description: "Morning is before 12pm, afternoon 12pm to 5pm, evening after 5pm (Thursdays only)." },
          clinician: { type: "string", enum: ["okafor", "hale", "patel"], description: "Optional clinician id." },
        },
      },
      execute: (args) => App.page.findSlots(args),
    });
    actions.register({
      name: "hold_slot",
      description: "Call it only when the visitor asks to book or hold a time. Holds one slot from find_slots for 10 minutes and shows it on the page. Nothing is booked yet and the visitor can release it. Returns the hold_id, or ok false with a reason.",
      effect: "write",
      inputSchema: {
        type: "object",
        additionalProperties: false,
        required: ["slot_id", "service"],
        properties: {
          slot_id: { type: "string", minLength: 16, maxLength: 32, description: "slot_id from find_slots." },
          service: { type: "string", enum: ClinicStore.bookableServiceIds(), description: "The same service id used in find_slots." },
        },
      },
      execute: (args) => App.page.holdSlot(args),
    });
    actions.register({
      name: "release_hold",
      description: "Call it only when the visitor asks to drop the held time. Releases the current hold. Nothing is booked or charged.",
      effect: "write",
      inputSchema: { type: "object", properties: {}, additionalProperties: false },
      execute: () => App.page.releaseHold(),
    });
    actions.register({
      name: "get_my_booking",
      description: "Read this visitor's live hold (with its hold_id), their confirmed bookings with references, and the follow-up drafts on this page. Changes nothing. Call it in the turn you confirm a booking or draft follow-ups.",
      effect: "read",
      inputSchema: { type: "object", properties: {}, additionalProperties: false },
      execute: () => App.page.getMyBooking(),
    });
    actions.register({
      name: "confirm_booking",
      description: "Book the held slot. Call it only when the visitor asks to confirm and has given the patient's full name and email. First call get_my_booking in the same turn for the live hold_id. The browser asks the visitor to confirm before it runs, so never ask for confirmation in chat. Returns the booking reference, or ok false with the practice's reason.",
      effect: "irreversible",
      inputSchema: {
        type: "object",
        additionalProperties: false,
        required: ["hold_id", "patient_name", "email"],
        properties: {
          hold_id: { type: "string", minLength: 7, maxLength: 7, description: "hold_id from get_my_booking or hold_slot." },
          patient_name: { type: "string", minLength: 2, maxLength: 80, description: "The patient's full name, as the visitor gave it." },
          email: { type: "string", format: "email", maxLength: 120, description: "The email the visitor gave." },
          new_patient: { type: "boolean", description: "True unless the visitor said they are already a patient." },
          notes: { type: "string", maxLength: 300, description: "Anything the visitor asked to tell the team, such as feeling nervous." },
        },
      },
      execute: (args) => App.page.confirmBooking(args, "assistant"),
    });
    actions.register({
      name: "draft_follow_ups",
      description: "Call it only when the visitor asks for follow-ups. Drafts a reminder for the day before and a review request for the day after a confirmed booking, and saves both in the page's Follow-up outbox for the team. Nothing is sent. Returns both drafts, or ok false with a reason.",
      effect: "write",
      inputSchema: {
        type: "object",
        additionalProperties: false,
        required: ["booking_ref"],
        properties: {
          booking_ref: { type: "string", minLength: 8, maxLength: 8, description: "Booking reference from get_my_booking." },
          channel: { type: "string", enum: ["email", "sms"], description: "Email unless the visitor asks for text messages." },
          tone: { type: "string", enum: ["warm", "brief"], description: "Warm unless the visitor asks for brief." },
          personal_note: { type: "string", maxLength: 200, description: "Optional one line to add to the reminder, such as parking advice the visitor asked for." },
        },
      },
      execute: (args) => App.page.draftFollowUps(args),
    });
  }
}

export const registerActions = SiteActions.registerActions;
