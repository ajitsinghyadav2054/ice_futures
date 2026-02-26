/**
 * db.js — MongoDB connection & Notice model
 *
 * Database : ice_notices_db   (separate from your existing twitter_db)
 * Collection: notices
 *
 * Responsibilities:
 *  - Connect / disconnect from MongoDB
 *  - Define the Notice schema
 *  - Check if a notice has already been seen (deduplication)
 *  - Persist new notices
 */

'use strict';

require('dotenv').config({ path: require('path').join(__dirname, '..', '.env') });
const mongoose = require('mongoose');
const logger = require('./logger');

// ─── Schema ──────────────────────────────────────────────────────────────────

const noticeSchema = new mongoose.Schema(
    {
        /**
         * Unique identifier derived from title + date.
         * Used to detect duplicates without relying on ICE assigning IDs.
         */
        noticeId: {
            type: String,
            required: true,
            unique: true,
            index: true,
        },

        /** Full notice title exactly as scraped */
        title: { type: String, required: true },

        /** Publication date string e.g. "Feb 24, 2026" */
        date: { type: String, default: '' },

        /** Notice category e.g. "Margin Notices", "Position Limits" */
        category: { type: String, default: 'General' },

        /** Direct link to the notice PDF or detail page */
        url: { type: String, default: '' },

        /** Raw text snippet scraped from the notice entry */
        rawText: { type: String, default: '' },

        /** When this notice was first detected by the scraper */
        seenAt: { type: Date, default: Date.now },

        /** Whether the Teams alert was successfully sent */
        alertSent: { type: Boolean, default: false },

        /** Whether there was an error sending the alert */
        alertError: { type: String, default: '' },
    },
    {
        timestamps: true,          // adds createdAt / updatedAt automatically
        collection: 'notices',     // explicit collection name
    }
);

const Notice = mongoose.model('Notice', noticeSchema);

// ─── Connection ───────────────────────────────────────────────────────────────

let isConnected = false;

/**
 * Establish MongoDB connection (idempotent — safe to call multiple times).
 */
async function connectDB() {
    if (isConnected) return;

    const uri = process.env.MONGODB_URI;
    if (!uri) throw new Error('MONGODB_URI is not set in .env');

    try {
        await mongoose.connect(uri, {
            serverSelectionTimeoutMS: 10_000,
            socketTimeoutMS: 45_000,
        });
        isConnected = true;
        logger.info('✅ MongoDB connected → ice_notices_db');
    } catch (err) {
        logger.error(`❌ MongoDB connection failed: ${err.message}`);
        throw err;
    }
}

/**
 * Gracefully close the MongoDB connection.
 */
async function disconnectDB() {
    if (!isConnected) return;
    await mongoose.disconnect();
    isConnected = false;
    logger.info('🔌 MongoDB disconnected');
}

// ─── Helpers ──────────────────────────────────────────────────────────────────

/**
 * Returns true if a notice with this ID has already been stored.
 * @param {string} noticeId
 */
async function isNoticeSeen(noticeId) {
    const existing = await Notice.findOne({ noticeId }).lean();
    return !!existing;
}

/**
 * Save a new notice document to the database.
 * @param {object} noticeData  — fields matching the schema above
 * @returns {object}           — the saved Mongoose document
 */
async function saveNotice(noticeData) {
    const doc = new Notice(noticeData);
    await doc.save();
    logger.info(`💾 Saved notice: "${noticeData.title}" [${noticeData.noticeId}]`);
    return doc;
}

/**
 * Mark an existing notice as having had its alert sent (or failed).
 * @param {string}  noticeId
 * @param {boolean} success
 * @param {string}  [errorMsg]
 */
async function updateAlertStatus(noticeId, success, errorMsg = '') {
    await Notice.updateOne(
        { noticeId },
        { $set: { alertSent: success, alertError: errorMsg } }
    );
}

/**
 * Return the most recent N notices (for debugging / logging).
 * @param {number} limit
 */
async function getRecentNotices(limit = 10) {
    return Notice.find().sort({ seenAt: -1 }).limit(limit).lean();
}

// ─── Quick self-test (run directly: node scraper/db.js) ───────────────────────

if (require.main === module) {
    (async () => {
        await connectDB();
        const recent = await getRecentNotices(5);
        console.log('\n📋 Last 5 notices in ice_notices_db:\n');
        if (recent.length === 0) {
            console.log('  (no notices stored yet)');
        } else {
            recent.forEach((n, i) =>
                console.log(`  ${i + 1}. [${n.date}] ${n.title} | alertSent=${n.alertSent}`)
            );
        }
        await disconnectDB();
    })();
}

module.exports = { connectDB, disconnectDB, isNoticeSeen, saveNotice, updateAlertStatus, getRecentNotices, Notice };
