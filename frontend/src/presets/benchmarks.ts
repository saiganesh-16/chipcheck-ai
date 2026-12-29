export interface BenchmarkPreset {
  id: "clean" | "buggy";
  label: string;
  description: string;
  topModule: string;
  code: string;
}

export const DEFAULT_ALU_SPEC = `Module: alu_8bit (Combinational 8-bit ALU)
Inputs:
- a [7:0]: 8-bit unsigned operand A
- b [7:0]: 8-bit unsigned operand B
- op [1:0]: operation selector
Outputs:
- result [7:0]: 8-bit unsigned output (wrapping modulo 256 on overflow/underflow)
- zero: 1 if result == 0, else 0

Operations:
- op == 0 (2'b00): result = (a + b) & 0xFF
- op == 1 (2'b01): result = (a - b) & 0xFF
- op == 2 (2'b10): result = a & b
- op == 3 (2'b11): result = a | b`;

export const DEFAULT_ALU_TESTBENCH = `"""Cocotb 2.1.0 testbench for the 8-bit combinational ALU."""

import cocotb
from cocotb.triggers import Timer


async def _drive_and_sample(dut, a: int, b: int, op: int) -> tuple[int, int]:
    """Drive ALU inputs, wait for combinational settle, and read unsigned outputs."""
    dut.a.value = a
    dut.b.value = b
    dut.op.value = op
    await Timer(1, unit="ns")
    try:
        result = int(dut.result.value)
        zero = int(dut.zero.value)
    except ValueError as exc:
        raise AssertionError(
            f"Unresolved X/Z output for a={a}, b={b}, op={op}: {exc}"
        ) from exc
    return result, zero


@cocotb.test()
async def test_alu_add(dut) -> None:
    """Verify op == 0 (ADD) including 8-bit wrap-around overflow."""
    vectors = [
        (0, 0, 0),
        (12, 30, 42),
        (200, 100, 44),  # 300 & 0xFF == 44
        (255, 1, 0),     # 256 & 0xFF == 0
        (255, 255, 254),
    ]
    for a, b, expected in vectors:
        result, _ = await _drive_and_sample(dut, a, b, 0)
        assert result == expected, (
            f"ADD failed for a={a}, b={b}: expected {expected}, got {result}"
        )


@cocotb.test()
async def test_alu_sub(dut) -> None:
    """Verify op == 1 (SUB) including equal operands and 8-bit underflow."""
    vectors = [
        (50, 15, 35),
        (42, 42, 0),
        (5, 10, 251),    # (5 - 10) & 0xFF == 251
        (0, 1, 255),
        (255, 255, 0),
    ]
    for a, b, expected in vectors:
        result, _ = await _drive_and_sample(dut, a, b, 1)
        assert result == expected, (
            f"SUB failed for a={a}, b={b}: expected {expected}, got {result}"
        )


@cocotb.test()
async def test_alu_and(dut) -> None:
    """Verify op == 2 (bitwise AND)."""
    vectors = [
        (0xFF, 0x00, 0x00),
        (0xAA, 0x0F, 0x0A),
        (0xF0, 0x3C, 0x30),
        (0x55, 0x55, 0x55),
    ]
    for a, b, expected in vectors:
        result, _ = await _drive_and_sample(dut, a, b, 2)
        assert result == expected, (
            f"AND failed for a={a:#x}, b={b:#x}: expected {expected:#x}, got {result:#x}"
        )


@cocotb.test()
async def test_alu_or(dut) -> None:
    """Verify op == 3 (bitwise OR)."""
    vectors = [
        (0xA0, 0x05, 0xA5),
        (0x00, 0x00, 0x00),
        (0xF0, 0x0F, 0xFF),
        (0x12, 0x34, 0x36),
    ]
    for a, b, expected in vectors:
        result, _ = await _drive_and_sample(dut, a, b, 3)
        assert result == expected, (
            f"OR failed for a={a:#x}, b={b:#x}: expected {expected:#x}, got {result:#x}"
        )


@cocotb.test()
async def test_alu_zero_flag(dut) -> None:
    """Verify zero == 1 iff result == 0 across ALU operations."""
    vectors = [
        (0, 0, 0, 1),      # 0 + 0 == 0
        (255, 1, 0, 1),    # overflow wrap to 0
        (1, 2, 0, 0),      # 3 != 0
        (77, 77, 1, 1),    # 77 - 77 == 0
        (0xAA, 0x55, 2, 1),  # 0xAA & 0x55 == 0
        (0x80, 0x01, 3, 0),  # 0x80 | 0x01 != 0
    ]
    for a, b, op, expected_zero in vectors:
        result, zero = await _drive_and_sample(dut, a, b, op)
        assert zero == expected_zero, (
            f"zero flag failed for a={a}, b={b}, op={op} (result={result}): "
            f"expected zero={expected_zero}, got {zero}"
        )
`;

export const BENCHMARK_PRESETS: BenchmarkPreset[] = [
  {
    id: "clean",
    label: "Clean 8-bit ALU",
    description: "benchmarks/alu_8bit_clean.v — latch-free combinational ALU",
    topModule: "alu_8bit",
    code: `module alu_8bit (
    input  wire [7:0] a,
    input  wire [7:0] b,
    input  wire [1:0] op,
    output reg  [7:0] result,
    output wire       zero
);
    always @(*) begin
        case (op)
            2'b00: result = a + b;
            2'b01: result = a - b;
            2'b10: result = a & b;
            2'b11: result = a | b;
            default: result = 8'd0;
        endcase
    end

    assign zero = (result == 8'd0);
endmodule
`,
  },
  {
    id: "buggy",
    label: "Buggy 8-bit ALU",
    description:
      "benchmarks/alu_8bit_buggy.v — intentional latch, unused wire & style warnings",
    topModule: "alu_8bit",
    code: `module alu_8bit (
    input  wire [7:0] a,
    input  wire [7:0] b,
    input  wire [1:0] op,
    output reg  [7:0] result,
    output wire       zero
);
    wire unused_flag; // Intentional unused signal lint warning

    always @(*) begin
        if (op == 2'b00)
            result = a + b;
        else if (op == 2'b01)
            result = a + b; // Intentional functional bug: adds instead of subtracting!
        else if (op == 2'b10)
            result = a & b;
        // Intentional latch bug: missing else for op == 2'b11!
    end

    assign zero = (result == 8'd0);
endmodule`,
  },
];
