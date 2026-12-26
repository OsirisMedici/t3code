// oxlint-disable effecttsgo/global-timers -- Playwright/CDP callbacks run outside the Effect runtime.

import type {
  PreviewAutomationWebMcpCallInput,
  PreviewAutomationWebMcpListResult,
  PreviewAutomationWebMcpTool,
} from "@t3tools/contracts/previewAutomation";
import * as Function from "effect/Function";
import type { CDPSession, Page } from "playwright-core";
import { ServerBrowserOperationError, withoutDataPayload } from "./ServerBrowserPage.ts";

const MAX_WEBMCP_TOOLS = 64;
const MAX_WEBMCP_DESCRIPTION_CHARS = 1_000;
const MAX_WEBMCP_SCHEMA_BYTES = 8_000;
const MAX_WEBMCP_RESULT_BYTES = 64_000;
const WEBMCP_LIST_TIMEOUT_MS = 3_000;
const DEFAULT_WEBMCP_CALL_TIMEOUT_MS = 15_000;

/**
 * Installs a spec-compatible WebMCP host registry on `document.modelContext` and
 * `navigator.modelContext` when Chromium does not provide a native one, and exposes
 * an internal symbol-keyed bridge for listing and invoking imperative, native, and
 * declarative `<form toolname="...">` WebMCP tools.
 */
const WEBMCP_BRIDGE_SCRIPT = `(() => {
  const KEY = Symbol.for("t3.webmcp.bridge.v1");
  if (globalThis[KEY]) return;

  const imperativeTools = new Map();
  let bridgeInstalled = false;

  const cloneSchema = (value) => {
    if (value === undefined) return { type: "object", properties: {} };
    try {
      return JSON.parse(JSON.stringify(value));
    } catch {
      return { type: "object", properties: {} };
    }
  };

  const normalizeToolDef = (tool) => {
    if (!tool || typeof tool !== "object") {
      throw new TypeError("WebMCP tool must be an object.");
    }
    const name = typeof tool.name === "string" ? tool.name.trim() : "";
    if (!name) throw new TypeError("WebMCP tool requires a non-empty name.");
    if (typeof tool.execute !== "function") {
      throw new TypeError("WebMCP tool requires an execute function.");
    }
    const readOnly =
      typeof tool.annotations?.readOnlyHint === "boolean"
        ? tool.annotations.readOnlyHint
        : typeof tool.readOnly === "boolean"
          ? tool.readOnly
          : undefined;
    return {
      name,
      description: typeof tool.description === "string" ? tool.description : "",
      inputSchema: cloneSchema(tool.inputSchema),
      ...(tool.outputSchema === undefined ? {} : { outputSchema: cloneSchema(tool.outputSchema) }),
      ...(readOnly === undefined ? {} : { readOnly }),
      execute: tool.execute,
    };
  };

  const registry = {
    registerTool(tool, options) {
      const signal = options && typeof options === "object" ? options.signal : undefined;
      if (signal && signal.aborted) {
        return Promise.reject(new DOMException("Tool registration aborted.", "AbortError"));
      }
      const normalized = normalizeToolDef(tool);
      imperativeTools.set(normalized.name, normalized);
      if (signal && typeof signal.addEventListener === "function") {
        const remove = () => {
          if (imperativeTools.get(normalized.name) === normalized) {
            imperativeTools.delete(normalized.name);
          }
        };
        signal.addEventListener("abort", remove, { once: true });
      }
      return Promise.resolve();
    },
    unregisterTool(name) {
      if (typeof name === "string") imperativeTools.delete(name.trim());
    },
    provideContext(options) {
      imperativeTools.clear();
      const tools = options && Array.isArray(options.tools) ? options.tools : [];
      for (const tool of tools) {
        const normalized = normalizeToolDef(tool);
        imperativeTools.set(normalized.name, normalized);
      }
    },
    clearContext() {
      imperativeTools.clear();
    },
  };

  const hasNative =
    typeof navigator !== "undefined" &&
    (Boolean(navigator.modelContextTesting) ||
      Boolean(navigator.modelContext) ||
      (typeof document !== "undefined" && Boolean(document.modelContext)));

  if (!hasNative) {
    bridgeInstalled = true;
    try {
      if (typeof document !== "undefined" && !("modelContext" in document)) {
        Object.defineProperty(document, "modelContext", {
          value: registry,
          configurable: true,
          enumerable: true,
        });
      }
    } catch {}
    try {
      if (typeof navigator !== "undefined" && !("modelContext" in navigator)) {
        Object.defineProperty(navigator, "modelContext", {
          value: registry,
          configurable: true,
          enumerable: true,
        });
      }
    } catch {}
  }

  const visitDeclarativeForms = (root, out) => {
    if (!root || typeof root.querySelectorAll !== "function") return;
    for (const el of root.querySelectorAll("*")) {
      if (el.tagName === "FORM" && el.hasAttribute("toolname")) {
        const name = (el.getAttribute("toolname") || "").trim();
        const description = (el.getAttribute("tooldescription") || "").trim();
        if (name && description) out.push({ form: el, name, description });
      }
      if (el.shadowRoot) visitDeclarativeForms(el.shadowRoot, out);
    }
  };

  const labelForControl = (form, control) => {
    const paramDesc = control.getAttribute("toolparamdescription");
    if (paramDesc && paramDesc.trim()) return paramDesc.trim();
    const aria = control.getAttribute("aria-label") || control.getAttribute("aria-description");
    if (aria && aria.trim()) return aria.trim();
    if (control.labels && control.labels.length > 0) {
      const text = Array.from(control.labels)
        .map((l) => (l.textContent || "").trim())
        .filter(Boolean)
        .join(" ");
      if (text) return text;
    }
    if (control.id && form) {
      const label = form.querySelector('label[for="' + CSS.escape(control.id) + '"]');
      if (label && label.textContent && label.textContent.trim()) return label.textContent.trim();
    }
    const placeholder = control.getAttribute("placeholder");
    return placeholder && placeholder.trim() ? placeholder.trim() : "";
  };

  const schemaForForm = (form) => {
    const properties = {};
    const required = [];
    const controls = form.querySelectorAll("input, textarea, select");
    for (const control of controls) {
      const name = (control.getAttribute("name") || "").trim();
      if (!name || control.disabled) continue;
      const tag = control.tagName;
      const type = tag === "INPUT" ? (control.type || "text").toLowerCase() : tag.toLowerCase();
      if (["submit", "reset", "button", "image", "file"].includes(type)) continue;
      const desc = labelForControl(form, control);
      const prop = {};
      if (type === "checkbox") {
        prop.type = "boolean";
      } else if (type === "number" || type === "range") {
        prop.type = "number";
      } else if (tag === "SELECT") {
        prop.type = control.multiple ? "array" : "string";
        const values = Array.from(control.options)
          .filter((o) => !o.disabled)
          .map((o) => o.value);
        if (values.length > 0 && values.length <= 50) {
          if (control.multiple) prop.items = { type: "string", enum: values };
          else prop.enum = values;
        }
      } else if (type === "radio") {
        const existing = properties[name];
        const values = existing && Array.isArray(existing.enum) ? existing.enum : [];
        if (control.value && !values.includes(control.value)) values.push(control.value);
        prop.type = "string";
        if (values.length > 0) prop.enum = values;
      } else {
        prop.type = "string";
      }
      if (desc) prop.description = desc;
      properties[name] = prop;
      if (control.required && !required.includes(name)) required.push(name);
    }
    return {
      type: "object",
      properties,
      ...(required.length > 0 ? { required } : {}),
    };
  };

  const setNativeValue = (control, value) => {
    const proto =
      control.tagName === "TEXTAREA"
        ? HTMLTextAreaElement.prototype
        : control.tagName === "SELECT"
          ? HTMLSelectElement.prototype
          : HTMLInputElement.prototype;
    const desc = Object.getOwnPropertyDescriptor(proto, "value");
    if (desc && typeof desc.set === "function") desc.set.call(control, value);
    else control.value = value;
  };

  const executeDeclarativeForm = (form, args) => {
    const fieldsSet = [];
    const entries = args && typeof args === "object" ? Object.entries(args) : [];
    for (const [name, rawValue] of entries) {
      const controls = Array.from(form.querySelectorAll("input, textarea, select")).filter(
        (el) => (el.getAttribute("name") || "").trim() === name && !el.disabled,
      );
      if (controls.length === 0) continue;
      const first = controls[0];
      const tag = first.tagName;
      const type = tag === "INPUT" ? (first.type || "text").toLowerCase() : tag.toLowerCase();
      if (type === "checkbox") {
        first.checked = Boolean(rawValue);
        first.dispatchEvent(new Event("input", { bubbles: true, composed: true }));
        first.dispatchEvent(new Event("change", { bubbles: true }));
        fieldsSet.push(name);
      } else if (type === "radio") {
        const target = controls.find((c) => c.value === String(rawValue));
        if (target) {
          target.checked = true;
          target.dispatchEvent(new Event("input", { bubbles: true, composed: true }));
          target.dispatchEvent(new Event("change", { bubbles: true }));
          fieldsSet.push(name);
        }
      } else if (tag === "SELECT") {
        if (first.multiple && Array.isArray(rawValue)) {
          const wanted = new Set(rawValue.map(String));
          for (const opt of first.options) opt.selected = wanted.has(opt.value) || wanted.has(opt.label);
        } else {
          const str = String(rawValue ?? "");
          const match = Array.from(first.options).find((o) => o.value === str || o.label === str);
          if (match) setNativeValue(first, match.value);
          else setNativeValue(first, str);
        }
        first.dispatchEvent(new Event("input", { bubbles: true, composed: true }));
        first.dispatchEvent(new Event("change", { bubbles: true }));
        fieldsSet.push(name);
      } else {
        setNativeValue(first, rawValue == null ? "" : String(rawValue));
        first.dispatchEvent(new Event("input", { bubbles: true, composed: true }));
        first.dispatchEvent(new Event("change", { bubbles: true }));
        fieldsSet.push(name);
      }
    }
    let submitted = false;
    if (typeof form.requestSubmit === "function") {
      try {
        form.requestSubmit();
        submitted = true;
      } catch {
        submitted = form.dispatchEvent(new Event("submit", { bubbles: true, cancelable: true }));
      }
    } else {
      submitted = form.dispatchEvent(new Event("submit", { bubbles: true, cancelable: true }));
    }
    return {
      submitted,
      formName: form.getAttribute("toolname"),
      fieldsSet,
      action: form.getAttribute("action") || "",
      method: (form.getAttribute("method") || "get").toLowerCase(),
    };
  };

  const listAll = () => {
    const tools = [];
    const seen = new Set();
    let source = "none";

    // 1. Native Chrome WebMCP testing interface
    const testing = typeof navigator !== "undefined" ? navigator.modelContextTesting : undefined;
    if (testing && typeof testing.listTools === "function") {
      source = "native";
      try {
        const listed = testing.listTools() || [];
        for (const t of listed) {
          if (!t || typeof t.name !== "string" || seen.has(t.name)) continue;
          seen.add(t.name);
          let inputSchema = { type: "object", properties: {} };
          if (typeof t.inputSchema === "string") {
            try { inputSchema = JSON.parse(t.inputSchema); } catch {}
          } else if (t.inputSchema && typeof t.inputSchema === "object") {
            inputSchema = cloneSchema(t.inputSchema);
          }
          tools.push({
            name: t.name,
            description: typeof t.description === "string" ? t.description : "",
            kind: "imperative",
            inputSchema,
          });
        }
      } catch {}
    }

    // 2. T3 bridge imperative registry
    if (imperativeTools.size > 0) {
      if (source === "none") source = "bridge";
      for (const tool of imperativeTools.values()) {
        if (seen.has(tool.name)) continue;
        seen.add(tool.name);
        tools.push({
          name: tool.name,
          description: tool.description,
          kind: "imperative",
          inputSchema: tool.inputSchema,
          ...(tool.outputSchema === undefined ? {} : { outputSchema: tool.outputSchema }),
          ...(tool.readOnly === undefined ? {} : { readOnly: tool.readOnly }),
        });
      }
    }

    // 3. Page-provided custom modelContext.listTools()
    const customHost =
      (!bridgeInstalled && typeof document !== "undefined" && document.modelContext) ||
      (!bridgeInstalled && typeof navigator !== "undefined" && navigator.modelContext) ||
      null;
    if (customHost && typeof customHost.listTools === "function") {
      if (source === "none") source = "native";
      try {
        const listed = customHost.listTools() || [];
        for (const t of listed) {
          if (!t || typeof t.name !== "string" || seen.has(t.name)) continue;
          seen.add(t.name);
          tools.push({
            name: t.name,
            description: typeof t.description === "string" ? t.description : "",
            kind: "imperative",
            inputSchema: cloneSchema(t.inputSchema),
            ...(t.outputSchema === undefined ? {} : { outputSchema: cloneSchema(t.outputSchema) }),
            ...(typeof t.readOnly === "boolean" ? { readOnly: t.readOnly } : {}),
          });
        }
      } catch {}
    }

    // 4. Declarative HTML forms (<form toolname="..." tooldescription="...">)
    const forms = [];
    if (typeof document !== "undefined") visitDeclarativeForms(document, forms);
    if (forms.length > 0 && source === "none") source = "declarative";
    for (const entry of forms) {
      if (seen.has(entry.name)) continue;
      seen.add(entry.name);
      tools.push({
        name: entry.name,
        description: entry.description,
        kind: "declarative",
        inputSchema: schemaForForm(entry.form),
      });
    }

    return {
      source,
      url: location.href,
      title: document.title || "",
      tools,
    };
  };

  const callTool = async (name, args, timeoutMs) => {
    const controller = typeof AbortController !== "undefined" ? new AbortController() : null;
    let timer;
    if (controller && typeof timeoutMs === "number" && timeoutMs > 0) {
      timer = setTimeout(() => controller.abort(new DOMException("WebMCP tool timed out.", "TimeoutError")), timeoutMs);
    }
    const client = {
      ...(controller ? { signal: controller.signal } : {}),
      requestUserInteraction: async (callback) => (typeof callback === "function" ? callback() : undefined),
    };
    try {
      // 1. Bridge imperative registry
      const imperative = imperativeTools.get(name);
      if (imperative) {
        const value = await imperative.execute(args ?? {}, client);
        return { url: location.href, title: document.title || "", value: value ?? null };
      }

      // 2. Native Chrome WebMCP testing API
      const testing = typeof navigator !== "undefined" ? navigator.modelContextTesting : undefined;
      if (testing && typeof testing.executeTool === "function") {
        const raw = await testing.executeTool(name, JSON.stringify(args ?? {}));
        let value = raw ?? null;
        if (typeof raw === "string") {
          try { value = JSON.parse(raw); } catch { value = raw; }
        }
        return { url: location.href, title: document.title || "", value };
      }

      // 3. Page-provided custom modelContext.callTool / executeTool
      const customHost =
        (!bridgeInstalled && typeof document !== "undefined" && document.modelContext) ||
        (!bridgeInstalled && typeof navigator !== "undefined" && navigator.modelContext) ||
        null;
      if (customHost) {
        const invoke = customHost.callTool || customHost.executeTool;
        if (typeof invoke === "function") {
          const value = await invoke.call(customHost, name, args ?? {}, client);
          return { url: location.href, title: document.title || "", value: value ?? null };
        }
      }

      // 4. Declarative HTML form
      const forms = [];
      if (typeof document !== "undefined") visitDeclarativeForms(document, forms);
      const match = forms.find((entry) => entry.name === name);
      if (match) {
        const value = executeDeclarativeForm(match.form, args ?? {});
        return { url: location.href, title: document.title || "", value };
      }

      throw new Error('WebMCP tool "' + name + '" is not registered on this page.');
    } finally {
      clearTimeout(timer);
    }
  };

  Object.defineProperty(globalThis, KEY, {
    value: {
      listTools: listAll,
      listToolNames: () => listAll().tools.map((t) => t.name),
      callTool,
    },
    configurable: false,
    enumerable: false,
    writable: false,
  });
})();`;

export const installWebMcpBridge = async (cdp: CDPSession) => {
  try {
    await cdp.send("Page.enable");
    await cdp.send("Page.addScriptToEvaluateOnNewDocument", {
      source: WEBMCP_BRIDGE_SCRIPT,
      runImmediately: true,
    });
  } catch {
    // Mock CDP sessions or restricted targets fall back to on-demand installation.
  }
};

const ensureBridgeExpression = (body: string) => `(() => {
  ${WEBMCP_BRIDGE_SCRIPT}
  const bridge = globalThis[Symbol.for("t3.webmcp.bridge.v1")];
  return (${body})(bridge);
})()`;

const boundSchema = (schema: unknown): unknown => {
  try {
    const encoded = JSON.stringify(schema ?? { type: "object", properties: {} });
    if (Buffer.byteLength(encoded, "utf8") <= MAX_WEBMCP_SCHEMA_BYTES) return schema;
  } catch {
    // Fall back to empty object schema when unserializable.
  }
  return { type: "object", properties: {} };
};

const sanitizeTool = (raw: unknown): PreviewAutomationWebMcpTool | null => {
  if (typeof raw !== "object" || raw === null) return null;
  const record = raw as Record<string, unknown>;
  const name = typeof record.name === "string" ? record.name.trim().slice(0, 200) : "";
  if (!name) return null;
  const description =
    typeof record.description === "string"
      ? record.description.slice(0, MAX_WEBMCP_DESCRIPTION_CHARS)
      : "";
  const kind = record.kind === "declarative" ? "declarative" : "imperative";
  return {
    name,
    description,
    kind,
    inputSchema: boundSchema(record.inputSchema),
    ...(record.outputSchema === undefined
      ? {}
      : { outputSchema: boundSchema(record.outputSchema) }),
    ...(typeof record.readOnly === "boolean" ? { readOnly: record.readOnly } : {}),
  };
};

const withTimeout = async <A>(promise: Promise<A>, timeoutMs: number, message: string) => {
  let timer: ReturnType<typeof setTimeout> | undefined;
  const expired = new Promise<never>((_, reject) => {
    timer = setTimeout(
      () =>
        reject(
          new ServerBrowserOperationError({
            tag: "PreviewAutomationTimeoutError",
            message,
            detail: { timeoutMs },
          }),
        ),
      timeoutMs,
    );
  });
  return await Promise.race([promise, expired]).finally(() => clearTimeout(timer));
};

export const listTools = async (
  page: Page,
  cdp: CDPSession,
): Promise<PreviewAutomationWebMcpListResult> => {
  const result = await withTimeout(
    cdp.send("Runtime.evaluate", {
      expression: ensureBridgeExpression("(b) => b.listTools()"),
      returnByValue: true,
    }),
    WEBMCP_LIST_TIMEOUT_MS,
    `WebMCP tool discovery timed out after ${WEBMCP_LIST_TIMEOUT_MS}ms.`,
  );
  if (result.exceptionDetails) {
    throw new ServerBrowserOperationError({
      tag: "PreviewAutomationExecutionError",
      message: result.exceptionDetails.exception?.description ?? result.exceptionDetails.text,
    });
  }
  const value = result.result.value as
    | {
        readonly source?: unknown;
        readonly url?: unknown;
        readonly title?: unknown;
        readonly tools?: unknown;
      }
    | undefined;
  const tools = Array.isArray(value?.tools)
    ? value.tools
        .map(sanitizeTool)
        .filter((tool): tool is PreviewAutomationWebMcpTool => tool !== null)
        .slice(0, MAX_WEBMCP_TOOLS)
    : [];
  const source =
    value?.source === "native" || value?.source === "bridge" || value?.source === "declarative"
      ? value.source
      : tools.length > 0
        ? "bridge"
        : "none";
  return {
    available: tools.length > 0,
    source,
    url: withoutDataPayload(typeof value?.url === "string" ? value.url : page.url()),
    title: typeof value?.title === "string" ? value.title : "",
    tools,
  };
};

const redactValue = (value: unknown, redactText: (text: string) => string): unknown => {
  if (typeof value === "string") return redactText(withoutDataPayload(value));
  if (Array.isArray(value)) return value.map((item) => redactValue(item, redactText));
  if (typeof value === "object" && value !== null) {
    return Object.fromEntries(
      Object.entries(value).map(([k, v]) => [k, redactValue(v, redactText)]),
    );
  }
  return value;
};

export const callTool = async (
  page: Page,
  cdp: CDPSession,
  input: PreviewAutomationWebMcpCallInput,
  timeoutMs = input.timeoutMs ?? DEFAULT_WEBMCP_CALL_TIMEOUT_MS,
  redactText: (text: string) => string = (text) => text,
): Promise<{
  readonly url: string;
  readonly title: string;
  readonly tool: string;
  readonly value: unknown;
}> => {
  let timer: ReturnType<typeof setTimeout> | undefined;
  const expired = new Promise<never>((_, reject) => {
    timer = setTimeout(() => {
      void cdp.send("Runtime.terminateExecution").catch(Function.constVoid);
      reject(
        new ServerBrowserOperationError({
          tag: "PreviewAutomationTimeoutError",
          message: `WebMCP tool "${input.name}" did not finish within ${timeoutMs}ms.`,
          detail: { timeoutMs },
        }),
      );
    }, timeoutMs);
  });

  const argsJson = JSON.stringify(input.arguments ?? {});
  const nameJson = JSON.stringify(input.name);
  const evaluation = cdp.send("Runtime.evaluate", {
    expression: ensureBridgeExpression(
      `(b) => b.callTool(${nameJson}, ${argsJson}, ${Math.max(1, Math.floor(timeoutMs))})`,
    ),
    awaitPromise: true,
    returnByValue: true,
  });
  void evaluation.catch(Function.constVoid);

  const response = await Promise.race([evaluation, expired]).finally(() => clearTimeout(timer));
  if (response.exceptionDetails) {
    throw new ServerBrowserOperationError({
      tag: "PreviewAutomationExecutionError",
      message: response.exceptionDetails.exception?.description ?? response.exceptionDetails.text,
    });
  }
  const payload = response.result.value as
    | { readonly url?: unknown; readonly title?: unknown; readonly value?: unknown }
    | undefined;
  const redacted = redactValue(payload?.value ?? null, redactText);
  const actualBytes = Buffer.byteLength(JSON.stringify(redacted ?? null), "utf8");
  if (actualBytes > MAX_WEBMCP_RESULT_BYTES) {
    throw new ServerBrowserOperationError({
      tag: "PreviewAutomationResultTooLargeError",
      message: `WebMCP tool "${input.name}" returned ${actualBytes} bytes; the limit is ${MAX_WEBMCP_RESULT_BYTES}.`,
      detail: { maximumBytes: MAX_WEBMCP_RESULT_BYTES },
    });
  }
  return {
    url: withoutDataPayload(typeof payload?.url === "string" ? payload.url : page.url()),
    title: typeof payload?.title === "string" ? payload.title : "",
    tool: input.name,
    value: redacted,
  };
};
