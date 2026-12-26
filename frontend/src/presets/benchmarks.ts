export interface BenchmarkPreset {
  id: "clean" | "buggy";
  label: string;
  description: string;
  code: string;
}

export const BENCHMARK_PRESETS: BenchmarkPreset[] = [
  {
    id: "clean",
    label: "Clean 8-bit ALU",
    description: "benchmarks/alu_8bit_clean.v — latch-free combinational ALU",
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
