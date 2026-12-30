import type { LintIssue, PortInfo } from "./analyze";
import { ApiError, getJson, postJson } from "./client";
import type { SimulateResponse } from "./simulate";

export type AiMode = "mentor" | "autofix";

export interface ModelInfo {
  id: string;
  label: string;
  provider: string;
  is_local: boolean;
  available: boolean;
  is_default: boolean;
  reason?: string | null;
}

export interface ModelsResponse {
  default_model: string;
  models: ModelInfo[];
}

export interface DiagnoseRequest {
  filename: string;
  code: string;
  module_name?: string | null;
  ports?: PortInfo[];
  lint_issues?: LintIssue[];
  simulation_result?: SimulateResponse | null;
  spec?: string | null;
  mode?: AiMode;
  model?: string;
}

export interface BugExplanation {
  title: string;
  line: number | null;
  severity: "error" | "warning" | "functional";
  root_cause: string;
  evidence: string;
  brief_tip: string;
  mentor_explanation: string;
  how_to_fix_steps: string[];
  better_coding_practice: string;
}

export interface DiagnoseResponse {
  summary: string;
  bugs: BugExplanation[];
  fixed_code: string;
  verification_status: "unverified";
  model_used: string;
  mode_used: AiMode;
  overall_pro_tip: string;
}

export interface GenerateTbRequest {
  filename: string;
  code: string;
  module_name: string;
  ports: PortInfo[];
  spec: string;
  model?: string;
}

export interface GenerateTbResponse {
  testbench_code: string;
  test_plan: string[];
  verification_status: "unverified";
  model_used: string;
}

export { ApiError as AiApiError };

export function fetchAiModels(): Promise<ModelsResponse> {
  return getJson<ModelsResponse>("/api/ai/models", 10);
}

export function diagnoseRtl(
  request: DiagnoseRequest
): Promise<DiagnoseResponse> {
  return postJson<DiagnoseRequest, DiagnoseResponse>(
    "/api/ai/diagnose",
    request,
    60
  );
}

export function generateTestbench(
  request: GenerateTbRequest
): Promise<GenerateTbResponse> {
  return postJson<GenerateTbRequest, GenerateTbResponse>(
    "/api/ai/generate-tb",
    request,
    60
  );
}
