/**
 * Minimal CSV reader and writer (RFC 4180 style: quoted fields, "" for a quote, line breaks inside quotes).
 * The reader also accepts semicolon- or tab-separated files, because spreadsheets in many locales
 * export CSV with semicolons. No dependencies.
 */

export type Delimiter = "," | ";" | "\t";

/** Picks the delimiter that occurs most often in the first record, outside quotes. Ties go to a comma. */
export function detectDelimiter(text: string): Delimiter {
  const counts: Record<Delimiter, number> = { ",": 0, ";": 0, "\t": 0 };
  let inQuotes = false;
  for (const ch of text) {
    if (ch === '"') inQuotes = !inQuotes;
    else if (!inQuotes) {
      if (ch === "\n") break;
      if (ch === "," || ch === ";" || ch === "\t") counts[ch]++;
    }
  }
  if (counts[";"] > counts[","] && counts[";"] >= counts["\t"]) return ";";
  if (counts["\t"] > counts[","] && counts["\t"] > counts[";"]) return "\t";
  return ",";
}

/** Parses CSV text into rows of fields. A byte order mark is dropped, and empty lines are skipped. */
export function parseCsv(input: string): string[][] {
  const text = input.replace(/^\uFEFF/, "");
  const delimiter = detectDelimiter(text);
  const rows: string[][] = [];
  let row: string[] = [];
  let field = "";
  let inQuotes = false;

  const endField = () => {
    row.push(field);
    field = "";
  };
  const endRow = () => {
    endField();
    if (!(row.length === 1 && row[0] === "")) rows.push(row);
    row = [];
  };

  for (let i = 0; i < text.length; i++) {
    const ch = text.charAt(i);
    if (inQuotes) {
      if (ch === '"') {
        if (text.charAt(i + 1) === '"') {
          field += '"';
          i++;
        } else inQuotes = false;
      } else field += ch;
    } else if (ch === '"' && field === "") {
      inQuotes = true;
    } else if (ch === delimiter) {
      endField();
    } else if (ch === "\n") {
      endRow();
    } else if (ch === "\r") {
      if (text.charAt(i + 1) === "\n") i++;
      endRow();
    } else field += ch;
  }
  if (inQuotes) throw new Error("CSV ends inside a quoted field (a quote mark was opened and never closed).");
  if (field !== "" || row.length > 0) endRow();
  return rows;
}

const needsQuotes = (s: string) => /[",;\t\r\n]/.test(s) || s !== s.trim();

/** Writes rows as comma-separated CSV with LF line endings. */
export function toCsv(rows: readonly (readonly string[])[]): string {
  return rows.map((r) => r.map((f) => (needsQuotes(f) ? `"${f.replace(/"/g, '""')}"` : f)).join(",")).join("\n") + "\n";
}
