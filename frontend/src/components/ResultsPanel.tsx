import { useState } from "react";
import {
  AlertTriangle,
  BookOpen,
  Bot,
  CheckCircle2,
  ChevronDown,
  ChevronRight,
  Clock,
  Cpu,
  Crown,
  FlaskConical,
  GraduationCap,
  Lightbulb,
  ListChecks,
  Loader2,
  Lock,
  ShieldCheck,
  Sparkles,
  Terminal,
  Wrench,
  XCircle,
} from "lucide-react";
import type { AiMode, BugExplanation, DiagnoseResponse } from "../api/ai";
import type { AnalyzeResponse, LintIssue, PortInfo } from "../api/analyze";
import type { SimulateResponse } from "../api/simulate";

interface AiTbInfo {
  testPlan: string[];
  modelUsed: string;
  unverified: boolean;
}

interface ResultsPanelProps {
  result: AnalyzeResponse | null;
  simResult: SimulateResponse | null;
  aiDiagnosis: DiagnoseResponse | null;
  aiTbInfo: AiTbInfo | null;
  aiMode: AiMode;
  isAnalyzing: boolean;
  isSimulating: boolean;
  isDiagnosing: boolean;
  isGeneratingTb: boolean;
  onSelectIssue: (issue: LintIssue) => void;
  onJumpToLine: (line: number) => void;
  onApplyFixAndVerify: (fixedCode: string) => void;
  onUnlockProAutoFix: () => void;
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

function bugSeverityBadgeClass(severity: BugExplanation["severity"]): string {
  switch (severity) {
    case "error":
      return "border-rose-500/30 bg-rose-500/15 text-rose-300";
    case "functional":
      return "border-orange-500/30 bg-orange-500/15 text-orange-300";
    default:
      return "border-amber-500/30 bg-amber-500/15 text-amber-300";
  }
}

function isErrorSeverity(severity: string): boolean {
  return severity.toLowerCase() === "error";
}

function formatModelUsed(modelUsed: string): {
  displayName: string;
  isLocal: boolean;
} {
  const isLocal = modelUsed.startsWith("ollama_chat/");
  const slashIdx = modelUsed.indexOf("/");
  if (slashIdx === -1) {
    return { displayName: modelUsed, isLocal };
  }
  const provider = modelUsed.slice(0, slashIdx).toLowerCase();
  const modelName = modelUsed.slice(slashIdx + 1);
  const providerLabels: Record<string, string> = {
    gemini: "Gemini",
    openai: "OpenAI",
    anthropic: "Anthropic",
    ollama_chat: "Ollama",
    ollama: "Ollama",
  };
  const prefix = providerLabels[provider] ?? provider;
  return {
    displayName: `${prefix} · ${modelName}`,
    isLocal,
  };
}

function ModelBadgePill({
  modelUsed,
  labelPrefix = "",
}: {
  modelUsed: string;
  labelPrefix?: string;
}) {
  const { displayName, isLocal } = formatModelUsed(modelUsed);
  return (
    <div className="flex flex-wrap items-center gap-1.5">
      <span
        title={modelUsed}
        className="rounded border border-slate-700 bg-slate-900 px-2 py-0.5 font-mono text-[10px] text-slate-300"
      >
        {labelPrefix}
        {displayName}
      </span>
      {isLocal && (
        <span className="inline-flex items-center gap-1 rounded border border-emerald-500/40 bg-emerald-500/15 px-1.5 py-0.5 text-[10px] font-semibold text-emerald-300">
          <ShieldCheck className="h-2.5 w-2.5" />
          Local IP-Safe
        </span>
      )}
    </div>
  );
}

export function ResultsPanel({
  result,
  simResult,
  aiDiagnosis,
  aiTbInfo,
  aiMode,
  isAnalyzing,
  isSimulating,
  isDiagnosing,
  isGeneratingTb,
  onSelectIssue,
  onJumpToLine,
  onApplyFixAndVerify,
  onUnlockProAutoFix,
}: ResultsPanelProps) {
  const [rawLintOpen, setRawLintOpen] = useState(false);
  const [rawSimOpen, setRawSimOpen] = useState(false);
  const [collapsedFailures, setCollapsedFailures] = useState<
    Record<string, boolean>
  >({});
  const [collapsedDeepDive, setCollapsedDeepDive] = useState<
    Record<string, boolean>
  >({});
  const [openEvidence, setOpenEvidence] = useState<Record<string, boolean>>(
    {}
  );

  const errorCount =
    result?.lint_issues.filter((i) => isErrorSeverity(i.severity)).length ?? 0;
  const warningCount =
    result?.lint_issues.filter((i) => !isErrorSeverity(i.severity)).length ?? 0;

  const hasAnyToolResult = Boolean(result || simResult);
  const isToolBusy = isAnalyzing || isSimulating;
  const isAnyBusy = isToolBusy || isDiagnosing || isGeneratingTb;

  const toggleFailureMessage = (key: string) => {
    setCollapsedFailures((prev) => ({ ...prev, [key]: !prev[key] }));
  };

  const toggleDeepDive = (key: string) => {
    setCollapsedDeepDive((prev) => ({ ...prev, [key]: !prev[key] }));
  };

  const toggleEvidence = (key: string) => {
    setOpenEvidence((prev) => ({ ...prev, [key]: !prev[key] }));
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

      <div className="flex-1 space-y-5 overflow-y-auto p-4">
        {/* SECTION 1: Tool-Verified Facts (Docker Sandbox) */}
        <div className="space-y-4">
          {!hasAnyToolResult && !isToolBusy && (
            <div className="rounded-xl border border-dashed border-slate-800 bg-slate-950/60 p-6 text-center">
              <Cpu className="mx-auto mb-2.5 h-8 w-8 text-slate-600" />
              <p className="text-sm font-medium text-slate-300">
                No tool-verified results yet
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
                Compiling with Icarus Verilog and running cocotb testbench
                inside chipcheck-sandbox...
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
                      {warningCount}{" "}
                      {warningCount === 1 ? "Warning" : "Warnings"}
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
                        <pre className="mt-2 whitespace-pre-wrap overflow-x-auto rounded-lg border border-rose-500/30 bg-rose-950/30 p-2.5 font-mono text-[11px] leading-relaxed text-rose-200">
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

        {/* SECTION 2: AI Verification Assistant (Strictly Separated) */}
        <section className="rounded-xl border border-amber-500/30 bg-slate-950/80">
          <div className="flex flex-wrap items-center justify-between gap-2 border-b border-amber-500/20 bg-amber-500/5 px-3.5 py-2.5">
            <div className="flex items-center gap-2">
              <Bot className="h-4 w-4 text-amber-300" />
              <h2 className="text-xs font-semibold uppercase tracking-wider text-slate-200">
                AI Verification Assistant
              </h2>
            </div>
            <div className="flex items-center gap-1.5">
              <span className="inline-flex items-center gap-1 rounded-full border border-slate-700 bg-slate-900 px-2 py-0.5 text-[10px] font-medium text-slate-300">
                {aiMode === "mentor" ? (
                  <>
                    <GraduationCap className="h-3 w-3 text-amber-300" />
                    Mentor Mode
                  </>
                ) : (
                  <>
                    <Crown className="h-3 w-3 text-emerald-300" />
                    Pro Auto-Fix
                  </>
                )}
              </span>
              <span className="inline-flex items-center gap-1 rounded-full border border-amber-500/40 bg-amber-500/15 px-2.5 py-0.5 text-[11px] font-semibold text-amber-200">
                <Sparkles className="h-3 w-3" />
                AI-Suggested (Unverified)
              </span>
            </div>
          </div>

          <div className="space-y-3 p-3.5">
            {isDiagnosing && (
              <div className="flex items-center gap-2 rounded-lg border border-amber-500/20 bg-amber-500/5 p-3 text-xs text-amber-200">
                <Loader2 className="h-4 w-4 shrink-0 animate-spin" />
                <span>
                  {aiMode === "mentor"
                    ? "Preparing beginner-friendly mentor guide grounded in tool evidence..."
                    : "Preparing mentor guide and Pro auto-fix grounded in tool evidence..."}
                </span>
              </div>
            )}

            {isGeneratingTb && (
              <div className="flex items-center gap-2 rounded-lg border border-amber-500/20 bg-amber-500/5 p-3 text-xs text-amber-200">
                <Loader2 className="h-4 w-4 shrink-0 animate-spin" />
                <span>
                  Generating spec-driven cocotb 2.1.0 testbench from extracted
                  ports...
                </span>
              </div>
            )}

            {!aiDiagnosis &&
              !aiTbInfo &&
              !isDiagnosing &&
              !isGeneratingTb && (
                <p className="text-xs leading-relaxed text-slate-400">
                  Click{" "}
                  <span className="text-amber-300">Ask AI to Diagnose</span> for
                  beginner-friendly explanations and step-by-step guidance in{" "}
                  <span className="text-amber-200">Mentor Mode</span> (or switch
                  to <span className="text-emerald-300">Pro Auto-Fix</span> for
                  one-click patching).
                </p>
              )}

            {aiTbInfo && (
              <div className="rounded-lg border border-slate-800 bg-slate-900/60 p-3">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <span className="text-xs font-semibold text-slate-200">
                    Generated Cocotb Test Plan
                  </span>
                  <div className="flex flex-wrap items-center gap-1.5">
                    <ModelBadgePill modelUsed={aiTbInfo.modelUsed} />
                    <span
                      className={`rounded border px-1.5 py-0.5 text-[10px] font-semibold ${
                        aiTbInfo.unverified
                          ? "border-amber-500/40 bg-amber-500/15 text-amber-200"
                          : "border-emerald-500/40 bg-emerald-500/15 text-emerald-300"
                      }`}
                    >
                      {aiTbInfo.unverified
                        ? "Unverified"
                        : "Executed in Sandbox"}
                    </span>
                  </div>
                </div>
                {aiTbInfo.testPlan.length > 0 && (
                  <ul className="mt-2 list-disc space-y-1 pl-4 text-xs text-slate-300">
                    {aiTbInfo.testPlan.map((step, i) => (
                      <li key={i}>{step}</li>
                    ))}
                  </ul>
                )}
              </div>
            )}

            {aiDiagnosis && (
              <div className="space-y-3.5">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <span className="text-[11px] font-medium text-slate-400">
                    Mentor Summary
                  </span>
                  <ModelBadgePill
                    modelUsed={aiDiagnosis.model_used}
                    labelPrefix="Model: "
                  />
                </div>

                <p className="rounded-lg border border-slate-800 bg-slate-900/60 p-3 text-xs leading-relaxed text-slate-200">
                  {aiDiagnosis.summary}
                </p>

                {aiDiagnosis.bugs.length > 0 && (
                  <ul className="space-y-3">
                    {aiDiagnosis.bugs.map((bug, idx) => {
                      const key = `${bug.title}-${idx}`;
                      const showDeepDive = !collapsedDeepDive[key];
                      const showEvidence = Boolean(openEvidence[key]);
                      const briefText = bug.brief_tip || bug.root_cause;
                      const mentorText =
                        bug.mentor_explanation || bug.root_cause;

                      return (
                        <li
                          key={key}
                          className="space-y-2.5 rounded-xl border border-slate-800 bg-slate-900/50 p-3.5"
                        >
                          {/* Bug Header */}
                          <div className="flex flex-wrap items-center justify-between gap-2">
                            <div className="flex flex-wrap items-center gap-2">
                              <span
                                className={`rounded border px-1.5 py-0.5 text-[10px] font-semibold uppercase ${bugSeverityBadgeClass(
                                  bug.severity
                                )}`}
                              >
                                {bug.severity}
                              </span>
                              <span className="text-xs font-semibold text-slate-100">
                                {bug.title}
                              </span>
                            </div>
                            <div className="flex items-center gap-1.5">
                              {bug.line !== null && (
                                <button
                                  type="button"
                                  onClick={() => onJumpToLine(bug.line!)}
                                  className="rounded border border-cyan-500/30 bg-cyan-500/10 px-1.5 py-0.5 font-mono text-[11px] text-cyan-300 hover:bg-cyan-500/20"
                                >
                                  Ln {bug.line}
                                </button>
                              )}
                              <button
                                type="button"
                                onClick={() => toggleDeepDive(key)}
                                className="inline-flex items-center gap-1 rounded border border-slate-700 bg-slate-950 px-2 py-0.5 text-[10px] font-medium text-slate-300 hover:bg-slate-800"
                              >
                                <BookOpen className="h-3 w-3 text-amber-300" />
                                {showDeepDive ? "Brief" : "Deep-Dive"}
                              </button>
                            </div>
                          </div>

                          {/* In Brief (always visible) */}
                          <div className="rounded-lg border border-amber-500/20 bg-amber-500/5 px-2.5 py-2 text-xs leading-relaxed text-amber-100">
                            <span className="font-semibold text-amber-300">
                              In Brief:{" "}
                            </span>
                            {briefText}
                          </div>

                          {/* Mentor Deep-Dive */}
                          {showDeepDive && (
                            <div className="space-y-1 rounded-lg border border-slate-800/80 bg-slate-950/60 p-2.5">
                              <div className="text-[11px] font-semibold uppercase tracking-wider text-slate-400">
                                Mentor Deep-Dive
                              </div>
                              <p className="text-xs leading-relaxed text-slate-200">
                                {mentorText}
                              </p>
                            </div>
                          )}

                          {/* Try Fixing It Yourself */}
                          {bug.how_to_fix_steps.length > 0 && (
                            <div className="space-y-1.5 rounded-lg border border-slate-800 bg-slate-950/50 p-2.5">
                              <div className="flex items-center gap-1.5 text-[11px] font-semibold uppercase tracking-wider text-cyan-300">
                                <ListChecks className="h-3.5 w-3.5" />
                                Try Fixing It Yourself
                              </div>
                              <ol className="list-decimal space-y-1 pl-4 text-xs leading-relaxed text-slate-200">
                                {bug.how_to_fix_steps.map((step, sIdx) => (
                                  <li key={sIdx}>{step}</li>
                                ))}
                              </ol>
                            </div>
                          )}

                          {/* Better Way to Code It */}
                          {bug.better_coding_practice && (
                            <div className="rounded-lg border border-emerald-500/25 bg-emerald-500/10 p-2.5 text-xs leading-relaxed text-emerald-100">
                              <div className="mb-1 flex items-center gap-1.5 text-[11px] font-semibold uppercase tracking-wider text-emerald-300">
                                <Lightbulb className="h-3.5 w-3.5" />
                                Better Way to Code It
                              </div>
                              <p>{bug.better_coding_practice}</p>
                            </div>
                          )}

                          {/* Collapsible Tool Evidence */}
                          <div>
                            <button
                              type="button"
                              onClick={() => toggleEvidence(key)}
                              className="inline-flex items-center gap-1 text-[11px] font-medium text-slate-400 hover:text-slate-200"
                            >
                              {showEvidence ? (
                                <ChevronDown className="h-3.5 w-3.5" />
                              ) : (
                                <ChevronRight className="h-3.5 w-3.5" />
                              )}
                              Tool Evidence
                            </button>
                            {showEvidence && (
                              <div className="mt-1.5 rounded border border-slate-800 bg-slate-950/90 px-2.5 py-1.5 font-mono text-[11px] text-slate-400">
                                {bug.evidence}
                              </div>
                            )}
                          </div>
                        </li>
                      );
                    })}
                  </ul>
                )}

                {/* Overall Reusable Pro Tip */}
                {aiDiagnosis.overall_pro_tip && (
                  <div className="rounded-xl border border-cyan-500/25 bg-cyan-500/10 p-3 text-xs leading-relaxed text-cyan-100">
                    <div className="mb-1 flex items-center gap-1.5 text-[11px] font-semibold uppercase tracking-wider text-cyan-300">
                      <Lightbulb className="h-3.5 w-3.5" />
                      Pro RTL Takeaway for Future Designs
                    </div>
                    <p>{aiDiagnosis.overall_pro_tip}</p>
                  </div>
                )}

                {/* Two-Tier Action Area: Mentor Mode (Locked Pro) vs Pro Auto-Fix */}
                {aiMode === "autofix" && aiDiagnosis.fixed_code.trim() ? (
                  <button
                    type="button"
                    disabled={isAnyBusy}
                    onClick={() => onApplyFixAndVerify(aiDiagnosis.fixed_code)}
                    className="flex w-full items-center justify-center gap-2 rounded-lg bg-gradient-to-r from-amber-500 to-emerald-500 px-4 py-2.5 text-xs font-bold text-slate-950 shadow-md transition-opacity hover:opacity-95 focus:outline-none focus:ring-2 focus:ring-emerald-400/60 disabled:cursor-not-allowed disabled:opacity-60"
                  >
                    <Wrench className="h-3.5 w-3.5" />
                    Apply Fix &amp; Re-Verify in Sandbox
                  </button>
                ) : (
                  <div className="rounded-xl border border-slate-700/80 bg-slate-900/70 p-3.5">
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <div className="flex items-center gap-2">
                        <div className="flex h-7 w-7 items-center justify-center rounded-lg border border-amber-500/30 bg-amber-500/10 text-amber-300">
                          <Lock className="h-3.5 w-3.5" />
                        </div>
                        <div>
                          <div className="text-xs font-semibold text-slate-100">
                            Auto-Fix &amp; Re-Verify (Pro)
                          </div>
                          <p className="text-[11px] text-slate-400">
                            Mentor Mode guides you to fix the RTL yourself
                            first so the concept sticks.
                          </p>
                        </div>
                      </div>
                      <button
                        type="button"
                        disabled={isAnyBusy}
                        onClick={onUnlockProAutoFix}
                        className="inline-flex items-center gap-1.5 rounded-lg border border-emerald-500/40 bg-emerald-500/15 px-3 py-1.5 text-xs font-semibold text-emerald-200 transition-colors hover:bg-emerald-500/25 disabled:cursor-not-allowed disabled:opacity-50"
                      >
                        <Crown className="h-3.5 w-3.5 text-amber-300" />
                        Switch to Pro Auto-Fix
                      </button>
                    </div>
                  </div>
                )}
              </div>
            )}
          </div>
        </section>
      </div>
    </aside>
  );
}
