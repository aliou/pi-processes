import { ConfigLoader } from "@aliou/pi-utils-settings";
import { vol } from "memfs";
import { describe, expect, it, vi } from "vitest";
import type { ProcessConfig } from "../types";
import {
  configVersionStampMigration,
  PROCESS_CONFIG_VERSION,
} from "./002-stamp-config-version";

vi.mock("@earendil-works/pi-coding-agent", async (importOriginal) => {
  const actual = await importOriginal<object>();
  return { ...actual, getAgentDir: () => "/fake/agent" };
});

describe("002 stamp config version", () => {
  it("stamps the current version when loading settings", async () => {
    const filePath = "/fake/agent/extensions/version-stamp.json";
    vol.mkdirSync("/fake/agent/extensions", { recursive: true });
    vol.writeFileSync(
      filePath,
      JSON.stringify({ output: { maxOutputLines: 200 } }),
    );
    const loader = new ConfigLoader<ProcessConfig, ProcessConfig>(
      "version-stamp",
      {},
      { scopes: ["global"], migrations: [configVersionStampMigration] },
    );

    await loader.load();

    expect(JSON.parse(String(vol.readFileSync(filePath)))).toEqual({
      output: { maxOutputLines: 200 },
      version: PROCESS_CONFIG_VERSION,
    });
  });
});
