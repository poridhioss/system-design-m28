# system-design-m28 — Lab 1 complete

Finished work for **Module 28, Lab 1: Full WhatsApp Design Doc**: a complete RESHADED design document
for MiniChat, a WhatsApp-like messaging service, plus the two scripts used in the lab.

Later labs start from their own `lab-0N-start` branches; this branch is the reference answer for Lab 1:

```bash
git clone -b lab-01-complete --single-branch https://github.com/poridhioss/system-design-m28.git
```

## What's inside

```text
├── design/
│   └── whatsapp-design.md  # reference design: all 8 RESHADED sections, 5 detailed-design areas, the offline flow
└── scripts/
    ├── botec.js            # back-of-the-envelope estimates from editable assumptions
    └── check-design.js     # PASS/FAIL check that the design doc is complete
```

## Run it

No Node.js needed on the machine, only Docker:

```bash
docker run --rm -v "$PWD":/app -w /app node:22-alpine node scripts/botec.js
docker run --rm -v "$PWD":/app -w /app node:22-alpine node scripts/check-design.js
```
