"use strict";
// Developer-time import only. Upstream documents are inert data, never modules,
// scripts, live settings, permission grants or proof of runtime compatibility.
const crypto = require("node:crypto");
const staging = require("./runner-settings-staging.cjs");
const SHA = /^[a-f0-9]{64}$/,
  REV = /^[a-f0-9]{40}$/;
const hash = (bytes) => crypto.createHash("sha256").update(bytes).digest("hex");
function object(value, keys) {
  if (
    !value ||
    Object.getPrototypeOf(value) !== Object.prototype ||
    Object.keys(value).some((k) => !keys.includes(k))
  )
    throw Error("Unexpected imported catalog fields");
}
function validate(value) {
  object(value, [
    "schema",
    "runner",
    "source",
    "revision",
    "sha256",
    "format",
    "pointer",
    "scope",
    "settings",
    "unresolved",
  ]);
  if (
    value.schema !== "inferint.upstream-settings/1" ||
    !/^[a-z][a-z0-9.-]{0,63}$/.test(value.runner) ||
    !REV.test(value.revision) ||
    !SHA.test(value.sha256) ||
    ![
      "json-schema",
      "openapi",
      "openapi-yaml",
      "cli-table",
      "settings-table",
      "python-argparse", "python-annotated", "python-fields", "python-env", "go-env", "commander-options", "zod-object",
    ].includes(value.format) ||
    !["request", "startup", "environment", "model"].includes(value.scope)
  )
    throw Error("Invalid imported settings provenance");
  const source = new URL(value.source);
  if (
    source.protocol !== "https:" ||
    source.username ||
    source.password ||
    source.search ||
    source.hash ||
    !source.pathname.includes(value.revision)
  )
    throw Error("Use an HTTPS source URL pinned to its full commit revision");
  if (
    typeof value.pointer !== "string" ||
    value.pointer.length > 2000 ||
    !Array.isArray(value.settings) ||
    value.settings.length > 2000 ||
    !Array.isArray(value.unresolved) ||
    value.unresolved.length > 2000
  )
    throw Error("Imported settings exceed limits");
  for (const d of value.settings) {
    object(d, [
      "scope",
      "key",
      "type",
      "min",
      "max",
      "options",
      "nullable",
      "documentedDefault",
      "source",
      "imported",
      "cli", "validation",
    ]);
    if (
      (d.scope !== value.scope &&
        !(value.format === "cli-table" && d.scope === "environment")) ||
      d.imported !== true ||
      d.source !== value.source ||
      typeof d.key !== "string" ||
      !d.key ||
      d.key.length > 256 ||
      /[\x00-\x1f]/.test(d.key) ||
      ["__proto__", "constructor", "prototype"].includes(d.key)
    )
      throw Error("Invalid imported setting");
    if(d.cli){object(d.cli,['aliases','arity','action','negative','minArgs']);if(!Array.isArray(d.cli.aliases)||d.cli.aliases.length>32||d.cli.aliases.some(k=>typeof k!=='string'||!/^--?[a-zA-Z0-9][a-zA-Z0-9._-]*$/.test(k))||!['flag','boolean-optional','value','optional-value','many','json','custom'].includes(d.cli.arity)||d.cli.negative&&!/^--[a-zA-Z0-9][a-zA-Z0-9-]*$/.test(d.cli.negative))throw Error('Invalid imported CLI metadata');}
    for (const key of ["min", "max"])
      if (d[key] !== undefined && !Number.isFinite(d[key]))
        throw Error("Invalid imported range");
    if (
      (d.min !== undefined && d.max !== undefined && d.min > d.max) ||
      (d.options &&
        (!Array.isArray(d.options) ||
          d.options.length > 256 ||
          d.options.some(
            (v) => !["string", "number", "boolean"].includes(typeof v),
          )))
    )
      throw Error("Invalid imported choices");
  }
  staging.schema({
    scopes: [
      ...new Set(value.settings.map((d) => d.scope).concat(value.scope)),
    ],
    settings: value.settings,
  });
  return staging.json(value,{catalog:true});
}
function importSettings(
  bytes,
  { runner, source, revision, sha256, format, pointer = "", scope = "request" },
) {
  if (
    !Buffer.isBuffer(bytes) ||
    bytes.length > 4 * 1024 ** 2 ||
    hash(bytes) !== sha256
  )
    throw Error("Upstream input size or SHA-256 does not match");
  const input = new TextDecoder("utf-8", { fatal: true }).decode(bytes),
    settings = [],
    unresolved = [];
  const add = (d) => {
    if (!settings.some((v) => v.scope === d.scope && v.key === d.key))
      settings.push({ ...d, source, imported: true });
  };
  if(format.startsWith('python-')){
    if(format==='python-env'&&scope!=='environment'||['python-argparse','python-annotated'].includes(format)&&scope!=='startup')throw Error('Static Python source format and scope disagree');
    const {spawnSync}=require('node:child_process'),path=require('node:path');let result;
    for(const exe of process.platform==='win32'?['python.exe','py.exe']:['python3','python']){result=spawnSync(exe,['-I','-S',path.join(__dirname,'../scripts/extract-runner-settings.py'),format,pointer],{input,encoding:'utf8',timeout:15000,maxBuffer:4*1024**2,windowsHide:true,shell:false,cwd:path.join(__dirname,'..')});if(result.error?.code!=='ENOENT')break;}
    if(result.error||result.status!==0)throw Error('Static source parsing needs Python 3; no upstream code is executed. '+(result.error?.message||result.stderr?.slice(-300)||''));
    const extracted=JSON.parse(result.stdout);if(!Array.isArray(extracted))throw Error('Invalid static source output');for(const d of extracted){if(d.type==='json'||d.cli?.arity==='custom')unresolved.push(d.key);add({...d,scope});}
  } else if(format==='go-env'){
    if(scope!=='environment')throw Error('Go environment extraction requires environment scope');
    for(const [,key]of input.matchAll(/\b(?:String|Bool|Uint|Uint64|Int|Int64|Duration|Var|Value|LookupEnv|Getenv)\(\s*"([A-Z][A-Z0-9_]+)"/g))add({scope,key,type:'string'});
  } else if(format==='commander-options'){
    if(scope!=='startup')throw Error('Commander options describe CLI startup');
    for(const [,flag,suffix]of input.matchAll(/(?:\.(?:option|requiredOption)|new\s+Option)\(\s*["'](?:-[A-Za-z0-9],\s*)?(--[a-zA-Z0-9][a-zA-Z0-9-]*)([^"']*)["']/g)){const many=/\.\.\./.test(suffix),takes=/[<[]/.test(suffix);add({scope,key:flag,type:many?'array':takes?'json':'boolean',cli:{aliases:[],arity:many?'many':takes?'value':'flag',...(!takes?{action:'store_true'}:{})}});}
  } else if(format==='zod-object'){
    const root=require('./runner-settings-source.cjs').zodObject(input,pointer);
    for(const [key,definition]of Object.entries(root.properties)){const projected=require('./native-settings-validation.cjs').project(definition);let type=definition.type;if(!['integer','number','boolean','string','array','object'].includes(type))type='json';if(type==='json'||!projected.complete)unresolved.push(key);add({scope,key,type,validation:projected.schema});}
  } else if (format === "cli-table") {
    if (!["startup", "environment"].includes(scope))
      throw Error("CLI tables describe startup or environment settings");
    for (const line of input.split(/\r?\n/)) {
      if (!/^\s*\|/.test(line)) continue;
      const cells = line.split(/(?<!\\)\|/),
        flags = cells[1]?.match(/--[a-zA-Z0-9][a-zA-Z0-9-]*/g) || [];
      if (scope === "startup")
        for (const key of flags) add({ scope, key, type: "json" });
      if (scope === "environment") {
        const match = /^\s*`([A-Z][A-Z0-9_]+)`\s*$/.exec(cells[1] || "");
        if (match) add({ scope, key: match[1], type: "string" });
      }
      if (flags.length)
        for (const [, key] of line.matchAll(/\benv:\s*([A-Z][A-Z0-9_]+)/g))
          add({ scope: "environment", key, type: "string" });
    }
  } else if (format === "settings-table") {
    let typeColumn = -1,
      inTable = false,
      selected = !pointer,
      sectionDepth = 0;
    for (const line of input.split(/\r?\n/)) {
      const heading = /^(#{1,6})\s+(.+?)\s*$/.exec(line);
      if (heading && pointer) {
        if (heading[2] === pointer) {
          selected = true;
          sectionDepth = heading[1].length;
        } else if (selected && heading[1].length <= sectionDepth) {
          selected = false;
        }
        inTable = false;
      }
      if (!selected) continue;
      if (!/^\s*\|/.test(line)) {
        inTable = false;
        continue;
      }
      const cells = line
        .split(/(?<!\\)\|/)
        .slice(1, -1)
        .map((v) => v.trim());
      if (/^(?:key|parameter|field|setting|variable)$/i.test(cells[0] || "")) {
        inTable = true;
        typeColumn = cells.findIndex((v) =>
          /^(?:value type|data type|type)$/i.test(v),
        );
        continue;
      }
      if (!inTable || /^:?-+/.test(cells[0] || "")) continue;
      const first = cells[0] || "",
        keys = [...first.matchAll(/`([A-Za-z_][A-Za-z0-9_]*)`/g)].map(
          (m) => m[1],
        );
      if (!keys.length && /^[A-Za-z_][A-Za-z0-9_]*$/.test(first))
        keys.push(first);
      const declared = (cells[typeColumn] || "")
        .replace(/`/g, "")
        .trim()
        .toLowerCase();
      const type =
        scope === "environment"
          ? "string"
          : {
              int: "integer",
              integer: "integer",
              float: "number",
              number: "number",
              bool: "boolean",
              boolean: "boolean",
              string: "string",
              array: "array",
              object: "object",
            }[declared] || "json";
      for (const key of keys) add({ scope, key, type });
    }
  } else if (["json-schema", "openapi", "openapi-yaml"].includes(format)) {
    // JSON_SCHEMA disables custom executable types and timestamp conversion.
    // Structure/alias depth and node limits below also apply to parsed YAML.
    const yaml = format === "openapi-yaml" ? require("js-yaml") : null;
    const root = yaml
      ? yaml.load(input, { schema: yaml.JSON_SCHEMA, json: false })
      : JSON.parse(input);
    let nodes = 0;
    function inspect(value, depth = 0) {
      if (++nodes > 200000 || depth > 64)
        throw Error("Upstream schema is too complex");
      if (value && typeof value === "object") {
        if (typeof value.$ref === "string" && !value.$ref.startsWith("#/"))
          throw Error("External schema references are not imported");
        for (const [key, child] of Object.entries(value)) {
          if (["__proto__", "constructor", "prototype"].includes(key))
            throw Error("Unsafe upstream schema key");
          inspect(child, depth + 1);
        }
      }
    }
    inspect(root);
    const resolve = (value, seen = new Set()) => {
      if (!value || typeof value !== "object" || Array.isArray(value))
        return null;
      if (!value.$ref) return value;
      if (
        typeof value.$ref !== "string" ||
        !value.$ref.startsWith("#/") ||
        seen.has(value.$ref) ||
        seen.size > 16
      )
        return null;
      const next = new Set(seen);
      next.add(value.$ref);
      let node = root;
      for (const part of value.$ref
        .slice(2)
        .split("/")
        .map((v) => v.replace(/~1/g, "/").replace(/~0/g, "~"))) {
        if (
          ["__proto__", "constructor", "prototype"].includes(part) ||
          !node ||
          !Object.hasOwn(node, part)
        )
          return null;
        node = node[part];
      }
      return resolve(node, next);
    };
    let selected = root;
    if (pointer) {
      if (!pointer.startsWith("#/"))
        throw Error(
          "Use a local JSON pointer for the selected settings object",
        );
      selected = resolve({ $ref: pointer });
    }
    selected = resolve(selected);
    if (
      !selected?.properties ||
      typeof selected.properties !== "object" ||
      Array.isArray(selected.properties)
    )
      throw Error("Select an object schema with explicit properties");
    for (const key of Object.keys(selected.properties).sort()) {
      const definition = resolve(selected.properties[key]);
      let type = definition?.type;
      const variants =
        definition?.anyOf ||
        definition?.oneOf ||
        (Array.isArray(type) ? type.map((type) => ({ type })) : null);
      let nullable = definition?.nullable === true || type === "null";
      if (variants) {
        nullable ||= variants.some((v) => resolve(v)?.type === "null");
        const types = [
          ...new Set(
            variants
              .map((v) => resolve(v)?.type)
              .filter((t) => t && t !== "null"),
          ),
        ];
        type = types.length === 1 ? types[0] : null;
      }
      const supported =
        ["integer", "number", "boolean", "string", "array", "object"].includes(
          type,
        ) && !definition?.allOf;
      const d = {
        scope,
        key,
        type: supported ? type : "json",
        ...(nullable ? { nullable: true } : {}),
      };
      if (!supported) unresolved.push(key);
      const projected=require('./native-settings-validation.cjs').project(definition,resolve);if(Object.keys(projected.schema).length)d.validation=projected.schema;if(!projected.complete&&!unresolved.includes(key))unresolved.push(key);
      if (definition && supported && !variants) {
        if (Number.isFinite(definition.minimum)) d.min = definition.minimum;
        if (Number.isFinite(definition.maximum)) d.max = definition.maximum;
        if (
          Array.isArray(definition.enum) &&
          definition.enum.length <= 256 &&
          definition.enum.every(
            (v) =>
              v === null || ["string", "number", "boolean"].includes(typeof v),
          )
        )
          d.options = definition.enum.filter((v) => v !== null);
      }
      if (definition && Object.hasOwn(definition, "default"))
        d.documentedDefault = definition.default;
      add(d);
    }
  } else throw Error("Unsupported upstream settings format");
  if (!settings.length) throw Error("No settings could be imported");
  settings.sort((a, b) => {
    const x = a.scope + ":" + a.key,
      y = b.scope + ":" + b.key;
    return x < y ? -1 : x > y ? 1 : 0;
  });
  return validate({
    schema: "inferint.upstream-settings/1",
    runner,
    source,
    revision,
    sha256,
    format,
    pointer,
    scope,
    settings,
    unresolved: unresolved.sort(),
  });
}
module.exports = { importSettings, validate, hash };
