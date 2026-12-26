"""Deterministic cocotb + Icarus Verilog simulation service in Docker sandbox."""

import re
import time
import xml.etree.ElementTree as ET

from app.models.schemas import SimulateResponse, TestCaseResult
from app.services.sandbox import (
    InvalidInputError,
    run_files_in_sandbox,
    validate_filename,
    validate_source_size,
)

SIM_TIMEOUT_SECONDS = 20

_VALID_MODULE_RE = re.compile(r"^[A-Za-z_][A-Za-z0-9_$]*$")
_DANGEROUS_TASK_RE = re.compile(r"\$(system|fopen)\b", re.IGNORECASE)
_READMEM_RE = re.compile(
    r"\$(readmem[bh])\s*\(\s*\"([^\"]+)\"",
    re.IGNORECASE,
)
_XML_START_MARKER = "__CHIPCHECK_RESULTS_XML_START__"
_XML_END_MARKER = "__CHIPCHECK_RESULTS_XML_END__"
_XML_BLOCK_RE = re.compile(
    rf"{re.escape(_XML_START_MARKER)}\s*(.*?)\s*{re.escape(_XML_END_MARKER)}",
    re.DOTALL,
)


def validate_top_module(top_module: str) -> str:
    """Validate that top_module is a safe Verilog identifier."""
    cleaned = top_module.strip()
    if not cleaned or not _VALID_MODULE_RE.match(cleaned):
        raise InvalidInputError(
            "top_module must be a valid Verilog identifier."
        )
    return cleaned


def validate_verilog_safety(code: str) -> None:
    """Block dangerous Verilog system tasks ($system, $fopen, external $readmemh)."""
    dangerous_match = _DANGEROUS_TASK_RE.search(code)
    if dangerous_match:
        raise InvalidInputError(
            f"Blocked unsafe Verilog system task: ${dangerous_match.group(1)}"
        )

    for mem_match in _READMEM_RE.finditer(code):
        task_name, mem_path = mem_match.groups()
        normalized = mem_path.strip()
        if (
            normalized.startswith(("/", "\\", "~"))
            or ".." in normalized
            or ":" in normalized
        ):
            raise InvalidInputError(
                f"Blocked ${task_name} referencing path outside workspace: {mem_path!r}"
            )


def _build_makefile(verilog_filename: str, top_module: str) -> str:
    return (
        "SIM ?= icarus\n"
        "TOPLEVEL_LANG ?= verilog\n"
        f"VERILOG_SOURCES = $(PWD)/{verilog_filename}\n"
        f"TOPLEVEL = {top_module}\n"
        "COCOTB_TEST_MODULES = test_tb\n\n"
        "include $(shell cocotb-config --makefiles)/Makefile.sim\n"
    )


def parse_cocotb_results_xml(xml_text: str) -> list[TestCaseResult]:
    """Parse cocotb JUnit-style results.xml content into TestCaseResult list."""
    root = ET.fromstring(xml_text.strip())
    results: list[TestCaseResult] = []
    for testcase in root.findall(".//testcase"):
        name = testcase.attrib.get("name", "unknown_test")
        failure = testcase.find("failure")
        if failure is None:
            failure = testcase.find("error")
        if failure is not None:
            msg = (
                failure.attrib.get("message")
                or (failure.text or "").strip()
                or "Test assertion failed."
            )
            results.append(
                TestCaseResult(name=name, passed=False, failure_message=msg)
            )
        else:
            results.append(
                TestCaseResult(name=name, passed=True, failure_message=None)
            )
    return results


def _extract_xml_and_clean_output(raw_output: str) -> tuple[str | None, str]:
    match = _XML_BLOCK_RE.search(raw_output)
    if not match:
        return None, raw_output.strip()
    xml_text = match.group(1).strip()
    cleaned = _XML_BLOCK_RE.sub("", raw_output).strip()
    return xml_text, cleaned


def _summarize_build_failure(raw_output: str) -> str:
    error_lines = [
        line.strip()
        for line in raw_output.splitlines()
        if "error" in line.lower() or "syntax" in line.lower()
    ]
    if error_lines:
        return "\n".join(error_lines[:5])
    non_empty = [line.strip() for line in raw_output.splitlines() if line.strip()]
    if non_empty:
        return "\n".join(non_empty[-5:])
    return "Simulation failed to compile or produce results.xml."


def simulate_rtl(
    filename: str,
    code: str,
    top_module: str,
    testbench_code: str,
) -> SimulateResponse:
    """Run cocotb + Icarus Verilog simulation inside chipcheck-sandbox."""
    safe_filename = validate_filename(filename)
    if safe_filename in {"Makefile", "test_tb.py"}:
        raise InvalidInputError(
            "Verilog filename must not collide with Makefile or test_tb.py."
        )
    safe_top_module = validate_top_module(top_module)
    validate_source_size(code)
    validate_source_size(testbench_code)
    validate_verilog_safety(code)

    makefile_content = _build_makefile(safe_filename, safe_top_module)
    shell_cmd = (
        "export COCOTB_ANSI_OUTPUT=0 && "
        "mkdir -p /tmp/sim && cp /workspace/* /tmp/sim/ && cd /tmp/sim && "
        "make; ec=$?; "
        f"if [ -f results.xml ]; then echo '{_XML_START_MARKER}'; "
        f"cat results.xml; echo '{_XML_END_MARKER}'; fi; "
        "exit $ec"
    )

    start_ns = time.perf_counter_ns()
    sandbox_res = run_files_in_sandbox(
        files={
            safe_filename: code,
            "test_tb.py": testbench_code,
            "Makefile": makefile_content,
        },
        command=["bash", "-c", shell_cmd],
        timeout_seconds=SIM_TIMEOUT_SECONDS,
    )
    execution_time_ms = max(0, (time.perf_counter_ns() - start_ns) // 1_000_000)

    xml_text, clean_output = _extract_xml_and_clean_output(
        sandbox_res.combined_output
    )

    if not xml_text:
        summary = _summarize_build_failure(clean_output)
        return SimulateResponse(
            passed=False,
            total_tests=1,
            passed_tests=0,
            failed_tests=1,
            test_cases=[
                TestCaseResult(
                    name="compilation",
                    passed=False,
                    failure_message=summary,
                )
            ],
            raw_sim_output=clean_output,
            execution_time_ms=execution_time_ms,
        )

    try:
        test_cases = parse_cocotb_results_xml(xml_text)
    except ET.ParseError as exc:
        return SimulateResponse(
            passed=False,
            total_tests=1,
            passed_tests=0,
            failed_tests=1,
            test_cases=[
                TestCaseResult(
                    name="results_xml_parse",
                    passed=False,
                    failure_message=f"Malformed results.xml: {exc}",
                )
            ],
            raw_sim_output=clean_output,
            execution_time_ms=execution_time_ms,
        )

    if not test_cases:
        summary = _summarize_build_failure(clean_output)
        return SimulateResponse(
            passed=False,
            total_tests=1,
            passed_tests=0,
            failed_tests=1,
            test_cases=[
                TestCaseResult(
                    name="simulation",
                    passed=False,
                    failure_message=summary,
                )
            ],
            raw_sim_output=clean_output,
            execution_time_ms=execution_time_ms,
        )

    total_tests = len(test_cases)
    passed_tests = sum(1 for tc in test_cases if tc.passed)
    failed_tests = total_tests - passed_tests
    overall_passed = failed_tests == 0 and total_tests > 0 and sandbox_res.returncode == 0

    return SimulateResponse(
        passed=overall_passed,
        total_tests=total_tests,
        passed_tests=passed_tests,
        failed_tests=failed_tests,
        test_cases=test_cases,
        raw_sim_output=clean_output,
        execution_time_ms=execution_time_ms,
    )
