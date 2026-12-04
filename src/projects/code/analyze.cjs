"use strict";
// Syntax only: neither parser evaluates a project, imports its modules or loads
// project configuration. Occurrences are candidates, not compiler/type proofs.
const path = require("node:path");
const RECIPE = "project-code/4-babel7.29.15-lezer1.1.20";
const limit = { definitions: 128, imports: 128, references: 256 };
function analyze(file) {
  const { content, sha256 } = file,
    ext = path.extname(file.path).toLowerCase();
  const language = /^\.(?:[cm]?js|jsx|[cm]?ts|tsx)$/.test(ext)
    ? /ts/.test(ext)
      ? "typescript"
      : "javascript"
    : /^\.pyi?$/.test(ext)
      ? "python"
      : "text";
  const out = {
    path: file.path,
    sha256,
    language,
    mode: language === "text" ? "lexical" : "syntax",
    definitions: [],
    imports: [],
    references: [],
    truncated: false,
  };
  const starts = [0];
  for (let i = 0; i < content.length; i++)
    if (content[i] === "\n") starts.push(i + 1);
  const line = (offset) => {
    let lo = 0,
      hi = starts.length;
    while (lo + 1 < hi) {
      const mid = (lo + hi) >> 1;
      if (starts[mid] <= offset) lo = mid;
      else hi = mid;
    }
    return lo + 1;
  };
  const add = (type, row) => {
    if (
      (row.name?.length || 0) > 120 ||
      (row.source?.length || 0) > 240 ||
      (row.local?.length || 0) > 120 ||
      (row.imported?.length || 0) > 120
    ) {
      out.truncated = true;
      return;
    }
    if (out[type].length < limit[type]) out[type].push(row);
    else out.truncated = true;
  };
  const lexical = () => {
    out.definitions = [];
    out.imports = [];
    out.references = [];
    let m;
    const re = /[A-Za-z_$][\w$-]{1,79}/g;
    while ((m = re.exec(content))) {
      add("references", { name: m[0], line: line(m.index), kind: "text" });
      if (out.references.length >= limit.references) {
        out.truncated = re.lastIndex < content.length;
        break;
      }
    }
  };
  try {
    if (language === "text") lexical();
    else if (language === "python") {
      const tree = require("@lezer/python").parser.parse(content),
        cursor = tree.cursor();
      let nodes = 0,
        error = false;
      do {
        if (++nodes > 100000) throw Error("Syntax node budget");
        if (cursor.type.isError) error = true;
        const n = cursor.node,
          text = () => content.slice(n.from, n.to);
        if (["FunctionDefinition", "ClassDefinition"].includes(n.name)) {
          const id = n.getChild("VariableName");
          if (id) {
            let parent = n.parent;
            while (parent?.name === "DecoratedStatement")
              parent = parent.parent;
            add("definitions", {
              name: content.slice(id.from, id.to),
              kind: n.name === "ClassDefinition" ? "class" : "function",
              line: line(id.from),
              endLine: line(n.to),
              exported: parent?.name === "Script",
            });
          }
        } else if (n.name === "ImportStatement") {
          const source = text()
            .replace(/#[^\n]*/g, "")
            .replace(/[()\n\r]/g, " ")
            .trim();
          const from = /^from\s+([.\w]+)\s+import\s+(.+)$/.exec(source);
          if (from) {
            for (const name of from[2].split(",")) {
              const m = /^\s*(\w+|\*)(?:\s+as\s+(\w+))?\s*$/.exec(name);
              if (m)
                add("imports", {
                  source: from[1],
                  imported: m[1],
                  local: m[2] || m[1],
                  line: line(n.from),
                });
            }
          } else if (source.startsWith("import "))
            for (const name of source.slice(7).split(",")) {
              const m = /^\s*([\w.]+)(?:\s+as\s+(\w+))?\s*$/.exec(name);
              if (m)
                add("imports", {
                  source: m[1],
                  imported: "*",
                  local: m[2] || m[1].split(".")[0],
                  line: line(n.from),
                });
            }
        } else if (n.name === "VariableName") {
          const parent = n.parent;
          add("references", {
            name: text(),
            line: line(n.from),
            kind:
              parent?.name === "CallExpression" &&
              parent.firstChild?.from === n.from
                ? "call"
                : "identifier",
          });
        }
      } while (cursor.next());
      if (error) throw Error("Partial Python syntax");
    } else {
      const plugins = [
        ...(language === "typescript" ? ["typescript"] : []),
        ...([".ts", ".mts", ".cts"].includes(ext) ? [] : ["jsx"]),
        "decorators-legacy",
      ];
      const ast = require("@babel/parser").parse(content, {
        sourceType: "unambiguous",
        plugins,
        allowReturnOutsideFunction: true,
      });
      const stack = [
        { n: ast, parent: null, key: null, module: true, exportContext: false },
      ];
      let nodes = 0;
      const literal = (n) => (n?.type === "StringLiteral" ? n.value : null);
      const required = (n) =>
        n?.type === "CallExpression" &&
        n.callee?.name === "require" &&
        n.arguments.length === 1
          ? literal(n.arguments[0])
          : null;
      while (stack.length) {
        const { n, parent, key, module, exportContext } = stack.pop();
        if (!n || typeof n.type !== "string") continue;
        if (++nodes > 100000) throw Error("Syntax node budget");
        const exported = parent?.type?.startsWith("Export") || false;
        if (
          [
            "FunctionDeclaration",
            "ClassDeclaration",
            "TSInterfaceDeclaration",
            "TSTypeAliasDeclaration",
            "TSEnumDeclaration",
          ].includes(n.type) &&
          n.id
        ) {
          add("definitions", {
            name: n.id.name,
            kind: n.type.replace(/Declaration$/, ""),
            line: n.id.loc.start.line,
            endLine: n.loc.end.line,
            exported: module && exported,
          });
        } else if (
          n.type === "VariableDeclarator" &&
          n.id?.type === "Identifier"
        ) {
          add("definitions", {
            name: n.id.name,
            kind: /Function/.test(n.init?.type || "") ? "function" : "variable",
            line: n.id.loc.start.line,
            endLine: n.loc.end.line,
            exported: module && exportContext,
          });
        }
        if (n.type === "ImportDeclaration")
          for (const spec of n.specifiers)
            add("imports", {
              source: n.source.value,
              imported:
                spec.type === "ImportSpecifier"
                  ? spec.imported.name || spec.imported.value
                  : spec.type === "ImportDefaultSpecifier"
                    ? "default"
                    : "*",
              local: spec.local.name,
              line: n.loc.start.line,
            });
        if (n.type === "ImportDeclaration" && !n.specifiers.length)
          add("imports", {
            source: n.source.value,
            imported: "*",
            local: "",
            line: n.loc.start.line,
          });
        if (
          n.type === "CallExpression" &&
          required(n) &&
          parent?.type !== "VariableDeclarator"
        )
          add("imports", {
            source: required(n),
            imported: "*",
            local: "",
            line: n.loc.start.line,
          });
        if (n.type === "ExportNamedDeclaration" && n.source)
          for (const spec of n.specifiers)
            add("imports", {
              source: n.source.value,
              imported: spec.local?.name || "*",
              local: spec.exported?.name || "*",
              line: n.loc.start.line,
              reexport: true,
            });
        if (n.type === "ExportAllDeclaration")
          add("imports", {
            source: n.source.value,
            imported: "*",
            local: "*",
            line: n.loc.start.line,
            reexport: true,
          });
        if (n.type === "VariableDeclarator") {
          const source = required(n.init) || required(n.init?.object);
          if (source) {
            if (n.id?.type === "ObjectPattern") {
              for (const prop of n.id.properties)
                if (
                  prop.type === "ObjectProperty" &&
                  prop.value.type === "Identifier"
                )
                  add("imports", {
                    source,
                    imported: prop.key.name || prop.key.value,
                    local: prop.value.name,
                    line: n.loc.start.line,
                  });
            } else if (n.id?.type === "Identifier")
              add("imports", {
                source,
                imported:
                  n.init.type === "MemberExpression"
                    ? n.init.property.name
                    : "*",
                local: n.id.name,
                line: n.loc.start.line,
              });
          }
        }
        if (n.type === "Identifier" && n.name.length <= 80) {
          const declaration =
            key === "id" ||
            parent?.type?.startsWith("Import") ||
            key === "params" ||
            ((parent?.type === "ObjectProperty" ||
              parent?.type === "ObjectMethod") &&
              key === "key" &&
              !parent.computed);
          if (!declaration)
            add("references", {
              name: n.name,
              line: n.loc.start.line,
              kind:
                parent?.type === "CallExpression" && key === "callee"
                  ? "call"
                  : parent?.type === "MemberExpression" && key === "property"
                    ? "member"
                    : "identifier",
            });
        }
        const childModule =
          module && !/Function|ClassMethod|ObjectMethod/.test(n.type);
        const childExport =
          n.type === "ExportNamedDeclaration" ||
          (exportContext && n.type === "VariableDeclaration");
        for (const [k, v] of Object.entries(n)) {
          if (["loc", "extra", "comments", "tokens", "errors"].includes(k))
            continue;
          if (Array.isArray(v)) {
            for (let i = v.length - 1; i >= 0; i--)
              if (v[i]?.type)
                stack.push({
                  n: v[i],
                  parent: n,
                  key: k,
                  module: childModule,
                  exportContext: childExport,
                });
          } else if (v?.type)
            stack.push({
              n: v,
              parent: n,
              key: k,
              module: childModule,
              exportContext: childExport,
            });
        }
      }
    }
  } catch {
    out.mode = "lexical-fallback";
    out.parserError = true;
    lexical();
  }
  return out;
}
module.exports = { analyze, RECIPE };
