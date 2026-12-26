# ChipCheck AI — Workspace Rules for Antigravity

## Non-Negotiable Engineering Rules
1. NEVER mock, hardcode, or fabricate lint warnings, simulation PASS/FAIL results, coverage numbers, or waveform values. Every verification result must come from executing real EDA tools (Verilator, Icarus Verilog, Verible, cocotb) inside the Docker sandbox.
2. NEVER execute untrusted user-uploaded Verilog or generated testbenches directly on the host machine. Always invoke the `chipcheck-sandbox` Docker image with `--network=none`, `--memory=256m`, `--cpus=0.5`, and a strict execution timeout (<= 10 seconds).
3. Block dangerous Verilog system tasks (`$system`, `$fopen`, `$readmemh` outside workspace) before simulation.
4. Keep the project modular:
   - `sandbox/` = isolated Docker EDA image
   - `backend/` = Python FastAPI + Pydantic v2 + services
   - `frontend/` = React (Vite) + TypeScript + Tailwind + Monaco Editor
   - `benchmarks/` = real clean and buggy Verilog test designs + English specs
5. Prevent the Oracle Problem: When generating testbenches, feed the LLM ONLY the extracted port JSON and the user's plain-English specification—NEVER the internal RTL implementation body.
6. Auto-repair loops (max 3 retries) may ONLY fix testbench syntax/compilation errors. NEVER weaken assertions or modify user RTL to force a PASS.
7. Two-Branch Mentor UX:
   - On FAIL: pinpoint exact line/timestamp, explain hardware root cause, give a hint first (with reveal-fix toggle).
   - On PASS: give positive milestone feedback and suggest simpler/cleaner hardware algorithms the user can refactor and re-verify against the same testbench.
   - Always label Tool-Verified Facts separately from AI Suggestions.
8. Work strictly one phase at a time. Write `pytest` tests for every backend service and run them before marking any task complete.
9. Never commit `.env` or API keys. Read all secrets from environment variables.