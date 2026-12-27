// src/chat.js: the chat server. It holds the open connections; everything it must remember is in Redis (store.js).
const http = require("http");
const { Server } = require("socket.io");
const store = require("./store");

const server = http.createServer((req, res) => res.end("MiniChat is running\n"));
const io = new Server(server);
const log = (text) => console.log(`[chat] ${text}`);

// No passwords in this lab: the phone just says who it is.
io.use((socket, next) => {
  const { user } = socket.handshake.auth;
  next(/^[a-z0-9]+$/.test(user || "") ? undefined : new Error("a user name needs small letters and digits only"));
});

const isOnline = (user) => io.sockets.adapter.rooms.has(user);

// Send one inbox entry to a user's phone. If the phone is offline, nothing happens: the id waits in the inbox.
async function push(user, id) {
  const { event, data } = await store.loadEntry(id);
  io.to(user).emit(event, data);
}

async function sendReceipt(to, id) {
  await store.addToInbox(to, id); // receipts wait for an offline phone too
  await push(to, id);
}

io.on("connection", async (socket) => {
  const { user } = socket.handshake.auth;

  // A phone sends a message.
  socket.on("send", async ({ clientMsgId, to, text }, reply) => {
    const { msgId, seq, repeat } = await store.saveMessage({ from: user, to, text, clientMsgId });
    reply({ msgId, seq }); // sent ✓: the message is stored, so it can't get lost any more
    if (repeat) return log(`${user} → ${to}  #${seq} ${msgId}: a repeat, not stored again`);
    log(`${user} → ${to}  #${seq} ${msgId}: stored${isOnline(to) ? "" : `, ${to} is offline (a push notification would go out here)`}`);
    await push(to, msgId);
  });

  // A phone confirms an inbox entry: "I have it".
  socket.on("ack", async ({ id }) => {
    if (!(await store.removeFromInbox(user, id))) return; // already confirmed before
    const { event, data } = await store.loadEntry(id);
    if (event === "message") { // delivered ✓✓
      await sendReceipt(data.from, store.receiptId("delivered", data.conversation, data.seq, user));
    }
  });

  // A phone opened the chat: everything up to this number is read.
  socket.on("read", async ({ peer, upToSeq }) => {
    const conversation = store.conversationOf(user, peer);
    if (await store.markRead(conversation, user, upToSeq)) { // read, blue ✓✓
      await sendReceipt(peer, store.receiptId("read", conversation, upToSeq, user));
    }
  });

  socket.on("disconnect", () => log(`${user} went offline`));

  // The phone just connected: send everything that waited for it, oldest first.
  socket.join(user); // a room named after the user, so push() can reach this phone
  const waiting = await store.inbox(user);
  log(`${user} is online, ${waiting.length} waiting in the inbox`);
  for (const id of waiting) {
    const { event, data } = await store.loadEntry(id);
    socket.emit(event, data);
  }
});

server.listen(3000, () => log("listening on port 3000"));
