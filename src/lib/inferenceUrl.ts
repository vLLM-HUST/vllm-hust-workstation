// Keep independent and local deployments on their own service. Do not send
// credentials or prompts to a URL derived from query parameters or storage.
export function isPublicWorkstation(origin = typeof window === "undefined" ? "" : window.location.origin) {
  return origin === "https://ws.sage.org.ai";
}

export function inferenceUrl(path: "/api/first-visible" | "/api/chat" | "/v1/completions" | "/api/advisory",
  origin = typeof window === "undefined" ? "" : window.location.origin) {
  return isPublicWorkstation(origin)
    ? "https://api.gennova.sage.org.ai:32010/workstation" + path
    : path;
}
