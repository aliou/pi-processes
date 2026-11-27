import { describe, expect, it } from "vitest";

import { formatClearDetails } from ".";

describe("formatClearDetails", () => {
  it("formats no-op clears", () => {
    expect(formatClearDetails({ action: "clear", cleared: 0 })).toBe(
      "No finished background processes to clear.",
    );
  });

  it("formats singular clears", () => {
    expect(formatClearDetails({ action: "clear", cleared: 1 })).toBe(
      "Cleared 1 finished background process.",
    );
  });

  it("formats plural clears", () => {
    expect(formatClearDetails({ action: "clear", cleared: 3 })).toBe(
      "Cleared 3 finished background processes.",
    );
  });
});
