import assert from "node:assert/strict";
(globalThis as any).localStorage = { getItem: () => null, setItem() {}, removeItem() {} };
const { guessKindByRules, classifyNote } = await import("../src/services/agentService.ts");
const k = (t: string) => guessKindByRules(t);
assert.equal(k("Fotosentez nedir?"), "question");
assert.equal(k("Neden gökyüzü mavi"), "question");
assert.equal(k("Nasıl yapılır bu iş"), "question");
assert.equal(k("Kaç gram protein lazım"), "question");
assert.equal(k("Yarın saat 14:00'te toplantı"), "reminder");
assert.equal(k("Cuma günü rapor teslimi"), "reminder");
assert.equal(k("10 dakika sonra çayı al"), "reminder");
assert.equal(k("Bugün hava güzeldi"), "reminder"); // kural yedeği basit: yapay zeka olmadan "bugün" zaman ipucu sayılır
assert.equal(k("Alışveriş listesi: süt, ekmek"), "text");
assert.equal(k("neyse işte"), "text");
assert.equal(k("asdasdasd"), "text");
// anahtar yokken classifyNote kurallara düşer ve hata fırlatmaz
// anahtar yokken tahmin edilmez, kullanıcıya sorulur; kural yalnızca öneri olur
const r = await classifyNote("Proje fikri: not uygulaması");
assert.equal(r.type, null); assert.equal((r as any).reason, "no-key"); assert.equal((r as any).hint, undefined);
const r2 = await classifyNote("Fotosentez nedir?");
assert.equal(r2.type, null); assert.equal((r2 as any).hint, "question");
const r3 = await classifyNote("   ");
assert.equal(r3.type, "text");
console.log("kind OK");
