"""Grounded AI verification assistant powered by the official google-genai SDK."""

import json
import os
from pathlib import Path
import re
from typing import Callable, TypeVar

from dotenv import load_dotenv
from google import genai
from google.genai import errors as genai_errors
from google.genai import types
from pydantic import BaseModel, Field, ValidationError

from app.models.schemas import (
    BugExplanation,
    DiagnoseRequest,
    DiagnoseResponse,
    GenerateTbRequest,
    GenerateTbResponse,
)

BACKEND_DIR = Path(__file__).resolve().parents[2]
ENV_PATH = BACKEND_DIR / ".env"
load_dotenv(dotenv_path=ENV_PATH, override=False)

DEFAULT_GEMINI_MODEL = "gemini-3.5-flash-lite"

_TModel = TypeVar("_TModel", bound=BaseModel)
_CODE_FENCE_RE = re.compile(
    r"^\s*```(?:[a-zA-Z0-9_+-]+)?\s*\n(.*?)\n```\s*$",
    re.DOTALL,
)


class AIAssistantError(Exception):
    """Base error for AI verification assistant failures."""


class MissingApiKeyError(AIAssistantError):
    """Raised when GEMINI_API_KEY is not configured."""


class AIRateLimitError(AIAssistantError):
    """Raised when Gemini API returns HTTP 429 / RESOURCE_EXHAUSTED."""


class AIUpstreamError(AIAssistantError):
    """Raised when the upstream Gemini API or response parsing fails."""


class _DiagnoseLLMOutput(BaseModel):
    summary: str
    bugs: list[BugExplanation] = Field(default_factory=list)
    fixed_code: str = ""
    overall_pro_tip: str = ""


class _GenerateTbLLMOutput(BaseModel):
    testbench_code: str
    test_plan: list[str] = Field(default_factory=list)


def strip_markdown_fences(text: str) -> str:
    """Remove outer markdown code fences if a model accidentally includes them."""
    cleaned = text.strip()
    match = _CODE_FENCE_RE.match(cleaned)
    if match:
        return match.group(1).strip() + "\n"
    return text


def _get_api_key_and_model() -> tuple[str, str]:
    api_key = (os.getenv("GEMINI_API_KEY") or "").strip()
    if not api_key:
        raise MissingApiKeyError(
            "GEMINI_API_KEY is not set. Add it to backend/.env or environment variables."
        )
    model_name = (os.getenv("GEMINI_MODEL") or DEFAULT_GEMINI_MODEL).strip()
    return api_key, model_name or DEFAULT_GEMINI_MODEL


def _default_client_factory(api_key: str) -> genai.Client:
    return genai.Client(api_key=api_key)


def _generate_structured(
    prompt: str,
    system_instruction: str,
    response_schema: type[_TModel],
    client_factory: Callable[[str], genai.Client] | None = None,
) -> tuple[_TModel, str]:
    import time

    api_key, model_name = _get_api_key_and_model()
    factory = client_factory or _default_client_factory

    last_exc: Exception | None = None
    response = None
    for attempt in range(3):
        try:
            client = factory(api_key)
            response = client.models.generate_content(
                model=model_name,
                contents=prompt,
                config=types.GenerateContentConfig(
                    system_instruction=system_instruction,
                    temperature=0.2,
                    response_mime_type="application/json",
                    response_schema=response_schema,
                ),
            )
            break
        except genai_errors.APIError as exc:
            status_str = str(getattr(exc, "status", "") or "").upper()
            code = getattr(exc, "code", None)
            if code == 429 or "RESOURCE_EXHAUSTED" in status_str:
                raise AIRateLimitError(
                    f"Gemini API rate limit exceeded: {exc.message or exc}"
                ) from exc
            if code == 503 and attempt < 2:
                last_exc = exc
                time.sleep(1.5 * (attempt + 1))
                continue
            raise AIUpstreamError(
                f"Gemini API request failed ({code or 'unknown'}): "
                f"{exc.message or exc}"
            ) from exc
        except Exception as exc:
            raise AIUpstreamError(f"Upstream Gemini call failed: {exc}") from exc

    if response is None:
        raise AIUpstreamError(f"Upstream Gemini call failed: {last_exc}")

    parsed = getattr(response, "parsed", None)
    if isinstance(parsed, response_schema):
        return parsed, model_name
    if isinstance(parsed, dict):
        try:
            return response_schema.model_validate(parsed), model_name
        except ValidationError as exc:
            raise AIUpstreamError(
                f"Gemini structured payload failed validation: {exc}"
            ) from exc

    raw_text = getattr(response, "text", None)
    if not isinstance(raw_text, str) or not raw_text.strip():
        raise AIUpstreamError("Gemini returned an empty response.")

    try:
        return response_schema.model_validate_json(raw_text), model_name
    except ValidationError as exc:
        raise AIUpstreamError(
            f"Gemini returned invalid JSON for schema {response_schema.__name__}: {exc}"
        ) from exc


def _format_numbered_code(code: str) -> str:
    return "\n".join(
        f"{idx:4d} | {line}" for idx, line in enumerate(code.splitlines(), start=1)
    )


def diagnose_rtl(
    req: DiagnoseRequest,
    client_factory: Callable[[str], genai.Client] | None = None,
) -> DiagnoseResponse:
    """Diagnose RTL lint/simulation bugs strictly grounded in tool outputs."""
    is_autofix = req.mode == "autofix"
    mode_instruction = (
        "MODE: AUTO-FIX (Pro).\n"
        "- Fill EVERY mentor field (`brief_tip`, `mentor_explanation`, `how_to_fix_steps`, "
        "`better_coding_practice`, `overall_pro_tip`) AND return the complete, drop-in "
        "corrected Verilog/SystemVerilog module in `fixed_code` ending with a newline "
        "(never include markdown ``` fences), fixing all reported functional bugs, "
        "latch bugs, and lint warnings."
        if is_autofix
        else "MODE: MENTOR (Learning-First).\n"
        "- Fill EVERY mentor field (`brief_tip`, `mentor_explanation`, `how_to_fix_steps`, "
        "`better_coding_practice`, `overall_pro_tip`) so the user can edit and fix the "
        "code themselves.\n"
        "- Guide the user step-by-step without giving away a blind copy-paste solution, "
        "and set `fixed_code` to an empty string \"\"."
    )

    system_instruction = (
        "You are ChipCheck AI, a warm, patient, encouraging senior VLSI mentor "
        "explaining hardware bugs to a close friend who has ZERO prior digital design "
        "or Verilog knowledge. "
        "Analyze ONLY the provided Verilog/SystemVerilog RTL and the real EDA tool "
        "outputs (Verible ports, Verilator/Verible lint warnings, and Icarus/cocotb "
        "simulation failures).\n\n"
        "Rules:\n"
        "1. Stay 100% grounded in the tool-verified lint/simulation evidence. Cite exact "
        "tool rules, line numbers, or failing test names in `evidence`—never fabricate "
        "tool findings.\n"
        "2. For every bug in `bugs`, populate:\n"
        "   - `brief_tip`: 1 punchy, plain-English takeaway sentence.\n"
        "   - `mentor_explanation`: Warm, approachable explanation assuming ZERO prior "
        "hardware knowledge, using simple everyday analogies to explain what went wrong "
        "and why it matters in real silicon.\n"
        "   - `how_to_fix_steps`: Clear, numbered-style actionable steps telling the user "
        "how to edit the code themselves.\n"
        "   - `better_coding_practice`: A reusable RTL design pattern (e.g., default "
        "assignments at the top of `always_comb`, or `case` with a `default` branch) for "
        "future designs.\n"
        "3. Populate `overall_pro_tip` with one reusable architectural takeaway for "
        "future Verilog modules.\n"
        f"4. {mode_instruction}\n"
        "5. Never claim your suggested fix has already passed verification."
    )

    ports_json = json.dumps([p.model_dump() for p in req.ports], indent=2)
    lint_json = json.dumps([i.model_dump() for i in req.lint_issues], indent=2)
    sim_section = (
        json.dumps(req.simulation_result.model_dump(), indent=2)
        if req.simulation_result is not None
        else "null (simulation has not been run)"
    )

    prompt = (
        f"Requested Mode: {req.mode}\n"
        f"Filename: {req.filename}\n"
        f"Module Name: {req.module_name or '(unspecified)'}\n\n"
        f"Plain-English Specification:\n{req.spec or '(not provided)'}\n\n"
        f"Extracted Ports JSON:\n{ports_json}\n\n"
        f"Static Lint Issues (Verilator + Verible):\n{lint_json}\n\n"
        f"Functional Simulation Result (Icarus + cocotb):\n{sim_section}\n\n"
        f"Line-Numbered RTL Source:\n{_format_numbered_code(req.code)}\n"
    )

    llm_out, model_name = _generate_structured(
        prompt=prompt,
        system_instruction=system_instruction,
        response_schema=_DiagnoseLLMOutput,
        client_factory=client_factory,
    )

    if is_autofix:
        fixed_code = strip_markdown_fences(llm_out.fixed_code)
        if fixed_code and not fixed_code.endswith("\n"):
            fixed_code += "\n"
    else:
        fixed_code = ""

    return DiagnoseResponse(
        summary=llm_out.summary,
        bugs=llm_out.bugs,
        fixed_code=fixed_code,
        verification_status="unverified",
        model_used=model_name,
        mode_used=req.mode,
        overall_pro_tip=llm_out.overall_pro_tip,
    )


def generate_testbench(
    req: GenerateTbRequest,
    client_factory: Callable[[str], genai.Client] | None = None,
) -> GenerateTbResponse:
    """Generate a cocotb 2.1.0 testbench strictly from module_name, ports, and spec."""
    # Prevent the Oracle Problem (GEMINI.md Rule 5): never pass req.code into the prompt.
    system_instruction = (
        "You are ChipCheck AI, a hardware verification engineer writing a spec-driven "
        "cocotb 2.1.0 Python testbench. "
        "Rules:\n"
        "1. Use ONLY the provided module_name, ports JSON, and plain-English specification.\n"
        "2. NEVER invent, rename, or assume any port names not listed in ports JSON.\n"
        "3. Use cocotb 2.1.0 syntax ONLY: `import cocotb`, `from cocotb.triggers import Timer`, "
        "`await Timer(1, unit=\"ns\")` (NEVER `units=`), and `int(dut.<port>.value)` to read "
        "both 1-bit and multi-bit signals.\n"
        "4. Write separate `@cocotb.test()` async functions with clear assertion messages.\n"
        "5. Return pure Python source in `testbench_code` without markdown ``` fences."
    )

    ports_json = json.dumps([p.model_dump() for p in req.ports], indent=2)
    prompt = (
        f"Target Top-Level Module: {req.module_name}\n\n"
        f"Exact Module Ports JSON (do not invent any other ports):\n{ports_json}\n\n"
        f"Plain-English Design Specification:\n{req.spec}\n"
    )

    llm_out, model_name = _generate_structured(
        prompt=prompt,
        system_instruction=system_instruction,
        response_schema=_GenerateTbLLMOutput,
        client_factory=client_factory,
    )

    tb_code = strip_markdown_fences(llm_out.testbench_code)
    if tb_code and not tb_code.endswith("\n"):
        tb_code += "\n"

    return GenerateTbResponse(
        testbench_code=tb_code,
        test_plan=llm_out.test_plan,
        verification_status="unverified",
        model_used=model_name,
    )
