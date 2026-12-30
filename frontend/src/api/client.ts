export class ApiError extends Error {
  status?: number;

  constructor(message: string, status?: number) {
    super(message);
    this.name = "ApiError";
    this.status = status;
  }
}

export const API_BASE_URL = "http://localhost:8000";

function formatHttpError(
  status: number,
  timeoutSeconds: number,
  detail?: string
): string {
  const detailSuffix = detail ? `: ${detail}` : "";
  switch (status) {
    case 400:
      return `Invalid request (HTTP 400)${detailSuffix}`;
    case 413:
      return `Payload exceeds the 100 KB sandbox size limit (HTTP 413)${detailSuffix}`;
    case 422:
      return `Validation or parse error (HTTP 422)${detailSuffix}`;
    case 429:
      return `AI rate limit exceeded (HTTP 429)${detailSuffix}`;
    case 502:
      return `Upstream AI service error (HTTP 502)${detailSuffix}`;
    case 503:
      return `AI model unavailable — check provider API key or local Ollama runtime (HTTP 503)${detailSuffix}`;
    case 504:
      return `Docker sandbox timed out after ${timeoutSeconds} seconds (HTTP 504)${detailSuffix}`;
    default:
      return `Backend error (HTTP ${status})${detailSuffix}`;
  }
}

async function requestJson<TRes>(
  path: string,
  init: RequestInit,
  timeoutSeconds: number
): Promise<TRes> {
  let response: Response;
  try {
    response = await fetch(`${API_BASE_URL}${path}`, init);
  } catch {
    throw new ApiError(
      `Cannot reach the ChipCheck AI backend at ${API_BASE_URL}. Make sure the FastAPI server is running.`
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
    throw new ApiError(
      formatHttpError(response.status, timeoutSeconds, detail),
      response.status
    );
  }

  return (await response.json()) as TRes;
}

export function getJson<TRes>(
  path: string,
  timeoutSeconds = 10
): Promise<TRes> {
  return requestJson<TRes>(path, { method: "GET" }, timeoutSeconds);
}

export function postJson<TReq, TRes>(
  path: string,
  payload: TReq,
  timeoutSeconds: number
): Promise<TRes> {
  return requestJson<TRes>(
    path,
    {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
      },
      body: JSON.stringify(payload),
    },
    timeoutSeconds
  );
}
