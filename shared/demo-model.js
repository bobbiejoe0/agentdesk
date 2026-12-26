// AgentDesk demo router: a deterministic, scripted stand-in for an LLM.
//
// Each site publishes it as its default router in agent-manifest.json
// (llm_router.base_url, with "mock": true), so the open agent network runs end to end
// with no key and no cost. It speaks the OpenAI chat-completions wire format, so the
// browser runtime treats it exactly like a real provider: the runtime still parses and
// validates the network, builds the tool list, calls site actions, asks for consent and
// confirmation, and loads partner networks. Only the "thinking" is scripted.
//
// It never sees or needs a key. It only reads the request the runtime sends: the agent's
// system instructions, the visitor or caller message, the tools on offer and the tool
// results so far. A visitor who adds their own key in AI model settings switches the
// same network to a real model.

const MODEL_NAME = "agentdesk-demo-router (scripted, neuro-san-mock compatible)";

// ---------------------------------------------------------------- message helpers

function textOf(content) {
  if (typeof content === "string") return content;
  if (Array.isArray(content)) return content.map((part) => part?.text || "").join(" ");
  return content ? JSON.stringify(content) : "";
}

/** Parse a tool result into the most useful shape: the action's result, an agent's text, or text. */
function parseResult(content) {
  const raw = textOf(content);
  let value = raw;
  try { value = JSON.parse(raw); } catch { return { kind: "text", text: raw, raw }; }
  if (value && typeof value === "object") {
    if (value.status === "cancelled") return { kind: "cancelled", value, raw };
    if (value.status === "unknown") return { kind: "unknown", value, raw };
    if ("result" in value && value.status) return { kind: "action", value: value.result, status: value.status, raw };
    if (typeof value.text === "string") return { kind: "text", text: value.text, value, raw };
  }
  return { kind: "json", value, raw };
}

function turnState(body) {
  const messages = Array.isArray(body?.messages) ? body.messages : [];
  const tools = (body?.tools || []).map((tool) => tool?.function?.name).filter(Boolean);
  const system = messages.filter((m) => m.role === "system").map((m) => textOf(m.content)).join("\n");
  let lastUser = -1;
  messages.forEach((m, i) => { if (m.role === "user") lastUser = i; });
  const userText = lastUser >= 0 ? textOf(messages[lastUser].content) : "";
  const calls = [];
  const results = {};
  for (const m of messages.slice(lastUser + 1)) {
    if (m.role === "assistant" && Array.isArray(m.tool_calls)) {
      for (const call of m.tool_calls) calls.push(call.function?.name);
    }
    if (m.role === "tool") {
      const name = m.name || calls[calls.length - 1];
      results[name] = parseResult(m.content);
    }
  }
  return { tools, system, userText, calls, results, has: (name) => tools.includes(name), called: (name) => calls.includes(name) };
}

const call = (name, args = {}) => ({ call: { name, args } });
const say = (content) => ({ content });

// ---------------------------------------------------------------- text understanding

const WEEKDAYS = ["sunday", "monday", "tuesday", "wednesday", "thursday", "friday", "saturday"];

export const Parse = {
  service(text) {
    const t = text.toLowerCase();
    if (/emergenc|toothache|tooth ache|severe pain|swell|abscess/.test(t)) return "emergency";
    if (/nervous|anxious|scared|afraid|phobi/.test(t)) return "nervous";
    if (/whiten/.test(t)) return "whitening";
    if (/hygien|clean|scale|polish/.test(t)) return "hygiene";
    if (/fill|repair|chipped|cavity|decay/.test(t)) return "filling";
    if (/child|kid|son\b|daughter|toddler|baby/.test(t)) return "children";
    return "checkup";
  },
  date(text) {
    const match = /\b(20\d{2}-\d{2}-\d{2})\b/.exec(text);
    return match ? match[1] : null;
  },
  day(text) {
    const t = text.toLowerCase();
    if (/\btoday\b/.test(t)) return "today";
    if (/\btomorrow\b/.test(t)) return "tomorrow";
    for (const day of WEEKDAYS) if (new RegExp(`\\b${day}`).test(t)) return day === "sunday" ? "monday" : day;
    return null;
  },
  part(text) {
    const t = text.toLowerCase();
    if (/morning|\bam\b|early/.test(t)) return "morning";
    if (/afternoon|lunch|midday/.test(t)) return "afternoon";
    if (/evening|after work|late|night/.test(t)) return "evening";
    return "any";
  },
  email(text) {
    const match = /[^\s@,;<>()]+@[^\s@,;<>()]+\.[a-z]{2,}/i.exec(text);
    return match ? match[0].replace(/[.,]+$/, "") : null;
  },
  name(text) {
    const patterns = [
      /\b(?:for|name is|patient is|patient:|name:)\s+([A-Z][a-zA-Z'-]+(?:\s+[A-Z][a-zA-Z'-]+){1,3})/,
      /^([A-Z][a-zA-Z'-]+(?:\s+[A-Z][a-zA-Z'-]+){1,3}),/,
    ];
    for (const pattern of patterns) {
      const match = pattern.exec(text);
      if (match) return match[1].trim();
    }
    return null;
  },
  slotArgs(text) {
    const args = { service: Parse.service(text), part_of_day: Parse.part(text) };
    const date = Parse.date(text);
    const day = Parse.day(text);
    if (date) args.date = date;
    else if (day) args.day = day;
    return args;
  },
};

const STOP = new Set("a an the i we you me my our your is are do does can could would should to of for in on at and or with how what when where who which it its be have has any there this that please about".split(" "));
function words(text) {
  return text.toLowerCase().replace(/[^a-z0-9\s]/g, " ").split(/\s+/).filter((w) => w.length > 2 && !STOP.has(w));
}

function clock(time) {
  const [h, m] = String(time).split(":").map(Number);
  const suffix = h >= 12 ? "pm" : "am";
  const h12 = ((h + 11) % 12) + 1;
  return m ? `${h12}:${String(m).padStart(2, "0")}${suffix}` : `${h12}${suffix}`;
}

// ---------------------------------------------------------------- Oakwood Family Dental

function answerFromPractice(question, info) {
  const q = question.toLowerCase();
  const parts = [];
  const practice = info.practice || {};
  const services = info.services || [];
  const named = services.filter((s) => {
    const key = s.id === "checkup" ? /check ?-?up/ : s.id === "children" ? /child|kid/ : s.id === "filling" ? /fill|repair/ : new RegExp(s.id.slice(0, 6));
    return key.test(q);
  });

  if (/deposit|pay online|online pay|pay.*online|card details|prepay/.test(q)) {
    parts.push(`We cannot take online payment or deposits. ${info.policies.find((p) => p.id === "payment")?.text || ""}`);
  }
  if (/insur|bupa|axa|vitality|simplyhealth|denplan/.test(q)) parts.push(info.policies.find((p) => p.id === "insurance").text);
  if (/nhs/.test(q)) parts.push(info.faqs.find((f) => /NHS/.test(f.q)).a);
  if (/hour|open|close|when are you|weekend|saturday|sunday|late/.test(q)) {
    const day = WEEKDAYS.find((d) => q.includes(d));
    if (day) {
      const row = info.hours.find((h) => h.day.toLowerCase() === day);
      parts.push(`**${row.day}:** ${row.hours}.${day !== "saturday" && day !== "sunday" ? " No appointments from 1pm to 2pm." : ""}`);
    } else {
      parts.push(`**Opening hours**\n${info.hours.map((h) => `- ${h.day}: ${h.hours}`).join("\n")}\n\n${info.lunch}`);
    }
  }
  if (/price|cost|how much|fee|charge|expensive|gbp|£/.test(q) || (named.length && !parts.length && !/nervous|anxious/.test(q))) {
    const list = named.length ? named : services;
    parts.push(list.map((s) => `- **${s.name}:** ${s.price}, ${s.minutes} minutes. ${named.length ? s.description : ""}`.trim()).join("\n"));
  }
  if (/where|address|located|location|parking|park|station|tube|train|bus|direction|get there|step free|wheelchair|access/.test(q)) {
    parts.push(`We are at **${practice.address}**. ${practice.transport} ${/access|wheelchair|step/.test(q) ? practice.accessibility : ""}`.trim());
  }
  if (/phone|call|contact|email|reach/.test(q)) parts.push(`Call **${practice.phone}** or email ${practice.email}.`);
  if (/cancel|change|reschedul|move my/.test(q)) parts.push(info.policies.find((p) => p.id === "cancellation").text);
  if (/\bpay\b|paying|card|cash|finance|instal/.test(q) && !parts.some((p) => p.includes("private practice"))) parts.push(info.policies.find((p) => p.id === "payment").text);
  if (/new patient|register|first visit|join/.test(q)) parts.push(info.policies.find((p) => p.id === "new_patients").text);
  if (/dentist|doctor|team|who will|clinician|hygienist|speak|language|yoruba|hindi/.test(q)) {
    parts.push(info.clinicians.map((c) => `- **${c.name}**, ${c.role}: ${c.bio}`).join("\n"));
  }
  // FAQ by word overlap, for everything else (nervous patients, children, whitening...).
  const qWords = new Set(words(q));
  let best = null;
  for (const faq of info.faqs || []) {
    const overlap = words(faq.q).filter((w) => qWords.has(w) || [...qWords].some((x) => x.length > 4 && w.startsWith(x.slice(0, 5)))).length;
    if (overlap >= 1 && (!best || overlap > best.overlap)) best = { faq, overlap };
  }
  if (best && !parts.some((p) => p.includes(best.faq.a))) parts.push(best.faq.a);
  if (!parts.length) {
    return `I can help with Oakwood Family Dental's services and prices, opening hours, our team, policies, and booking. I could not find that on our page, so I will not guess. Please call **${practice.phone}** and the team will help.`;
  }
  return parts.join("\n\n");
}

function slotLines(slots, n = 4) {
  return slots.slice(0, n).map((s) => `- ${s.day.replace(/ \d{4}$/, "")}, **${clock(s.time)}** with ${s.clinician.replace(/ \(.*\)$/, "")}`).join("\n");
}

function receptionist(s) {
  const text = s.userText;
  const t = text.toLowerCase();

  // Called by another site's assistant: book in one go through the shared bridge write.
  if (s.has("website_book_appointment")) {
    if (!s.called("website_find_slots")) return call("website_find_slots", Parse.slotArgs(text));
    const found = s.results.website_find_slots;
    const result = found?.value;
    if (found?.kind !== "action" || !result?.ok) return say(`Oakwood Family Dental could not search: ${result?.reason || found?.text || "no result"}`);
    if (!result.slots?.length) return say(`Oakwood Family Dental has no free ${result.service} time for that request. ${result.note}`);
    if (!s.called("website_book_appointment")) {
      return call("website_book_appointment", { slot_id: result.slots[0].slot_id, service: Parse.slotArgs(text).service });
    }
    const booked = s.results.website_book_appointment;
    if (booked?.kind === "action" && booked.value?.ok) {
      const a = booked.value.appointment;
      return say(`Booked at Oakwood Family Dental: ${a.service}, ${a.day} at ${clock(a.time)} (${a.date} ${a.time}), with ${a.clinician}. Price ${a.price}, paid at the visit. Address: ${booked.value.address}. ${booked.value.arrive} The booking reference is shown to the visitor privately.`);
    }
    if (booked?.kind === "cancelled" || (booked?.kind === "action" && booked.value?.ok === false)) {
      return say(`Not booked. ${booked.value?.reason || "The visitor declined, so nothing was booked."}`);
    }
    return say(`The booking outcome is unknown: ${booked?.text || "no answer from the booking window"}. Please check Oakwood Family Dental's page before trying again.`);
  }

  const wantsFollowUp = /remind|review|follow.?up|draft|thank.?you (note|message)/.test(t);
  const wantsBookingJob = /\bhold\b|\bbook\b|reserve|confirm|release|drop the|let it go|appointment for/.test(t) || !!Parse.email(text);
  const wantsAvailability = /\bfree\b|available|availability|slots?\b|openings|when can i|next appointment/.test(t);

  if (wantsFollowUp) {
    if (!s.called("follow_up_desk")) return call("follow_up_desk", { request: text });
    return say(s.results.follow_up_desk?.text || "The follow-up desk did not answer.");
  }
  if (wantsBookingJob) {
    if (!s.called("booking_desk")) return call("booking_desk", { request: text });
    return say(s.results.booking_desk?.text || "The booking desk did not answer.");
  }
  if (wantsAvailability) {
    if (!s.called("website_find_slots")) return call("website_find_slots", Parse.slotArgs(text));
    const result = s.results.website_find_slots?.value;
    if (!result?.ok) return say(result?.reason || "I could not read the calendar.");
    if (!result.slots.length) return say(result.note);
    return say(`Free ${result.service} times:\n${slotLines(result.slots)}\n\n${result.note} Say "hold the first one" and I will hold it for 10 minutes.`);
  }
  if (!s.called("website_get_practice_info")) return call("website_get_practice_info");
  const info = s.results.website_get_practice_info?.value;
  if (!info?.practice) return say("I could not read the practice information just now. Please try again or call 020 7946 0527.");
  return say(answerFromPractice(text, info));
}

function bookingDesk(s) {
  const text = s.userText;
  const t = text.toLowerCase();
  if (/release|drop the|let it go|cancel the hold|don't hold|do not hold/.test(t)) {
    if (!s.called("website_release_hold")) return call("website_release_hold");
    const r = s.results.website_release_hold?.value;
    return say(r?.released ? `Released the hold on ${r.released.service}, ${r.released.day} at ${clock(r.released.time)}. Nothing was booked.` : r?.note || "Released.");
  }
  const email = Parse.email(text);
  if (/confirm|book it|go ahead/.test(t) || email) {
    const name = Parse.name(text);
    if (!name || !email) return say(`To confirm I need the patient's full name and email. Missing: ${[!name && "full name", !email && "email"].filter(Boolean).join(" and ")}. Nothing changed.`);
    if (!s.called("website_get_my_booking")) return call("website_get_my_booking");
    const mine = s.results.website_get_my_booking?.value;
    if (!mine?.hold) return say("There is no live hold to confirm. Holds last 10 minutes. Ask me to find and hold a time first.");
    if (!s.called("website_confirm_booking")) {
      return call("website_confirm_booking", { hold_id: mine.hold.hold_id, patient_name: name, email, new_patient: !/existing patient|already a patient|returning/.test(t) });
    }
    const done = s.results.website_confirm_booking;
    if (done?.kind === "cancelled") return say("The visitor chose not to book in the confirmation dialog. Nothing was booked and the hold stays until it expires.");
    if (done?.kind === "action" && done.value?.ok) {
      const a = done.value.appointment;
      return say(`Booked. Reference **${done.value.reference}**: ${a.service} on ${a.day} at ${clock(a.time)} with ${a.clinician}, ${a.price}. ${done.value.arrive}`);
    }
    if (done?.kind === "action") return say(`Not booked: ${done.value?.reason}`);
    return say(`The booking did not go through: ${done?.text || "unknown outcome"}. Please check the booking panel on the page before trying again.`);
  }
  if (!s.called("website_find_slots")) return call("website_find_slots", Parse.slotArgs(text));
  const found = s.results.website_find_slots?.value;
  if (!found?.ok) return say(`Could not search: ${found?.reason || s.results.website_find_slots?.text}`);
  if (!found.slots.length) return say(found.note);
  if (!s.called("website_hold_slot")) return call("website_hold_slot", { slot_id: found.slots[0].slot_id, service: Parse.service(text) });
  const held = s.results.website_hold_slot?.value;
  if (!held?.ok) return say(`Could not hold it: ${held?.reason || s.results.website_hold_slot?.text}`);
  const a = held.appointment;
  const others = found.slots.slice(1, 4).map((x) => `${x.day.split(" ").slice(0, 3).join(" ")} ${clock(x.time)}`).join("; ");
  return say(`Holding **${a.service}** on **${a.day} at ${clock(a.time)}** with ${a.clinician}, ${a.price}, for ${held.held_for_minutes} minutes. It is highlighted on the page. ${found.note.startsWith("Nothing free") ? found.note + " " : ""}To confirm, I need the patient's full name and email.${others ? ` Other free times: ${others}.` : ""}`);
}

function followUpDesk(s) {
  const text = s.userText;
  if (!s.called("website_get_my_booking")) return call("website_get_my_booking");
  const mine = s.results.website_get_my_booking?.value;
  const bookings = mine?.bookings || [];
  if (!bookings.length) return say("There is no confirmed booking on this page yet, so there is nothing to follow up. Book a time first.");
  const ref = (/OD-[A-Z0-9]{5}/.exec(text) || [])[0];
  const booking = bookings.find((b) => b.reference === ref) || bookings[bookings.length - 1];
  if (!s.called("website_draft_follow_ups")) {
    return call("website_draft_follow_ups", {
      booking_ref: booking.reference,
      channel: /\bsms\b|text message|\btext\b|whatsapp/i.test(text) ? "sms" : "email",
      tone: /brief|short/i.test(text) ? "brief" : "warm",
    });
  }
  const d = s.results.website_draft_follow_ups?.value;
  if (!d?.ok) return say(`Could not draft: ${d?.reason}`);
  return say(`Drafted for ${d.reference} (${d.channel}), saved in the Follow-up outbox, not sent.\n\n**Reminder, to send on ${d.reminder.send_on}:**\n\n${d.reminder.text}\n\n**Review request, to send on ${d.review_request.send_on}:**\n\n${d.review_request.text}`);
}

// ---------------------------------------------------------------- Lagos Concierge

function partnerTool(s) {
  return s.tools.find((name) => /oakwood/.test(name) && !name.startsWith("website_"));
}

function concierge(s) {
  const text = s.userText;
  const t = text.toLowerCase();
  const wantsDental = /dent|teeth|tooth|check ?-?up|hygien|clean|whiten|oakwood/.test(t);
  const wantsPlan = /plan|itinerar|schedule|trip|what.*booked|agenda/.test(t);
  const wantsPartners = /partner|agent site|discover|who can you|which sites|network/.test(t);

  if (wantsDental) {
    if (!s.called("website_get_trip_plan")) return call("website_get_trip_plan");
    const plan = s.results.website_get_trip_plan?.value;
    const tool = partnerTool(s);
    if (!tool) return say("I cannot reach a dental partner from here right now.");
    if (!s.called(tool)) {
      const args = Parse.slotArgs(text);
      const when = args.date || (args.day ? args.day : plan?.trip?.first_full_day || "the first free day");
      const service = { checkup: "check up", hygiene: "hygiene clean", children: "children's check up", filling: "filling", whitening: "whitening consultation", nervous: "nervous patient consultation", emergency: "emergency appointment" }[args.service];
      const part = args.part_of_day !== "any" ? `, ${args.part_of_day}` : "";
      return call(tool, { request: `Please find and book a ${service} for 1 adult on ${when}${part}. Visitor stays in Richmond.` });
    }
    const reply = s.results[tool];
    const replyText = reply?.text || reply?.raw || "";
    if (!replyText || /^(The user declined|Skipped|Error from)/.test(replyText)) {
      return say(`Oakwood Family Dental did not answer: ${replyText || "no reply"}. Nothing was booked. You can book directly on ${plan?.partners?.[0]?.page || "their site"}.`);
    }
    const booked = /^Booked at Oakwood Family Dental: (.+?), (.+?) at ([0-9:apm]+) \((\d{4}-\d{2}-\d{2}) (\d{2}:\d{2})\), with (.+?)\. Price/.exec(replyText);
    if (booked && !s.called("trip_planner")) {
      return call("trip_planner", { request: `Add to the plan: ${booked[1]} at Oakwood Family Dental on ${booked[4]} at ${booked[5]}, 14 Kew Road, Richmond TW9 2NA (with ${booked[6]}).` });
    }
    if (booked) {
      return say(`Done. **Oakwood Family Dental**, an agent site in Richmond, booked your ${booked[1].toLowerCase()} for **${booked[2]} at ${booked[3]}** with ${booked[6]}. ${s.results.trip_planner?.text || ""}

Your booking reference is in the private note below. I never saw the patient details: you typed them in Oakwood's own window. Their page: ${plan?.partners?.[0]?.page || "https://agentdesk-oakwood.pages.dev/"}`);
    }
    return say(`Oakwood Family Dental replied: ${replyText}`);
  }
  if (wantsPlan) {
    if (!s.called("website_get_trip_plan")) return call("website_get_trip_plan");
    const plan = s.results.website_get_trip_plan?.value;
    if (!plan?.trip) return say("I could not read your trip plan.");
    return say(`**${plan.trip.title}**, ${plan.trip.dates}.\n\n${plan.items.map((i) => `- ${i.when}: ${i.title}${i.where ? `, ${i.where}` : ""}`).join("\n")}`);
  }
  if (wantsPartners) {
    if (!s.called("website_get_trip_plan")) return call("website_get_trip_plan");
    const plan = s.results.website_get_trip_plan?.value;
    return say(`I work with these agent sites, found by their published agent-manifest.json:\n${(plan?.partners || []).map((p) => `- **${p.name}** (${p.network_url}): ${p.offers}`).join("\n")}\n\nI always ask you before contacting one, and they never see your name or contact details.`);
  }
  return say("I am your Lagos Concierge. I keep your London trip plan and work with partner agent sites. Try: \"Book me a dental check up on the first morning of my trip\", \"What is on my plan?\" or \"Which agent sites do you work with?\"");
}

function tripPlanner(s) {
  const text = s.userText;
  const t = text.toLowerCase();
  if (/remove|delete|drop/.test(t)) {
    if (!s.called("website_get_trip_plan")) return call("website_get_trip_plan");
    const plan = s.results.website_get_trip_plan?.value;
    const item = (plan?.items || []).filter((i) => i.removable).find((i) => t.includes(i.title.toLowerCase().split(" ")[0])) || (plan?.items || []).filter((i) => i.removable).pop();
    if (!item) return say("There is nothing I can remove: only items added in chat can be removed.");
    if (!s.called("website_remove_from_plan")) return call("website_remove_from_plan", { item_id: item.id });
    return say(`Removed ${item.title} from the plan.`);
  }
  const m = /Add to the plan: (.+?) on (\d{4}-\d{2}-\d{2}) at (\d{2}:\d{2}), (.+?) \((.+)\)\.?$/.exec(text);
  if (!s.called("website_add_to_plan")) {
    if (!m) return say("I need a title, a date (YYYY-MM-DD) and a time (HH:MM) to add an item. Nothing changed.");
    return call("website_add_to_plan", { title: m[1], date: m[2], time: m[3], where: m[4], note: `${m[5].charAt(0).toUpperCase()}${m[5].slice(1)}. Booked through the Oakwood Family Dental agent site.` });
  }
  const r = s.results.website_add_to_plan?.value;
  return say(r?.ok ? `Added to your trip plan for ${r.item.when}.` : `Could not add it: ${r?.reason}`);
}

// ---------------------------------------------------------------- dispatch

const AGENTS = [
  { marker: "You are the receptionist on the Oakwood Family Dental website", run: receptionist },
  { marker: "You are the booking desk of the Oakwood Family Dental website", run: bookingDesk },
  { marker: "You are the follow-up desk of the Oakwood Family Dental website", run: followUpDesk },
  { marker: "You are the concierge on the Lagos Concierge website", run: concierge },
  { marker: "You are the trip planner of the Lagos Concierge website", run: tripPlanner },
];

/**
 * Work out the next step for one chat-completions request.
 *
 * :return: {content} for a final answer, or {call: {name, args}} for one tool call.
 */
export function scriptedStep(body) {
  const state = turnState(body);
  const agent = AGENTS.find((a) => state.system.includes(a.marker));
  if (!agent) {
    return say("This demo router only knows the AgentDesk agents. Add your own key in AI model settings to run other networks on a real model.");
  }
  const step = agent.run(state);
  if (step.call && !state.has(step.call.name)) {
    return say(`I would use ${step.call.name}, but it is not available to me here. Nothing changed.`);
  }
  return step;
}

/** The SSE body the runtime reads, as a list of `data:` events. */
export function sseEvents(step, model = MODEL_NAME) {
  const id = `chatcmpl-demo-${Date.now().toString(36)}`;
  const base = { id, object: "chat.completion.chunk", created: Math.floor(Date.now() / 1000), model };
  const events = [];
  if (step.call) {
    events.push({ ...base, choices: [{ index: 0, delta: { role: "assistant", tool_calls: [{ index: 0, id: `call_${Math.random().toString(36).slice(2, 10)}`, type: "function", function: { name: step.call.name, arguments: JSON.stringify(step.call.args || {}) } }] }, finish_reason: null }] });
    events.push({ ...base, choices: [{ index: 0, delta: {}, finish_reason: "tool_calls" }] });
  } else {
    const pieces = String(step.content || "").match(/[\s\S]{1,24}(\s|$)|[\s\S]{1,24}/g) || [""];
    events.push({ ...base, choices: [{ index: 0, delta: { role: "assistant", content: "" }, finish_reason: null }] });
    for (const piece of pieces) events.push({ ...base, choices: [{ index: 0, delta: { content: piece }, finish_reason: null }] });
    events.push({ ...base, choices: [{ index: 0, delta: {}, finish_reason: "stop" }] });
  }
  return events;
}
