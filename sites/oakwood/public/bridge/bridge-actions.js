// The actions Oakwood Family Dental shares with other agent sites, through its action
// bridge. The build names this file in bridge/agent-manifest.json. When another site's
// assistant calls this site's network, the runtime loads the bridge in a hidden frame on
// this site's origin, which has no page. Only the names in the manifest's
// "actions.agentTools" reach a partner's agents.
import { ClinicStore } from "../js/clinic-store.js";
import { BookingWindow } from "./booking-window.js";

const DAY_ENUM = ["any", "today", "tomorrow", "monday", "tuesday", "wednesday", "thursday", "friday", "saturday"];

class BridgeActions {
  /**
   * Every site on the web. Both reads return only what the public page already shows:
   * the practice facts and the free times in the booking widget. Writes never use it.
   */
  static EVERY_SITE = ["*"];

  static registerActions(actions) {
    actions.register({
      name: "get_practice_info",
      description: "Read Oakwood Family Dental's public facts: today's date, address, phone, transport, opening hours, services with prices and durations, clinicians, policies, FAQs and what the practice cannot do. Changes nothing. Call it before answering any question about the practice.",
      effect: "read",
      availability: "bridge",
      callerOrigins: BridgeActions.EVERY_SITE,
      inputSchema: { type: "object", properties: {}, additionalProperties: false },
      execute: () => new ClinicStore({ persist: false }).practiceInfo(),
    });
    actions.register({
      name: "find_slots",
      description: "Find free appointment times for one service in the next 14 days. Changes nothing. Give either an exact date (YYYY-MM-DD) or a day word. Returns up to 6 slots, each with a slot_id, or ok false with the practice's reason (for example emergencies are booked by phone).",
      effect: "read",
      availability: "bridge",
      callerOrigins: BridgeActions.EVERY_SITE,
      inputSchema: {
        type: "object",
        additionalProperties: false,
        required: ["service"],
        properties: {
          service: { type: "string", enum: ClinicStore.serviceIds(), description: "Service id, such as checkup or hygiene." },
          date: { type: "string", format: "date", description: "Exact date, YYYY-MM-DD." },
          day: { type: "string", enum: DAY_ENUM, description: "A day word, used when date is left out." },
          part_of_day: { type: "string", enum: ["any", "morning", "afternoon", "evening"], description: "Part of the day." },
          clinician: { type: "string", enum: ["okafor", "hale", "patel"], description: "Optional clinician id." },
        },
      },
      // A fresh store, as a fresh page would have. The booking window checks the slot
      // again against this site's own saved bookings before it books.
      execute: (args) => new ClinicStore().findSlots(args),
    });
    actions.register(BookingWindow.definition());
  }
}

export const registerActions = BridgeActions.registerActions;
