// scripts/demo-offline.js: eli's connection drops in the middle of his inbox. Is anything lost?
// Usage: node scripts/demo-offline.js
const { Phone } = require("../src/client");
const store = require("../src/store");

const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));
const showInbox = async (user) => {
  const ids = await store.inbox(user);
  console.log(`   inbox:${user} holds ${ids.length}: ${ids.join("  ") || "(empty)"}`);
};

async function main() {
  // Start clean, so the numbers are the same every time.
  await store.redis.del("inbox:dana", "inbox:eli", "seq:dana:eli", "read:dana:eli:eli");

  console.log("1. eli is offline. dana sends 5 messages.");
  const dana = new Phone("dana");
  dana.on("sent", (m) => console.log(`   dana: ✓ sent #${m.seq}`));
  dana.on("receipt", (r) => console.log(`   dana: ✓✓ ${r.state} #${r.seq}`));
  dana.connect();
  for (const text of ["one", "two", "three", "four", "five"]) dana.send("eli", text);
  await sleep(1000);
  await showInbox("eli");

  console.log("\n2. eli comes online, but the connection drops when #2 arrives, before his phone confirms it.");
  const eli = new Phone("eli", { dropAt: 2 });
  eli.on("message", (m) => console.log(`   eli gets #${m.seq}: ${m.text}`));
  eli.on("repeat", (m) => console.log(`   eli gets #${m.seq} again: already have it, not shown twice`));
  eli.connect();
  await sleep(1000);
  await showInbox("eli");

  console.log("\n3. eli comes online again.");
  eli.connect();
  await sleep(1000);
  await showInbox("eli");

  dana.disconnect();
  eli.disconnect();
  await store.redis.quit();
}

main();
