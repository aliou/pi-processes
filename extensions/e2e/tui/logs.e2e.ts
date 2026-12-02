import { test } from "vitest";
import { PiTui } from "./harness";

test("reads and searches real process output through the logs UI", async () => {
  const tui = new PiTui(
    "logs",
    [
      {
        toolCalls: [
          {
            name: "process",
            arguments: {
              action: "start",
              name: "log-worker",
              command: "./combo-output.sh",
            },
          },
        ],
      },
      { text: "log process started" },
    ],
    "start the process",
  );
  try {
    tui.sandbox.addScript("combo-output.sh");
    await tui.waitFor("log process started");
    tui.input("/ps:logs\r");
    await tui.waitFor(
      (screen) =>
        screen.includes("stdout: message 0") &&
        screen.includes("stderr: warning 0"),
    );
    tui.input("ss");
    await tui.waitFor(
      (screen) =>
        screen.includes("stderr: warning 0") &&
        !screen.includes("stdout: message 0"),
    );
    tui.input("/warning 0\r");
    await tui.waitFor("warning 0");
    tui.input("q");
  } finally {
    await tui.stop();
  }
});
