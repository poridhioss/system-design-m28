// scripts/botec.js: back-of-the-envelope estimates for a WhatsApp-like chat service.
// Change the assumptions below, run it again, and see which numbers move.
// Usage: node scripts/botec.js

// ---- Assumptions: round numbers, written down so others can question them ----------
const A = {
  dailyActiveUsers: 500_000_000,  // people who open the app at least once per day
  messagesPerUserPerDay: 40,      // messages each of them sends
  groupShare: 0.3,                // share of messages sent to a group (the rest are 1-1)
  avgGroupSize: 20,               // members in an average group, the sender included
  peakFactor: 3,                  // busiest hour compared to the daily average

  connectedShare: 0.25,           // share of daily users connected at the busiest moment
  connectionsPerServer: 50_000,   // open connections one chat server can hold

  messageBytes: 100,              // one stored text message: text + ids + time
  hotDays: 30,                    // days kept in the fast message store
  mediaShare: 0.05,               // share of messages that carry a photo or video
  mediaBytes: 200_000,            // average media file (a compressed photo)
  repeatedMediaShare: 0.3,        // media that is a file already stored (forwarded memes)
  copies: 3,                      // everything is stored 3 times, for durability
};

// ---- Helpers: turn big numbers into readable ones ------------------------------------
const SECONDS_PER_DAY = 86_400;
const round = (n) => (n >= 100 ? Math.round(n) : Number(n.toPrecision(3)));
function count(n) {
  for (const [size, unit] of [[1e9, "B"], [1e6, "M"], [1e3, "K"]]) if (n >= size) return `${round(n / size)} ${unit}`;
  return `${round(n)}`;
}
function bytes(n) {
  for (const [size, unit] of [[1e15, "PB"], [1e12, "TB"], [1e9, "GB"], [1e6, "MB"], [1e3, "KB"]]) {
    if (n >= size) return `${round(n / size)} ${unit}`;
  }
  return `${round(n)} B`;
}

// ---- 1. Messages: how many sends, and how many deliveries? -----------------------------
const sentPerDay = A.dailyActiveUsers * A.messagesPerUserPerDay;
const sentPerSecond = sentPerDay / SECONDS_PER_DAY;
// A 1-1 message is delivered once; a group message once per member except the sender.
const deliveriesPerMessage = (1 - A.groupShare) * 1 + A.groupShare * (A.avgGroupSize - 1);
const deliveriesPerSecond = sentPerSecond * deliveriesPerMessage;
const receiptsPerSecond = deliveriesPerSecond * 2; // every delivery sends back "delivered" and later "read"

// ---- 2. Connections: how many chat servers? -------------------------------------------
const connectedAtPeak = A.dailyActiveUsers * A.connectedShare;
const chatServers = Math.ceil(connectedAtPeak / A.connectionsPerServer);

// ---- 3. Text storage: store each message once, or once per receiver? -----------------
const textPerDay = sentPerDay * A.messageBytes * A.copies;
const textPerDayIfCopied = sentPerDay * deliveriesPerMessage * A.messageBytes * A.copies;

// ---- 4. Media: photos and videos, each file stored once by its content ---------------
const mediaPerDay = sentPerDay * A.mediaShare * A.mediaBytes * A.copies;
const mediaPerDayStoredOnce = mediaPerDay * (1 - A.repeatedMediaShare);
const perUserPerYear = (A.messagesPerUserPerDay * A.messageBytes
  + A.messagesPerUserPerDay * A.mediaShare * A.mediaBytes * (1 - A.repeatedMediaShare)) * 365 * A.copies;

// ---- Print -----------------------------------------------------------------------------
const line = (label, value) => console.log(`  ${label.padEnd(44)}${value}`);
const peak = (n) => `${count(n)} / ${count(n * A.peakFactor)}`;

console.log("\n1. Messages");
line("messages sent per day", count(sentPerDay));
line("messages sent per second (average / peak)", peak(sentPerSecond));
line("deliveries per message sent (fan-out)", `${round(deliveriesPerMessage)}`);
line("deliveries per second (average / peak)", peak(deliveriesPerSecond));
line("receipts per second (average / peak)", peak(receiptsPerSecond));

console.log("\n2. Connections");
line("users connected at the busiest moment", count(connectedAtPeak));
line(`chat servers (${count(A.connectionsPerServer)} connections each)`, `${chatServers}`);

console.log(`\n3. Text storage (x${A.copies} copies)`);
line("per day, each message stored once", bytes(textPerDay));
line("per day, if copied to every receiver", bytes(textPerDayIfCopied));
line(`fast store, last ${A.hotDays} days (stored once)`, bytes(textPerDay * A.hotDays));

console.log(`\n4. Media (x${A.copies} copies)`);
line("per day, every file stored", bytes(mediaPerDay));
line("per day, each file stored once", bytes(mediaPerDayStoredOnce));
line("stored per user per year (text + media)", bytes(perUserPerYear));
console.log("");
