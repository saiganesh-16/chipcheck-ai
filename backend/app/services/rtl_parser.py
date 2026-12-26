"""Static RTL parser using Verible CST JSON output inside the Docker sandbox."""

from dataclasses import dataclass
import json
from typing import Any

from app.models.schemas import PortInfo
from app.services.sandbox import run_in_sandbox

_SKIP_PORT_NAME_TAGS = frozenset(
    {
        "kDataType",
        "kDataTypePrimitive",
        "kNetType",
        "kPackedDimensions",
        "kUnpackedDimensions",
        "kDimensionRange",
        "kDimensionScalar",
        "kDimensionSlice",
        "kTrailingAssign",
        "kExpression",
    }
)
_DIRECTION_TAGS = frozenset({"input", "output", "inout", "ref"})


class RTLParseError(Exception):
    """Raised when verible-verilog-syntax fails to produce valid JSON output."""


@dataclass(frozen=True)
class ParsedRTL:
    """Parsed module name and ports extracted from Verible syntax tree."""

    module_name: str
    ports: list[PortInfo]


def _iter_children(node: dict[str, Any] | None) -> list[dict[str, Any]]:
    if not isinstance(node, dict):
        return []
    children = node.get("children")
    if not isinstance(children, list):
        return []
    return [child for child in children if isinstance(child, dict)]


def _find_first(node: dict[str, Any] | None, tag: str) -> dict[str, Any] | None:
    if not isinstance(node, dict):
        return None
    if node.get("tag") == tag:
        return node
    for child in _iter_children(node):
        found = _find_first(child, tag)
        if found is not None:
            return found
    return None


def _find_all(node: dict[str, Any] | None, tag: str) -> list[dict[str, Any]]:
    matches: list[dict[str, Any]] = []
    if not isinstance(node, dict):
        return matches
    if node.get("tag") == tag:
        matches.append(node)
    for child in _iter_children(node):
        matches.extend(_find_all(child, tag))
    return matches


def _collect_text_tokens(node: dict[str, Any] | None) -> list[dict[str, Any]]:
    if not isinstance(node, dict):
        return []
    children = node.get("children")
    if not isinstance(children, list):
        return [node] if "tag" in node else []
    tokens: list[dict[str, Any]] = []
    for child in _iter_children(node):
        tokens.extend(_collect_text_tokens(child))
    return tokens


def _parse_verilog_number(node: dict[str, Any]) -> int | None:
    tokens = _collect_text_tokens(node)
    if not tokens:
        return None
    raw = "".join(t.get("text", "") for t in tokens).replace("_", "").strip()
    if not raw:
        return None
    if "'" in raw:
        _, _, lit = raw.partition("'")
        lit = lit.lower()
        if lit.startswith("s"):
            lit = lit[1:]
        if not lit:
            return None
        base_char = lit[0]
        digits = lit[1:] if base_char in {"d", "h", "b", "o"} else lit
        base = {"d": 10, "h": 16, "b": 2, "o": 8}.get(base_char, 10)
        try:
            return int(digits, base)
        except ValueError:
            return None
    try:
        return int(raw, 10)
    except ValueError:
        return None


def _eval_int_expr(node: dict[str, Any] | None, params: dict[str, int]) -> int | None:
    if not isinstance(node, dict):
        return None
    tag = node.get("tag")

    if tag == "kNumber":
        return _parse_verilog_number(node)
    if tag == "TK_DecNumber":
        try:
            return int(str(node.get("text", "")).replace("_", ""), 10)
        except ValueError:
            return None
    if tag == "SymbolIdentifier":
        return params.get(str(node.get("text", "")))
    if tag in {"kExpression", "kParenGroup", "kLocalRoot", "kReference", "kFunctionCall"}:
        for child in _iter_children(node):
            if child.get("tag") in {"(", ")"}:
                continue
            val = _eval_int_expr(child, params)
            if val is not None:
                return val
        return None
    if tag == "kUnqualifiedId":
        ident = _find_first(node, "SymbolIdentifier")
        if ident is not None:
            return params.get(str(ident.get("text", "")))
        return None
    if tag == "kUnaryPrefixExpression":
        children = _iter_children(node)
        if len(children) >= 2:
            op = children[0].get("tag")
            val = _eval_int_expr(children[1], params)
            if val is None:
                return None
            if op == "-":
                return -val
            if op == "+":
                return val
    if tag == "kBinaryExpression":
        children = _iter_children(node)
        if len(children) >= 3:
            lhs = _eval_int_expr(children[0], params)
            op = children[1].get("tag")
            rhs = _eval_int_expr(children[2], params)
            if lhs is None or rhs is None:
                return None
            if op == "+":
                return lhs + rhs
            if op == "-":
                return lhs - rhs
            if op == "*":
                return lhs * rhs
            if op == "/" and rhs != 0:
                return lhs // rhs
            if op == "%" and rhs != 0:
                return lhs % rhs
            if op == "<<":
                return lhs << rhs
            if op == ">>":
                return lhs >> rhs
    return None


def _extract_parameters(module_node: dict[str, Any]) -> dict[str, int]:
    params: dict[str, int] = {}
    for param_node in _find_all(module_node, "kParamDeclaration"):
        ident = _find_first(param_node, "SymbolIdentifier")
        trailing = _find_first(param_node, "kTrailingAssign")
        if ident is None or trailing is None:
            continue
        expr = _find_first(trailing, "kExpression")
        val = _eval_int_expr(expr, params)
        if val is not None:
            params[str(ident.get("text", ""))] = val
    return params


def _extract_module_name(header_node: dict[str, Any]) -> str:
    for child in _iter_children(header_node):
        if child.get("tag") == "SymbolIdentifier" and child.get("text"):
            return str(child["text"])
        if child.get("tag") in {"kFormalParameterList", "kParenGroup"}:
            break
    first_ident = _find_first(header_node, "SymbolIdentifier")
    if first_ident is not None and first_ident.get("text"):
        return str(first_ident["text"])
    return ""


def _extract_direction(port_node: dict[str, Any]) -> str:
    for child in _iter_children(port_node):
        tag = child.get("tag")
        if tag in _DIRECTION_TAGS:
            return str(tag)
        if tag == "kDirection":
            for tok in _collect_text_tokens(child):
                if tok.get("tag") in _DIRECTION_TAGS:
                    return str(tok["tag"])
    for tok in _collect_text_tokens(port_node):
        if tok.get("tag") in _DIRECTION_TAGS:
            return str(tok["tag"])
    return "input"


def _extract_packed_width(port_node: dict[str, Any], params: dict[str, int]) -> int:
    packed_nodes = _find_all(port_node, "kPackedDimensions")
    if not packed_nodes:
        return 1

    total_width = 1
    found_range = False
    for packed in packed_nodes:
        for dim_range in _find_all(packed, "kDimensionRange"):
            exprs = [c for c in _iter_children(dim_range) if c.get("tag") == "kExpression"]
            if len(exprs) >= 2:
                msb = _eval_int_expr(exprs[0], params)
                lsb = _eval_int_expr(exprs[1], params)
                if msb is not None and lsb is not None:
                    total_width *= abs(msb - lsb) + 1
                    found_range = True
    return total_width if found_range else 1


def _extract_port_names(node: dict[str, Any]) -> list[str]:
    tag = node.get("tag")
    if tag in _SKIP_PORT_NAME_TAGS:
        return []
    if tag == "SymbolIdentifier" and node.get("text"):
        return [str(node["text"])]

    names: list[str] = []
    for child in _iter_children(node):
        names.extend(_extract_port_names(child))
    return names


def parse_verible_cst_json(raw_json: str, workspace_path: str | None = None) -> ParsedRTL:
    """Parse verible-verilog-syntax --export_json --printtree output into ParsedRTL."""
    if not raw_json.strip():
        raise RTLParseError("verible-verilog-syntax returned empty output.")

    try:
        payload = json.loads(raw_json)
    except json.JSONDecodeError as exc:
        raise RTLParseError(f"Failed to decode verible-verilog-syntax JSON: {exc}") from exc

    if not isinstance(payload, dict) or not payload:
        raise RTLParseError("Unexpected JSON structure from verible-verilog-syntax.")

    file_entry = payload.get(workspace_path) if workspace_path else None
    if file_entry is None:
        file_entry = next(iter(payload.values()))

    if not isinstance(file_entry, dict):
        raise RTLParseError("Missing file entry in verible-verilog-syntax JSON.")

    tree = file_entry.get("tree")
    if not isinstance(tree, dict):
        return ParsedRTL(module_name="", ports=[])

    module_node = _find_first(tree, "kModuleDeclaration")
    if module_node is None:
        return ParsedRTL(module_name="", ports=[])

    header_node = _find_first(module_node, "kModuleHeader")
    if header_node is None:
        return ParsedRTL(module_name="", ports=[])

    module_name = _extract_module_name(header_node)
    params = _extract_parameters(module_node)

    port_decls = _find_all(header_node, "kPortDeclaration")
    if not port_decls:
        item_list = _find_first(module_node, "kModuleItemList")
        if item_list is not None:
            port_decls = _find_all(item_list, "kPortDeclaration")

    ports: list[PortInfo] = []
    seen: set[str] = set()
    for port_decl in port_decls:
        direction = _extract_direction(port_decl)
        width = _extract_packed_width(port_decl, params)
        for name in _extract_port_names(port_decl):
            if name not in seen:
                seen.add(name)
                ports.append(PortInfo(name=name, direction=direction, width=width))

    return ParsedRTL(module_name=module_name, ports=ports)


def parse_rtl(filename: str, code: str) -> ParsedRTL:
    """Run verible-verilog-syntax inside chipcheck-sandbox and extract module/ports."""
    workspace_file = f"/workspace/{filename.strip()}"
    result = run_in_sandbox(
        filename=filename,
        code=code,
        command=["verible-verilog-syntax", "--export_json", "--printtree", workspace_file],
    )
    if not result.stdout.strip():
        detail = result.stderr.strip() or "verible-verilog-syntax produced no output."
        raise RTLParseError(detail)
    return parse_verible_cst_json(result.stdout, workspace_path=workspace_file)
