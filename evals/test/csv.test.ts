import { describe, expect, it } from "vitest";
import { detectDelimiter, parseCsv, toCsv } from "../src/csv.ts";

describe("parseCsv", () => {
  it("reads simple rows, with and without a final line break", () => {
    expect(parseCsv("a,b\n1,2\n")).toEqual([["a", "b"], ["1", "2"]]);
    expect(parseCsv("a,b\n1,2")).toEqual([["a", "b"], ["1", "2"]]);
  });
  it("reads quoted fields with commas, escaped quotes and line breaks", () => {
    expect(parseCsv('a,b\n"x, y","say ""hi"""\n"two\nlines",z\n')).toEqual([["a", "b"], ["x, y", 'say "hi"'], ["two\nlines", "z"]]);
  });
  it("accepts CRLF and bare CR line endings", () => {
    expect(parseCsv("a,b\r\n1,2\r\n")).toEqual([["a", "b"], ["1", "2"]]);
    expect(parseCsv("a,b\r1,2\r")).toEqual([["a", "b"], ["1", "2"]]);
  });
  it("skips empty lines but keeps empty cells", () => {
    expect(parseCsv("a,b\n\n1,\n,2\n\n")).toEqual([["a", "b"], ["1", ""], ["", "2"]]);
  });
  it("drops a byte order mark", () => {
    expect(parseCsv("\uFEFFa,b\n1,2")[0]).toEqual(["a", "b"]);
  });
  it("reads semicolon-separated files, as many spreadsheets export them", () => {
    expect(parseCsv("a;b\n1;2\n")).toEqual([["a", "b"], ["1", "2"]]);
    expect(parseCsv('a;b\n"x; y";2\n')).toEqual([["a", "b"], ["x; y", "2"]]);
  });
  it("reads tab-separated files", () => {
    expect(parseCsv("a\tb\n1\t2\n")).toEqual([["a", "b"], ["1", "2"]]);
  });
  it("keeps spaces inside fields", () => {
    expect(parseCsv("a,b\n  x  ,y\n")[1]).toEqual(["  x  ", "y"]);
  });
  it("throws on a quote that is never closed", () => {
    expect(() => parseCsv('a,b\n"oops,2\n')).toThrow(/never closed/);
  });
  it("returns no rows for empty input", () => {
    expect(parseCsv("")).toEqual([]);
    expect(parseCsv("\n\n")).toEqual([]);
  });
});

describe("detectDelimiter", () => {
  it("counts delimiters outside quotes in the first record only", () => {
    expect(detectDelimiter('a,b,c\n1;2;3;4\n')).toBe(",");
    expect(detectDelimiter('"a;b;c",d\n')).toBe(",");
    expect(detectDelimiter("a;b;c\n1,2\n")).toBe(";");
  });
  it("defaults to a comma", () => {
    expect(detectDelimiter("single\n")).toBe(",");
    expect(detectDelimiter("a,b;c\n")).toBe(",");
  });
});

describe("toCsv", () => {
  it("round-trips awkward fields", () => {
    const rows = [["a", "b"], ['say "hi"', "x,y"], ["two\nlines", " padded "], ["semi;colon", ""]];
    expect(parseCsv(toCsv(rows))).toEqual(rows);
  });
  it("leaves plain fields unquoted", () => {
    expect(toCsv([["a", "b"]])).toBe("a,b\n");
  });
});
