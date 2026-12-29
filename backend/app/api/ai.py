"""API router for grounded AI RTL diagnosis and cocotb testbench generation."""

from fastapi import APIRouter, HTTPException, status

from app.models.schemas import (
    DiagnoseRequest,
    DiagnoseResponse,
    GenerateTbRequest,
    GenerateTbResponse,
)
from app.services.ai_assistant import (
    AIRateLimitError,
    AIUpstreamError,
    MissingApiKeyError,
    diagnose_rtl,
    generate_testbench,
)

router = APIRouter(prefix="/api/ai", tags=["ai"])


@router.post("/diagnose", response_model=DiagnoseResponse)
def diagnose_endpoint(payload: DiagnoseRequest) -> DiagnoseResponse:
    """Explain RTL lint/simulation bugs and return an unverified candidate fix."""
    try:
        return diagnose_rtl(payload)
    except MissingApiKeyError as exc:
        raise HTTPException(
            status_code=status.HTTP_503_SERVICE_UNAVAILABLE,
            detail=str(exc),
        ) from exc
    except AIRateLimitError as exc:
        raise HTTPException(
            status_code=status.HTTP_429_TOO_MANY_REQUESTS,
            detail=str(exc),
        ) from exc
    except AIUpstreamError as exc:
        raise HTTPException(
            status_code=status.HTTP_502_BAD_GATEWAY,
            detail=str(exc),
        ) from exc


@router.post("/generate-tb", response_model=GenerateTbResponse)
def generate_tb_endpoint(payload: GenerateTbRequest) -> GenerateTbResponse:
    """Generate an unverified cocotb 2.1.0 testbench from port metadata and spec."""
    try:
        return generate_testbench(payload)
    except MissingApiKeyError as exc:
        raise HTTPException(
            status_code=status.HTTP_503_SERVICE_UNAVAILABLE,
            detail=str(exc),
        ) from exc
    except AIRateLimitError as exc:
        raise HTTPException(
            status_code=status.HTTP_429_TOO_MANY_REQUESTS,
            detail=str(exc),
        ) from exc
    except AIUpstreamError as exc:
        raise HTTPException(
            status_code=status.HTTP_502_BAD_GATEWAY,
            detail=str(exc),
        ) from exc
