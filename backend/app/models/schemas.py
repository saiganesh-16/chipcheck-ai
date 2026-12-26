"""Pydantic v2 request and response schemas for static RTL analysis."""

from typing import Literal

from pydantic import BaseModel, Field


class AnalyzeRequest(BaseModel):
    """Input payload containing the Verilog filename and RTL source code."""

    filename: str = Field(..., min_length=1, description="Verilog source filename")
    code: str = Field(..., description="Verilog/SystemVerilog RTL source code")


class PortInfo(BaseModel):
    """Extracted hardware port metadata from a Verilog module header."""

    name: str
    direction: Literal["input", "output", "inout", "ref"]
    width: int = Field(..., ge=1)


class LintIssue(BaseModel):
    """Normalized lint diagnostic from Verilator or Verible."""

    tool: Literal["verilator", "verible"]
    severity: str
    rule_id: str
    line: int = Field(..., ge=1)
    column: int = Field(..., ge=1)
    message: str


class AnalyzeResponse(BaseModel):
    """Combined static RTL parsing and deterministic lint response."""

    filename: str
    module_name: str
    ports: list[PortInfo]
    lint_issues: list[LintIssue]
    raw_verilator_output: str
    raw_verible_output: str


class HealthResponse(BaseModel):
    """Health check response."""

    status: str = "ok"


class SimulateRequest(BaseModel):
    """Input payload for running a cocotb + Icarus Verilog simulation."""

    filename: str = Field(..., min_length=1, description="Verilog source filename")
    code: str = Field(..., description="Verilog/SystemVerilog RTL source code")
    top_module: str = Field(..., min_length=1, description="Top-level Verilog module name")
    testbench_code: str = Field(..., description="Python cocotb testbench code")


class TestCaseResult(BaseModel):
    """Outcome of an individual cocotb @cocotb.test() case."""

    name: str
    passed: bool
    failure_message: str | None = None


class SimulateResponse(BaseModel):
    """Deterministic simulation result extracted from cocotb + Icarus Verilog."""

    passed: bool
    total_tests: int = Field(..., ge=0)
    passed_tests: int = Field(..., ge=0)
    failed_tests: int = Field(..., ge=0)
    test_cases: list[TestCaseResult]
    raw_sim_output: str
    execution_time_ms: int = Field(..., ge=0)

