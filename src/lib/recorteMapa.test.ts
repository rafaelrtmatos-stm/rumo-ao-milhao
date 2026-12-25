import { recorteDosLotes } from "./recorteMapa";
const r = recorteDosLotes([{ xPercent: 44.2, yPercent: 8.9 }, { xPercent: 95.6, yPercent: "81.1" }, { xPercent: null, yPercent: "x" }]);
const ok = JSON.stringify(r) === '{"xMin":42.9,"xMax":96.9,"yMin":4.9,"yMax":85.1}' && recorteDosLotes([]) === null && recorteDosLotes(null) === null && recorteDosLotes([{ xPercent: 0.5, yPercent: 1 }, { xPercent: 99.5, yPercent: 99 }])!.xMin === 0;
console.log(ok ? "1/1" : "FAIL " + JSON.stringify(r)); if (!ok) process.exit(1);
