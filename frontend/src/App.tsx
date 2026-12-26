import { useCallback, useEffect, useRef, useState } from "react";
import Editor, { type Monaco, type OnMount } from "@monaco-editor/react";
import type { editor } from "monaco-editor";
import { AlertCircle, X } from "lucide-react";
import {
  analyzeRtl,
  type AnalyzeResponse,
  type LintIssue,
} from "./api/analyze";
import { ResultsPanel } from "./components/ResultsPanel";
import { TopBar } from "./components/TopBar";
import { BENCHMARK_PRESETS, type BenchmarkPreset } from "./presets/benchmarks";

const MARKER_OWNER = "chipcheck-static-lint";

export function App() {
  const defaultPreset = BENCHMARK_PRESETS[0];

  const [filename, setFilename] = useState("alu_8bit.v");
  const [code, setCode] = useState(defaultPreset.code);
  const [activePresetId, setActivePresetId] =
    useState<BenchmarkPreset["id"] | null>(defaultPreset.id);
  const [isAnalyzing, setIsAnalyzing] = useState(false);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);
  const [result, setResult] = useState<AnalyzeResponse | null>(null);

  const editorRef = useRef<editor.IStandaloneCodeEditor | null>(null);
  const monacoRef = useRef<Monaco | null>(null);

  const syncMonacoMarkers = useCallback(
    (issues: LintIssue[]) => {
      const editorInstance = editorRef.current;
      const monaco = monacoRef.current;
      if (!editorInstance || !monaco) return;

      const model = editorInstance.getModel();
      if (!model) return;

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
    []
  );

  useEffect(() => {
    syncMonacoMarkers(result?.lint_issues ?? []);
  }, [result, syncMonacoMarkers]);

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
    setErrorMessage(null);
  };

  const handleCodeChange = (nextCode: string | undefined) => {
    setCode(nextCode ?? "");
    if (activePresetId !== null) {
      setActivePresetId(null);
    }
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

  const handleSelectIssue = (issue: LintIssue) => {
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
  };

  return (
    <div className="flex h-screen flex-col overflow-hidden bg-slate-950 text-slate-100">
      <TopBar
        filename={filename}
        onFilenameChange={setFilename}
        activePresetId={activePresetId}
        onSelectPreset={handleSelectPreset}
        onRunAnalysis={handleRunAnalysis}
        isAnalyzing={isAnalyzing}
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
        {/* Left Pane (~60%): Monaco Editor */}
        <section className="flex min-h-0 flex-1 flex-col border-b border-slate-800 lg:w-[60%] lg:flex-none lg:border-b-0 lg:border-r">
          <div className="flex items-center justify-between border-b border-slate-800 bg-slate-900/70 px-4 py-1.5 text-[11px] text-slate-400">
            <span className="font-mono text-slate-300">{filename || "untitled.v"}</span>
            <span>SystemVerilog / Verilog • Monaco Editor</span>
          </div>
          <div className="min-h-0 flex-1">
            <Editor
              height="100%"
              language="systemverilog"
              theme="vs-dark"
              value={code}
              onChange={handleCodeChange}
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
            isAnalyzing={isAnalyzing}
            onSelectIssue={handleSelectIssue}
          />
        </section>
      </main>
    </div>
  );
}

export default App;
