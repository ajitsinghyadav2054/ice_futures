# ICE Exchange Notices — Teams Alert System: Implementation Plan

## 📋 Overview

This system monitors the **ICE Futures U.S. Notices** page (`https://www.theice.com/futures-us/notices`) for new notices and sends real-time alerts to **Microsoft Teams** via a Power Automate webhook. Previously seen notices are persisted in **MongoDB** to avoid duplicate alerts.

---

## 🏗️ Architecture

```
┌─────────────────────────────┐
│         Scheduler           │  ← Runs every N minutes (node-cron)
└────────────┬────────────────┘
             │
             ▼
┌─────────────────────────────┐
│     Web Scraper             │  ← Puppeteer (headless Chrome)
│  theice.com/futures-us/     │    - Renders JS-heavy SPA
│  notices                    │    - Extracts notice list items
└────────────┬────────────────┘
             │ raw notices
             ▼
┌─────────────────────────────┐
│    Deduplication Layer      │  ← MongoDB Collection: ice_notices
│  (MongoDB ice_notices_db)   │    - Checks if notice ID already seen
└────────────┬────────────────┘
             │ only NEW notices
             ▼
┌─────────────────────────────┐
│   Teams Notifier            │  ← HTTP POST to Power Automate Webhook
│  (Adaptive Card payload)    │    - Sends title, date, category, link
└─────────────────────────────┘
```

---

## 🗂️ Project Structure

```
ice/
├── implementation.md          ← This file
├── .env                       ← Environment variables (secrets)
├── package.json               ← Node.js project manifest
├── scraper/
│   ├── index.js               ← Main entry point (scheduler + orchestrator)
│   ├── scraper.js             ← Puppeteer scraping logic
│   ├── db.js                  ← MongoDB connection & notice persistence
│   └── notifier.js            ← Teams webhook notification sender
└── logs/
    └── scraper.log            ← Runtime logs (auto-created)
```

---

## 🔧 Tech Stack

| Component        | Technology            | Reason                                              |
|------------------|-----------------------|-----------------------------------------------------|
| Runtime          | Node.js               | Already in use in your project                      |
| Scraping         | Puppeteer             | ICE site is a JS-rendered SPA, needs real browser   |
| Scheduling       | node-cron             | Lightweight cron scheduler for Node.js              |
| Database         | MongoDB (Mongoose)    | Persist seen notices to prevent duplicate alerts    |
| HTTP Requests    | Axios                 | Send webhook POST to Teams Power Automate           |
| Logging          | Winston               | Structured logging to console + file                |
| Config           | dotenv                | Manage secrets via .env file                        |

---

## 📦 Dependencies

```json
{
  "dependencies": {
    "puppeteer": "^21.x",
    "mongoose": "^8.x",
    "node-cron": "^3.x",
    "axios": "^1.x",
    "dotenv": "^16.x",
    "winston": "^3.x"
  }
}
```

---

## 🔑 Environment Variables (`.env`)

```env
# MongoDB — dedicated DB for ICE notices
MONGODB_URI=mongodb+srv://ajitsinghyadav2054_db_user:dx19KFNi1xYy5Yfp@cluster0.oaa3lwn.mongodb.net/ice_notices_db?appName=Cluster0

# ICE Exchange Notices page to monitor
ICE_NOTICES_URL=https://www.theice.com/futures-us/notices

# Active Teams Webhook (NANDHALAL S CHAT)
TEAMS_WEBHOOK_URL=https://default0753c1a42be64a86876332ae847e11.86.environment.api.powerplatform.com:443/powerautomate/automations/direct/workflows/f4c4cb9cef9346169d049fb49bded967/triggers/manual/paths/invoke?api-version=1&sp=%2Ftriggers%2Fmanual%2Frun&sv=1.0&sig=YJfElEyEou-ku0N6BBSmdEcdpccIjN8wS4JRhI0Gz_g

# How often to check (cron expression — every 2 minutes)
CRON_SCHEDULE=*/2 * * * *

# Headless mode for Puppeteer (set to "false" to see browser for debugging)
PUPPETEER_HEADLESS=true
```

> **Note:** `ice_notices_db` is a **new, separate database** on the same MongoDB cluster — completely isolated from your existing `twitter_db`.

---

## 🗄️ MongoDB Schema

**Database:** `ice_notices_db`  
**Collection:** `notices`

```js
// Mongoose Schema
{
  noticeId:    String,   // Unique ID derived from title + date (hashed/slugified)
  title:       String,   // Full notice title
  date:        String,   // Publication date as string (e.g. "Feb 24, 2026")
  category:    String,   // e.g. "Margin", "Position Limits", "Regulatory"
  url:         String,   // Direct link to notice PDF/detail page
  rawText:     String,   // Full raw text for reference
  seenAt:      Date,     // Timestamp when first scraped
  alertSent:   Boolean,  // Whether Teams alert was successfully sent
}
```

---

## 🕷️ Scraping Strategy

### Why Puppeteer?
The ICE notices page is a **React Single Page Application (SPA)**. Standard HTTP fetching (Axios/fetch) only retrieves the HTML shell — actual notice data is loaded dynamically via JavaScript. Puppeteer **launches a real Chromium browser**, waits for the JS to execute, and then reads the fully-rendered DOM.

### Scraping Steps
1. Launch Puppeteer in headless mode
2. Navigate to `https://www.theice.com/futures-us/notices`
3. Wait for the notice list container to appear (`waitForSelector`)
4. Extract all notice elements: title, date, category, and URL
5. Generate a deterministic `noticeId` from title + date (to detect duplicates)
6. Close browser and return the list

### Page Structure (to be confirmed by inspection)
The target elements are likely:
```
.notices-list > .notice-item
  .notice-title  → title text
  .notice-date   → date string  
  .notice-category → section type
  <a href="..."> → PDF/detail link
```
> **Note:** Exact selectors will be verified during development by inspecting the live page.

---

## 📣 Teams Notification Format

Each new notice will be sent as an **Adaptive Card** styled message via the Power Automate webhook:

```
🔔 New ICE Exchange Notice

📌 [Notice Title Here]
📅 Date: Feb 24, 2026
🏷️ Category: Margin Notices
🔗 [View Notice →](https://direct-link-to-pdf)

Detected at: 2026-02-25 14:30:00 UTC
```

The webhook accepts a JSON body in this format:
```json
{
  "title": "New ICE Exchange Notice",
  "text": "📌 **Title**: ...\n📅 **Date**: ...\n🏷️ **Category**: ...\n🔗 [View Notice](url)"
}
```

---

## 🔄 Execution Flow

```
Every CRON_SCHEDULE interval:
│
├─ 1. Launch Puppeteer → scrape all current notices
│
├─ 2. For each scraped notice:
│     ├─ Generate noticeId
│     └─ Query MongoDB: does this noticeId exist?
│           ├─ YES → skip (already alerted)
│           └─ NO  → it's new!
│                 ├─ Send Teams webhook notification
│                 ├─ Save notice to MongoDB (alertSent: true)
│                 └─ Log success
│
└─ 3. Close Puppeteer & wait for next cron tick
```

---

## 🚀 Implementation Steps

### Step 1 — Setup Project
```bash
cd c:\Users\Ajit.yadav\Desktop\ice
npm init -y
npm install puppeteer mongoose node-cron axios dotenv winston
```

### Step 2 — Create `.env`
Populate with the values shown in the Environment Variables section above.

### Step 3 — Implement `scraper/db.js`
- Connect to MongoDB using Mongoose
- Define the `Notice` schema and model
- Export helper: `isNoticeSeen(noticeId)` and `markNoticeSeen(noticeData)`

### Step 4 — Implement `scraper/scraper.js`
- Launch Puppeteer
- Wait for notices to render
- Parse and return notice objects with all fields
- Handle errors gracefully (retry logic)

### Step 5 — Implement `scraper/notifier.js`
- Accept notice object as input
- Build Teams message payload (Adaptive Card format)
- POST to `TEAMS_WEBHOOK_URL` using Axios
- Return success/failure status

### Step 6 — Implement `scraper/index.js`
- Initialize DB connection
- Set up `node-cron` with a 2-minute schedule
- On each tick: call scraper → deduplicate → notify
- *Note: Startup pings are disabled to keep the Teams chat clean.*

### Step 7 — Test
- Run once manually to verify scraping, DB writes, and Teams messages
- Check Teams channel for the alert card

### Step 8 — (Optional) Deploy
- Run as a background process on a server or VPS
- Use `pm2` for process management and auto-restart:
  ```bash
  npm install -g pm2
  pm2 start scraper/index.js --name ice-notices
  pm2 save
  ```

---

## ⚠️ Challenges & Mitigations

| Challenge | Mitigation |
|-----------|------------|
| ICE page is JavaScript-rendered | Use Puppeteer (headless Chrome) |
| ICE may block scrapers | Add realistic delays, randomize user-agent, respect rate limits |
| Notices don't have explicit IDs | Generate hash-based ID from title + date string |
| Webhook may fail | Wrap in try/catch, log failures, retry once |
| Puppeteer memory usage | Always close browser after each scrape cycle |
| Bot detection (Cloudflare, etc.) | Use `puppeteer-extra` with stealth plugin if needed |

---

## 📊 MongoDB Collections Summary

| Database        | Collection   | Purpose                              |
|-----------------|--------------|--------------------------------------|
| `twitter_db`    | *(existing)* | Your existing data — untouched       |
| `ice_notices_db`| `notices`    | Tracks all ICE notices ever scraped  |

---

## ✅ Definition of Done

- [ ] Puppeteer successfully scrapes notice titles, dates, categories, and links
- [ ] New notices are saved to `ice_notices_db.notices` in MongoDB
- [ ] Duplicate notices are not re-alerted
- [ ] Teams receives a formatted message card for each new notice
- [ ] System runs automatically on a cron schedule
- [ ] Errors are logged without crashing the process
- [ ] Manual test run confirms end-to-end flow works
