// Small page helpers shared by both AgentDesk sites. They never touch the runtime's code:
// they only read its public engine flags and drive its chat box like a visitor would.
export class PageExtras {
  /**
   * Keep the house style (no long dashes) in text the runtime writes into the assistant.
   * The runtime is copied unchanged, so this rewrites its visible text nodes instead.
   */
  static normalizeDashes(root) {
    if (!root || typeof MutationObserver === "undefined") return;
    const fix = (node) => {
      const text = node.nodeValue;
      if (!text || !/[–—]/.test(text)) return;
      node.nodeValue = text
        .replace(/(\d)\s*–\s*(\d)/g, "$1 to $2")
        .replace(/\s*[–—]\s*/g, ", ");
    };
    const walk = (node) => {
      if (node.nodeType === Node.TEXT_NODE) return fix(node);
      if (node.nodeType !== Node.ELEMENT_NODE || node.tagName === "TEXTAREA" || node.tagName === "INPUT") return;
      const walker = document.createTreeWalker(node, NodeFilter.SHOW_TEXT);
      for (let current = walker.nextNode(); current; current = walker.nextNode()) fix(current);
    };
    walk(root);
    new MutationObserver((records) => {
      for (const record of records) {
        if (record.type === "characterData") fix(record.target);
        for (const added of record.addedNodes) walk(added);
      }
    }).observe(root, { subtree: true, childList: true, characterData: true });
  }

  /** Show which inference path the chat uses: the scripted demo router or a real model. */
  static modeBadge(engine) {
    const badge = document.querySelector("#mode-badge");
    if (!badge) return;
    const update = () => {
      const demo = !!engine.mockLLM;
      badge.textContent = demo ? "Demo mode: scripted router, no key needed" : "Live mode: your own model and key";
      badge.dataset.mode = demo ? "demo" : "live";
    };
    update();
    setInterval(update, 1500);
  }

  /** Sample prompt buttons type into the runtime's chat box and send. */
  static wirePrompts() {
    for (const button of document.querySelectorAll("[data-prompt]")) {
      button.addEventListener("click", () => {
        const input = document.querySelector("#ns-input");
        const send = document.querySelector("#ns-send");
        if (!input || !send) return;
        input.value = button.dataset.prompt;
        input.dispatchEvent(new Event("input", { bubbles: true }));
        send.click();
        document.querySelector("#assistant")?.scrollIntoView({ behavior: "smooth", block: "start" });
      });
    }
  }
}
