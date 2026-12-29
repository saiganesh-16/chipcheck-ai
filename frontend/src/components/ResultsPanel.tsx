import { useState } from "react";
import {
  AlertTriangle,
  CheckCircle2,
  ChevronDown,
  ChevronRight,
  Clock,
  Cpu,
  FlaskConical,
  ShieldCheck,
  Terminal,
  XCircle,
} from "lucide-react";
import type { AnalyzeResponse, LintIssue, PortInfo } from "../api/analyze";
import type { SimulateResponse } from "../api/simulate";

interface ResultsPanelProps {
  result: AnalyzeResponse | null;
  simResult: SimulateResponse | null;
  isAnalyzing: boolean;
  isSimulating: boolean;
  onSelectIssue: (issue: LintIssue) => void;
}

function directionBadgeClass(direction: PortInfo["direction"]): string {
  switch (direction) {
    case "input":
      return "border-cyan-500/30 bg-cyan-500/10 text-cyan-300";
    case "output":
      return "border-emerald-500/30 bg-emerald-500/10 text-emerald-300";
    case "inout":
      return "border-violet-500/30 bg-violet-500/10 text-violet-300";
    default:
      return "border-slate-600 bg-slate-800 text-slate-300";
  }
}

function toolBadgeClass(tool: LintIssue["tool"]): string {
  return tool === "verilator"
    ? "border-indigo-500/30 bg-indigo-500/15 text-indigo-300"
    : "border-sky-500/30 bg-sky-500/15 text-sky-300";
}

function isErrorSeverity(severity: string): boolean {
  return severity.toLowerCase() === "error";
}

export function ResultsPanel({
  result,
  simResult,
  isAnalyzing,
  isSimulating,
  onSelectIssue,
}: ResultsPanelProps) {
  const [rawLintOpen, setRawLintOpen] = useState(false);
  const [rawSimOpen, setRawSimOpen] = useState(false);
  const [collapsedFailures, setCollapsedFailures] = useState<Record<string, boolean>>({});

  const errorCount =
    result?.lint_issues.filter((i) => isErrorSeverity(i.severity)).length ?? 0;
  const warningCount =
    result?.lint_issues.filter((i) => !isErrorSeverity(i.severity)).length ?? 0;

  const hasAnyResult = Boolean(result || simResult);
  const isBusy = isAnalyzing || isSimulating;

  const toggleFailureMessage = (key: string) => {
    setCollapsedFailures((prev) => ({
      ...prev,
      [key]: !prev[key],
    }));
  };

  return (
    <aside className="flex h-full flex-col overflow-hidden bg-slate-900/60">
      <div className="flex items-center justify-between border-b border-slate-800 bg-slate-900 px-4 py-2.5">
        <div className="inline-flex items-center gap-2 rounded-full border border-emerald-500/30 bg-emerald-500/10 px-2.5 py-1 text-xs font-medium text-emerald-300">
          <ShieldCheck className="h-3.5 w-3.5" />
          Tool-Verified Facts (Docker Sandbox)
        </div>
        {result && (
          <span className="font-mono text-[11px] text-slate-400">
            {result.filename}
          </span>
        )}
      </div>

      <div className="flex-1 space-y-4 overflow-y-auto p-4">
        {!hasAnyResult && !isBusy && (
          <div className="rounded-xl border border-dashed border-slate-800 bg-slate-950/60 p-6 text-center">
            <Cpu className="mx-auto mb-2.5 h-8 w-8 text-slate-600" />
            <p className="text-sm font-medium text-slate-300">
              No verification results yet
            </p>
            <p className="mt-1 text-xs text-slate-500">
              Load a benchmark preset or edit Verilog/testbench code on the
              left, then click{" "}
              <span className="text-cyan-400">Run Static Analysis</span> or{" "}
              <span className="text-emerald-400">Run Simulation</span>.
            </p>
          </div>
        )}

        {isAnalyzing && (
          <div className="rounded-xl border border-slate-800 bg-slate-950/60 p-4 text-center">
            <p className="text-xs font-medium text-cyan-300">
              Running Verible syntax parser, Verilator lint, and Verible lint
              inside chipcheck-sandbox...
            </p>
          </div>
        )}

        {isSimulating && (
          <div className="rounded-xl border border-slate-800 bg-slate-950/60 p-4 text-center">
            <p className="text-xs font-medium text-emerald-300">
              Compiling with Icarus Verilog and running cocotb testbench inside
              chipcheck-sandbox...
            </p>
          </div>
        )}

        {result && (
          <>
            {/* Extracted Module Interface */}
            <section className="rounded-xl border border-slate-800 bg-slate-950/70">
              <div className="flex items-center justify-between border-b border-slate-800 px-3.5 py-2.5">
                <h2 className="text-xs font-semibold uppercase tracking-wider text-slate-300">
                  Extracted Module Interface
                </h2>
                <span className="rounded border border-slate-700 bg-slate-900 px-2 py-0.5 font-mono text-xs text-cyan-300">
                  {result.module_name || "(unknown module)"}
                </span>
              </div>

              {result.ports.length === 0 ? (
                <p className="px-3.5 py-3 text-xs text-slate-500">
                  No module ports extracted. Check syntax diagnostics below.
                </p>
              ) : (
                <div className="overflow-x-auto">
                  <table className="w-full text-left text-xs">
                    <thead className="border-b border-slate-800/80 bg-slate-900/50 text-[11px] uppercase tracking-wider text-slate-400">
                      <tr>
                        <th className="px-3.5 py-2 font-medium">Name</th>
                        <th className="px-3.5 py-2 font-medium">Direction</th>
                        <th className="px-3.5 py-2 text-right font-medium">
                          Width
                        </th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-800/60">
                      {result.ports.map((port) => (
                        <tr
                          key={`${port.direction}-${port.name}`}
                          className="hover:bg-slate-900/40"
                        >
                          <td className="px-3.5 py-2 font-mono text-slate-100">
                            {port.name}
                          </td>
                          <td className="px-3.5 py-2">
                            <span
                              className={`inline-block rounded border px-1.5 py-0.5 font-mono text-[11px] ${directionBadgeClass(
                                port.direction
                              )}`}
                            >
                              {port.direction}
                            </span>
                          </td>
                          <td className="px-3.5 py-2 text-right font-mono text-slate-300">
                            {port.width}{" "}
                            <span className="text-slate-500">
                              {port.width === 1 ? "bit" : "bits"}
                            </span>
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              )}
            </section>

            {/* Lint Diagnostics */}
            <section className="rounded-xl border border-slate-800 bg-slate-950/70">
              <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-800 px-3.5 py-2.5">
                <h2 className="text-xs font-semibold uppercase tracking-wider text-slate-300">
                  Lint Diagnostics
                </h2>
                <div className="flex items-center gap-2 text-xs">
                  <span className="inline-flex items-center gap-1 rounded border border-rose-500/30 bg-rose-500/10 px-2 py-0.5 font-medium text-rose-300">
                    <XCircle className="h-3 w-3" />
                    {errorCount} {errorCount === 1 ? "Error" : "Errors"}
                  </span>
                  <span className="inline-flex items-center gap-1 rounded border border-amber-500/30 bg-amber-500/10 px-2 py-0.5 font-medium text-amber-300">
                    <AlertTriangle className="h-3 w-3" />
                    {warningCount} {warningCount === 1 ? "Warning" : "Warnings"}
                  </span>
                </div>
              </div>

              {result.lint_issues.length === 0 ? (
                <div className="flex items-center gap-2.5 px-3.5 py-4 text-xs text-emerald-300">
                  <CheckCircle2 className="h-4 w-4 shrink-0" />
                  <span>
                    Clean pass — zero errors or warnings reported by Verilator
                    and Verible.
                  </span>
                </div>
              ) : (
                <ul className="divide-y divide-slate-800/70">
                  {result.lint_issues.map((issue, idx) => {
                    const isErr = isErrorSeverity(issue.severity);
                    return (
                      <li
                        key={`${issue.tool}-${issue.rule_id}-${issue.line}-${issue.column}-${idx}`}
                      >
                        <button
                          type="button"
                          onClick={() => onSelectIssue(issue)}
                          className="w-full px-3.5 py-3 text-left transition-colors hover:bg-slate-900/80 focus:bg-slate-900 focus:outline-none"
                        >
                          <div className="flex flex-wrap items-center justify-between gap-2">
                            <div className="flex flex-wrap items-center gap-1.5">
                              <span
                                className={`rounded border px-1.5 py-0.5 font-mono text-[10px] font-semibold uppercase ${toolBadgeClass(
                                  issue.tool
                                )}`}
                              >
                                {issue.tool}
                              </span>
                              <span
                                className={`rounded border px-1.5 py-0.5 text-[10px] font-semibold uppercase ${
                                  isErr
                                    ? "border-rose-500/30 bg-rose-500/15 text-rose-300"
                                    : "border-amber-500/30 bg-amber-500/15 text-amber-300"
                                }`}
                              >
                                {issue.severity}
                              </span>
                              <span className="rounded bg-slate-800 px-1.5 py-0.5 font-mono text-[11px] text-slate-200">
                                {issue.rule_id}
                              </span>
                            </div>
                            <span className="font-mono text-[11px] text-cyan-400">
                              Ln {issue.line}, Col {issue.column}
                            </span>
                          </div>
                          <p className="mt-1.5 text-xs leading-relaxed text-slate-300">
                            {issue.message}
                          </p>
                        </button>
                      </li>
                    );
                  })}
                </ul>
              )}
            </section>
          </>
        )}

        {/* Functional Simulation (Icarus + cocotb) */}
        {simResult && (
          <section className="rounded-xl border border-slate-800 bg-slate-950/70">
            <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-800 px-3.5 py-2.5">
              <div className="flex items-center gap-2">
                <FlaskConical className="h-3.5 w-3.5 text-emerald-400" />
                <h2 className="text-xs font-semibold uppercase tracking-wider text-slate-300">
                  Functional Simulation (Icarus + cocotb)
                </h2>
              </div>
              <div className="flex items-center gap-2 text-xs">
                <span
                  className={`inline-flex items-center gap-1 rounded border px-2 py-0.5 font-semibold ${
                    simResult.passed
                      ? "border-emerald-500/40 bg-emerald-500/15 text-emerald-300"
                      : "border-rose-500/40 bg-rose-500/15 text-rose-300"
                  }`}
                >
                  {simResult.passed ? (
                    <CheckCircle2 className="h-3 w-3" />
                  ) : (
                    <XCircle className="h-3 w-3" />
                  )}
                  {simResult.passed ? "PASS" : "FAIL"}
                </span>
                <span className="rounded border border-slate-700 bg-slate-900 px-2 py-0.5 font-mono text-[11px] text-slate-200">
                  {simResult.passed_tests} / {simResult.total_tests} passed
                </span>
                <span className="inline-flex items-center gap-1 rounded border border-slate-800 bg-slate-900 px-2 py-0.5 font-mono text-[11px] text-slate-400">
                  <Clock className="h-3 w-3" />
                  {simResult.execution_time_ms} ms
                </span>
              </div>
            </div>

            <ul className="divide-y divide-slate-800/70">
              {simResult.test_cases.map((tc, idx) => {
                const key = `${tc.name}-${idx}`;
                const hasFailure = !tc.passed && Boolean(tc.failure_message);
                const isExpanded = !collapsedFailures[key];

                return (
                  <li key={key} className="px-3.5 py-2.5">
                    <div className="flex items-center justify-between gap-2">
                      <div className="flex items-center gap-2">
                        {tc.passed ? (
                          <CheckCircle2 className="h-4 w-4 shrink-0 text-emerald-400" />
                        ) : (
                          <XCircle className="h-4 w-4 shrink-0 text-rose-400" />
                        )}
                        <span className="font-mono text-xs text-slate-100">
                          {tc.name}
                        </span>
                      </div>

                      {hasFailure ? (
                        <button
                          type="button"
                          onClick={() => toggleFailureMessage(key)}
                          className="inline-flex items-center gap-1 rounded px-1.5 py-0.5 text-[11px] text-rose-300 hover:bg-rose-950/60"
                        >
                          {isExpanded ? (
                            <>
                              <ChevronDown className="h-3 w-3" />
                              Hide details
                            </>
                          ) : (
                            <>
                              <ChevronRight className="h-3 w-3" />
                              Show failure
                            </>
                          )}
                        </button>
                      ) : (
                        <span className="text-[11px] font-medium text-emerald-400">
                          Passed
                        </span>
                      )}
                    </div>

                    {hasFailure && isExpanded && (
                      <pre className="mt-2 overflow-x-auto rounded-lg border border-rose-500/30 bg-rose-950/30 p-2.5 font-mono text-[11px] leading-relaxed text-rose-200 whitespace-pre-wrap">
                        {tc.failure_message}
                      </pre>
                    )}
                  </li>
                );
              })}
            </ul>

            <div className="border-t border-slate-800">
              <button
                type="button"
                onClick={() => setRawSimOpen((prev) => !prev)}
                className="flex w-full items-center justify-between px-3.5 py-2 text-left text-[11px] font-semibold uppercase tracking-wider text-slate-400 transition-colors hover:bg-slate-900/60 hover:text-slate-200"
              >
                <span className="inline-flex items-center gap-2">
                  <Terminal className="h-3.5 w-3.5" />
                  Raw Simulation Output
                </span>
                {rawSimOpen ? (
                  <ChevronDown className="h-4 w-4" />
                ) : (
                  <ChevronRight className="h-4 w-4" />
                )}
              </button>
              {rawSimOpen && (
                <div className="border-t border-slate-800 p-3.5">
                  <pre className="max-h-56 overflow-auto rounded-lg border border-slate-800 bg-slate-950 p-2.5 font-mono text-[11px] leading-relaxed text-slate-300">
                    {simResult.raw_sim_output || "(no simulation output)"}
                  </pre>
                </div>
              )}
            </div>
          </section>
        )}

        {/* Raw Static Lint Output Drawer */}
        {result && (
          <section className="rounded-xl border border-slate-800 bg-slate-950/70">
            <button
              type="button"
              onClick={() => setRawLintOpen((prev) => !prev)}
              className="flex w-full items-center justify-between px-3.5 py-2.5 text-left text-xs font-semibold uppercase tracking-wider text-slate-300 transition-colors hover:bg-slate-900/60"
            >
              <span className="inline-flex items-center gap-2">
                <Terminal className="h-3.5 w-3.5 text-slate-400" />
                Raw Lint Output
              </span>
              {rawLintOpen ? (
                <ChevronDown className="h-4 w-4 text-slate-400" />
              ) : (
                <ChevronRight className="h-4 w-4 text-slate-400" />
              )}
            </button>

            {rawLintOpen && (
              <div className="space-y-3 border-t border-slate-800 p-3.5">
                <div>
                  <div className="mb-1 text-[11px] font-medium text-indigo-300">
                    verilator --lint-only -Wall
                  </div>
                  <pre className="max-h-48 overflow-auto rounded-lg border border-slate-800 bg-slate-950 p-2.5 font-mono text-[11px] leading-relaxed text-slate-300">
                    {result.raw_verilator_output || "(no output)"}
                  </pre>
                </div>
                <div>
                  <div className="mb-1 text-[11px] font-medium text-sky-300">
                    verible-verilog-lint
                  </div>
                  <pre className="max-h-48 overflow-auto rounded-lg border border-slate-800 bg-slate-950 p-2.5 font-mono text-[11px] leading-relaxed text-slate-300">
                    {result.raw_verible_output || "(no output)"}
                  </pre>
                </div>
              </div>
            )}
          </section>
        )}
      </div>
    </aside>
  );
}
