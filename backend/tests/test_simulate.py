"""End-to-end and service tests for Phase 2c cocotb + Icarus simulation (real Docker)."""

from pathlib import Path
import sys

from fastapi.testclient import TestClient

BACKEND_DIR = Path(__file__).resolve().parents[1]
REPO_ROOT = BACKEND_DIR.parent
BENCHMARKS_DIR = REPO_ROOT / "benchmarks"

if str(BACKEND_DIR) not in sys.path:
    sys.path.insert(0, str(BACKEND_DIR))

from app.main import app  # noqa: E402
from app.services.sandbox import MAX_FILE_SIZE_BYTES, InvalidInputError  # noqa: E402
from app.services.simulator import (  # noqa: E402
    parse_cocotb_results_xml,
    validate_top_module,
    validate_verilog_safety,
)

client = TestClient(app)


def test_simulate_clean_alu_passes() -> None:
    rtl_code = (BENCHMARKS_DIR / "alu_8bit_clean.v").read_text(encoding="utf-8")
    tb_code = (BENCHMARKS_DIR / "test_alu_8bit.py").read_text(encoding="utf-8")

    resp = client.post(
        "/api/simulate",
        json={
            "filename": "alu_8bit_clean.v",
            "code": rtl_code,
            "top_module": "alu_8bit",
            "testbench_code": tb_code,
        },
    )
    assert resp.status_code == 200, resp.text
    data = resp.json()

    assert data["passed"] is True, data["raw_sim_output"]
    assert data["total_tests"] == 5
    assert data["passed_tests"] == 5
    assert data["failed_tests"] == 0
    assert data["execution_time_ms"] >= 0
    assert "__CHIPCHECK_RESULTS_XML_START__" not in data["raw_sim_output"]

    by_name = {tc["name"]: tc for tc in data["test_cases"]}
    assert set(by_name.keys()) == {
        "test_alu_add",
        "test_alu_sub",
        "test_alu_and",
        "test_alu_or",
        "test_alu_zero_flag",
    }
    assert all(tc["passed"] is True and tc["failure_message"] is None for tc in data["test_cases"])


def test_simulate_buggy_alu_catches_sub_and_or_bugs() -> None:
    rtl_code = (BENCHMARKS_DIR / "alu_8bit_buggy.v").read_text(encoding="utf-8")
    tb_code = (BENCHMARKS_DIR / "test_alu_8bit.py").read_text(encoding="utf-8")

    resp = client.post(
        "/api/simulate",
        json={
            "filename": "alu_8bit_buggy.v",
            "code": rtl_code,
            "top_module": "alu_8bit",
            "testbench_code": tb_code,
        },
    )
    assert resp.status_code == 200, resp.text
    data = resp.json()

    assert data["passed"] is False
    assert data["total_tests"] == 5
    assert data["failed_tests"] >= 2

    by_name = {tc["name"]: tc for tc in data["test_cases"]}
    assert by_name["test_alu_add"]["passed"] is True
    assert by_name["test_alu_and"]["passed"] is True
    assert by_name["test_alu_sub"]["passed"] is False
    assert "SUB failed" in (by_name["test_alu_sub"]["failure_message"] or "")
    assert by_name["test_alu_or"]["passed"] is False
    assert "OR failed" in (by_name["test_alu_or"]["failure_message"] or "")


def test_simulate_compilation_error_handled_cleanly() -> None:
    broken_rtl = "module broken_alu(input wire a, output wire b;\nassign b = a;\nendmodule\n"
    tb_code = (BENCHMARKS_DIR / "test_alu_8bit.py").read_text(encoding="utf-8")

    resp = client.post(
        "/api/simulate",
        json={
            "filename": "broken_alu.v",
            "code": broken_rtl,
            "top_module": "broken_alu",
            "testbench_code": tb_code,
        },
    )
    assert resp.status_code == 200, resp.text
    data = resp.json()

    assert data["passed"] is False
    assert data["failed_tests"] >= 1
    assert data["raw_sim_output"]


def test_simulate_oversized_payload_rejected() -> None:
    rtl_code = (BENCHMARKS_DIR / "alu_8bit_clean.v").read_text(encoding="utf-8")
    oversized_tb = "# pad\n" * 20_000
    assert len(oversized_tb.encode("utf-8")) > MAX_FILE_SIZE_BYTES

    resp = client.post(
        "/api/simulate",
        json={
            "filename": "alu_8bit_clean.v",
            "code": rtl_code,
            "top_module": "alu_8bit",
            "testbench_code": oversized_tb,
        },
    )
    assert resp.status_code == 413


def test_simulate_blocks_dangerous_system_tasks() -> None:
    tb_code = (BENCHMARKS_DIR / "test_alu_8bit.py").read_text(encoding="utf-8")
    evil_rtl = (
        "module evil; initial begin $system(\"cat /etc/passwd\"); end endmodule\n"
    )
    resp = client.post(
        "/api/simulate",
        json={
            "filename": "evil.v",
            "code": evil_rtl,
            "top_module": "evil",
            "testbench_code": tb_code,
        },
    )
    assert resp.status_code == 400


def test_simulator_validators_and_xml_parser() -> None:
    assert validate_top_module("alu_8bit") == "alu_8bit"
    for bad_mod in ("", "alu;rm", "1abc"):
        try:
            validate_top_module(bad_mod)
            raise AssertionError(f"Expected InvalidInputError for {bad_mod!r}")
        except InvalidInputError:
            pass

    for unsafe in (
        'initial $system("id");',
        'integer fd; initial fd = $fopen("out.txt", "w");',
        'initial $readmemh("/etc/passwd", mem);',
        'initial $readmemh("../secret.hex", mem);',
    ):
        try:
            validate_verilog_safety(unsafe)
            raise AssertionError(f"Expected InvalidInputError for {unsafe!r}")
        except InvalidInputError:
            pass

    # Local workspace readmemh should be permitted
    validate_verilog_safety('initial $readmemh("rom.hex", mem);')

    sample_xml = """
    <testsuites name="results">
      <testsuite name="all" package="all">
        <testcase name="test_pass" classname="test_tb" time="0.001" />
        <testcase name="test_fail" classname="test_tb" time="0.002">
          <failure message="AssertionError: expected 1, got 0" />
        </testcase>
      </testsuite>
    </testsuites>
    """
    parsed = parse_cocotb_results_xml(sample_xml)
    assert len(parsed) == 2
    assert parsed[0].name == "test_pass" and parsed[0].passed is True
    assert parsed[1].name == "test_fail" and parsed[1].passed is False
    assert "expected 1, got 0" in (parsed[1].failure_message or "")
