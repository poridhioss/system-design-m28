// scripts/check-design.js: check that the design doc is complete. Prints PASS or FAIL for each check.
// Usage: node scripts/check-design.js [path]   (default: design/whatsapp-design.md)
const fs = require("fs");

const file = process.argv[2] || "design/whatsapp-design.md";
let doc;
try {
  doc = fs.readFileSync(file, "utf8");
} catch {
  console.log(`FAIL  cannot read ${file}`);
  process.exit(1);
}

const results = [];
function check(name, ok, detail) {
  results.push(ok);
  console.log(`${ok ? "PASS" : "FAIL"}  ${name}${detail ? `  (${detail})` : ""}`);
}

// The text under a heading that contains `words`, up to the next heading of the same level or higher.
function section(words, level = 2) {
  const lines = doc.split("\n");
  const isHeading = (l, max) => { const m = l.match(/^(#+)\s/); return m && m[1].length <= max; };
  const start = lines.findIndex((l) => isHeading(l, level) && l.toLowerCase().includes(words.toLowerCase()));
  if (start === -1) return "";
  const end = lines.findIndex((l, i) => i > start && isHeading(l, level));
  return lines.slice(start + 1, end === -1 ? undefined : end).join("\n");
}

// Text a student wrote: without the "> Ask yourself" hints, TODO lines and blank lines.
const ownText = (text) => text
  .split("\n")
  .filter((l) => l.trim() && !l.trim().startsWith(">") && !l.includes("TODO"))
  .join("\n");

const bullets = (text) => text.split("\n").filter((l) => /^\s*-\s+\S/.test(l) && !l.includes("TODO"));

// Table rows with content: not the header, not the |---| line, not a TODO row.
const tableRows = (text) => text.split("\n")
  .filter((l) => /^\s*\|/.test(l) && !/^\s*\|[\s|:-]+\|\s*$/.test(l) && !l.includes("TODO"))
  .slice(1);

// 1. All eight RESHADED sections
const sections = ["Requirements", "Estimation", "Storage", "High-level design", "APIs",
  "Detailed Design", "Evaluation", "Distinctive Component"];
const missing = sections.filter((s) => ownText(section(s)).trim() === "");
check("all 8 RESHADED sections are there and filled in", missing.length === 0,
  missing.length ? `missing or empty: ${missing.join(", ")}` : "");

// 2. Requirements
const functional = bullets(section("Functional", 3)).length;
const nonFunctional = bullets(section("Non-functional", 3)).length;
check("at least 3 functional and 3 non-functional requirements", functional >= 3 && nonFunctional >= 3,
  `found ${functional} functional, ${nonFunctional} non-functional`);

// 3. Estimation uses the calculator output
check("the estimation includes the botec.js output", /deliveries per message sent/.test(section("Estimation")));

// 4. The high-level design has a row for each of the three missing parts (the "Part" column)
const partNames = tableRows(section("High-level design")).map((row) => row.split("|")[1] || "").join("\n");
const parts = { "fan-out worker": /fan-?out/i, "push notification gateway": /push/i, "media service": /media/i };
const missingParts = Object.keys(parts).filter((p) => !parts[p].test(partNames));
check("the high-level design includes the fan-out worker, push notifications and media service",
  missingParts.length === 0, missingParts.length ? `missing: ${missingParts.join(", ")}` : "");

// 5. The five detailed-design areas
const areas = ["Connection management", "Delivery semantics", "Offline delivery", "Group fan-out",
  "End-to-end encryption"];
const emptyAreas = areas.filter((a) => ownText(section(a, 3)).trim().length < 40);
check("all 5 detailed-design areas are explained", emptyAreas.length === 0,
  emptyAreas.length ? `too short or empty: ${emptyAreas.join(", ")}` : "");

// 6. The delivery semantics decision: at-least-once, plus a way to spot repeats
const semantics = ownText(section("Delivery semantics", 3));
check("the delivery semantics say at-least-once and how repeats are spotted",
  /at-least-once/i.test(semantics) && /(clientMsgId|dedup|duplicate|repeat|idempot)/i.test(semantics));

// 7. The offline flow goes all the way to the receipt
const flow = tableRows(section("Offline delivery", 3));
const flowText = flow.join("\n");
const flowMissing = [["reconnect", /(reconnect|connects|opens the app|comes back)/i],
  ["push notification", /push/i], ["inbox", /inbox/i], ["delivered receipt", /(delivered|receipt)/i]]
  .filter(([, re]) => !re.test(flowText)).map(([name]) => name);
check("the offline flow has at least 6 steps, from sending to the delivered receipt",
  flow.length >= 6 && flowMissing.length === 0,
  `${flow.length} steps${flowMissing.length ? `, missing: ${flowMissing.join(", ")}` : ""}`);

// 8. Evaluation names a connection and a fan-out bottleneck
const bottlenecks = section("Bottlenecks", 3);
check("the evaluation names a connection and a fan-out bottleneck",
  /connection/i.test(bottlenecks) && /fan-?out/i.test(bottlenecks) && !bottlenecks.includes("TODO"));

// 9. Nothing left unfinished
const todos = (doc.match(/TODO/g) || []).length;
check("no TODO left", todos === 0, todos ? `${todos} left` : "");

const passed = results.filter(Boolean).length;
console.log(`\n${passed}/${results.length} checks passed`);
process.exit(passed === results.length ? 0 : 1);
