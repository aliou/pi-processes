import { Terminal } from "@xterm/headless";
import { type IPty, spawn } from "node-pty";
import {
  createPiSandbox,
  repoRoot,
  type ScriptedResponse,
} from "../fixtures/pi";

export class PiTui {
  readonly sandbox: ReturnType<typeof createPiSandbox>;
  private readonly terminal: Terminal;
  private readonly pty: IPty;
  private exited = false;

  constructor(
    name: string,
    responses: ScriptedResponse[],
    initialPrompt?: string,
  ) {
    this.sandbox = createPiSandbox(name, repoRoot);
    this.sandbox.setResponses(responses);
    this.terminal = new Terminal({
      cols: 100,
      rows: 32,
      scrollback: 500,
      allowProposedApi: true,
    });
    const env = Object.fromEntries(
      Object.entries({ ...process.env, ...this.sandbox.env }).filter(
        (entry): entry is [string, string] => entry[1] !== undefined,
      ),
    );
    this.pty = spawn(
      process.execPath,
      [
        this.sandbox.cliPath,
        ...this.sandbox.extensionArgs,
        "--provider",
        "faux",
        "--model",
        "faux-1",
        "--no-session",
        "--no-mcp",
        "--no-skills",
        "--no-prompt-templates",
        "--no-themes",
        "--no-context-files",
        "--tools",
        "process",
        "--tui-mode",
        "fullscreen",
        ...(initialPrompt ? ["--", initialPrompt] : []),
      ],
      {
        name: "xterm-256color",
        cols: 100,
        rows: 32,
        cwd: this.sandbox.cwd,
        env,
      },
    );
    this.pty.onData((data) => this.terminal.write(data));
    this.pty.onExit(() => {
      this.exited = true;
    });
  }

  screen(): string {
    const buffer = this.terminal.buffer.active;
    return Array.from(
      { length: this.terminal.rows },
      (_, row) => buffer.getLine(row)?.translateToString(true).trimEnd() ?? "",
    ).join("\n");
  }

  input(data: string): void {
    this.pty.write(data);
  }

  async waitFor(
    condition: string | RegExp | ((screen: string) => boolean),
  ): Promise<void> {
    const deadline = Date.now() + 15_000;
    while (Date.now() < deadline) {
      const screen = this.screen();
      const matches =
        typeof condition === "function"
          ? condition(screen)
          : typeof condition === "string"
            ? screen.includes(condition)
            : condition.test(screen);
      if (matches) return;
      if (this.exited) break;
      await new Promise((resolve) => setTimeout(resolve, 25));
    }
    throw new Error(
      `Timed out waiting for ${String(condition)}\nCurrent screen:\n${this.screen()}`,
    );
  }

  async stop(): Promise<void> {
    if (!this.exited) {
      this.pty.kill("SIGTERM");
      const deadline = Date.now() + 5_000;
      while (!this.exited && Date.now() < deadline) {
        await new Promise((resolve) => setTimeout(resolve, 25));
      }
      if (!this.exited) this.pty.kill("SIGKILL");
    }
    this.terminal.dispose();
    this.sandbox.cleanup();
  }
}
