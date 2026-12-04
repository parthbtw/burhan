# Contract mocks

JSON fixtures that follow the Burhan contracts exactly.

- engine/: sample responses of the Burhan Engine. Validated by BOTH the zod schemas (apps/web/tests/contracts.test.ts) and the pydantic models (services/engine/tests/test_contracts.py). If either test fails, the two sides of the contract have drifted.
- web/: sample responses of the web API, so UI work can start before the real routes exist.

With ENGINE_MOCK=true, lib/engine.ts answers engine calls with the engine/ fixtures. The web/ fixtures are reference samples only: POST /api/verify/check now runs the real check pipeline on the in-memory demo store (lib/demo). All content is simulated demo data.
