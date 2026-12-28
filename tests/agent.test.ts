import assert from "node:assert/strict";
(globalThis as any).localStorage = { getItem: () => null, setItem() {}, removeItem() {} };
const { decide, verifyActions, ASSUMED_TIME_CAP } = await import("../src/services/agentService.ts");
const now = new Date(2026, 11, 17, 20, 0, 0);
const ctx = { now, noteText: "Yarın 14:00 toplantı", currentTags: ["iş"], existingReminders: [{ when: "2026-12-18T14:00:00" }] };

// policy
assert.equal(decide("etiket_ekle", 0.85), "auto");
assert.equal(decide("etiket_ekle", 0.7), "approve");
assert.equal(decide("etiket_ekle", 0.4), "skip");
assert.equal(decide("hatirlatici_olustur", 0.85), "approve"); // orta risk: 0.9 gerekir
assert.equal(decide("hatirlatici_olustur", 0.95), "auto");
assert.equal(decide("soru_sor", 0.1), "ask");

// etiket: mevcut etiket düşer, normalize edilir, en fazla 3
let r = verifyActions([{ tool: "etiket_ekle", tags: ["İş", "#Proje Fikri", "a", "b", "c"], confidence: 0.9 }], ctx);
assert.deepEqual(r.proposals[0].tags, ["proje-fikri", "a", "b"]);
assert.equal(r.proposals[0].decision, "auto");

// geçmiş tarih -> problem (yeniden planlama)
r = verifyActions([{ tool: "hatirlatici_olustur", title: "x", datetime: "2026-12-10T09:00", time_specified: true, confidence: 0.95 }], ctx);
assert.equal(r.proposals.length, 0); assert.equal(r.problems.length, 1);

// geçersiz biçim -> problem
r = verifyActions([{ tool: "hatirlatici_olustur", title: "x", datetime: "yarın", confidence: 0.95 }], ctx);
assert.equal(r.problems.length, 1);

// yinelenen alarm atlanır
r = verifyActions([{ tool: "hatirlatici_olustur", title: "Toplantı", datetime: "2026-12-18T14:00", time_specified: true, confidence: 0.95 }], ctx);
assert.equal(r.proposals.length, 0); assert.equal(r.problems.length, 0); assert.equal(r.notes.length, 1);

// saat tahmin edildi -> güven tavanı, asla otomatik değil
r = verifyActions([{ tool: "hatirlatici_olustur", title: "Dişçi", datetime: "2026-12-19T09:00", time_specified: false, confidence: 0.99 }], ctx);
assert.equal(r.proposals[0].confidence, ASSUMED_TIME_CAP);
assert.equal(r.proposals[0].decision, "approve");
assert.equal(r.proposals[0].assumedTime, true);

// saat yazılı + yüksek güven -> auto
r = verifyActions([{ tool: "hatirlatici_olustur", title: "Sunum", datetime: "2026-12-21T10:00", time_specified: true, confidence: 0.95 }], ctx);
assert.equal(r.proposals[0].decision, "auto");
assert.equal(r.proposals[0].when, "2026-12-21T10:00:00");

// göreli süre
r = verifyActions([{ tool: "hatirlatici_olustur", title: "Çay", relative_minutes: 10, time_specified: true, confidence: 0.95 }], ctx);
assert.equal(r.proposals[0].when, "2026-12-17T20:10:00");

// zaman yok + orta güven -> soru; düşük güven -> atla
r = verifyActions([{ tool: "hatirlatici_olustur", title: "Bir ara", datetime: null, confidence: 0.6 }], ctx);
assert.equal(r.proposals[0].tool, "soru_sor"); assert.equal(r.proposals[0].decision, "ask");
r = verifyActions([{ tool: "hatirlatici_olustur", title: "?", datetime: null, confidence: 0.1 }], ctx);
assert.equal(r.proposals.length, 0);

// bilinmeyen araç (örn. enjeksiyon: not_sil) yok sayılır
r = verifyActions([{ tool: "not_sil", confidence: 1 }, { tool: "rm -rf" }], ctx);
assert.equal(r.proposals.length, 0); assert.equal(r.notes.length, 2);
console.log("agent logic OK");
