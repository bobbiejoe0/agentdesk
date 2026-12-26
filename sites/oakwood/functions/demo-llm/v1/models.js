// GET /demo-llm/v1/models: the one "model" the scripted demo router offers.
export function onRequestGet() {
  return Response.json({ object: "list", data: [{ id: "alibaba/qwen3.8-flash", object: "model", owned_by: "agentdesk-demo-router" }, { id: "mock-1", object: "model", owned_by: "agentdesk-demo-router" }] });
}
