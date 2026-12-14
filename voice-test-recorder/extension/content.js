(() => {
  if (window.__voiceTestContentInitialized) {
    return;
  }
  window.__voiceTestContentInitialized = true;

  let isRecording = false;
  let eventSequence = 0;

  function syncRecordingFlag(state) {
    isRecording = state?.status === "recording";
  }

  chrome.storage.local.get(["recordingState"], (result) => {
    syncRecordingFlag(result.recordingState);
  });

  chrome.storage.onChanged.addListener((changes, areaName) => {
    if (areaName === "local" && changes.recordingState) {
      syncRecordingFlag(changes.recordingState.newValue);
    }
  });

  function truncate(str, maxLen) {
    if (!str) return "";
    const normalized = String(str).replace(/\s+/g, " ").trim();
    if (normalized.length <= maxLen) return normalized;
    return `${normalized.slice(0, maxLen - 1)}…`;
  }

  function sanitizeOuterHtml(el, isPassword) {
    let html = el.outerHTML || "";
    if (isPassword) {
      html = html.replace(/value\s*=\s*(['"]).*?\1/gi, 'value="***MASKED***"');
    }
    return truncate(html, 300);
  }

  function escapeCssIdent(value) {
    if (typeof CSS !== "undefined" && typeof CSS.escape === "function") {
      return CSS.escape(value);
    }
    return String(value).replace(/([^\w-])/g, "\\$1");
  }

  function buildCssSelector(el) {
    if (!(el instanceof Element)) return "";
    const testId =
      el.getAttribute("data-testid") ||
      el.getAttribute("data-test-id") ||
      el.getAttribute("data-test");
    if (testId) {
      return `[data-testid="${testId.replace(/"/g, '\\"')}"]`;
    }
    if (el.id) {
      return `#${escapeCssIdent(el.id)}`;
    }
    const nameAttr = el.getAttribute("name");
    if (nameAttr) {
      const tag = el.tagName.toLowerCase();
      return `${tag}[name="${nameAttr.replace(/"/g, '\\"')}"]`;
    }

    const parts = [];
    let current = el;
    let depth = 0;
    while (current && current.nodeType === Node.ELEMENT_NODE && depth < 5) {
      let part = current.tagName.toLowerCase();
      if (current.id) {
        parts.unshift(`#${escapeCssIdent(current.id)}`);
        break;
      }
      const parent = current.parentElement;
      if (parent) {
        const siblings = Array.from(parent.children).filter(
          (child) => child.tagName === current.tagName
        );
        if (siblings.length > 1) {
          const index = siblings.indexOf(current) + 1;
          part += `:nth-of-type(${index})`;
        }
      }
      parts.unshift(part);
      current = parent;
      depth += 1;
    }
    return parts.join(" > ");
  }

  function resolveSemanticTarget(rawTarget) {
    if (!(rawTarget instanceof Element)) return null;
    const interactiveAncestor = rawTarget.closest(
      'button, a, [role="button"], [role="link"], [role="menuitem"], [role="tab"], [data-testid], input, select, textarea, label'
    );
    return interactiveAncestor || rawTarget;
  }

  function isPasswordField(el) {
    if (!(el instanceof HTMLInputElement)) return false;
    return (el.type || "").toLowerCase() === "password";
  }

  function extractElementValue(el) {
    if (el instanceof HTMLInputElement) {
      if (isPasswordField(el)) return "***MASKED***";
      const type = (el.type || "").toLowerCase();
      if (type === "checkbox" || type === "radio") {
        return el.checked ? el.value || "checked" : "unchecked";
      }
      return el.value ?? "";
    }
    if (el instanceof HTMLTextAreaElement) {
      return el.value ?? "";
    }
    if (el instanceof HTMLSelectElement) {
      const selected = el.options[el.selectedIndex];
      return selected ? `${el.value} (${selected.text})` : el.value ?? "";
    }
    return null;
  }

  function buildElementMeta(el) {
    const isPassword = isPasswordField(el);
    const dataTestId =
      el.getAttribute("data-testid") ||
      el.getAttribute("data-test-id") ||
      el.getAttribute("data-test") ||
      null;
    const ariaLabel = el.getAttribute("aria-label") || null;
    const placeholder = el.getAttribute("placeholder") || null;
    const role = el.getAttribute("role") || null;
    const rawText =
      el instanceof HTMLInputElement && (el.type === "submit" || el.type === "button")
        ? el.value
        : el.innerText || el.textContent || "";

    return {
      tagName: el.tagName.toLowerCase(),
      id: el.id || null,
      name: el.getAttribute("name") || null,
      dataTestId,
      ariaLabel,
      placeholder,
      role,
      inputType: el instanceof HTMLInputElement ? (el.type || "text").toLowerCase() : null,
      innerText: isPassword ? "" : truncate(rawText, 100),
      cssSelector: buildCssSelector(el),
      outerHTML: sanitizeOuterHtml(el, isPassword),
    };
  }

  function emitEvent(eventType, targetEl, explicitValue = null) {
    if (!isRecording || !(targetEl instanceof Element)) return;

    eventSequence += 1;
    const eventId = `evt_${Date.now()}_${eventSequence}_${Math.random().toString(36).slice(2, 7)}`;
    const value = explicitValue !== null ? explicitValue : extractElementValue(targetEl);

    chrome.runtime.sendMessage(
      {
        type: "RECORD_DOM_EVENT",
        payload: {
          eventId,
          clientEpochMs: Date.now(),
          eventType,
          url: window.location.href,
          value,
          elementMeta: buildElementMeta(targetEl),
        },
      },
      () => {
        // Ignore transient channel closure during fast navigation
        void chrome.runtime.lastError;
      }
    );
  }

  document.addEventListener(
    "click",
    (event) => {
      if (!isRecording) return;
      const target = resolveSemanticTarget(event.target);
      if (!target) return;

      // Avoid recording redundant focus clicks on text-entry controls; their change event carries the value
      if (
        (target instanceof HTMLInputElement &&
          !["button", "submit", "reset", "checkbox", "radio"].includes((target.type || "").toLowerCase())) ||
        target instanceof HTMLTextAreaElement ||
        target instanceof HTMLSelectElement
      ) {
        return;
      }

      emitEvent("click", target, null);
    },
    true
  );

  document.addEventListener(
    "change",
    (event) => {
      if (!isRecording) return;
      const target = event.target;
      if (
        !(target instanceof HTMLInputElement) &&
        !(target instanceof HTMLSelectElement) &&
        !(target instanceof HTMLTextAreaElement)
      ) {
        return;
      }
      emitEvent("change", target);
    },
    true
  );

  document.addEventListener(
    "submit",
    (event) => {
      if (!isRecording) return;
      const form = event.target instanceof HTMLFormElement ? event.target : null;
      if (!form) return;
      emitEvent("submit", form, null);
    },
    true
  );
})();
