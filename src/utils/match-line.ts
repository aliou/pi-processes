/**
 * Shared line-matching logic used by both the notification log-matchers
 * and the output tool action. Pi-agnostic — no Pi imports.
 */

export const LINE_MATCH_MODES = ["literal", "regex"] as const;

export type LineMatchMode = (typeof LINE_MATCH_MODES)[number];

/**
 * Compile a pattern + mode into a line-matching predicate.
 *
 * - literal: substring match (case-sensitive).
 * - regex:   RegExp test (throws on invalid pattern).
 */
export function compileLineMatcher(
  pattern: string,
  mode: LineMatchMode,
): (line: string) => boolean {
  // Guard against the match-all footgun for an empty pattern. An empty
  // literal would match every line via String#includes(""), and an empty
  // regex matches at every position. Callers should treat "" as "no filter",
  // but defend here too so the shared primitive can never become a match-all.
  if (pattern.length === 0) {
    return () => false;
  }

  if (mode === "literal") {
    return (line) => line.includes(pattern);
  }

  const regex = compileRegex(pattern);
  return (line) => regex.test(line);
}

const LEADING_INLINE_FLAGS = /^\(\?([a-zA-Z]+)\)/;

export function compileRegex(pattern: string): RegExp {
  const inlineFlags = LEADING_INLINE_FLAGS.exec(pattern);
  if (!inlineFlags) return new RegExp(pattern);

  const [group, flags] = inlineFlags;
  const unsupported = flags.replace(/[ims]/g, "");
  if (unsupported) {
    throw new Error(
      `unsupported inline flag: ${unsupported} (supported: i, m, s)`,
    );
  }

  const source = pattern.slice(group.length);
  if (source.trim().length === 0) {
    throw new Error("inline flags need a pattern after them");
  }
  return new RegExp(source, flags);
}
