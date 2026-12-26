// Unit tests for the scripted demo router (node --test tests/demo-model.test.mjs).
import test from "node:test";
import assert from "node:assert/strict";
import { scriptedStep, sseEvents, Parse } from "../shared/demo-model.js";

const tool = (name) => ({ type: "function", function: { name } });
const receptionist = "You are the receptionist on the Oakwood Family Dental website, a family dental practice.";

test("parses booking requests", () => {
  assert.deepEqual(Parse.slotArgs("Find me a check up on Thursday morning"), { service: "checkup", part_of_day: "morning", day: "thursday" });
  assert.equal(Parse.slotArgs("hygiene clean on 2027-01-05").date, "2027-01-05");
  assert.equal(Parse.name("Confirm it for Ada Lovelace, ada@example.com"), "Ada Lovelace");
  assert.equal(Parse.email("Confirm it for Ada Lovelace, ada@example.com"), "ada@example.com");
});

test("receptionist reads practice info before answering", () => {
  const step = scriptedStep({ messages: [{ role: "system", content: receptionist }, { role: "user", content: "What are your hours?" }], tools: [tool("website_get_practice_info"), tool("booking_desk")] });
  assert.equal(step.call.name, "website_get_practice_info");
});

test("receptionist delegates booking jobs to the booking desk", () => {
  const step = scriptedStep({ messages: [{ role: "system", content: receptionist }, { role: "user", content: "Hold a check up on Friday" }], tools: [tool("website_get_practice_info"), tool("booking_desk")] });
  assert.deepEqual(step.call, { name: "booking_desk", args: { request: "Hold a check up on Friday" } });
});

test("partner context books through the bridge write after find_slots", () => {
  const body = {
    messages: [
      { role: "system", content: receptionist },
      { role: "user", content: "Please find and book a check up for 1 adult on 2027-01-05, morning." },
      { role: "assistant", tool_calls: [{ id: "1", function: { name: "website_find_slots", arguments: "{}" } }] },
      { role: "tool", name: "website_find_slots", content: JSON.stringify({ status: "succeeded", result: { ok: true, service: "Check up", slots: [{ slot_id: "S-20270105-0900-okafor" }] } }) },
    ],
    tools: [tool("website_find_slots"), tool("website_book_appointment")],
  };
  assert.deepEqual(scriptedStep(body).call, { name: "website_book_appointment", args: { slot_id: "S-20270105-0900-okafor", service: "checkup" } });
});

test("unknown agents get a plain refusal and tools not on offer are never called", () => {
  assert.match(scriptedStep({ messages: [{ role: "system", content: "other" }, { role: "user", content: "hi" }] }).content, /only knows the AgentDesk agents/);
  const step = scriptedStep({ messages: [{ role: "system", content: receptionist }, { role: "user", content: "hours?" }], tools: [] });
  assert.match(step.content, /not available/);
});

test("SSE events follow the chat-completions chunk format", () => {
  const events = sseEvents({ call: { name: "x", args: { a: 1 } } });
  assert.equal(events.at(-1).choices[0].finish_reason, "tool_calls");
  assert.equal(events[0].choices[0].delta.tool_calls[0].function.arguments, '{"a":1}');
});
