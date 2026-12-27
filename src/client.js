// src/client.js: the chat app inside a phone, without a screen. scripts/phone.js and the demos use it.
const { EventEmitter } = require("events");
const { randomUUID } = require("crypto");
const { io } = require("socket.io-client");

const REPLY_TIMEOUT_MS = 2000; // no reply after this long: send the message again

class Phone extends EventEmitter {
  constructor(user, { url = process.env.CHAT_URL || "http://localhost:3000", loseReplies = 0, dropAt = 0 } = {}) {
    super();
    this.outbox = [];             // messages the server hasn't confirmed yet
    this.seen = new Set();        // ids of messages this phone already has
    this.loseReplies = loseReplies; // fault switch: pretend this many replies got lost
    this.dropAt = dropAt;           // fault switch: lose the connection when message number dropAt arrives
    this.dropping = false;
    this.socket = io(url, { auth: { user }, autoConnect: false, reconnectionDelay: 500, reconnectionDelayMax: 2000 });

    this.socket.on("connect", () => { this.emit("online"); this.flush(); });
    this.socket.on("disconnect", () => this.emit("offline"));
    this.socket.on("connect_error", (err) => this.emit("problem", err.message));

    this.socket.on("message", (message) => {
      if (this.dropping) return;
      const isNew = !this.seen.has(message.id);
      this.seen.add(message.id);
      this.emit(isNew ? "message" : "repeat", message); // a repeat is not shown again
      if (--this.dropAt === 0) return this.dropConnection();
      this.socket.emit("ack", { id: message.id }); // "I have it": the server can take it out of the inbox
    });

    this.socket.on("receipt", (receipt) => {
      this.emit("receipt", receipt);
      this.socket.emit("ack", { id: receipt.id });
    });
  }

  connect() { this.socket.connect(); }
  disconnect() { this.socket.disconnect(); }

  // Fault switch: the message arrived, but the connection drops before the phone can confirm it.
  dropConnection() {
    this.dropping = true;
    setTimeout(() => { this.disconnect(); this.dropping = false; }, 100);
  }

  send(to, text) {
    this.outbox.push({ clientMsgId: randomUUID(), to, text }); // the id is made once, before the first try
    this.flush();
  }

  read(peer, upToSeq) { this.socket.emit("read", { peer, upToSeq }); }

  // Send the outbox one message at a time, and keep trying each one until the server replies.
  async flush() {
    if (this.flushing) return;
    this.flushing = true;
    while (this.outbox.length && this.socket.connected) {
      const message = this.outbox[0];
      try {
        const reply = await this.socket.timeout(REPLY_TIMEOUT_MS).emitWithAck("send", message);
        if (this.loseReplies > 0) {
          this.loseReplies--;
          await new Promise((resolve) => setTimeout(resolve, REPLY_TIMEOUT_MS));
          throw new Error("the reply got lost");
        }
        this.outbox.shift();
        this.emit("sent", { ...message, ...reply });
      } catch {
        this.emit("retry", message); // same message, same clientMsgId
      }
    }
    this.flushing = false;
  }
}

module.exports = { Phone };
