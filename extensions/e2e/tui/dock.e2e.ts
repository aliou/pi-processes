import { expect, test } from "vitest";
import { PiTui } from "./harness";

test("shows real process output in the dock UI", async () => {
  const tui = new PiTui(
    "dock",
    [
      {
        toolCalls: [
          {
            name: "process",
            arguments: {
              action: "start",
              name: "dock-worker",
              command: "./continuous-output.sh",
            },
          },
        ],
      },
      { text: "dock process started" },
    ],
    "start the process",
  );
  try {
    tui.sandbox.addScript("continuous-output.sh");
    await tui.waitFor("dock process started");
    tui.input("/ps:dock expand\r");
    await tui.waitFor("ping 0");
    expect(tui.screen()).toContain("dock-worker");
    tui.input("/ps:dock collapse\r");
    await tui.waitFor(
      (screen) => screen.includes("dock-worker") && !screen.includes("ping 0"),
    );
    tui.input("/ps:dock close\r");
    await tui.waitFor(
      (screen) =>
        !screen.split("\n").slice(-8).join("\n").includes("dock-worker"),
    );
  } finally {
    await tui.stop();
  }
});

test("explains why the dock stays closed when every process has finished", async () => {
  const tui = new PiTui(
    "dock-finished",
    [
      {
        toolCalls: [
          {
            name: "process",
            arguments: {
              action: "start",
              name: "dock-worker",
              command: "sleep 0.5",
            },
          },
        ],
      },
      { waitForProcessEnd: true, text: "dock process ended" },
    ],
    "start the process",
  );
  try {
    await tui.waitFor("dock process ended");
    tui.input("/ps:dock expand\r");
    await tui.waitFor("No running processes to show in the dock.");
  } finally {
    await tui.stop();
  }
});
