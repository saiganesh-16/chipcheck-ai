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

export class AnalyzeApiError extends Error {
  status?: number;

  constructor(message: string, status?: number) {
    super(message);
    this.name = "AnalyzeApiError";
    this.status = status;
  }
}

const API_BASE_URL = "http://localhost:8000";

function formatHttpError(status: number, detail?: string): string {
  const detailSuffix = detail ? `: ${detail}` : "";
  switch (status) {
    case 400:
      return `Invalid request (HTTP 400)${detailSuffix}`;
    case 413:
      return `File exceeds the 100 KB sandbox size limit (HTTP 413)${detailSuffix}`;
    case 422:
      return `Could not parse Verilog syntax tree (HTTP 422)${detailSuffix}`;
    case 504:
      return `Docker sandbox timed out after 10 seconds (HTTP 504)${detailSuffix}`;
    default:
      return `Backend analysis error (HTTP ${status})${detailSuffix}`;
  }
}

export async function analyzeRtl(
  request: AnalyzeRequest
): Promise<AnalyzeResponse> {
  let response: Response;
  try {
    response = await fetch(`${API_BASE_URL}/api/analyze`, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
      },
      body: JSON.stringify(request),
    });
  } catch {
    throw new AnalyzeApiError(
      "Cannot reach the ChipCheck AI backend at http://localhost:8000. Make sure the FastAPI server is running."
    );
  }

  if (!response.ok) {
    let detail: string | undefined;
    try {
      const errBody = (await response.json()) as { detail?: unknown };
      if (typeof errBody.detail === "string") {
        detail = errBody.detail;
      } else if (Array.isArray(errBody.detail)) {
        detail = errBody.detail
          .map((item) =>
            typeof item === "object" && item !== null && "msg" in item
              ? String((item as { msg: unknown }).msg)
              : JSON.stringify(item)
          )
          .join("; ");
      }
    } catch {
      // Ignore JSON parse failures on non-JSON error responses
    }
    throw new AnalyzeApiError(
      formatHttpError(response.status, detail),
      response.status
    );
  }

  return (await response.json()) as AnalyzeResponse;
}
