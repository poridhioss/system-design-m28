# Design: MiniChat, a WhatsApp-like messaging service

**Author:** Poridhi reference design
**Date:** 2026-12-23

---

## R: Requirements

### Functional (what it must do)

> Ask yourself: what does a person do in a chat app? What do they see after sending?

- Send a message to one person, even if they're offline
- Send a message to a group of up to 1,024 members
- See whether a message was sent ✓, delivered ✓✓ or read (blue ✓✓)
- Get every missed message, in order, when coming back online
- Share photos and videos

### Non-functional (how well it must do it)

> Ask yourself: what would users complain about first? Lost messages? Duplicates? Wrong order? Delay?

- No message is ever lost once the sender sees ✓
- No message is shown twice, even when the network makes the app send it twice
- Messages appear in the order they were sent, within each chat
- A message to an online user arrives in under 1 second
- Only the sender and the receivers can read a message (end-to-end encryption)

### Out of scope

> Naming what you will **not** design keeps the document focused.

- Voice and video calls, status/stories, message search, payments

---

## E: Estimation

Output of `node scripts/botec.js` with the default assumptions:

```text
1. Messages
  messages sent per day                       20 B
  messages sent per second (average / peak)   231 K / 694 K
  deliveries per message sent (fan-out)       6.4
  deliveries per second (average / peak)      1.48 M / 4.44 M
  receipts per second (average / peak)        2.96 M / 8.89 M

2. Connections
  users connected at the busiest moment       125 M
  chat servers (50 K connections each)        2500

3. Text storage (x3 copies)
  per day, each message stored once           6 TB
  per day, if copied to every receiver        38.4 TB
  fast store, last 30 days (stored once)      180 TB

4. Media (x3 copies)
  per day, every file stored                  600 TB
  per day, each file stored once              420 TB
  stored per user per year (text + media)     311 MB
```

What the numbers tell us:

- Every message sent becomes 6.4 deliveries and twice as many receipts, so the delivery side does far more work than the sending side.
- 125 million open connections need about 2,500 chat servers, just to keep the connections open.
- Media is about 100 times bigger than text per day, so media decides the storage cost; storing each file once saves 30%.

---

## S: Storage

> Three kinds of data: messages (small, many, read in order), the inbox of each user (temporary), and media files (big).

### Message store: the `messages` table

| Column | Type | Why |
| --- | --- | --- |
| `conversation_id` | text, partition key | All messages of one chat are stored and read together |
| `seq` | number, sort key | The order within the chat; "everything after seq 41" is one fast read |
| `msg_id` | text | The id receipts and inboxes point to |
| `sender_id` | text | Who sent it: shown in the chat, and where receipts go back to |
| `body` | bytes (encrypted) | The message, which the server can't read |
| `client_msg_id` | text | The id the sender's phone made up; with `sender_id`, spots a message sent twice |
| `sent_at` | timestamp | Shown in the chat; moving old messages to the archive |

### Per-conversation or per-user?

> Store each message once under its conversation, or once in every member's own list? What does each choice cost for a group of 500?

Per conversation. A message is stored once, and opening a chat is one read of one partition. Storing per user would copy every group message to every member (38 TB per day instead of 6 TB in our estimate). Each user still has a small **inbox** of message ids waiting for them, which is emptied as soon as their phone confirms.

### Media layout

```text
media/<sha256 of the file>               the file, stored once, named by its content
```

A forwarded photo has the same content, so the same name: it's stored once, however many chats it's in. Messages only carry the media id and the key to decrypt it.

### Hot and cold

> Do all messages need the fast store forever?

The last 30 days stay in the fast message store (180 TB). Older messages move to cheap object storage with a small index, and are fetched only when someone scrolls far back. Phones also keep their own copy, so most old messages are never read from the server.

---

## H: High-level design

> The main parts and how they connect. The messaging core is filled in for you; add the **fan-out worker**, the **push notification gateway** and the **media service**. The architecture diagram at the top of the lab shows all of them.

| Part | What it does | Talks to |
| --- | --- | --- |
| Client app | Keeps one connection open, sends messages, confirms each message it receives | Chat server |
| Chat server | Holds thousands of open connections; stores messages, delivers them, passes receipts back | Message store, Inbox, Presence |
| Presence | Remembers which chat server each online user is connected to (`online:<user>`) | Chat servers |
| Message store | Every message, stored once, in order per conversation | Chat servers |
| Inbox (offline queue) | Per user: ids of messages and receipts not yet confirmed | Chat servers, Fan-out worker |
| Fan-out worker | Turns one group message into one inbox entry and one delivery per member, in the background | Inbox, Presence, Chat servers |
| Push notification gateway | Wakes an offline phone through Apple or Google ("new message") | Phones (APNs, FCM) |
| Media service | Gives the app a link to upload a photo straight to object storage, stored once by content | Object storage |

---

## A: APIs

### WebSocket events (over the open connection)

| Direction | Event | What it carries |
| --- | --- | --- |
| app → server | `send` | `{clientMsgId, to, text}`; the reply `{msgId, seq}` means **sent ✓** |
| server → app | `message` | `{msgId, conversation, seq, from, text}` |
| app → server | `ack` | `{msgId}`: "I have it", which makes it **delivered ✓✓** |
| app → server | `read` | `{conversation, upToSeq}`: everything up to this message is read |
| server → app | `receipt` | `{msgId, state: "delivered" or "read", by}`: shown as ✓✓ or blue ✓✓ |

### REST endpoints

| Endpoint | What it does |
| --- | --- |
| `GET /conversations/:id/messages?afterSeq=41` | Messages after a given one (scrolling back, catching up) |
| `POST /media` | Get a link to upload a photo; the message then carries only the media id |
| `POST /groups` | Create a group |
| `POST /groups/:id/members` | Add a member |

---

## D: Detailed Design

### Connection management

> Why does the app keep a connection open instead of asking every few seconds? How does the server holding Alice's message reach Bob, who is connected to another server? What happens when a chat server with 50,000 connections restarts?

Each app keeps one WebSocket open, so the server can push a message the moment it arrives, without millions of apps asking "anything new?" every few seconds. When Bob connects, his chat server writes `online:bob = chat-7` with a 60-second TTL, which a heartbeat every 30 seconds keeps alive. To deliver to Bob, a server looks up `online:bob` and publishes the message on `chat-7`'s Redis channel, so only that server gets it. If a chat server restarts, its 50,000 apps reconnect to other servers; each app waits a random 0–10 seconds first, so they don't all arrive in the same second.

### Delivery semantics

> At-least-once or exactly-once? What does the server do when the same `clientMsgId` arrives twice? How do sequence numbers keep order?

At-least-once, plus spotting repeats. The app keeps sending a message until the server replies, and the server keeps a message in the receiver's inbox until the receiver's app acks it, so nothing is lost but a message can arrive twice. Repeats are caught by ids: the server remembers each `clientMsgId` (`SET NX`), so a re-sent message gets back the same `msgId` instead of being stored again, and the receiving app ignores a `msgId` it already has. Together they behave like exactly-once for the user. Each conversation has its own counter (`INCR seq:<conversation>`), so every message gets the next number and the app shows messages in that order, even if they arrive in a different one.

### Offline delivery and reconnect

> Fill in the flow: Alice sends a message to Bob, who is offline. Go on until Alice sees **delivered ✓✓**.

| # | From | To | What happens |
| --- | --- | --- | --- |
| 1 | Alice's app | Chat server | Sends `{clientMsgId, to: bob, text}` |
| 2 | Chat server | Message store | Checks the `clientMsgId`, gives the message the next `seq`, stores it once; Alice sees **sent ✓** |
| 3 | Chat server | Bob's inbox | Adds the message id to `inbox:bob`; `online:bob` is missing, so Bob is offline |
| 4 | Chat server | Push notification gateway | "New message" notification to Bob's phone, without the text |
| 5 | Bob's app | Chat server | Bob opens the app and connects |
| 6 | Chat server | Bob's app | Sends everything in `inbox:bob`, oldest first, before anything new |
| 7 | Bob's app | Chat server | Acks each message; only then is its id removed from `inbox:bob` |
| 8 | Chat server | Alice's app | Sends the **delivered ✓✓** receipt; if Alice is offline, it waits in `inbox:alice` until she reconnects |

### Group fan-out

> Why a background worker? Store the message once or copy it to every member? Why limit group size?

A message to a 500-member group means 499 inbox entries and up to 499 pushes. Doing that inside the sender's request would make the sender wait, so the chat server stores the message once, replies **sent ✓**, and queues a fan-out job; a worker then adds the message id (not a copy) to each member's inbox and delivers it to the online ones. The cost grows with group size for every single message, and so do the receipts going back, so groups are capped (WhatsApp: 1,024 members) and the sender sees counts ("delivered to 312 of 499") instead of 499 separate receipts.

### End-to-end encryption

> If the server only sees scrambled text, what can it no longer do?

The apps encrypt each message with keys only the members have (the Signal Protocol), so the server stores and forwards scrambled bytes. It can still route, number, queue and dedup messages, because those use the ids and `seq`, not the text. But it can't read or search messages, can't show the text in a push notification (the phone decrypts it), can't restore a backup without the user's key, and in a group someone must share the group key with every member, and give a new key when someone leaves.

---

## E: Evaluation

### Bottlenecks

> Name at least one connection bottleneck and one fan-out bottleneck, and how the design handles each.

- **Connections:** 125 million open connections need ~2,500 chat servers, and each server's memory limits how many it can hold. Chat servers keep no messages themselves (everything is in the store and inboxes), so more servers can be added and any server can take over a user.
- **Fan-out:** a big group turns one message into hundreds of deliveries and twice as many receipts. A background worker does the fan-out with batched writes, messages are stored once with ids in the inboxes, receipts are counted, and group size is capped.

### Storage cost per user-year

> How much does one user cost per year, and what makes up most of it?

About 311 MB per user per year with 3 copies, almost all of it media; text is under 5 MB. Storing each media file once saves about 30%, and moving messages older than 30 days to cheap storage keeps the fast store small.

### Everyone reconnects at once

> A chat server with 50,000 connections restarts. What happens, and what helps?

50,000 apps reconnect at the same moment and each asks for its inbox, a sudden spike for the other servers and the store. Each app waits a random delay before reconnecting (spreading the spike over several seconds), and inboxes are sent in pages, oldest first.

### Measured on a real system

These rows are filled in with real measurements in Lab 4.

| Measure | Estimate (above) | Measured in Lab 4 |
| --- | --- | --- |
| Deliveries per group message at N = 500 | 499 | (measured in Lab 4) |
| Time to deliver one message to all 500 members | under 1 s (requirement) | (measured in Lab 4) |
| Messages per second one chat server handles | not estimated | (measured in Lab 4) |
| Redis memory per stored message | 100 B | (measured in Lab 4) |

---

## D: Distinctive Component

> What is the one part that makes this system different from an ordinary web app? Why is it hard?

The delivery guarantee behind the ticks. Phones go offline, connections drop and apps retry, yet every message must arrive exactly once, in order, and the sender must see honest ✓, ✓✓ and blue ✓✓. That takes an inbox that keeps each message until the receiver confirms it, ids that turn repeats into no-ops, and a sequence number per chat, all at millions of deliveries per second.
