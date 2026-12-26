// POST /demo-llm/v1/chat/completions: this site's default router (agent-manifest.json
// llm_router.base_url, "mock": true). A deterministic scripted stand-in for an LLM in the
// OpenAI chat-completions format, so the agent network runs with no key. The agents
// themselves still run in the visitor's browser; this only answers model calls.
import { scriptedStep, sseEvents } from "../../../../../../shared/demo-model.js";

const MAX_BODY = 512 * 1024;
const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

export async function onRequestPost({ request }) {
  const length = Number(request.headers.get("content-length") || 0);
  if (length > MAX_BODY) return new Response("Request too large for the demo router.", { status: 413, headers: { "Content-Type": "text/plain" } });
  let body;
  try {
    body = await request.json();
  } catch {
    return new Response(JSON.stringify({ error: { message: "Body must be JSON." } }), { status: 400, headers: { "Content-Type": "application/json" } });
  }
  const step = scriptedStep(body);
  const events = sseEvents(step);
  const encoder = new TextEncoder();
  if (!body.stream) {
    const message = step.call
      ? { role: "assistant", content: null, tool_calls: [{ id: "call_demo", type: "function", function: { name: step.call.name, arguments: JSON.stringify(step.call.args || {}) } }] }
      : { role: "assistant", content: step.content };
    return Response.json({ id: "chatcmpl-demo", object: "chat.completion", model: events[0].model, choices: [{ index: 0, message, finish_reason: step.call ? "tool_calls" : "stop" }] }, { headers: { "X-Nsdeploy-LLM-Route": "mock" } });
  }
  const { readable, writable } = new TransformStream();
  const writer = writable.getWriter();
  (async () => {
    for (const event of events) {
      await writer.write(encoder.encode(`data: ${JSON.stringify(event)}\n\n`));
      if (!step.call) await sleep(14);
    }
    await writer.write(encoder.encode("data: [DONE]\n\n"));
    await writer.close();
  })();
  return new Response(readable, {
    headers: {
      "Content-Type": "text/event-stream; charset=utf-8",
      "Cache-Control": "no-store",
      "X-Nsdeploy-LLM-Route": "mock",
    },
  });
}

export function onRequestGet() {
  return new Response("POST an OpenAI chat-completions request here. This is AgentDesk's scripted demo router.", { headers: { "Content-Type": "text/plain" } });
}
