"""Tests for Phase 3a AI Verification Assistant endpoints and closed-loop verification."""

import os
from pathlib import Path
import sys
from types import SimpleNamespace

from fastapi.testclient import TestClient
from google.genai import errors as genai_errors
import pytest

BACKEND_DIR = Path(__file__).resolve().parents[1]
REPO_ROOT = BACKEND_DIR.parent
BENCHMARKS_DIR = REPO_ROOT / "benchmarks"

if str(BACKEND_DIR) not in sys.path:
    sys.path.insert(0, str(BACKEND_DIR))

from app.main import app  # noqa: E402
from app.services import ai_assistant  # noqa: E402

client = TestClient(app)


class _FakeModels:
    def __init__(self, response=None, exc: Exception | None = None):
        self._response = response
        self._exc = exc
        self.calls: list[dict] = []

    def generate_content(self, **kwargs):
        self.calls.append(kwargs)
        if self._exc is not None:
            raise self._exc
        return self._response


class _FakeClient:
    def __init__(self, models: _FakeModels):
        self.models = models


def test_ai_endpoints_return_503_when_api_key_missing(
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    monkeypatch.delenv("GEMINI_API_KEY", raising=False)

    diag_resp = client.post(
        "/api/ai/diagnose",
        json={"filename": "alu_8bit.v", "code": "module alu_8bit; endmodule\n"},
    )
    assert diag_resp.status_code == 503
    assert "GEMINI_API_KEY" in diag_resp.json()["detail"]

    tb_resp = client.post(
        "/api/ai/generate-tb",
        json={
            "filename": "alu_8bit.v",
            "code": "module alu_8bit; endmodule\n",
            "module_name": "alu_8bit",
            "ports": [{"name": "a", "direction": "input", "width": 8}],
            "spec": "8-bit ALU",
        },
    )
    assert tb_resp.status_code == 503
    assert "GEMINI_API_KEY" in tb_resp.json()["detail"]


def test_ai_diagnose_schema_and_fence_stripping(
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    monkeypatch.setenv("GEMINI_API_KEY", "test-key")
    monkeypatch.setenv("GEMINI_MODEL", "gemini-2.5-flash")

    fake_parsed = ai_assistant._DiagnoseLLMOutput(
        summary="Found latch and subtraction bugs.",
        bugs=[
            {
                "title": "Incorrect subtraction operator",
                "line": 14,
                "severity": "functional",
                "root_cause": "op == 2'b01 computes a + b instead of a - b.",
                "evidence": "test_alu_sub failed: SUB failed for a=50, b=15",
                "brief_tip": "Use '-' instead of '+' for subtraction.",
                "mentor_explanation": "Think of op == 2'b01 like pressing the minus button on a calculator.",
                "how_to_fix_steps": ["Go to line 14", "Replace a + b with a - b"],
                "better_coding_practice": "Use a case(op) statement with a default branch.",
            }
        ],
        fixed_code="```systemverilog\nmodule alu_8bit; endmodule\n```",
        overall_pro_tip="Always cover every opcode in combinational logic.",
    )
    fake_models = _FakeModels(response=SimpleNamespace(parsed=fake_parsed, text=""))
    monkeypatch.setattr(
        ai_assistant,
        "_default_client_factory",
        lambda _key: _FakeClient(fake_models),
    )

    resp = client.post(
        "/api/ai/diagnose",
        json={
            "filename": "alu_8bit_buggy.v",
            "code": "module alu_8bit; endmodule\n",
            "module_name": "alu_8bit",
            "ports": [{"name": "a", "direction": "input", "width": 8}],
            "lint_issues": [
                {
                    "tool": "verilator",
                    "severity": "warning",
                    "rule_id": "LATCH",
                    "line": 10,
                    "column": 5,
                    "message": "Latch inferred for signal 'result'",
                }
            ],
            "mode": "autofix",
        },
    )
    assert resp.status_code == 200, resp.text
    data = resp.json()
    assert data["verification_status"] == "unverified"
    assert data["model_used"] == "gemini-2.5-flash"
    assert data["mode_used"] == "autofix"
    assert data["fixed_code"] == "module alu_8bit; endmodule\n"
    assert data["overall_pro_tip"] == "Always cover every opcode in combinational logic."
    assert len(data["bugs"]) == 1
    assert data["bugs"][0]["severity"] == "functional"
    assert data["bugs"][0]["brief_tip"] == "Use '-' instead of '+' for subtraction."


def test_ai_diagnose_mentor_mode_clears_fixed_code(
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    monkeypatch.setenv("GEMINI_API_KEY", "test-key")
    monkeypatch.delenv("GEMINI_MODEL", raising=False)

    fake_parsed = ai_assistant._DiagnoseLLMOutput(
        summary="You're very close—just one missing branch and one operator mix-up.",
        bugs=[
            {
                "title": "Unintentional memory latch on result",
                "line": 10,
                "severity": "warning",
                "root_cause": "Missing branch for op == 2'b11 leaves result unassigned.",
                "evidence": "Verilator LATCH warning on line 10",
                "brief_tip": "Always give result a value for every possible op input.",
                "mentor_explanation": "Imagine a whiteboard that nobody erases when op is 3.",
                "how_to_fix_steps": [
                    "Check line 10's always block.",
                    "Add an else branch for op == 2'b11.",
                ],
                "better_coding_practice": "Assign result = 8'd0 at the top of always_comb.",
            }
        ],
        fixed_code="module should_be_stripped; endmodule\n",
        overall_pro_tip="Use always_comb with default assignments to prevent latches.",
    )
    fake_models = _FakeModels(response=SimpleNamespace(parsed=fake_parsed, text=""))
    monkeypatch.setattr(
        ai_assistant,
        "_default_client_factory",
        lambda _key: _FakeClient(fake_models),
    )

    resp = client.post(
        "/api/ai/diagnose",
        json={
            "filename": "alu_8bit_buggy.v",
            "code": "module alu_8bit; endmodule\n",
        },
    )
    assert resp.status_code == 200, resp.text
    data = resp.json()
    assert data["mode_used"] == "mentor"
    assert data["fixed_code"] == ""
    assert data["overall_pro_tip"] == (
        "Use always_comb with default assignments to prevent latches."
    )
    bug = data["bugs"][0]
    assert bug["brief_tip"]
    assert bug["mentor_explanation"]
    assert len(bug["how_to_fix_steps"]) == 2
    assert bug["better_coding_practice"]


def test_ai_generate_tb_schema_and_anti_oracle(
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    monkeypatch.setenv("GEMINI_API_KEY", "test-key")
    monkeypatch.delenv("GEMINI_MODEL", raising=False)

    fake_parsed = ai_assistant._GenerateTbLLMOutput(
        testbench_code="```python\nimport cocotb\n```",
        test_plan=["Test ADD", "Test SUB"],
    )
    fake_models = _FakeModels(response=SimpleNamespace(parsed=fake_parsed, text=""))
    monkeypatch.setattr(
        ai_assistant,
        "_default_client_factory",
        lambda _key: _FakeClient(fake_models),
    )

    secret_rtl_marker = "SECRET_INTERNAL_RTL_BODY_DO_NOT_LEAK"
    resp = client.post(
        "/api/ai/generate-tb",
        json={
            "filename": "alu_8bit.v",
            "code": f"module alu_8bit; // {secret_rtl_marker}\nendmodule\n",
            "module_name": "alu_8bit",
            "ports": [
                {"name": "a", "direction": "input", "width": 8},
                {"name": "b", "direction": "input", "width": 8},
                {"name": "op", "direction": "input", "width": 2},
                {"name": "result", "direction": "output", "width": 8},
                {"name": "zero", "direction": "output", "width": 1},
            ],
            "spec": "8-bit combinational ALU supporting ADD, SUB, AND, OR.",
        },
    )
    assert resp.status_code == 200, resp.text
    data = resp.json()
    assert data["verification_status"] == "unverified"
    assert data["model_used"] == "gemini-3.5-flash-lite"
    assert data["testbench_code"] == "import cocotb\n"
    assert data["test_plan"] == ["Test ADD", "Test SUB"]

    # Anti-Oracle guarantee: RTL implementation body must never be sent to Gemini.
    assert len(fake_models.calls) == 1
    sent_prompt = fake_models.calls[0]["contents"]
    assert secret_rtl_marker not in sent_prompt


def test_ai_rate_limit_and_upstream_error_mapping(
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    monkeypatch.setenv("GEMINI_API_KEY", "test-key")

    rate_err = genai_errors.APIError(
        429,
        {"error": {"code": 429, "status": "RESOURCE_EXHAUSTED", "message": "Quota exceeded"}},
    )
    monkeypatch.setattr(
        ai_assistant,
        "_default_client_factory",
        lambda _key: _FakeClient(_FakeModels(exc=rate_err)),
    )
    resp_429 = client.post(
        "/api/ai/diagnose",
        json={"filename": "alu.v", "code": "module alu; endmodule\n"},
    )
    assert resp_429.status_code == 429

    upstream_err = genai_errors.APIError(
        500,
        {"error": {"code": 500, "status": "INTERNAL", "message": "Upstream error"}},
    )
    monkeypatch.setattr(
        ai_assistant,
        "_default_client_factory",
        lambda _key: _FakeClient(_FakeModels(exc=upstream_err)),
    )
    resp_502 = client.post(
        "/api/ai/diagnose",
        json={"filename": "alu.v", "code": "module alu; endmodule\n"},
    )
    assert resp_502.status_code == 502


@pytest.mark.skipif(
    not (os.getenv("GEMINI_API_KEY") or "").strip(),
    reason="GEMINI_API_KEY not configured in backend/.env or environment",
)
def test_live_closed_loop_diagnose_and_reverify_in_docker() -> None:
    buggy_code = (BENCHMARKS_DIR / "alu_8bit_buggy.v").read_text(encoding="utf-8")
    spec_text = (BENCHMARKS_DIR / "alu_8bit_spec.txt").read_text(encoding="utf-8")
    tb_code = (BENCHMARKS_DIR / "test_alu_8bit.py").read_text(encoding="utf-8")

    # 1. Real static analysis inside Docker
    analyze_resp = client.post(
        "/api/analyze",
        json={"filename": "alu_8bit_buggy.v", "code": buggy_code},
    )
    assert analyze_resp.status_code == 200, analyze_resp.text
    analyze_data = analyze_resp.json()

    # 2. Real simulation inside Docker (buggy RTL must fail)
    sim_before_resp = client.post(
        "/api/simulate",
        json={
            "filename": "alu_8bit_buggy.v",
            "code": buggy_code,
            "top_module": analyze_data["module_name"],
            "testbench_code": tb_code,
        },
    )
    assert sim_before_resp.status_code == 200, sim_before_resp.text
    sim_before = sim_before_resp.json()
    assert sim_before["passed"] is False

    # 3. Real Gemini diagnosis grounded on real tool outputs (autofix mode)
    diag_resp = client.post(
        "/api/ai/diagnose",
        json={
            "filename": "alu_8bit_buggy.v",
            "code": buggy_code,
            "module_name": analyze_data["module_name"],
            "ports": analyze_data["ports"],
            "lint_issues": analyze_data["lint_issues"],
            "simulation_result": sim_before,
            "spec": spec_text,
            "mode": "autofix",
        },
    )
    assert diag_resp.status_code == 200, diag_resp.text
    diag_data = diag_resp.json()
    assert diag_data["verification_status"] == "unverified"
    assert diag_data["mode_used"] == "autofix"
    assert len(diag_data["bugs"]) >= 1
    assert diag_data["bugs"][0]["brief_tip"]
    assert diag_data["bugs"][0]["mentor_explanation"]
    assert diag_data["overall_pro_tip"]
    assert diag_data["fixed_code"].strip()

    # 4. Feed AI's fixed_code back into real Docker simulation -> must PASS!
    sim_after_resp = client.post(
        "/api/simulate",
        json={
            "filename": "alu_8bit.v",
            "code": diag_data["fixed_code"],
            "top_module": analyze_data["module_name"],
            "testbench_code": tb_code,
        },
    )
    assert sim_after_resp.status_code == 200, sim_after_resp.text
    sim_after = sim_after_resp.json()
    assert sim_after["passed"] is True, sim_after["raw_sim_output"]
    assert sim_after["failed_tests"] == 0
