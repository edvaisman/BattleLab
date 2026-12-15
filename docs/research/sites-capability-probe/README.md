# Private Sites capability probe

**Authorized 15 December 2026.** This is a bounded feasibility experiment under the [cloud-assist/release policy](../../architecture/v3-cloud-assist-and-release-policy.md), not a BattleLab game release or a reason to move ordinary development/publication to Sites.

## Questions and scope

Test a small hosted request using BattleLab's existing headless simulation, same-input repeatability, client-carried checkpoint continuation, a short optional WebSocket exchange, and browser capabilities visible to the owner. Keep requests bounded and the Site private. Do not run load tests, create paid resources, maintain a background loop, or claim production capacity from a successful small request.

The [probe source/build/tests](../../../tools/sites-capability-probe/README.md) reside under `tools/sites-capability-probe`. Commit that source to GitHub before copying a release artifact to Sites. The Sites project is `appgprj_6b211b64c6f48191969fc1c9e6b9e733`; creation confirmed owner-only access. Registration is not proof of publication or backend operation.

## Evidence status

- Repository baseline at `942958a`: frozen install, typecheck, 108 tests and production build passed.
- Probe implementation: bundles the existing headless core, with 256/1,024-agent choices, a fixed seed, 1–24 ticks/request, a 120-tick continuation ceiling and a 1 MiB input limit. No durable store or background simulation is provisioned.
- Focused local checks passed on the reviewed source: JSON/source metadata, continuation digest, bounded 1,024-unit route, invalid/oversize request rejection, non-upgrade WebSocket rejection, client-script syntax and a self-contained Worker bundle. Pinned-artifact results will be recorded with publication evidence.
- Private Sites publication and hosted endpoint checks: pending.
- Owner phone/iPad/desktop and ChatGPT in-app launch checks: pending.
- Durable server storage, uninterrupted simulation lifetime, GPU/encoder access, real V3 scale and account-specific billing quota: not established by this probe.

Server-reported clock samples and browser-observed round-trip time must be labeled separately. A client-carried checkpoint proves request continuation, not durable server persistence. A WebSocket echo proves transport, not a long-running simulation session. Exported device reports must not include cookies, tokens or account credentials.
