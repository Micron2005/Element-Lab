import { bytesOf, textOf } from "./air";

export interface Request { method: string; path: string; headers: Map<string, string>; body: string }
export interface Answer { code: number; type: string; headers: Map<string, string>; body: number[]; /** All of it has come. */ whole: boolean }
const END = [13, 10, 13, 10];
const headEnd = (bytes: number[]) => { for (let k = 0; k + 3 < bytes.length; k += 1) if (END.every((c, n) => bytes[k + n] === c)) return k + 4; return -1; };
const headersOf = (lines: string[]) => new Map(lines.flatMap((line) => { const at = line.indexOf(":"); return at > 0 ? [[line.slice(0, at).trim().toLowerCase(), line.slice(at + 1).trim()] as const] : []; }));

/** A request, once all of it is there. */
export function readRequest(bytes: number[]): Request | null {
  const from = headEnd(bytes);
  if (from < 0) return null;
  const [first, ...lines] = textOf(bytes.slice(0, from)).split("\r\n");
  const [method = "", path = "/"] = first.split(" ");
  const headers = headersOf(lines);
  const size = Number(headers.get("content-length") ?? 0);
  if (headers.get("transfer-encoding")?.toLowerCase() === "chunked") {
    const body = chunks(bytes.slice(from));
    return body.whole ? { method, path, headers, body: textOf(body.bytes) } : null;
  }
  return bytes.length - from >= size ? { method, path, headers, body: textOf(bytes.slice(from, from + size)) } : null;
}
function chunks(bytes: number[]): { bytes: number[]; whole: boolean } {
  const out: number[] = [];
  for (let at = 0; at < bytes.length;) {
    let line = at;
    while (line + 1 < bytes.length && !(bytes[line] === 13 && bytes[line + 1] === 10)) line += 1;
    const size = Number.parseInt(textOf(bytes.slice(at, line)), 16);
    if (Number.isNaN(size) || line + 2 + size > bytes.length) return { bytes: out, whole: false };
    if (size === 0) return { bytes: out, whole: true };
    for (let k = 0; k < size; k += 1) out.push(bytes[line + 2 + k]);
    at = line + 2 + size + 2;
  }
  return { bytes: out, whole: false };
}
/** What a browser makes of an answer. "raw" when it does not begin the way an answer must. */
export function readAnswer(bytes: number[], closed: boolean, only = false): Answer | "raw" | null {
  const start = textOf(bytes.slice(0, 5));
  if (bytes.length >= 5 && start !== "HTTP/") return "raw";
  // The empty line may be made of line feeds alone, and browsers put up with it.
  let from = headEnd(bytes);
  if (from < 0) for (let k = 0; k + 1 < bytes.length; k += 1) if (bytes[k] === 10 && bytes[k + 1] === 10) { from = k + 2; break; }
  if (from < 0) { if (closed && bytes.length) from = bytes.length; else return null; }
  const [first, ...lines] = textOf(bytes.slice(0, from)).split(/\r?\n/);
  const headers = headersOf(lines);
  const code = Number(/^HTTP\/\d(?:\.\d)?\s+(\d{3})/.exec(first)?.[1] ?? 0);
  if (!code) return "raw";
  const type = headers.get("content-type") ?? "";
  const rest = bytes.slice(from);
  const body = headers.get("transfer-encoding")?.toLowerCase() === "chunked" ? chunks(rest) : null;
  const size = headers.has("content-length") ? Number(headers.get("content-length")) : Infinity;
  const whole = only || code === 204 || code === 304 || (body ? body.whole : rest.length >= size) || closed;
  return { code, type, headers, body: body ? body.bytes : rest.slice(0, size), whole };
}
export const answerWith = (code: number, type: string, body: string) => { const bytes = bytesOf(body); return [...bytesOf(`HTTP/1.1 ${code} ${code === 200 ? "OK" : code === 404 ? "Not Found" : "Error"}\r\nContent-Type: ${type}\r\nContent-Length: ${bytes.length}\r\nConnection: close\r\n\r\n`), ...bytes]; };
