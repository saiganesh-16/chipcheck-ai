# ChipCheck AI — MVP Architecture

## Core Pipeline
1. Input: Verilog/SystemVerilog RTL + Plain-English Design Specification.
2. Static Analysis (`POST /api/analyze`):
   - `verible-verilog-syntax --export_json` -> extracts module name, parameters, ports (name, direction, width).
   - `verilator --lint-only -Wall` + `verible-verilog-lint` -> returns structured `{tool, severity, rule_id, line, column, message}`.
3. AI Lint Mentor (`POST /api/explain-lint`):
   - Grounds LLM on exact lint JSON + surrounding RTL lines -> outputs `{hardware_cause, hint, suggested_fix}`.
4. Spec-Driven Simulation (`POST /api/simulate`):
   - Generates Python `cocotb` testbench strictly from Port JSON + Spec.
   - Runs inside `chipcheck-sandbox` Docker container using Icarus Verilog (`SIM=icarus`) with 3-retry TB compile repair.
   - Extracts real PASS/FAIL, raw logs, and VCD waveform.
5. Two-Branch Mentor (`POST /api/coach`):
   - On FAIL: slices +-5 clock cycles around failing timestamp via `vcdvcd` -> grounded root-cause diagnosis.
   - On PASS: positive reinforcement + simpler/better hardware algorithm suggestions.
6. Coverage, Waveforms & Mutation Check (Phase 3):
   - Verilator `--coverage-line` annotation, embedded Surfer WASM viewer, and 3-5 automated RTL fault mutations for Testbench Strength Score.