import { useCallback, useEffect, useRef, useState } from "react";
import Editor, { type Monaco, type OnMount } from "@monaco-editor/react";
import type { editor } from "monaco-editor";
import { AlertCircle, Code2, FlaskConical, X } from "lucide-react";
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
  DEFAULT_ALU_TESTBENCH,
  type BenchmarkPreset,
} from "./presets/benchmarks";

type EditorTab = "rtl" | "testbench";

const MARKER_OWNER = "chipcheck-static-lint";

function parseTopModuleFromCode(verilogCode: string): string | null {
  const match = verilogCode.match(/\bmodule\s+([A-Za-z_][A-Za-z0-9_$]*)/);
  return match ? match[1] : null;
}

export function App() {
  const defaultPreset = BENCHMARK_PRESETS[0];

  const [filename, setFilename] = useState("alu_8bit.v");
  const [code, setCode] = useState(defaultPreset.code);
  const [testbenchCode, setTestbenchCode] = useState(DEFAULT_ALU_TESTBENCH);
  const [activeTab, setActiveTab] = useState<EditorTab>("rtl");
  const [activePresetId, setActivePresetId] =
    useState<BenchmarkPreset["id"] | null>(defaultPreset.id);

  const [isAnalyzing, setIsAnalyzing] = useState(false);
  const [isSimulating, setIsSimulating] = useState(false);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);
  const [result, setResult] = useState<AnalyzeResponse | null>(null);
  const [simResult, setSimResult] = useState<SimulateResponse | null>(null);

  const editorRef = useRef<editor.IStandaloneCodeEditor | null>(null);
  const monacoRef = useRef<Monaco | null>(null);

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

  const resolveTopModule = (): string | null => {
    if (result?.module_name) {
      return result.module_name;
    }
    if (activePresetId) {
      const preset = BENCHMARK_PRESETS.find((p) => p.id === activePresetId);
      if (preset?.topModule) return preset.topModule;
    }
    return parseTopModuleFromCode(code);
  };

  const handleRunAnalysis = async () => {
    const trimmedFilename = filename.trim();
    if (!trimmedFilename) {
      setErrorMessage("Please enter a Verilog filename before running analysis.");
      return;
    }

    setIsAnalyzing(true);
    setErrorMessage(null);
    try {
      const response = await analyzeRtl({
        filename: trimmedFilename,
        code,
      });
      setResult(response);
    } catch (err) {
      const msg =
        err instanceof Error
          ? err.message
          : "Unexpected error while running static analysis.";
      setErrorMessage(msg);
    } finally {
      setIsAnalyzing(false);
    }
  };

  const handleRunSimulation = async () => {
    const trimmedFilename = filename.trim();
    if (!trimmedFilename) {
      setErrorMessage(
        "Please enter a Verilog filename before running simulation."
      );
      return;
    }

    const topModule = resolveTopModule();
    if (!topModule) {
      setErrorMessage(
        "Could not determine top-level module name. Run Static Analysis or declare `module <name>` in your RTL."
      );
      return;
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
    } catch (err) {
      const msg =
        err instanceof Error
          ? err.message
          : "Unexpected error while running simulation.";
      setErrorMessage(msg);
    } finally {
      setIsSimulating(false);
    }
  };

  const handleSelectIssue = (issue: LintIssue) => {
    if (activeTab !== "rtl") {
      setActiveTab("rtl");
    }
    requestAnimationFrame(() => {
      const editorInstance = editorRef.current;
      if (!editorInstance) return;
      const model = editorInstance.getModel();
      const maxLine = model ? model.getLineCount() : issue.line;
      const lineNumber = Math.min(Math.max(issue.line, 1), maxLine);
      const maxCol = model ? model.getLineMaxColumn(lineNumber) : issue.column;
      const column = Math.min(Math.max(issue.column, 1), maxCol);

      editorInstance.revealLineInCenter(lineNumber);
      editorInstance.setPosition({ lineNumber, column });
      editorInstance.focus();
    });
  };

  const editorPath =
    activeTab === "rtl" ? filename.trim() || "untitled.v" : "test_alu_8bit.py";
  const editorLanguage = activeTab === "rtl" ? "systemverilog" : "python";
  const editorValue = activeTab === "rtl" ? code : testbenchCode;

  return (
    <div className="flex h-screen flex-col overflow-hidden bg-slate-950 text-slate-100">
      <TopBar
        filename={filename}
        onFilenameChange={setFilename}
        activePresetId={activePresetId}
        onSelectPreset={handleSelectPreset}
        onRunAnalysis={handleRunAnalysis}
        onRunSimulation={handleRunSimulation}
        isAnalyzing={isAnalyzing}
        isSimulating={isSimulating}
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

      <main className="flex min-h-0 flex-1 flex-col lg:flex-row">
        {/* Left Pane (~60%): Tabbed Monaco Editor */}
        <section className="flex min-h-0 flex-1 flex-col border-b border-slate-800 lg:w-[60%] lg:flex-none lg:border-b-0 lg:border-r">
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
              </button>
            </div>
            <span className="px-2 pb-1 text-[11px] text-slate-500">
              {activeTab === "rtl" ? "SystemVerilog / Verilog" : "Python (cocotb 2.1)"}
            </span>
          </div>

          <div className="min-h-0 flex-1">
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

        {/* Right Pane (~40%): Tool-Verified Results */}
        <section className="min-h-0 flex-1 lg:w-[40%] lg:flex-none">
          <ResultsPanel
            result={result}
            simResult={simResult}
            isAnalyzing={isAnalyzing}
            isSimulating={isSimulating}
            onSelectIssue={handleSelectIssue}
          />
        </section>
      </main>
    </div>
  );
}

export default App;
