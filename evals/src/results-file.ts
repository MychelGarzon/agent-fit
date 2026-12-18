/** Heading of the section rescore.ts writes. run.ts must keep it when it rewrites RESULTS.md. */
export const CHANGED_MARKER = "## Changed after seeing results";

/** New report text, followed by the "Changed after seeing results" section from the previous file, if any. */
export function withKeptSection(newReport: string, previous: string): string {
  const kept = previous.includes(CHANGED_MARKER) ? `\n\n${previous.slice(previous.indexOf(CHANGED_MARKER)).trimEnd()}\n` : "\n";
  const base = newReport.includes(CHANGED_MARKER) ? newReport.slice(0, newReport.indexOf(CHANGED_MARKER)) : newReport;
  return base.trimEnd() + kept;
}

/** Heading of the rerun section written by rerun-section.ts. It sits after the "Changed after..." section. */
export const RERUN_MARKER = "## Test b rerun with risk-field instruction";
