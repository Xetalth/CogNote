// Tüm çevrimdışı testleri sırayla, ayrı süreçlerde çalıştırır. API anahtarı ve ağ gerekmez.
import { spawnSync } from "node:child_process";
import { readdirSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const dir = dirname(fileURLToPath(import.meta.url));
const files = readdirSync(dir).filter((f) => f.endsWith(".test.ts")).sort();
let failed = 0;
for (const f of files) {
  process.stdout.write(`▶ ${f} ... `);
  const r = spawnSync("npx", ["--yes", "tsx", join(dir, f)], { shell: true, encoding: "utf8" });
  if (r.status === 0) {
    const last = (r.stdout || "").trim().split("\n").filter(Boolean).pop() ?? "";
    console.log("OK  " + last);
  } else {
    failed++;
    console.log("BAŞARISIZ");
    console.log((r.stdout || "") + (r.stderr || ""));
  }
}
console.log(failed ? `\n${failed}/${files.length} test dosyası başarısız` : `\nTüm testler geçti (${files.length} dosya)`);
process.exit(failed ? 1 : 0);
