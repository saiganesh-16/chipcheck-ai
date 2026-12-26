"""Deterministic RTL linting service running Verilator and Verible in Docker."""

from dataclasses import dataclass
import re

from app.models.schemas import LintIssue
from app.services.sandbox import run_in_sandbox

_VERILATOR_LINE_RE = re.compile(
    r"^%(Warning|Error)(?:-([A-Za-z0-9_]+))?:\s+(.+?):(\d+):(?:(\d+):)?\s*(.+)$"
)
_VERIBLE_LINE_RE = re.compile(
    r"^(.+?):(\d+):(\d+)(?:-\d+)?:\s*(.+?)(?:\s+\[([A-Za-z0-9_-]+)\])?$"
)


@dataclass(frozen=True)
class LintReport:
    """Structured lint diagnostics alongside raw tool output."""

    issues: list[LintIssue]
    raw_verilator_output: str
    raw_verible_output: str


def parse_verilator_output(raw_output: str) -> list[LintIssue]:
    """Parse Verilator stdout/stderr lines into structured LintIssue objects."""
    issues: list[LintIssue] = []
    for raw_line in raw_output.splitlines():
        line = raw_line.strip()
        if not line:
            continue
        match = _VERILATOR_LINE_RE.match(line)
        if not match:
            continue

        level, rule_id, _filepath, line_str, col_str, message = match.groups()
        severity = "error" if level == "Error" else "warning"
        resolved_rule = rule_id or ("SYNTAX" if "syntax" in message.lower() else "ERROR")
        issues.append(
            LintIssue(
                tool="verilator",
                severity=severity,
                rule_id=resolved_rule,
                line=int(line_str),
                column=int(col_str) if col_str else 1,
                message=message.strip(),
            )
        )
    return issues


def parse_verible_output(raw_output: str) -> list[LintIssue]:
    """Parse verible-verilog-lint output lines into structured LintIssue objects."""
    issues: list[LintIssue] = []
    for raw_line in raw_output.splitlines():
        line = raw_line.strip()
        if not line:
            continue
        match = _VERIBLE_LINE_RE.match(line)
        if not match:
            continue

        _filepath, line_str, col_str, message, rule_id = match.groups()
        msg_clean = message.strip()
        is_syntax = "syntax error" in msg_clean.lower()
        severity = "error" if (is_syntax and not rule_id) else "warning"
        resolved_rule = rule_id or ("syntax-error" if is_syntax else "verible-lint")
        issues.append(
            LintIssue(
                tool="verible",
                severity=severity,
                rule_id=resolved_rule,
                line=int(line_str),
                column=int(col_str),
                message=msg_clean,
            )
        )
    return issues


def lint_rtl(filename: str, code: str) -> LintReport:
    """Run Verilator and Verible inside chipcheck-sandbox and aggregate diagnostics."""
    workspace_file = f"/workspace/{filename.strip()}"

    verilator_res = run_in_sandbox(
        filename=filename,
        code=code,
        command=["verilator", "--lint-only", "-Wall", workspace_file],
    )
    verible_res = run_in_sandbox(
        filename=filename,
        code=code,
        command=["verible-verilog-lint", workspace_file],
    )

    raw_verilator = verilator_res.combined_output
    raw_verible = verible_res.combined_output

    issues = [
        *parse_verilator_output(raw_verilator),
        *parse_verible_output(raw_verible),
    ]
    return LintReport(
        issues=issues,
        raw_verilator_output=raw_verilator,
        raw_verible_output=raw_verible,
    )
