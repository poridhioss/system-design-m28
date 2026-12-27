# system-design-m28: Lab 2 start

Starting point for **Module 28, Lab 2: 1-1 Messaging with Delivery Receipts**. MiniChat already sends messages,
keeps them in an inbox for offline phones, and shows the ticks. What's missing: spotting a message that was sent twice.

```bash
git clone -b lab-02-start --single-branch https://github.com/poridhioss/system-design-m28.git
```

## What's inside

```text
├── docker-compose.yml          # redis + chat server; "phone" is a chat app for your terminal
├── Dockerfile
├── src/
│   ├── store.js                # everything kept in Redis: messages, inboxes, numbers, read positions
│   ├── chat.js                 # the chat server (Socket.io): send, ack, read, and the inbox on connect
│   └── client.js               # the chat app inside a phone, without a screen
├── scripts/
│   ├── phone.js                # the phone in your terminal
│   ├── demo-offline.js         # a connection that drops in the middle of an inbox
│   ├── botec.js                # Lab 1: estimates
│   └── check-design.js         # Lab 1: checks the design doc
└── design/whatsapp-design.md   # Lab 1: the design
```

## Run it

```bash
docker compose up -d --build
docker compose run --rm phone alice bob     # terminal 1
docker compose run --rm phone bob alice     # terminal 2
```
