// Registers Lagos Concierge's page operations with the agent runtime. Only the names in
// agent-manifest.json "actions.agentTools" become website_<name> tools.
import { App } from "./js/concierge-page.js";

class SiteActions {
  static registerActions(actions) {
    actions.register({
      name: "get_trip_plan",
      description: "Read the visitor's trip plan as the page shows it: today's date, trip dates, where they stay, the first full day in London, every itinerary item with its id, and the partner agent sites this concierge works with (with their pages). Changes nothing. Call it before answering about the trip or a partner.",
      effect: "read",
      inputSchema: { type: "object", properties: {}, additionalProperties: false },
      execute: () => App.page.getTripPlan(),
    });
    actions.register({
      name: "add_to_plan",
      description: "Call it only when the visitor asks, or after a partner confirmed a booking for them. Adds one item to the trip plan on the page. The visitor can remove it. Returns the item, or ok false with a reason.",
      effect: "write",
      inputSchema: {
        type: "object",
        additionalProperties: false,
        required: ["title", "date", "time"],
        properties: {
          title: { type: "string", minLength: 3, maxLength: 120, description: "Short title, such as Check up at Oakwood Family Dental." },
          date: { type: "string", format: "date", description: "YYYY-MM-DD, within the trip." },
          time: { type: "string", minLength: 5, maxLength: 5, description: "24 hour HH:MM." },
          where: { type: "string", maxLength: 160, description: "Address or area." },
          note: { type: "string", maxLength: 240, description: "One line, such as who it is with. Never a booking code." },
        },
      },
      execute: (args) => App.page.addToPlan(args),
    });
    actions.register({
      name: "remove_from_plan",
      description: "Call it only when the visitor asks. Removes one item that the concierge added, by its id from get_trip_plan. Fixed items such as flights cannot be removed.",
      effect: "write",
      inputSchema: {
        type: "object",
        additionalProperties: false,
        required: ["item_id"],
        properties: { item_id: { type: "string", minLength: 3, maxLength: 40, description: "Item id from get_trip_plan." } },
      },
      execute: (args) => App.page.removeFromPlan(args),
    });
  }
}

export const registerActions = SiteActions.registerActions;
