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
