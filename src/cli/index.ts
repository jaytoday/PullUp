#!/usr/bin/env node
import { fileURLToPath } from "node:url";
import { pullupCli } from "@pullup/cli";

export { pullupCli };

if (process.argv[1] && fileURLToPath(import.meta.url) === process.argv[1]) {
  pullupCli.run(process.argv.slice(2)).then((code) => {
    process.exitCode = code;
  });
}
