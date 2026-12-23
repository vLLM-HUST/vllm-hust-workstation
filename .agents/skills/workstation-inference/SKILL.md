---
name: workstation-inference
description: Validate Workstation browser inference routes when releasing chat, summary, research or advisory changes.
---

Use deploy/auto/README.md and the normal approved release pipeline.
Verify the production origin sends inference to https://api.gennova.sage.org.ai:32010/workstation over trusted TLS.
Require per-route CORS preflight and a single streamed POST without cookies, redirects or automatic retries.
Only research completions may send a user bearer token. Never send project secrets to the browser.
Test regular chat, summary, advisory, research authorization failure and success, cancellation and quota enforcement.
Use Chromium Headless Shell to inspect the remote peer and verify no POST uses the static site's proxy.
Check the active Workstation model and Dashboard attribution before accepting the slot. Roll back the UI first on failure.
Keep independent deployments same-origin and run the URL tests to prevent accidental transmission from previews.
