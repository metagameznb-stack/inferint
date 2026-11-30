"""Read pinned Python syntax as data; never import or execute the input module.

Developer-only helper, launched with Python -I -S. Runtime catalog use needs no
Python installation. Computed declarations remain unresolved rather than guessed.
"""
import ast
import json
import sys

sys.stdin.reconfigure(encoding="utf-8", errors="strict")
source = sys.stdin.read(4 * 1024 * 1024 + 1)
if len(source.encode("utf-8")) > 4 * 1024 * 1024:
    raise ValueError("Upstream source exceeds limit")
tree = ast.parse(source)
if sum(1 for _ in ast.walk(tree)) > 200000:
    raise ValueError("Upstream syntax is too complex")
mode, pointer = sys.argv[1:3]
constants = {}
missing = object()


def literal(node):
    if isinstance(node, ast.Name):
        return constants.get(node.id, missing)
    try:
        return ast.literal_eval(node)
    except (ValueError, TypeError, SyntaxError, RecursionError):
        return missing


def name(node):
    if isinstance(node, ast.Name):
        return node.id
    if isinstance(node, ast.Attribute):
        return name(node.value) + "." + node.attr
    return ""


def annotation(node):
    nullable = False
    if isinstance(node, ast.BinOp) and isinstance(node.op, ast.BitOr):
        parts = [annotation(node.left), annotation(node.right)]
        kinds = {p[0] for p in parts if p[0] != "null"}
        return (next(iter(kinds)) if len(kinds) == 1 else "json", any(p[1] or p[0] == "null" for p in parts), {})
    if isinstance(node, ast.Constant) and node.value is None:
        return ("null", True, {})
    if isinstance(node, ast.Subscript):
        base = name(node.value).split(".")[-1]
        entries = node.slice.elts if isinstance(node.slice, ast.Tuple) else [node.slice]
        if base in ("A", "Annotated", "Optional"):
            kind, null, extra = annotation(entries[0])
            return (kind, null or base == "Optional", extra)
        if base in ("List", "list", "Sequence"):
            item = annotation(entries[0])[0]
            return ("array", False, {"items": {"type": item}} if item != "json" else {})
        if base in ("Dict", "dict", "Mapping"):
            return ("object", False, {})
        if base == "Literal":
            values = [literal(e) for e in entries]
            if all(v is not missing and isinstance(v, (str, int, float, bool)) for v in values):
                kinds = {type(v) for v in values}
                kind = {str: "string", int: "integer", float: "number", bool: "boolean"}.get(next(iter(kinds)), "json") if len(kinds) == 1 else "json"
                return (kind, False, {"enum": values})
        return ("json", False, {})
    return ({"str": "string", "int": "integer", "float": "number", "bool": "boolean", "dict": "object", "list": "array"}.get(name(node), "json"), nullable, {})


for item in tree.body:
    if isinstance(item, ast.Assign) and len(item.targets) == 1 and isinstance(item.targets[0], ast.Name):
        value = literal(item.value)
        if value is not missing:
            constants[item.targets[0].id] = value

fields = {}
for cls in [n for n in ast.walk(tree) if isinstance(n, ast.ClassDef)]:
    for f in cls.body:
        if isinstance(f, ast.AnnAssign) and isinstance(f.target, ast.Name):
            fields[f.target.id] = annotation(f.annotation)

settings = []


def emit(key, kind="json", nullable=False, extra=None, cli=None):
    if not isinstance(key, str) or not key or len(key) > 256:
        return
    value = {"key": key, "type": "json" if kind == "null" else kind}
    if nullable:
        value["nullable"] = True
    schema = extra or {}
    if "enum" in schema:
        choices = schema.pop("enum")
        if kind == "array":
            schema.setdefault("items", {})["enum"] = choices
        else:
            value["options"] = choices
    if schema:
        value["validation"] = schema
    if cli:
        value["cli"] = cli
    settings.append(value)


if mode == "python-env":
    keys = set()
    for n in ast.walk(tree):
        if isinstance(n, ast.Dict):
            for k in n.keys:
                v = literal(k)
                if isinstance(v, str) and v.startswith(("VLLM_", "SGLANG_")):
                    keys.add(v)
        if isinstance(n, ast.Call) and name(n.func).split(".")[-1] in ("getenv", "get") and n.args:
            v = literal(n.args[0])
            if isinstance(v, str) and v.startswith(("VLLM_", "SGLANG_")):
                keys.add(v)
        if isinstance(n, (ast.Assign, ast.AnnAssign)):
            targets = n.targets if isinstance(n, ast.Assign) else [n.target]
            if isinstance(n.value, ast.Call) and name(n.value.func).split(".")[-1].startswith("Env"):
                for target in targets:
                    if isinstance(target, ast.Name) and target.id.startswith(("VLLM_", "SGLANG_")):
                        keys.add(target.id)
    for key in sorted(keys):
        emit(key, "string")
elif mode == "python-fields":
    classes = [n for n in tree.body if isinstance(n, ast.ClassDef) and n.name == pointer]
    if len(classes) != 1:
        raise ValueError("Select one explicit Python record class")
    for f in classes[0].body:
        if not isinstance(f, ast.AnnAssign) or not isinstance(f.target, ast.Name) or f.target.id.startswith("_"):
            continue
        kind, nullable, extra = annotation(f.annotation)
        if isinstance(f.value, ast.Call) and name(f.value.func).split(".")[-1] == "Field":
            for kw in f.value.keywords:
                value = literal(kw.value)
                schema_key = {"gt": "exclusiveMinimum", "ge": "minimum", "lt": "exclusiveMaximum", "le": "maximum", "min_length": "minLength", "max_length": "maxLength"}.get(kw.arg)
                if schema_key and value is not missing:
                    extra[schema_key] = value
        emit(f.target.id, kind, nullable, extra)
elif mode == "python-annotated":
    for cls in [n for n in tree.body if isinstance(n, ast.ClassDef) and (not pointer or n.name == pointer)]:
        for f in cls.body:
            if not isinstance(f, ast.AnnAssign) or not isinstance(f.target, ast.Name) or not isinstance(f.annotation, ast.Subscript) or name(f.annotation.value).split(".")[-1] not in ("A", "Annotated"):
                continue
            entries = f.annotation.slice.elts if isinstance(f.annotation.slice, ast.Tuple) else [f.annotation.slice]
            meta = {}
            for item in entries[1:]:
                if isinstance(item, ast.Call) and name(item.func).split(".")[-1] == "Arg":
                    meta.update({k.arg: k.value for k in item.keywords if k.arg})
            if literal(meta.get("no_cli")) is True or f.target.id.startswith("_"):
                continue
            key = literal(meta.get("cli_name"))
            if key is missing or key is None:
                key = "--" + f.target.id.replace("_", "-")
            kind, nullable, extra = annotation(entries[0])
            aliases = literal(meta.get("aliases"))
            cli = {"aliases": aliases if isinstance(aliases, list) else [], "arity": "value"}
            parser = name(meta.get("type_parser"))
            action = literal(meta.get("action"))
            nargs = literal(meta.get("nargs"))
            if parser and parser not in ("str", "int", "float", "json.loads", "orjson.loads", "json_list_type", "human_readable_int", "nullable_str"):
                cli["arity"] = "custom"
            elif parser in ("json.loads", "orjson.loads", "json_list_type"):
                cli["arity"] = "json"
            elif kind == "boolean":
                cli.update(arity="flag", action="store_true")
            elif kind == "array" and not parser:
                cli.update(arity="many", minArgs=0 if nargs == "*" else 1)
            elif nargs == "?":
                cli["arity"] = "optional-value"
            if parser == "human_readable_int":
                kind, extra = "json", {"anyOf": [{"type": "integer"}, {"type": "string"}]}
            if action is not missing:
                cli["action"] = action if isinstance(action, str) else "custom"
            elif "action" in meta:
                if name(meta["action"]).endswith("BooleanOptionalAction"):
                    cli.update(arity="boolean-optional", negative="--no-" + key[2:])
                else:
                    cli["arity"] = "custom"
            choices = literal(meta.get("choices"))
            if isinstance(choices, (list, tuple)) and all(isinstance(v, (str, int, float, bool)) for v in choices):
                extra["enum"] = list(choices)
            emit(key, kind, nullable, extra, cli)
elif mode == "python-argparse":
    for n in ast.walk(tree):
        if not isinstance(n, ast.Call) or not isinstance(n.func, ast.Attribute) or n.func.attr != "add_argument":
            continue
        flags = [literal(v) for v in n.args]
        flags = [v for v in flags if isinstance(v, str) and v.startswith("-")]
        if not flags or not flags[0].startswith("--"):
            continue
        kw = {k.arg: k.value for k in n.keywords if k.arg}
        field_name = literal(kw.get("dest"))
        if field_name is missing:
            field_name = flags[0][2:].replace("-", "_")
        kind, nullable, extra = fields.get(field_name, ("json", False, {}))
        extra = dict(extra)
        primitive = {"str": "string", "int": "integer", "float": "number", "bool": "boolean"}.get(name(kw.get("type")))
        if primitive:
            kind = primitive
        action = literal(kw.get("action"))
        cli = {"aliases": flags[1:], "arity": "value"}
        if action in ("store_true", "store_false"):
            kind = "boolean"
            cli.update(arity="flag", action=action)
        elif "BooleanOptionalAction" in name(kw.get("action")):
            kind = "boolean"
            cli.update(arity="boolean-optional", negative="--no-" + flags[0][2:])
        elif kind == "boolean" and any(k.arg is None for k in n.keywords) and "argparse.BooleanOptionalAction" in source and "def get_kwargs(" in source:
            # vLLM's get_kwargs explicitly selects BooleanOptionalAction for bools.
            cli.update(arity="boolean-optional", negative="--no-" + flags[0][2:])
        elif kind == "array" and any(k.arg is None for k in n.keywords) and "def get_kwargs(" in source:
            cli.update(arity="many", minArgs=1)
        elif kind in ("object", "json"):
            cli["arity"] = "json" if kind == "object" else "value"
        nargs = literal(kw.get("nargs"))
        if nargs in ("+", "*") or isinstance(nargs, int):
            item_type = kind if kind != "array" else extra.get("items", {}).get("type", "json")
            kind = "array"
            extra = {"items": {"type": item_type}} if item_type != "json" else {}
            cli.update(arity="many", minArgs=1 if nargs == "+" else nargs if isinstance(nargs, int) else 0)
        elif nargs == "?":
            cli["arity"] = "optional-value"
        choices = literal(kw.get("choices"))
        if isinstance(choices, (list, tuple)) and all(isinstance(v, (str, int, float, bool)) for v in choices):
            extra["enum"] = list(choices)
        if isinstance(kw.get("type"), ast.Call) and name(kw["type"].func) == "check_range" and len(kw["type"].args) == 3:
            args = kw["type"].args
            kind = {"int": "integer", "float": "number"}.get(name(args[0]), kind)
            for k, node in zip(("minimum", "maximum"), args[1:]):
                value = literal(node)
                if isinstance(value, (int, float)):
                    extra[k] = value
        emit(flags[0], kind, nullable, extra, cli)
else:
    raise ValueError("Unsupported static extraction format")
print(json.dumps(settings, ensure_ascii=True, separators=(",", ":")))
