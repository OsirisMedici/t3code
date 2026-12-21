(() => {
  let webmcpTools;
  try {
    const bridge = globalThis[Symbol.for("t3.webmcp.bridge.v1")];
    const names =
      bridge && typeof bridge.listToolNames === "function" ? bridge.listToolNames() : undefined;
    if (Array.isArray(names) && names.length > 0) webmcpTools = names.slice(0, 64);
  } catch {}
  return {
    url: location.href,
    title: document.title,
    loading: document.readyState !== "complete",
    visibleText: document.body?.innerText || "",
    ...(webmcpTools ? { webmcpTools } : {}),
  };
})();
