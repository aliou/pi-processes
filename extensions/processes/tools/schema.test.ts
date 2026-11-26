import { compile } from "@earendil-works/pi-schema";

const checkProcessesParams = compile(ProcessesParams);

import { describe, expect, it } from "vitest";

import { buildOutputStructuredContent } from "./output";
import {
  type OutputDetails,
  ProcessesParams,
  ProcessToolOutputDeclaration,
  ProcessToolOutputSchema,
} from "./schema";

function propertyPaths(schema: unknown, path = ""): string[] {
  if (Array.isArray(schema)) {
    return schema.flatMap((item, index) =>
      propertyPaths(item, `${path}[${index}]`),
    );
  }
  if (typeof schema !== "object" || schema === null) return [];
  return Object.entries(schema).flatMap(([keyword, value]) => {
    if (keyword !== "properties") return propertyPaths(value, path);
    return Object.entries(value).flatMap(([name, child]) => [
      `${path}.${name}`,
      ...propertyPaths(child, `${path}.${name}`),
    ]);
  });
}

describe("ProcessToolOutputSchema", () => {
  it("discriminates every process action exactly once", () => {
    const members = (
      ProcessToolOutputSchema as {
        anyOf: Array<{
          properties: { action: { const?: string; enum?: string[] } };
        }>;
      }
    ).anyOf.map(
      (member) =>
        member.properties.action.const ?? member.properties.action.enum?.[0],
    );

    expect([...members].sort()).toEqual(
      ["start", "list", "stop", "output", "write", "update", "clear"].sort(),
    );
  });
});

describe("ProcessesParams", () => {
  const update = (items: unknown[]) => ({
    action: "update",
    id: "proc_ab12",
    watches: { mode: "remove", items },
  });

  it("keeps update watch fields optional and validated", () => {
    expect(checkProcessesParams.check(update([{ index: 0 }]))).toBe(true);
    expect(
      checkProcessesParams.check(
        update([{ pattern: "FATAL", mode: "literal", on: "turn" }]),
      ),
    ).toBe(true);
    expect(checkProcessesParams.check(update([{ mode: "glob" }]))).toBe(false);
    expect(checkProcessesParams.check(update([{ on: "later" }]))).toBe(false);
  });

  it("describes update watch fields once, under notify.logMatches", () => {
    const fields = JSON.parse(JSON.stringify(ProcessesParams)).properties
      .watches.properties.items.items.properties;

    for (const name of ["mode", "stream", "repeat", "on"]) {
      expect(fields[name]).not.toHaveProperty("description");
    }
  });
});

describe("ProcessToolOutputDeclaration", () => {
  it("omits descriptions, length limits, and integer constraints", () => {
    const declaration = JSON.stringify(ProcessToolOutputDeclaration);

    expect(declaration).not.toMatch(/"description":"/);
    expect(declaration).not.toMatch(/"maxItems"|"maxLength"|"integer"/);
  });

  it("keeps every field of the output schema", () => {
    const fields = propertyPaths(ProcessToolOutputDeclaration);

    expect(fields).toEqual(propertyPaths(ProcessToolOutputSchema));
    expect(
      fields.some((field) => field.endsWith(".signal[0].description")),
    ).toBe(true);
  });
});

describe("buildOutputStructuredContent", () => {
  it("attaches the raw filtered selection lines to the output details", () => {
    const details: OutputDetails = {
      action: "output",
      id: "proc_ab12",
      processName: "dev-server",
      processStatus: "running",
      stream: "both",
      tailLines: 100,
      pattern: "ready",
      mode: "literal",
      stdoutFile: "/tmp/proc_ab12/stdout.log",
      stderrFile: "/tmp/proc_ab12/stderr.log",
    };
    const selection = {
      stdout: ["ready in \u001b[32m112ms\u001b[0m"],
      stderr: [],
    };

    expect(buildOutputStructuredContent(details, selection)).toEqual({
      ...details,
      stdout: selection.stdout,
      stderr: selection.stderr,
    });
  });

  it("passes preview truncation metadata through without trimming the line arrays", () => {
    const details: OutputDetails = {
      action: "output",
      id: "proc_ab12",
      processName: "dev-server",
      processStatus: "running",
      stream: "both",
      tailLines: 2000,
      pattern: null,
      mode: "literal",
      stdoutFile: "/tmp/proc_ab12/stdout.log",
      stderrFile: "/tmp/proc_ab12/stderr.log",
      truncation: {
        truncated: true,
        truncatedBy: "bytes",
        totalLines: 3000,
        totalBytes: 80_000,
        outputLines: 2000,
        outputBytes: 50_000,
        lastLinePartial: false,
        firstLineExceedsLimit: false,
        maxLines: 2000,
        maxBytes: 50_000,
      },
    };
    const selection = {
      stdout: Array.from({ length: 2000 }, (_, i) => `line ${i}`),
      stderr: [],
    };

    const output = buildOutputStructuredContent(details, selection);

    expect(output.stdout).toHaveLength(2000);
    expect(output.truncation).toEqual(details.truncation);
  });
});
