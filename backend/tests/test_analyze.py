"""End-to-end and service tests for Phase 2a static RTL analysis (real Docker)."""

from pathlib import Path
import sys

from fastapi.testclient import TestClient

BACKEND_DIR = Path(__file__).resolve().parents[1]
REPO_ROOT = BACKEND_DIR.parent
BENCHMARKS_DIR = REPO_ROOT / "benchmarks"

if str(BACKEND_DIR) not in sys.path:
    sys.path.insert(0, str(BACKEND_DIR))

from app.main import app  # noqa: E402
from app.services.linter import parse_verible_output, parse_verilator_output  # noqa: E402
from app.services.rtl_parser import parse_rtl  # noqa: E402
from app.services.sandbox import (  # noqa: E402
    MAX_FILE_SIZE_BYTES,
    InvalidInputError,
    PayloadTooLargeError,
    run_in_sandbox,
    validate_filename,
    validate_source_size,
)

client = TestClient(app)


def test_health_endpoint() -> None:
    resp = client.get("/health")
    assert resp.status_code == 200
    assert resp.json() == {"status": "ok"}


def test_analyze_clean_alu() -> None:
    code = (BENCHMARKS_DIR / "alu_8bit_clean.v").read_text(encoding="utf-8")
    resp = client.post(
        "/api/analyze",
        json={"filename": "alu_8bit_clean.v", "code": code},
    )
    assert resp.status_code == 200, resp.text
    data = resp.json()

    assert data["filename"] == "alu_8bit_clean.v"
    assert data["module_name"] == "alu_8bit"
    assert data["ports"] == [
        {"name": "a", "direction": "input", "width": 8},
        {"name": "b", "direction": "input", "width": 8},
        {"name": "op", "direction": "input", "width": 2},
        {"name": "result", "direction": "output", "width": 8},
        {"name": "zero", "direction": "output", "width": 1},
    ]

    verilator_latch_issues = [
        issue
        for issue in data["lint_issues"]
        if issue["tool"] == "verilator" and issue["rule_id"] == "LATCH"
    ]
    assert verilator_latch_issues == []
    assert isinstance(data["raw_verilator_output"], str)
    assert isinstance(data["raw_verible_output"], str)


def test_analyze_buggy_alu() -> None:
    code = (BENCHMARKS_DIR / "alu_8bit_buggy.v").read_text(encoding="utf-8")
    resp = client.post(
        "/api/analyze",
        json={"filename": "alu_8bit_buggy.v", "code": code},
    )
    assert resp.status_code == 200, resp.text
    data = resp.json()

    assert data["module_name"] == "alu_8bit"
    assert len(data["ports"]) == 5

    verilator_latches = [
        issue
        for issue in data["lint_issues"]
        if issue["tool"] == "verilator"
        and issue["rule_id"] == "LATCH"
        and issue["line"] == 10
    ]
    assert len(verilator_latches) >= 1
    assert "LATCH" in data["raw_verilator_output"]

    verible_always_comb = [
        issue
        for issue in data["lint_issues"]
        if issue["tool"] == "verible"
        and issue["rule_id"] == "always-comb"
        and issue["line"] == 10
    ]
    assert len(verible_always_comb) >= 1
    assert "always-comb" in data["raw_verible_output"]


def test_analyze_oversized_payload_rejected() -> None:
    oversized_code = "module big; endmodule\n" + ("// pad\n" * 20_000)
    assert len(oversized_code.encode("utf-8")) > MAX_FILE_SIZE_BYTES

    resp = client.post(
        "/api/analyze",
        json={"filename": "big.v", "code": oversized_code},
    )
    assert resp.status_code in (400, 413)


def test_analyze_invalid_filename_rejected() -> None:
    resp = client.post(
        "/api/analyze",
        json={"filename": "../secret.v", "code": "module m; endmodule\n"},
    )
    assert resp.status_code == 400


def test_sandbox_validation_and_nonzero_exit() -> None:
    assert validate_filename("alu_8bit.v") == "alu_8bit.v"
    for bad in ("", "..", "../foo.v", "dir/foo.v", "foo;rm.v"):
        try:
            validate_filename(bad)
            raise AssertionError(f"Expected InvalidInputError for {bad!r}")
        except InvalidInputError:
            pass

    try:
        validate_source_size("x" * (MAX_FILE_SIZE_BYTES + 1))
        raise AssertionError("Expected PayloadTooLargeError")
    except PayloadTooLargeError:
        pass

    buggy_code = (BENCHMARKS_DIR / "alu_8bit_buggy.v").read_text(encoding="utf-8")
    res = run_in_sandbox(
        filename="alu_8bit_buggy.v",
        code=buggy_code,
        command=["verilator", "--lint-only", "-Wall", "/workspace/alu_8bit_buggy.v"],
    )
    assert res.returncode != 0
    assert "LATCH" in res.combined_output


def test_rtl_parser_service_direct() -> None:
    clean_code = (BENCHMARKS_DIR / "alu_8bit_clean.v").read_text(encoding="utf-8")
    parsed = parse_rtl("alu_8bit_clean.v", clean_code)
    assert parsed.module_name == "alu_8bit"
    assert len(parsed.ports) == 5


def test_linter_parsers() -> None:
    verilator_sample = (
        "%Warning-LATCH: /workspace/alu_8bit_buggy.v:10:5: "
        "Latch inferred for signal 'result'\n"
        "%Error: Exiting due to 1 warning(s)\n"
    )
    verilator_issues = parse_verilator_output(verilator_sample)
    assert len(verilator_issues) == 1
    assert verilator_issues[0].tool == "verilator"
    assert verilator_issues[0].rule_id == "LATCH"
    assert verilator_issues[0].line == 10
    assert verilator_issues[0].column == 5

    verible_sample = (
        "/workspace/alu_8bit_buggy.v:10:5-10: Use 'always_comb' instead of "
        "'always @(*)'. [Style: combinational-logic] [always-comb]\n"
    )
    verible_issues = parse_verible_output(verible_sample)
    assert len(verible_issues) == 1
    assert verible_issues[0].tool == "verible"
    assert verible_issues[0].rule_id == "always-comb"
    assert verible_issues[0].line == 10
    assert verible_issues[0].column == 5
