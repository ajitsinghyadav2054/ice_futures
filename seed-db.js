const mongoose = require('mongoose');
const { scrapeNotices } = require('./scraper/scraper');
const { connectDB, disconnectDB, Notice } = require('./scraper/db');

async function main() {
    await connectDB();
    console.log("Scraping currently active notices to seed database...");
    let notices = [];
    try {
        notices = await scrapeNotices();
    } catch (err) {
        console.error("Scraper failed:", err);
        process.exit(1);
    }
    console.log(`Scraped ${notices.length} notices`);

    let updated = 0;
    let inserted = 0;
    for (const n of notices) {
        // If it exists by URL, or by title
        let existing = await Notice.findOne({ url: n.url });
        if (!existing && !n.url) existing = await Notice.findOne({ title: n.title, noticeId: n.noticeId });

        if (existing) {
            // Update ID to new structure including URL
            if (existing.noticeId !== n.noticeId) {
                existing.noticeId = n.noticeId;
                await existing.save();
                updated++;
            }
        } else {
            // Create it, but mark it as alertSent so it doesn't trigger Teams alerts
            const doc = new Notice({
                ...n, alertSent: true
            });
            await doc.save();
            console.log(`Inserted previously missing notice silently: ${n.title}`);
            inserted++;
        }
    }
    console.log(`Done. Updated ${updated} notices, inserted ${inserted} missing notices.`);
    await disconnectDB();
    process.exit(0);
}
main();
