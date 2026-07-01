/**
 * scraper.js — Puppeteer-based ICE Notices page scraper
 *
 * Launches a headless Chromium browser, navigates to the ICE Futures U.S.
 * Notices page, waits for the JavaScript SPA to finish rendering, then
 * extracts all notice entries visible on the page.
 *
 * Returns an array of notice objects:
 *   [{
 *     noticeId : string   (deterministic hash of title + date)
 *     title    : string
 *     date     : string
 *     category : string
 *     url      : string
 *     rawText  : string
 *   }]
 */

'use strict';

require('dotenv').config({ path: require('path').join(__dirname, '..', '.env') });

const puppeteer = require('puppeteer');
const crypto = require('crypto');
const logger = require('./logger');

const ICE_NOTICES_URL = process.env.ICE_NOTICES_URL || 'https://www.theice.com/futures-us/notices';
const HEADLESS = process.env.PUPPETEER_HEADLESS !== 'false'; // default true
const PAGE_TIMEOUT = parseInt(process.env.PAGE_TIMEOUT || '60000', 10);
const MAX_RETRIES = parseInt(process.env.MAX_RETRIES || '3', 10);

// ─── ID generation ────────────────────────────────────────────────────────────

/**
 * Generate a stable, unique ID for a notice from its title + date.
 * Using a short SHA-256 hash so IDs are consistent across runs.
 */
function generateNoticeId(title, date, url = '') {
    const raw = `${title.trim().toLowerCase()}::${date.trim().toLowerCase()}::${url.trim().toLowerCase()}`;
    return crypto.createHash('sha256').update(raw).digest('hex').slice(0, 20);
}

// ─── Main scraper ─────────────────────────────────────────────────────────────

/**
 * Scrape the ICE Futures U.S. notices page.
 * @returns {Promise<Array>} Array of notice objects
 */
async function scrapeNotices() {
    let browser = null;

    for (let attempt = 1; attempt <= MAX_RETRIES; attempt++) {
        try {
            logger.info(`🌐 Launching browser (attempt ${attempt}/${MAX_RETRIES}) ...`);

            browser = await puppeteer.launch({
                headless: HEADLESS,
                args: [
                    '--no-sandbox',
                    '--disable-setuid-sandbox',
                    '--disable-blink-features=AutomationControlled',
                    '--disable-dev-shm-usage',
                    '--window-size=1920,1080',
                ],
                defaultViewport: { width: 1920, height: 1080 },
            });

            const page = await browser.newPage();

            // Mimic a real browser to reduce bot-detection risk
            await page.setUserAgent(
                'Mozilla/5.0 (Windows NT 10.0; Win64; x64) ' +
                'AppleWebKit/537.36 (KHTML, like Gecko) ' +
                'Chrome/121.0.0.0 Safari/537.36'
            );

            // Suppress unnecessary resource loading to speed things up
            await page.setRequestInterception(true);
            page.on('request', (req) => {
                const type = req.resourceType();
                if (['image', 'font', 'media', 'stylesheet'].includes(type)) {
                    req.abort();
                } else {
                    req.continue();
                }
            });

            logger.info(`📡 Navigating to: ${ICE_NOTICES_URL}`);
            await page.goto(ICE_NOTICES_URL, {
                waitUntil: 'networkidle2',
                timeout: PAGE_TIMEOUT,
            });

            // Wait for the page to be reasonably populated
            // ICE uses a dynamic React table/list — we wait for any notice-like element
            logger.info('⏳ Waiting for notices to render ...');

            // Try multiple possible selectors (ICE may update their markup)
            const selectors = [
                'table.notices-table',
                '.notices-list',
                '.notice-item',
                'table tbody tr',
                '[class*="notice"]',
                '[class*="Notice"]',
            ];

            let foundSelector = null;
            for (const sel of selectors) {
                try {
                    await page.waitForSelector(sel, { timeout: 15_000 });
                    foundSelector = sel;
                    logger.info(`✅ Found content via selector: "${sel}"`);
                    break;
                } catch {
                    // try next
                }
            }

            // Even if no specific selector matched, try to extract from the rendered DOM
            if (!foundSelector) {
                logger.warn('⚠️  No specific notice selector matched — attempting full-page extraction');
            }

            // Give JS a little extra time to finish rendering dynamic content
            await new Promise(r => setTimeout(r, 3000));

            // ── Extract notices from the page ────────────────────────────────────────
            const notices = await page.evaluate((baseUrl) => {
                const results = [];

                // ── Strategy 1: Look for table rows (most common pattern on ICE) ──────
                const tables = document.querySelectorAll('table');
                tables.forEach((table) => {
                    const rows = table.querySelectorAll('tbody tr');
                    rows.forEach((row) => {
                        const cells = row.querySelectorAll('td');
                        const anchor = row.querySelector('a');

                        if (!anchor && cells.length === 0) return;

                        let title = '';
                        let date = '';
                        
                        if (anchor) {
                            title = anchor.innerText.trim();
                            const anchorCell = anchor.closest('td');
                            
                            // Find the date by looking at other cells
                            for (let i = 0; i < cells.length; i++) {
                                if (cells[i] !== anchorCell) {
                                    const text = cells[i].innerText.trim();
                                    // A valid date string is usually reasonably short
                                    if (text && text.length < 40) {
                                        date = text;
                                        break; // Found the date
                                    }
                                }
                            }
                        } else {
                            title = cells[0]?.innerText.trim() || '';
                            if (cells.length > 1) {
                                date = cells[1]?.innerText.trim() || '';
                            }
                        }
                        
                        // Fallback in case we couldn't find a short date string
                        if (!date && cells.length > 0) {
                            const text0 = cells[0].innerText.trim();
                            if (text0 !== title) date = text0;
                        }

                        const rawText = row.innerText.trim();
                        const href = anchor ? anchor.getAttribute('href') : '';
                        const url = href
                            ? (href.startsWith('http') ? href : `https://www.theice.com${href}`)
                            : '';

                        // Detect category from header row or a preceding section heading
                        let category = 'General';
                        let prev = row.closest('tbody')?.parentElement?.previousElementSibling;
                        while (prev) {
                            const text = prev.innerText?.trim();
                            if (text && text.length < 80) { category = text; break; }
                            prev = prev.previousElementSibling;
                        }

                        if (title && title.length > 3) {
                            results.push({ title, date, category, url, rawText });
                        }
                    });
                });

                // ── Strategy 2: Look for list items / cards if no table found ─────────
                if (results.length === 0) {
                    const listCandidates = document.querySelectorAll(
                        '[class*="notice"], [class*="Notice"], [class*="bulletin"], li'
                    );
                    listCandidates.forEach((el) => {
                        const anchor = el.querySelector('a') || (el.tagName === 'A' ? el : null);
                        const title = anchor?.innerText.trim() || el.innerText.trim();
                        const href = anchor?.getAttribute('href') || '';
                        const url = href
                            ? (href.startsWith('http') ? href : `https://www.theice.com${href}`)
                            : '';
                        const rawText = el.innerText.trim();

                        if (title && title.length > 10 && rawText.length < 500) {
                            results.push({ title, date: '', category: 'General', url, rawText });
                        }
                    });
                }

                return results;
            }, ICE_NOTICES_URL);

            await browser.close();
            browser = null;

            if (notices.length === 0) {
                logger.warn('⚠️  Scraper found 0 notices — ICE page structure may have changed.');
                return [];
            }

            // Attach deterministic noticeId to each entry
            const enriched = notices.map((n) => ({
                ...n,
                noticeId: generateNoticeId(n.title, n.date, n.url),
            }));

            logger.info(`📋 Scraped ${enriched.length} notice(s) from ICE page`);
            return enriched;

        } catch (err) {
            logger.error(`❌ Scraping attempt ${attempt} failed: ${err.message}`);
            if (browser) {
                await browser.close().catch(() => { });
                browser = null;
            }
            if (attempt === MAX_RETRIES) {
                logger.error('🚫 Max retries reached. Returning empty list.');
                return [];
            }
            // Exponential back-off before retry
            const delay = attempt * 5000;
            logger.info(`⏱  Retrying in ${delay / 1000}s ...`);
            await new Promise(r => setTimeout(r, delay));
        }
    }

    return [];
}

// ─── Quick self-test (run directly: node scraper/scraper.js) ─────────────────

if (require.main === module) {
    (async () => {
        console.log('\n🔍 Running scraper test...\n');
        const notices = await scrapeNotices();
        if (notices.length === 0) {
            console.log('No notices returned. Check selectors or network access.');
        } else {
            console.log(`✅ Found ${notices.length} notice(s):\n`);
            notices.slice(0, 5).forEach((n, i) => {
                console.log(`  ${i + 1}. [${n.date || 'no-date'}] ${n.title}`);
                console.log(`     Category: ${n.category}`);
                console.log(`     URL: ${n.url || '(none)'}`);
                console.log(`     ID:  ${n.noticeId}\n`);
            });
        }
        process.exit(0);
    })();
}

module.exports = { scrapeNotices, generateNoticeId };
