// src/store.js: everything MiniChat keeps in Redis, so the chat server itself remembers nothing.
//
//   seq:<conversation>          the last number given out in a conversation (1, 2, 3, ...)
//   msg:<msgId>                 one message, stored once
//   dedup:<user>:<clientMsgId>  the msgId this user's message already got, to spot a repeat
//   inbox:<user>                ids this user's phone has not confirmed yet, oldest first
//   read:<conversation>:<user>  how far this user has read
const Redis = require("ioredis");
const redis = new Redis(process.env.REDIS_URL || "redis://localhost:6379");

const INBOX_TTL_SECONDS = 30 * 24 * 3600; // an inbox nobody collects is removed after 30 days
const DEDUP_TTL_SECONDS = 24 * 3600;      // a phone gives up re-sending long before this

// alice → bob and bob → alice are the same conversation: "alice:bob"
const conversationOf = (a, b) => [a, b].sort().join(":");

// ---- Messages ---------------------------------------------------------------------------
async function saveMessage({ from, to, text, clientMsgId }) {
  const conversation = conversationOf(from, to);
  const dedupKey = `dedup:${from}:${clientMsgId}`;
  let msgId = `m${await redis.incr("next:msg")}`;

  // NX = only if the key doesn't exist yet. So the first try saves its msgId, and a repeat finds it.
  const isFirst = await redis.set(dedupKey, msgId, "EX", DEDUP_TTL_SECONDS, "NX");
  if (!isFirst) {
    msgId = await redis.get(dedupKey);
    const storedSeq = await redis.hget(`msg:${msgId}`, "seq");
    if (storedSeq) return { msgId, seq: Number(storedSeq), repeat: true };
    // No seq: the server stopped before it stored the first try. Store it now.
  }

  const seq = await redis.incr(`seq:${conversation}`);
  await redis.multi() // both or neither: a stored message is always in the inbox
    .hset(`msg:${msgId}`, { conversation, seq, from, to, text, clientMsgId, sentAt: Date.now() })
    .rpush(`inbox:${to}`, msgId)
    .expire(`inbox:${to}`, INBOX_TTL_SECONDS)
    .exec();
  return { msgId, seq, repeat: false };
}

// ---- Inbox ------------------------------------------------------------------------------
const inbox = (user) => redis.lrange(`inbox:${user}`, 0, -1);

async function addToInbox(user, id) {
  await redis.multi().rpush(`inbox:${user}`, id).expire(`inbox:${user}`, INBOX_TTL_SECONDS).exec();
}

// The phone has it: only now does the id leave the inbox. False if it was already gone.
async function removeFromInbox(user, id) {
  return (await redis.lrem(`inbox:${user}`, 1, id)) === 1;
}

// ---- Receipts ---------------------------------------------------------------------------
// A receipt is small enough to be its own id: "delivered|alice:bob|5|bob" = bob's phone has #5.
const receiptId = (state, conversation, seq, by) => [state, conversation, seq, by].join("|");

// Remember how far a user has read. False if they had already read that far.
async function markRead(conversation, user, seq) {
  const before = Number(await redis.get(`read:${conversation}:${user}`)) || 0;
  if (seq <= before) return false;
  await redis.set(`read:${conversation}:${user}`, seq);
  return true;
}

// Turn an inbox id back into what the phone needs: a message or a receipt.
async function loadEntry(id) {
  if (id.includes("|")) {
    const [state, conversation, seq, by] = id.split("|");
    return { event: "receipt", data: { id, state, conversation, seq: Number(seq), by } };
  }
  const { conversation, seq, from, text } = await redis.hgetall(`msg:${id}`);
  return { event: "message", data: { id, conversation, seq: Number(seq), from, text } };
}

module.exports = { redis, conversationOf, saveMessage, inbox, addToInbox, removeFromInbox, receiptId, markRead, loadEntry };
