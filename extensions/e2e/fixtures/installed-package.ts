import {
  cpSync,
  mkdirSync,
  mkdtempSync,
  realpathSync,
  rmSync,
  symlinkSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import packageJson from "../../../package.json" with { type: "json" };
import { repoRoot } from "./pi";

export function installPackage() {
  const root = mkdtempSync(join(tmpdir(), "pi-processes-installed-"));
  for (const path of ["package.json", "src", "extensions"]) {
    cpSync(join(repoRoot, path), join(root, path), { recursive: true });
  }
  for (const name of Object.keys(packageJson.dependencies)) {
    const target = join(root, "node_modules", name);
    mkdirSync(dirname(target), { recursive: true });
    symlinkSync(realpathSync(join(repoRoot, "node_modules", name)), target);
  }
  return {
    root,
    remove: () => rmSync(root, { recursive: true, force: true }),
  };
}
