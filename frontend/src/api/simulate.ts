import { ApiError, postJson } from "./client";

export interface SimulateRequest {
  filename: string;
  code: string;
  top_module: string;
  testbench_code: string;
}

export interface TestCaseResult {
  name: string;
  passed: boolean;
  failure_message: string | null;
}

export interface SimulateResponse {
  passed: boolean;
  total_tests: number;
  passed_tests: number;
  failed_tests: number;
  test_cases: TestCaseResult[];
  raw_sim_output: string;
  execution_time_ms: number;
}

export { ApiError as SimulateApiError };

export function simulateRtl(
  request: SimulateRequest
): Promise<SimulateResponse> {
  return postJson<SimulateRequest, SimulateResponse>(
    "/api/simulate",
    request,
    20
  );
}
