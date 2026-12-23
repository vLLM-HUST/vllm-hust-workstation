---
name: workstation-inference
description: Validate Workstation browser inference routes when releasing chat, summary, research or advisory changes, or checking cluster independence.
---

Use deploy/auto/README.md and the normal approved release pipeline.
Verify the production origin sends inference to https://api.gennova.sage.org.ai:32010/workstation over trusted TLS.
For TLS failures, check the served SAN and expiry on port 32010. The shared 9460 ingress owns automatic renewal through gennova-browser-cert.timer. Ask the ingress operator to verify the last production check, the next run and both sites. Do not install a local scheduler, store DNS credentials in Workstation or disable verification.
Require per-route CORS preflight and a single streamed POST without cookies, redirects or automatic retries.
Only research completions may send a user bearer token. Never send project secrets to the browser.
Test regular chat, summary, advisory, research authorization failure and success, cancellation and quota enforcement.
Use Chromium Headless Shell to inspect the remote peer and verify no POST uses the static site's proxy.
Check the active Workstation model and Dashboard attribution before accepting the slot. Roll back the UI first on failure.
Keep independent deployments same-origin and run the URL tests to prevent accidental transmission from previews.

On 9460 use the cluster release operator. Confirm the approved main revision and its successful push CI, fetch the locked dependency on the cluster and build in isolation. Verify the receipt, serving identity, rollback slot, public readback and dry run before separate approval for promotion. Do not rely on a desktop archive, SSH agent, local proxy, local scheduler or a persistent laptop session. Keep the release operator independent of the candidate sources. Check the origin and destination of forwarding connections before attributing a live dependency to a workstation.

## Thinking opt-in

On the 9460 shared site, compare the hydrated /api/models profile with the actual Chat transport. The legacy Responses router has a narrower capability list. For DeepSeek-V4.1-Flash-1214-W8A8 verify native Chat, preserve explicit operator restrictions and do not broaden the rule to other sites or models. Follow deploy/auto/README.md for an approved profile change. A change in capabilities requires an explicit comparison and deployment receipt.

On the public domain start with a clean page and a returning browser with an old enabled preference. Require the switch to be visible and off after model discovery. Send off, on, then off again. Match each request's enable_thinking flag to actual upstream evidence. Only a reasoning frame can produce the native SSE thinking comment. Reject raw reasoning in the body, history or UI. Check final answers, usage, stop and recovery separately. Validate the website's timing.first and timing.thinking independently. A disabled or missing switch on a verified native route fails acceptance.

## 9460 chat modes and first visible text

Serve both Chat handlers and /api/chat-window from the same active Node process. The bounded in-memory view groups finished 9460 Chat requests by route and effective upstream enable_thinking. Keep the gateway ledger as the source of traffic totals. Probe GET /api/chat-window?at=<traffic_at> for the same five-minute interval. After restart, slot change, missing receipts or a sampling boundary, report partial coverage. Never infer a mode from duration, IP, token volume or a missing sample.

Use the paired browser adapter and verify one direct /api/first-visible POST per rendered reply. The adapter fixes X-Display-Site from the allowlisted origin and path. Permit only the random receipt and integer milliseconds. No cookies, retry, prompt, model token or user identifier. Confirm wrong-site, duplicate, expired and fabricated reports cannot change traffic. Never persist or publish receipts. Test off/on/off on each site. Check mean dispatch-to-first-reasoning-or-content TTFT separately from submit-to-first-rendered-answer time and check both sample counts. Non-streaming summaries have no measured first token. Keep missing timers out of means. Verify the active slot and Dashboard after promotion and after a five-minute expiry.
