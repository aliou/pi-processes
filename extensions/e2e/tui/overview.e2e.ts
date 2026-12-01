import { expect, test } from "vitest";
import { PiTui } from "./harness";

test("controls a real process through the overview UI", async () => {
  const tui = new PiTui(
    "overview",
    [
      {
        toolCalls: [
          {
            name: "process",
            arguments: {
              action: "start",
              name: "ui-worker",
              command: "./wait-for-file.sh never",
            },
          },
        ],
      },
      { text: "ui process started" },
    ],
    "start the process",
  );
  try {
    tui.sandbox.addScript("wait-for-file.sh");
    await tui.waitFor("ui process started");
    tui.input("/ps\r");
    await tui.waitFor("Processes");
    expect(tui.screen()).toContain("ui-worker");
    expect(tui.screen()).toContain("running");
    tui.input("x");
    await tui.waitFor(/killed|exited/);
    tui.input("c");
    await tui.waitFor("No managed processes");
    tui.input("q");
  } finally {
    await tui.stop();
  }
});
