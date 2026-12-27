// scripts/phone.js: a chat app in your terminal.
// Usage: node scripts/phone.js <you> <friend>     e.g. node scripts/phone.js alice bob
//   LOSE_REPLY=1  pretend the server's reply to your first message got lost
const readline = require("readline");
const { Phone } = require("../src/client");

const [me, friend] = process.argv.slice(2).map((name) => name.toLowerCase());
if (!me || !friend) {
  console.log("Usage: phone <you> <friend>     e.g. phone alice bob");
  process.exit(1);
}

const blue = (text) => `\x1b[34m${text}\x1b[0m`;
const rl = readline.createInterface({ input: process.stdin, output: process.stdout, prompt: `${me}> ` });
// Print a line above the prompt, and keep what you were typing.
function show(text) {
  readline.cursorTo(process.stdout, 0);
  readline.clearLine(process.stdout, 0);
  console.log(text);
  rl.prompt(true);
}

const phone = new Phone(me, { loseReplies: Number(process.env.LOSE_REPLY) || 0 });
const conversation = [me, friend].sort().join(":");
let lastSeq = 0; // the newest message from the friend
let problemShown = false;

phone.on("online", () => { problemShown = false; show("  (online)"); });
phone.on("offline", () => show("  (offline)"));
phone.on("problem", (reason) => {
  if (!problemShown) show(`  (can't connect: ${reason}, still trying)`);
  problemShown = true;
});
phone.on("retry", (m) => show(`  no reply from the server, sending "${m.text}" again`));
phone.on("sent", (m) => show(`  ✓  sent       #${m.seq}`));
phone.on("receipt", (r) => {
  if (r.conversation !== conversation) return;
  show(r.state === "read" ? blue(`  ✓✓ read       up to #${r.seq}`) : `  ✓✓ delivered  #${r.seq}`);
});
phone.on("message", (m) => {
  if (m.conversation !== conversation) return show(`  (a message from ${m.from})`);
  lastSeq = Math.max(lastSeq, m.seq);
  show(`${m.from}  #${m.seq}: ${m.text}`);
});

console.log(`${me}'s phone, chatting with ${friend}. Type a message and press Enter.`);
console.log("  /read  mark the chat as read      /quit  switch the phone off");

rl.on("line", (line) => {
  const text = line.trim();
  if (text === "/quit") return rl.close();
  if (text === "/read") {
    if (lastSeq) phone.read(friend, lastSeq);
    show(lastSeq ? `  (read up to #${lastSeq})` : "  (nothing new to read)");
  } else if (text) phone.send(friend, text);
  rl.prompt();
});
rl.on("close", () => {
  phone.removeAllListeners(); // the screen is gone, so stop printing to it
  phone.disconnect();
  process.exit(0);
});
phone.connect();
