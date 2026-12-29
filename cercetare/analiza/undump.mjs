import { readFileSync } from "node:fs"; import { gunzipSync } from "node:zlib";
/** Reface datele tiparite in jurnal. */
export function undump(file, name) {
  const parts = []; let n = 0;
  for (const line of readFileSync(file, "utf8").split("\n")) { const m = line.match(/@@(\S+) (\d+)\/(\d+) (\S+)/); if (m && m[1] === name) { parts[+m[2]] = m[4]; n = +m[3]; } }
  if (parts.filter(Boolean).length !== n) throw new Error(`lipsesc randuri din ${name}: ${parts.filter(Boolean).length}/${n}`);
  return JSON.parse(gunzipSync(Buffer.from(parts.join(""), "base64"), { maxOutputLength: 2 ** 31 }).toString());
}
