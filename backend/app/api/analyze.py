"""API router for static RTL parsing and deterministic linting."""

from fastapi import APIRouter, HTTPException, status

from app.models.schemas import AnalyzeRequest, AnalyzeResponse
from app.services.linter import lint_rtl
from app.services.rtl_parser import RTLParseError, parse_rtl
from app.services.sandbox import (
    InvalidInputError,
    PayloadTooLargeError,
    SandboxExecutionError,
    SandboxTimeoutError,
    validate_filename,
    validate_source_size,
)

router = APIRouter(prefix="/api", tags=["analyze"])


@router.post("/analyze", response_model=AnalyzeResponse)
def analyze_rtl(payload: AnalyzeRequest) -> AnalyzeResponse:
    """Parse module/ports and run Verilator + Verible inside chipcheck-sandbox."""
    try:
        safe_filename = validate_filename(payload.filename)
        validate_source_size(payload.code)
        parsed = parse_rtl(safe_filename, payload.code)
        lint_report = lint_rtl(safe_filename, payload.code)
    except InvalidInputError as exc:
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail=str(exc),
        ) from exc
    except PayloadTooLargeError as exc:
        raise HTTPException(
            status_code=status.HTTP_413_CONTENT_TOO_LARGE,
            detail=str(exc),
        ) from exc
    except RTLParseError as exc:
        raise HTTPException(
            status_code=status.HTTP_422_UNPROCESSABLE_CONTENT,
            detail=str(exc),
        ) from exc
    except SandboxTimeoutError as exc:
        raise HTTPException(
            status_code=status.HTTP_504_GATEWAY_TIMEOUT,
            detail=str(exc),
        ) from exc
    except SandboxExecutionError as exc:
        raise HTTPException(
            status_code=status.HTTP_500_INTERNAL_SERVER_ERROR,
            detail=str(exc),
        ) from exc

    return AnalyzeResponse(
        filename=safe_filename,
        module_name=parsed.module_name,
        ports=parsed.ports,
        lint_issues=lint_report.issues,
        raw_verilator_output=lint_report.raw_verilator_output,
        raw_verible_output=lint_report.raw_verible_output,
    )
