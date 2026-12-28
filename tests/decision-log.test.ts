import { buildDecisionLog, computeStats, decisionLogToCsv } from "../src/services/decisionLog.ts";
import assert from "node:assert";
const mk=(id:string,text:string,at:string,props:any[])=>({id,type:"text",text,createdAt:at,agent:{for:text,at,steps:[{kind:"observe",text:"x"}],proposals:props}}) as any;
const P=(i:string,decision:string,status:string,c:number)=>({id:i,tool:"etiket_ekle",tags:["a"],confidence:c,reason:"r, \"q\"",decision,status});
const notes=[mk("1","Merhaba dünya","2026-12-17T10:00:00",[P("a","auto","done",0.9),P("b","auto","undone",0.85)]),
 mk("2","İkinci not","2026-12-17T11:00:00",[P("c","approve","done",0.7),P("d","approve","rejected",0.6),P("e","skip","skipped",0.2)]),
 {id:"3",type:"text",text:"yok",createdAt:"x"} as any];
const e=buildDecisionLog(notes); assert.equal(e.length,5); assert.equal(e[0].noteId,"2");
const s=computeStats(e); assert.equal(s.total,5); assert.equal(s.undoRate,0.5); assert.equal(s.approveRate,0.5); assert.equal(s.byDecision.skip,1);
assert.equal(computeStats([]).undoRate,null);
const csv=decisionLogToCsv(e); assert.equal(csv.split("\n").length,6); assert(csv.includes('"r, ""q"""'));
console.log("log OK");
import { mergeJournal } from "../src/services/decisionLog.ts";
const j1=mergeJournal([],e); assert.equal(j1.length,5);
assert.equal(mergeJournal(j1,e),j1); // değişiklik yok -> aynı referans
const changed=e.map((x,i)=>i===0?{...x,status:"undone" as const}:x);
const j2=mergeJournal(j1,changed); assert.notEqual(j2,j1); assert.equal(j2.length,5);
const only=mergeJournal(j2,[]); assert.equal(only,j2); // notlar silinse de girdiler kalır
console.log("journal OK");
