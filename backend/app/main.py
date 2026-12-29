"""FastAPI application entrypoint for ChipCheck AI backend."""

from fastapi import FastAPI
from fastapi.middleware.cors import CORSMiddleware

from app.api.ai import router as ai_router
from app.api.analyze import router as analyze_router
from app.api.simulate import router as simulate_router
from app.models.schemas import HealthResponse

app = FastAPI(
    title="ChipCheck AI Backend",
    version="0.1.0",
    description="Deterministic EDA static parsing, linting, simulation, and AI assistant API.",
)

app.add_middleware(
    CORSMiddleware,
    allow_origins=[
        "http://localhost:5173",
        "http://127.0.0.1:5173",
    ],
    allow_credentials=True,
    allow_methods=["*"],
    allow_headers=["*"],
)

app.include_router(analyze_router)
app.include_router(simulate_router)
app.include_router(ai_router)


@app.get("/health", response_model=HealthResponse, tags=["health"])
def health_check() -> HealthResponse:
    """Return service health status."""
    return HealthResponse(status="ok")
