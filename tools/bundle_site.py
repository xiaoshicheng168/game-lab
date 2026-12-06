#!/usr/bin/env python3
"""把 Poker-Lab / Guandan-Lab 的 ES 模块打包成单文件，用于静态托管。

每个模块包进独立 IIFE，作用域天然隔离（解决跨文件重名，如 SUITS）。
模块间通过 __m[规范化路径] 传值，按依赖拓扑序执行。
"""
import re
import sys
from pathlib import Path

IMPORT_RE = re.compile(
    r"^import\s+(?:(?P<ns>\*\s+as\s+[\w$]+)|(?P<default>[\w$]+)\s*(?:,\s*(?P<rest1>\{[^}]*\}))?"
    r"|(?P<named>\{[^}]*\}))\s*from\s*['\"](?P<src>[^'\"]+)['\"]\s*;?\s*$"
)
REEXPORT_RE = re.compile(r"^export\s*\{(?P<names>[^}]*)\}\s*from\s*['\"](?P<src>[^'\"]+)['\"]\s*;?\s*$", re.M)
DECL_RE = re.compile(
    r"^export\s+(?:const|let|var|class)\s+([\w$]+)"
    r"|^export\s+(?:async\s+)?function\s*\*?\s*([\w$]+)",
    re.M,
)
EXPORT_BRACE_RE = re.compile(r"^export\s*\{(?P<names>[^}]*)\}\s*;?\s*$", re.M)


def parse_specs(spec_text):
    """'{ a, b as c }' -> [('a','a'), ('b','c')]"""
    out = []
    for part in spec_text.split(","):
        part = part.strip()
        if not part:
            continue
        if " as " in part:
            src, dst = [p.strip() for p in part.split(" as ")]
        else:
            src = dst = part
        out.append((src, dst))
    return out


def read_module(path: Path, root: Path):
    text = path.read_text(encoding="utf-8")
    key = str(path.relative_to(root)).replace("\\", "/")
    deps, prelude, body = [], [], []

    for line in text.split("\n"):
        stripped = line.strip()

        m = IMPORT_RE.match(stripped)
        if m:
            src = m.group("src")
            target = str((path.parent / src).resolve().relative_to(root.resolve())).replace("\\", "/")
            deps.append(target)
            if m.group("ns"):
                prelude.append(f"const {m.group('ns').split()[2]} = __m[{target!r}];")
            else:
                if m.group("default"):
                    prelude.append(f"const {m.group('default')} = __m[{target!r}].default;")
                for g in ("rest1", "named"):
                    if m.group(g):
                        specs = parse_specs(m.group(g).strip("{} "))
                        names = ", ".join(f"{s}: {d}" for s, d in specs)
                        prelude.append(f"const {{ {names} }} = __m[{target!r}];")
            continue

        r = REEXPORT_RE.match(stripped)
        if r:
            src = r.group("src")
            target = str((path.parent / src).resolve().relative_to(root.resolve())).replace("\\", "/")
            deps.append(target)
            specs = parse_specs(r.group("names"))
            names = ", ".join(f"{s}: {d}" for s, d in specs)
            prelude.append(f"const {{ {names} }} = __m[{target!r}];")
            continue

        # `export { a, b };` only registers names; the statement itself must not survive
        # in the bundle body, or the output keeps a bare `export` and fails to parse.
        if EXPORT_BRACE_RE.match(stripped):
            continue
        body.append(re.sub(r"^export\s+(?=(?:const|let|var|class\s|(?:async\s+)?function\s*\*?\s*[\w$]))", "", line))

    joined = "\n".join(body)

    # Each export keeps the local binding it must read: `export { pad as padKickers }`
    # exports the name padKickers but the value lives in the local `pad`.
    exports = [(a or b, a or b) for a, b in DECL_RE.findall(text)]
    for m in REEXPORT_RE.finditer(text):
        # The prelude binds `const { src: dst } = ...`, so the local name is dst.
        exports.extend((d, d) for _, d in parse_specs(m.group("names")))
    for m in EXPORT_BRACE_RE.finditer(text):
        exports.extend((d, s) for s, d in parse_specs(m.group("names")))

    seen, uniq = set(), []
    for name, local in exports:
        if name not in seen:
            seen.add(name)
            uniq.append((name, local))

    return {"key": key, "path": path, "deps": deps, "prelude": prelude, "body": joined, "exports": uniq}


def toposort(mods):
    by_key = {m["key"]: m for m in mods}
    state, order = {}, []

    def visit(k, stack):
        if state.get(k) == "done":
            return
        if state.get(k) == "visiting":
            raise SystemExit(f"循环依赖: {' -> '.join(stack + [k])}")
        state[k] = "visiting"
        for d in by_key[k]["deps"]:
            if d not in by_key:
                raise SystemExit(f"缺失依赖 {d}（来自 {k}）")
            visit(d, stack + [k])
        state[k] = "done"
        order.append(k)

    for m in mods:
        visit(m["key"], [])
    return [by_key[k] for k in order]


def build(app_dir: Path, entry_key: str, out_file: Path):
    root = app_dir.resolve()
    files = sorted(p for p in root.rglob("*.js") if "tests" not in p.parts and p.name != out_file.name)
    mods = [read_module(p, root) for p in files]
    ordered = toposort(mods)

    chunks = [
        "/* Bundled for static hosting. Each source module keeps its own scope. */",
        "const __m = Object.create(null);",
    ]
    for m in ordered:
        chunks.append(f"\n// ---- {m['key']} ----")
        chunks.append("__m[%r] = (() => {" % m["key"])
        chunks.extend("  " + line for line in m["prelude"])
        chunks.append("  const __exports = {};")
        chunks.append(m["body"])
        for name, local in m["exports"]:
            chunks.append(f"  __exports[{name!r}] = {local};")
        chunks.append("  return __exports;")
        chunks.append("})();")

    chunks.append(f"\n// 入口\n__m[{entry_key!r}];")
    out_file.write_text("\n".join(chunks) + "\n", encoding="utf-8")
    return len(ordered), out_file.stat().st_size


if __name__ == "__main__":
    base = Path(sys.argv[1]) if len(sys.argv) > 1 else Path.cwd()
    apps = sys.argv[2:] or ["poker", "guandan"]
    for app in apps:
        entry = "js/app.js"
        d = base / app
        n, size = build(d, entry, d / "app.bundle.js")
        print(f"{app}: {n} 个模块 -> app.bundle.js ({size/1024:.1f} KB)")
