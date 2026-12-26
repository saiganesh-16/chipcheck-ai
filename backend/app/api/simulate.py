"""API router for deterministic cocotb + Icarus Verilog simulation."""

from fastapi import APIRouter, HTTPException, status

from app.models.schemas import SimulateRequest, SimulateResponse
from app.services.sandbox import (
    InvalidInputError,
    PayloadTooLargeError,
    SandboxExecutionError,
    SandboxTimeoutError,
)
from app.services.simulator import simulate_rtl

router = APIRouter(prefix="/api", tags=["simulate"])


@router.post("/simulate", response_model=SimulateResponse)
def simulate_endpoint(payload: SimulateRequest) -> SimulateResponse:
    """Execute a cocotb + Icarus Verilog simulation inside chipcheck-sandbox."""
    try:
        return simulate_rtl(
            filename=payload.filename,
            code=payload.code,
            top_module=payload.top_module,
            testbench_code=payload.testbench_code,
        )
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
