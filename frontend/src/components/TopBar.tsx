import {
  Cpu,
  Crown,
  FileCode2,
  FlaskConical,
  GraduationCap,
  Loader2,
  Play,
  Sparkles,
} from "lucide-react";
import type { AiMode } from "../api/ai";
import { BENCHMARK_PRESETS, type BenchmarkPreset } from "../presets/benchmarks";

interface TopBarProps {
  filename: string;
  onFilenameChange: (filename: string) => void;
  activePresetId: BenchmarkPreset["id"] | null;
  onSelectPreset: (preset: BenchmarkPreset) => void;
  aiMode: AiMode;
  onAiModeChange: (mode: AiMode) => void;
  onRunAnalysis: () => void;
  onRunSimulation: () => void;
  onAskAiDiagnose: () => void;
  isAnalyzing: boolean;
  isSimulating: boolean;
  isDiagnosing: boolean;
  isGeneratingTb: boolean;
  canDiagnose: boolean;
}

export function TopBar({
  filename,
  onFilenameChange,
  activePresetId,
  onSelectPreset,
  aiMode,
  onAiModeChange,
  onRunAnalysis,
  onRunSimulation,
  onAskAiDiagnose,
  isAnalyzing,
  isSimulating,
  isDiagnosing,
  isGeneratingTb,
  canDiagnose,
}: TopBarProps) {
  const isBusy = isAnalyzing || isSimulating || isDiagnosing || isGeneratingTb;

  return (
    <header className="flex flex-wrap items-center justify-between gap-3 border-b border-slate-800 bg-slate-900/95 px-4 py-2.5">
      <div className="flex items-center gap-3">
        <div className="flex h-8 w-8 items-center justify-center rounded-lg border border-cyan-500/30 bg-cyan-500/10 text-cyan-400">
          <Cpu className="h-4 w-4" />
        </div>
        <div>
          <div className="flex items-center gap-2">
            <h1 className="text-sm font-semibold tracking-tight text-slate-100">
              ChipCheck AI
            </h1>
            <span className="rounded border border-slate-700 bg-slate-800 px-1.5 py-0.5 text-[10px] font-medium uppercase tracking-wider text-slate-400">
              EDA Sandbox
            </span>
          </div>
          <p className="text-[11px] text-slate-400">
            Verible + Verilator Lint, Icarus + cocotb Sim &amp; Grounded AI
          </p>
        </div>
      </div>

      <div className="flex flex-wrap items-center gap-2">
        <div
          className="flex items-center rounded-lg border border-slate-800 bg-slate-950 p-0.5"
          role="group"
          aria-label="Benchmark presets"
        >
          <span className="px-2 text-[11px] font-medium text-slate-500">
            Presets:
          </span>
          {BENCHMARK_PRESETS.map((preset) => {
            const isActive = activePresetId === preset.id;
            return (
              <button
                key={preset.id}
                type="button"
                title={preset.description}
                onClick={() => onSelectPreset(preset)}
                className={`rounded-md px-2.5 py-1 text-xs font-medium transition-colors ${
                  isActive
                    ? "bg-slate-800 text-cyan-300 shadow-sm"
                    : "text-slate-400 hover:bg-slate-900 hover:text-slate-200"
                }`}
              >
                {preset.label}
              </button>
            );
          })}
        </div>

        <label className="flex items-center gap-1.5 rounded-lg border border-slate-700/80 bg-slate-950 px-2.5 py-1.5 text-xs focus-within:border-cyan-500/70">
          <FileCode2 className="h-3.5 w-3.5 text-slate-400" />
          <span className="sr-only">Verilog filename</span>
          <input
            type="text"
            value={filename}
            onChange={(e) => onFilenameChange(e.target.value)}
            placeholder="alu_8bit.v"
            spellCheck={false}
            className="w-32 bg-transparent font-mono text-xs text-slate-100 placeholder:text-slate-600 focus:outline-none"
          />
        </label>

        {/* Mentor Mode / Pro Auto-Fix Pill Toggle */}
        <div
          className="flex items-center rounded-lg border border-slate-800 bg-slate-950 p-0.5"
          role="group"
          aria-label="AI assistance mode"
        >
          <button
            type="button"
            onClick={() => onAiModeChange("mentor")}
            disabled={isBusy}
            title="Free Mentor Mode: step-by-step guidance so you learn and edit RTL yourself"
            className={`inline-flex items-center gap-1 rounded-md px-2.5 py-1 text-xs font-medium transition-colors ${
              aiMode === "mentor"
                ? "bg-amber-500/20 text-amber-200 shadow-sm"
                : "text-slate-400 hover:bg-slate-900 hover:text-slate-200"
            }`}
          >
            <GraduationCap className="h-3.5 w-3.5" />
            Mentor (Free)
          </button>
          <button
            type="button"
            onClick={() => onAiModeChange("autofix")}
            disabled={isBusy}
            title="Pro Auto-Fix Demo Preview: unlocks one-click Apply Fix & Re-Verify in Sandbox"
            className={`inline-flex items-center gap-1 rounded-md px-2.5 py-1 text-xs font-medium transition-colors ${
              aiMode === "autofix"
                ? "bg-gradient-to-r from-amber-500/25 to-emerald-500/25 text-emerald-200 shadow-sm"
                : "text-slate-400 hover:bg-slate-900 hover:text-slate-200"
            }`}
          >
            <Crown className="h-3.5 w-3.5 text-amber-300" />
            Pro Auto-Fix
          </button>
        </div>

        <button
          type="button"
          onClick={onRunAnalysis}
          disabled={isBusy}
          className="inline-flex items-center gap-1.5 rounded-lg bg-cyan-500 px-3 py-1.5 text-xs font-semibold text-slate-950 shadow-sm transition-colors hover:bg-cyan-400 focus:outline-none focus:ring-2 focus:ring-cyan-400/60 disabled:cursor-not-allowed disabled:opacity-60"
        >
          {isAnalyzing ? (
            <>
              <Loader2 className="h-3.5 w-3.5 animate-spin" />
              Analyzing...
            </>
          ) : (
            <>
              <Play className="h-3.5 w-3.5 fill-current" />
              Run Static Analysis
            </>
          )}
        </button>

        <button
          type="button"
          onClick={onRunSimulation}
          disabled={isBusy}
          className="inline-flex items-center gap-1.5 rounded-lg bg-emerald-500 px-3 py-1.5 text-xs font-semibold text-slate-950 shadow-sm transition-colors hover:bg-emerald-400 focus:outline-none focus:ring-2 focus:ring-emerald-400/60 disabled:cursor-not-allowed disabled:opacity-60"
        >
          {isSimulating ? (
            <>
              <Loader2 className="h-3.5 w-3.5 animate-spin" />
              Simulating...
            </>
          ) : (
            <>
              <FlaskConical className="h-3.5 w-3.5" />
              Run Simulation
            </>
          )}
        </button>

        <button
          type="button"
          onClick={onAskAiDiagnose}
          disabled={isBusy || !canDiagnose}
          title={
            aiMode === "mentor"
              ? "Ask AI Mentor to explain bugs and guide you step-by-step"
              : "Ask Pro AI to explain bugs and prepare a one-click fix"
          }
          className="inline-flex items-center gap-1.5 rounded-lg border border-amber-500/40 bg-amber-500/15 px-3 py-1.5 text-xs font-semibold text-amber-200 shadow-sm transition-colors hover:bg-amber-500/25 focus:outline-none focus:ring-2 focus:ring-amber-400/50 disabled:cursor-not-allowed disabled:opacity-50"
        >
          {isDiagnosing ? (
            <>
              <Loader2 className="h-3.5 w-3.5 animate-spin" />
              Diagnosing...
            </>
          ) : (
            <>
              <Sparkles className="h-3.5 w-3.5 text-amber-300" />
              Ask AI to Diagnose
            </>
          )}
        </button>
      </div>
    </header>
  );
}
