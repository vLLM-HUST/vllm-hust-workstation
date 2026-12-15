// Never send a conversation, credentials or a user-controlled URL during discovery.
export async function localServiceReady(kind: "research" | "advisory") {
  const research = kind === "research";
  try {
    const url = new URL(research
      ? process.env.WORKSTATION_RESEARCH_URL || "http://127.0.0.1:18013"
      : process.env.WORKSTATION_SAGE_ADVISORY_URL || "http://127.0.0.1:55109/audit");
    const hosts = research ? ["127.0.0.1", "localhost", "[::1]"] : ["127.0.0.1"];
    if (url.protocol !== "http:" || !hosts.includes(url.hostname) || url.username || url.password ||
        url.search || url.hash || url.pathname !== (research ? "/" : "/audit")) return false;
    if (research) url.pathname = "/research/targets";
    const response = await fetch(url, { method: research ? "GET" : "HEAD", redirect: "manual",
      cache: "no-store", signal: AbortSignal.timeout(800) });
    await response.body?.cancel();
    return research ? [200, 401, 403].includes(response.status)
      : response.ok || (response.status === 405 && /\bPOST\b/i.test(response.headers.get("allow") || ""));
  } catch { return false; }
}
