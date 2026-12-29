import { ApiError, postJson } from "./client";

export interface AnalyzeRequest {
  filename: string;
  code: string;
}

export interface PortInfo {
  name: string;
  direction: "input" | "output" | "inout" | "ref";
  width: number;
}

export interface LintIssue {
  tool: "verilator" | "verible";
  severity: string;
  rule_id: string;
  line: number;
  column: number;
  message: string;
}

export interface AnalyzeResponse {
  filename: string;
  module_name: string;
  ports: PortInfo[];
  lint_issues: LintIssue[];
  raw_verilator_output: string;
  raw_verible_output: string;
}

export { ApiError as AnalyzeApiError };

export function analyzeRtl(request: AnalyzeRequest): Promise<AnalyzeResponse> {
  return postJson<AnalyzeRequest, AnalyzeResponse>("/api/analyze", request, 10);
}
