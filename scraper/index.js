/**
 * index.js — ICE Exchange Notices Monitor
 *
 * Main entry point.
 *  1. Connects to MongoDB (ice_notices_db)
 *  2. Sends a startup ping to Teams so you know the service is alive
 *  3. Runs an immediate first check on start
 *  4. Schedules recurring checks via node-cron
 *
 * Run:  node scraper/index.js
 *       npm start
 */

'use strict';

require('dotenv').config({ path: require('path').join(__dirname, '..', '.env') });

const cron = require('node-cron');
const logger = require('./logger');
const { connectDB, disconnectDB, isNoticeSeen, saveNotice, updateAlertStatus } = require('./db');
const { scrapeNotices } = require('./scraper');
const { sendTeamsNotification, sendStartupPing } = require('./notifier');

const CRON_SCHEDULE = process.env.CRON_SCHEDULE || '*/30 * * * *';

// ─── Core check function ──────────────────────────────────────────────────────

/**
 * Run one full check cycle:
 *  scrape → deduplicate → notify → persist
 */
async function runCheck() {
    logger.info('━'.repeat(60));
    logger.debug(`🔍 Starting notice check at ${new Date().toISOString()}`);
    logger.info('━'.repeat(60));

    let notices = [];

    // 1. Scrape the ICE notices page
    try {
        notices = await scrapeNotices();
    } catch (err) {
        logger.error(`❌ Scraper threw an unexpected error: ${err.message}`);
        return;
    }

    if (!notices || notices.length === 0) {
        logger.debug('⚠️  No notices returned from scraper this cycle.');
        return;
    }

    logger.debug(`📋 Processing ${notices.length} scraped notice(s)`);

    let newCount = 0;
    let skipCount = 0;
    let alertFails = 0;

    // 2. For each notice, check deduplication and alert if new
    for (const notice of notices) {
        try {
            const seen = await isNoticeSeen(notice.noticeId);

            if (seen) {
                skipCount++;
                logger.debug(`⏭️  Already seen — skip: "${notice.title.slice(0, 60)}..."`);
                continue;
            }

            // ── New notice found! ─────────────────────────────────────────────────
            logger.info(`🆕 NEW NOTICE: "${notice.title}"`);
            newCount++;

            // 3. Send Teams alert
            const { success, error } = await sendTeamsNotification(notice);

            // 4. Persist to MongoDB
            await saveNotice({
                ...notice,
                alertSent: success,
                alertError: error || '',
            });

            if (!success) {
                alertFails++;
                await updateAlertStatus(notice.noticeId, false, error);
            }

        } catch (err) {
            logger.error(`❌ Error processing notice "${notice.title}": ${err.message}`);
        }
    }

    // ── Summary ───────────────────────────────────────────────────────────────
    logger.info('');
    if (newCount > 0) {
        logger.info(`✅ Check complete — New: ${newCount} | Skipped (seen): ${skipCount} | Alert failures: ${alertFails}`);
    } else {
        logger.debug(`✅ Check complete — No new notices found (${skipCount} skipped).`);
    }
    logger.info('');
}

// ─── Startup ──────────────────────────────────────────────────────────────────

async function main() {
    logger.info('');
    logger.info('╔══════════════════════════════════════════════════════╗');
    logger.info('║       ICE Exchange Notices Monitor — Starting        ║');
    logger.info('╚══════════════════════════════════════════════════════╝');
    logger.info('');
    logger.info(`📅 Schedule  : ${CRON_SCHEDULE}`);
    logger.info(`🌐 Monitoring: ${process.env.ICE_NOTICES_URL}`);
    logger.info(`🗄️  Database  : ice_notices_db (MongoDB Atlas)`);
    logger.info('');

    // Connect to MongoDB
    try {
        await connectDB();
    } catch (err) {
        logger.error(`🚫 Cannot start — MongoDB connection failed: ${err.message}`);
        process.exit(1);
    }

    // Send startup ping to Teams so you know the monitor is alive
    // await sendStartupPing();

    // Run first check immediately on startup (don't wait for the cron tick)
    logger.info('⚡ Running immediate first check on startup...\n');
    await runCheck();

    // Schedule recurring checks
    logger.info(`⏰ Scheduling checks with cron: "${CRON_SCHEDULE}"`);
    cron.schedule(CRON_SCHEDULE, async () => {
        try {
            await runCheck();
        } catch (err) {
            logger.error(`❌ Unhandled error in scheduled run: ${err.message}`);
        }
    });

    logger.info('✅ Monitor is running. Press Ctrl+C to stop.\n');
}

// ─── Graceful shutdown ────────────────────────────────────────────────────────

async function shutdown(signal) {
    logger.info(`\n📴 Received ${signal} — shutting down gracefully...`);
    try {
        await disconnectDB();
    } catch { /* ignore */ }
    logger.info('👋 Goodbye.');
    process.exit(0);
}

process.on('SIGINT', () => shutdown('SIGINT'));
process.on('SIGTERM', () => shutdown('SIGTERM'));

process.on('uncaughtException', (err) => logger.error(`💥 Uncaught exception:  ${err.message}`));
process.on('unhandledRejection', (err) => logger.error(`💥 Unhandled rejection: ${err}`));

// ─── Run ──────────────────────────────────────────────────────────────────────

main().catch((err) => {
    logger.error(`🚫 Fatal startup error: ${err.message}`);
    process.exit(1);
});
