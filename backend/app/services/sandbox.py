"""Docker sandbox runner for executing EDA tools on untrusted Verilog safely."""

from dataclasses import dataclass
import os
import re
import subprocess
import tempfile

SANDBOX_IMAGE = "chipcheck-sandbox"
MAX_FILE_SIZE_BYTES = 100 * 1024  # 100 KB
DEFAULT_TIMEOUT_SECONDS = 10
_SAFE_FILENAME_RE = re.compile(r"^[A-Za-z0-9_.-]+$")


class SandboxError(Exception):
    """Base exception for sandbox validation and execution errors."""


class InvalidInputError(SandboxError):
    """Raised when filename or input parameters are invalid."""


class PayloadTooLargeError(SandboxError):
    """Raised when uploaded source exceeds the 100 KB limit."""


class SandboxTimeoutError(SandboxError):
    """Raised when a sandboxed EDA command exceeds the timeout."""


class SandboxExecutionError(SandboxError):
    """Raised when Docker itself fails to launch the sandbox container."""


@dataclass(frozen=True)
class SandboxResult:
    """Captured output and exit status from a sandboxed command."""

    returncode: int
    stdout: str
    stderr: str

    @property
    def combined_output(self) -> str:
        """Return non-empty stdout and stderr joined cleanly."""
        parts = [part.strip("\r\n") for part in (self.stdout, self.stderr) if part and part.strip()]
        return "\n".join(parts)


def validate_filename(filename: str) -> str:
    """Validate and normalize a basename-only Verilog filename."""
    cleaned = filename.strip()
    if not cleaned or cleaned in {".", ".."}:
        raise InvalidInputError("Filename must be a non-empty file name.")
    if "/" in cleaned or "\\" in cleaned:
        raise InvalidInputError("Filename must not contain path separators.")
    if not _SAFE_FILENAME_RE.match(cleaned):
        raise InvalidInputError(
            "Filename may only contain letters, digits, underscores, hyphens, and dots."
        )
    return cleaned


def validate_source_size(code: str, max_bytes: int = MAX_FILE_SIZE_BYTES) -> None:
    """Ensure the UTF-8 encoded RTL source does not exceed max_bytes."""
    size = len(code.encode("utf-8"))
    if size > max_bytes:
        raise PayloadTooLargeError(
            f"Source size ({size} bytes) exceeds maximum allowed limit ({max_bytes} bytes)."
        )


def run_files_in_sandbox(
    files: dict[str, str],
    command: list[str],
    timeout_seconds: int = DEFAULT_TIMEOUT_SECONDS,
) -> SandboxResult:
    """Write validated files to a temp host dir and run command inside chipcheck-sandbox."""
    validated_files: dict[str, bytes] = {}
    for raw_name, content in files.items():
        safe_name = validate_filename(raw_name)
        validate_source_size(content)
        validated_files[safe_name] = content.encode("utf-8")

    with tempfile.TemporaryDirectory(prefix="chipcheck_") as tmpdir:
        abs_dir = os.path.abspath(tmpdir)
        for safe_name, raw_bytes in validated_files.items():
            host_file = os.path.join(abs_dir, safe_name)
            with open(host_file, "wb") as f:
                f.write(raw_bytes)

        docker_cmd = [
            "docker",
            "run",
            "--rm",
            "--network=none",
            "--memory=256m",
            "--cpus=0.5",
            "-v",
            f"{abs_dir}:/workspace:ro",
            SANDBOX_IMAGE,
            *command,
        ]

        try:
            proc = subprocess.run(
                docker_cmd,
                capture_output=True,
                text=True,
                encoding="utf-8",
                errors="replace",
                timeout=timeout_seconds,
                check=False,
            )
        except subprocess.TimeoutExpired as exc:
            raise SandboxTimeoutError(
                f"Sandboxed command timed out after {timeout_seconds}s."
            ) from exc
        except FileNotFoundError as exc:
            raise SandboxExecutionError("Docker CLI not found on host.") from exc

        # Docker CLI itself uses exit code 125 for container/daemon launch errors.
        if proc.returncode == 125:
            detail = (proc.stderr or proc.stdout).strip() or "Docker failed to start container."
            raise SandboxExecutionError(detail)

        return SandboxResult(
            returncode=proc.returncode,
            stdout=proc.stdout or "",
            stderr=proc.stderr or "",
        )


def run_in_sandbox(
    filename: str,
    code: str,
    command: list[str],
    timeout_seconds: int = DEFAULT_TIMEOUT_SECONDS,
) -> SandboxResult:
    """Write a single Verilog file to a temp host dir and run command inside chipcheck-sandbox."""
    return run_files_in_sandbox(
        files={filename: code},
        command=command,
        timeout_seconds=timeout_seconds,
    )
