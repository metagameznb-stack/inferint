"use strict";
// Explicit offline import. This command never launches or connects to a server.
const fs = require("node:fs"),
  path = require("node:path");
const { importSettings } = require("../src/runner-settings-import.cjs");
function main(args) {
  const options = {};
  for (let i = 0; i < args.length; i += 2) {
    if (
      ![
        "--input",
        "--output",
        "--runner",
        "--source",
        "--revision",
        "--sha256",
        "--format",
        "--pointer",
        "--scope",
      ].includes(args[i]) ||
      !args[i + 1] ||
      Object.hasOwn(options, args[i].slice(2))
    )
      throw Error(
        "Use unique --input --output --runner --source --revision --sha256 --format [--pointer] [--scope] arguments",
      );
    options[args[i].slice(2)] = args[i + 1];
  }
  if (
    !options.input ||
    !options.output ||
    path.resolve(options.input) === path.resolve(options.output)
  )
    throw Error("Choose separate input and output files");
  const size = fs.statSync(options.input);
  if (!size.isFile() || size.size > 4 * 1024 ** 2)
    throw Error("Upstream input exceeds limits");
  const catalog = importSettings(fs.readFileSync(options.input), options);
  fs.writeFileSync(options.output, JSON.stringify(catalog, null, 2) + "\n", {
    flag: "wx",
  });
  process.stdout.write(
    JSON.stringify({
      runner: catalog.runner,
      settings: catalog.settings.length,
      unresolved: catalog.unresolved.length,
      output: options.output,
    }) + "\n",
  );
}
if (require.main === module) {
  try {
    main(process.argv.slice(2));
  } catch (e) {
    process.stderr.write(e.message + "\n");
    process.exitCode = 1;
  }
}
module.exports = { main };
