import {
  useCallback,
  useEffect,
  useRef,
  useState,
  type CSSProperties,
} from "react";
import Editor, { type Monaco, type OnMount } from "@monaco-editor/react";
import type { editor } from "monaco-editor";
import {
  AlertCircle,
  ChevronDown,
  ChevronRight,
  Code2,
  FileText,
  FlaskConical,
  GripVertical,
  Loader2,
  Sparkles,
  Wand2,
  X,
} from "lucide-react";
import {
  diagnoseRtl,
  fetchAiModels,
  generateTestbench,
  type AiMode,
  type DiagnoseResponse,
  type ModelInfo,
} from "./api/ai";
import {
  analyzeRtl,
  type AnalyzeResponse,
  type LintIssue,
} from "./api/analyze";
import { simulateRtl, type SimulateResponse } from "./api/simulate";
import { ResultsPanel } from "./components/ResultsPanel";
import { TopBar } from "./components/TopBar";
import {
  BENCHMARK_PRESETS,
  DEFAULT_ALU_SPEC,
  DEFAULT_ALU_TESTBENCH,
  type BenchmarkPreset,
} from "./presets/benchmarks";

type EditorTab = "rtl" | "testbench";

interface AiTbInfo {
  testPlan: string[];
  modelUsed: string;
  unverified: boolean;
}

const MARKER_OWNER = "chipcheck-static-lint";
const DEFAULT_LEFT_PANE_PCT = 52;
const MIN_LEFT_PANE_PCT = 28;
const MAX_LEFT_PANE_PCT = 72;

function parseTopModuleFromCode(verilogCode: string): string | null {
  const match = verilogCode.match(/\bmodule\s+([A-Za-z_][A-Za-z0-9_$]*)/);
  return match ? match[1] : null;
}

export function App() {
  const defaultPreset = BENCHMARK_PRESETS[0];

  const [filename, setFilename] = useState("alu_8bit.v");
  const [code, setCode] = useState(defaultPreset.code);
  const [testbenchCode, setTestbenchCode] = useState(DEFAULT_ALU_TESTBENCH);
  const [specText, setSpecText] = useState(DEFAULT_ALU_SPEC);
  const [isSpecOpen, setIsSpecOpen] = useState(false);

  const [activeTab, setActiveTab] = useState<EditorTab>("rtl");
  const [activePresetId, setActivePresetId] =
    useState<BenchmarkPreset["id"] | null>(defaultPreset.id);
  const [aiMode, setAiMode] = useState<AiMode>("mentor");
  const [models, setModels] = useState<ModelInfo[]>([]);
  const [selectedModel, setSelectedModel] = useState<string>("");
  const [isRefreshingModels, setIsRefreshingModels] = useState(false);

  const [leftPanePct, setLeftPanePct] = useState(DEFAULT_LEFT_PANE_PCT);
  const [isDraggingDivider, setIsDraggingDivider] = useState(false);

  const [isAnalyzing, setIsAnalyzing] = useState(false);
  const [isSimulating, setIsSimulating] = useState(false);
  const [isDiagnosing, setIsDiagnosing] = useState(false);
  const [isGeneratingTb, setIsGeneratingTb] = useState(false);

  const [errorMessage, setErrorMessage] = useState<string | null>(null);
  const [result, setResult] = useState<AnalyzeResponse | null>(null);
  const [simResult, setSimResult] = useState<SimulateResponse | null>(null);
  const [aiDiagnosis, setAiDiagnosis] = useState<DiagnoseResponse | null>(null);
  const [aiTbInfo, setAiTbInfo] = useState<AiTbInfo | null>(null);

  const splitContainerRef = useRef<HTMLElement | null>(null);
  const editorRef = useRef<editor.IStandaloneCodeEditor | null>(null);
  const monacoRef = useRef<Monaco | null>(null);

  const refreshModels = useCallback(async (showError = false) => {
    setIsRefreshingModels(true);
    try {
      const res = await fetchAiModels();
      setModels(res.models);
      setSelectedModel((prev) => {
        const prevInfo = prev
          ? res.models.find((m) => m.id === prev)
          : undefined;
        if (prevInfo && prevInfo.available) {
          return prevInfo.id;
        }
        const defaultEntry = res.models.find(
          (m) => m.id === res.default_model
        );
        if (defaultEntry?.available) {
          return defaultEntry.id;
        }
        const firstAvailable = res.models.find((m) => m.available);
        if (firstAvailable) {
          return firstAvailable.id;
        }
        return res.default_model;
      });
    } catch (err) {
      if (showError) {
        const msg =
          err instanceof Error
            ? err.message
            : "Failed to refresh AI model catalog.";
        setErrorMessage(msg);
      }
    } finally {
      setIsRefreshingModels(false);
    }
  }, []);

  useEffect(() => {
    void refreshModels(false);
  }, [refreshModels]);

  useEffect(() => {
    if (!isDraggingDivider) return;

    const handlePointerMove = (event: PointerEvent) => {
      const container = splitContainerRef.current;
      if (!container) return;
      const rect = container.getBoundingClientRect();
      if (rect.width <= 0) return;

      const rawPct = ((event.clientX - rect.left) / rect.width) * 100;
      const clamped = Math.min(
        MAX_LEFT_PANE_PCT,
        Math.max(MIN_LEFT_PANE_PCT, rawPct)
      );
      setLeftPanePct(clamped);
    };

    const stopDragging = () => {
      setIsDraggingDivider(false);
    };

    const prevCursor = document.body.style.cursor;
    const prevUserSelect = document.body.style.userSelect;
    document.body.style.cursor = "col-resize";
    document.body.style.userSelect = "none";

    window.addEventListener("pointermove", handlePointerMove);
    window.addEventListener("pointerup", stopDragging);
    window.addEventListener("pointercancel", stopDragging);

    return () => {
      document.body.style.cursor = prevCursor;
      document.body.style.userSelect = prevUserSelect;
      window.removeEventListener("pointermove", handlePointerMove);
      window.removeEventListener("pointerup", stopDragging);
      window.removeEventListener("pointercancel", stopDragging);
    };
  }, [isDraggingDivider]);

  const syncMonacoMarkers = useCallback(
    (issues: LintIssue[]) => {
      const editorInstance = editorRef.current;
      const monaco = monacoRef.current;
      if (!editorInstance || !monaco) return;

      const model = editorInstance.getModel();
      if (!model) return;

      if (activeTab !== "rtl" || model.getLanguageId() !== "systemverilog") {
        monaco.editor.setModelMarkers(model, MARKER_OWNER, []);
        return;
      }

      const lineCount = model.getLineCount();
      const markers: editor.IMarkerData[] = issues.map((issue) => {
        const clampedLine = Math.min(Math.max(issue.line, 1), lineCount);
        const maxCol = model.getLineMaxColumn(clampedLine);
        const startCol = Math.min(Math.max(issue.column, 1), maxCol);
        const word = model.getWordAtPosition({
          lineNumber: clampedLine,
          column: startCol,
        });
        const endCol = word
          ? Math.min(Math.max(word.endColumn, startCol + 1), maxCol)
          : Math.min(startCol + 1, maxCol);

        return {
          severity:
            issue.severity.toLowerCase() === "error"
              ? monaco.MarkerSeverity.Error
              : monaco.MarkerSeverity.Warning,
          startLineNumber: clampedLine,
          startColumn: startCol,
          endLineNumber: clampedLine,
          endColumn: endCol,
          message: `[${issue.tool}:${issue.rule_id}] ${issue.message}`,
          source: issue.tool,
          code: issue.rule_id,
        };
      });

      monaco.editor.setModelMarkers(model, MARKER_OWNER, markers);
    },
    [activeTab]
  );

  useEffect(() => {
    syncMonacoMarkers(result?.lint_issues ?? []);
  }, [result, activeTab, syncMonacoMarkers]);

  const handleEditorMount: OnMount = (editorInstance, monaco) => {
    editorRef.current = editorInstance;
    monacoRef.current = monaco;
    if (result) {
      syncMonacoMarkers(result.lint_issues);
    }
  };

  const handleSelectPreset = (preset: BenchmarkPreset) => {
    setActivePresetId(preset.id);
    setCode(preset.code);
    setResult(null);
    setSimResult(null);
    setAiDiagnosis(null);
    setErrorMessage(null);
    setActiveTab("rtl");
  };

  const handleEditorChange = (nextValue: string | undefined) => {
    const value = nextValue ?? "";
    if (activeTab === "rtl") {
      setCode(value);
      if (activePresetId !== null) {
        setActivePresetId(null);
      }
    } else {
      setTestbenchCode(value);
    }
  };

  const resolveTopModule = (
    analyzeData?: AnalyzeResponse | null,
    rtlCode?: string
  ): string | null => {
    if (analyzeData?.module_name) {
      return analyzeData.module_name;
    }
    if (result?.module_name) {
      return result.module_name;
    }
    if (activePresetId) {
      const preset = BENCHMARK_PRESETS.find((p) => p.id === activePresetId);
      if (preset?.topModule) return preset.topModule;
    }
    return parseTopModuleFromCode(rtlCode ?? code);
  };

  const handleRunAnalysis = async (): Promise<AnalyzeResponse | null> => {
    const trimmedFilename = filename.trim();
    if (!trimmedFilename) {
      setErrorMessage("Please enter a Verilog filename before running analysis.");
      return null;
    }

    setIsAnalyzing(true);
    setErrorMessage(null);
    try {
      const response = await analyzeRtl({
        filename: trimmedFilename,
        code,
      });
      setResult(response);
      return response;
    } catch (err) {
      const msg =
        err instanceof Error
          ? err.message
          : "Unexpected error while running static analysis.";
      setErrorMessage(msg);
      return null;
    } finally {
      setIsAnalyzing(false);
    }
  };

  const handleRunSimulation = async (): Promise<SimulateResponse | null> => {
    const trimmedFilename = filename.trim();
    if (!trimmedFilename) {
      setErrorMessage(
        "Please enter a Verilog filename before running simulation."
      );
      return null;
    }

    const topModule = resolveTopModule();
    if (!topModule) {
      setErrorMessage(
        "Could not determine top-level module name. Run Static Analysis or declare `module <name>` in your RTL."
      );
      return null;
    }

    setIsSimulating(true);
    setErrorMessage(null);
    try {
      const response = await simulateRtl({
        filename: trimmedFilename,
        code,
        top_module: topModule,
        testbench_code: testbenchCode,
      });
      setSimResult(response);
      setAiTbInfo((prev) => (prev ? { ...prev, unverified: false } : null));
      return response;
    } catch (err) {
      const msg =
        err instanceof Error
          ? err.message
          : "Unexpected error while running simulation.";
      setErrorMessage(msg);
      return null;
    } finally {
      setIsSimulating(false);
    }
  };

  const handleAskAiDiagnose = async (overrideMode?: AiMode) => {
    const trimmedFilename = filename.trim();
    if (!trimmedFilename) {
      setErrorMessage("Please enter a Verilog filename before diagnosing.");
      return;
    }

    const effectiveMode = overrideMode ?? aiMode;
    setErrorMessage(null);

    let analysisContext = result;
    if (!analysisContext) {
      analysisContext = await handleRunAnalysis();
      if (!analysisContext) return;
    }

    setIsDiagnosing(true);
    try {
      const diagnosis = await diagnoseRtl({
        filename: trimmedFilename,
        code,
        module_name:
          analysisContext.module_name || resolveTopModule(analysisContext),
        ports: analysisContext.ports,
        lint_issues: analysisContext.lint_issues,
        simulation_result: simResult,
        spec: specText.trim() || null,
        mode: effectiveMode,
        model: selectedModel || undefined,
      });
      setAiDiagnosis(diagnosis);
    } catch (err) {
      const msg =
        err instanceof Error
          ? err.message
          : "Unexpected error while calling AI diagnosis.";
      setErrorMessage(msg);
    } finally {
      setIsDiagnosing(false);
    }
  };

  const handleAiModeChange = (nextMode: AiMode) => {
    setAiMode(nextMode);
  };

  const handleUnlockProAutoFix = async () => {
    setAiMode("autofix");
    if (!aiDiagnosis?.fixed_code.trim()) {
      await handleAskAiDiagnose("autofix");
    }
  };

  const handleGenerateTestbench = async () => {
    const trimmedFilename = filename.trim();
    if (!trimmedFilename) {
      setErrorMessage(
        "Please enter a Verilog filename before generating a testbench."
      );
      return;
    }
    if (!specText.trim()) {
      setErrorMessage(
        "Please provide a plain-English design specification before generating a testbench."
      );
      return;
    }

    setErrorMessage(null);

    let analysisContext = result;
    if (!analysisContext || !analysisContext.module_name) {
      analysisContext = await handleRunAnalysis();
      if (!analysisContext) return;
    }

    const moduleName = resolveTopModule(analysisContext);
    if (!moduleName) {
      setErrorMessage(
        "Could not extract a Verilog module name for testbench generation."
      );
      return;
    }

    setIsGeneratingTb(true);
    try {
      const tbResponse = await generateTestbench({
        filename: trimmedFilename,
        code,
        module_name: moduleName,
        ports: analysisContext.ports,
        spec: specText,
        model: selectedModel || undefined,
      });
      setTestbenchCode(tbResponse.testbench_code);
      setSimResult(null);
      setAiTbInfo({
        testPlan: tbResponse.test_plan,
        modelUsed: tbResponse.model_used,
        unverified: true,
      });
      setActiveTab("testbench");
    } catch (err) {
      const msg =
        err instanceof Error
          ? err.message
          : "Unexpected error while generating testbench.";
      setErrorMessage(msg);
    } finally {
      setIsGeneratingTb(false);
    }
  };

  const handleApplyFixAndVerify = async (fixedCode: string) => {
    const trimmedFilename = filename.trim();
    if (!trimmedFilename) {
      setErrorMessage("Please enter a Verilog filename before verifying.");
      return;
    }

    setCode(fixedCode);
    setActivePresetId(null);
    setAiDiagnosis(null);
    setResult(null);
    setSimResult(null);
    setErrorMessage(null);
    setActiveTab("rtl");

    let freshAnalysis: AnalyzeResponse | null = null;
    setIsAnalyzing(true);
    try {
      freshAnalysis = await analyzeRtl({
        filename: trimmedFilename,
        code: fixedCode,
      });
      setResult(freshAnalysis);
    } catch (err) {
      const msg =
        err instanceof Error
          ? err.message
          : "Unexpected error while re-analyzing fixed RTL.";
      setErrorMessage(msg);
      return;
    } finally {
      setIsAnalyzing(false);
    }

    const topModule = resolveTopModule(freshAnalysis, fixedCode);
    if (!topModule) {
      setErrorMessage(
        "Applied fix, but could not determine top-level module name for simulation."
      );
      return;
    }

    setIsSimulating(true);
    try {
      const freshSim = await simulateRtl({
        filename: trimmedFilename,
        code: fixedCode,
        top_module: topModule,
        testbench_code: testbenchCode,
      });
      setSimResult(freshSim);
      setAiTbInfo((prev) => (prev ? { ...prev, unverified: false } : null));
    } catch (err) {
      const msg =
        err instanceof Error
          ? err.message
          : "Unexpected error while re-simulating fixed RTL.";
      setErrorMessage(msg);
    } finally {
      setIsSimulating(false);
    }
  };

  const handleJumpToLine = (line: number, column = 1) => {
    if (activeTab !== "rtl") {
      setActiveTab("rtl");
    }
    requestAnimationFrame(() => {
      const editorInstance = editorRef.current;
      if (!editorInstance) return;
      const model = editorInstance.getModel();
      const maxLine = model ? model.getLineCount() : line;
      const lineNumber = Math.min(Math.max(line, 1), maxLine);
      const maxCol = model ? model.getLineMaxColumn(lineNumber) : column;
      const safeCol = Math.min(Math.max(column, 1), maxCol);

      editorInstance.revealLineInCenter(lineNumber);
      editorInstance.setPosition({ lineNumber, column: safeCol });
      editorInstance.focus();
    });
  };

  const handleSelectIssue = (issue: LintIssue) => {
    handleJumpToLine(issue.line, issue.column);
  };

  const editorPath =
    activeTab === "rtl" ? filename.trim() || "untitled.v" : "test_alu_8bit.py";
  const editorLanguage = activeTab === "rtl" ? "systemverilog" : "python";
  const editorValue = activeTab === "rtl" ? code : testbenchCode;
  const isBusy = isAnalyzing || isSimulating || isDiagnosing || isGeneratingTb;

  const leftPaneStyle = {
    "--left-pane-width": `${leftPanePct}%`,
  } as CSSProperties;

  return (
    <div className="flex h-screen flex-col overflow-hidden bg-slate-950 text-slate-100">
      <TopBar
        filename={filename}
        onFilenameChange={setFilename}
        activePresetId={activePresetId}
        onSelectPreset={handleSelectPreset}
        aiMode={aiMode}
        onAiModeChange={handleAiModeChange}
        models={models}
        selectedModel={selectedModel}
        onSelectModel={setSelectedModel}
        onRefreshModels={() => void refreshModels(true)}
        isRefreshingModels={isRefreshingModels}
        onRunAnalysis={handleRunAnalysis}
        onRunSimulation={handleRunSimulation}
        onAskAiDiagnose={() => void handleAskAiDiagnose()}
        isAnalyzing={isAnalyzing}
        isSimulating={isSimulating}
        isDiagnosing={isDiagnosing}
        isGeneratingTb={isGeneratingTb}
        canDiagnose={Boolean(code.trim())}
      />

      {errorMessage && (
        <div
          role="alert"
          className="flex items-center justify-between gap-3 border-b border-rose-500/30 bg-rose-950/70 px-4 py-2 text-xs text-rose-200"
        >
          <div className="flex items-center gap-2">
            <AlertCircle className="h-4 w-4 shrink-0 text-rose-400" />
            <span>{errorMessage}</span>
          </div>
          <button
            type="button"
            onClick={() => setErrorMessage(null)}
            aria-label="Dismiss error"
            className="rounded p-0.5 text-rose-300 hover:bg-rose-900/60 hover:text-rose-100"
          >
            <X className="h-3.5 w-3.5" />
          </button>
        </div>
      )}

      <main
        ref={splitContainerRef}
        className="flex min-h-0 flex-1 flex-col lg:flex-row"
      >
        {/* Left Pane (resizable 28%-72%, default 52%): Spec Drawer + Tabbed Monaco Editor */}
        <section
          style={leftPaneStyle}
          className="flex min-h-0 flex-1 flex-col border-b border-slate-800 lg:w-[var(--left-pane-width)] lg:flex-none lg:border-b-0"
        >
          {/* Collapsible Design Spec Drawer */}
          <div className="border-b border-slate-800 bg-slate-900/60">
            <button
              type="button"
              onClick={() => setIsSpecOpen((prev) => !prev)}
              className="flex w-full items-center justify-between px-3 py-1.5 text-left text-xs font-medium text-slate-300 transition-colors hover:bg-slate-900"
            >
              <span className="inline-flex items-center gap-2">
                <FileText className="h-3.5 w-3.5 text-amber-300" />
                Design Spec (for AI Testbench)
              </span>
              <span className="inline-flex items-center gap-1.5 text-[11px] text-slate-400">
                {isSpecOpen ? "Collapse" : "Expand"}
                {isSpecOpen ? (
                  <ChevronDown className="h-3.5 w-3.5" />
                ) : (
                  <ChevronRight className="h-3.5 w-3.5" />
                )}
              </span>
            </button>

            {isSpecOpen && (
              <div className="space-y-2 border-t border-slate-800 bg-slate-950/80 p-3">
                <textarea
                  value={specText}
                  onChange={(e) => setSpecText(e.target.value)}
                  rows={5}
                  placeholder="Describe module behavior, inputs, outputs, and edge cases in plain English..."
                  className="w-full rounded-lg border border-slate-700 bg-slate-900 p-2.5 font-mono text-xs leading-relaxed text-slate-100 placeholder:text-slate-600 focus:border-amber-500/60 focus:outline-none"
                />
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <span className="text-[11px] text-slate-400">
                    Anti-Oracle: AI receives only extracted ports JSON + this
                    spec (never your RTL body).
                  </span>
                  <button
                    type="button"
                    onClick={handleGenerateTestbench}
                    disabled={isBusy}
                    className="inline-flex items-center gap-1.5 rounded-lg border border-amber-500/40 bg-amber-500/15 px-3 py-1.5 text-xs font-semibold text-amber-200 transition-colors hover:bg-amber-500/25 focus:outline-none focus:ring-2 focus:ring-amber-400/50 disabled:cursor-not-allowed disabled:opacity-50"
                  >
                    {isGeneratingTb ? (
                      <>
                        <Loader2 className="h-3.5 w-3.5 animate-spin" />
                        Generating...
                      </>
                    ) : (
                      <>
                        <Wand2 className="h-3.5 w-3.5" />
                        Generate Testbench with AI
                      </>
                    )}
                  </button>
                </div>
              </div>
            )}
          </div>

          {/* Editor Tabs */}
          <div className="flex items-center justify-between border-b border-slate-800 bg-slate-900/80 px-2 pt-1.5">
            <div className="flex items-center gap-1" role="tablist">
              <button
                type="button"
                role="tab"
                aria-selected={activeTab === "rtl"}
                onClick={() => setActiveTab("rtl")}
                className={`inline-flex items-center gap-1.5 rounded-t-md border-x border-t px-3 py-1.5 font-mono text-xs transition-colors ${
                  activeTab === "rtl"
                    ? "border-slate-700 bg-slate-950 text-cyan-300"
                    : "border-transparent bg-transparent text-slate-400 hover:text-slate-200"
                }`}
              >
                <Code2 className="h-3.5 w-3.5" />
                RTL ({filename.trim() || "untitled.v"})
              </button>
              <button
                type="button"
                role="tab"
                aria-selected={activeTab === "testbench"}
                onClick={() => setActiveTab("testbench")}
                className={`inline-flex items-center gap-1.5 rounded-t-md border-x border-t px-3 py-1.5 font-mono text-xs transition-colors ${
                  activeTab === "testbench"
                    ? "border-slate-700 bg-slate-950 text-emerald-300"
                    : "border-transparent bg-transparent text-slate-400 hover:text-slate-200"
                }`}
              >
                <FlaskConical className="h-3.5 w-3.5" />
                Testbench (test_alu_8bit.py)
                {aiTbInfo?.unverified && (
                  <span className="inline-flex items-center gap-1 rounded border border-amber-500/40 bg-amber-500/15 px-1.5 py-0.2 text-[10px] font-sans font-semibold text-amber-200">
                    <Sparkles className="h-2.5 w-2.5" />
                    AI (Unverified)
                  </span>
                )}
              </button>
            </div>
            <span className="px-2 pb-1 text-[11px] text-slate-500">
              {activeTab === "rtl"
                ? "SystemVerilog / Verilog"
                : "Python (cocotb 2.1)"}
            </span>
          </div>

          <div
            className={`min-h-0 flex-1 ${
              isDraggingDivider ? "pointer-events-none" : ""
            }`}
          >
            <Editor
              height="100%"
              path={editorPath}
              language={editorLanguage}
              theme="vs-dark"
              value={editorValue}
              onChange={handleEditorChange}
              onMount={handleEditorMount}
              options={{
                minimap: { enabled: false },
                fontSize: 13,
                lineNumbers: "on",
                scrollBeyondLastLine: false,
                automaticLayout: true,
                tabSize: 4,
                insertSpaces: true,
                renderValidationDecorations: "on",
              }}
            />
          </div>
        </section>

        {/* Draggable Vertical Split Divider (Desktop) */}
        <div
          role="separator"
          aria-orientation="vertical"
          aria-label="Resize code editor and results panel (double-click to reset)"
          aria-valuemin={MIN_LEFT_PANE_PCT}
          aria-valuemax={MAX_LEFT_PANE_PCT}
          aria-valuenow={Math.round(leftPanePct)}
          title="Drag to resize panes • Double-click to reset (52%)"
          onPointerDown={(e) => {
            e.preventDefault();
            setIsDraggingDivider(true);
          }}
          onDoubleClick={() => setLeftPanePct(DEFAULT_LEFT_PANE_PCT)}
          className={`group hidden w-2 shrink-0 cursor-col-resize items-center justify-center border-x border-slate-800 transition-colors lg:flex ${
            isDraggingDivider
              ? "bg-cyan-500/30"
              : "bg-slate-900 hover:bg-cyan-500/20"
          }`}
        >
          <GripVertical
            className={`h-5 w-3.5 transition-opacity ${
              isDraggingDivider
                ? "text-cyan-300 opacity-100"
                : "text-slate-500 opacity-60 group-hover:text-cyan-300 group-hover:opacity-100"
            }`}
          />
        </div>

        {/* Right Pane: Tool-Verified Facts + AI Verification Assistant */}
        <section className="min-h-0 min-w-0 flex-1">
          <ResultsPanel
            result={result}
            simResult={simResult}
            aiDiagnosis={aiDiagnosis}
            aiTbInfo={aiTbInfo}
            aiMode={aiMode}
            isAnalyzing={isAnalyzing}
            isSimulating={isSimulating}
            isDiagnosing={isDiagnosing}
            isGeneratingTb={isGeneratingTb}
            onSelectIssue={handleSelectIssue}
            onJumpToLine={(line) => handleJumpToLine(line)}
            onApplyFixAndVerify={handleApplyFixAndVerify}
            onUnlockProAutoFix={() => void handleUnlockProAutoFix()}
          />
        </section>
      </main>
    </div>
  );
}

export default App;
